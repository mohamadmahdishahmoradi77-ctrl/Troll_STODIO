# Payment production notes

## Payment concurrency hardening
The payment initialization route in `server.js` now prevents duplicate concurrent payment initialization for the same order within the running Node.js process.

The existing architecture remains unchanged:
- `server.js` owns order/payment routes and the ZarinPal callback.
- `zarinpal.js` owns ZarinPal API request/verify/redirect logic.

This is an application-level duplicate-click guard. A live deployment must still be tested end-to-end with MySQL and ZarinPal callback/verify.

## Callback idempotency fix
The successful payment callback now uses an atomic MySQL status transition with `affectedRows`, verifies the same ZarinPal authority, and sends the success notification only for the first successful transition. Repeated/concurrent callbacks are treated idempotently.

## Final callback isolation
Payment state transitions are independent from user notification delivery. If notification insertion fails after a verified payment, the order remains paid and the callback still returns payment success; notification errors are logged separately.
