import type { ReactNode } from "react";
import { CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { cn } from "@/components/lib/utils.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";

export type OnboardingView = "welcome" | "wizard";
// 导航、进度和标题共用同一顺序，避免新增步骤时侧栏编号与前后跳转分叉。
export const ONBOARDING_STEP_ORDER = [
  "session",
  "skills-import",
  "mcp-import",
  "commands-import",
  "agents-file",
  "migration",
] as const;

export type OnboardingWizardStep = (typeof ONBOARDING_STEP_ORDER)[number];

const ONBOARDING_STEP_MESSAGE_KEYS = {
  session: "session",
  "skills-import": "skillsImport",
  "mcp-import": "mcpImport",
  "commands-import": "commandsImport",
  "agents-file": "agentsFile",
  migration: "migration",
} satisfies Record<OnboardingWizardStep, string>;

export function getOnboardingStepMessageKey(step: OnboardingWizardStep): string {
  return ONBOARDING_STEP_MESSAGE_KEYS[step];
}

export const ONBOARDING_DIALOG_LAYOUT =
  "h-[calc(100dvh-2rem)] max-h-168 max-w-4xl grid-rows-[minmax(0,1fr)] overflow-hidden rounded-2xl p-0 md:h-[calc(100dvh-6rem)]";

export function OnboardingWizardLayout({
  currentStep,
  title,
  description,
  children,
  footer,
}: {
  currentStep: OnboardingWizardStep;
  title: string;
  description: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="flex min-h-0 min-w-0">
      <OnboardingWizardSidebar currentStep={currentStep} />
      {/* 矮屏让整个流程滚动，防止标题、描述及动作把正文压成零高。 */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain p-4 md:p-6 [@media(min-height:40rem)]:overflow-hidden">
        <OnboardingWizardHeader currentStep={currentStep} title={title} description={description} />
        <div className="min-w-0 [@media(min-height:40rem)]:min-h-0 [@media(min-height:40rem)]:flex-1 [@media(min-height:40rem)]:overflow-y-auto [@media(min-height:40rem)]:overscroll-contain">
          {children}
        </div>
        {footer}
      </div>
    </div>
  );
}

export function OnboardingWizardSidebar(props: { currentStep: OnboardingWizardStep }) {
  const { intl } = useLCodeIntl();
  const currentIndex = ONBOARDING_STEP_ORDER.indexOf(props.currentStep);

  return (
    <aside className="hidden min-h-0 w-56 shrink-0 flex-col gap-2 p-1 md:flex">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface p-4">
        <div className="text-ui-base font-medium uppercase tracking-wide text-foreground-subtle">
          {intl.formatMessage({ id: "onboarding.wizard.label" })}
        </div>
        <div className="space-y-2">
          {ONBOARDING_STEP_ORDER.map((step, index) => {
            const isCurrent = step === props.currentStep;
            const isCompleted = index < currentIndex;

            return (
              <div
                key={step}
                className={cn(
                  "flex items-center gap-3 rounded-xl border-0 px-3 py-3 transition-colors",
                  isCurrent
                    ? "border-border-hover bg-card"
                    : isCompleted
                      ? "border-transparent bg-background-alt"
                      : "border-transparent bg-transparent",
                )}
              >
                <div
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full border text-ui-base font-mono font-semibold",
                    isCurrent
                      ? "bg-primary text-primary-foreground"
                      : isCompleted
                        ? "border-success bg-success text-success-foreground"
                        : "border-border bg-background text-foreground-subtle",
                  )}
                >
                  {isCompleted ? <CheckIcon className="size-4" /> : index + 1}
                </div>
                <div className="min-w-0">
                  <div
                    className={cn(
                      "text-ui-base font-medium",
                      isCurrent || isCompleted ? "text-foreground" : "text-foreground-subtle",
                    )}
                  >
                    {intl.formatMessage({
                      id: `onboarding.step.${getOnboardingStepMessageKey(step)}`,
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

function OnboardingWizardHeader(props: {
  currentStep: OnboardingWizardStep;
  title: string;
  description: string;
}) {
  return (
    <div className="shrink-0 space-y-2 pr-10">
      <div className="text-ui-caption font-medium tabular-nums text-foreground-subtle md:hidden">
        {ONBOARDING_STEP_ORDER.indexOf(props.currentStep) + 1} / {ONBOARDING_STEP_ORDER.length}
      </div>
      <div className="text-ui-lg font-medium text-foreground">{props.title}</div>
      {props.description.trim().length > 0 ? (
        <div className="text-ui-base leading-6 text-foreground-subtle">{props.description}</div>
      ) : null}
    </div>
  );
}

export function OnboardingWizardFooter(props: {
  currentStep: OnboardingWizardStep;
  selectedWorkspaceCount: number;
  finishRunning: boolean;
  finishReady: boolean;
  onBackToWelcome: () => void;
  onBackStep: () => void;
  onNextStep: () => void;
  onBeginMigration: () => void;
  onFinish: () => void;
  /** 未选任何会话或外部导入项时禁用「开始迁移」 */
  beginMigrationDisabled?: boolean;
}) {
  const { intl } = useLCodeIntl();
  const isExternalImportStep = isOnboardingExternalImportStep(props.currentStep);

  const helperText =
    props.currentStep === "session"
      ? intl.formatMessage(
          { id: "onboarding.footer.workspaceSelection" },
          { count: String(props.selectedWorkspaceCount) },
        )
      : intl.formatMessage({ id: "onboarding.footer.helper" });

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 basis-full md:flex-1">
        <span className="text-ui-base wrap-anywhere text-foreground-subtle">{helperText}</span>
      </div>
      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
        {props.currentStep === "session" || isExternalImportStep ? (
          <>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              className="h-auto min-h-10 min-w-0 max-w-full px-5 py-2 whitespace-normal wrap-anywhere"
              onClick={props.currentStep === "session" ? props.onBackToWelcome : props.onBackStep}
            >
              {intl.formatMessage({ id: "common.back" })}
            </Button>
            <Button
              type="button"
              size="lg"
              className="h-auto min-h-10 min-w-0 max-w-full px-5 py-2 whitespace-normal wrap-anywhere"
              onClick={props.onNextStep}
            >
              {intl.formatMessage({ id: "onboarding.action.continue" })}
            </Button>
          </>
        ) : null}

        {props.currentStep === "agents-file" ? (
          <>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              className="h-auto min-h-10 min-w-0 max-w-full px-5 py-2 whitespace-normal wrap-anywhere"
              onClick={props.onBackStep}
            >
              {intl.formatMessage({ id: "common.back" })}
            </Button>
            <Button
              type="button"
              size="lg"
              className="h-auto min-h-10 min-w-0 max-w-full px-5 py-2 whitespace-normal wrap-anywhere"
              disabled={props.beginMigrationDisabled}
              onClick={props.onBeginMigration}
            >
              {intl.formatMessage({ id: "onboarding.action.beginMigration" })}
            </Button>
          </>
        ) : null}

        {props.currentStep === "migration" && props.finishReady ? (
          <Button
            type="button"
            size="lg"
            className="h-auto min-h-10 min-w-0 max-w-full px-5 py-2 whitespace-normal wrap-anywhere"
            disabled={props.finishRunning}
            onClick={props.onFinish}
          >
            {intl.formatMessage({ id: "settingsSync.action.finish" })}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function isOnboardingExternalImportStep(step: OnboardingWizardStep): boolean {
  return step === "skills-import" || step === "mcp-import" || step === "commands-import";
}
