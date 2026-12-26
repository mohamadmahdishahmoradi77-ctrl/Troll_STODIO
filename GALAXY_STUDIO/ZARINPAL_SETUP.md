# GALAXY STUDIO — ZarinPal setup

این نسخه اتصال زرین‌پال را روی سیستم سفارش فعلی اضافه می‌کند. قیمت پک‌ها در Database به تومان ذخیره می‌شود و در صورت `ZARINPAL_CURRENCY=toman` قبل از ارسال به درگاه به ریال تبدیل می‌شود.

## Environment در cPanel

```text
ZARINPAL_MERCHANT_ID=YOUR_MERCHANT_ID
ZARINPAL_SANDBOX=false
ZARINPAL_CURRENCY=toman
APP_URL=https://YOUR-DOMAIN
```

مقادیر حساس را داخل `index.html` یا فایل‌های عمومی قرار ندهید.

## Database

در شروع برنامه، ستون‌های پرداخت برای `orders` به‌صورت idempotent اضافه می‌شوند. فایل `migrations/007_zarinpal_payment.sql` نیز برای اجرای دستی موجود است.

ستون‌ها: `gateway`, `authority`, `ref_id`, `paid_at`

## روند پرداخت

`صفحه پک → سفارش pending → /api/orders/:id/pay → ZarinPal → callback → verify → paid → مالکیت پک`

Callback URL:

```text
https://YOUR-DOMAIN/api/payments/zarinpal/callback
```

## نکات امنیتی

- مبلغ از Database خوانده می‌شود و مبلغ مرورگر قابل اعتماد نیست.
- `authority` روی همان سفارش ذخیره می‌شود.
- Verify فقط سمت سرور انجام می‌شود.
- callback تکراری دوباره سفارش را paid نمی‌کند.
- تا قبل از Verify موفق، سفارش `paid` نمی‌شود.

## تست قبل از انتشار

1. HTTPS فعال باشد.
2. Merchant ID واقعی روی سرور قرار گیرد.
3. یک پک تستی بسازید.
4. سفارش و انتقال به درگاه را تست کنید.
5. بازگشت و Verify را بررسی کنید.
6. در مدیریت `paid` و `ref_id` را بررسی کنید.
7. مالکیت پک کاربر را بررسی کنید.


## Final payment integration notes
- The payment gateway URL is generated only by `zarinpal.js`; `server.js` does not hard-code a StartPay URL.
- The same configured gateway base is used when an existing pending authority is resumed.
- `ZARINPAL_MERCHANT_ID` must remain server-side in the hosting environment.
- `APP_URL` must be the public HTTPS domain so the callback can reach `/api/payments/zarinpal/callback`.
- Use `ZARINPAL_SANDBOX=true` only with a ZarinPal test environment/account that supports the sandbox endpoint; use `false` for live payments.


### Production note
Migration `007_zarinpal_payment.sql` is safe to run repeatedly: it checks for each payment column and index before adding it.

A `package-lock.json` was intentionally not fabricated: generating a trustworthy lockfile requires resolving the exact npm package metadata. Run `npm install --package-lock-only --ignore-scripts` on the deployment/build machine with network access, then deploy the resulting lockfile and use `npm ci --omit=dev`.
