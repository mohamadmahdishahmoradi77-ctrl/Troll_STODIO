import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
test('canonical and sitemap share a validated HTTPS origin helper',()=>{
 assert.match(server,/function publicBaseUrl\(\)/);
 assert.match(server,/u\.protocol==='https:'&&!u\.username&&!u\.password\)return u\.origin/);
 assert.match(server,/const base=publicBaseUrl\(\)/);
});
test('robots does not advertise a malformed relative sitemap when APP_URL is absent',()=>{
 assert.match(server,/const sitemap=base\?`Sitemap: \$\{base\}\/sitemap\.xml/);
 assert.match(server,/\$\{sitemap\}/);
});
test('sitemap fails clearly instead of emitting a relative URL without an HTTPS base',()=>{
 assert.match(server,/if\(!base\)return res\.status\(503\)\.type\('text\/plain'\)\.send\('SITEMAP_BASE_URL_NOT_CONFIGURED'\)/);
 assert.match(server,/<url><loc>\$\{escXml\(base\+'\/'\)\}<\/loc><\/url>/);
});
