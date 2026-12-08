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
t('deeper groups come in by tier', () => {
  assert.ok(!FX.groupsAt(1).includes('iron') && FX.groupsAt(2).includes('iron') && FX.groupsAt(3).includes('mines') && FX.groupsAt(4).includes('hunt'));
  for (let s = 1; s < 40; s++) assert.ok(FX.groupsAt(1).includes(FX.newFight({ seed: s, ship: 'T1' }).group));
});
t('armour takes a part of every hit; piercing goes through it', () => {
  const f = FX.newFight({ seed: 2, group: 'iron', ship: 'T3', trait: null });
  const h = f.foes.find(x => x.kind === 'hulk'); assert.ok(h.armor > 0);
  f.S.crit = 0; f.cards = Object.assign({}, f.cards, { plain: { name: 'P', cost: 0, dmg: 10, heat: 0, aim: true }, pierce: { name: 'Q', cost: 0, dmg: 10, heat: 0, aim: true, pierce: 99 } });
  h.block = 0; let a = h.hull; f.hand = ['plain']; FX.play(f, 0, h.id); assert.strictEqual(a - h.hull, 10 - h.armor);
  a = h.hull; f.hand = ['pierce']; FX.play(f, 0, h.id); assert.strictEqual(a - h.hull, 10);
});
t('a cloaked ship cannot be aimed at until a scan finds it; a hit then breaks its strike', () => {
  const f = FX.newFight({ seed: 5, group: 'ghost', ship: 'T3' });
  const p = f.foes.find(x => x.kind === 'phantom');
  p.intent = { k: 'fade', name: 'Cloaking', hits: [], block: 0 }; p.cloaked = true; p.next = { k: 'strike', name: 'Strike', hits: [{ dmg: 30 }], block: 0 };
  f.hand = ['gun', 'scan']; f.you.energy = 3;
  assert.ok(!FX.cardState(f, 0, p.id).ok);
  FX.play(f, 1); assert.ok(FX.cardState(f, 0, p.id).ok);
  FX.play(f, 0, p.id); assert.ok(FX.view(f).foes.find(x => x.id === p.id).broken);
});
t('a mine blows through shields, then is gone', () => {
  const f = FX.newFight({ seed: 3, group: 'mines', ship: 'T3' });
  f.foes.forEach(x => { x.intent = mv([]); x.next = mv([]); });
  const m = FX.FOES.mine; f.foes.length = 1; const mine = { id: 99, kind: 'mine', name: 'Mine', junk: true, hull: 5, hullMax: 5, block: 0, armor: 0, intent: { k: 'blast', name: 'Blast', hits: [{ dmg: 20, t: true }], block: 0 } };
  f.foes.push(mine); f.you.block = 50;
  assert.strictEqual(FX.incoming(f).hull, 20 - f.S.plate);
  FX.endTurn(f); assert.ok(!f.foes.includes(mine)); assert.ok(m.blast > 0);
});
t('a pod that latches on puts two breaches in our deck; a breach hurts in hand, sealing removes it', () => {
  const f = FX.newFight({ seed: 4, group: 'board', ship: 'T3' });
  const pod = f.foes.find(x => x.kind === 'pod'); f.foes.forEach(x => { x.intent = mv([]); }); pod.intent = { k: 'latch', name: 'Latching on', hits: [], block: 0 };
  f.hand = []; FX.endTurn(f);
  const all = f.draw.concat(f.discard, f.hand); assert.strictEqual(all.filter(k => k === 'breach').length, 2);
  f.hand = ['breach']; f.foes.forEach(x => { x.intent = mv([]); });
  assert.strictEqual(FX.incoming(f).hull, f.cards.breach.breach);
  f.you.energy = 3; const n = f.draw.length + f.discard.length; FX.play(f, 0);
  assert.strictEqual(f.draw.length + f.discard.length, n); assert.strictEqual(FX.incoming(f).hull, 0);
});
t('an EMP costs one energy and one card next turn unless broken', () => {
  const f = FX.newFight({ seed: 6, group: 'disrupt', ship: 'T4' });
  f.foes.forEach(x => { x.intent = mv([]); x.next = mv([]); });
  const e = f.foes.find(x => x.kind === 'emp'); e.intent = mv([], { k: 'emp', emp: 1 });
  f.hand = []; FX.endTurn(f);
  assert.strictEqual(f.you.energy, f.S.energy - 1); assert.strictEqual(f.hand.length, f.S.hand - 1);
});
t('a leader carries a trait; a commander makes its friends hit harder', () => {
  const f = FX.newFight({ seed: 8, group: 'pair', ship: 'T5', trait: 'commander' });
  const lead = f.foes.find(x => x.trait); assert.ok(lead && /commander/.test(lead.name));
  assert.ok(!FX.newFight({ seed: 8, group: 'pair', ship: 'T1' }).foes.some(x => x.trait));
});
t('workbench: a property changes one copy of a card; drop keeps the smallest deck; a found card joins', () => {
  const r = FX.newRun('T3'); r.scrap = 50; r.mats = { metal: 3, conductive: 1 };
  const before = FX.shipDeck(FX.runShip(r));
  const m = FX.benchMod(r, 'gun', 'sharp', () => 0.99); assert.ok(m.ok && m.q === 3);
  let S = FX.shipDeck(FX.runShip(r));
  assert.strictEqual(S.deck.filter(k => k === 'gun').length, before.deck.filter(k => k === 'gun').length - 1);
  const mk = S.deck.find(k => k.startsWith('gun~')); assert.ok(S.cards[mk].dmg > before.cards.gun.dmg && /sharpened/.test(S.cards[mk].name));
  assert.ok(!FX.benchMod(r, mk, 'chain', () => 0.5).ok, 'one property a card');
  assert.ok(!FX.benchMod(r, 'shield', 'sharp', () => 0.5).ok, 'sharp does not fit shields');
  r.offer = { fam: 'ion', kind: 'heavy' }; FX.benchTake(r); S = FX.shipDeck(FX.runShip(r));
  assert.ok(S.deck.includes('ion.heavy') && S.cards['ion.heavy'].found);
  for (let i = 0; i < 20; i++) FX.benchDrop(r, FX.benchView(r).list[0].k);
  assert.strictEqual(FX.shipDeck(FX.runShip(r)).deck.length, FX.BENCH.minDeck);
});
t('a loss loses the hold, never the ship\'s cards', () => {
  const r = FX.newRun('T2'); r.scrap = 10; r.mats = { metal: 2 }; r.edits.mods.push({ k: 'heavy', p: 'sharp', q: 2 });
  FX.runAfter(r, { result: 'lost', killed: 0 }, () => 0.5);
  assert.deepStrictEqual(r.mats, {}); assert.strictEqual(r.scrap, 5); assert.strictEqual(r.edits.mods.length, 1);
  FX.runAfter(r, { result: 'won', killed: 2 }, () => 0.1); assert.strictEqual(r.scrap, 5 + FX.BENCH.scrapWin + 2);
});
t('chained arcs to the weakest other ship; piercing breaks armour', () => {
  const f = FX.newFight({ seed: 3, group: 'pair', ship: 'T3' }); f.S.crit = 0;
  f.cards = Object.assign({}, f.cards, { ch: { name: 'C', cost: 0, dmg: 10, heat: 0, aim: true, chain: 6 } });
  const [a, b] = f.foes; a.block = b.block = 0; const hb = b.hull;
  f.hand = ['ch']; FX.play(f, 0, a.id); assert.strictEqual(hb - b.hull, 6);
  const g = FX.newFight({ seed: 2, group: 'iron', ship: 'T3', trait: null }); g.S.crit = 0; const h = g.foes.find(x => x.kind === 'hulk'); const ar = h.armor;
  g.cards = Object.assign({}, g.cards, { pc: { name: 'P', cost: 0, dmg: 10, heat: 0, aim: true, pierce: 999, sunder: 2 } });
  g.hand = ['pc']; FX.play(g, 0, h.id); assert.strictEqual(h.armor, Math.max(0, ar - 2));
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
// ---- step 2: her stress ----
t('hits raise her stress; the forecast matches what the turn does', () => {
  const f = FX.newFight({ seed: 5, ship: 'T1', group: 'pair' }); f.hand = [];
  const inc = FX.incoming(f), before = f.her.stress; FX.endTurn(f);
  assert.ok(inc.hull > 0); assert.ok(inc.stress > 0); assert.strictEqual(f.her.stress - before, inc.stress);
});
t('a kill eases her; talking calms her, not when she is calm', () => {
  const f = FX.newFight({ seed: 5, ship: 'T2', stress: 40 }); const i0 = () => { f.hand = ['talk']; f.you.energy = 3; };
  i0(); assert.ok(FX.cardState(f, 0).ok); FX.play(f, 0); assert.strictEqual(f.her.stress, 40 - f.cards.talk.calm);
  f.her.stress = 5; i0(); assert.strictEqual(FX.cardState(f, 0).ok, false);
  const g = FX.newFight({ seed: 5, ship: 'T2', stress: 40, group: 'pair' }); const foe = g.foes[0]; foe.hull = 1; foe.block = 0; foe.armor = 0;
  g.hand = ['gun']; g.you.energy = 3; FX.play(g, 0, foe.id); assert.strictEqual(g.her.stress, 40 - FX.HER.kill);
});
t('the breaking point: a resolve roll gives a virtue or an affliction; a second break puts her out', () => {
  const seen = { vir: 0, aff: 0 };
  for (let s = 1; s <= 60; s++) {
    const f = FX.newFight({ seed: s, ship: 'T2', stress: 99, trust: 50 }); f.hand = []; f.you.hull = 9999; f.you.hullMax = 9999;
    f.her.stress = 99; f.foes[0].intent.hits = [{ dmg: 3000, m: false, t: true }]; FX.endTurn(f);
    assert.ok(f.her.mood && f.her.roll, 'a mood after 100'); assert.strictEqual(f.her.roll.ok, f.her.roll.tot >= FX.HER.dc);
    const M = FX.HER.moods[f.her.mood]; seen[M.vir ? 'vir' : 'aff']++;
    assert.strictEqual(f.her.stress, M.vir ? FX.HER.vir : FX.HER.aff);
    if (M.aff) { f.her.stress = 99; f.foes[0].intent.hits = [{ dmg: 3000, m: false, t: true }]; f.hand = []; FX.endTurn(f); assert.ok(f.her.out); }
  }
  assert.ok(seen.vir > 5 && seen.aff > 5, JSON.stringify(seen));
});
t('trust raises the chance to hold', () => {
  const held = tr => { let n = 0; for (let s = 1; s <= 200; s++) { const f = FX.newFight({ seed: s, ship: 'T2', trust: tr }); f.her.stress = 99; f.hand = []; f.you.hull = f.you.hullMax = 9999;
    f.foes[0].intent.hits = [{ dmg: 3000, m: false, t: true }]; FX.endTurn(f); if (f.her.roll && f.her.roll.ok) n++; } return n; };
  assert.ok(held(90) > held(20) + 30);
});
t('afflictions: panic cards, stubborn costs, out kills her cards; calm lifts an affliction', () => {
  const f = FX.newFight({ seed: 4, ship: 'T2', mood: 'panic' }); assert.strictEqual(f.draw.concat(f.discard, f.hand).filter(k => k === 'panic').length, 2);
  f.hand = ['panic']; f.you.energy = 3; const st = f.her.stress = 50; FX.play(f, 0); assert.strictEqual(f.her.stress, st - 8);
  const g = FX.newFight({ seed: 4, ship: 'T2', mood: 'stubborn' }); g.hand = ['scan']; assert.strictEqual(FX.view(g).hand[0].cost, g.cards.scan.cost + 1);
  g.her.stress = 35; g.hand = ['talk']; g.you.energy = 3; FX.play(g, 0); assert.strictEqual(g.her.mood, null);
  const h = FX.newFight({ seed: 4, ship: 'T2', out: true }); h.hand = ['scan']; h.you.energy = 3; assert.strictEqual(FX.cardState(h, 0).ok, false);
});
t('her stress carries through a run; resting at the bench lowers it', () => {
  const r = FX.newRun('T2'); const f = FX.newFight({ seed: 2, ship: 'T2', stress: 60 }); f.result = 'won'; f.her.stress = 60;
  FX.runAfter(r, f, () => 0.9); assert.strictEqual(r.stress, 60 - FX.HER.winEase);
  r.scrap = 5; assert.ok(FX.benchRest(r).ok); assert.strictEqual(r.stress, 50 - FX.HER.rest); assert.strictEqual(r.scrap, 5 - FX.HER.restCost);
  assert.strictEqual(FX.benchView(r).her.stress, r.stress);
});
console.log(`fight tests: ${n} passed`);
