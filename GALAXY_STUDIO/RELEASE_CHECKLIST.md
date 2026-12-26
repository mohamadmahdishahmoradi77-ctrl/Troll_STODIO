# GALAXY STUDIO — Zenit Release Checklist

## Before upload
- Create the MySQL database and user in cPanel.
- Grant ALL PRIVILEGES to that user.
- Create the Node.js application with Node.js 20+ and startup file `server.js`.
- Enable HTTPS/Let's Encrypt.

## Environment
Set these in the cPanel Node.js application environment:
- `NODE_ENV=production`
- `MYSQL_HOST`
- `MYSQL_PORT`
- `MYSQL_DATABASE`
- `MYSQL_USER`
- `MYSQL_PASSWORD`
- `SESSION_SECRET`
- `APP_URL`
- `TRUST_PROXY=1`
- `DB_POOL_SIZE=5`
- `OWNER_USER`
- `OWNER_EMAIL`
- `OWNER_PASSWORD`

Optional SMTP variables can be added if email delivery is required.

## Install and start
From the application root:

```bash
npm install --omit=dev
```

Then restart the Node.js application from cPanel/Application Manager.

## First smoke test
1. Open the public HTTPS domain.
2. Check `/api/health`.
3. Check `/api/status`.
4. Sign in with the primary owner account and confirm its role is `owner`.
5. Confirm the admin dashboard loads.
6. Test one image upload if uploads are enabled.
7. Confirm a user registration/login/logout flow.

## MySQL migration safety
- [ ] For a fresh database, configure MySQL environment variables and let the application create its base schema on startup.
- [ ] For a clean test database, review migrations `001`–`009` in numeric order; `001/002` are reconstructed baselines and have not been executed against the host MySQL version. Never run all migrations blindly against an existing database.
- [ ] Back up the database and inspect the current schema before applying supplemental migration SQL. Do not run every migration blindly.
- [ ] Migrations `014_incentive_grant_source_links.sql` and `015_incentive_reward_configuration.sql` are one-time supplemental SQL only; current startup schema already ensures these columns/indexes. Do not execute them manually on a fresh install or after startup has created the objects.

## Important deployment limitation
This release does not contain a real `package-lock.json` because npm registry access was unavailable during packaging. Do not run `npm ci` with this bundle. Generate a real lockfile in a networked development/CI environment first if reproducible `npm ci` installs are required.

## Final data/SEO checks
- [ ] Confirm account deletion removes personal activity, support data and user-owned uploads.
- [ ] Confirm historical orders are anonymized after account deletion.
- [ ] Confirm deleting a game/pack cleans dependent reviews, ratings, favorites/recent views and broken-link reports.
- [ ] Open `/robots.txt` and verify it contains the real `APP_URL` sitemap URL.
- [ ] Open `/sitemap.xml` and verify its `<loc>` uses the real HTTPS domain.
- [ ] Verify PWA icons load at `/assets/images/icon-192.png` and `/assets/images/icon-512.png`.
- [ ] For an existing/legacy MySQL database, run `migrations/006_remove_oversized_games_search_index.sql` and confirm `idx_games_search` is absent.


## Rubika Bot (optional)
- [ ] Set `RUBIKA_BOT_TOKEN`, `RUBIKA_WEBHOOK_SECRET`, and `RUBIKA_ADMIN_IDS` in cPanel environment variables.
- [ ] Confirm `APP_URL` is the public HTTPS domain.
- [ ] Run `npm run verify:rubika`; confirm the checker passes without printing secret values.
- [ ] Restart the Node.js application so bot tables and queue worker initialize.
- [ ] Run `npm run rubika:webhook` from the project directory.
- [ ] Run `npm test` and `npm run test:rubika`, then send `/start` to the live bot.
- [ ] Run a controlled low-value/test payment through `/buy` and confirm the official ZarinPal callback updates the order; do not mark orders paid manually during this test.
- [ ] Verify a queue row reaches `done` in `rubika_bot_queue`; investigate any row with status `failed`.
- [ ] Test account linking only in a private chat, ticket creation, user reply, and admin reply.
- [ ] Keep `RUBIKA_ADMIN_IDS` restricted to approved sender IDs whose linked website account has the active `admin` role.

