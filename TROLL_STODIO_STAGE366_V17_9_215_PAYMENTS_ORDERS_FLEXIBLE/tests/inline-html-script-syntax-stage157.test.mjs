import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const pages=['index.html','account.html','admin.html','owner.html'];
test('all inline scripts in the four main pages parse as JavaScript', async()=>{
 const dir=await mkdtemp(join(tmpdir(),'gt-inline-js-'));
 try{
  let checked=0;
  for(const page of pages){
   const html=await readFile(new URL('../'+page,import.meta.url),'utf8');
   const scripts=[...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>(.*?)<\/script\s*>/gis)];
   assert.ok(scripts.length>0,`${page} should contain inline scripts`);
   for(let i=0;i<scripts.length;i++){
    const file=join(dir,`${page.replace('.html','')}-${i}.mjs`);
    await writeFile(file,scripts[i][1]);
    const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
    assert.equal(result.status,0,`${page} inline script ${i+1}: ${result.stderr}`);
    checked++;
   }
  }
  assert.ok(checked>=20,`expected the main pages to contain the known inline script set, checked ${checked}`);
 } finally { await rm(dir,{recursive:true,force:true}); }
});
