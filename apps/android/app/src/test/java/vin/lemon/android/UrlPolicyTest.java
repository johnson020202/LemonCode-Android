package vin.lemon.android;

import static org.junit.Assert.*;

import org.junit.Test;

public final class UrlPolicyTest {
    private static final UrlPolicy.LocalOrigin LOCAL = new UrlPolicy.LocalOrigin(41234);

    @Test public void acceptsOnlyTheLocalRuntimeOrigin() {
        assertEquals("http://127.0.0.1:41234", LOCAL.origin());
        assertEquals("http://127.0.0.1:41234/", LOCAL.launchUrl());
        assertTrue(LOCAL.allows("http://127.0.0.1:41234/"));
        assertTrue(LOCAL.allows("http://127.0.0.1:41234/p/room"));
        assertTrue(LOCAL.allows("http://127.0.0.1:41234/assets/app.js?v=1"));
        assertEquals(UrlPolicy.Navigation.IN_APP, UrlPolicy.localNavigation(LOCAL, "http://127.0.0.1:41234/"));
    }

    @Test public void rejectsOtherHostsPortsAndSchemes() {
        for (String value : new String[]{
                "http://127.0.0.1:41235/", "http://127.0.0.1/", "http://localhost:41234/",
                "http://[::1]:41234/", "https://127.0.0.1:41234/", "http://127.0.0.1:41234.evil/",
                "http://user@127.0.0.1:41234/", "http://127.0.0.1:41234/#frag",
                "file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "content://media/1",
                "intent://x#Intent;end", "", "not a url"}) {
            assertFalse(value, LOCAL.allows(value));
        }
    }

    @Test public void externalHttpsLinksGoToTheSystemBrowser() {
        assertEquals(UrlPolicy.Navigation.EXTERNAL_HTTPS,
                UrlPolicy.localNavigation(LOCAL, "https://example.com/docs"));
        for (String value : new String[]{"file:///data/x", "javascript:alert(1)", "http://example.com/",
                "content://x", "https://user:pass@example.com/"}) {
            assertEquals(value, UrlPolicy.Navigation.BLOCK, UrlPolicy.localNavigation(LOCAL, value));
        }
    }

    @Test public void mirrorPairingLinksStayInTheWebView() {
        assertEquals(UrlPolicy.Navigation.MIRROR,
                UrlPolicy.localNavigation(LOCAL, "https://room.example.com/p/abc#c=token"));
        assertTrue(UrlPolicy.isInApp(LOCAL, "https://room.example.com/p/abc#c=token"));
        assertEquals(UrlPolicy.Navigation.EXTERNAL_HTTPS,
                UrlPolicy.localNavigation(LOCAL, "https://example.com/p/"));
        assertEquals(UrlPolicy.Navigation.EXTERNAL_HTTPS,
                UrlPolicy.localNavigation(LOCAL, "https://example.com/docs"));
        assertEquals(UrlPolicy.Navigation.BLOCK,
                UrlPolicy.localNavigation(LOCAL, "https://user:pass@example.com/p/abc"));
        assertEquals(UrlPolicy.Navigation.BLOCK,
                UrlPolicy.localNavigation(LOCAL, "http://example.com/p/abc"));
        assertFalse(UrlPolicy.isInApp(LOCAL, "https://example.com/docs"));
    }

    @Test public void mirrorSessionKeepsSameHostSpaPathsWithoutALocalOrigin() {
        assertEquals(UrlPolicy.Navigation.MIRROR,
                UrlPolicy.localNavigation(null, "room.example.com", "https://room.example.com/settings?tab=models"));
        assertEquals(UrlPolicy.Navigation.MIRROR,
                UrlPolicy.localNavigation(LOCAL, "room.example.com", "https://ROOM.example.com/#/chat"));
        assertTrue(UrlPolicy.isInApp(null, "room.example.com", "https://room.example.com/"));
        assertEquals(UrlPolicy.Navigation.EXTERNAL_HTTPS,
                UrlPolicy.localNavigation(LOCAL, "room.example.com", "https://other.example.com/settings"));
        assertEquals(UrlPolicy.Navigation.EXTERNAL_HTTPS,
                UrlPolicy.localNavigation(LOCAL, "room.example.com", "https://room.example.com:444/settings"));
        assertEquals(UrlPolicy.Navigation.BLOCK,
                UrlPolicy.localNavigation(LOCAL, "room.example.com", "https://user@room.example.com/settings"));
        assertEquals(UrlPolicy.Navigation.BLOCK,
                UrlPolicy.localNavigation(LOCAL, "room.example.com", "http://room.example.com/settings"));
        assertTrue(UrlPolicy.isTrustedFileChooserSource(
                null, "room.example.com", "https://room.example.com/settings"));
        assertTrue(UrlPolicy.isTrustedFileChooserSource(
                LOCAL, null, "http://127.0.0.1:41234/"));
        assertFalse(UrlPolicy.isTrustedFileChooserSource(
                null, "room.example.com", "https://other.example.com/settings"));
        assertFalse(UrlPolicy.isTrustedFileChooserSource(
                null, "room.example.com", "https://room.example.com:8443/settings"));
        assertFalse(UrlPolicy.isTrustedFileChooserSource(
                null, "room.example.com", "https://user@room.example.com/settings"));
        assertFalse(UrlPolicy.isTrustedFileChooserSource(
                null, null, "https://room.example.com/p/abc"));
    }

    @Test public void rebaseLocalPageKeepsPathAndQueryAfterPortChange() {
        UrlPolicy.LocalOrigin next = new UrlPolicy.LocalOrigin(41235);
        assertEquals("http://127.0.0.1:41235/?task=sess_1",
                UrlPolicy.rebaseLocalPage(LOCAL, next,
                        "http://127.0.0.1:41234/?task=sess_1"));
        assertEquals("http://127.0.0.1:41235/p/room?x=1",
                UrlPolicy.rebaseLocalPage(LOCAL, next,
                        "http://127.0.0.1:41234/p/room?x=1"));
        assertEquals("http://127.0.0.1:41235/",
                UrlPolicy.rebaseLocalPage(LOCAL, next, "https://example.com/p/room"));
        assertEquals("http://127.0.0.1:41235/",
                UrlPolicy.rebaseLocalPage(null, next, "http://127.0.0.1:41234/?task=x"));
        assertNull(UrlPolicy.rebaseLocalPage(LOCAL, null, "http://127.0.0.1:41234/x"));
    }

    @Test public void invalidPortsAndMissingOriginFailClosed() {
        for (int port : new int[]{0, -1, 65536, 100000}) {
            try {
                new UrlPolicy.LocalOrigin(port);
                fail("Should reject port " + port);
            } catch (IllegalArgumentException expected) {
                // 端口范围之外一律拒绝。
            }
        }
        assertEquals(UrlPolicy.Navigation.BLOCK, UrlPolicy.localNavigation(null, "http://127.0.0.1:41234/"));
        // 远控由 Worker 提供 HTTPS 页面，不应等待本机 Node 解包和启动。
        assertEquals(UrlPolicy.Navigation.MIRROR,
                UrlPolicy.localNavigation(null, "https://code.lemon.vin/p/abcdefgh#c=once"));
        assertTrue(UrlPolicy.isInApp(null, "https://code.lemon.vin/p/abcdefgh#c=once"));
        assertEquals(UrlPolicy.Navigation.BLOCK,
                UrlPolicy.localNavigation(null, "http://code.lemon.vin/p/abcdefgh"));
        assertFalse(LOCAL.allows(null));
        assertFalse(LOCAL.allows("http://127.0.0.1:41234" + "a".repeat(9000)));
    }
}
