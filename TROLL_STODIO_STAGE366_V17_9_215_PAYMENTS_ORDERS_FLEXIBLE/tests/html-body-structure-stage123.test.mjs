import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pages = ['index.html','account.html','admin.html','owner.html'];

test('all primary HTML pages have one ordered html/head/body boundary', () => {
  for (const name of pages) {
    const s = fs.readFileSync(path.join(root,name),'utf8').toLowerCase();
    assert.equal((s.match(/<html\b/g)||[]).length,1, name+' must have one html start tag');
    assert.equal((s.match(/<head\b/g)||[]).length,1, name+' must have one head start tag');
    assert.equal((s.match(/<body\b/g)||[]).length,1, name+' must have one body start tag');
    assert.equal((s.match(/<\/body\s*>/g)||[]).length,1, name+' must have one body end tag');
    assert.equal((s.match(/<\/html\s*>/g)||[]).length,1, name+' must have one html end tag');
    assert.ok(s.indexOf('<head') < s.indexOf('</head>') && s.indexOf('</head>') < s.indexOf('<body'), name+' head/body order invalid');
    assert.ok(s.indexOf('<body') < s.indexOf('</body>') && s.indexOf('</body>') < s.lastIndexOf('</html>'), name+' body/html order invalid');
  }
});

test('index scripts all precede the closing body tag', () => {
  const s = fs.readFileSync(path.join(root,'index.html'),'utf8').toLowerCase();
  assert.ok(s.lastIndexOf('<script') < s.indexOf('</body>'), 'no script tag may appear after </body>');
  assert.ok(s.lastIndexOf('</script>') < s.indexOf('</body>'), 'all scripts must close before </body>');
});
