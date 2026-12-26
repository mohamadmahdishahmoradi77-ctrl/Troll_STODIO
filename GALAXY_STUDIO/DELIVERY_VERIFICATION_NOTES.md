# GALAXY STUDIO — Delivery verification flow

After a pack is paid, the user presses **دریافت پک**. The server creates a unique code like `GT-AB12CD34` and stores it on the order.

The user sees four contact buttons:
- Telegram 1
- Telegram 2
- Rubika 1
- Rubika 2

The contact URLs are configured with environment variables in `.env`:
`DELIVERY_TELEGRAM_1_URL`, `DELIVERY_TELEGRAM_2_URL`, `DELIVERY_RUBIKA_1_URL`, `DELIVERY_RUBIKA_2_URL`.

The site also notifies active admins inside the site's notification system when a delivery code is first created.

Admin panel:
**مدیریت → تأیید دریافت پک**

Enter the delivery code to see the user, pack, amount, payment status, selected contact channel and delivery status. Admin can then approve or reject the code. The decision is recorded in the order and audit log, and the user receives an in-site notification.

Important: the site does not automatically send private messages through Telegram or Rubika. The selected button opens the configured contact page and copies the delivery code so the user can send it to the admin.
