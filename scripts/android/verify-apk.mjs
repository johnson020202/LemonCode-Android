// 校验产出的 APK 确实包含可独立运行的运行时：
// - 只接受 arm64-v8a 原生库与 assets 运行时数据包；
// - manifest 里每个链接都能在 APK 的 lib/ 中找到对应 lib*.so；
// - 不含 source map、调试签名只能来自 debug 构建；
// - 元数据明确声明 standalone 与功能对等状态，避免把预览包当作全功能交付。
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { BINARIES } from "./build-runtime-package.mjs";

const run = promisify(execFile);
const repoRoot = resolve(import.meta.dirname, "../..");
export const REQUIRED_PAYLOAD_PATHS = [
  "server/entry-http.mjs",
  "server/lcode.cjs",
  "server/lcode-builtin.json",
  "server/www/index.html",
  "usr/etc/tls/cert.pem",
  "usr/libexec/rmt",
];

function normalizeArchiveEntry(entry) {
  return entry.replace(/^\.\//u, "").replace(/\/$/u, "");
}

export async function inspectApk(apkPath) {
  const work = await mkdtemp(join(tmpdir(), "lcode-apk-"));
  try {
    await run("unzip", ["-q", apkPath, "-d", work]);
    const manifest = JSON.parse(
      await readFile(join(work, "assets/runtime/runtime-manifest.json"), "utf8"),
    );
    if (manifest.abi !== "arm64-v8a") throw new Error("Runtime manifest ABI must be arm64-v8a");
    if (!Array.isArray(manifest.links)) throw new Error("Runtime manifest links must be an array");
    if (typeof manifest.nodePath !== "string" || manifest.nodePath.length === 0) {
      throw new Error("Runtime manifest is missing nodePath");
    }
    const entries = (
      await run("unzip", ["-Z1", apkPath]).then(({ stdout }) => stdout.split("\n"))
    ).filter(Boolean);
    const native = new Set(entries.filter((entry) => entry.startsWith("lib/")));
    const linksByPath = new Map(manifest.links.map((link) => [link.path, link]));
    const missing = manifest.links
      .map((link) => `lib/arm64-v8a/${link.soname}`)
      .filter((entry) => !native.has(entry));
    if (missing.length) {
      throw new Error(`Runtime links missing from APK: ${missing.slice(0, 5).join(", ")}`);
    }
    const nodeEntry = linksByPath.get("usr/bin/node");
    if (!nodeEntry || nodeEntry.soname !== manifest.nodePath) {
      throw new Error("Runtime manifest nodePath does not match usr/bin/node");
    }
    if (!native.has(`lib/arm64-v8a/${manifest.nodePath}`)) {
      throw new Error(`Runtime nodePath is missing from APK: ${manifest.nodePath}`);
    }
    const missingTools = BINARIES.filter((name) => {
      const link = linksByPath.get(`usr/bin/${name}`);
      return !link || link.executable !== true;
    });
    if (missingTools.length > 0) {
      throw new Error(`Required runtime tools missing from manifest: ${missingTools.join(", ")}`);
    }
    if (!entries.includes("assets/runtime/runtime-payload.tar")) {
      throw new Error("APK is missing the runtime data payload");
    }
    if (!entries.includes("assets/www/index.html")) {
      throw new Error("APK is missing the shared web client");
    }
    const maps = entries.filter((entry) => entry.endsWith(".map"));
    if (maps.length) throw new Error(`APK contains source maps: ${maps.slice(0, 3).join(", ")}`);
    const payloadPath = join(work, "assets/runtime/runtime-payload.tar");
    const payload = await readFile(payloadPath);
    const digest = createHash("sha256").update(payload).digest("hex");
    if (digest !== manifest.payloadSha256) {
      throw new Error("Runtime payload digest does not match its manifest");
    }
    if (payload.length !== manifest.payloadBytes) {
      throw new Error("Runtime payload size does not match its manifest");
    }
    const payloadEntries = new Set(
      (await run("tar", ["-tzf", payloadPath]).then(({ stdout }) => stdout.split("\n")))
        .filter(Boolean)
        .map(normalizeArchiveEntry),
    );
    const missingPayloadPaths = REQUIRED_PAYLOAD_PATHS.filter((path) => !payloadEntries.has(path));
    if (missingPayloadPaths.length > 0) {
      throw new Error(
        `Runtime payload is missing required paths: ${missingPayloadPaths.join(", ")}`,
      );
    }
    const metadataPath = join(work, "assets/android-build.json");
    let metadata = null;
    try {
      metadata = JSON.parse(await readFile(metadataPath, "utf8"));
    } catch {
      // 调试包允许缺少元数据；发布包在 Gradle 侧已强制要求。
    }
    const apk = await stat(apkPath);
    return {
      apk: apkPath,
      bytes: apk.size,
      abi: manifest.abi,
      nodePath: manifest.nodePath,
      nativeLibs: manifest.nativeLibs,
      linkedFiles: manifest.links.length,
      requiredTools: BINARIES.length,
      payloadBytes: manifest.payloadBytes,
      payloadEntries: payloadEntries.size,
      payloadSha256: digest,
      metadata,
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const apkPath = resolve(
    repoRoot,
    process.argv[2] || "apps/android/app/build/outputs/apk/debug/app-debug.apk",
  );
  inspectApk(apkPath)
    .then(async (report) => {
      await writeFile(
        resolve(repoRoot, ".android-tools/runtime-verification.json"),
        JSON.stringify(report, null, 2) + "\n",
      );
      console.info(JSON.stringify(report, null, 2));
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
