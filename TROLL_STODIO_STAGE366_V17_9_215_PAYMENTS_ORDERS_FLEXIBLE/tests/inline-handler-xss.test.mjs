import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../gt-unified.js', import.meta.url), 'utf8');

// Dynamic values in inline handlers must be serialized as JS literals and HTML-attribute escaped.
assert.match(source, /function gtInlineArg\(value\)\{return esc\(JSON\.stringify\(String\(value\?\?'[^']*'\)\)\)\}/);
for (const pattern of [
  /onclick="gtMark\('\$\{n\.id\}'\)"/,
  /onclick="gtTicketView\('\$\{t\.id\}'\)"/,
  /onclick="gtContentDelete\('\$\{type\}'/,
  /onsubmit="gtCreateOrder\(event,'\$\{esc\(id\)\}'\)"/,
  /onsubmit="gtSubmitTicket\(event,'\$\{esc\(id\)\}'\)"/,
  /onclick="navigator\.clipboard\?\.writeText\('\$\{esc\(d\.instruction\)\}'\)/,
  /onclick="\$\{action\}"/,
]) assert.doesNotMatch(source, pattern);

assert.match(source, /onclick="gtCopyLinkInstruction\('rubika'\)"/);
assert.match(source, /onclick="gtCopyLinkInstruction\('telegram'\)"/);
assert.match(source, /onclick="gtGamePrimaryAction\(\)"/);
assert.match(source, /function gtGamePrimaryAction\(\)/);
assert.match(source, /function gtCopyLinkInstruction\(kind\)/);

console.log('Inline-handler XSS regression tests passed.');
