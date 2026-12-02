/* eslint-disable max-lines -- Web 入口集中编排启动、路由与 workspace shell wiring，与 Root.tsx 同样先保持入口收口，避免跨层状态拆散。 */
import { MirrorSessionGate } from "./remote/MirrorSessionGate.js";
import { createRoot } from "react-dom/client";
import {
  AppErrorBoundary,
  Root,
  LCodeIntlProvider,
  generateMobileDeviceFingerprint,
  playTaskNotificationSound,
  setStreamClientId,
  type Theme,
} from "@lcode/ui";
import "@lcode/ui/styles.css";
import { connectViaWebSocket } from "@lcode/client";
import { WebCallbackPage } from "./auth/WebCallbackPage.js";
import { createWebAuthService } from "./auth/webAuthService.js";
import { WEB_ZAI_OAUTH_CONFIG, resolveWebAuthDevReturnTo } from "./auth/webZaiOAuthConfig.js";
import { parseOAuthState, resolveSafeAppReturnTo } from "./auth/oauthStateCodec.js";
import { resolveWebCommunityUrl, resolveWebHelpConfig } from "./communityUrl.js";
import {
  ConversationShareLandingLoader,
  ConversationShareLandingStatus,
} from "./share/ConversationShareLandingPage.js";
import {
  ConversationSharePreviewClient,
  resolveConversationShareRouteLocale,
} from "./share/conversationSharePreviewClient.js";
import {
  isConversationSharePath,
  resolveConversationShareCodeFromPath,
} from "./share/conversationShareRoute.js";
import type { IPlatformService, RemoteTarget, ServerRemoteInfo } from "@lcode/shared";
import { parsePairingDeepLink, type PairingDeepLinkRoute } from "./remote/pairingDeepLink.js";
import { WEB_DEFAULT_THEME, resolveWebInitialTheme } from "./webThemeSeed.js";
import { saveWebFile } from "./saveWebFile.js";

// AndroidX WebView 的受限本机消息通道；原生侧同时校验主框架和回环来源。
declare global {
  interface Window {
    lemonAndroid?: { postMessage(message: string): void };
    /** 原生收到 lcode://oauth/callback 后调用；见 MainActivity.deliverOAuthCallback。 */
    __lcodeDeliverOAuthCallback?: (url: string) => void;
  }
}

/** 在安卓壳内把命令交给原生处理；不在壳内或桥不可用时返回 false。 */
function postAndroidCommand(command: string): boolean {
  if (window.location.hostname !== "127.0.0.1") {
    return false;
  }
  if (typeof window.lemonAndroid?.postMessage !== "function") {
    return false;
  }
  try {
    window.lemonAndroid.postMessage(command);
    return true;
  } catch {
    return false;
  }
}

/**
 * 浏览器授权回调的订阅者。
 *
 * <p>Web/安卓壳内没有 Electron 的 deep link 通道：原生在收到
 * `lcode://oauth/callback` 后调用 {@link window.__lcodeDeliverOAuthCallback}，
 * 这里再分发给 Root 注册的监听器。没有这层时，浏览器授权成功也回不到应用。
 */
const oauthCallbackListeners = new Set<(url: string) => void>();
/** 原生可能在 React 挂载前就送达回调；先排队，等 Root 注册监听器时补发。 */
const pendingOAuthCallbacks: string[] = [];

function flushOAuthCallbacks(): void {
  while (pendingOAuthCallbacks.length > 0 && oauthCallbackListeners.size > 0) {
    const url = pendingOAuthCallbacks.shift();
    if (url === undefined) break;
    for (const listener of oauthCallbackListeners) {
      try {
        listener(url);
      } catch {
        // 单个监听器异常不应影响其它订阅者或主流程。
      }
    }
  }
}

function deliverOAuthCallback(url: string): void {
  if (typeof url !== "string" || url.length === 0) return;
  if (oauthCallbackListeners.size === 0) {
    pendingOAuthCallbacks.push(url);
    return;
  }
  for (const listener of oauthCallbackListeners) {
    try {
      listener(url);
    } catch {
      // 同上。
    }
  }
  // 页面确认收到后原生才清除暂存，避免页面重载时回调被永久丢弃。
  postAndroidCommand("oauth-ack");
}

