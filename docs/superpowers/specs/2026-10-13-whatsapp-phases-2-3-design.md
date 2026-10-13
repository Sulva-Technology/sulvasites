# WhatsApp bot, Phases 2 and 3: edit by chat, onboarding by chat (design)

Date: 2026-10-13 · Status: built autonomously at the user's request ("just build, don't stop"); review welcome

Follows `2026-10-13-whatsapp-phase1-design.md`. Source plan: `Sulva-Sites-WhatsApp-Bot-Plan.md`.
Decisions below were made without a review round because the user was away; each one lists its reason
so it is easy to change.

## Phase 2: edit by chat

### Flow

1. A linked owner sends text, a photo (with or without caption) or a voice note.
2. The bot picks the site: the conversation's current site, else the only site they own, else a picker
   (3 buttons, or a list for 4 to 10 sites). The message waits in `wa_conversations.state.pending` and
   runs once a site is chosen.
3. Plan quota check (shared with the dashboard's Ask AI: Starter 20, Business 100, Commerce 200; same
   `ai_usage` table, same chat allowance) and a burst limit (6 turns per phone per minute).
4. `runAssistantTurn` (the dashboard's agent, unchanged) with the last 8 chat messages as history.
   Visitor numbers are unavailable over WhatsApp (`insights_overview` needs the owner's own session),
   so the assistant points to the dashboard for those.
5. The reply is sent, then one **Approve / Skip** card per proposal (`wa_pending_actions`, kind `edit`,
   24 h expiry, the full validated proposal in `payload`).
6. **Approve** re-checks that the sender's phone owns the card and the user is still an owner of the
   site, moves the card `pending → applying` atomically (`wa_transition_action`, so a double tap applies
   once), applies with the service role through `applyAssistantActionWith`, stores the undo record,
   moves to `done` and sends **Undo**. A failed apply goes back to `pending` with the reason.
7. **Undo** (button, or the `UNDO` command for the latest change) moves `done → undoing → undone` with
   the same stale checks the dashboard uses.

### Decisions

| Decision | Reason |
|---|---|
| Owners only (staff refused) | Matches the dashboard: Ask AI is owner + admin only. |
| Apply with the service role on the server | The dashboard applies in the browser under RLS; WhatsApp has no browser session. The appliers moved to `assistantApplyCore.ts` (db as a parameter); the browser wrapper is unchanged in behaviour. Ownership is re-checked at approval time. |
| Photos go to `site-assets/<site>/assistant/wa-<uuid>.<ext>` | Same folder and checks as dashboard attachments, so the agent treats them the same. |
| Voice: Groq Whisper (`whisper-large-v3-turbo`, `AI_MODEL_TRANSCRIBE`), Gemini fallback | `GROQ_API_KEY` and `GEMINI_API_KEY` already exist; no new vendor. The transcript is echoed back ("I heard: …") so mistakes are visible before anything is proposed. |
| Webhook answers 200 at once and works in `after()` | AI turns and builds take longer than Meta waits; retries are dropped by the wamid dedupe. |
| Commands: HELP, SITE, UNDO, NEW, AGENT, STOP/START | Small and memorable; listed in HELP and on the dashboard tab. |
| Two AI failures in a row offer "Talk to a person" | The plan's "handoff when the bot is confused". |

## Phase 3: onboarding by chat

### Flow

1. Any message from an unlinked number gets a welcome with **Build my website / I have an account /
   Talk to a person**.
2. Questions: business name, what it does, city, sell online (Yes / No), email.
3. The email gets a 6-digit code (Resend). Sending it back in WhatsApp proves the email; the phone is
   already proven by being the sender. 15-minute expiry, 5 tries, CHANGE to fix a typo.
4. The account is found by email or created (`email_confirm: true`, no password), the phone is linked,
   and `createTrialSite` (extracted from the web signup route, same trial and abuse rules) builds the
   site with `publish: false`: pages are written, the site stays a draft.
5. The bot sends the design name, a link to the design's demo page, the future address and
   **Publish / Change something**. "Change something" leads into edit by chat on the draft. Publish (button
   or typing "publish") sets the site live and explains how to set a dashboard password
   (`/forgot-password`).
6. Bad answers re-ask; three in a row, five wrong codes, an email that can't be sent or a failed build
   open a handoff.

### Decisions

| Decision | Reason |
|---|---|
| Email verified by a code sent to the inbox | Creating accounts for unverified emails would let someone squat on another person's email. Verifying in-chat keeps it to one conversation. |
| Existing account with that email: use it | The code proves they own the email, so this is the same person. |
| Plan: Commerce if they sell online, else Business; monthly | The web wizard asks; over chat one fewer question keeps time-to-publish down. The owner can change plan before paying. |
| Design: first `suggestTemplates` pick | Same no-AI ranking the web wizard shows first. |
| Preview = design demo link + address, not a live draft link | Public pages only serve published sites; a signed draft-preview token would touch every public query. Follow-up if pilots want it. |
| `sites.created_via` (`dashboard` / `whatsapp`) | Scorecard: trial-to-paid by channel. |

### Human handoff

- `wa_handoffs` (open / closed). "agent", "human", "person", the Talk to a person button, or the
  confusion rules open one, email the team (`SALES_NOTIFY_EMAIL`) and make the bot go quiet for that
  number. Approve / Undo buttons still work; STOP still works. Sending `BOT` hands the chat back.
- `/admin/whatsapp` lists open handoffs with the last 20 messages, a reply box (free-form text, so only
  inside the 24 h window; the UI says so) and **Hand back to bot**.

## Day-5 trial nudge (plan Phase 3)

When the daily billing cron sends the `trial_ending` email (2 days before a 7-day trial ends), linked
owners also get the `sulva_trial_ending` template whose URL button opens a fresh Paystack checkout
(`startPlanCheckout`, extracted from the billing route). No checkout possible: the
`sulva_trial_ending_dashboard` variant opens the billing page. At most once per site per 3 days.

## Scorecard (/admin/whatsapp)

Last 7 days: linked owners, messages per owner, alert delivery rate (gate above 95%), edit approval
rate (gate 70%), undo rate, paid templates and cost per owner (`WA_TEMPLATE_COST_NGN`), trial-to-paid
for WhatsApp-created vs dashboard-created sites, open handoffs.

## Out of scope / follow-ups

- Live draft preview links (see above).
- Multi-language replies and voice replies.
- Per-message serialisation: two messages sent within a second run in parallel; history may keep only
  one of them.
- Shop management and payments by chat beyond what Ask AI already proposes (plan: not until Phase 3 is
  stable).
