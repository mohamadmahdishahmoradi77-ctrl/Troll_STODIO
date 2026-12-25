# گزارش Stage 354 — کاتالوگ کامل‌تر طرح‌های تشویقی و تاریخچه رویداد پاداش

## نسخه
- مبنا: `17.9.202`
- خروجی: `17.9.203`
- Stage: `354`

## تغییرات
- `ADM.zip` شامل سه صفحه ذخیره‌شدهٔ فروشگاه/پیشنهادها و Learning بررسی شد؛ از الگوهای ساختاری کارت‌ها، دسته‌بندی، فیلتر، جست‌وجو و بخش‌های محتوایی الهام گرفته شد، بدون کپی لوگو/تصویر/متن برند Epic.
- `server.js`: endpoint احراز هویت‌شده `GET /api/club/incentives` اضافه شد. فقط طرح‌های منتشرشده را برمی‌گرداند و فاز `upcoming`, `active`, `full`, `ended` را از تاریخ‌ها و ظرفیت‌های واقعی سرور تعیین می‌کند.
- `club.html`: فهرست طرح‌ها اکنون طرح‌های آینده و پایان‌یافته و طرح‌های تکمیل ظرفیت را نیز با برچسب درست نشان می‌دهد. دکمه Join فقط برای طرح فعال و دستی مجاز نمایش داده می‌شود؛ طرح‌های automatic با برچسب Automatic enrollment نمایش داده می‌شوند.
- `club.html`: تاریخچه append-only رویدادهای بررسی/پاداش با endpoint موجود `/api/profile/incentive-reward-events` نمایش داده می‌شود.
- سربرگ باشگاه از فایل اصلی `assets/images/game-troll-text.png` استفاده می‌کند؛ لوگو بازطراحی، برش یا تغییر رنگ نشده است.
- `tests/stage354-club-incentive-catalogue.test.mjs`: تست‌های قرارداد endpoint و UI.
- نسخه به `17.9.203` افزایش یافت.

## تست‌ها
`npm test`: 867/867 موفق، ۰ ناموفق، ۰ skipped.
- Migration safety audit: موفق؛ 001–038 بدون gap.
- Schema consistency audit: موفق؛ 71 جدول لازم / 72 جدول runtime؛ هیچ جدول لازم مفقود نیست.
- Offline audit: موفق؛ 262 فایل JS/MJS و 24 بلوک inline script.
- Offline release gate: موفق؛ 38 Migration بدون gap و `liveEnvironmentVerified=false`.
- بررسی شناسه‌های HTML تمام صفحات فعال: بدون شناسه تکراری.
- MySQL واقعی، مرورگر واقعی، cPanel و Zenit: اجرا نشده‌اند.
