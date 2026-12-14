# M-Pesa Daraja Technical Audit

**Date:** 2026-12-03 · **Code base:** `f82661e` plus the uncommitted changes on the upgrade branch.

## Scope reviewed

Daraja configuration and gateway resolution, OAuth/STK/query service, callback payload parsing/integrity and tenant resolution, booking and subscription callback handlers, payment schema/indexes, booking/hospitality payment lifecycles, route protection, checkout API handling, sandbox readiness documentation, and focused M-Pesa tests.

Safaricom's current Daraja 3.0 portal describes Sandbox app creation and API simulation and exposes API-specific documentation (including Transaction Status). The portal's current endpoint detail pages are dynamically rendered and the available browser extract did not expose the full STK request/response schema. The code retains the Daraja STK Push, OAuth, STK Query and reversal endpoint contracts already represented by the repository's tests/configuration. No undocumented endpoint was added. [Safaricom Daraja 3.0 portal](https://developer.safaricom.co.ke/), [Transaction Status API page](https://developer.safaricom.co.ke/apis/TransactionStatus).

## Flow and controls observed

1. Checkout validates the displayed Safaricom number and submits booking ID, phone, and a display amount.
2. Backend resolves the tenant, checks booking ownership, derives outstanding amount from persisted booking data, bounds payment amount, normalizes Kenyan mobile format, and checks for an existing active attempt.
3. Backend resolves the selected tenant's environment-specific gateway, performs OAuth, creates a processing payment before STK submission, then persists `CheckoutRequestID` and `MerchantRequestID` after provider acceptance. An uncertain request remains active and is not blindly retried.
4. Callback route structurally validates, resolves tenant through persisted checkout ID, verifies callback result against Daraja query, and dispatches booking/hospitality or subscription lifecycle logic.
5. Successful booking/hospitality completion checks amount and receipt and uses lifecycle transaction/ledger paths. Duplicate attempts are constrained by unique tenant/provider identifiers and lifecycle idempotency.
6. Status polling returns persisted payment state. Provider query is a separate operation; successful query alone does not provide receipt metadata and is not enough to confirm payment.

## Defect repaired

Previously both booking and subscription callback controllers could catch database/lifecycle processing errors and return `{ResultCode: 0}`. Daraja could therefore stop retrying while the financial state had not been recorded. The handlers now persist the callback payload before downstream state mutation; processing failures return HTTP 503 and non-success JSON so transient failures remain retryable. A source-contract regression test covers this behavior. This is local code/test evidence, not callback-delivery evidence.

## Remaining technical risks

- There is no independent append-only callback inbox/worker with attempt history, lease locking, dead-letter status, and admin replay. The payment/subscription documents retain callback content, but they are coupled to business lifecycle state.
- Provider query runs inline during callback verification. Load, Daraja latency, rate limits, and callback retry timing need a live Sandbox measurement.
- Test current Daraja result-code semantics with current portal guidance; do not treat unrecognized/inconclusive codes as final failure.
- Test missing/duplicate MerchantRequestID, mismatched transaction reference, duplicate receipt, delayed/out-of-order callback, and query/callback races against replica-set MongoDB.
- The initiated payment record is created before provider call. On an explicit provider rejection it is marked failed; on network timeout it remains unresolved. Confirm safe operator reconciliation for these records and avoid second pushes until verified resolved.
- Subscription callback persistence/activation is not a single transaction with the callback acknowledgement. Validate repeated callbacks and interrupted activation with fault injection.
- Review potential provider callback logging and retention policies before storing raw metadata longer than necessary. No secrets or access tokens belong in callback records.

## Verification matrix

| Area | Code/test status | Live evidence |
|---|---|---|
| OAuth, token cache and endpoint selection | Existing focused mock/config tests pass | Not run against Safaricom |
| STK payload and amount validation | Existing focused tests pass | No provider request |
| Callback amount/receipt/tenant validation | Existing payload and contract tests pass | No callback received |
| Idempotent lifecycle and ledger path | Existing lifecycle/integrity tests present | No real receipt or ledger record |
| Refund/reversal safety | Existing refund safety tests pass | No reversal provider request |
| Subscription/hospitality | Local contract/integration test files included and focused suite passes | No separate provider lifecycle |

Focused suite command: `cd server && npm run test:mpesa`.
