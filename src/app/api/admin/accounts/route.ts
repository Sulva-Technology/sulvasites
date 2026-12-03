import { NextResponse } from "next/server";

import { deleteAccount, previewAccountDeletion, signDeletionPreview } from "@/lib/admin/deleteAccount.server";
import { supabaseService } from "@/lib/supabase/admin.server";
import { rateLimit, requireAdmin } from "@/lib/supabase/requireAdmin.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Super admins only. { action: "preview", email } shows what deleting the account does;
 * { action: "delete", email, confirm } does it, where confirm must repeat the email exactly.
 */
export async function POST(req: Request) {
  const auth = await requireAdmin(req, { superOnly: true });
  if (!auth.ok) return auth.response;
  const limited = rateLimit(`delete-account:${auth.userId}`, { limit: 30, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;

  const b = (await req.json().catch(() => null)) as { action?: unknown; email?: unknown; confirm?: unknown; token?: unknown } | null;
  const email = typeof b?.email === "string" ? b.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email)) return json({ error: "Enter a valid email address." }, 400);
  const db = supabaseService();

  try {
    if (b?.action === "preview") {
      const preview = await previewAccountDeletion(db, email, auth.userId);
      return preview ? json({ ...preview, token: signDeletionPreview(preview, auth.userId) }) : json({ error: "No account with that email." }, 404);
    }
    if (b?.action === "delete") {
      const confirm = typeof b.confirm === "string" ? b.confirm.trim().toLowerCase() : "";
      if (confirm !== email) return json({ error: "Type the email exactly to confirm." }, 400);
      const result = await deleteAccount(db, email, auth.userId, typeof b.token === "string" ? b.token : "");
      return result.ok ? json(result) : json({ error: result.error }, result.status);
    }
  } catch (e) {
    console.error("[admin] account deletion failed", e instanceof Error ? e.message : e);
    return json({ error: "Something went wrong. Run the preview again to see what changed." }, 500);
  }
  return json({ error: "Unknown action." }, 400);
}
