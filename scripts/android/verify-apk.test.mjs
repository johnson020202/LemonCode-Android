import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { BINARIES } from "./build-runtime-package.mjs";
import { inspectApk, REQUIRED_PAYLOAD_PATHS } from "./verify-apk.mjs";

const run = promisify(execFile);

function encodedName(path) {
  return `lib${path.replace(/[^A-Za-z0-9]+/gu, "_")}_bin.so`;
}

async function put(root, path, contents = "fixture\n") {
  const target = join(root, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, contents);
}

async function createApkFixture({
  omitPayloadPath,
  omitTool,
  omitNodePath = false,
  omitNodeNative = false,
  omitSharedWeb = false,
  nodePath,
} = {}) {
  const root = await mkdtemp(join(tmpdir(), "lemon-android-apk-"));
  const stage = join(root, "apk");
  const payloadRoot = join(root, "payload");
  for (const path of REQUIRED_PAYLOAD_PATHS) {
    if (path !== omitPayloadPath) await put(payloadRoot, path, path);
  }

  const payloadTar = join(stage, "assets/runtime/runtime-payload.tar");
  await mkdir(dirname(payloadTar), { recursive: true });
  await run("tar", ["-czf", payloadTar, "-C", payloadRoot, "."]);
  const payload = await readFile(payloadTar);
  const links = BINARIES.filter((name) => name !== omitTool).map((name) => ({
    path: `usr/bin/${name}`,
    soname: encodedName(`usr/bin/${name}`),
    executable: true,
  }));
  links.push({
    path: "usr/lib/libnode.so",
    soname: encodedName("usr/lib/libnode.so"),
    executable: false,
  });
  const manifest = {
    schemaVersion: 1,
    abi: "arm64-v8a",
    links,
    payloadBytes: payload.length,
    payloadSha256: createHash("sha256").update(payload).digest("hex"),
    nativeLibs: links.length,
  };
  if (!omitNodePath) manifest.nodePath = nodePath ?? encodedName("usr/bin/node");
  await put(stage, "assets/runtime/runtime-manifest.json", JSON.stringify(manifest));
  if (!omitSharedWeb) await put(stage, "assets/www/index.html", "<html>fixture</html>");
  for (const link of links) {
    if (omitNodeNative && link.path === "usr/bin/node") continue;
    await put(stage, `lib/arm64-v8a/${link.soname}`, link.path);
  }

  const apk = join(root, "fixture.apk");
  await run("zip", ["-qr", apk, "."], { cwd: stage });
  return { root, apk };
}

async function withApkFixture(options, action) {
  const { root, apk } = await createApkFixture(options);
  try {
    return await action(apk);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("accepts an APK with the required runtime, tools, and payload paths", async () => {
  await withApkFixture({}, async (apk) => {
    const report = await inspectApk(apk);
    assert.equal(report.nodePath, encodedName("usr/bin/node"));
    assert.equal(report.requiredTools, BINARIES.length);
    assert.ok(report.payloadEntries >= REQUIRED_PAYLOAD_PATHS.length);
  });
});

test("rejects a manifest without nodePath", async () => {
  await withApkFixture({ omitNodePath: true }, async (apk) => {
    await assert.rejects(inspectApk(apk), /missing nodePath/u);
  });
});

test("rejects a nodePath whose native library is absent", async () => {
  await withApkFixture({ omitNodeNative: true }, async (apk) => {
    await assert.rejects(inspectApk(apk), /Runtime links missing|nodePath/u);
  });
});

test("rejects a nodePath that does not match the node link", async () => {
  await withApkFixture({ nodePath: "libmissing_bin.so" }, async (apk) => {
    await assert.rejects(inspectApk(apk), /nodePath/u);
  });
});

test("rejects a manifest without the required tool set", async () => {
  await withApkFixture({ omitTool: "git" }, async (apk) => {
    await assert.rejects(inspectApk(apk), /Required runtime tools missing from manifest: git/u);
  });
});

for (const path of REQUIRED_PAYLOAD_PATHS) {
  test(`rejects a payload missing ${path}`, async () => {
    await withApkFixture({ omitPayloadPath: path }, async (apk) => {
      await assert.rejects(inspectApk(apk), /Runtime payload is missing required paths/u);
    });
  });
}

test("rejects an APK without the shared web entry", async () => {
  await withApkFixture({ omitSharedWeb: true }, async (apk) => {
    await assert.rejects(inspectApk(apk), /missing the shared web client/u);
  });
});
