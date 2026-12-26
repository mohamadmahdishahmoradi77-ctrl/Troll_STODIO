import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pages = ['index.html','account.html','admin.html','owner.html'];
function staticMarkup(name) {
  return fs.readFileSync(path.join(root,name),'utf8')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,'')
    .replace(/<!--[\s\S]*?-->/g,'');
}
function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return out;
}
for (const name of pages) {
  test(name+' has unique static IDs and valid label/ARIA references', () => {
    const html = staticMarkup(name);
    const ids = [...html.matchAll(/<[a-z][^>]*>/gi)].map(m=>attrs(m[0]).id).filter(Boolean);
    const duplicates = ids.filter((id,i)=>ids.indexOf(id)!==i);
    assert.deepEqual([...new Set(duplicates)],[], 'duplicate static IDs: '+[...new Set(duplicates)].join(', '));
    const idSet = new Set(ids);
    const missing=[];
    for (const tagMatch of html.matchAll(/<[a-z][^>]*>/gi)) {
      const a=attrs(tagMatch[0]);
      if(a.for && !idSet.has(a.for)) missing.push('for='+a.for);
      for(const key of ['aria-labelledby','aria-describedby']) if(a[key]) for(const ref of a[key].split(/\s+/)) if(ref&&!idSet.has(ref)) missing.push(key+'='+ref);
    }
    assert.deepEqual(missing,[], 'missing static references: '+missing.join(', '));
  });
}
