# WhatsApp bot, Phase 1: alerts and linking (design)

Date: 2026-10-13 · Status: approved in chat, awaiting spec review

Source plan: `Sulva-Sites-WhatsApp-Bot-Plan.md` (10-week plan). This spec covers **Phase 1 only**
(weeks 1 to 3). Edit by chat (Phase 2) and onboarding by chat (Phase 3) get their own specs.

## Goal

A site member links their WhatsApp number once, then gets every new enquiry and booking for their
sites on WhatsApp, with a **Reply** button (opens a chat with the visitor) and a **Mark done** button
(marks the inbox message replied). Phase gate: 10 pilot owners linked, alerts delivering above 95%,
zero wrong-account messages.

## Constraints that shape the design

- **No Meta access yet.** No Meta app, no Cloud API test number. Everything must build and be tested
  against a mocked Graph API; real sends switch on when env vars arrive.
- Business-initiated messages (alerts) need approved **utility templates** and are paid per message.
  Messages inside the 24h window after the user writes to us are free-form and free.
- Enquiries and bookings have one insert path: `POST /api/sites/[siteId]/inbox`
  (`src/app/api/sites/[siteId]/inbox/route.ts`), which already sends a best-effort Resend email.
- Access is `site_members (site_id, user_id, role owner|staff)` plus `is_site_member` / `is_admin` RLS
  helpers (migrations 005, 007).
- Plans and tiers: `src/lib/billing/planFeatures.ts` (`starter | business | commerce`).
- The dashboard is per-site (`/dashboard/[siteId]/...`); there is no account-level settings page.
- No middleware; API routes are reached directly. Daily crons live in `vercel.json`.

## Decisions

| Topic | Decision |
|---|---|
| Who links | Each user links their own number. Owner always gets alerts; staff only when the owner turns on **staff WhatsApp alerts** for that site. |
| Phone to user | One phone is one user; one user has one phone. A user's sites come from `site_members`. |
| Linking | **Owner texts us the code.** Dashboard shows a code and a `wa.me` deep link; the inbound message proves the number. No OTP template. |
| Buttons | **Reply** = URL button to `wa.me/<visitor phone>` (dashboard inbox when the visitor gave only an email). **Mark done** = quick reply, sets `inbox_messages.status = 'replied'`. |
| Alert caps (per site, per calendar month) | Starter 50, Business 300, Commerce 1000. Sites with no plan limits (`featuresForSite` returns null: admin/manual) are uncapped. |
| Free text in Phase 1 | Not acted on. Canned reply: editing by chat is coming soon. |
| Chat onboarding | Out of scope (Phase 3). Unknown numbers get a "sign up or link your account" reply. |

## Architecture

### Modules (pure where possible, relative imports, tested with `node --test`)

- `src/lib/whatsapp/phone.ts`: E.164 normalisation, Nigeria first (`08031234567` and `+234 803 123 4567`
  both become `2348031234567`). Rejects anything that isn't 8 to 15 digits after normalisation.
