// Read tools of the "Ask AI" assistant: data the model may look at before answering. They run at once
// (no approval needed) and never change anything. A tool-calling model calls them inside the agent
// loop; for free-tier models without tool calling, `preload` says when the result goes straight into
// the prompt instead. Results are always handed to the model as delimited data, never as instructions.
// Pure: data comes through ReadEnv, which the API route (or a test) supplies. Relative imports only.
import type { Overview } from "../../insights/overview.ts";
import { MAX_EDITABLE_BODY, findPage, isRecord, renderPage, renderTraffic, type PostContent, type SiteSnapshot } from "../siteAssistant.ts";
import {
  BOOKING_PERIODS, ORDER_PERIODS, renderBookings, renderInbox, renderOrders,
  type BookingPeriod, type BookingRow, type MessageRow, type OrderPeriod, type OrderRow, type Records,
} from "./records.ts";
import type { JsonSchema, ToolSpec } from "./types.ts";

/** Where read tools get their data. Each loader returns null when that data is unavailable. */
export type ReadEnv = {
  snapshot: SiteSnapshot;
  /** Visitor, inbox and sales summary for the last `days` days; "not-in-plan" when the site's plan has no insights. */
  traffic: (days: number) => Promise<Overview | "not-in-plan" | null>;
  /** What customers sent in. Left out where there is nothing to read from (tests). */
  orders?: (period: OrderPeriod) => Promise<Records<OrderRow> | null>;
  bookings?: (period: BookingPeriod) => Promise<Records<BookingRow> | null>;
  inbox?: () => Promise<(Records<MessageRow> & { unread: number }) | null>;
  /** One blog post in full, by its address. */
  post?: (slug: string) => Promise<PostContent | null>;
};

export type ReadTool = {
  name: string;
  description: string;
  parameters: JsonSchema;
  /** Heading for the preloaded block in a JSON-in-text prompt. */
  label: string;
  /** JSON-in-text path: "always" preloads it, a RegExp preloads it when the owner's latest message matches, "never" skips it. */
  preload: "always" | "never" | RegExp;
  run: (args: Record<string, unknown>, env: ReadEnv) => Promise<string>;
  /** Arguments for the preloaded call, worked out from the owner's latest message. */
  preloadArgs?: (message: string, env: ReadEnv) => Record<string, unknown>;
};

const TRAFFIC_DAYS = [7, 30, 90];

const getPage: ReadTool = {
  name: "get_page",
  description: "Read one page in full: every section with its text, images and links, plus its Google title and description.",
  parameters: { type: "object", properties: { page: { type: "string", description: "Page key, as shown in PAGE \"key\"." } }, required: ["page"], additionalProperties: false },
  label: "Page",
  preload: "never",
  async run(args, env) {
    const page = findPage(env.snapshot, args.page);
    if (!page) return `No page with the key ${JSON.stringify(String(args.page ?? "").slice(0, 40))}. Pages: ${env.snapshot.pages.map((p) => p.key).join(", ")}.`;
    return renderPage(page, env.snapshot.templateKey, true);
  },
};

const getTraffic: ReadTool = {
  name: "get_traffic",
  description: "Visitors, most visited pages, where visitors came from, devices, new enquiries and bookings, paid orders, revenue and best sellers.",
  parameters: { type: "object", properties: { days: { type: "integer", enum: TRAFFIC_DAYS, description: "How many days back: 7, 30 or 90." } }, additionalProperties: false },
  label: "Site traffic",
  preload: "always",
  async run(args, env) {
    const days = TRAFFIC_DAYS.includes(Number(args.days)) ? Number(args.days) : 30;
    return renderTraffic(await env.traffic(days));
  },
};

const getOrders: ReadTool = {
  name: "get_orders",
  description: "Shop orders in a period: who ordered, what, how much, whether it is paid and what still needs doing.",
  parameters: { type: "object", properties: { period: { type: "string", enum: ORDER_PERIODS, description: "Nigerian days. today by default." } }, additionalProperties: false },
  label: "Orders",
  preload: /\border(s|ed|ing)?\b|\b(sold|sales?|bought|buy(ers?|ing)|paid|customers?)\b/i,
  preloadArgs: (m) => ({ period: /yesterday/i.test(m) ? "yesterday" : /\btoday|\bso far\b/i.test(m) ? "today" : /month|30 days/i.test(m) ? "30days" : "7days" }),
  async run(args, env) {
    const period = ORDER_PERIODS.find((p) => p === args.period) ?? "today";
    return renderOrders((await env.orders?.(period)) ?? null, period, Date.now());
  },
};

