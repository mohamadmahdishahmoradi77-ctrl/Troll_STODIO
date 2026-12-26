# GALAXY STUDIO — index feature and role-permission audit

Audited source: `GALAXY_STUDIO_V46/index.html`, `server.js`, and `package.json` from the V46 Stage 34 permission revision. This report distinguishes frontend screens from server/database behavior; UI presence alone does not prove live deployment behavior.

## Role policy applied in this revision

- **Owner (site owner / main admin):** full management UI, including administrator accounts, user access, orders, delivery, moderation, reviews, system status, analytics, audit log, backups/restore, and content maintenance.
- **Admin:** can add new games, packs, news, and guides; upload/select images needed for new content; and view/respond to user support tickets. Admins cannot edit or delete existing content, manage user/administrator roles, moderate accounts, inspect orders/delivery, manage reviews, change system settings, inspect analytics/audit data, or access backups.
- **Regular user:** personal profile/account center, favorites/library, orders, support tickets, notifications/preferences, reviews/ratings and other account features available through the user pages.
- **Guest:** public catalog and public pages only; account-specific pages redirect to sign-in.

## Frontend feature map (`index.html`)

| Area | Frontend coverage | Source-of-truth / caveat |
|---|---|---|
| Public site | Home, games, packs, news, guides, search/filter/detail views | Lists are populated from API data; arrays initialize empty and no sample catalog is inserted by this file. |
| Authentication | Sign in, registration, forgot/reset flow, logout/session state | Server validates accounts and sessions; recovery email requires configured mail service. |
| User profile | Profile editing, avatar URL, password/account controls, library/favorites, orders | Private data depends on authenticated API calls. |
| Account center | Notifications, activity/stats, achievements, reviews, preferences, push alerts | Browser permission, VAPID, HTTPS and server configuration required for live push. |
| Support | Create/list tickets, ticket status and replies | Admins can reply/close tickets; server-side access checks remain authoritative. |
| Content admin | Create games, packs, news, guides; select/upload images | Admin can create new records only; owner can edit/delete existing records. |
| Owner controls | Users/admins, moderation, orders, delivery, reviews, image library, status, broken links, reports, analytics, audit and backups | Owner-only APIs enforce sensitive access server-side. |
| Payments/delivery | Pack orders, payment flow/status, delivery requests/status | Requires real cPanel deployment, database, payment credentials and provider callback. |
| Bots/PWA | Rubika/Telegram adapters, service worker, manifest and related runtime files | These are project files outside `index.html`; web UI alone cannot verify deployed webhook/PWA behavior. |

## Backend route families in `server.js`

- Auth/session/profile/account deletion and password reset.
- Public content/search/filter APIs for games, packs, news and tutorials.
- Favorites, recently viewed, ratings, reviews and review reports.
- Orders, payment status/callback, pack ownership and delivery workflow.
- Tickets, ticket messages and broken-link reports.
- Notifications, notification preferences and push subscriptions.
- Admin content CRUD, image upload/library, tickets, orders, delivery, moderation, owner reports, user/administrator management, system status, analytics, audit and backups.
- Public and integration endpoints for health/status, Rubika, Telegram, PWA and supporting services.

## Verification boundary

Static syntax and contract tests can confirm the source contains the expected checks. They do not replace a browser-based role test or a live cPanel + MySQL + HTTPS + payment/push integration test. Before launch, test four separate accounts (guest, user, admin, owner) and verify that direct API requests from an admin to owner-only routes return `403`.
