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
  assert.strictEqual(I18N.tr('You gave Drone mod kit. (less effect: given recently)'), 'Подаровано: Набір модів для дронів. (слабший ефект: нещодавно вже дарували)');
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

test('number slots, contexts inside patterns, labels inside a line', () => {
  I18N.setLang('uk');
  assert.strictEqual(I18N.tr('trust +2'), 'довіра +2');
  assert.strictEqual(I18N.tr('trust drops'), 'trust drops', 'a number slot does not take words');
  assert.strictEqual(I18N.tr('Lyra and you: friends → close'), 'Lyra і ти: друзі → близькі');
  assert.strictEqual(I18N.tr('🎲 Intimacy (compliment): 9 − 2 (relationship) + 1 (mood) = 8 vs 8 — success · intimacy +1'),
    '🎲 Близькість (комплімент): 9 − 2 (стосунки) + 1 (настрій) = 8 проти 8 — успіх · близькість +1');
});

test('a value never swallows the next sentence, part or item', () => {
  I18N.setLang('uk');
  assert.strictEqual(I18N.tr('Encounter: A Pirate raider cuts across our course and demands cargo (fast; breaks off when hurt). Lyra would choose: Fight.'),
    'Зустріч: Піратський рейдер перетинає нам курс і вимагає вантаж (швидкий; тікає, коли поранений). Lyra обрала б: Битися.');
  assert.strictEqual(I18N.tr('Why: intimacy +1 (intimacy: success); affinity +1 (you took her advice and said so)'),
    'Чому: близькість +1 (близькість: успіх); симпатія +1 (її пораду прийнято, і це сказано вголос)');
  assert.strictEqual(I18N.tr('Feels pushed: kiss ×2, cheer up ×1'), 'Відчуває тиск: поцілунок ×2, підбадьорити ×1');
  assert.strictEqual(I18N.tr('Relationship: affinity +1, intimacy +1 (downtime together, just the two of you)'), 'Стосунки: симпатія +1, близькість +1 (відпочинок разом, лише ви двоє)');
});

test('the game\'s own messages: encounters and fights from the real logic come out in Ukrainian', () => {
  const SD = require('../src/logic.js');
  I18N.setLang('uk');
  const left = new Set();
  const names = new RegExp(SD.BOSS_EPITHET.concat(SD.BOSS_FIRST).join('|'), 'g');   // 0.12.5: pirate leaders' names are names
  const check = x => { if (x == null) return; const t = I18N.tr(String(x)); if (/[A-Za-z]{3,}/.test(t.replace(names, '').replace(/Lyra|FTL/g, ''))) left.add(t); };
  for (let seed = 1; seed < 60; seed++) {
    const s = SD.newGame(seed); s.sector = 1 + seed % 4; s.stats.trips = 5;
    s.companion.character = { name: 'Lyra' };
    SD.startTravel(s, { kind: 'asteroid', id: SD.sectorOf(s).asteroids[0].id });
    for (let i = 0; i < 3000 && !s.encounter; i++) SD.tick(s, 0.1);
    if (!s.encounter) continue;
    const v = SD.encounterView(s);
    [v.title, v.desc].concat(...v.options.map(o => [o.label, o.cost, o.reason])).forEach(check);
    const r = SD.chooseEncounter(s, v.options[seed % v.options.length].id);
    if (s.encounter && s.encounter.stage === 'fight') {
      const cv = SD.combatView(s);
      [cv.foe.name, cv.foe.desc, cv.you.weapon, cv.intent].concat(...cv.actions.map(o => [o.label, o.sub, o.reason])).forEach(check);
      SD.combatAuto(s);
    }
    if (s.encounter && s.encounter.result) [].concat(s.encounter.result.lines, s.encounter.result.log).forEach(check);
  }
  assert.deepStrictEqual([...left], []);
});

test('every language covers the same lines (same keys as Ukrainian)', () => {
  const keys = d => new Set([...d.exact.keys()].concat(d.patterns.map(p => 're:' + p.re.source), d.inline.map(([a]) => '@@' + a)));
  const uk = keys(I18N.dicts.uk);
  for (const [l, d] of Object.entries(I18N.dicts)) {
    if (l === 'uk') continue;
    const k = keys(d);
    assert.deepStrictEqual([...uk].filter(x => !k.has(x)), [], `${l} lacks lines that uk has`);
    assert.deepStrictEqual([...k].filter(x => !uk.has(x)), [], `${l} has lines that uk lacks`);
  }
});

