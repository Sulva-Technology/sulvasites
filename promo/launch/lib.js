// Shared helpers for the three launch films. Every frame is drawn from time alone, so renders are exact.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
export { THREE };

const q = new URLSearchParams(location.search);
export const V = q.get("v") === "1";
export const W = +(q.get("w") || 1920), H = +(q.get("h") || 1080);
document.documentElement.style.setProperty("--w", W + "px");
document.documentElement.style.setProperty("--h", H + "px");

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const seg = (t, a, b) => clamp((t - a) / (b - a));
export const out = (k, p = 3) => 1 - (1 - k) ** p;
export const inn = (k, p = 3) => k ** p;
export const io = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
export const expo = (k) => (k >= 1 ? 1 : 1 - 2 ** (-10 * k));
export const back = (k) => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2;
export const mv = (t, a, b, x, y, e = expo) => lerp(x, y, e(seg(t, a, b)));
export const rnd = (n) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

export const root = document.getElementById("root");
export function el(parent, cls = "", html = "", css = {}) {
  const e = document.createElement("div");
  e.className = cls; e.innerHTML = html; Object.assign(e.style, css);
  (parent || root).appendChild(e); return e;
}
export const css = (e, o) => { for (const k in o) e.style[k] = o[k]; };
export const show = (e, on) => { e.style.display = on ? "" : "none"; };

const loads = [];
export function img(parent, src, cls = "", style = {}) {
  const i = new Image(); i.className = cls; i.src = "/assets/" + src; Object.assign(i.style, style);
  loads.push(i.decode()); (parent || root).appendChild(i); return i;
}
export const S_PATH = "M89 92.5C89 37 126 0 181.5 0S274 37 274 92.5L89 185ZM185 236.5C185 292 148 329 92.5 329S0 292 0 236.5L185 144Z";
export const mark = (h, c) => `<svg viewBox="0 0 274 329" style="height:${h}px;display:block"><path fill="${c}" d="${S_PATH}"/></svg>`;
export const lockup = (size, ink, accent) =>
  `<div style="display:flex;align-items:center;gap:${size * 0.3}px;font-size:${size}px;line-height:1;color:${ink};letter-spacing:-.035em;white-space:nowrap">${mark(size * 0.86, ink)}<span style="font-weight:600">Sulva <i class="serif" style="font-weight:400;color:${accent};letter-spacing:-.02em;font-size:1.08em">Sites</i></span></div>`;

// ---------- 3D ----------
export class Stage3D {
  constructor(parent, w, h, fov = 28) {
    this.r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.r.setSize(w, h); this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.05;
    this.c = this.r.domElement; this.c.style.position = "absolute"; this.c.style.left = this.c.style.top = "0"; parent.appendChild(this.c);
    this.s = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(fov, w / h, 0.05, 100); this.cam.position.set(0, 0, 10);
    const p = new THREE.PMREMGenerator(this.r); this.s.environment = p.fromScene(new RoomEnvironment(), 0.03).texture;
    const d = new THREE.DirectionalLight(0xffffff, 1.6); d.position.set(-3, 6, 6); this.s.add(d);
  }
  draw() { this.r.render(this.s, this.cam); }
}
const tl = new THREE.TextureLoader();
export function tex(src) {
  let ok; loads.push(new Promise((r) => (ok = r)));
  const t = tl.load("/assets/" + src, ok); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/** A glossy koi, about 4 units long, swimming along +x, seen best from above. `swim(t)` bends it. */
export function makeKoi() {
  const g = new THREE.Group(), N = 110, M = 40;
  const prof = (s) => 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(clamp(s * 0.965 + 0.012), 0.62)), 0.8) * (1 - 0.3 * s) + 0.03;
  const X = (s) => 1.75 - 3.0 * s;
  const geo = new THREE.BufferGeometry(), pos = new Float32Array((N + 1) * (M + 1) * 3), col = new Float32Array(pos.length), idx = [];
  const O = new THREE.Color("#ff3d08"), Wt = new THREE.Color("#fff4ea");
  const blobs = [[0.1, 0.3, 0.075], [0.37, -0.5, 0.115], [0.6, 0.6, 0.085], [0.82, -0.2, 0.07]];
  for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) {
    const s = i / N, a = (j / M) * Math.PI * 2, k = i * (M + 1) + j;
    let w = Math.sin(a) < -0.62 ? 1 : 0;
    for (const [bs, bz, br] of blobs) { const d = Math.hypot(s - bs, (Math.cos(a) - bz) * 0.14) + 0.018 * Math.sin(a * 3 + s * 30); w = Math.max(w, 1 - clamp((d - br) / 0.012)); }
    const c = O.clone().lerp(Wt, w); col.set([c.r, c.g, c.b], k * 3);
    if (i < N && j < M) idx.push(k, k + 1, k + M + 1, k + 1, k + M + 2, k + M + 1);
  }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("color", new THREE.BufferAttribute(col, 3)); geo.setIndex(idx);
  const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide });
  g.add(new THREE.Mesh(geo, mat));
  const finMat = new THREE.MeshPhysicalMaterial({ color: "#ff6a3a", roughness: 0.35, clearcoat: 0.8, transparent: true, opacity: 0.88, side: THREE.DoubleSide });
  const fins = [];
  // fin: grid from a root edge (s0..s1 along the body) out to a swept tip
  const fin = (fn, nu = 26, nv = 12, mt = finMat) => {
    const f = new THREE.BufferGeometry(), p = new Float32Array((nu + 1) * (nv + 1) * 3), ix = [];
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const k = i * (nv + 1) + j; ix.push(k, k + 1, k + nv + 1, k + 1, k + nv + 2, k + nv + 1); }
    f.setAttribute("position", new THREE.BufferAttribute(p, 3)); f.setIndex(ix); g.add(new THREE.Mesh(f, mt)); fins.push({ f, p, nu, nv, fn });
  };
  const wave = (x, t) => { const s = (1.75 - x) / 3.0; return 0.03 * Math.sin(t * 5) + 0.3 * s * s * Math.sin(t * 5 - s * 3.6); };
  // tail: forked fan
  fin((u, v, t) => { const a = lerp(-0.62, 0.62, u), L = (0.75 + 0.55 * Math.abs(u - 0.5) * 2) * v, x = -1.2 - L * Math.cos(a); return [x, 0.05 + 0.12 * Math.sin(u * 9 + t * 4) * v, wave(x, t) + L * Math.sin(a) * 1.05 + 0.02]; });
  // pectorals and pelvics
  for (const sd of [1, -1]) {
    fin((u, v, t) => { const x = 0.95 - 0.4 * u - 0.62 * v * (1 - 0.35 * u), fl = 0.16 * Math.sin(t * 3 + sd); return [x, -0.12 - v * 0.16 + fl * v, wave(x, t) + sd * (0.34 + 0.72 * v * Math.sin(Math.PI * clamp(0.22 + 0.62 * (1 - u))))]; });
    fin((u, v, t) => { const x = -0.05 - 0.25 * u - 0.36 * v; return [x, -0.14 - v * 0.1, wave(x, t) + sd * (0.24 + 0.34 * v * (1 - 0.5 * u))]; });
  }
  // dorsal
  fin((u, v, t) => { const x = 0.55 - 1.15 * u - 0.22 * v; return [x, prof((1.75 - x) / 3) * 0.86 + 0.24 * v * Math.sin(Math.PI * (0.12 + 0.86 * u)) ** 0.7, wave(x, t) + 0.1 * v * Math.sin(t * 5 - 1)]; });
  const eyes = [1, -1].map((sd) => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.052, 20, 20), new THREE.MeshPhysicalMaterial({ color: "#0a0f1f", roughness: 0.1, clearcoat: 1 })); g.add(e); return [e, sd]; });
  g.swim = (t) => {
    for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) {
      const s = i / N, a = (j / M) * Math.PI * 2, r = prof(s), x = X(s), k = (i * (M + 1) + j) * 3;
      pos[k] = x; pos[k + 1] = Math.sin(a) * r * 0.88; pos[k + 2] = wave(x, t) + Math.cos(a) * r * 0.86;
    }
    geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
    for (const { f, p, nu, nv, fn } of fins) { for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) p.set(fn(i / nu, j / nv, t), (i * (nv + 1) + j) * 3); f.attributes.position.needsUpdate = true; f.computeVertexNormals(); }
    for (const [e, sd] of eyes) { const x = 1.5, r = prof((1.75 - x) / 3); e.position.set(x, r * 0.42, wave(x, t) + sd * r * 0.74); }
  };
  g.swim(0); return g;
}

