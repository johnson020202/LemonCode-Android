import { readFile, readdir, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ROOT_TOKENS = ["$" + "{LCODE_PLUGIN_ROOT}/", "$" + "{CLAUDE_PLUGIN_ROOT}/"];
import { readPluginManifest } from "./marketplace-files.mjs";
const PLACEHOLDER = /\bTODO\b|\bFIXME\b|<your[-_ ][^>]+>|YOUR_API_KEY/u;
function outside(root, path) {
  const value = relative(root, path);
  return value === ".." || value.startsWith(`..${sep}`) || isAbsolute(value);
}
/** 可携带的作者预检；真实 manifest/schema 校验仍由当前 LCode CLI 负责。 */
export async function preflightPlugin(path) {
  const root = await realpath(path);
  const errors = [];
  const { manifest } = await readPluginManifest(root);
  if (typeof manifest.name !== "string" || !/^[a-z0-9][a-z0-9._-]{0,127}$/u.test(manifest.name))
    errors.push("Invalid plugin name");
  if (typeof manifest.description !== "string" || !manifest.description.trim())
    errors.push("Plugin description is required");
  if (typeof manifest.version !== "string" || !manifest.version.trim())
    errors.push("Plugin version is required for source updates");
  const resources = [];
  function inspect(value) {
    if (typeof value === "string") {
      if (PLACEHOLDER.test(value)) errors.push("Unresolved TODO/placeholder");
      for (const token of ROOT_TOKENS) {
        const offset = value.indexOf(token);
        if (offset < 0) continue;
        const suffix = value.slice(offset + token.length);
        // args 中的完整路径可以含空格；不要按 shell 单词截断独立 JSON 字符串。
        const resource = offset === 0 ? suffix : suffix.split(/["'\s]/u)[0];
        if (!resource.includes("$" + "{")) resources.push(resource);
      }
    } else if (Array.isArray(value)) value.forEach(inspect);
    else if (value && typeof value === "object") Object.values(value).forEach(inspect);
  }
  inspect(manifest);
  for (const field of ["skills", "commands", "agents", "hooks", "mcpServers"]) {
    const value = manifest[field];
    for (const entry of Array.isArray(value) ? value : [value])
      if (typeof entry === "string") resources.push(entry);
  }
  const visited = new Set();
  const visitedActual = new Set();
  while (resources.length) {
    const resource = resources.shift();
    if (visited.has(resource)) continue;
    visited.add(resource);
    const candidate = resolve(root, resource);
    if (outside(root, candidate)) {
      errors.push(`Resource escapes outside plugin: ${resource}`);
      continue;
    }
    try {
      const actual = await realpath(candidate);
      if (outside(root, actual)) {
        errors.push(`Resource symlink escapes outside plugin: ${resource}`);
        continue;
      }
      if (visitedActual.has(actual)) continue;
      visitedActual.add(actual);
      const info = await stat(actual);
      if (info.isDirectory()) {
        for (const entry of await readdir(actual)) {
          if (entry !== "node_modules" && entry !== ".git") resources.push(join(resource, entry));
        }
      } else if (info.isFile() && /\.(?:json|md|mjs|cjs|js|ts|txt|yaml|yml|toml)$/u.test(actual)) {
        const text = await readFile(actual, "utf8");
        if (actual.endsWith(".json")) inspect(JSON.parse(text));
        else if (PLACEHOLDER.test(text)) errors.push(`Unresolved placeholder: ${resource}`);
      }
    } catch (error) {
      errors.push(`Resource unavailable: ${resource}: ${error.message}`);
    }
  }
  return errors;
}
export async function validatePlugin(path, cli) {
  const errors = await preflightPlugin(path);
  if (errors.length) throw new Error(errors.join("\n"));
  if (cli) {
    const nodeEntry = /\.[cm]?js$/u.test(cli);
    if (process.platform === "win32" && /\.cmd$/iu.test(cli))
      throw new Error("Use a LCode executable or JavaScript entrypoint instead of a CMD wrapper");
    const args = [...(nodeEntry ? [resolve(cli)] : []), "plugins", "validate", resolve(path)];
    const code = await new Promise((accept, reject) => {
      const child = spawn(nodeEntry ? process.execPath : cli, args, {
        stdio: ["ignore", "pipe", "pipe"],
        shell: false,
        timeout: 30000,
      });
      child.stdout.resume();
      child.stderr.resume();
      child.once("error", reject);
      child.once("close", (exitCode) => accept(exitCode ?? 1));
    });
    if (code !== 0)
      throw new Error(
        "LCode plugin validation failed (" +
          code +
          "); inspect the same CLI validation command for diagnostics",
      );
  }
  return {
    pluginPath: resolve(path),
    preflight: "passed",
    cliValidated: Boolean(cli),
    capabilityVerified: false,
  };
}
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { cli: { type: "string" } },
  });
  if (positionals.length !== 1)
    throw new Error(
      "Usage: node validate-plugin.mjs <plugin-path> [--cli lcode-executable-or-js-entry]",
    );
  console.log(JSON.stringify(await validatePlugin(positionals[0], values.cli)));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
