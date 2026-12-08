// node tools/fight-sim.js [fights per group] [diff] — the new ship fight (src/fight.js) played by bots, per enemy group.
// SHIP=T1..T5 (default T1) or rand (a random ship of TIER each fight); TIER=enemy tier (default the ship's).
// LADDER=1: think only, every ship tier against enemies one tier below / the same / one above (all groups mixed).
// BENCH=1: think only, ship SHIP vs enemies TIER (default ship tier + 0.5): each workbench property (quality 2) on up to two fitting cards, a card dropped, a found card added.
// MOODS=1: think only, ship SHIP vs enemies TIER (default ship tier + 0.5), each of her moods held from the start (and her out) against none.
// HER=1 (LEN=8): series of fights with her stress carried, trust 30 / 60 / 90: breaking points, held / broke / out, rests.
// ABLATE=1 (GROUP=key for one enemy group): think only, the win rate with each card type taken out of the deck (a card nobody misses is a rudiment).
//   spam   — only guns, at a random ship              random — any playable card, random target
//   blind  — thinks about cards, but shoots a random ship    think — searches the turn's plays (beam), picks targets
// Spam must lose; think must clearly beat blind (the target matters); every card must be played sometimes, none always.
const FX = require('../src/fight.js');
const N = +process.argv[2] || 150, DIFF = process.argv[3] || 'normal', BEAM = +process.env.BEAM || 10;
const SHIP = process.env.SHIP || 'T1', TIER = +process.env.TIER || 0;
const shipFor = (s, tier) => SHIP === 'rand' ? FX.randomShip(tier || 1, s * 13 + 5) : SHIP;
const nameOf = (f, k) => f.cards[k].name;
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
const THREAT = { fighter: 6, bomber: 8, tender: 8, repair: 8, carrier: 14, raider: 12, brute: 12, gunship: 12, hulk: 14, phantom: 12, layer: 12, mine: 8, pod: 10, emp: 12 };
// her state: stress costs, an affliction costs more, out costs most, a virtue is worth something
const herScore = h => -0.4 * h.stress - (h.out ? 80 : 0) - (h.mood === 'panic' || h.mood === 'stubborn' || h.mood === 'reckless' ? 40 : 0) + (h.mood === 'steady' || h.mood === 'fierce' ? 25 : 0);
function score(g) {
  if (g.result === 'won') return 1000 + g.you.hull - 30 * g.fled + herScore(g.her) / 2;
  if (g.result === 'lost') return -1000;
  if (g.result === 'fled') return -150 + g.you.hull;
  if (g.result === 'escaped') return -200 + g.you.hull;
  let s = 1.3 * g.you.hull - 30 * g.fled + herScore(g.her);
  for (const x of g.foes) { s -= x.hull + THREAT[x.kind]; s -= 0.5 * x.intent.hits.reduce((a, h) => a + h.dmg, 0); }
  if (g.you.overheat) s -= 5;
  if (g.you.emp) s -= 8;
  const br = g.draw.concat(g.discard, g.hand).filter(k => k === 'breach').length; s -= br * 1.5 * g.cards.breach.breach;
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
  for (const [c, t] of best.path) { FX.play(f, f.hand.indexOf(c), t); if (!randomAim) PLAYS[nameOf(f, c)] = (PLAYS[nameOf(f, c)] || 0) + 1; if (f.result) return; }
  FX.endTurn(f);
}
const bots = {
  spam(f) {
    for (;;) { const i = f.hand.findIndex((c, j) => f.cards[c].heat != null && FX.cardState(f, j).ok); if (i < 0) break; FX.play(f, i, pick(f.foes).id); if (f.result) return; }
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
// one fight to the end; returns the fight
function fight(name, o) {
  const f = FX.newFight(o);
  let g = 0; while (!f.result && g++ < 40) { if (name === 'think' && !o.quiet) for (const c of f.hand) HELD[nameOf(f, c)] = (HELD[nameOf(f, c)] || 0) + 1; bots[name](f); }
  return f;
}
function batch(name, mk, n) {
  const r = { won: 0, lost: 0, fled: 0, escaped: 0, turns: 0, hull: 0, max: 0, away: 0 };
  for (let s = 1; s <= n; s++) { const f = fight(name, mk(s)); r[f.result || 'lost']++; r.turns += f.turn; r.away += f.fled; if (f.result === 'won') { r.hull += f.you.hull; r.max += f.you.hullMax; } }
  return r;
}
function herSeries(trust, n, len) {   // series of `len` fights, her stress carried, a rest at the bench when it is high
  const r = { won: 0, lost: 0, fights: 0, crisis: 0, broke: 0, held: 0, out: 0, rests: 0, peak: 0 };
  for (let s = 1; s <= n; s++) {
    const run = FX.newRun(SHIP === 'rand' ? FX.randomShip(TIER || 3, s * 13) : SHIP); run.trust = trust;
    for (let i = 0; i < len; i++) {
      const st = +(String(SHIP).slice(1)) || 3, f = fight('think', { seed: s * 7919 + i * 131 + trust, diff: DIFF, ship: FX.runShip(run), tier: TIER || st, stress: run.stress, trust, quiet: false });
      r.fights++; r[f.result === 'won' ? 'won' : f.result === 'lost' ? 'lost' : 'won']++;
      r.broke += f.her.broke; r.held += f.her.held; r.out += f.her.out ? 1 : 0; r.crisis += f.her.broke + f.her.held + (f.her.out ? 1 : 0);
      FX.runAfter(run, f, Math.random); r.peak = Math.max(r.peak, f.her.stress);
      if (run.stress >= 50 && FX.benchRest(run).ok) r.rests++;
    }
  }
  return r;
}
const pc = (a, n) => (100 * a / n).toFixed(0).padStart(3) + '%';
if (process.env.MOODS) {   // each mood held from the start of the fight (and her out), against none
  const st = +(String(SHIP).slice(1)) || 2, et = TIER || st + 0.5;
  const run = o => batch('think', s => Object.assign({ seed: s * 7919 + 29, diff: DIFF, ship: SHIP, tier: et, quiet: true }, o), N);
  const b = run({}); console.log(`moods, ship ${SHIP} vs enemy T${et}: none won ${pc(b.won, N)} hull ${Math.round(100 * b.hull / Math.max(1, b.max))}%`);
  for (const m of Object.keys(FX.HER.moods).concat(['out'])) { const r = run(m === 'out' ? { out: true } : { mood: m });
    console.log(`  ${m.padEnd(9)} won ${pc(r.won, N)} (${r.won - b.won >= 0 ? '+' : ''}${(100 * (r.won - b.won) / N).toFixed(0)}) hull ${Math.round(100 * r.hull / Math.max(1, r.max))}%`); }
} else if (process.env.HER) {
  const len = +process.env.LEN || 8;
  console.log(`her stress, ship ${SHIP} vs enemy tier ${TIER || 'same'}, ${N} series of ${len} fights, difficulty ${DIFF} (think; stress carried, rest at 50+ when scrap allows)`);
  for (const tr of [30, 60, 90]) {
    const r = herSeries(tr, N, len), F = r.fights;
    console.log(`  trust ${tr}: won ${pc(r.won, F)} | breaking points ${(100 * r.crisis / F).toFixed(0)} per 100 fights: held ${r.held}, broke ${r.broke}, out ${r.out} | rests ${(r.rests / N).toFixed(1)} a series`);
  }
  console.log('think: how often a card in hand is played:', Object.keys(HELD).map(k => `${k} ${(100 * (PLAYS[k] || 0) / (HELD[k] || 1)).toFixed(0)}%`).join('  '));
} else if (process.env.LADDER) {
  console.log('ladder, difficulty', DIFF, '(think; rows = our ship, columns = enemy tier)');
  for (let t = 1; t <= 5; t++) {
    const line = ['T' + t + (SHIP === 'rand' ? ' rand' : '')];
    for (const et of [t - 1, t, t + 0.5, t + 1]) {
      if (et < 1 || et > 5) { line.push('  enemy T' + et + ' —'); continue; }
      const r = batch('think', s => ({ seed: s * 7919 + t * 101 + et, diff: DIFF, ship: SHIP === 'rand' ? FX.randomShip(t, s * 13 + t) : 'T' + t, tier: et, quiet: true }), N);
      line.push(`  enemy T${et} won ${pc(r.won, N)} hull left ${r.won ? Math.round(100 * r.hull / r.max) : '-'}% t${(r.turns / N).toFixed(1)}`);
    }
    console.log(line.join(' |'));
  }
} else if (process.env.BENCH) {
  const st = +(SHIP.slice(1)) || 3, et = TIER || st + 0.5, base = SHIP === 'rand' ? FX.randomShip(3, 5) : JSON.parse(JSON.stringify(FX.PRESETS[SHIP]));
  const run = edits => batch('think', s => ({ seed: s * 7919 + 23, diff: DIFF, ship: Object.assign({}, base, { edits }), tier: et, group: process.env.GROUP, quiet: true }), N);
  const b = run({}); console.log(`workbench, ship ${SHIP} vs enemy T${et}: no edits won ${pc(b.won, N)} hull left ${Math.round(100 * b.hull / Math.max(1, b.max))}%`);
  const S = FX.shipDeck(base), order = ['heavy', 'gun', 'special', 'lattice', 'shield', 'drones', 'scan', 'patch', 'jam', 'ram', 'burn'];
  const line = (label, r) => console.log(`  ${label.padEnd(34)} won ${pc(r.won, N)} (${r.won - b.won >= 0 ? '+' : ''}${(100 * (r.won - b.won) / N).toFixed(0)}) hull ${Math.round(100 * r.hull / Math.max(1, r.max))}%`);
  for (const p of Object.keys(FX.PROPS)) {
    const ks = order.filter(k => S.cards[k] && FX.PROPS[p].fits(S.cards[k])).slice(0, 2);
    if (!ks.length) { console.log(`  ${p}: nothing fits`); continue; }
    line(`${FX.PROPS[p].name} on ${ks.join(', ')}`, run({ mods: ks.map(k => ({ k, p, q: 2 })) }));
  }
  for (const k of ['gun', 'shield', 'special', 'ram', 'patch']) if (S.deck.includes(k)) line(`drop one ${S.cards[k].name}`, run({ drop: [k] }));
  for (const fam of ['laser', 'plasma', 'rail', 'ion', 'fusion']) if (fam !== S.family) line(`add found ${fam} heavy`, run({ add: [{ fam, kind: 'heavy' }] }));
} else if (process.env.ABLATE) {
  const mk = (s, deck) => ({ seed: s * 7919 + 17, diff: DIFF, ship: shipFor(s, TIER), tier: TIER || undefined, group: process.env.GROUP, deck, quiet: true });
  const S = FX.shipDeck(SHIP === 'rand' ? FX.randomShip(TIER || 1, 5) : SHIP);
  const base = batch('think', s => mk(s), N);
  console.log(`ablation, ship ${SHIP}, group ${process.env.GROUP || 'any'}, difficulty ${DIFF}: full deck won ${pc(base.won, N)}`);
  for (const k of [...new Set(S.deck)]) {
    const deck = S.deck.filter(c => c !== k);
    const r = batch('think', s => mk(s, deck), N);
    console.log(`  without ${S.cards[k].name.padEnd(18)} won ${pc(r.won, N)}  (${r.won - base.won >= 0 ? '+' : ''}${(100 * (r.won - base.won) / N).toFixed(0)})`);
  }
} else {
  const rows = [];
  const shipTier = TIER || (SHIP === 'rand' ? 1 : +SHIP.slice(1));
  for (const gk of FX.groupsAt(shipTier)) {
    const line = [gk.padEnd(7)];
    for (const name of only) {
      const r = batch(name, s => ({ seed: s * 7919 + gk.length * 31, group: gk, diff: DIFF, ship: shipFor(s, TIER), tier: TIER || undefined }), N);
      line.push(`${name} won ${pc(r.won, N)} lost ${pc(r.lost, N)}` + (name === 'think' ? ` t${(r.turns / N).toFixed(1)} hull ${r.won ? Math.round(100 * r.hull / r.max) + '%' : '-'} away ${(r.away / N).toFixed(2)}` : ''));
    }
    rows.push(line.join(' | '));
  }
  console.log('difficulty', DIFF, 'ship', SHIP, 'enemy tier', TIER || 'same'); for (const r of rows) console.log(r);
  if (only.includes('think')) console.log('think: how often a card in hand is played:', Object.keys(HELD).map(k => `${k} ${(100 * (PLAYS[k] || 0) / (HELD[k] || 1)).toFixed(0)}%`).join('  '));
}
