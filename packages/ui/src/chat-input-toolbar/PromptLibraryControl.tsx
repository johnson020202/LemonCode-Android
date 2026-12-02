import { BookMarked, Plus, Trash2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";

export interface PromptLibraryItem {
  id: string;
  title: string;
  content: string;
  builtin?: boolean;
}

const STORAGE_KEY = "lcode-prompt-library-items";

const BUILTIN_PROMPTS_ZH: readonly PromptLibraryItem[] = [
  {
    id: "builtin-review",
    title: "代码审查与隐患排查",
    content: "请审查当前改动，重点检查边界条件、错误处理、并发竞争与安全隐患，并给出最小修复建议。",
    builtin: true,
  },
  {
    id: "builtin-debug",
    title: "定位并修复报错",
    content: "请分析当前报错的根因，给出复现路径与最小可验证的修复方案，并运行相关测试确认通过。",
    builtin: true,
  },
  {
    id: "builtin-test",
    title: "补充单元测试",
    content: "请为最近修改的核心逻辑补充覆盖正常与异常边界的单元测试，并执行测试验证全部通过。",
    builtin: true,
  },
  {
    id: "builtin-summary",
    title: "总结当前进度",
    content: "请用简明列表总结当前已完成改动、验证结果以及剩余待办事项。",
    builtin: true,
  },
];

const BUILTIN_PROMPTS_EN: readonly PromptLibraryItem[] = [
  {
    id: "builtin-review",
    title: "Code review",
    content:
      "Review the current changes focusing on edge cases, error handling, concurrency, and security risks.",
    builtin: true,
  },
  {
    id: "builtin-debug",
    title: "Root cause & fix",
    content:
      "Diagnose the root cause of this error, implement a minimal fix, and run relevant tests to verify.",
    builtin: true,
  },
  {
    id: "builtin-test",
    title: "Add unit tests",
    content: "Add unit tests covering normal and edge cases for the recent changes and verify they pass.",
    builtin: true,
  },
  {
    id: "builtin-summary",
    title: "Summarize progress",
    content: "Summarize what is completed, what was verified, and what remains.",
    builtin: true,
  },
];

function readCustomPrompts(): PromptLibraryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is PromptLibraryItem =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as PromptLibraryItem).id === "string" &&
          typeof (item as PromptLibraryItem).title === "string" &&
          typeof (item as PromptLibraryItem).content === "string",
      )
      .map((item) => ({
        id: item.id,
        title: item.title,
        content: item.content,
        builtin: false,
      }));
  } catch {
    return [];
  }
}

function writeCustomPrompts(items: readonly PromptLibraryItem[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(items.map(({ id, title, content }) => ({ id, title, content }))),
    );
  } catch {
    // WebView 禁用或写满 localStorage 时不阻断交互。
  }
}

export function PromptLibraryControl({
  disabled = false,
  onInsertPrompt,
}: {
  disabled?: boolean;
  onInsertPrompt: (content: string) => void;
}) {
  const { intl, locale } = useLCodeIntl();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [contentDraft, setContentDraft] = useState("");
  const [customPrompts, setCustomPrompts] = useState<PromptLibraryItem[]>(() => readCustomPrompts());

  const builtinPrompts = useMemo(
    () => (locale.startsWith("zh") ? BUILTIN_PROMPTS_ZH : BUILTIN_PROMPTS_EN),
    [locale],
  );
  const allPrompts = useMemo(
    () => [...customPrompts, ...builtinPrompts],
    [customPrompts, builtinPrompts],
  );

  const handleSelectPrompt = useCallback(
    (item: PromptLibraryItem) => {
      onInsertPrompt(item.content);
      setOpen(false);
    },
    [onInsertPrompt],
  );

  const handleSaveCustom = useCallback(() => {
    const title = titleDraft.trim();
    const content = contentDraft.trim();
    if (!title || !content) return;
    const next: PromptLibraryItem[] = [
      { id: `custom-${Date.now()}`, title, content, builtin: false },
      ...customPrompts,
    ];
    setCustomPrompts(next);
    writeCustomPrompts(next);
    setTitleDraft("");
    setContentDraft("");
    setAdding(false);
  }, [contentDraft, customPrompts, titleDraft]);

  const handleDeleteCustom = useCallback(
    (id: string) => {
      const next = customPrompts.filter((item) => item.id !== id);
      setCustomPrompts(next);
      writeCustomPrompts(next);
    },
    [customPrompts],
  );

  const label = intl.formatMessage({ id: "chat.toolbar.prompts.label" });

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          setAdding(false);
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          data-testid="composer-prompt-library-trigger"
          aria-label={label}
          className="h-7 gap-1 px-2 text-ui-xs text-foreground-subtle hover:text-foreground @max-sm/composer:size-7 @max-sm/composer:px-0"
        >
          <BookMarked className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden @sm/composer:inline">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-80 max-w-[calc(100vw-2rem)] gap-2.5 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-ui-sm font-medium text-foreground">
            {intl.formatMessage({ id: "chat.toolbar.prompts.title" })}
          </span>
          {!adding ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-2 text-ui-xs"
              data-testid="prompt-library-add-toggle"
              onClick={() => setAdding(true)}
            >
              <Plus className="size-3" aria-hidden="true" />
              {intl.formatMessage({ id: "chat.toolbar.prompts.add" })}
            </Button>
          ) : null}
        </div>

        {adding ? (
          <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-2.5">
            <Input
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
              placeholder={intl.formatMessage({ id: "chat.toolbar.prompts.titlePlaceholder" })}
              className="h-8 text-ui-xs"
              data-testid="prompt-library-title-input"
            />
            <textarea
              value={contentDraft}
              onChange={(event) => setContentDraft(event.target.value)}
              placeholder={intl.formatMessage({ id: "chat.toolbar.prompts.contentPlaceholder" })}
              rows={3}
              data-testid="prompt-library-content-input"
              className="w-full resize-none rounded-md border border-input bg-background px-2.5 py-1.5 text-ui-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
            <div className="flex justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-ui-xs"
                onClick={() => setAdding(false)}
              >
                {intl.formatMessage({ id: "chat.toolbar.prompts.cancel" })}
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-7 px-2.5 text-ui-xs"
                disabled={!titleDraft.trim() || !contentDraft.trim()}
                data-testid="prompt-library-save-button"
                onClick={handleSaveCustom}
              >
                {intl.formatMessage({ id: "chat.toolbar.prompts.save" })}
              </Button>
            </div>
          </div>
        ) : null}

        <div className="max-h-64 space-y-1 overflow-y-auto pr-0.5">
          {allPrompts.map((item) => (
            <div
              key={item.id}
              className="group flex items-start gap-1.5 rounded-lg border border-transparent p-1.5 transition-colors hover:border-border hover:bg-muted/50"
            >
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                data-testid={`prompt-library-item-${item.id}`}
                onClick={() => handleSelectPrompt(item)}
              >
                <div className="truncate text-ui-xs font-medium text-foreground">{item.title}</div>
                <div className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-foreground-subtle">
                  {item.content}
                </div>
              </button>
              {!item.builtin ? (
                <button
                  type="button"
                  aria-label={intl.formatMessage({ id: "chat.toolbar.prompts.delete" })}
                  className="shrink-0 rounded p-1 text-foreground-subtle hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => handleDeleteCustom(item.id)}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
