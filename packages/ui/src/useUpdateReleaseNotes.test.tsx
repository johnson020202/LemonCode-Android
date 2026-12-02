import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Locale, PostUpdateReleaseNotesPayload } from "@lcode/shared";
import { updateReleaseNotesCache } from "./updateReleaseNotes.js";
import { useUpdateReleaseNotes } from "./useUpdateReleaseNotes.js";

function ReleaseNotesProbe({
  releaseNotesPayload,
  displayVersion,
  locale,
  hidden,
}: {
  releaseNotesPayload: PostUpdateReleaseNotesPayload | undefined;
  displayVersion: string | null;
  locale: Locale;
  hidden?: boolean;
}) {
  const { releaseNotes, releaseDateLabel } = useUpdateReleaseNotes({
    releaseNotesPayload,
    displayVersion,
    locale,
    hidden,
  });

  return <span>{`${releaseNotes?.markdown ?? "none"}|${releaseDateLabel ?? "no-date"}`}</span>;
}

test("the shared hook restores cached notes for a ready state without a payload", () => {
  updateReleaseNotesCache.clear();
  updateReleaseNotesCache.set("en-US:5.4.7", {
    releaseDateLabel: "December 2, 2026",
    releaseNotes: { title: "Cached title", markdown: "cached markdown" },
  });

  const markup = renderToStaticMarkup(
    <ReleaseNotesProbe releaseNotesPayload={undefined} displayVersion="5.4.7" locale="en-US" />,
  );

  assert.match(markup, /cached markdown/);
  assert.match(markup, /December 2, 2026/);
  updateReleaseNotesCache.clear();
});

test("the shared hook hides notes during download without losing the date label", () => {
  updateReleaseNotesCache.clear();
  const markup = renderToStaticMarkup(
    <ReleaseNotesProbe
      releaseNotesPayload={{
        version: "5.4.7",
        title: "Fresh title",
        markdown: "fresh markdown",
        releaseDate: "2026-12-02T00:00:00.000Z",
      }}
      displayVersion="5.4.7"
      locale="en-US"
      hidden
    />,
  );

  assert.match(markup, /none/);
  assert.doesNotMatch(markup, /fresh markdown/);
  assert.match(markup, /December 2, 2026/);
});

test("the shared hook does not restore notes across locale keys", () => {
  updateReleaseNotesCache.clear();
  updateReleaseNotesCache.set("en-US:5.4.7", {
    releaseDateLabel: "December 2, 2026",
    releaseNotes: { title: "Cached title", markdown: "cached markdown" },
  });

  const markup = renderToStaticMarkup(
    <ReleaseNotesProbe releaseNotesPayload={undefined} displayVersion="5.4.7" locale="zh-CN" />,
  );

  assert.match(markup, /none\|no-date/);
  updateReleaseNotesCache.clear();
});