- `src/lib/whatsapp/signature.ts`: verifies `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with
  `WA_APP_SECRET`), constant-time compare.
- `src/lib/whatsapp/webhookPayload.ts`: parses Meta's webhook JSON into typed events:
  `{ type: "text", from, wamid, text, timestamp }`,
  `{ type: "button", from, wamid, payload, timestamp }` (quick reply and interactive button reply),
  `{ type: "status", wamid, status: sent|delivered|read|failed, errorCode? }`.
  Unknown message types become `{ type: "unsupported", from, wamid }`.
- `src/lib/whatsapp/inbound.ts`: decides what to do with one event. Pure: takes the event plus a small
  `deps` interface (db reads/writes, sender) and returns nothing; fully testable with fakes.
  - `LINK <6 digits>` (case-insensitive, whitespace tolerant) → linking.
  - `STOP` → `opted_out = true`, confirm. `START` → `opted_out = false`, confirm.
  - Button payload `done:<pending action id>` → mark done.
  - Any other text from a linked number → "Editing your site by chat is coming soon. For now, use your
    dashboard: <url>".
  - Any text from an unknown number → "This is Sulva Sites. Create your website at <origin>/signup, or
    link your account from your dashboard." (Phase 3 replaces this branch.)
  - Every inbound message updates `wa_conversations.last_inbound_at`.
- `src/lib/whatsapp/alerts.ts`: `alertSiteMembers(deps, siteId, message)`: recipients, cap, template,
  pending action, send, log. Pure core (`selectRecipients`, `alertCapFor`, `buildAlertTemplate`) plus a
  thin wrapper.
- `src/lib/whatsapp/cloudApi.ts`: Graph API client: `sendTemplate(to, name, lang, components)`,
  `sendText(to, body)`. Returns `{ ok: true, wamid } | { ok: false, code, message }`; never throws;
  8 s timeout. When `WA_MOCK=1` or credentials are missing, it logs the payload and returns a fake
  `wamid` (`mock.<uuid>`).
- `src/lib/whatsapp/config.server.ts`: reads env, reports `mode: "live" | "mock"`.
- `src/lib/whatsapp/linkCodes.ts`: create a code (6 random digits), hash with
  `sha256(WA_LINK_PEPPER + code)`, verify.

### Routes

- `GET /api/whatsapp/webhook`: Meta verify handshake. Echoes `hub.challenge` when
  `hub.verify_token === WA_VERIFY_TOKEN`, else 403.
- `POST /api/whatsapp/webhook`: reads the raw body, checks the signature, parses, then for each event:
  dedupes on `wamid`, logs it, routes it. Returns 200 once the signature passes, even if processing fails
  (Meta retries non-2xx, which would duplicate work). A bad signature returns 401. In production
  (`live` mode) a missing `WA_APP_SECRET` returns 503; in `mock` mode the signature check is skipped.
- `GET /api/sites/[siteId]/whatsapp`: for the signed-in member, returns their link status (linked phone
  masked as `+234 803 *** 4567`, opted out or not), the site's `staff_alerts`, this month's alert count
  and cap, and `mode`.
- `POST /api/sites/[siteId]/whatsapp/link`: the member creates a link code. Returns `{ code, deepLink,
  expiresAt }`. Rate limit: 5 codes per user per hour.
- `DELETE /api/sites/[siteId]/whatsapp/link`: the member unlinks their own number.
- `PATCH /api/sites/[siteId]/whatsapp`: owner (or admin) sets `staff_alerts`.

### Dashboard

- New tab **WhatsApp** at `/dashboard/[siteId]/whatsapp` in `SiteShell`.
- Not linked: explains alerts, **Link WhatsApp** button → shows the code, an **Open WhatsApp** (`wa.me`)
  button, the typed fallback "send LINK 123456 to +234..." (no QR: no QR library in the app), and a
  15-minute countdown. Polls `GET` every 3 s until linked, then shows success.
- Linked: masked number, list of sites they get alerts for, **Unlink** button, note that texting STOP
  pauses alerts.
- Owner only: **Staff WhatsApp alerts** toggle, and "Alerts this month: 12 of 50".
- When `mode` is `mock`, an admin-only banner says WhatsApp is in test mode.

### Hook into the inbox

In `src/app/api/sites/[siteId]/inbox/route.ts`, after the email block and only when `!isSpam`, call
`alertSiteMembers` inside its own try/catch. It must never fail the request or block the email.

## Data model: migration `021_whatsapp.sql`

All tables: RLS on, `revoke all from anon, authenticated`, `grant all to service_role`. Writes go
through server routes with the service role. Idempotent like earlier migrations.

```sql
wa_contacts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone_e164 text not null unique check (phone_e164 ~ '^[0-9]{8,15}$'),
  opted_out boolean not null default false,
  linked_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
)
-- select policy: user_id = auth.uid()

wa_link_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz null,
  created_at timestamptz not null default now()
)
-- no client access

wa_conversations (
  phone_e164 text primary key,
  site_id uuid null references public.sites(id) on delete set null,  -- current site context (Phase 2)
  state jsonb not null default '{}'::jsonb check (pg_column_size(state) <= 8192),
  failed_link_attempts smallint not null default 0,
  failed_link_window_start timestamptz null,
  last_inbound_at timestamptz null,
  updated_at timestamptz not null default now()
)
-- no client access

