import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('Search only indexes content and restores combined filters from the URL', () => {
  const location = new URL('https://example.org/team/?from=share#search');
  const handlers = {};
  const input = { addEventListener(name, fn) { handlers[name] = fn; } };
  const buttons = ['all', 'guide', 'culture'].map(filter => ({
    dataset: { filter },
    setAttribute(name, value) { this[name] = value; },
    addEventListener(name, fn) { this[name] = fn; },
  }));
  const card = {
    dataset: { category: 'guide', search: '查看图例' },
    textContent: '阅读全文',
    querySelector(selector) {
      if (selector === '.card-body') return { append() {} };
      if (selector === 'h3') return { textContent: '地图 ABC' };
      return null;
    },
  };
  const nodes = { '#article-search': input, '#result-count': {}, '#search-empty': {} };
  const document = {
    querySelector: selector => nodes[selector],
    querySelectorAll: selector => selector === '[data-filter]' ? buttons : [card],
    createElement: () => ({}),
  };
  runInNewContext(readFileSync('team/filter.js', 'utf8'), {
    document, window: input, location, URL, URLSearchParams,
    history: { replaceState(_, title, url) { location.href = url.href; } },
  });
  input.value = '阅读全文';
  handlers.input();
  assert.equal(card.hidden, true);
  input.value = 'ａｂｃ 图例';
  handlers.input();
  buttons[1].click();
  assert.equal(card.hidden, false);
  const shared = location.href;
  buttons[2].click();
  assert.equal(card.hidden, true);
  location.href = shared;
  input.value = '';
  handlers.pageshow();
  assert.equal(input.value, 'ａｂｃ 图例');
  assert.equal(buttons[1]['aria-pressed'], 'true');
  assert.equal(card.hidden, false);
  buttons[0].click();
  input.value = '';
  handlers.input();
  assert.equal(location.search + location.hash, '?from=share#search');
});
