import { readFile } from "node:fs/promises";
import path from "node:path";

import tailwind from "@tailwindcss/postcss";
import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import postcss from "postcss";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let js;
let css;

test.beforeAll(async () => {
  const [bundle, styles] = await Promise.all([
    build({
      entryPoints: ["tests/browser/LiveEditorFixture.tsx"],
      bundle: true,
      outfile: "live-editor-fixture.js",
      platform: "browser",
      write: false,
      tsconfigRaw: { compilerOptions: { jsx: "react-jsx", baseUrl: ".", paths: { "@/*": ["src/*"] } } },
      define: { "process.env": '{"NODE_ENV":"production"}', "process.env.NODE_ENV": '"production"' },
      loader: { ".woff2": "dataurl" },
      logLevel: "error",
      plugins: [{
        name: "fake-supabase",
        setup(b) {
          b.onResolve({ filter: /supabase\/browser$/ }, () => ({ path: path.resolve("tests/browser/fakeSupabase.ts") }));
        },
      }],
    }),
    readFile("src/app/globals.css", "utf8").then((source) => postcss([tailwind()]).process(source, { from: "src/app/globals.css" })),
  ]);
  js = bundle.outputFiles.find((f) => f.path.endsWith(".js")).text;
  css = styles.css + (bundle.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "");
});

const seo = { title: "", description: "" };
const works = (...titles) => ({ type: "use_cases", title: "Works", description: "", items: titles.map((title) => ({ title, description: `About ${title}` })) });

function site({ template = "t1", items = [], ...over } = {}) {
  const row = (id, key, sections, status = "published") => ({ id, key, site_id: "s1", status, updated_at: "r0", published_at: null, data: { seo, sections } });
  return {
    sites: [{ id: "s1", slug: "demo", template_key: template, status: "published" }],
    business_profiles: [{ site_id: "s1", business_name: "Demo Works", tagline: "", description: "", address: "", phone: "", email: "", whatsapp: "", socials: null, logo_asset_id: null }],
    assets: [], business_items: items, hidden_business_sections: [], blog_posts: [], booking_settings: [],
    pages: [
      row("home", "home", [
        { type: "hero", headline: "We build homes", subtext: "In Lagos", ctaText: "Call us", ctaHref: "/contact" },
        works("Duplex", "Clinic"),
        { type: "gallery", title: "Photos", images: [{ url: "https://pics.example/1.png", alt: "One" }, { url: "https://pics.example/2.png", alt: "Two" }] },
      ]),
      row("about", "about", [{ type: "hero", headline: "About us", subtext: "", ctaText: "", ctaHref: "" }]),
      row("contact", "contact", [{ type: "hero", headline: "Contact us", subtext: "", ctaText: "", ctaHref: "" }]),
    ],
    extra_pages: [row("x1", "work", [works()]), row("x2", "stories", [works("Duplex")], "draft")],
    pages_drafts: [], extra_pages_drafts: [],
    ...over,
  };
}

async function open(page, db, start) {
  await page.route("https://**/*", (route) => {
    const kind = route.request().resourceType();
    if (kind === "image") return route.fulfill({ contentType: "image/png", body: PNG });
    // Designs wait for their web font's stylesheet before they show.
    return kind === "stylesheet" ? route.fulfill({ contentType: "text/css", body: "" }) : route.abort();
  });
  await page.setContent('<meta name="viewport" content="width=device-width"><main id="root"></main>');
  await page.addStyleTag({ content: css });
  await page.evaluate(([d, s]) => { window.__db = d; window.__start = s; }, [db, start]);
  await page.addScriptTag({ content: js });
  await expect(page.getByLabel("Page", { exact: true })).toBeVisible();
}

const stored = (page) => page.evaluate(() => window.__db);
const section = (page, i) => page.locator(`[data-section-index="${i}"]`);

/** Types over a text on the page the way a person does. */
async function retype(page, text, next) {
  // Marked first: the text it is found by is about to change.
  await page.locator("[data-inline-edit]", { hasText: text }).first().evaluate((n) => {
    document.querySelector("[data-typing]")?.removeAttribute("data-typing");
    n.setAttribute("data-typing", "");
  });
  const el = page.locator("[data-typing]");
  await el.click();
  await expect(el).toBeFocused();
  await el.evaluate((n) => window.getSelection().selectAllChildren(n));
  await page.keyboard.type(next);
  await expect(el).toHaveText(next);
  await el.blur();
}

