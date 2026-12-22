// Films the real owner dashboard for the admin tutorial. Run the app first:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 NEXT_PUBLIC_SUPABASE_ANON_KEY=demo SUPABASE_SERVICE_ROLE_KEY=demo \
//   NEXT_PUBLIC_PLATFORM_DOMAIN=sulvasites.com npx next dev -p 3005
//   node promo/tutorial/capture-admin.mjs [http://localhost:3005]
// This script serves the stand-in database (admin-db.mjs), so nothing real is read or changed.
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { startDb, SITE } from "./admin-db.mjs";
import { HERE, recorder } from "./recorder.mjs";
const APP = process.argv[2] || "http://localhost:3005", ROOT = join(HERE, "../.."), bundle = join(HERE, "assets/admin/sample.mjs");
await build({ stdin: { contents: `export { sampleSite } from "@/templates/sampleSite"; export { offeredPlans } from "@/lib/marketing/pricing";`, resolveDir: ROOT, loader: "ts" }, bundle: true, format: "esm", platform: "node", outfile: bundle, tsconfig: join(ROOT, "tsconfig.json"), loader: { ".css": "empty" }, logLevel: "error" });
const { sampleSite, offeredPlans } = await import(pathToFileURL(bundle)), sample = sampleSite("t5");
const db = await startDb({ sample }), r = await recorder("assets/admin");
const { p, ctx, beat, snap, wait, at, settle, look, ring, tap, scrollTo, slideTo, pageY, type, btn } = r;
p.on("dialog", (d) => d.accept());

// ---------- answers that need outside services ----------
const HEAD = "Lagos brides, look your best", BY_HAND = "Bridal and soft glam makeup, in Lekki or at your home.";
await ctx.route("**/api/billing/**", (q) => q.fulfill({ json: { subscription: { status: "trialing", tier: "business", interval: "monthly", plan_id: null, hasCard: false }, live: true, trialDaysLeft: 5, plans: offeredPlans(), events: [], domainRequests: [], role: "owner", paymentStatus: null, cancellationPending: false, billingContact: "you", historyUnavailable: false, historyHasNext: false, domainsUnavailable: false } }));
await ctx.route("**/assistant", (q) => { const before = db.T.pages[0].data.sections[0], usage = { used: q.request().method() === "POST" ? 4 : 3, limit: 25 };
  return q.fulfill({ json: q.request().method() === "GET" ? { usage } : { usage, reply: "Here's a new headline for your homepage.", actions: [{ id: "a1", type: "edit_section", summary: `Headline: “${HEAD}”`, page: "home", pageKind: "core", pageLabel: "Home", pageLive: true, sectionIndex: 0, before, after: { ...before, headline: HEAD } }] } }); });
await ctx.route("**/confirmation", (q) => q.fulfill({ json: { sent: true } }));
await ctx.route("**/api/**/track**", (q) => q.fulfill({ json: {} })); await ctx.route("**/search-ping", (q) => q.fulfill({ json: {} }));

// On phones the Ask AI button covers most of the page editor's Publish button: film it lifted clear.
const LIFT = 'button[aria-label^="Ask AI"]{bottom:136px!important}';
const top = () => p.evaluate(() => scrollTo(0, 0));
const dash = `${APP}/dashboard/${SITE}`, tab = (id) => p.locator(`[data-tour="tab-${id}"]`);
/** Slides the tab row, taps a tab and waits for its screen. */
async function openTab(id, ready) { await slideTo(tab(id), 0.5); await tap(tab(id), { snapAfter: false }); await ready.waitFor(); await settle(500); await snap(); }
async function visit(path, addr) { await p.goto(APP + path, { waitUntil: "load" }); r.addr = addr; await settle(900); }

// warm every route once, so no first-visit compile shows on film
await p.goto(APP + "/login"); await p.evaluate(() => localStorage.setItem("x", "1"));

