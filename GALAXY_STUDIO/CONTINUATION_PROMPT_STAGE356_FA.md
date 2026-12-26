# ادامه STELLAR GAME پس از Stage 356

نسخه `17.9.205` · آخرین Stage `356` · مقصد نهایی cPanel/LiteSpeed/Node.js/Express/MySQL روی Zenit (هنوز خرید/آماده نشده).

## مراحل باشگاه تکمیل‌شده
- 351: رابط یکپارچه `club.html` با هفت بخش.
- 352: تاریخچه XP و Coins با صفحه‌بندی، احراز هویت و user scope.
- 353: رویدادهای باشگاه و ثبت‌نام اتمیک، Migration 038، پنل مالک و Backup/Restore.
- 354: فهرست طرح‌های تشویقی upcoming/active/full/ended، تفکیک automatic/manual و تاریخچه رویداد پاداش.
- 355: Migration 039 و تاریخچه append-only ارتقای سطح؛ ثبت انتقال سطح از XP و تغییر قوانین مالک؛ endpoint صفحه‌بندی‌شده.
- 356: endpoint و UI تاریخچه نشان آبی دائمی سطح ۵۰، با فیلتر رویداد `club_level_50_auto_granted`.

## APIهای جدید
- `GET /api/club/ledger?type=xp|coins&page=1&limit=20`
- `GET /api/club/level-history?page=1&limit=20`
- `GET /api/club/blue-badge-history`
- `GET /api/club/incentives`
- `GET /api/club/events`
- `POST /api/club/events/:id/register`
- `POST /api/club/events/:id/cancel`
- `GET/POST/PATCH /api/admin/club/events` با کنترل owner-only

## تست Stage 356
- `npm test`: 875/875 موفق.
- MySQL واقعی و مرورگر واقعی اجرا نشده‌اند.
- آخرین Migration شماره 039 است؛ Stage 356 Migration ندارد.

## موارد باز
1. فرمول XP و عنوان‌های ۵۰ سطح نیازمند تصمیم مالک‌اند؛ فرمول پیشنهادی قطعی نشود.
2. artwork پنج خانواده/۵۰ مرحله هنوز کامل نیست؛ مرجع چهار خانواده ارائه نشده و نباید تصویر حدسی ساخته شود.
3. مسابقات با امتیاز، داوری، برنده و جایزه نیازمند قواعد رسمی‌اند.
4. انواع محصول غیر از پک فقط با منبع واقعی و روش تحویل واقعی اضافه شوند.
5. MySQL واقعی، مرورگر واقعی، cPanel، secrets و Zenit نیازمند محیط واقعی‌اند.

## ادامه
- از ZIP همین نسخه 17.9.205 ادامه بده.
- ابتدا رفتار UI/API، session و CSRF، خرید، event registration، ledger و level history را در مرورگر بررسی کن.
- سپس Migration 038/039 و تراکنش‌های هم‌زمان را روی MySQL واقعی تست کن.
- کارهای مستقل را بدون تأیید کاربر ادامه بده.
- پس از هر Stage اجرایی، ZIP کامل، تمام HTMLهای همان نسخه، index.html همان ZIP، گزارش و prompt ادامه را تحویل بده.
- هیچ تست اجرا نشده‌ای را موفق اعلام نکن؛ deployment روی Zenit تا آماده‌شدن واقعی هاست تأییدنشده است.
