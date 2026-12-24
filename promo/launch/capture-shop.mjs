// Photographs the shop designs for the e-commerce shorts. Needs `npm run dev`.
//   node promo/launch/capture-shop.mjs [http://localhost:3000]
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
const BASE = process.argv[2] || "http://localhost:3000", OUT = new URL("./assets/shop/", import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const HIDE = "nextjs-portal,[data-preview-bar]{display:none!important}*{caret-color:transparent!important;scrollbar-width:none!important}";
const spots = {};
async function page() {
  const c = await b.newContext({ viewport: { width: 393, height: 699 }, deviceScaleFactor: 1080 / 393, isMobile: true, hasTouch: true, colorScheme: "light", reducedMotion: "reduce" });
  return c.newPage();
}
const settle = async (p) => {
  await p.addStyleTag({ content: HIDE });
  await p.evaluate(() => { for (const e of document.querySelectorAll("body *")) if (getComputedStyle(e).position === "fixed" && /Use this template/.test(e.textContent)) e.style.display = "none"; });
  await p.waitForFunction(() => [...document.images].every((i) => i.complete || i.loading === "lazy"), null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(900);
};
const shot = (p, name) => p.screenshot({ path: `${OUT}${name}.jpg`, type: "jpeg", quality: 88 });
const centre = async (name, l) => { const r = await l.boundingBox(); if (r) spots[name] = [r.x + r.width / 2, r.y + r.height / 2].map((v) => Math.round((v * 1080) / 393)); };
await Promise.all(["t19", "t20", "t21", "t22", "t23", "t24"].map(async (k) => {
  const p = await page(); await p.goto(`${BASE}/templates/${k}`, { waitUntil: "load", timeout: 60000 }); await settle(p); await shot(p, `${k}-home`); await p.context().close();
}));
{ // the perfume: product page, size, bag, checkout
  const p = await page(); await p.goto(`${BASE}/templates/t19/shop/red-diamond`, { waitUntil: "load", timeout: 60000 }); await settle(p); await shot(p, "buy-1");
  const size = p.getByRole("button", { name: /^50ml/ }).or(p.getByText("50ml", { exact: true })).first();
  await size.evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 340)); await p.waitForTimeout(400); await centre("size", size); await shot(p, "buy-2");
  await size.click(); await p.waitForTimeout(500); await shot(p, "buy-3");
  const add = p.getByRole("button", { name: /add to bag/i }).first(); await add.evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 340)); await p.waitForTimeout(400); await centre("add", add); await shot(p, "buy-4");
  await add.click(); await p.waitForTimeout(1200); await shot(p, "buy-5");
  await p.getByRole("link", { name: /bag/i }).first().click(); await p.waitForTimeout(2500); await settle(p); await shot(p, "buy-6");
  console.log(p.url(), await p.locator("main button:visible,main a:visible,main input:visible,main label:visible").evaluateAll((e) => e.map((x) => (x.textContent || x.name).trim().slice(0, 40)).slice(0, 40).join(" | ")));
}
{ // the last bottle: what a sold-out product looks like
  const p = await page(); await p.goto(`${BASE}/templates/t21/shop/cooking-oil`, { waitUntil: "load", timeout: 60000 }); await settle(p); await shot(p, "out-1");
  const s = p.getByRole("button", { name: /sold out/i }).first(); await s.evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 420)); await p.waitForTimeout(400); await centre("sold", s); await shot(p, "out-2");
}
writeFileSync(OUT + "spots.json", JSON.stringify(spots)); console.log(spots); await b.close();
