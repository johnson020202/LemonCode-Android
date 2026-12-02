package vin.lemon.android;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/**
 * 首页入口契约：connect 与 reconnect 曾同时可见且都调用无参 launchRuntime()，
 * 属于重复入口。这里锁定布局只保留一个本机工作区入口，防止后续又加回第二个。
 */
public final class HomeEntryContractTest {
    @Test public void homeLayoutHasSingleLocalWorkspaceEntry() throws Exception {
        File layout = new File("src/main/res/layout/activity_main.xml");
        if (!layout.isFile()) {
            layout = new File("apps/android/app/src/main/res/layout/activity_main.xml");
        }
        assertTrue("layout not found: " + layout.getAbsolutePath(), layout.isFile());
        String xml = new String(Files.readAllBytes(layout.toPath()), StandardCharsets.UTF_8);
        assertEquals(1, count(xml, "android:id=\"@+id/connect\""));
        assertEquals(0, count(xml, "android:id=\"@+id/reconnect\""));
        assertEquals(0, count(xml, "@string/reconnect"));
    }

    @Test public void runtimeHardeningKeepsOneOwnerAndStaleResultsOut() throws Exception {
        File source = new File("src/main/java/vin/lemon/android/MainActivity.java");
        if (!source.isFile()) {
            source = new File("apps/android/app/src/main/java/vin/lemon/android/MainActivity.java");
        }
        assertTrue("MainActivity not found: " + source.getAbsolutePath(), source.isFile());
        String java = new String(Files.readAllBytes(source.toPath()), StandardCharsets.UTF_8);
        assertTrue(java.contains("AndroidRuntime.prepareAndStartServer(this)"));
        assertTrue(java.contains("resetGeneration += 1"));
        assertTrue(java.contains("starter != null || syncing || resetting"));
        assertTrue(java.contains("generation != resetGeneration"));
        assertTrue(java.contains("activePort != port"));
        assertTrue(java.contains("pendingInstallApk"));
        assertTrue(java.contains("resumePendingInstall()"));
        assertTrue(java.contains("UrlPolicy.localNavigation(activeOrigin, mirrorSessionHost, url)"));
        assertFalse(java.contains("pickerInFlight || source != webView || activeOrigin == null"));
    }

    private static int count(String text, String needle) {
        int count = 0;
        int index = 0;
        while ((index = text.indexOf(needle, index)) >= 0) {
            count++;
            index += needle.length();
        }
        return count;
    }
}
