package vin.lemon.android;

import static org.junit.Assert.*;

import android.content.Context;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;

public final class AndroidRuntimeTest {
    @Rule public final TemporaryFolder temp = new TemporaryFolder();

    @Test public void deleteRecursivelyRemovesLinksWithoutTouchingTheirTargets() throws Exception {
        File target = temp.newFolder("native-target");
        Path sentinel = Files.write(target.toPath().resolve("keep.txt"),
                "keep".getBytes(StandardCharsets.UTF_8));
        File root = temp.newFolder("runtime");
        Path directoryLink = Files.createSymbolicLink(
                root.toPath().resolve("native"), target.toPath());
        Path danglingLink = Files.createSymbolicLink(
                root.toPath().resolve("missing"), root.toPath().resolve("does-not-exist"));

        AndroidRuntime.deleteRecursively(root);

        assertFalse(Files.exists(directoryLink, LinkOption.NOFOLLOW_LINKS));
        assertFalse(Files.exists(danglingLink, LinkOption.NOFOLLOW_LINKS));
        assertTrue(Files.isDirectory(target.toPath()));
        assertEquals("keep", new String(Files.readAllBytes(sentinel), StandardCharsets.UTF_8));
    }

    @Test public void lifecycleEntryPointsShareOneWholeMethodMonitor() throws Exception {
        assertSynchronized("prepare", Context.class);
        assertSynchronized("startServer", Context.class, File.class);
        assertSynchronized("stopServer");
        assertSynchronized("prepareAndStartServer", Context.class);
    }

    @Test public void startServerReusesOwnedHealthyProcessBeforeTouchingBundle() throws Exception {
        Process owned = new ProcessBuilder("sh", "-c", "sleep 30").start();
        ServerSocket server = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
        Thread responder = new Thread(() -> {
            try (Socket client = server.accept()) {
                client.setSoTimeout(2_000);
                BufferedReader reader = new BufferedReader(new InputStreamReader(
                        client.getInputStream(), StandardCharsets.ISO_8859_1));
                String line;
                while ((line = reader.readLine()) != null && !line.isEmpty()) {
                    // 消费完整请求头后返回本进程持有端口的健康响应。
                }
                byte[] body = "{\"serverId\":\"test\"}".getBytes(StandardCharsets.UTF_8);
                byte[] headers = ("HTTP/1.1 200 OK\r\nContent-Length: " + body.length
                        + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1);
                OutputStream output = client.getOutputStream();
                output.write(headers);
                output.write(body);
                output.flush();
            } catch (IOException ignored) {
                // 测试结束时由调用方关闭监听 socket。
            }
        }, "runtime-health-stub");
        responder.setDaemon(true);
        responder.start();

        Field processField = AndroidRuntime.class.getDeclaredField("activeProcess");
        Field portField = AndroidRuntime.class.getDeclaredField("activePort");
        processField.setAccessible(true);
        portField.setAccessible(true);
        Object previousProcess = processField.get(null);
        int previousPort = portField.getInt(null);
        try {
            processField.set(null, owned);
            portField.setInt(null, server.getLocalPort());

            assertEquals(server.getLocalPort(), AndroidRuntime.startServer(null, null));
            assertTrue(owned.isAlive());
        } finally {
            processField.set(null, previousProcess);
            portField.setInt(null, previousPort);
            owned.destroyForcibly();
            server.close();
            responder.join(1_000);
        }
    }

    @Test public void preferredPortListenFailureRequestsFallback() {
        assertTrue(AndroidRuntime.isPreferredPortInUse(
                "node:events\n triggerUncaughtException\n"
                        + "Error: listen EADDRINUSE: address already in use 127.0.0.1:"
                        + AndroidRuntime.PREFERRED_PORT + "\n"
                        + "    at Server.setupListenHandle (node:net:382)"));
    }

    @Test public void otherPortListenFailureDoesNotRequestFallback() {
        int otherPort = AndroidRuntime.PREFERRED_PORT == 65535
                ? 65534 : AndroidRuntime.PREFERRED_PORT + 1;
        assertFalse(AndroidRuntime.isPreferredPortInUse(
                "Error: listen EADDRINUSE: address already in use 127.0.0.1:" + otherPort));
    }

    @Test public void portlessListenFailureDoesNotRequestFallback() {
        assertFalse(AndroidRuntime.isPreferredPortInUse(
                "Error: listen EADDRINUSE: address already in use"));
        assertFalse(AndroidRuntime.isPreferredPortInUse("listen EADDRINUSE"));
    }

    @Test public void addressAlreadyInUseWithoutPreferredAddressDoesNotRequestFallback() {
        assertFalse(AndroidRuntime.isPreferredPortInUse(
                "Error: address already in use 127.0.0.1:" + AndroidRuntime.PREFERRED_PORT));
        assertFalse(AndroidRuntime.isPreferredPortInUse(
                "Error: listen EADDRINUSE: address already in use 0.0.0.0:"
                        + AndroidRuntime.PREFERRED_PORT));
        assertFalse(AndroidRuntime.isPreferredPortInUse(
                "Error: listen EADDRINUSE: address already in use 127.0.0.1:"
                        + AndroidRuntime.PREFERRED_PORT + "0"));
        assertFalse(AndroidRuntime.isPreferredPortInUse(null));
        assertFalse(AndroidRuntime.isPreferredPortInUse(""));
        assertFalse(AndroidRuntime.isPreferredPortInUse("Cannot find module '/server.mjs'"));
        assertFalse(AndroidRuntime.isPreferredPortInUse("EACCES: permission denied"));
        assertFalse(AndroidRuntime.isPreferredPortInUse("connect ECONNREFUSED 127.0.0.1"));
    }

    private static void assertSynchronized(String name, Class<?>... parameterTypes)
            throws Exception {
        assertTrue(name + " must hold the lifecycle monitor for its whole body",
                Modifier.isSynchronized(AndroidRuntime.class
                        .getDeclaredMethod(name, parameterTypes).getModifiers()));
    }
}
