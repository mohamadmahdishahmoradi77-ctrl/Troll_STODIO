# گزارش Stage 355 — تاریخچه ارتقای سطح باشگاه

## نسخه
- مبنا: `17.9.203`
- خروجی: `17.9.204`
- Stage: `355`

## هدف
ثبت قابل پیگیری هر تغییر واقعی سطح، هم هنگام دریافت XP از طرح تشویقی و هم هنگام بازتنظیم قوانین ۵۰ سطح توسط مالک.

## فایل‌های تغییرکرده
- `migrations/039_club_level_history.sql`: جدول append-only `club_level_history` با idempotency key یکتا و ایندکس user/time.
- `db.js`: runtime schema و ایندکس تاریخچه سطح.
- `server.js`: ثبت انتقال سطح در تراکنش اعطای XP؛ ثبت تغییر سطح در تراکنش بازتنظیم قوانین مالک؛ endpoint احراز هویت‌شده و صفحه‌بندی‌شده `GET /api/club/level-history`؛ افزودن جدول به Backup/Restore و پاک‌سازی هنگام حذف حساب.
- `club.html`: نمایش تاریخچه سطح در بخش پیشرفت با بارگذاری صفحه‌ای.
- `scripts/check-mysql-schema.mjs`: افزودن جدول/ستون‌ها/ایندکس و unique key به ممیزی MySQL.
- `scripts/audit-migration-safety.mjs`, `CPANEL_DEPLOYMENT.md`, `tests/stage330-mysql-adapter-schema-docs.test.mjs`: پوشش Migration 039.
- `tests/stage355-club-level-history.test.mjs` و به‌روزرسانی قرارداد تست بازتنظیم قوانین Stage 313.
- نسخه: `17.9.204`.

## صحت و امنیت
- تاریخچه فقط در صورت تغییر واقعی `previous_level !== new_level` ثبت می‌شود.
- رویداد اعطای XP با idempotency key متصل به participation است.
- بازتنظیم قوانین مالک در همان تراکنش ذخیره قوانین و با ثبت تغییرات انجام می‌شود.
- endpoint فقط داده‌های user_id نشست جاری را برمی‌گرداند.
- داده‌های تاریخچه برای اصلاح موجودی یا XP استفاده نمی‌شوند و قابل ویرایش کاربر نیستند.
- نشان آبی قبلاً اعطاشده با کاهش سطح ناشی از تغییر قوانین لغو نمی‌شود.

## تست‌های واقعی
- تست‌های متمرکز Stage 355: `9/9` موفق.
- `npm test`: `873/873` موفق، ۰ failure، ۰ skipped.
- Migration safety audit: موفق؛ 001–039 بدون gap.
- Schema consistency audit: موفق؛ 72 جدول لازم / 73 جدول runtime، هیچ جدول لازم مفقود نیست.
- Query/index alignment audit: موفق؛ موارد نیازمند EXPLAIN روی MySQL در گزارش ابزار علامت‌گذاری شده‌اند.
- Offline audit: موفق؛ 264 فایل JS/MJS و 24 بلوک inline script.
- Offline release gate: موفق؛ 39 Migration بدون gap، `liveEnvironmentVerified=false`.
- MySQL واقعی، مرورگر واقعی، cPanel و Zenit: اجرا نشده‌اند.

## موارد باقی‌مانده
- تست عملکردی واقعی تاریخچه روی MySQL انجام نشده است.
- تصاویر ۵۰ نشان و مرجع چهار خانواده همچنان نیازمند مرجع نهایی مالک‌اند.
- فرمول XP و عنوان‌های سطح همچنان قطعی نشده‌اند.
- مسابقات امتیازی/داوری/برنده/پاداش نیازمند قواعد صریح هستند.

## نتیجه
تاریخچه واقعی تغییر سطح اکنون در دیتابیس ثبت و در باشگاه قابل مشاهده است؛ اما تأیید Production یا MySQL زنده محسوب نمی‌شود.