// ---------- the walk ----------
await visit("/amara-glam", "amara-glam.sulvasites.com"); for (let y = 0; y < 3000; y += 500) { await p.evaluate((v) => scrollTo(0, v), y); await settle(120); } await top(); await settle(900);
beat("hook"); await snap(); at(0.9); await scrollTo(900, 2.2);
await visit("/", "sulvasites.com");
beat("login"); await snap(); at(1.5); const sign = p.getByRole("link", { name: "Sign in", exact: true }).first(); await tap(sign, { snapAfter: false }); await p.getByLabel("Email").waitFor(); r.cur.frames.length && (await settle(700)); await top(); await snap();
at(2.7); await type(p.getByLabel("Email"), "amara@example.com", 0.5); at(3.6); await type(p.getByLabel("Password"), "glamlagos26", 0.4); at(4.6);
const go = btn("Sign in", true); await scrollTo(await pageY(go, 420), 0.3); await tap(go, { snapAfter: false }); await p.waitForURL("**/dashboard/**"); await tab("overview").waitFor();
const skip = btn(/^skip/i).first(); await skip.waitFor({ timeout: 6000 }).then(() => skip.click()).catch(() => {}); r.addr = "sulvasites.com/dashboard"; await settle(900); await top(); await settle(300);
beat("tabs"); await snap(); at(1.0); await scrollTo(await pageY(tab("overview"), 260), 0.6); at(2.2); await slideTo(tab("billing"), 1.4); wait(0.35); await slideTo(tab("overview"), 0.9);

beat("ai1"); await snap(); const ask = p.getByRole("button", { name: /Ask AI/ }); at(1.9); await tap(ask); await settle(400); await snap();
const box = p.locator("textarea").last(); at(2.7); await type(box, `Change my homepage headline to “${HEAD}”`, 1.5); at(4.7); await tap(btn("Send", true), { snapAfter: false }); const apply = btn(/Apply to live site/); await apply.waitFor(); await settle(400);
beat("ai2"); await snap(); const see = btn(/See changes/); at(0.7); await tap(see); await look(apply); at(2.7); await tap(apply, { snapAfter: false }); const undo = btn("Undo", true); await undo.waitFor(); await settle(300); await snap(); await ring(undo, 4.5, 6.2); at(6.2);
await visit("/amara-glam", "amara-glam.sulvasites.com");
beat("live1"); await snap(); const h1 = p.getByRole("heading", { level: 1 }).first(); console.log("live headline:", (await h1.innerText()).replace(/\s+/g, " ")); await ring(h1, 0.35, 2.1); at(2.2);

await visit(`/dashboard/${SITE}`, "sulvasites.com/dashboard"); await p.getByLabel("Close assistant").click({ timeout: 4000 }).catch(() => {}); await tab("overview").waitFor(); await settle(600); await p.evaluate((y) => scrollTo(0, y), await pageY(tab("overview"), 260)); await settle(300);
beat("edit1"); await snap(); at(1.1); await openTab("content", p.getByText("Edit and publish the text")); const edit = p.getByRole("link", { name: "Edit", exact: true }).first(); await p.evaluate(() => 0); await scrollTo(await pageY(edit, 330), 0.4); await ring(edit, 2.4, 3.5); at(3.5); await tap(edit, { snapAfter: false }); await p.getByText("Form Editor").waitFor(); await p.getByText("1. hero").waitFor(); await p.addStyleTag({ content: LIFT }); const sub = p.getByLabel("Subtext").first(); await p.evaluate((y) => scrollTo(0, y), await pageY(sub, 260)); await settle(500);
beat("edit2"); await snap(); at(0.35); await type(sub, BY_HAND, 0.9); at(1.75); const pub = btn(/^Publish/); await tap(pub, { snapAfter: false }); await p.getByText("Page published.").waitFor(); await settle(500); await snap(); wait(1.0);

await visit(`/dashboard/${SITE}`, "sulvasites.com/dashboard"); await tab("overview").waitFor(); await settle(500); await p.evaluate((y) => scrollTo(0, y), await pageY(tab("overview"), 260)); await settle(300);
beat("svc"); await snap(); at(0.9); await openTab("bookings", p.getByText("What people can book")); const add = btn("Add service"); await scrollTo(await pageY(add, 330), 0.5); at(2.2); await tap(add); const nm = p.getByLabel("Name", { exact: true }); await scrollTo(await pageY(nm, 170), 0.4);
at(3.3); await type(nm, "Bridal makeup", 0.45); at(4.15); await type(p.getByLabel("Price (₦)"), "85000", 0.35); at(5.1); await type(p.getByLabel("Length (minutes)"), "120", 0.3); const sv = btn("Save", true); await scrollTo(await pageY(sv, 440), 0.5); at(6.6); await tap(sv, { snapAfter: false }); await p.getByText(/Bridal makeup/).first().waitFor(); await settle(500); await snap(); wait(0.3);
beat("open"); await snap(); const on = p.getByLabel("Take bookings online"); await scrollTo(await pageY(on, 190), 0.6); at(1.0); await tap(on); at(2.1); await scrollTo(await pageY(p.getByText("Opening hours"), 150), 0.5); const ss = btn("Save settings"); at(3.1); await scrollTo(await pageY(ss, 440), 0.6); at(3.95); await tap(ss, { snapAfter: false }); await p.getByText("Booking settings saved.").waitFor(); await settle(300); await snap();

