// Records a walk through the app on a phone-sized screen, one still per change.
// Beats hold frames {t, img}, taps {t, x, y}, points to look at, and an optional highlight ring.
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
export const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url), VW = 390, VH = 660, FPS = 30;
let pw; try { pw = require("playwright"); } catch { pw = require("playwright-core"); }

export async function recorder(assets) {
  const DIR = join(HERE, assets), OUT = join(DIR, "shots");
  rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
  const VO = JSON.parse(readFileSync(join(DIR, "voice.json"), "utf8"));
  const b = await pw.chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2.4, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { const s = document.createElement("style"); s.textContent = "nextjs-portal{display:none!important}*{caret-color:transparent!important}::-webkit-scrollbar{display:none}"; const go = () => document.documentElement.appendChild(s); document.documentElement ? go() : addEventListener("DOMContentLoaded", go);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {} } }); });
  const p = await ctx.newPage(); p.setDefaultTimeout(20000);
  p.on("pageerror", (e) => console.log("pageerror", e.message.slice(0, 200)));

  const beats = {}; let clock = 0, n = 0;
  const r = { p, ctx, cur: null, addr: "sulvasites.com", now: () => clock };
  r.beat = (id) => { r.cur = beats[id] = { addr: r.addr, frames: [], taps: [], focus: [] }; clock = 0; };
  r.snap = async () => {
    const buf = await p.screenshot({ type: "jpeg", quality: 90, animations: "allow" }), f = `${String(n++).padStart(4, "0")}.jpg`;
    writeFileSync(join(OUT, f), buf); r.cur.frames.push({ t: +clock.toFixed(3), img: f });
  };
  r.wait = (s) => { clock += s; };
  r.at = (s) => { clock = Math.max(clock, s); };
  r.settle = (ms = 250) => p.waitForTimeout(ms);
  r.center = async (loc) => { const q = await loc.boundingBox(); return { x: q.x + q.width / 2, y: q.y + q.height / 2, w: q.width, h: q.height }; };
  r.look = async (loc) => { const c = await r.center(loc); r.cur.focus.push({ t: clock, y: c.y }); };
  r.ring = async (loc, t, end) => { r.cur.ring = { t, end, ...(await r.center(loc)) }; };
  r.tap = async (loc, { snapAfter = true, act = true } = {}) => { const c = await r.center(loc); r.cur.taps.push({ t: +clock.toFixed(3), x: c.x, y: c.y }); r.cur.focus.push({ t: Math.max(0, clock - 0.5), y: c.y }); r.wait(0.16); if (act) await loc.click(); if (snapAfter) { await r.settle(); await r.snap(); } };
  const glide = async (from, to, s, set) => {
    if (Math.abs(to - from) < 2) return;
    const f = Math.max(2, Math.round(s * FPS)), t0 = clock;
    for (let i = 1; i <= f; i++) { const k = i / f, e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; await set(from + (to - from) * e); clock = t0 + (i / f) * s; await r.snap(); }
  };
  r.scrollTo = async (y, s = 0.8) => {
    const from = await p.evaluate(() => scrollY), max = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    await glide(from, Math.max(0, Math.min(max, y)), s, (v) => p.evaluate((v) => new Promise((d) => { scrollTo({ top: v, behavior: "instant" }); requestAnimationFrame(() => d()); }), v));
  };
  /** Slides a sideways-scrolling row until `loc` is comfortably in view. */
  r.slideTo = async (loc, s = 0.6) => {
    const row = await loc.evaluateHandle((e) => { let x = e.parentElement; while (x && x.scrollWidth <= x.clientWidth + 2) x = x.parentElement; return x; });
    const [from, to] = await row.evaluate((x, e) => { const a = x.getBoundingClientRect(), q = e.getBoundingClientRect(); return [x.scrollLeft, Math.max(0, Math.min(x.scrollWidth - x.clientWidth, x.scrollLeft + q.left - a.left - (a.width - q.width) / 2))]; }, await loc.elementHandle());
    await glide(from, to, s, (v) => row.evaluate((x, v) => new Promise((d) => { x.scrollTo({ left: v, behavior: "instant" }); requestAnimationFrame(() => d()); }), v));
  };
  r.pageY = (loc, above = 200) => loc.evaluate((e, a) => e.getBoundingClientRect().top + scrollY - a, above);
  r.type = async (loc, text, s) => { await r.tap(loc); const parts = Math.min(text.length, Math.ceil(s * 14)); for (let i = 1; i <= parts; i++) { clock += s / parts; await loc.fill(text.slice(0, Math.round((text.length * i) / parts))); await r.snap(); } };
  r.btn = (name, exact = false) => p.getByRole("button", { name, exact });
  r.done = async () => {
    for (const [id, x] of Object.entries(beats)) x.len = Math.max(VO[id] || 0, ...x.frames.map((f) => f.t), ...x.taps.map((f) => f.t + 0.35));
    writeFileSync(join(DIR, "shots.json"), JSON.stringify({ VW, VH, beats }));
    console.log(n, "stills", Object.entries(beats).map(([k, x]) => `${k} ${x.len.toFixed(1)}`).join(", ")); await b.close();
  };
  return r;
}