test('Russian: plurals, contexts, a fight line', () => {
  I18N.setLang('ru');
  assert.strictEqual(I18N.tr('Sold 1 units for 8 cr.'), 'Продано 1 единица за 8 кр.');
  assert.strictEqual(I18N.tr('Sold 3 units for 24 cr.'), 'Продано 3 единицы за 24 кр.');
  assert.strictEqual(I18N.tr('Sold 12 units for 96 cr.'), 'Продано 12 единиц за 96 кр.');
  assert.strictEqual(I18N.tr('close', 'stage'), 'близкие');
  assert.strictEqual(I18N.tr('Lyra and you: friends → close'), 'Lyra и ты: друзья → близкие');
  assert.strictEqual(I18N.tr('Their missiles: graze (9).'), 'Их оружие (ракеты): касательное попадание (9).');
  assert.strictEqual(I18N.tr('Feels pushed: kiss ×2, cheer up ×1'), 'Чувствует давление: поцелуй ×2, подбодрить ×1');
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

test('0.15.3: a too-early refusal says from which stage it opens, in both stages\' words', () => {
  I18N.setLang('ru');
  assert.strictEqual(I18N.tr('🎲 Intimacy (show breasts): too early for this (acquaintances; from close) — refused'), '🎲 Близость (show breasts): рано для этого (знакомые; с этапа «близкие») — отказ');
  I18N.setLang('en');
});

test('0.17.8: a male companion — English turns her to him, the male lines lay over the usual ones', () => {
  I18N.setLang('en'); I18N.setSex('man');
  try {
    assert.strictEqual(I18N.tr('She wants you to give her a hug.'), 'He wants you to give him a hug.');
    assert.strictEqual(I18N.tr('Her mood: calm. Let her rest; she keeps it for herself.'), 'His mood: calm. Let him rest; he keeps it for himself.');
    assert.strictEqual(I18N.tr('Is it the same woman? Use this face, or dress her again.'), 'Is it the same man? Use this face, or dress him again.');
    assert.strictEqual(I18N.tr('Sell cargo'), 'Sell cargo');
    I18N.setLang('uk');
    assert.strictEqual(I18N.tr('She put it on.'), 'Він одразу вдягнув.');
    assert.strictEqual(I18N.tr('Mira is drunk'), 'Mira п\'яний');
    I18N.setLang('ru');
    assert.strictEqual(I18N.tr('She put it on.').startsWith('Он '), true);
    // no "she" left in a male game: every line written about her, in both languages
    for (const l of ['uk', 'ru']) {
      I18N.setLang(l);
      const she = l === 'uk' ? /(^|[^а-яіїєґ'])вона(?![а-яіїєґ'])/i : /(^|[^а-яё])она(?![а-яё])/i;
      for (const k of I18N.dicts[l].exact.keys()) if (/\b(she|her)\b/i.test(k)) assert.ok(!she.test(I18N.tr(k)), `${l}: "${k}" still says she: ${I18N.tr(k)}`);
    }
  } finally { I18N.setSex('woman'); I18N.setLang('en'); }
  I18N.setLang('uk');
  assert.strictEqual(I18N.tr('She put it on.'), 'Вона одразу вдягла.');
  I18N.setLang('en');
});

test('0.17.8: the male lines are sound — each has its usual line, uk and ru cover the same, values match the key', () => {
  for (const l of ['uk', 'ru']) {
    const m = I18N.males[l], d = I18N.dicts[l];
    assert.ok(m && m.exact.size + m.patterns.length > 200, `${l}: male lines missing`);
    for (const k of m.exact.keys()) assert.ok(d.exact.has(k), `${l}@m: no usual line for ${k}`);
    const src = new Set(d.patterns.map(p => p.re.source));
    for (const p of m.patterns) {
      assert.ok(src.has(p.re.source), `${l}@m: no usual line for ${p.re.source}`);
      for (const x of p.to.matchAll(/\{(\w+)((?:\|[^|}]*)*)\}/g)) assert.ok(p.names.includes(x[1]), `${l}@m: {${x[1]}} not in ${p.re.source}`);
    }
  }
  const keys = m => new Set([...m.exact.keys()].concat(m.patterns.map(p => p.re.source)));
  assert.deepStrictEqual([...keys(I18N.males.uk)].filter(k => !keys(I18N.males.ru).has(k)), []);
});

for (const [name, fn] of tests) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}
console.log(`\n${passed}/${tests.length} passed`);
