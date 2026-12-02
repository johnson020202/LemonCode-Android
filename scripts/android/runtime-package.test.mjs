import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { BINARIES, buildAndroidRuntime } from "./build-runtime-package.mjs";
import { packageRuntimeForApk } from "./package-runtime.mjs";

async function put(root, path, contents = "fixture\n") {
  const target = join(root, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, contents);
}

async function termuxFixture() {
  const root = await mkdtemp(join(tmpdir(), "lemon-android-runtime-"));
  for (const name of BINARIES) {
    await put(root, `.android-tools/termux-usr/bin/${name}`, name);
  }
  await put(root, ".android-tools/termux-usr/lib/libnode.so", "libnode");
  await put(root, ".android-tools/termux-usr/etc/tls/cert.pem", "certificate");
  await put(root, ".android-tools/termux-usr/libexec/rmt", "rmt");
  return root;
}

async function packagingFixture() {
  const root = await mkdtemp(join(tmpdir(), "lemon-android-packaging-"));
  for (const path of [
    ".android-tools/android-runtime/usr/bin/node",
    ".android-tools/android-runtime/usr/bin/bash",
    ".android-tools/android-runtime/usr/lib/libnode.so",
    ".android-tools/android-runtime/usr/etc/tls/cert.pem",
    ".android-tools/android-runtime/usr/libexec/rmt",
    ".android-tools/runtime-bundle/entry-http.mjs",
    ".android-tools/runtime-bundle/lcode-builtin.json",
    "apps/lcode-cli/packages/cli/dist/lcode.cjs",
    "apps/android/app/src/main/assets/www/index.html",
    "apps/lcode-cli/packages/node-repl-host/index.js",
    "apps/lcode-cli/packages/browser-use-plugin/index.js",
    "apps/lcode-cli/packages/lemon-workflow-plugin/index.js",
    "apps/lcode-cli/packages/lcode-cua-plugin/index.js",
    "config/builtin-plugins/lcode-guide-plugin/index.js",
    "config/builtin-plugins/plugin-creator-plugin/index.js",
    "config/builtin-plugins/skill-creator-plugin/index.js",
    "config/builtin-plugins/lemon-video-studio-plugin/index.js",
  ]) {
    await put(root, path);
  }
  return root;
}

test("builds the reduced runtime only when every required input exists", async () => {
  const root = await termuxFixture();
  try {
    const runtime = await buildAndroidRuntime({ root });
    assert.deepEqual(runtime.binaries, BINARIES);
    assert.deepEqual(runtime.missingBinaries, []);
    const manifest = JSON.parse(
      await readFile(join(root, ".android-tools/android-runtime/runtime.json"), "utf8"),
    );
    assert.deepEqual(manifest.binaries, BINARIES);
    assert.ok(manifest.files >= BINARIES.length + 3);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

for (const [label, path] of [
  ["binary", ".android-tools/termux-usr/bin/node"],
  ["lib directory", ".android-tools/termux-usr/lib"],
  ["etc directory", ".android-tools/termux-usr/etc"],
  ["libexec file", ".android-tools/termux-usr/libexec/rmt"],
  ["CA certificate", ".android-tools/termux-usr/etc/tls/cert.pem"],
]) {
  test(`fails closed when the runtime ${label} is missing`, async () => {
    const root = await termuxFixture();
    try {
      await rm(join(root, path), { recursive: true, force: true });
      await assert.rejects(
        buildAndroidRuntime({ root }),
        /Missing required Android runtime inputs/u,
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}

test("packages a complete runtime and records a concrete nodePath", async () => {
  const root = await packagingFixture();
  try {
    const manifest = await packageRuntimeForApk({ root });
    assert.equal(manifest.nodePath, "libusr_bin_node_bin.so");
    assert.ok(
      manifest.links.some(
        (link) => link.path === "usr/bin/node" && link.soname === manifest.nodePath,
      ),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

for (const [label, path] of [
  ["lib directory", ".android-tools/android-runtime/usr/lib"],
  ["etc directory", ".android-tools/android-runtime/usr/etc"],
  ["libexec directory", ".android-tools/android-runtime/usr/libexec"],
  ["runtime bundle", ".android-tools/runtime-bundle"],
  ["server entry", ".android-tools/runtime-bundle/entry-http.mjs"],
  ["agent bundle", "apps/lcode-cli/packages/cli/dist/lcode.cjs"],
  ["shared web directory", "apps/android/app/src/main/assets/www"],
  ["shared web entry", "apps/android/app/src/main/assets/www/index.html"],
  ["node binary", ".android-tools/android-runtime/usr/bin/node"],
]) {
  test(`fails closed when packaging input ${label} is missing`, async () => {
    const root = await packagingFixture();
    try {
      await rm(join(root, path), { recursive: true, force: true });
      await assert.rejects(
        packageRuntimeForApk({ root }),
        /Missing required Android packaging input/u,
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}
