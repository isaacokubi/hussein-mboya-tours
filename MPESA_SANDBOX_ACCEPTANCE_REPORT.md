# M-Pesa Sandbox Acceptance Report

**Date:** 2026-12-03  
**Environment:** Local code review and automated mocks only. No Daraja Sandbox credentials or authorized test MSISDN were supplied for this run. No isolated disposable database/callback deployment was selected. No live or production transaction was attempted.

Statuses distinguish local tests from actual provider evidence. A passing mock is never reported as a Sandbox payment.

| Verification | Result | Evidence |
|---|---|---|
| Sandbox OAuth | BLOCKED | No authorized Sandbox credentials available to this run; local OAuth mocks only (`npm run test:mpesa`). |
| STK Push | BLOCKED | No Sandbox request was submitted; no provider request ID. |
| Callback delivery | BLOCKED | No Sandbox callback delivery; no callback event reference. |
| Successful payment | BLOCKED | No completed Sandbox transaction; no payment record. |
| Receipt capture | BLOCKED | No provider receipt; none to mask. |
| Booking update | BLOCKED | No provider-backed booking settlement. |
| Accounting reconciliation | BLOCKED | No provider-backed ledger/invoice reference. |
| Failed payment | BLOCKED | No live failed/cancelled attempt. Local callback tests are mocks. |
| Duplicate callback | BLOCKED | No Daraja callback replay evidence. Local idempotency tests are mocks/contracts. |
| Timeout reconciliation | BLOCKED | No real uncertain provider request/query evidence. |
| Tenant isolation | BLOCKED | No isolated two-tenant provider/database acceptance run. Existing local tenant contract tests pass. |
| Subscription payment | BLOCKED | No separate Sandbox subscription lifecycle. |
| Hospitality payment | BLOCKED | No separate Sandbox hospitality lifecycle. |
| Production OAuth | BLOCKED | No separately authorized read-only credential check was possible. No credentials were inspected. |
| Production STK payment | NOT RUN | No real-money transaction was attempted; explicit authorization is required. |

## Local automated evidence

`cd server && npm run test:mpesa` completed successfully: **14 test files passed, 0 failed**. Full backend suite: **372 passed, 5 opt-in database integration tests skipped, 0 failed**. These commands exercise local mocks/contracts and do not contact Daraja or claim a payment.

The separate provider command is `cd server && npm run test:mpesa:sandbox`. It is guarded by an explicit confirmation value, isolated test database name and non-production HTTPS test host. It was not run because no authorized Sandbox inputs were provided. It submits a Sandbox STK request; its acceptance response alone is not lifecycle PASS evidence.

## Exact prerequisites to run acceptance

1. Dedicated non-production tenant with separate Sandbox consumer key/secret, shortcode, passkey and enabled sandbox environment.
2. Authorized Safaricom Sandbox MSISDN/test scenario from the Daraja portal.
3. Public HTTPS callback endpoint backed by a dedicated test deployment and disposable MongoDB database (replica set if transaction semantics are required). It must not point to the production database.
4. Known-value test booking and test tenant records, with documented expected balance, invoice and ledger state.
5. Authorized operator available to complete the Daraja simulation and provide sanitized evidence identifiers.
6. Access to observe callback delivery and database/payment/accounting records without exposing secrets or full phone numbers.

After prerequisites exist, execute OAuth, STK, success, failure, duplicate callback, missing callback/query reconciliation, cross-tenant rejection, subscription and hospitality scenarios separately. Capture timestamps, environment, provider request IDs, masked receipt, booking reference and ledger reference. Do not label the suite PASS until each row has transaction evidence.