if (typeof window !== "undefined") {
  window.__lcodeDeliverOAuthCallback = deliverOAuthCallback;
}

function resolveWebThemePreference(defaultTheme: Theme = WEB_DEFAULT_THEME): Theme {
  const saved = localStorage.getItem("lcode-theme");
  return resolveWebInitialTheme({ storedTheme: saved, defaultTheme });
}

// 初始化主题：默认 Zai dark，后续由 useTheme hook 接管
// system 模式下需要查询系统偏好；非 system 模式直接用存储值。
// 首帧写点与 useTheme.ts 的 THEME_OPTIONS 注册表保持同步（新增主题需同步此处）：
// 深基底挂 dark + theme-<id>、浅基底只挂 theme-<id>，让 React 接管前即呈现新主题差量色。
{
  // 主题 id → 明暗基底（useTheme.ts THEME_OPTIONS 静态子集的引导映射）。
  const BOOTSTRAP_THEME_BASES = {
    "zai-light": "light",
    "zai-dark": "dark",
    "sepia-light": "light",
    "midnight-blue": "dark",
    "forest-dark": "dark",
  } as const;
  type BootstrapAppliedTheme = keyof typeof BOOTSTRAP_THEME_BASES;

  // 分享页没有本地主题配置时使用浅色，已有配置仍然沿用；其他 Web 页面继续默认深色。
  // resolveWebInitialTheme 已按白名单校验并归一，返回值必为合法主题。
  const saved = resolveWebThemePreference(
    isConversationSharePath(window.location.pathname) ? "zai-light" : undefined,
  );
  const appliedTheme: BootstrapAppliedTheme =
    saved === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "zai-dark"
        : "zai-light"
      : saved === "dark"
        ? "zai-dark"
        : saved === "light"
          ? "zai-light"
          : saved;
  document.documentElement.classList.toggle("dark", BOOTSTRAP_THEME_BASES[appliedTheme] === "dark");
  // toggle 其余 theme-* 为 false 等价清空，防 SPA 内重放引导时残留上一个主题类。
  for (const themeId of Object.keys(BOOTSTRAP_THEME_BASES)) {
    document.documentElement.classList.toggle(`theme-${themeId}`, themeId === appliedTheme);
  }
}

async function resolveFeedbackUrl(): Promise<string | undefined> {
  return (await resolveWebHelpConfig()).feedback_url;
}

const root = createRoot(document.getElementById("root")!);
const webAuthService = createWebAuthService();

// 初始化 Web 端流式 clientId，确保所有 hook 在首次渲染前就使用稳定 ID
{
  setStreamClientId(generateMobileDeviceFingerprint());
}

interface WebBootstrapResult {
  wsUrl: string;
  initialWorkspaceAbsPath?: string;
  initialWorkspaceIdentity?: string;
  initialTaskId?: string;
  restoreSession?: boolean;
  allowOpenWorkspace?: boolean;
}

// connectViaWebSocket 的返回即 app shell 需要的 services 面;不直接命名 IServiceAccessor,
// 避免 packages/web 为类型引入对 @lcode/services 的直接依赖。
type WebServices = Awaited<ReturnType<typeof connectViaWebSocket>>;

function isWebOAuthCallback(params: URLSearchParams): boolean {
  return (
    ["/cn/share/callback", "/share/callback"].includes(window.location.pathname) &&
    params.has("state") &&
    (params.has("code") || params.has("error"))
  );
}

function renderWebAuthCallbackPage(): void {
  document.title = "LCode - Sign In";
  const callbackState = parseOAuthState(
    new URLSearchParams(window.location.search).get("state") ?? "",
  );
  const safeRetryTarget = resolveSafeAppReturnTo(callbackState?.app_return_to);
  root.render(
    <WebCallbackPage
      authService={webAuthService}
      onSuccess={({ appReturnTo }) => {
        window.location.replace(appReturnTo ?? "/");
      }}
      onRetry={() => {
        window.location.replace(safeRetryTarget ?? "/");
      }}
    />,
  );
}

