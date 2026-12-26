# GALAXY STUDIO — Production on cPanel + Node.js + LiteSpeed + MySQL

این بسته مخصوص هاست Node.js زنیت با **cPanel + LiteSpeed + MySQL** آماده شده است. Render برای اجرای Production این نسخه لازم نیست.

## 1) پیش‌نیازهای هاست

- Node.js 20 یا بالاتر
- cPanel / Application Manager
- LiteSpeed / Passenger
- MySQL 8 یا نسخه سازگار
- HTTPS فعال با Let's Encrypt
- دسترسی نوشتن برنامه به `uploads/`

## 2) ساخت دیتابیس

در cPanel → **MySQL Databases** یا **MySQL Database Wizard**:

1. یک دیتابیس بسازید.
2. یک User بسازید.
3. User را به دیتابیس با **ALL PRIVILEGES** متصل کنید.
4. نام واقعی دیتابیس و کاربر cPanel معمولاً با پیشوند حساب ساخته می‌شود؛ همان نام واقعی را در Environment Variables وارد کنید.

این پلن یک دیتابیس دارد و برای GALAXY STUDIO کافی است.

## 3) ساخت Node.js Application

در cPanel → **Setup Node.js App / Application Manager**:

- Node.js version: `20` یا بالاتر
- Application mode: `Production`
- Application root: پوشه پروژه، مثلاً `GALAXY STUDIO`
- Application URL: دامنه اصلی سایت
- Startup file: `server.js`

اگر cPanel گزینه Passenger/LiteSpeed را نشان می‌دهد، همان Application را فعال نگه دارید. برنامه خودش از `process.env.PORT` استفاده می‌کند.

## 4) نصب Dependencies

پس از Upload پروژه، در Terminal/SSH داخل Application Root اجرا کنید:

```bash
npm install --omit=dev
```

سپس در Application Manager گزینه **Restart** را بزنید.

## 5) Environment Variables

این متغیرها را در Application Manager قرار دهید:

```text
NODE_ENV=production
MYSQL_HOST=localhost
MYSQL_PORT=3306
MYSQL_DATABASE=نام_واقعی_دیتابیس
MYSQL_USER=نام_واقعی_کاربر
MYSQL_PASSWORD=رمز_کاربر
SESSION_SECRET=یک_رشته_تصادفی_طولانی
APP_URL=https://دامنه-واقعی-سایت
TRUST_PROXY=1
DB_POOL_SIZE=5
BACKUP_MIN_FREE_BYTES=134217728
# Optional persistent paths outside the application/public web root
UPLOAD_DIR=/home/ACCOUNT/gametroll-data/uploads
BACKUP_DIR=/home/ACCOUNT/gametroll-data/backups
```

برای SMTP در صورت نیاز:

```text
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
MAIL_FROM=
```

**SESSION_SECRET و رمز دیتابیس را داخل فایل‌های عمومی پروژه قرار ندهید.**

## 6) HTTPS و LiteSpeed

SSL رایگان Let's Encrypt را برای دامنه فعال کنید. سایت را فقط با HTTPS باز کنید. احراز هویت برنامه با Bearer Token انجام می‌شود؛ HTTPS برای محافظت از رمز عبور و Token در مسیر انتقال الزامی است.

`TRUST_PROXY=1` برای سناریوی معمول LiteSpeed/Passenger تنظیم شده است. اگر پشتیبانی هاست ساختار Proxy متفاوتی اعلام کرد، فقط همین مقدار را طبق مستندات هاست تغییر دهید.

## 7) Uploadها

پوشه زیر باید وجود داشته باشد و برنامه اجازه نوشتن در آن را داشته باشد:

```text
uploads/
```

اگر پوشه وجود ندارد، ایجادش کنید. دسترسی را بی‌دلیل 777 نکنید؛ Permission استاندارد کاربر Application کافی است.

## 8) دیتابیس در اولین اجرا

در حالت MySQL، برنامه هنگام Startup جدول‌های موردنیاز را با `CREATE TABLE IF NOT EXISTS` آماده می‌کند. قبل از اجرای Production، یک Backup از دیتابیس بگیرید.

برای نصب/ارتقای Schema کامل نیز فایل‌های زیر در پروژه هستند:

