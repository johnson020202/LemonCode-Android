import type { ISettingsSyncService } from "@lcode/services";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog.js";
import { ServiceProvider } from "@/hooks/useServices.js";
import { AppUsagePanel } from "@/settings/usage-stats/AppUsagePanel.js";
import { addPendingSettingsSectionListener } from "@/lib/settingsNavigation.js";
import { LCodeIntlProvider } from "@/i18n/IntlProvider.js";
import {
  ONBOARDING_DIALOG_LAYOUT,
  OnboardingWizardLayout,
  OnboardingWizardFooter,
} from "@/onboarding/OnboardingDialogParts.js";
import { OnboardingWelcomeView } from "@/onboarding/OnboardingWelcomeView.js";
import { TooltipProvider } from "@/components/ui/tooltip.js";
import { SkillsImportDialog } from "@/settings/ExternalAgentImportDialog.js";
import { AddMarketplaceSourceDialog } from "@/settings/AddMarketplaceSourceDialog.js";
import { StoreProvider } from "@/store/StoreProvider.js";
import { services } from "./mobile-layout-data.js";
import "@lcode/ui/styles.css";

const query = new URLSearchParams(location.search);

const externalSkill = {
  name: "Fixture external skill",
  path: "/fixture/skills/regression",
  importable: true,
};

const settingsSyncService: ISettingsSyncService = {
  async getClaudeAgentsFileMigrationStatus() {
    throw new Error("Migration status is not used in this fixture");
  },
  async copyClaudeAgentsFileToLcodeAgentsFile() {
    throw new Error("File migration is not used in this fixture");
  },
  async getFirstRunPromptState() {
    return { handled: true };
  },
  async markFirstRunPromptHandled() {},
  async detect() {
    return {
      agents: [
        {
          agent: "claudeCode",
          discovered: true,
          categories: [
            {
              category: "skills",
              discoveredCount: 1,
              importableCount: 1,
              selectedByDefault: false,
              sourceRoots: [
                {
                  scope: "global",
                  path: "/fixture/skills",
                  discoveredCount: 1,
                  importableCount: 1,
                  skills: [externalSkill],
                },
              ],
            },
          ],
        },
      ],
    };
  },
  async importSelected({ selections }) {
    if (selections.length !== 1 || selections[0].skillPaths?.join() !== externalSkill.path) {
      throw new Error("Unexpected selected resource path");
    }
    return { successCount: 1, skippedCount: 0, failedCount: 0, taskResults: [] };
  },
};

const usageServices: typeof services = {
  ...services,
  usageStatsService: {
    ...services.usageStatsService,
    async getAppUsageSnapshot({ range }) {
      throw new Error(range === "7d" ? "Unauthorized" : "Fixture network error");
    },
  },
};

function UsageFixture() {
  const [intent, setIntent] = useState("");
  useEffect(() => addPendingSettingsSectionListener(setIntent), []);
  return (
    <ServiceProvider services={usageServices}>
      <main className="ml-[82px] mr-3 min-w-0">
        <output data-testid="usage-intent">{intent}</output>
        <AppUsagePanel />
      </main>
    </ServiceProvider>
  );
}

function Fixture() {
  const [open, setOpen] = useState(true);
  const [wizard, setWizard] = useState(false);
  const [result, setResult] = useState("");
  const mark = (value: string) => setResult((previous) => previous + value);
  return (
    <>
      <output data-testid="dialog-result">{result}</output>
      {query.get("view") === "marketplace" ? (
        <AddMarketplaceSourceDialog
          open={open}
          onOpenChange={setOpen}
          error={"Fixture error ".repeat(80)}
          operationId={null}
          onAddMarketplace={async (source) => {
            mark(source);
            return true;
          }}
        />
      ) : query.get("view") === "external" ? (
        <SkillsImportDialog
          open={open}
          onOpenChange={setOpen}
          settingsSyncService={settingsSyncService}
          workspacePath={undefined}
          onImported={() => mark("imported")}
        />
      ) : (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className={ONBOARDING_DIALOG_LAYOUT} aria-describedby={undefined}>
            <DialogTitle className="sr-only">Fixture onboarding</DialogTitle>
            {wizard ? (
              <OnboardingWizardLayout
                currentStep="agents-file"
                title="Fixture migration contents"
                description="Fixture migration description"
                footer={
                  <OnboardingWizardFooter
                    currentStep="agents-file"
                    selectedWorkspaceCount={1}
                    finishReady={false}
                    finishRunning={false}
                    onBackToWelcome={() => setWizard(false)}
                    onBackStep={() => setWizard(false)}
                    onNextStep={() => mark("next")}
                    onBeginMigration={() => {
                      mark("migration");
                      setOpen(false);
                    }}
                    onFinish={() => setOpen(false)}
                  />
                }
              >
                {Array.from({ length: 22 }, (_, i) => (
                  <p key={i} className="py-2 text-ui-base">
                    Fixture resource {i + 1}
                  </p>
                ))}
                <button type="button" onClick={() => mark("last;")}>
                  Last resource
                </button>
              </OnboardingWizardLayout>
            ) : (
              <OnboardingWelcomeView
                onStart={() => setOpen(false)}
                onOpenMigration={() => setWizard(true)}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StoreProvider broadcastService={services.broadcastService}>
    <LCodeIntlProvider initialLocale={query.get("lang") === "en" ? "en-US" : "zh-CN"}>
      <TooltipProvider>
        {query.get("view") === "usage" ? <UsageFixture /> : <Fixture />}
      </TooltipProvider>
    </LCodeIntlProvider>
  </StoreProvider>,
);
