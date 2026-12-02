/* eslint-disable max-lines -- 设置导航意图集中管理 sessionStorage、事件桥接和解析校验，拆分会让一次性意图消费顺序更难保证。 */
import { logger } from "@/logger.js";

export type SettingsSectionId =
  | "general"
  | "appearance"
  | "migration"
  | "browser"
  | "modelProvider"
  | "memory"
  | "plugin"
  | "mcp"
  | "skill"
  | "plugins"
  | "usage"
  | "subagents"
  | "commands"
  | "hooks"
  | "workspaceFileSearch"
  | "computerUse"
  | "remoteControl"
  | "automations"
  | "shortcuts"
  | "gitBackup"
  | "storage";

type SettingsUsageTabTarget = "app" | "codingPlan";
type SettingsPluginTabTarget = "plugins" | "mcps" | "skills" | "commands";
type SettingsPluginNavigationOrigin = "plugin-store";

const SETTINGS_SECTION_INTENT_KEY = "lcode-settings-section-intent",
  SETTINGS_USAGE_TAB_INTENT_KEY = "lcode-settings-usage-tab-intent",
  SETTINGS_PLUGIN_TAB_INTENT_KEY = "lcode-settings-plugin-tab-intent",
  SETTINGS_PLUGIN_ORIGIN_INTENT_KEY = "lcode-settings-plugin-origin-intent",
  SETTINGS_PLUGIN_SCOPE_KEY_INTENT_KEY = "lcode-settings-plugin-scope-key-intent";
const SETTINGS_MODEL_PROVIDER_ID_INTENT_KEY = "lcode-settings-model-provider-id-intent";
const SETTINGS_SECTION_INTENT_EVENT = "lcode:settings-section-intent",
  SETTINGS_LAST_SECTION_STORAGE_KEY = "lcode-settings-last-section";
const LEGACY_SETTINGS_INTENT_KEYS = [
  SETTINGS_USAGE_TAB_INTENT_KEY,
  SETTINGS_PLUGIN_TAB_INTENT_KEY,
  SETTINGS_PLUGIN_ORIGIN_INTENT_KEY,
  SETTINGS_PLUGIN_SCOPE_KEY_INTENT_KEY,
  SETTINGS_MODEL_PROVIDER_ID_INTENT_KEY,
] as const;
const HIDDEN_SETTINGS_SECTIONS = new Set<SettingsSectionId>([
  // 产品语义：定时任务是 workspace 主视图，不能再作为设置页分区出现。
  // 注意：hooks 已是正式设置页分区，不在此列。
  "automations",
  // 旧插件市场已迁出设置页；保留 id 只用于迁移历史偏好和旧调用。
  "plugins",
  // 工作区搜索（.lcodeignore）设置入口先隐藏：规则文件仍生效并可手动编辑，
  // 编辑页代码保留，放开时从这里移除即可。
  "workspaceFileSearch",
  "computerUse",
]);

interface SettingsSectionIntentEventDetail {
  section: SettingsSectionId;
  intentId?: string;
  pluginTab?: SettingsPluginTabTarget;
  pluginOrigin?: SettingsPluginNavigationOrigin;
  pluginScopeKey?: string;
  usageTab?: SettingsUsageTabTarget;
  modelProviderId?: string;
}

interface StoredSettingsSectionIntent {
  version: 1;
  intent: SettingsSectionIntentEventDetail;
}

export interface SettingsModelProviderTarget {
  providerId: string;
}

let intentSequence = 0;
let latestIntentId: string | undefined;
// React Strict Mode 会在同一轮渲染中双执行 state initializer。意图读取只 snapshot，
// 等所有同步 consumer 读完后再清存储，避免第一个 consumer 清掉后续字段。
let consumptionSnapshot: SettingsSectionIntentEventDetail | undefined;

function isSettingsSectionId(value: string): value is SettingsSectionId {
  return (
    value === "general" ||
    value === "appearance" ||
    value === "migration" ||
    value === "browser" ||
    value === "modelProvider" ||
    value === "memory" ||
    value === "plugin" ||
    value === "mcp" ||
    value === "skill" ||
    value === "plugins" ||
    value === "usage" ||
    value === "subagents" ||
    value === "commands" ||
    value === "hooks" ||
    value === "workspaceFileSearch" ||
    value === "computerUse" ||
    value === "remoteControl" ||
    value === "automations" ||
    value === "shortcuts" ||
    value === "gitBackup" ||
    value === "storage"
  );
}