async function renderConversationSharePage(): Promise<void> {
  // 页面语言跟随路径前缀：/cn/share 中文，裸 /share 英文。
  const routeLocale = resolveConversationShareRouteLocale(window.location.pathname);
  // index.html 固定 lang="en"；不同步会让中文分享页对无障碍与浏览器翻译都报错语言。
  document.documentElement.lang = routeLocale;
  // 分享页必须设置 title：否则浏览器标签只显示 index.html 的通用标题。
  // 会话标题要等 preview 加载完，先给一个语言正确的兜底。
  document.title = routeLocale === "zh-CN" ? "LCode 会话分享" : "LCode Conversation Share";
  const shareCode = resolveConversationShareCodeFromPath(window.location.pathname);
  if (!shareCode) {
    root.render(
      <ConversationShareLandingStatus
        state={{ kind: "error", error: "invalid_contract" }}
        locale={routeLocale}
      />,
    );
    return;
  }

  const endpointOrigin =
    import.meta.env.VITE_LCODE_BASE_URL?.trim().replace(/\/+$/u, "") || window.location.origin;
  const mockMode =
    import.meta.env.DEV && import.meta.env.VITE_CONVERSATION_SHARE_PREVIEW_MOCK === "true";
  // Share 加载失败不能只有通用 network 文案：需要区分 mock、endpoint 配置或跨域 fetch。
  // 这里只记录运行时路由与 endpoint，不记录完整 pathname，避免把 share code 写入日志。
  console.info("[conversation-share-web]", "preview_runtime_initialized", {
    browserOrigin: window.location.origin,
    routeKind: "canonical",
    endpointOrigin,
    transport: mockMode ? "mock" : "fetch",
  });
  const client = mockMode
    ? new (
        await import("./share/mockConversationSharePreviewClient.js")
      ).MockConversationSharePreviewClient()
    : new ConversationSharePreviewClient({ baseUrl: `${endpointOrigin}/api/v1` });
  const getMockToken = () =>
    mockMode && window.sessionStorage.getItem("lcode:share:mock-auth") === "owner"
      ? "mock-owner-token"
      : null;
  const onLogout = () => {
    if (mockMode) {
      window.sessionStorage.removeItem("lcode:share:mock-auth");
      window.location.reload();
      return;
    }
    void webAuthService.logout();
  };
  root.render(
    <ConversationShareLandingLoader
      shareCode={shareCode}
      client={client}
      getAccessToken={() => getMockToken() ?? webAuthService.getLCodeJwtToken()}
      onLogin={(provider) => {
        if (mockMode) {
          window.sessionStorage.setItem("lcode:share:mock-auth", "owner");
          window.location.reload();
          return;
        }
        webAuthService.startLogin({
          provider,
          appReturnTo: window.location.href,
          redirectUri: WEB_ZAI_OAUTH_CONFIG.shareRedirectUri,
          devReturnTo: resolveWebAuthDevReturnTo(WEB_ZAI_OAUTH_CONFIG),
        });
      }}
      onLogout={onLogout}
      locale={routeLocale}
      theme={resolveWebThemePreference("zai-light")}
    />,
  );
}

