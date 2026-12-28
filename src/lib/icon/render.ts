// A site's icon (browser tab, Google results, phone home screen), made from its logo.
// Relative imports only (Node test runner).
import sharp from "sharp";

/** Part of a picture, each side as a share (0 to 1) of its width or height. */
export type Box = { x: number; y: number; w: number; h: number };
type Cut = { left: number; top: number; width: number; height: number };
type Rgb = { r: number; g: number; b: number };

export const ICON_SIZE = 512;
/** Google wants more than 48px; the small ones are for browser tabs. */
export const ICO_SIZES = [16, 32, 48, 96];

const MAX_PIXELS = 60_000_000;
/** Room left around the mark, as a share of the icon: Google shows icons inside a circle. */
const MARGIN = 0.1;
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
const WHITE: Rgb = { r: 255, g: 255, b: 255 };
const INK: Rgb = { r: 17, g: 17, b: 17 };

const open = (input: Buffer) => sharp(input, { limitInputPixels: MAX_PIXELS });

/** The logo upright and small enough to work on, as PNG (any format the logo upload takes, SVG included). */
export async function prepareLogo(input: Buffer): Promise<Buffer> {
  return open(input).rotate().resize(2000, 2000, { fit: "inside", withoutEnlargement: true }).ensureAlpha().png().toBuffer();
}

/** What the vision model is shown: small, and on a backing a see-through logo stands out from. */
export async function logoForVision(logo: Buffer): Promise<string> {
  const backing = (await isPale(logo)) ? INK : WHITE;
  const jpeg = await open(logo).resize(1000, 1000, { fit: "inside", withoutEnlargement: true }).flatten({ background: backing }).jpeg({ quality: 88 }).toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

/** Mean brightness (0 to 255) of what is actually drawn, and whether a good part of the picture is see-through. */
async function look(png: Buffer): Promise<{ light: number; clear: boolean }> {
  const { data } = await open(png).resize(64, 64, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let light = 0, weight = 0, clear = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]! / 255;
    light += a * (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!);
    weight += a;
    if (a < 0.5) clear++;
  }
  return { light: weight ? light / weight : 0, clear: clear / (data.length / 4) > 0.03 };
}

/** A see-through logo drawn in white or a very light colour: it would vanish on a white page. */
async function isPale(png: Buffer): Promise<boolean> {
  const { light, clear } = await look(png);
  return clear && light > 200;
}

/**
 * The logo for a link preview: whole, on a backing it stands out from, within `maxW` x `maxH`. The picture
 * renderer draws no WebP (it leaves a hole) and stops on AVIF, so it only ever gets this PNG.
 */
export async function logoForShare(file: Buffer, maxW: number, maxH: number): Promise<{ png: Buffer; width: number; height: number }> {
  const logo = await prepareLogo(file);
  const trimmed = await open(logo).trim({ threshold: 12 }).png().toBuffer().catch(() => logo);
  const edge = await edgeColour(logo);
  const background = edge.alpha === 1 ? edge : (await isPale(trimmed)) ? INK : WHITE;
  const pad = Math.round(Math.min(maxW, maxH) * 0.12);
  const png = await open(trimmed)
    .resize(maxW - 2 * pad, maxH - 2 * pad, { fit: "inside" })
    .flatten({ background })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background })
    .png()
    .toBuffer();
  const { width = maxW, height = maxH } = await open(png).metadata();
  return { png, width, height };
}

