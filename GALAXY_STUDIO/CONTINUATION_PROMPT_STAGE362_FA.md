# پرامپت ادامه پروژه STELLAR GAME پس از Stage 362

پروژه را از ZIP واقعی Stage 362 / نسخه 17.9.211 ادامه بده. همین ZIP مرجع قطعی فایل‌ها است.

## وضعیت فعلی
- هدف استقرار cPanel + LiteSpeed + Node.js + Express + MySQL روی Zenit است؛ هاست Zenit هنوز تهیه/در این محیط متصل نشده و هیچ استقرار واقعی ادعا نشده است.
- Stage 362 صفحه `club.html` را از نو با تجربه انگلیسی‌زبان و معماری کامل‌تر اعضا جایگزین کرد.
- مبنای Stage362: `GAME_TROLL_STAGE361_V17_9_210_NO_OLD_CLUB_HTML.zip`.
- مرجع بصری `ADM.zip` است: سه MHT snapshot شامل Epic Games Store Discover، Epic Games Store Distribution و Epic Developer Community Learning. Snapshotها HTML/CSS/assets دارند؛ JavaScript مستقل اصلی Epic در آن‌ها تأیید نشده است. هرگز ادعا نکن تمام کد Epic در دسترس بوده است.
- لوگوی اصلی `assets/images/logo.jpg` بدون تغییر استفاده می‌شود.
- تمام متن‌های قابل‌مشاهده در Club باید انگلیسی و LTR باشند.

## معماری و قوانین محصول
- هفت بخش: Home، My Account & Assets، Progress & Achievements، Incentives & Rewards، Store & Orders، Community & Events، Help & Support.
- VIP مستقل از منوی باشگاه است؛ Account Settings در `account.html` باقی می‌ماند.
- XP فقط از طرح تشویقی معتبر؛ خرید/انتقال/خرج XP ممنوع.
- GT Coins مستقل؛ تبدیل به XP یا انتقال ممنوع.
- ورود روزانه به‌تنهایی XP یا Coins تولید نمی‌کند.
- Blue Badge در Level 50 خودکار و دائمی است؛ خریدنی نیست و درخواست عمومی ندارد.
- هیچ محصول، رویداد، نشان، reward، گزارش یا مزیت ساختگی نمایش نده.
- کتابخانه شخصی بازی‌ها اضافه نشود.
- Backend و APIهای موجود را حفظ کن؛ HTML قدیمی باشگاه حذف‌شده، نه Backend.

## Stage362 تغییرات
- `club.html` جایگزین شد؛ navigation افقی storefront-style، زیرصفحه‌ها و layout responsive دارد.
- SVGهای GT Coin، XP، Blue Badge و Level Emblem در `assets/club/` افزوده شدند.
- Service Worker cache به `game-troll-v16` تغییر و SVGها precache شدند.
- نسخه `17.9.211` در package.json و VERSION.txt.
- تست اختصاصی Stage362 و اصلاح تست Service Worker اضافه شد.
- Full suite: 893/893 پاس؛ offline gate پاس؛ schema audit 72 required / 73 runtime؛ migration safety 001–039 پاس.
- Chromium headless دوبار timeout شد؛ screenshot/visual browser test انجام‌شده محسوب نمی‌شود.
- MySQL، پرداخت، SMTP، cPanel و Zenit تست نشده‌اند؛ node_modules و package-lock غایب‌اند.

## اولویت‌های مرحله بعد
1. بررسی DOM/CSS و رفتارهای زیرصفحه‌ها به‌صورت دقیق؛ اصلاح با توجه به ADM snapshots و بدون تغییر لوگو.
2. راه‌اندازی مرورگر واقعی با روش قابل‌اعتماد و گرفتن screenshot دسکتاپ/موبایل؛ اگر ممکن نبود صریحاً ثبت کن.
3. بررسی اشکال‌های runtime جاوااسکریپت و navigation، به‌خصوص tabها، history و حالت خطا.
4. ارزیابی دسترس‌پذیری، keyboard navigation، فرم‌ها، focus، contrast و reduced motion.
5. بررسی API gapها؛ فقط اگر منطق و مجوز و persistence کامل قابل‌پیاده‌سازی است endpoint اضافه کن؛ در غیر این صورت feature را disabled/documented نگه دار.
6. حفظ قراردادهای امنیتی، CSRF، idempotency و صلاحیت سمت سرور.
7. اجرای کامل تست‌ها، offline gate، schema/migration audit و بسته‌بندی.

## تحویل اجباری پس از هر Stage
- ZIP کامل پروژه.
- `index.html` اصلی استخراج‌شده از همان ZIP.
- تمام فایل‌های HTML پروژه از همان نسخه (نه فقط index).
- ZIP جداگانهٔ تمام HTMLها.
- گزارش مرحله، گزارش تست، continuation prompt و SHA-256.
- تمام تحویلی‌ها باید از همان نسخه و ZIP واقعی باشند.

## قواعد اجرایی
- مراحل را پیوسته و بدون انتظار تأیید غیرضروری انجام بده.
- هیچ تست، اصلاح یا استقرار انجام‌نشده‌ای را انجام‌شده اعلام نکن.
- نتیجهٔ تست static را از browser/runtime و محیط واقعی جدا نگه دار.
- فایل ZIP و تمام HTMLها را قبل از ارائه واقعاً استخراج/بررسی کن.