test("one edit on the page reaches every page, is saved as a draft and goes live on Publish", async ({ page }) => {
  await open(page, site());
  await retype(page, /^Duplex$/, "Duplex, Lekki");
  await expect(section(page, 1).getByText("Duplex, Lekki", { exact: true })).toBeVisible();
  await expect.poll(async () => (await stored(page)).pages_drafts.length + (await stored(page)).extra_pages_drafts.length).toBe(3);
  let db = await stored(page);
  expect(db.pages[0].data.sections[1].items[0].title).toBe("Duplex");
  expect(db.extra_pages_drafts.find((d) => d.page_id === "x1").data.sections[0].items.map((i) => i.title)).toEqual(["Duplex, Lekki", "Clinic"]);

  await page.getByLabel("Page", { exact: true }).selectOption("x1");
  await expect(section(page, 0).getByText("Duplex, Lekki", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /Not on your website yet/ })).not.toBeChecked();
  await page.getByRole("button", { name: "Publish 2 pages" }).click();
  await expect(page.getByText("Visitors see your changes now.")).toBeVisible();
  db = await stored(page);
  expect(db.pages[0].data.sections[1].items[0].title).toBe("Duplex, Lekki");
  expect(db.extra_pages[0].data.sections[0].items[0].title).toBe("Duplex, Lekki");
  expect([db.extra_pages[1].status, db.extra_pages[1].data.sections[0].items[0].title]).toEqual(["draft", "Duplex"]);
});

test("looking at a text changes nothing, and Undo takes an edit back everywhere", async ({ page }) => {
  await open(page, site({ extra_pages: [] }));
  await page.locator("[data-inline-edit]", { hasText: "We build homes" }).first().click();
  await page.locator("[data-inline-edit]", { hasText: "In Lagos" }).first().click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await retype(page, "We build homes", "We build fine homes");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("We build homes").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Published", exact: true })).toBeDisabled();
});

test("a tapped picture can be uploaded over, and only that picture changes", async ({ page }) => {
  await open(page, site());
  await section(page, 1).locator("img").first().click();
  const sheet = page.getByRole("dialog", { name: "Picture for Duplex" });
  await sheet.locator('input[type="file"]').setInputFiles({ name: "new.png", mimeType: "image/png", buffer: PNG });
  await expect(section(page, 1).locator("img").first()).toHaveAttribute("src", /files\.example\/s1\/images\/.*new\.png/);
  await sheet.getByRole("button", { name: "Done" }).click();

  await section(page, 2).locator("img").first().click();
  await page.getByRole("dialog").locator('input[type="url"]').fill("https://pics.example/9.png");
  await expect.poll(async () => (await stored(page)).pages_drafts[0]?.data.sections[2].images.map((i) => i.url)).toEqual(["https://pics.example/9.png", "https://pics.example/2.png"]);
  const home = (await stored(page)).pages_drafts[0].data;
  expect(home.sections[1].items[0].photoUrl).toMatch(/new\.png$/);
  expect(home.sections[1].items[1].photoUrl).toBeUndefined();
});