- [ ] Review `FINAL_AUDIT_V19.md`; note that automated tests in the development environment use mocks and do not replace live Zenit/Rubika/ZarinPal checks.


## Telegram Bot (optional second messenger)
- [ ] Set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (32–256 allowed characters), and `TELEGRAM_ADMIN_IDS` in cPanel environment variables.
- [ ] Run `npm run verify:telegram` and confirm no secret values are printed.
- [ ] Restart the application after environment changes.
- [ ] Run `npm run telegram:webhook` after the public HTTPS domain is active.
- [ ] Send `/start`, test `/games` and `/packs`, and verify only private chats are processed.
- [ ] Generate a link code from the authenticated website profile, connect with `/link CODE`, and test `/unlink`.
- [ ] Test `/buy PACK_ID` with a controlled test pack and verify the payment URL comes from the existing ZarinPal service; never mark an order paid manually.
- [ ] Test `/newticket` and confirm the ticket is created only once if Telegram retries an update.
- [ ] Verify notifications reach linked Telegram users and respect site notification preferences.
- [ ] Keep `TELEGRAM_ADMIN_IDS` restricted to approved numeric sender IDs whose linked website account has active admin role.


## V37 offline production-config check
- [ ] Run `npm run verify:production-config` after setting production environment variables.
- [ ] Confirm no secret values are printed in logs.
- [ ] Fix every `[FAIL]`; resolve the ZarinPal warning before enabling live purchases.
- [ ] Run `npm test` and `npm run audit:offline` again before upload.


## Migration baseline check (2026-10-22)
- [ ] `001_users.sql` and `002_user_interactions.sql` are present and satisfy the table prerequisites of migration 003. They are reconstructed from the current runtime schema, not recovered historical files.
- [ ] Confirm the database is fresh or legacy before selecting any SQL migration. Migration 006 is only needed if the oversized legacy `idx_games_search` exists.

## Stage 291–292 analytics and access-control addendum
- [ ] The current source contains migrations `001`–`031`; inspect the exact target schema and migration history before any upgrade. Do not replay the full migration directory blindly against an existing database.
- [ ] Migrations `029_blue_badge_plan_versions.sql`, `030_vip_plan_versions_and_grant_snapshots.sql`, and `031_analytics_query_indexes.sql` are included in the current offline source. Confirm the startup schema has created the corresponding tables/columns/indexes before considering supplemental SQL; do not manually replay them without checking object existence and the project's migration procedure.
- [ ] Before the first production migration, take a verified database backup and retain a tested restore copy. Record the schema version and row counts for users, orders, grants, incentive participations, reward ledger, badge requests, and audit logs.
- [ ] On the real MySQL/MariaDB version, verify session/database timezone behavior against UTC boundaries. The analytics API currently reports `database_timezone_verified=false`; do not change that flag without a real integration check.
- [ ] Run `EXPLAIN` for the Stage 291 analytics queries on representative production-like data and record chosen indexes and query latency. Static index alignment is not a substitute for this check.
- [ ] Confirm that only the owner can access `/api/analytics/summary`, `/api/admin/audit`, owner dashboard, backup/restore, user/role management, and sensitive site controls. Test direct API calls as an ordinary admin, not only hidden UI tabs.
- [ ] Confirm admin permissions are granted individually and tested server-side for each route. Hiding a tab is not an authorization control.
- [ ] Verify audit rows contain actor, action, entity, metadata, and timestamp; confirm owner UI displays the `metadata` field and HTML-escapes it.
- [ ] Analytics event ingestion is allowlisted and metadata is sanitized. Do not interpret uninstrumented event types as collected engagement data; current automatic page-view instrumentation is limited.
- [ ] Verify that free VIP activations are not reported as paid sales/revenue and that cancelled/rejected orders are labelled consistently.

## Stage 294 backup coverage
- [ ] Confirm `BACKUP_TABLES` covers every table declared by the current runtime schema before adding or removing a database table.
- [ ] The current backup allowlist includes `free_content`; if a legacy archive lacks that key, restore preserves the current `free_content` rows rather than clearing the table.
- [ ] Keep the backup/restore table-coverage contract test enabled so a newly created runtime table cannot silently be omitted from backup and restore.