- `migrations/001_users.sql` — ساخت جدول پایهٔ کاربران برای نصب تازه
- `migrations/002_user_interactions.sql` — ساخت جدول‌های favorites/tickets/notifications/ratings/reviews موردنیاز مرحلهٔ 003
- `migrations/003_mysql_complete_schema.sql`
- `migrations/004_performance_indexes.sql`
- `migrations/005_gaming_profile.sql`
- `migrations/006_remove_oversized_games_search_index.sql` — فقط برای دیتابیس‌های قدیمی که هنوز `idx_games_search` را دارند
- `migrations/007_zarinpal_payment.sql` — افزودن فیلدهای پرداخت زرین‌پال به دیتابیس‌های موجود
- `migrations/008_delivery_verification.sql` — افزودن فیلدهای تأیید و تحویل سفارش
- `migrations/009_analytics_push_images.sql` — جدول رویدادهای تحلیلی، اشتراک Push و ستون‌های تصویر
- `migrations/010_vip_badges_admin_permissions.sql` — زیرساخت طرح‌ها و اعطای VIP، نشان آبی، درخواست تأیید و مجوزهای مستقل مدیران
- `migrations/011_content_vip_access.sql` — افزودن سطح دسترسی محتوا؛ تمام محتوای فعلی به‌صورت پیش‌فرض عمومی می‌ماند
- `migrations/012_general_incentive_campaigns.sql` — طرح‌های تشویقی عمومی و مشارکت کاربران
- `migrations/013_incentive_reward_grant_ledger.sql` — دفتر idempotency پاداش؛ فقط زیرساخت است و خودکار VIP/نشان آبی اعطا نمی‌کند
- `migrations/014_incentive_grant_source_links.sql` — ستون‌های پیوند مشارکت به گرنت‌های VIP/نشان آبی و شاخص‌های یکتا؛ برای دیتابیس‌های موجود، فقط پس از بررسی Schema و پیش از اجرای دستی اعمال شود.
- `migrations/015_incentive_reward_configuration.sql` — ستون تنظیمات پاداش طرح‌های تشویقی؛ برای دیتابیس‌های موجود، فقط در صورت نبود ستون و پس از بررسی Schema اعمال شود.
- `migrations/016_free_content_catalogue.sql` — جدول مستقل کاتالوگ محتوای رایگان؛ در نصب تازه schema runtime آن را ایجاد می‌کند و در دیتابیس موجود قبل از هر SQL دستی Backup و بررسی Schema لازم است.
- `migrations/017_vip_plan_pricing.sql` — افزودن قیمت هر طرح VIP به تومان؛ در راه‌اندازی فعلی برنامه ستون به‌صورت خودکار ایجاد می‌شود، بنابراین SQL دستی فقط پس از Backup و بررسی Schema دیتابیس موجود انجام شود.
- `migrations/018_pack_ownership_and_private_downloads.sql` — مالکیت دائمی پک، ارتباط چندبه‌چند آموزش و پک، و لینک‌های خصوصی دانلود بازی؛ فقط پس از Backup و بررسی Schema اجرا شود. Runtime نیز ساختارهای لازم را در راه‌اندازی ایجاد می‌کند.
- `migrations/019_pack_content_entitlements.sql` — حفظ دسترسی محتوای بازی/آموزش پس از حذف یا انتقال از پک و ستون سیاست دسترسی بازی؛ پیش از اجرای دستی Backup بگیرید و Schema را بررسی کنید.
- `migrations/020_pack_checkout_lookup_index.sql` — ایندکس جست‌وجوی سفارش پرداخت‌نشدهٔ پک؛ قبل از اجرای دستی در دیتابیس موجود، وجود ایندکس معادل را بررسی کنید.
- `migrations/021_private_tutorial_downloads.sql` — افزودن `private_url` به جدول آموزش در صورت نبود ستون.
- `migrations/022_user_history_pagination_indexes.sql` — ایندکس‌های مرکب تاریخچه سفارش‌ها، تیکت‌ها و دیدگاه‌ها؛ وجود ایندکس معادل را بررسی می‌کند تا از ساخت ایندکس تکراری جلوگیری شود. برای دیتابیس موجود قبل از اجرای SQL دستی Backup بگیرید.
- `migrations/023_incentive_request_and_claim_workflow.sql` — تنظیم سه‌مرحله‌ای درخواست/بررسی/دریافت پاداش و ثبت تاریخچهٔ تصمیم‌ها؛ پیش از اجرا Backup بگیرید.
- `migrations/024_incentive_reward_event_history.sql` — تاریخچهٔ append-only رویدادهای مشارکت و پاداش؛ جدول و ایندکس تاریخچه را می‌سازد.
- `migrations/025_incentive_participation_config_snapshots.sql` — snapshot تنظیمات طرح در زمان مشارکت؛ برای مشارکت‌های قدیمی، backfill از تنظیمات فعلی طرح است و لزوماً تاریخچهٔ واقعی گذشته را بازسازی نمی‌کند.
- `migrations/026_vip_purchase_orders.sql` — سفارش‌های خرید/تمدید VIP، snapshot شرایط و ایندکس یکتای grant هر سفارش؛ قبل از اجرا Backup و duplicate audit لازم است.
- `migrations/027_notification_event_idempotency.sql` — event key یکتا برای جلوگیری از اعلان تکراری؛ پیش از افزودن unique index، داده‌های تکراری event_key را بررسی کنید.
- `migrations/028_blue_badge_lifecycle_events.sql` — پیوند درخواست/اعطا، کلید درخواست در انتظار و تاریخچهٔ چرخهٔ نشان آبی؛ داده‌های pending تکراری را migration با حفظ قدیمی‌ترین درخواست supersede می‌کند.
- `migrations/029_blue_badge_plan_versions.sql` — نسخه‌بندی طرح نشان آبی و snapshot درخواست‌ها/اعطاهای قبلی.
- `migrations/030_vip_plan_versions_and_grant_snapshots.sql` — نسخه‌بندی طرح VIP و snapshot مجوزهای هر grant.
- `migrations/031_analytics_query_indexes.sql` — ایندکس‌های گزارش‌گیری بازه‌ای برای analytics، orders و incentive reward events.
- `migrations/032_club_economy_foundation.sql` — جداول پایهٔ Club شامل XP، Coins، ledger، قواعد سطح، خانوادهٔ نشان و فروشگاه؛ آستانه‌های سطح عمداً نهایی/فعال نشده‌اند.
- `migrations/033_club_store_item_scheduling.sql` — زمان‌بندی انتشار/انقضای کالاهای فروشگاه Club.
- `migrations/034_incentive_plan_participant_limit.sql` — سقف مشارکت‌کنندگان طرح‌های تشویقی.
- `migrations/035_incentive_plan_reward_cap.sql` — سقف پاداش طرح تشویقی.
- `migrations/036_incentive_plan_media_image.sql` — تصویر رسانه‌ای طرح تشویقی.
- `migrations/037_club_store_purchase_reservations.sql` — رزرو اتمیک خرید فروشگاه Club برای جلوگیری از oversell و رقابت هم‌زمان.
- `migrations/038_club_events.sql` — جداول رویدادهای رسمی باشگاه و ثبت‌نام اعضا، با ظرفیت و وضعیت قابل پیگیری؛ رویدادها به‌جای حذف آرشیو می‌شوند.
- `migrations/039_club_level_history.sql` — تاریخچه append-only تغییر سطح کاربر و ثبت تغییر سطح ناشی از پاداش XP یا بازتنظیم قوانین توسط مالک.

