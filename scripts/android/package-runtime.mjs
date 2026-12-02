// 把精简后的 Android 运行时组装进 APK：
// - 可执行文件与共享库放入 jniLibs/arm64-v8a/lib*.so：Android 只允许从 nativeLibraryDir
//   执行随包二进制，且安装器只会解压 lib*.so；
// - 其余数据文件打入 assets/runtime-payload.tar（安装后解压到应用私有目录）；
// - 生成 manifest，供原生层建立"名称 → 原生库"的符号链接，保持 ELF SONAME 可解析。
// 不在此脚本内下载任何内容：输入必须是已校验的 .android-tools/android-runtime。
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { BINARIES } from "./fetch-runtime.mjs";

const run = promisify(execFile);
const repoRoot = resolve(import.meta.dirname, "../..");

export const CLI_BUILTIN_PLUGINS = [
  "node-repl-host",
  "browser-use-plugin",
  "lemon-workflow-plugin",
  "lcode-cua-plugin",
];

export const EXTRA_BUILTIN_PLUGINS = [
  "lcode-guide-plugin",
  "plugin-creator-plugin",
  "skill-creator-plugin",
  "lemon-video-studio-plugin",
];

function encodedName(path) {
  // 扁平化到 nativeLibraryDir，文件名必须保持 lib*.so，且只含安全字符。
  return `lib${path.replace(/[^A-Za-z0-9]+/gu, "_")}_bin.so`;
}

async function pathExists(path) {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
    throw error;
  }
}

async function assertFile(path) {
  let info;
  try {
    info = await stat(path);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") {
      throw new Error(`Missing required Android packaging input: ${path}`);
    }
    throw error;
  }
  if (!info.isFile()) throw new Error(`Required Android packaging input is not a file: ${path}`);
}

async function assertDirectory(path) {
  let info;
  try {
    info = await stat(path);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") {
      throw new Error(`Missing required Android packaging input: ${path}`);
    }
    throw error;
  }
  if (!info.isDirectory()) {
    throw new Error(`Required Android packaging input is not a directory: ${path}`);
  }
}

async function assertPackagingInputs({ root, usr, runtimeBundle, lcodeBundle, wwwDir }) {
  for (const path of [
    join(usr, "bin"),
    join(usr, "lib"),
    join(usr, "etc"),
    join(usr, "libexec"),
    runtimeBundle,
    wwwDir,
    ...CLI_BUILTIN_PLUGINS.map((name) => resolve(root, "apps/lcode-cli/packages", name)),
    ...EXTRA_BUILTIN_PLUGINS.map((name) => resolve(root, "config/builtin-plugins", name)),
  ]) {
    await assertDirectory(path);
  }
  for (const path of [
    ...BINARIES.map((name) => join(usr, "bin", name)),
    join(usr, "etc/tls/cert.pem"),
    join(usr, "libexec/rmt"),
    join(runtimeBundle, "entry-http.mjs"),
    join(runtimeBundle, "lcode-builtin.json"),
    lcodeBundle,
    join(wwwDir, "index.html"),
  ]) {
    await assertFile(path);
  }
}

/**
 * 同文件系统原子替换多个输出目录：全部新产物先在临时目录构建完成，
 * 再逐项备份并替换；任一步失败立即回滚已替换项，保证旧合法产物不被破坏。
 */
async function swapDirectoriesAtomically(pairs) {
  const backups = [];
  const replaced = [];
  try {
    for (const { target, staged } of pairs) {
      await mkdir(dirname(target), { recursive: true });
      let backup = null;
      if (await pathExists(target)) {
        backup = `${target}.bak-${process.pid}-${Date.now()}`;
        await rename(target, backup);
        backups.push({ target, backup });
      }
      await rename(staged, target);
      replaced.push({ target, backup });
    }
    for (const { backup } of backups) {
      await rm(backup, { recursive: true, force: true });
    }
  } catch (error) {
    for (const { target, backup } of replaced.reverse()) {
      await rm(target, { recursive: true, force: true }).catch(() => {});
      if (backup && (await pathExists(backup))) {
        await rename(backup, target).catch(() => {});
      }
    }
    for (const { target, backup } of backups) {
      if (!(await pathExists(target)) && (await pathExists(backup))) {
        await rename(backup, target).catch(() => {});
      }
    }
    throw error;
  }
}

