import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

async function checkDialogBounds(dialog) {
  const bounds = await dialog.evaluate((element) => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    return {
      left,
      top,
      right,
      bottom,
      width: window.innerWidth,
      height: window.innerHeight,
      overflowX: element.scrollWidth - element.clientWidth,
    };
  });
  assert.ok(
    bounds.left >= -1 &&
      bounds.top >= -1 &&
      bounds.right <= bounds.width + 1 &&
      bounds.bottom <= bounds.height + 1 &&
      bounds.overflowX <= 1,
    JSON.stringify(bounds),
  );
}

test("mobile settings dialogs retain reachable form and migration actions", async (t) => {
  const server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => server.close());
  await server.listen();
  const { port } = server.httpServer.address();
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.LCODE_TEST_BROWSER_PATH,
  });
  t.after(() => browser.close());
  const url = `http://127.0.0.1:${port}/test/fixtures/mobile-settings-dialogs.html`;

  for (const [width, height, lang] of [
    [320, 568, "zh"],
    [568, 240, "en"],
    [1024, 768, "en"],
  ]) {
    await t.test(`onboarding at ${width} × ${height} (${lang})`, async () => {
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
      try {
        await page.addInitScript(() =>
          document.documentElement.style.setProperty("--ui-font-size", "21px"),
        );
        await page.goto(`${url}?lang=${lang}`);
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        await checkDialogBounds(dialog);
        await page.getByRole("button", { name: /迁移向导|Migration Guide/ }).click();
        await dialog.getByText("Fixture migration description").scrollIntoViewIfNeeded();
        assert.ok((await dialog.getByRole("complementary").isVisible()) === width >= 768);
        if (width < 768) assert.ok(await dialog.getByText("5 / 6", { exact: true }).isVisible());
        await checkDialogBounds(dialog);
        await dialog.getByRole("button", { name: "Last resource" }).click();
        await dialog.getByRole("button", { name: /开始迁移|Begin migration/ }).click();
        await dialog.waitFor({ state: "hidden" });
        assert.equal(await page.getByTestId("dialog-result").textContent(), "last;migration");
      } finally {
        await page.close();
      }
    });
  }

  await t.test("marketplace input survives a resized viewport and submits once", async () => {
    const page = await browser.newPage({
      viewport: { width: 320, height: 568 },
      reducedMotion: "reduce",
    });
    try {
      await page.addInitScript(() =>
        document.documentElement.style.setProperty("--ui-font-size", "21px"),
      );
      await page.goto(`${url}?view=marketplace&lang=en`);
      const dialog = page.getByRole("dialog");
      await page.getByTestId("plugin-store-add-source-input").fill("  owner/repo  ");
      await page.setViewportSize({ width: 320, height: 240 });
      await checkDialogBounds(dialog);
      await dialog.getByRole("alert").scrollIntoViewIfNeeded();
      await page.getByTestId("plugin-store-add-source-submit").click();
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await page.getByTestId("dialog-result").textContent(), "owner/repo");
    } finally {
      await page.close();
    }
  });

  await t.test("external skills list remains actionable at 180px height", async () => {
    const page = await browser.newPage({
      viewport: { width: 320, height: 180 },
      reducedMotion: "reduce",
    });
    try {
      await page.addInitScript(() =>
        document.documentElement.style.setProperty("--ui-font-size", "21px"),
      );
      await page.goto(`${url}?view=external&lang=en`);
      const dialog = page.getByRole("dialog", { name: "Import external agent skills" });
      await dialog.getByRole("checkbox", { name: "Select all" }).click();
      await checkDialogBounds(dialog);
      await dialog.getByRole("button", { name: "Import to Global", exact: true }).click();
      await dialog.getByRole("button", { name: "Done", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await page.getByTestId("dialog-result").textContent(), "imported");
    } finally {
      await page.close();
    }
  });

  await t.test("usage errors and labels stay within the settings content column", async () => {
    const page = await browser.newPage({
      viewport: { width: 320, height: 568 },
      reducedMotion: "reduce",
    });
    try {
      await page.addInitScript(() =>
        document.documentElement.style.setProperty("--ui-font-size", "21px"),
      );
      await page.goto(`${url}?view=usage&lang=en`);
      const main = page.getByRole("main");
      const verifyFits = async (text) => {
        const overflow = await text.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const column = element.closest("main").getBoundingClientRect();
          return Math.max(
            ...Array.from(range.getClientRects(), (rect) => rect.right - column.right),
          );
        });
        assert.ok(overflow <= 1, `text escapes settings column by ${overflow}px`);
        assert.equal(
          await main.evaluate((element) => element.scrollWidth - element.clientWidth),
          0,
        );
      };
      await verifyFits(main.getByText("Longest session", { exact: true }));
      await verifyFits(main.getByText(/Reconnect the Coding Plan account/));
      await main.getByRole("button", { name: "Check account" }).click();
      assert.equal(await main.getByTestId("usage-intent").textContent(), "modelProvider");

      await main.getByRole("tab", { name: "Last 30 days" }).click();
      await verifyFits(main.getByText(/check the network and provider configuration/));
      assert.equal(await main.getByRole("button", { name: "Check account" }).count(), 0);
    } finally {
      await page.close();
    }
  });
});
