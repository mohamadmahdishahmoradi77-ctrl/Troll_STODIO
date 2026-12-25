# گزارش Stage 348 — پاک‌سازی بسته و جداسازی تاریخچه

## تغییرات
- 1,176 فایل تاریخی مرحله‌ای، changelog، گزارش، لاگ، prompt، audit، release-gate و checksum از ریشه بسته خارج و در آرشیو مستقل نگهداری شدند.
- محتوای قدیمی `handoff/` و `docs/developer-archive/` نیز به آرشیو مستقل منتقل شد.
- فایل‌های عملیاتی لازم مانند README، راهنمای cPanel، راهنمای Rubika، راهنمای ZarinPal، چک‌لیست‌های پیش از خرید/انتشار، سورس، تست‌ها، تصاویر و 37 Migration حفظ شدند.
- هیچ فایل اجرایی یا Migration دیتابیس حذف نشد.
- تست جدید `tests/stage348-package-cleanup.test.mjs` اضافه شد تا نبود پوشه‌های تاریخی و باقی‌ماندن دقیق شش HTML فعال را کنترل کند.

## آرشیو تاریخچه
تاریخچه در فایل جداگانه `GAME_TROLL_STAGE348_HISTORICAL_ARTIFACTS_ARCHIVE.zip` نگهداری شده است؛ این فایل جزو ZIP اجرایی پروژه نیست.

## آزمون‌ها و ممیزی
- `npm test`: **849/849 passed، صفر failed، صفر skipped**.
- Schema consistency: موفق؛ 69 جدول لازم، 70 جدول runtime، بدون جدول مفقود.
- Migration safety: موفق؛ 37 migration، بدون gap و prerequisite مفقود.
- Offline audit: موفق؛ 258 فایل JS، 24 بلوک inline JS، 161 شناسه HTML و 33 ارجاع.
- Query/index alignment: اسکریپت موفق؛ EXPLAIN واقعی نیازمند MySQL مقصد است.
- Offline release gate: موفق؛ 12 فایل لازم حاضر، 37 migration، بدون gap، فقط index.html فعال در ریشه.

## محدودیت‌ها
`package-lock.json`، `node_modules`، secrets واقعی، APP_URL، اتصال MySQL، پرداخت، SMTP، مرورگر و هاست Zenit در این محیط موجود نیستند. liveEnvironmentVerified=false باقی می‌ماند. هیچ ادعای deploy واقعی وجود ندارد.
