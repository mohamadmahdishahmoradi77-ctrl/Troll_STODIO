# گزارش وضعیت مهاجرت و ممیزی — GALAXY STUDIO

تاریخ بررسی: 2026-12-26

## هویت مصوب
- شرکت مادر: GALAXY STUDIO
- حوزه گیم: STELLAR GAME
- حوزه ویدیو: NOVA MOVIE
- باشگاه: STAR CLUB

## وضعیت بررسی‌شده در شاخه main
- پوشه پروژه: GALAXY_STUDIO
- صفحات HTML موجود در ریشه پروژه: index.html و account.html
- آرشیو ZIP قدیمی در درخت فعلی مخزن یافت نشد.
- نام بسته Node.js: galaxy-studio-backend
- نام کش Service Worker: galaxy-studio-v21
- گردش کار CI نام GALAXY STUDIO دارد و شاخه dev/galaxy-studio را هدف می‌گیرد.

## اصلاحات ثبت‌شده در این مرحله
1. index.html: پنج اعلان DOCTYPE به یک اعلان استاندارد در ابتدای سند تبدیل شد.
2. account.html: نام فایل خروجی پشتیبان از game-troll-backup.json به galaxy-studio-backup.json تغییر کرد.
3. sw.js: فهرست precache به index.html و manifest.webmanifest محدود شد؛ مسیرهای قدیمی و فایل‌های تأییدنشده از نصب اولیه Service Worker حذف شدند تا شکست addAll به‌علت منابع غایب رخ ندهد.
4. workflow ساخت ZIP افزوده شد: .github/workflows/package-zip.yml
   - با هر push به main یا اجرای دستی فعال می‌شود.
   - فایل GALAXY_STUDIO_FULL_PROJECT.zip می‌سازد.
   - ZIP را با unzip -t بررسی می‌کند و SHA256 تولید می‌کند.
   - خروجی را به‌صورت Artifact به مدت 30 روز نگه می‌دارد.

## مواردی که هنوز انجام نشده یا امکان تأیید نداشت
- تغییر نام مخزن GitHub از Troll_STODIO به GALAXY_STUDIO از ابزار متصل در این نشست پشتیبانی نمی‌شود؛ نیازمند Settings > General > Repository name در GitHub است.
- حذف شاخه dev/game-troll از ابزار متصل در این نشست پشتیبانی نمی‌شود؛ پیش از حذف باید اطمینان حاصل شود commitهای منحصربه‌فرد آن در شاخه مقصد حفظ شده‌اند.
- ممیزی متنی انجام‌شده جایگزین بازبینی کامل همه فایل‌های باینری/تصاویر و مستندات تاریخی نیست.
- بررسی ظاهری واقعی صفحات در مرورگر/موبایل و آزمون تعاملات هنوز اجرا نشده است؛ بررسی منبع HTML به‌تنهایی تأیید بصری محسوب نمی‌شود.
- ZIP نهایی هنوز به‌عنوان Artifact ساخته و دریافت نشده است؛ اجرای workflow پس از ثبت این فایل باید موفق شود تا ZIP قابل تأیید باشد.

## نکته انتشار
فایل ZIP خروجی عمداً فایل‌های محیطی، دیتابیس‌های محلی، log، backup و node_modules را شامل نمی‌کند. پیش از استقرار، متغیرهای محیطی و دیتابیس production باید جداگانه طبق مستند استقرار تنظیم شوند.
