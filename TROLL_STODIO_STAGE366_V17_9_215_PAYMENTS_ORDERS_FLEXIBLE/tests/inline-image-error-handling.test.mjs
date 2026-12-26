import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
assert.doesNotMatch(html, /\sonerror\s*=/i, 'inline onerror attributes should not be used');
assert.equal((html.match(/data-remove-on-error="true"/g) || []).length, 3, 'all three dynamic image templates must opt into safe error handling');
assert.match(html, /window\.addEventListener\("error",event=>\{const target=event\.target;if\(target instanceof HTMLImageElement&&target\.dataset\.removeOnError==="true"\)target\.remove\(\);\},true\)/, 'capture-phase listener must preserve failed-image removal behavior');
console.log('Inline image error handling test passed: no inline onerror attributes; all three image templates retain safe removal behavior.');