function createWebPlatform(): IPlatformService {
  return {
    canSelectFilePath: false,
    async writeClipboardText(text) {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard is unavailable");
      await navigator.clipboard.writeText(text);
    },
    // Web 端无法打开系统目录选择框
    selectDirectory: () => Promise.resolve(null),
    // Web 端无法打开系统文件选择框
    selectFile: () => Promise.resolve(null),
    selectFiles: () => Promise.resolve([]),
    saveFile: saveWebFile,
    getPathForFile: () => null,
    createTempTextAttachment: () =>
      Promise.reject(new Error("Temporary text attachments require a desktop host")),
    onRemoteConnectionLog: () => () => {},
    onRemoteSessionClosed: () => () => {},
    // Web 端无多窗口管理
    activateOrSetWorkspace: () => Promise.resolve({ activated: false }),
    // TODO(web-remote-workspace): 普通 Web 模式先只保证 server 本地工作区可用。
    // 远程 WebSocket 只暴露部分 service，与 Root/RemoteServiceAccess 需要的完整
    // accessor 不匹配，直接打开 ?remote=<id> 会在项目向导或首屏卡住。
    connectRemote(options: RemoteTarget) {
      return Promise.resolve({
        success: false,
        error: `Remote connect is not supported in Web mode yet: ${options.kind}`,
      });
    },
    cancelPendingRemoteConnection: (_requestId?: string) => Promise.resolve(),
    disposeRemoteSession: () => Promise.resolve(),
    // 只要在安卓壳内（原生注入了 lemonAndroid）就启用；镜像页同样需要实时动态。
    // 扫码/手输网址仍由原生侧限制为本机回环页，这里只影响按钮是否出现。
    ...(typeof window.lemonAndroid?.postMessage === "function"
      ? {
          supportsLiveTaskNotifications: true,
          ...(window.location.hostname === "127.0.0.1"
            ? {
                scanRemoteConnection: () => {
                  window.lemonAndroid!.postMessage("scan");
                },
                enterRemoteConnectionUrl: () => {
                  window.lemonAndroid!.postMessage("url");
                },
              }
            : {}),
        }
      : {}),
    isDockerAvailable: () => Promise.resolve(false),
    listWSLDistros: () => Promise.resolve([]),
    listDockerContainers: () => Promise.resolve([]),
    listSSHConfigAliases: () => Promise.resolve([]),
    loadMcpFromUserDirectory: () => Promise.resolve({ servers: [] }),
    saveMcpToUserDirectory: () =>
      Promise.resolve({
        success: false,
        error: "MCP native directory management requires a desktop attachment",
      }),
    migrateLegacyCommonMcp: () =>
      Promise.resolve({
        servers: {},
        totalCount: 0,
        importedCount: 0,
        skippedCount: 0,
      }),
    openExternal: (url) => {
      // 安卓壳内由原生直接发起 ACTION_VIEW：WebView 里 window.open 拿不到地址，
      // 供应商授权、MCP 授权等登录跳转会直接失败。
      if (postAndroidCommand(`open ${url}`)) {
        return;
      }
      window.open(url, "_blank", "noopener,noreferrer");
    },
    openFeedback: async () => {
      const feedbackUrl = await resolveFeedbackUrl();
      if (!feedbackUrl) {
        return;
      }
      if (postAndroidCommand(`open ${feedbackUrl}`)) {
        return;
      }
      window.open(feedbackUrl, "_blank", "noopener,noreferrer");
    },
    openCommunity: async () => {
      const locale = document.documentElement.lang === "en-US" ? "en-US" : "zh-CN";
      const communityUrl = await resolveWebCommunityUrl(locale);
      if (!communityUrl) {
        return;
      }
      if (postAndroidCommand(`open ${communityUrl}`)) {
        return;
      }
      window.open(communityUrl, "_blank", "noopener,noreferrer");
    },
    canOpenCommunity: async (locale) => {
      const communityUrl = await resolveWebCommunityUrl(locale);
      return typeof communityUrl === "string" && communityUrl.length > 0;
    },
    openInFileManager: () =>
      Promise.resolve({ success: false, error: "Not supported in web mode" }),
    openExternalFile: () => Promise.resolve({ success: false, error: "Not supported in web mode" }),
    registerOAuthState: (_payload) => {},
    onOAuthCallback: (callback) => {
      // 与桌面端语义一致：注册后返回取消订阅函数。
      oauthCallbackListeners.add(callback);
      // 回调可能比 React 挂载更早到达：先补发排队的，再向原生要可能未投递的那条。
      // 两者只能选一个，否则同一条回调会被处理两次，第二次必然报 state 过期。
      const hadPending = pendingOAuthCallbacks.length > 0;
      flushOAuthCallbacks();
      if (hadPending) {
        postAndroidCommand("oauth-ack");
      } else {
        postAndroidCommand("oauth-pending");
      }
      return () => {
        oauthCallbackListeners.delete(callback);
      };
    },
    onPaymentCallback: () => () => {},
    onShareImport: () => () => {},
    notifyRendererReady: () => {},
    reportTelemetryEvent: async () => {},
    reportArmsCustomEvent: () => Promise.resolve(),
    showTaskNotification: (payload) => {
      const postAndroid = (next: typeof payload): boolean => {
        // 不再限定 127.0.0.1：远程控制页由 Worker 以 https 托管，同样需要发通知。
        // 原生侧 LocalBridgePolicy 会校验来源 host 必须是当前镜像会话，只有 notify
        // 允许来自镜像页，因此这里放开不会扩大原生能力面。
        if (typeof window.lemonAndroid?.postMessage !== "function") {
          return false;
        }
        try {
          window.lemonAndroid.postMessage(
            "notify " +
              JSON.stringify({
                taskId: next.taskId,
                status: next.status,
                title: next.title,
                body: next.body,
                ...(next.startedAt !== undefined ? { startedAt: next.startedAt } : {}),
              }),
          );
          return true;
        } catch {
          return false;
        }
      };

      // 前台抑制只针对「提醒类」通知；进行中/清除必须照常投递。
      // 实时动态是常驻状态条，不是打扰，且它依赖通知真的存在才会进岛，
      // 不能因为用户此刻正看着 App 就不发。
      const isLiveStatus = payload.status === "running" || payload.status === "dismiss";
      if (document.hasFocus() && !isLiveStatus) {
        // 前台完成时终态通知会被抑制；但任务在后台跑过时可能留下常驻进度通知，
        // 这里补一条 dismiss 把它清掉，避免「任务早已结束、通知栏还挂着」。
        if (payload.status === "completed" || payload.status === "failed") {
          postAndroid({ ...payload, status: "dismiss", body: "" });
        }
        return;
      }

      // 安卓壳内：交给原生通知渠道，应用在后台时也能送达并进入任务栏。
      if (postAndroid(payload)) {
        return;
      }

      // dismiss 只用于清除安卓常驻通知；浏览器没有对应目标，直接结束。
      if (payload.status === "dismiss") {
        return;
      }

      if (
        typeof window.Notification === "undefined" ||
        window.Notification.permission !== "granted"
      ) {
        return;
      }

      try {
        new window.Notification(payload.title, {
          body: payload.body,
          silent: true,
        });
        void playTaskNotificationSound();
      } catch {
        // 浏览器通知不可用时静默忽略，避免打断主流程
      }
    },
    // Web 端不需要跨窗口 tab 管理
    syncWindowTabs: () => {},
    // Web 端没有宿主层 Dock / 任务栏徽标，保持空实现以兼容统一平台接口
    syncWindowUnreadCount: () => {},
    syncActiveTaskSession: () => {},
    onFocusTab: () => () => {},
    onNewTab: () => () => {},
    onCloseActiveContextRequest: () => () => {},
    onOpenBrowserUrl: () => () => {},
    onNewTask: () => () => {},
    onOpenWorkspace: () => () => {},
    onWindowFullscreenChanged: () => () => {},
    onTaskNotificationClick: () => () => {},
    exportLogs: () => Promise.resolve({ success: false, error: "Not supported in web mode" }),
    captureWindowScreenshot: () => Promise.resolve(null),
    importChromeBrowserData: (_options) =>
      Promise.resolve({
        success: false,
        cookies: { imported: 0, skipped: 0, failed: 0 },
        localStorage: {
          originsImported: 0,
          entriesImported: 0,
          originsSkipped: 0,
          originsFailed: 0,
        },
        error: "chrome_import_not_supported" as const,
      }),
    clearEmbeddedBrowserData: () =>
      Promise.resolve({ success: false, error: "Not supported in web mode" }),
    // IPlatformService 新增更新提示能力后，Web fallback 没有同步补齐空实现，
    // 根级 typecheck 会直接失败，连与桌面端无关的改动都没法完成校验。
    // Web 端当前没有桌面更新器，先显式 no-op，保持接口完整且不改变现有行为。
    onUpdateReady: () => () => {},
    onUpdateCheckResult: () => () => {},
    onUpdateStateChanged: () => () => {},
    getUpdateState: () => Promise.resolve({ kind: "idle", enabled: true }),
    downloadUpdate: () => Promise.resolve(),
    cancelUpdateDownload: () => Promise.resolve(),
    getDesktopSessionActivity: () => Promise.resolve({ runningAgentSessionCount: 0 }),
    getDesktopZoomLevel: () => Promise.resolve({ zoomLevel: 0 }),
    onDesktopZoomLevelChanged: () => () => {},
    onPostUpdateReleaseNotes: () => () => {},
    acknowledgePostUpdateReleaseNotes: () => Promise.resolve(),
    skipUpdateVersion: () => Promise.resolve(),
    quitAndInstallUpdate: () => Promise.resolve(),
    getInstalledEditors: () => Promise.resolve([]),
    openInEditor: () => Promise.resolve({ success: false, error: "Not supported in web mode" }),
    executeDesktopCommand: () => Promise.resolve(),
    setApplicationLocale: (_locale) => Promise.resolve(),
    setTitleBarTheme: () => Promise.resolve(),
    getDeviceId: () => {
      const nav = globalThis.navigator as Navigator & { platform?: string };
      const platform = nav?.platform ?? "";
      const screenWidth = globalThis.screen?.width;
      const screenHeight = globalThis.screen?.height;
      const colorDepth = globalThis.screen?.colorDepth;
      const parts = [
        platform,
        screenWidth !== undefined ? String(screenWidth) : "",
        screenHeight !== undefined ? String(screenHeight) : "",
        colorDepth !== undefined ? String(colorDepth) : "",
      ];
      return parts.filter(Boolean).join("|");
    },
  };
}

