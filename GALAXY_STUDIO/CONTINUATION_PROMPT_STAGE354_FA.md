# ادامه GAME TROLL پس از Stage 354

نسخه `17.9.203`، آخرین Stage `354`.

## مراحل انجام‌شده
- Stage 351: ساخت رابط جدید `club.html` با هفت دسته اصلی و اتصال به APIهای موجود.
- Stage 352: endpoint صفحه‌بندی دفترکل XP و Coins با requireAuth، user_id scope و limit حداکثر 100.
- Stage 353: سیستم رویدادها با Migration 038، runtime schema، APIهای عضو/مالک، کنترل ظرفیت اتمیک، UI و پوشش Backup/Restore و account deletion.
- Stage 354: کاتالوگ طرح‌های تشویقی شامل upcoming/active/full/ended، جلوگیری از Join دستی در طرح‌های automatic و نمایش تاریخچه رویدادهای پاداش.

## APIهای جدید
- `GET /api/club/ledger?type=xp|coins&page=1&limit=20`
- `GET /api/club/events`
- `POST /api/club/events/:id/register`
- `POST /api/club/events/:id/cancel`
- `GET /api/admin/club/events` (owner)
- `POST /api/admin/club/events` (owner)
- `PATCH /api/admin/club/events/:id` (owner)
- `GET /api/club/incentives` (authenticated member)

## موارد باز
- تصمیم مالک درباره فرمول XP و عنوان‌های سطح‌ها.
- مرجع artwork خانواده‌های نشان و ۵۰ تصویر مرحله‌ای.
- مسابقات با امتیاز/برنده/پاداش نیازمند قواعد روشن است و هنوز پیاده‌سازی نشده.
- رویدادهای ساده اکنون قابل انتشار و ثبت‌نام‌اند؛ پاداش رویداد به‌صورت ساختگی اضافه نشده.
- فروشگاه فعلی فقط پک‌های واقعی منتشرشده را عرضه می‌کند؛ انواع محصول بدون زیرساخت تحویل ساخته نشوند.
- MySQL واقعی، مرورگر، cPanel و Zenit هنوز تست نشده‌اند.

## ادامه الزامی
1. ممیزی کامل UI و API با بررسی رفتار خطا، وضعیت‌های خالی، session/CSRF و pagination.
2. تکمیل گزارش وضعیت طرح‌های تشویقی و پاداش‌ها با تست‌های idempotency و concurrent موجود.
3. بررسی و تکمیل نمایش خانواده نشان و سابقه ارتقا بدون حدس artwork یا فرمول.
4. بررسی نیاز به سیستم مسابقه مستقل؛ تنها پس از تعریف قواعد امتیاز، داوری و پاداش.
5. تست‌های کامل آفلاین، schema، migration، backup/restore و بسته‌بندی.

تست‌های Stage 354: `npm test` برابر 867/867 موفق، Migration audit موفق، Schema consistency موفق (71 required/72 runtime)، Offline audit و release gate موفق؛ محیط زنده تأیید نشده است.

هر Stage اجرایی باید ZIP کامل، تمام HTMLهای همان نسخه، index.html استخراج‌شده از همان ZIP، گزارش و prompt ادامه داشته باشد. بدون انتظار تأیید کاربر، کارهای مستقل را ادامه بده. هیچ تستی که اجرا نشده موفق اعلام نشود و deploy روی Zenit تا خرید/آماده‌سازی هاست ادعا نشود.
