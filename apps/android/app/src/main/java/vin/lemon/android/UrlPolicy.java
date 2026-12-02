package vin.lemon.android;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/**
 * 纯 Java 的本机来源策略；无 Android 依赖，可直接单元测试。
 *
 * <p>WebView 可访问手机内回环运行时与 Worker 托管的 HTTPS 远控页；
 * 其他 HTTPS 链接交给系统浏览器，其余协议一律拒绝。远控页不依赖本机 Node 就绪。
 */
public final class UrlPolicy {
    private static final int MAX_URL_LENGTH = 8192;

    private UrlPolicy() {}

    public enum Navigation { IN_APP, MIRROR, EXTERNAL_HTTPS, BLOCK }

    /** 本机运行时 origin；端口由内核分配后在启动时传入。 */
    public static final class LocalOrigin {
        private final int port;

        public LocalOrigin(int port) {
            if (port < 1 || port > 65535) throw new IllegalArgumentException("Invalid local port");
            this.port = port;
        }

        public int port() { return port; }
        public String origin() { return "http://127.0.0.1:" + port; }
        public String launchUrl() { return origin() + "/"; }

        /** 只接受本 origin 的 http GET 页面；拒绝 userinfo、fragment 与其它主机。 */
        public boolean allows(String value) {
            if (value == null || value.isEmpty() || value.length() > MAX_URL_LENGTH) return false;
            try {
                URI uri = new URI(value);
                if (!"http".equalsIgnoreCase(uri.getScheme()) || uri.isOpaque()) return false;
                if (uri.getRawUserInfo() != null || uri.getFragment() != null) return false;
                if (!"127.0.0.1".equals(uri.getHost()) || uri.getPort() != port) return false;
                String path = uri.getRawPath();
                return path != null && path.startsWith("/");
            } catch (URISyntaxException exception) {
                return false;
            }
        }
    }

    public static Navigation localNavigation(LocalOrigin origin, String value) {
        return localNavigation(origin, null, value);
    }

    /**
     * 结合当前 MIRROR 会话 host 的导航判定：
     * 1) 本机回环 origin 为 IN_APP；
     * 2) 默认 HTTPS 端口下的 `/p/<roomId>` 或同 host 的 MIRROR SPA 子路径为 MIRROR；
     * 3) 其它合法 HTTPS 为 EXTERNAL_HTTPS；其余一律 BLOCK。
     */
    public static Navigation localNavigation(LocalOrigin origin, String mirrorHost, String value) {
        if (origin != null && origin.allows(value)) return Navigation.IN_APP;
        if (value == null || value.isEmpty() || value.length() > MAX_URL_LENGTH) {
            return Navigation.BLOCK;
        }
        try {
            URI uri = new URI(value);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.isOpaque()
                    || uri.getHost() == null || uri.getRawUserInfo() != null) {
                return Navigation.BLOCK;
            }
            if (uri.getPort() == -1) {
                String path = uri.getRawPath();
                if (path != null && path.startsWith("/p/") && path.length() > 3) {
                    return Navigation.MIRROR;
                }
                if (mirrorHost != null && !mirrorHost.isEmpty()
                        && mirrorHost.equalsIgnoreCase(uri.getHost())) {
                    return Navigation.MIRROR;
                }
            }
            return Navigation.EXTERNAL_HTTPS;
        } catch (URISyntaxException exception) {
            return Navigation.BLOCK;
        }
    }

    /** 本机页面与镜像页都在应用内导航；其余导航按 {@link #localNavigation} 处理。 */
    public static boolean isInApp(LocalOrigin origin, String value) {
        return isInApp(origin, null, value);
    }

    /** 结合当前 MIRROR 会话 host 判断目标 URL 是否留在应用内。 */
    public static boolean isInApp(LocalOrigin origin, String mirrorHost, String value) {
        Navigation action = localNavigation(origin, mirrorHost, value);
        return action == Navigation.IN_APP || action == Navigation.MIRROR;
    }

    /** 提取默认 HTTPS 端口且无 userinfo 的小写主机名；不满足条件返回 null。 */
    public static String httpsDefaultPortHost(String value) {
        if (value == null || value.isEmpty() || value.length() > MAX_URL_LENGTH) return null;
        try {
            URI uri = new URI(value);
            if (uri.isOpaque() || !"https".equalsIgnoreCase(uri.getScheme())
                    || uri.getHost() == null || uri.getRawUserInfo() != null
                    || uri.getPort() != -1) {
                return null;
            }
            return uri.getHost().toLowerCase(Locale.ROOT);
        } catch (URISyntaxException exception) {
            return null;
        }
    }

    /** 判断 URL 是否属于当前 MIRROR 会话的精确 HTTPS host（默认端口、无 userinfo）。 */
    public static boolean matchesMirrorHost(String value, String mirrorHost) {
        if (mirrorHost == null || mirrorHost.isEmpty()) return false;
        String host = httpsDefaultPortHost(value);
        return host != null && mirrorHost.equalsIgnoreCase(host);
    }

    /**
     * 文件选择来源校验：本机页面认当前回环 origin；MIRROR 页面只认精确 HTTPS host，
     * 不依赖本机 Node 是否已启动。
     */
    public static boolean isTrustedFileChooserSource(
            LocalOrigin origin, String mirrorHost, String url) {
        if (url == null) return false;
        if (origin != null && origin.allows(url)) return true;
        return matchesMirrorHost(url, mirrorHost);
    }

    /**
     * 本机服务端被系统回收后可能换端口恢复；把仍属于旧 origin 的页面换到新 origin。
     * 保留 path/query（本机页面不允许 fragment），旧页面不属于旧 origin 时回到工作区首页。
     */
    public static String rebaseLocalPage(LocalOrigin previous, LocalOrigin next, String value) {
        if (next == null) return null;
        if (previous == null || !previous.allows(value)) return next.launchUrl();
        return next.origin() + value.substring(previous.origin().length());
    }
}
