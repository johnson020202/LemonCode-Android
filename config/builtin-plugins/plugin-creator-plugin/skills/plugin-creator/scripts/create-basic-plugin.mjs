import { mkdir, realpath, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { scaffoldFiles } from "./scaffold-files.mjs";
import { exists, rejectSymlink } from "./marketplace-files.mjs";

const COMPONENTS = ["skills", "commands", "agents", "mcp", "hooks", "scripts", "assets"];
export function normalizePluginName(input) {
  if (typeof input !== "string" || /[\\/]/u.test(input))
    throw new Error("Plugin name must not contain path separators");
  const name = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
  if (!name || name.length > 64)
    throw new Error("Plugin name must contain 1–64 ASCII letters/digits/hyphens");
  return name;
}
export async function createPlugin({
  name: rawName,
  parentPath = resolve("plugins"),
  marketplacePath,
  components = [],
  description,
  author = "Lemon",
  version = "0.1.0",
  force = false,
}) {
  const name = normalizePluginName(rawName);
  if (force)
    throw new Error("Existing source must be edited in place; force overwrite is not supported");
  if (components.some((component) => !COMPONENTS.includes(component)))
    throw new Error("Unsupported component");
  if (typeof description !== "string" || !description.trim())
    throw new Error("A concrete plugin description is required");
  if (
    components.includes("skills") &&
    (description.length > 1024 || description.split(/\r?\n/u).some((line) => line.trim() === "---"))
  )
    throw new Error(
      "Skill descriptions must fit LCode's 1024-character metadata limit and cannot contain frontmatter delimiters",
    );
  if (
    typeof version !== "string" ||
    !/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?(?:\+[a-z0-9.-]+)?$/iu.test(version)
  )
    throw new Error("Use a semantic plugin version");
  if (typeof author !== "string" || !author.trim()) throw new Error("An author is required");
  await mkdir(resolve(parentPath), { recursive: true });
  const parent = await realpath(parentPath);
  const root = join(parent, name);
  await rejectSymlink(root);
  if (await exists(root)) throw new Error("Plugin directory already exists: " + root);
  // 独占认领新目录；任何已有目录（即使为空）都不能因重跑而被覆盖。
  await mkdir(root);
  for (const [file, contents] of scaffoldFiles(name, components, {
    description: description.trim(),
    author,
    version,
  })) {
    const destination = join(root, file);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, contents, { flag: "wx" });
  }
  if (marketplacePath) {
    const { upsertDevMarketplace } = await import("./upsert-dev-marketplace.mjs");
    await upsertDevMarketplace({ pluginPath: root, marketplacePath });
  }
  return root;
}
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      path: { type: "string" },
      description: { type: "string" },
      author: { type: "string" },
      version: { type: "string" },
      "marketplace-path": { type: "string" },
      ...Object.fromEntries(
        COMPONENTS.map((component) => ["with-" + component, { type: "boolean", default: false }]),
      ),
    },
  });
  if (positionals.length !== 1)
    throw new Error(
      "Usage: node create-basic-plugin.mjs <name> --description <purpose> [--path parent] [--with-skills] [--with-commands] [--with-mcp] [--with-hooks] [--with-agents] [--marketplace-path file]",
    );
  const root = await createPlugin({
    name: positionals[0],
    parentPath: values.path,
    description: values.description,
    author: values.author,
    version: values.version,
    marketplacePath: values["marketplace-path"],
    components: COMPONENTS.filter((component) => values["with-" + component]),
  });
  console.log(
    JSON.stringify({
      pluginPath: root,
      status: "scaffold-created",
      installed: false,
      capabilityVerified: false,
    }),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
