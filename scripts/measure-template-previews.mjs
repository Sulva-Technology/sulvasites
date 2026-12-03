import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { devices } from "@playwright/test";

export async function measureTemplatePreviews({ browser, origin, output, script, styles }) {
  const keys = ["t1", "t5", "t7"];
  const jpgs = new Map(await Promise.all(keys.map(async (key) => [`/${key}.jpg`, await readFile(`${output}/${key}.jpg`)])));
  const summarize = async (mode) => {
    const context = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: "block" });
    const assets = new Map();
    const tiles = keys.map((key) => mode === "iframe"
      ? `<iframe title="${key}" width="110" height="100" src="/${key}.html"></iframe>`
      : `<img alt="${key}" width="110" height="100" src="/${key}.jpg">`).join("");
    const layout = '<!doctype html><html lang="en"><meta charset="utf-8">';
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const path = url.pathname;
      const fulfill = (contentType, body) => {
        if (path !== "/") assets.set(path, Buffer.byteLength(body));
        return route.fulfill({ contentType, body });
      };
      if (path === "/") return fulfill("text/html", `${layout}<meta name="viewport" content="width=device-width, initial-scale=1">${tiles}`);
      if (path === "/preview.js") return fulfill("text/javascript", script);
      if (path === "/preview.css") return fulfill("text/css", styles);
      if (jpgs.has(path)) return fulfill("image/jpeg", jpgs.get(path));
      const key = keys.find((entry) => path === `/${entry}.html`);
      if (!key) return route.abort();
      return fulfill("text/html", `${layout}<link rel="stylesheet" href="/preview.css"><div id="preview"></div><script src="/preview.js"></script><script>window.renderPreview(${JSON.stringify(key)})</script>`);
    });
    try {
      const page = await context.newPage();
      await page.goto(origin);
      if (mode === "iframe") {
        await Promise.all(keys.map((key) => page.frameLocator(`iframe[title="${key}"]`).locator("#preview h1").first().waitFor({ state: "attached", timeout: 12_000 })));
      } else {
        assert.equal(await page.locator("img").count(), keys.length);
        await page.locator("img").evaluateAll((images) => Promise.all(images.map((image) => image.decode())));
      }
      return {
        previewFrames: await page.locator("iframe").count(),
        childFrames: page.frames().length - 1,
        assets: assets.size,
        bytes: [...assets.values()].reduce((total, bytes) => total + bytes, 0),
      };
    } finally {
      await context.close();
    }
  };
  const iframe = await summarize("iframe");
  const stills = await summarize("stills");
  assert.equal(iframe.previewFrames, keys.length);
  assert.equal(stills.childFrames, 0);
  assert.equal(stills.assets, keys.length);
  assert.ok(stills.bytes < iframe.bytes, "still previews must be lighter than the iframe baseline");
  console.log(JSON.stringify({ keys, iframe, stills, reductionPercent: Math.round(100 * (1 - stills.bytes / iframe.bytes)) }, null, 2));
}
