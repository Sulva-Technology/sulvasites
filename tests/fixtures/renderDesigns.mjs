import { build } from "esbuild";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

// Every design as visitors get it, drawn to HTML: render(templateKey, templateProps).
const out = await build({ stdin: { contents: `
import { renderToStaticMarkup } from "react-dom/server"; import { createElement } from "react";
import { getTemplate } from "@/templates/registry"; import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
export const render = (k, props) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: { prefetch() {}, push() {} } as never }, createElement(getTemplate(k), props)));`, resolveDir: process.cwd(), loader: "tsx" },
 bundle: true, write: false, outfile: "x.js", platform: "node", format: "cjs", loader: { ".css": "empty", ".woff2": "empty" }, define: {"process.env.NEXT_PUBLIC_SUPABASE_URL":'"http://127.0.0.1:9"',"process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY":'"x"'},
 tsconfigRaw: { compilerOptions: { jsx: "react-jsx", baseUrl: ".", paths: { "@/*": ["src/*"] } } }, logLevel: "error" });
const dir = mkdtempSync(path.join(tmpdir(), "designs-"));
writeFileSync(path.join(dir, "designs.cjs"), out.outputFiles[0].text);
export const { render } = createRequire(import.meta.url)(path.join(dir, "designs.cjs"));
rmSync(dir, { recursive: true });
