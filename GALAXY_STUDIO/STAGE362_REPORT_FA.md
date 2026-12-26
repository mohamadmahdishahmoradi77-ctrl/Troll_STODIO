# گزارش اجرایی Stage 362 — STELLAR GAME CLUB

- نسخه: `17.9.211`
- مبنای ورودی: `GAME_TROLL_STAGE361_V17_9_210_NO_OLD_CLUB_HTML.zip`
- مرجع طراحی: `ADM.zip` شامل سه snapshot از Epic Games Store Discover، Epic Games Store Distribution و Epic Developer Community Learning.

## کارهای انجام‌شده

1. صفحه قدیمی باشگاه با یک تجربه جدید انگلیسی‌زبان جایگزین شد؛ ساختار منوی افقی و سطح‌های تیره/فشردهٔ ADM حفظ شد.
2. هفت بخش اصلی قابل‌دسترسی هستند: Home، My Account & Assets، Progress & Achievements، Incentives & Rewards، Store & Orders، Community & Events و Help & Support.
3. زیرصفحه‌های پروفایل باشگاه، Wallet، تاریخچه XP و Coins، فعالیت، سطح‌ها، نشان‌ها، Blue Badge، دستاوردها، رتبه‌بندی، طرح‌ها، پاداش‌ها، فروشگاه، سفارش‌ها، رویدادها و راهنما اضافه شدند.
4. داده‌ها از APIهای فعلی باشگاه دریافت می‌شوند. مسیرهای خرید، عضویت در طرح و ثبت‌نام/لغو رویداد، CSRF و idempotency خرید را حفظ کردند.
5. لوگوی اصلی `assets/images/logo.jpg` بدون تغییر استفاده شد.
6. دارایی‌های SVG اختصاصی برای GT Coins، XP، Blue Badge و Level Emblem اضافه شد.
7. دارایی‌های جدید به Service Worker precache اضافه شدند و cache namespace از v15 به v16 ارتقا یافت.
8. نسخهٔ `package.json` و `VERSION.txt` به `17.9.211` تغییر یافت.
9. تست اختصاصی Stage362 افزوده شد.

## محدودیت‌های صریح

- فایل‌های ADM snapshot هستند؛ سورس JavaScript مستقل Epic در آن‌ها قابل تأیید نبود. رفتارهای غایب از snapshot به‌عنوان کد اصلی Epic ادعا نشده‌اند.
- تنظیمات پایدار اعلان/حریم خصوصی، تیکت مستقل، گزارش‌های تاریخی هفتگی/سالانه، فعالیت مستقل و مزایای قابل‌استفاده API کامل ندارند؛ UI آن‌ها قابلیت فعال جعلی نشان نمی‌دهد.
- مرورگر Chromium در محیط headless دو بار متوقف شد؛ screenshot معتبر و مرور بصری واقعی تولید نشد.
- node_modules و package-lock.json موجود نیستند.
- MySQL واقعی، درگاه پرداخت، SMTP، cPanel و Zenit تست نشده‌اند. هاست Zenit هنوز در دسترس این مرحله نیست.

## تست‌ها و ممیزی‌های واقعاً اجراشده

- `node --check` برای JavaScript درون‌خطی club.html: PASS
- `node --check server.js`: PASS
- `node --check sw.js`: PASS
- `node --test tests/*.test.mjs`: **893/893 PASS**
- `node scripts/offline-release-gate.mjs`: PASS؛ نسخه 17.9.211، 13 فایل الزامی، 39 migration، بدون gap؛ liveEnvironmentVerified=false
- `node scripts/audit-schema-consistency.mjs`: PASS؛ 72 جدول موردنیاز، 73 جدول runtime، بدون مورد مفقود
- `node scripts/audit-migration-safety.mjs`: PASS؛ migrationهای 001 تا 039 بدون شکاف
- `zipfile.testzip()` برای ZIP نهایی: باید در تحویل نهایی ثبت شود.

## فایل‌های تغییرکرده/افزوده‌شده

- `club.html`
- `sw.js`
- `package.json`
- `VERSION.txt`
- `tests/service-worker-security.test.mjs`
- `tests/stage362-club-complete-english-experience.test.mjs`
- `assets/club/currency/gt-coin.svg`
- `assets/club/currency/xp-crystal.svg`
- `assets/club/badges/blue-badge.svg`
- `assets/club/levels/level-emblem.svg`

Backend، migrations و APIهای قبلی عمداً حفظ شدند.
