package vin.lemon.android;

import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.fail;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.TextUtils;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;

import org.junit.Test;
import org.junit.runner.RunWith;

/** 设备端验收真实 Activity 回传和同步导入；测试代码不进入正式 APK。 */
@RunWith(AndroidJUnit4.class)
public final class ScanPairingInstrumentedTest {
    private static final int SCAN_REQUEST = 32;

    @Test public void scanResultStartsPairing() throws Exception {
        String url = requiredArgument("scan_url");
        MainActivity main = launchMainActivity();
        awaitRuntimeReady(main);
        ScanActivity scanner = launchScanner(main);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            scanner.setResult(Activity.RESULT_OK,
                    new Intent().putExtra(ScanActivity.EXTRA_RESULT, url));
            scanner.finish();
        });
        awaitWebViewUrl(main, "code.lemon.vin/p/", 30_000);
        String holdMs = InstrumentationRegistry.getArguments().getString("hold_ms", "0");
        Thread.sleep(Long.parseLong(holdMs));
    }

    @Test public void copyScanResultImportsSnapshot() throws Exception {
        String url = requiredArgument("scan_url");
        String expectedText = requiredArgument("expected_text");
        MainActivity main = launchMainActivity();
        awaitRuntimeReady(main);
        ScanActivity scanner = launchScanner(main);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            scanner.setResult(Activity.RESULT_OK,
                    new Intent().putExtra(ScanActivity.EXTRA_RESULT, url));
            scanner.finish();
        });
        awaitWebViewUrl(main, "?task=", 120_000);
        dismissLocalOnboarding(main);
        awaitWebViewText(main, expectedText, 60_000);
    }

    private static String requiredArgument(String name) {
        Bundle arguments = InstrumentationRegistry.getArguments();
        String value = arguments.getString(name);
        assertNotNull("Pass -e " + name + " with a short-lived test URL", value);
        return value;
    }

    static MainActivity launchMainActivity() {
        Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
        Intent intent = new Intent(instrumentation.getTargetContext(), MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        MainActivity main = (MainActivity) instrumentation.startActivitySync(intent);
        instrumentation.waitForIdleSync();
        return main;
    }

    static ScanActivity launchScanner(MainActivity main) throws Exception {
        Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
        Instrumentation.ActivityMonitor monitor = instrumentation.addMonitor(
                ScanActivity.class.getName(), null, false);
        instrumentation.runOnMainSync(() -> main.startActivityForResult(
                new Intent(main, ScanActivity.class), SCAN_REQUEST));
        Activity scanner = instrumentation.waitForMonitorWithTimeout(monitor, 15_000);
        assertNotNull("ScanActivity was not launched", scanner);
        instrumentation.waitForIdleSync();
        return (ScanActivity) scanner;
    }

    static void awaitRuntimeReady(MainActivity main) throws Exception {
        long deadline = System.currentTimeMillis() + 120_000;
        while (System.currentTimeMillis() < deadline) {
            final boolean[] ready = {false};
            InstrumentationRegistry.getInstrumentation().runOnMainSync(
                    () -> {
                        TextView status = main.findViewById(R.id.status);
                        ready[0] = main.getText(R.string.runtime_ready).equals(status.getText());
                    });
            if (ready[0]) return;
            Thread.sleep(250);
        }
        fail("Local runtime did not become ready");
    }

    static void awaitWebViewText(MainActivity main, String expectedText, long timeoutMs)
            throws Exception {
        long deadline = System.currentTimeMillis() + timeoutMs;
        String lastText = "";
        while (System.currentTimeMillis() < deadline) {
            java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
            java.util.concurrent.atomic.AtomicReference<String> result =
                    new java.util.concurrent.atomic.AtomicReference<>("");
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                try {
                    java.lang.reflect.Field field = MainActivity.class.getDeclaredField("webView");
                    field.setAccessible(true);
                    WebView webView = (WebView) field.get(main);
                    if (webView == null) {
                        latch.countDown();
                    } else {
                        webView.evaluateJavascript(
                                "document.body ? document.body.innerText : ''",
                                value -> {
                                    result.set(value);
                                    latch.countDown();
                                });
                    }
                } catch (ReflectiveOperationException exception) {
                    throw new AssertionError(exception);
                }
            });
            if (latch.await(5, java.util.concurrent.TimeUnit.SECONDS)) {
                lastText = result.get();
                if (lastText != null && lastText.contains(expectedText)) return;
            }
            Thread.sleep(250);
        }
        fail("Expected WebView text to contain " + expectedText + ", last=" + lastText);
    }

    static void clickWebElement(MainActivity main, String javascript) throws Exception {
        java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.atomic.AtomicReference<String> error = new java.util.concurrent.atomic.AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            try {
                java.lang.reflect.Field field = MainActivity.class.getDeclaredField("webView");
                field.setAccessible(true);
                WebView webView = (WebView) field.get(main);
                if (webView == null) {
                    error.set("WebView is null");
                    latch.countDown();
                    return;
                }
                webView.evaluateJavascript("(() => { try { " + javascript
                        + "; return 'ok'; } catch (e) { return String(e); } })()", result -> {
                    if (!"\"ok\"".equals(result)) error.set(result);
                    latch.countDown();
                });
            } catch (ReflectiveOperationException exception) {
                error.set(exception.toString());
                latch.countDown();
            }
        });
        if (!latch.await(10, java.util.concurrent.TimeUnit.SECONDS) || error.get() != null) {
            fail("Web element action failed: " + error.get());
        }
    }

    static void awaitWelcomeRemoteControls(MainActivity main, long timeoutMs) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        String lastResult = "WebView not mounted";
        while (SystemClock.elapsedRealtime() < deadline) {
            java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
            java.util.concurrent.atomic.AtomicReference<String> snapshot =
                    new java.util.concurrent.atomic.AtomicReference<>("WebView not mounted");
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                try {
                    java.lang.reflect.Field field = MainActivity.class.getDeclaredField("webView");
                    field.setAccessible(true);
                    WebView webView = (WebView) field.get(main);
                    if (webView == null) {
                        latch.countDown();
                        return;
                    }
                    webView.evaluateJavascript(
                            "(() => { const visible = (id) => { const node = document.querySelector("
                                    + "'[data-testid=' + id + ']'); "
                                    + "return !!node && !node.disabled && node.getClientRects().length > 0; }; "
                                    + "return [document.readyState, visible('login-scan-remote'), "
                                    + "visible('login-enter-remote-url')]; })()",
                            value -> {
                                snapshot.set(value);
                                latch.countDown();
                            });
                } catch (ReflectiveOperationException exception) {
                    throw new AssertionError(exception);
                }
            });
            if (latch.await(5, java.util.concurrent.TimeUnit.SECONDS)) {
                lastResult = snapshot.get();
                if (lastResult != null && lastResult.endsWith(",true,true]")) return;
            } else {
                lastResult = "DOM evaluation did not return";
            }
            Thread.sleep(250);
        }
        fail("Welcome remote controls not visible [document.readyState, scan, URL]: " + lastResult);
    }

    static void awaitResumed(MainActivity main) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + 15_000;
        final Stage[] stage = {null};
        while (SystemClock.elapsedRealtime() < deadline) {
            InstrumentationRegistry.getInstrumentation().runOnMainSync(
                    () -> stage[0] = ActivityLifecycleMonitorRegistry.getInstance()
                            .getLifecycleStageOf(main));
            if (stage[0] == Stage.RESUMED) return;
            Thread.sleep(100);
        }
        fail("MainActivity did not resume after closing scanner; last stage=" + stage[0]);
    }

    private static AlertDialog activeDialog(MainActivity main) {
        try {
            java.lang.reflect.Field field = MainActivity.class.getDeclaredField("prompt");
            field.setAccessible(true);
            AlertDialog dialog = (AlertDialog) field.get(main);
            return dialog != null && dialog.isShowing() ? dialog : null;
        } catch (ReflectiveOperationException exception) {
            throw new AssertionError(exception);
        }
    }

    private static EditText findEditText(View view) {
        if (view instanceof EditText) return (EditText) view;
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int i = 0; i < group.getChildCount(); i++) {
                EditText found = findEditText(group.getChildAt(i));
                if (found != null) return found;
            }
        }
        return null;
    }

    private static EditText remoteUrlEditor(MainActivity main) {
        AlertDialog dialog = activeDialog(main);
        if (dialog == null || dialog.getWindow() == null) return null;
        EditText input = findEditText(dialog.getWindow().getDecorView());
        return input != null && TextUtils.equals(input.getHint(), main.getText(R.string.remote_url_hint))
                ? input : null;
    }

    static void awaitRemoteUrlDialog(MainActivity main) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + 10_000;
        final boolean[] found = {false};
        while (SystemClock.elapsedRealtime() < deadline) {
            InstrumentationRegistry.getInstrumentation().runOnMainSync(
                    () -> found[0] = remoteUrlEditor(main) != null);
            if (found[0]) return;
            Thread.sleep(250);
        }
        fail("Remote URL dialog did not display its editor (R.string.remote_url_hint)");
    }

    static void setNativeEditorText(MainActivity main, String value) {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            EditText input = remoteUrlEditor(main);
            if (input == null) throw new AssertionError("Remote URL input not found");
            input.setText(value);
        });
    }

    static void awaitNativeEditorError(MainActivity main, int expectedResId) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + 10_000;
        final CharSequence[] actual = {null};
        while (SystemClock.elapsedRealtime() < deadline) {
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                EditText input = remoteUrlEditor(main);
                actual[0] = input == null ? null : input.getError();
            });
            if (TextUtils.equals(main.getText(expectedResId), actual[0])) return;
            Thread.sleep(250);
        }
        fail("Remote URL error was not " + main.getResources().getResourceEntryName(expectedResId)
                + "; last error=" + actual[0]);
    }

    static void clickNativeButton(MainActivity main, int which) {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            AlertDialog dialog = activeDialog(main);
            Button button = dialog == null ? null : dialog.getButton(which);
            if (button == null || !button.performClick()) {
                throw new AssertionError("Unable to click remote URL dialog button " + which);
            }
        });
    }

    private static void dismissLocalOnboarding(MainActivity main) throws Exception {
        long deadline = System.currentTimeMillis() + 15_000;
        boolean clicked = false;
        while (System.currentTimeMillis() < deadline && !clicked) {
            java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
            java.util.concurrent.atomic.AtomicBoolean found = new java.util.concurrent.atomic.AtomicBoolean();
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                try {
                    java.lang.reflect.Field field = MainActivity.class.getDeclaredField("webView");
                    field.setAccessible(true);
                    WebView webView = (WebView) field.get(main);
                    if (webView == null) {
                        latch.countDown();
                        return;
                    }
                    webView.evaluateJavascript(
                            "(() => { const b = [...document.querySelectorAll('button')].find(x =>"
                                    + " ['Cancel', 'Exit onboarding'].includes(x.textContent.trim())"
                                    + " || x.getAttribute('aria-label') === 'Exit onboarding'"
                                    + " || x.title === 'Exit onboarding');"
                                    + " if (b) { b.click(); return true; } return false; })()",
                            value -> {
                                found.set(Boolean.parseBoolean(value));
                                latch.countDown();
                            });
                } catch (ReflectiveOperationException exception) {
                    throw new AssertionError(exception);
                }
            });
            clicked = latch.await(5, java.util.concurrent.TimeUnit.SECONDS) && found.get();
            if (!clicked) Thread.sleep(300);
        }
        // 不强制要求出现引导；没有弹窗时直接继续。
        Thread.sleep(1500);
    }

    static void awaitWebViewUrl(MainActivity main, String expectedPart, long timeoutMs)
            throws Exception {
        long deadline = System.currentTimeMillis() + timeoutMs;
        String lastUrl = null;
        while (System.currentTimeMillis() < deadline) {
            final String[] current = {null};
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                try {
                    java.lang.reflect.Field field = MainActivity.class.getDeclaredField("webView");
                    field.setAccessible(true);
                    WebView webView = (WebView) field.get(main);
                    current[0] = webView == null ? null : webView.getUrl();
                } catch (ReflectiveOperationException exception) {
                    throw new AssertionError(exception);
                }
            });
            lastUrl = current[0];
            if (lastUrl != null && lastUrl.contains(expectedPart)) return;
            Thread.sleep(250);
        }
        fail("Expected WebView URL to contain " + expectedPart + ", last=" + lastUrl);
    }
}
