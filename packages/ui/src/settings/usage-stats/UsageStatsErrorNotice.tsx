import { AlertTriangle, InfoIcon } from "lucide-react";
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
    <div
      data-usage-stats-error-notice
      className="flex max-w-full min-w-0 flex-wrap items-start gap-1.5 text-ui-base md:w-fit md:flex-nowrap md:items-center"
    >
      {usageErrorIsTeamPlanBusiness ? (
        <InfoIcon className="mt-1 size-3 shrink-0 text-warning md:mt-0" aria-hidden="true" />
      ) : (
        <AlertTriangle
          className={
            usageErrorIsCredential
              ? "mt-1 size-3 shrink-0 text-warning md:mt-0"
              : "mt-1 size-3 shrink-0 text-destructive md:mt-0"
          }
        />
      )}
      <span
        className={
          usageErrorIsTeamPlanBusiness
            ? "min-w-0 flex-1 break-words whitespace-normal text-warning md:flex-initial md:truncate md:whitespace-nowrap"
            : usageErrorIsCredential
              ? "min-w-0 flex-1 break-words whitespace-normal text-foreground md:flex-initial md:truncate md:whitespace-nowrap"
              : "min-w-0 flex-1 break-words whitespace-normal text-destructive md:flex-initial md:truncate md:whitespace-nowrap"
        }
      >
        {formatUsageErrorMessage(intl, "stats", error)}
      </span>
      {usageErrorIsCredential ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 shrink-0 rounded-md bg-background"
          onClick={() => setPendingSettingsSection("modelProvider")}
        >
          {intl.formatMessage({ id: "settings.usage.checkApiKey" })}
        </Button>
      ) : null}
    </div>
  );
}