wa_pending_actions (
  id uuid primary key default gen_random_uuid(),
  phone_e164 text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  kind text not null check (kind in ('inbox_done')),       -- Phase 2 adds 'approve_edit'
  payload jsonb not null default '{}'::jsonb,              -- { inbox_message_id }
  status text not null default 'pending' check (status in ('pending','done','expired','cancelled')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz null
)
-- no client access

wa_messages (
  id uuid primary key default gen_random_uuid(),
  direction text not null check (direction in ('in','out')),
  phone_e164 text not null,
  user_id uuid null references auth.users(id) on delete set null,
  site_id uuid null references public.sites(id) on delete set null,
  kind text not null,               -- 'alert','link','reply','status_only','inbound_text','inbound_button',...
  template text null,
  wamid text null,
  status text null,                 -- queued|sent|delivered|read|failed|mock
  error_code text null,
  body text null check (body is null or char_length(body) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
)
-- unique index on wamid where direction = 'in' (dedupe Meta retries)
-- index on wamid where direction = 'out' (status callbacks)
-- index on (site_id, kind, created_at) (monthly cap count)
-- no client access

site_whatsapp_settings (
  site_id uuid primary key references public.sites(id) on delete cascade,
  staff_alerts boolean not null default false,
  updated_at timestamptz not null default now()
)
-- select policy: is_site_member(site_id)
```

## Flows

### Linking

1. Member opens the WhatsApp tab and taps **Link WhatsApp**. `POST .../whatsapp/link` deletes that user's
   unused codes, creates one (15-minute expiry), returns the code and
   `https://wa.me/<WA_PUBLIC_NUMBER>?text=LINK%20<code>`.
2. The member sends the prefilled message from the phone they want to link.
3. The webhook gets `LINK <code>` from phone P. If P has 5 failed attempts in the last hour, it replies
   "Too many tries. Get a new code from your dashboard and try again in an hour." Otherwise it hashes the
   code and looks for an unused, unexpired row.
4. No match: increment failed attempts, reply "That code isn't valid or has expired. Get a new one from
   your dashboard." The reply never says whether an account exists.
5. Match: mark the code used. In one transaction: delete any `wa_contacts` row for P belonging to another
   user, then upsert `(user_id, P, opted_out = false)` (this replaces the user's old number if any). Reset
   failed attempts. Reply "✅ Linked. You'll get WhatsApp alerts for: <site names>." Staff whose sites
   have `staff_alerts` off see "Your site owner hasn't turned on staff alerts yet."
6. The dashboard's poll sees the link and shows success.

### Alert

1. The inbox route inserts the message, sends the email, then calls `alertSiteMembers`.
2. **Recipients:** `site_members` for the site joined to `wa_contacts` where `opted_out = false`; keep
   owners, and keep staff only if `site_whatsapp_settings.staff_alerts`. Membership is read live, so a
   removed member stops getting alerts at once.
3. **Cap:** count `wa_messages` where `site_id`, `kind = 'alert'`, `direction = 'out'`, created this
   calendar month (Africa/Lagos). Cap from the site's subscription tier (`alertCapFor(sub)`: 50 / 300 /
   1000 / null). If sending to all recipients would pass the cap, send none and, once per site per month,
   send a free-form "You've used this month's WhatsApp alerts. New messages still arrive by email and in
   your dashboard." to each recipient inside their 24h window (skipped otherwise).
4. **Per recipient:** create a `wa_pending_actions` row (`inbox_done`, payload `{ inbox_message_id }`,
   7-day expiry), then send the template:
   - `sulva_new_enquiry` or `sulva_new_booking`, language `en`, utility category.
   - Body variables: `{{1}}` site name, `{{2}}` visitor name, `{{3}}` message snippet (first 200 chars,
     newlines collapsed, empty becomes "(no message)"), `{{4}}` contact (phone, else email).
   - Button 0 (URL, dynamic suffix): the visitor's phone as digits for `https://wa.me/{{1}}`, or when
     there is no phone, a URL button template variant `..._email` pointing at the dashboard inbox.
   - Button 1 (quick reply): payload `done:<pending action id>`.
5. Log each send in `wa_messages` (`kind = 'alert'`, template, wamid, status `sent` / `failed` / `mock`).

### Mark done

1. The webhook gets a button payload `done:<id>` from phone P.
2. Load the pending action. Reject unless it exists, `phone_e164 = P`, status is `pending`, and it hasn't
   expired. Expired: reply "This alert has expired. Open your inbox: <url>". Already done: reply
   "Already marked done ✓".
3. Re-check that the action's `user_id` is still a member of `site_id`. If not, mark `cancelled`, reply
   "You no longer have access to this site."
4. Set `inbox_messages.status = 'replied'` (service role, `site_id` must match), set the action to
   `done`, reply "Marked done ✓ <visitor name>".

### Status callbacks

`sent`, `delivered`, `read`, `failed` update `wa_messages.status` (and `error_code`) by outbound `wamid`.
This drives the 95% delivery gate. A status never moves backwards (`read` is not overwritten by a late
`delivered`).

### Simulator (added during build)

`POST /api/admin/whatsapp/simulate` (super admin, mock mode only) feeds a fake inbound message
(`{ from, text }` or `{ from, button }`) through the real router and database and returns the bot's
replies. It lets the team test linking, Mark done and later phases before Meta access exists.

## Error handling

- Webhook always returns 200 after a valid signature. Processing errors go to `console.error` and the
  `wa_messages.error_code` of the inbound row.
- Dedupe: inbound rows are inserted first with the unique `wamid`; a conflict means a retry, so stop.
- Sends never throw. Graph error codes are stored. `131047` (outside the 24h window) and `131026`
  (undeliverable) are logged as such; no retry in Phase 1.
- Alerts and email are independent: either failing leaves the other alone, and neither fails the visitor's
  form submit.
- Retention: the existing daily billing cron also deletes `wa_messages` older than 90 days and expired or
  used `wa_link_codes` older than 1 day.

## Security

- Number ownership is proven only by an inbound message from that number. Nobody can make us message a
  number that hasn't written to us first, except through alerts to already linked numbers.
- Codes are 6 digits, hashed with a server pepper, single use, 15-minute expiry, and limited to 5 failed
  tries per phone per hour plus 5 codes per user per hour.
- Button payloads are opaque IDs, checked against the sender phone and live site membership.
- All `wa_*` tables are service-role only, except users reading their own `wa_contacts` row and members
  reading their site's `site_whatsapp_settings`.
- `wa_messages.body` is capped at 500 chars and kept 90 days.
- No free text is ever acted on in Phase 1.

## Environment

| Var | Purpose |
|---|---|
| `WA_PHONE_NUMBER_ID` | Cloud API sender ID |
| `WA_ACCESS_TOKEN` | Graph API token (system user) |
| `WA_APP_SECRET` | Webhook signature key |
| `WA_VERIFY_TOKEN` | Webhook verify handshake |
| `WA_PUBLIC_NUMBER` | Digits for `wa.me` links |
| `WA_LINK_PEPPER` | Link-code hash pepper |
| `WA_MOCK` | `1` forces mock mode (default when creds are missing) |
| `WA_GRAPH_VERSION` | Optional, default `v21.0` |

## Testing

TDD with `node --test` (`tests/*.test.mjs`), no network, no Supabase.

- `phone`: Nigerian local, `+234`, spaces and dashes, invalid input.
- `signature`: known HMAC vectors, wrong secret, tampered body, missing header.
- `webhookPayload`: fixtures copied from Meta's documented sample payloads (text, quick-reply button,
  interactive button reply, statuses, unsupported media).
- `inbound`: routing decisions with a fake deps object: LINK valid / invalid / expired / rate-limited /
  relink from another user, STOP / START, done ok / expired / already done / wrong phone / removed member,
  free text from linked and unknown numbers, duplicate `wamid`.
- `alerts`: recipient selection (owner, staff on / off, opted out, unlinked), cap math per tier and at the
  boundary, template building (snippet truncation, phone vs email variant).
- `linkCodes`: format, hash, expiry.
- Manual, once Meta access exists: set the webhook to a Vercel preview URL, link a tester number, submit a
  test enquiry, tap both buttons.

## Out of scope

Edit by chat, photos, voice notes, chat onboarding, Paystack links in chat, human handoff, scorecard UI
(the data is captured in `wa_messages`), sending link codes by template, multi-language.

## Meta setup checklist (founder, in parallel)

1. Meta Business verification and a WhatsApp Business Account.
2. Register the dedicated Sulva Sites number.
3. Create a system user token with `whatsapp_business_messaging` and `whatsapp_business_management`.
4. Submit templates `sulva_new_enquiry`, `sulva_new_booking`, `sulva_new_enquiry_email`,
   `sulva_new_booking_email` (utility, `en`) with the body and buttons above.
5. Point the webhook at `https://sulvasites.sulvatech.com/api/whatsapp/webhook`, subscribe to `messages`.
