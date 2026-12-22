// A small stand-in for the database, so the real app can run the admin walk end to end:
// what is edited in the dashboard is what the public pages then show. Sample data only.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

export const SITE = "11111111-1111-4111-8111-111111111111", UID = "22222222-2222-4222-8222-222222222222";
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const DEFAULTS = {
  bookings: () => ({ needs_refund: false, note: "", email: null, status: "pending", payment_status: "none" }),
  inbox_messages: () => ({ status: "new", is_spam: false, extra: {}, email: null, phone: null, source_page: "/" }),
};

export async function startDb({ sample, port = 54399 }) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"), exp = Math.floor(Date.now() / 1000) + 86400;
  const user = { id: UID, aud: "authenticated", role: "authenticated", email: "amara@example.com", app_metadata: {}, user_metadata: { full_name: "Amara Obi" }, identities: [{ id: UID }], created_at: ago(900) };
  const session = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: UID, exp, role: "authenticated" })}.x`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "r", user };
  const site = { id: SITE, slug: "amara-glam", template_key: "t5", status: "published", updated_at: ago(30) };
  const page = (key) => ({ id: randomUUID(), site_id: SITE, key, status: "published", data: sample.pages[key], updated_at: ago(30), published_at: ago(30), draft: null });
  const T = {
    sites: [site],
    site_members: [{ site_id: SITE, user_id: UID, role: "owner", sites: site, created_at: ago(30) }],
    business_profiles: [{ ...sample.profile, site_id: SITE, logo_asset_id: null }],
    pages: ["home", "about", "contact"].map(page),
    site_subscriptions: [{ site_id: SITE, status: "trialing", tier: "business", interval: "monthly", trial_ends_at: new Date(Date.now() + 5 * 86400e3).toISOString(), owner_id: UID }],
    inbox_messages: [
      { name: "Kemi Ojo", phone: "0801 234 5678", email: "kemi@example.com", message: "Hi! Do you travel to Ikorodu for traditional weddings? It's for 14 February.", h: 1 },
      { name: "Zainab Bello", email: "zainab@example.com", message: "Please, how much is the makeup lesson?", h: 5, status: "read" },
      { name: "Ngozi Eze", email: "ngozi@example.com", message: "Thank you, the photos came out so beautiful!", h: 28, status: "replied" },
    ].map(({ h, ...m }) => ({ ...DEFAULTS.inbox_messages(), kind: "enquiry", ...m, id: randomUUID(), site_id: SITE, created_at: ago(h) })),
  };
  const days = [...Array(30)].map((_, i) => { const views = Math.round(18 + i * 1.5 + 9 * Math.sin(i * 0.9) + (i % 7 === 5 ? 16 : 0)); return { day: new Date(Date.now() - (29 - i) * 86400e3).toISOString().slice(0, 10), views, visitors: Math.round(views * 0.58) }; });
  const sum = (k) => days.reduce((n, d) => n + d[k], 0);
  const RPC = {
    is_admin: () => false,
    site_inbox_page: (a) => T.inbox_messages.filter((m) => a.p_status !== "open" || m.status !== "archived"),
    insights_overview: () => ({ days: 30, daily: days, totals: { views: sum("views"), visitors: sum("visitors"), prev_views: Math.round(sum("views") * 0.76), prev_visitors: Math.round(sum("visitors") * 0.8) },
      top_pages: [["/", 0.46], ["/book", 0.27], ["/contact", 0.16], ["/about", 0.11]].map(([path, k]) => ({ path, views: Math.round(sum("views") * k), visitors: Math.round(sum("visitors") * k) })),
      top_referrers: [{ host: "instagram.com", views: 402 }, { host: "wa.me", views: 288 }, { host: "google.com", views: 121 }], devices: [{ device: "mobile", views: Math.round(sum("views") * 0.88) }, { device: "desktop", views: Math.round(sum("views") * 0.12) }],
      shop: {}, inbox: { enquiries: 9, bookings: 6, unread: 1 } }),
    booking_peak: () => 0,
    consume_route_limit: () => 0,
    create_booking: ({ p }) => { const r = T.booking_resources.find((x) => x.id === p.resource_id); (T.bookings ??= []).push({ ...DEFAULTS.bookings(), ...p, id: randomUUID(), kind: r.kind, resource_name: r.name, created_at: ago(0) }); return null; },
  };
  const unknown = new Set();
  const OPS = { eq: (a, v) => String(a) === v, neq: (a, v) => String(a) !== v, is: (a, v) => String(a) === v, in: (a, v) => v.slice(1, -1).split(",").map((x) => x.replace(/"/g, "")).includes(String(a)),
    gte: (a, v) => a >= v, gt: (a, v) => a > v, lte: (a, v) => a <= v, lt: (a, v) => a < v };
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, "http://db"), name = u.pathname.split("/").pop();
    let raw = ""; for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : null;
    const send = (j, h = {}, status = 200) => { res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*", ...h }); res.end(req.method === "HEAD" || j === undefined ? undefined : JSON.stringify(j)); };
    if (req.method === "OPTIONS") return send({});
    if (u.pathname.startsWith("/auth/")) return send(name === "user" ? user : session);
    if (u.pathname.includes("/rpc/")) { if (RPC[name]) return send(RPC[name](body ?? {})); unknown.add(`rpc ${name}`); return send({ code: "PGRST202", message: name }, {}, 404); }
    if (!T[name]) { if (!DEFAULTS[name] && !name.startsWith("booking_")) unknown.add(name); T[name] = []; }
    const hit = T[name].filter((row) => [...u.searchParams].every(([k, v]) => { const m = /^(\w+)\.(.*)$/s.exec(v); return ["select", "order", "limit", "offset", "on_conflict", "columns", "or"].includes(k) || !m || !OPS[m[1]] || OPS[m[1]](row[k], m[2]); }));
    let out = hit;
    if (req.method === "POST") out = [body].flat().map((row) => {
      const old = /merge-duplicates/.test(req.headers.prefer || "") && T[name].find((x) => x.site_id === row.site_id);
      if (old) return Object.assign(old, row);
      const made = { ...(DEFAULTS[name]?.() ?? {}), id: randomUUID(), created_at: ago(0), ...row }; T[name].push(made); return made;
    });
    if (req.method === "PATCH") for (const row of hit) Object.assign(row, body, row.updated_at ? { updated_at: ago(0) } : {});
    if (req.method === "DELETE") T[name] = T[name].filter((r) => !hit.includes(r));
    const one = /vnd\.pgrst\.object/.test(req.headers.accept || "");
    if (one && !out.length) return send({ code: "PGRST116", message: "no rows", details: "The result contains 0 rows" }, {}, 406);
    send(one ? out[0] : out, { "content-range": `${out.length ? `0-${out.length - 1}` : "*"}/${out.length}` });
  });
  await new Promise((r, no) => srv.once("error", no).listen(port, "127.0.0.1", r));
  return { T, unknown, close: () => srv.close() };
}
