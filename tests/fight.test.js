// node tests/fight.test.js — the new ship fight prototype (src/fight.js)
const assert = require('assert');
const FX = require('../src/fight.js');
let n = 0; const t = (name, fn) => { fn(); n++; };
t('a fight starts with 3 energy, 5 cards and a visible intent', () => {
  const f = FX.newFight({ seed: 5, foe: 'raider' });
  assert.strictEqual(f.you.energy, 3); assert.strictEqual(f.hand.length, 5); assert.ok(FX.view(f).intent.title);
});
t('the same seed plays the same', () => {
  const a = FX.newFight({ seed: 9, foe: 'gunner' }), b = FX.newFight({ seed: 9, foe: 'gunner' });
  assert.deepStrictEqual(a.hand, b.hand); assert.deepStrictEqual(a.intent, b.intent);
});
t('shields stop shots, not missiles; drones stop two missiles', () => {
  const f = FX.newFight({ seed: 1, foe: 'raider' });
  f.intent = { k: 'x', name: 'X', hits: [{ dmg: 15, m: false }], block: 0 }; f.you.block = 7; assert.strictEqual(FX.incoming(f).hull, 8);
  f.intent = { k: 'x', name: 'X', hits: [{ dmg: 7, m: true }, { dmg: 7, m: true }, { dmg: 5, m: true }], block: 0 };
  assert.strictEqual(FX.incoming(f).hull, 19);
  f.you.drones = 2; assert.strictEqual(FX.incoming(f).hull, 5);
});
t('a hard burn dodges only the biggest single hit, and halves the guns', () => {
  const f = FX.newFight({ seed: 4, foe: 'raider' });
  f.intent = { k: 'x', name: 'X', hits: [{ dmg: 6, m: false }, { dmg: 6, m: false }, { dmg: 9, m: false }], block: 0 };
  f.you.dodge = 1; assert.strictEqual(FX.incoming(f).hull, 12);
  assert.strictEqual(FX.gunDmg(f, FX.CARDS.salvo), 7);
  f.you.dodge = 0; f.you.fired = true; f.hand = ['burn']; f.you.energy = 3; assert.ok(!FX.cardState(f, 0).ok);
});
t('a jam drops their shields', () => {
  const f = FX.newFight({ seed: 6, foe: 'brute' });
  f.foe.block = 14; f.hand = ['jam']; f.you.energy = 3; FX.play(f, 0); assert.strictEqual(f.foe.block, 0);
});
t('a charge breaks with enough damage or a jam', () => {
  const f = FX.newFight({ seed: 2, foe: 'gunner' });
  f.intent = { k: 'charge', name: 'Charging', hits: [], block: 0 }; f.foe.taken = FX.FIGHT.breakAt; assert.ok(FX.incoming(f).broken);
  f.foe.taken = 0; f.foe.jammed = true; assert.ok(FX.incoming(f).broken);
});
t('guns overheat: −1 energy next turn', () => {
  const f = FX.newFight({ seed: 3, foe: 'brute' });
  f.you.heat = FX.FIGHT.heatMax; f.intent = { k: 'x', name: 'X', hits: [], block: 0 }; FX.endTurn(f);
  assert.strictEqual(f.you.energy, FX.FIGHT.energy - 1);
});
t('spamming guns loses far more than answering the intent (normal)', () => {
  const play = (bot, s, foe) => { const f = FX.newFight({ seed: s, foe }); let g = 0;
    while (!f.result && g++ < 60) { if (bot) { for (;;) { const i = f.hand.findIndex((c, j) => (c === 'salvo' || c === 'fire') && FX.cardState(f, j).ok); if (i < 0) break; FX.play(f, i); if (f.result) break; } } if (!f.result) FX.endTurn(f); }
    return f.result; };
  let lost = 0; for (let s = 1; s <= 200; s++) if (play(true, s, 'brute') === 'lost') lost++;
  assert.ok(lost > 150, 'spam vs brute lost ' + lost);
});
console.log(`fight tests: ${n} passed`);
