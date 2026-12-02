import {
  useState,
  type HTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { XIcon } from "lucide-react";
import {
  AttachmentHoverCard,
  AttachmentHoverCardContent,
  AttachmentHoverCardTrigger,
  type AttachmentHoverCardContentProps,
} from "@/components/ai-elements/attachments.js";
import { cn } from "@/components/lib/utils.js";
import { Button } from "@/components/ui/button.js";

interface ContextAttachmentPillProps {
  children: ReactNode;
  contentAlign?: AttachmentHoverCardContentProps["align"];
  icon: ReactNode;
  label: string;
  onRemoveAll?: () => void;
  removeLabel: string;
  triggerProps?: Omit<HTMLAttributes<HTMLDivElement>, "children"> &
    Partial<Record<`data-${string}`, string | number>>;
}

/**
 * 上下文附件共享同一个 pill 与详情浮层外壳，避免各类型复制布局和交互样式。
 * Trigger 使用 asChild，详情使用 Portal，因此消息附件容器中只留下一个 pill 节点。
 */
export function ContextAttachmentPill({
  children,
  contentAlign = "start",
  icon,
  label,
  onRemoveAll,
  removeLabel,
  triggerProps,
}: ContextAttachmentPillProps) {
  const [open, setOpen] = useState(false);
  // HoverCardTrigger 的默认元素类型是 anchor；asChild 后实际渲染 div，这里只在边界做类型适配。
  const { onClick, onKeyDown, onPointerDown, ...restTriggerProps } = (triggerProps ??
    {}) as HTMLAttributes<HTMLAnchorElement>;

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (!event.defaultPrevented) {
      setOpen(true);
    }
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLAnchorElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || event.repeat || event.target !== event.currentTarget) {
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setOpen(true);
    }
  };
  const handlePointerDown = (event: PointerEvent<HTMLAnchorElement>) => {
    onPointerDown?.(event);
    if (!event.defaultPrevented && event.pointerType !== "mouse") {
      // HoverCard 会忽略 touch pointer enter/leave，且阻止 touchstart 的默认 click；
      // pointerdown 保证触屏轻点可打开，click 再覆盖键盘辅助技术和鼠标操作。
      setOpen(true);
    }
  };

  return (
    <AttachmentHoverCard open={open} onOpenChange={setOpen}>
      <AttachmentHoverCardTrigger
        asChild
        {...restTriggerProps}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
      >
        <div
          aria-label={label}
          aria-expanded={open}
          className={cn(
            "group flex h-8 max-w-full touch-manipulation cursor-pointer select-none items-center gap-1.5 rounded-full border-0 bg-surface py-1.5 text-ui-base font-medium text-foreground transition-all hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-input-border-focused",
            // 输入框与对话流共用该外壳，但只有输入框存在关闭按钮。
            // 无条件压缩右 padding 会让对话流 pill 视觉上偏右，因此按删除入口分流间距。
            onRemoveAll ? "pl-3 pr-1.5" : "px-3",
          )}
          role="button"
          tabIndex={0}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {icon}
            <span className="truncate">{label}</span>
          </span>
          {onRemoveAll ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="size-5 shrink-0 rounded-full text-foreground-subtle opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
              aria-label={removeLabel}
              title={removeLabel}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                onRemoveAll();
              }}
            >
              <XIcon className="size-3.5" />
            </Button>
          ) : null}
        </div>
      </AttachmentHoverCardTrigger>
      <AttachmentHoverCardContent
        align={contentAlign}
        side="top"
        className="w-80 max-w-[calc(100vw-1rem)] rounded-xl border border-border bg-tooltip p-1 text-tooltip-foreground shadow-md ring-0"
      >
        <div className="max-h-[min(16rem,calc(100dvh-1rem))] min-w-0 overflow-y-auto overscroll-contain break-words [overflow-wrap:anywhere]">
          {children}
        </div>
      </AttachmentHoverCardContent>
    </AttachmentHoverCard>
  );
}
