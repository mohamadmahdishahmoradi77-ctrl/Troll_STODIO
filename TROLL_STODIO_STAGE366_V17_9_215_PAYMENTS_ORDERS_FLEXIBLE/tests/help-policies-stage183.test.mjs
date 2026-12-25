import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
test('footer exposes all five Help destinations', () => { for (const id of ['termsLink','privacyLink','refundLink','faqLink','contactHelpLink']) assert.match(html, new RegExp(`id="${id}"`)); });
test('Help pages replace temporary copy with substantive content', () => { assert.match(html,/const helpPages=\{/); for (const key of ['terms','privacy','refund','faq','contact']) assert.match(html,new RegExp(`\\b${key}:`)); assert.doesNotMatch(html,/Pack access, purchase terms and permitted use should be defined before launch/); assert.doesNotMatch(html,/Production privacy terms should explain account data/); });
test('unconfirmed business details are not presented as facts', () => { assert.match(html,/must be completed before publication/); assert.match(html,/must be confirmed before launch/); assert.match(html,/Only verified support channels and response-time commitments should be published/); });
test('all five links are bound to modal openers', () => { for (const id of ['termsLink','privacyLink','refundLink','faqLink','contactHelpLink']) assert.match(html,new RegExp(`#${id}.*?onclick=openHelp`)); });
