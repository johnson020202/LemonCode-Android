import { access, readFile, realpath } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { readSkillMetadata } from "./skill-frontmatter.mjs";
import { runCli, validName } from "./skill-files.mjs";

function outside(root, path) {
  const part = relative(root, path);
  return part === ".." || part.startsWith(".." + sep) || isAbsolute(part);
}
export async function validateSkill(path) {
  const root = await realpath(path);
  const errors = [];
  const warnings = [];
  let metadata;
  try {
    const actual = await realpath(join(root, "SKILL.md"));
    if (outside(root, actual)) throw new Error("SKILL.md escapes the selected skill directory");
    metadata = readSkillMetadata(await readFile(actual, "utf8"));
    errors.push(...metadata.errors);
  } catch (error) {
    return { valid: false, errors: [error.message], warnings };
  }
  const { name, description } = metadata.values;
  if (!name) errors.push("An explicit name is required for an authored skill");
  else if (!validName(name))
    warnings.push(
      "Existing name differs from the new-skill naming convention; preserve identity and verify actual LCode loading",
    );
  if (name && name !== basename(root))
    warnings.push("Directory and name differ; inspect actual LCode discovery before sharing");
  if (!description || description.length > 1024)
    errors.push("Description must contain 1–1024 characters");
  if (!metadata.body) errors.push("Skill instructions are empty");
  if (/\bTODO\b|<your[-_ ][^>]+>/u.test(metadata.body))
    warnings.push("Review unresolved draft markers before delivery");
  for (const [, rawLink] of metadata.body.matchAll(/\]\(([^)]+)\)/gu)) {
    const link = rawLink.trim().replace(/^<|>$/gu, "").split("#")[0];
    if (!link || /^[a-z][a-z0-9+.-]*:/iu.test(link)) continue;
    const candidate = resolve(root, link);
    if (outside(root, candidate)) {
      warnings.push("External reference affects independent sharing: " + link);
      continue;
    }
    try {
      await access(candidate);
      if (outside(root, await realpath(candidate)))
        errors.push("Reference symlink escapes the skill directory: " + link);
    } catch {
      errors.push("Missing skill reference: " + link);
    }
  }
  return {
    valid: errors.length === 0,
    errors,
    warnings,
    metadata: { name, description },
    modelEvaluated: false,
  };
}
runCli(import.meta.url, async () => {
  const { positionals } = parseArgs({ allowPositionals: true });
  if (positionals.length !== 1) throw new Error("Usage: node validate-skill.mjs <skill-directory>");
  const result = await validateSkill(positionals[0]);
  console.log(JSON.stringify(result));
  if (!result.valid) process.exitCode = 1;
});
