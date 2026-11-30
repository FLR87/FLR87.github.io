/* SpaceDream - core game logic (no UI, no AI). Pure functions over a plain state object. */
(function (root) {
  'use strict';

  const VERSION = 1;          // save format version
  const BUILD = '0.1.3';      // game build, shown in-game and in the file name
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
    };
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
    state.ship.o2 = Math.max(state.ship.o2, 25);
    state.ship.fuel = Math.max(state.ship.fuel, 10);
    state.ship.hull = Math.max(state.ship.hull, 10);
    state.stats.tows++;
    return { ok: true, events: [{ type: 'towed', reason, lost, fee }] };
  }
  function requestTow(state) {
    if (!stranded(state)) return fail('You can still make it back on your own fuel.');
    return tow(state, 'stranded');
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
          state.stats.trips++;
          const ev = { type: 'arrive', target: act.target.kind };
          if (act.target.kind === 'asteroid') {
            const a = sectorOf(state).asteroids[act.target.id];
            ev.ore = a.ore; ev.hazard = a.hazard;
          }
          events.push(ev);
        } else if (act.type === 'drill') {
          events.push(...finishDrill(state, act.astId));
        } else if (act.type === 'jump') {
          state.sector = act.to;
          state.loc = { kind: 'station' };
          state.pos = { x: CFG.station.x, y: CFG.station.y };
          events.push({ type: 'jumped', sector: state.sector, name: sectorOf(state).name });
        }
      }
    }

    if (state.ship.o2 <= 0) events.push(...tow(state, 'oxygen').events);
    else if (state.ship.hull <= 0) events.push(...tow(state, 'hull').events);
    return events;
  }

  function finishDrill(state, astId) {
    const sec = sectorOf(state);
    const a = sec.asteroids[astId];
    const key = sec.id + ':' + a.id;
    const free = state.ship.cargoMax - cargoUsed(state);
    let got = Math.min(CFG.drillYield, asteroidLeft(state, sec, a), free);
    const events = [];
    if (a.hazard && roll(state) < CFG.hazardChance) {
      const dmg = 6 + Math.floor(roll(state) * 10);
      state.ship.hull = Math.max(0, state.ship.hull - dmg);
      const lostUnit = got > 0 ? 1 : 0;
      got -= lostUnit;
      state.mined[key] = (state.mined[key] || 0) + lostUnit;
      events.push({ type: 'hazard', dmg, lostUnit });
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
    if (state.v !== VERSION) throw new Error('version');
    return state;
  }

  const api = {
    VERSION, BUILD, ORES, ORE_KEYS, CFG,
    hash32, mulberry32, genSector, newGame, sectorOf, asteroidLeft, cargoUsed, docked,
    price, sellPreview, travelCost, stranded,
    startTravel, stopTravel, startDrill, startJump, sellAll, refuel, repair, requestTow, tick,
    serialize, deserialize,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SD = api;
})(typeof window !== 'undefined' ? window : globalThis);