/** A slab with rounded corners and a picture on the front. h = w * aspect. Works for phones, tablets and cards. */
export function makeDevice(texture, w, h, { r = 0.12, d = 0.09, bezel = 0.045, body = "#10131c" } = {}) {
  const g = new THREE.Group();
  const rr = (W2, H2, R) => { const s = new THREE.Shape(), x = -W2 / 2, y = -H2 / 2; s.moveTo(x + R, y); s.lineTo(x + W2 - R, y); s.quadraticCurveTo(x + W2, y, x + W2, y + R); s.lineTo(x + W2, y + H2 - R); s.quadraticCurveTo(x + W2, y + H2, x + W2 - R, y + H2); s.lineTo(x + R, y + H2); s.quadraticCurveTo(x, y + H2, x, y + H2 - R); s.lineTo(x, y + R); s.quadraticCurveTo(x, y, x + R, y); return s; };
  const b = 0.018, slab = new THREE.ExtrudeGeometry(rr(w - 2 * b, h - 2 * b, r), { depth: d - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 5, curveSegments: 20 }); slab.translate(0, 0, -(d - 2 * b) / 2);
  g.add(new THREE.Mesh(slab, new THREE.MeshPhysicalMaterial({ color: body, metalness: 0.5, roughness: 0.28, clearcoat: 1 })));
  const sw = w - bezel * 2, sh = h - bezel * 2, sg = new THREE.ShapeGeometry(rr(sw, sh, Math.max(0.01, r - bezel * 0.6)), 20), uv = sg.attributes.uv, p = sg.attributes.position;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / sw + 0.5, p.getY(i) / sh + 0.5);
  const m = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }), scr = new THREE.Mesh(sg, m); scr.position.z = d / 2 + 0.002; g.add(scr);
  // show a window of a tall capture: `scroll` 0..1
  g.setScroll = (k) => { const im = m.map.image; if (!im) return; const vis = Math.min(1, (im.width * (sh / sw)) / im.height); m.map.repeat.set(1, vis); m.map.offset.set(0, (1 - vis) * (1 - k)); };
  g.screen = m; return g;
}

export async function finish(render) {
  await document.fonts.ready;
  await Promise.all(["300", "400", "500", "600", "700", "800"].map((w) => document.fonts.load(`${w} 40px "Inter Tight"`, "Aa₦")).concat(document.fonts.load('italic 40px "Instrument Serif"', "Aa"), document.fonts.load('40px "Instrument Serif"', "Aa")));
  await Promise.all(loads); window.render = render; render(+(q.get("t") || 0)); window.isReady = true;
}
