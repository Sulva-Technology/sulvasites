import { expect, test } from "@playwright/test";
import { build } from "esbuild";

// A tall photo, so a crop or a squeeze in the viewer would show.
const photo = (color) => `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="${color}"/></svg>`;
const COLORS = ["#7a3b52", "#2f5d62", "#c08552", "#4b4e6d", "#84a98c", "#b5533c"];
let js;
let css;

test.beforeAll(async () => {
  const { outputFiles } = await build({
    entryPoints: ["tests/browser/GalleryFixture.tsx"], bundle: true, outfile: "gallery-fixture.js", platform: "browser", write: false, logLevel: "error",
    tsconfigRaw: { compilerOptions: { jsx: "react-jsx", baseUrl: ".", paths: { "@/*": ["src/*"] } } },
    define: { "process.env": '{"NODE_ENV":"production","NEXT_PUBLIC_SUPABASE_URL":"https://db.example","NEXT_PUBLIC_SUPABASE_ANON_KEY":"x"}', "process.env.NODE_ENV": '"production"' },
    loader: { ".woff2": "dataurl" },
  });
  js = outputFiles.find((f) => f.path.endsWith(".js")).text;
  css = outputFiles.find((f) => f.path.endsWith(".css")).text;
});

async function open(page, key, layout) {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.route("https://**/*", (route) => {
    const n = /\/g(\d)\.svg/.exec(route.request().url());
    if (n) return route.fulfill({ contentType: "image/svg+xml", body: photo(COLORS[n[1] - 1]) });
    return route.request().resourceType() === "stylesheet" ? route.fulfill({ contentType: "text/css", body: "" }) : route.abort();
  });
  const data = { seo: { title: "", description: "" }, sections: [{ type: "gallery", title: "Our gallery", layout, images: COLORS.map((_, i) => ({ url: `https://pics.example/g${i + 1}.svg${i ? "" : "#at-x50-y80"}`, alt: `Shoot ${i + 1}` })) }] };
  await page.setContent('<!doctype html><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}body{margin:0}</style><div id="root"></div>');
  await page.addStyleTag({ content: css });
  await page.evaluate((s) => { window.__site = s; }, { key, props: {
    site: { id: "s", slug: "s", template_key: key }, profile: { business_name: "Demo", tagline: "", description: "", address: "", phone: "", email: "", whatsapp: "", socials: null, logo_path: null },
    baseUrl: "", navPages: [], pages: { home: data, about: data, contact: data }, currentPage: null, currentExtraKey: "gallery", pageOverride: data,
  } });
  await page.addScriptTag({ content: js });
}

for (let n = 1; n <= 24; n++) {
  test(`t${n}: a tap on a gallery photo opens it full screen, and the rest are a swipe away`, async ({ page }) => {
    await open(page, `t${n}`);
    const first = page.locator('img[src*="g1.svg"]').last();
    // Firefox and Safari load a photo, and so give it a size, only once it is scrolled near.
    await first.evaluate((el) => { el.loading = "eager"; });
    await first.click();
    const viewer = page.getByRole("dialog", { name: "Photo viewer" });
    await expect(viewer.getByText("1 of 6")).toBeVisible();
    const shown = viewer.getByRole("img", { name: "Shoot 1", exact: true });
    await expect.poll(async () => { const b = await shown.boundingBox(); return b && Math.round((b.height / b.width) * 100); }).toBe(150);
    expect((await shown.boundingBox()).width).toBeGreaterThan(330);

    await viewer.getByRole("list").evaluate((row) => row.scrollTo({ left: row.clientWidth * 2 }));
    await expect(viewer.getByText("3 of 6")).toBeVisible();
    await viewer.getByRole("button", { name: "Next" }).click();
    await expect(viewer.getByText("4 of 6")).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await expect(viewer.getByText("3 of 6")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
  });
}

test("the swipe row opens full screen too, and closes with its button or a tap beside the photo", async ({ page }) => {
  await open(page, "t3", "carousel");
  const second = page.getByRole("button", { name: "Open Shoot 2" });
  await second.click();
  const viewer = page.getByRole("dialog", { name: "Photo viewer" });
  await expect(viewer.getByText("2 of 6")).toBeVisible();
  await viewer.getByRole("button", { name: "Close" }).click();
  await expect(viewer).toHaveCount(0);
  await expect(second).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(viewer.getByText("2 of 6")).toBeVisible();
  await page.mouse.click(195, 30);
  await expect(viewer).toHaveCount(0);
});

for (const how of ["its button", "Escape"]) {
  test(`a photo opened the instant the viewer closes with ${how} stays open`, async ({ page }) => {
    await open(page, "t3", "carousel");
    const second = page.getByRole("button", { name: "Open Shoot 2" });
    await second.click();
    const viewer = page.getByRole("dialog", { name: "Photo viewer" });
    await expect(viewer.getByText("2 of 6")).toBeVisible();
    // The browser reports a dialog closed a moment after it closes; open the next photo inside that moment.
    await page.evaluate((button) => {
      const dialog = document.querySelector("dialog.ss-viewer");
      if (button) dialog.querySelector("[aria-label=Close]").click();
      else if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
      document.querySelector('[aria-label="Open Shoot 3"]').click();
    }, how === "its button");
    await page.waitForTimeout(300);
    await expect(viewer.getByText("3 of 6")).toBeVisible();
  });
}

test("arrow keys still work after the last photo", async ({ page }) => {
  await open(page, "t3");
  const fifth = page.getByRole("button", { name: "Open Shoot 5" });
  await fifth.evaluate((el) => { el.loading = "eager"; });
  await fifth.click();
  const viewer = page.getByRole("dialog", { name: "Photo viewer" });
  await viewer.getByRole("button", { name: "Next" }).click();
  await expect(viewer.getByText("6 of 6")).toBeVisible();
  await expect(viewer.getByRole("button", { name: "Next" })).toBeDisabled();
  await page.keyboard.press("ArrowLeft");
  await expect(viewer.getByText("5 of 6")).toBeVisible();
});

test("one finger swipe moves one photo", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "only Chrome lets a test move a real finger");
  const context = await browser.newContext({ hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await open(page, "t3");
  await page.getByRole("button", { name: "Open Shoot 1" }).tap();
  const viewer = page.getByRole("dialog", { name: "Photo viewer" });
  await expect(viewer.getByText("1 of 6")).toBeVisible();
  const cdp = await context.newCDPSession(page);
  const finger = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x ? [{ x, y: 400 }] : [] });
  await finger("touchStart", 320);
  for (let x = 300; x >= 60; x -= 20) { await finger("touchMove", x); await page.waitForTimeout(16); }
  await finger("touchEnd");
  await expect(viewer.getByText("2 of 6")).toBeVisible();
  await expect.poll(() => viewer.getByRole("list").evaluate((row) => row.scrollLeft / row.clientWidth)).toBe(1);
  await context.close();
});