function isSettingsPluginTab(value: unknown): value is SettingsPluginTabTarget {
  return value === "plugins" || value === "mcps" || value === "skills" || value === "commands";
}

function isSettingsUsageTab(value: unknown): value is SettingsUsageTabTarget {
  return value === "app" || value === "codingPlan";
}

export function isSettingsSectionEnabled(section: SettingsSectionId): boolean {
  return !HIDDEN_SETTINGS_SECTIONS.has(section);
}

export function resolveSettingsSection(
  section: SettingsSectionId,
  fallbackSection: SettingsSectionId = "general",
): SettingsSectionId {
  if (section === "plugins") return "plugin";
  return isSettingsSectionEnabled(section) ? section : fallbackSection;
}

function getLocalStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch (error) {
    // 部分 WebView / 移动远控容器可能禁用 localStorage。
    // 设置页分区记忆只是 UI 偏好，存储不可用时回退默认入口，不应阻断打开设置页。
    logger.warn("[settingsNavigation] localStorage 不可用", {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

function readLastSettingsSectionPreference(
  fallbackSection: SettingsSectionId = "general",
): SettingsSectionId {
  const storage = getLocalStorage();
  if (!storage) {
    return fallbackSection;
  }

  try {
    const raw = storage.getItem(SETTINGS_LAST_SECTION_STORAGE_KEY);
    // 旧 section id 已并入 plugin；迁移持久化值，避免继续传播历史路由语义。
    if (raw === "plugins") {
      storage.setItem(SETTINGS_LAST_SECTION_STORAGE_KEY, "plugin");
      setPendingPluginTab("plugins");
      return "plugin";
    }
    if (raw === "skills") {
      storage.setItem(SETTINGS_LAST_SECTION_STORAGE_KEY, "skill");
      return "skill";
    }
    // 旧版“代码预览”已并入“外观”，保留用户上次停留位置的迁移语义。
    if (raw === "codePreview") {
      storage.setItem(SETTINGS_LAST_SECTION_STORAGE_KEY, "appearance");
      return "appearance";
    }
    if (raw && isSettingsSectionId(raw)) {
      return resolveSettingsSection(raw, fallbackSection);
    }
    if (raw !== null) {
      storage.removeItem(SETTINGS_LAST_SECTION_STORAGE_KEY);
    }
  } catch (error) {
    logger.warn("[settingsNavigation] 读取上次设置分区失败", {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return fallbackSection;
}

export function writeLastSettingsSectionPreference(section: SettingsSectionId): void {
  const resolvedSection = resolveSettingsSection(section);
  const storage = getLocalStorage();
  if (!storage) {
    return;
  }

  try {
    storage.setItem(SETTINGS_LAST_SECTION_STORAGE_KEY, resolvedSection);
  } catch (error) {
    logger.warn("[settingsNavigation] 写入上次设置分区失败", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export function consumeInitialSettingsSection(
  fallbackSection: SettingsSectionId = "general",
): SettingsSectionId {
  const lastSection = readLastSettingsSectionPreference(fallbackSection);
  // 普通打开设置页以前把 consumePendingSettingsSection 的 fallback 写死为
  // modelProvider，导致没有显式跳转意图时也总进“模型供应商”。这里先读上次停留分区，
  // 再让 quickpick / 管理模型这类一次性意图覆盖它，保留显式入口的直达语义。
  return resolveSettingsSection(consumePendingSettingsSection(lastSection), lastSection);
}

export function setPendingSettingsSection(section: SettingsSectionId): void {
  setPendingSettingsSectionIntent(section);
}

export function setPendingSettingsUsageIntent(): void {
  // 使用统计入口只负责打开 Usage 分区，不强行覆盖用户要看的具体统计 tab。
  setPendingSettingsSectionIntent("usage");
}

export function setPendingSettingsUsageCodingPlanIntent(): void {
  // 剩余额度详情入口需要直达 Coding Plan 使用统计；
  // 头像菜单入口则只打开 Usage 分区，避免覆盖用户上次查看的统计 tab。
  setPendingSettingsSectionIntent("usage", { usageTab: "codingPlan" });
}

export function setPendingSettingsPluginIntent(
  tab: SettingsPluginTabTarget,
  options: {
    origin?: SettingsPluginNavigationOrigin;
    scopeKey?: string;
  } = {},
): void {
  const section =
    tab === "mcps"
      ? "mcp"
      : tab === "skills"
        ? "skill"
        : tab === "commands"
          ? "commands"
          : "plugin";
  setPendingSettingsSectionIntent(section, {
    pluginTab: tab === "plugins" ? tab : undefined,
    pluginOrigin: options.origin,
    pluginScopeKey: options.scopeKey,
  });
}

function createIntentId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  intentSequence += 1;
  return `${Date.now()}-${intentSequence}`;
}

function normalizeIntent(
  section: SettingsSectionId,
  options: {
    pluginTab?: SettingsPluginTabTarget;
    pluginOrigin?: SettingsPluginNavigationOrigin;
    pluginScopeKey?: string;
    modelProviderId?: string;
    usageTab?: SettingsUsageTabTarget;
  },
): SettingsSectionIntentEventDetail {
  const intent: SettingsSectionIntentEventDetail = { section, intentId: createIntentId() };
  if (options.pluginTab && isSettingsPluginTab(options.pluginTab)) {
    intent.pluginTab = options.pluginTab;
  }
  if (options.pluginOrigin === "plugin-store") {
    intent.pluginOrigin = options.pluginOrigin;
  }
  const pluginScopeKey = options.pluginScopeKey?.trim();
  if (pluginScopeKey) {
    intent.pluginScopeKey = pluginScopeKey;
  }
  if (options.usageTab && isSettingsUsageTab(options.usageTab)) {
    intent.usageTab = options.usageTab;
  }
  const modelProviderId = options.modelProviderId?.trim();
  if (modelProviderId) {
    intent.modelProviderId = modelProviderId;
  }
  return intent;
}

function removeLegacySettingsIntentKeys(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    for (const key of LEGACY_SETTINGS_INTENT_KEYS) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // 忽略浏览器存储异常，不影响主流程。
  }
}

function writeStoredIntent(intent: SettingsSectionIntentEventDetail): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    // 先移除旧值，避免 quota 等写入失败时继续读到上一次意图。
    window.sessionStorage.removeItem(SETTINGS_SECTION_INTENT_KEY);
    window.sessionStorage.setItem(
      SETTINGS_SECTION_INTENT_KEY,
      JSON.stringify({ version: 1, intent } satisfies StoredSettingsSectionIntent),
    );
  } catch {
    // 忽略浏览器存储异常，不影响主流程。
  }
}

export function setPendingSettingsSectionIntent(
  section: SettingsSectionId,
  options: {
    pluginTab?: SettingsPluginTabTarget;
    pluginOrigin?: SettingsPluginNavigationOrigin;
    pluginScopeKey?: string;
    modelProviderId?: string;
    usageTab?: SettingsUsageTabTarget;
  } = {},
): void {
  if (typeof window === "undefined") {
    return;
  }

  // 一个 JSON 值就是完整意图：未提供的可选字段不会继承上一次跳转。
  const intent = normalizeIntent(section, options);
  latestIntentId = intent.intentId;
  consumptionSnapshot = undefined;
  removeLegacySettingsIntentKeys();
  writeStoredIntent(intent);

  // 设置页已经打开时不会重新挂载，单纯写 sessionStorage 没有订阅者会响应。
  // 同窗口补发自定义事件，让已打开的 SettingsPage 也能即时跳到 quickpick 指定分区。
  window.dispatchEvent(
    new CustomEvent<SettingsSectionIntentEventDetail>(SETTINGS_SECTION_INTENT_EVENT, {
      detail: intent,
    }),
  );
}

function readLegacySettingsIntent(): SettingsSectionIntentEventDetail | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }
  try {
    const raw = window.sessionStorage.getItem(SETTINGS_SECTION_INTENT_KEY);
    const legacySection = raw === "skills" ? "skill" : raw;
    const pluginTab = window.sessionStorage.getItem(SETTINGS_PLUGIN_TAB_INTENT_KEY);
    const section =
      legacySection && isSettingsSectionId(legacySection)
        ? legacySection
        : pluginTab && isSettingsPluginTab(pluginTab)
          ? "plugin"
          : undefined;
    if (!section) {
      return undefined;
    }

    const intent: SettingsSectionIntentEventDetail = {
      section,
      intentId: `legacy-${createIntentId()}`,
    };
    if (pluginTab && isSettingsPluginTab(pluginTab)) {
      intent.pluginTab = pluginTab;
    }
    const pluginOrigin = window.sessionStorage.getItem(SETTINGS_PLUGIN_ORIGIN_INTENT_KEY);
    if (pluginOrigin === "plugin-store") {
      intent.pluginOrigin = pluginOrigin;
    }
    const pluginScopeKey = window.sessionStorage
      .getItem(SETTINGS_PLUGIN_SCOPE_KEY_INTENT_KEY)
      ?.trim();
    if (pluginScopeKey) {
      intent.pluginScopeKey = pluginScopeKey;
    }
    const usageTab = window.sessionStorage.getItem(SETTINGS_USAGE_TAB_INTENT_KEY);
    if (isSettingsUsageTab(usageTab)) {
      intent.usageTab = usageTab;
    }
    const modelProviderId = window.sessionStorage
      .getItem(SETTINGS_MODEL_PROVIDER_ID_INTENT_KEY)
      ?.trim();
    if (modelProviderId) {
      intent.modelProviderId = modelProviderId;
    }
    return intent;
  } catch {
    return undefined;
  }
}

function parseStoredIntent(value: unknown): SettingsSectionIntentEventDetail | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.section !== "string" || !isSettingsSectionId(candidate.section)) {
    return undefined;
  }
  const intent: SettingsSectionIntentEventDetail = { section: candidate.section };
  if (typeof candidate.intentId === "string" && candidate.intentId) {
    intent.intentId = candidate.intentId;
  }
  if (isSettingsPluginTab(candidate.pluginTab)) {
    intent.pluginTab = candidate.pluginTab;
  }
  if (candidate.pluginOrigin === "plugin-store") {
    intent.pluginOrigin = candidate.pluginOrigin;
  }
  if (typeof candidate.pluginScopeKey === "string" && candidate.pluginScopeKey.trim()) {
    intent.pluginScopeKey = candidate.pluginScopeKey.trim();
  }
  if (isSettingsUsageTab(candidate.usageTab)) {
    intent.usageTab = candidate.usageTab;
  }
  if (typeof candidate.modelProviderId === "string" && candidate.modelProviderId.trim()) {
    intent.modelProviderId = candidate.modelProviderId.trim();
  }
  return intent;
}

function readStoredSettingsIntent(): SettingsSectionIntentEventDetail | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }
  try {
    const raw = window.sessionStorage.getItem(SETTINGS_SECTION_INTENT_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<StoredSettingsSectionIntent> | null;
        if (parsed?.version === 1) {
          const intent = parseStoredIntent(parsed.intent);
          if (intent) {
            return intent;
          }
        }
      } catch {
        // 旧版本直接存 section 字符串，继续按迁移格式读取。
      }
    }
  } catch {
    // 忽略浏览器存储异常，不影响主流程。
  }
  return readLegacySettingsIntent();
}

