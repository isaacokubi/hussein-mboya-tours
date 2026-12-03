# Production Readiness Report

**Assessment date:** 2026-12-03 · **Disposition: NOT CERTIFIED**

## Readiness summary

| Control | Result | Evidence/limitation |
|---|---|---|
| Tenant-specific encrypted payment credentials | Source inspected | Separate sandbox/production fields and safe views are present; no deployment secrets read. |
| Environment endpoint separation | Source/config tests present | Focused M-Pesa suite passes; no OAuth requests made. |
| Global M-Pesa fallback | Configured fail-closed in production examples | `ALLOW_GLOBAL_MPESA_FALLBACK=false`; deployment values were not inspected. |
| Callback transient-failure retry | Repaired locally | Callback payload persisted before processing; errors return 503; focused and full backend suites pass. |
| Real Sandbox payment lifecycle | BLOCKED | See `MPESA_SANDBOX_ACCEPTANCE_REPORT.md`. |
| Production frontend/API uptime | BLOCKED | Browser fetch unavailable; approved HTTP HEAD request to API timed out. |
| Production credential/environment validity | NOT VERIFIED | No Render environment values inspected; credentials must not be printed. |
| Backend full suite | PASS | 372 passed, 5 opt-in database integration tests skipped, 0 failed; integration URI variables unset. |
| Backend `check:all` | PASS | Tenant-model and production-readiness contracts included. |
| Frontend lint/build | PASS | `npm run lint` and `npm run build`. |
| Playwright | NOT RUN | Browser suites need controlled running services/test accounts. |
| Backup/restore/monitoring evidence | NOT REVALIDATED | Existing workflow/configuration files were located; no restore drill or external monitoring changes made. |
| eTIMS certification | NOT CLAIMED | Application integration boundaries do not establish KRA certification. |
| Real-money production payment | NOT RUN | No production STK request or charge. |

## Required release gates

- Backend `npm test` and `npm run check:all` passed with opt-in database URIs unset.
- Frontend `npm run lint` and `npm run build` passed. Existing Playwright suites remain to run against controlled test services.
- Complete the actual Sandbox acceptance table with provider, callback, booking, receipt and ledger evidence.
- Verify production environment selection and required variable presence through authorized configuration review without returning values.
- Review isolated database backup/restore and production monitoring evidence.
- Review the branch diff and CI, then prepare a pull request. Do not deploy before verification.
- Production payment certification remains a separate action requiring explicit authorization; no real-money test is included here.
