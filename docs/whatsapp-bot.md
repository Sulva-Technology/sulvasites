# Sulva Sites WhatsApp bot: setup and operations

Owners get enquiry and booking alerts, edit their site by chat, and new businesses build a site
entirely in WhatsApp. Designs: `docs/superpowers/specs/2026-10-13-whatsapp-phase1-design.md` and
`docs/superpowers/specs/2026-10-13-whatsapp-phases-2-3-design.md`.

## 1. Database

Run in the Supabase SQL editor, in order: `supabase/migrations/021_whatsapp.sql`, then
`022_whatsapp_edit_chat.sql`. Both are idempotent.

## 2. Environment variables (Vercel)

| Var | Needed for | Notes |
|---|---|---|
| `WA_PHONE_NUMBER_ID` | Sending | From Meta: WhatsApp > API setup. Missing = test mode (nothing sent). |
| `WA_ACCESS_TOKEN` | Sending | System user token with `whatsapp_business_messaging` + `whatsapp_business_management`. |
| `WA_APP_SECRET` | Webhook signature | Meta app > Settings > Basic. Required in production, test mode included (webhook returns 503 without it). |
| `WA_VERIFY_TOKEN` | Webhook setup | Any long random string; paste the same into Meta's webhook form. |
| `WA_PUBLIC_NUMBER` | Linking | The bot's number, digits only, e.g. `2349012345678`. Without it the Link button is hidden. |
| `WA_LINK_PEPPER` | Link + email codes | Long random string. |
| `WA_MOCK` | Testing | `1` forces test mode even with credentials. |
| `WA_GRAPH_VERSION` | Optional | Default `v21.0`. |
| `WA_TEMPLATE_COST_NGN` | Scorecard | Naira per utility template, for cost per owner. |
| `AI_MODEL_TRANSCRIBE` | Optional | Default `whisper-large-v3-turbo` (Groq). |
| Already used | | `GROQ_API_KEY` / `GEMINI_API_KEY` (voice notes), `RESEND_API_KEY` + `RESEND_FROM` (email codes), `SALES_NOTIFY_EMAIL` (handoffs), `SIGNUP_SECRET` (chat signups), `PAYSTACK_SECRET_KEY` (day-5 payment link). |

## 3. Meta setup (founder)

1. Business verification and a WhatsApp Business Account; register the dedicated Sulva Sites number.
   Until then, everything works against the Cloud API **test number** (add pilot phones as testers).
2. Webhook: callback `https://sulvasites.com/api/whatsapp/webhook`, verify token =
   `WA_VERIFY_TOKEN`, subscribe to **messages**.
3. Submit these templates (category **Utility**, language **English**):

| Name | Body | Buttons |
|---|---|---|
| `sulva_new_enquiry` | `New enquiry on {{1}} from {{2}}: "{{3}}" Contact: {{4}}. Tap Reply to answer them.` | URL "Reply" `https://wa.me/{{1}}`; Quick reply "Mark done" |
| `sulva_new_booking` | `New booking request on {{1}} from {{2}}: "{{3}}" Contact: {{4}}. Tap Reply to answer them.` | URL "Reply" `https://wa.me/{{1}}`; Quick reply "Mark done" |
| `sulva_new_enquiry_email` | `New enquiry on {{1}} from {{2}}: "{{3}}" Contact: {{4}}. Open your inbox to answer them.` | URL "Open inbox" `https://sulvasites.com/dashboard/{{1}}`; Quick reply "Mark done" |
| `sulva_new_booking_email` | `New booking request on {{1}} from {{2}}: "{{3}}" Contact: {{4}}. Open your inbox to answer them.` | URL "Open inbox" `https://sulvasites.com/dashboard/{{1}}`; Quick reply "Mark done" |
| `sulva_trial_ending` | `Your free trial of {{1}} on Sulva Sites ends in {{2}}. Pay now to keep your website live.` | URL "Pay now" `https://checkout.paystack.com/{{1}}` |
| `sulva_trial_ending_dashboard` | same as `sulva_trial_ending` | URL "Choose a plan" `https://sulvasites.com/dashboard/{{1}}` |

Button order matters: the URL button is index 0, "Mark done" index 1. Meta rejects a body that starts or
ends with a variable, hence the closing sentences.

## 4. Testing before Meta access

With no `WA_*` credentials the bot is in **test mode**: every message is processed for real (database,
AI, site builds) but outgoing messages are only logged. Super admins open **Admin → WhatsApp → Test
chat**, pick a pretend number and chat. Bot buttons show in the log as `[Approve = approve:<id> | …]`;
type the id to "tap" it. Photos and voice notes need live mode (media is downloaded from Meta).

Useful scripts to run in the test chat:
- Onboarding: `hi` → `onb:start` → name, what, city → `onb:sell:no` → what you sell with prices, one per line (`onb:offer:done`, or `SKIP`) → your email → the code from the email.
- Linking: Dashboard → WhatsApp tab → Link WhatsApp (needs `WA_PUBLIC_NUMBER`) → send `LINK <code>` from the test chat.
- Editing: `change my opening hours to 9am to 6pm` → `approve:<id>` → `undo:<id>`.

## 5. Owner commands

`HELP`, `SITE` (switch site), `UNDO` (last change), `NEW` (fresh chat), `AGENT` (a person),
`BOT` (back to the bot), `STOP` / `START` (alerts), `LINK <code>` (link a number).

## 6. Running it

- **Handoffs:** Admin → WhatsApp → Waiting for a person. Replies are free-form, so they only deliver
  within 24 hours of the person's last message. "Hand back to bot" closes it.
- **Weekly scorecard:** same page. Gates: alerts delivered above 95% (Phase 1), edits approved 70%
  first try (Phase 2), 30 WhatsApp signups with time-to-publish under 10 minutes (Phase 3).
- **Costs:** alerts and trial nudges are paid templates. Caps per site per month: Starter 50,
  Business 300, Commerce 1000 (`waAlertsMonthly` in `src/lib/billing/planFeatures.ts`).
- **Retention:** the daily billing cron deletes `wa_messages` after 90 days, used link codes after a
  day, resolved actions after 30 days.
- **Event recovery:** deploy migration 029 before the webhook update. The webhook records events
  before acknowledgment, then drains the queue. `/api/cron/whatsapp` is the daily fallback and uses
  `CRON_SECRET`. Check Admin → WhatsApp for events requiring review: the bot does not replay a
  claimed action if it cannot confirm the outcome.

## 7. Week 10 launch checklist

- [ ] Meta business verified, production number live, all six templates approved.
- [ ] Phase gates met on the scorecard for two weeks running.
- [ ] Paid AI key in place; rerun `npm run eval:assistant` (target 85%+).
- [ ] `WA_TEMPLATE_COST_NGN` set; cost per owner reviewed.
- [ ] Commerce priority: handoffs from Commerce sites answered first (check the site link on each card).
- [ ] Demo recording, "Text your website. It updates.": link WhatsApp, send "add a FAQ about delivery",
      tap Approve, show the live site, tap Undo.
- [ ] Live "send me your business" session: share the bot's `wa.me` link; watch the handoff queue.
