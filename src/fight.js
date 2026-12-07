// SpaceDream — the new ship fight (prototype, 0.19 line). Rules only, no DOM, no AI.
// One turn: 3 energy, a hand of 5 cards drawn from the ship's deck. The enemy shows what it will do this turn
// (its intent); every intent has its own answers, so no single card wins on its own:
//   volley   — shields block it               missiles — ignore shields: drones shoot them down, a hard burn dodges
//   charge   — next turn a heavy shot: break it with damage this turn, or jam it; or dodge / shield the shot
//   ram      — the brute closed in: dodge it   brace    — the enemy's shields are up: shooting now is wasted
//   flee     — it breaks off: finish it now or jam its drive
// Guns heat up: too much shooting in a row overheats and costs energy next turn.
(function (root) {
  'use strict';
  const FIGHT = {
    energy: 3, hand: 5, hull: 60, heatMax: 4, breakAt: 10,
    diff: { easy: 0.85, normal: 1, hard: 1.2 },
  };
  // The cards. `her`: the companion does it (her stress and her will come in the next step).
  const CARDS = {
    fire:   { name: 'Cannon',        cost: 1, dmg: 6, heat: 1, text: '6 damage. Heat +1.' },
    salvo:  { name: 'Full salvo',    cost: 2, dmg: 14, heat: 2, text: '14 damage. Heat +2.' },
    shield: { name: 'Raise shields', cost: 1, block: 7, text: 'Block 7 this turn (not missiles).' },
    burn:   { name: 'Hard burn',     cost: 1, text: 'Dodge the strongest attack this turn.' },
    drones: { name: 'Drones',        cost: 1, her: true, text: 'Shoot down up to 14 missile damage; with no missiles, 4 damage through shields.' },
    jam:    { name: 'Jam',           cost: 1, her: true, text: 'Their attacks this turn −50%. Kills a charge or an escape.' },
    scan:   { name: 'Scan',          cost: 0, her: true, text: 'See their next move. Draw 1.' },
    patch:  { name: 'Patch',         cost: 2, her: true, heal: 10, text: 'Repair 10 hull.' },
  };
  const DECK = ['fire', 'fire', 'fire', 'salvo', 'shield', 'shield', 'shield', 'burn', 'drones', 'jam', 'scan', 'patch'];
  // The enemies. `pick` chooses the next intent from the fight (every kind plays differently).
  const FOES = {
    raider: { name: 'Pirate raider', hull: 64, desc: 'fast; breaks off when hurt', fleeAt: 0.35,
      moves: [['volley', 3, { dmg: 15 }], ['burst', 2, { dmg: 8, hits: 2 }], ['brace', 1, { block: 14, dmg: 7 }], ['charge', 1, {}]], heavy: 30 },
    brute:  { name: 'Pirate brute',  hull: 74, desc: 'closes in and rams', fleeAt: 0,
      moves: [['close', 2, { block: 10 }], ['volley', 2, { dmg: 15 }], ['brace', 1, { block: 14, dmg: 0 }]], ram: 30 },
    gunner: { name: 'Pirate gunship', hull: 60, desc: 'missiles from afar; charges heavy volleys', fleeAt: 0.25,
      moves: [['missile', 3, { dmg: 14 }], ['volley', 2, { dmg: 12 }], ['charge', 2, {}], ['missile', 1, { dmg: 8, hits: 2 }]], heavy: 36 },
  };
  const ATTACKS = { volley: 1, burst: 1, brace: 1, missile: 1, heavy: 1, ram: 1 };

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
      you: { hull: o.hull || FIGHT.hull, hullMax: FIGHT.hull, block: 0, heat: 0, overheat: false, energy: 0, dodge: 0, intercept: 0, spool: false },
      foe: { kind, name: F.name, desc: F.desc, hull: Math.round(F.hull * mul), hullMax: Math.round(F.hull * mul), block: 0, close: false, fled: false, taken: 0, jammed: false },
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
  // The intent after `prev` (prev = the one the foe is doing now).
  function pickIntent(f, prev) {
    const foe = f.foe, F = FOES[foe.kind], mul = f.mul, D = n => Math.round(n * mul);
    if (prev && prev.k === 'charge') return { k: 'heavy', dmg: D(F.heavy) };
    if (prev && prev.k === 'close') return rng(f) < 0.75 ? { k: 'ram', dmg: D(F.ram) } : { k: 'volley', dmg: D(15) };
    if (F.fleeAt && !foe.triedFlee && foe.hull <= foe.hullMax * F.fleeAt) { foe.triedFlee = true; return { k: 'flee' }; }
    let m, tries = 0;
    do { m = weighted(f, F.moves); tries++; } while (prev && m[0] === prev.k && m[0] !== 'volley' && tries < 4);
    const it = Object.assign({ k: m[0] }, m[2]);
    if (it.dmg) it.dmg = D(it.dmg);
    if (it.block) it.block = D(it.block);
    return it;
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
    y.block = 0; y.dodge = 0; y.intercept = 0;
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
  function cardState(f, i) {
    const k = f.hand[i], C = CARDS[k];
    if (!C) return { ok: false, reason: 'No card.' };
    if (f.result) return { ok: false, reason: 'The fight is over.' };
    if (f.you.energy < C.cost) return { ok: false, reason: 'Not enough energy.' };
    if (C.heal && f.you.hull >= f.you.hullMax) return { ok: false, reason: 'The hull is whole.' };
    return { ok: true };
  }
  function play(f, i) {
    const st = cardState(f, i);
    if (!st.ok) return st;
    const k = f.hand[i], C = CARDS[k], y = f.you;
    y.energy -= C.cost; f.hand.splice(i, 1); f.discard.push(k);
    if (C.dmg) {
      const r = hitFoe(f, C.dmg); y.heat += C.heat;
      log(f, `${C.name}: ${r.hull} damage` + (r.blocked ? ` (${r.blocked} on their shields)` : '') + '.');
    }
    if (C.block) { y.block += C.block; log(f, `${C.name}: block ${y.block}.`); }
    if (k === 'burn') { y.dodge++; log(f, 'Hard burn: the strongest attack will miss.'); }
    if (k === 'drones') {
      if (missilesNow(f)) { y.intercept += 14; log(f, 'Drones out: they will meet the missiles.'); }
      else { const r = hitFoe(f, 4, true); log(f, `Drones: ${r.hull} damage through their shields.`); }
    }
    if (k === 'jam') { f.foe.jammed = true; log(f, 'Jammed: their systems stutter this turn.'); }
    if (k === 'scan') { f.seen = true; drawCards(f, 1); log(f, 'Scan: their next move is on the screen.'); }
    if (C.heal) { const h = Math.min(C.heal, y.hullMax - y.hull); y.hull += h; log(f, `Patch: +${h} hull.`); }
    if (f.foe.hull <= 0) { f.result = 'won'; log(f, `${f.foe.name} breaks apart.`); }
    return { ok: true };
  }
  const missilesNow = f => f.intent && f.intent.k === 'missile';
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
    const out = { lines: [], hull: 0, blocked: 0, dodged: false, broken: false };
    if (!it) return out;
    let hits = [];
    if (it.k === 'volley' || it.k === 'burst' || it.k === 'brace') { for (let n = 0; n < (it.hits || 1); n++) if (it.dmg) hits.push({ dmg: it.dmg, missile: false }); }
    if (it.k === 'missile') for (let n = 0; n < (it.hits || 1); n++) hits.push({ dmg: it.dmg, missile: true });
    if (it.k === 'heavy' || (it.k === 'ram')) hits.push({ dmg: it.dmg, missile: false, big: true });
    const jam = foe.jammed ? 0.5 : 1;
    hits = hits.map(h => Object.assign({}, h, { dmg: Math.round(h.dmg * jam) }));
    if (y.dodge && hits.length) {   // the hard burn takes the whole strongest attack (all hits of one move count as one attack)
      out.dodged = true; hits = [];
    }
    let block = y.block, icp = y.intercept;
    for (const h of hits) {
      let d = h.dmg;
      if (h.missile) { const s = Math.min(icp, d); icp -= s; d -= s; out.blocked += s; }
      else { const b = Math.min(block, d); block -= b; d -= b; out.blocked += b; }
      out.hull += d;
    }
    if ((it.k === 'charge' || it.k === 'flee') && (foe.jammed || (it.k === 'charge' && foe.taken >= FIGHT.breakAt))) out.broken = true;
    return out;
  }
  function endTurn(f) {
    if (f.result) return { ok: false, reason: 'The fight is over.' };
    const it = f.intent, y = f.you, foe = f.foe, inc = incoming(f);
    // their move
    if (it.k === 'charge') {
      if (inc.broken) { log(f, foe.jammed ? 'The jam breaks their charge.' : 'Our fire breaks their charge.'); f.next = pickIntent(f, null); }
      else log(f, 'They finish charging: a heavy shot is coming.');
    } else if (it.k === 'flee') {
      if (foe.jammed) log(f, 'Their drive is jammed: they cannot break off.');
      else { f.result = 'fled'; log(f, `${foe.name} breaks off and is gone.`); }
    } else if (it.k === 'close') { foe.close = true; log(f, 'The brute closes in.'); }
    else {
      if (inc.dodged) log(f, `Hard burn: their ${nameOf(it)} misses.`);
      else if (inc.hull || inc.blocked) log(f, `Their ${nameOf(it)}: ${inc.hull} to the hull` + (inc.blocked ? `, ${inc.blocked} stopped.` : '.'));
      y.hull = Math.max(0, y.hull - inc.hull);
      if (it.k === 'ram') { foe.close = false; if (!inc.dodged) { const r = hitFoe(f, 4, true); log(f, `The ram costs them ${r.hull} too.`); } }
    }
    if (foe.hull <= 0 && !f.result) { f.result = 'won'; log(f, `${foe.name} breaks apart.`); }
    if (y.hull <= 0) { f.result = 'lost'; log(f, 'The hull gives. We are crippled.'); }
    // heat: too much shooting overheats the guns
    if (y.heat >= FIGHT.heatMax) { y.overheat = true; y.heat = 0; log(f, 'The guns overheat: −1 energy next turn.'); }
    else y.heat = Math.max(0, y.heat - 1);
    f.discard.push(...f.hand); f.hand = [];
    if (!f.result) startTurn(f);
    return { ok: true };
  }
  function nameOf(it) { return { volley: 'volley', burst: 'burst', brace: 'shot', missile: 'missiles', heavy: 'heavy shot', ram: 'ram' }[it.k] || it.k; }
  // How an intent reads on the screen: what it is and what answers it.
  function intentText(f, it) {
    if (!it) return null;
    const n = it.hits && it.hits > 1 ? `${it.hits}×${it.dmg}` : it.dmg;
    switch (it.k) {
      case 'volley': return { icon: 'gun', title: `Volley ${n}`, hint: 'Shields block it.' };
      case 'burst': return { icon: 'gun', title: `Burst ${n}`, hint: 'Shields block it.' };
      case 'brace': return { icon: 'shield', title: `Shields up ${it.block}` + (it.dmg ? ` + shot ${it.dmg}` : ''), hint: 'Shooting now is mostly wasted.' };
      case 'missile': return { icon: 'missile', title: `Missiles ${n}`, hint: 'Ignore shields. Drones or a hard burn.' };
      case 'charge': return { icon: 'charge', title: 'Charging', hint: `Next turn a heavy shot. Deal ${FIGHT.breakAt} now or jam to break it.` };
      case 'heavy': return { icon: 'heavy', title: `Heavy shot ${it.dmg}`, hint: 'Dodge it or take it on shields.' };
      case 'close': return { icon: 'close', title: `Closing in, shields ${it.block}`, hint: 'Next turn it will likely ram.' };
      case 'ram': return { icon: 'ram', title: `Ram ${it.dmg}`, hint: 'A hard burn dodges it.' };
      case 'flee': return { icon: 'flee', title: 'Breaking off', hint: 'Finish it now or jam its drive.' };
    }
    return { icon: '?', title: it.k, hint: '' };
  }
  function view(f) {
    const inc = incoming(f);
    return {
      turn: f.turn, result: f.result, diff: f.diff,
      you: Object.assign({}, f.you, { heatMax: FIGHT.heatMax }), foe: Object.assign({}, f.foe),
      intent: intentText(f, f.intent), next: f.seen ? intentText(f, f.next) : null,
      incoming: inc, breakAt: f.intent && f.intent.k === 'charge' ? { need: FIGHT.breakAt, done: f.foe.taken } : null,
      hand: f.hand.map((k, i) => Object.assign({ k, i }, CARDS[k], cardState(f, i))),
      draw: f.draw.length, discard: f.discard.length, canSpool: !f.result && f.you.energy >= 2,
      log: f.log.slice(-6),
    };
  }
  const api = { FIGHT, CARDS, DECK, FOES, ATTACKS, newFight, play, endTurn, spool, incoming, view, intentText, cardState };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FX = api;
})(typeof window !== 'undefined' ? window : globalThis);
