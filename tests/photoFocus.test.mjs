import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { mergeBusinessData } from "../src/lib/businessData/merge.ts";
import { HTTPS_URL_RE } from "../src/lib/businessData/validate.ts";
import { replaceGalleryPhoto } from "../src/lib/liveEditor.ts";
import { isVideoUrl } from "../src/lib/media.ts";
import { photoFocus, photoKey, withFocus } from "../src/lib/photoFocus.ts";

const url = "https://p.example/a.jpg?w=1600";

test("a photo's position travels with its address and can be changed or taken off", () => {
  const placed = withFocus(url, { x: 48.7, y: 11.2 });
  assert.equal(placed, `${url}#at-x50-y10`);
  assert.deepEqual(photoFocus(placed), { x: 50, y: 10 });
  assert.equal(withFocus(placed, { x: -4, y: 130 }), `${url}#at-x0-y100`);
  assert.equal(photoKey(placed), url);
  assert.equal(photoFocus(url), null);
  assert.match(placed, HTTPS_URL_RE);
  assert.ok(!isVideoUrl(placed));
});

test("every position has its crop, and every design crops with it", () => {
  const globals = readFileSync("src/app/globals.css", "utf8");
  for (let n = 0; n <= 100; n += 5) {
    assert.ok(globals.includes(`img[src*="#at-x${n}-"] { --at-x: ${n}%; }`));
    assert.ok(globals.includes(`img[src$="-y${n}"] { --at-y: ${n}%; }`));
  }
  const files = [...Array.from({ length: 24 }, (_, i) => `src/templates/template${i + 1}/template${i + 1}.css`), ...["blog/blog", "booking/booking", "glass/glass"].map((f) => `src/templates/shared/${f}.css`)];
  for (const f of files) {
    for (const [, selector, body] of readFileSync(f, "utf8").matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      if (/object-fit: *cover/.test(body)) assert.match(body, /object-position: var\(--photo-at, /, `${f}: ${selector.trim()}`);
    }
  }
});

test("positioning a photo never makes it show twice, and reaches every gallery that has it", () => {
  const placed = withFocus(url, { x: 50, y: 10 });
  const page = { seo: {}, sections: [{ type: "gallery", title: "g", images: [{ url, alt: "" }] }] };
  const row = { id: "r", site_id: "s", kind: "project", position: 0, name: "A", price_kobo: null, active: true, data: { photos: [placed] } };
  assert.equal(mergeBusinessData(page, [row], { templateKey: "t3" }).sections[0].images.length, 1);
  const pages = [page, { ...page, sections: [{ ...page.sections[0], images: [{ url: placed, alt: "" }] }] }].map((data, i) => ({ id: String(i), key: String(i), home: i === 0, data }));
  assert.deepEqual(replaceGalleryPhoto(pages, url, `${url}#at-x20-y5`).map((p) => p.data.sections[0].images[0].url), Array(2).fill(`${url}#at-x20-y5`));
});
