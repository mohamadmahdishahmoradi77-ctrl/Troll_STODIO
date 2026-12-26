# ادامه STELLAR GAME پس از Stage 358

نسخه `17.9.207` · آخرین Stage `358` · مقصد cPanel/LiteSpeed/Node.js/Express/MySQL روی Zenit (هاست هنوز آماده/خریداری نشده).

## مراحل باشگاه
- 351: رابط هفت‌بخشی `club.html`.
- 352: تاریخچه XP/Coins صفحه‌بندی‌شده.
- 353: رویدادهای باشگاه و ثبت‌نام اتمیک، Migration 038.
- 354: کاتالوگ فازهای طرح تشویقی و تاریخچه رویداد پاداش.
- 355: تاریخچه ارتقای سطح، Migration 039.
- 356: تاریخچه نشان آبی خودکار سطح ۵۰.
- 357: فعالیت اجتماعی از دیدگاه‌های تأییدشده محتوای رایگان.
- 358: رتبه دقیق عضو از کل اعضای فعال دارای XP، نه فقط top 100.

## endpointهای مهم
- `GET /api/club/ledger?type=xp|coins&page=1&limit=20`
- `GET /api/club/level-history?page=1&limit=20`
- `GET /api/club/blue-badge-history`
- `GET /api/club/incentives`
- `GET /api/club/events`
- `GET /api/club/community-activity`
- `GET /api/club/leaderboard` اکنون دارای `my_rank` است.
- `POST /api/club/events/:id/register` و `/cancel`
- APIهای مالک رویداد: GET/POST/PATCH `/api/admin/club/events`.

## تست Stage 358
- `npm test`: 879/879 passed.
- آخرین Migration 039؛ Stage 358 migration ندارد.
- MySQL و مرورگر واقعی اجرا نشده‌اند.

## موارد باز
1. مرورگر واقعی و session/CSRF، رندر موبایل/دسکتاپ، جریان خرید/تحویل، ثبت‌نام رویداد و صفحات تاریخچه.
2. MySQL واقعی: اجرای Migrationهای 038/039، concurrency/transactions، EXPLAIN و Backup/Restore.
3. فرمول XP و عنوان‌های ۵۰ سطح هنوز نیازمند تصمیم مالک‌اند.
4. artwork پنج خانواده و ۵۰ مرحله؛ مرجع چهار خانواده هنوز کافی نیست.
5. مسابقات امتیازی، داوری و جایزه نیازمند قواعد رسمی.
6. محصولات جدید فقط با منبع واقعی و زیرساخت تحویل واقعی.
7. package-lock و نصب وابستگی‌ها در محیط شبکه‌دار؛ deploy روی Zenit پس از تهیه هاست.

ادامه را از ZIP نسخه 17.9.207 انجام بده. بدون تأیید کاربر مراحل مستقل را ادامه بده. هر Stage اجرایی باید ZIP کامل، index.html و تمام HTMLهای همان نسخه، گزارش و prompt ادامه داشته باشد. هیچ تست یا استقرار انجام‌نشده‌ای را موفق اعلام نکن.