function resolveDefaultWsOrigin(): string {
  return `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}`;
}

async function resolveWebBootstrap(): Promise<WebBootstrapResult> {
  const params = new URLSearchParams(window.location.search);
  const remoteId = params.get("remote");
  const wsUrl = remoteId
    ? `${resolveDefaultWsOrigin()}/ws/remote/${remoteId}`
    : `${resolveDefaultWsOrigin()}/ws`;

  if (remoteId) {
    return { wsUrl };
  }

  try {
    const response = await fetch("/api/server-info", {
      cache: "no-store",
    });
    if (!response.ok) {
      return { wsUrl };
    }
    const serverInfo = (await response.json()) as Partial<ServerRemoteInfo>;
    const workspace = Array.isArray(serverInfo.workspaces) ? serverInfo.workspaces[0] : undefined;
    // 安卓扫码拷贝完成后用 ?task=<会话 ID> 重新加载本机客户端；只接受
    // 与 createSessionId 同构的字符集，避免把任意查询值塞进会话恢复路径。
    const taskId = params.get("task")?.trim();
    return {
      wsUrl,
      ...(workspace?.path ? { initialWorkspaceAbsPath: workspace.path } : {}),
      ...(workspace?.workspaceIdentity
        ? { initialWorkspaceIdentity: workspace.workspaceIdentity }
        : {}),
      ...(taskId && /^[A-Za-z0-9_-]{1,200}$/u.test(taskId) ? { initialTaskId: taskId } : {}),
    };
  } catch {
    return { wsUrl };
  }
}

