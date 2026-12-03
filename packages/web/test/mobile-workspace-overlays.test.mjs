import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

test(
  "workspace overlays stay within the visible viewport and keep the last action usable",
  { timeout: 120_000 },
  async (t) => {
    const server = await createServer({
      root: fileURLToPath(new URL("../", import.meta.url)),
      server: { host: "127.0.0.1", port: 0 },
    });
    t.after(() => server.close());
    await server.listen();
    const url = new URL(
      "/test/fixtures/mobile-workspace-overlays.html",
      server.resolvedUrls.local[0],
    );
    const browser = await chromium.launch({
      executablePath: process.env.LCODE_TEST_BROWSER_PATH || undefined,
    });
    t.after(() => browser.close());

    for (const viewport of [
      { width: 320, height: 220 },
      { width: 844, height: 250 },
      { width: 1280, height: 800 },
    ]) {
      await t.test(`${viewport.width}×${viewport.height}`, async () => {
        const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
        try {
          await page.goto(url.href);
          for (const [kind, slot] of [
            ["dialog", "dialog-content"],
            ["alert", "alert-dialog-content"],
            ["popover", "popover-content"],
            ["menu", "dropdown-menu-sub-content"],
          ]) {
            const trigger = page.getByRole("button", { name: `Open ${kind}` });
            await trigger.click();
            if (kind === "menu") {
              const subTrigger = page.getByRole("menuitem", { name: "Workspace options" });
              await subTrigger.focus();
              await page.keyboard.press("ArrowRight");
            }
            const layer = page.locator(`[data-slot="${slot}"]`);
            await layer.waitFor({ state: "visible" });
            const bounds = await layer.evaluate(async (element) => {
              await Promise.allSettled(
                element.getAnimations().map((animation) => animation.finished),
              );
              const { left, top, right, bottom } = element.getBoundingClientRect();
              return {
                left,
                top,
                right,
                bottom,
                scrollWidth: element.scrollWidth,
                clientWidth: element.clientWidth,
              };
            });
            assert.ok(
              bounds.left >= -1 &&
                bounds.top >= -1 &&
                bounds.right <= viewport.width + 1 &&
                bounds.bottom <= viewport.height + 1,
              `${kind}: ${JSON.stringify(bounds)}`,
            );
            assert.ok(
              bounds.scrollWidth <= bounds.clientWidth + 1,
              `${kind} horizontal overflow: ${JSON.stringify(bounds)}`,
            );
            // Playwright's real click scrolls the last action into view and checks pointer hit testing.
            await page.getByText(`Finish ${kind}`, { exact: true }).click();
            assert.equal(await page.getByTestId("result").textContent(), kind);
            await layer.waitFor({ state: "detached" });
            await page.waitForFunction(
              (node) => node === document.activeElement,
              await trigger.elementHandle(),
            );
          }
          await page.getByRole("button", { name: "Open commands" }).click();
          await page.getByText("Workspace item 12", { exact: true }).click({ timeout: 5000 });
          assert.equal(await page.getByTestId("result").textContent(), "command-12");
        } finally {
          await page.close();
        }
      });
    }
    await t.test("workbench keeps controls and draft through a short-height resize", async () => {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      try {
        await page.goto(new URL("/test/fixtures/mobile-layout.html?lang=en", url).href);
        await page.evaluate(() =>
          document.documentElement.style.setProperty("--ui-font-size", "20px"),
        );
        const dock = page.getByTestId("fixture-composer-dock");
        const input = dock.locator("[contenteditable=true]").first();
        // 标准高度回归帮助和终端入口；短屏只断言实际壳及底栏，
        // 旧 fixture 在这里额外插入专用控制行，不是生产会话列结构。
        for (const id of ["workspace-help-menu-trigger", "terminal-toggle"]) {
          await page.getByTestId(id).click({ trial: true });
        }
        await input.fill("Draft stays in place");
        await page.setViewportSize({ width: 390, height: 265 });
        await input.press("Tab");
        assert.equal(await input.textContent(), "Draft stays in place");
        for (const control of [
          page.locator('button[aria-controls="fixture-navigation"]'),
          dock.locator("button[type=submit]"),
        ]) {
          const hit = await control.evaluate((element) => {
            const { left, top, right, bottom } = element.getBoundingClientRect();
            const target = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
            return {
              control: element.getAttribute("aria-label"),
              rect: { left, top, right, bottom },
              hit: element.contains(target),
              target: target?.outerHTML.slice(0, 300),
            };
          });
          assert.ok(hit.hit, JSON.stringify(hit));
        }
        assert.equal(
          await page.locator("[data-workspace-shell]").evaluate((element) => element.scrollTop),
          0,
        );
      } finally {
        await page.close();
      }
    });
  },
);
