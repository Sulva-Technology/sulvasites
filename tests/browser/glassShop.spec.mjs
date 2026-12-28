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

const PAGES = ["Lookbook", "Care guide", "Our story", "Reviews", "Blog"].map((label, i) => ({ key: `x${i}`, label, href: `/x${i}` }));

async function open(page, count, width, key = "t20", navPages = []) {
  await page.setViewportSize({ width, height: 900 });
  // The page needs a real address: the cart lives in the browser's storage.
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url === "https://shop.example/") return route.fulfill({ contentType: "text/html", body: '<!doctype html><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}body,h1,h2,h3,p,ul{margin:0;padding:0}ul{list-style:none}a{color:inherit;text-decoration:none}button{font:inherit;color:inherit;background:none;border:0;padding:0}</style><div id="root"></div>' });
    return url.endsWith(".svg") ? route.fulfill({ contentType: "image/svg+xml", body: svg }) : route.abort();
  });
  await page.goto("https://shop.example/");
  await page.addStyleTag({ content: css });
  const data = { seo: { title: "", description: "" }, sections: [] };
  const products = Array.from({ length: count }, (_, i) => ({
    id: `p${i}`, slug: `p${i}`, name: `Earrings ${i + 1}`, description: "These gold-tone earrings add sparkle to any outfit.", images: [{ url: "https://shop.example/p.svg", alt: "" }],
    priceKobo: 600000, compareAtKobo: null, categoryId: "c", featured: false, position: i, variants: [],
  }));
  await page.evaluate((s) => { window.__site = s; }, { key, props: {
    site: { id: "s", slug: "s", template_key: key }, profile: { business_name: "Demo", tagline: "", description: "", address: "", phone: "", email: "", whatsapp: "", socials: null, logo_path: null },
    baseUrl: "", navPages, pages: { home: data, about: data, contact: data }, currentPage: "home",
    shop: { siteId: "s", currency: "NGN", settings: { deliveryFeeKobo: 0, pickupEnabled: true, pickupNote: null, checkoutMode: "both", whatsappNumber: null }, categories: [{ id: "c", slug: "c", name: "Earrings", position: 0 }], products },
  } });
  await page.addScriptTag({ content: js });
  await expect(page.locator(".gx-bar")).toBeVisible();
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

/** What the bar shows now: its links, whether More and the phone menu are there, and whether anything collides. */
const readBar = (page) => page.evaluate(() => {
  const bar = document.querySelector(".gx-bar");
  const shown = (el) => el.getClientRects().length > 0;
  const navs = [...bar.querySelectorAll("nav.gx-nav")].filter(shown);
  const tops = navs.flatMap((n) => [...n.children]);
  const blocks = [...[...bar.children].filter((el) => shown(el) && el.tagName !== "NAV" && getComputedStyle(el).position !== "absolute"), ...tops].map((el) => el.getBoundingClientRect()).sort((a, b) => a.left - b.left);
  const box = bar.getBoundingClientRect();
  return {
    links: tops.filter((el) => !el.dataset.end).map((el) => el.textContent.trim()),
    more: tops.some((el) => el.dataset.end),
    burger: shown(bar.querySelector(".gx-burger")),
    clash: blocks.some((b, i) => i > 0 && b.left < blocks[i - 1].right - 1) || blocks[0].left < box.left || blocks.at(-1).right > box.right + 1 || box.height > 90,
  };
});

for (const key of ["t19", "t20", "t21", "t22", "t23", "t24"]) {
  test(`${key}: menu links move under More one at a time, until the phone menu takes over`, async ({ page }) => {
    await open(page, 4, 1600, key, PAGES);
    const all = ["Shop", ...PAGES.map((p) => p.label), "About", "Contact"];
    await expect.poll(async () => (await readBar(page)).links.length).toBeGreaterThan(key === "t21" ? 4 : 7);
    let last = (await readBar(page)).links.length;
    for (let width = 1600; width > 720; width -= 20) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const bar = await readBar(page);
      expect(bar.clash, `something collides at ${width}px`).toBe(false);
      expect(bar.links, `${width}px`).toEqual(all.slice(0, bar.links.length));
      expect(bar.links.length, `Shop stays at ${width}px`).toBeGreaterThan(0);
      expect(bar.more, `${width}px`).toBe(bar.links.length < all.length);
      expect(bar.burger, `${width}px`).toBe(false);
      // More needs room of its own when it first appears, so that one step may take two links. So may a step in
      // Carat, where the brand stands in the middle and both sides can fill up at the same width.
      expect(last - bar.links.length, `links lost at once at ${width}px`).toBeLessThanOrEqual(last === all.length || key === "t23" ? 2 : 1);
      last = bar.links.length;
    }
    await page.setViewportSize({ width: 720, height: 900 });
    await expect.poll(() => readBar(page)).toMatchObject({ links: [], burger: true, clash: false });
  });
}

test("the categories drop down from Shop, by mouse and by keyboard, and More holds what did not fit", async ({ page }) => {
  await open(page, 4, 900, "t20", PAGES);
  const menu = page.locator("#gx-shop");
  await page.locator(".gx-nav").first().getByRole("link", { name: "Shop", exact: true }).hover();
  await expect(menu.getByRole("link", { name: "Everything" })).toHaveAttribute("href", "/shop");
  await menu.getByRole("link", { name: "Earrings" }).hover(); // the way down must not close it
  await expect(menu.getByRole("link", { name: "Earrings" })).toHaveAttribute("href", "/shop/c/c");
  await page.mouse.move(450, 700);
  await expect(menu).toHaveCount(0);

  const toggle = page.getByRole("button", { name: "Shop categories" });
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(toggle).toBeFocused();

  await page.getByRole("button", { name: "More" }).click();
  await expect(page.locator("#gx-more").getByRole("link", { name: "Contact" })).toBeVisible();
  const box = await page.locator("#gx-more").boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(900);
});

test("the search box names what the shop sells, not the trade the design was drawn for", async ({ page }) => {
  await open(page, 1, 1440);
  await expect(page.locator("#v20-q, footer input[type=search]").first()).toHaveAttribute("placeholder", "Search Earrings");
  await expect(page.getByPlaceholder(/phones/)).toHaveCount(0);
});
