import type { ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { TID_MODEL_PROVIDER_ADD_PROVIDER_BUTTON } from "@lcode/shared";
import { Button } from "@/components/ui/button.js";
import type { ModelProviderNavGroup } from "@/settings/model-provider-section/constants.js";
import { ModelProviderSectionNavigation } from "@/settings/model-provider-section/Navigation.js";
import { ProviderDetailFeedbackBoundary } from "@/settings/model-provider-section/ProviderDetailFeedback.js";
import { SettingsResourceHeaderActions } from "@/settings/SettingsResourceHeaderActions.js";

interface ModelProviderSectionLayoutProps {
  description: string;
  refreshLabel: string;
  loadingLabel: string;
  presetLoading: boolean;
  customLoading: boolean;
  onRefresh: () => void;
  addProviderLabel: string;
  onAddProvider: () => void;
  hasAutoBackup?: boolean;
  restoringBackup?: boolean;
  restoreBackupLabel?: string;
  onRestoreBackup?: () => void;
  navigationGroups: ModelProviderNavGroup[];
  selectedNodeKey: string | null;
  onSelectNavItem: (item: ModelProviderNavGroup["items"][number]) => void;
  onReorderProviderIds?: (providerIds: string[]) => Promise<void>;
  reorderableProviderIds?: ReadonlySet<string>;
  children: ReactNode;
}

function shouldShowModelProviderRefreshLoading(params: {
  presetLoading: boolean;
  customLoading: boolean;
}): boolean {
  return params.presetLoading || params.customLoading;
}

export function ModelProviderSectionLayout({
  description,
  refreshLabel,
  loadingLabel,
  presetLoading,
  customLoading,
  onRefresh,
  addProviderLabel,
  onAddProvider,
  hasAutoBackup = false,
  restoringBackup = false,
  restoreBackupLabel,
  onRestoreBackup,
  navigationGroups,
  selectedNodeKey,
  onSelectNavItem,
  onReorderProviderIds,
  reorderableProviderIds,
  children,
}: ModelProviderSectionLayoutProps) {
  const refreshButtonLoading = shouldShowModelProviderRefreshLoading({
    presetLoading,
    customLoading,
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-ui-base leading-6 text-foreground-subtle">{description}</p>
        <div className="flex flex-wrap items-center gap-2">
          {hasAutoBackup && onRestoreBackup && restoreBackupLabel ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5"
              disabled={restoringBackup}
              data-testid="model-provider-restore-backup-button"
              onClick={onRestoreBackup}
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              <span>{restoreBackupLabel}</span>
            </Button>
          ) : null}
          <SettingsResourceHeaderActions
            onRefresh={onRefresh}
            onNew={onAddProvider}
            refreshing={refreshButtonLoading}
            refreshLabel={refreshButtonLoading ? loadingLabel : refreshLabel}
            newLabel={addProviderLabel}
            newTestId={TID_MODEL_PROVIDER_ADD_PROVIDER_BUTTON}
          />
        </div>
      </div>

      {/*
        窄屏必须让面板按内容自然展开、由外层页面滚动。
        原先固定 min-h-[36rem] + overflow-clip：手机详情列内容远高于容器，
        底部已配置模型被裁掉且滚不到，表现就是「只看到前几个模型」。
      */}
      <div className="rounded-xl border border-border bg-card md:overflow-clip">
        <div
          className="grid min-h-0 grid-cols-1 gap-0 md:min-h-[36rem] md:grid-cols-[224px_minmax(0,1fr)]"
          data-model-provider-split-panel="true"
        >
          <div
            className="min-w-0 border-b border-border md:border-r md:border-b-0"
            data-model-provider-navigation-scroll="true"
          >
            <ModelProviderSectionNavigation
              navigationGroups={navigationGroups}
              selectedNodeKey={selectedNodeKey}
              presetLoading={presetLoading}
              customLoading={customLoading}
              onSelectNavItem={onSelectNavItem}
              onReorderProviderIds={onReorderProviderIds}
              reorderableProviderIds={reorderableProviderIds}
            />
          </div>
          <div
            className="relative min-w-0 p-4 pb-20 sm:p-6 sm:pb-24"
            data-model-provider-detail-scroll="true"
          >
            <ProviderDetailFeedbackBoundary key={selectedNodeKey ?? "unselected-provider"}>
              {children}
            </ProviderDetailFeedbackBoundary>
          </div>
        </div>
      </div>
    </div>
  );
}
