// node tools/fight-sim.js [fights] [diff] — the new ship fight (src/fight.js) played by three bots:
// spam (only guns), random (any playable card), think (answers the intent). Spam must lose much more than think.
const FX = require('../src/fight.js');
const N = +process.argv[2] || 2000, DIFF = process.argv[3] || 'normal';

function playable(f) { return f.hand.map((k, i) => i).filter(i => FX.cardState(f, i).ok); }
function idx(f, k) { return f.hand.findIndex((c, i) => c === k && FX.cardState(f, i).ok); }

const bots = {
  spam(f) {
    for (;;) { let i = idx(f, 'salvo'); if (i < 0) i = idx(f, 'fire'); if (i < 0) break; FX.play(f, i); if (f.result) return; }
    FX.endTurn(f);
  },
  random(f) {
    for (;;) { const p = playable(f); if (!p.length || Math.random() < 0.15) break; FX.play(f, p[Math.floor(Math.random() * p.length)]); if (f.result) return; }
    FX.endTurn(f);
  },
  think(f) {
    const it = () => f.intent, y = f.you, foe = f.foe;
    const go = k => { const i = idx(f, k); if (i < 0) return false; FX.play(f, i); return true; };
    go('scan');
    if (f.result) return;
    const k = it().k;
    // 1. a kill in reach: just shoot
    const reach = () => { let e = y.energy, d = 0; const h = f.hand.slice().sort((a, b) => (FX.CARDS[b].dmg || 0) - (FX.CARDS[a].dmg || 0));
      for (const c of h) { const C = FX.CARDS[c]; if (C.dmg && C.cost <= e) { e -= C.cost; d += C.dmg; } } return d; };
    if (reach() >= foe.hull + foe.block) { while (go('salvo') || go('fire')) if (f.result) return; }
    if (f.result) return;
    if (k === 'flee') { if (!go('jam')) while (go('salvo') || go('fire')) if (f.result) return; }
    if (k === 'charge') { if (!go('jam')) { while (foe.taken < FX.FIGHT.breakAt && (go('salvo') || go('fire') || go('drones'))) if (f.result) return; } }
    if (k === 'heavy' || k === 'ram') { if (!go('burn')) { if (!go('jam')) {} while (FX.incoming(f).hull > 4 && go('shield')); } }
    if (k === 'missile') { if (!go('drones')) go('burn'); }
    if (k === 'volley' || k === 'burst') { while (FX.incoming(f).hull > 3 && go('shield')); }
    if (y.hull < y.hullMax - 12) go('patch');
    if (k === 'brace' || k === 'close') { go('patch'); while (FX.incoming(f).hull > 0 && go('shield')); }
    // the rest: damage, minding the heat
    for (;;) {
      if (f.result) return;
      if (y.heat >= FX.FIGHT.heatMax - 1 && FX.incoming(f).hull > 0 && go('shield')) continue;
      if (go('salvo') || go('fire') || go('drones')) continue;
      if (FX.incoming(f).hull > 0 && go('shield')) continue;
      break;
    }
    if (y.hull <= 12 && FX.incoming(f).hull >= y.hull && y.energy >= 2) { FX.spool(f); return; }
    FX.endTurn(f);
  },
};
const PLAYS = {}; { const o = FX.play; FX.play = (f, i) => { const k = f.hand[i], r = o(f, i); if (r.ok && f.bot === 'think') PLAYS[k] = (PLAYS[k] || 0) + 1; return r; }; }
const out = {};
for (const name of Object.keys(bots)) {
  for (const foe of Object.keys(FX.FOES)) {
    const r = { won: 0, lost: 0, fled: 0, escaped: 0, turns: 0, hull: 0 };
    for (let s = 1; s <= N; s++) {
      const f = FX.newFight({ seed: s * 7919 + foe.length, foe, diff: DIFF }); f.bot = name;
      let g = 0; while (!f.result && g++ < 60) bots[name](f);
      r[f.result || 'lost']++; r.turns += f.turn; if (f.result === 'won') r.hull += f.you.hull;
    }
    out[name + ' ' + foe] = `won ${(100 * r.won / N).toFixed(0)}%  lost ${(100 * r.lost / N).toFixed(0)}%  foe fled ${(100 * r.fled / N).toFixed(0)}%  ran ${(100 * r.escaped / N).toFixed(0)}%  turns ${(r.turns / N).toFixed(1)}  hull left ${r.won ? (r.hull / r.won).toFixed(0) : '-'}`;
  }
}
console.log('difficulty', DIFF); for (const k in out) console.log(k.padEnd(14), out[k]);
const tot = Object.values(PLAYS).reduce((a, b) => a + b, 0); console.log('think plays per card (copies in deck):', Object.keys(FX.CARDS).map(k => `${k} ${(100 * (PLAYS[k] || 0) / tot / FX.DECK.filter(c => c === k).length).toFixed(1)}%`).join('  '));
