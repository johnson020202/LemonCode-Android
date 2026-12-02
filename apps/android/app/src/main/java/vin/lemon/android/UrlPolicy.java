package vin.lemon.android;

import java.net.URI;
import java.net.URISyntaxException;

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
        if (origin != null && origin.allows(value)) return Navigation.IN_APP;
        try {
            URI uri = new URI(value);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.isOpaque()
                    || uri.getHost() == null || uri.getRawUserInfo() != null) {
                return Navigation.BLOCK;
            }
            // 镜像配对页留在 WebView：只放行 /p/<roomId> 这一类路径，
            // 其余 https 仍交给系统浏览器确认。
            String path = uri.getRawPath();
            return path != null && path.startsWith("/p/") && path.length() > 3
                    ? Navigation.MIRROR : Navigation.EXTERNAL_HTTPS;
        } catch (URISyntaxException exception) {
            return Navigation.BLOCK;
        }
    }

    /** 本机页面与镜像页都在应用内导航；其余导航按 {@link #localNavigation} 处理。 */
    public static boolean isInApp(LocalOrigin origin, String value) {
        Navigation action = localNavigation(origin, value);
        return action == Navigation.IN_APP || action == Navigation.MIRROR;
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
