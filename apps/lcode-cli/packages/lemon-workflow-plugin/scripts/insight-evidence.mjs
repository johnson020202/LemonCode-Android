import { createHash } from "node:crypto";
import { open, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

function within(root, path) {
  const rel = relative(root, path);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
    throw new Error("File must stay within the workspace");
}

/** 派生导出，不执行输入中的检查，也不将自报文本变成 Goal 已验证事实。 */
export async function collectEvidence(cwd, input) {
  if (!Array.isArray(input?.files) || !input.files.length || input.files.length > 64)
    throw new Error("Provide 1–64 workspace files");
  if (
    input.traceId !== undefined &&
    (typeof input.traceId !== "string" || !/^[\w:.-]{1,128}$/.test(input.traceId))
  )
    throw new Error("Invalid traceId");
  const root = await realpath(cwd),
    files = [],
    seen = new Set();
  for (const name of input.files) {
    if (typeof name !== "string" || !name || isAbsolute(name))
      throw new Error("Provide relative workspace files");
    const requested = resolve(root, name);
    within(root, requested);
    const path = await realpath(requested);
    within(root, path);
    if (seen.has(path)) throw new Error("Duplicate evidence file");
    seen.add(path);
    const handle = await open(path, "r");
    try {
      const before = await handle.stat({ bigint: true });
      if (!before.isFile()) throw new Error("Expected a workspace file");
      const hash = createHash("sha256");
      let bytes = 0;
      for await (const chunk of handle.createReadStream({ autoClose: false })) {
        hash.update(chunk);
        bytes += chunk.length;
      }
      const after = await stat(path, { bigint: true });
      if (
        before.ino !== after.ino ||
        before.dev !== after.dev ||
        before.mtimeNs !== after.mtimeNs ||
        before.size !== BigInt(bytes) ||
        (await realpath(requested)) !== path
      )
        throw new Error("Evidence changed while reading; collect again");
      files.push({
        path: relative(root, path).split(sep).join("/"),
        bytes,
        sha256: hash.digest("hex"),
      });
    } finally {
      await handle.close();
    }
  }
  return {
    kind: "workspace-file-evidence",
    ...(input.traceId ? { traceId: input.traceId } : {}),
    files,
  };
}
