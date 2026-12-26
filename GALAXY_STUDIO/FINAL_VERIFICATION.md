# GALAXY STUDIO — Final Offline Verification (V38)

Release: `17.7.1-cpanel-zenit`

## Confirmed offline checks on V37 baseline
- ZIP integrity passed.
- `npm test` passed all six test suites.
- `npm run audit:offline` passed: 23 JavaScript/MJS syntax checks, valid `package.json` and `manifest.webmanifest`, and static HTML checks (92 IDs and 10 references).
- The site image assets and PWA icons are present in the ZIP.
- No root `.env` was included. A limited scan found no common live-token patterns; this is not a guarantee that all possible secrets are absent.

## V38 documentation correction
- Clarified that `migrations/003_mysql_complete_schema.sql` assumes base tables from migrations `001/002`, which are not included in this ZIP. Do not run migration 003 alone on an empty database. On a fresh install, configure MySQL and let application startup create the base schema; inspect/backup before supplemental SQL migrations.
- Updated README, cPanel guide, release checklist, and current audit/verification documents. No application runtime behavior changed.

## Still not verified live
- `package-lock.json` is absent; `node_modules` is not included. Dependency installation and server startup were not tested. Use `npm install --omit=dev`, not `npm ci`.
- MySQL/MariaDB schema creation and migration execution have not been tested against the host's actual database version.
- cPanel/Passenger/LiteSpeed, public HTTPS, uploads permissions, real Rubika/Telegram webhooks, and real ZarinPal callback have not been tested.
- Telegram does not yet have full Rubika admin-command parity.

## Release status
Offline checks can be repeated locally, but production readiness is **not confirmed** until the real host/database and payment/webhook checks pass.
