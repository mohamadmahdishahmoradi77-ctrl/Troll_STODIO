import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');

test('admin tutorial editor provides public/pack access and multi-pack selection with None',()=>{
 const html=read('admin.html');
 assert.match(html,/field-access_mode/);
 assert.match(html,/Free \/ public/);
 assert.match(html,/Restricted to a pack/);
 assert.match(html,/None \/ independent tutorial/);
 assert.match(html,/body\.pack_ids=select\?\[\.\.\.select\.selectedOptions\]/);
});

test('admin workspace includes server-backed add, edit and disable controls for game download methods',()=>{
 const html=read('admin.html');
 assert.match(html,/data-manage-downloads/);
 assert.match(html,/data-edit-download/);
 assert.match(html,/data-disable-download/);
 assert.match(html,/private_url/);
});

test('account and storefront libraries expose a purchased-packs section backed by the API',()=>{
 for(const file of ['index.html','account.html']){
  const html=read(file);
  assert.match(html,/data-library-tab="purchased-packs"/);
  assert.match(html,/\/profile\/packs\/purchased/);
  assert.match(html,/OWNED BY YOU/);
 }
});

test('pack detail page separates games and tutorials and loads server-provided contents',()=>{
 const html=read('index.html');
 assert.match(html,/id="packRelatedGames"/);
 assert.match(html,/id="packRelatedTutorials"/);
 assert.match(html,/\/packs\/"\+encodeURIComponent\(item\.id\)\+"\/contents/);
 assert.match(html,/packTutorialsPanel/);
});
