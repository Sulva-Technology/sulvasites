# Sulva Sites remediation tracker

Source: `docs/app-audit-2026-12-01.md`. Status describes the local working tree, not a production rollout.

## Implemented locally

All 100 audit findings have local implementation and verification. Release verification and the legacy account cutover remain separate; see `docs/app-audit-release-checks.md`.

## Remaining verification and operator work

| Finding | Urgency | Status and next step |
| --- | --- | --- |
| 002: verified invitations | P1 | New accounts use invitations. Verify the Supabase email template and password setup redirect in staging; inventory and migrate legacy temporary-password accounts. |
| 005: account-deletion cancellation | P1 | Deletion stops if the cancellation checkpoint cannot be verified; retries verify already-disabled status. Exercise a provider-success/database-failure recovery with a staging subscription. |
| 019: WhatsApp event recovery | P1 | Events persist before acknowledgement and can retry before side effects. Ambiguous outbound sends require operator review rather than blind replay. Exercise crash recovery and review in staging. |
| 030: shared-network throttling | P2 | Signup has both an account budget and a higher network budget. Verify trusted client IP extraction and multi-account signup from a shared network at the deployment edge. |
| 078: template preview performance | P2 | In a local mobile fixture, three still previews used 95% fewer uncompressed bytes than the iframe fixture. This is not a deployed transfer or load-time measurement. |

## Rollout

Apply migrations 023–043 in order (and any earlier migrations the environment is missing). Run `supabase/tests/ci_run.sql` only against a disposable database. Do not send real invitations, process live payments, or apply production migrations as part of local verification. Regenerate template previews with `node scripts/capture-template-previews.mjs` after changing the template samples.
