import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../gt-unified.js', import.meta.url), 'utf8');

// Profile values must not be interpolated into an inline JavaScript handler.
assert.match(source, /onclick="gtProfileEditCurrent\(\)"/);
assert.doesNotMatch(source, /onclick="gtProfileEdit\('\$\{esc\(u\.username\)\}/);

// Values are escaped for their HTML attribute context before being placed in form fields.
assert.match(source, /id="gtPU" value="\$\{esc\(u\)\}"/);
assert.match(source, /id="gtPE" type="email" value="\$\{esc\(e\)\}"/);
assert.match(source, /id="gtPA" value="\$\{esc\(a\)\}"/);
assert.match(source, /function gtProfileEditCurrent\(\)/);

console.log('Profile XSS regression tests passed: no user data in inline JS and escaped profile form attributes.');
