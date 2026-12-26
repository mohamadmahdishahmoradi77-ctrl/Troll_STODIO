# پرامپت ادامه پروژه STELLAR GAME — پس از Stage 360

مبنای واقعی: `GAME_TROLL_STAGE360_V17_9_209.zip`، نسخه `17.9.209`.

## وضعیت
Stage 360 رابط جدید `club.html` را ایجاد کرده است. ساختار هفت‌بخشی مصوب، پوسته دسکتاپ/موبایل، اتصال به APIهای موجود، ثبت‌نام رویداد، لغو ثبت‌نام، پیوستن به طرح و خرید با CSRF/idempotency اضافه شده‌اند. تست‌های کامل Node: 885/885 پاس. Offline release gate، schema consistency و migration safety پاس شده‌اند.

## مرجع ADM
`ADM.zip` شامل سه MHT اصلی است. فایل‌ها واقعی استخراج و ساختار آن‌ها تحلیل شده است. MHTها snapshot ذخیره‌شده‌اند و نباید آن‌ها را سورس کامل اصلی Epic دانست. طراحی Stage 360 هنوز به مقایسه تصویری و پالایش دقیق با مرجع نیاز دارد.

## قواعد غیرقابل‌تغییر
- فقط رابط HTML قدیمی باشگاه جایگزین شود؛ تمام تغییرات فنی قبلی حفظ و توسعه یابند.
- APIها، Backend، دیتابیس، Migrationها، امنیت، XP/Coins، پاداش‌ها، سفارش‌ها، ابزارهای owner/admin حذف نشوند.
- XP و GT Coins مستقل‌اند؛ تبدیل ممنوع؛ ورود روزانه XP ندارد.
- نشان آبی در سطح 50 خودکار و دائمی است؛ خرید یا درخواست عمومی ندارد.
- VIP مستقل در `vip.html` است و در منوی باشگاه/تبلیغ فروش داخل باشگاه قرار نمی‌گیرد.
- داده، محصول، رویداد و پاداش ساختگی نمایش داده نشود؛ حالت خالی استفاده شود.
- هیچ تست، مرورگر، MySQL یا استقرار Zenit را بدون اجرای واقعی موفق اعلام نکن.
- هاست Zenit هنوز خریداری نشده؛ استقرار واقعی انجام نشده است.
- کتابخانه شخصی بازی‌ها اضافه نشود.

## کارهای بعدی پیشنهادی
1. Stage 361: مقایسه دقیق MHTهای ADM و `club.html`، پالایش typography، spacing، navigation، card hierarchy، رنگ‌بندی و mobile behavior؛ بدون کپی مستقیم assets برند Epic.
2. Stage 362: تکمیل UX جزئیات هر زیرصفحه (طرح، پاداش، محصول، سفارش، رویداد، تراکنش، افتخار) و وضعیت‌های loading/error/empty.
3. Stage 363: مرور امنیتی مرورگر/CSRF و تأیید قراردادهای POST برای purchase, event registration, incentive join/claim.
4. Stage 364: مرور و اتصال پشتیبانی/تیکت فقط از endpoint موجود؛ عدم اختراع endpoint.
5. Stage 365: بررسی end-to-end با وابستگی‌های نصب‌شده و مرورگر واقعی.
6. سپس ادامه ممیزی و آماده‌سازی cPanel/MySQL؛ هیچ ادعای Zenit تا خرید هاست و تست واقعی.

## فایل‌های مهم تغییرکرده
- `club.html`
- `server.js`
- `scripts/offline-release-gate.mjs`
- `sw.js`
- `package.json`
- `VERSION.txt`
- `tests/stage359-remove-legacy-club-page.test.mjs`
- `tests/special-club-access-paths-stage180.test.mjs`
- `tests/stage297-club-foundation.test.mjs`
- `tests/stage348-package-cleanup.test.mjs`
- `tests/stage351-club-page.test.mjs`
- `tests/stage360-club-ui.test.mjs`

## تحویل الزامی پس از هر Stage
ZIP کامل، `index.html` اصلی از همان ZIP، تمام HTMLهای همان نسخه (فایل‌های واقعی)، گزارش Stage، این پرامپت به‌روز، گزارش تست‌ها و SHA-256. پس از هر Stage مستقل بدون انتظار تأیید ادامه بده. اگر تصمیم واقعی و ضروری از مالک لازم است، فقط همان تصمیم را بپرس.
