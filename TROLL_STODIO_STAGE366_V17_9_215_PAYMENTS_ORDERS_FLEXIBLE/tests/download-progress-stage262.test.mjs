import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('download status exposes accessible progress and byte counts when content length is known', () => {
  assert.match(html, /className='download-progress'/);
  assert.match(html, /setAttribute\('role','progressbar'\)/);
  assert.match(html, /aria-valuenow/);
  assert.match(html, /function formatDownloadBytes\(value\)/);
  assert.match(html, /formatDownloadBytes\(received\)\+' of '\+formatDownloadBytes\(total\)/);
  assert.match(html, /Math\.round\(progress\)/);
});

test('download reader handles streamed chunks and leaves errors on the same retryable control', () => {
  assert.match(html, /response\.body\.getReader\(\)/);
  assert.match(html, /const part=await reader\.read\(\)/);
  assert.match(html, /setDownloadStatus\(statusElement,'error','Download failed'/);
  assert.match(html, /button\.textContent='Try again'/);
  assert.match(html, /window\.setTimeout\(\(\)=>URL\.revokeObjectURL\(url\),60000\)/);
});

test('backup download buttons keep the Blob URL alive long enough for the browser to process it', async () => {
  const { readFile } = await import('node:fs/promises');
  const account = await readFile(new URL('../account.html', import.meta.url), 'utf8');
  const owner = await readFile(new URL('../owner.html', import.meta.url), 'utf8');
  for (const source of [html, account]) {
    assert.match(source, /window\.setTimeout\(\(\)=>URL\.revokeObjectURL\(url\),60000\)/);
    assert.match(source, /Backup download request sent\. Check your browser downloads\./);
  }
  assert.match(owner, /window\.setTimeout\(\(\)=>URL\.revokeObjectURL\(url\),60000\)/);
  assert.match(owner, /Backup download request sent\. Check your browser downloads\./);
});

test('backup download controls show preparing, success-request and retryable error states', async () => {
  const { readFile } = await import('node:fs/promises');
  const account = await readFile(new URL('../account.html', import.meta.url), 'utf8');
  const owner = await readFile(new URL('../owner.html', import.meta.url), 'utf8');
  for (const source of [html, account]) {
    assert.match(source, /d\.textContent='Preparing…'/);
    assert.match(source, /d\.textContent='Download again'/);
    assert.match(source, /d\.textContent='Try again'/);
    assert.match(source, /Preparing backup download…/);
    assert.match(source, /The backup file is empty/);
  }
  assert.match(owner, /b\.textContent='Preparing…'/);
  assert.match(owner, /b\.textContent='Download again'/);
  assert.match(owner, /if\(b\.dataset\.downloadBackup\)b\.textContent='Try again'/);
  assert.match(owner, /Preparing backup download…/);
});
