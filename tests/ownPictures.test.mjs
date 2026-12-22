import { build } from "esbuild";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { hasItemPictures, hasSectionPicture } from "../src/templates/shared/photos.ts";

// The editors offer an upload exactly where a design shows the picture: every design is drawn on every kind of page.
const out = await build({ stdin: { contents: `
import { renderToStaticMarkup } from "react-dom/server"; import { createElement } from "react";
import { getTemplate } from "@/templates/registry"; import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
export const render = (k, props) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: { prefetch() {}, push() {} } as never }, createElement(getTemplate(k), props)));`, resolveDir: process.cwd(), loader: "tsx" },
 bundle: true, write: false, outfile: "x.js", platform: "node", format: "cjs", loader: { ".css": "empty", ".woff2": "empty" }, define: {"process.env.NEXT_PUBLIC_SUPABASE_URL":'"http://127.0.0.1:9"',"process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY":'"x"'},
 tsconfigRaw: { compilerOptions: { jsx: "react-jsx", baseUrl: ".", paths: { "@/*": ["src/*"] } } }, logLevel: "error" });
const dir = mkdtempSync(path.join(tmpdir(), "own-pictures-"));
writeFileSync(path.join(dir, "designs.cjs"), out.outputFiles[0].text);
const { render } = createRequire(import.meta.url)(path.join(dir, "designs.cjs"));
rmSync(dir, { recursive: true });
const seo = { title: "", description: "" }, img = (n) => ({ url: `https://p.example/${n}.jpg`, alt: "" });
const profile = { business_name: "Demo", tagline: "", description: "", address: "", phone: "", email: "", whatsapp: "", socials: null, logo_asset_id: null, logo_path: null };
const d = () => ({ seo, sections: [
 { type: "hero", headline: "H", subtext: "s", ctaText: "c", ctaHref: "/contact", image: img("hero") },
 { type: "services", items: ["a","b"].map((t) => ({ title: t, desc: t, photoUrl: img("services"+t).url })) },
 { type: "richtext", title: "t", body: "<p>x</p>", image: img("richtext") },
 { type: "values", items: ["a","b"].map((t) => ({ title: t, desc: t })), image: img("values") },
 { type: "use_cases", title: "t", description: "", items: ["a","b"].map((t) => ({ title: t, description: t, photoUrl: img("use_cases"+t).url })) },
 { type: "testimonials", title: "t", items: ["a","b"].map((t) => ({ quote: t, name: t, role: "" })), image: img("testimonials") },
 { type: "hero", headline: "H2", subtext: "s", ctaText: "c", ctaHref: "/contact", image: img("second") },
 { type: "gallery", title: "g", images: [1,2,3,4,5,6].map(img) } ] });

for (let i = 1; i <= 18; i++) {
  const key = `t${i}`;
  test(`${key}: pictures can be set where the design shows them, and nowhere else`, () => {
    for (const page of ["home", "about", "contact", "extra"]) {
      const D = d();
      const html = render(key, {
        site: { id: "s", slug: "s", template_key: key }, profile, baseUrl: "", navPages: [], pages: { home: D, about: D, contact: D },
        currentPage: page === "extra" ? null : page, ...(page === "extra" ? { pageOverride: D, currentExtraKey: "work" } : {}),
      });
      const drawn = (name) => html.includes(`/${name}.jpg`);
      const offered = {
        hero: hasSectionPicture(key, "hero", { page, first: true }),
        second: hasSectionPicture(key, "hero", { page, first: false }),
        ...Object.fromEntries(["richtext", "values", "testimonials"].map((t) => [t, hasSectionPicture(key, t, { page, first: false })])),
        ...Object.fromEntries(["use_cases", "services"].flatMap((t) => [[`${t}a`, hasItemPictures(key, t, 0)], [`${t}b`, hasItemPictures(key, t, 1)]])),
      };
      assert.deepEqual(offered, Object.fromEntries(Object.keys(offered).map((n) => [n, drawn(n)])), page);
    }
  });
}