test("sections are added with the site's own content, moved and removed", async ({ page }) => {
  await open(page, site());
  await page.getByLabel("Page", { exact: true }).selectOption("about");
  await page.getByRole("toolbar").getByRole("button", { name: "Add" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Projects" }).click();
  await expect(section(page, 1).getByText("Clinic", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Move up" }).click();
  await expect(section(page, 0).getByText("Clinic", { exact: true })).toBeVisible();
  await page.getByRole("toolbar").getByRole("button", { name: "Edit" }).click();
  await expect(page.getByRole("checkbox", { name: /Same on every page/ })).toBeChecked();
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await page.getByRole("toolbar").getByRole("button", { name: "Remove" }).click();
  await expect(section(page, 0).getByText("About us").first()).toBeVisible();
  await expect(section(page, 1)).toHaveCount(0);
});

test("the events and booking blocks go on any page, with a hint until there is something to show", async ({ page }) => {
  await open(page, site(), "about");
  for (const name of ["Upcoming events", "Book now"]) {
    await page.getByRole("toolbar").getByRole("button", { name: "Add" }).click();
    await page.getByRole("dialog").getByRole("button", { name, exact: true }).click();
  }
  await expect(page.getByText("Your next events show here.")).toBeVisible();
  await expect(page.getByText("Your booking form shows here.")).toBeVisible();
  await retype(page, "Upcoming events", "See you there");
  await expect.poll(async () => (await stored(page)).pages_drafts.find((d) => d.page_id === "about")?.data.sections.map((s) => [s.type, s.title]))
    .toEqual(expect.arrayContaining([["events", "See you there"], ["booking", ""]]));
});

test("the events block shows the next events from the Events screen", async ({ page }) => {
  const event = (id, name, days) => ({ id, site_id: "s1", slug: id, name, description: "", starts_at: new Date(Date.now() + days * 86_400_000).toISOString(), ends_at: null, venue: "Main hall", address: "", photo: null, active: true });
  const db = site({
    event_settings: [{ site_id: "s1", enabled: true }],
    events: [event("later", "Carol Night", 30), event("soon", "Harvest", 3), event("gone", "Old Party", -9)],
    event_ticket_types: [{ id: "t", site_id: "s1", event_id: "soon", name: "Regular", note: "", price_kobo: 500000, capacity: 10, active: true }],
  });
  db.pages[1].data.sections.push({ type: "events", title: "What's on", text: "" });
  await open(page, db, "about");
  const block = page.locator(".sb-block");
  await expect(block.getByText("What's on")).toBeVisible();
  await expect(block.locator(".sb-ev-name")).toHaveText(["Harvest", "Carol Night"]);
  await expect(block.getByText("₦5,000")).toBeVisible();
});

test("menu links switch page here instead of leaving, and View shows the site without editing", async ({ page }) => {
  await open(page, site());
  const url = page.url();
  await page.getByRole("button", { name: "View", exact: true }).click();
  await expect(page.locator("[data-inline-edit]")).toHaveCount(0);
  await page.locator('a[href="/contact"]').last().click();
  await expect(page.getByLabel("Page", { exact: true })).toHaveValue("contact");
  expect(page.url()).toBe(url);
});

test("an item kept in Business is changed there, not copied into the page", async ({ page }) => {
  const items = [{ id: "b1", site_id: "s1", kind: "project", position: 0, name: "Mall", price_kobo: null, active: true, created_at: "", data: { location: "Ikeja", description: "Three floors" } }];
  await open(page, site({ template: "t12", items }));
  await retype(page, /^Mall$/, "Ikeja Mall");
  await expect.poll(async () => (await stored(page)).business_items[0].name).toBe("Ikeja Mall");
  await expect(section(page, 1).getByText("Ikeja Mall", { exact: true }).first()).toBeVisible();
  expect((await stored(page)).pages_drafts).toEqual([]);
});

for (let i = 1; i <= 24; i++) {
  test(`t${i}: the banner's words and picture can be changed on the page`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await open(page, site({ template: `t${i}` }));
    await retype(page, "We build homes", "Built to last");
    await expect.poll(async () => (await stored(page)).pages_drafts[0]?.data.sections[0].headline).toBe("Built to last");
    if (i !== 4 && i !== 17) {
      await page.getByRole("toolbar").getByRole("button", { name: "Picture" }).click();
      await page.getByRole("dialog").locator('input[type="url"]').fill("https://pics.example/mine.png");
      await expect(section(page, 0).locator('img[src="https://pics.example/mine.png"]').first()).toBeAttached();
    }
    expect(errors).toEqual([]);
  });
}

for (const i of [1, 2, 3, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 19, 20, 21, 22, 23, 24]) {
  test(`t${i}: a project without a picture gets one with a tap on its card`, async ({ page }) => {
    const db = site({ template: `t${i}` });
    db.pages[0].data.sections = db.pages[0].data.sections.filter((s) => s.type !== "gallery");
    await open(page, db);
    const cover = section(page, 1).locator('[data-item-photo="0"]');
    await expect(cover.locator("img")).toHaveCount(0);
    await cover.click();
    const sheet = page.getByRole("dialog", { name: "Picture for Duplex" });
    await sheet.locator('input[type="file"]').setInputFiles({ name: "new.png", mimeType: "image/png", buffer: PNG });
    await expect(cover.locator("img")).toHaveAttribute("src", /new\.png/);
    await expect.poll(async () => (await stored(page)).extra_pages_drafts.find((d) => d.page_id === "x1")?.data.sections[0].items[0].photoUrl).toMatch(/new\.png$/);
  });
}

test("Atelier's header turns solid once the page is scrolled", async ({ page }) => {
  await open(page, site({ template: "t3" }));
  const header = page.locator(".t3-header");
  await expect(header).toHaveAttribute("data-scrolled", "false");
  await page.locator("[data-page-scroller]").evaluate((n) => n.scrollTo(0, 400));
  await expect(header).toHaveAttribute("data-scrolled", "true");
});

test("a page picked on the dashboard opens first; an unknown one opens home", async ({ page }) => {
  await open(page, site(), "work");
  await expect(page.getByLabel("Page", { exact: true })).toHaveValue("x1");
  await page.getByLabel("Page", { exact: true }).selectOption("about");
  await expect(section(page, 0).getByText("About us")).toBeVisible();
  await open(page, site(), "gone");
  await expect(page.getByLabel("Page", { exact: true })).toHaveValue("home");
});

test("a gallery takes a video and can be swiped sideways", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page, site({ template: "t3" }));
  // Firefox and Safari load a photo, and so give it a size, only once it is scrolled near.
  await section(page, 2).getByText("Photos", { exact: true }).scrollIntoViewIfNeeded();
  await section(page, 2).locator("img").first().click();
  let sheet = page.getByRole("dialog");
  await sheet.locator('input[type="file"]').setInputFiles({ name: "old.mov", mimeType: "video/quicktime", buffer: Buffer.from("....ftypqt  ....hvc1....") });
  await expect(sheet.getByText(/Most Compatible/)).toBeVisible();
  await sheet.locator('input[type="file"]').setInputFiles({ name: "IMG_1.MOV", mimeType: "video/quicktime", buffer: Buffer.from("....ftypqt  ....avc1....") });
  await expect(section(page, 2).locator("video")).toHaveAttribute("src", /files\.example\/s1\/videos\/.*img_1\.mp4#t=0\.001$/);
  await sheet.getByRole("button", { name: "Done" }).click();

  await section(page, 2).getByText("Two", { exact: true }).click();
  await page.getByRole("toolbar").getByRole("button", { name: "Edit", exact: true }).click();
  sheet = page.getByRole("dialog");
  await sheet.getByLabel("How it shows").selectOption("carousel");
  await expect.poll(async () => (await stored(page)).pages_drafts[0]?.data.sections[2].layout).toBe("carousel");
  await sheet.getByRole("button", { name: "Done" }).click();

  const row = page.getByRole("list", { name: /swipe sideways/ });
  await expect(row.getByRole("listitem")).toHaveCount(2);
  expect(await row.evaluate((n) => n.scrollLeft)).toBe(0);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect.poll(() => row.evaluate((n) => n.scrollLeft)).toBeGreaterThan(50);
});

test("an uploaded video gets a cover made from it", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the test builds of Firefox and Safari cannot read video files");
  // Browsers only read and write video for pages at a secure address.
  await page.route("https://app.example/", (route) => route.fulfill({ contentType: "text/html", body: "" }));
  await page.goto("https://app.example/");
  await open(page, site({ template: "t3" }));
  await section(page, 2).getByText("Photos", { exact: true }).scrollIntoViewIfNeeded();
  await section(page, 2).locator("img").first().click();
  await page.getByRole("dialog").locator('input[type="file"]').setInputFiles({ name: "My film.v2.webm", mimeType: "video/webm", buffer: await readFile("tests/browser/clip.webm") });
  const video = section(page, 2).locator("video");
  // MP4 where the browser can write one with its sound, else the file as it was picked.
  await expect(video).toHaveAttribute("src", /files\.example\/s1\/videos\/\d+-my-film-v2\.poster\.(mp4|webm)#t=0\.001$/);
  await expect(video).toHaveAttribute("poster", /my-film-v2\.poster\.jpg$/);
});

test("Atelier's home panel: a tab opens each service, and takes a photo or a video", async ({ page }) => {
  const db = site({ template: "t3", items: [{ id: "r1", site_id: "s1", kind: "service", position: 0, name: "Videography", price_kobo: null, active: true, data: { description: "Films" } }] });
  db.pages[0].data.sections.splice(1, 0, { type: "services", items: [{ title: "Old", desc: "" }] });
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page, db);
  const panel = section(page, 0).locator(".t3-window-body");
  const upload = async (name, mimeType, buffer) => {
    const sheet = page.getByRole("dialog");
    await sheet.locator('input[type="file"]').setInputFiles({ name, mimeType, buffer });
    return sheet;
  };
  // A project's picture is kept on the project, so its card shows it too.
  await panel.getByRole("tab", { name: "Clinic" }).click();
  await expect(panel.locator(".t3-window-card b:visible")).toHaveText("Clinic");
  await panel.locator("[data-panel-photo]:visible").click({ position: { x: 150, y: 60 } });
  await expect(page.getByRole("dialog").locator('input[type="url"]')).toHaveValue("");
  let sheet = await upload("clinic.png", "image/png", PNG);
  await expect(panel.locator("img:visible")).toHaveAttribute("src", /clinic\.png/);
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(section(page, 2).locator('[data-item-photo="1"] img')).toHaveAttribute("src", /clinic\.png/);
  // A service kept in Business has no picture there: the page keeps it by the service's id.
  await panel.getByRole("tab", { name: "Videography" }).click();
  await panel.locator("[data-panel-photo]:visible").click({ position: { x: 150, y: 60 } });
  sheet = await upload("film.mp4", "video/mp4", Buffer.from("....ftypisom....avc1...."));
  await expect(panel.locator("video")).toHaveAttribute("src", /film\.mp4/);
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect.poll(async () => (await stored(page)).pages_drafts[0]?.data.sections[1].itemPhotos?.r1?.photoUrl).toMatch(/film\.mp4$/);
  await panel.getByRole("tab", { name: "Duplex" }).click();
  await expect(panel.locator("video")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(panel.getByRole("tab", { name: "Clinic" })).toBeFocused();
});

test("a photo is positioned by tapping the part to keep, and the page crops around it", async ({ page }) => {
  const db = site({ template: "t3" });
  db.pages[0].data.sections[1].items[0].photoUrl = "https://pics.example/face.png";
  await open(page, db);
  const cover = section(page, 1).locator('[data-item-photo="0"]');
  const crop = () => cover.locator("img").evaluate((n) => getComputedStyle(n).objectPosition);
  expect(await crop()).toBe("50% 10%");
  await cover.click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Position" }).click();
  const photo = sheet.getByRole("button", { name: /^Position of the photo/ });
  await photo.evaluate((n) => { n.style.width = "200px"; n.style.height = "200px"; });
  await photo.click({ position: { x: 60, y: 50 } });
  await expect.poll(crop).toBe("30% 25%");
  await expect(sheet.locator('input[type="url"]')).toHaveValue("https://pics.example/face.png");
  await photo.press("ArrowDown");
  await expect.poll(crop).toBe("30% 30%");
  await expect.poll(async () => (await stored(page)).pages_drafts[0]?.data.sections[1].items[0].photoUrl).toBe("https://pics.example/face.png#at-x30-y30");
  await sheet.getByRole("button", { name: "Back to automatic" }).click();
  await expect.poll(crop).toBe("50% 10%");
});

test("the section buttons only cover the page where they are, not beside them", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page, site({ template: "t3" }));
  await section(page, 2).getByText("Two", { exact: true }).click();
  const bar = await page.getByRole("toolbar").boundingBox();
  const beside = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("[data-page-scroller]"), [bar.x / 2, bar.y + bar.height / 2]);
  expect(beside).toBe(true);
});
