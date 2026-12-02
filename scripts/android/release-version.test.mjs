import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = resolve(import.meta.dirname, "../..");

async function resolveVersionScript() {
  const workflow = await readFile(resolve(root, ".github/workflows/android-release.yml"), "utf8");
  const match = workflow.match(
    /      - name: Resolve version\n[\s\S]*?        run: \|\n([\s\S]*?)(?=      - name: Install locked dependencies)/u,
  );
  assert.ok(match, "Release workflow must contain the Resolve version script");
  return match[1]
    .split("\n")
    .map((line) => line.replace(/^          /u, ""))
    .join("\n");
}

async function resolveTag(tag) {
  const work = await mkdtemp(join(tmpdir(), "lemon-android-version-"));
  try {
    const script = join(work, "resolve.sh");
    const output = join(work, "github-output");
    await writeFile(script, await resolveVersionScript());
    await run("bash", ["-e", "-o", "pipefail", script], {
      cwd: work,
      env: {
        ...process.env,
        GITHUB_REF_TYPE: "tag",
        GITHUB_REF_NAME: tag,
        GITHUB_OUTPUT: output,
        INPUT_NAME: "",
        INPUT_CODE: "",
      },
    });
    const values = Object.fromEntries(
      (await readFile(output, "utf8"))
        .trim()
        .split("\n")
        .map((line) => {
          const separator = line.indexOf("=");
          return [line.slice(0, separator), line.slice(separator + 1)];
        }),
    );
    return values;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

test("four-part tags produce a versionCode above the current 50408 default", async () => {
  const version = await resolveTag("android-v5.4.6.1");
  assert.equal(version.name, "5.4.6.1");
  assert.equal(version.code, "5040601");
  assert.ok(Number(version.code) > 50408);
});

test("three-part and four-part tag codes increase monotonically", async () => {
  const tags = [
    "android-v0.1.9",
    "android-v0.1.10",
    "android-v5.4.6",
    "android-v5.4.6.1",
    "android-v5.4.6.2",
    "android-v5.4.7",
    "android-v5.5.0",
    "android-v6.0.0",
  ];
  const codes = [];
  for (const tag of tags) codes.push(Number((await resolveTag(tag)).code));
  for (let index = 1; index < codes.length; index += 1) {
    assert.ok(codes[index] > codes[index - 1], `${tags[index]} must exceed ${tags[index - 1]}`);
  }
});

for (const tag of [
  "android-v5.4",
  "android-v5.4.x",
  "android-v5.4.6.0",
  "android-v05.4.6",
  "android-v5.04.6",
  "android-v5.4.6.1.2",
  "android-v5.100.0",
  "android-v5.4.100",
  "android-v5.4.6.100",
]) {
  test(`rejects invalid or ambiguous tag ${tag}`, async () => {
    await assert.rejects(resolveTag(tag), /Invalid Android release version/u);
  });
}
