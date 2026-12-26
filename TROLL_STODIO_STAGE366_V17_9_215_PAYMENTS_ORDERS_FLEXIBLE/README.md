# GALAXY STODIO

پلتفرم GALAXY STODIO برای اجرای Production روی **Node.js + cPanel + LiteSpeed + MySQL** آماده شده است.

## وضعیت Production
- Node.js 20+
- MySQL
- cPanel / Passenger
- LiteSpeed
- HTTPS
- Session امن
- Rate limiting و Helmet
- ثبت‌نام، ورود، پروفایل و مدیریت حساب
- بازی‌ها، پک‌ها، اخبار و آموزش‌ها
- جست‌وجو و فیلتر
- علاقه‌مندی‌ها
- امتیاز و بررسی
- سفارش‌ها و تیکت‌ها
- اعلان‌ها
- آپلود تصویر
- Achievement و Gaming Profile
- Recently Viewed
- PWA و Service Worker
- SEO و Accessibility
- Health و Status API

## نصب روی Zenit
راهنمای نصب در `CPANEL_DEPLOYMENT.md` و چک‌لیست تأیید سازگاری هاست پیش از خرید در `BEFORE_PURCHASE_CHECKLIST_FA.md` قرار دارد.

فایل `.env.example` نمونه متغیرهای لازم را مشخص می‌کند.

## دستورات اصلی
```bash
npm install --omit=dev
npm start
```

بررسی دیتابیس:
```bash
npm run check:mysql
```

بررسی سرویس:
```bash
npm run verify:cpanel
```

## Health API
- `/api/health`
- `/api/status`

## Migrationهای MySQL

برای نصب تازهٔ آزمایشی، migrationهای `001` تا `009` را فقط پس از بررسی و به ترتیب عددی اجرا کن؛ فایل‌های `001_users.sql` و `002_user_interactions.sql` به‌عنوان baseline بازسازی‌شده از Schema فعلی runtime اضافه شده‌اند و روی نسخهٔ واقعی MySQL هاست هنوز اجرا نشده‌اند. برای دیتابیس موجود، همهٔ migrationها را کورکورانه اجرا نکن؛ ابتدا Backup قابل‌بازیابی بگیر و Schema/داده‌ها را مقایسه کن. Migration شماره 006 فقط برای دیتابیس قدیمی‌ای لازم است که هنوز ایندکس بزرگ `idx_games_search` را دارد.

## امنیت
در Production باید `SESSION_SECRET` و `APP_URL` تنظیم شوند و اطلاعات حساس داخل Repository قرار نگیرند.

## Backup
برای Production از Backup روزانه هاست و JetBackup استفاده کنید.


### Production Admin Setup
Set `OWNER_USER`, `OWNER_EMAIL`, and `OWNER_PASSWORD` in the cPanel Node.js environment for a fresh deployment. If `OWNER_USER` matches the existing initial admin username, that account is promoted to owner at startup. Keep these secrets out of Git. See `OWNER_SECURITY_RECOVERY_FA.md` for account recovery and backup limitations.

### Production data lifecycle
Account deletion is designed to remove personal activity and anonymize historical order/audit references where retention is required. Deleting games/packs also cleans their dependent user-generated records. SEO endpoints are generated from `APP_URL`, and PWA icons are shipped as exact-size PNG assets.

## Rubika Bot (optional)

این نسخه ماژول ربات روبیکا را با همان دیتابیس سایت اجرا می‌کند؛ دیتابیس جداگانه‌ای برای ربات ساخته نمی‌شود. وب‌هوک در `rubika_bot_queue` ذخیره می‌شود و دفتر `rubika_bot_actions` از تکرار عملیات داخلی هنگام retry جلوگیری می‌کند. ربات می‌تواند پک‌ها را فهرست کند، سفارش بسازد و در صورت تنظیم درگاه از سرویس پرداخت مشترک سایت لینک پرداخت رسمی بگیرد. تأیید پرداخت فقط از callback سایت انجام می‌شود. راهنمای تنظیم در `RUBIKA_BOT_SETUP.md` و ممیزی در `FINAL_AUDIT_V19.md` است. تا وقتی متغیرهای ربات تنظیم نشوند، سایت عادی کار می‌کند و وب‌هوک فعال نخواهد بود. اتصال زندهٔ Rubika/MySQL/ZarinPal باید پس از نصب روی Zenit آزمایش شود.