**هشدار مهاجرت‌های ۰۱۴ و ۰۱۵:** راه‌اندازی فعلی برنامه این ستون‌ها و شاخص‌های مربوط را به‌صورت سازگار ایجاد/بررسی می‌کند. در نصب تازه، اجازه دهید برنامه Schema را بسازد و این دو SQL را دستی اجرا نکنید. در دیتابیس موجود نیز پیش از اجرای SQL دستی، Backup بگیرید و وجود ستون‌ها/شاخص‌ها را بررسی کنید؛ این دو فایل SQL به‌صورت عمومی قابل اجرای مجدد نیستند و اجرای دوبارهٔ `ALTER TABLE ADD COLUMN` یا `CREATE INDEX` می‌تواند خطای duplicate ایجاد کند.

## 9) Backup
از JetBackup و Backup روزانه هاست استفاده کنید و برای دیتابیس و فایل‌های Upload یک نسخه مستقل نیز نگه دارید.


## Initial Admin Account

For a fresh installation, set these environment variables before the first startup so the application can create the initial administrator when no admin account exists:

- `OWNER_USER` — primary site-owner username (set it to the existing initial admin username to promote that account)
- `OWNER_EMAIL` — owner email for password recovery
- `OWNER_PASSWORD` — strong unique initial owner password
- `ADMIN_*` variables are legacy fallbacks only when `OWNER_*` are omitted

After the first successful startup, keep the password secret and change it through the normal account/password controls if supported by the deployment policy. Do not commit these values to Git or place them in public files.


## Authentication Transport

The current application uses a server-side session token sent by the frontend as `Authorization: Bearer <token>`. It is not dependent on an application session cookie for normal authentication. HTTPS is still required in production to protect credentials and tokens in transit.

