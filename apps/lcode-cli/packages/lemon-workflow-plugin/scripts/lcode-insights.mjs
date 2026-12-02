import { readFile, stat } from "node:fs/promises";
import { compareSemanticRuns, observeCosts } from "./insight-evaluation.mjs";
import { collectEvidence } from "./insight-evidence.mjs";

try {
  const [command, path, ...rest] = process.argv.slice(2);
  if (!path || rest.length || !["semantic", "cost", "evidence"].includes(command))
    throw new Error("Usage: lcode-insights.mjs <semantic|cost|evidence> <input.json>");
  if ((await stat(path)).size > 16 * 1024 * 1024) throw new Error("Input exceeds 16 MiB");
  const input = JSON.parse(await readFile(path, "utf8"));
  const output =
    command === "semantic"
      ? compareSemanticRuns(input)
      : command === "cost"
        ? observeCosts(input)
        : await collectEvidence(process.cwd(), input);
  process.stdout.write(JSON.stringify(output, null, 2) + "\n");
} catch (error) {
  process.stderr.write(error.message + "\n");
  process.exitCode = 1;
}
