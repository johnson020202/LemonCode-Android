import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("usage enterprise products are requested only while the usage section is active", async () => {
  const source = await readFile(new URL("./SettingsPage.tsx", import.meta.url), "utf8");
  const calls = [
    ...source.matchAll(
      /const usage(?:Bigmodel|Zai)EnterpriseProducts = useEnterpriseCodingPlanProducts\(\{([\s\S]*?)\n  \}\);/g,
    ),
  ];

  assert.equal(calls.length, 2);
  for (const [, options] of calls) {
    assert.ok(options);
    assert.match(options, /enabled:\s*activeSection === "usage" &&/);
  }
});
