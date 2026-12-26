# گزارش Stage 347 — سازگارسازی تست‌ها با حذف HTMLهای تاریخی

## نسخه پایه
`17.9.199` — Stage 346 پاک‌سازی HTML

## تغییرات واقعی
- تست `tests/brand-identity-stage188.test.mjs` اصلاح شد تا فقط وجود یک `index.html` فعال در ریشه پروژه را انتظار داشته باشد؛ نسخه‌های تاریخی تکراری عمداً از بسته حذف شده‌اند.
- تست `tests/vip-special-club-pricing-stage173.test.mjs` از بررسی `STANDALONE_HTML/owner.html` به صفحه فعال `owner.html` منتقل شد.
- هیچ صفحه فعال سایت، API، Migration یا داده محتوایی حذف یا بازنویسی نشد.

## نتایج اجرای مجدد
- `npm test`: **847/847 passed، صفر failed، صفر skipped**.
- Schema consistency: موفق؛ 69 جدول موردنیاز، 70 جدول runtime، بدون جدول مفقود.
- Migration safety: موفق؛ 37 Migration، بدون gap و بدون prerequisite مفقود.
- Offline audit: موفق؛ 258 فایل JS بررسی نحوی شدند، 24 بلوک inline JS، 161 شناسه HTML و 33 ارجاع.
- Query/index alignment: اسکریپت موفق؛ موارد دارای `EXPLAIN` واقعی MySQL همچنان نیازمند دیتابیس مقصدند.
- Offline release gate: موفق؛ فایل‌های لازم حاضر، 37 Migration، بدون gap؛ فقط یک index.html فعال در ریشه.

## محدودیت‌های محیطی باقی‌مانده
- `package-lock.json` و `node_modules` در بسته نیستند؛ نصب dependencies و live startup در این محیط انجام نشده است.
- APP_URL، secrets مالک، اتصال MySQL، درگاه پرداخت و SMTP واقعی تنظیم نشده‌اند.
- MySQL واقعی، مرورگر، cPanel، LiteSpeed، HTTPS، وب‌هوک‌ها و Zenit آزمایش نشده‌اند.
- هاست Zenit هنوز خریداری نشده است؛ هیچ ادعای deploy یا اجرای Production وجود ندارد.

## نتیجه
وابستگی تست‌ها به HTMLهای حذف‌شده برطرف شد و کل 847 تست سبز است. این نتیجه فقط آزمون‌های آفلاین/محلی را پوشش می‌دهد و تأیید محیط واقعی نیست.
