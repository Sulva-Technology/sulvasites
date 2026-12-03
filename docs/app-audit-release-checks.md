# Final audit release checks

The remaining five findings have app changes and local verification. No staging or production environment was changed. Provider behavior and migration of real accounts are not signed off by these tests.

## Database migration order

- If the target has applied through `022`, apply `023`–`043` in ascending order before deploying the audit changes. If it has only applied through `020`, apply `021_whatsapp.sql` and `022_whatsapp_edit_chat.sql` first.
- Check the target's recorded history first and apply only missing migrations. The [setup instructions](../README.md) list the exact filenames and prerequisites. Migration `001` was made safe for a fresh bootstrap; existing databases should not replay it.
- The legacy account cutover below is a separate Auth operation, not a SQL schema migration. Do not run the CI SQL harness against a database with real data.

| Finding | Local evidence | Release action |
| --- | --- | --- |
| 002 · Shared temporary passwords | New accounts use Supabase email invitations. Flagged accounts cannot clear the password-change flag with a password session; the app requires a fresh verified email challenge. | Verify invitation delivery and recover the outstanding legacy cohort. |
| 005 · Cancellation checkpoint | Regression models Paystack success, a failed checkpoint write, and a retry against a provider-confirmed terminal state. An active subscription still blocks deletion. | Optional staging confirmation with Paystack test credentials; do not test on live subscriptions. |
| 019 · WhatsApp interruption | Regression models pre-claim retry and an ambiguous crash after send. The next attempt goes to review without sending again. | Optional sandbox send; verify the review queue and provider history. |
| 030 · Shared network limits | Same-address accounts keep separate five-attempt hourly limits under a shared 30-attempt hourly network ceiling. Unverified or missing addresses do not create a shared bucket. | Check the header and limits on the actual staging ingress; the account limit is the fallback on other hosts. |
| 078 · Mobile preview load | For three templates in a local Pixel 7 Chromium fixture, stills used 100,962 uncompressed bytes versus 2,193,099 for the iframe fixture (95% less), with no child frames instead of five. | This is not production transfer size or load-time evidence. If needed, validate those separately on the deployed page. |

## Legacy account cutover

1. In isolated staging, allowlist the platform `/change-password` URL in Supabase Auth and confirm that the Invite User and Reset Password email templates use the confirmation link. Use a staging mailbox or mail sink. Check both admin and team invitations, expired or reused links, and a legacy test account. A password-only session must not unlock the legacy account; a fresh email recovery session should let the account owner choose a password and sign in again. Confirm that prior sessions cannot refresh and that the temporary password no longer works.
2. Before any production action, have an authorized operator inventory outstanding accounts. Start with the count; restrict individual records to the people handling remediation.

   ```sql
   select count(*) as outstanding_legacy_accounts
   from auth.users
   where raw_app_meta_data->>'must_change_password' = 'true';
   ```

3. For verified, active accounts, confirm the intended owner out of band, invalidate the shared credential and old sessions through Supabase Auth, and send an approved recovery message. Do not clear the flag manually. Escalate accounts with uncertain ownership or linked phone numbers for individual review instead of bypassing verification. Track successful recovery and deprovision obsolete accounts only through the normal approval process. Remove the legacy password configuration after the cohort is resolved.

## Integration spot checks

- **Paystack:** Use a disposable test subscription and isolate the local checkpoint failure. Verify the first attempt preserves the login and the retry deletes it only after reading back a safe provider state. An active or unreadable provider state must still block completion.
- **WhatsApp:** Use the sandbox and a test conversation. After an ambiguous send, verify the event under Admin → WhatsApp and check provider/conversation history before any operator reply. Never blindly resend.
- **Signup rate limits:** On a Vercel staging deployment with system environment variables exposed, confirm the trusted Vercel header is available. Use an isolated staging database and approved test accounts on one network to validate the independent account limits and the aggregate ceiling. Do not run rate checks against production.
- **Previews:** Run `node scripts/capture-template-previews.mjs --measure`. The fixture uses the real template renderer and shipped stills, counts unique uncompressed preview resources, and blocks remote assets. It does not model production bundling, compression, caching, or timing.