export async function packageRuntimeForApk({ root = repoRoot } = {}) {
  const source = resolve(root, ".android-tools/android-runtime");
  const appDir = resolve(root, "apps/android/app/src/main");
  const jniDir = resolve(appDir, "jniLibs/arm64-v8a");
  const assetsDir = resolve(appDir, "assets/runtime");
  const usr = join(source, "usr");
  const runtimeBundle = resolve(root, ".android-tools/runtime-bundle");
  const lcodeBundle = resolve(root, "apps/lcode-cli/packages/cli/dist/lcode.cjs");
  const wwwDir = resolve(appDir, "assets/www");
  // 先预检所有必需输入，任一缺失立即失败，绝不触碰已有合法产物。
  await assertPackagingInputs({ root, usr, runtimeBundle, lcodeBundle, wwwDir });

  // 在同文件系统下建临时暂存目录，保证 rename 原子且不破坏旧 jniLibs/assets/runtime。
  await mkdir(appDir, { recursive: true });
  const stageRoot = await mkdtemp(join(appDir, ".runtime-stage-"));
  const stagedJniDir = join(stageRoot, "jni-arm64-v8a");
  const stagedAssetsDir = join(stageRoot, "assets-runtime");
  const dataRoot = join(stageRoot, "runtime-data");

  try {
    await mkdir(stagedJniDir, { recursive: true });
    await mkdir(stagedAssetsDir, { recursive: true });
    await mkdir(dataRoot, { recursive: true });

    const entries = await readdir(join(usr, "bin"));
    const libEntries = await readdir(join(usr, "lib"));

    // 判定可执行/库文件：bin/ 下全部，lib/ 下 .so 及符号链接目标。
    const nativeFiles = [];
    const binaryMap = [];
    for (const name of entries) {
      const full = join(usr, "bin", name);
      const info = await stat(full);
      if (!info.isFile()) continue;
      const so = encodedName(`usr/bin/${name}`);
      await cp(full, join(stagedJniDir, so), { dereference: true });
      nativeFiles.push(so);
      binaryMap.push({ path: `usr/bin/${name}`, soname: so, executable: true });
    }
    for (const name of libEntries) {
      const full = join(usr, "lib", name);
      const info = await stat(full);
      if (!info.isFile()) continue;
      const so = encodedName(`usr/lib/${name}`);
      await cp(full, join(stagedJniDir, so), { dereference: true });
      nativeFiles.push(so);
      binaryMap.push({ path: `usr/lib/${name}`, soname: so, executable: false });
    }

    // 数据文件（libexec / provider 配置等）打进 tar，由原生层解压。
    for (const name of await readdir(usr)) {
      // bin/lib 以 jniLibs 分发；etc/libexec 单独放进 usr/ 下。
      if (name === "bin" || name === "lib" || name === "etc" || name === "libexec") continue;
      await cp(join(usr, name), join(dataRoot, name), { recursive: true, dereference: true });
    }
    // 数据包结构必须与 AndroidRuntime 的读取路径一致：usr/etc、usr/libexec。
    await mkdir(join(dataRoot, "usr"), { recursive: true });
    for (const name of ["etc", "libexec"]) {
      await cp(join(usr, name), join(dataRoot, "usr", name), {
        recursive: true,
        dereference: true,
      });
    }
    await cp(runtimeBundle, join(dataRoot, "server"), { recursive: true });
    await cp(lcodeBundle, join(dataRoot, "server/lcode.cjs"));
    // 随包分发官方内置插件（与桌面端 resources/glm/packages/* 对齐），使手机本地 lcode.cjs
    // 启动时通过 entrypointDir()/packages/*-plugin 直接完成 seed，无需联网拉取。
    const serverPackagesDir = join(dataRoot, "server/packages");
    await mkdir(serverPackagesDir, { recursive: true });
    for (const cliPlugin of CLI_BUILTIN_PLUGINS) {
      await cp(
        resolve(root, "apps/lcode-cli/packages", cliPlugin),
        join(serverPackagesDir, cliPlugin),
        {
          recursive: true,
          filter: (src) => !src.includes("/node_modules") && !src.endsWith(".DS_Store"),
        },
      );
    }
    for (const extraPlugin of EXTRA_BUILTIN_PLUGINS) {
      await cp(
        resolve(root, "config/builtin-plugins", extraPlugin),
        join(serverPackagesDir, extraPlugin),
        {
          recursive: true,
          filter: (src) => !src.includes("/node_modules") && !src.endsWith(".DS_Store"),
        },
      );
    }
    await cp(wwwDir, join(dataRoot, "server/www"), { recursive: true });
    await run("tar", ["-czf", join(stagedAssetsDir, "runtime-payload.tar"), "-C", dataRoot, "."]);

    const nodeEntry = binaryMap.find((entry) => entry.path === "usr/bin/node");
    if (!nodeEntry) {
      throw new Error("Runtime manifest nodePath is missing: usr/bin/node was not packaged");
    }
    const payload = await readFile(join(stagedAssetsDir, "runtime-payload.tar"));
    const manifest = {
      schemaVersion: 1,
      abi: "arm64-v8a",
      nodePath: nodeEntry.soname,
      // 原生层据此建立符号链接，使 LD_LIBRARY_PATH 与 SONAME 契约成立。
      links: binaryMap,
      payloadBytes: payload.length,
      payloadSha256: createHash("sha256").update(payload).digest("hex"),
      nativeLibs: nativeFiles.length,
    };
    await writeFile(
      join(stagedAssetsDir, "runtime-manifest.json"),
      JSON.stringify(manifest, null, 2) + "\n",
    );

    await swapDirectoriesAtomically([
      { target: jniDir, staged: stagedJniDir },
      { target: assetsDir, staged: stagedAssetsDir },
    ]);
    return manifest;
  } finally {
    await rm(stageRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  packageRuntimeForApk()
    .then((manifest) =>
      console.info(
        `Android runtime packaged: ${manifest.nativeLibs} libs, payload ${manifest.payloadBytes} bytes`,
      ),
    )
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
