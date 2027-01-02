// Stands in for src/lib/supabase/browser.ts in browser tests: the few calls the live editor makes, over plain arrays.
type Row = Record<string, unknown>;
type Store = Record<string, Row[]>;

const store = (): Store => (window as unknown as { __db: Store }).__db;
let revision = 0;

function query(table: string) {
  const tests: Array<(r: Row) => boolean> = [];
  let action: { patch?: Row; insert?: Row; del?: boolean } = {};
  const rows = () => (store()[table] ?? []).filter((r) => tests.every((t) => t(r)));
  const run = () => {
    if (action.insert) (store()[table] ??= []).push(action.insert);
    const hit = rows();
    if (action.patch) for (const r of hit) Object.assign(r, action.patch, "updated_at" in r ? { updated_at: `r${++revision}` } : {});
    if (action.patch && "published_at" in action.patch) store()[`${table}_drafts`] = (store()[`${table}_drafts`] ?? []).filter((d) => !hit.some((r) => r.id === d.page_id));
    if (action.del) store()[table] = (store()[table] ?? []).filter((r) => !hit.includes(r));
    const drafts = store()[`${table}_drafts`];
    return structuredClone(hit.map((r) => (drafts ? { ...r, draft: drafts.find((d) => d.page_id === r.id) ?? null } : r)));
  };
  const one = async () => ({ data: run()[0] ?? null, error: null });
  const q = {
    select: () => q, order: () => q, limit: () => q, lte: () => q,
    eq: (k: string, v: unknown) => (tests.push((r) => { const [col, field] = k.split("->>") as [string, string?]; return (field ? (r[col] as Row | undefined)?.[field] : r[col]) === v; }), q),
    in: (k: string, v: unknown[]) => (tests.push((r) => v.includes(r[k])), q),
    update: (patch: Row) => ((action = { patch }), q),
    insert: (insert: Row) => ((action = { insert }), q),
    delete: () => ((action = { del: true }), q),
    single: one, maybeSingle: one,
    then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: run(), error: null }).then(ok),
  };
  return q;
}

const client = {
  from: query,
  rpc: async (name: string, a: { p_page_id: string; p_extra: boolean; p_revision: string; p_data: unknown }) => {
    if (name === "event_tickets_taken") return { data: [], error: null };
    if (name !== "save_page_draft") return { data: null, error: { message: `No ${name} here` } };
    const table = a.p_extra ? "extra_pages" : "pages";
    const row = store()[table]!.find((r) => r.id === a.p_page_id);
    if (!row || row.updated_at !== a.p_revision) return { data: null, error: { message: "This page changed." } };
    const drafts = (store()[`${table}_drafts`] = store()[`${table}_drafts`]!.filter((d) => d.page_id !== a.p_page_id));
    drafts.push({ page_id: a.p_page_id, data: structuredClone(a.p_data) });
    row.updated_at = `r${++revision}`;
    return { data: row.updated_at, error: null };
  },
  storage: {
    from: () => ({
      upload: async () => ({ error: null }),
      getPublicUrl: (path: string) => ({ data: { publicUrl: `https://files.example/${path}` } }),
    }),
  },
  auth: { getSession: async () => ({ data: { session: null } }) },
};

export const supabaseBrowser = () => client;
export const getAuthenticatedClient = async () => client;
