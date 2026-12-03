# Upgrade Changelog

## 2026-12-03 — M-Pesa callback reliability hardening

- Booking callbacks now reject malformed/missing checkout references rather than acknowledging them as accepted from the business handler.
- Booking callback payload and receipt timestamp are persisted before lifecycle mutations.
- Booking callback processing errors now return HTTP 503 and a non-success Daraja result so the callback can be retried.
- Subscription callbacks persist callback metadata before processing; failures return HTTP 503/non-success for retry.
- Added a callback lifecycle contract regression test for persistence-before-processing and retryable failure behavior.
- Added `npm run test:mpesa` for the focused local M-Pesa test set.
- Added full audit, technical audit, sandbox acceptance, production readiness and required configuration reports.
- Merged latest `main` through `edcec61` into the branch without rewriting/force-pushing; the added tenant-scoped Sandbox booking lookup and M-Pesa service tests were reviewed and pass.

## Verification

- `cd server && npm run test:mpesa` — PASS, 14 files, 0 failures (local mock/contract evidence only).
- `cd server && npm test` — PASS, 372 tests passed, 5 opt-in database integration tests skipped, 0 failed; database integration URI variables unset.
- `cd server && npm run check:all` — PASS.
- `cd client && npm run lint && npm run build` — PASS.
- `cd server && npm run test:mpesa:sandbox` — NOT RUN; requires explicitly supplied isolated Sandbox inputs. This command submits an STK request and is only for an authorized Sandbox run.
- No Sandbox or Production transaction was run. Production endpoint checks timed out from the execution environment. Playwright remains outstanding.