function WebBootstrapErrorScreen({ message }: { message: string }) {
  return (
    <div className="h-dvh min-h-dvh w-screen bg-background text-foreground">
      <div className="mx-auto flex h-full w-full max-w-lg items-center px-4">
        <section className="w-full rounded-xl border border-card-border bg-card p-5">
          <div className="flex items-center gap-3">
            <span className="size-2 rounded-full bg-destructive" />
            <h1 className="text-ui-xs font-medium">
              {/^zh\b/i.test(navigator.language) ? "Web 启动失败" : "Web bootstrap failed"}
            </h1>
          </div>
          <p className="mt-2 break-all text-ui-xs/relaxed text-foreground-subtle">{message}</p>
          <button
            type="button"
            className="mt-4 rounded-lg border border-border bg-surface px-3 py-2 text-ui-xs text-foreground-subtle hover:bg-surface-hover"
            onClick={() => {
              window.location.reload();
            }}
          >
            {/^zh\b/i.test(navigator.language) ? "重试" : "Retry"}
          </button>
        </section>
      </div>
    </div>
  );
}

function renderWebBootstrapError(error: unknown): void {
  document.title = "LCode - Web";
  root.render(
    <WebBootstrapErrorScreen message={error instanceof Error ? error.message : String(error)} />,
  );
}

