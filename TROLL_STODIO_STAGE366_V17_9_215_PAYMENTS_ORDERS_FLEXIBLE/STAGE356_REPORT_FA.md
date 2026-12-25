# گزارش Stage 356 — تاریخچه نشان آبی دائمی باشگاه

## نسخه
- مبنا: `17.9.204`
- خروجی: `17.9.205`
- Stage: `356`

## تغییرات
- `server.js`: endpoint جدید `GET /api/club/blue-badge-history` با `requireAuth` افزوده شد. خروجی فقط رویداد `club_level_50_auto_granted` برای `user_id` نشست جاری است تا رویدادهای سیستم‌های تأیید دیگر با نشان آبی باشگاه مخلوط نشوند.
- `club.html`: بخش مستقل تاریخچه اعطای نشان آبی دائمی به بخش پیشرفت اضافه شد.
- `tests/stage356-club-blue-badge-history.test.mjs`: دو تست قرارداد endpoint و UI افزوده شد.
- نسخه به `17.9.205` افزایش یافت.

## تست‌ها
- تست‌های متمرکز Stage 356: `2/2` موفق.
- `npm test`: `875/875` موفق، ۰ failure، ۰ skipped.
- این Stage Migration جدید نداشت؛ از جدول و رویداد موجود `blue_badge_events` استفاده می‌کند.
- Offline audit: موفق؛ 265 فایل JS/MJS و 24 بلوک inline script.
- Offline release gate: موفق؛ 39 Migration بدون gap و `liveEnvironmentVerified=false`.
- Migration safety audit: موفق؛ 001–039 بدون gap.
- Schema consistency: موفق؛ 72 جدول لازم / 73 جدول runtime، missing=0.
- MySQL واقعی، مرورگر واقعی، cPanel و Zenit: اجرا نشده‌اند.

## محدودیت
تاریخچه فقط رویداد اعطای خودکار نشان سطح ۵۰ را نشان می‌دهد. نشان‌های دیگر یا workflowهای verification به‌صورت جداگانه در سیستم قبلی باقی می‌مانند و با نشان آبی دائمی باشگاه یکی فرض نشده‌اند.
