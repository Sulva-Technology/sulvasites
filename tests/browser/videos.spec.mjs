import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";
import { build } from "esbuild";

test.skip(({ browserName }) => browserName !== "chromium", "the test builds of Firefox and Safari lack the phones' video support");

let js;
let css;
let clip;

test.beforeAll(async () => {
  clip = await readFile("tests/browser/clip.webm");
  const { outputFiles } = await build({
    entryPoints: ["tests/browser/GalleryFixture.tsx"], bundle: true, outfile: "gallery-fixture.js", platform: "browser", write: false, logLevel: "error",
    tsconfigRaw: { compilerOptions: { jsx: "react-jsx", baseUrl: ".", paths: { "@/*": ["src/*"] } } },
    define: { "process.env": '{"NODE_ENV":"production","NEXT_PUBLIC_SUPABASE_URL":"https://db.example","NEXT_PUBLIC_SUPABASE_ANON_KEY":"x"}', "process.env.NODE_ENV": '"production"' },
    loader: { ".woff2": "dataurl" },
  });
  js = outputFiles.find((f) => f.path.endsWith(".js")).text;
  css = outputFiles.find((f) => f.path.endsWith(".css")).text;
});

/** The page in design `key`, pushed down by `above` pixels. Returns the videos asked for so far. */
async function open(page, key, sections, above = 0) {
  const asked = [];
  await page.setViewportSize({ width: 390, height: 800 });
  await page.route("https://**/*", (route) => {
    const url = route.request().url();
    if (url.includes(".webm")) {
      asked.push(url);
      return route.fulfill({ contentType: "video/webm", body: clip });
    }
    return route.request().resourceType() === "stylesheet" ? route.fulfill({ contentType: "text/css", body: "" }) : route.abort();
  });
  const data = { seo: { title: "", description: "" }, sections };
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}body{margin:0;padding-top:${above}px}</style><div id="root"></div>`);
  await page.addStyleTag({ content: css });
  await page.evaluate((s) => { window.__site = s; }, { key, props: {
    site: { id: "s", slug: "s", template_key: key }, profile: { business_name: "Demo", tagline: "", description: "", address: "", phone: "", email: "", whatsapp: "", socials: null, logo_path: null },
    baseUrl: "", navPages: [], pages: { home: data, about: { ...data, sections: [] }, contact: { ...data, sections: [] } }, currentPage: "home",
  } });
  await page.addScriptTag({ content: js });
  return asked;
}

const gallery = (url = "https://pics.example/film.webm") => ({ type: "gallery", title: "Our gallery", images: [{ url, alt: "Film" }] });
const paused = (video) => video.evaluate((v) => v.paused);
const plays = (video) => expect.poll(() => video.evaluate((v) => !v.paused && v.currentTime > 0.05)).toBe(true);

for (const key of ["t1", "t3", "t12", "t15", "t16"]) {
  test(`${key}: a gallery video loads when it is near, plays silently in view, and opens with sound`, async ({ page }) => {
    const asked = await open(page, key, [gallery()], 3000);
    // Only Marque (t15) also plays it behind its banner.
    const video = page.locator("video.ss-video:not(dialog *)");
    await expect(video).toHaveCount(1);
    await page.waitForTimeout(300);
    if (key !== "t15") expect(asked).toEqual([]);
    expect(await paused(video)).toBe(true);

    await video.scrollIntoViewIfNeeded();
    await video.evaluate((v) => v.scrollIntoView({ block: "center" }));
    await plays(video);
    expect(await video.evaluate((v) => [v.muted, v.controls, v.loop])).toEqual([true, false, true]);
    await page.evaluate(() => scrollTo(0, 0));
    await expect.poll(() => paused(video)).toBe(true);

    await video.evaluate((v) => v.scrollIntoView({ block: "center" }));
    await video.click();
    const shown = page.getByRole("dialog", { name: "Photo viewer" }).locator("video");
    await plays(shown);
    expect(await shown.evaluate((v) => [v.muted, v.controls])).toEqual([false, true]);
    expect(await paused(video)).toBe(true);
    await page.keyboard.press("Escape");
    await plays(video);
  });
}

test("someone who asked for less motion gets play controls instead", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "t3", [gallery()]);
  const video = page.locator("video.ss-video");
  await video.evaluate((v) => v.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(400);
  expect(await video.evaluate((v) => [v.paused, v.controls, v.muted])).toEqual([true, true, false]);
});

test("a video with a cover shows it, and waits to be played before it loads", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const asked = await open(page, "t3", [gallery("https://pics.example/film.poster.webm")]);
  const video = page.locator("video.ss-video");
  await video.evaluate((v) => v.scrollIntoView({ block: "center" }));
  await expect(video).toHaveAttribute("poster", "https://pics.example/film.poster.jpg");
  await page.waitForTimeout(400);
  expect(asked).toEqual([]);
});

test("Atelier's home panel: tapping the tab already open starts its video, and never silences one playing", async ({ page }) => {
  const item = (title, n) => ({ title, description: "", photoUrl: `https://pics.example/${n}.webm` });
  await open(page, "t3", [{ type: "hero", headline: "Hello", subtext: "", ctaText: "", ctaHref: "" }, { type: "use_cases", title: "Works", description: "", items: [item("One", 1), item("Two", 2)] }]);
  const video = page.locator(".t3-window-shot:visible video");
  expect(await paused(video)).toBe(true);
  await page.getByRole("tab", { name: "One" }).click();
  await plays(video);
  expect(await video.evaluate((v) => v.muted)).toBe(true);
  await video.evaluate((v) => { v.loop = true; v.muted = false; });
  await page.getByRole("tab", { name: "One" }).click();
  expect(await video.evaluate((v) => [v.paused, v.muted])).toEqual([false, false]);
  await page.getByRole("tab", { name: "Two" }).click();
  await plays(video);
});
