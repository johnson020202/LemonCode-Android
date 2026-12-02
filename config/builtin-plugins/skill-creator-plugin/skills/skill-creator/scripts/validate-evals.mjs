import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { runCli, validName } from "./skill-files.mjs";

export async function validateEvals(path) {
  const value = JSON.parse(await readFile(path, "utf8"));
  const errors = [];
  if (!value || typeof value !== "object" || !validName(value.skillName))
    errors.push("A valid skillName is required");
  const cases = Array.isArray(value?.cases) ? value.cases : [];
  if (!cases.length) errors.push("At least one evaluation case is required");
  const ids = new Set();
  for (const item of cases) {
    if (!item || typeof item !== "object") {
      errors.push("Each case must be an object");
      continue;
    }
    if (typeof item.id !== "string" || !item.id.trim() || ids.has(item.id))
      errors.push("Case IDs must be non-empty and unique");
    ids.add(item.id);
    if (typeof item.prompt !== "string" || !item.prompt.trim())
      errors.push("Each case needs a realistic prompt");
    if (typeof item.shouldTrigger !== "boolean") errors.push("shouldTrigger must be boolean");
    if (typeof item.expected !== "string" || !item.expected.trim())
      errors.push("Each case needs observable expected behavior");
  }
  return { valid: errors.length === 0, errors, caseCount: cases.length, modelEvaluated: false };
}
runCli(import.meta.url, async () => {
  const { positionals } = parseArgs({ allowPositionals: true });
  if (positionals.length !== 1) throw new Error("Usage: node validate-evals.mjs <evals.json>");
  const result = await validateEvals(positionals[0]);
  console.log(JSON.stringify(result));
  if (!result.valid) process.exitCode = 1;
});