## SEO and PWA runtime behavior
`robots.txt` and `sitemap.xml` are generated by the Node application from the required `APP_URL` environment variable. Do not replace them with a hard-coded production domain. The PWA manifest uses `/assets/images/icon-192.png` and `/assets/images/icon-512.png`.

## Account deletion behavior
Account deletion revokes active sessions, removes personal activity/support data and user-owned uploads. Historical orders are retained only as anonymized records when required for operational/accounting history. Audit records are anonymized instead of being removed.

## Optional Rubika Bot

برای افزودن ربات روبیکا به همین برنامه، راهنمای `RUBIKA_BOT_SETUP.md` را دنبال کنید. تنظیمات ربات اختیاری است؛ اگر `RUBIKA_BOT_TOKEN` و `RUBIKA_WEBHOOK_SECRET` تعریف نشوند، مسیر وب‌هوک فعال نمی‌شود. برای ثبت وب‌هوک، دامنه باید HTTPS عمومی داشته باشد و پس از تنظیم متغیرها دستور `npm run rubika:webhook` را از Terminal/SSH اجرا کنید. توکن و راز وب‌هوک را در Repository قرار ندهید.


## بررسی تنظیمات ربات روبیکا پیش از ثبت وب‌هوک
پس از تنظیم متغیرهای محیطی در cPanel، از Terminal/SSH در پوشهٔ برنامه اجرا کن:

```bash
npm run verify:rubika
```

این فرمان وجود متغیرها، HTTPS بودن `APP_URL`، طول راز وب‌هوک، شناسه‌های مدیر تکراری و طول `SESSION_SECRET` در محیط تولید را بررسی می‌کند. مقدار توکن و راز را چاپ نمی‌کند و به سرویس‌های خارجی وصل نمی‌شود. پس از موفقیت، وب‌هوک را با `npm run rubika:webhook` ثبت کن.

## Installation reproducibility and verification notes (V28)

- This ZIP intentionally does **not** include `package-lock.json`; a genuine lockfile could not be generated because npm registry metadata was not available in the packaging environment. Do not run `npm ci` with this package as-is. On the cPanel Terminal/SSH, run `npm install --omit=dev` and confirm it exits successfully before restarting the application.
- If dependency installation times out or fails, do not assume the app is installed. Capture the final npm error lines and ask the host whether outbound access to `registry.npmjs.org` is allowed; do not upload a fabricated lockfile.
- `npm run verify:cpanel` is a **live HTTP check**, not an offline syntax checker. Set `APP_URL` to the real public HTTPS domain first; it requests `/api/health` and `/api/status`. Run it only after the app is deployed and restarted.
- `npm run check:mysql` requires dependencies to have been installed first and valid MySQL environment variables. A missing `mysql2` error before installation does not by itself prove a source-code defect.
- `npm run verify:production-config` rejects placeholder owner email domains, incomplete SMTP/VAPID pairs, invalid SMTP port/secure values, invalid ZarinPal currency/sandbox settings, and placeholder merchant IDs. It also warns when SMTP is absent (password-reset email will not be delivered) or VAPID keys are absent (browser push is disabled).
- `npm run verify:rubika` checks required environment configuration without printing token/secret values. It will correctly fail until the bot token, webhook secret, public HTTPS `APP_URL`, and authorized `RUBIKA_ADMIN_IDS` are configured. Add the ZarinPal merchant ID before expecting real payment links.
- No real cPanel, MySQL, Rubika webhook, SMTP delivery, Push delivery, or ZarinPal transaction was tested as part of this offline review.

## MySQL push-subscription index compatibility (V29)

The push subscription table stores the full browser endpoint in `endpoint`, but uniqueness is enforced through its SHA-256 `endpoint_hash` column. This avoids trying to create a unique utf8mb4 index over a 2000-character URL, which can exceed MySQL/InnoDB index key limits. Startup backfills the hash for existing rows before ensuring the unique index.

## Migration 009 repeatability (V30)

Migration `009_analytics_push_images.sql` checks for the analytics index before creating it, so re-running the migration does not fail merely because `idx_analytics_event_date` already exists. Migration `010_vip_badges_admin_permissions.sql` adds access-control tables, and `011_content_vip_access.sql` adds content access classification. Back up the database before applying migrations to an existing installation. Existing content remains public until the owner explicitly marks an item as VIP.


## Migration 009 compatibility note (V31)

