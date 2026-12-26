# پرامپت ادامه GAME TROLL — پس از Stage 355

نسخه فعلی `17.9.204`، آخرین Stage `355`، مقصد cPanel + LiteSpeed + Node.js + Express + MySQL روی Zenit (هاست هنوز خریداری/آماده نشده).

## کارهای تکمیل‌شده
- Stage 351: ساخت `club.html` با هفت بخش اصلی.
- Stage 352: تاریخچه کامل صفحه‌بندی‌شده XP و GT Coins با API user-scoped.
- Stage 353: رویدادهای باشگاه، Migration 038، ثبت‌نام ظرفیت‌دار، پنل مالک، Backup/Restore.
- Stage 354: کاتالوگ طرح‌های تشویقی upcoming/active/full/ended، جلوگیری از Join دستی در طرح automatic، تاریخچه رویداد پاداش/بررسی.
- Stage 355: Migration 039 و `club_level_history`، ثبت انتقال سطح هنگام اعطای XP و هنگام تغییر قوانین، endpoint صفحه‌بندی‌شده و UI تاریخچه سطح.

## Migrationها و جداول جدید
- 038: `club_events`, `club_event_registrations`
- 039: `club_level_history`
هر سه جدول در runtime schema و Backup/Restore و ممیزی MySQL پوشش داده شده‌اند. حذف حساب، ردیف‌های وابسته به user را پاک می‌کند.

## APIهای جدید باشگاه
- `GET /api/club/ledger?type=xp|coins&page=1&limit=20`
- `GET /api/club/level-history?page=1&limit=20`
- `GET /api/club/incentives`
- `GET /api/club/events`
- `POST /api/club/events/:id/register`
- `POST /api/club/events/:id/cancel`
- `GET/POST/PATCH /api/admin/club/events` (owner-only according to route methods)

## نتایج تست Stage 355
- `npm test`: 873/873 passed.
- Migration audit: 001–039 no gaps.
- Schema consistency: 72 required / 73 runtime, missing=0.
- Query/index alignment, offline audit, offline release gate: successful.
- `liveEnvironmentVerified=false`; MySQL/browser/cPanel/Zenit not tested.

## موارد باز
1. مرورگر واقعی: session cookie/CSRF، رندر موبایل/دسکتاپ، خرید و retry، رویدادها، تاریخچه ledger و level history.
2. MySQL واقعی: اجرای Migrationهای 038 و 039، تست transaction/locking/concurrent registration، EXPLAIN ایندکس‌ها، Backup/Restore.
3. فرمول XP و عناوین سطح: فقط پس از تصمیم مالک نهایی شوند.
4. artwork نشان‌ها: ۵۰ تصویر به مرجع مرحله‌ای نیاز دارد؛ برای چهار خانواده مرجع قطعی هنوز ارائه نشده، حدس نزن.
5. مسابقات امتیازی، داوری و برنده/پاداش: تا زمان تعریف قوانین، رویدادهای عادی را مسابقه تلقی نکن.
6. محصولات غیر از پک: فقط اگر محصول واقعی و زیرساخت تحویل موجود است اضافه شود.
7. Zenit تا خرید/آماده‌سازی واقعی در وضعیت deployment تأییدنشده باقی می‌ماند.

## دستور ادامه
- ابتدا ZIP نسخه `17.9.204` را بررسی کن و از همین نسخه ادامه بده.
- بخش‌های مستقل را بدون تأیید کاربر ادامه بده.
- از ساخت قابلیت نمایشی، محصول/رویداد/پاداش ساختگی، حذف داده و ادعای تست غیرواقعی خودداری کن.
- VIP خارج باشگاه و کتابخانه شخصی بازی‌ها خارج از Scope بمانند.
- پس از هر Stage اجرایی، ZIP کامل، index.html همان ZIP، تمام HTMLهای همان نسخه، گزارش و پرامپت ادامه را تحویل بده.
