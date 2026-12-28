import { expect, test } from "@playwright/test";
import { build } from "esbuild";

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#e8b27a"/><circle cx="300" cy="300" r="220" fill="#7a3b12"/></svg>';
let js;
let css;

test.beforeAll(async () => {
  const { outputFiles } = await build({
    entryPoints: ["tests/browser/GalleryFixture.tsx"], bundle: true, outfile: "shop-grid.js", platform: "browser", write: false, logLevel: "error",
    tsconfigRaw: { compilerOptions: { jsx: "react-jsx", baseUrl: ".", paths: { "@/*": ["src/*"] } } },
    define: { "process.env": '{"NODE_ENV":"production","NEXT_PUBLIC_SUPABASE_URL":"https://db.example","NEXT_PUBLIC_SUPABASE_ANON_KEY":"x"}', "process.env.NODE_ENV": '"production"' },
    loader: { ".woff2": "dataurl" },
  });
  js = outputFiles.find((f) => f.path.endsWith(".js")).text;
  css = outputFiles.find((f) => f.path.endsWith(".css")).text;
});

async function open(page, count, width) {
  await page.setViewportSize({ width, height: 900 });
  // The page needs a real address: the cart lives in the browser's storage.
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url === "https://shop.example/") return route.fulfill({ contentType: "text/html", body: '<!doctype html><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}body,h1,h2,h3,p,ul{margin:0;padding:0}ul{list-style:none}a{color:inherit;text-decoration:none}</style><div id="root"></div>' });
    return url.endsWith(".svg") ? route.fulfill({ contentType: "image/svg+xml", body: svg }) : route.abort();
  });
  await page.goto("https://shop.example/");
  await page.addStyleTag({ content: css });
  const data = { seo: { title: "", description: "" }, sections: [] };
  const products = Array.from({ length: count }, (_, i) => ({
    id: `p${i}`, slug: `p${i}`, name: `Earrings ${i + 1}`, description: "These gold-tone earrings add sparkle to any outfit.", images: [{ url: "https://shop.example/p.svg", alt: "" }],
    priceKobo: 600000, compareAtKobo: null, categoryId: "c", featured: false, position: i, variants: [],
  }));
  await page.evaluate((s) => { window.__site = s; }, { key: "t20", props: {
    site: { id: "s", slug: "s", template_key: "t20" }, profile: { business_name: "Demo", tagline: "", description: "", address: "", phone: "", email: "", whatsapp: "", socials: null, logo_path: null },
    baseUrl: "", navPages: [], pages: { home: data, about: data, contact: data }, currentPage: "home",
    shop: { siteId: "s", currency: "NGN", settings: { deliveryFeeKobo: 0, pickupEnabled: true, pickupNote: null, checkoutMode: "both", whatsappNumber: null }, categories: [{ id: "c", slug: "c", name: "Earrings", position: 0 }], products },
  } });
  await page.addScriptTag({ content: js });
  await page.locator(".gx-grid").scrollIntoViewIfNeeded();
}

for (const count of [1, 2]) {
  for (const width of [390, 1440]) {
    test(`Volt's home page shows ${count} product${count > 1 ? "s" : ""} at ${width}px without stretching a photo into a strip`, async ({ page }) => {
      await open(page, count, width);
      const photos = page.locator(".gx-grid .gx-card-photo");
      await expect(photos).toHaveCount(count);
      const boxes = await Promise.all((await photos.all()).map((p) => p.boundingBox()));
      for (const b of boxes) {
        expect(b.width / b.height).toBeLessThan(1.2);
        expect(b.width).toBeLessThanOrEqual(420);
      }
      if (count === 2) expect(Math.round(boxes[0].y)).toBe(Math.round(boxes[1].y));
    });
  }
}

test("with more products the first still leads, twice as wide as the rest", async ({ page }) => {
  await open(page, 4, 1440);
  const cards = page.locator(".gx-grid > li");
  const [first, second] = [await cards.nth(0).boundingBox(), await cards.nth(1).boundingBox()];
  expect(first.width).toBeGreaterThan(second.width * 1.9);
});