function clearIntentIfCurrent(intentId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const current = readStoredSettingsIntent();
  if (current?.intentId && current.intentId !== intentId) {
    return;
  }
  try {
    window.sessionStorage.removeItem(SETTINGS_SECTION_INTENT_KEY);
    removeLegacySettingsIntentKeys();
  } catch {
    // 忽略浏览器存储异常，不影响主流程。
  }
}

function scheduleIntentConsumption(intent: SettingsSectionIntentEventDetail): void {
  if (!intent.intentId) {
    return;
  }
  if (consumptionSnapshot?.intentId !== intent.intentId) {
    consumptionSnapshot = intent;
  }
  const intentId = intent.intentId;
  queueMicrotask(() => {
    if (consumptionSnapshot?.intentId === intentId) {
      consumptionSnapshot = undefined;
    }
    // 只清当前这次意图；监听器同步写入的新意图由它自己的消费周期负责。
    clearIntentIfCurrent(intentId);
  });
}

function getIntentSnapshot(): SettingsSectionIntentEventDetail | undefined {
  if (consumptionSnapshot) {
    return consumptionSnapshot;
  }
  const intent = readStoredSettingsIntent();
  if (!intent) {
    return undefined;
  }
  if (intent.intentId) {
    latestIntentId = intent.intentId;
  }
  scheduleIntentConsumption(intent);
  return intent;
}