Migration 009 checks column existence through `information_schema.columns` before adding `optimized_webp`, `optimized_avif`, and `endpoint_hash`. The push endpoint index check accepts only a unique index. The migration has been syntax-reviewed offline, but it still must be executed against the actual MySQL version provided by the host before production use.

## MySQL identifier compatibility note (V32)
The `key` column in `site_status` and `site_settings` is quoted in schema definitions and status queries to avoid ambiguity with MySQL's `KEY` keyword. V32 adds an offline regression check for these SQL fragments. Live validation against the host-provided MySQL version remains required.

## Ticket status normalization (V33)
Legacy `resolved` tickets are mapped to `closed`, not `investigating`, so routine application restarts do not reopen previously resolved tickets. The offline regression check runs as part of `npm test`.


## Telegram bot (optional second messenger)
- The project includes a separate Telegram adapter in `telegram-bot.js`; it uses the same website services and MySQL database as the site and Rubika bot.
- Set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (32–256 characters containing only letters, numbers, `_` or `-`) and `TELEGRAM_ADMIN_IDS` in the server environment. Never commit real tokens.
- After the public domain uses HTTPS, run `npm run telegram:webhook` from the app environment. The script registers `/api/telegram/webhook` with Telegram's official `secret_token` header verification.
- Supported first-release commands: `/start`, `/help`, `/games`, `/packs`, `/link`, `/unlink`, `/account`, `/orders`, `/buy`, `/newticket`, plus allowlisted admin read-only `/adminusers` and `/admincontent`.
- Linking codes are single-use and expire after 10 minutes. Buying creates a pending order through the shared order/payment service; the bot cannot mark orders paid. Payment is confirmed only by the existing ZarinPal callback.
- Telegram notifications share the site's order/support notification preferences. Telegram integration must be tested with a real token and webhook after deployment; offline tests do not prove live delivery.


### Schema checker
After the application has started successfully at least once (so optional Rubika/Telegram tables have been created), run `npm run check:mysql` with the same MySQL environment variables. It checks required tables and the oversized legacy search index. It does not execute migrations or alter the database.


## V35 MySQL repeat-startup fix
The startup path classifies duplicate-index and duplicate-column errors using MySQL error codes/numbers and case-insensitive messages. This prevents existing schema objects from being mistaken for fatal startup failures on subsequent restarts. A real MySQL/MariaDB host test is still required.

## V36 offline audit helper
Before deployment, run `npm run audit:offline` from a Node.js environment. It checks required project files, JavaScript syntax, JSON configuration files, static HTML IDs/local references, and reports missing `package-lock.json`/`node_modules`. After installing production dependencies and setting test-database credentials, run `npm run check:mysql` to check required tables, critical authentication/payment/moderation columns, selected indexes, utf8mb4 charset, and the legacy oversized game-search index. Neither command connects to cPanel, Rubika, Telegram, or ZarinPal; the MySQL checker requires a reachable database and installed `mysql2` dependency.


## Production configuration pre-check (V37 / version 17.7.0)
Before starting the app for the first time, set the environment variables in cPanel and run:

```bash
npm run verify:production-config
```

This local checker validates required production settings, a public HTTPS `APP_URL`, MySQL connection configuration, the initial admin account, session-secret length, proxy/pool settings, and whether bot configuration is complete. It rejects common placeholder values and example-only domains, while allowing `MYSQL_URL` to use `localhost` as a database host. It never prints secret values and does not contact any external service. A missing `ZARINPAL_MERCHANT_ID` is a warning because online payments will not start until it is configured. This checker does not prove that MySQL credentials work or that the host is reachable.


## Migration ordering clarification (updated 2026-10-22)
- `001_users.sql` and `002_user_interactions.sql` are reconstructed baseline migrations derived from the current runtime schema; they supply the prerequisite tables expected by migration 003, but are not recovered historical source files.
- For a clean test database, review and execute migrations in numeric order 001–009, then verify the resulting schema. This SQL sequence has not yet been executed against the host MySQL version.
- For an existing database, do not blindly execute every migration. Take a verified backup, compare the current schema/data, and apply only the required changes. Runtime schema initialization remains available during normal application startup.

For owner protection, password recovery, and backup limitations, see `OWNER_SECURITY_RECOVERY_FA.md`.


### VIP content classification (17.9.22)

The owner-only endpoint `PATCH /api/admin/access/content/:type/:id` accepts `{"access_level":"vip"}` or `{"access_level":"public"}`. Supported types: `games`, `packs`, `news`, `tutorials`. Use a valid owner session and JSON request body. Public content behavior is unchanged by default.


