# راهنمای توسعه و تست خودکار GAME TROLL

## شاخه‌های رسمی

- `main`: شاخه پایدار؛ تغییرات توسعه مستقیماً در آن انجام نمی‌شود.
- `dev/game-troll`: شاخه اصلی و مشخص توسعه پروژه.
- `feature/<name>`: قابلیت مستقل و نسبتاً بزرگ.
- `fix/<name>`: اصلاح باگ مشخص.

تغییرات عادی ابتدا روی `dev/game-troll` انجام می‌شوند. قابلیت‌های مستقل می‌توانند شاخه جدا داشته باشند و پس از بررسی به شاخه توسعه ادغام شوند. انتقال نسخه پایدار به `main` از طریق Pull Request و پس از موفقیت کنترل‌ها انجام می‌شود.

## محل واقعی برنامه

کد اجرایی و فایل `package.json` در مسیر زیر قرار دارند:

`TROLL_STODIO_STAGE366_V17_9_215_PAYMENTS_ORDERS_FLEXIBLE/`

گردش‌کار GitHub Actions در ریشه مخزن قرار می‌گیرد، اما تمام دستورهای npm در پوشه واقعی برنامه اجرا می‌شوند.

## کنترل‌های فعلی CI

- اجرای تست‌های موجود Node.js با `npm test`؛ تست‌هایی که به صفحات مستقل حذف‌شدهٔ معماری قدیمی وابسته‌اند، طبق helper فعلی ممکن است Skip شوند و این وضعیت باید در گزارش CI جدا از تست موفق و شکست‌خورده بررسی شود.
- ممیزی آفلاین ساختار، فایل‌ها و Syntax جاوااسکریپت.
- ممیزی ایمنی و ترتیب Migrationهای MySQL.
- ممیزی سازگاری جدول‌های موردنیاز با Schema زمان اجرا.
- اجرای کنترل‌ها روی Node.js 22 و 24.

Workflow با Push به شاخه پایدار `main`، شاخه توسعه و شاخه‌های feature/fix اجرا می‌شود و برای Pull Requestهای مقصد `dev/game-troll` یا `main` نیز اجرا خواهد شد.

## محدودیت‌های شناخته‌شده و مواردی که نباید با CI اشتباه شوند

- فایل `package-lock.json` با `lockfileVersion: 3` در مخزن ثبت شده و Workflow نصب پاک و تکرارپذیر را با `npm ci --no-audit --no-fund` انجام می‌دهد. هر تغییری در وابستگی‌ها باید همراه با به‌روزرسانی lockfile و commit هر دو فایل `package.json` و `package-lock.json` باشد.
- این CI روی Runner موقت GitHub اجرا می‌شود؛ هاست دائمی یا محیط اجرای آنلاین سایت نیست.
- تست‌های آفلاین، اتصال واقعی به MySQL هاست، ایمیل، درگاه پرداخت، وب‌هوک‌های زنده، مرورگر واقعی و استقرار روی cPanel/Zenith را اثبات نمی‌کنند. این موارد به مرحله محیط آزمایشی/پیش‌انتشار نیاز دارند.
- هیچ Secret یا فایل `.env` واقعی نباید در Git ثبت شود؛ مقادیر حساس فقط باید در محیط امن مربوط به سرویس قرار گیرند.

## فرمان‌های اصلی محلی

از پوشه برنامه:

```bash
npm ci
npm test
npm run audit:offline
npm run audit:migration-safety
npm run audit:schema-consistency
```

## نصب و اجرای تکرارپذیر وابستگی‌ها

برای نصب مطابق CI از `npm ci` استفاده کنید. این فرمان lockfile را مبنا قرار می‌دهد و در صورت ناهماهنگی `package.json` و `package-lock.json` با خطا متوقف می‌شود. از `npm install` فقط هنگام تغییر عمدی وابستگی‌ها و تولید lockfile جدید استفاده کنید.

## Dependency correction

The Web Push package is pinned to the published ESM major version 4.0.0. The backend imports its named exports. CI validates this integration before any merge to the stable branch.
