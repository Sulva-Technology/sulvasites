import { readFile } from "node:fs/promises";
import path from "node:path";

import tailwind from "@tailwindcss/postcss";
import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import postcss from "postcss";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let js, css;

test.beforeAll(async () => {
  const bundle = await build({
    entryPoints: ["tests/browser/SiteIconFixture.tsx"], bundle: true, platform: "browser", write: false, logLevel: "error",
    tsconfigRaw: { compilerOptions: { jsx: "react-jsx", baseUrl: ".", paths: { "@/*": ["src/*"] } } },
    define: { "process.env": '{"NODE_ENV":"production"}', "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "fake-supabase", setup(b) { b.onResolve({ filter: /supabase\/browser$/ }, () => ({ path: path.resolve("tests/browser/fakeSupabase.ts") })); } }],
  });
  js = bundle.outputFiles[0].text;
  css = (await postcss([tailwind()]).process(await readFile("src/app/globals.css", "utf8"), { from: "src/app/globals.css" })).css;
});

async function open(page, iconReply) {
  await page.route("**/*", (r) => {
    const url = r.request().url();
    if (url.endsWith("/api/sites/s1/icon")) return r.fulfill(iconReply);
    if (url.startsWith("https://files.example/")) return r.fulfill({ contentType: "image/png", body: PNG });
    return r.fulfill({ contentType: "text/html", body: `<!doctype html><style>${css}</style><div id="root"></div>` });
  });
  await page.goto("https://demo.example/");
  await page.evaluate(() => { window.__db = { assets: [{ id: "a0", site_id: "s1", path: "s1/images/x.png", meta: { kind: "image" } }] }; });
  await page.addScriptTag({ content: js });
}

test("shows the icon made from the logo; the owner can use their own and go back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await open(page, { json: { url: "https://files.example/s1/icon/auto1-L.png" } });
  await expect(page.getByText("Made from your logo.")).toBeVisible();
  await expect(page.getByAltText("Site icon")).toHaveAttribute("src", /auto1-L\.png$/);

  await page.getByLabel("Choose a site icon").setInputFiles({ name: "My Icon.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByText("Using the picture you uploaded.")).toBeVisible();
  await expect(page.getByAltText("Site icon")).toHaveAttribute("src", /s1\/icon\/\d+-my-icon\.png$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.getByRole("button", { name: "Use my logo instead" }).click();
  await expect(page.getByText("Made from your logo.")).toBeVisible();
  expect(await page.evaluate(() => window.__db.assets.map((a) => a.id))).toEqual(["a0"]);
});

test("says so when the icon is not ready, and refuses a file that is not a picture", async ({ page }) => {
  await open(page, { json: { url: null } });
  await expect(page.getByText(/isn't ready yet/)).toBeVisible();
  await page.getByLabel("Choose a site icon").setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer: PNG });
  await expect(page.getByText(/Please choose a PNG/)).toBeVisible();
});
