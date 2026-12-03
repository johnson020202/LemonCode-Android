import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative: string) => readFile(new URL(relative, import.meta.url), "utf8");

test("automation custom repeat dialog stays inside the phone viewport", async () => {
  const source = await read("./settings/AutomationEditView.tsx");
  assert.match(source, /w-\[min\(400px,calc\(100vw-1rem\)\)\]/);
  assert.doesNotMatch(source, /className="[^"]*\bw-\[400px\]/);
  assert.match(source, /max-h-\[calc\(100dvh-2rem\)\]/);
});

test("onboarding wizard body scrolls instead of clipping on short screens", async () => {
  const source = await read("./onboarding/OnboardingDialogParts.tsx");
  assert.match(source, /h-\[calc\(100dvh-2rem\)\]/);
  assert.match(source, /flex-1 flex-col gap-5 overflow-y-auto overscroll-contain/);
  assert.match(source, /\[@media\(min-height:40rem\)\]:overflow-y-auto/);
});

test("data base dir control does not force 320px on narrow screens", async () => {
  const source = await read("./settings/DataBaseDirControl.tsx");
  assert.match(source, /w-full max-w-\[320px\]/);
  assert.doesNotMatch(source, /flex w-\[320px\]/);
});
