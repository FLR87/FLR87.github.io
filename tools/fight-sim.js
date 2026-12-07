// node tools/fight-sim.js [fights per group] [diff] — the new ship fight (src/fight.js) played by bots, per enemy group:
//   spam   — only guns, at a random ship              random — any playable card, random target
//   blind  — thinks about cards, but shoots a random ship    think — searches the turn's plays (beam), picks targets
// Spam must lose; think must clearly beat blind (the target matters); every card must be played sometimes, none always.
const FX = require('../src/fight.js');
const N = +process.argv[2] || 150, DIFF = process.argv[3] || 'normal', BEAM = +process.env.BEAM || 10;
const clone = x => JSON.parse(JSON.stringify(x));
const pick = a => a[Math.floor(Math.random() * a.length)];

// every play possible now: [handIndex, target id or null]
function plays(f, randomAim) {
  const out = [], seen = new Set();
  f.hand.forEach((c, i) => {
    if (seen.has(c)) return; seen.add(c);
    const st = FX.cardState(f, i); if (!st.ok) return;
    if (!st.aim) { out.push([i, null]); return; }
    const ts = randomAim ? [f.foes.some(x => x.id === randomAim) ? randomAim : f.foes[0].id] : f.foes.map(x => x.id);
    for (const t of ts) if (FX.cardState(f, i, t).ok) out.push([i, t]);
  });
  return out;
}
const THREAT = { fighter: 6, bomber: 8, tender: 8, repair: 8, carrier: 14, raider: 12, brute: 12, gunship: 12 };
function score(g) {
  if (g.result === 'won') return 1000 + g.you.hull - 30 * g.fled;
  if (g.result === 'lost') return -1000;
  if (g.result === 'fled') return -150 + g.you.hull;
  if (g.result === 'escaped') return -200 + g.you.hull;
  let s = 1.3 * g.you.hull - 30 * g.fled;
  for (const x of g.foes) { s -= x.hull + THREAT[x.kind]; s -= 0.5 * x.intent.hits.reduce((a, h) => a + h.dmg, 0); }
  if (g.you.overheat) s -= 5;
  return s;
}
function think(f, randomAim) {
  if (randomAim) randomAim = pick(f.foes).id;   // blind: one random ship a turn
  const endScore = g => { const e = clone(g); FX.endTurn(e); return score(e); };
  let best = { sc: endScore(f), path: [] }, level = [{ g: f, path: [] }];
  if (f.you.energy >= 2 && f.you.hull <= 20) { const r = clone(f); FX.spool(r); const s = score(r); if (s > best.sc) best = { sc: s, path: ['spool'] }; }
  for (let d = 0; d < 5 && level.length; d++) {
    const kids = [];
    for (const n of level) for (const p of plays(n.g, randomAim)) {
      const g = clone(n.g), c = g.hand[p[0]];
      FX.play(g, p[0], p[1]);
      const sc = g.result ? score(g) : endScore(g), path = n.path.concat([[c, p[1]]]);
      if (sc > best.sc) best = { sc, path };
      if (!g.result) kids.push({ g, path, sc });
    }
    kids.sort((a, b) => b.sc - a.sc); level = kids.slice(0, BEAM);
  }
  if (best.path[0] === 'spool') { FX.spool(f); return; }
  for (const [c, t] of best.path) { FX.play(f, f.hand.indexOf(c), t); if (!randomAim) PLAYS[c] = (PLAYS[c] || 0) + 1; if (f.result) return; }
  FX.endTurn(f);
}
const bots = {
  spam(f) {
    for (;;) { const i = f.hand.findIndex((c, j) => ['salvo', 'fire', 'spread'].includes(c) && FX.cardState(f, j).ok); if (i < 0) break; FX.play(f, i, pick(f.foes).id); if (f.result) return; }
    FX.endTurn(f);
  },
  random(f) {
    for (;;) { const p = plays(f, true); if (!p.length || Math.random() < 0.15) break; const q = pick(p); FX.play(f, q[0], q[1]); if (f.result) return; }
    FX.endTurn(f);
  },
  blind(f) { think(f, true); },
  think(f) { think(f, false); },
};
const PLAYS = {}, HELD = {}, only = process.env.BOTS ? process.env.BOTS.split(',') : Object.keys(bots);
const rows = [];
for (const gk of Object.keys(FX.GROUPS)) {
  const line = [gk.padEnd(7)];
  for (const name of only) {
    const r = { won: 0, lost: 0, fled: 0, escaped: 0, turns: 0, hull: 0, away: 0 };
    for (let s = 1; s <= N; s++) {
      const f = FX.newFight({ seed: s * 7919 + gk.length * 31, group: gk, diff: DIFF });
      let g = 0; while (!f.result && g++ < 40) { if (name === 'think') for (const c of f.hand) HELD[c] = (HELD[c] || 0) + 1; bots[name](f); }
      r[f.result || 'lost']++; r.turns += f.turn; r.away += f.fled; if (f.result === 'won') r.hull += f.you.hull;
    }
    line.push(`${name} won ${(100 * r.won / N).toFixed(0).padStart(3)}% lost ${(100 * r.lost / N).toFixed(0).padStart(3)}%` + (name === 'think' ? ` t${(r.turns / N).toFixed(1)} hull ${r.won ? (r.hull / r.won).toFixed(0) : '-'} away ${(r.away / N).toFixed(2)}` : ''));
  }
  rows.push(line.join(' | '));
}
console.log('difficulty', DIFF); for (const r of rows) console.log(r);
if (only.includes('think')) console.log('think: how often a card in hand is played:', Object.keys(FX.CARDS).map(k => `${k} ${(100 * (PLAYS[k] || 0) / (HELD[k] || 1)).toFixed(0)}%`).join('  '));
