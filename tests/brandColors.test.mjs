import test from "node:test";
import assert from "node:assert/strict";

import { brandColorVars, buildTemplateThemeStyle } from "../src/lib/themeVars.ts";
import { TEMPLATE_THEME_CONFIGS } from "../src/lib/templateTheme.ts";
import { contrastRatio } from "../src/lib/ai/setupPalette.ts";

const purple = { dominant: "#2C0C44", accent: "#FCFCFC" };

test("a very dark logo colour still shows on every design, light and dark", () => {
  for (const [key, config] of Object.entries(TEMPLATE_THEME_CONFIGS)) {
    const vars = brandColorVars(key, purple);
    const accent = vars[config.variables.accent];
    assert.ok(contrastRatio(accent, vars[config.variables.bg]) >= 2.7, `${key} light`);
    if (!config.dark) continue;
    const darkAccent = vars[config.dark.variables.accent] ?? accent;
    assert.ok(contrastRatio(darkAccent, vars[config.dark.variables.bg]) >= 2.6, `${key} dark`);
    assert.notEqual(vars[config.dark.variables.surface], config.dark.defaults.surface, `${key} tint`);
  }
});

test("a grey logo leaves backgrounds alone", () => {
  const vars = brandColorVars("t13", { dominant: "#777777", accent: "#FCFCFC" });
  assert.equal(vars["--t13-bg"], undefined);
  assert.equal(vars["--t13-dark-bg"], undefined);
});

test("untouched palette defaults do not cover logo colours, a changed one does", () => {
  const saved = { ...TEMPLATE_THEME_CONFIGS.t13.defaults };
  const plain = buildTemplateThemeStyle("t13", { brand_colors: purple, theme_colors: { t13: saved } });
  assert.notEqual(plain["--t13-bg"], saved.bg);
  const edited = buildTemplateThemeStyle("t13", { brand_colors: purple, theme_colors: { t13: { ...saved, bg: "#ffffff" } } });
  assert.equal(edited["--t13-bg"], "#ffffff");
});
