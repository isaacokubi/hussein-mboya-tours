# Genuine Daraja Sandbox acceptance

`render.sandbox.yaml` defines a separate Render API service named
`hussein-mboya-tours-sandbox-api`. It runs the same backend with
`DEPLOYMENT_ENV=staging`, production security settings, tenant resolution
enabled, and the fixed isolated MongoDB database name `global_tours_test`.
Auto deploy is disabled so deploying the acceptance service cannot silently
follow production changes.

## Provision the isolated API

1. In Render, create a Blueprint from this repository and select
   `render.sandbox.yaml` as the Blueprint file. Create only the sandbox API
   service; leave the existing production services and database untouched.
2. Set `MONGODB_URI` to the authorized Atlas connection string whose path is
   exactly `/global_tours_test`. Prefer an Atlas database user restricted to
   that database. The application refuses a staging URI that does not match
   `STAGING_DATABASE_NAME=global_tours_test`.
3. Enter independent values for `JWT_SECRET`,
   `PAYMENT_CREDENTIAL_ENCRYPTION_KEY`, and `WEBHOOK_SECRET_KEY`. The Blueprint
   self-references the new service's HTTPS URL and hostname for `CLIENT_URL`,
   `CLIENT_ORIGINS`, and `PLATFORM_HOST`; update the client origins only if a
   separate staging frontend is later deployed. Keep secrets in Render's
   secret fields.
4. Deploy the sandbox API. Verify `/api/health` returns `healthy`,
   `database=connected`, and `databaseName=global_tours_test`. The URL must be
   HTTPS and its Render service name must identify it as sandbox/staging/test.
5. Configure the `hussein-mboya` tenant's sandbox Daraja settings in this
   staging database only. Pin environment to `sandbox`, use the sandbox
   shortcode/passkey/consumer credentials, and set the callback to
   `https://<sandbox-service-host>/api/mpesa/callback`. Confirm that exact
   callback is accepted by the Safaricom sandbox app. Do not enable global
   gateway fallback.

## Create the acceptance booking

Use the normal customer registration and login endpoints with
`X-Tenant-Slug: hussein-mboya`, then create a future-dated booking through
`POST /api/bookings` using the resulting customer bearer token. Select an
available tour returned by `GET /api/tours` with the same tenant header, and
use the actual customer phone authorized for the Daraja sandbox. Read the
booking's server-calculated
`balanceAmount`; the acceptance payment must equal this full outstanding
balance. Confirm the new booking has no payment attempt before proceeding.

Do not create customer data until the authorized test phone is supplied. The
registration flow requires a phone number, and the acceptance runner requires
the same authorized Kenyan mobile number to trigger the real STK prompt.

## Run the genuine acceptance runner

In `server/.env` (never commit it), set the following from verified staging
responses and the normal customer flow:

```dotenv
MPESA_SANDBOX_TEST_API_URL=https://<sandbox-service-host>
MPESA_SANDBOX_TEST_TOKEN=<customer-bearer-token>
MPESA_SANDBOX_TEST_BOOKING_ID=<booking-id-from-api>
MPESA_SANDBOX_TEST_PHONE=<authorized-sandbox-phone>
MPESA_SANDBOX_TEST_AMOUNT_KES=<booking-balanceAmount>
MPESA_SANDBOX_TEST_DATABASE_NAME=global_tours_test
MPESA_SANDBOX_ACCEPTANCE_CONFIRM=I_CONFIRM_SANDBOX
```

Run `npm run test:mpesa:sandbox` from `server/`. The runner checks the live
database name, tenant sandbox configuration and OAuth before sending a single
STK request. It refuses an existing payment attempt, waits for the authoritative
callback/status, and only reports success after the persisted payment includes
the sandbox environment, exact amount, and genuine receipt and the booking is
confirmed with zero balance. If the result is uncertain, reconcile that same
attempt before any retry.
