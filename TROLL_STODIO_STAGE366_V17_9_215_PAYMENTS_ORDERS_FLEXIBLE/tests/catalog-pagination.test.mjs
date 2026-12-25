import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('catalog pages expose load-more controls for every paginated catalog', () => {
  for (const [id, label] of [
    ['gamesLoadMore', 'Load more games'], ['packsLoadMore', 'Load more packs'],
    ['newsLoadMore', 'Load more news'], ['tutorialsLoadMore', 'Load more guides']
  ]) {
    assert.match(html, new RegExp(`id="${id}"[^>]*hidden>${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}<\/button>`));
  }
});

test('content pagination requests successive pages and appends rather than replacing earlier rows', () => {
  assert.ok(html.includes('const GT_CATALOG_PAGE_SIZE = 60;'));
  assert.ok(html.includes('async function gtLoadContent(type,page=1,append=false)'));
  assert.ok(html.includes('gtSetData(type,existing.concat(rows));'));
  assert.ok(html.includes('gtCatalogPaging[type].hasMore=rows.length===GT_CATALOG_PAGE_SIZE;'));
  assert.ok(html.includes('gtLoadContent(type,state.page+1,true);'));
});

test('game search pagination preserves the current filters and uses the server page parameter', () => {
  assert.ok(html.includes('limit:"48"'));
  assert.ok(html.includes('params.set("page",String(state.page+1));'));
  assert.ok(html.includes('gtSetData("games",games.concat(rows));'));
  for (const id of ['gamesLoadMore','packsLoadMore','newsLoadMore','tutorialsLoadMore']) {
    assert.ok(html.includes(`getElementById("${id}")`), `missing listener for ${id}`);
  }
});
