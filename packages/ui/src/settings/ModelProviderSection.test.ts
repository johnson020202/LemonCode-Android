import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("model provider refresh keeps the helper contract without a write-only token", async () => {
  const source = await readFile(new URL("./ModelProviderSection.tsx", import.meta.url), "utf8");

  assert.doesNotMatch(source, /codingPlanProductsRefreshToken/i);
  assert.doesNotMatch(source, /refreshCodingPlanProducts\(\)/);
  assert.match(
    source,
    /refreshModelProviderPanelAfterAuthChange\(\{[\s\S]*?refreshCodingPlanProducts,\s*refreshPurchaseTokenState:/,
  );
});
