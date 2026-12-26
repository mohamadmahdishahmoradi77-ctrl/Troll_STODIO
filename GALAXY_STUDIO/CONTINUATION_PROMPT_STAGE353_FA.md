# ادامه پروژه STELLAR GAME — پس از Stage 353

نسخه: `17.9.202` · آخرین Stage: `353` · مقصد: cPanel/LiteSpeed/Node.js/Express/MySQL روی Zenit (هنوز تهیه نشده).

## وضعیت پیاده‌سازی باشگاه
- Stage 351: `club.html` با هفت بخش یکپارچه ساخته شد.
- Stage 352: API دفترکل صفحه‌بندی‌شده XP/Coins با requireAuth، فیلتر user_id و سقف limit=100 اضافه شد.
- Stage 353: سیستم رویدادها اضافه شد: Migration 038، runtime schema، APIهای member/owner، UI عضو و مالک، Backup/Restore و پاک‌سازی حذف حساب.

## APIهای رویداد
- `GET /api/club/events` — رویدادهای منتشرشده و وضعیت ثبت‌نام کاربر.
- `POST /api/club/events/:id/register` — ثبت‌نام اتمیک با ظرفیت و کلید یکتای event/user.
- `POST /api/club/events/:id/cancel` — لغو ثبت‌نام compare-and-set.
- `GET /api/admin/club/events` — فهرست مدیریتی مالک.
- `POST /api/admin/club/events` — ایجاد draft.
- `PATCH /api/admin/club/events/:id` — ویرایش و تغییر وضعیت draft/published/paused/archived.

## جداول
- `club_events`
- `club_event_registrations`
Migration: `migrations/038_club_events.sql`.
هر دو جدول در runtime schema و `BACKUP_TABLES` قرار دارند. ثبت‌نام‌های کاربر در حذف حساب پاک می‌شوند؛ رویدادها و شمارنده/تاریخچه آن‌ها حذف نمی‌شوند.

## تست Stage 353
- `npm test`: 863/863 موفق.
- Migration audit: 001–038 بدون gap.
- Schema consistency: 71 required / 72 runtime؛ missing=0.
- Offline audit و release gate موفق؛ liveEnvironmentVerified=false.

## مرحله بعد
Stage 354: نمایش طرح‌های تشویقی آینده/فعال/پرظرفیت/پایان‌یافته در صفحه باشگاه و نمایش تاریخچه رویدادهای پاداش/بررسی. endpoint جدید باید فقط طرح‌های منتشرشده را برگرداند و eligibility و ظرفیت را از داده‌های سرور محاسبه کند. طرح‌های automatic نباید دکمه Join دستی داشته باشند. پس از آن، مراحل مستقل را ادامه بده.

## محدودیت‌ها و تصمیمات باز
- XP formula و عناوین ۵۰ سطح نهایی نشده‌اند؛ فرمول پیشنهادی را قطعی نکن.
- مرجع artwork چهار خانواده و ۵۰ نشان کامل نیست؛ دارایی گرافیکی حدس زده نشود.
- مسابقات با امتیاز/برنده/جایزه نیازمند قواعد صریح است؛ رویداد ساده جایگزین آن تلقی نشود.
- VIP خارج باشگاه بماند؛ کتابخانه شخصی بازی‌ها ساخته نشود.
- فروشگاه فقط محصولات واقعی و قابل تحویل موجود را نمایش دهد.
- تست مرورگر/MySQL واقعی/cPanel/Zenit انجام‌نشده را موفق گزارش نکن.

## تحویل هر Stage
ZIP کامل همان نسخه، همه فایل‌های HTML همان نسخه، index.html استخراج‌شده از همان ZIP، گزارش مرحله و پرامپت ادامه باید تحویل شوند. فایل‌ها باید از یک نسخه دقیق باشند. بدون انتظار برای تأیید، مراحل مستقل را ادامه بده.