function consumePendingSettingsSection(
  fallbackSection: SettingsSectionId = "general",
): SettingsSectionId {
  const section = getIntentSnapshot()?.section;
  if (section && isSettingsSectionId(section)) {
    return resolveSettingsSection(section, fallbackSection);
  }
  return fallbackSection;
}

function setPendingPluginTab(tab: SettingsPluginTabTarget): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(SETTINGS_PLUGIN_TAB_INTENT_KEY, tab);
  } catch {
    // 忽略浏览器存储异常，不影响设置页打开。
  }
}

export function consumePendingSettingsPluginTab(): SettingsPluginTabTarget | undefined {
  const pluginTab = getIntentSnapshot()?.pluginTab;
  return isSettingsPluginTab(pluginTab) ? pluginTab : undefined;
}

export function consumePendingSettingsPluginOrigin(): SettingsPluginNavigationOrigin | undefined {
  const pluginOrigin = getIntentSnapshot()?.pluginOrigin;
  return pluginOrigin === "plugin-store" ? pluginOrigin : undefined;
}

export function consumePendingSettingsPluginScopeKey(): string | undefined {
  const pluginScopeKey = getIntentSnapshot()?.pluginScopeKey?.trim();
  return pluginScopeKey || undefined;
}

function clearIntentField(field: "pluginOrigin" | "pluginScopeKey", legacyKey: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const current = readStoredSettingsIntent();
  if (!current) {
    try {
      window.sessionStorage.removeItem(legacyKey);
    } catch {
      // 忽略浏览器存储异常，不影响主流程。
    }
    return;
  }
  if (!current[field]) {
    return;
  }
  const next = { ...current };
  delete next[field];
  removeLegacySettingsIntentKeys();
  writeStoredIntent(next);
  if (consumptionSnapshot?.intentId === current.intentId) {
    consumptionSnapshot = next;
  }
}