// 既有 bootstrap 与手机配对深链共用的 app shell:配对完成后按完全相同的形态渲染镜像 UI。
//
// platform 必须是稳定引用：buildAppShellElement 在镜像页每次重渲染时都会被调用，
// 若这里新建对象，Root 拿到的 platform prop 每次都变，所有依赖它的 effect（通知订阅、
// sessions-index acquire、各类平台能力探测）会随之反复重建——表现就是远程连接后
// 打开对话要等很久。用 memo 在首次调用时创建并复用，避免模块求值期就触碰 window。
let cachedWebPlatform: IPlatformService | null = null;
function getWebPlatform(): IPlatformService {
  cachedWebPlatform ??= createWebPlatform();
  return cachedWebPlatform;
}

function buildAppShellElement(
  services: WebServices,
  bootstrap: Pick<
    WebBootstrapResult,
    | "initialWorkspaceAbsPath"
    | "initialWorkspaceIdentity"
    | "initialTaskId"
    | "restoreSession"
    | "allowOpenWorkspace"
  >,
  navigationStorageKey?: string,
) {
  const platform = getWebPlatform();
  return (
    <AppErrorBoundary>
      <LCodeIntlProvider
        settingService={services.settingService}
        broadcastService={services.broadcastService}
      >
        <Root
          services={services}
          platform={platform}
          initialWorkspaceAbsPath={bootstrap.initialWorkspaceAbsPath}
          initialWorkspaceIdentity={bootstrap.initialWorkspaceIdentity}
          initialTaskId={bootstrap.initialTaskId}
          restoreSession={bootstrap.restoreSession}
          navigationStorageKey={navigationStorageKey}
          allowOpenWorkspace={bootstrap.allowOpenWorkspace}
          preferDirectoryBrowser
          supportsEmbeddedBrowser={false}
          allowRemoteWorkspace={false}
        />
      </LCodeIntlProvider>
    </AppErrorBoundary>
  );
}

// 手机配对深链入口(specs/mobile-remote-control-cf-workers.md「移动端」):
// /p/<roomId>#c=<capability> 先走双方授权,accept 后凭设备凭据按既有 connectViaWebSocket
// 流程连同源 /ws;授权完成后渲染与桌面同构的完整 app shell(镜像 UI,不做能力缩减)。
function MobilePairingGate({ route }: { route: PairingDeepLinkRoute }) {
  return (
    <MirrorSessionGate
      route={route}
      renderWorkspace={(services, navigationStorageKey) =>
        buildAppShellElement(services, {}, navigationStorageKey)
      }
    />
  );
}

