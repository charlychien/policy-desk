import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EN, setLanguage, t } from '../public/i18n.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const chinese = /[\u4e00-\u9fff]/;
const literals = source => [...source.matchAll(/'([^'\n]*)'/g)].map(m => m[1].replace(/\\'/g, "'")).filter(value => chinese.test(value));

test('every Chinese text on the page and in the filter labels has an English translation', () => {
  const html = read('../public/index.html');
  const markup = [...html.matchAll(/>([^<>]+)</g), ...html.matchAll(/(?:placeholder|aria-label|data-hint)="([^"]+)"/g)]
    .map(m => m[1].trim()).filter(value => chinese.test(value));
  const app = read('../public/app.js');
  const script = literals(app).filter(value => value !== '中文');
  assert.ok(markup.length > 100 && script.length > 80);
  const missing = [...markup, ...script, ...literals(read('../src/facets.js'))].filter(value => !Object.hasOwn(EN, value));
  assert.deepEqual([...new Set(missing)], []);
  // Chinese left outside quoted strings would be template text that bypasses translation.
  assert.doesNotMatch(app.replace(/'[^'\n]*'/g, "''"), chinese);
});
test('translation defaults to English, fills placeholders and keeps unknown text', () => {
  assert.equal(t('已 {n} 秒', { n: 5 }), '5s elapsed');
  setLanguage('zh');
  assert.equal(t('已 {n} 秒', { n: 5 }), '已 5 秒');
  assert.equal(t('not a key {n}', { n: '$&' }), 'not a key $&');
});
