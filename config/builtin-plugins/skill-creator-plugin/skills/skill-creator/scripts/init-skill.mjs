import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { claimSkillDirectory, runCli, writeNew } from "./skill-files.mjs";

const RESOURCE_TYPES = ["references", "scripts", "assets", "evals"];
export async function initSkill({
  name,
  parentPath = resolve(".lcode", "skills"),
  description,
  body = "This is an authoring draft. Define the actual inputs, requested procedure, available dependencies and verifiable output before using it as a completed skill.",
  resources = [],
}) {
  if (typeof description !== "string" || !description.trim() || description.length > 1024)
    throw new Error("A concrete description of 1–1024 characters is required");
  if (description.split(/\r?\n/u).some((line) => line.trim() === "---"))
    throw new Error("Description cannot contain a standalone frontmatter delimiter");
  if (resources.some((resource) => !RESOURCE_TYPES.includes(resource)))
    throw new Error("Unsupported skill resource directory");
  if (typeof body !== "string" || !body.trim()) throw new Error("Skill instructions are required");
  const root = await claimSkillDirectory(parentPath, name);
  const content = [
    "---",
    "name: " + name,
    "description: |-",
    ...description
      .trim()
      .split(/\r?\n/u)
      .map((line) => "  " + line),
    "---",
    "",
    "# " + name,
    "",
    body.trim(),
    "",
  ].join("\n");
  await writeNew(join(root, "SKILL.md"), content);
  for (const resource of new Set(resources)) await mkdir(join(root, resource));
  return root;
}
runCli(import.meta.url, async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      path: { type: "string" },
      description: { type: "string" },
      resources: { type: "string" },
    },
  });
  if (positionals.length !== 1)
    throw new Error(
      "Usage: node init-skill.mjs <name> --description <purpose and trigger> [--path parent] [--resources references,scripts,assets,evals]",
    );
  const root = await initSkill({
    name: positionals[0],
    parentPath: values.path,
    description: values.description,
    resources: values.resources
      ? values.resources
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean)
      : [],
  });
  console.log(JSON.stringify({ skillPath: root, status: "draft-created", modelEvaluated: false }));
});
