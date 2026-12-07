// node tests/fight.test.js — the new ship fight prototype (src/fight.js)
const assert = require('assert');
const FX = require('../src/fight.js');
let n = 0; const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const mv = (hits, extra) => Object.assign({ k: 'x', name: 'X', hits: hits.map(h => ({ dmg: h[0], m: h[1] === 'm' })), block: 0 }, extra || {});
const solo = (seed, group) => { const f = FX.newFight({ seed, group: group || 'lone' }); f.you.energy = 3; return f; };

t('a fight starts with the class energy, its hand and a move on every enemy ship', () => {
  for (const g of Object.keys(FX.GROUPS)) for (const sh of ['T1', 'T5']) {
    const f = FX.newFight({ seed: 5, group: g, ship: sh }), S = FX.shipDeck(sh);
    assert.strictEqual(f.you.energy, S.energy); assert.strictEqual(f.hand.length, S.hand);
    assert.strictEqual(f.foes.length, FX.GROUPS[g].foes.length);
    for (const x of FX.view(f).foes) assert.ok(x.move.title, g);
  }
  assert.ok(FX.shipDeck('T5').energy > FX.shipDeck('T1').energy);
});
t('the same seed plays the same', () => {
  const a = FX.newFight({ seed: 9 }), b = FX.newFight({ seed: 9 });
  assert.deepStrictEqual(a.hand, b.hand); assert.deepStrictEqual(a.foes.map(x => x.intent), b.foes.map(x => x.intent));
});
t('the gun model sets the family; levels unlock lattice, evasive pattern and the ram', () => {
  const fam = w => FX.shipDeck({ cls: 1, up: { weapon: w, shields: 1, engine: 1, armor: 1, drill: 1, scanner: 1 } }).family;
  assert.deepStrictEqual([0, 3, 5, 7, 9].map(fam), ['laser', 'plasma', 'rail', 'ion', 'fusion']);
  const low = FX.shipDeck('T1'), hi = FX.shipDeck('T5');
  assert.ok(!low.cards.lattice && hi.cards.lattice);
  assert.strictEqual(low.cards.burn.dodge, 1); assert.strictEqual(hi.cards.burn.dodge, 2);
  assert.ok(hi.cards.ram); assert.ok(hi.plate > 0 && low.plate === 0);
  for (const k of new Set(hi.deck)) assert.ok(hi.cards[k].text, k);
});
t('a random ship is a real ship of its tier', () => {
  for (let s = 1; s < 30; s++) { const S = FX.shipDeck(FX.randomShip(3, s)); assert.ok(S.deck.length >= 12 && S.hull > 0); }
});
t('shields stop shots, not missiles; drones stop missiles', () => {
  const f = solo(1);
  f.foes[0].intent = mv([[15]]); f.you.block = 7; assert.strictEqual(FX.incoming(f).hull, 8);
  f.foes[0].intent = mv([[7, 'm'], [7, 'm'], [5, 'm']]); assert.strictEqual(FX.incoming(f).hull, 19);
  f.you.drones = 2; assert.strictEqual(FX.incoming(f).hull, 5);
});
t('a burn dodges the biggest hits and weakens the guns; not after firing', () => {
  const f = FX.newFight({ seed: 4, group: 'pair' });
  f.foes[0].intent = mv([[6], [9]]); f.foes[1].intent = mv([[6]]);
  f.you.dodge = 1; assert.strictEqual(FX.incoming(f).hull, 12);
  const C = f.cards.gun; assert.ok(FX.gunDmg(f, C) < C.dmg);
  f.you.dodge = 0; f.you.fired = true; f.hand = ['burn']; f.you.energy = 3; assert.ok(!FX.cardState(f, 0).ok);
});
t('guns need a target; a dead ship does not hit', () => {
  const f = FX.newFight({ seed: 7, group: 'pair' });
  const small = f.foes[1]; small.hull = 1; small.block = 0; small.intent = mv([[9]]); f.foes[0].intent = mv([[5]]);
  f.hand = ['gun']; f.you.energy = 3; f.you.fired = false;
  assert.ok(FX.cardState(f, 0).aim);
  assert.ok(!FX.play(f, 0).ok, 'no target with two ships');
  assert.ok(FX.play(f, 0, small.id).ok);
  assert.ok(!f.foes.includes(small)); assert.strictEqual(FX.incoming(f).hull, 5);
});
t('a jam drops a ship\'s shields and the shields its tender gave', () => {
  const f = FX.newFight({ seed: 6, group: 'wall' });
  const brute = f.foes.find(x => x.kind === 'brute'), tender = f.foes.find(x => x.kind === 'tender');
  brute.block = 10; tender.given = 10; tender.guardTo = brute.id;
  f.hand = ['jam']; f.you.energy = 3; FX.play(f, 0, tender.id);
  assert.strictEqual(brute.block, 0); assert.ok(tender.jammed);
});
t('a charge breaks with enough damage to that ship or a jam', () => {
  const f = solo(2, 'pair'); const r = f.foes[0];
  r.intent = mv([], { k: 'charge' }); r.taken = FX.breakAt(f); assert.ok(FX.view(f).foes[0].broken);
  r.taken = 0; assert.ok(!FX.view(f).foes[0].broken); r.jammed = true; assert.ok(FX.view(f).foes[0].broken);
});
t('a carrier launches a fighter unless jammed; never more than 4 ships', () => {
  const f = FX.newFight({ seed: 3, group: 'nest' });
  const c = f.foes.find(x => x.kind === 'carrier');
  c.intent = mv([], { k: 'launch', launch: 1 }); f.foes.forEach(x => { if (x !== c) x.intent = mv([]); });
  f.hand = []; FX.endTurn(f); assert.strictEqual(f.foes.length, 3);
  for (let i = 0; i < 5; i++) { f.foes.forEach(x => { x.intent = x === c ? mv([], { k: 'launch', launch: 1 }) : mv([]); }); FX.endTurn(f); }
  assert.ok(f.foes.length <= FX.FIGHT.maxFoes);
});
t('guns overheat: −1 energy next turn', () => {
  const f = solo(3); f.you.heat = f.S.heatMax; f.foes[0].intent = mv([]); FX.endTurn(f);
  assert.strictEqual(f.you.energy, f.S.energy - 1);
});
t('deeper enemies are tougher, half a tier between two', () => {
  const m = FX.tierMul(FX.FIGHT.tierHull, 2.5);
  assert.ok(m > FX.FIGHT.tierHull[1] && m < FX.FIGHT.tierHull[2]);
  const a = FX.newFight({ seed: 1, ship: 'T2', tier: 1 }), b = FX.newFight({ seed: 1, ship: 'T2', tier: 3 });
  assert.ok(b.hm > a.hm && b.dm > a.dm);
});
t('spamming guns loses far more than half of the fights (normal)', () => {
  let lost = 0;
  for (let s = 1; s <= 200; s++) {
    const f = FX.newFight({ seed: s }); let g = 0;
    while (!f.result && g++ < 40) {
      for (;;) { const i = f.hand.findIndex((c, j) => f.cards[c].heat != null && FX.cardState(f, j).ok); if (i < 0) break; FX.play(f, i, f.foes[0].id); if (f.result) break; }
      if (!f.result) FX.endTurn(f);
    }
    if (f.result !== 'won') lost++;
  }
  assert.ok(lost > 140, 'spam lost ' + lost);
});
console.log(`fight tests: ${n} passed`);