## 10) بکاپ خصوصی و فایل‌های دانلودی

- مسیرهای اختیاری `UPLOAD_DIR` و `BACKUP_DIR` اجازه می‌دهند داده‌های ماندگار از پوشه کد جدا شوند. مقدار نمونه `/home/ACCOUNT/...` را با مسیر واقعی حساب جایگزین کنید؛ این مسیرها نباید داخل Document Root عمومی باشند. پوشه `BACKUP_DIR` برای بکاپ دیتابیس است و نباید static یا Document Root عمومی شود. اگر امکان دارد Application Root را خارج از `public_html` نگه دارید. اگر ساختار هاست برنامه را داخل Document Root قرار می‌دهد، از پشتیبانی بخواهید دسترسی HTTP مستقیم به `backups/`، فایل‌های `.env` و فایل‌های داخلی برنامه را مسدود کند.
- برنامه فقط مسیرهای مشخص `/assets/` و `/uploads/` را به‌صورت static ارائه می‌کند؛ با این حال تنظیمات مستقیم LiteSpeed/Apache باید جداگانه بررسی شوند، چون می‌توانند مستقل از Express فایل ارائه کنند.
- `uploads/` فقط برای تصویر/رسانه‌های مجاز فعلی است؛ فایل‌های پولی، آرشیو بازی و فایل‌های خصوصی دانلود را در آن قرار ندهید. در کاتالوگ محتوای رایگان نیز لینک دریافت باید HTTPS خارجی باشد؛ مسیر `/uploads/` فقط برای تصویر بندانگشتی مجاز است، نه فایل دانلود.
- تحویل خصوصی فایل در نسخهٔ فعلی از endpointهای احراز هویت‌شده انجام می‌شود: `GET /api/games/:id/downloads/:downloadId` برای دانلودهای بازی و `GET /api/tutorials/:id/download` برای آموزش. APIهای کاتالوگ فقط وضعیت/شناسهٔ دسترسی را می‌دهند و `private_url` ذخیره‌شده را به مرورگر برنمی‌گردانند؛ فایل از سمت سرور stream می‌شود.
- `private-download.js` فقط HTTPS را می‌پذیرد، مقصد DNS را از نظر IP عمومی بررسی می‌کند، redirectها را محدود می‌کند و پاسخ را به‌صورت attachment/no-store می‌فرستد. مالکیت پک به‌تنهایی کافی نیست؛ مجوز VIP و سایر محدودیت‌های محتوا نیز سمت سرور بررسی می‌شوند.
- پیش از Production، دسترسی مستقیم HTTP به مسیرهای Upload/Backup و فایل‌های داخلی را در LiteSpeed/cPanel بررسی کنید و endpointهای دانلود را روی MySQL و مرورگر واقعی آزمایش کنید. این کنترل‌های محیط واقعی هنوز انجام نشده‌اند.
- بکاپ‌های داخل همان حساب هاست جای نسخه مستقل را نمی‌گیرند؛ از JetBackup و یک نسخه رمزگذاری‌شده خارج از حساب میزبانی استفاده کنید.


## Migration 020 — pack checkout lookup index

For existing MySQL/MariaDB databases, run `migrations/020_pack_checkout_lookup_index.sql` once after the earlier migrations. The migration checks `information_schema.statistics` and is safe to rerun. The runtime schema also declares `idx_orders_pack_checkout` for fresh installations.


## Stage 259 — بررسی ایندکس‌های تاریخچهٔ کاربر و تأیید واقعی EXPLAIN

مهاجرت `023_incentive_request_and_claim_workflow.sql` ستون‌های سازگاری گردش‌کار درخواست و دریافت پاداش را اضافه می‌کند؛ طرح‌های قبلی با مقدار پیش‌فرض خودکار حفظ می‌شوند.

مهاجرت `022_user_history_pagination_indexes.sql` در صورت نبود ایندکس معادل، ایندکس‌های `(user_id, created_at)` را برای `orders`، `tickets` و `reviews` می‌سازد. ممیزی آفلاین فقط وجود کوئری‌ها و مهاجرت را بررسی می‌کند؛ اثبات استفاده از ایندکس نیازمند دیتابیس واقعی است. پس از ساخت Backup، اعمال مهاجرت‌های موردنیاز و وجود دادهٔ نماینده، این نمونه‌ها را در phpMyAdmin یا MySQL اجرا و خروجی را نگه دارید:

