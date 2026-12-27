// What an error alert says, and which errors count as the same one. Pure: no imports (Node test runner).

export type Problem = {
  /** What was happening, in plain words: "Building a new customer's site". */
  what: string;
  error?: unknown;
  /** Address the visitor was on. Query strings are dropped: they can hold payment references and codes. */
  host?: string | null;
  path?: string | null;
  /** Route file, e.g. "/[slug]/shop". Same route + same message = same problem, whichever site it hit. */
  route?: string | null;
};

const MAX_MESSAGE = 500;

/** Error text with anything that could identify a customer or unlock something taken out. */
export function redact(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]")
    .replace(/\b(?:sk|pk|re|whsec|sb|ghp|xox[a-z])_[\w-]{8,}/gi, "[key]")
    .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]+)?/g, "[token]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [token]")
    .replace(/\+?\d[\d ()-]{8,}\d/g, "[number]")
    .slice(0, MAX_MESSAGE);
}

export function messageOf(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    // Supabase errors are plain objects.
    const { code, message } = error as { code?: unknown; message?: unknown };
    return [code, message].filter((v) => typeof v === "string" && v).join(": ");
  }
  return "";
}

/** The same fault on fifty sites is one alert: ids and numbers do not make it a new one. */
export function fingerprint(p: Problem): string {
  return [p.what, p.route ?? "", messageOf(p.error).slice(0, 300)].join("|").replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "#").replace(/\d+/g, "#");
}

export function buildAlert(p: Problem, now: Date): { subject: string; text: string; html: string } {
  const path = (p.path ?? "").split(/[?#]/)[0]!;
  const rows = [
    ["What", p.what],
    ["Where", `${p.host ?? ""}${path}`],
    ["Error", redact(messageOf(p.error))],
    ["Page type", p.route ?? ""],
    ["When", `${now.toISOString().replace("T", " ").slice(0, 16)} UTC`],
  ].filter(([, v]) => v);
  const text = [
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    "This problem is only emailed once an hour, however many people it affects. The full details are in the Vercel logs.",
  ].join("\n");
  const safe = text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return {
    subject: `Sulva Sites problem: ${p.what}`.replace(/\s+/g, " ").slice(0, 150),
    text,
    html: `<pre style="font:14px/1.5 system-ui,sans-serif;white-space:pre-wrap">${safe}</pre>`,
  };
}

/** Alerts are for the live site: previews and local work stay quiet. */
export function alertsOn(env: Record<string, string | undefined>): boolean {
  return env.VERCEL_ENV ? env.VERCEL_ENV === "production" : env.NODE_ENV === "production";
}

/** Who gets them: ERROR_ALERT_EMAIL, else the address sales notices already go to. */
export function alertRecipient(env: Record<string, string | undefined>): string | null {
  return env.ERROR_ALERT_EMAIL?.trim() || env.SALES_NOTIFY_EMAIL?.trim() || null;
}
