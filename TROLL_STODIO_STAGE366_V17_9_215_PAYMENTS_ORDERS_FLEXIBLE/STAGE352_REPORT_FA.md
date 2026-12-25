# گزارش اجرایی Stage 352 — صفحه‌بندی تاریخچه XP و GT Coins

## نسخه و مرحله
- نسخه مبنا: `17.9.200`
- نسخه خروجی: `17.9.201`
- Stage: `352`

## هدف
تکمیل نمایش تاریخچه دارایی‌ها؛ خلاصه باشگاه در نسخه مبنا تنها ۱۰ رکورد اخیر هر دفترکل را ارائه می‌کرد و برای تاریخچه کامل کافی نبود.

## فایل‌های تغییرکرده
- `server.js`: افزودن `GET /api/club/ledger` با `requireAuth`، نوع مجاز `xp|coins`، انتخاب جدول از allowlist ثابت، محدودیت صفحه‌بندی با `pageParams(req,20,100)`، فیلتر مالکیت `user_id` و ترتیب قطعی `created_at DESC,id DESC`.
- `club.html`: دریافت صفحه اول ۲۰تایی برای هر دفترکل، دکمه بارگذاری بیشتر، حفظ وضعیت صفحه و الحاق نتایج؛ درخواست‌ها به همان session و CSRF موجود متصل‌اند.
- `tests/stage352-club-ledger-pagination.test.mjs`: تست قرارداد endpoint و رابط.
- `package.json` و `VERSION.txt`: نسخه `17.9.201`.

## امنیت و صحت
- نام جدول از ورودی خام کاربر ساخته نمی‌شود؛ فقط دو مقدار ثابت مجازند.
- هر query به `user_id` کاربر احراز هویت‌شده محدود است.
- `limit` از مسیر helper مشترک حداکثر ۱۰۰ است.
- endpoint فقط خواندنی است و امکان تغییر XP/Coins ندارد.
- هیچ Migration جدیدی لازم نبود؛ Migration 032 ایندکس‌های user/time را ایجاد کرده است.

## تست‌های واقعی
- تست‌های جدید Stage 351 و 352: `7/7` موفق.
- مجموعه تست‌های متمرکز باشگاه: `91/91` موفق.
- `npm test`: `856/856` موفق، ۰ ناموفق، ۰ skipped.
- `node scripts/offline-audit.mjs`: موفق؛ ۲۶۱ فایل JS/MJS، ۲۴ بلوک inline script.
- `node scripts/offline-release-gate.mjs`: `offlineGatePassed=true`، ۳۷ Migration بدون gap، `liveEnvironmentVerified=false` و ۱۰ مانع محیطی ثبت‌شده.
- MySQL واقعی، مرورگر واقعی و Zenit: در محیط فعلی قابل اجرا نیستند.
