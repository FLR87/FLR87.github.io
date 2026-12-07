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
  // think: tries every order of plays this turn (and running), scores what the end of the turn leaves
  think(f) {
    const score = g => {
      if (g.result === 'won') return 1000 + g.you.hull;
      if (g.result === 'lost') return -1000;
      if (g.result === 'fled') return -60 + g.you.hull;
      if (g.result === 'escaped') return -80 + g.you.hull;
      let s = 1.3 * g.you.hull - g.foe.hull;
      if (g.intent && g.intent.k === 'heavy') s -= 12;
      if (g.intent && g.intent.k === 'ram') s -= 10;
      if (g.you.overheat) s -= 5;
      return s;
    };
    let best = null;
    const walk = (g, path, depth) => {
      const e = structuredClone(g); FX.endTurn(e);
      const sc = score(e);
      if (!best || sc > best.sc) best = { sc, path: path.concat(['end']) };
      if (g.you.energy >= 2 && g.you.hull <= 20) { const r = structuredClone(g); FX.spool(r); const s2 = score(r); if (s2 > best.sc) best = { sc: s2, path: path.concat(['spool']) }; }
      if (depth > 5) return;
      const tried = new Set();
      g.hand.forEach((c, i) => {
        if (tried.has(c) || !FX.cardState(g, i).ok) return; tried.add(c);
        const h = structuredClone(g); FX.play(h, i);
        if (h.result) { const sc2 = score(h); if (sc2 > best.sc) best = { sc: sc2, path: path.concat([c]) }; return; }
        walk(h, path.concat([c]), depth + 1);
      });
    };
    walk(f, [], 0);
    for (const step of best.path) {
      if (step === 'end') { FX.endTurn(f); return; }
      if (step === 'spool') { FX.spool(f); return; }
      FX.play(f, f.hand.indexOf(step)); PLAYS[step] = (PLAYS[step] || 0) + 1;
      if (f.result) return;
    }
  },
};
const PLAYS = {}, HELD = {};
const out = {};
for (const name of Object.keys(bots)) {
  for (const foe of Object.keys(FX.FOES)) {
    const r = { won: 0, lost: 0, fled: 0, escaped: 0, turns: 0, hull: 0 };
    for (let s = 1; s <= N; s++) {
      const f = FX.newFight({ seed: s * 7919 + foe.length, foe, diff: DIFF }); f.bot = name;
      let g = 0; while (!f.result && g++ < 60) { if (name === 'think') for (const c of new Set(f.hand)) HELD[c] = (HELD[c] || 0) + 1; bots[name](f); }
      r[f.result || 'lost']++; r.turns += f.turn; if (f.result === 'won') r.hull += f.you.hull;
    }
    out[name + ' ' + foe] = `won ${(100 * r.won / N).toFixed(0)}%  lost ${(100 * r.lost / N).toFixed(0)}%  foe fled ${(100 * r.fled / N).toFixed(0)}%  ran ${(100 * r.escaped / N).toFixed(0)}%  turns ${(r.turns / N).toFixed(1)}  hull left ${r.won ? (r.hull / r.won).toFixed(0) : '-'}`;
  }
}
console.log('difficulty', DIFF); for (const k in out) console.log(k.padEnd(14), out[k]);
console.log('think: how often a card in hand is played:', Object.keys(FX.CARDS).map(k => `${k} ${(100 * (PLAYS[k] || 0) / (HELD[k] || 1)).toFixed(0)}%`).join('  '));
