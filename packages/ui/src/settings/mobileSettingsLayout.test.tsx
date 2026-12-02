import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SHORTCUT_COMMANDS } from "@lcode/shared";

// Node 的源码测试不经过 Vite；provider 图标等静态资产在这里等价为 URL 字符串模块。
registerHooks({
  load(url, context, nextLoad) {
    if (/\.(?:gif|jpe?g|png|webp|svg)$/.test(url)) {
      return {
        format: "module",
        shortCircuit: true,
        source: `export default ${JSON.stringify(url)};`,
      };
    }
    return nextLoad(url, context);
  },
});

const { Button } = await import("../components/ui/button.js");
const { Input } = await import("../components/ui/input.js");
const { TooltipProvider } = await import("../components/ui/tooltip.js");
const { LCodeIntlProvider } = await import("../i18n/IntlProvider.js");
const { ModelProviderSectionLayout } = await import("./model-provider-section/SectionLayout.js");
const { ShortcutBindingRow } = await import("./ShortcutBindingRow.js");
const { SettingsRow, ThemeSelect } = await import("./SettingsPageParts.js");

// SSR/元素接线回归不测几何；320px + 导航 rail、大字号和滚动命中由浏览器 fixture 验收。
for (const controlLayout of ["default", "wide"] as const) {
  test(`${controlLayout} settings row stacks before md and retains the desktop control column`, () => {
    const markup = renderToStaticMarkup(
      <SettingsRow
        controlLayout={controlLayout}
        label="A long setting label / 较长的设置名称"
        description="The complete description remains readable."
        control={<Button type="button">Save configuration</Button>}
      />,
    );
    const column = controlLayout === "wide" ? 280 : 192;
    assert.match(markup, /\bgrid-cols-1\b/);
    assert.ok(markup.includes(`md:grid-cols-[minmax(0,1fr)_${column}px]`));
    assert.doesNotMatch(markup, /(?:class="|\s)(?:sm:)?grid-cols-\[minmax\(0,1fr\)_/);
    assert.match(markup, /The complete description remains readable/);
    assert.match(markup, /Save configuration/);
  });

  test(`${controlLayout} settings row retains its real controls, detail and callbacks`, () => {
    let saved = 0;
    const control = (
      <Button type="button" onClick={() => saved++}>
        Save
      </Button>
    );
    const detail = <Input aria-label="Draft" defaultValue="unsaved value" />;
    const row = SettingsRow({ label: "Setting", control, detail, controlLayout });
    const [grid, belowDetail] = row.props.children;
    const controls = grid.props.children[1];
    const [inlineDetail, actualControl] = controls.props.children;
    assert.equal(actualControl, control);
    actualControl.props.onClick();
    assert.equal(saved, 1);
    assert.equal(controlLayout === "wide" ? inlineDetail : belowDetail.props.children, detail);
    assert.match(controls.props.className, /\bmin-w-0\b/);
    assert.match(controls.props.className, /\bmax-w-full\b/);
    assert.match(controls.props.className, /\bflex-wrap\b/);
    assert.doesNotMatch(controls.props.className, /overflow-(?:hidden|clip)/);
    if (controlLayout === "default") {
      assert.match(belowDetail.props.className, /\bmin-w-0\b/);
      assert.match(belowDetail.props.className, /\bmax-w-full\b/);
    }
  });
}

test("theme selection is bounded by the actual control column, not the viewport", () => {
  const markup = renderToStaticMarkup(
    <ThemeSelect value="github-light" onValueChange={() => {}} />,
  );
  const trigger = markup.match(/<button[^>]*data-slot="select-trigger"[^>]*>/)?.[0] ?? "";
  assert.match(trigger, /role="combobox"/);
  assert.match(trigger, /\bmin-w-0\b/);
  assert.match(trigger, /\bmax-w-full\b/);
});

test("settings height inherits the window frame and keeps separate navigation/content scroll owners", async () => {
  const source = await readFile(new URL("../SettingsPage.tsx", import.meta.url), "utf8");
  const pageClass =
    source.match(/data-testid=\{TID_SETTINGS_PAGE\}[\s\S]*?className="([^"]+)"/)?.[1] ?? "";
  assert.match(pageClass, /\bh-full\b/);
  assert.match(pageClass, /\bmin-h-0\b/);
  assert.doesNotMatch(pageClass, /\bh-screen\b|\bmin-h-full\b|overflow-[xy]-hidden/);
  assert.ok(pageClass.includes("grid-cols-[68px_minmax(0,1fr)]"));
  const navClass = source.match(/<nav\b[\s\S]*?className="([^"]+)"/)?.[1] ?? "";
  const mainClass = source.match(/<main\s+className="([^"]+)"/)?.[1] ?? "";
  for (const owner of [navClass, mainClass]) {
    assert.match(owner, /\bmin-h-0\b/);
    assert.match(owner, /\boverflow-y-auto\b/);
  }
});

