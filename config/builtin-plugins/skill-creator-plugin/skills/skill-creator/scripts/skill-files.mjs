import { mkdir, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function validName(name) {
  return typeof name === "string" && /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/u.test(name);
}
export async function claimSkillDirectory(parentPath, name) {
  if (!validName(name)) throw new Error("Use a lowercase kebab-case skill name of 1–64 characters");
  await mkdir(resolve(parentPath), { recursive: true });
  const root = join(await realpath(parentPath), name);
  // mkdir 不带 recursive，既有目录或链接都必须拒绝，防止重跑覆盖用户技能。
  await mkdir(root);
  return root;
}
export async function writeNew(path, content) {
  await writeFile(path, content, { flag: "wx" });
}
export function runCli(url, main) {
  if (process.argv[1] && url === pathToFileURL(resolve(process.argv[1])).href)
    main().catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