const getBookings: ReadTool = {
  name: "get_bookings",
  description: "Online bookings and reservations: who booked, what, for when, and whether it is confirmed and paid. \"new\" lists the ones made in the last 7 days; the other periods go by the date the booking is for.",
  parameters: { type: "object", properties: { period: { type: "string", enum: BOOKING_PERIODS, description: "new by default." } }, additionalProperties: false },
  label: "Bookings",
  preload: /\bbook(ed|ings?)?\b|\bappointments?\b|\breserv|\bcheck(ing)?[- ]?(in|out)\b/i,
  preloadArgs: (m) => ({ period: /tomorrow/i.test(m) ? "tomorrow" : /\bnew\b|\blatest\b|who booked/i.test(m) ? "new" : /\btoday\b/i.test(m) ? "today" : "upcoming" }),
  async run(args, env) {
    const period = BOOKING_PERIODS.find((p) => p === args.period) ?? "new";
    return renderBookings((await env.bookings?.(period)) ?? null, period, Date.now());
  },
};

const getInbox: ReadTool = {
  name: "get_inbox",
  description: "The newest messages and enquiries customers sent through the website, and which are not read yet.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  label: "Messages from the website",
  preload: /\bmessaged?\b|\bmessages\b|\b[ei]nquir|\binbox\b|\bcontacted\b|\bwrote (to )?(me|us)\b|\bquotes?\b/i,
  async run(_args, env) {
    return renderInbox((await env.inbox?.()) ?? null, Date.now());
  },
};

const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\d]{4,}/gu) ?? []);

const getBlogPost: ReadTool = {
  name: "get_blog_post",
  description: "Read one blog post in full, before you edit it.",
  parameters: { type: "object", properties: { post: { type: "string", description: "The post's address as listed in BLOG, without /blog/." } }, required: ["post"], additionalProperties: false },
  label: "The blog post they may mean",
  preload: /\b(blog|post|article)\b/i,
  /** The post whose title shares the most words with the message, else the newest. */
  preloadArgs(message, env) {
    const said = words(message);
    const score = (title: string) => [...words(title)].filter((w) => said.has(w)).length;
    const posts = env.snapshot.blog?.posts ?? [];
    return { post: [...posts].sort((a, b) => score(b.title) - score(a.title))[0]?.slug ?? "" };
  },
  async run(args, env) {
    const slug = typeof args.post === "string" ? args.post.replace(/^.*\/blog\//, "").trim() : "";
    const post = env.snapshot.blog?.posts.find((p) => p.slug === slug);
    if (!post) return "There is no blog post at that address. Use one listed in BLOG.";
    // Kept with the snapshot, so an edit can be checked against what the post says now.
    post.content ??= (await env.post?.(slug)) ?? undefined;
    if (!post.content) return "This post could not be loaded right now.";
    const { body, ...rest } = post.content;
    const long = body.length > MAX_EDITABLE_BODY ? "\n(The article is longer than this. Its text cannot be edited here; the owner edits it in Dashboard, Blog. Everything else can.)" : "";
    return `POST "${slug}" (${post.status === "published" ? "live" : "draft"}): ${JSON.stringify(rest)}\nbody: ${body.slice(0, MAX_EDITABLE_BODY)}${long}`;
  },
};

/** Every read tool, by name. */
export const READ_TOOLS: Record<string, ReadTool> = {
  get_page: getPage, get_traffic: getTraffic, get_orders: getOrders, get_bookings: getBookings, get_inbox: getInbox, get_blog_post: getBlogPost,
};

export function isReadTool(name: unknown): name is string {
  return typeof name === "string" && Object.hasOwn(READ_TOOLS, name);
}

export function readToolSpecs(): ToolSpec[] {
  return Object.values(READ_TOOLS).map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
}

/** Runs a read tool; failures come back as a short note the model can pass on, never as an exception. */
export async function runReadTool(name: string, args: unknown, env: ReadEnv): Promise<string> {
  const tool = READ_TOOLS[name];
  if (!tool) return `There is no tool called "${name.slice(0, 40)}".`;
  try {
    return await tool.run(isRecord(args) ? args : {}, env);
  } catch (e) {
    console.error(`assistant read tool ${name} failed:`, e instanceof Error ? e.message : e);
    return "This information could not be loaded right now.";
  }
}

/** The preloaded blocks for a JSON-in-text prompt, in registry order. */
export async function preloadReads(env: ReadEnv, lastMessage: string): Promise<Array<{ name: string; label: string; text: string }>> {
  const due = Object.values(READ_TOOLS).filter((t) => t.preload === "always" || (t.preload instanceof RegExp && t.preload.test(lastMessage)));
  return Promise.all(due.map(async (t) => ({ name: t.name, label: t.label, text: await runReadTool(t.name, t.preloadArgs?.(lastMessage, env) ?? {}, env) })));
}
