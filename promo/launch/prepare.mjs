// Collects the pictures the launch films use into promo/launch/assets.
// Usage: node promo/launch/prepare.mjs <baseUrl of a dev server> [baseUrl of a dev server that has /dev/ui/bookfilm]
// Behind a proxy, set NODE_USE_ENV_PROXY=1. The app address must run `npm run dev` with the t18 design. The booking address needs bookfilm.tsx.txt (next to
// this file) copied to src/app/dev/ui/bookfilm/page.tsx in a checkout that has the booking feature.
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url)), require = createRequire(import.meta.url);
let pw; try { pw = require("playwright"); } catch { pw = require("playwright-core"); }
const [app = "http://localhost:3000", book = app] = process.argv.slice(2);
const SITES = join(HERE, "assets/sites"), PHOTOS = join(HERE, "assets/photos");
mkdirSync(SITES, { recursive: true }); mkdirSync(PHOTOS, { recursive: true });

// Photos are numbered by their position in src/lib/stockPhotoData.ts at the time the films were made.
const photos = JSON.parse(readFileSync(join(HERE, "photos.json"), "utf8"));
for (const [n, id] of Object.entries(photos)) writeFileSync(join(PHOTOS, `${n}.jpg`), Buffer.from(await (await fetch(`https://images.unsplash.com/${id}?w=1700&q=85&fm=jpg`)).arrayBuffer()));

const b = await pw.chromium.launch({ executablePath: process.env.CHROME || undefined });
const HIDE = "nextjs-portal{display:none!important}";
async function page(mob, scale) { const c = await b.newContext({ viewport: mob ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: scale, isMobile: mob }); return c.newPage(); }
async function shot(path, file, mob, scale) {
  const p = await page(mob, scale); await p.goto(app + path, { waitUntil: "load", timeout: 60000 }); await p.addStyleTag({ content: HIDE });
  for (let y = 0; y < 3000; y += 400) { await p.evaluate((v) => scrollTo(0, v), y); await p.waitForTimeout(100); }
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(1200);
  const w = mob ? 390 : 1440, h = await p.evaluate(() => document.documentElement.scrollHeight);
  await p.screenshot({ path: join(SITES, file), type: "jpeg", quality: 90, fullPage: true, clip: { x: 0, y: 0, width: w, height: Math.min(h, mob ? 2532 : 2700) } }); await p.context().close(); console.log("ok", file);
}
for (let i = 1; i <= 18; i++) { await shot(`/dev/templates/t${i}`, `t${i}-desk.jpg`, false, 1.25); await shot(`/dev/templates/t${i}`, `t${i}-mob.jpg`, true, 2); }
for (const k of ["t7", "t13", "t14"]) await shot(`/dev/templates/${k}/shop`, `${k}-shop.jpg`, true, 2);

// The real booking form, with sample answers in place of the booking API.
const p = await page(true, 1000 / 390), done = { reference: "BK-7Q4M2X", name: "Bridal glam", kind: "service", startsAt: "2027-01-16T08:30:00Z", endsAt: "2027-01-16T10:30:00Z", status: "confirmed", paymentStatus: "paid" };
await p.route("**/api/sites/**", (r) => r.fulfill({ json: r.request().url().includes("BK-") ? done : { times: ["09:00", "09:30", "10:00", "11:30", "12:00", "14:00", "15:30"] } }));
const snap = async (n) => { await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(400); await p.screenshot({ path: join(SITES, `book-${n}.jpg`), type: "jpeg", quality: 92, fullPage: true }); };
await p.goto(book + "/dev/ui/bookfilm", { waitUntil: "load" }); await p.addStyleTag({ content: HIDE }); await p.waitForTimeout(2500);
await p.fill("input[type=date]", "2027-01-16"); await p.waitForSelector(".sb-book-time"); await snap(2);
await p.click(".sb-book-time:nth-of-type(2)"); await p.fill("[name=name]", "Tolu Adebayo"); await p.fill("[name=phone]", "0803 555 0184"); await p.fill("[name=email]", "tolu@example.com"); await snap(3);
await p.goto(book + "/dev/ui/bookfilm?ref=BK-7Q4M2X", { waitUntil: "load" }); await p.addStyleTag({ content: HIDE }); await p.waitForSelector("[role=status]"); await snap(4);
await p.addStyleTag({ content: "body{padding-top:250px!important;background:#fff!important}" }); await snap("ok");
await b.close();
