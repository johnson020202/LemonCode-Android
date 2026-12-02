import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import {
  addPendingSettingsSectionListener,
  consumeInitialSettingsSection,
  consumePendingSettingsModelProviderTarget,
  consumePendingSettingsPluginOrigin,
  consumePendingSettingsPluginScopeKey,
  consumePendingSettingsPluginTab,
  consumePendingSettingsUsageTab,
  setPendingSettingsSection,
  setPendingSettingsSectionIntent,
  setPendingSettingsUsageCodingPlanIntent,
  setPendingSettingsUsageIntent,
} from "./settingsNavigation.js";

const INTENT_KEY = "lcode-settings-section-intent";
const LEGACY_KEYS = [
  "lcode-settings-usage-tab-intent",
  "lcode-settings-plugin-tab-intent",
  "lcode-settings-plugin-origin-intent",
  "lcode-settings-plugin-scope-key-intent",
  "lcode-settings-model-provider-id-intent",
] as const;

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, String(value));
  }
}

class TestWindow extends EventTarget {
  readonly localStorage = new MemoryStorage();
  readonly sessionStorage = new MemoryStorage();
}

let testWindow: TestWindow;

beforeEach(() => {
  testWindow = new TestWindow();
  globalThis.window = testWindow as unknown as Window & typeof globalThis;
});

afterEach(async () => {
  // 让意图消费微任务完成，避免下一用例读到上一个用例的 snapshot。
  await Promise.resolve();
  Reflect.deleteProperty(globalThis, "window");
});

test("新意图单值原子覆盖，未提供的可选字段全部清空", () => {
  setPendingSettingsSectionIntent("plugin", {
    pluginTab: "plugins",
    pluginOrigin: "plugin-store",
    pluginScopeKey: "  workspace/one  ",
    modelProviderId: "  provider/one  ",
    usageTab: "codingPlan",
  });
  setPendingSettingsSectionIntent("general");

  const raw = testWindow.sessionStorage.getItem(INTENT_KEY);
  assert.ok(raw);
  const stored = JSON.parse(raw) as { version: number; intent: Record<string, unknown> };
  assert.equal(stored.version, 1);
  assert.equal(stored.intent.section, "general");
  assert.equal(typeof stored.intent.intentId, "string");
  for (const field of [
    "pluginTab",
    "pluginOrigin",
    "pluginScopeKey",
    "modelProviderId",
    "usageTab",
  ]) {
    assert.equal(field in stored.intent, false, `${field} 不应继承旧意图`);
  }
  for (const key of LEGACY_KEYS) {
    assert.equal(testWindow.sessionStorage.getItem(key), null, `${key} 不应保留旧值`);
  }

  assert.equal(consumeInitialSettingsSection(), "general");
  assert.equal(consumePendingSettingsPluginTab(), undefined);
  assert.equal(consumePendingSettingsPluginOrigin(), undefined);
  assert.equal(consumePendingSettingsPluginScopeKey(), undefined);
  assert.equal(consumePendingSettingsUsageTab(), undefined);
  assert.equal(consumePendingSettingsModelProviderTarget(), undefined);
});

