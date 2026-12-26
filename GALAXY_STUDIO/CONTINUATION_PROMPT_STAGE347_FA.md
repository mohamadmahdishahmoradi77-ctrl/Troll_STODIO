# پرامپت ادامه رسمی GAME TROLL — پس از Stage 347

نسخه پایه پروژه: `17.9.199`؛ آخرین مرحله محلی تأییدشده: `Stage 347`.
مقصد نهایی: cPanel + LiteSpeed + Node.js/Express + MySQL روی Zenit آلمان. هاست هنوز خریداری نشده و نصب روی Zenit انجام نشده است.

## وضعیت قطعی
- در Stage 346، 12 فایل HTML تاریخی/تکراری حذف شد؛ شش صفحه فعال ریشه باقی ماندند: index.html، account.html، admin.html، owner.html، club.html، vip.html.
- در Stage 347، دو تست وابسته به مسیرهای حذف‌شده اصلاح شدند.
- اجرای واقعی `npm test` روی Node 22.16.0: 847/847 passed، صفر failed، صفر skipped.
- Schema audit: 69 required / 70 runtime; no missing table.
- Migration audit: 37 files; no numbering gap; no missing prerequisites.
- Offline audit passed؛ Query/index audit نیازمند EXPLAIN روی MySQL واقعی است.
- Offline release gate passed؛ liveEnvironmentVerified=false.

## محدودیت‌ها و کارهای باز
1. package-lock.json تولید نشده و node_modules در بسته نیست؛ به دلیل نبود دسترسی تأییدشده به registry نباید lockfile ساختگی تولید شود.
2. نصب dependencies و startup واقعی در Node/cPanel هنوز اجرا نشده.
3. تنظیم secrets و APP_URL و MySQL مقصد لازم است.
4. تست MySQL واقعی، backup/restore واقعی، EXPLAIN، مرورگر، پرداخت، SMTP، Rubika/Telegram webhook و SSL باقی است.
5. خرید هاست و deploy Zenit هنوز انجام نشده.
6. فرمول XP و عناوین 50 سطح تأیید نشده؛ خودسرانه تعیین نشوند.
7. نگاشت نهایی تصاویر پنج خانواده نشان و ارتباطشان با Blue Badge تأیید نهایی نشده؛ حدس زده نشود.
8. مدت نگهداری backupهای معتبر مشخص نشده؛ حذف خودکار آن‌ها فعال نشود.

## دستور ادامه
- از همین ZIP و وضعیت Stage 347 ادامه بده؛ گزارش‌های قدیمی را به‌عنوان واقعیت جاری فرض نکن.
- ابتدا هر تغییر را با کد واقعی، schema، migrations و تست‌ها تطبیق بده.
- هر مرحله را انجام بده، تست‌های مرتبط و کل `npm test` را اجرا کن، گزارش و ZIP کامل جدید بساز و بدون انتظار تأیید کاربر به مرحله بعد ادامه بده.
- هیچ تست، deploy، MySQL، پرداخت، SSL، webhook یا مرورگر واقعی را بدون اجرای واقعی موفق اعلام نکن.
- فایل‌های فعال ریشه و طراحی index مرجع هستند؛ حذف/بازنویسی آن‌ها بدون ضرورت ممنوع.
- کتابخانه شخصی بازی‌ها را اضافه نکن.
- لینک دانلود خصوصی نباید در UI/API عمومی افشا یا قابل کپی باشد.
- XP فقط از طرح تشویقی معتبر؛ Coins فقط در فروشگاه Club خرج شود؛ هیچ موجودی منفی یا انتقال کاربر به کاربر مجاز نیست.
- Blue Badge مطابق تصمیم ثبت‌شده در سطح 50 خودکار و دائمی است؛ جدا از پنج خانواده نشان.

## تحویل هر مرحله
1. ZIP کامل پروژه.
2. index.html و سایر HTMLهای فعال از همان ZIP.
3. گزارش فارسی و لاگ واقعی تست‌ها.
4. پرامپت ادامه با تصمیم‌ها، محدودیت‌ها، نسخه، مرحله و کارهای باقی‌مانده.