```sql
EXPLAIN SELECT * FROM orders WHERE user_id = 'EXISTING_USER_ID' ORDER BY created_at DESC LIMIT 50 OFFSET 0;
EXPLAIN SELECT * FROM tickets WHERE user_id = 'EXISTING_USER_ID' ORDER BY created_at DESC LIMIT 50 OFFSET 0;
EXPLAIN SELECT * FROM reviews WHERE user_id = 'EXISTING_USER_ID' ORDER BY created_at DESC LIMIT 50 OFFSET 0;
EXPLAIN SELECT id FROM orders WHERE user_id = 'EXISTING_USER_ID' AND item_type = 'pack' AND item_id = 'EXISTING_PACK_ID' AND status = 'pending' ORDER BY created_at DESC LIMIT 1;
EXPLAIN SELECT g.id FROM games g JOIN favorites f ON f.game_id = g.id WHERE f.user_id = 'EXISTING_USER_ID' ORDER BY f.created_at DESC;
```

مقادیر نمونه را با شناسه‌های موجود در دیتابیس خود جایگزین کنید. نتیجهٔ `EXPLAIN` باید با توجه به `key`، `type`، `rows` و `Extra` ارزیابی شود؛ صرف وجود ایندکس به معنی انتخاب آن توسط بهینه‌ساز نیست. این فرمان‌ها هنوز روی هاست واقعی اجرا نشده‌اند.

## Stage 271–273 — incentive/VIP workflow and delegated permissions

Migration `023_incentive_request_and_claim_workflow.sql` is additive and checks `information_schema` before adding each column/index. It is safe if the runtime compatibility initializer has already created these fields. Back up the production database before applying it. Existing incentive plans retain `automatic` request and issuance defaults.

The owner may assign these administrator permissions independently: `incentive:submit`, `incentive:requests:review`, `incentive:manage`, `vip:manage`, and `vip:grant`. An admin without the exact permission is denied by the server-side permission mapper. Admin management, owner settings, and blue-badge plan/grant management remain owner-only.

VIP plan price is not proof of payment. Do not grant paid VIP from a browser form or admin approval. Paid VIP must continue through the configured server-verified payment callback; direct VIP grants are a separately authorized gift path.


## Stage 274 — append-only incentive reward history

Migration `024_incentive_reward_event_history.sql` creates the append-only `incentive_reward_events` table and its participation/time index. It records enrollment, automatic eligibility, completion submission, reward request, reviewer decisions, Claim, automatic grant, delivery, expiry and grant failures. The table is included in backups/restores and is removed with the related participation when a user deletes their account. Reviewer actor IDs are nulled if the reviewer account is deleted, preserving the event itself.

The event history also records lifecycle changes to an incentive-linked VIP or blue-badge Grant (expiry/revocation). Stage 274 static verification: 461/461 tests passed; 44 required schema tables are present in the runtime declarations; migrations 001–024 have no numbering gaps. These results are offline checks only.

- `migrations/033_club_store_item_scheduling.sql` — افزودن زمان شروع و پایان عرضهٔ محصولات فروشگاه Club؛ ستون‌ها را فقط در صورت نبودن اضافه می‌کند و برای اجرای مجدد امن طراحی شده است. پیش از اجرای دستی روی دیتابیس موجود Backup بگیرید؛ در راه‌اندازی برنامه نیز ستون‌ها به‌صورت سازگار بررسی/ایجاد می‌شوند.
- `migrations/034_incentive_plan_participant_limit.sql` — افزودن سقف مشارکت و شمارندهٔ اتمیک طرح تشویقی؛ مقدار شمارنده از مشارکت‌های قبلی بازسازی می‌شود. فایل ستون‌ها را فقط در صورت نبود اضافه می‌کند؛ پیش از اجرای دستی روی دیتابیس موجود Backup بگیرید. Runtime نیز Schema را سازگار می‌کند.
- `migrations/035_incentive_plan_reward_cap.sql` — افزودن سقف تعداد پاداش و timestamp رزرو هر پاداش؛ شمارنده از پاداش‌های رزروشده/صادرشدهٔ قبلی بازسازی می‌شود. پیش از اجرای دستی روی دیتابیس موجود Backup بگیرید؛ Runtime نیز Schema را سازگار می‌کند.
- `migrations/036_incentive_plan_media_image.sql` — افزودن شناسهٔ تصویر Media Library به طرح تشویقی؛ فقط شناسهٔ تصویر بارگذاری‌شده پذیرفته می‌شود، نه URL دلخواه. قبل از اجرای دستی روی دیتابیس موجود Backup بگیرید؛ Runtime نیز Schema را سازگار می‌کند.
- `migrations/037_club_store_purchase_reservations.sql` — افزودن قفل شمارنده‌ای برای کنترل اتمیک محدودیت خرید و ثبت اینکه سفارش واقعاً از موجودی محدود رزرو کرده است. رکوردهای قدیمی `inventory_reserved=NULL` می‌مانند تا مسیر بازپرداخت سازگار بماند. پیش از اجرای دستی Backup بگیرید؛ Runtime نیز Schema را سازگار می‌کند.
- `migrations/038_club_events.sql` — ایجاد جداول رویداد و ثبت‌نام. در نصب موجود، پیش از اجرای دستی Backup بگیرید؛ Runtime schema نیز جداول را در راه‌اندازی ایجاد می‌کند. ثبت‌نام ظرفیت را در تراکنش کنترل می‌کند و حذف حساب کاربر فقط ثبت‌نام‌های همان کاربر را پاک می‌کند.
- `migrations/039_club_level_history.sql` — جدول تاریخچه تغییر سطح. Runtime نیز جدول را می‌سازد؛ برای نصب موجود قبل از اجرای دستی Backup بگیرید. سوابق فقط append می‌شوند و به‌ازای هر تغییر واقعی سطح ثبت می‌شوند.


