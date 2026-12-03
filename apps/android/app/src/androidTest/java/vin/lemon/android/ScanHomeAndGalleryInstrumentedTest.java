package vin.lemon.android;

import static org.junit.Assert.*;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.widget.ScrollView;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;
import org.junit.runner.RunWith;

/** 首页选择停留与相册截图识别的设备端验收。 */
@RunWith(AndroidJUnit4.class)
public final class ScanHomeAndGalleryInstrumentedTest {
    @Test public void homeWaitsForUserChoice() throws Exception {
        MainActivity main = ScanPairingInstrumentedTest.launchMainActivity();
        ScanPairingInstrumentedTest.awaitRuntimeReady(main);
        Thread.sleep(1500);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            assertEquals("Runtime ready must not auto-open the workspace",
                    View.VISIBLE, main.findViewById(R.id.home_panel).getVisibility());
            assertEquals(View.GONE, main.findViewById(R.id.web_panel).getVisibility());
        });
        InstrumentationRegistry.getInstrumentation().runOnMainSync(
                () -> main.findViewById(R.id.connect).performClick());
        ScanPairingInstrumentedTest.awaitWebViewUrl(main, "127.0.0.1", 30_000);
    }

    @Test public void welcomeRemoteEntriesAndUrlValidation() throws Exception {
        MainActivity main = ScanPairingInstrumentedTest.launchMainActivity();
        ScanPairingInstrumentedTest.awaitRuntimeReady(main);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(
                () -> main.findViewById(R.id.connect).performClick());
        ScanPairingInstrumentedTest.awaitWelcomeRemoteControls(main, 90_000);

        android.app.Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
        android.app.Instrumentation.ActivityMonitor monitor = instrumentation.addMonitor(
                ScanActivity.class.getName(), null, false);
        ScanPairingInstrumentedTest.clickWebElement(main,
                "document.querySelector('[data-testid=\\\"login-scan-remote\\\"]').click()");
        android.app.Activity scanner = instrumentation.waitForMonitorWithTimeout(monitor, 15_000);
        assertNotNull("Welcome scan button must open the native scanner", scanner);
        instrumentation.runOnMainSync(scanner::finish);
        ScanPairingInstrumentedTest.awaitResumed(main);
        ScanPairingInstrumentedTest.awaitWelcomeRemoteControls(main, 15_000);

        ScanPairingInstrumentedTest.clickWebElement(main,
                "document.querySelector('[data-testid=\\\"login-enter-remote-url\\\"]').click()");
        ScanPairingInstrumentedTest.awaitRemoteUrlDialog(main);
        ScanPairingInstrumentedTest.setNativeEditorText(main, "https://example.com");
        ScanPairingInstrumentedTest.clickNativeButton(main, AlertDialog.BUTTON_POSITIVE);
        ScanPairingInstrumentedTest.awaitNativeEditorError(main, R.string.remote_url_invalid);
        ScanPairingInstrumentedTest.clickNativeButton(main, AlertDialog.BUTTON_NEGATIVE);
    }

    @Test public void scanControlsScrollToCancelInShortViewport() throws Exception {
        MainActivity main = ScanPairingInstrumentedTest.launchMainActivity();
        ScanActivity scanner = ScanPairingInstrumentedTest.launchScanner(main);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            try {
                ScrollView controls = scanner.findViewById(R.id.scan_controls);
                // 在真实 Activity 布局上模拟键盘或横屏留下的短窗口，而不改设备设置。
                int height = Math.round(120 * scanner.getResources().getDisplayMetrics().density)
                        + controls.getPaddingTop() + controls.getPaddingBottom();
                int width = Math.round(360 * scanner.getResources().getDisplayMetrics().density);
                controls.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                        View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.AT_MOST));
                controls.layout(0, 0, controls.getMeasuredWidth(), controls.getMeasuredHeight());
                View gallery = scanner.findViewById(R.id.scan_gallery);
                View cancel = scanner.findViewById(R.id.scan_cancel);
                assertTrue(controls.canScrollVertically(1));
                controls.scrollTo(0, gallery.getTop());
                assertTrue("Gallery remains reachable", gallery.getTop() >= controls.getScrollY()
                        && gallery.getBottom() <= controls.getScrollY()
                        + controls.getHeight() - controls.getPaddingBottom() - controls.getPaddingTop());
                controls.scrollTo(0, cancel.getBottom());
                assertTrue("Cancel remains reachable", cancel.getBottom() <= controls.getScrollY()
                        + controls.getHeight() - controls.getPaddingBottom() - controls.getPaddingTop());
            } finally {
                scanner.finish();
            }
        });
    }

    @Test public void galleryScreenshotIsRecognized() throws Exception {
        MainActivity main = ScanPairingInstrumentedTest.launchMainActivity();
        ScanPairingInstrumentedTest.awaitRuntimeReady(main);
        ScanActivity scanner = ScanPairingInstrumentedTest.launchScanner(main);
        String testAuthority = InstrumentationRegistry.getInstrumentation()
                .getContext().getPackageName() + ".gallery";
        Uri uri = Uri.parse("content://" + testAuthority + "/pairing-qr.png");
        InstrumentationRegistry.getInstrumentation().runOnMainSync(
                () -> scanner.onActivityResult(42, Activity.RESULT_OK, new Intent().setData(uri)));
        ScanPairingInstrumentedTest.awaitWebViewUrl(main, "code.lemon.vin/p/", 60_000);
        assertTrue("ScanActivity should finish after decoding the gallery QR",
                scanner.isFinishing() || scanner.isDestroyed());
    }
}