function installLocalWebSocketAutoReconnect(
  wsUrl: string,
  initialSocket: WebSocket | null,
  onReconnectReady: (nextSocket: WebSocket, onClose: () => void) => void,
): { onInitialClose: () => void } {
  const BACKOFF_MS = [250, 500, 1_000, 2_000] as const;
  let attempt = 0;
  let reconnecting = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryWake: (() => void) | null = null;
  let activeSocket: WebSocket | null = initialSocket;

  const waitStep = (): Promise<void> =>
    new Promise((resolve) => {
      const delayMs = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)] ?? 2_000;
      attempt += 1;
      const done = () => {
        if (retryTimer !== undefined) clearTimeout(retryTimer);
        retryTimer = undefined;
        retryWake = null;
        resolve();
      };
      retryWake = done;
      retryTimer = setTimeout(done, delayMs);
    });

  const triggerReconnect = () => {
    if (reconnecting) {
      retryWake?.();
      return;
    }
    reconnecting = true;
    void (async () => {
      for (;;) {
        try {
          const nextWs = await new Promise<WebSocket>((resolve, reject) => {
            const candidate = new WebSocket(wsUrl);
            let opened = false;
            candidate.addEventListener("open", () => {
              opened = true;
              resolve(candidate);
            });
            candidate.addEventListener("error", () => {
              if (!opened) reject(new Error("Local WebSocket reconnect error"));
            });
            candidate.addEventListener("close", () => {
              if (!opened) reject(new Error("Local WebSocket closed before open"));
            });
          });
          activeSocket = nextWs;
          attempt = 0;
          reconnecting = false;
          onReconnectReady(nextWs, () => {
            if (activeSocket === nextWs) activeSocket = null;
            triggerReconnect();
          });
          return;
        } catch {
          await waitStep();
        }
      }
    })();
  };

  const wakeIfDisconnected = () => {
    if (reconnecting) {
      retryWake?.();
      return;
    }
    if (activeSocket && activeSocket.readyState !== WebSocket.OPEN) {
      triggerReconnect();
    }
  };

  if (typeof window !== "undefined") {
    const bridgeWindow = window as { __lcodeLocalWakeProbe?: () => void };
    bridgeWindow.__lcodeLocalWakeProbe = wakeIfDisconnected;
    window.addEventListener("online", wakeIfDisconnected);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") wakeIfDisconnected();
    });
  }

  if (activeSocket && activeSocket.readyState !== WebSocket.OPEN) {
    triggerReconnect();
  }

  return {
    onInitialClose: () => {
      if (activeSocket === initialSocket) activeSocket = null;
      triggerReconnect();
    },
  };
}

async function bootstrapWebApp() {
  const params = new URLSearchParams(window.location.search);
  if (isWebOAuthCallback(params)) {
    renderWebAuthCallbackPage();
    return;
  }

  if (isConversationSharePath(window.location.pathname)) {
    await renderConversationSharePage();
    return;
  }

  // 配对深链必须在既有 bootstrap 之前分流:配对阶段没有可用的 /api/server-info,
  // 也不能触发未授权的既有 connectViaWebSocket(会被 Worker 拒绝升级)。
  // 非 /p 路径此处不命中,以下既有行为保持不变。
  const pairingRoute = parsePairingDeepLink(window.location.pathname, window.location.hash);
  if (pairingRoute) {
    root.render(<MobilePairingGate route={pairingRoute} />);
    return;
  }

  let bootstrap: WebBootstrapResult;
  try {
    bootstrap = await resolveWebBootstrap();
  } catch (error) {
    renderWebBootstrapError(error);
    return;
  }

  try {
    let initialSocket: WebSocket | null = null;
    let handleClose: () => void = () => {};
    const services = await connectViaWebSocket(bootstrap.wsUrl, {
      onOpenSocket: (socket) => {
        initialSocket = socket;
      },
      onClose: () => handleClose(),
    });
    const autoReconnect = installLocalWebSocketAutoReconnect(
      bootstrap.wsUrl,
      initialSocket,
      (nextWs, onClose) => {
        services.replaceSocket?.(nextWs, onClose);
        window.dispatchEvent(new Event("online"));
      },
    );
    handleClose = autoReconnect.onInitialClose;
    document.title = "LCode - Web + Server";

    root.render(buildAppShellElement(services, bootstrap));
  } catch (error) {
    renderWebBootstrapError(error);
  }
}

void bootstrapWebApp();
