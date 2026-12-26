import assert from 'node:assert/strict';
import fs from 'node:fs';

const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
assert.match(sw, /const CACHE='galaxy-studio-v21';/, 'cache namespace must change when shipped assets change');
assert.match(sw, /u\.pathname\.startsWith\('\/api\/'\)/, 'API responses must bypass the service-worker cache');
assert.match(sw, /u\.searchParams\.has\('reset'\)/, 'password-reset URLs must bypass the service-worker cache');
assert.match(sw, /u\.searchParams\.has\('token'\)/, 'token-bearing URLs must bypass the service-worker cache');
assert.match(sw, /u\.searchParams\.has\('code'\)/, 'code-bearing URLs must bypass the service-worker cache');
console.log('Service worker security tests passed: cache versioning and sensitive URL bypass.');
