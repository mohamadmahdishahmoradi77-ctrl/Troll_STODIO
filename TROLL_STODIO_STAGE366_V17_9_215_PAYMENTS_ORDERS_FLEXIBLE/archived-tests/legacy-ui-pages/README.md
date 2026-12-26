# Archived legacy page tests

These tests targeted standalone `admin.html` / `owner.html` UI contracts
that are not part of the current approved HTML surface. The current active
HTML pages are `index.html` and `account.html`.

Files are retained here for historical reference and are excluded from the
active `npm test` glob. This archive is limited to page-specific UI tests;
backend authorization, API, database, payment, download, and security tests
must remain active. Mixed tests must be split so their backend assertions are
not discarded with obsolete page assertions.

Archived on 2026-12-26.

Additional files archived on 2026-12-26 at the project owner's direction:
- `inline-image-error-handling.test.mjs`
- `no-render-fallback.test.mjs`
- `pack-platform-renderer.test.mjs`
- `password-recovery-ui.test.mjs`
- `owner-page-stage92.test.mjs`
- `owner-media-library-stage130.test.mjs`