/** The colour along the picture's edge, to continue its background when it has to be made square. */
async function edgeColour(png: Buffer): Promise<Rgb & { alpha: number }> {
  const { data, info } = await open(png).resize(32, 32, { fit: "fill" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const sides: number[][] = [[], [], [], []];
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    if (x > 0 && y > 0 && x < info.width - 1 && y < info.height - 1) continue;
    const i = (y * info.width + x) * 4;
    for (let c = 0; c < 4; c++) sides[c]!.push(data[i + c]!);
  }
  const [r, g, b, a] = sides.map((v) => v.sort((m, n) => m - n)[v.length >> 1]!) as [number, number, number, number];
  return a < 128 ? CLEAR : { r, g, b, alpha: 1 };
}

/** The whole picture in a square, its empty border trimmed off and its own background carried to the edges. */
async function wholeLogo(logo: Buffer): Promise<Buffer> {
  // trim() refuses a picture that is all one colour.
  let trimmed = await open(logo).trim({ threshold: 12 }).png().toBuffer().catch(() => logo);
  const background = await edgeColour(trimmed);
  if (background.alpha === 1) trimmed = await open(trimmed).flatten({ background }).ensureAlpha().png().toBuffer();
  const { width = 1, height = 1 } = await open(trimmed).metadata();
  const square = width === height && background.alpha === 1;
  const inner = square ? ICON_SIZE : Math.round(ICON_SIZE * (1 - MARGIN));
  const pad = ICON_SIZE - inner;
  const top = pad >> 1;
  const base = open(trimmed).resize(inner, inner, { fit: "contain", background });
  return pad ? base.extend({ top, left: top, bottom: pad - top, right: pad - top, background }).png().toBuffer() : base.png().toBuffer();
}

/**
 * Paints out lettering that only pokes into the box: shapes joined together that lie mostly outside it.
 * Works on raw RGBA in place. `background` null means the logo is see-through.
 */
export function dropStrays(px: Buffer, width: number, height: number, cut: Cut, background: Rgb | null): void {
  const drawn = (i: number) =>
    background
      ? Math.abs(px[i * 4]! - background.r) + Math.abs(px[i * 4 + 1]! - background.g) + Math.abs(px[i * 4 + 2]! - background.b) > 90
      : px[i * 4 + 3]! > 60;
  const right = cut.left + cut.width, bottom = cut.top + cut.height;
  const inside = (i: number) => {
    const x = i % width, y = (i - x) / width;
    return x >= cut.left && x < right && y >= cut.top && y < bottom;
  };
  const shape = new Int32Array(width * height); // 0 = not looked at yet
  const stack = new Int32Array(width * height);
  const strays = new Set<number>();
  let id = 0, kept = 0, stray = 0;
  for (let y = cut.top; y < bottom; y++) for (let x = cut.left; x < right; x++) {
    const start = y * width + x;
    if (shape[start] || !drawn(start)) continue;
    let n = 1, size = 0, within = 0;
    shape[start] = ++id;
    stack[0] = start;
    while (n) {
      const i = stack[--n]!, ix = i % width;
      size++;
      if (inside(i)) within++;
      for (const j of [ix > 0 ? i - 1 : -1, ix < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j < 0 || j >= shape.length || shape[j] || !drawn(j)) continue;
        shape[j] = id;
        stack[n++] = j;
      }
    }
    if (within < size / 2) { strays.add(id); stray += within; } else kept += within;
  }
  // If that would take out much of the mark, the box or the background was misread: leave the picture alone.
  if (!strays.size || stray > kept / 3) return;
  const reach = Math.max(2, Math.round(Math.max(width, height) / 300)); // the soft edge around a stray
  const { r, g, b } = background ?? INK;
  for (let y = cut.top; y < bottom; y++) for (let x = cut.left; x < right; x++) {
    const i = y * width + x;
    if (shape[i] && !strays.has(shape[i]!)) continue;
    let near = false;
    for (let yy = Math.max(0, y - reach); yy <= Math.min(height - 1, y + reach) && !near; yy++)
      for (let xx = Math.max(0, x - reach); xx <= Math.min(width - 1, x + reach); xx++)
        if (strays.has(shape[yy * width + xx]!)) { near = true; break; }
    if (near) px.set([r, g, b, background ? 255 : 0], i * 4);
  }
}

/** Fades the outer `band` pixels of a raw RGBA picture to nothing, so it blends into the square behind it. */
function fadeEdges(px: Buffer, width: number, height: number, band: number): void {
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const d = Math.min(x, y, width - 1 - x, height - 1 - y);
    if (d < band) px[(y * width + x) * 4 + 3] = Math.round((px[(y * width + x) * 4 + 3]! * d) / band);
  }
}

const raw = (px: Buffer, width: number, height: number) => sharp(px, { raw: { width, height, channels: 4 } });

/** Just the mark at `box`, centred in a square of the logo's own background (or of nothing, when it has none). */
async function markOnly(logo: Buffer, box: Box): Promise<Buffer> {
  const seeThrough = (await edgeColour(logo)).alpha === 0;
  // Half-transparent patches in a logo with a background of its own would let the page show through.
  const solid = seeThrough ? logo : await open(logo).flatten({ background: INK }).ensureAlpha().png().toBuffer();
  const { data, info: { width, height } } = await open(solid).raw().toBuffer({ resolveWithObject: true });
  const band = Math.max(1, Math.round(Math.max(box.w * width, box.h * height) * 0.03));
  const left = Math.max(0, Math.floor(box.x * width) - band), top = Math.max(0, Math.floor(box.y * height) - band);
  const cut: Cut = {
    left, top,
    width: Math.min(width, Math.ceil((box.x + box.w) * width) + band) - left,
    height: Math.min(height, Math.ceil((box.y + box.h) * height) + band) - top,
  };
  const edge = seeThrough ? null : await edgeColour(await raw(data, width, height).extract(cut).png().toBuffer());
  dropStrays(data, width, height, cut, edge);
  const part = await raw(data, width, height).extract(cut).raw().toBuffer();
  if (edge) fadeEdges(part, cut.width, cut.height, band);
  const mark = raw(part, cut.width, cut.height);
  const inner = Math.round(ICON_SIZE * (1 - MARGIN)), at = (ICON_SIZE - inner) >> 1;
  const fitted = await (seeThrough ? sharp(await mark.png().toBuffer()).trim() : mark).resize(inner, inner, { fit: "contain", background: CLEAR }).png().toBuffer();
  return sharp({ create: { width: ICON_SIZE, height: ICON_SIZE, channels: 4, background: edge ?? CLEAR } })
    .composite([{ input: fitted, left: at, top: at }]).png().toBuffer();
}

/** The icon as a 512px PNG: the logo's mark when we know where it is, else the whole logo. No frame, no added colour. */
export async function iconFromLogo(logo: Buffer, mark: Box | null): Promise<Buffer> {
  const icon = mark ? await markOnly(logo, mark) : await wholeLogo(logo);
  // A white logo with nothing behind it cannot be seen on Google's white page.
  return (await isPale(icon)) ? open(icon).flatten({ background: INK }).png().toBuffer() : icon;
}

export async function iconPng(icon: Buffer, size: number, opts: { solid?: boolean } = {}): Promise<Buffer> {
  let img = open(icon).resize(size, size, { fit: "contain", background: CLEAR });
  // iPhones paint see-through icons black.
  if (opts.solid) img = img.flatten({ background: WHITE });
  return img.png({ compressionLevel: 9 }).toBuffer();
}

/** A favicon.ico holding PNG pictures at the given sizes. */
export async function iconIco(icon: Buffer, sizes: number[] = ICO_SIZES): Promise<Buffer> {
  const pngs = await Promise.all(sizes.map((s) => iconPng(icon, s)));
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach((png, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(sizes[i]! % 256, at);
    head.writeUInt8(sizes[i]! % 256, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...pngs]);
}
