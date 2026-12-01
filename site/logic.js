/* SpaceDream - core game logic (no UI, no AI). Pure functions over a plain state object. */
(function (root) {
  'use strict';

  const VERSION = 2;          // save format version
  const BUILD = '0.3.2.4';      // game build, shown in-game and in the file name
  const SALT = 'sd-v1-orbital';

  const ORES = {
    ice:     { name: 'Ice',     base: 6,  color: '#cfe8f5' },
    ferrite: { name: 'Ferrite', base: 10, color: '#c98a4b' },
    cobalt:  { name: 'Cobalt',  base: 22, color: '#5f7fd9' },
    crystal: { name: 'Crystal', base: 45, color: '#b07de0' },
  };
  const ORE_KEYS = Object.keys(ORES);

  const CFG = {
    mapW: 340, mapH: 220,
    station: { x: 48, y: 182 },
    fuelMax: 100, o2Max: 100, hullMax: 100, cargoMax: 30,
    speed: 14,               // map units per game second
    fuelPerUnit: 0.06,       // fuel per map unit flown
    o2PerSec: 0.22,          // oxygen drain while undocked
    drillTime: 3,            // seconds per drill cycle
    drillFuel: 1,
    drillYield: 2,
    maxTickDt: 1,            // game time never jumps more than 1s per tick
    marketDecay: 0.93,       // price multiplier per unit of saturation
    marketRecoverPerSec: 1 / 40,
    fuelPrice: 2,            // credits per fuel unit
    repairPrice: 3,          // credits per hull point
    jumpFuel: 25,
    jumpTime: 8,
    hazardChance: 0.25,
    towFee: 120,
  };

  // ---------- deterministic randomness ----------
  function hash32() {
    let h = 0x811c9dc5 ^ arguments.length;
    for (let i = 0; i < arguments.length; i++) {
      const s = String(arguments[i]);
      for (let j = 0; j < s.length; j++) {
        h = Math.imul(h ^ s.charCodeAt(j), 0x01000193);
      }
      h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    }
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
    return h >>> 0;
  }
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // Per-action roll: depends only on saved state, so reloading cannot re-roll an outcome.
  function roll(state) {
    const v = mulberry32(hash32(state.seed, 'roll', state.rng))();
    state.rng += 1;
    return v;
  }

  // ---------- world generation ----------
  const PREFIX = ['Kessa', 'Varn', 'Orth', 'Lyra', 'Doma', 'Tyche', 'Nerio', 'Halb', 'Quill', 'Sorn'];
  function sectorName(seed, id) {
    const r = mulberry32(hash32(seed, 'name', id));
    return PREFIX[Math.floor(r() * PREFIX.length)] + '-' + (100 + Math.floor(r() * 900));
  }

  function genSector(seed, id) {
    const r = mulberry32(hash32(seed, 'sector', id));
    const depth = Math.max(0, id);
    const n = 6 + Math.floor(r() * 4);
    const asteroids = [];
    const maxD = Math.hypot(CFG.mapW, CFG.mapH);
    let guard = 0;
    while (asteroids.length < n && guard++ < 400) {
      const x = 95 + r() * (CFG.mapW - 115);
      const y = 18 + r() * (CFG.mapH - 36);
      if (asteroids.some(a => Math.hypot(a.x - x, a.y - y) < 34)) continue;
      const d = Math.hypot(x - CFG.station.x, y - CFG.station.y) / maxD;
      const score = r() * 0.7 + d * 0.45 + depth * 0.07;
      const ore = score < 0.42 ? 'ice' : score < 0.72 ? 'ferrite' : score < 0.95 ? 'cobalt' : 'crystal';
      const amount = Math.round(6 + r() * 10 + depth * 2);
      const hazard = d > 0.55 && r() < 0.3 + depth * 0.08;
      asteroids.push({ id: asteroids.length, x: Math.round(x), y: Math.round(y), ore, amount, hazard,
        r: Math.min(18, 8 + amount * 0.4) });
    }
    return { id, name: sectorName(seed, id), depth, station: { x: CFG.station.x, y: CFG.station.y }, asteroids };
  }

  // ---------- state ----------
  function newGame(seed) {
    seed = (seed == null ? Math.floor(Math.random() * 1e9) : seed) >>> 0;
    return {
      v: VERSION, seed, rng: 0, time: 0,
      credits: 100,
      ship: { fuel: CFG.fuelMax, o2: CFG.o2Max, hull: CFG.hullMax, cargoMax: CFG.cargoMax },
      cargo: {},
      sector: 0,
      loc: { kind: 'station' },          // station | asteroid | space
      pos: { x: CFG.station.x, y: CFG.station.y },
      act: null,                          // travel | drill | jump
      mined: {},                          // "sector:astId" -> units taken
      markets: {},                        // sector -> { ore: saturation }
      stats: { mined: 0, trips: 0, earned: 0, tows: 0 },
      warn: { o2: false, fuel: false },
      locker: {},                          // personal items aboard (bought at stations): { itemId: qty }
      companion: newCompanionState(),
    };
  }

  // ---------- companion container (lives in the save; the companion module fills character/memory) ----------
  const REL_KEYS = ['trust', 'affinity', 'intimacy'];
  const REL = { step: 2, dayCap: 6, gameDay: 600 };   // max +6 per stat per 10 minutes of active play
  const STAGE_START = { acquaintances: [30, 25, 5], friends: [55, 50, 20], close: [72, 70, 45], devoted: [88, 85, 75] };
  function newCompanionState() {
    return {
      character: null, memory: null,
      settings: { provider: 'stub', model: '', koboldUrl: 'http://localhost:5001', lang: 'English', adult: false, dailyLimit: 0.5, react: true },
      rel: { trust: 30, affinity: 25, intimacy: 5, day: 0, gained: { trust: 0, affinity: 0, intimacy: 0 } },
      mood: 'calm', events: [], seq: 0, seen: 0, lastReact: -1e9,
      cond: { energy: 80, stress: 15 },   // computed by the game from events; nobody can talk it away
      owned: [],                           // keepsakes she was given: [{ item, t }]
      gifts: [],                           // gift log for diminishing returns: [{ item, t }]
    };
  }
  function setStartStage(state, stage) {
    const v = STAGE_START[stage] || STAGE_START.acquaintances;
    const r = state.companion.rel;
    r.trust = v[0]; r.affinity = v[1]; r.intimacy = v[2];
    r.gained = { trust: 0, affinity: 0, intimacy: 0 };
  }
  function relStage(rel) {
    const avg = (rel.trust + rel.affinity + rel.intimacy) / 3;
    return avg >= 75 ? 'devoted' : avg >= 55 ? 'close' : avg >= 35 ? 'friends' : avg >= 15 ? 'acquaintances' : 'strangers';
  }
  function relView(state) {
    const r = state.companion.rel;
    return { trust: Math.round(r.trust), affinity: Math.round(r.affinity), intimacy: Math.round(r.intimacy), stage: relStage(r), mood: state.companion.mood };
  }

  // Contract: the only thing the companion can change. Everything is clamped; other keys are ignored.
  function applyCompanionMeta(state, meta) {
    const c = state.companion, r = c.rel;
    const day = Math.floor(state.time / REL.gameDay);
    if (r.day !== day) { r.day = day; r.gained = { trust: 0, affinity: 0, intimacy: 0 }; }
    const applied = {};
    const rel = meta && meta.rel && typeof meta.rel === 'object' ? meta.rel : {};
    for (const k of REL_KEYS) {
      let d = Math.round(Number(rel[k]) || 0);
      d = Math.max(-REL.step, Math.min(REL.step, d));
      if (d > 0) d = Math.min(d, Math.max(0, REL.dayCap - r.gained[k]));
      if (d > 0) r.gained[k] += d;
      const before = r[k];
      r[k] = Math.max(0, Math.min(100, r[k] + d));
      if (r[k] !== before) applied[k] = r[k] - before;
    }
    const MOODS = ['calm', 'happy', 'playful', 'focused', 'excited', 'tender', 'worried', 'annoyed', 'sad', 'tired'];
    if (meta && MOODS.includes(meta.mood)) c.mood = meta.mood;
    const HINTS = ['return_to_station', 'refuel', 'repair', 'sell_cargo', 'avoid_hazard', 'explore', 'rest'];
    const hint = meta && HINTS.includes(meta.hint) ? meta.hint : null;
    return { applied, mood: c.mood, hint };
  }

  // ---------- meaning layer: things that exist, her condition, her real help ----------
  const ITEMS = {
    snacks:  { name: 'Station snacks',        price: 10,  kind: 'consumable', desc: 'Small energy boost.',              fx: { energy: 8,  stress: -3 } },
    coffee:  { name: 'Real coffee beans',     price: 25,  kind: 'consumable', desc: 'Good coffee. Energy up.',          fx: { energy: 22, stress: -6 } },
    scifi:   { name: 'Sci-fi novel datachip', price: 40,  kind: 'keepsake',   desc: 'Something to read in downtime.',   fx: { stress: -15, affinity: 2 } },
    modkit:  { name: 'Drone mod kit',         price: 90,  kind: 'keepsake',   desc: 'Toys for her drones.',             fx: { stress: -10, trust: 2 } },
    vinyl:   { name: 'Vintage vinyl record',  price: 120, kind: 'keepsake',   desc: 'Rare record. She would love it.',  fx: { stress: -25, affinity: 3, intimacy: 1 } },
  };
  const REST = { price: 30, time: 15 };
  const GIFT_WINDOW = 1800;   // game seconds; repeated gifts of the same kind inside it count for less

  function cond(state) { const c = state.companion; if (!c.cond) c.cond = { energy: 80, stress: 15 }; return c.cond; }
  function clamp01(v) { return Math.max(0, Math.min(100, v)); }
  function stressAdd(state, d) { const k = cond(state); k.stress = clamp01(k.stress + d); }
  function energyAdd(state, d) { const k = cond(state); k.energy = clamp01(k.energy + d); }

  // How much her help counts right now: trust and energy help, stress hurts.
  function crewHelp(state) {
    const r = state.companion.rel, k = cond(state);
    const h = (r.trust / 100) * 0.7 + (k.energy / 100) * 0.3 - k.stress / 200;
    return Math.max(0, Math.min(1, h));
  }
  function crewEffects(state) {
    const h = crewHelp(state);
    return { help: Math.round(h * 100), hazardCut: Math.round(h * 60), bonusChance: h >= 0.6 ? 25 : 0 };
  }

  function buyItem(state, id) {
    const it = ITEMS[id];
    if (!it) return fail('Unknown item.');
    if (!docked(state)) return fail('Dock at a station to shop.');
    if (state.credits < it.price) return fail(`Not enough credits (${it.price} needed).`);
    if (!state.locker) state.locker = {};
    state.credits -= it.price;
    state.locker[id] = (state.locker[id] || 0) + 1;
    return { ok: true, events: [{ type: 'bought', item: id }] };
  }

  function giveItem(state, id) {
    const it = ITEMS[id];
    if (!it) return fail('Unknown item.');
    if (!state.locker || !state.locker[id]) return fail(`You do not have ${it.name.toLowerCase()} aboard.`);
    const c = state.companion;
    if (!c.gifts) c.gifts = [];
    const same = c.gifts.filter(g => g.item === id && state.time - g.t < GIFT_WINDOW).length;
    const mult = Math.pow(0.5, same);
    state.locker[id]--;
    if (!state.locker[id]) delete state.locker[id];
    if (it.fx.energy) energyAdd(state, it.fx.energy * mult);
    if (it.fx.stress) stressAdd(state, it.fx.stress * mult);
    for (const k of REL_KEYS) if (it.fx[k]) c.rel[k] = clamp01(c.rel[k] + Math.round(it.fx[k] * mult));
    c.gifts.push({ item: id, t: state.time });
    if (c.gifts.length > 40) c.gifts.splice(0, c.gifts.length - 40);
    if (it.kind === 'keepsake') { if (!c.owned) c.owned = []; c.owned.push({ item: id, t: Math.floor(state.time) }); }
    return { ok: true, events: [{ type: 'gift', item: id, repeat: same }] };
  }

  function startRest(state) {
    if (!docked(state)) return fail('You can only rest docked at a station.');
    if (state.credits < REST.price) return fail(`Quarters cost ${REST.price} credits.`);
    state.credits -= REST.price;
    state.act = { type: 'rest', elapsed: 0, duration: REST.time };
    return { ok: true, events: [{ type: 'restStart' }] };
  }

  // Contract: snapshot the companion is allowed to see.
  function getState(state) {
    const sec = sectorOf(state), a = state.act;
    let location = state.loc.kind === 'station' ? 'docked at the station' : state.loc.kind === 'asteroid' ? 'clamped to an asteroid' : 'drifting in open space';
    let target = '', danger = '';
    if (a && a.type === 'travel') { location = 'in flight'; target = a.target.kind === 'station' ? 'heading to the station' : 'heading to an asteroid'; }
    if (a && a.type === 'drill') location = 'drilling an asteroid';
    if (a && a.type === 'jump') location = 'charging the FTL jump';
    if (state.loc.kind === 'asteroid') {
      const ast = sec.asteroids[state.loc.id];
      target = `${ORES[ast.ore].name}, ${asteroidLeft(state, sec, ast)} units left`;
      if (ast.hazard) danger = 'this asteroid is cracked; drilling can damage the hull';
    }
    const cargo = {};
    for (const k of ORE_KEYS) if (state.cargo[k]) cargo[ORES[k].name] = state.cargo[k];
    return {
      location, target, sector: sec.name, depth: sec.depth, danger,
      fuelPct: Math.round(state.ship.fuel / CFG.fuelMax * 100), o2Pct: Math.round(state.ship.o2 / CFG.o2Max * 100),
      hullPct: Math.round(state.ship.hull / CFG.hullMax * 100), cargo, cargoUsed: cargoUsed(state), cargoMax: state.ship.cargoMax,
      credits: Math.floor(state.credits), gameTime: Math.floor(state.time),
      energy: Math.round(cond(state).energy), stress: Math.round(cond(state).stress),
      locker: Object.entries(state.locker || {}).map(([k, n]) => `${n} x ${ITEMS[k].name}`),
      herThings: (state.companion.owned || []).map(o => ITEMS[o.item].name),
      help: crewEffects(state),
    };
  }

  // Contract: events with importance 0-3 and a plain-language line.
  function eventInfo(e) {
    switch (e.type) {
      case 'depart': return [1, e.target === 'station' ? 'We set course back to the station.' : 'We left for an asteroid.'];
      case 'stopped': return [1, 'The captain cut the engines mid-flight; we are drifting.'];
      case 'arrive':
        if (e.target === 'station') return [1, 'We docked at the station.'];
        if (e.hazard) return [2, `We reached a cracked, hazardous ${ORES[e.ore].name} asteroid.`];
        return [e.ore === 'crystal' ? 2 : 1, `We reached a ${ORES[e.ore].name} asteroid.`];
      case 'mined': return e.full ? [2, 'The cargo hold is full.'] : [0, `Drilled ${e.units} ${ORES[e.ore].name}.`];
      case 'hazard': return [3, `A fracture burst hit the ship: hull -${e.dmg}` + (e.lostUnit ? ', some ore lost.' : '.')];
      case 'sold': return [e.earned >= 200 ? 2 : 1, `Sold ${e.units} units of ore for ${e.earned} credits.`];
      case 'refuel': return [0, 'Refuelled at the station.'];
      case 'repair': return [1, 'Repaired the hull at the station.'];
      case 'jumpCharge': return [1, 'The captain started an FTL jump.'];
      case 'jumped': return [2, `FTL jump complete: we arrived in sector ${e.name}.`];
      case 'towed': return [3, `We ran into trouble (${e.reason}) and were towed back; lost ${e.lost} units of cargo and paid ${e.fee} credits.`];
      case 'gift': {
        const it = ITEMS[e.item], big = it.kind === 'keepsake' && !e.repeat;
        return [big ? 3 : 2, `The captain gave you a gift: ${it.name}` + (e.repeat ? ' (you already got this recently; react briefly).' : big ? ' (a keepsake, something personal and meaningful; this matters to you).' : ' (a small everyday thing; a short reaction is enough).')];
      }
      case 'bought': return [0, `Bought ${ITEMS[e.item].name}.`];
      case 'assistAvoid': return [2, 'Your drone spotted a fracture in time; the drill stopped before it burst. No damage.'];
      case 'assistBonus': return [1, 'Your drone recovered an extra unit of ore.'];
      case 'restStart': return [1, 'You both went to the station quarters to rest.'];
      case 'rested': return [1, 'You rested at the station and feel better.'];
      case 'lowO2': return [2, 'Oxygen dropped below 30%.'];
      case 'lowFuel': return [2, 'Fuel dropped below 20%.'];
      default: return [0, e.type];
    }
  }
  function recordEvents(state, events) {
    const c = state.companion;
    for (const e of events) {
      const [importance, text] = eventInfo(e);
      if (importance <= 0) continue;
      c.events.push({ seq: ++c.seq, type: e.type, importance, text, time: Math.floor(state.time) });
    }
    if (c.events.length > 20) c.events.splice(0, c.events.length - 20);
  }
  function drainEvents(state) {
    const c = state.companion;
    const out = c.events.filter(e => e.seq > c.seen);
    c.seen = c.seq;
    return out;
  }
  function peekEvents(state, minImportance) {
    const c = state.companion;
    return c.events.filter(e => e.seq > c.seen && e.importance >= (minImportance || 1));
  }

  function dockRefill(state) {
    state.ship.o2 = CFG.o2Max;
    if (state.warn) state.warn.o2 = false;
  }
  function sectorOf(state) { return genSector(state.seed, state.sector); }
  function asteroidLeft(state, sec, a) { return Math.max(0, a.amount - (state.mined[sec.id + ':' + a.id] || 0)); }
  function cargoUsed(state) { return ORE_KEYS.reduce((s, k) => s + (state.cargo[k] || 0), 0); }
  function docked(state) { return state.loc.kind === 'station' && !state.act; }

  function market(state, sectorId) {
    const k = String(sectorId == null ? state.sector : sectorId);
    if (!state.markets[k]) state.markets[k] = {};
    return state.markets[k];
  }
  function price(state, ore, sectorId) {
    const sat = market(state, sectorId)[ore] || 0;
    return Math.max(1, Math.round(ORES[ore].base * Math.pow(CFG.marketDecay, sat)));
  }

  function targetPos(state, target) {
    if (target.kind === 'station') return { x: CFG.station.x, y: CFG.station.y };
    const a = sectorOf(state).asteroids[target.id];
    return a ? { x: a.x, y: a.y } : null;
  }
  function travelCost(state, target) {
    const p = targetPos(state, target);
    if (!p) return null;
    const dist = Math.hypot(p.x - state.pos.x, p.y - state.pos.y);
    return { dist, fuel: Math.ceil(dist * CFG.fuelPerUnit), time: dist / CFG.speed };
  }

  // ---------- actions: each returns { ok, reason?, events[] } ----------
  const fail = reason => ({ ok: false, reason, events: [] });

  function startTravel(state, target) {
    if (state.act) return fail('Busy: finish the current operation first.');
    if (target.kind === state.loc.kind && target.id === state.loc.id) return fail('Already here.');
    const c = travelCost(state, target);
    if (!c) return fail('Unknown target.');
    if (state.ship.fuel < c.fuel) return fail(`Not enough fuel (${c.fuel} needed).`);
    const p = targetPos(state, target);
    // Fuel burns gradually during the flight; the whole trip must still be covered before departure.
    state.act = { type: 'travel', from: { ...state.pos }, to: p, target: { kind: target.kind, id: target.id },
      elapsed: 0, duration: Math.max(1, c.time), fuelTotal: c.fuel, fuelSpent: 0 };
    state.loc = { kind: 'space' };
    return { ok: true, events: [{ type: 'depart', target: target.kind }] };
  }

  function stopTravel(state) {
    const a = state.act;
    if (!a || a.type !== 'travel') return fail('Not flying.');
    state.act = null;
    state.loc = { kind: 'space' };
    return { ok: true, events: [{ type: 'stopped', fuelSaved: Math.round(a.fuelTotal - a.fuelSpent) }] };
  }

  function startDrill(state) {
    if (state.act) return fail('Busy: finish the current operation first.');
    if (state.loc.kind !== 'asteroid') return fail('Fly to an asteroid first.');
    const sec = sectorOf(state);
    const a = sec.asteroids[state.loc.id];
    if (asteroidLeft(state, sec, a) <= 0) return fail('This asteroid is depleted.');
    if (cargoUsed(state) >= state.ship.cargoMax) return fail('Cargo hold is full.');
    if (state.ship.fuel < CFG.drillFuel) return fail('Not enough fuel to run the drill.');
    state.ship.fuel -= CFG.drillFuel;
    state.act = { type: 'drill', astId: a.id, elapsed: 0, duration: CFG.drillTime };
    return { ok: true, events: [] };
  }

  function startJump(state, dir) {
    if (!docked(state)) return fail('Jumps start from a station.');
    const to = state.sector + dir;
    if (to < 0) return fail('No charted sector in that direction.');
    if (state.ship.fuel < CFG.jumpFuel) return fail(`FTL needs ${CFG.jumpFuel} fuel.`);
    state.ship.fuel -= CFG.jumpFuel;
    state.act = { type: 'jump', to, elapsed: 0, duration: CFG.jumpTime };
    return { ok: true, events: [{ type: 'jumpCharge' }] };
  }

  function sellAll(state) {
    if (!docked(state)) return fail('Dock at a station to trade.');
    let earned = 0, units = 0;
    const m = market(state);
    for (const ore of ORE_KEYS) {
      let q = state.cargo[ore] || 0;
      while (q > 0) { earned += price(state, ore); m[ore] = (m[ore] || 0) + 1; q--; units++; }
      state.cargo[ore] = 0;
    }
    if (!units) return fail('Nothing to sell.');
    state.credits += earned;
    state.stats.earned += earned;
    if (state.companion && earned >= 200) stressAdd(state, -5);
    return { ok: true, events: [{ type: 'sold', units, earned }] };
  }

  function sellPreview(state) {
    const copy = JSON.parse(JSON.stringify(state));
    let earned = 0;
    const m = market(copy);
    for (const ore of ORE_KEYS) {
      for (let q = copy.cargo[ore] || 0; q > 0; q--) { earned += price(copy, ore); m[ore] = (m[ore] || 0) + 1; }
    }
    return earned;
  }

  function refuel(state) {
    if (!docked(state)) return fail('Dock at a station to refuel.');
    const need = Math.floor(CFG.fuelMax - state.ship.fuel);
    if (need <= 0) return fail('Tank is already full.');
    const units = Math.min(need, Math.floor(state.credits / CFG.fuelPrice));
    if (units <= 0) return fail('Not enough credits.');
    state.ship.fuel += units;
    state.credits -= units * CFG.fuelPrice;
    return { ok: true, events: [{ type: 'refuel', units }] };
  }

  function repair(state) {
    if (!docked(state)) return fail('Dock at a station to repair.');
    const need = Math.floor(CFG.hullMax - state.ship.hull);
    if (need <= 0) return fail('Hull is intact.');
    const pts = Math.min(need, Math.floor(state.credits / CFG.repairPrice));
    if (pts <= 0) return fail('Not enough credits.');
    state.ship.hull += pts;
    state.credits -= pts * CFG.repairPrice;
    return { ok: true, events: [{ type: 'repair', pts }] };
  }

  // Stranded = cannot get back to the station on own fuel.
  function stranded(state) {
    if (state.act || state.loc.kind === 'station') return false;
    const c = travelCost(state, { kind: 'station' });
    return state.ship.fuel < c.fuel;
  }

  function tow(state, reason) {
    const lost = cargoUsed(state);
    state.cargo = {};
    const fee = Math.min(state.credits, CFG.towFee);
    state.credits -= fee;
    state.act = null;
    state.loc = { kind: 'station' };
    state.pos = { x: CFG.station.x, y: CFG.station.y };
    state.ship.o2 = CFG.o2Max;
    if (state.warn) state.warn.o2 = false;
    state.ship.fuel = Math.max(state.ship.fuel, 10);
    state.ship.hull = Math.max(state.ship.hull, 10);
    state.stats.tows++;
    return { ok: true, events: [{ type: 'towed', reason, lost, fee }] };
  }
  function requestTow(state) {
    if (!stranded(state)) return fail('You can still make it back on your own fuel.');
    const r = tow(state, 'stranded');
    if (state.companion) { stressAdd(state, 25); energyAdd(state, -15); }
    return r;
  }

  // ---------- time ----------
  function tick(state, dt) {
    dt = Math.min(CFG.maxTickDt, Math.max(0, Number(dt) || 0));
    const events = [];
    // Space Rangers rule: the universe only moves while the player does something.
    if (!dt || !state.act) return events;
    state.time += dt;

    for (const k in state.markets) {
      const m = state.markets[k];
      for (const ore in m) m[ore] = Math.max(0, m[ore] - CFG.marketRecoverPerSec * dt);
    }

    const away = state.loc.kind !== 'station' || (state.act && state.act.type === 'travel');
    if (away) state.ship.o2 = Math.max(0, state.ship.o2 - CFG.o2PerSec * dt);
    else state.ship.o2 = CFG.o2Max;

    const act = state.act;
    if (act) {
      if (act.type === 'travel') energyAdd(state, -0.05 * dt);
      if (act.type === 'drill') energyAdd(state, -0.15 * dt);
      if (act.type === 'rest') { energyAdd(state, 3 * dt); stressAdd(state, -1.5 * dt); }
      act.elapsed = Math.min(act.duration, act.elapsed + dt);
      if (act.type === 'travel') {
        const t = act.elapsed / act.duration;
        state.pos = { x: act.from.x + (act.to.x - act.from.x) * t, y: act.from.y + (act.to.y - act.from.y) * t };
        const burn = act.fuelTotal * t - act.fuelSpent;
        act.fuelSpent += burn;
        state.ship.fuel = Math.max(0, state.ship.fuel - burn);
      }
      if (act.elapsed >= act.duration) {
        state.act = null;
        if (act.type === 'travel') {
          state.pos = { ...act.to };
          state.loc = { kind: act.target.kind, id: act.target.id };
          if (act.target.kind === 'station') dockRefill(state);
          state.stats.trips++;
          const ev = { type: 'arrive', target: act.target.kind };
          if (act.target.kind === 'asteroid') {
            const a = sectorOf(state).asteroids[act.target.id];
            ev.ore = a.ore; ev.hazard = a.hazard;
          }
          events.push(ev);
        } else if (act.type === 'drill') {
          events.push(...finishDrill(state, act.astId));
        } else if (act.type === 'rest') {
          events.push({ type: 'rested' });
        } else if (act.type === 'jump') {
          state.sector = act.to;
          state.loc = { kind: 'station' };
          state.pos = { x: CFG.station.x, y: CFG.station.y };
          dockRefill(state);
          events.push({ type: 'jumped', sector: state.sector, name: sectorOf(state).name });
        }
      }
    }

    if (!state.warn) state.warn = { o2: false, fuel: false };
    if (state.ship.o2 < 30 && !state.warn.o2) { state.warn.o2 = true; events.push({ type: 'lowO2' }); }
    if (state.ship.o2 > 60) state.warn.o2 = false;
    if (state.ship.fuel < 20 && !state.warn.fuel) { state.warn.fuel = true; events.push({ type: 'lowFuel' }); }
    if (state.ship.fuel > 40) state.warn.fuel = false;
    if (state.ship.o2 <= 0) events.push(...tow(state, 'oxygen').events);
    else if (state.ship.hull <= 0) events.push(...tow(state, 'hull').events);
    for (const e of events) {
      if (e.type === 'hazard') stressAdd(state, 12);
      if (e.type === 'lowO2' || e.type === 'lowFuel') stressAdd(state, 6);
      if (e.type === 'jumped') stressAdd(state, 4);
      if (e.type === 'towed') { stressAdd(state, 25); energyAdd(state, -15); }
    }
    return events;
  }

  function finishDrill(state, astId) {
    const sec = sectorOf(state);
    const a = sec.asteroids[astId];
    const key = sec.id + ':' + a.id;
    const free = state.ship.cargoMax - cargoUsed(state);
    let got = Math.min(CFG.drillYield, asteroidLeft(state, sec, a), free);
    const events = [];
    const help = state.companion ? crewHelp(state) : 0;
    const hazardRoll = a.hazard ? roll(state) : 1;
    if (a.hazard && hazardRoll >= CFG.hazardChance * (1 - 0.6 * help) && hazardRoll < CFG.hazardChance) {
      events.push({ type: 'assistAvoid' });
    }
    if (a.hazard && hazardRoll < CFG.hazardChance * (1 - 0.6 * help)) {
      const dmg = 6 + Math.floor(roll(state) * 10);
      state.ship.hull = Math.max(0, state.ship.hull - dmg);
      const lostUnit = got > 0 ? 1 : 0;
      got -= lostUnit;
      state.mined[key] = (state.mined[key] || 0) + lostUnit;
      events.push({ type: 'hazard', dmg, lostUnit });
    }
    if (help >= 0.6 && got > 0 && roll(state) < 0.25 && asteroidLeft(state, sec, a) - got > 0 && cargoUsed(state) + got < state.ship.cargoMax) {
      got += 1;
      events.push({ type: 'assistBonus' });
    }
    state.mined[key] = (state.mined[key] || 0) + got;
    state.cargo[a.ore] = (state.cargo[a.ore] || 0) + got;
    state.stats.mined += got;
    events.push({ type: 'mined', ore: a.ore, units: got, left: asteroidLeft(state, sec, a),
      full: cargoUsed(state) >= state.ship.cargoMax });
    return events;
  }

  // ---------- save / load ----------
  function serialize(state) {
    const data = JSON.stringify(state);
    return JSON.stringify({ v: VERSION, data, sum: hash32(SALT, data) });
  }
  function deserialize(str) {
    let wrap;
    try { wrap = JSON.parse(str); } catch (e) { throw new Error('corrupt'); }
    if (!wrap || typeof wrap.data !== 'string') throw new Error('corrupt');
    if (hash32(SALT, wrap.data) !== wrap.sum) throw new Error('tampered');
    const state = JSON.parse(wrap.data);
    return migrate(state);
  }
  function migrate(state) {
    if (state.v === 1) {               // 0.1.x saves: add the companion container
      state.companion = newCompanionState();
      state.warn = { o2: false, fuel: false };
      state.v = 2;
    }
    if (state.v !== VERSION) throw new Error('version');
    if (!state.locker) state.locker = {};
    if (state.loc && state.loc.kind === 'station' && !state.act) dockRefill(state);
    const c = state.companion;
    if (!c.cond) c.cond = { energy: 80, stress: 15 };
    if (!c.owned) c.owned = [];
    if (!c.gifts) c.gifts = [];
    return state;
  }

  const api = {
    VERSION, BUILD, ORES, ORE_KEYS, CFG,
    hash32, mulberry32, genSector, newGame, sectorOf, asteroidLeft, cargoUsed, docked,
    price, sellPreview, travelCost, stranded,
    startTravel, stopTravel, startDrill, startJump, sellAll, refuel, repair, requestTow, tick,
    serialize, deserialize,
    ITEMS, REST, buyItem, giveItem, startRest, crewHelp, crewEffects,
    getState, eventInfo, recordEvents, drainEvents, peekEvents, applyCompanionMeta, relView, relStage, setStartStage, REL,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SD = api;
})(typeof window !== 'undefined' ? window : globalThis);
