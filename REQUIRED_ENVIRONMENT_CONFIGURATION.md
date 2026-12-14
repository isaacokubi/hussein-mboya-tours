# Required Environment Configuration

This list names configuration keys and requirements only. It contains no credential values. Do not paste secrets into Git, client-side `VITE_*` variables, logs, reports or screenshots.

## Production API (Render)

- `MONGODB_URI`: production Atlas database URI. Sandbox acceptance must use a separate URI/database, never the production database.
- `PAYMENT_CREDENTIAL_ENCRYPTION_KEY`: independent strong encryption key required to decrypt tenant gateway credentials.
- `ALLOW_GLOBAL_MPESA_FALLBACK=false`: keep tenant gateway configuration authoritative.
- Tenant gateway record: production environment, production-issued Daraja consumer key/secret, shortcode, passkey, and production callback URL in the separate production credential slots.
- `MPESA_PRODUCTION_CALLBACK_URL`: public HTTPS callback route reference matching the deployed `/api/mpesa/callback` host/path.
- `MPESA_PRODUCTION_BASE_URL=https://api.safaricom.co.ke` (or code-validated official production host).
- Production Daraja app/shortcode approval and callback registration must be confirmed in the Safaricom portal.

## Sandbox acceptance (isolated deployment only)

- Separate disposable MongoDB URI/database and dedicated Sandbox tenant.
- Sandbox tenant gateway: environment `sandbox`, Sandbox consumer key/secret, shortcode, passkey and public HTTPS Sandbox callback URL.
- `MPESA_SANDBOX_BASE_URL=https://sandbox.safaricom.co.ke` (or code-validated official Sandbox host).
- `MPESA_SANDBOX_CALLBACK_URL`: callback route deployed to the isolated Sandbox API. It must not write test records to production data.
- Authorized Daraja Sandbox MSISDN and operator to complete the simulation.
- Independent encryption key configured in that test deployment; credentials stored encrypted at rest.

## Existing template keys

`server/.env.example` documents `MONGODB_URI`, `PAYMENT_CREDENTIAL_ENCRYPTION_KEY`, `ALLOW_GLOBAL_MPESA_FALLBACK`, `MPESA_ENVIRONMENT`, `MPESA_SANDBOX_BASE_URL`, `MPESA_PRODUCTION_BASE_URL`, the legacy/global credential keys, callback URL keys, reversal-only credential keys, and separate integration configuration. Tenant gateway settings are the preferred path. Legacy global credentials do not prove tenant-specific production configuration.

## Verification without disclosure

An authorized operator should verify key presence, tenant environment selection, credential decryption success, callback host validation and Daraja endpoint selection using a tool that reports only pass/fail and sanitized identifiers. Do not print environment values or access tokens. Production OAuth verification requires explicit approval to contact Daraja; a real-money STK payment is never part of this check.
