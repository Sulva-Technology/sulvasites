// Films the real signup, one still per change, for the tutorial scene.
// Run the app first, pointing at a stand-in database address (nothing is ever sent to it):
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 NEXT_PUBLIC_SUPABASE_ANON_KEY=demo \
//   NEXT_PUBLIC_PLATFORM_DOMAIN=sulvasites.com npx next dev -p 3005
//   node promo/tutorial/capture.mjs [http://localhost:3005]
// Sign-up, the build and the dashboard data are answered here with sample data.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HERE, recorder } from "./recorder.mjs";
const APP = process.argv[2] || "http://localhost:3005", r = await recorder("assets");
const { p, ctx, beat, snap, wait, at, settle, center, look, tap, scrollTo, pageY, type, btn } = r;

// ---------- stand-in answers ----------
const SITE = "11111111-1111-4111-8111-111111111111", UID = "22222222-2222-4222-8222-222222222222";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"), exp = Math.floor(Date.now() / 1000) + 86400;
const user = { id: UID, aud: "authenticated", role: "authenticated", email: "amara@example.com", app_metadata: {}, user_metadata: { full_name: "Amara Obi" }, identities: [{ id: UID }], created_at: new Date().toISOString() };
const session = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: UID, exp, role: "authenticated" })}.x`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "r", user };
const site = { id: SITE, slug: "amara-glam", template_key: "t5", status: "published" };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
let releaseBuild; const buildGate = new Promise((r) => (releaseBuild = r));
await ctx.route("http://127.0.0.1:54399/**", (route) => {
  const q = route.request(), u = new URL(q.url()), J = (j, h = {}) => route.fulfill({ status: 200, headers: { ...cors, ...h }, contentType: "application/json", body: JSON.stringify(j) });
  if (q.method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors });
  if (u.pathname.endsWith("/signup")) return J(user);
  if (u.pathname.endsWith("/verify") || u.pathname.endsWith("/token")) return J(session);
  if (u.pathname.endsWith("/user")) return J(user);
  if (u.pathname.endsWith("/rpc/is_admin")) return J(false);
  if (u.pathname.endsWith("/site_members")) return J([{ site_id: SITE, role: "owner", sites: site }]);
  if (u.pathname.endsWith("/business_profiles")) return J([{ site_id: SITE, business_name: "Amara Glam" }]);
  if (u.pathname.endsWith("/pages")) return J(["about", "contact", "home", "services"].map((key) => ({ key, status: "published" })));
  return J([], { "content-range": "*/0" });
});
await ctx.route("**/api/signup/build", async (r) => { await buildGate; await r.fulfill({ json: { siteId: SITE, slug: site.slug, warnings: [], usedAi: true } }); });
// t5 and t6 thumbnails in public/template-previews were saved without their photos: film complete ones.
for (const k of ["t5", "t6"]) await ctx.route((u) => u.pathname === "/_next/image" && u.searchParams.get("url") === `/template-previews/${k}.jpg`, (r) => r.fulfill({ contentType: "image/jpeg", body: readFileSync(join(HERE, `previews/${k}.jpg`)) }));
await ctx.route("**/api/billing/**", (r) => r.fulfill({ json: { subscription: { status: "trialing" }, trialDaysLeft: 7 } }));

// ---------- the walk ----------
await p.goto(APP + "/", { waitUntil: "networkidle" }); await settle(800);
beat("hook"); await snap(); wait(1.2); await scrollTo(620, 2.4); wait(0.2);
await p.evaluate(() => scrollTo(0, 0)); await settle(300);
beat("home"); await snap(); const cta = p.getByRole("link", { name: /7-day free trial/ }).first(); await look(cta); at(2.9); await tap(cta, { act: false, snapAfter: false });
await cta.click(); await p.waitForURL("**/signup"); r.addr = "sulvasites.com/signup"; await p.getByPlaceholder("Business name").waitFor(); await p.waitForLoadState("networkidle"); await settle(600);
await p.evaluate(() => scrollTo(0, 0));
beat("biz1"); await snap(); at(0.5); await scrollTo(150, 0.7); at(1.75);
await type(p.getByPlaceholder("Business name", { exact: true }), "Amara Glam", 0.6); at(2.75);
await type(p.getByPlaceholder(/What do you do/), "Bridal and soft glam makeup", 0.75); at(3.85);
await scrollTo(330, 0.4); await type(p.getByPlaceholder("City", { exact: true }), "Lagos", 0.35); at(4.95);
await type(p.getByPlaceholder("WhatsApp number", { exact: true }), "0803 123 4567", 0.75);
beat("biz2"); await snap(); const sell = p.getByRole("checkbox"); await scrollTo(1e4 && (await pageY(sell, 330)), 0.5); await look(sell); r.cur.ring = { t: 0.9, end: 2.4, ...(await center(p.locator("label", { has: sell }))) };
at(2.95); await tap(btn("Next", true), { act: false, snapAfter: false }); await btn("Next", true).click(); await p.getByText("Pick a look").last().waitFor(); await p.evaluate(() => scrollTo(0, 0)); await settle(900);
beat("look1"); await snap(); at(1.3); await scrollTo(430, 1.3); wait(0.2); await scrollTo(900, 1.0); const all = btn(/See all/); at(4.0); await scrollTo(await pageY(all, 380), 0.5); await look(all); r.cur.ring = { t: r.now(), end: r.now() + 1, ...(await center(all)) };
beat("look2"); await snap(); const pick = p.locator("button[aria-pressed]").filter({ hasText: /Beauty|Salon|Glam|Soiree|beauty/i }).first(); console.log("picking", (await pick.innerText()).replace(/\n/g, " · "));
await scrollTo(await pageY(pick, 130), 0.5); at(0.75); await tap(pick); wait(0.9); await scrollTo(await pageY(btn("Next", true), 440), 0.8); at(3.4); await tap(btn("Next", true), { act: false, snapAfter: false });
await btn("Next", true).click(); await p.getByText("Add your content").waitFor(); await p.evaluate(() => scrollTo(0, 0)); await settle(400);
beat("cont1"); await snap(); at(0.7); await scrollTo(160, 0.7); const drop = p.getByText("Drop your logo here"); await look(drop); at(1.9); await tap(drop, { act: false, snapAfter: false });
await p.setInputFiles("input[type=file]", join(HERE, "logo.png")); await p.getByText("Main").waitFor(); await settle(300); wait(0.3); await snap(); r.cur.ring = { t: r.now() + 0.7, end: r.now() + 2.2, ...(await center(p.getByText("Main").locator(".."))) };
beat("cont2"); await snap(); const cp = btn("Copy prompt"); await scrollTo(await pageY(cp, 330), 0.8); await look(cp); at(1.7); await tap(cp); wait(1.2); r.cur.ais = 2.4;
await p.waitForTimeout(2600);
beat("cont3"); await snap(); const ta = p.locator("#sv-details"); await scrollTo(await pageY(ta, 150), 0.6); at(0.9); await tap(ta); at(1.25);
const answer = JSON.stringify({ sulva: 1, businessName: "Amara Glam", tagline: "Soft glam that feels like you", story: "Amara started with one brush set and her cousin's wedding.", openingHours: "Tue-Sat 9am-6pm", contact: { whatsapp: "0803 123 4567", instagram: "@amaraglam" }, services: [{ name: "Bridal glam" }, { name: "Soft glam" }, { name: "Trial session" }], faqs: [{ question: "Do you travel?", answer: "Yes, across Lagos." }, { question: "How do I book?", answer: "Message us on WhatsApp." }] }, null, 2);
await ta.fill(answer); await settle(); await snap(); wait(0.5); const got = p.getByText("Got it."); await scrollTo(await pageY(got, 300), 0.5); r.cur.ring = { t: r.now() + 0.1, end: r.now() + 1.3, ...(await center(got.locator(".."))) };
at(4.5); await tap(btn("Next", true), { act: false, snapAfter: false }); await btn("Next", true).click(); await p.getByText("Pick a plan").last().waitFor(); await p.evaluate(() => scrollTo(0, 0)); await settle(400);
beat("plan"); await snap(); at(0.4); await scrollTo(150, 0.6); const zero = p.getByText("₦0 today"); r.cur.ring = { t: 1.1, end: 2.6, ...(await center(zero)) }; at(2.5); await scrollTo(1e5 && (await pageY(btn("Next", true), 440)), 0.7); at(3.6); await tap(btn("Next", true), { act: false, snapAfter: false });
await btn("Next", true).click(); await p.getByText("Create your account").waitFor(); await p.evaluate(() => scrollTo(0, 0)); await settle(400);
beat("acct"); await snap(); at(0.2); await scrollTo(150, 0.5); at(0.95); await type(p.getByPlaceholder("Your full name"), "Amara Obi", 0.35); at(1.65); await type(p.getByPlaceholder("Email", { exact: true }), "amara@example.com", 0.4); at(2.45); await type(p.getByPlaceholder(/^Password/), "glamlagos26", 0.35); at(3.2); await tap(btn("Create account"), { act: false, snapAfter: false });
await btn("Create account").click(); await p.getByText("Check your email").waitFor(); await p.evaluate(() => scrollTo(0, 0)); await settle(400);
beat("code"); await snap(); at(0.2); await scrollTo(150, 0.5); at(1.4); await type(p.getByPlaceholder("Enter code"), "482913", 0.6); at(2.9); await tap(btn(/Verify and build/), { act: false, snapAfter: false });
await btn(/Verify and build/).click(); await p.getByText("Setting up your site").waitFor(); await p.evaluate(() => scrollTo(0, 0)); 
beat("build"); for (const [t, msg] of [[0, "Setting up"], [1.4, "Writing your pages"], [3.0, "Choosing photos"], [4.3, "Publishing"]]) { await p.getByText(msg).waitFor({ timeout: 9000 }); at(t); const c = await center(p.locator(".animate-spin")); r.cur.spin = c; await p.addStyleTag({ content: ".animate-spin{visibility:hidden}" }); await snap(); }
releaseBuild(); await p.waitForURL("**/dashboard/**", { timeout: 60000 }); r.addr = "sulvasites.com/dashboard"; await p.getByText("Welcome to your back office").waitFor({ timeout: 60000 }); await settle(900);
beat("dash"); await snap(); at(2.3); const skip = btn(/skip/i).first(); await tap(skip); await settle(500);
beat("link"); await snap(); const link = p.getByRole("link", { name: /amara-glam/ }); console.log("link:", await link.innerText()); await scrollTo(await pageY(link, 330), 0.8); await look(link); r.cur.ring = { t: 1.0, end: 3.2, ...(await center(link)) }; at(3.3);
await tap(link, { act: false, snapAfter: false });
r.addr = "amara-glam.sulvasites.com"; await p.goto(APP + "/dev/templates/t5", { waitUntil: "load" }); await settle(800);
const total = await p.evaluate(() => document.documentElement.scrollHeight); for (let y = 0; y < Math.min(total, 5000); y += 500) { await p.evaluate((v) => scrollTo(0, v), y); await settle(120); } await p.evaluate(() => scrollTo(0, 0)); await settle(900);
beat("site"); await snap(); at(1.5); await scrollTo(1700, 2.6); wait(0.3);
await r.done();
