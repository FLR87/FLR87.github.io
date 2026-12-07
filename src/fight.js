// SpaceDream — the new ship fight (prototype, 0.19 line). Rules only, no DOM, no AI.
// One turn: 3 energy, a hand of 5 cards drawn from the ship's deck. The enemy shows what it will do this turn
// (its move): a list of hits, maybe shields, maybe a special. Every part has its own answers, so no card wins alone:
//   shots    — shields block them          missiles — go through shields: drones shoot them down
//   one big hit (heavy shot, ram) — a hard burn dodges it (only one hit, and the guns lose their lock)
//   charge   — next turn a heavy shot: deal 10 now or jam it     shields up — jam them or don't shoot
//   flee     — finish it now or jam its drive
// Guns heat up: too much shooting in a row overheats and costs energy next turn.
(function (root) {
  'use strict';
  const FIGHT = {
    energy: 3, hand: 5, hull: 60, heatMax: 4, breakAt: 10, weak: 3, drones: 2, droneDmg: 5,
    diff: { easy: 0.85, normal: 1, hard: 1.2 },
  };
  // The cards. `her`: the companion does it (her stress and her will come in the next step).
  const CARDS = {
    fire:   { name: 'Cannon',        cost: 1, dmg: 6, heat: 1, text: '6 damage. Heat +1.' },
    salvo:  { name: 'Full salvo',    cost: 2, dmg: 14, heat: 2, text: '14 damage. Heat +2.' },
    shield: { name: 'Raise shields', cost: 1, block: 7, text: 'Block 7 this turn. Not missiles.' },
    burn:   { name: 'Hard burn',     cost: 1, text: 'Dodge their biggest single hit. Only before you fire; the guns then do half.' },
    drones: { name: 'Drones',        cost: 1, her: true, text: 'Shoot down 2 missiles. With none coming: 5 damage through shields.' },
    jam:    { name: 'Jam',           cost: 1, her: true, text: 'Their hits −50%, their shields drop. Kills a charge or an escape.' },
    scan:   { name: 'Scan',          cost: 1, her: true, text: 'See their next move. Weak spot: guns +3 this turn. Draw 1.' },
    patch:  { name: 'Patch',         cost: 2, her: true, heal: 10, text: 'Repair 10 hull.' },
  };
  const DECK = ['fire', 'fire', 'fire', 'salvo', 'shield', 'shield', 'shield', 'burn', 'drones', 'jam', 'scan', 'patch'];
  // The enemies' moves: [key, weight, name, hits ([dmg, 'm' for a missile]), shields].
  const FOES = {
    raider: { name: 'Pirate raider', hull: 64, desc: 'fast; breaks off when hurt', fleeAt: 0.35, heavy: 30,
      moves: [['volley', 3, 'Volley', [[15]]], ['burst', 2, 'Burst', [[6], [6], [6]]], ['strafe', 2, 'Strafe', [[9], [8, 'm']]],
        ['brace', 1, 'Shields up', [[7]], 14], ['charge', 1, 'Charging', [[5]]]] },
    brute:  { name: 'Pirate brute',  hull: 74, desc: 'closes in and rams', fleeAt: 0, ram: 30,
      moves: [['close', 2, 'Closing in', [[6]], 10], ['broadside', 2, 'Broadside', [[8], [8]]], ['brace', 1, 'Shields up', [], 14]] },
    gunner: { name: 'Pirate gunship', hull: 60, desc: 'missiles from afar; charges heavy volleys', fleeAt: 0.25, heavy: 36,
      moves: [['missiles', 3, 'Missiles', [[7, 'm'], [7, 'm']]], ['torpedo', 1, 'Torpedo', [[14, 'm']]], ['mixed', 2, 'Volley and missile', [[8], [6, 'm']]],
        ['charge', 2, 'Charging', [[4, 'm']]]] },
  };

  function rng(f) {   // mulberry32, the state lives in the fight (so a fight replays the same)
    let t = (f.r = (f.r + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function shuffle(f, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng(f) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  function newFight(o) {
    o = o || {};
    const kinds = Object.keys(FOES), kind = FOES[o.foe] ? o.foe : kinds[(o.seed >>> 0) % kinds.length];
    const F = FOES[kind], mul = FIGHT.diff[o.diff] || 1;
    const f = { r: (o.seed >>> 0) || 1, turn: 0, mul, diff: FIGHT.diff[o.diff] ? o.diff : 'normal',
      you: { hull: o.hull || FIGHT.hull, hullMax: FIGHT.hull, block: 0, heat: 0, overheat: false, energy: 0, dodge: 0, drones: 0, weak: 0, fired: false, spool: false },
      foe: { kind, name: F.name, desc: F.desc, hull: Math.round(F.hull * mul), hullMax: Math.round(F.hull * mul), block: 0, close: false, taken: 0, jammed: false },
      draw: [], discard: [], hand: [], intent: null, next: null, seen: false, log: [], result: null };
    f.draw = shuffle(f, (o.deck || DECK).slice());
    f.next = pickIntent(f, null);
    startTurn(f);
    return f;
  }
  function weighted(f, moves) {
    let tot = 0; for (const m of moves) tot += m[1];
    let x = rng(f) * tot;
    for (const m of moves) { x -= m[1]; if (x < 0) return m; }
    return moves[moves.length - 1];
  }
  function move(f, k, name, hits, block) {
    const D = n => Math.round(n * f.mul);
    return { k, name, hits: (hits || []).map(h => ({ dmg: D(h[0]), m: h[1] === 'm' })), block: block ? D(block) : 0 };
  }
  // The move after `prev` (prev = the one the foe is doing now).
  function pickIntent(f, prev) {
    const foe = f.foe, F = FOES[foe.kind];
    if (prev && prev.k === 'charge') return move(f, 'heavy', 'Heavy shot', [[F.heavy]]);
    if (prev && prev.k === 'close') return rng(f) < 0.75 ? move(f, 'ram', 'Ram', [[F.ram]]) : move(f, 'broadside', 'Broadside', [[8], [8]]);
    if (F.fleeAt && !foe.triedFlee && foe.hull <= foe.hullMax * F.fleeAt) { foe.triedFlee = true; return move(f, 'flee', 'Breaking off', []); }
    let m, tries = 0;
    do { m = weighted(f, F.moves); tries++; } while (prev && m[0] === prev.k && tries < 4);
    return move(f, m[0], m[2], m[3], m[4]);
  }
  function drawCards(f, n) {
    for (let i = 0; i < n; i++) {
      if (!f.draw.length) { if (!f.discard.length) return; f.draw = shuffle(f, f.discard); f.discard = []; }
      f.hand.push(f.draw.pop());
    }
  }
  function startTurn(f) {
    const y = f.you;
    f.turn++;
    if (y.spool) { f.result = 'escaped'; return; }
    y.energy = FIGHT.energy - (y.overheat ? 1 : 0); y.overheat = false;
    y.block = 0; y.dodge = 0; y.drones = 0; y.weak = 0; y.fired = false;
    f.foe.jammed = false; f.foe.taken = 0; f.foe.block = 0;
    f.intent = f.next; f.next = pickIntent(f, f.intent); f.seen = false;
    if (f.intent.block) f.foe.block = f.intent.block;   // the foe's shields go up as it shows the move: shooting into them is wasted
    drawCards(f, FIGHT.hand);
  }
  function log(f, s) { f.log.push(s); if (f.log.length > 40) f.log.shift(); }
  function hitFoe(f, dmg, through) {
    const foe = f.foe, b = through ? 0 : Math.min(foe.block, dmg);
    foe.block -= b; const h = Math.min(foe.hull, dmg - b);
    foe.hull -= h; foe.taken += h;
    return { blocked: b, hull: h };
  }
  const missilesNow = f => f.intent && f.intent.hits.some(h => h.m);
  // What a gun card does now (the weak spot adds, a hard burn halves).
  function gunDmg(f, C) { return Math.round((C.dmg + f.you.weak) * (f.you.dodge ? 0.5 : 1)); }
  function cardState(f, i) {
    const k = f.hand[i], C = CARDS[k];
    if (!C) return { ok: false, reason: 'No card.' };
    if (f.result) return { ok: false, reason: 'The fight is over.' };
    if (f.you.energy < C.cost) return { ok: false, reason: 'Not enough energy.' };
    if (C.heal && f.you.hull >= f.you.hullMax) return { ok: false, reason: 'The hull is whole.' };
    if (k === 'burn' && f.you.fired) return { ok: false, reason: 'Not after firing: the guns are locked on.' };
    if (k === 'burn' && f.you.dodge) return { ok: false, reason: 'Already burning.' };
    if (k === 'scan' && f.seen) return { ok: false, reason: 'Already scanned.' };
    return { ok: true };
  }
  function play(f, i) {
    const st = cardState(f, i);
    if (!st.ok) return st;
    const k = f.hand[i], C = CARDS[k], y = f.you;
    y.energy -= C.cost; f.hand.splice(i, 1); f.discard.push(k);
    if (C.dmg) {
      const d = gunDmg(f, C), r = hitFoe(f, d); y.heat += C.heat; y.fired = true;
      log(f, `${C.name}: ${r.hull} damage` + (r.blocked ? ` (${r.blocked} on their shields)` : '') + '.');
    }
    if (C.block) { y.block += C.block; log(f, `${C.name}: block ${y.block}.`); }
    if (k === 'burn') { y.dodge = 1; log(f, 'Hard burn: their biggest hit will miss. Our guns do half now.'); }
    if (k === 'drones') {
      if (missilesNow(f)) { y.drones += FIGHT.drones; log(f, 'Drones out: they will meet the missiles.'); }
      else { const r = hitFoe(f, FIGHT.droneDmg, true); log(f, `Drones: ${r.hull} damage through their shields.`); }
    }
    if (k === 'jam') { f.foe.jammed = true; const b = f.foe.block; f.foe.block = 0; log(f, 'Jammed: their systems stutter' + (b ? ', their shields are down.' : '.')); }
    if (k === 'scan') { f.seen = true; y.weak = FIGHT.weak; drawCards(f, 1); log(f, `Scan: their next move is on the screen; a weak spot, guns +${FIGHT.weak}.`); }
    if (C.heal) { const h = Math.min(C.heal, y.hullMax - y.hull); y.hull += h; log(f, `Patch: +${h} hull.`); }
    if (f.foe.hull <= 0) { f.result = 'won'; log(f, `${f.foe.name} breaks apart.`); }
    return { ok: true };
  }
  // Spool the jump drive: 2 energy, the turn ends; you are gone at the start of the next one (if the ship holds).
  function spool(f) {
    if (f.result) return { ok: false, reason: 'The fight is over.' };
    if (f.you.energy < 2) return { ok: false, reason: 'Needs 2 energy.' };
    f.you.energy -= 2; f.you.spool = true; log(f, 'Jump drive spooling: we are out after their move.');
    return endTurn(f);
  }
  // What their move this turn will do to us, as things stand (the screen shows it before you end the turn).
  function incoming(f) {
    const it = f.intent, y = f.you, foe = f.foe;
    const out = { hull: 0, blocked: 0, dodged: 0, shot: 0, hits: [], broken: false };
    if (!it) return out;
    let hits = it.hits.map(h => ({ dmg: foe.jammed ? Math.round(h.dmg / 2) : h.dmg, m: h.m, fate: 'hull', left: 0 }));
    if (y.dodge && hits.length) { const big = hits.reduce((a, b) => b.dmg > a.dmg ? b : a); big.fate = 'dodged'; out.dodged = big.dmg; }
    let dr = y.drones;
    for (const h of hits.filter(h => h.m && h.fate === 'hull').sort((a, b) => b.dmg - a.dmg)) if (dr > 0) { dr--; h.fate = 'shot'; out.shot += h.dmg; }
    let block = y.block;
    for (const h of hits) {
      if (h.fate !== 'hull') continue;
      let d = h.dmg;
      if (!h.m) { const b = Math.min(block, d); block -= b; d -= b; out.blocked += b; }
      h.left = d; out.hull += d;
    }
    out.hits = hits;
    if ((it.k === 'charge' || it.k === 'flee') && (foe.jammed || (it.k === 'charge' && foe.taken >= FIGHT.breakAt))) out.broken = true;
    return out;
  }
  function endTurn(f) {
    if (f.result) return { ok: false, reason: 'The fight is over.' };
    const it = f.intent, y = f.you, foe = f.foe, inc = incoming(f);
    if (it.hits.length) {
      const parts = [];
      if (inc.dodged) parts.push(`${inc.dodged} dodged`);
      if (inc.shot) parts.push(`${inc.shot} shot down`);
      if (inc.blocked) parts.push(`${inc.blocked} on shields`);
      log(f, `Their ${it.name.toLowerCase()}: ${inc.hull} to the hull` + (parts.length ? ` (${parts.join(', ')}).` : '.'));
      y.hull = Math.max(0, y.hull - inc.hull);
    }
    if (it.k === 'charge') {
      if (inc.broken) { log(f, foe.jammed ? 'The jam breaks their charge.' : 'Our fire breaks their charge.'); f.next = pickIntent(f, null); }
      else log(f, 'They finish charging: a heavy shot is coming.');
    }
    if (it.k === 'flee') {
      if (foe.jammed) log(f, 'Their drive is jammed: they cannot break off.');
      else if (foe.hull > 0) { f.result = 'fled'; log(f, `${foe.name} breaks off and is gone.`); }
    }
    if (it.k === 'close') { foe.close = true; log(f, 'The brute closes in.'); }
    if (it.k === 'ram') { foe.close = false; if (!inc.dodged) { const r = hitFoe(f, 4, true); log(f, `The ram costs them ${r.hull} too.`); } }
    if (foe.hull <= 0 && !f.result) { f.result = 'won'; log(f, `${foe.name} breaks apart.`); }
    if (y.hull <= 0) { f.result = 'lost'; log(f, 'The hull gives. We are crippled.'); }
    // heat: too much shooting overheats the guns
    if (y.heat >= FIGHT.heatMax) { y.overheat = true; y.heat = 0; log(f, 'The guns overheat: −1 energy next turn.'); }
    else y.heat = Math.max(0, y.heat - 1);
    f.discard.push(...f.hand); f.hand = [];
    if (!f.result) startTurn(f);
    return { ok: true };
  }
  // How a move reads on the screen: its hits and what answers it.
  function intentText(f, it) {
    if (!it) return null;
    const shots = it.hits.filter(h => !h.m), mis = it.hits.filter(h => h.m);
    const hits = it.hits.map(h => ({ dmg: h.dmg, m: h.m }));
    const hint = [];
    if (it.k === 'charge') hint.push(`Next turn a heavy shot. Deal ${FIGHT.breakAt} now or jam it.`);
    if (it.k === 'flee') hint.push('Finish it now or jam its drive.');
    if (it.k === 'close') hint.push('Next turn it will likely ram.');
    if (it.block) hint.push(`Their shields ${it.block}: jam them or hold fire.`);
    if (mis.length) hint.push('Missiles go through shields: drones.');
    if (shots.length) hint.push('Shots: shields.');
    if (it.hits.length === 1 && it.hits[0].dmg >= 14) hint.push('One big hit: a hard burn dodges it.');
    else if (it.hits.length > 1) hint.push('A hard burn dodges only one hit.');
    const icon = { charge: 'charge', flee: 'flee', close: 'close', ram: 'ram', heavy: 'heavy', brace: 'shield' }[it.k] || (mis.length && !shots.length ? 'missile' : 'gun');
    return { icon, title: it.name, hits, block: it.block, hint: hint.join(' ') };
  }
  function view(f) {
    const inc = incoming(f);
    return {
      turn: f.turn, result: f.result, diff: f.diff,
      you: Object.assign({}, f.you, { heatMax: FIGHT.heatMax }), foe: Object.assign({}, f.foe),
      intent: intentText(f, f.intent), next: f.seen ? intentText(f, f.next) : null,
      incoming: inc, breakAt: f.intent && f.intent.k === 'charge' ? { need: FIGHT.breakAt, done: f.foe.taken } : null,
      hand: f.hand.map((k, i) => Object.assign({ k, i }, CARDS[k], cardState(f, i), CARDS[k].dmg ? { now: gunDmg(f, CARDS[k]) } : {})),
      draw: f.draw.length, discard: f.discard.length, canSpool: !f.result && f.you.energy >= 2,
      log: f.log.slice(-6),
    };
  }
  const api = { FIGHT, CARDS, DECK, FOES, newFight, play, endTurn, spool, incoming, view, intentText, cardState, gunDmg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FX = api;
})(typeof window !== 'undefined' ? window : globalThis);