export function clearPendingSettingsPluginScopeKey(): void {
  clearIntentField("pluginScopeKey", SETTINGS_PLUGIN_SCOPE_KEY_INTENT_KEY);
}

export function clearPendingSettingsPluginOrigin(): void {
  clearIntentField("pluginOrigin", SETTINGS_PLUGIN_ORIGIN_INTENT_KEY);
}

export function consumePendingSettingsUsageTab(): SettingsUsageTabTarget | undefined {
  const usageTab = getIntentSnapshot()?.usageTab;
  return isSettingsUsageTab(usageTab) ? usageTab : undefined;
}

export function consumePendingSettingsModelProviderTarget():
  | SettingsModelProviderTarget
  | undefined {
  const providerId = getIntentSnapshot()?.modelProviderId?.trim();
  return providerId ? { providerId } : undefined;
}

export function shouldFallbackSettingsUsageTabToApp({
  activeTab,
  checkingCodingPlanTab,
  loadingModelProviders,
  showCodingPlanTab,
}: {
  activeTab: SettingsUsageTabTarget;
  checkingCodingPlanTab: boolean;
  loadingModelProviders: boolean;
  showCodingPlanTab: boolean;
}): boolean {
  // Coding Plan 跳转意图可能先于 provider/entitlement 数据完成加载。
  // 只有确认不再 loading 且仍没有有效套餐时才回退到 App Usage，避免“更多”点击后被首帧误改回默认 tab。
  return (
    activeTab === "codingPlan" &&
    !showCodingPlanTab &&
    !loadingModelProviders &&
    !checkingCodingPlanTab
  );
}

export function addPendingSettingsSectionListener(
  listener: (section: SettingsSectionId, detail?: SettingsSectionIntentEventDetail) => void,
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handleIntent = (event: Event) => {
    const detail = (event as CustomEvent<SettingsSectionIntentEventDetail>).detail;
    if (!detail?.section || !isSettingsSectionId(detail.section)) {
      return;
    }
    if (detail.intentId) {
      const stored = readStoredSettingsIntent();
      if (stored?.intentId && stored.intentId !== detail.intentId) {
        return;
      }
      if (!stored?.intentId && latestIntentId && latestIntentId !== detail.intentId) {
        return;
      }
      latestIntentId = detail.intentId;
      // 事件 detail 已携带完整意图；读取与清存储都延迟到同一微任务周期，
      // 避免前一个 listener 同步写入新意图后，后一个 listener 把旧事件清掉。
      scheduleIntentConsumption(detail);
    }
    listener(detail.section, detail);
  };

  window.addEventListener(SETTINGS_SECTION_INTENT_EVENT, handleIntent);
  return () => {
    window.removeEventListener(SETTINGS_SECTION_INTENT_EVENT, handleIntent);
  };
}