const day = new Date(Date.now() + 9 * 86400e3); if (day.getUTCDay() === 0) day.setUTCDate(day.getUTCDate() + 1);
await visit("/amara-glam/book", "amara-glam.sulvasites.com/book"); const dt = p.locator(".sb-book input[type=date]");
beat("book"); await snap(); at(0.7); await scrollTo(await pageY(p.locator(".sb-book-options"), 90), 1.0); at(2.4); await tap(dt, { snapAfter: false }); await dt.fill(day.toISOString().slice(0, 10)); const tm = p.locator(".sb-book-time"); await tm.first().waitFor(); await settle(300); await snap(); await scrollTo(await pageY(tm.first(), 230), 0.5); const t10 = tm.filter({ hasText: "10:00" }); at(3.7); await tap(t10); wait(0.4); await scrollTo(await pageY(btn(/Book now/), 480), 0.7);
// the customer's details, typed off camera, then the real booking request
await p.getByLabel("Your name").fill("Tolu Adebayo"); await p.getByLabel("Phone").fill("0803 123 4567"); await p.getByLabel(/^Email/).fill("tolu@example.com"); await btn(/Book now/).click(); await p.getByText("Request received").waitFor();

await visit(`/dashboard/${SITE}/bookings`, "sulvasites.com/dashboard"); const cf = btn("Confirm", true); await cf.waitFor(); await settle(400); await p.evaluate((y) => scrollTo(0, y), await pageY(p.getByText("Upcoming bookings"), 190)); await settle(300);
beat("conf"); await snap(); const row = p.locator("li", { has: cf }); await ring(row, 0.7, 2.8); at(3.2); await tap(cf, { snapAfter: false }); await p.getByText(/Booking confirmed/).waitFor(); await settle(400); await p.evaluate((y) => scrollTo(0, y), await pageY(p.getByText(/Booking confirmed/), 150)); await settle(200); await snap(); wait(1.0);

// The inbox list is wider than a phone screen when a message is long (its grid column has no minimum width): film it fitted.
await p.addStyleTag({ content: '.grid:has(> [aria-label="Messages"]){grid-template-columns:minmax(0,1fr)}' });
beat("inbox"); await snap(); at(0.5); await openTab("inbox", p.getByText("Kemi Ojo")); const kemi = p.getByRole("button", { name: /Kemi Ojo/ }); await scrollTo(await pageY(kemi, 260), 0.6); at(2.7); await tap(kemi); const rep = p.getByText("Reply by email"); await scrollTo(await pageY(rep, 400), 0.8); await ring(rep.locator(".."), 4.5, 6.7); at(6.7);
await p.evaluate((y) => scrollTo(0, y), await pageY(tab("inbox"), 260)); await settle(300);
beat("ins"); await snap(); at(0.2); await openTab("insights", p.locator(".ins-chart")); await scrollTo(await pageY(tab("insights"), 110), 0.5); at(2.4); await scrollTo(await pageY(p.locator(".ins-chart"), 150), 0.9); at(4.2); await scrollTo(await pageY(p.getByText("instagram.com"), 420), 1.0);
await visit(`/dashboard/${SITE}`, "sulvasites.com/dashboard"); await p.getByText("Keep my site live").waitFor(); await settle(500);
beat("bill"); await snap(); const keep = p.getByRole("link", { name: "Keep my site live" }); await scrollTo(await pageY(keep, 330), 0.5); await ring(keep, 1.0, 2.4); at(2.5); await tap(keep, { snapAfter: false }); const pay = btn(/^Pay ₦/).first(); await pay.waitFor(); await settle(500); await snap(); await scrollTo(await pageY(pay, 470), 0.9); await ring(pay, 4.2, 5.6); at(5.6);
await visit(`/dashboard/${SITE}`, "sulvasites.com/dashboard"); await tab("overview").waitFor(); await settle(500);
beat("help"); await snap(); const tour = p.locator('[data-tour="tour-button"]'); await ring(tour, 0.5, 1.6); at(1.7); await tap(tour); await settle(500); await snap(); wait(1.0);
if (db.unknown.size) console.log("not in the stand-in:", [...db.unknown].join(", "));
await r.done(); db.close();
