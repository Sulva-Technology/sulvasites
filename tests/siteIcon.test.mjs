import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";

import { ICON_SIZE, iconFromLogo, iconIco, iconPng, logoForShare, prepareLogo } from "../src/lib/icon/render.ts";
import { findMark, parseMark } from "../src/lib/icon/findMark.server.ts";

const svg = (body, bg = "") => prepareLogo(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400">${bg ? `<rect width="600" height="400" fill="${bg}"/>` : ""}${body}</svg>`));
const pixels = async (png) => {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { info, at: (x, y) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)], data };
};
const near = (a, b, by = 12) => a.every((v, i) => Math.abs(v - b[i]) <= by);

test("the mark fills the icon on the logo's own background, with no frame or added colour", async () => {
  // A red mark, with green "lettering" below that pokes into its box.
  const logo = await svg(`<rect x="250" y="80" width="100" height="100" fill="#d00000"/><rect x="50" y="185" width="500" height="120" fill="#00b000"/>`, "#102030");
  const icon = await iconFromLogo(logo, { x: 245 / 600, y: 75 / 400, w: 110 / 600, h: 120 / 400 });
  const { info, at, data } = await pixels(icon);
  assert.deepEqual([info.width, info.height], [ICON_SIZE, ICON_SIZE]);
  for (const p of [at(2, 2), at(509, 2), at(2, 509), at(509, 509)]) assert.ok(near(p, [16, 32, 48, 255]), String(p));
  assert.ok(near(at(256, 230), [208, 0, 0, 255]));
  let green = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 1] > 100 && data[i] < 60) green++;
  assert.equal(green, 0, "lettering next to the mark is left out");
});

test("a see-through logo stays see-through, except a white one, which gets a dark backing", async () => {
  const mark = (fill) => svg(`<circle cx="300" cy="200" r="120" fill="${fill}"/>`);
  assert.equal((await pixels(await iconFromLogo(await mark("#c00000"), null))).at(3, 3)[3], 0);
  assert.ok(near((await pixels(await iconFromLogo(await mark("#ffffff"), null))).at(3, 3), [17, 17, 17, 255]));
  const apple = await pixels(await iconPng(await iconFromLogo(await mark("#c00000"), null), 180, { solid: true }));
  assert.ok(near(apple.at(1, 1), [255, 255, 255, 255]), "iPhone icons have no see-through parts");
});

test("a wide logo without a mark is shown whole, its background carried to the edges", async () => {
  const { at } = await pixels(await iconFromLogo(await svg(`<rect x="60" y="170" width="480" height="60" fill="#fff"/>`, "#0a3fc4"), null));
  assert.ok(near(at(256, 5), [10, 63, 196, 255]) || near(at(256, 5), [255, 255, 255, 255]));
  assert.equal(at(256, 256)[3], 255);
});

test("a one-colour picture does not break the icon", async () => {
  assert.ok((await iconFromLogo(await svg("", "#123456"), null)).length > 0);
});

test("favicon.ico lists every size and points at real PNGs", async () => {
  const ico = await iconIco(await iconFromLogo(await svg("", "#123456"), null), [16, 48]);
  assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)], [0, 1, 2]);
  for (const [i, size] of [16, 48].entries()) {
    const at = 6 + 16 * i;
    const png = ico.subarray(ico.readUInt32LE(at + 12), ico.readUInt32LE(at + 12) + ico.readUInt32LE(at + 8));
    const meta = await sharp(png).metadata();
    assert.deepEqual([ico.readUInt8(at), meta.format, meta.width, meta.height], [size, "png", size, size]);
  }
});

test("the vision model's answer: a box, no mark, or nonsense", async () => {
  const box = parseMark({ found: true, box_2d: [100, 200, 500, 700] });
  assert.ok(near([box.x, box.y, box.w, box.h], [0.2, 0.1, 0.5, 0.4], 1e-9));
  assert.equal(parseMark({ found: false }), null);
  for (const bad of [null, {}, { box_2d: [1, 2, 3] }, { box_2d: [0, 0, 2000, 10] }, { box_2d: [500, 500, 100, 100] }, { box_2d: ["1", 2, 3, 4] }]) {
    assert.equal(parseMark(bad), undefined, JSON.stringify(bad));
  }
  await assert.rejects(findMark("data:image/png;base64,AA==", { env: {} }), /No vision model/);
});

test("a logo in any format the upload takes reaches the link preview as a PNG it can draw", async () => {
  const art = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="900" height="900" fill="#f7f7dc"/><rect x="200" y="400" width="500" height="100" fill="#c00000"/></svg>');
  for (const format of ["png", "jpeg", "webp", "avif", "gif"]) {
    const { png, width, height } = await logoForShare(await sharp(art)[format]().toBuffer(), 760, 300);
    assert.equal((await sharp(png).metadata()).format, "png", format);
    assert.ok(width <= 760 && height <= 300 && width > 700, `${format}: ${width}x${height}, its empty border trimmed`);
    const { at } = await pixels(png);
    assert.ok(near(at(width >> 1, height >> 1), [192, 0, 0, 255], 16), format);
    assert.ok(near(at(3, 3), [247, 247, 220, 255], 16), `${format} keeps its own background`);
  }
  const white = await logoForShare(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><circle cx="150" cy="150" r="90" fill="#fff"/></svg>'), 760, 300);
  assert.ok(near((await pixels(white.png)).at(2, 2), [17, 17, 17, 255]), "a white see-through logo gets a dark backing");
});
