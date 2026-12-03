import { mkdir } from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "@playwright/test";
import { measureTemplatePreviews } from "./measure-template-previews.mjs";

const output = "public/template-previews";
const { outputFiles } = await build({
  stdin: {
    contents: `
      import { createRoot } from "react-dom/client";
      import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
      import { renderSampleTemplate } from "./src/templates/samplePreview";
      import { TEMPLATE_META } from "./src/templates/meta";
      const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
      window.previewKeys = TEMPLATE_META.map(({ key }) => key);
      window.renderPreview = (key) => {
        createRoot(document.getElementById("preview")).render(
          <AppRouterContext.Provider value={router}>{renderSampleTemplate(key, [], "/templates/" + key)}</AppRouterContext.Provider>
        );
      };
    `,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  outfile: "preview.js",
  bundle: true,
  minify: process.argv.includes("--measure"),
  platform: "browser",
  write: false,
  tsconfigRaw: { compilerOptions: { jsx: "react-jsx", baseUrl: ".", paths: { "@/*": ["src/*"] } } },
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  plugins: [{
    name: "capture-without-order-creation",
    setup(builder) {
      builder.onResolve({ filter: /^node:crypto$/ }, () => ({ path: "crypto", namespace: "preview-stub" }));
      builder.onLoad({ filter: /^crypto$/, namespace: "preview-stub" },
        () => ({ contents: 'export function randomInt() { throw new Error("Template capture cannot create orders"); }' }));
    },
  }],
});

const script = outputFiles.find((file) => file.path.endsWith(".js")).text;
const styles = outputFiles.find((file) => file.path.endsWith(".css")).text;
const origin = "https://sample-template.invalid";
const browser = await chromium.launch({ channel: process.env.TEMPLATE_PREVIEW_BROWSER_CHANNEL });
try {
  if (process.argv.includes("--measure")) {
    await measureTemplatePreviews({ browser, origin, output, script, styles });
  } else {
    await capturePreviews();
  }
} finally {
  await browser.close();
}

async function capturePreviews() {
  await mkdir(output, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 960 },
    deviceScaleFactor: 0.5,
    reducedMotion: "reduce",
  });
  await context.route(`${origin}/**`, async (route) => {
    if (route.request().resourceType() === "document") {
      await route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="en"><meta charset="utf-8"><div id="preview"></div></html>' });
    } else {
      await route.abort();
    }
  });

  async function openPreview() {
    const page = await context.newPage();
    page.on("pageerror", (error) => process.stderr.write(`${error.stack}\n`));
    await page.goto(origin);
    await page.addStyleTag({ content: `${styles}
      body { margin: 0; }
      *, *::before, *::after { box-sizing: border-box; }
      img, video { display: block; max-width: 100%; }
    ` });
    await page.addScriptTag({ content: script });
    return page;
  }

  const setup = await openPreview();
  const keys = await setup.evaluate(() => window.previewKeys);
  await setup.close();
  for (let index = 0; index < keys.length; index += 3) {
    await Promise.all(keys.slice(index, index + 3).map(async (key) => {
      const page = await openPreview();
      try {
        await page.evaluate((key) => window.renderPreview(key), key);
        await page.locator("#preview h1").first().waitFor({ state: "visible", timeout: 12_000 });
        await page.evaluate(async () => {
          const topImages = Array.from(document.images).filter((img) => img.getBoundingClientRect().top < innerHeight);
          const visualReady = Promise.allSettled([...topImages.map((img) => img.decode()), document.fonts.ready]);
          await Promise.race([visualReady, new Promise((resolve) => setTimeout(resolve, 6500))]);
        });
        await page.screenshot({ path: `${output}/${key}.jpg`, type: "jpeg", quality: 80, animations: "disabled" });
        process.stdout.write(`Captured ${key}\n`);
      } finally {
        await page.close();
      }
    }));
  }
}
