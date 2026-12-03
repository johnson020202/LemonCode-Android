import { AlertTriangle, InfoIcon } from "lucide-react";
import { cn } from "@/components/lib/utils.js";
import { Button } from "@/components/ui/button.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { setPendingSettingsSection } from "@/lib/settingsNavigation.js";
import {
  formatUsageErrorMessage,
  isUsageCredentialError,
  isUsageTeamPlanBusinessError,
} from "@/lib/usageErrorCopy.js";

export function UsageStatsErrorNotice({ error }: { error: string }) {
  const { intl } = useLCodeIntl();
  // 团队套餐业务错误（如"您当前暂无有效的团队套餐授权记录…"）含"授权"字样，
  // 直接 isUsageCredentialError 会误判成凭据问题（显示检查 API Key 按钮），业务错误优先。
  const usageErrorIsTeamPlanBusiness = isUsageTeamPlanBusinessError(error);
  const usageErrorIsCredential = !usageErrorIsTeamPlanBusiness && isUsageCredentialError(error);

  return (
    // 参考 Plan Card teamUnavailable 的内联展示（InfoIcon + warning 文字），
    // 不加边框/背景容器，避免把业务状态提示渲染成独立错误条。
    // 统计内容列还要扣除手机导航 rail；错误不可撑开整个设置页或截断恢复说明。
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-ui-base">
      <div className="flex min-w-0 max-w-full items-baseline gap-1.5">
        {usageErrorIsTeamPlanBusiness ? (
          <InfoIcon className="size-3 shrink-0 text-warning" aria-hidden="true" />
        ) : (
          <AlertTriangle
            className={cn(
              "size-3 shrink-0",
              usageErrorIsCredential ? "text-warning" : "text-destructive",
            )}
            aria-hidden="true"
          />
        )}
        <span
          className={cn(
            "min-w-0 wrap-anywhere",
            usageErrorIsTeamPlanBusiness
              ? "text-warning"
              : usageErrorIsCredential
                ? "text-foreground"
                : "text-destructive",
          )}
        >
          {formatUsageErrorMessage(intl, "stats", error)}
        </span>
      </div>
      {usageErrorIsCredential ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-auto min-h-7 min-w-0 max-w-full rounded-md bg-background py-1 whitespace-normal wrap-anywhere"
          onClick={() => setPendingSettingsSection("modelProvider")}
        >
          {intl.formatMessage({ id: "settings.usage.checkApiKey" })}
        </Button>
      ) : null}
    </div>
  );
}
