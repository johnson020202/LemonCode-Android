import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import test from "node:test";
import { stripVTControlCharacters } from "node:util";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOM = "test-room-layout-1";
const CAPABILITY = "test-layout-pairing-capability";

async function startFixture(t) {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const server = spawn(
    process.execPath,
    [
      fileURLToPath(new URL("./bin/vite.js", import.meta.resolve("vite/package.json"))),
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    { cwd: fileURLToPath(new URL("../../", import.meta.url)), windowsHide: true, stdio: "pipe" },
  );
  let browser;
  t.after(async () => {
    await browser?.close();
    if (process.platform === "win32") {
      const stop = spawn("taskkill", ["/PID", String(server.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      await once(stop, "exit");
    } else {
      server.kill("SIGTERM");
      if (server.exitCode === null) await once(server, "exit");
    }
  });
  let output = "";
  server.stdout.on("data", (data) => {
    output += data;
  });
  server.stderr.on("data", (data) => {
    output += data;
  });
  assert.ok(
    await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 45_000);
      const check = () => {
        if (stripVTControlCharacters(output).includes("Local:")) {
          clearTimeout(timer);
          resolve(true);
        }
      };
      server.stdout.on("data", check);
      server.once("exit", () => {
        clearTimeout(timer);
        resolve(false);
      });
      check();
    }),
    output,
  );
  browser = await chromium.launch({
    headless: true,
    ...(process.env.LCODE_TEST_BROWSER_PATH
      ? { executablePath: process.env.LCODE_TEST_BROWSER_PATH }
      : {}),
  });
  return {
    browser,
    baseUrl: `http://127.0.0.1:${port}`,
    pairingUrl: `http://127.0.0.1:${port}/test/fixtures/mobile-pairing-reconnect.html?roomId=${ROOM}#c=${CAPABILITY}`,
  };
}

test("Android 5.4.7 共享 UI：低高度失败页与上下文附件浮层", async (t) => {
  const { browser, baseUrl, pairingUrl } = await startFixture(t);

  await t.test("低高度长错误失败页可滚动，重试按钮始终可达", async () => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 220 },
      locale: "zh-CN",
    });
    t.after(() => context.close());
    await context.addInitScript(() => {
      const NativeWebSocket = globalThis.WebSocket;
      globalThis.__layoutPairingAttempts = 0;
      globalThis.WebSocket = new Proxy(NativeWebSocket, {
        construct(target, args) {
          if (String(args[0]).includes("/ws/pair")) {
            globalThis.__layoutPairingAttempts += 1;
            throw new Error(`E${"x".repeat(4000)}`);
          }
          return Reflect.construct(target, args);
        },
      });
    });
    const page = await context.newPage();
    await page.goto(pairingUrl);
    await page.getByText("配对失败", { exact: true }).waitFor();

    const layout = await page.getByTestId("mobile-pairing-shell").evaluate((element) => ({
      innerHeight: window.innerHeight,
      innerWidth: window.innerWidth,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      overflowY: getComputedStyle(element).overflowY,
    }));
    assert.equal(layout.overflowY, "auto");
    assert.ok(layout.scrollHeight > layout.clientHeight, JSON.stringify(layout));
    assert.ok(layout.scrollWidth <= layout.clientWidth, JSON.stringify(layout));

    const retry = page.getByRole("button", { name: "重试", exact: true });
    await retry.scrollIntoViewIfNeeded();
    const box = await retry.boundingBox();
    assert.ok(box);
    assert.ok(box.y >= 0 && box.y + box.height <= layout.innerHeight, JSON.stringify(box));
    await retry.click();
    await page.waitForFunction(() => globalThis.__layoutPairingAttempts >= 2);
  });

  await t.test("ContextAttachmentPill 支持触屏与键盘打开，宽度钳制且内容可滚动", async () => {
    const context = await browser.newContext({
      viewport: { width: 300, height: 700 },
      hasTouch: true,
      locale: "zh-CN",
    });
    t.after(() => context.close());
    const page = await context.newPage();
    await page.goto(`${baseUrl}/test/fixtures/mobile-pairing-reconnect.html?panel=1`);
    const componentUrl = `/@fs${encodeURI(
      fileURLToPath(
        new URL("../../../ui/src/v4/composer/ContextAttachmentPill.tsx", import.meta.url),
      ),
    )}`;
    await page.evaluate(async (url) => {
      const transformed = await (await fetch(url)).text();
      const reactUrl =
        transformed.match(/from\s+["']([^"']*\/react\.js[^"']*)["']/)?.[1] ??
        "/node_modules/.vite/deps/react.js";
      const reactModule = await import(reactUrl);
      const React = reactModule.default ?? reactModule;
      const clientModule = await import("/node_modules/.vite/deps/react-dom_client.js");
      const { createRoot } = clientModule.default ?? clientModule;
      const { ContextAttachmentPill } = await import(url);
      document.getElementById("root")?.setAttribute("hidden", "");
      const host = document.createElement("div");
      host.id = "pill-root";
      document.body.append(host);
      createRoot(host).render(
        React.createElement(ContextAttachmentPill, {
          icon: React.createElement("span", null, "i"),
          label: "上下文附件",
          removeLabel: "移除附件",
          children: React.createElement(
            "div",
            { id: "pill-detail", style: { height: "1000px", width: "100%" } },
            "x".repeat(2000),
          ),
        }),
      );
    }, componentUrl);

    const pill = page.getByRole("button", { name: "上下文附件", exact: true });
    await pill.waitFor();
    await pill.tap();
    const content = page.locator('[data-slot="hover-card-content"]');
    await content.waitFor({ state: "visible" });
    assert.equal(await pill.getAttribute("aria-expanded"), "true");

    const contentBox = await content.boundingBox();
    assert.ok(contentBox);
    assert.ok(contentBox.width <= 300, JSON.stringify(contentBox));
    const detailMetrics = await page.locator("#pill-detail").evaluate((element) => {
      const scroller = element.parentElement;
      return {
        clientHeight: scroller?.clientHeight ?? 0,
        scrollHeight: scroller?.scrollHeight ?? 0,
        overflowY: scroller ? getComputedStyle(scroller).overflowY : "",
      };
    });
    assert.ok(
      detailMetrics.scrollHeight > detailMetrics.clientHeight,
      JSON.stringify(detailMetrics),
    );
    assert.equal(detailMetrics.overflowY, "auto");

    await page.keyboard.press("Escape");
    await content.waitFor({ state: "hidden" });
    await pill.focus();
    await page.keyboard.press("Enter");
    await content.waitFor({ state: "visible" });
    await page.keyboard.press("Escape");
    await content.waitFor({ state: "hidden" });
    await pill.focus();
    await page.keyboard.press("Space");
    await content.waitFor({ state: "visible" });
  });
});
