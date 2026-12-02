const MILLION = 1_000_000;
const statuses = new Set(["running", "completed", "error", "cancelled"]);
const tokenFields = [
  "inputTokens",
  "outputTokens",
  "cacheCreationInputTokens",
  "cacheReadInputTokens",
];
const rateFields = ["input", "output", "cacheWrite", "cacheRead"];
const round = (value) => Math.round(value * 1e12) / 1e12;

function finite(value, name, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max)
    throw new Error(`Invalid ${name}`);
  return value;
}
function label(value, name) {
  if (typeof value !== "string" || !value.trim() || value.length > 256 || /[\p{Cc}]/u.test(value))
    throw new Error(`Invalid ${name}`);
  return value;
}
function rows(value, name) {
  if (!Array.isArray(value) || value.length > 100_000) throw new Error(`Invalid ${name}`);
  return value;
}
function currency(value) {
  if (typeof value !== "string" || !/^[A-Z]{3}$/.test(value)) throw new Error("Invalid currency");
  return value;
}
function add(totals, key, amount) {
  const total = (totals[key] ?? 0) + amount;
  if (!Number.isFinite(total)) throw new Error("Cost overflow");
  totals[key] = total;
}
function result(value) {
  if (!value || typeof value.passed !== "boolean") throw new Error("Invalid passed result");
  finite(value.quality, "quality", 1);
  finite(value.latencyMs, "latencyMs");
  if (value.cost !== null) {
    finite(value.cost?.amount, "cost");
    currency(value.cost.currency);
  }
  return value;
}

/** 配对观察只作离线评价，不向原路由或模型配置写入任何建议。 */
export function compareSemanticRuns(input) {
  const tasks = rows(input?.tasks, "tasks");
  if (!tasks.length) throw new Error("At least one paired task is required");
  const seen = new Set();
  const baseline = { passed: 0, quality: 0, latencyMs: 0, costs: {}, unknownCosts: 0 };
  const candidate = structuredClone(baseline);
  const regressions = [];
  for (const task of tasks) {
    const id = label(task.taskId, "taskId");
    if (seen.has(id)) throw new Error("Duplicate taskId");
    seen.add(id);
    const before = result(task.baseline),
      after = result(task.candidate);
    const reasons = [];
    if (before.passed && !after.passed) reasons.push("acceptance");
    if (after.quality < before.quality) reasons.push("quality");
    if (reasons.length) regressions.push({ taskId: id, reasons });
    for (const [observation, total] of [
      [before, baseline],
      [after, candidate],
    ]) {
      total.passed += Number(observation.passed);
      total.quality += observation.quality;
      total.latencyMs += observation.latencyMs;
      if (observation.cost) add(total.costs, observation.cost.currency, observation.cost.amount);
      else total.unknownCosts++;
    }
  }
  for (const total of [baseline, candidate]) total.quality = round(total.quality / tasks.length);
  return {
    kind: "offline-paired-evaluation",
    tasks: tasks.length,
    qualityGatePassed: regressions.length === 0,
    regressions,
    baseline,
    candidate,
  };
}

/** 原 UsageStore 物理 attempt 的只读事后估算；未知不等于零，币种不混加。 */
export function observeCosts(input) {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: label(input?.timezone, "timezone"),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const prices = new Map();
  for (const price of rows(input.prices, "prices")) {
    const key = JSON.stringify([
      label(price.providerId, "providerId"),
      label(price.modelId, "modelId"),
    ]);
    if (prices.has(key)) throw new Error("Duplicate price");
    currency(price.currency);
    for (const field of rateFields) finite(price[field], `price.${field}`);
    prices.set(key, price);
  }
  const report = {
    kind: "observed-cost-estimate",
    timezone: input.timezone,
    currencies: {},
    days: {},
    months: {},
    knownAttempts: 0,
    unknownAttempts: 0,
    inFlightAttempts: 0,
  };
  const seen = new Set();
  for (const attempt of rows(input.attempts, "attempts")) {
    const id = label(attempt.id, "attempt.id");
    if (seen.has(id)) throw new Error("Duplicate attempt id");
    seen.add(id);
    if (!statuses.has(attempt.status)) throw new Error("Invalid attempt status");
    const date = new Date(finite(attempt.startedAt, "startedAt", 8.64e15));
    const parts = Object.fromEntries(
      day.formatToParts(date).map(({ type, value }) => [type, value]),
    );
    const monthKey = `${parts.year}-${parts.month}`;
    const dateKey = `${monthKey}-${parts.day}`;
    const price = prices.get(
      JSON.stringify([label(attempt.providerId, "providerId"), label(attempt.modelId, "modelId")]),
    );
    for (const field of tokenFields)
      if (
        attempt[field] !== undefined &&
        (!Number.isSafeInteger(attempt[field]) || attempt[field] < 0)
      )
        throw new Error(`Invalid ${field}`);
    if (attempt.status === "running") {
      report.inFlightAttempts++;
      continue;
    }
    if (
      attempt.usageKnown !== true ||
      !price ||
      tokenFields.some((field) => attempt[field] === undefined)
    ) {
      report.unknownAttempts++;
      continue;
    }
    // 原 UsageStore 的输入总量已含缓存，缓存部分只能按各自价格计算一次。
    const uncached =
      attempt.inputTokens - attempt.cacheCreationInputTokens - attempt.cacheReadInputTokens;
    if (uncached < 0) throw new Error("Cache tokens exceed total input tokens");
    const amount =
      (uncached * price.input +
        attempt.outputTokens * price.output +
        attempt.cacheCreationInputTokens * price.cacheWrite +
        attempt.cacheReadInputTokens * price.cacheRead) /
      MILLION;
    if (!Number.isFinite(amount)) throw new Error("Cost overflow");
    report.knownAttempts++;
    add(report.currencies, price.currency, amount);
    add((report.days[dateKey] ??= {}), price.currency, amount);
    add((report.months[monthKey] ??= {}), price.currency, amount);
  }
  return report;
}
