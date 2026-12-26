# GALAXY STUDIO V11 Production Test Checklist

## Core
- [ ] Chrome Android: login, purchase, payment callback, delivery, profile history
- [ ] Firefox: same core flow
- [ ] Samsung Internet: same core flow
- [ ] Safari iOS: same core flow and PWA
- [ ] Low-end Android: home, games, packs, profile, delivery page

## Payment
- [ ] ZarinPal request with real Merchant ID
- [ ] callback/verify
- [ ] duplicate callback idempotency

## Delivery
- [ ] code is not auto-copied
- [ ] copy button works
- [ ] four contacts open
- [ ] status by code only returns the logged-in user's order

## Admin
- [ ] sales today / revenue / pending orders / delivery requests / users
- [ ] analytics summary
- [ ] delivery verification
- [ ] backup create/download/restore

## Push
- [ ] configure VAPID_* in .env
- [ ] enable notification from Settings
- [ ] receive push while site is backgrounded

## Images
- [ ] new uploads produce WebP + AVIF
- [ ] cards use lazy loading and AVIF/WebP picture fallback