## Platform scope
This release includes the website, a Rubika bot integration, and a separate first-release Telegram bot adapter. Both adapters use the same website services and MySQL database; they do not create separate content or order databases. Telegram commands currently cover account linking, games/packs, orders/purchase handoff, ticket creation, notifications, and allowlisted read-only admin lookups. Telegram is not yet feature-identical to Rubika for all admin commands. Live Telegram webhook delivery must be tested after deployment.
## وضعیت نسخه V32

در V32 ارجاع‌های ستون `key` در تعریف و کوئری‌های `site_status` و `site_settings` اصلاح شده‌اند. تست آفلاین رگرسیون SQL به `npm test` اضافه شده است. اجرای واقعی MySQL و بررسی نهایی روی cPanel هنوز لازم است.

## وضعیت نسخه V33

در V33، وضعیت قدیمی `resolved` در زمان سازگار‌سازی داده‌ها به `closed` تبدیل می‌شود؛ دیگر تیکت‌های حل‌شده در هر بار راه‌اندازی دوباره به `investigating` برنمی‌گردند. تست رگرسیون این رفتار به `npm test` اضافه شده است.


## وضعیت نسخه V34
در V34 ماژول مستقل تلگرام، مسیر وب‌هوک امن، ثبت وب‌هوک، اتصال یک‌بارمصرف حساب، نمایش بازی‌ها و پک‌ها، سفارش و تحویل لینک پرداخت رسمی، ثبت تیکت و اعلان‌ها اضافه شده است. رابط پروفایل سایت برای ساخت/لغو کد اتصال تلگرام هم اضافه شده. ربات تلگرام در این نسخه هنوز تمام فرمان‌های مدیریتی روبیکا را ندارد؛ این محدودیت در مستندات ثبت شده است.


### Pre-deployment config checker (V37 / version 17.7.0)
Run `npm run verify:production-config` after adding environment variables in cPanel. It checks required production settings locally and does not print secret values or connect to external services. It cannot verify that the database credentials actually work.


### یادداشت نسخه V38
مستندات ترتیب اجرای Migrationها روشن‌تر شده‌اند تا فایل `003` که به جدول‌های پایه وابسته است، به‌اشتباه روی دیتابیس خالی اجرا نشود. کد اجرایی سایت تغییر عملکردی نکرده است.


## نسخه امنیت مالک و مدیریت ادمین‌ها (17.8.0)
- نقش مالک در شروع برنامه یکتا نگه داشته می‌شود؛ نقش‌های تکراری مالک به ادمین تنزل می‌یابند.
- گزارش و گفت‌وگوی خصوصی ادمین با مالک به همراه اعلان و کنترل مالکیت هر گزارش افزوده شد.
- ابزار مدیریت کاربران برای ادمین‌ها فقط روی کاربران عادی عمل می‌کند و اخطار/مسدودی موقت زمان‌دار را ثبت می‌کند.
- پایان مسدودی موقت قبل از ورود بررسی می‌شود و بازیابی پشتیبان نشست‌های منقضی/قدیمی را دوباره فعال نمی‌کند.
- بازیابی پشتیبان قدیمی جدول‌های جدیدی را که در فایل وجود ندارند پاک نمی‌کند.
- آزمون‌های آفلاین و رگرسیون فعلی باید موفق باشند؛ آزمون زنده MySQL، SMTP، پرداخت و هاست cPanel همچنان بعد از استقرار لازم است.

### Backup and owner safety (17.9.0)
Backup creation is all-or-nothing: a table-read failure aborts the backup. Restore validates the complete payload before deleting rows. Keep a separate copy of both database backups and the `uploads` directory outside the hosting account. If multiple owner accounts are detected, production startup stops rather than silently demoting an owner; resolve the roles deliberately in the database before restarting.

## معرفی و ساختار محصول (فارسی)

برای شناخت هویت مجموعه، ساختار موردنظر صفحات و تصمیمات فعلی کاربر، ابتدا سند
`docs/PROJECT_OVERVIEW_FA.md` را مطالعه کنید.

این سند، مرجع توضیحی تصمیمات فعلی محصول است؛ اما وجود یک صفحه یا قابلیت در آن
به معنی پیاده‌سازی‌شدن آن در نسخه فعلی نیست. برای تشخیص وضعیت واقعی، فایل‌های
پروژه، مستندات فنی و تست‌ها را جداگانه بررسی کنید. امکانات تأییدنشده را قطعی
فرض نکنید.