test("Strict Mode 双初始化与不同 consumer 读取顺序共享同一份完整快照", () => {
  setPendingSettingsSectionIntent("plugin", {
    pluginTab: "plugins",
    pluginOrigin: "plugin-store",
    pluginScopeKey: "  workspace/one  ",
    modelProviderId: "  provider/one  ",
    usageTab: "codingPlan",
  });

  const readInSettingsPageOrder = () => ({
    section: consumeInitialSettingsSection(),
    pluginTab: consumePendingSettingsPluginTab(),
    pluginOrigin: consumePendingSettingsPluginOrigin(),
    pluginScopeKey: consumePendingSettingsPluginScopeKey(),
    usageTab: consumePendingSettingsUsageTab(),
    modelProvider: consumePendingSettingsModelProviderTarget(),
  });
  const expected = {
    section: "plugin",
    pluginTab: "plugins",
    pluginOrigin: "plugin-store",
    pluginScopeKey: "workspace/one",
    usageTab: "codingPlan",
    modelProvider: { providerId: "provider/one" },
  };

  // React Strict Mode 会在同一轮渲染中双执行 initializer；所有读取都必须成功。
  assert.deepEqual(readInSettingsPageOrder(), expected);
  assert.deepEqual(readInSettingsPageOrder(), expected);

  // 另一个 consumer 即使先读 model/usage，也不能丢掉 section 或插件字段。
  assert.deepEqual(
    {
      modelProvider: consumePendingSettingsModelProviderTarget(),
      usageTab: consumePendingSettingsUsageTab(),
      section: consumeInitialSettingsSection(),
      pluginScopeKey: consumePendingSettingsPluginScopeKey(),
      pluginOrigin: consumePendingSettingsPluginOrigin(),
      pluginTab: consumePendingSettingsPluginTab(),
    },
    expected,
  );
});

test("连续 general→codingPlan→app 只消费最后一条，不复用 codingPlan tab", () => {
  setPendingSettingsSection("general");
  setPendingSettingsUsageCodingPlanIntent();
  setPendingSettingsUsageIntent();

  assert.equal(consumeInitialSettingsSection(), "usage");
  assert.equal(consumePendingSettingsUsageTab(), undefined);
  assert.equal(consumePendingSettingsPluginTab(), undefined);
  assert.equal(consumePendingSettingsPluginOrigin(), undefined);
  assert.equal(consumePendingSettingsPluginScopeKey(), undefined);
  assert.equal(consumePendingSettingsModelProviderTarget(), undefined);
});

test("监听器同步写入新意图时，旧事件不能清掉或覆盖 later-wins 结果", () => {
  const observedSections: string[] = [];
  let wroteLatest = false;
  const stopWriter = addPendingSettingsSectionListener((_section) => {
    if (!wroteLatest) {
      wroteLatest = true;
      setPendingSettingsUsageIntent();
    }
  });
  const stopObserver = addPendingSettingsSectionListener((section) => {
    observedSections.push(section);
  });

  setPendingSettingsUsageCodingPlanIntent();

  // 新事件先同步派发给所有 listener；外层旧事件恢复执行时必须按 id 丢弃。
  assert.deepEqual(observedSections, ["usage"]);
  assert.equal(consumeInitialSettingsSection(), "usage");
  assert.equal(consumePendingSettingsUsageTab(), undefined);
  stopObserver();
  stopWriter();
});

test("多个监听器消费后，同微任务周期内仍可读取完整意图，之后不残留到下次挂载", async () => {
  const observed: string[] = [];
  const stop = addPendingSettingsSectionListener((section) => {
    observed.push(section);
  });
  setPendingSettingsSectionIntent("modelProvider", { modelProviderId: " provider/one " });

  assert.deepEqual(observed, ["modelProvider"]);
  assert.deepEqual(consumePendingSettingsModelProviderTarget(), { providerId: "provider/one" });
  assert.equal(consumeInitialSettingsSection(), "modelProvider");
  stop();

  await Promise.resolve();
  assert.equal(testWindow.sessionStorage.getItem(INTENT_KEY), null);
  assert.equal(consumeInitialSettingsSection(), "general");
  assert.equal(consumePendingSettingsModelProviderTarget(), undefined);
});

test("旧版分离键意图可按任意顺序迁移读取", () => {
  testWindow.sessionStorage.setItem(INTENT_KEY, "usage");
  testWindow.sessionStorage.setItem("lcode-settings-usage-tab-intent", "codingPlan");
  testWindow.sessionStorage.setItem("lcode-settings-model-provider-id-intent", " provider/one ");

  assert.deepEqual(consumePendingSettingsModelProviderTarget(), { providerId: "provider/one" });
  assert.equal(consumePendingSettingsUsageTab(), "codingPlan");
  assert.equal(consumeInitialSettingsSection(), "usage");
});
