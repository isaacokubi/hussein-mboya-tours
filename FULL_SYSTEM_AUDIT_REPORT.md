# Full System Audit Report

**Audit date:** 2026-12-03  
**Repository state:** branch `codex/full-system-audit-mpesa-production-hardening`, source audit started at `f82661e884cae968076446c26e9580fe33bf2`, then merged latest `main` through `edcec61e08790f98e473923c99f1daf7965b5a2f`
**Scope:** React/Vite client, Express/Mongoose API, payment and accounting paths, tenant controls, CI/deployment configuration and existing documentation/tests.

## Executive result

This audit confirmed an M-Pesa callback reliability defect and repaired the booking and subscription callback handlers: callback payloads are now persisted before financial/subscription mutations, and transient processing failures return HTTP 503 with a non-success Daraja result so delivery can be retried. The focused and full local automated suites pass. This does **not** establish that Safaricom Sandbox or Production processed a payment. No credentials, sandbox MSISDN, disposable callback deployment, or isolated MongoDB test database were made available for a live provider lifecycle in this audit; no live transaction was attempted.

The application has substantial existing safeguards: tenant-specific encrypted gateway configuration, explicit Daraja environment selection, tenant-scoped payment indexes, payment ownership checks, amount validation, active-attempt uniqueness, provider callback integrity checks, transaction-backed booking/hospitality payment lifecycle services, and finance ledger posting. These controls still need end-to-end provider and database evidence.

## Confirmed defects and changes

| Finding | Risk | Status/evidence |
|---|---|---|
| Booking callback caught processing/database exceptions and returned Daraja success. | A callback could be dropped permanently while the payment remained unprocessed. | Fixed in `server/controllers/mpesaController.js`; callback data is saved before lifecycle work, and failures return 503. Focused suite passes; contract regression checks added. |
| Subscription callback caught exceptions and returned Daraja success. | Subscription payment could be acknowledged before activation was durable. | Fixed in `server/controllers/subscriptionMpesaCallbackController.js`; callback metadata is saved before processing and failures return 503. Focused suite passes. |
| No dedicated live Sandbox evidence is available in this work session. | Provider acceptance, delivery, receipt, ledger and booking settlement are not demonstrated. | Blocked and explicitly not claimed. See `MPESA_SANDBOX_ACCEPTANCE_REPORT.md`. |
| Production endpoint checks could not be completed from this environment. | Current uptime/configuration cannot be certified. | Blocked: web fetch was unavailable and the approved read-only API HEAD request timed out. No provider or production payment endpoint was called. |

## Risks requiring follow-up

- Callback event durability currently uses the matched payment/subscription record rather than a separate append-only callback inbox. Database errors now trigger retry, but a durable inbox with independent processing attempts and operator-visible dead-letter/replay controls remains a production hardening gap.
- Subscription activation and callback receipt persistence span separate writes. Verify retry/idempotency against an isolated replica-set database, including a failure between payment save and activation.
- Provider callback validation performs Daraja STK query verification before lifecycle processing. Confirm the current response/error behavior against Safaricom's live Daraja 3.0 contract and ensure provider-query latency/retries fit callback delivery deadlines.
- The current status query path persists provider responses. A successful STK query does not contain receipt metadata and must remain unconfirmed until callback or other verified receipt evidence is available.
- A browser checkout still submits a display amount, but the API independently derives outstanding balance and bounds the request. Continue treating the API as authoritative and verify partial-payment cases with database integration tests.
- The local workflow has an existing user-created untracked state (`inspect-atlas.js`, `server/cleanup-atlas.js`, `server/inspect-atlas.js`); all three were preserved untouched.

## Security and tenancy review

Source inspection found tenant-owned M-Pesa credentials stored in separate encrypted sandbox/production fields; gateway views use safe projections; legacy global fallback is opt-in and disabled by the production example/config; tenant IDs are applied to payment lookup; callbacks resolve tenant from a persisted provider checkout ID; and payment status handlers enforce booking ownership. The unique indexes cover active booking attempts, tenant checkout IDs and tenant receipt numbers. These are source-level findings, not proof against all IDOR or cross-tenant paths. The full authorization matrix and adversarial cross-tenant runtime tests remain required.

Secrets were not read from local or deployment environment files, printed, or changed. No production transaction or database write was made.

## Financial integrity review

Booking and hospitality lifecycles use MongoDB sessions/transactions and call ledger posting as part of lifecycle completion. Payment schema unique receipt indexes and lifecycle completion checks reduce duplicate credits. Refund/reversal code is separated and has safety tests. This audit did not inspect live ledger records, invoice balances, tax outputs, bank reconciliation, or KRA certification. eTIMS/KRA certification is not claimed.

## Tests and deployment evidence

- `cd server && npm run test:mpesa`: **PASS**, 14 test files, 0 failures (mocked/local tests only).
- Backend `npm test`: **PASS**, 372 passed, 5 opt-in database integration tests skipped, 0 failed. Explicit integration URI variables were unset and local listener tests ran outside the sandbox; no production database was used.
- `cd server && npm run check:all`: **PASS**.
- `cd client && npm run lint`: **PASS**; `npm run build`: **PASS**.
- Playwright suites and `npm ci`: **NOT RUN**. Browser suites need a controlled running environment; already-installed dependencies were used for local checks.
- Production frontend/API read-only HTTP: **BLOCKED** by network resolution/timeout from the current environment.
- Live Sandbox provider workflow and Production OAuth: **BLOCKED / NOT RUN**. See acceptance report.

## Pull request #220

PR #220 was open and unmerged when inspected; it is based on an older commit. Its checkout response unwrapping and canonical status parsing are already present in the audited checkout. The dedicated query action and no-blind-retry behavior were independently implemented here. Other offline-catalogue, CI-image and broad guide changes were not cherry-picked. During this work, latest `main` advanced by 16 commits and included an authenticated tenant-scoped Sandbox booking lookup; that main update was merged into this branch and its added M-Pesa service tests passed. The branch now includes latest `main` without rewriting or force-pushing. Draft PR #252 contains the implementation.

## Overall disposition

**Not certified production-ready.** One confirmed callback acknowledgment defect is repaired and the focused local suite passes. A real successful Daraja Sandbox payment and full application regression run remain outstanding. Required external prerequisites are listed in `REQUIRED_ENVIRONMENT_CONFIGURATION.md`.
