import type { Locale, PostUpdateReleaseNotesPayload } from "@lcode/shared";

export type LocalizedUpdateReleaseNotes = {
  title: string;
  markdown: string;
};

export function getLocalizedUpdateReleaseNotes(
  payload: PostUpdateReleaseNotesPayload | undefined,
  locale: Locale,
): LocalizedUpdateReleaseNotes | null {
  if (!payload) {
    return null;
  }

  const defaultReleaseNotes = {
    title: payload.title,
    markdown: payload.markdown,
  };

  return (
    payload.releaseNotesByLocale?.[locale] ??
    (locale === "zh-CN"
      ? defaultReleaseNotes
      : (payload.releaseNotesByLocale?.["zh-CN"] ?? defaultReleaseNotes))
  );
}

export function formatUpdateReleaseDate(
  releaseDate: string | undefined,
  locale: Locale,
): string | null {
  if (!releaseDate) {
    return null;
  }

  const date = new Date(releaseDate);
  if (Number.isNaN(date.getTime())) {
    return releaseDate;
  }

  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
    // update feed 的 releaseDate 通常是 UTC 零点。按用户本地时区格式化会让
    // 美洲等时区显示成前一天，hover 中只展示发布日期时应保持 feed 日期稳定。
    timeZone: "UTC",
  }).format(date);
}

export type UpdateReleaseNotesCacheEntry = {
  releaseDateLabel: string | null;
  releaseNotes: LocalizedUpdateReleaseNotes;
};

export type UpdateReleaseNotesCache = {
  get: (key: string) => UpdateReleaseNotesCacheEntry | undefined;
  set: (key: string, entry: UpdateReleaseNotesCacheEntry) => void;
  clear: () => void;
};

export function createUpdateReleaseNotesCache(maxEntries = 8): UpdateReleaseNotesCache {
  const entries = new Map<string, UpdateReleaseNotesCacheEntry>();

  return {
    get(key) {
      return entries.get(key);
    },
    set(key, entry) {
      entries.set(key, entry);
      if (entries.size <= maxEntries) {
        return;
      }
      const oldestCacheKey = entries.keys().next().value;
      if (oldestCacheKey !== undefined) {
        entries.delete(oldestCacheKey);
      }
    },
    clear() {
      entries.clear();
    },
  };
}

// 更新入口与独立更新窗口共用同一份缓存；窗口只拿到 version 时也能恢复说明。
export const updateReleaseNotesCache = createUpdateReleaseNotesCache();

export type UpdateReleaseNotesResolution = {
  cacheKey: string | null;
  localizedUpdateReleaseNotes: LocalizedUpdateReleaseNotes | null;
  formattedReleaseDate: string | null;
  releaseNotes: LocalizedUpdateReleaseNotes | null;
  releaseDateLabel: string | null;
};

export function resolveUpdateReleaseNotes({
  releaseNotesPayload,
  displayVersion,
  locale,
  hidden = false,
  cache = updateReleaseNotesCache,
}: {
  releaseNotesPayload: PostUpdateReleaseNotesPayload | undefined;
  displayVersion: string | null;
  locale: Locale;
  hidden?: boolean;
  cache?: UpdateReleaseNotesCache;
}): UpdateReleaseNotesResolution {
  const localizedUpdateReleaseNotes = getLocalizedUpdateReleaseNotes(releaseNotesPayload, locale);
  const formattedReleaseDate = formatUpdateReleaseDate(releaseNotesPayload?.releaseDate, locale);
  const cacheKey = displayVersion ? `${locale}:${displayVersion}` : null;
  const cachedReleaseNotes = cacheKey ? cache.get(cacheKey) : undefined;

  return {
    cacheKey,
    localizedUpdateReleaseNotes,
    formattedReleaseDate,
    releaseNotes: hidden
      ? null
      : (localizedUpdateReleaseNotes ?? cachedReleaseNotes?.releaseNotes ?? null),
    releaseDateLabel: formattedReleaseDate ?? cachedReleaseNotes?.releaseDateLabel ?? null,
  };
}
