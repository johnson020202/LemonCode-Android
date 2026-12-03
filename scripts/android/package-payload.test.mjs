import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import {
  WEB_LEGAL_FILES,
  SERVER_CLI_PLUGINS,
  SERVER_EXTRA_PLUGINS,
} from "./runtime-package-contract.mjs";
import { inspectApk } from "./verify-apk.mjs";

const run = promisify(execFile);

async function applicationFixture(t, { missing, extra, duplicate, invalidDigest } = {}) {
  const work = await mkdtemp(join(tmpdir(), "android-apk-test-"));
  t.after(() => rm(work, { recursive: true, force: true }));
  const payload = join(work, "payload");
  const apkRoot = join(work, "tree");
  const apk = join(work, "test.apk");

  async function put(root, path, contents = "fixture") {
    if (path === missing) return;
    const dest = join(root, path);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, contents);
  }

  await put(
    payload,
    "server/www/index.html",
    '<html><script type="module" src="/assets/client.js"></script><link href="./assets/style.css" rel="stylesheet"></html>',
  );
  await put(payload, "server/www/assets/client.js");
  await put(payload, "server/www/assets/style.css");
  await put(payload, "server/entry-http.mjs");
  await put(payload, "server/lcode.cjs");
  for (const name of WEB_LEGAL_FILES) await put(payload, `server/www/legal/${name}`);
  for (const name of [...SERVER_CLI_PLUGINS, ...SERVER_EXTRA_PLUGINS]) {
    await put(payload, `server/packages/${name}/.lcode-plugin/plugin.json`);
  }
  if (extra) await put(payload, extra);
  if (duplicate) await put(apkRoot, "assets/www/index.html", "<html>unused</html>");

  const packageTar = join(apkRoot, "assets/runtime/runtime-payload.tar");
  await mkdir(dirname(packageTar), { recursive: true });
  await run("tar", ["-czf", packageTar, "-C", payload, "."]);
  const payloadBytes = await readFile(packageTar);
  const soname = "libnode_bin.so";
  await put(apkRoot, `lib/arm64-v8a/${soname}`);
  await put(
    apkRoot,
    "assets/runtime/runtime-manifest.json",
    JSON.stringify({
      abi: "arm64-v8a",
      nativeLibs: 1,
      links: [{ soname }],
      payloadBytes: payloadBytes.length,
      payloadSha256: invalidDigest
        ? "bad"
        : createHash("sha256").update(payloadBytes).digest("hex"),
    }),
  );
  await run("zip", ["-qr", apk, "."], { cwd: apkRoot });
  return apk;
}

test("accepts an APK with one served frontend, legal files, Agent and built-in plugins", async (t) => {
  const result = await inspectApk(await applicationFixture(t));
  assert.equal(result.webEntryAssets, 2);
});

test("rejects broken served APKs even when a complete-looking top-level frontend is present", async (t) => {
  for (const [description, options, expected] of [
    ["legacy duplicate", { duplicate: true }, /duplicate.*Web/iu],
    ["missing index", { missing: "server/www/index.html" }, /server\/www\/index.html/u],
    ["missing JavaScript", { missing: "server/www/assets/client.js" }, /assets\/client.js/u],
    ["missing CSS", { missing: "server/www/assets/style.css" }, /assets\/style.css/u],
    ["missing legal files", { missing: "server/www/legal/LICENSE" }, /legal\/LICENSE/u],
    ["missing Agent", { missing: "server/lcode.cjs" }, /lcode.cjs/u],
    [
      "missing plugin",
      { missing: "server/packages/lcode-guide-plugin/.lcode-plugin/plugin.json" },
      /lcode-guide-plugin/u,
    ],
    ["source map in payload", { extra: "server/www/assets/client.js.map" }, /source maps/u],
    ["mismatched digest", { invalidDigest: true }, /digest/u],
  ]) {
    await t.test(description, async (caseTest) => {
      await assert.rejects(inspectApk(await applicationFixture(caseTest, options)), expected);
    });
  }
});
