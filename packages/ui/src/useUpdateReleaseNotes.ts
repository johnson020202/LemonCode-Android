import { useEffect } from "react";
import type { Locale, PostUpdateReleaseNotesPayload } from "@lcode/shared";
import { resolveUpdateReleaseNotes, updateReleaseNotesCache } from "@/updateReleaseNotes.js";

export function useUpdateReleaseNotes({
  releaseNotesPayload,
  displayVersion,
  locale,
  hidden = false,
}: {
  releaseNotesPayload: PostUpdateReleaseNotesPayload | undefined;
  displayVersion: string | null;
  locale: Locale;
  hidden?: boolean;
}) {
  const {
    cacheKey,
    localizedUpdateReleaseNotes,
    formattedReleaseDate,
    releaseNotes,
    releaseDateLabel,
  } = resolveUpdateReleaseNotes({
    releaseNotesPayload,
    displayVersion,
    locale,
    hidden,
  });

  useEffect(() => {
    if (!cacheKey || !localizedUpdateReleaseNotes) {
      return;
    }

    // 下载中会隐藏更新日志，但完成事件在部分平台只稳定带 version。
    // 两个更新入口仍持续写入共享缓存，ready 状态缺少 notes 时才能恢复。
    updateReleaseNotesCache.set(cacheKey, {
      releaseDateLabel: formattedReleaseDate,
      releaseNotes: localizedUpdateReleaseNotes,
    });
  }, [cacheKey, formattedReleaseDate, localizedUpdateReleaseNotes]);

  return {
    releaseNotes,
    releaseDateLabel,
  };
}
