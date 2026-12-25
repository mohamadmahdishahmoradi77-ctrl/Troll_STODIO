import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../admin.html', import.meta.url), 'utf8');

test('admin workspace reads server pagination headers and requests the selected page', () => {
  assert.match(html, /res\.headers\.get\('X-Total-Pages'\)/);
  assert.match(html, /res\.headers\.get\('X-Page'\)/);
  assert.match(html, /url\+'\?page='\+currentPage\+'&limit=100'/);
});

test('content, tickets, and owner reports share working previous/next pagination controls', () => {
  assert.match(html, /function paginationMarkup\(\)/);
  assert.match(html, /data-admin-page=/);
  assert.match(html, /function renderContent\(\)[\s\S]*?paginationMarkup\(\)/);
  assert.match(html, /function renderTickets\(\)[\s\S]*?paginationMarkup\(\)/);
  assert.match(html, /function renderOwnerReports\(\)[\s\S]*?paginationMarkup\(\)/);
  assert.match(html, /currentPage=next;await loadContent\(\)/);
});

test('switching workspace tabs resets page and stale last pages recover after deletion', () => {
  assert.match(html, /activeTab=b\.dataset\.adminTab;currentPage=1;totalPages=1/);
  assert.match(html, /if\(currentPage>totalPages\)\{currentPage=totalPages;return loadContent\(\)\}/);
  assert.doesNotMatch(html, /Showing the first 100 records\. Refine or paginate from a future workspace update/);
});
