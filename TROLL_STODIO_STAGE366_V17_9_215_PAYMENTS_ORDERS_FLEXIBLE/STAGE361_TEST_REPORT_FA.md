# گزارش تست Stage 361

| آزمون | نتیجه |
|---|---|
| تست اختصاصی رابط باشگاه | 3/3 PASS |
| کل مجموعه `node --test tests/*.test.mjs` | 888/888 PASS؛ صفر شکست؛ صفر skipped |
| `node --check server.js` | PASS |
| `scripts/offline-release-gate.mjs` | PASS با موانع محیط زنده ثبت‌شده |
| `scripts/audit-schema-consistency.mjs` | PASS؛ 72 موردنیاز / 73 تعریف runtime |
| `scripts/audit-migration-safety.mjs` | PASS؛ migrations 001–039 بدون gap |
| بررسی سلامت ZIP و SHA-256 | پس از بسته‌بندی انجام شد |
| تست مرورگر واقعی / مقایسه تصویری | انجام نشد؛ ادعای PASS ندارد |
| MySQL / پرداخت / SMTP / cPanel / Zenit | انجام نشد؛ محیط و دسترسی واقعی موجود نیست |

Offline gate وضعیت live را false گزارش می‌کند و نبود تنظیمات MySQL، Zarinpal و SMTP را ثبت می‌کند.