test("model provider split panel and navigation rail stack into a scrollable strip on mobile", () => {
  const markup = renderToStaticMarkup(
    <TooltipProvider>
      <LCodeIntlProvider initialLocale="zh-CN">
        <ModelProviderSectionLayout
          description="Model providers"
          refreshLabel="Refresh"
          loadingLabel="Loading"
          presetLoading={false}
          customLoading={false}
          onRefresh={() => {}}
          addProviderLabel="Add provider"
          onAddProvider={() => {}}
          navigationGroups={[
            {
              id: "custom",
              title: "Custom",
              items: [
                {
                  type: "codingPlanLoading",
                  key: "custom:demo",
                  label: "Demo Provider",
                  providerName: "Demo Provider",
                },
              ],
            },
          ]}
          selectedNodeKey="custom:demo"
          onSelectNavItem={() => {}}
        >
          <div>detail</div>
        </ModelProviderSectionLayout>
      </LCodeIntlProvider>
    </TooltipProvider>,
  );
  assert.match(markup, /grid-cols-1[^"]*md:grid-cols-\[224px_minmax\(0,1fr\)\]/);
  assert.match(markup, /overflow-x-auto[^"]*touch-pan-x/);
  assert.match(markup, /Demo Provider/);
});

test("added model rows reserve a full-width horizontal scroll track on mobile", async () => {
  const source = await readFile(
    new URL("./model-provider-section/ProviderFormControls.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /flex flex-col gap-2 md:flex-row md:items-center/);
  assert.match(source, /data-no-model-drag="true"/);
  assert.match(source, /data-model-id-scroll="true"/);
  assert.match(source, /overflow-x-auto overscroll-x-contain touch-pan-x whitespace-nowrap/);
});

test("shortcut binding rows stack cleanly on mobile without squeezing command labels", () => {
  const markup = renderToStaticMarkup(
    <LCodeIntlProvider initialLocale="zh-CN">
      <ShortcutBindingRow
        entry={SHORTCUT_COMMANDS.find((cmd) => cmd.id === "openCommandCenter")!}
        commandLabel="打开命令中心"
        bindings={["Mod+K"]}
        isOverridden={false}
        isRecording={false}
        recording={null}
        menuChannelUnavailable={false}
        onRecord={() => {}}
        onSteal={() => {}}
        onClearAll={() => {}}
      />
    </LCodeIntlProvider>,
  );
  assert.match(markup, /\bflex-col\b[^"]*md:grid/);
  assert.match(markup, /打开命令中心/);
});

test("storage breakdown constrains the disk card grid column with min-w-0", async () => {
  const storageSection = await readFile(
    new URL("../resource-manager/storage/StorageSection.tsx", import.meta.url),
    "utf8",
  );
  const diskCard = await readFile(
    new URL("../resource-manager/storage/StorageDiskCard.tsx", import.meta.url),
    "utf8",
  );
  assert.match(storageSection, /className="min-w-0 space-y-3"/);
  assert.match(diskCard, /overflow-hidden rounded-xl/);
  assert.match(diskCard, /overflow-x-auto overscroll-x-contain touch-pan-x whitespace-nowrap/);
});

test("usage heatmap header wraps tabs below title on narrow mobile widths", async () => {
  const heatmapSource = await readFile(
    new URL("./usage-stats/UsageHeatmap.tsx", import.meta.url),
    "utf8",
  );
  assert.match(heatmapSource, /mb-3 flex flex-wrap items-center justify-between/);
});

test("usage error notice wraps inside narrow phone viewports without clipping", async () => {
  const { UsageStatsErrorNotice } = await import("./usage-stats/UsageStatsErrorNotice.js");
  const markup = renderToStaticMarkup(
    <LCodeIntlProvider initialLocale="zh-CN">
      <UsageStatsErrorNotice error="network timeout" />
    </LCodeIntlProvider>,
  );
  assert.match(markup, /data-usage-stats-error-notice/);
  assert.match(markup, /\bmax-w-full\b/);
  assert.match(markup, /\bwhitespace-normal\b/);
  assert.match(markup, /\bbreak-words\b/);
  assert.match(markup, /\bmd:whitespace-nowrap\b/);
});
