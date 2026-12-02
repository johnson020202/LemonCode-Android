import assert from "node:assert/strict";
import test from "node:test";
import type { PostUpdateReleaseNotesPayload } from "@lcode/shared";
import {
  createUpdateReleaseNotesCache,
  formatUpdateReleaseDate,
  getLocalizedUpdateReleaseNotes,
  resolveUpdateReleaseNotes,
} from "./updateReleaseNotes.js";

const releaseNotesPayload: PostUpdateReleaseNotesPayload = {
  version: "5.4.7",
  title: "Default title",
  markdown: "Default markdown",
  releaseDate: "2026-12-02T00:00:00.000Z",
  releaseNotesByLocale: {
    "zh-CN": { title: "中文标题", markdown: "中文说明" },
    "en-US": { title: "English title", markdown: "English markdown" },
  },
};

test("localizes release notes with the existing locale fallback", () => {
  assert.deepEqual(getLocalizedUpdateReleaseNotes(releaseNotesPayload, "en-US"), {
    title: "English title",
    markdown: "English markdown",
  });
  assert.deepEqual(
    getLocalizedUpdateReleaseNotes(
      {
        ...releaseNotesPayload,
        releaseNotesByLocale: {
          "zh-CN": { title: "中文标题", markdown: "中文说明" },
        },
      },
      "en-US",
    ),
    { title: "中文标题", markdown: "中文说明" },
  );
  assert.equal(getLocalizedUpdateReleaseNotes(undefined, "en-US"), null);
});

test("formats release dates in UTC and preserves invalid feed values", () => {
  assert.equal(formatUpdateReleaseDate(undefined, "en-US"), null);
  assert.equal(formatUpdateReleaseDate("not-a-date", "en-US"), "not-a-date");
  assert.equal(formatUpdateReleaseDate("2026-12-02T00:00:00.000Z", "en-US"), "December 2, 2026");
});

test("bounds the shared release notes cache to eight entries", () => {
  const cache = createUpdateReleaseNotesCache();
  for (let index = 0; index < 8; index += 1) {
    cache.set(`en-US:5.4.${index}`, {
      releaseDateLabel: null,
      releaseNotes: { title: `Title ${index}`, markdown: `Markdown ${index}` },
    });
  }

  cache.set("en-US:5.4.8", {
    releaseDateLabel: null,
    releaseNotes: { title: "Title 8", markdown: "Markdown 8" },
  });

  assert.equal(cache.get("en-US:5.4.0"), undefined);
  assert.equal(cache.get("en-US:5.4.1")?.releaseNotes.markdown, "Markdown 1");
  assert.equal(cache.get("en-US:5.4.8")?.releaseNotes.markdown, "Markdown 8");
});

test("restores missing ready notes by locale and version while hiding downloading notes", () => {
  const cache = createUpdateReleaseNotesCache();
  cache.set("en-US:5.4.7", {
    releaseDateLabel: "December 2, 2026",
    releaseNotes: { title: "Cached title", markdown: "Cached markdown" },
  });

  const restored = resolveUpdateReleaseNotes({
    releaseNotesPayload: undefined,
    displayVersion: "5.4.7",
    locale: "en-US",
    cache,
  });
  assert.equal(restored.releaseNotes?.markdown, "Cached markdown");
  assert.equal(restored.releaseDateLabel, "December 2, 2026");

  const otherLocale = resolveUpdateReleaseNotes({
    releaseNotesPayload: undefined,
    displayVersion: "5.4.7",
    locale: "zh-CN",
    cache,
  });
  assert.equal(otherLocale.releaseNotes, null);
  assert.equal(otherLocale.releaseDateLabel, null);

  const downloading = resolveUpdateReleaseNotes({
    releaseNotesPayload,
    displayVersion: "5.4.7",
    locale: "en-US",
    hidden: true,
    cache,
  });
  assert.equal(downloading.releaseNotes, null);
  assert.equal(downloading.releaseDateLabel, "December 2, 2026");
});
