// Renders one launch film. Usage:
//   node promo/launch/render.mjs <trailer|product|minimal|viral|receipt|wall|danfo|flyer|calculator|airport|var|shutter|xmas-…> <wide|square|tall> stills 1.2,3.4
//   node promo/launch/render.mjs <film> <shape> video [workers]
// The films "tutorial" and "admin" live in promo/tutorial and take their length from their timeline.json.
import { createRequire } from "node:module";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
let pw; try { pw = require("playwright"); } catch { pw = require("playwright-core"); }
const NM = process.env.LAUNCH_NODE_MODULES || join(HERE, "node_modules");
const FFMPEG = process.env.FFMPEG || "ffmpeg", FPS = 30;
const TUT = join(HERE, "../tutorial");
const lengthOf = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")).total : 0);
export const DUR = { trailer: 44, product: 58, minimal: 32, viral: lengthOf(join(HERE, "assets/viral/timeline.json")), tutorial: lengthOf(join(TUT, "assets/timeline.json")), admin: lengthOf(join(TUT, "assets/admin/timeline.json")) };
// The four shorts share one page and keep their timings in shorts.json.
const SHORTS = JSON.parse(readFileSync(join(HERE, "shorts.json"), "utf8"));
for (const k in SHORTS) DUR[k] = SHORTS[k].dur;
const SHAPES = { wide: [1920, 1080], square: [1080, 1080], tall: [1080, 1920] };
const [film, shape, mode = "stills", arg] = process.argv.slice(2);
const [W, H] = SHAPES[shape], OUT = join(HERE, "../out/launch"); mkdirSync(OUT, { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".json": "application/json", ".woff2": "font/woff2", ".woff": "font/woff" };
const srv = createServer((req, res) => {
  const p = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
  const f = p.startsWith("/nm/") ? join(NM, p.slice(4)) : p.startsWith("/tut/") ? join(TUT, p.slice(5)) : join(HERE, p);
  if (!existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream" }); res.end(readFileSync(f));
}).listen(0, "127.0.0.1");
await new Promise((r) => srv.on("listening", r));
const url = `http://127.0.0.1:${srv.address().port}/${["tutorial", "admin"].includes(film) ? "tut/tutorial" : film in SHORTS ? SHORTS[film].page || "shorts" : film}.html?film=${film}&w=${W}&h=${H}${shape === "tall" ? "&v=1" : ""}`;
async function open() {
  const b = await pw.chromium.launch({ executablePath: process.env.CHROME || undefined, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  p.on("pageerror", (e) => console.log("pageerror", e.message)); p.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
  await p.goto(url); await p.waitForFunction(() => window.isReady, null, { timeout: 60000 });
  const cdp = await p.context().newCDPSession(p);
  const grab = async (t, q = 95) => { await p.evaluate((x) => new Promise(async (r) => { await window.render(x); requestAnimationFrame(() => r()); }), t); return Buffer.from((await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: q, optimizeForSpeed: true })).data, "base64"); };
  return { b, grab };
}
if (mode === "stills") {
  const { b, grab } = await open(); mkdirSync(join(OUT, "stills"), { recursive: true });
  for (const t of arg.split(",").map(Number)) writeFileSync(join(OUT, "stills", `${film}_${shape}_${t.toFixed(2).padStart(5, "0")}.jpg`), await grab(t, 85));
  await b.close();
} else {
  const total = Math.round(DUR[film] * FPS), n = +(arg || 4), parts = [];
  await Promise.all([...Array(n)].map(async (_, w) => {
    const a = Math.round((total * w) / n), z = Math.round((total * (w + 1)) / n), f = join(OUT, `.${film}_${shape}_${w}.mkv`); parts[w] = f;
    const { b, grab } = await open();
    const ff = spawn(FFMPEG, ["-v", "error", "-y", "-f", "image2pipe", "-framerate", FPS, "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "ultrafast", "-qp", "8", f].map(String), { stdio: ["pipe", "inherit", "inherit"] });
    for (let i = a; i < z; i++) if (!ff.stdin.write(await grab(i / FPS))) await new Promise((r) => ff.stdin.once("drain", r));
    ff.stdin.end(); await new Promise((r) => ff.on("close", r)); await b.close();
  }));
  const list = join(OUT, `.${film}_${shape}.txt`); writeFileSync(list, parts.map((p) => `file '${p}'`).join("\n"));
  const r = spawnSync(FFMPEG, ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", list, "-i", join(HERE, "../audio", `launch_${film}.wav`),
    "-vf", "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
    "-c:v", "libx264", "-preset", "medium", "-crf", film === "trailer" ? "20" : "17", "-maxrate", "6M", "-bufsize", "12M", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-shortest", "-movflags", "+faststart", join(OUT, `sulva-${film}-${shape}.mp4`)], { stdio: "inherit" });
  if (r.status === 0) for (const p of [...parts, list]) rmSync(p);
  console.log("done", film, shape, r.status);
}
srv.close();
