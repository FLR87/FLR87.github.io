// SpaceDream — the new ship fight (prototype, 0.19 line). Rules only, no DOM, no AI.
// One turn: 3 energy, a hand of 5 cards drawn from the ship's deck. A fight is a group of 1-4 enemy ships; each shows
// its move for this turn (a list of hits, maybe shields, maybe a special). You pick a target for each gun card:
// what dies before the end of the turn does not hit. Every part of a move has its own answers, no card wins alone:
//   shots — shields          missiles — go through shields: drones shoot two down
//   one big hit (heavy shot, ram, bomb) — a hard burn dodges it (one hit, before firing; the guns then do half)
//   charging — deal 10 to it this turn or jam it        shields up / shields from a tender — jam them, or hold fire
//   breaking off — finish it or jam it                  tenders and carriers — kill them first, or jam them
// Enemies answer the fight: missiles when you hide behind shields, fury when a friend dies, the last tender runs.
// Guns heat up: too much shooting in a row overheats and costs energy next turn.
(function (root) {
  'use strict';
  const FIGHT = {
    energy: 3, hand: 5, hull: 60, heatMax: 4, breakAt: 10, weak: 3, drones: 2, droneDmg: 5, spread: 4,
    maxFoes: 4, rage: 1.3, hideAt: 10, foeHull: 1.2, foeDmg: 1.3,
    diff: { easy: 0.85, normal: 1, hard: 1.1 },
  };
  // The cards. `her`: the companion does it (her stress and her will come later). `aim`: needs a target.
  const CARDS = {
    fire:   { name: 'Cannon',        cost: 1, dmg: 6, heat: 1, aim: true, text: '6 damage to one ship. Heat +1.' },
    salvo:  { name: 'Full salvo',    cost: 2, dmg: 14, heat: 2, aim: true, text: '14 damage to one ship. Heat +2.' },
    spread: { name: 'Spread shot',   cost: 1, all: 4, heat: 2, text: '4 damage to every ship. Heat +2.' },
    shield: { name: 'Raise shields', cost: 1, block: 7, text: 'Block 7 this turn. Not missiles.' },
    burn:   { name: 'Hard burn',     cost: 1, text: 'Dodge the biggest single hit. Only before you fire; the guns then do half.' },
    drones: { name: 'Drones',        cost: 1, her: true, aim: 'free', text: 'Shoot down 2 missiles. With none coming: 5 damage through shields to one ship.' },
    jam:    { name: 'Jam',           cost: 1, her: true, aim: true, text: 'One ship: hits −50%, shields drop, its charge, escape, repair, launch or shield fails.' },
    scan:   { name: 'Scan',          cost: 1, her: true, text: 'See their next moves. Weak spots: guns +3 this turn. Draw 1.' },
    patch:  { name: 'Patch',         cost: 2, her: true, heal: 10, text: 'Repair 10 hull.' },
  };
  const DECK = ['fire', 'fire', 'fire', 'salvo', 'spread', 'shield', 'shield', 'shield', 'burn', 'drones', 'jam', 'scan', 'patch'];
  // The enemies. A move: [key, weight, name, hits ([dmg, 'm' for a missile]), own shields, extra].
  // `main`: a real warship (the others are small craft or tenders).
  const FOES = {
    fighter: { name: 'Fighter', hull: 12, desc: 'small; one shot a turn', moves: [['shot', 3, 'Shot', [[6]]], ['dive', 1, 'Dive', [[9]]]] },
    bomber:  { name: 'Bomber', hull: 18, desc: 'arms, then drops a heavy bomb', moves: [['arm', 3, 'Arming', []], ['rockets', 1, 'Rockets', [[5, 'm']]]], bomb: 14 },
    tender:  { name: 'Shield tender', hull: 24, desc: 'puts shields on its friends', support: true,
      moves: [['guard', 3, 'Shields a friend', [], 0, { guard: 10 }], ['shot', 1, 'Shot', [[5]]]] },
    repair:  { name: 'Repair tender', hull: 22, desc: 'repairs its friends', support: true,
      moves: [['fix', 3, 'Repairs a friend', [], 0, { fix: 9 }], ['shot', 1, 'Shot', [[5]]]] },
    carrier: { name: 'Carrier', hull: 42, desc: 'launches fighters', main: true,
      moves: [['launch', 2, 'Launching a fighter', [], 0, { launch: 1 }], ['volley', 2, 'Volley', [[5], [5]]], ['brace', 1, 'Shields up', [], 12]] },
    raider:  { name: 'Pirate raider', hull: 44, desc: 'fast; breaks off when hurt', main: true, fleeAt: 0.35, heavy: 24,
      moves: [['volley', 3, 'Volley', [[12]]], ['burst', 2, 'Burst', [[5], [5], [5]]], ['strafe', 2, 'Strafe', [[8], [6, 'm']]],
        ['brace', 1, 'Shields up', [[6]], 12], ['charge', 1, 'Charging', [[4]]]] },
    brute:   { name: 'Pirate brute', hull: 56, desc: 'closes in and rams', main: true, ram: 24,
      moves: [['close', 2, 'Closing in', [[5]], 10], ['broadside', 2, 'Broadside', [[7], [7]]], ['brace', 1, 'Shields up', [], 12]] },
    gunship: { name: 'Pirate gunship', hull: 42, desc: 'missiles; charges heavy volleys', main: true, fleeAt: 0.25, heavy: 26,
      moves: [['missiles', 3, 'Missiles', [[6, 'm'], [6, 'm']]], ['torpedo', 1, 'Torpedo', [[12, 'm']]], ['mixed', 2, 'Volley and missile', [[7], [5, 'm']]],
        ['charge', 2, 'Charging', [[4, 'm']]]] },
  };
  // Groups (one is picked per fight). `w`: how often.
  const GROUPS = {
    lone:    { name: 'A lone brute', foes: ['brute'], w: 1, mul: 1.15 },
    pair:    { name: 'Raider and wingman', foes: ['raider', 'fighter'], w: 2, mul: 1.1 },
    escort:  { name: 'Gunship with escort', foes: ['gunship', 'fighter', 'fighter'], w: 2, mul: 0.88 },
    nest:    { name: 'Carrier', foes: ['carrier', 'fighter'], w: 2, mul: 1.1 },
    wall:    { name: 'Shielded brute', foes: ['brute', 'tender'], w: 2, mul: 0.9 },
    swarm:   { name: 'Swarm', foes: ['fighter', 'fighter', 'fighter', 'bomber'], w: 2 },
    crew:    { name: 'Raider crew', foes: ['raider', 'repair', 'fighter'], w: 2, mul: 0.84 },
    strike:  { name: 'Bomber strike', foes: ['bomber', 'bomber', 'tender', 'fighter'], w: 2, mul: 1.1 },
  };

  function rng(f) {   // mulberry32, the state lives in the fight (so a fight replays the same)
    let t = (f.r = (f.r + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function shuffle(f, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng(f) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function weighted(f, list, w) {
    let tot = 0; for (const m of list) tot += w(m);
    let x = rng(f) * tot;
    for (const m of list) { x -= w(m); if (x < 0) return m; }
    return list[list.length - 1];
  }

  function newFight(o) {
    o = o || {};
    const f = { r: (o.seed >>> 0) || 1, turn: 0, mul: FIGHT.diff[o.diff] || 1, diff: FIGHT.diff[o.diff] ? o.diff : 'normal', uid: 0,
      you: { hull: o.hull || FIGHT.hull, hullMax: FIGHT.hull, block: 0, heat: 0, overheat: false, energy: 0, dodge: 0, drones: 0, weak: 0, fired: false, spool: false, lastBlock: 0 },
      foes: [], gone: [], killed: 0, fled: 0, draw: [], discard: [], hand: [], seen: false, log: [], result: null };
    rng(f);
    const gk = GROUPS[o.group] ? o.group : weighted(f, Object.keys(GROUPS), k => GROUPS[k].w);
    f.group = gk; f.groupName = GROUPS[gk].name; f.mul *= GROUPS[gk].mul || 1;
    for (const k of GROUPS[gk].foes) addFoe(f, k);
    f.draw = shuffle(f, (o.deck || DECK).slice());
    startTurn(f);
    return f;
  }
  function addFoe(f, kind) {
    const F = FOES[kind], hull = Math.round(F.hull * f.mul * FIGHT.foeHull);
    const same = f.foes.concat(f.gone).filter(x => x.kind === kind).length;
    const foe = { id: ++f.uid, kind, name: F.name + (same ? ' ' + String.fromCharCode(65 + same) : ''), desc: F.desc, main: !!F.main, support: !!F.support,
      hull, hullMax: hull, block: 0, given: 0, guardTo: 0, taken: 0, jammed: false, close: false, triedFlee: false, rage: 0, intent: null, next: null };
    f.foes.push(foe);
    foe.next = pickMove(f, foe, null);
    return foe;
  }
  function move(f, foe, k, name, hits, block, extra) {
    const D = n => Math.round(n * f.mul * FIGHT.foeDmg * (foe.rage ? FIGHT.rage : 1));
    return Object.assign({ k, name: (foe.rage && hits && hits.length ? 'Furious ' + name.toLowerCase() : name),
      hits: (hits || []).map(h => ({ dmg: D(h[0]), m: h[1] === 'm' })), block: block ? Math.round(block * f.mul) : 0 }, extra || {});
  }
  const others = (f, foe) => f.foes.filter(x => x !== foe && x.hull > 0);
  // The move after `prev` (prev = the one the foe is doing now), from the fight as it stands.
  function pickMove(f, foe, prev) {
    const F = FOES[foe.kind];
    if (prev && prev.k === 'charge') return move(f, foe, 'heavy', 'Heavy shot', [[F.heavy]]);
    if (prev && prev.k === 'close') return rng(f) < 0.75 ? move(f, foe, 'ram', 'Ram', [[F.ram]]) : move(f, foe, 'broadside', 'Broadside', [[7], [7]]);
    if (prev && prev.k === 'arm') return move(f, foe, 'bomb', 'Bomb', [[F.bomb, 'm']]);
    if (F.fleeAt && !foe.triedFlee && foe.hull <= foe.hullMax * F.fleeAt) { foe.triedFlee = true; return move(f, foe, 'flee', 'Breaking off', []); }
    if (foe.support && !others(f, foe).length) return move(f, foe, 'flee', 'Breaking off', []);   // a tender alone runs
    const mates = others(f, foe);
    const can = F.moves.filter(m => {
      const x = m[5] || {};
      if (x.guard && !mates.length) return false;
      if (x.fix && !mates.some(a => a.hullMax - a.hull >= 6)) return false;
      if (x.launch && f.foes.filter(a => a.hull > 0).length >= FIGHT.maxFoes) return false;
      return true;
    });
    const hide = f.you.lastBlock >= FIGHT.hideAt;   // we hid behind shields last turn: missiles look better to them
    let m, tries = 0;
    do { m = weighted(f, can, c => c[1] * (hide && (c[3] || []).some(h => h[1] === 'm') ? 2 : 1)); tries++; }
    while (prev && m[0] === prev.k && can.length > 1 && tries < 4);
    const mv = move(f, foe, m[0], m[2], m[3], m[4], m[5]);
    if (mv.hits.length) foe.rage = 0;
    return mv;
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
    y.lastBlock = y.block;
    y.energy = FIGHT.energy - (y.overheat ? 1 : 0); y.overheat = false;
    y.block = 0; y.dodge = 0; y.drones = 0; y.weak = 0; y.fired = false; f.seen = false;
    for (const foe of f.foes) { foe.jammed = false; foe.taken = 0; foe.block = 0; foe.given = 0; foe.guardTo = 0; }
    for (const foe of f.foes) { foe.intent = foe.next; foe.next = pickMove(f, foe, foe.intent); }
    // what goes up as the move is shown: its own shields, a tender's shields on a friend (the biggest one)
    for (const foe of f.foes) {
      const it = foe.intent;
      if (it.block) foe.block += it.block;
      if (it.guard) {
        const to = others(f, foe).sort((a, b) => (b.main - a.main) || (b.hull - a.hull))[0];
        if (to) { const g = Math.round(it.guard * f.mul); to.block += g; foe.given = g; foe.guardTo = to.id; }
      }
    }
    drawCards(f, FIGHT.hand);
  }
  function log(f, s) { f.log.push(s); if (f.log.length > 40) f.log.shift(); }
  const foeById = (f, id) => f.foes.find(x => x.id === id);
  function dropGuard(f, foe) {   // the shields a tender gave go down with it
    if (!foe.given) return;
    const to = foeById(f, foe.guardTo);
    if (to) to.block = Math.max(0, to.block - foe.given);
    foe.given = 0;
  }
  function hitFoe(f, foe, dmg, through) {
    const b = through ? 0 : Math.min(foe.block, dmg);
    foe.block -= b; const h = Math.min(foe.hull, dmg - b);
    foe.hull -= h; foe.taken += h;
    if (foe.hull <= 0) kill(f, foe);
    return { blocked: b, hull: h };
  }
  function kill(f, foe) {
    dropGuard(f, foe);
    f.foes = f.foes.filter(x => x !== foe); f.gone.push(foe); f.killed++;
    log(f, `${foe.name} breaks apart.`);
    for (const x of f.foes) if (x.main || foe.main) x.rage = 1;   // a friend died: the next real hit is harder
    for (const x of f.foes) x.next = pickMove(f, x, x.intent);
    checkEnd(f);
  }
  function checkEnd(f) {
    if (f.result) return;
    if (f.you.hull <= 0) { f.result = 'lost'; log(f, 'The hull gives. We are crippled.'); return; }
    if (!f.foes.length) f.result = f.killed ? 'won' : 'fled';
  }
  const missilesNow = f => f.foes.some(x => x.intent && x.intent.hits.some(h => h.m));
  function gunDmg(f, C) { return Math.round(((C.dmg || C.all) + f.you.weak) * (f.you.dodge ? 0.5 : 1)); }
  // Can card i be played now (on target t, a foe id, when it aims)?
  function cardState(f, i, t) {
    const k = f.hand[i], C = CARDS[k];
    if (!C) return { ok: false, reason: 'No card.' };
    if (f.result) return { ok: false, reason: 'The fight is over.' };
    if (f.you.energy < C.cost) return { ok: false, reason: 'Not enough energy.' };
    if (C.heal && f.you.hull >= f.you.hullMax) return { ok: false, reason: 'The hull is whole.' };
    if (k === 'burn' && f.you.fired) return { ok: false, reason: 'Not after firing: the guns are locked on.' };
    if (k === 'burn' && f.you.dodge) return { ok: false, reason: 'Already burning.' };
    if (k === 'scan' && f.seen) return { ok: false, reason: 'Already scanned.' };
    if (k === 'jam' && t != null && foeById(f, t) && foeById(f, t).jammed) return { ok: false, reason: 'Already jammed.' };
    return { ok: true, aim: needsAim(f, k) };
  }
  // does this card need a target right now (drones only when no missiles are coming)
  function needsAim(f, k) { const C = CARDS[k]; return C.aim === true || (C.aim === 'free' && !missilesNow(f)); }
  function play(f, i, t) {
    const st = cardState(f, i, t);
    if (!st.ok) return st;
    const k = f.hand[i], C = CARDS[k], y = f.you;
    let foe = null;
    if (st.aim) {
      foe = t != null ? foeById(f, t) : (f.foes.length === 1 ? f.foes[0] : null);
      if (!foe) return { ok: false, reason: 'Pick a target.', aim: true };
    }
    y.energy -= C.cost; f.hand.splice(i, 1); f.discard.push(k);
    if (C.dmg) {
      const d = gunDmg(f, C), name = foe.name, r = hitFoe(f, foe, d); y.heat += C.heat; y.fired = true;
      log(f, `${C.name} → ${name}: ${r.hull}` + (r.blocked ? ` (${r.blocked} on shields)` : '') + '.');
    }
    if (C.all) {
      const d = gunDmg(f, C); let tot = 0; y.heat += C.heat; y.fired = true;
      for (const x of f.foes.slice()) tot += hitFoe(f, x, d).hull;
      log(f, `${C.name}: ${tot} damage in all.`);
    }
    if (C.block) { y.block += C.block; log(f, `${C.name}: block ${y.block}.`); }
    if (k === 'burn') { y.dodge = 1; log(f, 'Hard burn: their biggest hit will miss. Our guns do half now.'); }
    if (k === 'drones') {
      if (!foe) { y.drones += FIGHT.drones; log(f, 'Drones out: they will meet the missiles.'); }
      else { const name = foe.name, r = hitFoe(f, foe, FIGHT.droneDmg, true); log(f, `Drones → ${name}: ${r.hull} through shields.`); }
    }
    if (k === 'jam') {
      foe.jammed = true; foe.block = 0; dropGuard(f, foe);
      log(f, `Jammed: ${foe.name} stutters.`);
    }
    if (k === 'scan') { f.seen = true; y.weak = FIGHT.weak; drawCards(f, 1); log(f, `Scan: their next moves are on the screen; weak spots, guns +${FIGHT.weak}.`); }
    if (C.heal) { const h = Math.min(C.heal, y.hullMax - y.hull); y.hull += h; log(f, `Patch: +${h} hull.`); }
    checkEnd(f);
    return { ok: true };
  }
  // Spool the jump drive: 2 energy, the turn ends; you are gone at the start of the next one (if the ship holds).
  function spool(f) {
    if (f.result) return { ok: false, reason: 'The fight is over.' };
    if (f.you.energy < 2) return { ok: false, reason: 'Needs 2 energy.' };
    f.you.energy -= 2; f.you.spool = true; log(f, 'Jump drive spooling: we are out after their move.');
    return endTurn(f);
  }
  // What their moves this turn will do to us, as things stand (the screen shows it before you end the turn).
  function incoming(f) {
    const y = f.you, out = { hull: 0, blocked: 0, dodged: 0, shot: 0, hits: [] };
    for (const foe of f.foes) foe.intent.hits.forEach((h, n) => out.hits.push({ foe: foe.id, n, dmg: foe.jammed ? Math.round(h.dmg / 2) : h.dmg, m: h.m, fate: 'hull', left: 0 }));
    const hits = out.hits;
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
    return out;
  }
  const broken = (foe, it) => foe.jammed || (it.k === 'charge' && foe.taken >= FIGHT.breakAt);
  function endTurn(f) {
    if (f.result) return { ok: false, reason: 'The fight is over.' };
    const y = f.you, inc = incoming(f);
    for (const foe of f.foes) {
      const it = foe.intent, mine = inc.hits.filter(h => h.foe === foe.id);
      if (mine.length) {
        const d = mine.reduce((a, h) => a + h.left, 0), why = [];
        if (mine.some(h => h.fate === 'dodged')) why.push('dodged');
        if (mine.some(h => h.fate === 'shot')) why.push('shot down');
        if (mine.some(h => h.fate === 'hull' && h.left < h.dmg)) why.push('on shields');
        log(f, `${foe.name}, ${it.name.toLowerCase()}: ${d} to the hull` + (why.length ? ` (${why.join(', ')}).` : '.'));
      }
    }
    y.hull = Math.max(0, y.hull - inc.hull);
    for (const foe of f.foes.slice()) {
      const it = foe.intent;
      if (it.k === 'charge') {
        if (broken(foe, it)) { log(f, `${foe.name}: the charge is broken.`); foe.next = pickMove(f, foe, null); }
        else log(f, `${foe.name} finishes charging: a heavy shot is coming.`);
      }
      if (it.k === 'flee') {
        if (foe.jammed) log(f, `${foe.name}: the drive is jammed, it cannot break off.`);
        else { dropGuard(f, foe); f.foes = f.foes.filter(x => x !== foe); f.gone.push(foe); f.fled++; log(f, `${foe.name} breaks off and is gone.`); }
      }
      if (it.k === 'close') { foe.close = true; }
      if (it.k === 'ram') { foe.close = false; if (!inc.hits.some(h => h.foe === foe.id && h.fate === 'dodged')) { const r = hitFoe(f, foe, 4, true); log(f, `The ram costs ${foe.name} ${r.hull} too.`); } }
      if (it.fix && foe.hull > 0) {
        if (foe.jammed) log(f, `${foe.name}: the repair fails.`);
        else { const to = others(f, foe).sort((a, b) => (b.hullMax - b.hull) - (a.hullMax - a.hull))[0];
          if (to) { const h = Math.min(Math.round(it.fix * f.mul), to.hullMax - to.hull); to.hull += h; log(f, `${foe.name} repairs ${to.name}: +${h}.`); } }
      }
      if (it.launch && foe.hull > 0) {
        if (foe.jammed) log(f, `${foe.name}: the launch fails.`);
        else if (f.foes.length < FIGHT.maxFoes) { const n = addFoe(f, 'fighter'); log(f, `${foe.name} launches ${n.name}.`); }
      }
    }
    checkEnd(f);
    if (!f.result && !f.foes.length) checkEnd(f);
    // heat: too much shooting overheats the guns
    if (y.heat >= FIGHT.heatMax) { y.overheat = true; y.heat = 0; log(f, 'The guns overheat: −1 energy next turn.'); }
    else y.heat = Math.max(0, y.heat - 1);
    f.discard.push(...f.hand); f.hand = [];
    if (!f.result) startTurn(f);
    return { ok: true };
  }
  // How a move reads on the screen: its hits and what answers it.
  function moveText(f, foe, it) {
    if (!it) return null;
    const shots = it.hits.filter(h => !h.m), mis = it.hits.filter(h => h.m);
    const hint = [];
    if (it.k === 'charge') hint.push(`Next: heavy shot. Deal ${FIGHT.breakAt} to it or jam it.`);
    if (it.k === 'arm') hint.push('Next: a heavy bomb (a missile).');
    if (it.k === 'flee') hint.push('Finish it or jam it.');
    if (it.k === 'close') hint.push('Next: likely a ram.');
    if (it.guard) { const to = foeById(f, foe.guardTo); hint.push(`Shields on ${to ? to.name : 'a friend'}: kill or jam it to drop them.`); }
    if (it.fix) hint.push('Repairs the most hurt friend at the end of the turn. Jam stops it.');
    if (it.launch) hint.push('A new fighter at the end of the turn. Jam stops it.');
    if (it.block) hint.push('Its shields are up: jam or hold fire.');
    if (mis.length) hint.push('Missiles: drones.');
    if (shots.length) hint.push('Shots: shields.');
    if (it.hits.length === 1 && it.hits[0].dmg >= 12) hint.push('One big hit: a hard burn.');
    const icon = { charge: 'charge', flee: 'flee', close: 'close', ram: 'ram', heavy: 'heavy', brace: 'shield', guard: 'shield', fix: 'fix', launch: 'launch', arm: 'charge', bomb: 'heavy' }[it.k]
      || (mis.length && !shots.length ? 'missile' : 'gun');
    return { k: it.k, icon, title: it.name, hits: it.hits.map(h => ({ dmg: h.dmg, m: h.m })), block: it.block || 0, hint: hint.join(' ') };
  }
  function view(f) {
    const inc = incoming(f);
    return {
      turn: f.turn, result: f.result, diff: f.diff, group: f.groupName, killed: f.killed, fled: f.fled,
      you: Object.assign({}, f.you, { heatMax: FIGHT.heatMax }),
      foes: f.foes.map(foe => ({ id: foe.id, name: foe.name, desc: foe.desc, hull: foe.hull, hullMax: foe.hullMax, block: foe.block, jammed: foe.jammed, rage: !!foe.rage,
        move: moveText(f, foe, foe.intent), next: f.seen ? moveText(f, foe, foe.next) : null,
        hits: inc.hits.filter(h => h.foe === foe.id),
        broken: (foe.intent.k === 'charge' || foe.intent.k === 'flee' || foe.intent.fix || foe.intent.launch) && broken(foe, foe.intent),
        breakAt: foe.intent.k === 'charge' ? { need: FIGHT.breakAt, done: foe.taken } : null })),
      incoming: inc,
      hand: f.hand.map((k, i) => Object.assign({ k, i }, CARDS[k], cardState(f, i), (CARDS[k].dmg || CARDS[k].all) ? { now: gunDmg(f, CARDS[k]) } : {})),
      draw: f.draw.length, discard: f.discard.length, canSpool: !f.result && f.you.energy >= 2,
      log: f.log.slice(-7),
    };
  }
  const api = { FIGHT, CARDS, DECK, FOES, GROUPS, newFight, play, endTurn, spool, incoming, view, moveText, cardState, needsAim, gunDmg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FX = api;
})(typeof window !== 'undefined' ? window : globalThis);
