// Run: node tests/i18n.test.js — the translation engine and the dictionaries (no browser).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const I18N = require('../src/i18n.js');
for (const f of fs.readdirSync(path.join(__dirname, '../src')).filter(f => /^lang-[a-z]+\.js$/.test(f))) require('../src/' + f);

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('English is the base: with lang en nothing changes', () => {
  I18N.setLang('en');
  assert.strictEqual(I18N.tr('Sell cargo'), 'Sell cargo');
  assert.strictEqual(I18N.tr('Sold 5 units for 40 cr.'), 'Sold 5 units for 40 cr.');
});

test('exact lines, patterns with values, plural forms', () => {
  I18N.setLang('uk');
  assert.strictEqual(I18N.tr('Sell cargo'), 'Продати вантаж');
  assert.strictEqual(I18N.tr('Sold 1 units for 8 cr.'), 'Продано 1 одиницю за 8 кр.');
  assert.strictEqual(I18N.tr('Sold 3 units for 24 cr.'), 'Продано 3 одиниці за 24 кр.');
  assert.strictEqual(I18N.tr('Sold 11 units for 88 cr.'), 'Продано 11 одиниць за 88 кр.');
  assert.strictEqual(I18N.tr('Sold 22 units for 1 cr.'), 'Продано 22 одиниці за 1 кр.');
  assert.deepStrictEqual([1, 2, 5, 11, 12, 21, 22, 25, 111, 1.5].map(I18N.pluralIndex), [0, 1, 2, 2, 2, 0, 1, 2, 2, 1]);
});

test('values inside a pattern are translated when they are known words', () => {
  I18N.setLang('uk');
  assert.strictEqual(I18N.tr('Arrived at Cobalt asteroid.'), 'Прибули до астероїда (Кобальт).');
  assert.strictEqual(I18N.tr('Mood: calm'), 'Настрій: спокійна');
  assert.strictEqual(I18N.tr('Arrived in sector Kessel Reach.'), 'Прибули в сектор Kessel Reach.', 'names stay');
});

test('a line of parts is translated part by part; unknown parts and whitespace stay', () => {
  I18N.setLang('uk');
  assert.strictEqual(I18N.tr('12 fuel · ~9s'), '12 палива · ~9 с');
  assert.strictEqual(I18N.tr('  Refuel '), '  Заправитись ');
  assert.strictEqual(I18N.tr('Some brand new line · 5 fuel'), 'Some brand new line · 5 палива');
  assert.strictEqual(I18N.tr('Totally unknown text'), 'Totally unknown text');
  assert.ok(I18N.misses.has('Totally unknown text'), 'a miss is recorded for the coverage report');
  assert.strictEqual(I18N.tr('You gave Drone mod kit. (less effect: given recently)'), 'Подаровано: Набір модів для дронів. (слабший ефект: нещодавно вже дарував)');
});

test('context picks the meaning of a word with several', () => {
  I18N.setLang('uk');
  assert.strictEqual(I18N.tr('close'), 'близько');
  assert.strictEqual(I18N.tr('close', 'stage'), 'близькі');
  assert.strictEqual(I18N.tr('friends', 'stage'), 'друзі');
});

test('translated text is not translated again', () => {
  I18N.setLang('uk');
  const once = I18N.tr('Return to map');
  assert.strictEqual(I18N.tr(once), once);
});

test('an unknown language falls back to English', () => {
  I18N.setLang('xx');
  assert.strictEqual(I18N.lang, 'en');
  assert.strictEqual(I18N.tr('Sell cargo'), 'Sell cargo');
});

test('dictionaries are sound: every {value} in a translation exists in its key, plural forms come in threes', () => {
  for (const [l, d] of Object.entries(I18N.dicts)) {
    const entries = [...d.exact.entries()].concat(d.patterns.map(p => [p.re.source, p.to, p.names]));
    for (const [k, v, names] of entries) {
      assert.ok(typeof v === 'string' && v.trim(), `${l}: empty translation for ${k}`);
      for (const m of v.matchAll(/\{(\w+)((?:\|[^|}]*)*)\}/g)) {
        assert.ok(names && names.includes(m[1]), `${l}: {${m[1]}} is not in the key ${k}`);
        if (m[2]) assert.strictEqual(m[2].split('|').length - 1, 3, `${l}: plural needs 3 forms in ${v}`);
      }
    }
  }
});

for (const [name, fn] of tests) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}
console.log(`\n${passed}/${tests.length} passed`);