## 11) بکاپ ترکیبی و بازیابی
- بکاپ جدید یک ZIP واحد شامل snapshot همهٔ جدول‌های دیتابیس، تمام فایل‌های محلی `uploads/` و manifest دارای SHA-256 است. سقف دادهٔ خام هر bundle برابر 256 MiB است؛ فایل‌های بزرگ‌تر باید قبل از بکاپ بررسی/مدیریت شوند.
- APIهای مالک: `POST /api/admin/backups` برای ساخت، `GET /api/admin/backups` برای فهرست، `GET /api/admin/backups/:id/download` برای دریافت، `POST /api/admin/backups/:id/restore` برای بازیابی با تأیید رمز مالک، و `GET /api/admin/backups/storage` برای مشاهدهٔ فضای آزاد.
- Restore ابتدا فایل‌ها را در staging می‌نویسد، checksum را بررسی می‌کند و یک safety backup از وضعیت جاری می‌سازد؛ سپس با journal و rollback فایل‌ها و دیتابیس را هماهنگ می‌کند. در startup نیز journalهای نیمه‌تمام بازیابی می‌شوند.
- `BACKUP_MIN_FREE_BYTES` فضای آزاد رزروشده را مشخص می‌کند؛ پیش‌فرض 128 MiB است. مقدار را با توجه به فضای واقعی پلن cPanel تنظیم کنید.
- backupهای معتبر فعلاً retention خودکار ندارند و حذف نمی‌شوند؛ چون مدت نگهداری هنوز تعیین نشده است. فایل‌های موقت ثبت‌نشدهٔ قدیمی پس از grace period پاک می‌شوند.
- `BACKUP_DIR` باید خارج از Document Root عمومی باشد و فایل ZIP بکاپ را خارج از حساب هاست نیز نگه دارید. پیش از Production، یک restore آزمایشی روی دیتابیس و فایل‌سیستم test انجام دهید.

## 12) وضعیت Release Gate نسخه 17.9.199
- آزمون کامل آفلاین `npm test` باید پیش از Upload اجرا شود؛ در بستهٔ فعلی 847 آزمون موفق ثبت شده است.
- `npm run audit:offline-release-gate` فقط آمادگی ساختاری را بررسی می‌کند و جایگزین نصب وابستگی‌ها، MySQL واقعی، HTTPS، پرداخت یا تست مرورگر نیست.
- چون registry در محیط بسته‌سازی در دسترس نبود، `package-lock.json` تولید نشده است. فایل lock ساختگی نیست؛ در cPanel Terminal پس از دسترسی به npm registry دستور `npm install --omit=dev` را اجرا و نتیجه را بررسی کنید.
- پیش از فعال‌کردن سایت، همهٔ متغیرهای الزامی `verify:production-config` را در Application Manager قرار دهید. هیچ secret را در ZIP، Git یا پیام عمومی قرار ندهید.
- `npm run verify:cpanel` را فقط پس از Deploy و Restart با `APP_URL` واقعی اجرا کنید.
- Release gate آفلاین نسخهٔ 17.9.199 ساختار را قبول کرده، اما `liveEnvironmentVerified=false` است؛ این نسخه هنوز روی Zenit نصب یا تست نشده است.
