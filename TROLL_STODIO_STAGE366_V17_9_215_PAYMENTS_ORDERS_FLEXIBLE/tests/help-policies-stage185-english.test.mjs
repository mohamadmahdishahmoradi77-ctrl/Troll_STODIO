import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('help policy titles remain in English', () => {
  for (const title of ['Terms of Use', 'Privacy Policy', 'Refund & Cancellation Policy', 'Frequently Asked Questions', 'Contact & Support']) {
    assert.ok(html.includes(title), `Missing English help title: ${title}`);
  }
});

test('help content is English, not the Persian replacement', () => {
  assert.match(html, /Welcome to TROLL STODIO/);
  assert.match(html, /This policy explains how TROLL STODIO/);
  assert.match(html, /How do I create or access an account\?/);
  assert.doesNotMatch(html, /شرایط استفاده|حریم خصوصی|سؤالات متداول|تماس و پشتیبانی/);
});

test('all five help links are wired to the English help pages', () => {
  for (const id of ['termsLink', 'privacyLink', 'refundLink', 'faqLink', 'contactHelpLink']) {
    assert.ok(html.includes(`#${id}`) || html.includes(`"${id}"`), `Missing handler reference: ${id}`);
  }
  assert.match(html, /openHelp\("terms","Terms of Use"\)/);
  assert.match(html, /openHelp\("privacy","Privacy Policy"\)/);
  assert.match(html, /openHelp\("refund","Refund & Cancellation Policy"\)/);
  assert.match(html, /openHelp\("faq","Frequently Asked Questions"\)/);
  assert.match(html, /openHelp\("contact","Contact & Support"\)/);
});
