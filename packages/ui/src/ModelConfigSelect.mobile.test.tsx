import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

// Node 源码测试不经过 Vite；对齐 mobileSettingsLayout.test.tsx 的资源加载替身。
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

const { ModelConfigSelect } = await import("./ModelConfigSelect.js");

test("ModelConfigSelect keeps desktop submenu flow intact while adding mobile inline accordion and swipeable model name track", async () => {
  const source = await readFile(new URL("./ModelConfigSelect.tsx", import.meta.url), "utf8");
  assert.match(source, /NARROW_VIEWPORT_MEDIA_QUERY = "\(max-width: 639px\)"/);
  assert.match(source, /useInlineAccordionGroups/);
  assert.match(source, /data-model-provider-expanded=\{isExpanded \? "true" : undefined\}/);
  assert.match(source, /overflow-x-auto overscroll-x-contain touch-pan-x whitespace-nowrap/);
  assert.match(source, /<DropdownMenuSub>/);

  const markup = renderToStaticMarkup(
    <ModelConfigSelect
      forceAccordionGroups={true}
      modelGroups={[
        {
          key: "registry-provider:demo",
          label: "自定义长供应商 Demo",
          items: [
            {
              key: "demo:long",
              value: "demo/nvidia/NVIDIA-Nemotron-3.5-Super-VL-120B-A12B-NVFP4",
              name: "nvidia/NVIDIA-Nemotron-3.5-Super-VL-120B-A12B-NVFP4",
              badgeLabel: "1M",
              supportsVisionInput: true,
            },
          ],
        },
      ]}
      normalizedValue="demo/nvidia/NVIDIA-Nemotron-3.5-Super-VL-120B-A12B-NVFP4"
      triggerLabel="nvidia/NVIDIA-Nemotron-3.5-Super-VL-120B-A12B-NVFP4"
      showManageModelsAction={true}
      manageModelsLabel="管理模型"
      lockReasonMessage=""
      isItemLocked={() => false}
      onValueChange={() => {}}
    />,
  );
  assert.match(markup, /chat-model-select-trigger/);
  assert.match(markup, /NVIDIA-Nemotron-3\.5-Super-VL-120B-A12B-NVFP4/);
});
