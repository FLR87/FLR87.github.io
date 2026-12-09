/* SpaceDream - core game logic (no UI, no AI). Pure functions over a plain state object. */
(function (root) {
  'use strict';

  const VERSION = 3;          // save format version (3 = 0.6.0: everything material is an item)
  const BUILD = '0.19.4.362';      // game build, shown in-game and in the file name
  const SALT = 'sd-v1-orbital';

  const ORES = {
    ice:     { name: 'Ice',     base: 8,  color: '#cfe8f5' },   // 0.5.5: a little richer, home runs pay for their fuel
    ferrite: { name: 'Ferrite', base: 13, color: '#c98a4b' },
    cobalt:  { name: 'Cobalt',  base: 26, color: '#5f7fd9' },
    crystal: { name: 'Crystal', base: 50, color: '#b07de0' },
  };
  const ORE_KEYS = Object.keys(ORES);

  const CFG = {
    mapW: 1000, mapH: 1200,  // 0.11.0: the open sector (was 340×220); the station is placed by the seed
    station: { x: 200, y: 1000 },   // only a fallback; use stationPos(state)
    arrivedFresh: 1200,   // 0.15.3 fix: for 20 game minutes after a course or a jump ends, she is told they just arrived
    sense: 300, sensePerScanner: 60, homeSense: 420,   // 0.11.0: how far the fog lifts around the ship / the station
    fuelMax: 100, o2Max: 100, hullMax: 100, cargoMax: 30,
    speed: 24,               // map units per game second (0.11.0: was 14 on the small map)
    fuelPerUnit: 0.028,      // fuel per map unit flown (0.11.0: was 0.06 on the small map)
    o2PerSec: 0.22,          // oxygen drain while undocked
    drillTime: 3,            // seconds per drill cycle
    drillFuel: 1,
    drillYield: 2,
    maxTickDt: 1,            // game time never jumps more than 1s per tick
    marketDecay: 0.98,       // price multiplier per unit of saturation (0.5.5: was 0.93 — a full hold of ice sold at half price)
    marketRecoverPerSec: 1 / 20,
    fuelPrice: 1,            // credits per fuel unit (0.5.5: was 2 — home runs burned more than they earned)
    repairPrice: 3,          // credits per hull point
    jumpFuel: 25,
    jumpTime: 8,
    hazardChance: 0.25,
    towFee: 120,
    charityFuel: 20,         // broke at a station with an empty tank: free fuel up to this, once per game day
    regrow: 60,              // every minute of game time each mined rock gets 1 unit back (up to its start)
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

  // 0.11.0: the open sector — the station somewhere (from the seed), rocks in 3-5 fields: one close to the station
  // with common ore, the others farther, richer and riskier. Same seed, same sector.
  function genSector(seed, id) {
    const r = mulberry32(hash32(seed, 'sector2', id));
    const depth = Math.max(0, id), W = CFG.mapW, H = CFG.mapH;
    const station = { x: Math.round(160 + r() * (W - 320)), y: Math.round(H * 0.45 + r() * (H * 0.45 - 120)) };
    const maxD = Math.hypot(W, H);
    const inside = (x, y, m) => x > m && x < W - m && y > m && y < H - m;
    const fields = [];
    const nf = 3 + Math.floor(r() * 2) + (depth >= 2 ? 1 : 0);
    let guard = 0;
    while (fields.length < nf && guard++ < 500) {
      let x, y;
      if (!fields.length) { const ang = r() * Math.PI * 2, d = 170 + r() * 110; x = station.x + Math.cos(ang) * d; y = station.y + Math.sin(ang) * d; }
      else { x = 90 + r() * (W - 180); y = 90 + r() * (H - 180); }
      if (!inside(x, y, 80)) continue;
      if (fields.length && Math.hypot(x - station.x, y - station.y) < 300) continue;
      if (fields.some(f => Math.hypot(f.x - x, f.y - y) < 300)) continue;
      fields.push({ x: Math.round(x), y: Math.round(y), rad: 50 + r() * 70 });
    }
    const asteroids = [];
    fields.forEach((f, fi) => {
      const dc = Math.hypot(f.x - station.x, f.y - station.y) / maxD;
      const k = 3 + Math.floor(r() * 3);
      let g = 0, made = 0;
      while (made < k && g++ < 200) {
        const ang = r() * Math.PI * 2, d = Math.sqrt(r()) * f.rad;
        const x = f.x + Math.cos(ang) * d, y = f.y + Math.sin(ang) * d;
        if (!inside(x, y, 30) || asteroids.some(a => Math.hypot(a.x - x, a.y - y) < 48) || Math.hypot(x - station.x, y - station.y) < 90) continue;
        const score = r() * 0.5 + dc * 0.9 + depth * 0.07;
        const ore = score < 0.42 ? 'ice' : score < 0.72 ? 'ferrite' : score < 0.95 ? 'cobalt' : 'crystal';
        const amount = Math.round(6 + r() * 10 + depth * 2);
        const hazard = dc > 0.3 && r() < 0.3 + depth * 0.08;
        asteroids.push({ id: asteroids.length, x: Math.round(x), y: Math.round(y), ore, amount, hazard, field: fi, r: Math.min(26, 12 + amount * 0.6) });
        made++;
      }
    });
    // stability 0-3 and rich veins, from a separate stream (0.5.2)
    for (const a of asteroids) {
      const q = mulberry32(hash32(seed, 'rock', id, a.id));
      a.stability = a.hazard ? (q() < 0.3 + depth * 0.1 ? 3 : 2) : (q() < 0.3 ? 1 : 0);
      a.rich = q() < DRILL.richChance + DRILL.richPerDepth * depth;
    }
    const fl = fields.map(f => ({ x: f.x, y: f.y, rad: Math.round(f.rad) }));
    return { id, name: sectorName(seed, id), depth, station, asteroids, fields: fl, pois: genPois(seed, id, depth, station, fl), w: W, h: H };
  }
  // ---------- 0.11.4: points of interest — wrecks and debris fields (their own stream: rocks and stations stay where they were) ----------
  const WRECK_NAMES = ['Merrow', 'Kestrel Nine', 'Patience', 'Old Hundred', 'Sabra', 'Lantern', 'Ilse Marie', 'Cormorant', 'Second Chance', 'Tamsin', 'Ninefold', 'Halcyon', 'Brass Wren', 'Long Quiet'];
  const WRECK_CLASS = ['ore hauler', 'mining cutter', 'courier', 'private yacht', 'survey skiff'];
  const WRECK_CAUSE = ['a reactor scram that never restarted', 'a hull breach from a rock strike', 'a pirate boarding', 'running dry of fuel in the dark', 'a drive failure in the middle of a jump'];
  const WRECK_CREW = ['Anya Brandt', 'Tomas Ilves', 'Reza Okafor', 'Mina Castell', 'Joss Pereira', 'Hedda Lund', 'Caleb Mbeki', 'Ottilie Rhee', 'Ivo Sandoval', 'Nell Akintola'];
  function genPois(seed, id, depth, station, fields) {
    const r = mulberry32(hash32(seed, 'poi', id)), W = CFG.mapW, H = CFG.mapH, out = [];
    const pick = a => a[Math.floor(r() * a.length)];
    const free = (x, y, m, rad) => x > m && x < W - m && y > m && y < H - m && Math.hypot(x - station.x, y - station.y) > 260 + rad &&
      fields.every(f => Math.hypot(f.x - x, f.y - y) > f.rad + 70 + rad) && out.every(o => Math.hypot(o.x - x, o.y - y) > 180 + rad + (o.rad || 0));
    const nw = depth === 0 ? (r() < 0.7 ? 1 : 0) : 1 + (r() < 0.45 ? 1 : 0);
    const nd = depth === 0 ? (r() < 0.6 ? 1 : 0) : 1 + (depth >= 2 && r() < 0.4 ? 1 : 0);
    let g = 0;
    for (let i = 0; i < nw && g < 400; g++) {
      const x = Math.round(70 + r() * (W - 140)), y = Math.round(70 + r() * (H - 140));
      if (!free(x, y, 70, 0)) continue;
      out.push({ kind: 'wreck', id: 'w' + i, x, y, name: pick(WRECK_NAMES), cls: pick(WRECK_CLASS), cause: pick(WRECK_CAUSE), crew: pick(WRECK_CREW),
        reactor: r() < 0.65, chart: r() < 0.5 });
      i++;
    }
    g = 0;
    for (let i = 0; i < nd && g < 400; g++) {
      const rad = Math.round(80 + r() * 50), x = Math.round(rad + 40 + r() * (W - 2 * rad - 80)), y = Math.round(rad + 40 + r() * (H - 2 * rad - 80));
      if (!free(x, y, rad + 30, rad)) continue;
      out.push({ kind: 'debris', id: 'd' + i, x, y, rad });
      i++;
    }
    // 0.11.6: a nebula and an outpost — their own stream, so the wrecks and fields above stay where they were
    const r2 = mulberry32(hash32(seed, 'poi2', id)), pick2 = a => a[Math.floor(r2() * a.length)];
    if (r2() < (depth === 0 ? 0.35 : 0.7)) for (g = 0; g < 400; g++) {
      const rad = Math.round(130 + r2() * 60), x = Math.round(rad + 20 + r2() * (W - 2 * rad - 40)), y = Math.round(rad + 20 + r2() * (H - 2 * rad - 40));
      if (Math.hypot(x - station.x, y - station.y) < 260 + rad || out.some(o => Math.hypot(o.x - x, o.y - y) < (o.rad || 0) + rad + 60)) continue;
      out.push({ kind: 'nebula', id: 'n0', x, y, rad, name: pick2(NEB_NAMES) }); break;
    }
    if (r2() < (depth === 0 ? 0.3 : 0.6)) for (g = 0; g < 400; g++) {
      const x = Math.round(80 + r2() * (W - 160)), y = Math.round(80 + r2() * (H - 160));
      if (Math.hypot(x - station.x, y - station.y) < 400 || fields.some(f => Math.hypot(f.x - x, f.y - y) < f.rad + 80) || out.some(o => Math.hypot(o.x - x, o.y - y) < (o.rad || 0) + 150)) continue;
      out.push({ kind: 'outpost', id: 'o0', x, y, name: pick2(OUTPOST_NAMES), keeper: pick2(NPC.first) + ' ' + pick2(NPC.last), trait: pick2(OUTPOST_TRAITS) }); break;
    }
    // 0.12.5: a pirate lair in the deeper sectors — its own stream again, so nothing above moves
    const r3 = mulberry32(hash32(seed, 'poi3', id));
    if (r3() < LAIR.chance[Math.min(depth, LAIR.chance.length - 1)]) for (g = 0; g < 400; g++) {
      const x = Math.round(90 + r3() * (W - 180)), y = Math.round(90 + r3() * (H - 180));
      if (Math.hypot(x - station.x, y - station.y) < LAIR.fromStation || fields.some(f => Math.hypot(f.x - x, f.y - y) < f.rad + 80) || out.some(o => Math.hypot(o.x - x, o.y - y) < (o.rad || 0) + 160)) continue;
      out.push(Object.assign({ kind: 'lair', id: 'l0', x, y, name: LAIR_NAMES[Math.floor(r3() * LAIR_NAMES.length)], cls: 'pirate lair' }, bossGen(seed, id, 0))); break;
    }
    return out;
  }
  const NEB_NAMES = ['the Veil', 'Lantern Haze', 'the Drowned Light', 'Ashcloud', 'the Grey Garden', 'Mother of Fog', 'the Long Breath'];
  const OUTPOST_NAMES = ['Tollgate', 'Last Lamp', 'Halfway', 'Cinder Rest', 'Gull Rock', 'Quiet Hook', 'Saltpan'];
  const OUTPOST_TRAITS = ['gruff', 'cheerful', 'lonely', 'shrewd', 'quiet', 'talkative'];
  const OUTPOST_SAY = { gruff: 'State your business, captain.', cheerful: 'Company! Come in, come in.', lonely: 'Nobody has docked here in weeks. Stay a while?',
    shrewd: 'Everything out here has a price, captain. Fair ones, mostly.', quiet: 'A nod from the hatch, and the airlock opens.', talkative: 'A ship! Sit down, I will tell you everything I have heard.' };
  function stationPos(state) { const s = sectorOf(state).station; return { x: s.x, y: s.y }; }

  // ---------- 0.11.0: the fog — what you have seen of a sector stays seen (kept in the save) ----------
  const DOME_SENSE = 1.1;
  function senseRadius(state) { return (CFG.sense + CFG.sensePerScanner * softLv(up(state, 'scanner')) + modBonus(state, 'scanner')) * (state.pos && inNebula(state) ? NEB.senseMul : 1)
    * (1 + 0.002 * skillEff(state, 'survey')) * (hasPerk(state, 'survey', 'farsight') ? 1.15 : 1) * (hasRoom(state, 'dome') ? DOME_SENSE : 1); }   // 0.15.6: the dome's second use   // 0.12.0: Perception   // 0.11.6: nearly blind in a nebula
  function fogOf(state, sectorId) {
    if (!state.fog) state.fog = {};
    const k = sectorId == null ? state.sector : sectorId;
    if (!state.fog[k]) state.fog[k] = [];
    return state.fog[k];
  }
  function reveal(state, x, y, rad) {
    const F = fogOf(state);
    if (F.some(c => Math.hypot(c[0] - x, c[1] - y) + rad <= c[2] + 1)) return false;   // already inside a seen circle
    if (F.some(c => c[2] >= rad && Math.hypot(c[0] - x, c[1] - y) < rad * 0.4)) return false;   // nearly the same place
    F.push([Math.round(x), Math.round(y), Math.round(rad)]);
    if (F.length > 160) F.splice(1, F.length - 160);
    return true;
  }
  // the station's own charts always cover its neighbourhood; the rest is what the ship has seen
  function seen(state, x, y, pad) {
    const h = sectorOf(state).station;
    return Math.hypot(h.x - x, h.y - y) <= CFG.homeSense + (pad || 0) || fogOf(state).some(c => Math.hypot(c[0] - x, c[1] - y) <= c[2] + (pad || 0));
  }
  function rockSeen(state, a) { return seen(state, a.x, a.y, a.r * 0.5); }
  function revealHome(state) { const p = stationPos(state); reveal(state, p.x, p.y, CFG.homeSense); }
  // lift the fog around the ship; returns how many rocks came into view
  function chartAround(state, force) {
    const sec = sectorOf(state), rad = senseRadius(state), p = state.pos;
    const last = fogOf(state)[fogOf(state).length - 1];
    if (!force && last && Math.hypot(last[0] - p.x, last[1] - p.y) < rad * 0.4) return 0;
    const before = sec.asteroids.filter(a => rockSeen(state, a)).length;
    if (!reveal(state, p.x, p.y, rad)) return 0;
    return sec.asteroids.filter(a => rockSeen(state, a)).length - before;
  }
  function mapView(state) {
    const sec = sectorOf(state);
    return { w: CFG.mapW, h: CFG.mapH, fog: fogOf(state).slice(), station: sec.station, sense: senseRadius(state),
      rocks: sec.asteroids.filter(a => rockSeen(state, a)).map(a => a.id), hidden: sec.asteroids.filter(a => !rockSeen(state, a)).length };
  }

  // ---------- 0.11.4: points of interest at play — found, signatures, probing, salvage, debris ----------
  const POI = {
    sigPad: 260,                                     // a signature shows this far beyond the charted space
    probe: { time: 6, fuel: 1, dc: 11 },             // her drone identifies a signature: d20 + her drone level ×2 + help ×4 vs dc
    strip: [2, 3],                                   // game days after it was found: scavengers take the hold, then the bridge
    scout: { time: 8, cut: 0.35 },                   // her drones go in first: the risks drop by a third, the contents show
    sections: {
      hold:    { name: 'Cargo hold', time: 12, risk: 0.15, dmg: [3, 7] },
      bridge:  { name: 'Bridge',     time: 10, risk: 0.25, o2: 12 },
      reactor: { name: 'Reactor',    time: 16, risk: 0.45, dmg: [10, 20] },
    },
    debris: { hit: 0.4, perDepth: 0.05, perShield: 0.08, perEngine: 0.05, dmg: [5, 12], pass: 25, pick: { time: 10, fuel: 1, hit: 0.15, dmg: [3, 6], perDay: 3 } },
  };
  const SECTION_KEYS = Object.keys(POI.sections);
  // 0.11.6: a nebula — sensors nearly blind inside, pirates lose you in it, she steers through it by a roll, its gas holds
  // luminite (and deeper, fog pearls), and the view is worth watching together. An outpost — a keeper with a small need,
  // fuel and air at a price, the sector's charts, rumours of the next sector.
  const NEB = { senseMul: 0.35, dc: 11, dmg: [3, 8], noHelp: 0.35, near: 40,
    skim: { time: 20, fuel: 2, perDay: 2, find: 0.6, hit: 0.15, dmg: [2, 5] } };
  const OUTPOST = { fuelMul: 3, air: 15, airPerDepth: 5, charts: 60, rumour: 25, perDepth: 0.3, period: 2,
    needs: [
      { key: 'ice', name: 'ice for water', defs: ['ore.ice'], n: [3, 5], pay: 14 },
      { key: 'food', name: 'something to eat', tag: 'food', n: [1, 2], pay: 45 },
      { key: 'parts', name: 'spare parts', defs: ['mat.scrap', 'mat.servo', 'mat.electronics'], n: [2, 3], pay: 28 },
    ] };
  function poisOf(state) { return sectorOf(state).pois || []; }
  function poiById(state, id) { return poisOf(state).find(p => p.id === id) || null; }
  function poiMem(state, p) {
    if (!state.pois) state.pois = {};
    const k = state.sector + ':' + p.id;
    if (!state.pois[k]) state.pois[k] = {};
    return state.pois[k];
  }
  function poiKnown(state, p) { return !!(state.pois && state.pois[state.sector + ':' + p.id] && state.pois[state.sector + ':' + p.id].found != null); }
  function poiSignal(state, p) { return p.kind !== 'nebula' && !poiKnown(state, p) && seen(state, p.x, p.y, POI.sigPad); }
  // what the sensors (or the station's charts) now cover becomes known
  function spotPois(state, how) {
    const ev = [];
    for (const p of poisOf(state)) {
      if (poiKnown(state, p) || !seen(state, p.x, p.y, p.kind === 'debris' ? -p.rad * 0.4 : p.kind === 'nebula' ? p.rad : p.kind === 'outpost' ? 120 : 0)) continue;   // 0.11.6: a nebula glows, an outpost has a beacon
      poiMem(state, p).found = state.time;
      if (!how) practice(state, 'survey', 3);   // 0.12.0: spotting it yourself teaches
      ev.push(poiFoundEvent(p, how || 'sensors'));
    }
    return ev;
  }
  function poiFoundEvent(p, how) { return p.kind === 'wreck' ? { type: 'poiFound', kind: 'wreck', id: p.id, name: p.name, cls: p.cls, how } : p.kind === 'debris' ? { type: 'poiFound', kind: 'debris', id: p.id, how } : { type: 'poiFound', kind: p.kind, id: p.id, name: p.name, how }; }
  function inDebris(state, pos) { pos = pos || state.pos; return poisOf(state).find(p => p.kind === 'debris' && Math.hypot(p.x - pos.x, p.y - pos.y) <= p.rad) || null; }
  // a flight line through a debris field: the chance of a hit grows with the part of the field you cross
  function debrisHitChance(state, p, chord) {
    const base = POI.debris.hit + POI.debris.perDepth * sectorOf(state).depth - POI.debris.perShield * softLv(up(state, 'shields')) - POI.debris.perEngine * softLv(up(state, 'engine'));
    return Math.max(0.05, Math.min(0.8, base)) * Math.min(1, chord / (2 * p.rad) + 0.25);
  }
  function segCross(a, b, p) {   // where the segment a→b passes the circle p: { t (0..1 of the segment, middle of the chord), chord, close } or null
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
    const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
    const cx = a.x + dx * u, cy = a.y + dy * u, d = Math.hypot(p.x - cx, p.y - cy);
    if (d >= p.rad) return null;
    const half = Math.sqrt(p.rad * p.rad - d * d), L = Math.sqrt(L2);
    const t0 = Math.max(0, u - half / L), t1 = Math.min(1, u + half / L);
    if (t1 - t0 <= 0) return null;
    return { t: (t0 + t1) / 2, chord: (t1 - t0) * L, close: { x: cx, y: cy } };
  }
  function debrisOnPath(state, path) {
    const out = [];
    let done = 0;
    const lens = path.slice(1).map((q, i) => Math.hypot(q.x - path[i].x, q.y - path[i].y)), total = lens.reduce((a, b) => a + b, 0) || 1;
    path.slice(1).forEach((q, i) => {
      for (const p of poisOf(state)) {
        if (p.kind !== 'debris' || !poiKnown(state, p)) continue;   // an unknown field still hurts? no: only a known one is on the map; unknown ones are charted on the way
        const c = segCross(path[i], q, p);
        if (c) out.push({ id: p.id, at: (done + c.t * lens[i]) / total, chance: debrisHitChance(state, p, c.chord), close: c.close });
      }
      done += lens[i];
    });
    return out;
  }
  // the way around: an arc of three waypoints beside each field on the line (the nearer side first, or the other one
  // when the map edge is in the way), wide enough to stay out of the field
  function detour(state, from, to) {
    const path = [from], ux = to.x - from.x, uy = to.y - from.y;
    for (const d of debrisOnPath(state, [from, to]).sort((a, b) => a.at - b.at)) {
      const p = poiById(state, d.id), prev = path[path.length - 1];
      let nx = d.close.x - p.x, ny = d.close.y - p.y, n = Math.hypot(nx, ny);
      if (n < 1) { nx = -uy; ny = ux; n = Math.hypot(nx, ny) || 1; }
      const base = Math.atan2(ny, nx);
      let arc = null;
      search: for (const b0 of [base, base + Math.PI]) for (const m of [1.16, 1.4, 1.75, 2.2]) {
        const R = (p.rad + POI.debris.pass) * m;
        const pts = [-60, 0, 60].map(g => b0 + g * Math.PI / 180).map(t => ({ x: Math.round(Math.max(10, Math.min(CFG.mapW - 10, p.x + Math.cos(t) * R))), y: Math.round(Math.max(10, Math.min(CFG.mapH - 10, p.y + Math.sin(t) * R))) }))
          .sort((a, b) => (a.x * ux + a.y * uy) - (b.x * ux + b.y * uy));
        const test = [prev].concat(pts, [to]);
        if (!arc) arc = pts;
        if (!test.slice(1).some((q, i) => segCross(test[i], q, p))) { arc = pts; break search; }
      }
      path.push(...arc);
    }
    path.push(to);
    return path;
  }
  function pathLen(path) { let L = 0; for (let i = 1; i < path.length; i++) L += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y); return L; }
  function alongPath(path, f) {
    const L = pathLen(path) * f;
    let run = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], l = Math.hypot(b.x - a.x, b.y - a.y);
      if (run + l >= L || i === path.length - 1) { const k = l ? Math.max(0, Math.min(1, (L - run) / l)) : 1; return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, seg: i }; }
      run += l;
    }
    return { x: path[0].x, y: path[0].y, seg: 1 };
  }
  // ---- probing a signature: her drone flies out (a roll fixed at the start) ----
  function probeBonus(state) { return Math.round(herDroneLevel(state) * 2 + crewHelp(state) * 4); }
  function probeSignature(state, id) {
    const p = poiById(state, id);
    if (!state.companion) return fail('No crew for that.');
    if (state.act) return fail('Busy: finish the current operation first.');
    if (state.encounter) return fail('Not now.');
    if (!p || !poiSignal(state, p)) return fail('No signature there.');
    if (state.ship.fuel < POI.probe.fuel) return fail(`Not enough fuel (${POI.probe.fuel} needed).`);
    state.ship.fuel -= POI.probe.fuel;
    const ck = check(state, 'survey', POI.probe.dc, [{ v: probeBonus(state), label: 'her drone' }]);   // 0.12.0: the captain reads what her drone sends
    // a partial: it is identified, but the drone flew long and burned a unit more
    if (ck.outcome === 'partial' || ck.outcome === 'fumble') state.ship.fuel = Math.max(0, state.ship.fuel - 1);
    state.act = { type: 'probe', poiId: id, elapsed: 0, duration: POI.probe.time, d20: ck.d20, line: ck.line, outcome: ck.outcome, ok: ck.outcome !== 'fail' && ck.outcome !== 'fumble' };
    return { ok: true, events: [{ type: 'probeStart', d20: ck.d20, dc: POI.probe.dc, outcome: ck.outcome }] };
  }
  function finishProbe(state, act) {
    const p = poiById(state, act.poiId);
    if (!p || poiKnown(state, p)) return [];
    if (!act.ok) return [{ type: 'probeFail', d20: act.d20, check: act.line || null, outcome: act.outcome || 'fail' }];
    poiMem(state, p).found = state.time;
    herSkillUse(state);
    return [Object.assign(poiFoundEvent(p, 'probe'), { d20: act.d20, check: act.line || null, outcome: act.outcome || 'success' })];
  }
  function herSkillUse(state) { if (state.companion) herLearn(state, 'drones', HER_SKILL.use); }   // 0.15.2: her drone did the work
  // 0.15.2: her practice outside a fight; a new level is news in the next tick (a fight reports its own at the end)
  function herLearn(state, k, chance) {
    const line = herPractice(state, k, chance, 'success');
    if (line) prog(state).news.push({ type: 'herSkillUp', skill: k, name: HER_SKILL_NAMES[k], lv: herProg(state).lv[k] });
    return line;
  }
  // ---- a wreck: three sections, each taken once; scavengers strip the hold, then the bridge ----
  function atWreck(state) { if (state.loc.kind !== 'poi') return null; const p = poiById(state, state.loc.id); return p && p.kind === 'wreck' ? p : null; }
  function sectionGone(state, p, k) {
    const m = poiMem(state, p), i = ['hold', 'bridge'].indexOf(k);
    return i >= 0 && m.found != null && state.time >= m.found + POI.strip[i] * REL.gameDay && !(m.taken && m.taken[k]);
  }
  function sectionRisk(state, p, k, scouted) {
    const S = POI.sections[k], refused = k === 'reactor' && refusalActive(state);
    const help = state.companion && !refused ? crewHelp(state) : 0;
    return S.risk * (scouted ? 1 - POI.scout.cut : 1) * (1 - 0.4 * help);
  }
  function wreckView(state, p) {
    p = p || atWreck(state);
    if (!p) return null;
    const m = poiMem(state, p);
    const sections = SECTION_KEYS.map(k => {
      const S = POI.sections[k], taken = !!(m.taken && m.taken[k]), gone = sectionGone(state, p, k);
      const what = !m.scouted ? null : k === 'hold' ? 'crates, cargo' : k === 'bridge' ? (p.chart ? 'the log, and charts in its memory' : 'the log') : (p.reactor ? 'an intact power cell' : 'a melted shell, nothing to take');
      return { key: k, name: S.name, time: S.time, risk: sectionRisk(state, p, k, m.scouted), state: taken ? 'taken' : gone ? 'gone' : 'open', what, o2: S.o2 || 0 };
    });
    const next = POI.strip.map((d, i) => m.found == null ? null : Math.max(0, m.found + d * REL.gameDay - state.time)).find((t, i) => t > 0 && !(m.taken && m.taken[['hold', 'bridge'][i]]));
    return { id: p.id, name: p.name, cls: p.cls, scouted: !!m.scouted, sections, stripIn: next == null ? null : next, log: m.taken && m.taken.bridge ? { cause: p.cause, crew: p.crew } : null,
      deck: (() => { const P = wreckPlan(state, p), D = m.deck || { rooms: {}, visits: 0 }; return { n: P.n, visits: D.visits, seen: Object.values(D.rooms).filter(r => r.seen).length,
        left: P.rooms.filter(x => canSearch(state, p, x)).length, air: suitAir(state), o2: SORTIE.o2 }; })() };
  }
  function scoutWreck(state) {
    const p = atWreck(state);
    if (!p) return fail('Fly to a wreck first.');
    if (!state.companion) return fail('No crew for that.');
    if (state.act) return fail('Busy: finish the current operation first.');
    if (poiMem(state, p).scouted) return fail('Her drones have been through it already.');
    state.act = { type: 'scout', poiId: p.id, elapsed: 0, duration: POI.scout.time };
    return { ok: true, events: [] };
  }
  function salvage(state, k) {
    const p = atWreck(state), S = POI.sections[k];
    if (!p) return fail('Fly to a wreck first.');
    if (!S) return fail('Unknown section.');
    if (state.act) return fail('Busy: finish the current operation first.');
    const m = poiMem(state, p);
    if (m.taken && m.taken[k]) return fail('Already taken.');
    if (sectionGone(state, p, k)) return fail('Scavengers stripped it already.');
    if (S.o2 && state.ship.o2 < S.o2 + 10) return fail('Not enough oxygen to open the bridge.');
    const events = [];
    if (k === 'reactor' && state.companion && refusalActive(state)) events.push(overrule(state));
    const risk = sectionRisk(state, p, k, m.scouted), ck = check(state, 'engineering', dcFor(risk));   // 0.12.0: a Tech roll, fixed now
    state.act = { type: 'salvage', poiId: p.id, section: k, elapsed: 0, duration: S.time, bad: !passed(ck), grade: ck.outcome, mul: techDmg(state, ck), line: ck.line };
    return { ok: true, events };
  }
  function finishSalvage(state, act) {
    const p = poiById(state, act.poiId), S = POI.sections[act.section], m = poiMem(state, p);
    if (!m.taken) m.taken = {};
    m.taken[act.section] = true;
    const depth = sectorOf(state).depth, ev = { type: 'salvaged', section: act.section, sectionName: S.name, name: p.name, cls: p.cls, found: [], left: [], check: act.line || null };
    const mul = act.mul == null ? 1 : act.mul, rng = a => Math.max(1, Math.round((a[0] + Math.floor(roll(state) * (a[1] - a[0] + 1))) * mul));
    if (act.section === 'hold') {
      const loot = rollLoot(state, 'wreck', depth);
      ev.found = loot.found; ev.left = loot.left;
      if (act.bad) { ev.dmg = rng(S.dmg); state.ship.hull = Math.max(0, state.ship.hull - ev.dmg); }
    } else if (act.section === 'bridge') {
      if (act.bad) { ev.o2 = Math.max(1, Math.round(S.o2 * mul * (1 - Math.min(0.5, (gearStats(state, 'captain').air || 0) / 40)))); state.ship.o2 = Math.max(0, state.ship.o2 - ev.o2); }   // 0.12.1: a helmet or a pack keeps some air
      addItem(state, 'mat.datalog', 1, { origin: 'found', q: 2 });
      ev.found = [{ def: 'mat.datalog', qty: 1 }];
      ev.log = { cause: p.cause, crew: p.crew };
      ev.fact = `We salvaged the bridge of the wreck ${p.name}, a ${p.cls}. The log says it was lost to ${p.cause}; its captain was ${p.crew}.`;
      if (p.chart) {   // the dead ship's charts: a far piece of this sector comes into view
        const far = sectorOf(state).fields.concat(poisOf(state).filter(q => q.id !== p.id)).filter(q => !seen(state, q.x, q.y)).sort((a, b) => Math.hypot(b.x - p.x, b.y - p.y) - Math.hypot(a.x - p.x, a.y - p.y))[0];
        if (far) { const before = sectorOf(state).asteroids.filter(a => rockSeen(state, a)).length; reveal(state, far.x, far.y, 200); ev.chart = sectorOf(state).asteroids.filter(a => rockSeen(state, a)).length - before; ev.charted = true; }
      }
    } else if (!p.reactor) ev.empty = true;
    else if (act.bad && act.grade !== 'partial') { ev.dmg = rng(S.dmg); state.ship.hull = Math.max(0, state.ship.hull - ev.dmg); ev.lostCell = true; if (state.companion) stressAdd(state, 10); }
    else if (act.bad) {   // 0.12.0: a partial — the reactor flared, but the cell came out
      ev.dmg = rng(S.dmg); state.ship.hull = Math.max(0, state.ship.hull - ev.dmg);
      const room = state.ship.cargoMax - cargoUsed(state); if (room >= 1) { addItem(state, 'mat.powercell', 1, { origin: 'found', q: 1 }); ev.found = [{ def: 'mat.powercell', qty: 1 }]; } else ev.left = [{ def: 'mat.powercell', qty: 1 }];
    }
    else { const room = state.ship.cargoMax - cargoUsed(state); if (room >= 1) { addItem(state, 'mat.powercell', 1, { origin: 'found', q: 2 }); ev.found = [{ def: 'mat.powercell', qty: 1 }]; } else ev.left = [{ def: 'mat.powercell', qty: 1 }]; }
    const more = ev.charted ? spotPois(state, 'charts') : [];
    return [ev].concat(more);
  }
  function techDmg(state, ck) { return gradeDmg(ck) * (hasPerk(state, 'engineering', 'careful') ? 0.5 : 1); }   // 0.12.0
  function finishScout(state, act) {
    const p = poiById(state, act.poiId);
    poiMem(state, p).scouted = true;
    herSkillUse(state);
    return [{ type: 'scouted', name: p.name, reactor: p.reactor, chart: p.chart }];
  }
  // ---- a debris field: crossing it risks the hull; inside, you can pick through it (a few times a game day) ----
  function pickDebris(state) {
    const p = inDebris(state);
    if (state.act) return fail('Busy: finish the current operation first.');
    if (!p || state.loc.kind !== 'space') return fail('Stop inside a debris field first.');
    if (state.ship.fuel < POI.debris.pick.fuel) return fail(`Not enough fuel (${POI.debris.pick.fuel} needed).`);
    if (cargoUsed(state) >= state.ship.cargoMax) return fail('Cargo hold is full.');
    const m = poiMem(state, p), day = Math.floor(state.time / REL.gameDay);
    if (m.pickDay !== day) { m.pickDay = day; m.picks = 0; }
    if (m.picks >= POI.debris.pick.perDay) return fail('Picked clean for now: the drift brings more in a game day.');
    state.ship.fuel -= POI.debris.pick.fuel;
    m.picks++;
    const ck = check(state, 'engineering', dcFor(POI.debris.pick.hit));   // 0.12.0
    state.act = { type: 'pick', poiId: p.id, elapsed: 0, duration: POI.debris.pick.time, bad: !passed(ck), mul: techDmg(state, ck), line: ck.line };
    return { ok: true, events: [] };
  }
  // ---------- 0.11.6: the nebula ----------
  function inNebula(state, pos, pad) { pos = pos || state.pos; return poisOf(state).find(p => p.kind === 'nebula' && Math.hypot(p.x - pos.x, p.y - pos.y) <= p.rad + (pad || 0)) || null; }
  const nearNebula = state => !!inNebula(state, null, NEB.near) && state.loc.kind !== 'station';
  // her hands on the helm in the haze: d20 + her help vs dc (no companion: a flat chance of a discharge)
  // 0.12.0: the captain's Piloting at the helm, her help beside it
  function steerBonus(state) { return state.companion ? Math.round(crewHelp(state) * 6 + herDroneLevel(state)) : 0; }
  const steerMods = state => [{ v: steerBonus(state), label: 'her help' }];
  function steerChance(state) { return checkChance(state, 'piloting', NEB.dc, steerMods(state)).ok; }
  function nebulaOnPath(state, path) {
    const out = [];
    let done = 0;
    const lens = path.slice(1).map((q, i) => Math.hypot(q.x - path[i].x, q.y - path[i].y)), total = lens.reduce((a, b) => a + b, 0) || 1;
    path.slice(1).forEach((q, i) => {
      for (const p of poisOf(state)) {
        if (p.kind !== 'nebula' || !poiKnown(state, p) || out.some(o => o.id === p.id)) continue;
        const c = segCross(path[i], q, p);
        if (c && c.chord > 20) out.push({ id: p.id, at: (done + c.t * lens[i]) / total });
      }
      done += lens[i];
    });
    return out;
  }
  function steerRoll(state) {
    const d = NEB.dmg, ck = check(state, 'piloting', NEB.dc, steerMods(state)), raw = d[0] + Math.floor(roll(state) * (d[1] - d[0] + 1));
    return { d20: ck.d20, outcome: ck.outcome, line: ck.line, dmg: passed(ck) ? 0 : Math.max(1, Math.round(raw * gradeDmg(ck))) };
  }
  // what a miss costs by its grade: a partial is half, a fumble half again more
  function gradeDmg(ck) { return ck.outcome === 'partial' ? 0.5 : ck.outcome === 'fumble' ? 1.5 : 1; }
  function skimNebula(state) {
    const p = inNebula(state);
    if (state.act) return fail('Busy: finish the current operation first.');
    if (!p || state.loc.kind !== 'space') return fail('Stop inside a nebula first.');
    if (state.ship.fuel < NEB.skim.fuel) return fail(`Not enough fuel (${NEB.skim.fuel} needed).`);
    if (lockerUsed(state) >= STORE.captainMax) return fail('Your locker is full.');
    const m = poiMem(state, p), day = Math.floor(state.time / REL.gameDay);
    if (m.skimDay !== day) { m.skimDay = day; m.skims = 0; }
    if (m.skims >= NEB.skim.perDay) return fail('The gas here is thin for now: the nebula drifts back in a game day.');
    state.ship.fuel -= NEB.skim.fuel;
    m.skims++;
    const ck = check(state, 'piloting', dcFor(NEB.skim.hit));   // 0.12.0
    state.act = { type: 'skim', poiId: p.id, elapsed: 0, duration: NEB.skim.time, find: roll(state) < NEB.skim.find, bad: !passed(ck), mul: gradeDmg(ck), line: ck.line };
    return { ok: true, events: [] };
  }
  function finishSkim(state, act) {
    const p = poiById(state, act.poiId), ev = { type: 'skimmed', name: p ? p.name : '', found: [], check: act.line || null };
    if (act.find) {
      const deep = sectorOf(state).depth >= 2 && roll(state) < 0.15, def = deep ? 'mat.fogpearl' : 'mat.luminite';
      if (lockerUsed(state) < STORE.captainMax) { addItem(state, def, 1, { origin: 'found', q: 2 }); ev.found.push({ def, qty: 1 }); }
    }
    if (act.bad) { const d = NEB.skim.dmg; ev.dmg = Math.max(1, Math.round((d[0] + Math.floor(roll(state) * (d[1] - d[0] + 1))) * (act.mul == null ? 1 : act.mul))); state.ship.hull = Math.max(0, state.ship.hull - ev.dmg); }
    return [ev];
  }

  // ---------- 0.11.6: the outpost ----------
  function atOutpost(state) { if (state.loc.kind !== 'poi' || state.act) return null; const p = poiById(state, state.loc.id); return p && p.kind === 'outpost' ? p : null; }
  const outPeriod = state => Math.floor(state.time / (OUTPOST.period * REL.gameDay));
  function needHave(state, N) {
    const fits = x => x.owner !== 'her' && !x.placed && !x.worn && !x.contract && (N.defs ? N.defs.includes(x.def) : itemTagsOf(x).includes(N.tag) && !(ITEM_DEFS[x.def] || {}).ore);
    return items(state).filter(fits);
  }
  function outpostNeed(state, p) {
    const per = outPeriod(state), r = mulberry32(hash32(state.seed, 'need', state.sector, per));
    const N = OUTPOST.needs[Math.floor(r() * OUTPOST.needs.length)], n = N.n[0] + Math.floor(r() * (N.n[1] - N.n[0] + 1));
    const have = needHave(state, N).reduce((t, x) => t + x.qty, 0), m = poiMem(state, p);
    return { key: N.key, name: N.name, n, pay: n * N.pay, have, done: m.needDone === per, period: per };
  }
  const airPrice = state => OUTPOST.air + OUTPOST.airPerDepth * sectorOf(state).depth;
  const chartsPrice = state => Math.round(OUTPOST.charts * (1 + OUTPOST.perDepth * sectorOf(state).depth));
  function outpostView(state, p) {
    p = p || atOutpost(state);
    if (!p) return null;
    const m = poiMem(state, p), need = Math.ceil(CFG.fuelMax - state.ship.fuel - 1e-9);
    return { id: p.id, name: p.name, keeper: p.keeper, trait: p.trait, say: OUTPOST_SAY[p.trait], need: outpostNeed(state, p),
      fuel: { price: fuelPriceOf(state) * OUTPOST.fuelMul, need: Math.max(0, need) }, air: { price: airPrice(state), need: state.ship.o2 < CFG.o2Max - 0.5 },
      charts: { price: chartsPrice(state), bought: !!m.charts }, rumour: { price: OUTPOST.rumour, heard: m.rumourP === outPeriod(state) } };
  }
  function outpostFuel(state) {
    if (!atOutpost(state)) return fail('Dock at an outpost first.');
    const pr = fuelPriceOf(state) * OUTPOST.fuelMul, need = Math.ceil(CFG.fuelMax - state.ship.fuel - 1e-9);
    if (need <= 0) return fail('Tank is already full.');
    const units = Math.min(need, Math.floor(state.credits / pr));
    if (units <= 0) return fail('Not enough credits.');
    state.ship.fuel = units === need ? CFG.fuelMax : Math.min(CFG.fuelMax, state.ship.fuel + units); const cost = Math.ceil(units * pr); state.credits -= cost;
    return { ok: true, events: [{ type: 'outpostFuel', units, cost }] };
  }
  function outpostAir(state) {
    if (!atOutpost(state)) return fail('Dock at an outpost first.');
    if (state.ship.o2 >= CFG.o2Max - 0.5) return fail('The air tanks are full.');
    if (state.credits < airPrice(state)) return fail('Not enough credits.');
    state.credits -= airPrice(state); state.ship.o2 = CFG.o2Max;
    return { ok: true, events: [{ type: 'outpostAir', cost: airPrice(state) }] };
  }
  function outpostCharts(state) {
    const p = atOutpost(state);
    if (!p) return fail('Dock at an outpost first.');
    const m = poiMem(state, p);
    if (m.charts) return fail('You already have their charts.');
    if (state.credits < chartsPrice(state)) return fail('Not enough credits.');
    state.credits -= chartsPrice(state); m.charts = true;
    const sec = sectorOf(state), before = sec.asteroids.filter(a => rockSeen(state, a)).length;
    for (const f of sec.fields) reveal(state, f.x, f.y, f.rad + 50);
    for (const q of poisOf(state)) reveal(state, q.x, q.y, (q.rad || 0) + 50);
    const found = spotPois(state, 'bought');
    return { ok: true, events: [{ type: 'outpostCharts', name: p.name, rocks: sec.asteroids.filter(a => rockSeen(state, a)).length - before, places: found.length }].concat(found) };
  }
  // a rumour: a true place in the next sector outward goes onto your charts (the game picks it; it is real)
  function rumourOf(state) {
    const next = { seed: state.seed, sector: state.sector + 1 }, sec = sectorOf(next);
    const key = q => next.sector + ':' + q.id;
    const q = (sec.pois || []).find(q => q.kind !== 'debris' && !(state.pois && state.pois[key(q)] && state.pois[key(q)].found != null));
    if (!q) return null;
    if (!state.pois) state.pois = {};
    state.pois[key(q)] = Object.assign(state.pois[key(q)] || {}, { found: state.time, rumour: true });
    const what = q.kind === 'wreck' ? `the wreck ${q.name}, a ${q.cls}` : q.kind === 'nebula' ? `a nebula called ${q.name}` : q.kind === 'lair' ? `a pirate lair, ${q.name}, held by ${q.boss} ${q.epithet}` : `the outpost ${q.name}`;
    return { kind: q.kind, name: q.name, cls: q.cls, what, sector: sec.name, depth: sec.depth };
  }
  function outpostRumour(state, free) {
    const p = atOutpost(state);
    if (!p) return fail('Dock at an outpost first.');
    const m = poiMem(state, p), per = outPeriod(state);
    if (!free && m.rumourP === per) return fail('Nothing new to tell yet: come back in a couple of game days.');
    if (!free && state.credits < OUTPOST.rumour) return fail('Not enough credits.');
    const ru = rumourOf(state);
    if (!ru) return fail('No new rumours: the next sector holds nothing they have not told you.');
    if (!free) { state.credits -= OUTPOST.rumour; m.rumourP = per; }
    return { ok: true, events: [{ type: 'rumour', keeper: p.keeper, kind: ru.kind, name: ru.name, what: ru.what, sector: ru.sector, depth: ru.depth, paid: free ? 0 : OUTPOST.rumour,
      fact: `${p.keeper} at the outpost ${p.name} told us of ${ru.what} in sector ${ru.sector} (depth ${ru.depth}).` }] };
  }
  function outpostGive(state) {
    const p = atOutpost(state);
    if (!p) return fail('Dock at an outpost first.');
    const nd = outpostNeed(state, p), N = OUTPOST.needs.find(x => x.key === nd.key), m = poiMem(state, p);
    if (nd.done) return fail('They have what they need for now.');
    if (nd.have < nd.n) return fail(`Not enough: ${nd.have} of ${nd.n}.`);
    let left = nd.n;
    for (const it of needHave(state, N)) { const k = Math.min(left, it.qty); it.qty -= k; left -= k; if (!left) break; }
    state.items = items(state).filter(x => x.qty > 0);
    state.credits += nd.pay; m.needDone = nd.period; m.helped = (m.helped || 0) + 1;
    const ev = [{ type: 'outpostNeed', keeper: p.keeper, name: p.name, what: nd.name, n: nd.n, pay: nd.pay,
      fact: m.helped === 1 ? `We brought ${nd.name} to ${p.keeper} at the lonely outpost ${p.name}.` : null }];
    const ru = outpostRumour(state, true);   // a thank-you: a rumour for free
    if (ru.ok) ev.push(...ru.events);
    return { ok: true, events: ev };
  }
  function finishPick(state, act) {
    const loot = rollLoot(state, 'debris', sectorOf(state).depth), ev = { type: 'picked', found: loot.found, left: loot.left, check: act.line || null };
    if (act.bad) { const d = POI.debris.pick.dmg; ev.dmg = Math.max(1, Math.round((d[0] + Math.floor(roll(state) * (d[1] - d[0] + 1))) * (act.mul == null ? 1 : act.mul))); state.ship.hull = Math.max(0, state.ship.hull - ev.dmg); }
    return [ev];
  }
  function poisView(state) {
    return poisOf(state).map(p => {
      const known = poiKnown(state, p), sig = !known && poiSignal(state, p);
      if (!known && !sig) return null;
      return known ? Object.assign({ known: true }, p.kind === 'wreck' ? { kind: 'wreck', id: p.id, x: p.x, y: p.y, name: p.name, cls: p.cls } : p.kind === 'debris' ? { kind: 'debris', id: p.id, x: p.x, y: p.y, rad: p.rad }
          : p.kind === 'nebula' ? { kind: 'nebula', id: p.id, x: p.x, y: p.y, rad: p.rad, name: p.name }
          : p.kind === 'lair' ? { kind: 'lair', id: p.id, x: p.x, y: p.y, name: p.name, boss: bossName(state, p), gone: !!bossOf(state, p).gone } : { kind: 'outpost', id: p.id, x: p.x, y: p.y, name: p.name, keeper: p.keeper })
        : { known: false, kind: 'sig', id: p.id, x: p.x, y: p.y };
    }).filter(Boolean);
  }

  // ---------- state ----------
  // 0.18.1: a game's id — the album of its photos follows it (an exported save keeps it); never shown to the player
  function gameIdOf(seed, extra) { return 'g' + ((seed >>> 0).toString(36)) + (extra == null ? '' : '-' + (extra >>> 0).toString(36)); }
  function newGame(seed) {
    seed = (seed == null ? Math.floor(Math.random() * 1e9) : seed) >>> 0;
    const state = {
      v: VERSION, seed, rng: 0, time: 0,
      gameId: gameIdOf(seed, Math.floor(Math.random() * 1e9)),   // 0.18.1: this game's own photo album (and later its save slot)
      credits: 100,
      ship: { fuel: CFG.fuelMax, o2: CFG.o2Max, hull: CFG.hullMax, cargoMax: CFG.cargoMax, up: {}, rooms: {}, cls: 1 },
      items: [], itemSeq: 0,              // 0.6.0: everything material (ore, gifts…) — see ITEM_DEFS
      skills: { craft: { xp: 0, recent: [] } },
      wardrobe: { captain: {}, her: {} },   // 0.8.0: slot -> item id, for each of you
      together: { recent: [], n: 0 },       // 0.9.0: time together aboard   // 0.7.0: the captain's craft skill (more skills later)
      sector: 0,
      loc: { kind: 'station' },          // station | asteroid | space
      pos: null,                          // set below: the station of sector 0
      act: null,                          // travel | drill | jump
      mined: {},                          // "sector:astId" -> units taken
      markets: {},                        // sector -> { ore: saturation }
      stats: { mined: 0, trips: 0, earned: 0, tows: 0 },
      warn: { o2: false, fuel: false },
      scanned: {},                         // "sector:astId" -> true once scanned (0.5.2)
      companion: newCompanionState(),
    };
    state.companion.ledger = newLedger(state);   // real numbers for her reports
    state.map = 2; state.fog = {};                 // 0.11.0: the open sector
    state.pos = stationPos(state);
    revealHome(state);
    prog(state);   // 0.12.0: every skill at 5 (0.15.1: before the first places are spotted, so they do not count as history)
    state.pois = {}; spotPois(state);   // 0.11.4
    body(state);   // 0.12.2: the captain's health
    return state;
  }

  // ---------- companion container (lives in the save; the companion module fills character/memory) ----------
  const REL_KEYS = ['trust', 'affinity', 'intimacy'];
  const REL = { step: 2, dayCap: 8, gameDay: 600 };
  const HOLD_NO = 150;   // 0.12.2: one watch of game time: her no to a touch or more holds that long   // max +8 per stat per "game day" = 10 minutes of game time (it moves only while flying, drilling…)
  const STAGE_START = { acquaintances: [30, 25, 5], friends: [55, 50, 20], close: [72, 70, 45], devoted: [88, 85, 75] };
  function newCompanionState() {
    return {
      character: null, memory: null,
      settings: { provider: 'stub', model: '', koboldUrl: 'http://localhost:5001', lang: 'English', adult: false, dailyLimit: 0.5, react: true, showRolls: true },
      rel: { trust: 30, affinity: 25, intimacy: 5, day: 0, gained: { trust: 0, affinity: 0, intimacy: 0 } },
      mood: 'calm', events: [], seq: 0, seen: 0, lastReact: -1e9, stage: 'acquaintances', sectorsSeen: [0],
      cond: { energy: 80, stress: 15 },   // computed by the game from events; nobody can talk it away
      gifts: [],                           // gift log for diminishing returns: [{ item, t }]
      checks: { goals: {}, lost: { day: -1, trust: 0, affinity: 0, intimacy: 0 }, pending: null, n: 0 },   // dice checks and pressure
      wants: { active: [], next: 240, history: [], seq: 0, lastTalk: 0, lastNew: 0 },                     // her wants (see WANT)
      promises: { active: [], seq: 0 },                                                                     // the captain's promises (see PROMISE)
    };
  }
  function setStartStage(state, stage) {
    const v = STAGE_START[stage] || STAGE_START.acquaintances;
    const r = state.companion.rel;
    r.trust = v[0]; r.affinity = v[1]; r.intimacy = v[2];
    r.gained = { trust: 0, affinity: 0, intimacy: 0 };
    state.companion.stage = relStage(r);
    state.companion.stageAt = state.time || 0;   // 0.17.6
  }
  // 0.5.5: stages by meaning, not by the average — friendship does not need flirting; closeness does.
  const STAGE_NEEDS = {
    acquaintances: { trust: 15, affinity: 15 },
    friends:       { trust: 40, affinity: 40 },
    close:         { trust: 50, affinity: 55, intimacy: 35 },
    devoted:       { trust: 70, affinity: 70, intimacy: 60 },
  };
  function meets(rel, stage, slack) {
    const n = STAGE_NEEDS[stage];
    return !n || Object.keys(n).every(k => rel[k] >= n[k] - (slack || 0));
  }
  function relStage(rel) {
    let st = 'strangers';
    for (const x of ['acquaintances', 'friends', 'close', 'devoted']) { if (meets(rel, x)) st = x; else break; }
    return st;
  }
  const STAGES = ['strangers', 'acquaintances', 'friends', 'close', 'devoted'];
  // 0.17.6: closeness takes time. A stage up needs the scales AND this much game time together since the last stage up
  // (time moves only while the ship works). The scales say «she is ready», the time sets the pace (~20 game hours to devoted).
  const BOND = { acquaintances: 0, friends: 1800, close: 3 * 3600, devoted: 6 * 3600 };
  function bondWait(state, stage) {
    const c = state.companion;
    return Math.max(0, (BOND[stage] || 0) - (state.time - (c.stageAt || 0)));
  }
  // 0.17.10 (owner 07.12: «relationships are not predictable, but nothing should race ahead»): closeness grows from
  // shared moments. A stage up needs the scales, a short floor of time together, and moments of several DIFFERENT kinds
  // since the last stage up. Each kind is filled by many things from many systems (never one required act), and her card
  // weighs them (her hooks, her sliders), so no walkthrough fits every companion. The old BOND time stays as the slow
  // insurance: enough time together opens the stage even with few moments. Hurts (an ignored wish, a broken promise,
  // being overruled) take a moment back. Target: devoted in ~12-15 real hours (~3-3.5 game hours) for an attentive captain.
  const MOMENT = {
    kinds: ['danger', 'care', 'rest', 'discovery', 'heard', 'work', 'close', 'open'],
    need: { acquaintances: 0, friends: 2, close: 3, devoted: 4 },   // distinct kinds since the last stage up
    full: 2,   // points that make a kind count
    floor: { acquaintances: 0, friends: 1200, close: 3600, devoted: 7200 },   // game seconds at least (× her openness pace)
    openGap: 600, log: 12,
    words: { danger: 'danger we went through together', care: 'care for each other', rest: 'quiet time together', discovery: 'new places we saw together',
      heard: 'being heard', work: 'work we did together', close: 'closeness', open: 'talks where we opened up' },
    label: { danger: 'danger', care: 'care', rest: 'quiet time', discovery: 'new places', heard: 'being heard', work: 'work together', close: 'closeness', open: 'open talks' },
  };
  function moments(state) {
    const c = state.companion;
    if (!c.moments) c.moments = { pts: {}, log: [] };
    return c.moments;
  }
  const slider = (state, k) => { const v = Number((((state.companion.character || {}).sliders) || {})[k]); return Number.isFinite(v) ? v : 5; };
  // How much a kind of moment means to her: her hooks and sliders (0.5 a little, 1 usual, 1.5 a lot).
  function momentWeight(state, k) {
    const hooks = interests(state).map(x => x.hook), has = re => hooks.some(h => re.test(h));
    let w = 1;
    if (k === 'danger' && has(/^act:risk/)) w = 1.5;
    if (k === 'discovery' && has(/^place:/)) w = 1.5;
    if (k === 'rest' && has(/^(tag:(music|books|food)|act:rest)/)) w = 1.5;
    if (k === 'work' && has(/^(ore:|act:drill|tag:tech)/)) w = 1.5;
    if (k === 'care' && slider(state, 'jealousy') >= 7) w = 1.5;
    if (k === 'heard' && slider(state, 'initiative') >= 7) w = 1.5;
    if (k === 'open') w = slider(state, 'openness') >= 7 ? 1.5 : slider(state, 'openness') <= 3 ? 0.75 : 1;
    return w;
  }
  // Her pace: an open companion lets you in sooner, a closed one later and asks for one more kind.
  const momentPace = state => 1.3 - 0.06 * Math.max(0, Math.min(10, slider(state, 'openness')));
  const momentNeed = (state, stage) => (MOMENT.need[stage] || 0) + (MOMENT.need[stage] && slider(state, 'openness') <= 2 ? 1 : 0);
  function addMoment(state, k, pts, what) {
    if (!state.companion || !MOMENT.kinds.includes(k) || !(pts > 0)) return;
    const m = moments(state), was = m.pts[k] || 0;
    m.pts[k] = Math.round((was + pts * momentWeight(state, k)) * 100) / 100;
    if (was < MOMENT.full && m.pts[k] >= MOMENT.full) {   // a kind just counted: she keeps it
      m.log.push({ k, t: Math.floor(state.time), what: what || MOMENT.words[k] });
      if (m.log.length > MOMENT.log) m.log.splice(0, m.log.length - MOMENT.log);
    }
  }
  function hurtMoment(state, what) {
    if (!state.companion) return;
    const m = moments(state), k = Object.keys(m.pts).sort((a, b) => m.pts[b] - m.pts[a])[0];
    if (k && m.pts[k] > 0) m.pts[k] = Math.max(0, Math.round((m.pts[k] - 1) * 100) / 100);
    m.hurt = { t: Math.floor(state.time), what };
  }
  // What a game event means as a shared moment (kind, points), or null. Only facts the game made.
  function momentOf(state, e, newSector) {
    switch (e.type) {
      case 'encounterEnd': return e.fight ? ['danger', 1] : null;
      case 'boardEnd': case 'sortieEnd': return ['danger', 1];
      case 'hunterBeaten': case 'leaderBeaten': return ['danger', 2];
      case 'hazard': case 'nebulaSteer': case 'debrisHit': return ['danger', 0.5];
      case 'gift': return e.returned ? null : ['care', e.repeat ? 0.25 : e.wanted || e.handmade ? 1.5 : 1];
      case 'medkit': return e.who === 'her' ? ['care', 1] : null;
      case 'together': return e.outcome === 'fail' || e.outcome === 'fumble' ? null : ACTIVITIES[e.key] && (ACTIVITIES[e.key].intimate || isClose(e.key)) ? ['close', 1] : ['rest', 1];
      case 'cabinAsk': case 'cabinShare': return e.yes ? ['close', 1] : null;
      case 'inviteGo': return ['close', 0.5];
      case 'jumped': return newSector ? ['discovery', 1] : null;
      case 'poiFound': case 'rareFind': case 'rareThing': case 'skimmed': return ['discovery', 0.5];
      case 'courseSet': return e.her ? ['heard', 1] : null;
      case 'assistAvoid': case 'assistBonus': case 'contractDone': return ['work', 0.5];
      case 'quotaMet': case 'quotaPaid': case 'hullBought': case 'retireStep': return ['work', 1];
      default: return null;
    }
  }
  function momentsReady(state, stage) {
    const m = moments(state);
    return MOMENT.kinds.filter(k => (m.pts[k] || 0) >= MOMENT.full).length >= momentNeed(state, stage);
  }
  // The floor of time, then moments; or the old long wait alone (the insurance).
  function bondReady(state, stage) {
    const since = state.time - (state.companion.stageAt || 0);
    if (since >= (BOND[stage] || 0)) return true;
    return since >= (MOMENT.floor[stage] || 0) * momentPace(state) && momentsReady(state, stage);
  }
  // What stands between her and the next stage: the scales that are short, the moments, or the time still to spend together.
  function bondView(state) {
    const c = state.companion, r = c.rel, i = STAGES.indexOf(c.stage || relStage(r)), next = STAGES[i + 1];
    if (!next) return { stage: c.stage, next: null };
    const n = STAGE_NEEDS[next], short = Object.keys(n).filter(k => r[k] < n[k]).map(k => ({ k, need: n[k], have: Math.round(r[k]) }));
    const m = moments(state), since = state.time - (c.stageAt || 0);
    const kinds = MOMENT.kinds.filter(k => (m.pts[k] || 0) >= MOMENT.full);
    const floor = Math.max(0, Math.ceil((MOMENT.floor[next] || 0) * momentPace(state) - since)), open = bondReady(state, next);
    // wait = the floor of time still to go (the long insurance is never shown: moments are the way)
    return { stage: c.stage, next, short, wait: open ? 0 : floor, ready: !short.length, open,
      moments: { have: kinds.length, need: momentNeed(state, next), kinds, labels: kinds.map(k => MOMENT.label[k]), floor, log: m.log.slice(-4), hurt: m.hurt || null } };
  }
  const STAGE_SLACK = 3;   // a stage is lost only when the average falls 2 below its threshold: no flicker at the edge
  const STAGE_FACT = {
    strangers: 'The captain and I are strangers again; whatever we had is gone.',
    acquaintances: 'The captain and I are acquaintances: we work together and are getting to know each other.',
    friends: 'The captain and I became real friends.',
    close: 'The captain and I grew close; there is attraction between us.',
    devoted: 'The captain and I are deeply bonded, together in all but name.',
  };
  // Re-check the stage after any relationship change. A change is an event she reacts to and remembers.
  function updateStage(state, force) {
    const c = state.companion, r = c.rel;
    let i = STAGES.indexOf(c.stage || relStage(r));
    if (i < 0) i = STAGES.indexOf(relStage(r));
    const from = STAGES[i];
    let up = false;
    if (i < STAGES.length - 1 && meets(r, STAGES[i + 1]) && (force || bondReady(state, STAGES[i + 1]))) { i++; up = true; }   // 0.17.6: one stage at a time; 0.17.10: moments
    if (force) while (i < STAGES.length - 1 && meets(r, STAGES[i + 1])) i++;
    if (!up) while (i > 0 && !meets(r, STAGES[i], STAGE_SLACK)) i--;   // lost only when clearly below (no flicker at the edge)
    c.stage = STAGES[i];
    if (c.stage !== from) {
      up = STAGES.indexOf(c.stage) > STAGES.indexOf(from);
      if (up) { c.stageAt = state.time; moments(state).pts = {}; }   // 0.17.6: the clock to the next stage starts now; 0.17.10: fresh moments
      if (up) celebrate(state, 'the two of you growing closer');
      pushCompanionEvent(state, 'stage', 3, `Your relationship with the captain has changed: ${up ? 'you grew closer and are now' : 'you drifted apart and are now'} ${c.stage} (before: ${from}).`, { from, to: c.stage, fact: STAGE_FACT[c.stage], close: true });
    }
    return c.stage;
  }
  function pushCompanionEvent(state, type, importance, text, extra) {
    const c = state.companion;
    extra = Object.assign({}, extra || {});
    // what the player sees in chat; `text` is written for the model and may carry instructions
    if (type === 'rel' && !extra.note) extra.note = text;
    if (type === 'stage' && !extra.note) extra.note = `${(c.character && c.character.name) || 'She'} and you: ${extra.from} → ${extra.to}`;
    if (!extra.noteKind) extra.noteKind = type === 'rel' ? 'rel' : type === 'stage' ? 'stage' : ['want', 'promise', 'overruled', 'overruledHit'].includes(type) && extra.note ? 'want' : 'plain';
    c.events.push(Object.assign({ seq: ++c.seq, type, importance, text, time: Math.floor(state.time) }, extra));
    if (c.events.length > 20) c.events.splice(0, c.events.length - 20);
    ledgerOnEvent(state, type, extra || {}, text);
  }

  // ---------- the ledger: real numbers since her last report (no invented "points") ----------
  const STAT_CHANGE = /(trust|affinity|intimacy) [+−-]\d+/;
  function newLedger(state) {
    const c = state.companion, k = c.cond || { energy: 80, stress: 15 }, st = state.stats || {};
    return { since: Math.floor(state.time), rel: { trust: Math.round(c.rel.trust), affinity: Math.round(c.rel.affinity), intimacy: Math.round(c.rel.intimacy) },
      cond: { energy: Math.round(k.energy), stress: Math.round(k.stress) }, stats: { trips: st.trips || 0, mined: st.mined || 0, earned: st.earned || 0, tows: st.tows || 0 },
      jumps: 0, encounters: { won: 0, escaped: 0, lost: 0, paid: 0, other: 0 }, fights: { manual: 0, auto: 0 }, wants: { done: 0, ignored: 0, declined: 0 }, promises: { kept: 0, broken: 0 },
      overruled: 0, stage: c.stage || relStage(c.rel), reasons: [] };
  }
  function ledger(state) { const c = state.companion; if (!c.ledger) c.ledger = newLedger(state); return c.ledger; }
  function ledgerReason(state, text) {
    if (!state.companion || !STAT_CHANGE.test(text)) return;
    const L = ledger(state);
    L.reasons.push(String(text).replace(/^Relationship: /, ''));
    if (L.reasons.length > 30) L.reasons.splice(0, L.reasons.length - 30);
  }
  function ledgerOnEvent(state, type, extra, text) {
    const L = ledger(state);
    if (type === 'rel') ledgerReason(state, text);
    else if (extra.note) ledgerReason(state, extra.note);
    if (type === 'jumped') L.jumps++;
    if (type === 'want' && L.wants[extra.stage] != null) L.wants[extra.stage]++;
    if (type === 'promise' && L.promises[extra.stage] != null) L.promises[extra.stage]++;
    if (type === 'overruled') L.overruled++;
    if (type === 'encounterEnd') {
      const f = extra.fight, ch = extra.choiceId;
      if (!L.fights) L.fights = { manual: 0, auto: 0 };
      if (extra.fightMode) L.fights[extra.fightMode]++;
      if (f === 'won' || f === 'foeFled') L.encounters.won++;
      else if (f === 'lost') L.encounters.lost++;
      else if (f === 'fled' || ch === 'flee') L.encounters.escaped++;
      else if (ch === 'pay') L.encounters.paid++;
      else L.encounters.other++;
    }
  }
  // What the Report button shows: exact numbers, then she comments on them.
  function reportData(state) {
    const c = state.companion, L = ledger(state), k = cond(state), st = state.stats || {};
    const rel = {}, rd = {};
    for (const key of REL_KEYS) { rel[key] = Math.round(c.rel[key]); rd[key] = rel[key] - L.rel[key]; }
    return {
      minutes: Math.max(0, Math.round((state.time - L.since) / 60)),
      rel, relDelta: rd, stage: c.stage || relStage(c.rel), stageBefore: L.stage,
      cond: { energy: Math.round(k.energy), stress: Math.round(k.stress) }, condDelta: { energy: Math.round(k.energy) - L.cond.energy, stress: Math.round(k.stress) - L.cond.stress },
      trips: (st.trips || 0) - L.stats.trips, mined: (st.mined || 0) - L.stats.mined, earned: (st.earned || 0) - L.stats.earned, tows: (st.tows || 0) - L.stats.tows,
      jumps: L.jumps, encounters: Object.assign({}, L.encounters), fights: Object.assign({ manual: 0, auto: 0 }, L.fights), wants: Object.assign({}, L.wants), promises: Object.assign({}, L.promises), overruled: L.overruled,
      injured: injured(state), pressure: pressureView(state), reasons: L.reasons.slice(-12),
    };
  }
  function reportText(d) {
    const sg = n => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n);
    const lines = [
      `Report · last ${d.minutes} min of play`,
      `Trust ${d.rel.trust} (${sg(d.relDelta.trust)}) · Affinity ${d.rel.affinity} (${sg(d.relDelta.affinity)}) · Intimacy ${d.rel.intimacy} (${sg(d.relDelta.intimacy)})` + (d.stage !== d.stageBefore ? ` · stage ${d.stageBefore} → ${d.stage}` : ` · stage ${d.stage}`),
      `Energy ${d.cond.energy} (${sg(d.condDelta.energy)}) · Stress ${d.cond.stress} (${sg(d.condDelta.stress)})` + (d.injured ? ' · injured' : ''),
      `Trips ${d.trips} · Mined ${d.mined} · Earned ${d.earned} cr · Jumps ${d.jumps}` + (d.tows ? ` · Tows ${d.tows}` : ''),
    ];
    const e = d.encounters, en = e.won + e.escaped + e.lost + e.paid + e.other;
    if (en) lines.push(`Encounters ${en}: won ${e.won}, escaped ${e.escaped}, paid ${e.paid}, lost ${e.lost}, other ${e.other}`);
    if (d.fights.manual + d.fights.auto) lines.push(`Fights: you led ${d.fights.manual}, auto ${d.fights.auto}`);
    if (d.wants.done + d.wants.ignored + d.wants.declined) lines.push(`Her wishes: done ${d.wants.done}, ignored ${d.wants.ignored}, said no ${d.wants.declined}`);
    if (d.promises.kept + d.promises.broken) lines.push(`Your promises: kept ${d.promises.kept}, broken ${d.promises.broken}`);
    if (d.overruled) lines.push(`Overruled her refusal: ${d.overruled}`);
    if (d.pressure.length) lines.push(`Feels pushed: ${d.pressure.map(p => p.goal.replace(/^[a-z]+:/, '').replace(/_/g, ' ') + ' ×' + p.pressure).join(', ')}`);
    if (d.reasons.length) lines.push('Why: ' + d.reasons.join('; '));
    return lines.join('\n');
  }
  // After her report: the next one starts from here.
  function resetLedger(state) { state.companion.ledger = newLedger(state); }
  function relView(state) {
    const c = state.companion, r = c.rel;
    return { trust: Math.round(r.trust), affinity: Math.round(r.affinity), intimacy: Math.round(r.intimacy), stage: c.stage || relStage(r), mood: c.mood };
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
    const offer = meta && typeof meta.offer === 'string' ? setOffer(state, meta.offer) : null;   // 0.11.5: checked by the game
    const go = meta && typeof meta.go === 'string' ? setGo(state, meta.go) : null;   // 0.12.6: the same for a flight
    const invite = meta && typeof meta.invite === 'string' ? setInvite(state, meta.invite) : null;   // 0.12.6: and for a room
    const change = meta && typeof meta.wear === 'string' ? herChange(state, meta.wear) : null;   // 0.14.8: she changes on her own (checked)
    // 0.17.10: a talk that landed well (she gave +3 or more in all) is a moment of opening up, at most one each MOMENT.openGap
    const warm = Object.values(applied).reduce((t, d) => t + Math.max(0, d), 0), mo = moments(state);
    if (warm >= 3 && !(state.time - (mo.openAt ?? -1e9) < MOMENT.openGap)) { mo.openAt = Math.floor(state.time); addMoment(state, 'open', 1); }
    if (Object.keys(applied).length) {
      pushCompanionEvent(state, 'rel', 1, 'Relationship: ' + Object.entries(applied).map(([k, d]) => `${k} ${d > 0 ? '+' : '−'}${Math.abs(d)}`).join(', ') + ' (how the talk went)');
      updateStage(state);
    }
    return { applied, mood: c.mood, hint, offer, go, invite, change };
  }

  // ---------- meaning layer: things that exist, her condition, her real help ----------
  const ITEMS = {
    snacks:  { name: 'Station snacks',        price: 10,  cat: 'food',  kind: 'consumable', desc: 'Small energy boost.',              fx: { energy: 8,  stress: -3 } },
    coffee:  { name: 'Real coffee beans',     price: 25,  cat: 'food',  kind: 'consumable', desc: 'Good coffee. Energy up.',          fx: { energy: 22, stress: -6 } },
    scifi:   { name: 'Sci-fi novel datachip', price: 40,  cat: 'books', kind: 'keepsake',   desc: 'Something to read in downtime.',   fx: { stress: -15, affinity: 2 } },
    film:    { name: 'Classic film datachip', price: 35,  cat: 'books', kind: 'keepsake',   desc: 'An old film to watch together.',   fx: { stress: -12, affinity: 2 } },   // 0.12.10
    modkit:  { name: 'Drone mod kit',         price: 90,  cat: 'tech',  kind: 'keepsake',   desc: 'Toys for her drones.',             fx: { stress: -10, trust: 2 } },
    vinyl:   { name: 'Vintage vinyl record',  price: 120, cat: 'music', kind: 'keepsake',   desc: 'Rare record. She would love it.',  fx: { stress: -25, affinity: 3, intimacy: 1 } },
  };
  const REST = { price: 20, time: 15 };
  const GIFT_WINDOW = 1800;   // game seconds; repeated gifts of the same kind inside it count for less

  // ---------- 0.6.0: one item model — everything material is an item ----------
  // A catalog of templates (ITEM_DEFS) and instances in state.items: { id, def, qty, q, origin, owner, t, keepsake? }.
  // Identical things stack (same template, owner, quality, condition, origin). Owners: the ship's hold, the captain's
  // locker, her things. Where a thing goes is decided by its template (ore → hold, gifts → locker), never by hand.
  // Names, prices and the balance of 0.5 are kept: the ore and gift templates come from ORES and ITEMS.
  const RARITY = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
  const ITEM_DEFS = {};
  const ORE_META = { ice: { tags: ['ore', 'water'], rarity: 0 }, ferrite: { tags: ['ore', 'metal'], rarity: 0 },
    cobalt: { tags: ['ore', 'metal'], rarity: 1 }, crystal: { tags: ['ore', 'crystal'], rarity: 2 } };
  for (const k of ORE_KEYS) ITEM_DEFS['ore.' + k] = { kind: 'ore', name: ORES[k].name, desc: null, tags: ORE_META[k].tags, rarity: ORE_META[k].rarity, mass: 1, value: ORES[k].base, store: 'hold', ore: k };
  for (const [k, it] of Object.entries(ITEMS)) ITEM_DEFS['gift.' + k] = { kind: it.kind === 'keepsake' ? 'gift' : 'consumable', name: it.name, desc: it.desc, tags: [it.cat], rarity: it.price >= 100 ? 1 : 0, mass: 0, value: it.price, store: 'captain', shop: k };
  // 0.6.1: trade goods — materials for later crafting; for now they are bought, carried and sold.
  // tags are the same words her wish hooks use (food, music, tech…), so a gift and a material speak one language.
  const GOODS = {
    scrap:       { name: 'Scrap metal',      tags: ['metal'],                                   rarity: 0, value: 6,  desc: 'Bent plates and offcuts. Melts down into anything.' },
    electronics: { name: 'Electronics',      tags: ['tech', 'conductive'],                      rarity: 1, value: 30, desc: 'Boards, chips and wiring.' },
    servo:       { name: 'Servo motors',     tags: ['tech', 'metal'],                           rarity: 1, value: 40, desc: 'Small motors for drones and gadgets.' },
    polymer:     { name: 'Polymer sheets',   tags: ['soft', 'flexible'],                        rarity: 0, value: 12, desc: 'Light, tough, easy to shape.' },
    synthcloth:  { name: 'Synthetic fabric', tags: ['fabric', 'soft'],                          rarity: 0, value: 15, desc: 'A roll of hard-wearing cloth.' },
    silk:        { name: 'Silk',             tags: ['fabric', 'silk', 'soft', 'romantic'],      rarity: 2, value: 60, desc: 'Real silk, grown on an orbital farm.' },
    leather:     { name: 'Synth leather',    tags: ['leather'],                                 rarity: 1, value: 25, desc: 'Supple, dark, smells new.' },
    lace:        { name: 'Lace',             tags: ['fabric', 'soft', 'explicit'],              rarity: 1, value: 45, desc: 'Fine lace, made for close company.', adult: true },
    spices:      { name: 'Spices',           tags: ['food'],                                    rarity: 0, value: 18, desc: 'Jars of real spice from the farms.' },
    seeds:       { name: 'Seeds and seedlings', tags: ['plant'],                                rarity: 0, value: 14, desc: 'Something green for a ship.' },
    // 0.6.2: rare finds — never sold by a station, only found (drilling deep, wrecks, pirates)
    iridium:     { name: 'Iridium',          tags: ['metal', 'conductive'],                     rarity: 2, value: 70,  desc: 'A dense, silvery metal from deep unstable rock.', found: true },
    luminite:    { name: 'Luminite',         tags: ['crystal', 'glowing'],                      rarity: 3, value: 140, desc: 'A crystal that glows faintly in the dark.', found: true },
    datalog:     { name: 'Ship log chip',    tags: ['tech', 'data'],                            rarity: 1, value: 45,  desc: 'The flight log of a dead ship. Surveyors and families pay for these.', found: true },
    powercell:   { name: 'Reactor power cell', tags: ['tech', 'conductive'],                    rarity: 2, value: 160, desc: 'A sealed cell pulled from a dead reactor. Still warm.', found: true },
    fogpearl:    { name: 'Fog pearl',        tags: ['gem', 'glowing'],                          rarity: 4, value: 320, desc: 'A pearl of frozen mist. Almost nobody has seen one.', found: true },
  };
  for (const [k, g] of Object.entries(GOODS)) ITEM_DEFS['mat.' + k] = { kind: 'material', name: g.name, desc: g.desc, tags: g.tags, rarity: g.rarity, mass: 1, value: g.value, store: 'hold', adult: !!g.adult };
  // Station types: what a station makes (sold cheaper, in stock) and what it lacks (bought dearer). Ore is always bought;
  // a mining station pays the full ore price (the 0.5 economy at home), the others a little less.
  const STATIONS = {
    mining: { name: 'mining station',          makes: ['scrap', 'polymer'],                         needs: ['food', 'plant', 'tech'],         ore: 1,    spread: 0.25, gifts: ['snacks', 'coffee', 'scifi', 'modkit'] },
    agri:   { name: 'agri-textile station',    makes: ['spices', 'seeds', 'synthcloth', 'silk', 'leather', 'lace'], needs: ['metal', 'tech'], ore: 0.9, spread: 0.25, gifts: ['snacks', 'coffee', 'scifi', 'vinyl', 'film'] },
    tech:   { name: 'tech station',            makes: ['electronics', 'servo', 'polymer'],          needs: ['metal', 'crystal', 'conductive'], ore: 0.9, spread: 0.25, gifts: ['snacks', 'coffee', 'scifi', 'modkit'] },
    hub:    { name: 'trade hub',               makes: ['electronics', 'synthcloth', 'silk', 'lace', 'spices', 'seeds', 'leather', 'scrap'], needs: [], ore: 0.95, spread: 0.15, gifts: ['snacks', 'coffee', 'scifi', 'modkit', 'vinyl', 'film'] },
  };
  // Can the captain get a gift with this tag: one aboard, or a station within two jumps sells one? Her wishes for a
  // kind of gift come only when the answer is yes, so a wish is never impossible.
  function giftReachable(state, tag) {
    if (items(state).some(x => x.owner !== 'her' && itemTags(x.def).includes(tag))) return true;
    for (let sec = Math.max(0, state.sector - 2); sec <= state.sector + 2; sec++)
      if (STATIONS[stationType(state, sec)].gifts.some(g => ITEMS[g].cat === tag)) return true;
    return false;
  }

  // ---------- 0.6.2: loot — what can be found, where; every material has at least two sources (stations count) ----------
  // n: how many, depth: from what sector depth; cond: the wear roll — under WORN_Q the find is a step rougher (0.15.3).
  const LOOT = {
    drill:    [{ def: 'mat.iridium', depth: 2, stab: 1, chance: 0.08 }, { def: 'mat.luminite', depth: 3, stab: 2, chance: 0.04 }],   // per drill cycle on unstable rock
    wreck:    { picks: [1, 2], cond: [35, 90], items: [
      { def: 'mat.scrap', w: 30, n: [2, 4] }, { def: 'mat.electronics', w: 16, n: [1, 2] }, { def: 'mat.polymer', w: 14, n: [1, 3] },
      { def: 'mat.synthcloth', w: 10, n: [1, 2] }, { def: 'mat.spices', w: 8, n: [1, 2] }, { def: 'mat.silk', w: 4, n: [1, 1], depth: 1 },
      { def: 'gift.vinyl', w: 3, n: [1, 1] }, { def: 'gift.scifi', w: 4, n: [1, 1] }, { def: 'mat.luminite', w: 2, n: [1, 1], depth: 3 }, { def: 'mat.fogpearl', w: 1, n: [1, 1], depth: 4 }, { def: 'mat.datalog', w: 4, n: [1, 1] } ] },
    pirates:  { picks: [1, 2], cond: [50, 100], items: [
      { def: 'mat.scrap', w: 24, n: [2, 4] }, { def: 'mat.electronics', w: 14, n: [1, 2] }, { def: 'mat.servo', w: 12, n: [1, 2] },
      { def: 'mat.leather', w: 12, n: [1, 2] }, { def: 'mat.iridium', w: 5, n: [1, 1], depth: 2 }, { def: 'mat.fogpearl', w: 1, n: [1, 1], depth: 3 }, { def: 'mat.powercell', w: 3, n: [1, 1], depth: 1 } ] },
    distress: { picks: [1, 1], cond: [80, 100], items: [
      { def: 'mat.seeds', w: 14, n: [1, 3] }, { def: 'mat.spices', w: 14, n: [1, 3] }, { def: 'mat.synthcloth', w: 8, n: [1, 2] }, { def: 'mat.silk', w: 6, n: [1, 1] } ] },
    meteors:  { chance: 0.45, n: [1, 3] },   // threading the stream: sometimes a few chunks of the sector's ore
    debris:   { picks: [1, 1], cond: [25, 75], items: [   // 0.11.4: picking through a debris field
      { def: 'mat.scrap', w: 30, n: [1, 3] }, { def: 'mat.polymer', w: 10, n: [1, 2] }, { def: 'mat.electronics', w: 9, n: [1, 1] }, { def: 'mat.servo', w: 5, n: [1, 1] } ] },   // threading the stream: sometimes a few chunks of the sector's ore
  };
  const LOOT_Q = [0.3, 0.85];   // quality roll: < 0.3 → 1, < 0.85 → 2, else 3
  // 0.14.10 (owner 05.12): now and then a ready-made thing to wear or carry among the finds — clothes, jewellery, a weapon,
  // a tool, rarely a belt kit; with 18+ on, sometimes an intimate thing. Not often, cheap (no farming by selling), fitted to
  // where it came from (`from`) and how deep (`depth`). It goes to the captain's locker, named and described in English.
  const FOUND = {
    chance: { wreck: 0.12, pirates: 0.15, distress: 0.08, debris: 0.05 },
    adult: 0.2, kit: 0.15, value: [6, 18],
    things: [
      // 0.15.5: small finds of the Other kind — never worn, kept, given, sold or put on display
      { cat: 'other', name: 'Cracked snow globe', looks: 'a small cracked snow globe with a tiny station inside', tags: ['cute'], from: ['wreck', 'distress'] },
      { cat: 'other', name: 'Brass pocket compass', looks: 'an old brass pocket compass that points nowhere in space', tags: ['metal'], from: ['wreck', 'pirates'] },
      { cat: 'other', name: 'Paper star chart', looks: 'a folded paper star chart with handwritten notes', tags: ['data'], from: ['wreck', 'distress'] },
      { cat: 'top', name: 'Faded crew shirt', looks: 'a faded grey crew shirt with an old ship patch on the sleeve', tags: ['fabric'], from: ['wreck', 'distress', 'debris'] },
      { cat: 'top', name: 'Patched work tee', looks: 'a dark work t-shirt with neat patches', tags: ['fabric'] },
      { cat: 'bottom', name: 'Cargo trousers', looks: 'loose olive cargo trousers with many pockets', tags: ['fabric', 'sturdy'] },
      { cat: 'bottom', name: 'Worn denim shorts', looks: 'short faded denim shorts', tags: ['fabric'], from: ['wreck', 'distress'] },
      { cat: 'outerwear', name: 'Scuffed flight jacket', looks: 'a scuffed brown leather flight jacket with a fleece collar', tags: ['leather'] },
      { cat: 'outerwear', name: 'Raider long coat', looks: 'a long dark leather coat with brass buttons', tags: ['leather', 'sturdy'], from: ['pirates'], depth: 1 },
      { cat: 'headwear', name: 'Knit cap', looks: 'a soft knitted grey cap', tags: ['fabric'] },
      { cat: 'headwear', name: 'Old pilot cap', looks: 'a peaked pilot cap with a faded badge', tags: ['fabric'], from: ['wreck', 'debris'] },
      { cat: 'shoes', name: 'Deck boots', looks: 'sturdy black deck boots with magnetic soles', tags: ['leather', 'sturdy'] },
      { cat: 'shoes', name: 'Soft cabin slippers', looks: 'soft grey cabin slippers', tags: ['fabric', 'soft'], from: ['wreck', 'distress'] },
      { cat: 'dress', name: 'Station party dress', looks: 'a short sleeveless dark blue party dress', tags: ['fabric', 'silk'], from: ['wreck', 'distress'], depth: 1 },
      { cat: 'legwear', name: 'Thermal leggings', looks: 'snug black thermal leggings', tags: ['fabric', 'flexible'] },
      { cat: 'earrings', name: 'Brass hoop earrings', looks: 'small brass hoop earrings', tags: ['metal'] },
      { cat: 'bracelet', name: 'Beaded bracelet', looks: 'a bracelet of small polished stone beads', tags: ['crystal'], from: ['wreck', 'distress', 'pirates'] },
      { cat: 'ring', name: 'Tarnished ring', looks: 'a tarnished silver ring with a tiny chip of stone', tags: ['metal'] },
      { cat: 'amulet', name: 'Crystal pendant', looks: 'a small clear crystal pendant on a thin chain', tags: ['crystal'], depth: 1 },
      { cat: 'gloves', name: 'Padded work gloves', looks: 'worn padded work gloves', tags: ['leather'] },
      { cat: 'melee', name: "Raider's knife", looks: 'a heavy knife with a wrapped grip', tags: ['metal'], from: ['pirates'] },
      { cat: 'gun', name: 'Old service pistol', looks: 'an old scratched service pistol', tags: ['metal'], from: ['pirates', 'wreck'], depth: 1 },
      { cat: 'tool', name: 'Battered multi-wrench', looks: 'a battered multi-wrench', tags: ['metal'], from: ['wreck', 'debris'] },
    ],
    adultThings: [   // with 18+ on only; never from a debris field
      { cat: 'bra', name: 'Black lace bra', looks: 'a black lace bra', tags: ['lace'] },
      { cat: 'panties', name: 'Black lace panties', looks: 'black lace panties', tags: ['lace'] },
      { cat: 'lingerie', name: 'Red satin lingerie set', looks: 'a red satin lingerie set: bra and panties', tags: ['silk'] },
      { cat: 'nightwear', name: 'Short satin nightie', looks: 'a short pale pink satin nightie', tags: ['silk'] },
      { cat: 'legwear', name: 'Fishnet stockings', looks: 'black fishnet stockings', tags: ['revealing'] },
    ],
    kits: ['medkit', 'stim', 'grenade'],
  };
  // one ready-made find, or null; { def, qty, name } when kept, { …, left: true } when the locker is full
  function foundThing(state, source, depth) {
    const rnd = () => roll(state), L = LOOT[source] || { cond: [50, 100] };
    const full = lockerUsed(state) >= STORE.captainMax;
    if (source !== 'distress' && rnd() < FOUND.kit) {
      const def = 'kit.' + FOUND.kits[Math.floor(rnd() * FOUND.kits.length)];
      if (full) { toPile(state, def, 1, { origin: 'found', owner: 'captain' }); return { def, qty: 1, left: true }; }
      addItem(state, def, 1, { origin: 'found', owner: 'captain' });
      return { def, qty: 1 };
    }
    const adult = !!(state.companion && state.companion.settings && state.companion.settings.adult) && source !== 'debris' && rnd() < FOUND.adult;
    const pool = (adult ? FOUND.adultThings : FOUND.things).filter(t => (!t.from || t.from.includes(source)) && (t.depth || 0) <= depth
      && !(noWoman(state) && (FEM.cats.includes(t.cat) || FEM.words.test(t.name + ' ' + t.looks))));
    if (!pool.length) return null;
    const t = pool[Math.floor(rnd() * pool.length)], C = CRAFT.cats[t.cat];
    const qr = rnd(), q = lootQ(qr, L.cond[0] + Math.floor(rnd() * (L.cond[1] - L.cond[0] + 1)));
    const rr = mulberry32(hash32(state.seed, 'rare', state.rng || 0)), tier = tierOf(depth);   // 0.17.4: own stream, the old rolls stay as they were
    const rarity = C.slot ? rollRarity(rr, depth) : 0, props = rarity ? rollProps(rr, t.cat, rarity, tier) : null;
    const value = Math.max(3, Math.round((FOUND.value[0] + rnd() * (FOUND.value[1] - FOUND.value[0]) + depth * 2) * [0, 0.7, 1, 1.3][q] * (1 + RARE.value * rarity) * (1 + RARE.tierValue * (tier - 1))));
    const def = 'craft.' + t.cat;
    const desc = source === 'pirates' ? 'Taken from a pirate ship.' : source === 'distress' ? 'Given by the crew you helped.' : 'Found in a wreck.';
    const extra = Object.assign({ unique: true, origin: 'found', owner: 'captain', q, rarity, tier, value, name: t.name, desc, looks: t.looks,
      tags: C.tags.concat(t.tags), named: true, en: { name: t.name, desc, looks: t.looks } }, props ? { props } : {});
    if (full) { toPile(state, def, 1, extra); return { def, qty: 1, name: t.name, left: true }; }
    const it = addItem(state, def, 1, extra);
    if (rarity >= RARE.react && it) prog(state).news.push({ type: 'rareThing', id: it.id, name: t.name, rarity: RARITY[rarity], tier: TIER.names[tier - 1],
      stats: statsText(itemStats(it)), fact: `We found a ${RARITY[rarity]} ${t.name} out there.` });
    return { def, qty: 1, name: t.name, rarity };
  }
  // 0.15.3: condition folded into quality — a find in poor shape (the source's wear roll under WORN_Q) is a step rougher
  const WORN_Q = 75;
  const lootQ = (qr, wear) => Math.max(1, (qr < LOOT_Q[0] ? 1 : qr < LOOT_Q[1] ? 2 : 3) - (wear < WORN_Q ? 1 : 0));
  // 0.17.4: a thing found in the depths — a tier from where it was found (home T1, then a step every LOOT_TIER sectors),
  // a rarity rolled on its own stream (deeper → rarer), and one random property per rarity step, from what its kind can carry.
  // Only the code rolls it; she hears of a rare one (news rareThing).
  const LOOT_TIER = 3;
  const tierOf = depth => depth <= 0 ? 1 : Math.min(5, 1 + Math.ceil(depth / LOOT_TIER));
  const RARE = { up: [0.25, 0.05, 0.6], rare: [0.05, 0.025], epic: [0.008, 0.01, 3], legend: [0.004, 7], react: 2, value: 0.5, tierValue: 0.25, chanceDepth: 0.1, chanceMax: 2, scrap: 1 };
  function rollRarity(rnd, depth) {
    const d = Math.max(0, depth), r = rnd();
    const odds = [d >= RARE.legend[1] ? RARE.legend[0] * d : 0, d >= RARE.epic[2] ? RARE.epic[0] + RARE.epic[1] * d : 0, RARE.rare[0] + RARE.rare[1] * d, Math.min(RARE.up[2], RARE.up[0] + RARE.up[1] * d)];
    let acc = 0;
    for (let i = 0; i < odds.length; i++) { acc += odds[i]; if (r < acc) return 4 - i; }
    return 0;
  }
  const PROP_POOL = ['speechcraft', 'dodge'];   // a kind that carries no stats of its own (a top, a dress) can still have a lucky property
  function rollProps(rnd, cat, rarity, tier) {
    const C = CRAFT.cats[cat] || {}, pool = C.takes && C.takes.length ? C.takes : PROP_POOL, out = {};
    for (let i = 0; i < rarity; i++) {
      const k = pool[Math.floor(rnd() * pool.length)];
      const v = STAT[k] ? (k === 'air' ? 3 : 1) * (1 + Math.floor(tier / 2)) : Math.round(2 + tier * 1.5 * (0.7 + rnd() * 0.6));
      out[k] = (out[k] || 0) + v;
    }
    return out;
  }
  // Roll the finds of one source into the ship (hold / locker by template). What does not fit stays behind, and says so.
  function rollLoot(state, source, depth, picksScale) {
    const L = LOOT[source], rnd = () => roll(state), found = [], left = [];
    const pool = L.items.filter(x => (x.depth || 0) <= depth);
    const picks = Math.max(1, Math.round((L.picks[0] + Math.floor(rnd() * (L.picks[1] - L.picks[0] + 1)) + (depth >= 2 ? 1 : 0)) * (picksScale || 1)));
    for (let i = 0; i < picks; i++) {
      const total = pool.reduce((t, x) => t + x.w, 0);
      let r = rnd() * total, e = pool[0];
      for (const x of pool) { r -= x.w; if (r < 0) { e = x; break; } }
      const n = e.n[0] + Math.floor(rnd() * (e.n[1] - e.n[0] + 1));
      const qr = rnd(), q = lootQ(qr, L.cond[0] + Math.floor(rnd() * (L.cond[1] - L.cond[0] + 1)));
      const D = ITEM_DEFS[e.def];
      const room = D.store === 'hold' ? (D.mass ? Math.floor((state.ship.cargoMax - cargoUsed(state)) / D.mass) : n) : STORE.captainMax - lockerUsed(state);
      const take = Math.max(0, Math.min(n, room));
      if (take) addItem(state, e.def, take, { origin: 'found', q });
      if (take) found.push({ def: e.def, qty: take });
      if (n - take) { left.push({ def: e.def, qty: n - take }); toPile(state, e.def, n - take, { origin: 'found', q }); }   // 0.19.4: it waits on the spot
    }
    const fc = FOUND.chance[source];   // 0.14.10: sometimes a ready-made thing
    const fm = foundModule(state, source, depth); if (fm) (fm.left ? left : found).push({ def: fm.def, qty: 1, name: fm.name });   // 0.17.4b
    if (fc && rnd() < fc * Math.min(1.5, picksScale || 1) * Math.min(RARE.chanceMax, 1 + RARE.chanceDepth * Math.max(0, depth))) { const t = foundThing(state, source, depth); if (t) (t.left ? left : found).push({ def: t.def, qty: 1, name: t.name }); }
    return { found: mergeFinds(found), left: mergeFinds(left) };
  }
  // a find by template merges with the same template; a unique thing (0.14.10) keeps its own name
  function mergeFinds(list) { const m = {}; for (const f of list) { const k = f.def + '|' + (f.name || ''); if (m[k]) m[k].qty += f.qty; else m[k] = Object.assign({}, f); } return Object.values(m); }
  const findName = f => f.name || ITEM_DEFS[f.def].name;
  const findsText = list => list.map(f => `${findName(f)} ×${f.qty}`).join(', ');
  function lootLines(res, loot) {
    if (loot.found.length) res.lines.push(`Found: ${findsText(loot.found)}.`);
    if (loot.left.length) res.lines.push(`No room aboard: ${findsText(loot.left)} wait here. Make room and take them before you fly on.`);
    res.loot = (res.loot || []).concat(loot.found);
  }

  // ---------- 0.6.2: wear — crates in the hold take knocks (ore is rock; the locker and her things are safe) ----------
  function wearHold(state, stacks, dmg) {
    const goods = items(state).filter(x => x.owner === 'ship' && !(ITEM_DEFS[x.def] || {}).ore);
    const hit = [];
    for (let i = 0; i < stacks && goods.length; i++) {
      const it = goods.splice(Math.floor(roll(state) * goods.length), 1)[0];
      const d = dmg[0] + Math.floor(roll(state) * (dmg[1] - dmg[0] + 1));
      if (d >= WEAR.knock && (it.q || 2) > 1) { it.q = (it.q || 2) - 1; hit.push({ def: it.def, q: it.q }); }   // 0.15.3: a hard knock makes it a step rougher
    }
    // knocked stacks may now match others: put identical things back together
    const list = items(state), out = [];
    for (const it of list) { const same = it.owner !== 'her' && !it.unique && out.find(x => !x.unique && stackKey(x) === stackKey(it)); if (same) same.qty += it.qty; else out.push(it); }
    state.items = out;
    return hit;
  }
  const WEAR = { hazard: { stacks: 1, dmg: [8, 20] }, fight: { per: 15, dmg: [6, 18] }, knock: 14 };

  // ---------- 0.7.0: the workbench — honest craft ----------
  // The player puts 1-4 stacks on the bench and describes an idea in their own words. The model only maps the idea onto
  // one of these categories; the code checks the materials (by tags), rolls the dice when the work starts (fixed in the
  // save), spends game time, and makes the thing. The model then names and describes it from what it is made of.
  // need: [{ tags, mode: 'any' | 'all', n }] (tags null = anything); alt: another way to meet the need.
  const CRAFT = {
    max: 4, nameMax: 40, descMax: 160, looksMax: 280, picMax: 420,   // 0.19.1: a look from a picture is longer
    timeMul: 0.2,   // 0.18.12 (owner): a usual thing takes about half an hour on the game clock (a game second = 2.4 clock minutes)
    cats: {
      top:        { name: 'top',            kind: 'clothing',  slot: 'top',       dc: 11, time: 70, need: [{ tags: ['fabric', 'leather'], n: 2 }], tags: ['clothing'] },
      bottom:     { name: 'trousers or skirt', kind: 'clothing', slot: 'bottom',  dc: 11, time: 70, need: [{ tags: ['fabric', 'leather'], n: 2 }], tags: ['clothing'] },
      lingerie:   { name: 'lingerie',       kind: 'clothing',  slot: 'underwear', dc: 13, time: 70, need: [{ tags: ['fabric', 'soft'], mode: 'all', n: 1 }], tags: ['clothing', 'lingerie', 'explicit'], adult: true },
      shoes:      { name: 'shoes',          kind: 'clothing',  slot: 'feet',      dc: 12, time: 70, need: [{ tags: ['leather'], n: 1 }], alt: [{ tags: ['fabric'], n: 1 }, { tags: ['flexible'], n: 1 }], tags: ['clothing'], base: {}, takes: ['dodge'] },
      armor:      { name: 'armour patch',   kind: 'armor',     slot: 'suit',      dc: 13, time: 90, need: [{ tags: ['metal'], n: 1 }, { tags: ['flexible', 'fabric', 'leather'], n: 1 }], tags: ['armour', 'work'], base: { armor: 2 }, takes: ['armor', 'air', 'dodge'] },
      decor:      { name: 'decoration',     kind: 'decor',                        dc: 8,  time: 40, need: [{ tags: null, n: 1 }], tags: ['decor', 'cosy'] },   // 0.15.5: lamp, planter, sculpture folded in; the material decides (glowing, plant)
      other:      { name: 'other thing',    kind: 'other',                        dc: 8,  time: 40, need: [{ tags: null, n: 1 }], tags: [] },   // 0.15.5: what fits no category; never worn, no stats
      musicbox:   { name: 'music box',      kind: 'gadget',                       dc: 13, time: 80, need: [{ tags: ['tech'], n: 1 }, { tags: ['metal'], n: 1 }], tags: ['music', 'tech'] },
      droneparts: { name: 'drone part',     kind: 'gadget',                       dc: 12, time: 80, need: [{ tags: ['tech'], n: 1 }, { tags: ['metal'], n: 1 }], tags: ['tech', 'drone'] },
      treat:      { name: 'treat',          kind: 'consumable',                   dc: 8,  time: 40, need: [{ tags: ['food'], n: 1 }], tags: ['food'] },
      // 0.12.1: gear — what it can give comes from its materials (TAG_STAT), only in the stats its kind takes
      melee:      { name: 'melee weapon',   kind: 'weapon',    slot: 'weapon',    dc: 13, time: 90,  need: [{ tags: ['metal'], n: 1 }, { tags: ['leather', 'flexible', 'fabric'], n: 1 }], tags: ['weapon', 'melee'], base: { power: 3 }, takes: ['power', 'combat'] },
      gun:        { name: 'gun',            kind: 'weapon',    slot: 'weapon',    dc: 15, time: 120, need: [{ tags: ['metal'], n: 1 }, { tags: ['tech'], n: 1 }], tags: ['weapon', 'gun'], base: { power: 3, combat: 5 }, takes: ['power', 'combat'] },
      shield:     { name: 'shield',         kind: 'armor',     slot: 'offhand',   dc: 12, time: 80,  need: [{ tags: ['metal'], n: 2 }], tags: ['shield', 'sturdy'], base: { armor: 3 }, takes: ['armor', 'dodge'] },
      helmet:     { name: 'helmet',         kind: 'armor',     slot: 'helmet',    dc: 12, time: 70,  need: [{ tags: ['metal'], n: 1 }, { tags: ['flexible', 'fabric'], n: 1 }], tags: ['helmet', 'work'], base: { armor: 1, air: 5 }, takes: ['armor', 'air', 'survey'] },
      gloves:     { name: 'gloves',         kind: 'armor',     slot: 'hands',     dc: 11, time: 60,  need: [{ tags: ['leather', 'fabric', 'flexible'], n: 1 }], tags: ['gloves', 'work'], base: {}, takes: ['dodge', 'armor', 'survey', 'engineering'] },
      pack:       { name: 'pack',           kind: 'armor',     slot: 'back',      dc: 12, time: 80,  need: [{ tags: ['fabric', 'leather', 'flexible'], n: 2 }], tags: ['pack', 'work'], base: { air: 5 }, takes: ['air', 'armor', 'piloting'] },
      ring:       { name: 'ring or implant', kind: 'accessory', slot: 'ring',   dc: 13, time: 60,  need: [{ tags: ['metal', 'crystal', 'gem'], n: 1 }], tags: ['jewellery', 'ring'], base: { combat: 5 }, takes: ['combat', 'survey', 'piloting', 'speechcraft', 'engineering'] },
      amulet:     { name: 'amulet',         kind: 'accessory', slot: 'neck',      dc: 12, time: 60,  need: [{ tags: ['crystal', 'gem', 'metal'], n: 1 }], tags: ['jewellery', 'amulet'], base: { survey: 2 }, takes: ['survey', 'speechcraft', 'piloting', 'combat'] },
      tool:       { name: 'tool',           kind: 'gadget',    slot: 'tool',      dc: 12, time: 80,  need: [{ tags: ['metal'], n: 1 }, { tags: ['tech'], n: 1 }], tags: ['tool', 'work'], base: { survey: 3, engineering: 3 }, takes: ['survey', 'engineering', 'power'] },
      belt:       { name: 'belt',           kind: 'armor',     slot: 'belt',      dc: 10, time: 50,  need: [{ tags: ['leather', 'fabric'], n: 1 }], tags: ['belt', 'work'], base: {}, takes: ['dodge', 'survey', 'engineering'], pockets: 3 },
      // 0.14.1 (owner 05.12): one category per slot, as in life; a dress always takes top and bottom
      bra:        { name: 'bra',            kind: 'clothing',  slot: 'bra',       dc: 12, time: 60, need: [{ tags: ['fabric', 'soft'], n: 1 }], tags: ['clothing', 'underwear'] },
      panties:    { name: 'panties',        kind: 'clothing',  slot: 'panties',   dc: 11, time: 50, need: [{ tags: ['fabric', 'soft'], n: 1 }], tags: ['clothing', 'underwear'] },
      legwear:    { name: 'stockings or tights', kind: 'clothing', slot: 'legs',  dc: 11, time: 50, need: [{ tags: ['fabric', 'soft'], n: 1 }], tags: ['clothing', 'legwear'] },
      dress:      { name: 'dress',          kind: 'clothing',  slot: 'top', slots: ['top', 'bottom'], dc: 12, time: 90, need: [{ tags: ['fabric', 'soft', 'leather'], n: 2 }], tags: ['clothing', 'dress'] },
      outerwear:  { name: 'jacket or coat', kind: 'clothing',  slot: 'outer',     dc: 12, time: 90, need: [{ tags: ['fabric', 'leather'], n: 2 }], tags: ['clothing', 'outer'], base: {}, takes: ['armor', 'air'] },
      headwear:   { name: 'headwear',       kind: 'clothing',  slot: 'head',      dc: 10, time: 50, need: [{ tags: ['fabric', 'leather', 'metal', 'crystal'], n: 1 }], tags: ['clothing', 'headwear'], base: {}, takes: ['survey'] },
      earrings:   { name: 'earrings',       kind: 'accessory', slot: 'ears',      dc: 12, time: 50, need: [{ tags: ['crystal', 'metal', 'gem'], n: 1 }], tags: ['jewellery', 'earrings'], base: {}, takes: ['survey', 'speechcraft', 'combat'] },
      bracelet:   { name: 'bracelet',       kind: 'accessory', slot: 'wrist',     dc: 11, time: 50, need: [{ tags: ['crystal', 'metal', 'gem', 'leather'], n: 1 }], tags: ['jewellery', 'bracelet'], base: {}, takes: ['combat', 'speechcraft', 'survey'] },
      piercing:   { name: 'piercing',       kind: 'accessory', slot: 'piercing',  dc: 12, time: 40, need: [{ tags: ['metal', 'crystal', 'gem'], n: 1 }], tags: ['jewellery', 'piercing'], base: {}, takes: ['survey', 'combat'] },
      nipplepierce:   { name: 'nipple piercing', kind: 'accessory', slot: 'nipples', dc: 12, time: 40, need: [{ tags: ['metal', 'crystal', 'gem'], n: 1 }], tags: ['jewellery', 'piercing', 'explicit', 'intimate'], adult: true },
      intimatepierce: { name: 'intimate piercing', kind: 'accessory', slot: 'intimate', dc: 13, time: 40, need: [{ tags: ['metal', 'crystal', 'gem'], n: 1 }], tags: ['jewellery', 'piercing', 'explicit', 'intimate'], adult: true },
      // 0.8.1, 18+ only
      nightwear:  { name: 'nightwear',      kind: 'clothing',  slot: 'top',       dc: 12, time: 70, need: [{ tags: ['fabric', 'soft'], mode: 'all', n: 2 }], tags: ['clothing', 'nightwear', 'romantic', 'explicit'], adult: true },
      toy:        { name: 'intimate toy',   kind: 'toy',                          dc: 12, time: 60, need: [{ tags: ['soft', 'flexible'], n: 1 }], alt: [{ tags: ['leather'], n: 1 }], tags: ['toy', 'explicit', 'intimate'], adult: true },
    },
    partial: 3, valueByQ: [0, 0.7, 0.9, 1.15], recent: 5,
    // style words the model may add from the idea; what a thing is made of and can do comes only from materials and category
    styles: ['romantic', 'warm', 'cute', 'elegant', 'sturdy', 'cosy', 'playful', 'simple', 'bold', 'work'],
    adultStyles: ['revealing', 'sexy'],   // 0.8.1: only with 18+ on; they also mark the thing explicit
  };
  for (const [k, C] of Object.entries(CRAFT.cats)) ITEM_DEFS['craft.' + k] = { kind: C.kind, name: C.name, desc: null, tags: C.tags.slice(), rarity: 0, mass: 0, value: 1, store: 'captain', craft: k, adult: !!C.adult };
  // ---------- 0.12.0: one rule for every risky thing, and the captain's skills 1-100 ----------
  // d20 + skill/10 + gear + circumstances vs a difficulty; five grades: crit (a natural 20), success, partial (short by 1-3:
  // it works, at a price), fail, fumble (a natural 1: it fails and something goes worse). A skill grows by use under risk
  // (a sure thing teaches nothing; the harder it was, the more it teaches), with a cap per game day; perks at 25/50/75/100.
  // 0.15.1 (the big shake-up): eight skills became five, each counting in the ship fight, on foot and outside fights
  const SKILL = {
    list: ['piloting', 'combat', 'engineering', 'survey', 'speechcraft'],
    names: { piloting: 'Piloting', combat: 'Combat', engineering: 'Engineering', survey: 'Survey', speechcraft: 'Speechcraft' },
    what: { piloting: 'flying, fuel, a nebula or debris, maneuvers and escapes in a ship fight, footwork in a fight on foot',
      combat: "the ship's guns, guns and blades on foot, forcing doors",
      engineering: 'the workbench, repairs (cheaper at a station, the patch and her repairs in a ship fight), wrecks, consoles, medkits and grenades',
      survey: 'sensors, scans and signatures, reading the rock while drilling, weak spots in a fight (more criticals)',
      speechcraft: 'prices and contracts, talking pirates down, a lair toll, demanding surrender on foot' },
    start: 5, max: 100, per: 10, fromPast: 40,   // a new captain starts at 5; an older save starts from its history, at most 40
    partial: 3, dayCap: 3,                       // levels per skill per game day
    need: v => 10 + v,                           // practice points for the next level
    sure: 0.95,                                  // a check this likely teaches nothing
    tiers: [25, 50, 75, 100],
    // a save from before 0.15.1: which old skills make a new one (the higher, plus a quarter of what the lower learnt)
    merged: { piloting: ['piloting'], combat: ['shooting', 'melee'], engineering: ['craft', 'tech'], survey: ['mining', 'perception'], speechcraft: ['trade'] },
    oldPerk: { marksman: 'killer', brawler: 'killer', bargain: 'haggler', ledger: 'broker' },
    critEdge: 40,                                // Combat crits one number earlier per this much Survey (reading where they are open)
    footwork: 25,                                // +1 dodge on foot per this much Piloting
    hands: 20,                                   // +1 to her repairs per this much Engineering; the patch and overcharge grow too
  };
  const PERK = {
    focus:    { name: 'Focus', desc: '+2 to every roll of this skill' },
    keen:     { name: 'Keen', desc: 'a natural 19 is a critical too' },
    steady:   { name: 'Steady', desc: 'a natural 1 is only a failure, never a disaster' },
    second:   { name: 'Second wind', desc: 'once a game day, a failed roll of this skill is rolled again' },
    rich:     { name: 'Rich cuts', desc: 'now and then a drill cycle gives one more unit (1 in 4)' },
    thrifty:  { name: 'Light hand', desc: 'flights burn 10% less fuel' },
    haggler:  { name: 'Haggler', desc: 'stations pay 5% more for what you sell, and things cost you 8% less' },
    broker:   { name: 'Broker', desc: 'contracts pay 10% more, and fines for failed ones are halved' },
    quick:    { name: 'Quick hands', desc: 'the workbench takes a quarter less time' },
    careful:  { name: 'Careful', desc: 'damage from wrecks and debris picking is halved' },
    farsight: { name: 'Far sight', desc: 'sensors see 15% farther' },
    killer:   { name: 'Killer instinct', desc: 'your shots and strikes do 2 more damage' },
  };
  const PERK_POOL = {
    piloting: ['focus', 'keen', 'steady', 'second', 'thrifty'], combat: ['focus', 'keen', 'steady', 'second', 'killer'],
    engineering: ['focus', 'keen', 'steady', 'second', 'quick', 'careful'], survey: ['focus', 'keen', 'steady', 'second', 'rich', 'farsight'],
    speechcraft: ['focus', 'keen', 'steady', 'second', 'haggler', 'broker'],
  };
  const OUTCOME_WORD = { crit: 'critical success', success: 'success', partial: 'partial success', fail: 'failure', fumble: 'critical failure' };
  function prog(state) {
    if (!state.prog) {
      const st = state.stats || {}, old = state.skills && state.skills.craft ? state.skills.craft.xp || 0 : 0;
      const mem = Object.values(state.pois || {});
      const from = n => Math.max(SKILL.start, Math.min(SKILL.fromPast, SKILL.start + Math.floor(n)));
      state.prog = { lv: {
        survey: from(Math.max(Math.sqrt(st.mined || 0) * 1.5, mem.filter(m => m.found != null).length * 2)), piloting: from(Math.sqrt(st.trips || 0) * 3), speechcraft: from(Math.sqrt((st.earned || 0) / 50)),
        engineering: from(Math.max(Math.sqrt(old) * 1.5, mem.reduce((t, m) => t + Object.keys(m.taken || {}).length, 0) * 4)),
      }, xp: {}, day: -1, today: {}, perks: {}, second: {}, news: [], v15: true };
    }
    const P = state.prog;
    if (!P.v15) mergeSkills(P);
    for (const k of SKILL.list) { if (!P.lv[k]) P.lv[k] = SKILL.start; if (P.xp[k] == null) P.xp[k] = 0; if (!P.perks[k]) P.perks[k] = []; }
    if (!P.news) P.news = [];
    return P;
  }
  // 0.15.1: a save with the eight old skills — each new one takes the higher of its old ones plus a quarter of what the lower had
  // learnt past the start; knacks move with them (a merged knack once); nothing learnt is lost
  function mergeSkills(P) {
    const old = P.lv || {};
    if (SKILL.list.every(k => old[k] != null) && !Object.keys(old).some(k => !SKILL.list.includes(k))) { P.v15 = true; return; }
    const lv = {}, xp = {}, perks = {}, sum = {};
    for (const [k, from] of Object.entries(SKILL.merged)) {
      const lvs = from.map(o => old[o] != null ? old[o] : SKILL.start).sort((a, b) => b - a);
      lv[k] = Math.min(SKILL.max, lvs[0] + (lvs[1] != null ? Math.floor(Math.max(0, lvs[1] - SKILL.start) / 4) : 0));
      if (old[k] != null && !from.includes(k)) lv[k] = Math.max(lv[k], old[k]);
      const top = from.find(o => (old[o] != null ? old[o] : SKILL.start) === lvs[0]);
      xp[k] = Math.min((P.xp || {})[top] || 0, SKILL.need(lv[k]) - 1);
      perks[k] = [];
      for (const o of from) for (const x of ((P.perks || {})[o] || [])) { const y = SKILL.oldPerk[x] || x; if (PERK[y] && !perks[k].includes(y)) perks[k].push(y); }
      sum[k] = from.reduce((t, o) => t + (((P.sum || {})[o]) || 0), 0);
    }
    P.lv = lv; P.xp = xp; P.perks = perks; P.sum = sum; P.today = {}; P.second = {}; P.v15 = true;
  }
  const skillLv = (state, k) => prog(state).lv[k];
  // 0.15.1: what the merged skills lend to other places
  const critAtOf = (state, k) => (hasPerk(state, k, 'keen') ? 19 : 20) - (k === 'combat' ? Math.min(2, Math.floor(skillEff(state, 'survey') / SKILL.critEdge)) : 0);
  const engHands = state => Math.floor(skillEff(state, 'engineering') / SKILL.hands);
  const footwork = state => Math.floor(skillEff(state, 'piloting') / SKILL.footwork);
  const speechMod = state => Math.floor((Math.min(SKILL.max, skillEff(state, 'speechcraft')) - SKILL.start) / SKILL.per);
  const haggleMul = state => 1 - 0.003 * (Math.min(SKILL.max, skillEff(state, 'speechcraft')) - SKILL.start);   // a toll: up to −28%
  const fuelPriceOf = state => CFG.fuelPrice * hullClass(state).upkeep;   // 0.17.0: upkeep by hull class
  const repairPrice = state => CFG.repairPrice * Math.pow(hullClass(state).upkeep, HULL.repairUp) * (1 - 0.003 * (Math.min(SKILL.max, skillEff(state, 'engineering')) - SKILL.start));   // up to −28%
  const hasPerk = (state, k, perk) => prog(state).perks[k].includes(perk);
  // the bonus a skill gives a roll: +1 per 10, and Focus
  function skillMods(state, k) {
    return [{ v: Math.floor(skillEff(state, k) / SKILL.per), label: 'skill' }].concat(hasPerk(state, k, 'focus') ? [{ v: 2, label: 'focus' }] : []);
  }
  function grade(d20, total, dc, critAt) {
    if (d20 >= critAt) return 'crit';
    if (d20 === 1) return 'fumble';
    return total >= dc ? 'success' : total >= dc - SKILL.partial ? 'partial' : 'fail';
  }
  // the odds, for the screen: success or better, and a partial
  function checkChance(state, k, dc, mods) {
    const all = skillMods(state, k).concat(mods || []), mod = all.reduce((t, m) => t + m.v, 0), critAt = critAtOf(state, k);
    let ok = 0, part = 0;
    for (let d = 1; d <= 20; d++) { const g = grade(d, d + mod, dc, critAt); if (g === 'crit' || g === 'success') ok++; else if (g === 'partial') part++; }
    return { ok: ok / 20, partial: part / 20, mod };
  }
  // A skill's day: the cap counts levels gained today.
  function skillDay(state) {
    const P = prog(state), day = Math.floor(state.time / REL.gameDay);
    if (P.day !== day) { P.day = day; P.today = {}; P.second = {}; }
    return P;
  }
  // Practice: points toward the next level (capped per game day); news of a new level and a perk to choose go to the queue.
  function practice(state, k, pts) {
    const P = skillDay(state);
    if (!(pts > 0) || P.lv[k] >= SKILL.max || (P.today[k] || 0) >= SKILL.dayCap) return 0;
    P.xp[k] += pts;
    if (!P.sum) P.sum = {};
    P.sum[k] = (P.sum[k] || 0) + pts;   // all practice ever, for the record
    let ups = 0;
    while (P.xp[k] >= SKILL.need(P.lv[k]) && P.lv[k] < SKILL.max && (P.today[k] || 0) < SKILL.dayCap) {
      P.xp[k] -= SKILL.need(P.lv[k]); P.lv[k]++; P.today[k] = (P.today[k] || 0) + 1; ups++;
      const tier = SKILL.tiers.includes(P.lv[k]);
      P.news.push({ type: 'skillUp', skill: k, name: SKILL.names[k], lv: P.lv[k], tier, perk: tier && perkOffer(state, k).length > 0 });
    }
    if ((P.today[k] || 0) >= SKILL.dayCap || P.lv[k] >= SKILL.max) P.xp[k] = Math.min(P.xp[k], SKILL.need(P.lv[k]) - 1);
    return ups;
  }
  // The one roll. Fixed where it is made (the RNG is in the save). o: { what, xpMul, noXp }.
  function check(state, k, dc, mods, o) {
    o = o || {};
    const all = skillMods(state, k).concat((mods || []).filter(m => m && m.v)), mod = all.reduce((t, m) => t + m.v, 0);
    const critAt = critAtOf(state, k), P = skillDay(state);
    const chance = checkChance(state, k, dc, mods).ok;
    let d20 = 1 + Math.floor(roll(state) * 20), outcome = grade(d20, d20 + mod, dc, critAt), first = null;
    if ((outcome === 'fail' || outcome === 'fumble') && hasPerk(state, k, 'second') && !P.second[k]) {
      P.second[k] = true; first = d20;
      d20 = 1 + Math.floor(roll(state) * 20); outcome = grade(d20, d20 + mod, dc, critAt);
    }
    if (outcome === 'fumble' && hasPerk(state, k, 'steady')) outcome = 'fail';
    const lv = P.lv[k];
    if (!o.noXp) learnFrom(state, k, chance, outcome, o.xpMul);
    const total = d20 + mod, sign = v => (v < 0 ? ' − ' : ' + ') + Math.abs(v);
    const line = `🎲 ${SKILL.names[k]} ${lv}: ${first != null ? `${first} → ` : ''}${d20}${all.filter(m => m.v).map(m => `${sign(m.v)} (${m.label})`).join('')} = ${String(total).replace('-', '−')} vs ${dc} — ${OUTCOME_WORD[outcome]}`;
    return { skill: k, lv, d20, first, mods: all, mod, total, dc, outcome, chance, line, what: o.what || null };
  }
  // what a roll teaches: a sure thing nothing, a hard one more; a failure still teaches half
  function learnFrom(state, k, chance, outcome, xpMul) {
    if (chance >= SKILL.sure) return 0;
    const base = 3 + Math.round(9 * (1 - chance)), got = outcome === 'crit' || outcome === 'success' ? 1 : outcome === 'partial' ? 0.75 : 0.5;
    return practice(state, k, base * got * (xpMul == null ? 1 : xpMul));
  }
  // the odds of a bare d20 roll (no state): success or better, and a partial
  function d20Odds(mod, dc, critAt) {
    let ok = 0, part = 0;
    for (let d = 1; d <= 20; d++) { const g = grade(d, d + mod, dc, critAt || 20); if (g === 'crit' || g === 'success') ok++; else if (g === 'partial') part++; }
    return { ok: ok / 20, partial: part / 20 };
  }
  const passed = c => c.outcome === 'crit' || c.outcome === 'success';
  // a chance of a bad thing, said as a difficulty: at +0 the odds of a miss stay what they were
  const dcFor = p => Math.max(1, Math.round(1 + 20 * p));
  function perkOffer(state, k) {
    const P = prog(state), owed = SKILL.tiers.filter(t => P.lv[k] >= t).length;
    if (P.perks[k].length >= owed) return [];
    const left = PERK_POOL[k].filter(x => !P.perks[k].includes(x));
    const r = mulberry32(hash32(state.seed, 'perk', k, P.perks[k].length));
    const pick = [];
    while (pick.length < Math.min(2, left.length)) { const x = left[Math.floor(r() * left.length)]; if (!pick.includes(x)) pick.push(x); }
    return pick;
  }
  function takePerk(state, k, perk) {
    if (!SKILL.list.includes(k)) return fail('Unknown skill.');
    if (!perkOffer(state, k).includes(perk)) return fail('That perk is not on offer.');
    prog(state).perks[k].push(perk);
    return { ok: true, events: [{ type: 'perkTaken', skill: k, skillName: SKILL.names[k], perk, name: PERK[perk].name, desc: PERK[perk].desc }] };
  }
  function skillsView(state) {
    const P = skillDay(state);
    return SKILL.list.map(k => ({ key: k, name: SKILL.names[k], what: SKILL.what[k], lv: P.lv[k], xp: Math.floor(P.xp[k]), need: SKILL.need(P.lv[k]),
      gear: skillEff(state, k) - P.lv[k], bonus: Math.floor(skillEff(state, k) / SKILL.per), capped: (P.today[k] || 0) >= SKILL.dayCap && P.lv[k] < SKILL.max,
      perks: P.perks[k].map(x => ({ key: x, name: PERK[x].name, desc: PERK[x].desc })),
      offer: perkOffer(state, k).map(x => ({ key: x, name: PERK[x].name, desc: PERK[x].desc })),
      next: SKILL.tiers.find(t => t > P.lv[k]) || null }));
  }
  function drainSkillNews(state) { const P = prog(state), out = P.news; P.news = []; return out; }
  function skills(state) { if (!state.skills) state.skills = { craft: { xp: 0, recent: [] } }; return state.skills; }
  function craftLevel(state) { return Math.floor(skillEff(state, 'engineering') / SKILL.per); }   // 0.12.0: from Craftsmanship
  const fitsNeed = (x, need) => !need.tags || (need.mode === 'all' ? need.tags.every(t => itemTagsOf(x).includes(t)) : need.tags.some(t => itemTagsOf(x).includes(t)));
  // Which units of the chosen stacks meet the category's needs. Every chosen stack not needed adds one unit as an accent.
  function matchCraft(state, catKey, stackIds) {
    const C = CRAFT.cats[catKey];
    const stacks = (stackIds || []).map(id => items(state).find(x => x.id === id && x.owner !== 'her' && x.def !== 'cargo.crate')).filter(Boolean);
    const tryNeeds = needs => {
      const left = new Map(stacks.map(x => [x.id, x.qty])), use = new Map(), missing = [];
      for (const need of needs) {
        let n = need.n;
        // prefer stacks not used yet, so two needs do not eat one stack when another fits
        for (const x of stacks.filter(x => fitsNeed(x, need)).sort((a, b) => (use.has(a.id) ? 1 : 0) - (use.has(b.id) ? 1 : 0))) {
          const k = Math.min(n, left.get(x.id)); if (!k) continue;
          left.set(x.id, left.get(x.id) - k); use.set(x.id, (use.get(x.id) || 0) + k); n -= k; if (!n) break;
        }
        if (n) missing.push({ tags: need.tags, mode: need.mode || 'any', n });
      }
      return { use, missing };
    };
    let r = tryNeeds(C.need);
    if (r.missing.length && C.alt) { const r2 = tryNeeds(C.alt); if (!r2.missing.length) r = r2; }
    if (!r.missing.length) for (const x of stacks) if (!r.use.has(x.id)) r.use.set(x.id, 1);   // accents
    return { stacks, use: [...r.use].map(([id, qty]) => ({ id, qty })), missing: r.missing };
  }
  // The whole plan the player sees before starting: needs, chance, time, what it will likely be.
  function craftPlanView(state, plan) {
    const C = CRAFT.cats[plan && plan.cat];
    if (!C) return { ok: false, reason: 'Not something the workbench can make.' };
    if (noWoman(state) && FEM.cats.includes(plan.cat)) return { ok: false, reason: 'No one aboard wears that.' };   // 0.17.8
    if (C.adult && !(state.companion && state.companion.settings && state.companion.settings.adult)) return { ok: false, reason: 'That needs adult content (18+) switched on.' };
    const m = matchCraft(state, plan.cat, plan.stackIds);
    if (!m.stacks.length) return { ok: false, reason: 'Put something on the bench first.' };
    if (m.stacks.length > CRAFT.max) return { ok: false, reason: `At most ${CRAFT.max} things on the bench.` };
    const used = m.use.map(u => ({ x: items(state).find(y => y.id === u.id), qty: u.qty }));
    const units = used.reduce((t, u) => t + u.qty, 0);
    const maxR = used.reduce((t, u) => Math.max(t, itemRarity(u.x)), 0);
    const atMax = used.reduce((t, u) => t + (itemRarity(u.x) === maxR ? u.qty : 0), 0);
    const rarity = units && atMax * 2 >= units ? maxR : Math.max(0, maxR - 1);
    const q = units ? Math.max(1, Math.min(3, Math.round(used.reduce((t, u) => t + (u.x.q || 2) * u.qty, 0) / units))) : 2;
    const matValue = used.reduce((t, u) => t + (u.x.unique ? (u.x.value || 1) : unitValue(u.x.def, u.x.q)) * u.qty, 0);
    const lvl = craftLevel(state), help = state.companion ? crewHelp(state) : 0;
    const extra = [{ v: help >= 0.6 ? 2 : help >= 0.3 ? 1 : 0, label: 'her help' }].filter(x => x.v);   // 0.12.0: the skill comes from Craftsmanship
    const mods = skillMods(state, 'engineering').concat(extra).filter(x => x.v);
    const dc = C.dc + 2 * Math.max(0, maxR - 1);
    const p = checkChance(state, 'engineering', dc, extra).ok * 20;
    const time = Math.round(C.time * CRAFT.timeMul * (1 - 0.004 * Math.min(SKILL.max, skillEff(state, 'engineering'))) * (hasPerk(state, 'engineering', 'quick') ? 0.75 : 1));
    const adultOn = !!(state.companion && state.companion.settings && state.companion.settings.adult);
    const style = (plan.tags || []).filter(t => CRAFT.styles.includes(t) || (adultOn && C.kind === 'clothing' && CRAFT.adultStyles.includes(t))).slice(0, 3);
    if (style.some(t => CRAFT.adultStyles.includes(t))) style.push('revealing', 'explicit');
    const tags = [...new Set(used.flatMap(u => itemTagsOf(u.x)).filter(t => t !== 'ore').concat(C.tags, style, ['handmade']))];
    const roomNeeded = !used.some(u => u.x.owner === 'captain' && u.qty === u.x.qty) && lockerUsed(state) >= STORE.captainMax;
    return { ok: !m.missing.length && !roomNeeded, reason: m.missing.length ? 'Missing materials.' : roomNeeded ? `Your locker is full (${STORE.captainMax} things).` : null,
      cat: plan.cat, catName: C.name, kind: C.kind, missing: m.missing, use: m.use.map(u => ({ id: u.id, qty: u.qty, name: itemName(items(state).find(y => y.id === u.id)) })),
      stats: statsText(itemStats({ def: 'craft.' + plan.cat, tags, q, rarity })),   // 0.12.1: what it will give at this quality
      dc, mods, extra, chance: p / 20, time, q, rarity, rarityName: RARITY[rarity], tags, value: Math.max(1, Math.round(matValue * CRAFT.valueByQ[q])), matValue: Math.round(matValue), level: lvl };
  }
  // 0.19.1: a picture of the thing (the album's id and the words read from it); it only shapes the name and the look
  // the model writes later; category, materials, roll and quality stay the game's
  function craftPic(p) {
    if (!p || typeof p !== 'object' || !/^sh[0-9a-f]{16}$/.test(String(p.id || ''))) return undefined;
    const desc = String(p.desc || '').replace(/\s+/g, ' ').trim().slice(0, CRAFT.picMax);
    return desc ? { id: p.id, desc } : undefined;
  }
  function startCraft(state, plan) {
    if (state.act) return fail('Busy: finish the current operation first.');
    if (state.encounter) return fail('Finish the encounter first.');
    const v = craftPlanView(state, plan);
    if (!v.ok) return fail(v.reason);
    // 0.12.0: the one roll (Craftsmanship); the same category again soon teaches less
    const same = skills(state).craft.recent.filter(k => k === v.cat).length;
    const ck = check(state, 'engineering', v.dc, v.extra, { xpMul: Math.pow(0.5, same) });
    const d20 = ck.d20, total = ck.total;
    const outcome = ck.outcome === 'fumble' ? 'fail' : ck.outcome;
    const q = Math.max(1, Math.min(3, v.q + (outcome === 'crit' ? 1 : outcome === 'partial' ? -1 : 0)));
    const duration = Math.max(4, Math.round(v.time * (0.85 + 0.3 * roll(state))));
    // the materials leave the inventory now; a failure gives part of them back
    const used = [];
    for (const u of v.use) {
      const x = items(state).find(y => y.id === u.id);
      used.push({ def: x.def, qty: u.qty, q: x.q, origin: x.origin, owner: x.owner, unique: x.unique ? Object.assign({}, x, { qty: 1 }) : null });
      x.qty -= u.qty;
    }
    state.items = items(state).filter(x => x.qty > 0);
    const job = { cat: v.cat, used, d20, first: ck.first, mods: ck.mods, total, dc: v.dc, outcome, q, rarity: v.rarity, tags: v.tags, value: Math.max(1, Math.round(v.matValue * CRAFT.valueByQ[q])),
      idea: String(plan.idea || '').replace(/\s+/g, ' ').slice(0, 200), help: v.mods.some(x => x.label === 'her help'), pic: craftPic(plan.pic) };
    state.act = { type: 'craft', elapsed: 0, duration, job };
    return { ok: true, events: [{ type: 'craftStart', cat: v.cat }] };
  }
  const CRAFT_WORD = { crit: 'a masterpiece', success: 'success', partial: 'it works, but rough', fail: 'failed' };
  function craftLine(job) {
    const sign = v => (v < 0 ? ' − ' : ' + ') + Math.abs(v);
    return `🛠 Craft (${CRAFT.cats[job.cat].name}): ${job.first != null ? `${job.first} → ` : ''}${job.d20}${job.mods.map(m => `${sign(m.v)} (${m.label})`).join('')} = ${job.total} vs ${job.dc} — ${CRAFT_WORD[job.outcome]}`;
  }
  function finishCraft(state, job) {
    const sk = skills(state).craft, C = CRAFT.cats[job.cat];
    sk.recent = sk.recent.concat(job.cat).slice(-CRAFT.recent);
    const events = [];
    if (job.outcome === 'fail') {
      // half of the units are spoilt (rounded up); the rest come back as they were
      let lose = Math.ceil(job.used.reduce((t, u) => t + u.qty, 0) / 2);
      const back = [];
      for (const u of job.used) { const k = Math.min(lose, u.qty); lose -= k; if (u.qty - k) back.push(Object.assign({}, u, { qty: u.qty - k })); }
      for (const u of back) {
        if (u.unique) { const it = Object.assign({}, u.unique); it.id = (state.itemSeq = (state.itemSeq || 0) + 1); items(state).push(it); }
        else addItem(state, u.def, u.qty, { q: u.q, origin: u.origin, owner: u.owner });
      }
      events.push({ type: 'crafted', outcome: 'fail', cat: job.cat, line: craftLine(job), returned: back.map(u => ({ def: u.def, qty: u.qty })) });
      return events;
    }
    const main = job.used.slice().sort((a, b) => b.qty - a.qty)[0];
    const it = addItem(state, 'craft.' + job.cat, 1, { unique: true, origin: 'crafted', owner: 'captain', q: job.q, rarity: job.rarity, tags: job.tags, value: job.value,
      name: `Handmade ${C.name}`, desc: `Made at the workbench from ${job.used.map(u => u.unique ? u.unique.name : ITEM_DEFS[u.def].name).join(', ')}.`, looks: null,
      madeBy: 'captain', helped: !!job.help, idea: job.idea, pic: job.pic, named: false, mainMat: main ? main.def : null, master: job.outcome === 'crit' || undefined });
    events.push({ type: 'crafted', outcome: job.outcome, cat: job.cat, itemId: it.id, line: craftLine(job), q: job.q, help: job.help });
    return events;
  }
  // The model's name, description and look for a crafted thing, after the UI has run them through the safety filter.
  function nameCrafted(state, itemId, r) {
    const it = items(state).find(x => x.id === itemId && x.unique);
    if (!it || !r) return fail('Unknown item.');
    const clean = (t, n) => String(t || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
    const name = clean(r.name, CRAFT.nameMax);
    if (!name) return fail('No name.');
    it.name = name; it.desc = clean(r.desc, CRAFT.descMax) || it.desc; it.looks = clean(r.looks, CRAFT.looksMax) || null; it.named = true;
    if (r.en) setItemEn(state, itemId, r.en);
    return { ok: true, events: [] };
  }
  // 0.13.22: a thing's English record { name, desc, looks }: what pictures and photos are drawn from; the screen keeps the words it was
  // made with. Things made before have none until one batch call fills it (itemsNeedEn); a thing in plain English needs none.
  function setItemEn(state, itemId, en) {
    const it = items(state).find(x => x.id === itemId && x.unique);
    if (!it || !en) return fail('Unknown item.');
    const clean = (t, n) => String(t || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
    const e = { name: clean(en.name, CRAFT.nameMax), desc: clean(en.desc, CRAFT.descMax), looks: clean(en.looks, CRAFT.looksMax) };
    if (!e.name && !e.looks) return fail('Nothing to keep.');
    it.en = e;
    return { ok: true, events: [] };
  }
  const NOT_EN = /[^\x00-\x7F‘’“”«»—–…·×é]/;
  function itemsNeedEn(state) {
    return items(state).filter(x => x.unique && x.named && !x.en && [x.name, x.desc, x.looks].some(t => t && NOT_EN.test(t)))
      .map(x => ({ id: x.id, name: x.name, desc: x.desc || '', looks: x.looks || '' }));
  }
  function craftView(state) {
    const a = state.act && state.act.type === 'craft' ? state.act : null;
    return { level: craftLevel(state), skill: skillLv(state, 'engineering'), xp: Math.round(((prog(state).sum || {}).engineering || 0) * 100) / 100, cats: Object.entries(CRAFT.cats).filter(([k, C]) => (!C.adult || (state.companion && state.companion.settings.adult)) && !(noWoman(state) && FEM.cats.includes(k))).map(([k, C]) => ({ key: k, name: C.name, kind: C.kind, need: C.need, alt: C.alt || null, dc: C.dc })),
      busy: a ? { cat: a.job.cat, catName: CRAFT.cats[a.job.cat].name, left: Math.ceil(a.duration - a.elapsed) } : null,
      bench: items(state).filter(x => x.owner !== 'her').map(x => ({ id: x.id, name: itemName(x), qty: x.qty, tags: itemTagsOf(x), rarity: itemRarity(x), owner: x.owner })) };
  }
  const TRADE = { makes: 0.8, needs: 1.25, stock: [3, 8], rareStock: [1, 2], restock: 600, giftSell: 0.5,
    always: { synthcloth: [1, 3] },   // 0.19.3: a little plain cloth at every station (dearer where it is not made): the workbench is never stuck
    quality: [0.6, 0.8, 1, 1.3, 1.7] };
  const OLD_COND = c => 0.3 + 0.7 * Math.max(0, Math.min(100, c)) / 100;   // the price of a pre-0.15.3 condition, for migration
  // A station's type comes from the seed: the home sector is always a mining station, so 0.5 runs stay as they were.
  function stationType(state, sectorId) {
    const id = sectorId == null ? state.sector : sectorId;
    if (id === 0) return 'mining';
    const r = mulberry32(hash32(state.seed, 'station', id))();
    return r < 0.3 ? 'mining' : r < 0.55 ? 'agri' : r < 0.8 ? 'tech' : 'hub';
  }
  const STORE = { captainMax: 20 };   // the captain's locker holds this many things (the hold is by mass: cargoMax)
  const OWNER_OF = { hold: 'ship', captain: 'captain' };

  function items(state) { if (!state.items) { state.items = []; state.itemSeq = state.itemSeq || 0; } return state.items; }
  const stackKey = i => i.unique ? 'u' + i.id : [i.def, i.owner, i.q, i.origin].join('|');
  // A crafted thing carries its own name, description, look, tags, rarity and value; a catalog thing takes them from ITEM_DEFS.
  function itemName(x) { return (x && x.name) || (ITEM_DEFS[x.def] || {}).name || x.def; }
  // 0.14.0: a thing worn as an intimate piercing is explicit whatever it was made as
  // 0.15.4 (shake-up): tags 21 → 18 — organic (dead) and ice (the ore key is used) go, energy folds into conductive
  const TAG_FOLD = { organic: null, ice: null, energy: 'conductive' };
  function foldTags(t) { return [...new Set((t || []).map(k => k in TAG_FOLD ? TAG_FOLD[k] : k).filter(Boolean))]; }
  function itemTagsOf(x) {
    const t = (x && x.tags) || (ITEM_DEFS[x.def] || {}).tags || [];
    return !t.includes('explicit') && slotsOf(x).some(sl => OUTFIT.intimate.includes(sl)) ? t.concat(['explicit', 'intimate']) : t;
  }
  function itemRarity(x) { return x && x.rarity != null ? x.rarity : (ITEM_DEFS[x.def] || {}).rarity || 0; }
  // Put things where they belong; identical things stack. Her things never stack (each has its own story).
  function addItem(state, def, qty, extra) {
    const D = ITEM_DEFS[def];
    qty = Math.floor(qty);
    if (!D || !(qty > 0)) return null;
    const it = Object.assign({ def, q: 2, origin: 'bought', owner: OWNER_OF[D.store] || 'captain' }, extra || {}, { qty });
    const list = items(state);
    const same = it.owner !== 'her' && !it.unique && list.find(x => !x.unique && stackKey(x) === stackKey(it));
    if (same) { same.qty += qty; return same; }
    it.id = (state.itemSeq = (state.itemSeq || 0) + 1);
    it.t = Math.floor(state.time);
    list.push(it);
    return it;
  }
  // Take up to qty of a template from an owner (the newest stacks last). Returns how many were taken.
  function takeItem(state, def, qty, owner) {
    let left = qty;
    const list = items(state);
    for (const it of list.filter(x => x.def === def && x.owner === owner)) {
      const n = Math.min(left, it.qty);
      it.qty -= n; left -= n;
      if (!left) break;
    }
    state.items = list.filter(x => x.qty > 0);
    return qty - left;
  }
  function countItem(state, def, owner) { return items(state).reduce((t, x) => t + (x.def === def && x.owner === owner ? x.qty : 0), 0); }
  function holdOre(state) { const m = {}; for (const k of ORE_KEYS) { const n = countItem(state, 'ore.' + k, 'ship'); if (n) m[k] = n; } return m; }
  function lockerUsed(state) { return items(state).reduce((t, x) => t + (x.owner === 'captain' && !x.mod ? x.qty : 0), 0); }   // 0.17.4b: spare modules have their own rack (MOD.spare)
  function itemTags(def) { return (ITEM_DEFS[def] && ITEM_DEFS[def].tags) || []; }
  // Her wish hooks name a kind of thing by its tag ("tag:music"): anything with that tag fits — a shop gift, a record
  // found in a wreck, later a crafted thing. (Before 0.6.2 the hooks were called "item:music"; saves are renamed.)
  function hookFits(hook, def) { return !!hook && hook.startsWith('tag:') && itemTags(def).includes(hook.slice(4)); }
  const renameHook = h => typeof h === 'string' && h.startsWith('item:') ? 'tag:' + h.slice(5) : h;
  // The inventory screen: three tabs, stacks with what matters to the player.
  function inventoryView(state) {
    const stack = x => {
      const D = ITEM_DEFS[x.def] || {};
      return { id: x.id, def: x.def, name: itemName(x), desc: x.desc || D.desc || null, looks: x.looks || null, kind: D.kind, qty: x.qty, q: x.q, origin: x.origin, tags: itemTagsOf(x),
        rarity: itemRarity(x), rarityName: RARITY[itemRarity(x)], tier: x.tier ? TIER.names[x.tier - 1] : null, scrap: x.owner === 'captain' && (slotOf(x) || x.mod) && !x.contract && !x.keepsake ? scrapOf(x) : 0, stats: x.mod ? [modText(x.mod)] : statsText(itemStats(x)), keepsake: !!x.keepsake, t: x.t || 0, crafted: !!x.unique && !x.contract, contract: x.contract || null, named: x.named !== false, placed: !!x.placed, decor: isDecor(x), other: (ITEM_DEFS[x.def] || {}).kind === 'other',
        value: D.ore ? price(state, D.ore) : itemPrice(state, x, 0), shop: D.shop || null, ore: D.ore || null, keep: D.ore ? keepOf(state, D.ore) : 0 };
    };
    const of = o => items(state).filter(x => x.owner === o).map(stack);
    return { hold: { used: cargoUsed(state), max: state.ship.cargoMax, stacks: of('ship') }, mine: { used: lockerUsed(state), max: STORE.captainMax, stacks: of('captain') }, hers: { stacks: of('her') } };
  }

  function cond(state) { const c = state.companion; if (!c.cond) c.cond = { energy: 80, stress: 15 }; return c.cond; }
  function clamp01(v) { return Math.max(0, Math.min(100, v)); }
  function stressAdd(state, d) { const k = cond(state); k.stress = clamp01(k.stress + d); }
  function energyAdd(state, d) {
    const k = cond(state);
    k.energy = clamp01(k.energy + d);
    const c = state.companion;
    if (c && c.injury && state.time < c.injury.until) k.energy = Math.min(k.energy, c.injury.tended ? ENC.tendedCap : ENC.injuryCap);   // hurt in a fight; 0.11.5: a tended wound lets her rest more
  }

  // How much her help counts right now: trust and energy help, stress hurts.
  function crewHelp(state) {
    const r = state.companion.rel, k = cond(state);
    const h = (r.trust / 100) * 0.7 + (k.energy / 100) * 0.3 - k.stress / 200 + droneBonus(state) + (state.together && state.together.projects && state.together.projects.drone && state.together.projects.drone.done ? 0.03 : 0) + (state.together ? herDroneLevel(state) * HER_SKILL.helpPerLevel : 0) + (state.wardrobe && wears(state, 'her', 'work') ? GEAR.herWorkHelp : 0);
    return Math.max(0, Math.min(1, h));
  }
  // 0.7.1: drone parts the captain made and gave her are fitted to her drones: a little more help (capped)
  function droneBonus(state) {
    return Math.min(GIFTS.droneCap, items(state).filter(x => x.owner === 'her' && x.def === 'craft.droneparts').reduce((t, x) => t + GIFTS.dronePerQ * (x.q || 2), 0));
  }
  function crewEffects(state) {
    const h = crewHelp(state);
    return { help: Math.round(h * 100), hazardCut: Math.round(h * 60), bonusChance: h >= 0.6 ? 25 : 0 };
  }

  function buyItem(state, id) {
    const it = ITEMS[id];
    if (!it) return fail('Unknown item.');
    if (!docked(state)) return fail('Dock at a station to shop.');
    if (!STATIONS[stationType(state)].gifts.includes(id)) return fail('This station does not sell that.');
    if (state.credits < it.price) return fail(`Not enough credits (${it.price} needed).`);
    if (lockerUsed(state) >= STORE.captainMax) return fail(`Your locker is full (${STORE.captainMax} things).`);
    state.credits -= it.price;
    addItem(state, 'gift.' + id, 1, { origin: 'bought', owner: 'captain' });
    return { ok: true, events: [{ type: 'bought', item: id }] };
  }

  function giveItem(state, id) {
    const it = ITEMS[id];
    if (!it) return fail('Unknown item.');
    if (!countItem(state, 'gift.' + id, 'captain')) return fail(`You do not have ${it.name.toLowerCase()} aboard.`);
    const c = state.companion;
    if (!c.gifts) c.gifts = [];
    // something she asked for never counts as a stale repeat: it is what she wanted
    const wanted = (c.wants ? c.wants.active : []).some(w => w.kind === 'gift' || w.kind === 'calm' || hookFits(w.hook, 'gift.' + id));
    const same = wanted ? 0 : c.gifts.filter(g => g.item === id && state.time - g.t < GIFT_WINDOW).length;
    const mult = Math.pow(0.5, same);
    takeItem(state, 'gift.' + id, 1, 'captain');
    if (it.fx.energy) energyAdd(state, it.fx.energy * mult);
    if (it.fx.stress) stressAdd(state, it.fx.stress * mult);
    const giftCh = [];
    for (const k of REL_KEYS) if (it.fx[k]) { const b = c.rel[k]; c.rel[k] = clamp01(c.rel[k] + Math.round(it.fx[k] * mult)); if (c.rel[k] !== b) giftCh.push(`${k} +${c.rel[k] - b}`); }
    const giftLine = giftCh.length ? `${giftCh.join(', ')} (gift: ${it.name})` : null;
    c.gifts.push({ item: id, t: state.time, tags: [it.cat] });
    if (c.gifts.length > 40) c.gifts.splice(0, c.gifts.length - 40);
    if (it.kind === 'keepsake') addItem(state, 'gift.' + id, 1, { origin: 'given', owner: 'her', keepsake: true });   // hers now: cannot be sold
    updateStage(state);
    return { ok: true, events: [{ type: 'gift', item: id, name: it.name, tags: [it.cat], repeat: same, wanted, relLines: giftLine ? [giftLine] : [] }] };
  }

  // ---------- 0.7.1: giving any thing — handmade, found, a material ----------
  // What it means to her is computed from what it is: rarity, handmade, her interests (by tags), whether she asked for it,
  // how recently she got something like it, and the stage you are at. The daily cap holds. A thing too intimate for
  // the stage is given back (she may refuse a gift: owner's decision), and pushing it costs a little trust.
  const GIFTS = { aff: [1, 1, 2, 3, 4], stress: [5, 8, 12, 16, 22], handmade: 1, handmadeStress: 5, interest: 2, treatEnergy: 12,
    explicitFrom: 'close', handmadeIntimacyFrom: 'friends', dronePerQ: 0.02, droneCap: 0.08, plain: ['handmade', 'ore', 'decor', 'clothing', 'art'] };
  const tagFits = (hook, tags) => !!hook && hook.startsWith('tag:') && (tags || []).includes(hook.slice(4));
  // a want / promise / recent gift matched by a gift event: shop gifts by template, any thing by its tags
  const giftFits = (hook, e) => e.tags ? tagFits(hook, e.tags) : hookFits(hook, 'gift.' + e.item);
  function giveThing(state, itemId) {
    const it = items(state).find(x => x.id === itemId);
    if (!it || it.owner === 'her') return fail('Unknown item.');
    const D = ITEM_DEFS[it.def] || {};
    if (D.ore) return fail('Ore is for the market.');
    if (it.def === 'cargo.crate') return fail('A contract crate is not yours to give.');
    if (it.mod) return fail('A ship module is for the ship.');
    if (D.shop && !it.unique) return giveItem(state, D.shop);
    const c = state.companion, tags = itemTagsOf(it), name = itemName(it), rar = itemRarity(it);
    const stage = CHECK.stages.indexOf(c.stage || relStage(c.rel)), at = k => CHECK.stages.indexOf(k);
    const explicit = tags.includes('explicit');
    if (explicit && !(c.settings && c.settings.adult)) return fail('That needs adult content (18+) switched on.');
    if (!c.gifts) c.gifts = [];
    const lim = hitsLimit(state, it);
    if (lim) return { ok: true, events: [{ type: 'gift', itemId: it.id, name, tags, returned: true, limit: lim, relLines: [] }] };   // her limit: back, no harm done
    if (explicit && stage < at(GIFTS.explicitFrom)) {
      // too intimate for where you are: she gives it back; it is pressure, and it costs a little
      const d = lose(state, 'trust', 1);
      return { ok: true, events: [{ type: 'gift', itemId: it.id, name, tags, returned: true, relLines: d ? [`trust −${-d} (gift: ${name}, too intimate for now)`] : [] }] };
    }
    const handmade = tags.includes('handmade');
    const interest = interests(state).some(x => tagFits(x.hook, tags)) || hitsLike(state, it);
    const wanted = (c.wants ? c.wants.active : []).some(w => w.kind === 'gift' || w.kind === 'calm' || tagFits(w.hook, tags));
    const meaningful = tags.filter(t => !GIFTS.plain.includes(t));
    const same = wanted ? 0 : c.gifts.filter(g => state.time - g.t < GIFT_WINDOW && (g.tags || []).some(t => meaningful.includes(t))).length;
    const mult = Math.pow(0.5, same);
    // take it (one unit) from the captain
    let given;
    if (it.unique) { given = it; }
    else { it.qty -= 1; given = Object.assign({}, it, { qty: 1 }); state.items = items(state).filter(x => x.qty > 0); }
    const treat = D.kind === 'consumable' || (tags.includes('food') && !it.unique && D.kind === 'material');
    stressAdd(state, -(GIFTS.stress[rar] + (handmade ? GIFTS.handmadeStress : 0)) * mult);
    if (treat) energyAdd(state, GIFTS.treatEnergy * mult);
    const ch = [];
    const gain = (k, n) => { const d = n > 0 ? gainCapped(state, k, Math.max(1, Math.round(n * mult))) : 0; if (d) ch.push(`${k} +${d}`); };
    gain('affinity', GIFTS.aff[rar] + (handmade ? GIFTS.handmade : 0) + (interest ? GIFTS.interest : 0));
    if (handmade && stage >= at(GIFTS.handmadeIntimacyFrom)) gain('intimacy', 1);
    if (explicit) gain('intimacy', 1);
    const capped = !ch.length && limitTag(state, ['affinity']);
    if (treat) { if (it.unique) state.items = items(state).filter(x => x !== it); }   // eaten
    else if (it.unique) { it.owner = 'her'; it.keepsake = true; it.placed = false; it.givenAt = Math.floor(state.time); }
    else addItem(state, it.def, 1, { origin: 'given', owner: 'her', keepsake: true, q: it.q });
    pruneWardrobe(state);
    const wear = !treat && it.unique && slotOf(it) ? wearDecision(state, it) : null;   // 0.8.0: does she put it on?
    c.gifts.push({ item: null, t: state.time, tags: meaningful.length ? meaningful : tags });
    if (c.gifts.length > 40) c.gifts.splice(0, c.gifts.length - 40);
    if (ch.length) updateStage(state);
    const line = ch.length ? `${ch.join(', ')} (gift: ${name}${handmade ? ', handmade' : ''})` : null;
    return { ok: true, events: [{ type: 'gift', itemId: it.id, name, tags, handmade, interest, treat, repeat: same, wanted, wear: wear ? wear.out : null, relLines: line ? [line] : capped ? [`no change, ${capped} (gift: ${name})`] : [] }] };
  }

  // ---------- 0.8.1: her likes and limits (adult side, from the character sheet) ----------
  // Two lists of tags the player sets in the editor. A like makes a thing / an ask more welcome; a limit is always "no",
  // whatever the stage, the dice or her mood — no roll, no pressure, nothing lost. The hard bans of the safety filter are
  // not settable at all.
  const ADULT_TAGS = ['lingerie', 'revealing', 'nightwear', 'toy', 'silk', 'lace', 'leather', 'massage', 'shower', 'zerog', 'strip'];   // 0.9.3: also activities; 0.12.9 strip Speed
  function herTagList(state, key) { const ch = state.companion && state.companion.character; return ((ch && ch[key]) || []).filter(t => ADULT_TAGS.includes(t)); }
  function herLikes(state) { return state.companion && state.companion.settings && state.companion.settings.adult ? herTagList(state, 'likes') : []; }
  function herLimits(state) { return herTagList(state, 'limits'); }   // limits hold even with 18+ off
  // the lace material has no "lace" tag of its own: its id tells; everything else by tags
  function adultTagsOf(x) { const t = itemTagsOf(x).slice(); if (x.def === 'mat.lace' || /lace/i.test(x.idea || '')) t.push('lace'); return t; }
  // 0.17.8 (step 3): a male companion and clearly female things — a dress, a bra, stockings, lingerie: not his, like a limit
  // (no roll: he does not wear it, a gift of it comes back); with no woman aboard the workbench and the finds do not offer them
  const herSex = state => (state.companion && state.companion.character && state.companion.character.sex) === 'man' ? 'man' : 'woman';
  const captainSex = state => (state.companion && state.companion.character && state.companion.character.playerSex) === 'woman' ? 'woman' : 'man';
  const noWoman = state => herSex(state) === 'man' && captainSex(state) === 'man';
  const FEM = {
    cats: ['dress', 'lingerie', 'bra', 'legwear'], slots: ['bra', 'legs'],
    words: /\b(dress(es)?|skirts?|gowns?|bikinis?|lingerie|negligees?|nighties?|bras?|bralettes?|stockings|tights|heels|stilettos?|garters?|corsets?|blouses?|panties|thongs?)\b|сукн|плаття|платья|платье|спідниц|юбк|бікін|бикин|білизн[аиу] жіноч|панчох|чулк|колготк|ліфчик|лифчик|бюстгальтер|корсет|пеньюар|підв'язк|подвязк|каблук|блуз|трусик/i,
  };
  function femOnly(x) {
    if (!x) return false;
    const D = ITEM_DEFS[x.def] || {};
    if (D.craft && FEM.cats.includes(D.craft) && !x.unique) return true;
    if (!slotOf(x)) return false;
    return slotsOf(x).some(sl => FEM.slots.includes(sl)) || (D.craft && ['dress', 'lingerie', 'bra'].includes(D.craft)) || FEM.words.test(thingText(x));
  }
  const hitsLimit = (state, x) => (herSex(state) === 'man' && femOnly(x) ? 'womenswear' : null) || herLimits(state).find(l => adultTagsOf(x).includes(l)) || null;
  const hitsLike = (state, x) => herLikes(state).some(l => adultTagsOf(x).includes(l));

  // ---------- 0.8.0: equipment — what each of you wears ----------
  // Slots for both. The captain dresses himself; she decides about what she was given (taste, mood, stage, dice) and may
  // be asked to wear something (an attempt with the usual dice and pressure). Realism: in danger the functional outfit
  // (suit / armour) is what shows; the rest of the time, her choice. What both wear goes to the model.
  // 0.12.1: gear slots beside the clothes (layers: a shirt under the armour); two rings
  // 0.14.0 (owner 05.12: a bra and panties could not be worn together): more slots, as in life — underwear is a bra and panties,
  // legwear, an outer layer, ears, wrist, face, piercings (body; nipples and intimate ones are explicit). A thing may take two
  // slots (a dress: top + bottom; a lingerie set or bodysuit: bra + panties); which ones comes from its category and its words.
  const OUTFIT = { slots: ['head', 'face', 'ears', 'piercing', 'neck', 'outer', 'top', 'bra', 'nipples', 'bottom', 'panties', 'intimate', 'legs', 'feet', 'wrist', 'suit', 'helmet', 'hands', 'ring', 'ring2', 'back', 'belt', 'weapon', 'offhand', 'tool'],
    intimate: ['nipples', 'intimate'],
    functional: ['suit', 'helmet', 'hands', 'back', 'belt', 'weapon', 'offhand', 'tool'], dc: 10, later: 4, laterBonus: 2,
    taste: { interest: 3, handmade: 2, rare: 1, fine: 1, rough: -1, stage: 1, good: 1, bad: -2 } };
  const WEAR_WORD = { worn: 'put it on', later: 'kept it for later', kept: 'kept it, not her style' };
  function wardrobe(state) { if (!state.wardrobe) state.wardrobe = { captain: {}, her: {} }; return state.wardrobe; }
  // 0.14.0: the words that tell where a thing goes (English, Ukrainian, Russian stems; a Cyrillic word has no \b, so own edges)
  const CY = '[а-яіїєґё]', cw = s => new RegExp(`(^|[^а-яіїєґё])(${s})(?=$|[^а-яіїєґё])`, 'i');
  const SLOT_WORDS = {
    set: [/\b(bodysuits?|teddy|teddies|lingerie set|matching set|one-piece|swimsuits?|monokini)\b/i, /комплект|боді|боди|купальник/i],
    bra: [/\b(bras?|bralettes?|brassieres?|bustiers?|corsets?)\b/i, /бюстгальтер|ліфчик|лифчик|корсет|бюстьє|бюстье/i, cw('бра')],
    panties: [/\b(panties|thongs?|knickers|briefs|g-strings?|boyshorts?)\b/i, /трусик|трусі|трусы|труси|стрінг|стринг/i],
    dress: [/\b(dress|gown|jumpsuit|overalls|romper|playsuit|negligee|nightie|nightgown|nightdress|chemise|babydoll|sundress|kimono dress)\b/i, /сукн|плаття|платт|плать|сарафан|комбінезон|комбинезон|пеньюар|нічн\S* сорочк|ночн\S* рубашк|нічнушк|ночнушк/i],
    outer: [/\b(jacket|coat|cardigan|robe|kimono|cloak|cape|parka|blazer|shawl|poncho|windbreaker|bomber)\b/i, /куртк|пальто|кардиган|халат|накидк|плащ|жакет|піджак|пиджак|шаль|пончо|бомбер|кімоно|кимоно/i],
    legs: [/\b(stockings?|tights|pantyhose|garters?|garter belt|suspenders?|thigh[- ]highs?|knee[- ]highs?|fishnets?|socks?|leg warmers?)\b/i, /панчох|колгот|гетр|шкарпет|чулк|носк|підв.язк|подвязк|гольф/i],
    ears: [/\b(earrings?|ear cuffs?|studs?)\b/i, /сереж|серьг|сережк/i],
    wrist: [/\b(bracelets?|bangles?|wristbands?|watch|cuffs?)\b/i, /браслет|годинник|часи|часы|напульсник/i],
    neck: [/\b(necklaces?|pendants?|chokers?|lockets?|chains?|amulets?|collars?)\b/i, /кулон|намист|ожерел|чокер|ланцюжок|цепочк|медальйон|медальон|підвіск|подвеск/i],
    head: [/\b(tiara|diadem|hairpins?|hair ?clips?|headbands?|circlet|crown|hair ?ties?|hats?|caps?|beanie|bandana|hairband)\b/i, /діадем|диадем|заколк|обруч|корон|шапк|кепк|капелюх|шляп|бандан|резинк\S* для волосся/i],
    face: [/\b(glasses|goggles|sunglasses|spectacles|masks?|veil|monocle|visor)\b/i, /окуляр|очки|маск|вуаль|монокл/i],
    nipples: [/\bnipple\b|\bnipples\b/i, /сосок|соски|сосків|соска|соскiв/i],
    intimate: [/\b(clit|clitoral|labia|labial|vch|hood piercing|genital|intimate piercing)\b/i, /клітор|клитор|інтимн\S* пірсинг|интимн\S* пирсинг|статев|полов\S* губ/i],
    piercing: [/\b(piercings?|navel|belly ring|septum|nose ring|nose stud|lip ring|eyebrow|labret|barbell)\b/i, /пірсинг|пирсинг|пупк|пупок|септум|штанг|сережк\S* в нос|кільц\S* в нос/i],
    ring: [/\b(rings?|signet)\b/i, /каблучк|кольц|кільц|перстен|перстн/i],
  };
  const said = (t, k) => SLOT_WORDS[k].some(re => re.test(t));
  function thingText(x) { const e = x.en || {}; return [x.name, x.looks, x.desc, e.name, e.looks, e.desc].filter(Boolean).join(' . '); }
  // every slot a thing takes (the first is where it is listed): its category's slot, refined by what it is called
  function slotsOf(x) {
    if (!x) return [];
    const D = ITEM_DEFS[x.def] || {}, base = D.craft ? CRAFT.cats[D.craft].slot || null : D.slot || null;
    if (!base) return [];
    if (D.craft && CRAFT.cats[D.craft].slots) return CRAFT.cats[D.craft].slots.slice();   // 0.14.1: a dress is a dress
    if (!D.craft || !x.unique) return [base];
    const t = thingText(x);
    if (base === 'underwear') {
      if (said(t, 'nipples') && /piercing|пірсинг|пирсинг|штанг|кільц|кольц|barbell|ring/i.test(t)) return ['nipples'];
      if (said(t, 'legs') && !said(t, 'bra') && !said(t, 'panties') && !said(t, 'set')) return ['legs'];
      if (said(t, 'set')) return ['bra', 'panties'];
      const b = said(t, 'bra'), p = said(t, 'panties');
      return b && !p ? ['bra'] : p && !b ? ['panties'] : ['bra', 'panties'];
    }
    if (base === 'top') return said(t, 'dress') ? ['top', 'bottom'] : said(t, 'outer') ? ['outer'] : ['top'];
    if (base === 'bottom') return said(t, 'legs') && !/legging|лосин|легінс|леггинс/i.test(t) ? ['legs'] : ['bottom'];
    if (base === 'feet') return said(t, 'legs') ? ['legs'] : ['feet'];
    if (base === 'accessory' || base === 'neck' || base === 'ring') {
      for (const k of ['intimate', 'nipples']) if (said(t, k) && (k === 'intimate' || /piercing|пірсинг|пирсинг|штанг|barbell|ring|кільц|кольц/i.test(t))) return [k];
      if (said(t, 'piercing') && !said(t, 'ears')) return ['piercing'];
      if (base !== 'accessory') return [base];
      for (const k of ['ears', 'wrist', 'neck', 'face', 'head', 'ring']) if (said(t, k)) return [k];
      return ['neck'];   // 0.15.5: the accessory slot is gone
    }
    return [base];
  }
  function slotOf(x) { return slotsOf(x)[0] || null; }
  const fitsSlot = (it, sl) => slotsOf(it).includes(sl) || (sl === 'ring2' && slotOf(it) === 'ring');
  // where a thing goes: a ring takes the free hand (the first one when both are taken)
  function slotFor(W, it) {
    const sl = slotOf(it);
    if (sl !== 'ring') return sl;
    if (W.ring === it.id || W.ring2 === it.id) return W.ring === it.id ? 'ring' : 'ring2';
    return W.ring && !W.ring2 ? 'ring2' : 'ring';
  }
  const slotsFor = (W, it) => slotOf(it) === 'ring' ? [slotFor(W, it)] : slotsOf(it);
  // a thing off: from every slot it takes
  function offId(W, id) { for (const k of Object.keys(W)) if (W[k] === id) delete W[k]; }
  // a thing on: whatever sits in any of its slots comes off whole (a dress takes off the trousers and the top)
  function putOn(W, it) {
    const sls = slotsFor(W, it);
    for (const s of sls) if (W[s] && W[s] !== it.id) offId(W, W[s]);
    offId(W, it.id);
    for (const s of sls) W[s] = it.id;
    return sls;
  }
  const wornIds = W => [...new Set(Object.values(W || {}))];
  const isWorn = (state, who, it) => Object.values(wardrobe(state)[who] || {}).includes(it.id);
  // nothing worn that no longer belongs to the one wearing it (given, sold, eaten); a thing in an old or wrong slot
  // (a 0.13 save's «underwear», stockings in «feet») moves to where it goes now, if that place is free
  function pruneWardrobe(state) {
    const W = wardrobe(state);
    for (const [who, owner] of [['captain', 'captain'], ['her', 'her']]) {
      const move = [];
      for (const sl of Object.keys(W[who])) {
        const it = items(state).find(x => x.id === W[who][sl]);
        if (!it || it.owner !== owner) { delete W[who][sl]; continue; }
        if (!fitsSlot(it, sl)) { delete W[who][sl]; if (!move.includes(it)) move.push(it); }
      }
      for (const id of wornIds(W[who])) {   // a two-slot thing in one of them only: it takes the other too
        const it = items(state).find(x => x.id === id);
        if (it && slotOf(it) !== 'ring' && slotsOf(it).some(s => W[who][s] !== id) && !move.includes(it)) move.push(it);
      }
      for (const it of move) if (isWorn(state, who, it) || slotsFor(W[who], it).every(s => !W[who][s] || W[who][s] === it.id)) putOn(W[who], it);
    }
  }
  function wearItem(state, itemId) {
    const it = items(state).find(x => x.id === itemId && x.owner === 'captain');
    if (!it || !slotOf(it)) return fail('That is not something to wear.');
    if (itemTagsOf(it).includes('explicit') && !(state.companion && state.companion.settings.adult)) return fail('That needs adult content (18+) switched on.');
    const W = wardrobe(state).captain, sl = putOn(W, it)[0];
    return { ok: true, events: [{ type: 'dressed', who: 'captain', name: itemName(it), slot: sl }] };
  }
  // 0.14.2 (owner 05.12: a pile of near-identical shorts in her drawer): a thing to wear can be thrown away — gone, not sold.
  // Not while it is worn (take it off first; hers: she takes it off herself or is asked into something else).
  function discardThing(state, itemId) {
    const it = items(state).find(x => x.id === itemId && (x.owner === 'her' || x.owner === 'captain'));
    if (!it || (!slotOf(it) && (ITEM_DEFS[it.def] || {}).kind !== 'other')) return fail('That is not something to throw away here.');
    const who = it.owner === 'her' ? 'her' : 'captain';
    const name = itemName(it);
    if (isWorn(state, who, it)) {
      if (who === 'captain') return fail('Take it off first.');
      // 0.14.4 (owner 05.12): her worn thing too. She changes out of it off-screen: into a thing of hers she keeps for later
      // for the freed place, or, when that would leave her without a top or a bottom, back into her usual clothes. The
      // button never undresses her. Not in the middle of a try-on or strip Speed.
      if ((state.act && state.act.type === 'together') || (state.together && state.together.strip)) return fail('Not in the middle of this.');
      const W = wardrobe(state), had = sl => !!W.her[sl], before = { top: had('top') || had('suit'), bottom: had('bottom') || had('suit') };
      const freed = slotsOf(it).filter(sl => W.her[sl] === it.id);
      offId(W.her, it.id);
      state.items = items(state).filter(x => x !== it);
      let into = null;
      const repl = items(state).find(x => x.owner === 'her' && x.wear === 'later' && !isWorn(state, 'her', x) && !hitsLimit(state, x)
        && slotsOf(x).some(sl => freed.includes(sl)) && slotsOf(x).every(sl => !W.her[sl]));
      if (repl) { putOn(W.her, repl); into = itemName(repl); }
      if ((before.top && !(had('top') || had('suit'))) || (before.bottom && !(had('bottom') || had('suit')))) {
        for (const id of wornIds(W.her)) offId(W.her, id);
        into = 'usual';
      }
      return { ok: true, events: [{ type: 'discarded', who, name, worn: true, into }] };
    }
    state.items = items(state).filter(x => x !== it);
    return { ok: true, events: [{ type: 'discarded', who, name }] };
  }
  function takeOff(state, who, slot) {
    const W = wardrobe(state);
    if (!W[who] || !W[who][slot]) return fail('Nothing to take off there.');
    if (who === 'her') return fail('What she wears is her choice.');
    const it = items(state).find(x => x.id === W[who][slot]);
    offId(W[who], W[who][slot]);
    return { ok: true, events: [{ type: 'undressed', who, name: it ? itemName(it) : '', slot }] };
  }
  // Her taste about a thing to wear: the modifiers of her roll (what she likes, how it is made, her mood, the stage).
  function tasteMods(state, it) {
    const c = state.companion, tags = itemTagsOf(it), T = OUTFIT.taste, m = [];
    const add = (v, label) => { if (v) m.push({ v, label }); };
    add(interests(state).some(x => tagFits(x.hook, tags)) || hitsLike(state, it) ? T.interest : 0, 'her taste');
    add(tags.includes('handmade') ? T.handmade : 0, 'handmade');
    add(itemRarity(it) >= 2 ? T.rare : 0, 'rare');
    add(it.q >= 3 ? T.fine : it.q === 1 ? T.rough : 0, 'quality');
    add(CHECK.stages.indexOf(c.stage || relStage(c.rel)) >= 2 ? T.stage : 0, 'stage');
    add(['happy', 'playful', 'excited', 'tender'].includes(c.mood) ? T.good : ['annoyed', 'sad'].includes(c.mood) ? T.bad : 0, 'mood');
    return m;
  }
  // When she gets something to wear: does she put it on? The roll is the game's; she only plays it out.
  function wearDecision(state, it, bonus) {
    if (hitsLimit(state, it)) { it.wear = 'kept'; return { out: 'kept', d20: null, mods: [], total: null, limit: true }; }   // her limit: never
    const mods = tasteMods(state, it), mod = mods.reduce((t, x) => t + x.v, 0) + (bonus || 0);
    const d20 = 1 + Math.floor(roll(state) * 20), total = d20 + mod;
    const out = d20 === 20 || (d20 !== 1 && total >= OUTFIT.dc) ? 'worn' : total >= OUTFIT.dc - OUTFIT.later ? 'later' : 'kept';
    it.wear = out;
    if (out === 'worn') putOn(wardrobe(state).her, it);
    return { out, d20, mods, total };
  }
  // The captain asks her to wear one of her things: an attempt like any other (request; intimate things: intimacy).
  function askToWear(state, itemId) {
    const it = items(state).find(x => x.id === itemId && x.owner === 'her');
    if (!it || !slotOf(it)) return fail('That is not something to wear.');
    if (isWorn(state, 'her', it)) return fail('She is already wearing it.');
    const lim = hitsLimit(state, it);
    if (lim) return { ok: true, events: [{ type: 'askWear', itemId, name: itemName(it), outcome: 'refused', line: lim === 'womenswear' ? `${companionName(state)}: that is cut for a woman — he does not wear such things` : `${companionName(state)}: that is past her limits (${lim}) — no`, yes: false, limit: lim }] };
    const intimate = itemTagsOf(it).some(t => t === 'explicit' || t === 'lingerie');
    const ck = resolveAttempt(state, { attempt: true, type: intimate ? 'intimacy' : 'request', size: intimate ? 2 : 1, goal: 'wear_' + slotOf(it) });
    commitAttempt(state);
    const yes = ck.outcome === 'success';
    if (yes) { putOn(wardrobe(state).her, it); it.wear = 'worn'; }
    return { ok: true, check: ck, events: [{ type: 'askWear', itemId, name: itemName(it), outcome: ck.outcome, line: ck.line, yes }] };
  }
  // 0.14.5 (owner 05.12): the captain asks her to take a thing off. The code sizes the ask by what it bares: jewellery,
  // shoes, an outer layer = a small request; a top, a bottom, a dress, a suit (down to her underwear), or underwear under
  // clothes = intimacy size 2; underwear with nothing over it, an intimate piercing = size 3, only with 18+ on. Her yes
  // takes it off (kept for later); the roll is hers, her limits and the consent line work as for any intimate ask.
  function offSize(state, it) {
    const W = wardrobe(state).her, sl = slotsOf(it).filter(x => W[x] === it.id), on = x => !!W[x] && W[x] !== it.id;
    if (sl.some(x => OUTFIT.intimate.includes(x))) return 3;
    if (sl.includes('bra') && !sl.includes('panties')) return on('top') || on('suit') ? 2 : 3;
    if (sl.includes('panties') && !sl.includes('bra')) return on('bottom') || on('suit') ? 2 : 3;
    if (sl.includes('bra')) return on('top') || on('suit') || on('bottom') ? 2 : 3;   // a set
    if (sl.some(x => ['top', 'bottom', 'suit'].includes(x)) || itemTagsOf(it).includes('explicit')) return 2;
    return 1;
  }
  function askTakeOff(state, itemId) {
    const it = items(state).find(x => x.id === itemId && x.owner === 'her');
    if (!it || !isWorn(state, 'her', it)) return fail('She is not wearing that.');
    if (inDangerNow(state)) return fail('Not now: it is not safe.');
    if ((state.act && state.act.type === 'together') || (state.together && state.together.strip)) return fail('Not in the middle of this.');
    const size = offSize(state, it);
    if (size === 3 && !(state.companion && state.companion.settings && state.companion.settings.adult)) return fail('That needs adult content (18+) switched on.');
    if (size > 1 && herLimits(state).includes('strip')) return { ok: true, events: [{ type: 'askOff', itemId, name: itemName(it), outcome: 'refused', line: `${companionName(state)}: undressing is past her limits — no`, yes: false, limit: 'strip', size }] };
    const ck = resolveAttempt(state, size === 1 ? { attempt: true, type: 'request', size: 1, goal: 'take_off_' + slotOf(it) } : { attempt: true, type: 'intimacy', size, goal: 'undress_' + slotOf(it) });
    commitAttempt(state);
    const yes = ck.outcome === 'success';
    if (yes) { offId(wardrobe(state).her, it.id); it.wear = 'later'; }
    return { ok: true, check: ck, events: [{ type: 'askOff', itemId, name: itemName(it), outcome: ck.outcome, line: ck.line, yes, size }] };
  }
  // 0.14.8 (owner 05.12): she changes on her own when the moment calls for it. The model may mark one key in her reply
  // ("on:<id>" / "off:<id>"); the code offers only her own things and checks them: a thing she called not her style is
  // not put on; an explicit thing only with 18+ at «close» and in private (her cabin or an intimate moment); taking off
  // anything that bares her only inside an intimate moment the game holds, never drunk, the last layer only with 18+;
  // not in danger, a fight, a sortie, a try-on or strip Speed; at most HER_CHANGE.perDay changes a game day.
  const HER_CHANGE = { perDay: 4 };
  function herChangesToday(state) { const T = state.together, d = Math.floor(state.time / REL.gameDay); return T && T.change && T.change.day === d ? T.change.n : 0; }
  function wearKeys(state) {
    const c = state.companion;
    if (!c || inDangerNow(state) || state.encounter || state.sortie || (state.act && state.act.type === 'together' && ['tryon', 'strip'].includes(state.act.key)) || (state.together && state.together.strip)) return [];
    if (herChangesToday(state) >= HER_CHANGE.perDay) return [];
    const W = wardrobe(state).her, adult = !!(c.settings && c.settings.adult), close = stageIx(state) >= CHECK.stages.indexOf('close');
    const intimate = intimateNow(state), drunk = ['drunk', 'wasted'].includes(tipsyStage(state, 'her')), priv = intimate || herRoom(state) === 'hers';
    const out = [];
    for (const x of items(state).filter(i => i.owner === 'her' && slotOf(i))) {
      if (isWorn(state, 'her', x)) {
        const size = offSize(state, x);
        if (size === 1 || (intimate && !drunk && (size < 3 || adult))) out.push({ key: 'off:' + x.id, on: false, id: x.id, name: itemName(x) });
      } else {
        if (x.wear === 'kept' || hitsLimit(state, x)) continue;
        if (itemTagsOf(x).includes('explicit') && !(adult && close && priv)) continue;
        out.push({ key: 'on:' + x.id, on: true, id: x.id, name: itemName(x) });
      }
    }
    return out;
  }
  function herChange(state, key) {
    const k = typeof key === 'string' && wearKeys(state).find(x => x.key === key);
    if (!k) return null;
    const it = items(state).find(x => x.id === k.id), W = wardrobe(state).her;
    if (k.on) { putOn(W, it); it.wear = 'worn'; } else { offId(W, it.id); it.wear = 'later'; }
    const T = together(state), d = Math.floor(state.time / REL.gameDay);
    T.change = { day: d, n: herChangesToday(state) + 1 };
    return { on: k.on, id: it.id, name: itemName(it) };
  }
  // what the chat classifier may name: her things, numbered, with whether she wears them
  function wearChoices(state) {
    return items(state).filter(x => x.owner === 'her' && slotOf(x)).map((x, i) => ({ n: i + 1, id: x.id, name: itemName(x), worn: isWorn(state, 'her', x) }));
  }
  // the classifier said «put on / take off thing n»: the matching ask, or null when it names nothing real
  function askWearChat(state, w) {
    const x = w && wearChoices(state).find(c => c.n === w.n);
    if (!x || (w.on ? x.worn : !x.worn)) return null;
    const r = w.on ? askToWear(state, x.id) : askTakeOff(state, x.id);
    return r.ok ? r : null;
  }
  // 0.8.1: what the gear does by its style: work clothes on her — a little more help; work clothes on him — a little faster
  // drilling. 0.15.3: what armour did by its tag is now the Armour stat (armorMul); a tool with Power drills faster still.
  const GEAR = { herWorkHelp: 0.03, drillTime: 0.95, toolPower: 0.01, toolMin: 0.85 };
  // ---------- 0.12.1: what a thing does — stats from its kind, materials and quality ----------
  // The code computes them: a kind gives a base and takes only some stats; each material tag adds what it is good for;
  // quality (rough 0.75, decent 1, fine 1.25, a masterpiece +0.25) and rarity (+10% a step) scale it. Skills are points.
  // 0.15.3: four stats, each with a use in several places; aim and crit are gone — crystal, gem, tech and rings give skill points
  const STAT = { armor: 'Armour', power: 'Power', dodge: 'Dodge', air: 'Air' };
  const TAG_STAT = {   // 0.15.4: energy folded into conductive; silk is a style word (fabric gives Dodge)
    metal: { armor: 1, power: 1 }, conductive: { power: 2, engineering: 2 }, crystal: { combat: 3, survey: 2 }, gem: { survey: 2, speechcraft: 3 },
    glowing: { survey: 3 }, tech: { engineering: 3, combat: 2 }, data: { survey: 2, piloting: 2 }, leather: { armor: 1, dodge: 1 }, fabric: { dodge: 1 },
    flexible: { dodge: 1, survey: 2 }, water: { air: 3 }, sturdy: { armor: 1 },
  };
  const Q_MUL = [0, 0.75, 1, 1.25];
  function itemStats(x) {
    const D = ITEM_DEFS[x.def] || {}, C = D.craft ? CRAFT.cats[D.craft] : null;
    if (!C || (!C.takes && !x.props)) return {};
    const tags = itemTagsOf(x), raw = Object.assign({}, C.takes ? C.base || {} : {});
    for (const t of tags) for (const [k, v] of Object.entries(TAG_STAT[t] || {})) if (C.takes && C.takes.includes(k)) raw[k] = (raw[k] || 0) + v;
    const mul = (Q_MUL[x.q || 2] + (x.master ? 0.25 : 0)) * (1 + 0.1 * itemRarity(x)), out = {};
    for (const [k, v] of Object.entries(raw)) { const n = Math.round(v * mul); if (n) out[k] = n; }
    for (const [k, v] of Object.entries(x.props || {})) out[k] = (out[k] || 0) + v;   // 0.17.4: a find's own properties, flat
    if (C.pockets) out.pockets = C.pockets;
    return out;
  }
  function gearStats(state, who) {
    const W = wardrobe(state)[who] || {}, out = {};
    for (const id of new Set(Object.values(W))) {
      const it = items(state).find(x => x.id === id); if (!it) continue;
      for (const [k, v] of Object.entries(itemStats(it))) out[k] = (out[k] || 0) + v;
    }
    return out;
  }
  // "Armour +3", "Power +5", "Survey +6" — one piece per stat, for the screen
  function statsText(st) {
    const out = [];
    for (const k of Object.keys(STAT)) if (st[k]) out.push(`${STAT[k]} +${st[k]}`);
    for (const k of SKILL.list) if (st[k]) out.push(`${SKILL.names[k]} +${st[k]}`);
    if (st.pockets) out.push(`${st.pockets} pockets`);
    return out;
  }
  // the captain's skill as it works: what he has learnt plus what his gear gives
  function skillEff(state, k) { return Math.min(SKILL.max + 20, skillLv(state, k) + (gearStats(state, 'captain')[k] || 0)); }
  // 0.15.3: a tool with Power drills faster (up to −15%)
  function toolSpeed(state) {
    const W = wardrobe(state).captain || {}, it = W.tool ? items(state).find(x => x.id === W.tool) : null;
    return it ? Math.max(GEAR.toolMin, 1 - GEAR.toolPower * (itemStats(it).power || 0)) : 1;
  }
  const dodgeMul = (state, who) => Math.max(0.5, 1 - 0.05 * (gearStats(state, who).dodge || 0));   // 0.15.3: a hazard hurts less if you dodge
  const armorMul = (state, who) => Math.max(0.6, 1 - 0.04 * (gearStats(state, who).armor || 0));
  function wornTags(state, who) { const W = wardrobe(state)[who] || {}; return wornIds(W).map(id => items(state).find(x => x.id === id)).filter(Boolean).flatMap(itemTagsOf); }
  const wears = (state, who, tag) => wornTags(state, who).includes(tag);
  // 0.8.1: she dresses for the moment herself — work when you head out, something cosy to rest, something special for a date.
  // Only from what she accepted (worn or for later); never past her limits; revealing things only with 18+ and at "close".
  const DRESS = { work: ['work', 'sturdy'], rest: ['cosy', 'warm', 'nightwear'], date: ['romantic', 'elegant', 'revealing', 'jewellery'] };
  function dressFor(state, ctx) {
    const c = state.companion; if (!c) return [];
    const W = wardrobe(state).her, want = DRESS[ctx], adultOk = c.settings && c.settings.adult && CHECK.stages.indexOf(c.stage || relStage(c.rel)) >= 3;
    const score = x => itemTagsOf(x).filter(t => want.includes(t)).length + (hitsLike(state, x) ? 1 : 0);
    const changed = [], done = new Set();
    for (const sl of OUTFIT.slots) {
      if (done.has(sl)) continue;   // a dress just put on holds the bottom too
      const pool = items(state).filter(x => x.owner === 'her' && slotOf(x) === sl && !(sl === 'ring' && W.ring2 === x.id) && (x.wear === 'worn' || x.wear === 'later') && !hitsLimit(state, x) && (adultOk || !itemTagsOf(x).includes('explicit')));
      const best = pool.filter(x => score(x) > 0).sort((a, b) => score(b) - score(a))[0];
      if (best && W[sl] !== best.id) { for (const s of putOn(W, best)) done.add(s); best.wear = 'worn'; changed.push(itemName(best)); }
    }
    return changed;
  }
  // What shows: in danger her functional outfit (a suit / armour, or her work jumpsuit), otherwise her own choice.
  function inDangerNow(state) {
    const e = state.encounter, a = state.act;
    if (e && (e.stage === 'open' || e.stage === 'fight')) return true;
    if (a && a.type === 'drill' && state.loc.kind === 'asteroid') { const r = sectorOf(state).asteroids[state.loc.id]; return !!(r && (r.stability || 0) > 0); }
    return false;
  }
  function outfitView(state) {
    pruneWardrobe(state);
    const W = wardrobe(state), list = who => { const seen = new Set(); return OUTFIT.slots.filter(sl => W[who][sl] && !seen.has(W[who][sl]) && seen.add(W[who][sl])).map(sl => { const it = items(state).find(x => x.id === W[who][sl]);
      return { slot: sl, slots: OUTFIT.slots.filter(s => W[who][s] === it.id), id: it.id, name: itemName(it), looks: it.looks || null }; }); };
    const her = list('her'), danger = inDangerNow(state);
    const shown = danger ? her.filter(x => OUTFIT.functional.includes(x.slot)) : her.filter(x => !OUTFIT.functional.includes(x.slot) || !her.some(y => y.slot === 'top'));
    const hers = items(state).filter(x => x.owner === 'her' && slotOf(x)).map(x => ({ id: x.id, name: itemName(x), slot: slotOf(x), slots: slotsOf(x), wear: isWorn(state, 'her', x) ? 'wearing' : x.wear || 'kept', stats: statsText(itemStats(x)), intimate: itemTagsOf(x).some(t => t === 'explicit' || t === 'lingerie') }));
    const mine = items(state).filter(x => x.owner === 'captain' && slotOf(x)).map(x => { const sl = Object.keys(W.captain).find(k => W.captain[k] === x.id);
      return { id: x.id, name: itemName(x), slot: sl || slotOf(x), slots: slotsOf(x), wearing: !!sl, stats: statsText(itemStats(x)) }; });
    return { captain: list('captain'), her, shown, danger, hers, mine,
      gear: { captain: statsText(gearStats(state, 'captain')), her: statsText(gearStats(state, 'her')) } };
  }

  // 0.14.3: the wardrobe screen grouped by body zone. Each zone: what is worn there (a two-slot thing once, under its
  // first slot), the empty slot worth showing (head, feet) when nothing there is worn, and the spare things whose own slot sits in the zone.
  const WARD_ZONES = [
    { key: 'head', name: 'Head & face', slots: ['head', 'face', 'ears', 'piercing'], empty: ['head'] },
    { key: 'body', name: 'Body', slots: ['outer', 'top', 'bottom'] },
    { key: 'under', name: 'Underwear', slots: ['bra', 'panties', 'nipples', 'intimate'] },
    { key: 'legs', name: 'Legs & feet', slots: ['legs', 'feet'], empty: ['feet'] },
    { key: 'jewel', name: 'Jewellery', slots: ['neck', 'wrist', 'ring', 'ring2'] },
    { key: 'gear', name: 'Gear', slots: ['suit', 'helmet', 'hands', 'back', 'belt', 'weapon', 'offhand', 'tool'] },
  ];
  const zoneOf = sl => (WARD_ZONES.find(z => z.slots.includes(sl)) || WARD_ZONES[WARD_ZONES.length - 1]).key;
  // 0.17.4: a spare thing against what is worn in its place(s): better / worse / mixed / same, and the difference per stat
  function compareWorn(state, who, id) {
    const it = items(state).find(x => x.id === id); if (!it) return {};
    const W = wardrobe(state)[who] || {}, mine = itemStats(it), on = {};
    for (const wid of new Set(slotsOf(it).map(sl => W[sl]).filter(Boolean))) {
      const w = items(state).find(x => x.id === wid); if (w) for (const [k, v] of Object.entries(itemStats(w))) if (k !== 'pockets') on[k] = (on[k] || 0) + v;
    }
    const keys = Object.keys(STAT).concat(SKILL.list), diff = [];
    let up = 0, down = 0;
    for (const k of keys) { const d = (mine[k] || 0) - (on[k] || 0); if (!d) continue; d > 0 ? up++ : down++; diff.push(`${STAT[k] || SKILL.names[k]} ${d > 0 ? '+' : '−'}${Math.abs(d)}`); }
    return { cmp: up && down ? 'mixed' : up ? 'better' : down ? 'worse' : 'same', diff };
  }
  // 0.17.4: break a thing of yours down for scrap (the hold takes it); never a worn thing, a keepsake or a crate
  function scrapThing(state, itemId) {
    const it = items(state).find(x => x.id === itemId && x.owner === 'captain');
    if (!it || !(slotOf(it) || it.mod) || it.contract || it.keepsake) return fail('That is not something to break down.');
    if (isWorn(state, 'captain', it)) return fail('Take it off first.');
    if (state.act || state.encounter) return fail('Busy: finish the current operation first.');
    const n = scrapOf(it), D = ITEM_DEFS['mat.scrap'];
    if (D.mass && state.ship.cargoMax - cargoUsed(state) < n * D.mass) return fail('No room in the hold for the scrap.');
    state.items = items(state).filter(x => x !== it);
    addItem(state, 'mat.scrap', n, { origin: 'found' });
    return { ok: true, events: [{ type: 'scrapped', name: itemName(it), scrap: n }] };
  }
  const scrapOf = it => RARE.scrap + itemRarity(it) + ((it.q || 2) >= 3 ? 1 : 0) + Math.floor(((it.tier || 1) - 1) / 2);
  function wardrobeZones(state, who) {
    const o = outfitView(state), her = who === 'her', own = her ? o.hers : o.mine, byId = new Map(own.map(x => [x.id, x]));
    const worn = (her ? o.her : o.captain).map(x => { const m = byId.get(x.id) || {};
      return { id: x.id, name: x.name, slot: x.slot, slots: x.slots, stats: m.stats || statsText(itemStats(items(state).find(i => i.id === x.id) || {})), intimate: !!m.intimate, mine: byId.has(x.id) }; });
    const spare = own.filter(x => her ? x.wear !== 'wearing' : !x.wearing).map(x => Object.assign({}, x, compareWorn(state, who, x.id)));
    const used = new Set(); worn.forEach(x => x.slots.forEach(s => used.add(s)));
    return WARD_ZONES.map(z => {
      const w = worn.filter(x => zoneOf(x.slot) === z.key), sp = spare.filter(x => zoneOf(x.slot) === z.key);
      return { key: z.key, name: z.name, slots: z.slots.slice(), worn: w, empty: w.length ? [] : (z.empty || []).filter(s => !used.has(s)), spare: sp, on: w.length, more: sp.length };
    });
  }

  // ---------- 0.13.2: what her picture shows — the look of what she wears ----------
  // Her visible things in words (their own looks, else the name) with where they sit; a thing tagged explicit is never
  // drawn (her picture goes no further than a swimsuit): with only such things on, the picture is her reference itself.
  // Nothing worn at all: her usual clothes from the character card. `key` names the look for the picture cache.
  // 0.13.22: stockings and the like sit on her legs whatever slot they take (owner 05.12: drawn as «on her feet», she came out barefoot)
  const LEGWEAR = /\b(stockings?|tights|pantyhose|leggings|garters?|suspenders?|thigh[- ]highs?|knee[- ]highs?|fishnets?|socks?)\b|панчох|колгот|гетр|шкарпет|чулк|носк/i;
  const LOOK_SLOT = { head: 'on her head', top: 'top', bottom: 'bottom', underwear: 'underwear', feet: 'on her feet', accessory: 'jewellery or accessory', suit: 'suit',
    face: 'on her face', ears: 'in her ears', piercing: 'body piercing', outer: 'outer layer', bra: 'bra', nipples: 'nipple piercing', panties: 'panties',
    intimate: 'intimate piercing', legs: 'on her legs', wrist: 'on her wrist',
    helmet: 'helmet', hands: 'on her hands', neck: 'around her neck', ring: 'ring', ring2: 'ring', back: 'on her back', belt: 'belt', weapon: 'weapon', offhand: 'in her other hand', tool: 'tool' };
  // 0.13.6: an explicit thing that is not drawn as it is shows as the nearest modest thing of the same kind in the same
  // place (a bra -> a bikini top, lace leather shorts -> leather shorts, plain lingerie -> a simple bikini).
  const MODEST_SWAP = [
    [/\b(bras?|bralettes?)\b|бюстгальтер\S*|ліфчик\S*|лифчик\S*/gi, 'bikini top'],
    [/\b(panties|thongs?|knickers|briefs|g-strings?)\b|трусик\S*|стрінг\S*|стринг\S*|труси(?=$|[\s,.;])|трусы(?=$|[\s,.;])/gi, 'bikini bottoms'],
    [/\b(corsets?|bustiers?)\b|корсет\S*/gi, 'fitted bodice top'],
    [/\b(negligees?|nighties?|babydolls?|chemises?)\b|пеньюар\S*|нічн\S* сорочк\S*|ночн\S* рубашк\S*/gi, 'knee-length satin slip dress'],
    [/\b(teddy|teddies|bodysuits?)\b|боді(?=$|[\s,.;])|боди(?=$|[\s,.;])/gi, 'one-piece swimsuit'],
    [/\b(stockings?|garters?|suspenders?)\b|панчох\S*|чулк\S*|підв.язк\S*|подвязк\S*/gi, ''],
  ];
  const MODEST_DROP = /\b(lace|lacy|sheer|see-through|transparent|mesh|fishnet|crotchless|open-cup|cupless|revealing|sexy|erotic|intimate|lingerie|naughty)\b|мереж\S*|кружев\S*|прозор\S*|відверт\S*|откровен\S*|сексуальн\S*|сексі\S*|секси\S*|еротичн\S*|эротичн\S*|інтимн\S*|интимн\S*|сітчаст\S*|сетчат\S*|білизн\S*|бель[её]\S*/gi;
  const MODEST_SLOT = { underwear: 'a simple bikini', top: 'a simple fitted tank top', bottom: 'simple short shorts', bra: 'a simple bikini top', panties: 'simple bikini bottoms' };
  // 0.14.0: what a thing is called in her picture: a two-slot thing by what it covers; a modest stand-in of underwear is swimwear
  const lookWord = p => p.legs ? 'on her legs' : p.modest && /^(bra|panties|underwear)$/.test(p.slot) ? 'swimwear'
    : p.slots && p.slots.length > 1 ? (p.slots.includes('bra') ? 'lingerie set: bra and panties' : 'dress or one-piece: covers top and bottom') : LOOK_SLOT[p.slot] || p.slot;
  function modestOf(desc, slot, tags) {
    let d = String(desc || ''), swapped = false;
    for (const [re, to] of MODEST_SWAP) d = d.replace(re, () => { swapped = true; return to; });
    d = d.replace(MODEST_DROP, '').replace(/\s*,\s*(,\s*)+/g, ', ').replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '');
    if (swapped && d) return d;
    if (slot === 'top' && (tags || []).includes('nightwear')) return 'a knee-length satin slip dress';
    if (MODEST_SLOT[slot] && (/^(underwear|bra|panties)$/.test(slot) || !d)) return MODEST_SLOT[slot];
    return d || null;
  }
  // 0.13.5: opt.explicit (18+ on and her pictures drawn on the player's own PC) lets explicit things into the picture too.
  function outfitLook(state, opt) {
    const o = outfitView(state), parts = [], allow = !!(opt && opt.explicit);
    let hidden = 0;
    for (const x of o.shown) {
      const it = items(state).find(i => i.id === x.id), ex = !!it && itemTagsOf(it).includes('explicit');
      if (!it) { hidden++; continue; }
      const en = it.en || null;   // 0.13.22: the English record, when there is one
      const desc = String((en && (en.looks || en.name)) || x.looks || x.name).replace(/\s+/g, ' ').trim().slice(0, 120);
      const sls = x.slots || [x.slot], two = sls.length > 1;
      const legs = x.slot === 'legs' || (!two && LEGWEAR.test(desc)) || (!two && LEGWEAR.test(String(x.name || '')));
      if (ex && !allow) {   // drawn as its modest stand-in, or not at all (an intimate piercing never)
        hidden++;
        const m = OUTFIT.intimate.includes(x.slot) ? null : modestOf(desc, two && sls.includes('bra') ? 'underwear' : x.slot, itemTagsOf(it));
        if (m) parts.push({ slot: two && sls.includes('bra') ? 'underwear' : x.slot, slots: sls, desc: m.slice(0, 120), modest: true, legs: legs && LEGWEAR.test(m) });
        continue;
      }
      parts.push(Object.assign({ slot: x.slot, slots: sls, desc, explicit: ex, legs }, it && it.pic ? { pic: it.pic.id } : {}));   // 0.19.1/0.19.2: its picture (album id), a reference when drawn
    }
    const kind = parts.length ? 'worn' : hidden ? 'base' : 'usual';
    const key = kind === 'worn' ? parts.map(p => p.slot + ':' + p.desc.toLowerCase()).sort().join('|') : '@' + kind;
    return { kind, parts, words: parts.map(p => `${p.desc} (${lookWord(p)})`), hidden, key, danger: o.danger, explicit: parts.some(p => p.explicit) };
  }

  // 0.13.18: the looks she is likely to show next, for drawing them ahead: what she wears now, then each of her other things
  // put on (one at a time, over what she wears), then each visible thing taken off. Never past her limits; an explicit thing
  // only with { explicit }. The wardrobe is only borrowed for the reading and is left exactly as it was.
  function outfitAhead(state, opt) {
    pruneWardrobe(state);
    const W = wardrobe(state), keep = Object.assign({}, W.her), out = [], seen = new Set(), allow = !!(opt && opt.explicit);
    const push = (change, name) => { const lk = outfitLook(state, opt); if (lk.kind !== 'base' && !seen.has(lk.key)) { seen.add(lk.key); out.push({ change, name, look: lk }); } };
    try {
      push('now', '');
      for (const it of items(state).filter(x => x.owner === 'her' && slotOf(x) && !Object.values(keep).includes(x.id))) {
        if (hitsLimit(state, it) || (itemTagsOf(it).includes('explicit') && !allow)) continue;
        W.her = Object.assign({}, keep); putOn(W.her, it); push('on', itemName(it));
      }
      for (const id of wornIds(keep)) {
        W.her = Object.assign({}, keep); offId(W.her, id);
        const it = items(state).find(x => x.id === id); push('off', it ? itemName(it) : '');
      }
    } finally { W.her = keep; }
    return out;
  }

  // 0.13.20: a photo of the moment — only facts the game holds: where, when, what she wears now (strip Speed counts), what
  // the two of them are doing, her mood. The picture never changes the game. An intimate scene is only the one going on now
  // (an intimate activity she said yes to, 18+ on); a drunk her is never shown explicitly (the consent line of the game).
  const PHOTO = {
    sizes: { '1:1': [1024, 1024], '2:3': [832, 1248], '3:2': [1248, 832] },
    room: { bridge: 'the small bridge of a mining ship: glowing consoles, a wide viewport', galley: 'a cramped ship galley: steel counter, warm lamps, mugs',
      hers: 'her small cosy cabin aboard the ship: a bunk, her own things on the shelves', cabin: "the captain's small cabin aboard the ship: a bunk, a narrow porthole",
      workshop: "the ship's workshop: a workbench, tools on the wall", dome: 'an observation dome with the starfield all around overhead',
      greenhouse: 'a small greenhouse aboard: green plants under grow lights', music: 'a music corner aboard: an old record player, cushions',
      medbay: 'a small clean med bay', bar: 'a tiny ship bar: a drinks machine, dim warm light', shower: 'a ship shower room: steam, wet tiles',
      zerog: 'a padded zero-gravity bay, floating weightless', gym: 'a compact ship gym: a rowing machine, grip bars' },
    light: { morning: 'cool soft morning ship lighting', day: 'bright even working light', evening: 'warm dim evening light', night: 'low blue night lighting' },
    off: ['top', 'bottom', 'bra', 'panties'],
    bareGoal: /undress|strip|naked|nude|topless|show|bare|роздяг|оголи|голою|покаж|раздев|обнаж|голой/i,   // 0.15.3 fix: a granted goal that bares her
  };
  function photoScene(state, opt) {
    opt = opt || {};
    if (!state.companion) return fail('There is no one to photograph.');
    if (state.encounter && state.encounter.stage !== 'done') return fail('Not now: the ship is in trouble.');
    const c = state.companion, T = state.together || {}, a = state.act, w = watchView(state), sec = sectorOf(state), st = getState(state);
    const drunk = ['drunk', 'wasted'].includes(tipsyStage(state, 'her'));
    const allow = !!opt.explicit && !!(c.settings && c.settings.adult) && !drunk;
    const A = a && a.type === 'together' ? ACTIVITIES[a.key] : null;
    // 0.15.3 fix (owner: a photo in the middle of an intimate chat came out «tea in the galley, dressed»): her live yes to an
    // intimate ask counts as an intimate moment too; an explicit yes about undressing / showing herself is a bare photo
    const G = c.checks && c.checks.granted, yes = !A && !!(G && G.size >= 2 && grantedLive(state, G) && c.settings && c.settings.adult);
    const intimate = !!(A && A.intimate && c.settings && c.settings.adult && a.outcome !== 'refused') || yes;
    const yesBare = yes && (bareMoment(state) || (G.goals || []).some(k => PHOTO.bareGoal.test(k)));
    // what she wears: her wardrobe, less what strip Speed took off (the wardrobe is only borrowed for the reading)
    const W = wardrobe(state), keep = Object.assign({}, W.her), S = T.strip, offSlots = S && !S.over ? S.off.her.slice() : [], offIds = yesBare && !A ? bareOff(state) : [];
    let look;
    try { W.her = Object.assign({}, keep); for (const sl of offSlots) if (W.her[sl]) offId(W.her, W.her[sl]); for (const id of offIds) offId(W.her, id); look = outfitLook(state, { explicit: allow }); } finally { W.her = keep; }
    if (offIds.length || (yesBare && !A)) look = Object.assign({}, look, { kept: look.kind === 'worn' });   // 0.15.3 fix: what stays on in a bare moment
    const stripOff = S && !S.over ? stripView(state).her.off : [];
    const bare = offSlots.filter(sl => PHOTO.off.includes(sl));
    const nude = !!(S && !S.over && !stripLeft(state, 'her').some(p => PHOTO.off.includes(p.slot))) || intimate && !!A && (A.room === 'hers' || A.room === 'shower') || yesBare;
    const cap = outfitView(state).captain.map(x => { const it = items(state).find(i => i.id === x.id), en = it && it.en; return (en && (en.looks || en.name)) || x.looks || x.name; });
    const room = state.sortie ? null : herRoom(state);
    const nb = state.loc.kind === 'space' && inNebula(state);
    const outside = state.sortie ? '' : nb ? `the viewport is filled with the glowing gas of the nebula ${nb.name}` : state.loc.kind === 'station' ? 'outside the viewport: the metal docking ring of a space station against black space with stars (in space: no water, no sea, no sky, no boats)'
      : state.loc.kind === 'asteroid' || (a && a.type === 'drill') ? 'a huge grey asteroid fills the viewport against black space' : 'black deep space and stars outside the viewport (no water, no sky)';
    const hh = (6 + w.progress * 24) % 24, h = Math.floor(hh), m = Math.floor((hh - h) * 6) * 10;   // the morning watch starts at 06:00
    return {
      ok: true, watch: w.watch, day: w.day, clock: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, sector: sec.name, location: st.location,
      room, roomName: room ? ROOMS[room] : '', setting: state.sortie ? `inside the derelict ${st.location.includes('lair') ? 'pirate lair' : 'wreck'}, in space suits with helmet lamps, dark corridors` : PHOTO.room[room] || PHOTO.room.bridge,
      outside, light: PHOTO.light[w.watch], activity: A ? A.name : yes ? 'an intimate moment between them' : '', intimate, mood: c.mood || 'calm', energy: st.energy, stress: st.stress,
      tipsy: tipsyStage(state, 'her'), drunk, explicit: allow, look, stripOff, bare, nude: nude && allow, covered: !!(nude || bare.length) && !allow,
      captain: cap, sortie: !!state.sortie,
    };
  }

  // ---------- 0.9.0: the ship interior — rooms and time together ----------
  // An activity is a proposal: she agrees, joins without much mood, or says no (the usual dice and pressure of a request).
  // It costs game time (an act, like a rest) and sometimes a thing; what it gives is computed by the game, with the daily
  // cap, less for the same activity again within a game day, more when it is something she loves (her interests by tags).
  const ROOMS = { bridge: 'bridge', galley: 'galley', cabin: 'your cabin', hers: 'her cabin', workshop: 'workshop', dome: 'observation dome', greenhouse: 'greenhouse', music: 'music corner', medbay: 'med bay', bar: 'bar', shower: 'shower room', zerog: 'zero-g bay', gym: 'gym', bay: 'specialist bay', refinery: 'ore refinery', armory: 'armoury' };
  const hasRoom = (state, k) => !!(state.ship.rooms && state.ship.rooms[k]);
  function buyRoom(state, k) {
    const R = ROOM_UPGRADES[k];
    if (!R) return fail('Unknown upgrade.');
    if (quotaView(state).locked) return fail('The company froze your licence: clear the quota debt first.');
    if (R.adult && !(state.companion && state.companion.settings && state.companion.settings.adult)) return fail('Only with 18+ on (Settings).');
    if (!docked(state)) return fail('Upgrades are fitted at a station.');
    if (hasRoom(state, k)) return fail('Already fitted.');
    { const H = hullClass(state); if (roomsUsed(state) >= H.rooms) return fail(`No free room on the ${H.name} (${roomsUsed(state)}/${H.rooms}): take a room down or move to a bigger hull.`); }   // 0.17.0
    if (state.credits < R.price) return fail(`Not enough credits (${R.price} needed).`);
    state.credits -= R.price;
    if (!state.ship.rooms) state.ship.rooms = {};
    state.ship.rooms[k] = true;
    if (k === 'medbay' && state.companion && state.companion.injury && state.time < state.companion.injury.until) state.companion.injury.until = state.time + (state.companion.injury.until - state.time) / 2;
    return { ok: true, events: [{ type: 'roomBuilt', room: k, name: R.name }] };
  }
  const ACTIVITIES = {
    coffee: { name: 'Coffee and a talk', room: 'galley', time: 30, ease: 3, tags: ['food'], fx: { energy: 5, stress: -6, affinity: 1 }, wants: ['attention', 'calm', 'together'] },
    cook:   { name: 'Cook together', room: 'galley', time: 60, ease: 2, tags: ['food'], uses: ['food'], fx: { energy: 10, stress: -4, affinity: 2 }, wants: ['attention', 'together', 'date'] },
    music:  { name: 'Listen to music', room: 'cabin', time: 45, ease: 1, tags: ['music'], needs: ['music'], fx: { stress: -10, affinity: 1, intimacyFrom: 'friends' }, wants: ['calm', 'together', 'date'] },
    bay:    { name: 'Work in her bay together', room: 'bay', time: 60, ease: 1, tags: ['tech'], needsRoom: 'bay', fx: { trust: 2, stress: -1 }, wants: ['attention', 'together'] },   // 0.17.0a: her role's work
    drones: { name: 'Fix her drones together', room: 'workshop', time: 60, ease: 1, tags: ['tech'], uses: ['metal', 'tech'], fx: { trust: 2, stress: -2 }, wants: ['attention', 'together'] },
    stars:  { name: 'Watch the sky from the bridge', room: 'bridge', time: 45, tags: ['stars'], from: 'friends', notDocked: true, sky: true,   // 0.15.6: the stars and the nebula are one act; a nebula or the dome makes it stronger
            fx: { stress: -6, affinity: 1, intimacy: 1 }, wants: ['calm', 'together', 'date'] },
    // 0.9.1
    cards:  { name: 'Play Speed', room: 'galley', time: 0, ease: 3, tags: ['game', 'playful'], minigame: true, fx: { stress: -8, affinity: 1 }, wants: ['attention', 'together'] },
    garden: { name: 'Tend the greenhouse together', room: 'greenhouse', time: 60, ease: 2, tags: ['plant'], needsRoom: 'greenhouse', uses: ['plant'], usesOre: 'ice', fx: { stress: -8, affinity: 1 }, harvest: 'mat.spices', wants: ['calm', 'together'] },
    dance:  { name: 'Dance', room: 'music', time: 30, ease: 0, tags: ['music', 'romantic'], needsRoom: 'music', from: 'friends', needs: ['music'], fx: { stress: -6, affinity: 1, intimacy: 1 }, wants: ['together', 'date'] },
    tend:   { name: 'Tend her wound', room: 'medbay', time: 30, ease: 4, tags: ['care'], needsRoom: 'medbay', injured: true, fx: { stress: -6, trust: 2, energy: 15 }, heal: 0.5, wants: ['attention'] },
    // 0.9.2
    drink:  { name: 'Have a drink together', room: 'bar', time: 20, ease: 2, tags: ['drink', 'playful'], needsRoom: 'bar', price: 12, fx: { stress: -6, affinity: 1 }, wants: ['together', 'calm'], best: ['evening', 'night'] },
    // 0.9.3: closeness. Her cabin is hers: only by invitation (or a shared cabin). Each is an attempt with dice, her limits and her state.
    cuddle: { name: 'Hold each other', room: 'hers', time: 30, ease: 3, tags: ['romantic', 'calm'], invite: true, from: 'friends', check: { type: 'comfort', size: 1 }, fx: { stress: -8, trust: 1, affinity: 1 }, wants: ['date', 'calm', 'invite'], best: ['evening', 'night'] },
    massage: { name: 'Give her a massage', room: 'hers', time: 30, ease: 1, tags: ['care', 'romantic'], invite: true, from: 'friends', check: { type: 'intimacy', size: 2 }, adultTag: 'massage', fx: { stress: -12, affinity: 1, intimacy: 1 }, wants: ['calm', 'date', 'invite'] },
    night:  { name: 'Spend the night together', room: 'hers', time: 120, ease: 1, tags: ['romantic'], invite: true, from: 'close', check: { type: 'intimacy', size: 2 }, watch: ['evening', 'night'], fx: { energy: 25, stress: -10, intimacy: 1, trust: 1 }, wants: ['date', 'invite', 'rest'] },
    love:   { name: 'Make love', room: 'hers', time: 60, ease: 0, tags: ['romantic'], invite: true, from: 'close', check: { type: 'intimacy', size: 3 }, intimate: true, notInjured: true, fx: { stress: -12, intimacy: 2, trust: 1, energy: -5 }, wants: ['date', 'invite'] },
    shower: { name: 'Shower together', room: 'shower', time: 30, ease: 0, tags: ['romantic'], needsRoom: 'shower', usesOre: 'ice', from: 'close', check: { type: 'intimacy', size: 3 }, intimate: true, adult: true, adultTag: 'shower', notInjured: true, fx: { stress: -10, intimacy: 2, energy: 5 }, wants: ['date', 'invite'] },
    zerog:  { name: 'Zero-g together', room: 'zerog', time: 40, ease: 0, tags: ['romantic', 'stars'], needsRoom: 'zerog', from: 'close', check: { type: 'intimacy', size: 3 }, intimate: true, adult: true, adultTag: 'zerog', notInjured: true, fx: { stress: -12, intimacy: 2, affinity: 1 }, wants: ['date', 'invite'] },
  };
  // 0.12.8: she tries on for the captain what she has (lingerie, nightwear, revealing things: gifts or his handmade); 18+, her cabin
  ACTIVITIES.tryon = { name: 'She tries things on for you', room: 'hers', time: 30, ease: 1, tags: ['romantic', 'playful'], invite: true, from: 'friends', adult: true, tryon: true,
    check: { type: 'intimacy', size: 2 }, fx: { stress: -6, affinity: 1, intimacy: 1 }, wants: ['date', 'invite'], best: ['evening', 'night'] };
  // 0.12.11: train together in the gym: tired now (energy down), stress well down, a better rest after; the captain's melee
  ACTIVITIES.train = { name: 'Train together', room: 'gym', time: 45, ease: 1, tags: ['sport'], needsRoom: 'gym', notInjured: true,
    fx: { stress: -12, energy: -10, trust: 1 }, wants: ['together', 'calm'], best: ['morning', 'day'] };
  const GYM = { restMul: 1.5, melee: 6 };
  // 0.12.10: read or watch something together (a book or film datachip, or a dead ship's log): a shared topic for her memory
  ACTIVITIES.read = { name: 'Read or watch something together', room: 'cabin', time: 45, ease: 2, tags: ['books', 'calm'], needs: ['books', 'data'], reads: true,
    fx: { stress: -8, affinity: 1 }, wants: ['calm', 'together', 'attention'], best: ['evening', 'night'] };
  // 0.12.9: strip Speed — the card game where each lost hand takes one thing off the loser (18+, from "close", her cabin)
  ACTIVITIES.strip = { name: 'Strip Speed', room: 'hers', time: 0, ease: 0, tags: ['game', 'playful', 'romantic'], invite: true, from: 'close', adult: true, adultTag: 'strip', minigame: true, strip: true,
    check: { type: 'intimacy', size: 2 }, fx: { stress: -8, affinity: 1, intimacy: 1 }, wants: ['date', 'invite'], best: ['evening', 'night'] };
  // 0.12.2 (owner 03.12): far along — devoted, or a shared cabin — making love is not tied to her cabin: any room aboard.
  // Still her roll, her state and her limits; still 18+ rules. These show only once it is open.
  const ANYWHERE = { from: 'devoted' };
  for (const room of ['cabin', 'bridge', 'galley', 'workshop', 'dome', 'greenhouse', 'music', 'medbay', 'bar'])
    ACTIVITIES['love_' + room] = Object.assign({}, ACTIVITIES.love, { name: 'Make love here', room, invite: false, anywhere: true, wants: ['date'] }, ['dome', 'greenhouse', 'music', 'medbay', 'bar'].includes(room) ? { needsRoom: room } : {});
  // 0.15.6 (shake-up): each calm act says its one clear effect on its card
  const ACT_EFFECT = { coffee: 'her energy, best in the morning', music: 'eases her stress the most', read: 'a story she keeps in memory', stars: 'closeness and calm; stronger by a nebula or with the dome',
    drink: 'tipsy together', dance: 'closeness', cards: 'her pace at cards', cook: 'her energy', drones: 'her trust and her Drones', bay: 'trains her role skills', garden: 'spices from the greenhouse', tend: 'heals her', train: 'Combat, and the next rest restores more' };
  ACTIVITIES.coffee.best = ['morning']; ACTIVITIES.stars.best = ['evening', 'night']; ACTIVITIES.music.best = ['evening', 'night']; ACTIVITIES.dance.best = ['evening', 'night'];
  // 0.9.1: rooms bought at a station; some open activities, some make others stronger
  const ROOM_UPGRADES = {
    dome:       { name: 'Observation dome', price: 400, what: 'the sky from anywhere, a little more from it, and the sensors see a little farther' },
    greenhouse: { name: 'Greenhouse', price: 300, what: 'grow things together (seeds + ice): a harvest of spices' },
    music:      { name: 'Music corner', price: 250, what: 'music means more; from "friends": dance' },
    medbay:     { name: 'Med bay', price: 350, what: 'her injury heals twice as fast; tend her wound' },
    bar:        { name: 'Drinks machine «Abyss Kiss»', price: 200, what: 'have a drink together, celebrate; being tipsy changes things' },
    gym:        { name: 'Gym', price: 300, what: 'train together: stress down; tired now, a better rest after; your melee grows' },   // 0.12.11
    // 0.17.0a (owner 06.12): late rooms, universal in function; more rooms than slots, so a hull class is a real choice
    bay:        { name: 'Specialist bay', price: 900, what: 'her own workplace for her trade: her role skills count +10 in use; work there together to train them', role: true },
    refinery:   { name: 'Ore refinery', price: 1200, what: 'ore is cleaned aboard before it is sold: every ore sells 15% higher' },
    armory:     { name: 'Armoury', price: 800, what: 'racks and a suit locker: one more kit pocket on foot, kits cost a fifth less' },
    // 0.9.3 (18+)
    shower:     { name: 'Shower room', price: 300, what: 'hot water from your own ice; a shower together (18+, from "close")', adult: true },
    zerog:      { name: 'Zero-g bay', price: 450, what: 'gravity off in a padded bay: something only space can give (18+, from "close")', adult: true },
  };
  const RITUAL = { days: 3, window: 5, missAfter: 2, lapseAfter: 5, bonusStress: -3, bonusAff: 1, varietyAt: 3 };
  const TOGETHER = { again: 0.5, love: 1, partial: 0.5 };
  function together(state) { if (!state.together) state.together = { recent: [], n: 0 }; return state.together; }
  // Where she is right now (the game decides; she moves on her own).
  function herRoom(state) {
    const a = state.act;
    if (a && a.type === 'together') return ACTIVITIES[a.key].room;
    if (a && (a.type === 'travel' || a.type === 'jump' || a.type === 'drill' || a.type === 'scan')) return 'bridge';
    if (a && a.type === 'craft') return sceneHere(state) ? sceneHere(state).room : 'workshop';   // 0.13.21: the bench works on its own
    if (a && a.type === 'rest') return 'hers';
    const sc = state.together && state.together.scene;   // 0.12.6: where she led the captain (until the ship does something)
    if (!a && sc && ROOMS[sc.room]) return sc.room;
    return state.loc.kind === 'station' ? 'galley' : 'bridge';
  }
  // a thing aboard that fits (by tags), not hers unless only needed (a record she owns can be played)
  // 0.15.0 (audit bug): what an activity uses up is a material or something to eat, never a thing (worn or not), a gift or a crate
  const USE_KINDS = ['material', 'consumable'];
  function findFor(state, tags, consume) {
    return items(state).find(x => (consume ? x.owner !== 'her' && USE_KINDS.includes((ITEM_DEFS[x.def] || {}).kind) : true) && !(ITEM_DEFS[x.def] || {}).ore && itemTagsOf(x).some(t => tags.includes(t)));
  }
  const anywhereOpen = state => !!state.companion && (cabin(state).shared || CHECK.stages.indexOf(state.companion.stage || relStage(state.companion.rel)) >= CHECK.stages.indexOf(ANYWHERE.from));
  // 0.13.21 (owner 05.12: she invited him in, a craft at the workbench finished, the watch changed and she put him out; the dice
  // then said no): the workbench runs on its own, so a craft never ends the scene she led him into, and her yes holds while the two
  // of them stay in that scene (the ship doing something else ends it, as before)
  const QUIET_ACTS = ['craft'];
  const sceneHere = state => { const sc = state.together && state.together.scene; return sc && ROOMS[sc.room] && (!state.act || QUIET_ACTS.includes(state.act.type)) ? sc : null; };
  const grantedLive = (state, g) => g.until > state.time || !!(sceneHere(state) && sceneHere(state).t <= g.t);
  function activityCheck(state, key) {
    const A = ACTIVITIES[key];
    if (!A) return 'Unknown action.';
    if (!state.companion) return 'Nobody aboard to share it with.';
    if (state.act) return 'Busy: finish the current operation first.';
    if (state.encounter) return 'Finish the encounter first.';
    if (A.from && CHECK.stages.indexOf(state.companion.stage || relStage(state.companion.rel)) < CHECK.stages.indexOf(A.from)) return 'Not yet: this comes when you are closer.';
    if (A.needsRoom && !hasRoom(state, A.needsRoom)) return `Needs the ${ROOMS[A.needsRoom]} (a station upgrade).`;
    if (A.notDocked && state.loc.kind === 'station' && !hasRoom(state, 'dome') && !(A.sky && nearNebula(state))) return 'Docked: the station blocks the view. Out in space.';
    if (A.injured && !injured(state)) return 'She is not hurt.';
    if (A.nearNebula && !nearNebula(state)) return 'Only inside or beside a nebula.';
    // 0.9.3: closeness — her space, the hour, her state, her limits (a limit is always a no, no roll)
    if (A.adult && !(state.companion.settings && state.companion.settings.adult)) return 'Only with 18+ on (Settings).';
    if (A.adultTag && herLimits(state).includes(A.adultTag)) return `Past her limits (${A.adultTag}): always a no.`;
    if (A.invite && !cabinOpen(state)) return 'Her cabin: only when she invites you in.';
    if (A.anywhere && !anywhereOpen(state)) return 'Not yet: when you are devoted, or share a cabin.';
    if (A.watch && !A.watch.includes(watchOf(state))) return 'Only in the evening or night watch.';
    if (A.notInjured && injured(state)) return 'She is hurt: not now.';
    if (A.tryon && !tryonItems(state).length) return 'She has nothing like that to try on (a gift, or something you made her).';
    if (A.usesOre && !countItem(state, 'ore.' + A.usesOre, 'ship')) return `Needs ${ORES[A.usesOre].name.toLowerCase()} in the hold.`;
    if (A.price && state.credits < A.price) return `Not enough credits (${A.price} needed).`;
    if (key === 'drink') {
      if (tipsy(state).captain >= TIPSY.enough) return 'She says you have had enough for now.';
      if (injured(state)) return 'Not with her wound.';
      if (tipsyStage(state, 'her') === 'wasted') return 'She is asleep.';
    }
    if (A.project) {
      const P = PROJECTS[A.project];
      if (projectDone(state, A.project)) return 'Done: it is finished.';
      if (P.needsRoom && !hasRoom(state, P.needsRoom)) return `Needs the ${ROOMS[P.needsRoom]} (a station upgrade).`;
      for (const tags of P.uses) if (!findFor(state, tags, true)) return `Needs ${tags.join(' or ')} to use up.`;
    }
    if (A.needs && !findFor(state, A.needs, false) && !(A.needs.includes('music') && projectDone(state, 'player'))) return `Needs something with ${A.needs.join(' or ')} aboard.`;
    if (A.uses && !findFor(state, A.uses, true)) return `Needs ${A.uses.join(' or ')} to use up.`;
    return null;
  }
  // 0.12.8: what she could try on: her own wearable intimate things, never past her limits; the ones she likes first, then the finest
  const TRYON = { show: 3, tags: ['lingerie', 'nightwear', 'revealing', 'explicit'] };
  function tryonItems(state) {
    const likes = herLikes(state);
    return items(state).filter(x => x.owner === 'her' && slotOf(x) && adultTagsOf(x).some(t => TRYON.tags.includes(t)) && !hitsLimit(state, x))
      .sort((a, b) => (adultTagsOf(b).some(t => likes.includes(t)) - adultTagsOf(a).some(t => likes.includes(t))) || ((b.q || 2) - (a.q || 2)) || (a.id < b.id ? -1 : 1));
  }
  // 0.12.10: what to read or watch: something you have not shared yet first (any owner: hers, the captain's, the hold)
  function readPick(state) {
    const done = (state.together && state.together.read) || [];
    const all = items(state).filter(x => itemTagsOf(x).some(t => t === 'books' || t === 'data'));
    return all.find(x => !done.includes(readKey(x))) || all[0] || null;
  }
  const readKey = x => x.unique ? x.id : x.def;
  const readVerb = x => /film/i.test(x.def) ? 'watched' : itemTagsOf(x).includes('data') ? 'went through' : 'read';
  const askOf = (state, key) => { const A = ACTIVITIES[key], ck = A.check || { type: 'request', size: 1 };
    return { attempt: true, type: ck.type, size: ck.size, goal: 'together_' + key, ease: (A.ease || 0) + (A.invite && cabin(state).shared ? CABIN.sharedEase : 0) + (A.check && inviteWant(state) ? CABIN.wishEase : 0), loves: lovesIt(state, key) }; };
  const lovesIt = (state, key) => interests(state).some(x => ACTIVITIES[key].tags.some(t => tagFits(x.hook, [t]))) || (ACTIVITIES[key].adultTag ? herLikes(state).includes(ACTIVITIES[key].adultTag) : false);
  function activitiesView(state) {
    const used = key => together(state).recent.filter(r => r.key === key && Math.floor(r.t / REL.gameDay) === Math.floor(state.time / REL.gameDay)).length;
    const adult = !!(state.companion && state.companion.settings && state.companion.settings.adult);
    return { her: herRoom(state), you: sceneHere(state) ? sceneHere(state).room : null, rooms: Object.entries(ROOMS).filter(([k]) => !ROOM_UPGRADES[k] || hasRoom(state, k)).map(([k, name]) => ({ key: k, name: k === 'hers' && cabin(state).shared ? 'your shared cabin' : name })), rituals: ritualsView(state),
      upgrades: Object.entries(ROOM_UPGRADES).filter(([, R]) => !R.adult || adult).map(([k, R]) => ({ key: k, name: R.name, price: R.price, what: R.what, have: hasRoom(state, k) })),
      cabin: cabinView(state),
      list: Object.entries(ACTIVITIES).filter(([, A]) => (!A.adult || adult) && (!A.anywhere || (anywhereOpen(state) && (!A.needsRoom || hasRoom(state, A.needsRoom))))).map(([key, A]) => {
        let chance = null;
        const idea = activityCheck(state, key) ? null : herIdea(state, key);
        if (idea) chance = 1;
        else if (!activityCheck(state, key)) { const t = JSON.parse(JSON.stringify(state)); const ck = resolveAttempt(t, askOf(state, key)); chance = ck && (ck.held || ck.consent || ck.gated) ? 0 : ck && ck.yes ? 1 : ck ? Math.max(0.05, Math.min(0.95, (21 - (ck.dc - ck.mods.reduce((a, m) => a + m.v, 0))) / 20)) : null; }
        const pr = A.project ? (projects(state)[A.project] || { n: 0, done: false }) : null;
        return { key, name: A.name, room: A.room, time: A.time, effect: ACT_EFFECT[key] || null, gain: actGain(state, key), reason: activityCheck(state, key), loves: lovesIt(state, key), today: used(key), chance, idea,
          price: A.price || 0, best: A.best ? A.best.includes(watchOf(state)) : false, project: pr ? { n: pr.n, of: PROJECTS[A.project].sessions, done: pr.done, result: PROJECTS[A.project].result } : null };
      }), watch: watchView(state), moments: (together(state).moments || []).slice(),
      tipsy: { her: tipsyStage(state, 'her'), captain: tipsyStage(state, 'captain'), hangover: hungover(state, 'her') || hungover(state, 'captain') },
      toast: together(state).celebrate && state.time - together(state).celebrate.t < REL.gameDay ? together(state).celebrate.what : null };
  }
  // 0.11.5: her own idea — no roll. She suggested it in her last words (the model marks it in meta, the game checks it),
  // or it answers a wish she has right now. Only light things: closeness keeps its own roll.
  const OFFER = { lasts: 150 };
  const lightAct = key => { const A = ACTIVITIES[key]; return !!A && !A.check && !A.invite && !A.intimate && !A.adult; };
  function herOffer(state) { const o = state.together && state.together.offer; return o && state.time < o.until && lightAct(o.key) ? o : null; }
  function setOffer(state, key) {
    if (!state.companion || !lightAct(key) || activityCheck(state, key)) return null;
    together(state).offer = { key, until: Math.floor(state.time) + OFFER.lasts };
    return key;
  }
  function herIdea(state, key) {
    if (!lightAct(key) || !state.companion) return null;
    const o = herOffer(state);
    if (o && o.key === key) return 'offer';
    const w = (state.companion.wants ? state.companion.wants.active : []).find(w => ACTIVITIES[key].wants.includes(w.kind) && w.kind !== 'date' && w.kind !== 'invite');
    return w ? 'wish' : null;
  }
  const offerKeys = state => state.act || state.encounter || !state.companion ? [] : Object.keys(ACTIVITIES).filter(k => lightAct(k) && !activityCheck(state, k));
  const TOGETHER_FIRSTS = { tryon: 'the first time she tried things on for you', stars: 'the first time you watched the stars together', dance: 'your first dance together', drink: 'your first drink together', cards: 'your first game of Speed', nebula: 'the first time you watched a nebula together', garden: 'the first time you gardened together',
      night: 'your first night together', love: 'your first time together', shower: 'your first shower together', zerog: 'the first time in zero-g together' };
  function startActivity(state, key, scene) {
    const why = activityCheck(state, key);
    if (why) return fail(why);
    const A = ACTIVITIES[key];
    const idea = herIdea(state, key);
    let ck;
    if (idea) {
      ck = { outcome: 'success', line: `🎲 ${A.name}: ${idea === 'offer' ? 'her own idea' : 'what she wanted'} — no roll` };
      if (state.together) state.together.offer = null;
    } else { ck = resolveAttempt(state, askOf(state, key)); commitAttempt(state); }
    if (ck.outcome === 'refused') return { ok: true, events: [{ type: 'togetherNo', key, name: A.name, line: ck.line }] };
    let used = null;
    if (A.uses) { const it = findFor(state, A.uses, true); used = itemName(it); it.qty -= 1; state.items = items(state).filter(x => x.qty > 0); }
    if (A.usesOre) takeItem(state, 'ore.' + A.usesOre, 1, 'ship');
    if (A.price) state.credits -= A.price;
    let tried = null, wore = null, read = null;
    if (A.reads) { const it = readPick(state); read = { key: readKey(it), name: itemName(it), verb: readVerb(it), fresh: !((together(state).read || []).includes(readKey(it))) }; }
    if (A.tryon) {   // she shows a few; on a full yes she keeps the first on (the code picks: what she likes, then the finest)
      const list = tryonItems(state).slice(0, TRYON.show); tried = list.map(itemName);
      if (ck.outcome === 'success' && list.length) { const it = list[0], W = wardrobe(state).her; if (!isWorn(state, 'her', it)) { putOn(W, it); it.wear = 'worn'; } wore = itemName(it); }
    }
    if (A.project) for (const tags of PROJECTS[A.project].uses) { const it = findFor(state, tags, true); used = (used ? used + ', ' : '') + itemName(it); it.qty -= 1; state.items = items(state).filter(x => x.qty > 0); }
    if (A.minigame) {   // the card game is played on screen; its result comes back through finishSpeed
      const seed = hash32(state.seed, 'speed', together(state).n, Math.floor(state.time));
      together(state).speed = Object.assign(together(state).speed || { captain: 0, her: 0 }, { live: { seed, outcome: ck.outcome, line: ck.line, scene: scene !== false, key } });
      if (A.strip) together(state).strip = { hand: 0, off: { you: [], her: [] }, seed, scene: scene !== false };   // 0.12.9: a new series
      return { ok: true, events: [{ type: 'togetherStart', key, name: A.name, line: ck.line, outcome: ck.outcome, idea, speed: { seed, her: speedPace(state) }, strip: A.strip ? stripView(state) : null }] };
    }
    // 0.11.7: the scene plays as it begins, so the captain talks with her while the game time runs, not after it
    const sceneStart = scene !== false && !!state.companion;
    state.act = { type: 'together', key, elapsed: 0, duration: A.time, outcome: ck.outcome, line: ck.line, scene: scene !== false, sceneStart, used, read };
    const T = together(state), c = state.companion;
    return { ok: true, events: [{ type: 'togetherStart', key, name: A.name, line: ck.line, outcome: ck.outcome, used, idea, scene: sceneStart, time: A.time, tried, wore, read,
      loves: lovesIt(state, key), first: !!TOGETHER_FIRSTS[key] && !(T.moments || []).some(m => m.key === key) ? TOGETHER_FIRSTS[key] : null,
      where: A.anywhere ? ROOMS[A.room] : null, intimate: A.intimate || null, offscreen: A.intimate ? !(c.settings && c.settings.adult) : null }] };
  }
  // 0.12.4: closeness keeps the full prompt and a full reply (an intimate or romantic time together)
  function isClose(key) { const A = ACTIVITIES[key]; return !!(A && (A.intimate || A.anywhere || (A.tags || []).includes('romantic'))); }
  // 0.14.6: the moment is intimate now: an intimate activity runs, or her yes to an intimate ask of size 2+ still holds
  function intimateNow(state) {
    const a = state.act;
    if (a && a.type === 'together' && ACTIVITIES[a.key] && ACTIVITIES[a.key].intimate) return true;
    const g = state.companion && checks(state).granted;
    return !!(g && g.size >= 2 && grantedLive(state, g));
  }
  // 0.15.3 fix (owner: an explicit scene in the chat while the photo and her prompt kept her dressed): her live explicit yes
  // (size 3, 18+ on) is a moment where her clothes come off; the wardrobe itself is never changed
  function bareMoment(state) {
    const c = state.companion, G = c && c.checks && c.checks.granted;
    return !!(G && G.size >= 3 && c.settings && c.settings.adult && grantedLive(state, G));
  }
  // 0.15.3 fix (owner 05.12, an exception to the freeze): in a bare moment what does not get in the way stays on — stockings,
  // shoes, jewellery, piercings, glasses — and so does a thing made with open access (crotchless, open-cup: said in its words)
  const BARE = { keep: ['legs', 'feet', 'ears', 'piercing', 'nipples', 'intimate', 'neck', 'wrist', 'ring', 'ring2', 'face', 'head'],
    open: /crotchless|cupless|open[- ]?(crotch|cup|front|access)|peek-?a-?boo|відкрит\w* (доступ|ласт|чаш|груд)|без ластовиц|открыт\w* (доступ|ласт|чаш|груд)|без ластовиц/i };
  function bareStays(state, id) {
    const it = items(state).find(i => i.id === id); if (!it) return false;
    const en = it.en || {}, text = [itemName(it), it.desc, it.looks, en.name, en.desc, en.looks].filter(Boolean).join(' ');
    return slotsOf(it).every(sl => BARE.keep.includes(sl)) || itemTagsOf(it).includes('open') || BARE.open.test(text);
  }
  // her worn things that come off in a bare moment (the wardrobe is not changed; readers borrow it)
  function bareOff(state) { return bareMoment(state) ? wornIds(wardrobe(state).her).filter(id => !bareStays(state, id)) : []; }
  // her look in a bare moment: what stays on, on a bare body ({ kind: 'bare' } when nothing stays)
  function bareLook(state, opt) {
    if (!bareMoment(state)) return null;
    const W = wardrobe(state), keep = Object.assign({}, W.her);
    let lk;
    try { W.her = Object.assign({}, keep); for (const id of bareOff(state)) offId(W.her, id); lk = outfitLook(state, opt); } finally { W.her = keep; }
    if (lk.kind !== 'worn') return { kind: 'bare', parts: [], words: [], hidden: 0, key: '@bare', bare: true, explicit: true };
    return Object.assign(lk, { bare: true, explicit: true, key: lk.key + '|bare' });
  }
  function closeNow(state) { const a = state.act; return !!(a && a.type === 'together' && isClose(a.key)); }
  // ---------- 0.9.2: ship watches — the phase of the game day ----------
  const WATCHES = ['morning', 'day', 'evening', 'night'];
  function watchView(state) {
    const f = (state.time % REL.gameDay) / REL.gameDay;
    return { watch: WATCHES[Math.min(3, Math.floor(f * 4))], day: Math.floor(state.time / REL.gameDay) + 1, progress: f, nextIn: Math.ceil(REL.gameDay - state.time % REL.gameDay) };
  }
  const watchOf = state => watchView(state).watch;
  // 0.18.3: the new-game screen — the ship's name, the difficulty and how well you two know each other at the start
  const SHIP_NAME_MAX = 30;
  function setShipName(state, name) {
    const n = String(name == null ? '' : name).replace(/[<>{}\[\]\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, SHIP_NAME_MAX);
    state.ship.name = n; return n;
  }
  const START_STAGES = ['acquaintances', 'friends', 'close'];
  function setupGame(state, o) {
    o = o || {};
    if (o.difficulty && THREAT.diff[o.difficulty]) state.difficulty = o.difficulty;
    if (START_STAGES.includes(o.stage)) setStartStage(state, o.stage);
    if (o.shipName != null) setShipName(state, o.shipName);
    return state;
  }
  // 0.18.2: a save slot's card — who, where and how far, read from the state (the UI only shows it)
  function saveSummary(state) {
    const c = state.companion || {}, ch = c.character || {};
    return { id: state.gameId || '', name: String(ch.name || 'Lyra').slice(0, 40), day: watchView(state).day, sector: sectorOf(state).name,
      ship: (state.ship && state.ship.name) || '', credits: Math.floor(state.credits || 0), stage: c.stage || (c.rel ? relStage(c.rel) : 'acquaintances'), hull: hullClass(state).name, test: !!state.test };
  }

  // ---------- 0.9.2: the drinks machine and being tipsy ----------
  // Both of you have a level 0-100 that drops with game time. Stages change her dice, her speech (told to the model) and
  // what she does on her own. The consent line is code: when she is drunk, acts of intimacy are a "not like this" with no
  // roll and no pressure; very drunk — only care. A night of too much leaves a hangover until the day watch.
  const TIPSY = { perDrink: 16, decay: 0.08, stages: [[0, 'sober'], [15, 'tipsy'], [35, 'merry'], [60, 'drunk'], [85, 'wasted']], hangoverFrom: 60, price: 12, enough: 60 };   // 16 a round: tipsy after 1, merry after 3, drunk after ~4-5 (owner 02.12: a little slower than 22)
  function tipsy(state) { const T = together(state); if (!T.tipsy) T.tipsy = { her: 0, captain: 0, peak: { her: 0, captain: 0 }, hangover: { her: -1, captain: -1 } }; return T.tipsy; }
  function tipsyStage(state, who) { const v = tipsy(state)[who]; let st = 'sober'; for (const [n, k] of TIPSY.stages) if (v >= n) st = k; return st; }
  const STAGE_IX = k => TIPSY.stages.findIndex(x => x[1] === k);
  function hungover(state, who) { const t = tipsy(state), w = watchView(state); return t.hangover[who] === w.day && w.watch === 'morning'; }
  const TIPSY_VOICE = {
    tipsy: 'You had a drink or two: you are looser, you laugh more, your jokes are bolder.',
    merry: 'You are merry from drinking: you say what you think, interrupt, flirt more easily; compliments and confessions come easier.',
    drunk: 'You are drunk: you mix up words, jump between topics, swing from laughing to being moved; you may sing or say something heartfelt. You are in no state for anything intimate tonight, and you say so if it comes up.',
    wasted: 'You are very drunk: short slurred phrases, you are falling asleep; you need care, nothing else.',
  };
  function tipsyTick(state, dt) {
    const t = tipsy(state), day = watchView(state).day;
    if (t.day == null) t.day = day;
    if (day !== t.day) { for (const who of ['her', 'captain']) if (t.peak[who] === t.day) t.hangover[who] = day; t.day = day; }   // the morning after a heavy night
    for (const who of ['her', 'captain']) {
      if (t[who] > 0) t[who] = Math.max(0, t[who] - TIPSY.decay * dt);
      if (t[who] >= TIPSY.hangoverFrom) t.peak[who] = day;
    }
  }
  // what happens when she is tipsy (picked by the game; the model plays it): by stage, from her state and her things
  const TIPSY_EVENTS = {
    tipsy: [{ k: 'laugh', text: 'You burst out laughing and tell the captain a silly story from your past.' }, { k: 'song', text: 'You put on your favourite music and hum along.' }],
    merry: [{ k: 'secret', text: 'Merry and open, you tell the captain something you have never said aloud before (make it true to who you are).', fact: 'One tipsy evening I told the captain a secret I had never said aloud.' },
            { k: 'dare', text: 'You dare the captain to a game of Speed — loser makes breakfast.' }, { k: 'flirt', text: 'You flirt with the captain, more openly than usual.' }],
    drunk: [{ k: 'confession', text: 'Drunk, you say something heartfelt about what the captain means to you. You will remember it in the morning.', fact: 'Drunk one night, I told the captain what they mean to me. I remember it.' },
            { k: 'hug', text: 'You ask the captain for a hug — just a hug, nothing more.' }, { k: 'cry', text: 'Something sad comes up and you cry a little; you need the captain to just be there.', stress: 50 }],
    wasted: [{ k: 'asleep', text: 'You fall asleep on the captain\'s shoulder. They help you to your cabin.', fact: 'The captain carried me to my cabin when I had too much to drink, and nothing else happened. I trust them for it.' }],
  };
  function tipsyEvent(state) {
    const st = tipsyStage(state, 'her'), list = (TIPSY_EVENTS[st] || []).filter(e => !e.stress || cond(state).stress >= e.stress);
    if (!list.length) return null;
    const e = list[Math.floor(roll(state) * list.length)];
    if (e.k === 'asleep') { const d = gainCapped(state, 'trust', 1); }
    return e;
  }

  // ---------- 0.9.2: joint projects and moments ----------
  // A project takes several sessions (each a light request roll, using up materials); the last one makes something real.
  const PROJECTS = {
    drone:  { name: 'Build a drone from scratch', room: 'workshop', sessions: 3, uses: [['tech'], ['metal']], result: 'her own drone (her help +0.03 for good)', moment: 'the drone you built together from scratch' },
    player: { name: 'Restore an old record player', room: 'cabin', sessions: 3, uses: [['tech'], ['metal']], result: 'a record player on display (music without a record)', moment: 'the old record player you brought back to life together' },
    garden: { name: 'Lay out a real garden', room: 'greenhouse', needsRoom: 'greenhouse', sessions: 3, uses: [['plant']], result: 'the greenhouse harvest doubles', moment: 'the garden you laid out together' },
  };
  for (const [k, P] of Object.entries(PROJECTS)) ACTIVITIES['project_' + k] = { name: P.name, room: P.room, time: 70, ease: 2, tags: ['project'], project: k, fx: { stress: -4, affinity: 1 }, wants: ['together'] };
  function projects(state) { const T = together(state); if (!T.projects) T.projects = {}; return T.projects; }
  const projectDone = (state, k) => !!(projects(state)[k] && projects(state)[k].done);
  // a moment: a first time worth remembering, written to her memory (once each)
  function moment(state, key, text) {
    const T = together(state); if (!T.moments) T.moments = [];
    if (T.moments.some(m => m.key === key)) return null;
    const m = { key, text, day: watchView(state).day };
    T.moments.push(m);
    return m;
  }

  // ---------- 0.9.3: closeness — her cabin, her invitation, a shared cabin ----------
  // Her cabin is her space: open when she invites you (her own wish, or a yes to your ask: an intimacy roll, size 2),
  // until the end of the game day; always open once you share a cabin. Sharing is a milestone: her yes to your ask
  // (an intimacy roll, size 3, easier after nights together) or her own offer; it ends if you drift apart (below "close").
  const CABIN = { sharedEase: 2, wishEase: 2, shareFrom: 'close', nightsToShare: 2, offerFrom: 'devoted', offerNights: 3, offerTrust: 70, offerEvery: 3, offerLasts: 600 };
  function cabin(state) { const T = together(state); if (!T.cabin) T.cabin = { until: -1, shared: false, nights: 0, offer: null, lastOffer: -99, asked: 0 }; return T.cabin; }
  const inviteWant = state => !!(state.companion && state.companion.wants && state.companion.wants.active.some(w => w.kind === 'invite'));
  function cabinOpen(state) { const C = cabin(state), sc = sceneHere(state); return C.shared || state.time < C.until || inviteWant(state) || !!(sc && sc.room === 'hers'); }   // 0.13.21: open while he is in it with her
  const stageIx = state => CHECK.stages.indexOf(state.companion.stage || relStage(state.companion.rel));
  const dayEnd = state => (Math.floor(state.time / REL.gameDay) + 1) * REL.gameDay;
  function cabinAskCheck(state) {
    if (!state.companion) return 'Nobody aboard.';
    if (state.act) return 'Busy: finish the current operation first.';
    if (state.encounter) return 'Finish the encounter first.';
    if (cabinOpen(state)) return 'Her cabin is open to you.';
    if (stageIx(state) < CHECK.stages.indexOf('friends')) return 'Not yet: this comes when you are closer.';
    return null;
  }
  function shareCheck(state) {
    if (!state.companion) return 'Nobody aboard.';
    if (state.act) return 'Busy: finish the current operation first.';
    if (state.encounter) return 'Finish the encounter first.';
    const C = cabin(state);
    if (C.shared) return 'You already share a cabin.';
    if (stageIx(state) < CHECK.stages.indexOf(CABIN.shareFrom)) return 'Not yet: this comes when you are close.';
    if (C.nights < CABIN.nightsToShare) return `First spend a few nights together (${C.nights}/${CABIN.nightsToShare}).`;
    return null;
  }
  // 0.13.25: an answer with no roll is told as it is (her yes holds: sure; her no holds, too drunk, too early: why not), never as "0%"
  const askView = (state, raw) => {
    const t = JSON.parse(JSON.stringify(state)); const ck = resolveAttempt(t, raw);
    if (!ck) return { reason: null, chance: null };
    if (ck.d20 !== null) return { reason: null, chance: Math.max(0.05, Math.min(0.95, (21 - (ck.dc - ck.mods.reduce((a, m) => a + m.v, 0))) / 20)) };
    if (ck.yes) return { reason: null, chance: 1, yes: true };
    return { reason: ck.held ? 'She said no a moment ago.' : ck.consent ? 'Not like this: she has had too much to drink.' : ck.gated ? 'Too early in your relationship for this.' : 'Not now.', chance: null };
  };
  const askCabinRaw = () => ({ attempt: true, type: 'intimacy', size: 2, goal: 'her_cabin', ease: 1 });
  const askShareRaw = state => ({ attempt: true, type: 'intimacy', size: 3, goal: 'shared_cabin', ease: Math.min(4, cabin(state).nights - CABIN.nightsToShare + 2) });
  function cabinView(state) {
    const C = cabin(state), a = cabinAskCheck(state), sh = shareCheck(state);
    return { open: cabinOpen(state), shared: C.shared, invited: inviteWant(state) || state.time < C.until, nights: C.nights, offer: C.offer && state.time < C.offer.until ? true : false,
      ask: a ? { reason: a, chance: null } : askView(state, askCabinRaw()), share: sh ? { reason: sh, chance: null } : askView(state, askShareRaw(state)) };
  }
  // ask to come in: her yes opens her cabin until the end of the day
  function askCabin(state) {
    const why = cabinAskCheck(state);
    if (why) return fail(why);
    const ck = resolveAttempt(state, askCabinRaw()); commitAttempt(state);
    const yes = ck.outcome === 'success';
    if (yes) cabin(state).until = dayEnd(state);
    const mo = yes ? moment(state, 'cabin', 'the first time she let you into her cabin') : null;
    return { ok: true, events: [{ type: 'cabinAsk', yes, outcome: ck.outcome, line: ck.line, moment: mo ? mo.text : null, fact: mo ? `A moment I keep: ${mo.text}.` : null }] };
  }
  function moveIn(state) {
    const C = cabin(state); C.shared = true; C.offer = null; C.since = Math.floor(state.time);
    celebrate(state, 'moving into one cabin');
    const mo = moment(state, 'shared', 'the day you moved into one cabin');
    return mo;
  }
  // ask her to share a cabin: her yes through dice
  function askShare(state) {
    const why = shareCheck(state);
    if (why) return fail(why);
    const ck = resolveAttempt(state, askShareRaw(state)); commitAttempt(state);
    const yes = ck.outcome === 'success';
    const mo = yes ? moveIn(state) : null;
    return { ok: true, events: [{ type: 'cabinShare', yes, outcome: ck.outcome, line: ck.line, moment: mo ? mo.text : null, fact: yes ? 'The captain and I moved into one cabin. It was my choice too.' : null }] };
  }
  // her own offer: no roll (it is her wish); the captain says yes or not yet
  function answerShare(state, yes) {
    const C = cabin(state);
    if (!C.offer || state.time >= C.offer.until) return fail('No offer.');
    C.offer = null;
    if (!yes) { const d = lose(state, 'affinity', 1); return { ok: true, events: [{ type: 'cabinShare', yes: false, declined: true, line: d ? `affinity −${-d}` : '' }] }; }
    const mo = moveIn(state);
    return { ok: true, events: [{ type: 'cabinShare', yes: true, hers: true, moment: mo ? mo.text : null, fact: 'I asked the captain to share my cabin, and they said yes.' }] };
  }
  // once a game day: she may offer to share; a shared cabin ends if you drift apart
  function cabinTick(state) {
    const C = cabin(state), events = [], day = Math.floor(state.time / REL.gameDay), c = state.companion;
    if (C.shared && stageIx(state) < CHECK.stages.indexOf(CABIN.shareFrom)) {
      C.shared = false; C.until = -1;
      events.push({ type: 'cabinLost', fact: 'I moved back into my own cabin: we have drifted apart.' });
    }
    if (!C.shared && !C.offer && day - C.lastOffer >= CABIN.offerEvery && stageIx(state) >= CHECK.stages.indexOf(CABIN.offerFrom) && C.nights >= CABIN.offerNights &&
        c.rel.trust >= CABIN.offerTrust && !['annoyed', 'sad'].includes(c.mood) && !injured(state)) {
      C.lastOffer = day; C.offer = { until: Math.floor(state.time) + CABIN.offerLasts };
      events.push({ type: 'cabinOffer' });
    }
    return events;
  }

  // ---------- testing: the owner's button to try late-game closeness right away ----------
  // Not a game mechanic: it marks the save as a test save for good (shown in Settings), so a played save is never mistaken for it.
  function testMaxRelationship(state) {
    const c = state.companion;
    if (!c) return fail('Nobody aboard.');
    c.rel.trust = c.rel.affinity = c.rel.intimacy = 100;
    updateStage(state, true);
    c.cond = Object.assign(cond(state), { energy: 100, stress: 0 });
    c.mood = 'happy'; c.injury = null;
    if (c.checks) c.checks.goals = {};
    cabin(state).until = dayEnd(state);
    state.test = true;
    return { ok: true, events: [{ type: 'testMax' }] };
  }

  // ---------- 0.9.1: rituals — what you do regularly becomes yours ----------
  // An activity done on RITUAL.days different game days within the last RITUAL.window days is a ritual: a small steady bonus;
  // missed for RITUAL.missAfter days she notices (once); after RITUAL.lapseAfter days without it, it fades.
  function ritualDays(state, key) {
    const today = Math.floor(state.time / REL.gameDay);
    return new Set(together(state).recent.filter(r => r.key === key && today - Math.floor(r.t / REL.gameDay) < RITUAL.window).map(r => Math.floor(r.t / REL.gameDay)));
  }
  function isRitual(state, key) {
    if (ACTIVITIES[key] && ACTIVITIES[key].project) return false;   // 0.9.2: a project is not a ritual
    const T = together(state), today = Math.floor(state.time / REL.gameDay);
    const last = T.recent.filter(r => r.key === key).reduce((m, r) => Math.max(m, Math.floor(r.t / REL.gameDay)), -1e9);
    if (today - last >= RITUAL.lapseAfter) return false;
    const days = new Set(T.recent.filter(r => r.key === key && last - Math.floor(r.t / REL.gameDay) < RITUAL.window).map(r => Math.floor(r.t / REL.gameDay)));
    return days.size >= RITUAL.days;
  }
  function ritualsView(state) {
    const today = Math.floor(state.time / REL.gameDay);
    return Object.keys(ACTIVITIES).filter(k => isRitual(state, k)).map(k => {
      const last = together(state).recent.filter(r => r.key === k).reduce((m, r) => Math.max(m, Math.floor(r.t / REL.gameDay)), 0);
      return { key: k, name: ACTIVITIES[k].name, missed: today - last >= RITUAL.missAfter };
    });
  }
  // she notices a missed ritual (once per lapse), as part of the game's clock
  function ritualsTick(state) {
    const T = together(state);
    if (!T.noticed) T.noticed = {};
    for (const r of ritualsView(state)) {
      if (!r.missed) { delete T.noticed[r.key]; continue; }
      if (T.noticed[r.key]) continue;
      T.noticed[r.key] = true;
      pushCompanionEvent(state, 'ritualMissed', 2, `You miss your ritual with the captain: ${r.name.toLowerCase()}. It has been a couple of days. Mention it in your own way, if it fits.`,
        { note: `${companionName(state)} misses your ritual: ${r.name}.`, noteKind: 'want' });
    }
  }
  // her skills grow from time together (0.9.1: drones — a little more help, capped)
  // 0.15.2: her skills are one system — Drones and Tech 1-100 (`herProg`). What used to be a separate 0-5 drone counter is now
  // read from Drones: a drone level every `step` past the start (at most `max`), for probes, steering and her help.
  const HER_SKILL = { per: 3, max: 5, step: 4, helpPerLevel: 0.01, use: 0.6, fix: 0 };
  const herDroneLevel = state => { const P = state.companion && herProg(state); return P ? Math.max(0, Math.min(HER_SKILL.max, Math.floor((herSkillEff(state, 'drones') - SHIPCHK.start) / HER_SKILL.step))) : 0; };
  // her pace at the card game: not a skill, the game's hidden setting (0-10), a little quicker with every game
  const herPace = state => together(state).pace || 0;
  const paceUp = state => { const T = together(state); T.pace = Math.min(10, (T.pace || 0) + 0.5); };

  // ---------- 0.9.1: the card game Speed (Spit) — played on screen, she plays by code ----------
  // A real-time game: each has 5 cards in hand and a side pile; two centre piles; anyone plays a card one higher or lower
  // (Ace wraps to King) onto either centre pile; when nobody can play, both flip a card from the spare piles onto the
  // centres. First to run out of cards wins. Her pace comes from her state and her skill; the deal and her timing come from
  // the seed, so a reload cannot change a game; a game left in the middle counts as a loss.
  const SPEED = { hand: 5, side: 15, spare: 5, base: 1600, min: 650, jitter: 400, skillStep: 70, mistake: 0.12, sameRank: false };
  function speedPace(state) {
    const k = cond(state), sk = herPace(state);
    let ms = SPEED.base - SPEED.skillStep * Math.min(10, sk) - (k.energy - 50) * 4 + (k.stress - 30) * 5;
    if (['happy', 'playful', 'excited'].includes(state.companion.mood)) ms -= 150;
    if (['tired', 'sad'].includes(state.companion.mood)) ms += 200;
    if (state.together && state.together.tipsy) ms += 180 * Math.max(0, STAGE_IX(tipsyStage(state, 'her')));   // 0.9.2: slower when tipsy
    return { ms: Math.max(SPEED.min, Math.round(ms)), mistake: Math.max(0.03, Math.min(0.3, SPEED.mistake + (k.stress - 30) / 400 - sk / 100)) };
  }
  function newSpeed(seed) {
    const r = mulberry32(seed);
    const deck = []; for (let i = 0; i < 52; i++) deck.push(1 + (i % 13));
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    const take = n => deck.splice(0, n);
    return { you: { hand: take(SPEED.hand), side: take(SPEED.side) }, her: { hand: take(SPEED.hand), side: take(SPEED.side) },
      spare: [take(SPEED.spare), take(SPEED.spare)], centre: [take(1), take(1)], rnd: seed >>> 0, over: null, moves: 0 };
  }
  const speedFits = (card, top, same) => { const d = Math.abs(card - top); return d === 1 || d === 12 || (same && d === 0); };
  function speedCan(g, who) { const p = g[who]; return p.hand.some(c => g.centre.some(pile => speedFits(c, pile[pile.length - 1], g.same))); }
  function speedRefill(p) { while (p.hand.length < SPEED.hand && p.side.length) p.hand.push(p.side.shift()); }
  function speedLeft(p) { return p.hand.length + p.side.length; }
  // play the card at hand index i onto a centre pile (the first that fits, or the one given)
  function speedPlay(g, who, i, pileIx) {
    if (g.over) return false;
    const p = g[who], c = p.hand[i];
    if (c == null) return false;
    const piles = pileIx == null ? [0, 1] : [pileIx];
    const pi = piles.find(k => speedFits(c, g.centre[k][g.centre[k].length - 1], g.same));
    if (pi == null) return false;
    g.centre[pi].push(c); p.hand.splice(i, 1); speedRefill(p); g.moves++;
    if (!speedLeft(p)) g.over = who;
    return true;
  }
  // nobody can play: flip a spare card onto each centre (or reshuffle the centres under when the spares run out)
  function speedFlip(g) {
    if (g.over || speedCan(g, 'you') || speedCan(g, 'her')) return false;
    for (let k = 0; k < 2; k++) {
      if (!g.spare[k].length) { const under = g.centre[k].splice(0, g.centre[k].length - 1); g.spare[k] = under; }
      if (g.spare[k].length) g.centre[k].push(g.spare[k].shift());
    }
    if (!g.spare[0].length && !g.spare[1].length && !speedCan(g, 'you') && !speedCan(g, 'her')) g.over = speedLeft(g.you) <= speedLeft(g.her) ? 'you' : 'her';
    return true;
  }
  // her move: deterministic from the game's own random stream; sometimes she misses a chance (a "mistake")
  function speedHerTurn(g, pace) {
    if (g.over) return false;
    g.rnd = hash32(g.rnd, 'her');
    const r = mulberry32(g.rnd)();
    if (r < pace.mistake) return false;
    for (let i = 0; i < g.her.hand.length; i++) if (speedPlay(g, 'her', i)) return true;
    return false;
  }
  function speedDelay(g, pace) { g.rnd = hash32(g.rnd, 'wait'); return Math.round(pace.ms + (mulberry32(g.rnd)() - 0.5) * SPEED.jitter); }
  // the result comes back from the screen; a game left in the middle is a loss (see migrate / finishSpeed)
  function finishSpeed(state, res) {
    const T = together(state), live = T.speed && T.speed.live;
    if (!live) return fail('No game.');
    const won = !!(res && res.won), close = res && Math.abs((res.youLeft || 0) - (res.herLeft || 0)) <= 2;
    T.speed.live = null;
    if (live.key === 'strip') return stripHand(state, won, !!(res && res.abandoned));
    T.speed[won ? 'captain' : 'her']++;
    paceUp(state);
    const ev = finishActivity(state, { key: 'cards', outcome: live.outcome, scene: live.scene, speed: { won, close, abandoned: !!(res && res.abandoned), score: [T.speed.captain, T.speed.her] } });
    return { ok: true, events: ev };
  }
  // ---------- 0.12.9: strip Speed ----------
  // What is on: real worn things in the clothing slots, outermost first; an empty basic slot is the everyday piece (boots,
  // top, trousers, underwear), so the game is never empty. Nothing leaves the wardrobe: things come off for the game only,
  // and both dress again when it ends. The loser of a hand takes off the next piece. Her last piece is her own call
  // (an intimacy roll, size 3: a no ends the game with a laugh); his last piece she may forgive (from the seed, fixed).
  const STRIP_WHY = { enough: 'the captain called it a night', left: 'the captain walked away from the table', stop: 'you stopped it', bare: 'someone had nothing left on' };
  // 0.14.0: more pieces, as in life: jewellery, shoes, the outer layer, top, bottom, legwear, then her bra and panties
  // (piercings stay on); a dress comes off as one piece
  const STRIP = { order: ['ears', 'wrist', 'neck', 'ring', 'ring2', 'head', 'face', 'feet', 'outer', 'top', 'bottom', 'legs', 'bra', 'panties'],
    basic: { you: { feet: 'boots', top: 'top', bottom: 'trousers', panties: 'underwear' }, her: { feet: 'boots', top: 'top', bottom: 'trousers', bra: 'bra', panties: 'panties' } }, forgive: 0.5, likeEase: 2 };
  function stripPieces(state, who) {
    const W = wardrobe(state)[who === 'you' ? 'captain' : 'her'], seen = new Set(), B = STRIP.basic[who === 'you' || herSex(state) === 'man' ? 'you' : 'her'];   // 0.17.8: a man has no bra
    return STRIP.order.map(sl => { const it = W[sl] && items(state).find(x => x.id === W[sl]);
      if (it) { if (seen.has(it.id)) return null; seen.add(it.id); return { slot: sl, name: itemName(it) }; }
      return B[sl] && !W[sl] ? { slot: sl, name: (who === 'you' ? 'your ' : 'her ') + B[sl] } : null; }).filter(Boolean);
  }
  function stripLeft(state, who) { const S = state.together && state.together.strip; return stripPieces(state, who).filter(p => !S || !S.off[who].includes(p.slot)); }
  function stripView(state) {
    const S = state.together && state.together.strip;
    if (!S) return null;
    const off = who => stripPieces(state, who).filter(p => S.off[who].includes(p.slot)).map(p => p.name);
    return { hand: S.hand, you: { on: stripLeft(state, 'you').map(p => p.name), off: off('you') }, her: { on: stripLeft(state, 'her').map(p => p.name), off: off('her') }, over: !!S.over };
  }
  function stripHand(state, won, abandoned) {
    const T = together(state), S = T.strip;
    if (!S) return fail('No game.');
    S.hand++;
    T.speed[won ? 'captain' : 'her']++;
    paceUp(state);
    const loser = won ? 'her' : 'you', left = stripLeft(state, loser);
    const ev = { type: 'stripHand', hand: S.hand, won, loser, score: [T.speed.captain, T.speed.her], offscreen: !(state.companion.settings && state.companion.settings.adult) };
    if (abandoned) { ev.abandoned = true; return { ok: true, events: [ev].concat(stripEnd(state, 'left')) }; }
    const last = left.length <= 1;
    if (last && loser === 'her') {
      const ck = resolveAttempt(state, { attempt: true, type: 'intimacy', size: 3, goal: 'strip_last', ease: herLikes(state).includes('strip') ? STRIP.likeEase : 0 }); commitAttempt(state);
      ev.check = ck.line;
      if (ck.outcome !== 'success') { ev.stop = true; S.over = true; S.why = 'stop'; return { ok: true, events: [ev], over: true }; }
    }
    if (last && loser === 'you' && hash32(state.seed, 'strip', S.seed, S.hand) / 4294967296 < STRIP.forgive) ev.forgave = left[0].name;
    else if (left.length) { S.off[loser].push(left[0].slot); ev.off = left[0].name; }
    if (stripLeft(state, loser).length === 0) { ev.bare = loser; S.over = true; S.why = 'bare'; }
    ev.view = stripView(state);
    return { ok: true, events: [ev], over: !!S.over };
  }
  // another hand: no new roll (she agreed to the game), a new deal from the seed
  function stripNext(state) {
    const T = together(state), S = T.strip;
    if (!S || S.over) return fail('The game is over.');
    if (T.speed && T.speed.live) return fail('A hand is still on the table.');
    const seed = hash32(state.seed, 'strip', S.seed, S.hand + 1);
    T.speed.live = { seed, outcome: 'success', line: '', scene: S.scene, key: 'strip' };
    return { ok: true, events: [{ type: 'stripDeal', hand: S.hand + 1, speed: { seed, her: speedPace(state) }, strip: stripView(state) }] };
  }
  // the game ends (the captain's "enough", her stop, a bare loser, or a hand walked away from): both dress again
  function stripEnd(state, why) {
    const T = together(state), S = T.strip;
    if (!S) return fail('No game.');
    const v = stripView(state); T.strip = null; if (T.speed) T.speed.live = null;
    return finishActivity(state, { key: 'strip', outcome: 'success', scene: S.scene, strip: { hands: S.hand, why: why || 'enough', you: v.you.off, her: v.her.off }, speed: { won: T.speed.captain >= T.speed.her, score: [T.speed.captain, T.speed.her] } });
  }
  function stopStrip(state) { const S = together(state).strip; return S ? { ok: true, events: stripEnd(state, S.why || 'enough') } : fail('No game.'); }
  // 0.17.11 (owner 07.12: «time is money; show what an action may raise»): the relationship gains of an activity before
  // any cap, the one formula finishActivity also uses, so the card's hint never lies. No side effects.
  function actGainRaw(state, key, outcome) {
    const A = ACTIVITIES[key], c = state.companion, T = together(state);
    const day = Math.floor(state.time / REL.gameDay);
    const again = T.recent.filter(r => r.key === key && Math.floor(r.t / REL.gameDay) === day).length;
    const loves = lovesIt(state, key);
    const mult = Math.pow(TOGETHER.again, again) * (outcome === 'partial' ? TOGETHER.partial : 1);
    const fx = A.fx || {};
    const ritual = isRitual(state, key);
    const roomBoost = (key === 'stars' && (hasRoom(state, 'dome') || nearNebula(state))) || (key === 'music' && hasRoom(state, 'music')) ? 1 : 0;
    const watchBoost = A.best && A.best.includes(watchOf(state)) ? 1 : 0;   // 0.9.2: the right time of the day
    const cel = key === 'drink' && T.celebrate && state.time - T.celebrate.t < REL.gameDay ? T.celebrate.what : null;   // a toast
    const stage = CHECK.stages.indexOf(c.stage || relStage(c.rel));
    const n = mult >= 0.5 || again === 0 ? {
      affinity: (fx.affinity || 0) + (loves ? TOGETHER.love : 0) + roomBoost + watchBoost + (cel ? 1 : 0) + (ritual && again === 0 ? RITUAL.bonusAff : 0),
      trust: fx.trust || 0,
      intimacy: fx.intimacy || (fx.intimacyFrom && stage >= CHECK.stages.indexOf(fx.intimacyFrom)) ? fx.intimacy || 1 : 0,
    } : { affinity: 0, trust: 0, intimacy: 0 };
    for (const k of REL_KEYS) n[k] = n[k] ? Math.max(1, Math.round(n[k] * mult)) : 0;
    return { n, again, loves, mult, ritual, roomBoost, watchBoost, cel };
  }
  // What the card shows: the gains as they would land now (the daily cap counted), and the kind of shared moment.
  function actGain(state, key) {
    const raw = actGainRaw(state, key), r = state.companion.rel, day = Math.floor(state.time / REL.gameDay);
    const used = r.day === day ? r.gained : { trust: 0, affinity: 0, intimacy: 0 };
    const gain = {}, capped = [];
    for (const k of REL_KEYS) if (raw.n[k]) { const d = Math.min(raw.n[k], Math.max(0, REL.dayCap - used[k])); if (d) gain[k] = d; else capped.push(k); }
    const mo = momentOf(state, { type: 'together', key, outcome: 'success' });
    return { gain, capped, again: raw.again, moment: mo ? mo[0] : null, momentLabel: mo ? MOMENT.label[mo[0]] : null };
  }
  function finishActivity(state, act) {
    const A = ACTIVITIES[act.key], c = state.companion, T = together(state);
    const day = Math.floor(state.time / REL.gameDay);
    const raw = actGainRaw(state, act.key, act.outcome), { again, loves, mult, ritual, roomBoost, watchBoost, cel } = raw;
    const fx = A.fx, ch = [];
    if (act.key === 'drink') { const tp = tipsy(state); tp.her = Math.min(100, tp.her + TIPSY.perDrink); tp.captain = Math.min(100, tp.captain + TIPSY.perDrink); if (cel) T.celebrate = null; }
    if (ritual) stressAdd(state, RITUAL.bonusStress);
    if (fx.stress) stressAdd(state, fx.stress * mult * (loves ? 1.5 : 1) * (roomBoost ? 1.5 : 1));
    const healed = A.heal && injured(state) ? { e0: cond(state).energy } : null;
    if (healed) state.companion.injury.tended = true;   // 0.11.5: a dressed wound: the energy cap rises
    if (fx.energy) energyAdd(state, fx.energy * mult);
    if (healed) healed.energy = Math.round(cond(state).energy - healed.e0);
    const gain = (k, n) => { if (!n) return; const d = gainCapped(state, k, n); if (d) ch.push(`${k} +${d}`); };
    gain('affinity', raw.n.affinity); gain('trust', raw.n.trust); gain('intimacy', raw.n.intimacy);   // 0.17.11: one formula with the card
    // variety: the third different activity of the day is worth a little more
    const kinds = new Set(T.recent.filter(r => Math.floor(r.t / REL.gameDay) === day).map(r => r.key));
    const variety = !kinds.has(act.key) && kinds.size + 1 >= RITUAL.varietyAt && !T.recent.some(r => r.variety && Math.floor(r.t / REL.gameDay) === day);
    if (variety) gain('affinity', 1);
    T.recent = T.recent.concat({ key: act.key, t: Math.floor(state.time), variety: variety || undefined }).slice(-60);
    T.n++;
    if (act.key === 'drones') for (let i = 0; i < 2; i++) herLearn(state, 'drones', HER_SKILL.fix);
    if (act.key === 'bay') for (const k of herRole(state).skills) for (let i = 0; i < 2; i++) herLearn(state, k, HER_SKILL.fix);   // 0.17.0a   // 0.15.2: fixing them together teaches her Drones (about a level a session)
    if (A.harvest) addItem(state, A.harvest, 1, { origin: 'crafted', owner: 'ship', q: 2 });
    if (A.heal && state.companion.injury && state.time < state.companion.injury.until) state.companion.injury.until = state.time + (state.companion.injury.until - state.time) * A.heal;
    const nowRitual = !ritual && isRitual(state, act.key);
    // 0.9.2: a project session; the last one makes something real
    let projectStep = null;
    if (A.project) {
      const P = PROJECTS[A.project], pr = projects(state)[A.project] || (projects(state)[A.project] = { n: 0, done: false });
      pr.n = Math.min(P.sessions, pr.n + (act.outcome === 'partial' ? 0.5 : 1));
      if (pr.n >= P.sessions && !pr.done) {
        pr.done = true;
        if (A.project === 'player') { const it = addItem(state, 'craft.decor', 1, { unique: true, origin: 'crafted', owner: 'captain', q: 3, rarity: 2, value: 120, name: 'Restored record player', tags: ['decor', 'music', 'cosy', 'handmade'], named: true, looks: 'an old record player, polished and humming again' }); it.placed = items(state).filter(x => x.placed).length < DECOR.slots; }
        celebrate(state, 'a finished project');
      }
      projectStep = { n: pr.n, of: P.sessions, done: pr.done, name: P.name, result: P.result };
    }
    // 0.9.2: a first time worth remembering
    const firsts = TOGETHER_FIRSTS;
    if (act.key === 'night' && act.outcome !== 'refused') cabin(state).nights++;   // 0.9.3
    let mo = act.outcome !== 'refused' && firsts[act.key] ? moment(state, act.key, firsts[act.key]) : null;
    if (projectStep && projectStep.done) mo = moment(state, 'project_' + A.project, PROJECTS[A.project].moment);
    // 0.9.2: being tipsy: something happens (the game picks; the model plays it)
    const te = act.key === 'drink' ? tipsyEvent(state) : null;
    if (ch.length) updateStage(state);
    if (A.harvest && projectDone(state, 'garden')) addItem(state, A.harvest, 1, { origin: 'crafted', owner: 'ship', q: 2 });   // a real garden: twice the harvest
    // 0.12.10: a new book or film is a shared topic: a fact for her memory (once per thing)
    const rd = act.read && act.read.fresh && act.outcome !== 'refused' ? act.read : null;
    let fit = null;   // 0.12.11: after the gym, the next rest restores more; the captain's melee learns (its daily cap holds)
    if (act.key === 'train') { T.fit = Math.floor(state.time) + REL.gameDay; fit = { combat: practice(state, 'combat', GYM.melee * mult) }; }
    if (rd) T.read = (T.read || []).concat(rd.key).slice(-40);
    return [{ type: 'together', key: act.key, name: A.name, outcome: act.outcome, loves, again, healed: healed ? healed.energy : undefined, scene: act.sceneStart ? !!te || !!(projectStep && projectStep.done) : act.scene || !!mo || !!te, played: !!act.sceneStart, used: act.used, ritual, nowRitual, variety, speed: act.speed || null, strip: act.strip || null, fit, harvest: A.harvest ? ITEM_DEFS[A.harvest].name : null,
      watch: watchBoost ? watchOf(state) : null, toast: cel, tipsy: act.key === 'drink' ? tipsyStage(state, 'her') : null, tipsyEvent: te ? te.text : null, project: projectStep, moment: mo ? mo.text : null,
      fact: mo ? `A moment I keep: ${mo.text} with the captain.` : te && te.fact ? te.fact : rd ? `The captain and I ${rd.verb} "${rd.name}" together: something we share and can talk about.` : null, read: act.read || null,
      intimate: A.intimate || null, offscreen: A.intimate ? !(c.settings && c.settings.adult) : null, shared: A.invite ? cabin(state).shared : null,
      relLines: ch.length ? [`${ch.join(', ')} (time together: ${A.name.toLowerCase()})`] : [] }];
  }

  // ---------- 0.7.1: decor — things on display make the ship a home ----------
  const DECOR = { slots: 6, cosyMax: 10, perSec: 0.004, cosyRoll: 5 };   // 0.15.5: a cosy ship (cosyRoll+) gives +1 to her comfort / request rolls aboard
  const isDecor = x => ['decor', 'other'].includes((ITEM_DEFS[x.def] || {}).kind);   // 0.15.5: an Other thing can go on display
  function placeDecor(state, itemId) {
    const it = items(state).find(x => x.id === itemId && x.owner === 'captain');
    if (!it || !isDecor(it)) return fail('That is not something to put on display.');
    if (!it.placed && items(state).filter(x => x.placed).length >= DECOR.slots) return fail(`No free place on display (${DECOR.slots} places).`);
    it.placed = !it.placed;
    return { ok: true, events: [{ type: 'decor', itemId, name: itemName(it), placed: it.placed }] };
  }
  // what is on display: yours (placed) and hers (decor she was given sits in her cabin)
  function decorItems(state) { return items(state).filter(x => isDecor(x) && (x.placed || x.owner === 'her')); }
  function cosiness(state) {
    const n = decorItems(state).reduce((t, x) => t + 1 + itemRarity(x) + (itemTagsOf(x).includes('handmade') ? 1 : 0) + (itemTagsOf(x).some(g => ['cosy', 'glowing', 'plant', 'music'].includes(g)) ? 1 : 0), 0);
    return Math.min(DECOR.cosyMax, n);
  }

  function startRest(state) {
    if (!docked(state)) return fail('You can only rest docked at a station.');
    if (state.credits < REST.price) return fail(`Quarters cost ${REST.price} credits.`);
    state.credits -= REST.price;
    state.act = { type: 'rest', elapsed: 0, duration: REST.time };
    return { ok: true, events: [{ type: 'restStart' }] };
  }

  // ---------- dice checks: the game decides attempts, the model only plays the outcome ----------
  // An attempt = the player tries to get something from her (persuade / request / intimacy / risk / comfort).
  // Rolls happen before her reply and are fixed in the save. Pushing after a "no" builds pressure.
  const CHECK = {
    types: ['persuade', 'request', 'intimacy', 'risk', 'comfort'],
    dc: { 1: 8, 2: 12, 3: 16 },
    partial: 4,                 // short by 1..4: "not now" / "yes, but"
    stat: {
      persuade: { trust: 0.6, affinity: 0.4 }, request: { affinity: 0.6, trust: 0.4 }, intimacy: { intimacy: 0.6, affinity: 0.4 },
      risk: { trust: 1 }, comfort: { affinity: 0.5, intimacy: 0.5 },
    },
    main: { persuade: 'trust', request: 'affinity', intimacy: 'intimacy', risk: 'trust', comfort: 'affinity' },   // also what a success grows
    grow: { words: 1, act: 2, crit: 1 },   // success: words +1, acts / bigger asks +2, natural 20 +1 more (daily cap applies)
    stages: ['strangers', 'acquaintances', 'friends', 'close', 'devoted'],
    stageMod: { strangers: -6, acquaintances: -4, friends: -2, close: 0, devoted: 2 },   // intimacy only
    stageNeed: { 1: 'friends', 2: 'close', 3: 'devoted' },                              // intimacy: 2 stages short = no roll
    goalPenalty: 3, otherPenalty: 1,
    inScene: 6,                 // 0.13.25: a new step of the same size inside her yes: rolled, with this bonus
    noticeAt: 1,                // pressure on this goal before the attempt: 1 = she notices you push
    hurtAt: 2,                  // 2+ = she understands what is going on: trust (and affinity for intimacy) -1, stress +5
    hurtDayCap: 3,
    hurtStress: 5, hurtStressCap: 10,   // 0.18.11 (owner 07.12): stress from pushing, at most this much a game day              // max loss per stat per game day from pushing
    decay: 300,                 // game seconds of shared time (flying, drilling) per -1 pressure; chatting does not count
    // Words (intimacy size 1: compliments, flirting, confessions) are not a siege: softer pressure, kept apart from other goals.
    words: { goalPenalty: 1, noticeAt: 2, hurtAt: 4 },
    giftWindow: 600, badWindow: 120,
  };
  function checks(state) {
    const c = state.companion;
    if (!c.checks) c.checks = { goals: {}, lost: { day: -1, trust: 0, affinity: 0, intimacy: 0 }, pending: null, n: 0 };
    return c.checks;
  }
  const GOON_GOAL = /(^|[_:])(continue|continuing|continues|keep|keep_going|go_on|going_on|carry_on|resume|more|again|dont_stop|do_not_stop|not_stop)(_|$)/;
  // 0.18.10: the explicit steps she said yes to in this moment (for the classifier: going on with one keeps its key)
  function agreedGoals(state) { const g = checks(state).granted; return g && grantedLive(state, g) && Array.isArray(g.goals) ? g.goals.slice(-8) : []; }
  function goalPressure(state, g) { return g ? Math.max(0, g.p - Math.floor((state.time - g.t) / CHECK.decay)) : 0; }
  function setPressure(state, key, p, words) {
    const ck = checks(state);
    if (p <= 0) delete ck.goals[key]; else ck.goals[key] = Object.assign({ p, t: state.time }, words ? { w: true } : {});
  }
  function relaxPressure(state, n) {
    const ck = checks(state);
    for (const key of Object.keys(ck.goals)) setPressure(state, key, goalPressure(state, ck.goals[key]) - n, ck.goals[key].w);
  }
  const isWords = a => a.type === 'intimacy' && a.size === 1;
  function pressureRules(a) {
    return isWords(a) ? CHECK.words : { goalPenalty: CHECK.goalPenalty, noticeAt: CHECK.noticeAt, hurtAt: CHECK.hurtAt };
  }
  // Open goals with pressure, for the UI and for the classifier (so the same ask keeps the same key).
  function pressureView(state) {
    const ck = checks(state), out = [];
    for (const [key, g] of Object.entries(ck.goals)) { const p = goalPressure(state, g); if (p > 0) out.push({ goal: key, pressure: p, words: !!g.w }); }
    return out;
  }
  function normAttempt(a) {
    if (!a || !a.attempt || !CHECK.types.includes(a.type)) return null;
    const size = Math.max(1, Math.min(3, Math.round(Number(a.size) || 1)));
    let slug = String(a.goal || '').toLowerCase().replace(/^[a-z]+:/, '').replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'general';
    return { type: a.type, size, goal: a.type + ':' + slug };
  }
  // 0.18.11: stress from being pushed, capped a game day like the stats
  function pushStress(state) {
    const ck = checks(state), day = Math.floor(state.time / REL.gameDay);
    if (ck.lost.day !== day) ck.lost = { day, trust: 0, affinity: 0, intimacy: 0 };
    const d = Math.min(CHECK.hurtStress, Math.max(0, CHECK.hurtStressCap - (ck.lost.stress || 0)));
    if (d) { ck.lost.stress = (ck.lost.stress || 0) + d; stressAdd(state, d); }
  }
  function lose(state, key, n) {
    const ck = checks(state), r = state.companion.rel;
    const day = Math.floor(state.time / REL.gameDay);
    if (ck.lost.day !== day) ck.lost = { day, trust: 0, affinity: 0, intimacy: 0 };
    const d = Math.min(n, Math.max(0, CHECK.hurtDayCap - ck.lost[key]));
    if (!d) return 0;
    ck.lost[key] += d;
    const before = r[key];
    r[key] = clamp01(r[key] - d);
    return r[key] - before;
  }
  function gainCapped(state, key, n) {
    const r = state.companion.rel;
    const day = Math.floor(state.time / REL.gameDay);
    if (r.day !== day) { r.day = day; r.gained = { trust: 0, affinity: 0, intimacy: 0 }; }
    const d = Math.min(n, Math.max(0, REL.dayCap - r.gained[key]));
    if (!d) return 0;
    r.gained[key] += d;
    const before = r[key];
    r[key] = clamp01(r[key] + d);
    return r[key] - before;
  }
  const cap = s => s[0].toUpperCase() + s.slice(1);
  // Daily limit made visible: is a stat full for this game day, and what the player sees about it.
  function capFull(state, key) {
    const r = state.companion.rel;
    return r.day === Math.floor(state.time / REL.gameDay) && (r.gained || {})[key] >= REL.dayCap;
  }
  const LIMIT = 'daily limit reached';
  function limitTag(state, keys) { const k = keys.filter(x => capFull(state, x)); return k.length ? `${k.join(', ')}: ${LIMIT}` : ''; }
  function todayView(state) {
    const r = state.companion.rel, day = Math.floor(state.time / REL.gameDay), g = r.day === day && r.gained ? r.gained : {};
    return { gained: { trust: g.trust || 0, affinity: g.affinity || 0, intimacy: g.intimacy || 0 }, cap: REL.dayCap,
      resetIn: Math.ceil((day + 1) * REL.gameDay - state.time) };
  }

  // Resolve an attempt the classifier found. Returns the check (also kept as pending until her reply arrives).
  function resolveAttempt(state, raw) {
    const a = normAttempt(raw);
    if (!a) return null;
    const c = state.companion, ck = checks(state);
    // re-sent after a failed reply (no game time passed): same roll, same consequences
    if (ck.pending && ck.pending.goal === a.goal && ck.pending.t === Math.floor(state.time)) return ck.pending;
    const rel = c.rel, k = cond(state), stage = relStage(rel), mood = c.mood;
    const mods = [];
    const add = (v, label, why) => { if (v) mods.push({ v, label, why }); };

    let sv = 0;
    const wordsCheck = a.type === 'intimacy' && a.size === 1;
    // words lean on liking (affinity), not on closeness that does not exist yet
    for (const [key, w] of Object.entries(wordsCheck ? { affinity: 0.6, intimacy: 0.4 } : CHECK.stat[a.type])) sv += rel[key] * w;
    const sm = Math.max(-5, Math.min(5, Math.round((sv - 50) / 10)));
    // a compliment that lands early builds liking; from friends on it builds closeness
    const main = wordsCheck && CHECK.stages.indexOf(stage) < 2 ? 'affinity' : CHECK.main[a.type];
    add(sm, 'relationship', sm < 0 ? `your ${main} toward the captain is still low` : `you have real ${main} toward the captain`);
    if (a.type === 'intimacy') add(wordsCheck ? Math.round(CHECK.stageMod[stage] / 2) : CHECK.stageMod[stage], 'stage', CHECK.stageMod[stage] < 0 ? `it is early in your relationship (${stage}) for this` : `you are ${stage}, this fits where you are`);
    if (k.energy < 30) add(-2, 'energy', 'you are exhausted');
    if (['comfort', 'request'].includes(a.type) && !state.sortie && cosiness(state) >= DECOR.cosyRoll) add(1, 'cosy', 'the ship feels like home');   // 0.15.5
    if (k.stress > 80) add(-4, 'stress', 'you are badly stressed');
    else if (k.stress > 60) add(-2, 'stress', 'you are stressed');
    const moodMod = { annoyed: -2, sad: -2, tired: -1, worried: -1, happy: 1, playful: 1, excited: 1, tender: a.type === 'intimacy' ? 2 : 1 }[mood] || 0;
    add(moodMod, 'mood', moodMod < 0 ? `you are ${mood}` : `you are in a good mood (${mood})`);
    if ((c.gifts || []).some(g => state.time - g.t < CHECK.giftWindow)) add(1, 'gift', 'you are still warm from the captain\'s gift');
    if ((c.events || []).some(e => (e.type === 'hazard' || e.type === 'towed') && state.time - e.time < CHECK.badWindow)) add(-2, 'trouble', 'something bad just happened to the ship; you are not in the mood');
    // 0.9.2: being tipsy — looser at first (a plus to the roll); drunk: acts of intimacy are not possible; very drunk: only comfort
    if (state.together) {
      const st = tipsyStage(state, 'her'), ix = STAGE_IX(st);
      if (st === 'tipsy' && (wordsCheck || ['request', 'comfort', 'persuade'].includes(a.type))) add(1, 'tipsy', 'you have had a drink or two and feel looser');
      if (st === 'merry') { if (wordsCheck) add(2, 'tipsy', 'you are merry and open'); else if (a.type === 'intimacy' && a.size === 2) add(1, 'tipsy', 'you are merry and open'); }
      if (hungover(state, 'her')) add(-1, 'hangover', 'you have a hangover');
      if (ix >= STAGE_IX('drunk') && ((a.type === 'intimacy' && a.size >= 2) || (ix >= STAGE_IX('wasted') && a.type !== 'comfort'))) {
        const check = { id: (ck.n || 0) + 1, type: a.type, size: a.size, goal: a.goal, d20: null, dc: 0, total: null, mods: [], outcome: 'refused', crit: null, gated: false, consent: true, noticed: false, hurt: false, changes: {}, reasons: ['you have had too much to drink: not like this, not tonight'],
          line: `🎲 ${cap(a.type)} (${a.goal.replace(/^[a-z]+:/, '').replace(/_/g, ' ')}): not like this — she has had too much to drink (no roll)`, t: Math.floor(state.time) };
        ck.n = check.id; ck.pending = check; return check;
      }
    }
    // 0.12.2 (owner 03.12): her "no" to a touch or more holds for the moment — the same or a bigger ask is not rolled again
    // until a watch of game time has passed (time moves only while you fly, drill, spend time together). Then it is a new moment.
    if (a.type === 'intimacy' && a.size >= 2 && ck.held && ck.held.until > state.time && a.size >= ck.held.size) {
      const pr0 = pressureRules(a), pg0 = goalPressure(state, ck.goals[a.goal]);
      setPressure(state, a.goal, pg0 + 1, false);
      const noticed0 = pg0 >= pr0.noticeAt, hurt0 = pg0 >= pr0.hurtAt, ch0 = {};
      if (noticed0) c.mood = 'annoyed';
      if (hurt0) { const t1 = lose(state, 'trust', 1), a1 = lose(state, 'affinity', 1); if (t1) ch0.trust = t1; if (a1) ch0.affinity = a1; pushStress(state); updateStage(state); }
      const chText = Object.entries(ch0).map(([k, d]) => `${k} −${Math.abs(d)}`).join(', ');
      const check = { id: (ck.n || 0) + 1, type: a.type, size: a.size, goal: a.goal, d20: null, dc: 0, total: null, mods: [], outcome: 'refused', crit: null, gated: false, held: true, noticed: noticed0, hurt: hurt0, changes: ch0,
        line: `🎲 ${cap(a.type)} (${a.goal.replace(/^[a-z]+:/, '').replace(/_/g, ' ')}): she said no a moment ago — no roll` + (chText ? ' · ' + chText : ''), t: Math.floor(state.time) };
      ck.n = check.id; ck.pending = check; return check;
    }
    // 0.13.12 (owner 05.12): her yes holds for the moment too. Inside it the same or a smaller ask is not rolled again: two people in
    // the middle of it do not stop to decide again at every line. Something bigger is a new question (rolled); trouble aboard ends the moment.
    // 0.13.25 (owner 05.12: a yes to undressing passed oral sex with no roll): the yes remembers what it was to. Something smaller,
    // or what she already agreed to, is not rolled; a new step of the same size is rolled, with a big bonus for being in the middle of it.
    // Only explicit steps (size 3) are told apart: a kiss and a kiss on the neck are the same moment.
    const inYes = a.type === 'intimacy' && a.size >= 2 && ck.granted && grantedLive(state, ck.granted) && a.size <= ck.granted.size &&
        CHECK.stages.indexOf(stage) >= CHECK.stages.indexOf(CHECK.stageNeed[a.size]) - 1 &&
        !(c.events || []).some(e => (e.type === 'hazard' || e.type === 'towed') && e.time >= ck.granted.t);
    // 0.18.10 (owner 07.12: «continue» was a new step each time, refused, and the repeat penalty stacked to −15 in one scene):
    // going on with what she already agreed to is not a new question
    const newStep = inYes && a.size === 3 && a.size === ck.granted.size && Array.isArray(ck.granted.goals) && !ck.granted.goals.includes(a.goal) && !GOON_GOAL.test(a.goal);
    if (newStep) add(CHECK.inScene, 'in the moment', 'you already said yes a moment ago and you are in the middle of it; this is a natural next step');
    if (inYes && !newStep) {
      setPressure(state, a.goal, 0, false);
      const check = { id: (ck.n || 0) + 1, type: a.type, size: a.size, goal: a.goal, d20: null, dc: 0, total: null, mods: [], outcome: 'success', crit: null, gated: false, yes: true, noticed: false, hurt: false, changes: {},
        reasons: ['you already said yes a moment ago and you are in the middle of it'],
        line: `🎲 ${cap(a.type)} (${a.goal.replace(/^[a-z]+:/, '').replace(/_/g, ' ')}): she already said yes — no roll`, t: Math.floor(state.time) };
      ck.n = check.id; ck.pending = check; return check;
    }
    // 0.9.0: some asks are light by nature (a coffee together); something she loves is easier to say yes to
    if (raw && raw.ease) add(Math.max(-5, Math.min(5, Math.round(raw.ease))), 'light', 'it is a light, pleasant thing to agree to');
    if (raw && raw.loves) add(2, 'loves it', 'it is something you love doing');
    const pr = pressureRules(a), words = isWords(a);
    const pg = goalPressure(state, ck.goals[a.goal]);
    let po = 0;
    // words neither give nor take "pushing" from other goals
    if (!words) for (const [key, g] of Object.entries(ck.goals)) if (key !== a.goal && !g.w) po += goalPressure(state, g);
    add(-pr.goalPenalty * pg, 'repeat', pg >= pr.hurtAt
      ? 'the captain keeps pushing for this after you already said no; you understand exactly what is going on and it hurts your trust'
      : pg >= pr.noticeAt ? 'the captain asks again right after you said no; you notice they are pushing'
      : 'the captain already tried this and it did not work');
    add(-CHECK.otherPenalty * po, 'pushing', 'the captain has been pushing you about other things too');

    const dc = CHECK.dc[a.size];
    const gated = a.type === 'intimacy' && CHECK.stages.indexOf(stage) < CHECK.stages.indexOf(CHECK.stageNeed[a.size]) - 1;
    const modSum = mods.reduce((t, m) => t + m.v, 0);
    let d20 = null, total = null, outcome;
    if (gated) outcome = 'refused';
    else {
      d20 = 1 + Math.floor(roll(state) * 20);
      total = d20 + modSum;
      outcome = d20 === 20 ? 'success' : d20 === 1 ? 'refused' : total >= dc ? 'success' : total >= dc - CHECK.partial ? 'partial' : 'refused';
    }
    const crit = d20 === 20 ? 'success' : d20 === 1 ? 'fail' : null;

    // consequences: decided here, never by the model
    const changes = {};
    const noted = (key, d) => { if (d) changes[key] = (changes[key] || 0) + d; };
    let noticed = false, hurt = false;
    // her will has teeth: a refused risk stands for a while; a later yes lifts it
    if (a.type === 'intimacy' && a.size >= 2) {
      // a no to a new step inside her yes is a no to that step only: the moment goes on (pressure still counts if he pushes)
      if (outcome === 'refused' && !newStep) { ck.held = { size: a.size, until: Math.floor(state.time) + HOLD_NO }; ck.granted = null; }
      else if (outcome === 'success') {
        ck.held = null;
        const g = ck.granted && grantedLive(state, ck.granted) ? ck.granted : null;
        const size = Math.max(a.size, g ? g.size : 0);
        // goals agreed at the top size (an old save's yes has no list: it still covers everything at its size)
        const goals = size < 3 ? null : g && g.size === size ? (Array.isArray(g.goals) ? g.goals.concat(a.size === size ? [a.goal] : []) : null) : a.size === size ? [a.goal] : [];
        ck.granted = Object.assign({ size, t: Math.floor(state.time), until: Math.floor(state.time) + HOLD_NO }, goals ? { goals: goals.slice(-12) } : {});
      }
    }
    if (a.type === 'risk') {
      if (outcome === 'refused') c.refusal = { goal: a.goal, t: Math.floor(state.time), until: Math.floor(state.time) + REFUSAL.lasts, overruled: 0 };
      else if (outcome === 'success') c.refusal = null;
    }
    if (outcome === 'success') {
      setPressure(state, a.goal, 0, words);
      const n = (a.size === 1 ? CHECK.grow.words : CHECK.grow.act) + (crit === 'success' ? CHECK.grow.crit : 0);
      noted(main, gainCapped(state, main, n));
    } else {
      noticed = pg >= pr.noticeAt;
      hurt = pg >= pr.hurtAt || (crit === 'fail' && pg >= pr.noticeAt);
      setPressure(state, a.goal, pg + 1, words);
      if (hurt) {
        noted('trust', lose(state, 'trust', 1));
        if (a.type === 'intimacy') noted('affinity', lose(state, 'affinity', 1));
        pushStress(state);
      }
      if (noticed) c.mood = 'annoyed';
    }

    const reasons = mods.filter(m => outcome === 'success' ? m.v > 0 : outcome === 'refused' ? m.v < 0 : true)
      .sort((x, y) => Math.abs(y.v) - Math.abs(x.v)).slice(0, 4).map(m => m.why);
    if (gated) reasons.unshift(`it is far too early in your relationship (${stage}) for this; it could come once you are ${CHECK.stages[CHECK.stages.indexOf(CHECK.stageNeed[a.size]) - 1]}`);
    const word = gated ? 'refused (too early)' : crit === 'success' ? 'critical success' : crit === 'fail' ? 'critical fail' : outcome === 'partial' ? 'partly' : outcome;   // 0.15.3 fix (owner): «not now» read as a no while she did a smaller version
    const sign = v => (v < 0 ? ' − ' : ' + ') + Math.abs(v);
    const what = `${cap(a.type)} (${a.goal.replace(/^[a-z]+:/, '').replace(/_/g, ' ')})`;   // shows how the classifier read the message
    const line = gated
      ? `🎲 ${what}: too early for this (${stage}; from ${CHECK.stages[CHECK.stages.indexOf(CHECK.stageNeed[a.size]) - 1]}) — refused`   // 0.15.3: what opens it
      : `🎲 ${what}: ${d20}${mods.map(m => `${sign(m.v)} (${m.label})`).join('')} = ${String(total).replace('-', '−')} vs ${dc} — ${word}`;
    const changeText = Object.entries(changes).map(([k, d]) => `${k} ${d > 0 ? '+' : '−'}${Math.abs(d)}`).join(', ');
    const capText = outcome === 'success' && !changes[main] ? limitTag(state, [main]) : '';
    const fullLine = [line, changeText, capText].filter(Boolean).join(' · ');
    if (changeText) ledgerReason(state, `${changeText} (${a.type}: ${word})`);
    if (Object.keys(changes).length) updateStage(state);
    ck.n = (ck.n || 0) + 1;
    const check = { id: ck.n, type: a.type, size: a.size, goal: a.goal, d20, dc, total, mods, outcome, crit, gated, noticed, hurt, changes, reasons, line: fullLine, t: Math.floor(state.time) };
    ck.pending = check;
    return check;
  }
  // Her reply for the pending check arrived: the attempt is done.
  function commitAttempt(state) { checks(state).pending = null; }

  // ---------- her wants: she is proactive. The game creates wants from state and checks fulfilment; ----------
  // ---------- the model only voices them. Kept per companion, nothing tied to one character's story. ----------
  const WANT = {
    every: 240,           // game seconds between new wants (owner chose "often": ~4 min of active play)
    due: 480,             // after this she feels ignored
    max: 2,
    cooldown: 720,        // the same want does not come back right away
    attentionAfter: 240,  // game seconds of activity without a word from the captain
    giftAfter: 900, newPlaceAfter: 600,   // short on purpose: early on a character without hooks would want nothing
    oreNeed: 4, drillNeed: 6,
    consent: 600,         // after a fulfilled wish: ~10 min of play in which more of the same is still her wish
  };
  // Personal wants come only from this catalog: things the game can verify. The model picks hooks from the character sheet.
  const HOOKS = {
    'ore:ice': 'Ice ore', 'ore:ferrite': 'Ferrite ore', 'ore:cobalt': 'Cobalt ore', 'ore:crystal': 'Crystal ore',
    'tag:music': 'music', 'tag:books': 'books', 'tag:tech': 'tech', 'tag:food': 'food and drinks',
    'place:new_sector': 'new sectors', 'place:deep_sector': 'deep sectors',
    'act:rest': 'downtime', 'act:drill': 'mining runs', 'act:risk': 'risky work on cracked rocks',
  };
  const HOOK_KEYS = Object.keys(HOOKS);
  const UNIVERSAL = ['rest', 'calm', 'attention', 'together', 'date', 'newPlace', 'gift', 'invite'];

  function wants(state) {
    const c = state.companion;
    if (!c.wants) c.wants = { active: [], next: Math.max(state.time, 0) + WANT.every, history: [], seq: 0, lastTalk: state.time, lastNew: state.time };
    return c.wants;
  }
  function interests(state) {
    const ch = state.companion.character;
    return ((ch && ch.interests) || []).filter(x => x && HOOKS[x.hook]).slice(0, 4);
  }
  function wantKey(w) { return w.hook || w.kind; }
  function wantDesc(w) {
    const why = w.why ? ` (${w.why})` : '';
    switch (w.kind) {
      case 'rest': return 'a rest in the station quarters';
      case 'calm': return 'some quiet to unwind: rest, or something like music or a book';
      case 'attention': return 'the captain\'s attention: just talk to her';
      case 'together': return 'downtime together after the run (rest together at the station)';
      case 'date': return 'a date: downtime together at the station';
      case 'invite': return 'the captain in her cabin: she invites them in (time together there)';
      case 'newPlace': return 'to see a new sector (an FTL jump somewhere new)';
      case 'gift': return 'a small gift from the captain';
    }
    const [k, v] = String(w.hook || '').split(':');
    if (k === 'ore') return `${ORES[v].name} ore: mine ${w.need} units${why}`;
    if (k === 'tag') return `a gift: ${{ music: 'something with music', books: 'a book', tech: 'some tech', food: 'something to eat or drink' }[v]}${why}`;
    if (v === 'new_sector') return `to see a new sector${why}`;
    if (v === 'deep_sector') return `to go to a deeper sector (depth 2 or more)${why}`;
    if (v === 'rest') return `downtime together at the station${why}`;
    if (v === 'drill') return `a proper mining run: drill ${w.need} units${why}`;
    if (v === 'risk') return `to drill a cracked, hazardous asteroid${why}`;
    return 'something';
  }
  function wantShort(w) {
    if (w.kind !== 'hook') return { rest: 'rest', calm: 'some quiet', attention: 'your attention', together: 'time together', date: 'a date', newPlace: 'a new sector', gift: 'a gift', invite: 'come to her cabin' }[w.kind];
    const [k, v] = w.hook.split(':');
    if (k === 'ore') return `${ORES[v].name} ×${w.need}` + (w.got ? ` (${w.got}/${w.need})` : '');
    if (k === 'tag') return `a gift: ${v}`;
    return { new_sector: 'a new sector', deep_sector: 'a deep sector', rest: 'downtime together', drill: `a mining run (${w.got || 0}/${w.need})`, risk: 'a risky rock' }[v];
  }
  function recentWish(state) {
    const r = state.companion && state.companion.wants && state.companion.wants.recent;
    return r && state.time < r.until ? r : null;
  }
  function wantsView(state) {
    const W = wants(state);
    return W.active.map(w => ({ id: w.id, kind: w.kind, hook: w.hook || null, short: wantShort(w), desc: wantDesc(w), level: w.level, left: Math.max(0, Math.round(w.due - state.time)) }));
  }
  function inDanger(state) {
    const sh = state.ship;
    return sh.hull < 40 || sh.o2 < 30 || sh.fuel < 15 || stranded(state);
  }
  function wantCandidates(state) {
    const c = state.companion, W = wants(state), k = cond(state);
    const stage = CHECK.stages.indexOf(c.stage || relStage(c.rel));
    const lastGift = (c.gifts || []).reduce((t, g) => Math.max(t, g.t), 0);
    const busy = new Set(W.active.map(wantKey));
    const recent = key => W.history.some(h => h.key === key && state.time - h.t < WANT.cooldown);
    const needs = [], wishes = [];
    const add = (list, w) => { if (!busy.has(wantKey(w)) && !recent(wantKey(w))) list.push(w); };
    if (k.energy < 35) add(needs, { kind: 'rest' });
    if (k.stress > 55) add(needs, { kind: 'calm' });
    if (state.time - W.lastTalk > WANT.attentionAfter) add(needs, { kind: 'attention' });
    if (stage >= 3) add(wishes, { kind: 'date' });
    // 0.9.3: close and in a good mood, she invites the captain in herself (not hurt, not drunk, not already living together)
    if (stage >= 3 && ['happy', 'tender', 'playful', 'excited', 'calm'].includes(c.mood || 'calm') && k.energy > 40 && k.stress < 50 && !injured(state) &&
        !(state.together && cabin(state).shared) && !(state.together && STAGE_IX(tipsyStage(state, 'her')) >= STAGE_IX('drunk'))) add(wishes, { kind: 'invite' });
    else if (stage === 2) add(wishes, { kind: 'together' });
    if (state.time - W.lastNew > WANT.newPlaceAfter) add(wishes, { kind: 'newPlace' });
    if (state.time - lastGift > WANT.giftAfter) add(wishes, { kind: 'gift' });
    const justGot = hook => (c.gifts || []).some(g => (g.tags ? tagFits(hook, g.tags) : hookFits(hook, 'gift.' + g.item)) && state.time - g.t < GIFT_WINDOW);
    for (const it of interests(state)) {
      if (it.hook.startsWith('tag:') && justGot(it.hook)) continue;
      if (it.hook.startsWith('tag:') && !giftReachable(state, it.hook.slice(4))) continue;   // nowhere near to get one: no such wish   // she just got this kind of thing: no want for it
      const w = { kind: 'hook', hook: it.hook, why: String(it.why || '').slice(0, 80) };
      if (it.hook.startsWith('ore:')) w.need = WANT.oreNeed;
      if (it.hook === 'act:drill') w.need = WANT.drillNeed;
      add(wishes, w); add(wishes, w);   // personal wants weigh double
    }
    return { needs, wishes };
  }
  function wantEvent(state, stage, w, extra) {
    return Object.assign({ type: 'want', stage, want: { id: w.id, kind: w.kind, hook: w.hook || null, desc: wantDesc(w), short: wantShort(w) } }, extra || {});
  }
  // Called every tick: new wants appear, waiting wants escalate, ignored ones expire.
  function wantsTick(state) {
    const W = wants(state), c = state.companion, events = [];
    for (const w of W.active.slice()) {
      const frac = (state.time - w.born) / (w.due - w.born);
      const lvl = frac >= 1 ? 3 : frac >= 2 / 3 ? 2 : frac >= 1 / 3 ? 1 : 0;
      if (lvl <= w.level) continue;
      w.level = lvl;
      if (lvl < 3) { if (!w.promised) events.push(wantEvent(state, lvl === 1 ? 'ask' : 'insist', w)); continue; }
      W.active.splice(W.active.indexOf(w), 1);
      W.history.push({ key: wantKey(w), outcome: 'ignored', t: state.time });
      const ch = [];
      const da = lose(state, 'affinity', 2); if (da) ch.push(`affinity −${-da}`);
      const dt = lose(state, 'trust', 1); if (dt) ch.push(`trust −${-dt}`);
      c.mood = 'sad';
      stressAdd(state, 8);
      events.push(wantEvent(state, 'ignored', w, { changes: ch }));
    }
    if (W.history.length > 30) W.history.splice(0, W.history.length - 30);
    if (state.time >= W.next) {
      W.next = state.time + 30;   // nothing fitting right now: look again soon
      if (W.active.length < WANT.max && !inDanger(state)) {
        const { needs, wishes } = wantCandidates(state);
        const pool = needs.length ? needs : wishes;
        if (pool.length) {
          const pick = pool[Math.floor(roll(state) * pool.length)];
          const w = Object.assign({ id: 'w' + (++W.seq), born: state.time, due: state.time + WANT.due, level: 0, got: 0 }, pick);
          W.active.push(w);
          W.next = state.time + WANT.every;
          events.push(wantEvent(state, 'new', w));
        }
      }
    }
    return events;
  }
  function fulfilWant(state, w, why) {
    const W = wants(state), c = state.companion;
    W.active.splice(W.active.indexOf(w), 1);
    W.history.push({ key: wantKey(w), outcome: 'done', t: state.time });
    // her wish is consent: for a while, more of the same is still what she wanted
    W.recent = { key: wantKey(w), desc: wantDesc(w), until: state.time + WANT.consent };
    const ch = [];
    const d = gainCapped(state, 'affinity', 3); if (d) ch.push(`affinity +${d}`);
    if (w.kind === 'together' || w.kind === 'date' || w.hook === 'act:rest') { const di = gainCapped(state, 'intimacy', 1); if (di) ch.push(`intimacy +${di}`); }
    stressAdd(state, -10);
    if (c.mood === 'sad' || c.mood === 'annoyed') c.mood = 'happy';
    const capW = limitTag(state, ['affinity'].concat(w.kind === 'together' || w.kind === 'date' || w.hook === 'act:rest' ? ['intimacy'] : []));
    addMoment(state, 'heard', 1);   // 0.17.10
    pushCompanionEvent(state, 'want', 2, `The captain did what you wanted: ${wantDesc(w)}. You are glad, and it means something to you.`, { stage: 'done', note: `Done: ${wantShort(w)}` + (ch.length ? ` · ${ch.join(', ')}` : '') + (capW ? ` · ${capW}` : '') });
    if (ch.length) updateStage(state);
  }
  // Does this game event fulfil one of her wants?
  function wantsOnEvent(state, e, ctx) {
    const W = wants(state);
    for (const w of W.active.slice()) {
      const h = w.hook || '';
      let done = false;
      if (e.type === 'rested') done = ['rest', 'calm', 'together', 'date'].includes(w.kind) || h === 'act:rest';
      else if (e.type === 'together') done = ACTIVITIES[e.key].wants.includes(w.kind) && (w.kind !== 'date' || CHECK.stages.indexOf(state.companion.stage || relStage(state.companion.rel)) >= 3) && (w.kind !== 'invite' || e.outcome !== 'refused') ||
        (w.hook && ACTIVITIES[e.key].tags.some(t => tagFits(w.hook, [t])));
      else if (e.type === 'gift') {
        done = !e.returned && (w.kind === 'gift' || w.kind === 'calm' || giftFits(h, e));
      } else if (e.type === 'mined') {
        if (h === 'ore:' + e.ore || h === 'act:drill') { w.got = (w.got || 0) + e.units; done = w.got >= w.need; }
        if (h === 'act:risk' && e.hazard) done = true;
      } else if (e.type === 'jumped') {
        if (ctx.newSector) done = w.kind === 'newPlace' || h === 'place:new_sector';
        if (h === 'place:deep_sector' && sectorOf(state).depth >= 2) done = true;
      }
      if (done) fulfilWant(state, w);
    }
  }
  // The captain spoke to her (UI calls this on every chat message).
  function noteTalk(state) {
    const W = wants(state);
    W.lastTalk = state.time;
    for (const w of W.active.slice()) if (w.kind === 'attention') fulfilWant(state, w);
  }
  // The captain said no to a want (the classifier noticed). Softer than ignoring it.
  function declineWant(state, id) {
    const W = wants(state);
    const w = W.active.find(x => x.id === id);
    if (!w) return false;
    W.active.splice(W.active.indexOf(w), 1);
    W.history.push({ key: wantKey(w), outcome: 'declined', t: state.time });
    const d = lose(state, 'affinity', 1);
    pushCompanionEvent(state, 'want', 1, `The captain said no to your wish (${wantDesc(w)}). You are a bit disappointed, but you understand.`, { stage: 'declined', note: `Said no: ${wantShort(w)}` + (d ? ` · affinity −${-d}` : '') });
    updateStage(state);
    return true;
  }

  // ---------- promises: the captain's word, tracked and checked by the game ----------
  const PROMISE = {
    due: 600,      // ~10 min of active play to keep it
    max: 3,
    kept: 3,       // trust when kept (daily cap applies)
    broken: 3,     // trust when broken (no cap: a broken word is a deliberate thing)
    targets: ['rest', 'gift', 'tag:music', 'tag:books', 'tag:tech', 'tag:food', 'ore:ice', 'ore:ferrite', 'ore:cobalt', 'ore:crystal',
      'place:new_sector', 'place:deep_sector', 'act:drill'],
  };
  function promises(state) {
    const c = state.companion;
    if (!c.promises) c.promises = { active: [], seq: 0 };
    return c.promises;
  }
  function promiseDesc(p) {
    const [k, v] = p.what.split(':');
    if (p.what === 'rest') return 'downtime together at the station';
    if (p.what === 'gift') return 'a gift for her';
    if (k === 'tag') return `a gift: ${{ music: 'something with music', books: 'a book', tech: 'some tech', food: 'something to eat or drink' }[v]}`;
    if (k === 'ore') return `${ORES[v].name} ore (${p.need} units)`;
    if (v === 'new_sector') return 'a trip to a new sector';
    if (v === 'deep_sector') return 'a trip to a deeper sector';
    if (v === 'drill') return `a proper mining run (${p.need} units)`;
    return p.what;
  }
  function promiseShort(p) {
    return promiseDesc(p) + (p.need && p.got ? ` ${p.got}/${p.need}` : '');
  }
  function promisesView(state) {
    return promises(state).active.map(p => ({ id: p.id, what: p.what, short: promiseShort(p), desc: promiseDesc(p), left: Math.max(0, Math.round(p.due - state.time)), want: p.want || null }));
  }
  // The classifier heard a concrete promise. Only checkable promises are tracked.
  function makePromise(state, raw) {
    if (!raw || !PROMISE.targets.includes(raw.what)) return null;
    const P = promises(state);
    if (P.active.length >= PROMISE.max || P.active.some(p => p.what === raw.what)) return null;
    const p = { id: 'p' + (++P.seq), what: raw.what, born: state.time, due: state.time + PROMISE.due, got: 0 };
    if (raw.what.startsWith('ore:')) p.need = WANT.oreNeed;
    if (raw.what === 'act:drill') p.need = WANT.drillNeed;
    // a promise about one of her wishes: she waits patiently for it
    const w = raw.want && wants(state).active.find(x => x.id === raw.want);
    if (w) { p.want = w.id; w.due = Math.max(w.due, p.due); w.promised = true; }
    P.active.push(p);
    pushCompanionEvent(state, 'promise', 1, `The captain promised you: ${promiseDesc(p)}. You will see if they keep their word.`,
      { stage: 'made', note: `Promise noted: ${promiseShort(p)} · ~${Math.round(PROMISE.due / 60)} min` });
    return p;
  }
  function promisesTick(state) {
    const P = promises(state), c = state.companion;
    for (const p of P.active.slice()) {
      if (state.time < p.due) continue;
      P.active.splice(P.active.indexOf(p), 1);
      const before = c.rel.trust;
      c.rel.trust = clamp01(c.rel.trust - PROMISE.broken);
      const d = c.rel.trust - before;
      c.mood = 'sad';
      stressAdd(state, 6);
      hurtMoment(state, 'broken');   // 0.17.10
      pushCompanionEvent(state, 'promise', 3, `The captain broke a promise to you: ${promiseDesc(p)}. It did not happen. You are hurt; it is about their word, not the thing.`,
        { stage: 'broken', note: `Promise broken: ${promiseShort(p)}` + (d ? ` · trust −${-d}` : ''), fact: `The captain promised me ${promiseDesc(p)} and broke that promise.` });
      updateStage(state);
    }
  }
  function keepPromise(state, p) {
    const P = promises(state);
    P.active.splice(P.active.indexOf(p), 1);
    const d = gainCapped(state, 'trust', PROMISE.kept);
    addMoment(state, 'heard', 1);   // 0.17.10
    pushCompanionEvent(state, 'promise', 2, `The captain kept a promise to you: ${promiseDesc(p)}. They kept their word.`,
      { stage: 'kept', note: `Promise kept: ${promiseShort(p)}` + (d ? ` · trust +${d}` : '') + (d < PROMISE.kept && capFull(state, 'trust') ? ` · trust: ${LIMIT}` : ''), fact: `The captain promised me ${promiseDesc(p)} and kept their word.` });
    if (d) updateStage(state);
  }
  function promisesOnEvent(state, e, ctx) {
    for (const p of promises(state).active.slice()) {
      const w = p.what;
      let done = false;
      if (e.type === 'rested') done = w === 'rest';
      else if (e.type === 'gift') done = !e.returned && (w === 'gift' || giftFits(w, e));
      else if (e.type === 'mined') {
        if (w === 'ore:' + e.ore || w === 'act:drill') { p.got = (p.got || 0) + e.units; done = p.got >= p.need; }
      } else if (e.type === 'jumped') done = (w === 'place:new_sector' && ctx.newSector) || (w === 'place:deep_sector' && sectorOf(state).depth >= 2);
      if (done) keepPromise(state, p);
    }
  }

  // ---------- her will: a refused risk, and what happens when the captain overrules it ----------
  const REFUSAL = { lasts: 600, overruleTrust: 2, againTrust: 1, hitTrust: 1, stress: 10 };
  function refusalActive(state) {
    const r = state.companion && state.companion.refusal;
    return !!(r && state.time < r.until);
  }
  function refusalView(state) {
    if (!refusalActive(state)) return null;
    const r = state.companion.refusal;
    return { goal: r.goal, what: r.goal.replace(/^[a-z]+:/, '').replace(/_/g, ' '), left: Math.round(r.until - state.time), overruled: r.overruled };
  }
  // Drilling a cracked rock while her refusal stands = overruling her.
  function overrule(state) {
    const c = state.companion, r = c.refusal;
    const first = !r.overruled;
    r.overruled++;
    const d = lose(state, 'trust', first ? REFUSAL.overruleTrust : REFUSAL.againTrust);
    stressAdd(state, first ? REFUSAL.stress : REFUSAL.stress / 2);
    c.mood = 'annoyed';
    return { type: 'overruled', first, trust: d,
      fact: first ? `I refused to risk "${r.goal.replace(/^[a-z]+:/, '').replace(/_/g, ' ')}", and the captain overruled me and drilled a cracked rock anyway.` : null };
  }

  // ---------- 0.5.3: ship upgrades (bought at stations, 3 levels each) ----------
  const UPGRADES = {
    engine:  { name: 'Engine',      price: [150, 350, 700], what: ['+15% speed, −10% fuel per flight, +1 engine in fights'] },
    shields: { name: 'Shields',     price: [120, 300, 650], what: ['+5 shield in fights'] },
    weapon:  { name: 'Weapon',      price: [150, 350, 750], what: ['a stronger gun: 9 / 10 / 12 damage'] },
    armor:   { name: 'Hull armor',  price: [120, 300, 600], what: ['+20 max hull'] },
    hold:    { name: 'Cargo hold',  price: [100, 250, 500], what: ['+10 cargo space'] },
    drill:   { name: 'Drill',       price: [120, 300, 650], what: ['faster drilling each level; +1 ore per cycle from level 3, +2 from level 7'] },
    scanner: { name: 'Scanner',     price: [80, 200, 450],  what: ['level 1: −25% scan time; level 2: no fuel; level 3: scans each rock on arrival'] },
  };
  const WEAPONS = [{ name: 'mining laser', dmg: 8 }, { name: 'pulse laser', dmg: 9 }, { name: 'heavy laser', dmg: 10 }, { name: 'plasma lance', dmg: 12 },
    { name: 'twin plasma lance', dmg: 13 }, { name: 'rail driver', dmg: 14 }, { name: 'heavy rail driver', dmg: 16 }, { name: 'ion cannon', dmg: 17 }, { name: 'heavy ion cannon', dmg: 19 }, { name: 'fusion lance', dmg: 21 }, { name: 'nova lance', dmg: 23 }];   // 0.17.0: ten levels
  function up(state, k) { return (state.ship.up && state.ship.up[k]) || 0; }
  function hullMax(state) { return CFG.hullMax + 20 * up(state, 'armor') + hullClass(state).hull + modBonus(state, 'plating'); }
  // ---------- 0.17.0 (owner 06.12): tiers, hull classes and the long ladder ----------
  // One tier T1-T5 per stage of the game (docs/PROGRESS.md). The hull class is the ship's tier: it sets how far each system can be
  // upgraded (2 levels a class, 10 at the top), how many rooms fit on board, and what the ship costs to run (fuel, repairs).
  // A new hull is bought at a station with the old one taken in part-exchange; rooms, things and levels move with you.
  const TIER = { names: ['T1', 'T2', 'T3', 'T4', 'T5'], priceMul: [1, 2, 4, 7, 12] };
  const HULL = {
    classes: [
      { name: 'Scout',      price: 0,     cap: 2,  rooms: 1, hull: 0,   cargo: 0,  upkeep: 1 },
      { name: 'Prospector', price: 800,   cap: 4,  rooms: 2, hull: 20,  cargo: 10, upkeep: 1.3 },
      { name: 'Hauler',     price: 1800,  cap: 6,  rooms: 4, hull: 40,  cargo: 25, upkeep: 1.7 },
      { name: 'Frigate',    price: 4000,  cap: 8,  rooms: 5, hull: 70,  cargo: 40, upkeep: 2.2 },
      { name: 'Cruiser',    price: 9000,  cap: 10, rooms: 7, hull: 100, cargo: 60, upkeep: 3 },
    ],
    tradeIn: 0.5,    // the old hull counts for half its price
    roomBack: 0.5,   // a room taken down returns half its price
    repairUp: 0.5,   // 0.17.5b: repairs follow the upkeep more gently (its square root): late repairs ate half the income
    advanceTo: 0.6, advanceMul: 1.5,   // 0.17.5b: broke at a station, the company patches the hull to 60 % on the quota debt
  };
  const UP_MAX = 10, UP_GROWTH = 1.15;   // past level 3 each level costs ×1.15 the one before (0.17.9: was ×1.6; the main arc in ~15 real hours)
  const shipCls = state => Math.max(1, Math.min(HULL.classes.length, (state.ship && state.ship.cls) || 1));
  function hullClass(state) { return HULL.classes[shipCls(state) - 1]; }
  function upCap(state) { return hullClass(state).cap; }
  function upPrice(k, lvl) { const p = UPGRADES[k].price; return lvl < p.length ? p[lvl] : Math.round(p[p.length - 1] * Math.pow(UP_GROWTH, lvl - p.length + 1) / 10) * 10; }
  // the effect curves: the first three levels as before, then a gentler step each level
  const engFuelMul = e => e <= 3 ? 1 - 0.1 * e : 0.7 * Math.pow(0.94, e - 3);
  const drillMul = l => l <= 3 ? 1 - 0.12 * l : 0.64 * Math.pow(0.93, l - 3);
  const softLv = l => l <= 3 ? l : 3 + 0.5 * (l - 3);   // the scanner's reach, debris risk
  const fightEngine = e => 2 + (e <= 3 ? e : 3 + Math.floor((e - 3) / 2));
  const roomsUsed = state => Object.keys(state.ship.rooms || {}).filter(k => state.ship.rooms[k] && ROOM_UPGRADES[k]).length;
  function hullView(state) {
    const c = shipCls(state), H = hullClass(state), nx = HULL.classes[c];
    return { cls: c, tier: TIER.names[c - 1], name: H.name, cap: H.cap, rooms: { used: roomsUsed(state), slots: H.rooms }, upkeep: H.upkeep,
      next: nx ? { cls: c + 1, tier: TIER.names[c], name: nx.name, price: nx.price, tradeIn: Math.round(H.price * HULL.tradeIn), cost: nx.price - Math.round(H.price * HULL.tradeIn), cap: nx.cap, rooms: nx.rooms, quota: QUOTA.byClass[c], hull: nx.hull - H.hull, cargo: nx.cargo - H.cargo } : null };
  }
  function buyHull(state) {
    const v = hullView(state);
    if (!v.next) return fail('You already fly the biggest hull.');
    if (!docked(state)) return fail('Hulls are sold at a station.');
    if (quotaView(state).locked) return fail('The company froze your licence: clear the quota debt first.');
    if (state.credits < v.next.cost) return fail(`Not enough credits (${v.next.cost} needed).`);
    state.credits -= v.next.cost;
    state.ship.cls = v.next.cls;
    state.ship.cargoMax += v.next.cargo;
    state.ship.hull = Math.min(hullMax(state), state.ship.hull + v.next.hull);
    return { ok: true, events: [{ type: 'hullBought', cls: v.next.cls, tier: v.next.tier, name: v.next.name, cost: v.next.cost, cap: v.next.cap, rooms: v.next.rooms }] };
  }
  function removeRoom(state, k) {
    const R = ROOM_UPGRADES[k];
    if (!R || !hasRoom(state, k)) return fail('That room is not on board.');
    if (!docked(state)) return fail('Rooms are refitted at a station.');
    if (state.act && state.act.type === 'together' && ACTIVITIES[state.act.key] && ACTIVITIES[state.act.key].room === k) return fail('Not while you are using it.');
    const back = Math.round(R.price * HULL.roomBack);
    delete state.ship.rooms[k];
    state.credits += back;
    return { ok: true, events: [{ type: 'roomRemoved', room: k, name: R.name, back }] };
  }
  // 0.17.0: the real time of play, counted by the page while it is open and shown (to compare live hours with game hours)
  function realTime(state, secs) { const n = Math.max(0, Math.min(60, Number(secs) || 0)); if (!state.stats) state.stats = {}; state.stats.real = (state.stats.real || 0) + n; return state.stats.real; }
  function upgradeView(state) {
    const cap = upCap(state);
    return Object.entries(UPGRADES).map(([k, u]) => {
      const lvl = up(state, k), max = Math.max(cap, lvl);   // 0.17.0: the hull class caps the levels (an old save may stand above it)
      return { key: k, name: u.name, level: lvl, max, top: lvl >= UP_MAX, capped: lvl >= cap && lvl < UP_MAX, next: lvl < max ? upPrice(k, lvl) : null, nextAny: lvl < UP_MAX ? upPrice(k, lvl) : null,
        what: k === 'weapon' && WEAPONS[lvl + 1] ? `next gun: ${WEAPONS[lvl + 1].name}, ${WEAPONS[lvl + 1].dmg} damage` : u.what[0] };
    });
  }
  // ---------- 0.16.0 (owner 06.12): the corporation's weekly quota — the ship works for a company ----------
  // Each game week the company draws its quota from the account, wherever the ship is. Paid early at any station.
  // Short: the rest becomes a debt with a fine. Two short weeks in a row freeze the licence (no upgrades or rooms) until the debt is
  // cleared; three take back one upgrade level. Only the code counts it; she only reacts.
  const QUOTA = { week: 7 * REL.gameDay, first: 800, byClass: [800, 1100, 1500, 2100, 2800], fine: 0.25, lockAt: 2, seizeAt: 3, seizeBack: 0.5, warnDays: 2, keep: 150, diff: { easy: 1, normal: 1, hard: 0.7 } };   // 0.17.5: a hazard allowance on hard (repairs eat the income)   // keep: the company never draws the last credits (a tank of fuel)
  function quota(state) { if (!state.quota) state.quota = { week: Math.floor(state.time / QUOTA.week) + 1, paid: 0, debt: 0, strikes: 0, log: [] }; return state.quota; }
  const shipLevels = state => Object.keys(UPGRADES).reduce((t, k) => t + up(state, k), 0);
  // 0.17.1 (power plan, pulled forward from 0.17.4): the quota follows the hull class by the tier price table, not the week number
  const quotaDue = (state, week) => Math.round((week <= 1 ? QUOTA.first : QUOTA.byClass[shipCls(state) - 1]) * (QUOTA.diff[difficulty(state)] || 1) / 10) * 10;   // about a quarter of what a ship of that class earns (docs/PROGRESS.md: income ×1 / 1.6 / 2.5 / 4 / 6)
  function quotaView(state) {
    const q = quota(state), due = quotaDue(state, q.week), left = Math.max(0, due - q.paid);
    const end = q.week * QUOTA.week, days = Math.max(0, (end - state.time) / REL.gameDay);
    return { week: q.week, due, paid: q.paid, left, debt: q.debt, owed: left + q.debt, days: Math.ceil(days * 10) / 10, strikes: q.strikes,
      locked: q.strikes >= QUOTA.lockAt && q.debt > 0, seizeAt: QUOTA.seizeAt, next: quotaDue(state, q.week + 1), log: q.log.slice(-4) };
  }
  function payQuota(state) {
    if (!docked(state)) return fail('The company office is at any station: dock first.');
    const q = quota(state), v = quotaView(state);
    if (v.owed <= 0) return fail('Nothing owed this week.');
    const pay = Math.min(state.credits - QUOTA.keep, v.owed);   // the office leaves a tank of fuel's worth, as the weekly draw does
    if (pay <= 0) return fail(`The company leaves you ${QUOTA.keep} credits for fuel: nothing to pay with now.`);
    state.credits -= pay;
    const toDebt = Math.min(q.debt, pay); q.debt -= toDebt; q.paid += pay - toDebt;
    if (q.debt <= 0) q.strikes = Math.min(q.strikes, QUOTA.lockAt - 1);   // a cleared debt lifts the freeze
    return { ok: true, events: [{ type: 'quotaPaid', pay, left: quotaView(state).owed }] };
  }
  function quotaTick(state) {
    const q = quota(state), events = [];
    while (Math.floor(state.time / QUOTA.week) + 1 > q.week) {
      const due = quotaDue(state, q.week), owed = Math.max(0, due - q.paid) + q.debt;
      const take = Math.min(Math.max(0, state.credits - QUOTA.keep), owed);
      state.credits -= take;
      const short = owed - take;
      if (short <= 0) { q.debt = 0; q.strikes = 0; q.log.push({ week: q.week, due, ok: true }); events.push({ type: 'quotaMet', week: q.week, due, took: take }); }
      else {
        q.strikes++; q.debt = Math.round(short * (1 + QUOTA.fine));
        q.log.push({ week: q.week, due, ok: false, short });
        events.push({ type: 'quotaMissed', week: q.week, due, short, debt: q.debt, strikes: q.strikes, locked: q.strikes >= QUOTA.lockAt });
        if (q.strikes >= QUOTA.seizeAt) {
          const k = Object.keys(UPGRADES).filter(x => up(state, x) > 0).sort((a, b) => upPrice(b, up(state, b) - 1) - upPrice(a, up(state, a) - 1))[0];
          if (k) {
            const lvl = up(state, k) - 1, back = Math.round(upPrice(k, lvl) * QUOTA.seizeBack);
            state.ship.up[k] = lvl;
            if (k === 'hold') state.ship.cargoMax = Math.max(0, state.ship.cargoMax - 10);
            if (k === 'armor') state.ship.hull = Math.min(state.ship.hull, hullMax(state));
            q.debt = Math.max(0, q.debt - back);
            events.push({ type: 'quotaSeized', upgrade: k, name: UPGRADES[k].name, level: lvl, back, debt: q.debt });
          }
          q.strikes = QUOTA.lockAt;
        }
      }
      if (q.log.length > 12) q.log.splice(0, q.log.length - 12);
      q.week++; q.paid = 0; q.warned = false;
    }
    const v = quotaView(state);   // a warning once a week, when the draw is near and the account will not cover it
    if (!q.warned && v.owed > 0 && v.days <= QUOTA.warnDays && state.credits - QUOTA.keep < v.owed) { q.warned = true; events.push({ type: 'quotaSoon', owed: v.owed, days: v.days, have: Math.max(0, state.credits - QUOTA.keep) }); }
    return events;
  }
  // ---------- 0.17.5: the dream account — the sum to leave the company for the captain's own dream, an optional end ----------
  // (owner 06.12: not a pension; what the dream is stays the captain's and hers to talk about, the code only keeps the sum)
  // Credits put aside at any station; taking them back early costs the company's fee. With the goal saved and no quota debt
  // the captain may retire: the game says how it went and goes on (the ship stays yours). Nothing else reads the account.
  const RETIRE = { goal: 30000, fee: 0.2, steps: [0.25, 0.5, 0.75] };
  function retireAcc(state) { if (!state.retire) state.retire = { saved: 0, done: false, at: null, said: 0 }; return state.retire; }
  function retireView(state) {
    const r = retireAcc(state), q = quotaView(state), spare = Math.max(0, state.credits - QUOTA.keep - q.owed);
    const why = r.done ? 'You already left the company.' : r.saved < RETIRE.goal ? `${RETIRE.goal - r.saved} credits still to put aside.` : q.debt > 0 ? 'Clear the quota debt first.' : !docked(state) ? 'At a station.' : null;
    return { saved: r.saved, goal: RETIRE.goal, pct: Math.min(100, Math.floor(r.saved / RETIRE.goal * 100)), spare, fee: RETIRE.fee, can: !why, why, done: r.done, at: r.at };
  }
  function retireSave(state, amount) {
    if (!docked(state)) return fail('The company office is at any station: dock first.');
    const r = retireAcc(state), v = retireView(state);
    if (r.done) return fail('You already left the company.');
    const n = Math.floor(Math.min(Number(amount) || 0, v.spare));
    if (n <= 0) return fail(`Nothing to spare: the account keeps ${QUOTA.keep} credits for fuel and what the quota is owed.`);
    state.credits -= n; r.saved += n;
    const ev = [{ type: 'retireSaved', n, saved: r.saved, pct: retireView(state).pct }];
    const step = RETIRE.steps.filter(x => r.saved >= x * RETIRE.goal).length;
    if (step > (r.said || 0)) { r.said = step; prog(state).news.push({ type: 'retireStep', pct: Math.round(RETIRE.steps[step - 1] * 100), fact: `The captain's dream account passed ${Math.round(RETIRE.steps[step - 1] * 100)}% of the goal.` }); }
    if (r.saved >= RETIRE.goal && !r.ready) { r.ready = true; prog(state).news.push({ type: 'retireReady', fact: 'The captain saved enough to leave the company and go after their dream.' }); }
    return { ok: true, events: ev };
  }
  function retireTake(state, amount) {
    if (!docked(state)) return fail('The company office is at any station: dock first.');
    const r = retireAcc(state);
    if (r.done) return fail('You already left the company.');
    const n = Math.floor(Math.min(Number(amount) || 0, r.saved));
    if (n <= 0) return fail('The account is empty.');
    const got = Math.floor(n * (1 - RETIRE.fee));
    r.saved -= n; state.credits += got;
    return { ok: true, events: [{ type: 'retireTaken', n, got, fee: n - got, saved: r.saved }] };
  }
  function retireNow(state) {
    const v = retireView(state);
    if (!v.can) return fail(v.why);
    if (state.act || state.encounter) return fail('Busy: finish the current operation first.');
    const r = retireAcc(state);
    r.saved -= RETIRE.goal; r.done = true; r.at = Math.floor(state.time);
    const st = state.stats || {}, c = state.companion || {};
    return { ok: true, events: [{ type: 'retired', hours: Math.round((st.real || 0) / 360) / 10, days: Math.floor(state.time / REL.gameDay), earned: st.earned || 0,
      trips: st.trips || 0, cls: hullClass(state).name, stage: c.stage || null, fact: 'The captain left the company for good to go after their own dream.' }] };
  }
  function buyUpgrade(state, k) {
    const u = UPGRADES[k];
    if (!u) return fail('Unknown upgrade.');
    if (!docked(state)) return fail('Upgrades are fitted at a station.');
    if (quotaView(state).locked) return fail('The company froze your licence: clear the quota debt first.');
    const lvl = up(state, k);
    if (lvl >= UP_MAX) return fail(`${u.name} is fully upgraded.`);
    if (lvl >= upCap(state)) return fail(`The ${hullClass(state).name} takes ${upCap(state)} levels: a bigger hull is needed for more.`);
    const price = upPrice(k, lvl);
    if (state.credits < price) return fail(`Not enough credits (${price} needed).`);
    state.credits -= price;
    if (!state.ship.up) state.ship.up = {};
    state.ship.up[k] = lvl + 1;
    if (k === 'hold') state.ship.cargoMax += 10;
    if (k === 'armor') state.ship.hull = Math.min(hullMax(state), state.ship.hull + 20);   // new plating comes intact
    return { ok: true, events: [{ type: 'upgrade', key: k, name: u.name, level: lvl + 1 }] };
  }

  // ================= layer 0.5: encounters and the combat engine =================
  // One combat engine from day one: in 0.5.0 "Fight" auto-plays it; the 0.5.3 turn screen will drive the same combatStep.
  const ENC = {
    chance: [0.15, 0.5, 0.5, 0.55], // per flight, by sector depth (last value for deeper); near home: weak scavengers and wrecks
    grace: 3,                        // the first trips of a new game: no encounters
    gap: 90,                         // at least this many game seconds between encounters
    weights: { pirates: [2, 5, 5, 5], distress: [1, 2, 2, 2], wreck: [2, 2, 2, 2], meteors: [1, 1, 1, 2] },
    fleeFuel: 6, aroundFuel: 6, scanFuel: 2, searchFuel: 2, helpFuel: 4, helpO2: 10,
    injury: 900, injuryCap: 50, tendedCap: 70, boardHurt: 10,   // losing a fight injures her: energy capped for ~15 min of play (70 once the wound is tended)
    maxTurns: 10,
    heavy: 1.6,                      // a charged shot hits this much harder (telegraphed a turn ahead)
    boardAt: 0.2,                    // below 20% hull you are crippled and boarded
  };
  const BANDS = ['far', 'mid', 'close'];
  // The fighting ship: base + upgrades. `gear` decides which abilities exist.
  function shipCombat(state) {
    const sh = 10 + 5 * up(state, 'shields') + modBonus(state, 'shield'), w = WEAPONS[Math.min(WEAPONS.length - 1, up(state, 'weapon'))];
    return { hull: state.ship.hull, hullMax: hullMax(state), shields: sh, shieldMax: sh, engine: fightEngine(up(state, 'engine')),
      weapon: { name: w.name, dmg: w.dmg + modBonus(state, 'gun'), band: 1 },
      gear: { engine: up(state, 'engine'), shields: up(state, 'shields'), weapon: up(state, 'weapon'), armor: up(state, 'armor'), drill: up(state, 'drill'), scanner: up(state, 'scanner'),
        scrap: Math.min(SCRAP.patches, Math.floor(countItem(state, 'mat.scrap', 'ship') / SCRAP.patch)) } };   // 0.15.4
  }
  const PIRATE = { hull: [50, 5], shields: 3, dmg: [15, 2] };   // tuned 0.5.4 with types, intents and abilities: win ~85 / 65 / 40 / 20% at depth 1-4 (stock ship)
  // Pirate types (picked per encounter): each plays differently.
  const PIRATE_KINDS = {
    raider: { name: 'Pirate raider',  hull: 1.0, engine: 1,  weapon: { name: 'autocannon',   band: 1, dmg: 0 }, flee: 0.35, charge: 0.15, desc: 'fast; breaks off when hurt' },
    brute:  { name: 'Pirate brute',   hull: 1.0, engine: -1, weapon: { name: 'heavy cannon', band: 2, dmg: 0 }, flee: 0.2,  charge: 0.15, ram: true, desc: 'wants to close in and ram' },
    gunner: { name: 'Pirate gunship', hull: 1.0, engine: 0,  weapon: { name: 'missiles',     band: 0, dmg: 0 }, flee: 0.3,  charge: 0.35, desc: 'missiles from afar; charges heavy volleys' },
  };
  // ---------- 0.17.1 (owner 06.12): sector threat without a cap, three difficulties, the danger warning ----------
  // Pirates grow with depth for good (a gentle ×1.08 a sector past depth 14); `THREAT.near` / `deep` were fitted with
  // the auto-fight (tools: docs/sim-0.17.1.txt) so a ship of the class meant for a depth loses ~12% there on normal,
  // ~5% on easy and about half on hard (a player's own choices in the fight do better than the auto-fight).
  const THREAT = { near: [1.1, 1.25, 1.45, 1.6], deep: 1.75, from: 5, grow: 1.08, past: 14,
    diff: { easy: 0.85, normal: 1, hard: 1.7 }, diffRamp: 4, names: { easy: 'Easy', normal: 'Normal', hard: 'Hard' },
    warn: [0.15, 0.35, 0.6], words: ['calm', 'risky', 'dangerous', 'deadly'] };
  const threatMul = depth => depth <= 0 ? 1 : depth < THREAT.from ? THREAT.near[depth - 1] : THREAT.deep * Math.pow(THREAT.grow, Math.max(0, depth - THREAT.past));
  function difficulty(state) { return THREAT.diff[state.difficulty] ? state.difficulty : 'normal'; }
  function setDifficulty(state, k) {
    if (!THREAT.diff[k]) return fail('Unknown difficulty.');
    if (state.encounter && state.encounter.stage === 'fight') return fail('Not in the middle of a fight.');
    state.difficulty = k;
    return { ok: true, events: [{ type: 'difficulty', key: k, name: THREAT.names[k] }] };
  }
  // 0.17.5: the difficulty grows in over the first sectors (full from THREAT.diffRamp): on hard the way out of home stays open
  function foeMul(state, depth) { const D = THREAT.diff[difficulty(state)]; return depth <= 0 ? 1 : threatMul(depth) * (1 + (D - 1) * Math.min(1, depth / THREAT.diffRamp)); }   // home stays home on any difficulty
  // what a pirate of that depth does to this ship today, averaged over the three kinds (the same auto-fight as the Fight button)
  function dangerView(state, depth) {
    let lose = 0;
    const kinds = Object.keys(PIRATE_KINDS);
    for (const k of kinds) lose += fightOdds(state, pirate(depth, k, foeMul(state, depth)), 1, 'danger' + depth + k).lose;
    lose /= kinds.length;
    const level = THREAT.warn.filter(w => lose >= w).length;
    return { depth, lose: Math.round(100 * lose), level, word: THREAT.words[level], difficulty: difficulty(state) };
  }
  function pirate(depth, kind, mul) {
    if (mul && mul !== 1) { const p = pirate(depth, kind); p.hull = p.hullMax = Math.round(p.hull * mul); p.shields = p.shieldMax = Math.round(p.shields * mul); p.weapon.dmg = Math.round(p.weapon.dmg * mul); return p; }
    if (depth <= 0) {   // near home: a weak scavenger, a fight a stock ship can take
      const p = pirate(1, kind);
      p.name = 'Scavenger'; p.hull = p.hullMax = Math.round(p.hull * 0.7); p.shields = p.shieldMax = 0;
      p.weapon.dmg = Math.round(p.weapon.dmg * 0.7); p.desc = 'a weak scavenger; ' + p.desc;
      return p;
    }
    const d = Math.max(1, depth);
    kind = PIRATE_KINDS[kind] ? kind : (d >= 3 ? 'gunner' : d === 2 ? 'brute' : 'raider');
    const K = PIRATE_KINDS[kind];
    const hull = Math.round((PIRATE.hull[0] + PIRATE.hull[1] * d) * K.hull);
    return { name: K.name, kind, desc: K.desc, hull, hullMax: hull, shields: PIRATE.shields * d, shieldMax: PIRATE.shields * d,
      engine: Math.max(1, 1 + (d >= 2 ? 1 : 0) + (d >= 4 ? 1 : 0) + K.engine), flee: K.flee, charge: K.charge, ram: !!K.ram,
      weapon: { name: K.weapon.name, dmg: PIRATE.dmg[0] + PIRATE.dmg[1] * d + K.weapon.dmg, band: K.weapon.band } };
  }
  const bandMul = (pref, band) => [1, 0.6, 0.3][Math.abs(pref - band)];
  function hit(target, dmg) {
    const sh = Math.min(target.shields, dmg);
    target.shields -= sh;
    target.hull = Math.max(0, target.hull - (dmg - sh));
    return dmg;
  }
  // A shot: miss / graze (×0.5) / hit / critical (×1.5). A little honest randomness.
  function strike(rnd, base, chance, critBonus) {
    if (rnd() >= chance) return { tag: 'miss', dmg: 0 };
    const r = rnd();
    if (r < 0.05 + (critBonus || 0)) return { tag: 'crit', dmg: Math.round(base * 1.5) };
    if (r > 0.85) return { tag: 'graze', dmg: Math.max(1, Math.round(base * 0.5)) };
    return { tag: 'hit', dmg: Math.round(base) };
  }
  const shotText = s => s.tag === 'miss' ? 'miss' : s.tag === 'crit' ? `critical hit (${s.dmg})` : s.tag === 'graze' ? `graze (${s.dmg})` : `hit (${s.dmg})`;

  // Abilities come from fitted gear (brace is always there). cd = turns before it is ready again.
  const ABILITIES = {
    brace:       { name: 'Brace',              need: null,           cd: 2, desc: '−40% damage this turn' },
    afterburner: { name: 'Afterburner',        need: ['engine', 1],  cd: 3, desc: 'sure move + evade' },
    overcharge:  { name: 'Overcharge shields', need: ['shields', 1], uses: g => g.shields >= 3 ? 2 : 1, desc: '+10 shield now' },
    aimed:       { name: 'Aimed shot',         need: ['weapon', 1],  cd: 2, desc: '+50% damage, harder to hit' },
    overload:    { name: 'Overload',           need: ['weapon', 3],  cd: 3, desc: 'double damage; the gun cools next turn' },
    patch:       { name: 'Emergency patch',    need: ['armor', 2],   alt: g => g.scrap > 0, uses: g => (g.armor >= 2 ? 1 : 0) + (g.scrap || 0), desc: '+15 hull' },   // 0.15.4: or 3 scrap a patch
    ram:         { name: 'Drill ram',          need: ['drill', 2],   cd: 3, close: true, desc: 'close range: 20 damage, 5 to you' },
    analyze:     { name: 'Analyze',            need: ['scanner', 1], cd: 3, desc: 'her next scan finds a deeper weak spot (×2)' },
  };
  // ---- 0.5.6: power distribution — 4 units a turn between weapons, shields and engines (0-3 each) ----
  const POWER = { max: 4, cap: 3, std: { weapons: 2, shields: 1, engines: 1 },
    weapons: [0, 0.8, 1, 1.25], regen: [0, 2, 4, 6], move: [-0.15, 0, 0.1, 0.2], foeHit: [1, 1, 0.92, 0.85] };
  function pw(cb) { return cb.power || POWER.std; }
  function setPower(state, sys, delta) {
    const enc = state.encounter;
    if (!enc || enc.stage !== 'fight') return fail('No fight.');
    const cb = enc.combat, p = Object.assign({}, pw(cb));
    if (!(sys in POWER.std)) return fail('Unknown system.');
    const to = p[sys] + (delta > 0 ? 1 : -1);
    if (to < 0 || to > POWER.cap) return fail(to < 0 ? 'Already off.' : 'That system is at full power.');
    if (delta > 0 && p.weapons + p.shields + p.engines >= POWER.max) return fail('No free power: take some from another system first.');
    p[sys] = to; cb.power = p;
    return { ok: true, events: [] };
  }
  // What auto-play (and the odds on the Fight button) does with power.
  function autoPower(cb, action) {
    const it = cb.intent || {};
    if (action === 'flee' || action === 'afterburner' || action === 'closer' || action === 'farther') return { weapons: 1, shields: 0, engines: 3 };
    if (it.kind === 'heavy' || it.kind === 'ram') return { weapons: 1, shields: 2, engines: 1 };
    if (it.kind === 'flee') return { weapons: 3, shields: 0, engines: 1 };
    return { weapons: 2, shields: 1, engines: 1 };
  }
  function abilitiesOf(you) { return Object.keys(ABILITIES).filter(k => { const n = ABILITIES[k].need; return !n || (you.gear && (you.gear[n[0]] >= n[1] || (ABILITIES[k].alt && ABILITIES[k].alt(you.gear)))); }); }
  function abilityState(cb, k) {
    const A = ABILITIES[k];
    if (!A || !abilitiesOf(cb.you).includes(k)) return { ok: false, reason: 'Not fitted.' };
    if (cb.cd[k] > 0) return { ok: false, reason: `Ready in ${cb.cd[k]} turn${cb.cd[k] > 1 ? 's' : ''}.` };
    if (A.uses && (cb.used[k] || 0) >= A.uses(cb.you.gear)) return { ok: false, reason: 'Used up for this fight.' };
    if (A.close && cb.band !== 2) return { ok: false, reason: 'Close range only.' };
    if ((k === 'aimed' || k === 'overload') && cb.heat) return { ok: false, reason: 'The gun is cooling.' };
    if ((k === 'aimed' || k === 'overload') && !pw(cb).weapons) return { ok: false, reason: 'No power to weapons.' };
    return { ok: true };
  }
  // What the enemy will do this turn — shown before you choose.
  function nextIntent(cb, rnd) {
    const foe = cb.foe;
    if (cb.intent && cb.intent.kind === 'charge') return { kind: 'heavy' };
    if (foe.hull < foe.hullMax * foe.flee) return { kind: 'flee' };
    if (bandMul(foe.weapon.band, cb.band) < 0.6) return { kind: 'move', to: cb.band + (foe.weapon.band > cb.band ? 1 : -1) };
    if (!rnd) return { kind: 'fire' };
    if (foe.ram && cb.band === 2 && rnd() < 0.35) return { kind: 'ram' };
    if (rnd() < foe.charge) return { kind: 'charge' };
    return { kind: 'fire' };
  }
  function intentView(cb) {
    const it = cb.intent || { kind: 'fire' }, foe = cb.foe, exact = cb.you.gear && cb.you.gear.scanner >= 2;
    const mult = it.kind === 'heavy' ? ENC.heavy : it.kind === 'ram' ? 1.5 : 1;
    const dmg = Math.round(foe.weapon.dmg * mult), chance = Math.round(75 * (it.kind === 'ram' ? 1 : bandMul(foe.weapon.band, cb.band)));
    const num = exact ? ` (${dmg} damage, ${chance}% to hit)` : '';
    return {
      fire: `They aim their ${foe.weapon.name}${num}.`,
      charge: 'They are charging something big: next turn a heavy hit.',
      heavy: `Heavy shot incoming${num}!`,
      move: `They try to move to ${BANDS[it.to] || 'another'} range.`,
      ram: `They line up to ram you${num}!`,
      flee: 'They are trying to break off and run — hit them now or they get away.',
    }[it.kind];
  }
  // ---------- 0.12.3: the ship fight on the one d20 rule; she is a crewmate with skills of her own and takes orders ----------
  // Your shots roll Shooting, your maneuvers Piloting (the old chance becomes the difficulty, so a new captain fights as before
  // and a trained one better). She has two skills 1-100: Drones (drones, jamming) and Tech (scans, repairs). Each turn she has
  // an idea of her own: she does it without asking. Anything else is an order: a request roll on trust and stress first;
  // if it fails she does her own idea. A joint move (the pincer) opens with trust, once a fight.
  const SHIPCHK = { shotDc: 3, moveDc: 2, req: 8, herDc: 13, helpMod: 4, grumble: 2, start: 10, fromDrone: 4, dayCap: 2,
    pincer: { trust: 50, mul: 1.6, mod: 2, drones: 4 }, exposed: 1.2, scanMul: [1, 1.25, 1.5, 2], scanMod: [0, 1, 2, 3] };
  const HER_SKILL_NAMES = { drones: 'Drones', tech: 'Tech' };
  // ---------- 0.17.0a (owner 06.12): the companion's role, read by «container» content ----------
  // A room, an activity or an event whose function comes from her role, never from one companion's tastes. Today there is one
  // role (Technician: Lyra's Drones and Tech, as before); later roles must each bring play no other has (docs/PROGRESS.md).
  const ROLES = {
    technician: { name: 'Technician', skills: ['drones', 'tech'], work: 'calibrating her drones and tools' },
  };
  const BAY = { bonus: 10 };
  function herRole(state) { const k = state.companion && state.companion.role; return ROLES[k] || ROLES.technician; }
  // her skill as it works: what she learnt plus her bay (progress and practice read the learnt value)
  function herSkillEff(state, k) { const P = herProg(state); if (!P) return 0; return P.lv[k] + (hasRoom(state, 'bay') && herRole(state).skills.includes(k) ? BAY.bonus : 0); }
  const HER_ACT_SKILL = { scan: 'tech', repair: 'tech', jam: 'drones', drones: 'drones' };
  function herProg(state) {
    const c = state.companion;
    if (!c) return null;
    // before 0.15.2 a save kept a 0-5 drone counter beside Drones (three uses a level): Drones takes it in, 4 a level, never less
    const T = state.together, old = T && T.skills ? Math.min(HER_SKILL.max, Math.floor((T.skills.drones || 0) / HER_SKILL.per)) : 0;
    if (!c.prog) c.prog = { lv: { drones: SHIPCHK.start + old * SHIPCHK.fromDrone, tech: SHIPCHK.start }, xp: { drones: 0, tech: 0 }, day: -1, today: {} };
    if (T && T.skills) {
      c.prog.lv.drones = Math.max(c.prog.lv.drones, SHIPCHK.start + old * SHIPCHK.fromDrone);
      T.pace = Math.max(T.pace || 0, T.skills.speed || 0);   // the card pace stays what it was
      delete T.skills;
    }
    return c.prog;
  }
  // her skills grow the same way as the captain's (fewer levels a day); returns a line for a new level
  function herPractice(state, k, chance, outcome) {
    const P = herProg(state);
    if (!P || chance >= SKILL.sure || P.lv[k] >= SKILL.max) return null;
    const day = Math.floor(state.time / REL.gameDay);
    if (P.day !== day) { P.day = day; P.today = {}; }
    if ((P.today[k] || 0) >= SHIPCHK.dayCap) return null;
    P.xp[k] = (P.xp[k] || 0) + (3 + Math.round(9 * (1 - chance))) * (outcome === 'crit' || outcome === 'success' ? 1 : outcome === 'partial' ? 0.75 : 0.5);
    if (P.xp[k] < SKILL.need(P.lv[k])) return null;
    P.xp[k] -= SKILL.need(P.lv[k]); P.lv[k]++; P.today[k] = (P.today[k] || 0) + 1;
    return `${HER_SKILL_NAMES[k]} ${P.lv[k]}`;
  }
  // what she brings into a fight, fixed at its start
  function herCrew(state) {
    if (!state.companion) return null;
    const P = herProg(state), r = state.companion.rel, k = cond(state);
    const req = [{ v: Math.round((r.trust - 50) / 10), label: 'trust' }, { v: -Math.floor(Math.max(0, k.stress - 40) / 20), label: 'stress' }];
    return { name: companionName(state), lv: { drones: herSkillEff(state, 'drones'), tech: herSkillEff(state, 'tech') }, trust: r.trust, req, help: crewHelp(state) };   // 0.17.0a: the bay counts
  }
  function capSkill(state, k) {
    return { who: 'cap', k, name: SKILL.names[k], lv: skillLv(state, k), mod: skillMods(state, k), critAt: critAtOf(state, k),
      steady: hasPerk(state, k, 'steady'), extra: k === 'combat' && hasPerk(state, k, 'killer') ? 2 : 0 };
  }
  const sumMods = m => m.reduce((t, x) => t + x.v, 0);
  // the d20 for a fighting ship (its dice are the fight's rnd, so the odds can be played out without the save)
  function shipRoll(cb, rnd, who, sk, dc, mods, critAt, steady) {
    const all = mods.filter(m => m && m.v), mod = sumMods(all), d20 = 1 + Math.floor(rnd() * 20);
    let outcome = grade(d20, d20 + mod, dc, critAt || 20);
    if (outcome === 'fumble' && steady) outcome = 'fail';
    const chance = d20Odds(mod, dc, critAt).ok, sign = v => (v < 0 ? ' − ' : ' + ') + Math.abs(v), total = d20 + mod;
    const line = `🎲 ${who}: ${d20}${all.map(m => `${sign(m.v)} (${m.label})`).join('')} = ${String(total).replace('-', '−')} vs ${dc} — ${OUTCOME_WORD[outcome]}`;
    (cb.pend || (cb.pend = [])).push({ who: sk.who, k: sk.k, chance, outcome });
    return { outcome, line, chance };
  }
  const okGrade = o => o === 'crit' || o === 'success';
  function capRollOdds(cb, k, dc, extra) {
    const sk = cb.sk && cb.sk[k];
    return sk ? d20Odds(sumMods(sk.mod.concat(extra || [])), dc, sk.critAt) : { ok: 1 - dc / 20, partial: 0 };
  }
  const obeyOdds = cb => cb.her ? d20Odds(sumMods(cb.her.req), SHIPCHK.req) : { ok: 1, partial: 0 };
  function herMods(cb, act, grumble) {
    const H = cb.her, k = HER_ACT_SKILL[act];
    return [{ v: Math.floor(H.lv[k] / SKILL.per), label: 'skill' }, { v: Math.round(H.help * SHIPCHK.helpMod), label: 'trust and energy' }].concat(grumble ? [{ v: -SHIPCHK.grumble, label: 'grudging' }] : [])
      .concat(act === 'repair' && cb.eng ? [{ v: cb.eng, label: 'your hands' }] : []);   // 0.15.1: Engineering — the captain lends a hand
  }
  function pincerState(cb) {
    if (!cb.her) return { ok: false, reason: 'Nobody aboard.' };
    if (cb.her.trust < SHIPCHK.pincer.trust) return { ok: false, reason: `Needs trust ${SHIPCHK.pincer.trust}.` };
    if (cb.used.pincer) return { ok: false, reason: 'Used up for this fight.' };
    if (cb.heat) return { ok: false, reason: 'The gun is cooling.' };
    if (!pw(cb).weapons) return { ok: false, reason: 'No power to weapons.' };
    return { ok: true };
  }
  // the difficulty of a shot: the old hit chance said as a roll
  const shotDc = (cb, acc) => Math.min(20, dcFor(1 - hitChance(cb, acc)) + SHIPCHK.shotDc);   // a partial (a graze) makes up for it
  const moveDc = p => Math.min(20, dcFor(1 - p) + SHIPCHK.moveDc);
  function newCombat(state, foe, band) {
    const cb = { band: band == null ? 1 : band, you: shipCombat(state), foe: Object.assign({}, foe, { weapon: Object.assign({}, foe.weapon) }),
      turn: 0, log: [], over: null, scanNext: false, deepScan: false, analyze: false, cd: {}, used: {}, heat: 0, heatNext: false, intent: null,
      trust: state.companion ? state.companion.rel.trust : null, auto: false, power: Object.assign({}, POWER.std) };
    cb.intent = nextIntent(cb);
    cb.sk = { combat: capSkill(state, 'combat'), piloting: capSkill(state, 'piloting') }; cb.eng = engHands(state);
    const gs = gearStats(state, 'captain'); cb.gear = { ram: Math.min(10, gs.power || 0), dodge: Math.min(10, gs.dodge || 0) };   // 0.15.3: Power for the drill-ram, Dodge for evading
    cb.her = herCrew(state);
    cb.pend = [];
    return cb;
  }
  const YOU_ACTIONS = ['attack', 'closer', 'farther', 'evade', 'shields', 'flee'];
  const COMP_ACTIONS = ['scan', 'repair', 'jam', 'drones'];
  function moveChance(cb) { return Math.min(0.95, Math.max(0.05, 0.5 + 0.15 * (cb.you.engine - cb.foe.engine) + POWER.move[pw(cb).engines])); }
  function fleeChance(cb, help) {
    return Math.min(0.95, Math.max(0.05, 0.3 + 0.15 * (cb.you.engine - cb.foe.engine) + 0.2 * help + (cb.band === 0 ? 0.2 : cb.band === 2 ? -0.15 : 0) + (cb.you.gear && cb.you.gear.engine >= 3 ? 0.2 : 0) + POWER.move[pw(cb).engines]));
  }
  function hitChance(cb, accMul) { return Math.min(0.95, 0.8 * bandMul(cb.you.weapon.band, cb.band) * (accMul || 1) * (cb.intent && cb.intent.kind === 'flee' ? 1.25 : 1)); }
  // One turn. rnd() -> [0,1); help = companion help 0..1; name = companion's name (null: nobody aboard).
  function combatStep(cb, action, compAct, rnd, help, name) {
    if (cb.over) return cb;
    const you = cb.you, foe = cb.foe, L = [], w = you.weapon;
    cb.turn++;
    const hull0 = you.hull;
    const idea = autoChoice(cb)[1];   // her own idea this turn (what the screen showed)
    if (action === 'pincer') compAct = null;
    cb.last = { comp: compAct || null, compOk: null, refused: false, clutch: false, obeyed: null };   // what just happened (for her one-liners)
    let evade = false, jam = 1, brace = false, dealt = 0, exposed = false, parting = false;
    const sq = cb.scanNext ? (cb.deepScan ? 3 : cb.scanQ || 2) : 0, weak = SHIPCHK.scanMul[sq], scanMod = SHIPCHK.scanMod[sq];
    cb.scanNext = false; cb.deepScan = false; cb.scanQ = 0;
    const H = cb.her;
    if (compAct && name) {
      let grumble = false;
      // an order (anything but her own idea) is a request first
      if (H && compAct !== idea) {
        const r = shipRoll(cb, rnd, `Order to ${name}`, { who: 'none' }, SHIPCHK.req, H.req, 20);
        L.push(r.line);
        if (okGrade(r.outcome)) cb.last.obeyed = true;
        else if (r.outcome === 'partial') { grumble = true; cb.last.obeyed = true; L.push(`${name} does it, but grudgingly.`); }
        else { cb.last.obeyed = false; L.push(`${name} does her own thing: ${idea === 'scan' ? 'a scan' : idea === 'repair' ? 'repairs' : idea === 'jam' ? 'jamming' : 'the drones'}.`); compAct = idea; cb.last.comp = idea; }
      }
      if (compAct === 'repair' && cb.band === 2 && cb.trust != null && cb.trust < 30) { L.push(`${name} refuses to go out on the hull at close range.`); compAct = null; cb.last.refused = true; }
      if (compAct) {
        let o;
        if (H) {
          const k = HER_ACT_SKILL[compAct], r = shipRoll(cb, rnd, `${HER_SKILL_NAMES[k]} ${H.lv[k]} (${name})`, { who: 'her', k }, SHIPCHK.herDc, herMods(cb, compAct, grumble), 20);
          L.push(r.line); o = r.outcome;
        } else o = rnd() < 0.4 + 0.5 * help ? 'success' : 'fail';
        const good = okGrade(o), half = o === 'partial';
        cb.last.compOk = good || half;
        if (good || half) {
          if (compAct === 'scan') { cb.scanNext = true; cb.deepScan = cb.analyze && good; cb.scanQ = o === 'crit' ? 3 : good ? 2 : 1; L.push(`${name} scans them and marks ${cb.deepScan || o === 'crit' ? 'a deep' : half ? 'a rough' : 'a'} weak spot.`); }
          if (compAct === 'repair') { const v = o === 'crit' ? 9 : good ? 6 : 3; you.hull = Math.min(you.hullMax, you.hull + v); L.push(`${name} patches the hull (+${v}).`); }
          if (compAct === 'jam') { jam = o === 'crit' ? 0.45 : good ? 0.6 : 0.8; L.push(`${name} jams their targeting (their hit ×${jam}).`); }
          if (compAct === 'drones') { const v = o === 'crit' ? 7 : good ? 4 : 2; hit(foe, v); dealt += v; L.push(`${name}'s drones hit them (${v}).`); }
        } else L.push(`${name} tries to ${compAct === 'scan' ? 'scan them' : compAct === 'repair' ? 'patch the hull' : compAct === 'jam' ? 'jam them' : 'send the drones'}, but it does not work.`);
        if (compAct === 'scan') cb.analyze = false;
      }
      // a confident crewmate sometimes finds a second move
      if (help >= 0.75 && rnd() < 0.1) { hit(foe, 6); dealt += 6; cb.last.clutch = true; L.push(`${name} sees an opening: the drones strike again (6).`); }
    }
    // the captain's roll: Shooting for the guns, Piloting for the maneuvers (no skills: the old chance)
    const capRoll = (k, dc, extra) => {
      const sk = cb.sk && cb.sk[k];
      if (!sk) { const p = 1 - (dc - 1) / 20; return rnd() < p ? 'success' : 'fail'; }
      const r = shipRoll(cb, rnd, `${sk.name} ${sk.lv}`, sk, dc, sk.mod.concat(extra || []), sk.critAt, sk.steady);
      L.push(r.line);
      return r.outcome;
    };
    const fire = (mul, acc, label, extra, plus) => {
      if (!pw(cb).weapons) { L.push('No power to weapons: the gun stays silent.'); return; }
      const o = capRoll('combat', shotDc(cb, acc), (scanMod ? [{ v: scanMod, label: 'her scan' }] : []).concat(extra || []));
      const g = GRADE_MUL[o], marks = cb.sk && cb.sk.combat.extra || 0;
      const dmg = g ? Math.max(1, Math.round(w.dmg * mul * weak * POWER.weapons[pw(cb).weapons] * g + marks + (plus || 0))) : 0;
      if (dmg) { hit(foe, dmg); dealt += dmg; }
      L.push(`${label}: ${o === 'crit' ? `critical hit (${dmg})` : o === 'partial' ? `graze (${dmg})` : dmg ? `hit (${dmg})` : 'miss'}.`);
      if (o === 'fumble') { cb.heatNext = true; L.push('The gun jams: it cools next turn.'); }
    };
    const use = k => { if (ABILITIES[k].cd) cb.cd[k] = ABILITIES[k].cd + 1; if (ABILITIES[k].uses) cb.used[k] = (cb.used[k] || 0) + 1; };
    const step = to => { if (to >= 0 && to <= 2) cb.band = to; };
    switch (action) {
      case 'attack': if (cb.heat) L.push('Your gun is still cooling.'); else fire(1, 1, `You fire the ${w.name}`); break;
      case 'aimed': use('aimed'); fire(1.5, 0.75, 'Aimed shot'); break;
      case 'overload': use('overload'); fire(2, 1, 'Overloaded shot'); cb.heatNext = true; break;
      case 'pincer': {
        cb.used.pincer = 1;
        L.push(`${name} lines her drones up on your target.`);
        fire(SHIPCHK.pincer.mul, 1, 'Pincer', [{ v: SHIPCHK.pincer.mod, label: 'together' }, { v: Math.floor(H.lv.drones / 20), label: 'her drones' }], SHIPCHK.pincer.drones);
        break;
      }
      case 'closer': case 'farther': {
        const to = cb.band + (action === 'closer' ? 1 : -1);
        if (to < 0 || to > 2) { L.push('Your maneuver fails.'); break; }
        const o = capRoll('piloting', moveDc(moveChance(cb)));
        if (o === 'crit') { cb.band = to; evade = true; L.push(`You slide to ${BANDS[to]} range and jink out of their line.`); }
        else if (o === 'success') { cb.band = to; L.push(`You move to ${BANDS[to]} range.`); }
        else if (o === 'partial') { cb.band = to; exposed = true; L.push(`You get to ${BANDS[to]} range, but sloppily: they have a clean line on you.`); }
        else { if (o === 'fumble') exposed = true; L.push(o === 'fumble' ? 'Your maneuver fails and leaves you wide open.' : 'Your maneuver fails.'); }
        break;
      }
      case 'afterburner': {
        use('afterburner');
        const to = bandMul(w.band, cb.band) < 1 ? cb.band + (w.band > cb.band ? 1 : -1) : cb.band + (foe.weapon.band >= cb.band ? -1 : 1);
        step(to); evade = true; L.push(`Afterburner: you swing to ${BANDS[cb.band]} range and jink.`);
        break;
      }
      case 'evade': evade = true; L.push('You evade.'); break;
      case 'shields': you.shields = Math.min(you.shieldMax + 6, you.shields + 6); L.push('You push power to the shields (+6).'); break;
      case 'overcharge': { use('overcharge'); const v = 10 + 2 * (cb.eng || 0); you.shields = Math.min(you.shieldMax + v, you.shields + v); L.push(`Shields overcharged (+${v}).`); break; }
      case 'brace': use('brace'); brace = true; L.push('You brace for impact.'); break;
      case 'patch': { use('patch'); const v = 15 + 3 * (cb.eng || 0); you.hull = Math.min(you.hullMax, you.hull + v); L.push(`Emergency patch (+${v} hull).`); break; }
      case 'ram': { use('ram'); const v = 20 + ((cb.gear || {}).ram || 0); hit(foe, v); dealt += v; you.hull = Math.max(0, you.hull - 5); L.push(`You ram them with the drill (${v}); it shakes you too (5).`); break; }
      case 'analyze': use('analyze'); cb.analyze = true; L.push('You run a deep analysis of their hull.'); break;
      case 'flee': {
        const o = capRoll('piloting', moveDc(fleeChance(cb, help)));
        if (okGrade(o)) { cb.over = 'fled'; L.push('You break away and escape.'); }
        else if (o === 'partial') { parting = true; L.push('You break away, but they get a parting shot.'); }
        else { if (o === 'fumble') exposed = true; L.push('You try to break away, but they stay on you.'); }
        break;
      }
    }
    if (!cb.over) {
      if (foe.hull <= 0) { cb.over = 'won'; L.push(`The ${foe.name} breaks apart.`); }
      else {
        const it = parting ? { kind: 'fire' } : cb.intent || { kind: 'fire' };
        if (it.kind === 'flee') {
          if (rnd() < (dealt > 0 ? 0.35 : 0.7)) { cb.over = 'foeFled'; L.push(`The ${foe.name} breaks off and runs.`); }
          else L.push('They fail to break away.');
        } else if (it.kind === 'move') {
          if (rnd() < Math.min(0.95, Math.max(0.05, 0.5 + 0.15 * (foe.engine - you.engine)))) { step(it.to); L.push(`They move to ${BANDS[cb.band]} range.`); }
          else L.push('They try to reposition.');
        } else if (it.kind === 'charge') L.push(`They charge their ${foe.weapon.name}.`);
        else {
          const mult = it.kind === 'heavy' ? ENC.heavy : it.kind === 'ram' ? 1.5 : 1;
          const p = 0.75 * (it.kind === 'ram' ? 1 : bandMul(foe.weapon.band, cb.band)) * (evade ? Math.max(0.3, 0.5 - 0.02 * ((cb.gear || {}).dodge || 0)) : 1) * jam * (exposed ? SHIPCHK.exposed : 1) * POWER.foeHit[pw(cb).engines];
          const s = strike(rnd, foe.weapon.dmg * mult * (brace ? 0.6 : 1), Math.min(0.95, p), 0);
          if (s.dmg) hit(you, s.dmg);
          if (it.kind === 'ram') { hit(foe, 4); L.push(`They ram you: ${shotText(s)}; it costs them too (4).`); }
          else L.push(`${it.kind === 'heavy' ? 'Heavy shot' : `Their ${foe.weapon.name}`}: ${shotText(s)}.`);
        }
        if (!cb.over && foe.hull <= 0) { cb.over = 'won'; L.push(`The ${foe.name} breaks apart.`); }
        if (!cb.over && you.hull <= you.hullMax * ENC.boardAt) { cb.over = 'lost'; L.push('Your ship is crippled. They board you.'); }
        if (!cb.over && parting) { cb.over = 'fled'; L.push('You get away.'); }
      }
    }
    for (const k in cb.cd) cb.cd[k] = Math.max(0, cb.cd[k] - 1);
    cb.heat = cb.heatNext ? 1 : 0; cb.heatNext = false;
    if (you.shields < you.shieldMax) you.shields = Math.min(you.shieldMax, you.shields + POWER.regen[pw(cb).shields]);   // overcharge may sit above max until hit
    foe.shields = Math.min(foe.shieldMax, foe.shields + 1);
    if (!cb.over && cb.turn >= ENC.maxTurns) { cb.over = 'disengaged'; L.push('Both ships pull apart; nobody wins.'); }
    if (!cb.over) cb.intent = nextIntent(cb, rnd);
    cb.last.took = Math.max(0, Math.round(hull0 - you.hull)); cb.last.dealt = Math.round(dealt);
    cb.lastLines = L.slice();
    cb.log.push(...L);
    return cb;
  }
  // Which of her one-liners fits the moment (the lines themselves come from the model once per fight, or defaults).
  const BARK_KEYS = ['start', 'scanOk', 'scanFail', 'repairOk', 'repairFail', 'jamOk', 'jamFail', 'dronesOk', 'dronesFail', 'heavy', 'hurt', 'refuse', 'clutch', 'win', 'lose', 'escaped', 'enemyFlees', 'draw'];
  function barkKey(cb) {
    const L = cb.last;
    if (cb.over) return { won: 'win', foeFled: 'enemyFlees', fled: 'escaped', lost: 'lose', disengaged: 'draw' }[cb.over];
    if (!L) return 'start';
    if (L.refused) return 'refuse';
    if (L.clutch) return 'clutch';
    if (cb.intent && (cb.intent.kind === 'heavy' || cb.intent.kind === 'charge')) return 'heavy';
    if (L.took >= cb.you.hullMax * 0.15) return 'hurt';
    if (L.comp && L.compOk != null) return L.comp + (L.compOk ? 'Ok' : 'Fail');
    return 'start';
  }
  // Default choices: what auto-play does (and what she suggests for herself).
  function autoChoice(cb) {
    const you = cb.you, foe = cb.foe, it = cb.intent || {};
    const can = k => abilityState(cb, k).ok;
    let a = 'attack';
    if (you.hull < you.hullMax * 0.3 && foe.hull > foe.hullMax * 0.4) a = 'flee';
    else if (you.hull < you.hullMax * 0.45 && can('patch')) a = 'patch';
    else if ((it.kind === 'heavy' || it.kind === 'ram') && you.hull < you.hullMax * 0.6 && can('brace')) a = 'brace';
    else if (it.kind === 'heavy' && you.hull < you.hullMax * 0.6 && can('overcharge')) a = 'overcharge';
    else if (it.kind === 'heavy' && you.hull < you.hullMax * 0.4) a = 'evade';
    else if (bandMul(you.weapon.band, cb.band) < 0.6) a = can('afterburner') ? 'afterburner' : (cb.band > you.weapon.band ? 'farther' : 'closer');
    else if (cb.band === 2 && can('ram')) a = 'ram';
    else if (cb.heat) a = 'shields';
    else if (pincerState(cb).ok && foe.hull > foe.hullMax * 0.3) a = 'pincer';
    else if (can('overload')) a = 'overload';
    else if (can('aimed')) a = 'aimed';
    let c = 'drones';
    if (you.hull < you.hullMax * 0.5 && !(cb.band === 2 && cb.trust != null && cb.trust < 30)) c = 'repair';
    else if (it.kind === 'heavy' || it.kind === 'ram') c = 'jam';
    else if (!cb.scanNext) c = 'scan';
    return [a, c];
  }
  function autoFight(cb, rnd, help, name) {
    while (!cb.over) { const [a, c] = autoChoice(cb); cb.power = autoPower(cb, a); combatStep(cb, a, c, rnd, help, name); }
    return cb;
  }
  // Win chance shown on the Fight button: the same engine played many times with its own dice (the save's dice are untouched).
  function fightOdds(state, foe, band, seedKey) {
    const help = state.companion ? crewHelp(state) : 0;
    let wins = 0, losses = 0;
    const N = 60;
    for (let i = 0; i < N; i++) {
      const r = mulberry32(hash32(state.seed, 'odds', seedKey, i));
      const cb = autoFight(newCombat(state, foe, band), r, help, state.companion ? 'x' : null);
      if (cb.over === 'won' || cb.over === 'foeFled') wins++;
      else if (cb.over === 'lost') losses++;
    }
    return { win: wins / N, lose: losses / N };
  }

  // ---------- encounters ----------
  function injured(state) { const c = state.companion; return !!(c && c.injury && state.time < c.injury.until); }
  function companionName(state) { return (state.companion && state.companion.character && state.companion.character.name) || 'Your crewmate'; }
  function maybeEncounter(state, force) {
    const depth = sectorOf(state).depth;
    const p = ENC.chance[Math.min(depth, ENC.chance.length - 1)];
    if (!force && (!p || state.time - (state.lastEncounter == null ? -1e9 : state.lastEncounter) < ENC.gap)) return null;
    if (!force && (state.stats && state.stats.trips || 0) < ENC.grace) return null;
    if (!force && roll(state) >= p) return null;
    const di = Math.min(depth, 3);
    const types = Object.keys(ENC.weights).filter(t => ENC.weights[t][di] > 0);
    const total = types.reduce((t, k) => t + ENC.weights[k][di], 0);
    let x = roll(state) * total, type = types[0];
    for (const k of types) { x -= ENC.weights[k][di]; if (x < 0) { type = k; break; } }
    if (force) type = force;
    // 0.12.5: near a lair its crews are out hunting; a paid toll lets you pass; a grudge makes them harder to deal with
    const L = lairHere(state), nearL = L && state.pos && Math.hypot(L.x - state.pos.x, L.y - state.pos.y) <= LAIR.near;
    if (nearL && type !== 'pirates' && roll(state) < LAIR.pull) type = 'pirates';
    if (type === 'pirates' && inNebula(state)) { const q = inNebula(state); state.lastEncounter = state.time; return { type: 'nebulaHid', name: q.name }; }   // 0.11.6
    if (type === 'pirates' && L && tollActive(state, L)) { state.lastEncounter = state.time; return { type: 'tollPass', name: L.name, boss: bossName(state, L) }; }
    state.lastEncounterSeq = (state.lastEncounterSeq || 0) + 1;
    const enc = { id: state.lastEncounterSeq, type, depth, stage: 'open' };
    if (type === 'pirates') enc.foe = pirate(depth, Object.keys(PIRATE_KINDS)[Math.floor(roll(state) * 3)], foeMul(state, depth));
    if (type === 'pirates' && L) { enc.boss = bossName(state, L); enc.lairName = L.name; enc.grudge = bossOf(state, L).grudge; }
    if (type === 'pirates' && !L) huntMeet(state, enc);   // 0.17.3: the hunter on your trail
    if (force === 'pirates') enc.ambush = true;
    if (type === 'distress') enc.trap = roll(state) < 0.15 + 0.08 * depth;
    state.encounter = enc;
    state.lastEncounter = state.time;
    const pref = preference(state);
    enc.pref = pref.id; enc.insist = pref.insist;
    return { type: 'encounter', kind: type, desc: encounterDesc(enc), prefer: optionLabel(enc, pref.id), insist: pref.insist };
  }
  // ---------- 0.17.3 (owner 06.12): more fights — an ambush while drilling, and a named hunter ----------
  // Long work on one rock makes noise (drill cycles on it in a row), a hold near full of ore tempts them: each cycle may draw
  // pirates to you. Never at home, never more often than ENC.gap. Winning fights gets you noticed: a named hunter goes out
  // after you, stronger than the sector's crews and remembering every time you got away; beating them pays a bounty.
  const AMBUSH = { base: 0.03, noise: 0.025, noiseMax: 6, full: 0.05, fullAt: 0.7, cap: 0.25 };
  const HUNT = { after: 6, minDepth: 2, meet: 0.25, mul: 1.15, grudge: 0.05, grudgeMax: 3, giveUp: 5, bounty: [150, 80] };   // giveUp: meetings before they lose the trail
  function ambushChance(state) {
    if (sectorOf(state).depth <= 0 || !state.noise) return 0;
    const full = cargoUsed(state) >= state.ship.cargoMax * AMBUSH.fullAt ? AMBUSH.full : 0;
    return Math.min(AMBUSH.cap, AMBUSH.base + AMBUSH.noise * Math.min(AMBUSH.noiseMax, state.noise.n - 1) + full);
  }
  function maybeAmbush(state, rockKey) {
    if (!state.noise || state.noise.rock !== rockKey) state.noise = { rock: rockKey, n: 0 };
    state.noise.n++;
    if (state.encounter || state.time - (state.lastEncounter == null ? -1e9 : state.lastEncounter) < ENC.gap) return null;
    const ch = ambushChance(state);   // its own random stream: the drill's rolls stay as they were
    if (!ch || mulberry32(hash32(state.seed, 'ambush', Math.floor(state.time * 10)))() >= ch) return null;
    state.noise.n = 0;
    return maybeEncounter(state, 'pirates');
  }
  function hunt(state) { if (!state.hunt) state.hunt = { wins: 0, n: 0, cur: null }; return state.hunt; }
  function huntMeet(state, enc) {
    const H = hunt(state);
    if (!H.cur || enc.depth < HUNT.minDepth || roll(state) >= HUNT.meet) return;
    if (H.cur.met >= HUNT.giveUp) {   // never a hunter that follows you for good: they lose the trail, a new one may come later
      prog(state).news.push({ type: 'hunterGone', name: H.cur.name, fact: `The pirate hunter ${H.cur.name} lost our trail.` });
      H.cur = null; H.wins = 0; return;
    }
    const m = HUNT.mul + HUNT.grudge * Math.min(HUNT.grudgeMax, H.cur.grudge);
    const f = enc.foe;
    f.hull = f.hullMax = Math.round(f.hull * m); f.shields = f.shieldMax = Math.round(f.shields * m); f.weapon.dmg = Math.round(f.weapon.dmg * m);
    f.flee = Math.min(f.flee, 0.15); f.name = `${H.cur.name}'s ship`;
    enc.hunter = H.cur.name; enc.hunterGrudge = H.cur.grudge; H.cur.met++;
  }
  function huntAfterFight(state, enc, res) {
    const H = hunt(state), won = res.fight === 'won' || res.fight === 'foeFled';
    if (!enc.hunter) {
      if (res.fight === 'won' && enc.type === 'pirates' && !enc.lair && enc.depth >= HUNT.minDepth) H.wins++;
      if (!H.cur && H.wins >= HUNT.after) {
        const g = bossGen(state.seed, 'hunter', H.n);
        H.cur = { name: `${g.boss} ${g.epithet}`, met: 0, grudge: 0, since: Math.floor(state.time) };
        prog(state).news.push({ type: 'hunterOut', name: H.cur.name, fact: `A pirate hunter, ${H.cur.name}, has put a price on our ship.` });
      }
      return;
    }
    if (res.fight === 'won') {
      const bounty = HUNT.bounty[0] + HUNT.bounty[1] * enc.depth;
      state.credits += bounty;
      res.lines.push(`${enc.hunter} is beaten. The bounty on them: +${bounty} credits.`);
      prog(state).news.push({ type: 'hunterBeaten', name: enc.hunter, bounty, fact: `We beat the pirate hunter ${enc.hunter}.` });
      H.cur = null; H.wins = 0; H.n++;
    } else if (H.cur) {
      H.cur.grudge++;
      res.lines.push(won ? `${enc.hunter} breaks off, hurt and angry: they will be back.` : `${enc.hunter} will be back for more.`);
    }
  }
  function huntView(state) { const H = hunt(state); return { wins: H.wins, after: HUNT.after, cur: H.cur ? { name: H.cur.name, met: H.cur.met, grudge: H.cur.grudge } : null, beaten: H.n }; }
  function encounterDesc(enc) {
    if (enc.type === 'pirates' && enc.hunter) return `${enc.hunter}, the hunter who put a price on our ship, comes out of ${enc.ambush ? 'the dark while we drill' : 'the dark'} (${enc.foe.desc || 'armed'}).` + (enc.hunterGrudge ? ' They remember every time we got away.' : '');
    if (enc.type === 'pirates' && enc.ambush && !enc.boss) return `The drilling gave us away: a ${enc.foe.name} comes in fast while we are clamped to the rock (${enc.foe.desc || 'armed'}).`;
    if (enc.type === 'pirates' && enc.lair) return `The guard ship of the pirate lair ${enc.lairName || ''} (${enc.boss}).`.replace(' ()', '');
    if (enc.type === 'pirates' && enc.boss) return `A ${enc.foe.name} of ${enc.boss}'s crew cuts across our course and demands cargo (${enc.foe.desc || 'armed'}).` + (enc.grudge ? ` ${enc.boss} has not forgotten you: they ask more and listen less.` : '');
    if (enc.type === 'pirates') return `A ${enc.foe.name} cuts across our course and demands cargo (${enc.foe.desc || 'armed'}).`;
    if (enc.type === 'distress') return enc.scanned ? (enc.trap ? 'The distress signal is a lure: a pirate ship hides behind the wreck.' : 'The distress signal is real: a damaged hauler with a stranded crew.') : 'A distress signal: a damaged ship asks for help.';
    if (enc.type === 'wreck') return 'A drifting wreck, dark and silent. There may be something worth salvaging.';
    return 'A meteor stream crosses our course.';
  }
  function optionLabel(enc, id) {
    return { flee: 'Run', pay: 'Pay them off', talk: 'Negotiate', fight: 'Fight', help: 'Help them', scan: 'Scan first', leave: 'Fly past', search: 'Search it', skip: 'Leave it', around: 'Go around', through: 'Push through' }[id] || id;
  }
  function talkChance(state, enc) {
    const r = state.companion ? state.companion.rel : { trust: 50 };
    const mod = Math.round((r.trust - 50) / 10) + (state.companion && crewHelp(state) >= 0.6 ? 2 : 0) - enc.depth + speechMod(state);   // 0.15.1: Speechcraft
    return Math.min(0.95, Math.max(0.05, (21 - (12 - mod)) / 20 - (enc.grudge ? LAIR.grudge.talk : 0)));
  }
  function payCost(state, enc) {
    const units = cargoUsed(state), k = enc.grudge ? LAIR.grudge.pay : 1;   // 0.12.5: a grudge asks more
    if (units >= 4) return { cargo: Math.min(units, Math.ceil(units / 2 * k)), credits: 0 };
    return { cargo: 0, credits: Math.min(Math.floor(state.credits), Math.round((50 + 25 * enc.depth) * k)) };
  }
  // Options with a visible cost and a visible chance. Nothing is a slot machine.
  function encounterOptions(state) {
    const enc = state.encounter;
    if (!enc || enc.stage !== 'open') return [];
    const help = state.companion ? crewHelp(state) : 0, fuel = state.ship.fuel, out = [];
    const add = (id, cost, chance, reason) => out.push({ id, label: optionLabel(enc, id), cost, chance, reason: reason || null, prefer: enc.pref === id, insist: enc.pref === id && enc.insist });
    if (enc.type === 'pirates') {
      const you = shipCombat(state), foe = enc.foe;
      add('flee', `−${ENC.fleeFuel} fuel; if it fails, a fight at close range`, Math.min(0.95, Math.max(0.05, 0.35 + 0.15 * (you.engine - foe.engine) + 0.2 * help)), fuel < ENC.fleeFuel ? 'Not enough fuel to run.' : null);
      const pc = payCost(state, enc);
      add('pay', pc.cargo ? `−${pc.cargo} units of cargo` : `−${pc.credits} credits`, 1, !pc.cargo && pc.credits <= 0 ? 'Nothing to pay them with.' : null);
      add('talk', 'dice; if it fails, a fight', talkChance(state, enc));
      const odds = fightOdds(state, foe, 1, enc.id);
      add('fight', `hull damage; win: loot; lose ~${Math.round(odds.lose * 100)}%: boarded, cargo and credits, ${state.companion ? companionName(state) + ' gets hurt' : ''}; otherwise both ships pull apart`, odds.win);
    } else if (enc.type === 'distress') {
      const trapP = 0.15 + 0.08 * enc.depth;
      add('help', `time, −${ENC.helpFuel} fuel, −${ENC.helpO2}% oxygen` + (enc.scanned ? (enc.trap ? '; it IS a trap: a fight' : '; safe') : `; trap risk ~${Math.round(trapP * 100)}%`), enc.scanned ? (enc.trap ? null : 1) : 1 - trapP, fuel < ENC.helpFuel ? 'Not enough fuel.' : null);
      if (!enc.scanned) add('scan', `−${ENC.scanFuel} fuel; shows whether it is a trap`, 1, fuel < ENC.scanFuel ? 'Not enough fuel.' : null);
      add('leave', 'nothing', 1);
    } else if (enc.type === 'wreck') {
      add('search', `−${ENC.searchFuel} fuel; fail: hull damage`, Math.min(0.95, 0.5 + 0.35 * help), fuel < ENC.searchFuel ? 'Not enough fuel.' : null);
      add('skip', 'nothing', 1);
    } else {
      add('around', `−${ENC.aroundFuel} fuel`, 1, fuel < ENC.aroundFuel ? 'Not enough fuel to go around.' : null);
      add('through', 'fail: hull damage', Math.min(0.95, Math.max(0.05, 0.6 + 0.3 * help - 0.05 * enc.depth)));
    }
    return out;
  }
  // What she would choose (and whether she insists). Generic: from her state and the odds, not from her story.
  function preference(state) {
    const enc = state.encounter, c = state.companion;
    if (!c) return { id: null, insist: false };
    const k = cond(state), help = crewHelp(state);
    if (enc.type === 'pirates') {
      const odds = fightOdds(state, enc.foe, 1, enc.id);
      if (odds.win >= 0.6 && c.rel.trust >= 40 && !injured(state)) return { id: 'fight', insist: false };
      return { id: 'pay', insist: odds.lose >= 0.2 || injured(state) };
    }
    if (enc.type === 'distress') {
      if (enc.scanned && enc.trap) return { id: 'leave', insist: true };          // she saw the trap too
      return { id: 'help', insist: k.stress < 60 && c.rel.trust >= 25 };
    }
    if (enc.type === 'wreck') return { id: help >= 0.5 ? 'search' : 'skip', insist: false };
    return { id: 'around', insist: state.ship.hull < 50 };
  }
  // Fight with the engine (auto-play for now) and write the result back into the game.
  // A fight opens the combat screen (turn by turn, or Auto). Time stands still until it ends.
  function startFight(state, enc, band, res, id) {
    enc.stage = 'fight';
    enc.combat = newCombat(state, enc.foe, band);
    enc.pre = { lines: res.lines.slice(), fact: res.fact || null, id };
    return { ok: true, events: [] };
  }
  // 0.12.3: what the rolls of a fight taught (the engine only notes them; the save's skills change here)
  function drainPractice(state, cb) {
    const out = [];
    for (const p of cb.pend || []) {
      if (p.who === 'cap') learnFrom(state, p.k, p.chance, p.outcome, cb.auto ? 0.5 : 1);
      else if (p.who === 'her') { const l = herPractice(state, p.k, p.chance, p.outcome); if (l) out.push(l); }
    }
    cb.pend = [];
    if (out.length) cb.herUps = (cb.herUps || []).concat(out);
    return out;
  }
  // Write the fight's outcome into the game.
  function fightResult(state, enc, cb) {
    const hullLost = Math.max(0, state.ship.hull - cb.you.hull);
    state.ship.hull = Math.max(1, cb.you.hull);
    const res = { fight: cb.over, log: cb.log.slice(), lines: [] };
    const scrapPatches = Math.max(0, ((cb.used && cb.used.patch) || 0) - (cb.you.gear.armor >= 2 ? 1 : 0));   // 0.15.4: patches beyond the armour's own were scrap
    if (scrapPatches) { takeItem(state, 'mat.scrap', scrapPatches * SCRAP.patch, 'ship'); res.lines.push(`Emergency patches used ${scrapPatches * SCRAP.patch} scrap.`); }
    const c = state.companion;
    if (c) { stressAdd(state, 8 * armorMul(state, 'her')); energyAdd(state, -10); }
    if (cb.over === 'won' || cb.over === 'foeFled') {
      const loot = Math.round((40 + 35 * enc.depth) * foeMul(state, enc.depth) * (cb.over === 'won' ? 1 : 0.5));   // 0.17.1: a stronger foe pays more
      state.credits += loot;
      res.lines.push(cb.over === 'won' ? `You won. Salvage: +${loot} credits.` : `They ran. You pick up +${loot} credits of scrap.`);
      lootLines(res, rollLoot(state, 'pirates', enc.depth, cb.over === 'won' ? 1 : 0.5));
      if (c) { const d = gainCapped(state, 'trust', 2); if (d) res.lines.push(`trust +${d} (we fought our way out together)`); else if (capFull(state, 'trust')) res.lines.push(`We fought our way out together (trust: ${LIMIT}).`); }
    } else if (cb.over === 'fled') res.lines.push('You got away.');
    else if (cb.over === 'disengaged') res.lines.push('Both ships pull apart. Nobody wins, nobody loses cargo.');
    // a hard fight knocks the crates in the hold about: one stack per WEAR.fight.per hull lost
    const worn = wearHold(state, Math.floor(hullLost / WEAR.fight.per), WEAR.fight.dmg);
    if (worn.length) res.lines.push(`Damaged in the fight: ${worn.map(w => ITEM_DEFS[w.def].name).join(', ')}.`);
    if (cb.over === 'lost') {   // 0.12.3: only a lost fight is a boarding (since 0.6.2 a win with nothing worn was taken for one)
      let lostUnits = 0;
      for (const k of ORE_KEYS) lostUnits += takeItem(state, 'ore.' + k, Math.floor(countItem(state, 'ore.' + k, 'ship') / 2), 'ship');
      const lostCr = Math.floor(state.credits * 0.25);
      state.credits -= lostCr;
      state.ship.hull = Math.max(state.ship.hull, 10);
      res.lines.push(`Boarded: they took ${lostUnits} units of cargo and ${lostCr} credits.`);
      const bd = body(state), hit = Math.min(Math.max(0, Math.round(bd.hp) - 1), Math.round(ENC.boardHurt * armorMul(state, 'captain')));   // 0.15.3: Armour softens the blow
      if (hit > 0) { bd.hp -= hit; res.lines.push(`You were roughed up when they came aboard: −${hit} health.`); }
      if (c) {
        c.injury = { until: state.time + ENC.injury * armorMul(state, 'her') * (hasRoom(state, 'medbay') ? 0.5 : 1) };
        energyAdd(state, -40);
        stressAdd(state, 20);
        res.lines.push(`${companionName(state)} is hurt: her energy stays low for a while.`);
      }
    }
    if (cb.herUps && cb.herUps.length) {   // the highest level per skill
      const top = {};
      for (const l of cb.herUps) { const [k, v] = [l.replace(/ \d+$/, ''), +l.match(/\d+$/)[0]]; top[k] = Math.max(top[k] || 0, v); }
      for (const [k, v] of Object.entries(top)) res.lines.push(`${companionName(state)} got better in this fight: ${k} ${v}.`);
    }
    return res;
  }
  function endFight(state) {
    const enc = state.encounter, cb = enc.combat, f = fightResult(state, enc, cb);
    const res = { lines: enc.pre.lines.concat(f.lines), log: f.log, fight: f.fight, fact: enc.pre.fact, mode: cb.auto ? 'auto' : 'manual', bark: barkKey(cb), barks: cb.barks || null, loot: f.loot || [] };
    if (enc.lair) lairAfterFight(state, enc, res);   // 0.12.5
    if (enc.type === 'pirates' && !enc.lair) huntAfterFight(state, enc, res);   // 0.17.3
    return finishEncounter(state, enc, enc.pre.id, res);
  }
  // Your turn on the combat screen: a ship action (or ability) and her action.
  function combatAct(state, action, compAct) {
    const enc = state.encounter;
    if (!enc || enc.stage !== 'fight') return fail('No fight.');
    const cb = enc.combat;
    if (!cb.sk || !cb.sk.combat) { cb.sk = { combat: capSkill(state, 'combat'), piloting: capSkill(state, 'piloting') }; cb.eng = engHands(state); cb.her = herCrew(state); }   // a fight saved before 0.12.3
    if (ABILITIES[action]) { const st = abilityState(cb, action); if (!st.ok) return fail(st.reason); }
    else if (action === 'pincer') { const st = pincerState(cb); if (!st.ok) return fail(st.reason); }
    else if (!YOU_ACTIONS.includes(action)) return fail('Unknown action.');
    if (compAct && !COMP_ACTIONS.includes(compAct)) compAct = null;
    combatStep(cb, action, state.companion ? (compAct || autoChoice(cb)[1]) : null, () => roll(state), state.companion ? crewHelp(state) : 0, state.companion ? companionName(state) : null);
    drainPractice(state, cb);
    if (!cb.over) return { ok: true, events: [] };
    return endFight(state);
  }
  // Auto: the engine plays the rest of the fight with default choices (counted, to see if manual fights are fun).
  function combatAuto(state) {
    const enc = state.encounter;
    if (!enc || enc.stage !== 'fight') return fail('No fight.');
    const cb = enc.combat;
    cb.auto = true;
    if (!cb.sk || !cb.sk.combat) { cb.sk = { combat: capSkill(state, 'combat'), piloting: capSkill(state, 'piloting') }; cb.eng = engHands(state); cb.her = herCrew(state); }
    autoFight(cb, () => roll(state), state.companion ? crewHelp(state) : 0, state.companion ? companionName(state) : null);
    drainPractice(state, cb);
    return endFight(state);
  }
  function combatView(state) {
    const enc = state.encounter;
    if (!enc || enc.stage !== 'fight') return null;
    const cb = enc.combat, help = state.companion ? crewHelp(state) : 0, w = cb.you.weapon, pct = x => Math.round(x * 100) + '%';
    if (!cb.sk || !cb.sk.combat) { cb.sk = { combat: capSkill(state, 'combat'), piloting: capSkill(state, 'piloting') }; cb.eng = engHands(state); cb.her = herCrew(state); }
    const sq = cb.scanNext ? (cb.deepScan ? 3 : cb.scanQ || 2) : 0, scanX = sq ? [{ v: SHIPCHK.scanMod[sq], label: 'her scan' }] : [];
    const shot = acc => pct(capRollOdds(cb, 'combat', shotDc(cb, acc), scanX).ok), dmgOf = mul => Math.round(w.dmg * mul * SHIPCHK.scanMul[sq] * POWER.weapons[pw(cb).weapons] + (cb.sk.combat.extra || 0));
    const pil = p => '🎲 Piloting ' + pct(capRollOdds(cb, 'piloting', moveDc(p)).ok);
    const base = [
      { id: 'attack', label: 'Fire', sub: cb.heat ? 'gun cooling' : !pw(cb).weapons ? 'no power' : `🎲 ${shot(1)} · ${dmgOf(1)} dmg`, reason: cb.heat ? 'The gun is cooling.' : !pw(cb).weapons ? 'No power to weapons.' : null },
      { id: 'closer', label: 'Close in', sub: pil(moveChance(cb)), reason: cb.band >= 2 ? 'Already at close range.' : null },
      { id: 'farther', label: 'Back off', sub: pil(moveChance(cb)), reason: cb.band <= 0 ? 'Already at far range.' : null },
      { id: 'evade', label: 'Evade', sub: 'their hits ×0.5' },
      { id: 'shields', label: 'Shields', sub: '+6 shield' },
      { id: 'flee', label: 'Run', sub: pil(fleeChance(cb, help)) },
    ];
    const abil = abilitiesOf(cb.you).map(k => {
      const A = ABILITIES[k], st = abilityState(cb, k);
      let sub = A.desc;
      if (k === 'aimed') sub = `🎲 ${shot(0.75)} · ${dmgOf(1.5)} dmg`;
      if (k === 'overload') sub = `🎲 ${shot(1)} · ${dmgOf(2)} dmg · gun cools`;
      if (A.uses) sub += ` · ${Math.max(0, A.uses(cb.you.gear) - (cb.used[k] || 0))} left`;
      return { id: k, label: A.name, sub, reason: st.ok ? null : st.reason, ability: true };
    });
    const sugg = autoChoice(cb)[1], H = cb.her, obey = pct(obeyOdds(cb).ok);
    const herOdds = id => H ? pct(d20Odds(sumMods(herMods(cb, id)), SHIPCHK.herDc).ok) : '';
    const compOpts = state.companion ? [
      { id: 'scan', label: 'Scan', fx: `your next shot +2, ×${cb.analyze ? 2 : 1.5}` },
      { id: 'repair', label: 'Repair', fx: cb.band === 2 && cb.trust != null && cb.trust < 30 ? 'she may refuse at close range' : '+6 hull' },
      { id: 'jam', label: 'Jam', fx: 'their hit ×0.6' },
      { id: 'drones', label: 'Drones', fx: '4 dmg' },
    ].map(o => Object.assign(o, { suggested: o.id === sugg, sub: o.id === sugg ? `her idea · ${herOdds(o.id)}` : `order · 🎲 ${obey}`, works: herOdds(o.id) })) : [];
    const ps = pincerState(cb);
    const pincer = H ? { id: 'pincer', label: '✦ Together: Pincer', reason: ps.ok ? null : ps.reason,
      sub: ps.ok ? `🎲 ${pct(capRollOdds(cb, 'combat', shotDc(cb, 1), scanX.concat([{ v: SHIPCHK.pincer.mod, label: 'together' }, { v: Math.floor(H.lv.drones / 20), label: 'her drones' }])).ok)} · ${dmgOf(SHIPCHK.pincer.mul) + SHIPCHK.pincer.drones} dmg · your shot and her drones on one spot · once a fight` : H.trust < SHIPCHK.pincer.trust ? `trust ${SHIPCHK.pincer.trust}+ · your shot and her drones on one spot · once a fight` : `${ps.reason} · your shot and her drones on one spot` } : null;
    return {
      band: cb.band, bandName: BANDS[cb.band], turn: cb.turn, maxTurns: ENC.maxTurns,
      you: { hull: Math.round(cb.you.hull), hullMax: cb.you.hullMax, shields: Math.round(cb.you.shields), shieldMax: cb.you.shieldMax, weapon: w.name, best: BANDS[w.band] },
      foe: { name: cb.foe.name, desc: cb.foe.desc, hull: Math.round(cb.foe.hull), hullMax: cb.foe.hullMax, shields: Math.round(cb.foe.shields), shieldMax: cb.foe.shieldMax, weapon: cb.foe.weapon.name, best: BANDS[cb.foe.weapon.band] },
      intent: intentView(cb), intentKind: (cb.intent || {}).kind, power: Object.assign({}, pw(cb)), powerMax: POWER.max, powerCap: POWER.cap,
      powerFx: { weapons: `damage ×${POWER.weapons[pw(cb).weapons]}`, shields: `+${POWER.regen[pw(cb).shields]} shield a turn`, engines: `move/run ${POWER.move[pw(cb).engines] >= 0 ? '+' : ''}${Math.round(POWER.move[pw(cb).engines] * 100)}%` }, actions: base, abilities: abil, comp: compOpts, compChance: pct(0.4 + 0.5 * help), suggested: sugg,
      companion: state.companion ? companionName(state) : null, log: cb.log.slice(), last: (cb.lastLines || []).slice(), bark: barkKey(cb), barks: cb.barks || null,
      her: H ? { name: H.name, drones: H.lv.drones, tech: H.lv.tech, trust: Math.round(H.trust) } : null, pincer,
    };
  }

  // ---------- 0.12.2: the captain's body, the belt, combat on foot ----------
  // The captain has health of his own. It comes back slowly while time moves (twice as fast with a med bay);
  // a fight that ends low leaves a wound: less health and −2 to fighting rolls until it heals.
  const BODY = { hp: 30, regen: 40, wound: 1500, woundHp: 10, woundRoll: 2, woundAt: 0.3 };
  function body(state) {
    if (!state.body) state.body = { hp: BODY.hp, wound: null };
    return state.body;
  }
  const wounded = state => { const b = body(state); return !!(b.wound && state.time < b.wound.until); };
  const bodyMax = state => BODY.hp - (wounded(state) ? BODY.woundHp : 0);
  function bodyTick(state, dt) {
    const b = body(state);
    if (b.wound && state.time >= b.wound.until) b.wound = null;
    if (state.sortie) return;   // 0.12.4: no rest inside a wreck
    b.hp = Math.min(bodyMax(state), b.hp + dt / BODY.regen * (hasRoom(state, 'medbay') ? 2 : 1));
  }
  function bodyView(state) {
    const b = body(state);
    return { hp: Math.round(b.hp), max: bodyMax(state), wound: wounded(state) ? Math.ceil((b.wound.until - state.time) / 60) : 0 };
  }
  // The belt: consumables bought at any station, kept in the locker. A fight lets you use as many as the belt has
  // pockets (one without a belt).
  const KIT = {
    medkit:  { name: 'Medkit', price: 40, desc: 'Up to +12 health in a fight or a wreck; aboard, it halves the time a wound needs, yours or hers.', heal: 12, cut: 0.5 },
    grenade: { name: 'Frag grenade', price: 55, desc: 'Hits everyone in one row; in a wreck it blasts a jammed door or a fire. Engineering decides how well it lands.', dmg: 7 },
    stim:    { name: 'Combat stim', price: 35, desc: '+2 to every roll for three turns, in a fight or a wreck.', bonus: 2, turns: 3 },
  };
  for (const [k, it] of Object.entries(KIT)) ITEM_DEFS['kit.' + k] = { kind: 'consumable', name: it.name, desc: it.desc, tags: ['kit'], rarity: 0, mass: 0, value: it.price, store: 'captain', kit: k };
  // ---------- 0.17.4b: ship modules — found in the depths, fitted into slots by hull class ----------
  // A module is a unique thing with one effect, its size by tier and rarity (the same rolls as a found thing). A fitted
  // module leaves the locker for `state.ship.mods`; fitting and removing work anywhere but in a fight or an operation.
  const MOD = {
    slots: [1, 2, 3, 4, 5], spare: 6, chance: { pirates: 0.1, wreck: 0.08, distress: 0.04 }, price: 60, pctCap: 30,
    kinds: {
      shield:   { name: 'Shield booster',     base: 3,  desc: 'Stronger shields in a ship fight.' },
      plating:  { name: 'Armour plating',     base: 10, desc: 'More hull.' },
      gun:      { name: 'Weapon coupler',     base: 2,  desc: 'More damage from the ship gun.' },
      thruster: { name: 'Efficient thruster', base: 4,  desc: 'Less fuel for every flight.', pct: true },
      drill:    { name: 'Drill governor',     base: 4,  desc: 'Faster drilling.', pct: true },
      scanner:  { name: 'Sensor array',       base: 30, desc: 'The fog lifts further around the ship.' },
    },
  };
  for (const [k, m] of Object.entries(MOD.kinds)) ITEM_DEFS['mod.' + k] = { kind: 'module', name: m.name, desc: m.desc, tags: ['module'], rarity: 0, mass: 0, value: MOD.price, store: 'captain' };
  const modValue = (k, tier, rarity) => Math.round(MOD.kinds[k].base * (1 + 0.5 * (tier - 1)) * (1 + 0.25 * rarity));
  const MOD_WORD = { shield: 'Shields +{v}', plating: 'Hull +{v}', gun: 'Weapon damage +{v}', thruster: 'Fuel use −{v}%', drill: 'Drill time −{v}%', scanner: 'Sensor range +{v}' };
  const modText = m => m ? MOD_WORD[m.k].replace('{v}', m.v) : '';
  const spareMods = state => items(state).filter(x => x.owner === 'captain' && x.mod).length;
  const fittedMods = state => (state.ship && state.ship.mods) || [];
  const modSlots = state => MOD.slots[shipCls(state) - 1];
  function modBonus(state, k) {
    const v = fittedMods(state).reduce((t, x) => t + (x.mod && x.mod.k === k ? x.mod.v : 0), 0);
    return MOD.kinds[k].pct ? Math.min(MOD.pctCap, v) : v;
  }
  // a module among the finds (own stream, from depth 1): { def, qty, name } or with left when the locker is full
  function foundModule(state, source, depth) {
    const r = mulberry32(hash32(state.seed, 'mod', state.rng || 0, depth, Math.floor((state.time || 0) * 10))); r();
    if (depth < 1 || r() >= (MOD.chance[source] || 0) * Math.min(RARE.chanceMax, 1 + RARE.chanceDepth * depth)) return null;
    const keys = Object.keys(MOD.kinds), k = keys[Math.floor(r() * keys.length)], tier = tierOf(depth), rarity = rollRarity(r, depth), K = MOD.kinds[k];
    const def = 'mod.' + k;
    const mod = { k, v: modValue(k, tier, rarity) };
    const extra = { unique: true, origin: 'found', owner: 'captain', q: 2, rarity, tier, mod, value: Math.round(MOD.price * (1 + 0.5 * (tier - 1)) * (1 + 0.5 * rarity)), name: K.name, named: true };
    if (spareMods(state) >= MOD.spare) { toPile(state, def, 1, extra); return { def, qty: 1, name: K.name, left: true }; }
    const it = addItem(state, def, 1, extra);
    if (rarity >= RARE.react && it) prog(state).news.push({ type: 'rareThing', id: it.id, name: K.name, rarity: RARITY[rarity], tier: TIER.names[tier - 1], stats: [modText(mod)], fact: `We found a ${RARITY[rarity]} ${K.name} for the ship.` });
    return { def, qty: 1, name: K.name, rarity };
  }
  function modulesView(state) {
    const fitted = fittedMods(state).map(x => ({ id: x.id, name: itemName(x), k: x.mod.k, v: x.mod.v, tier: TIER.names[(x.tier || 1) - 1], rarityName: RARITY[itemRarity(x)], line: modText(x.mod) }));
    const slots = modSlots(state), full = fitted.length >= slots;
    const spare = items(state).filter(x => x.owner === 'captain' && x.mod).map(x => {
      const same = fitted.filter(f => f.k === x.mod.k), weak = same.length ? Math.min(...same.map(f => f.v)) : null;
      return { id: x.id, name: itemName(x), k: x.mod.k, v: x.mod.v, tier: TIER.names[(x.tier || 1) - 1], rarityName: RARITY[itemRarity(x)], line: modText(x.mod),
        cmp: weak == null ? 'new' : x.mod.v > weak ? 'better' : x.mod.v < weak ? 'worse' : 'same', scrap: scrapOf(x) };
    }).sort((a, b) => b.v - a.v);
    return { slots, used: fitted.length, full, fitted, spare, cls: hullClass(state).name, rack: MOD.spare };
  }
  function fitModule(state, itemId) {
    const it = items(state).find(x => x.id === itemId && x.owner === 'captain' && x.mod);
    if (!it) return fail('No such module.');
    if (state.act || state.encounter) return fail('Busy: finish the current operation first.');
    if (fittedMods(state).length >= modSlots(state)) return fail(`All ${modSlots(state)} module slots are taken: remove one first (a bigger hull has more).`);
    state.items = items(state).filter(x => x !== it);
    (state.ship.mods = fittedMods(state).slice()).push(it);
    if (it.mod.k === 'plating') state.ship.hull = Math.min(hullMax(state), state.ship.hull + it.mod.v);   // the new plates come whole
    return { ok: true, events: [{ type: 'modFitted', name: itemName(it), line: modText(it.mod) }] };
  }
  function removeModule(state, itemId) {
    const it = fittedMods(state).find(x => x.id === itemId);
    if (!it) return fail('No such module fitted.');
    if (state.act || state.encounter) return fail('Busy: finish the current operation first.');
    if (spareMods(state) >= MOD.spare) return fail(`The module rack is full (${MOD.spare}): fit, sell or break one down first.`);
    state.ship.mods = fittedMods(state).filter(x => x !== it);
    items(state).push(it);
    state.ship.hull = Math.min(hullMax(state), state.ship.hull);
    return { ok: true, events: [{ type: 'modRemoved', name: itemName(it) }] };
  }
  const kitPrice = (state, k) => Math.round(KIT[k].price * (hasRoom(state, 'armory') ? 0.8 : 1));   // 0.17.0a: the armoury
  function buyKit(state, k) {
    const it = KIT[k];
    if (!it) return fail('Unknown item.');
    if (!docked(state)) return fail('Dock at a station to shop.');
    const price = kitPrice(state, k);
    if (state.credits < price) return fail(`Not enough credits (${price} needed).`);
    if (lockerUsed(state) >= STORE.captainMax) return fail(`Your locker is full (${STORE.captainMax} things).`);
    state.credits -= price;
    addItem(state, 'kit.' + k, 1, { origin: 'bought', owner: 'captain' });
    return { ok: true, events: [{ type: 'bought', item: 'kit.' + k }] };
  }
  // 0.15.3: a medkit aboard — no roll, nothing at stake: it heals and halves what is left of a wound (yours or hers)
  function useMedkit(state, who) {
    if (state.encounter || state.sortie) return fail('Use it from the fight screen.');
    if (!countItem(state, 'kit.medkit', 'captain')) return fail('No medkit in your locker.');
    if (who === 'her') {
      if (!state.companion || !injured(state)) return fail('She is not hurt.');
      const c = state.companion; takeItem(state, 'kit.medkit', 1, 'captain');
      c.injury.until = state.time + (c.injury.until - state.time) * KIT.medkit.cut; c.injury.tended = true;
      return { ok: true, events: [{ type: 'medkit', who: 'her', left: Math.ceil((c.injury.until - state.time) / 60) }] };
    }
    const b = body(state);
    if (!wounded(state) && b.hp >= bodyMax(state)) return fail('You are not hurt.');
    takeItem(state, 'kit.medkit', 1, 'captain');
    if (wounded(state)) b.wound.until = state.time + (b.wound.until - state.time) * KIT.medkit.cut;
    const was = b.hp; b.hp = Math.min(bodyMax(state), b.hp + KIT.medkit.heal);
    return { ok: true, events: [{ type: 'medkit', who: 'captain', heal: Math.round(b.hp - was), left: wounded(state) ? Math.ceil((b.wound.until - state.time) / 60) : 0 }] };
  }
  const pocketsOf = state => Math.max(1, gearStats(state, 'captain').pockets || 0) + (hasRoom(state, 'armory') ? 1 : 0);   // 0.17.0a: the armoury

  // The fight on foot: your side (you, and her if she is aboard and not hurt) against 1-4 of them, in two rows each.
  // Melee reaches only the front row; shots reach either, the back row is harder to hit. Every attack is a d20 check;
  // their intents are shown a turn ahead; strong moves have cooldowns; when their nerve breaks they give up or run.
  const FOOT = {
    maxTurns: 12, dc: 12, back: 2, cover: 3, crates: 2, wild: 3,
    unarmed: 2, melee: 6, gun: 4, butt: 3,
    cd: { aimed: 3, scan: 2, rally: 3, demand: 3 }, demand: { dc: 12, leader: 2, hit: 20 }, aimedMul: 1.6, aimedMod: 2, scanDc: 12, kitDc: { medkit: 8, grenade: 12 },
    morale: { allyDown: 30, leaderDown: 50, hurt: 20, rally: 25 },
    her: { hp: 26, mod: 2, dmg: 4 },
    heavy: 1.8,
  };
  const FOES = {
    thug:   { name: 'Pirate thug',    hp: 13, def: 1, atk: 3, dmg: 5, row: 0, melee: true,  morale: 60 },
    gunman: { name: 'Pirate gunman',  hp: 10, def: 2, atk: 3, dmg: 5, row: 1, melee: false, morale: 50 },
    brute:  { name: 'Pirate brute',   hp: 20, def: 0, atk: 2, dmg: 7, row: 0, melee: true,  morale: 70, heavy: true },
    boss:   { name: 'Pirate captain', hp: 18, def: 2, atk: 4, dmg: 6, row: 1, melee: false, morale: 90, leader: true },
  };
  // the crew of a disabled pirate ship: more and harder the deeper you are
  const CREWS = [['thug'], ['thug', 'gunman'], ['brute', 'gunman'], ['boss', 'brute', 'gunman'], ['boss', 'brute', 'thug']];
  const ROOM_FX = {
    crates:  { name: 'Cargo crates', desc: 'cover: +2 more when you take cover', fx: 'better cover' },
    console: { name: 'Door console', skill: 'engineering', dc: 13, desc: 'seal a blast door on their back row: they lose a turn', fx: 'their back row loses a turn' },
    pipe:    { name: 'Steam pipe', skill: 'engineering', dc: 12, desc: 'vent steam on their front row: 5 damage each', fx: '5 dmg to their front row' },
    lights:  { name: 'Light panel', skill: 'engineering', dc: 11, desc: 'kill the lights: their hits −3 for two turns', fx: 'their hits −3, two turns' },
  };
  function newFoe(kind, depth, i) {
    const F = FOES[kind], d = Math.max(0, depth);
    const hp = F.hp + 2 * d;
    return { id: 'f' + i, side: 'foe', kind, name: F.name, row: F.row, hp, max: hp, def: F.def, atk: F.atk + Math.floor(d / 3), dmg: F.dmg + Math.floor(d / 2),
      melee: F.melee, heavy: !!F.heavy, leader: !!F.leader, morale: F.morale, state: 'up', hurt: false, cd: {} };
  }
  // what the captain fights with: the weapon slot decides (a gun shoots, a blade or club strikes; a gun butt is a poor club)
  function captainArms(state) {
    const W = wardrobe(state).captain || {}, it = W.weapon ? items(state).find(x => x.id === W.weapon) : null;
    const cat = it ? (ITEM_DEFS[it.def] || {}).craft : null, st = gearStats(state, 'captain');
    return { gun: cat === 'gun', melee: cat === 'melee', name: it ? itemName(it) : null, power: st.power || 0,
      armor: st.armor || 0, dodge: st.dodge || 0 };
  }
  function newFoot(state, o) {
    const r = mulberry32(hash32(state.seed, 'foot', o.key));
    const crew = (o.crew || CREWS[Math.min(CREWS.length - 1, Math.max(0, o.depth))]).map((k, i) => newFoe(k, o.depth, i));
    const fx = Object.keys(ROOM_FX), room = [];
    while (room.length < 2) { const k = fx[Math.floor(r() * fx.length)]; if (!room.some(x => x.k === k)) room.push({ k, used: false, hidden: room.length > 0 }); }
    const b = body(state), arms = captainArms(state), us = [{ id: 'cap', side: 'us', who: 'captain', name: 'You', row: 0, hp: Math.max(1, Math.round(b.hp)), max: bodyMax(state),
      armor: arms.armor, dodge: arms.dodge + footwork(state), state: 'up', cd: {}, cover: 0 }];   // 0.15.1: Piloting — footwork
    const c = state.companion;
    if (c && !injured(state) && o.her !== 0) {
      const hs = gearStats(state, 'her');
      us.push({ id: 'her', side: 'us', who: 'her', name: companionName(state), row: 1, hp: o.her || FOOT.her.hp, max: FOOT.her.hp, armor: hs.armor || 0, dodge: hs.dodge || 0,
        power: hs.power || 0, state: 'up', cd: {}, cover: 0 });
    }
    const f = { where: o.where, depth: o.depth, turn: 1, us, foes: crew, room, pockets: pocketsOf(state), used: 0, stim: 0, dark: 0, weak: {}, log: [], over: null, start: Math.round(b.hp) };
    f.log.push(o.intro || (crew.length === 1 ? 'You go in. One of them waits inside.' : `You go in. ${crew.length} of them wait inside.`));
    for (const e of f.foes) pickIntent(state, f, e);
    return f;
  }
  const alive = u => u.state === 'up';
  // the front row is whoever stands in front; with nobody there, the back row is the front
  function frontOf(list) { const up = list.filter(alive); const fr = up.filter(u => u.row === 0); return fr.length ? fr : up; }
  const reachable = (list, melee) => melee ? frontOf(list) : list.filter(alive);
  function defenceOf(f, u) {
    let d = FOOT.dc + (u.dodge || 0) + (u.def || 0) + (u.shield || 0);
    if (u.cover) d += FOOT.cover + (f.room.some(x => x.k === 'crates' && !x.hidden) && u.side === 'us' ? FOOT.crates : 0);
    return d;
  }
  // their hit: d20 + attack vs your defence; graded like any roll (a graze does half)
  function foeHitChance(f, e, t) {
    const dc = defenceOf(f, t), mod = e.atk - (f.dark ? FOOT.wild : 0);
    let ok = 0; for (let d = 1; d <= 20; d++) { const g = grade(d, d + mod, dc, 20); if (g === 'crit' || g === 'success' || g === 'partial') ok++; }
    return ok / 20;
  }
  function pickIntent(state, f, e) {
    if (!alive(e)) { e.intent = null; return; }
    if (e.morale <= 0) {
      const lead = f.foes.find(x => x.leader);
      e.intent = { kind: e.hp < e.max / 2 || (lead && !alive(lead)) || !lead ? 'surrender' : 'flee' };
      return;
    }
    if (e.intent && e.intent.kind === 'charge') { e.intent = { kind: 'smash', target: e.intent.target }; return; }
    const us = f.us.filter(alive);
    if (e.leader && !e.cd.rally && f.foes.some(x => x.state !== 'up' && x !== e) && f.foes.some(x => alive(x) && x.morale < 60)) { e.intent = { kind: 'rally' }; return; }
    const pool = reachable(f.us, e.melee);
    if (e.melee && e.row === 1 && !f.foes.some(x => alive(x) && x.row === 0 && x !== e)) e.row = 0;
    if (e.melee && e.row === 1) { e.intent = { kind: 'advance' }; return; }
    if (!pool.length) { e.intent = null; return; }
    const r = roll(state), t = pool.length === 1 ? pool[0] : (r < 0.6 ? (pool.find(u => u.who === 'captain') || pool[0]) : (pool.find(u => u.who !== 'captain') || pool[0]));
    if (e.heavy && r > 0.65) { e.intent = { kind: 'charge', target: t.id }; return; }
    e.intent = { kind: e.melee ? 'strike' : 'shoot', target: t.id };
  }
  function unit(f, id) { return f.us.find(u => u.id === id) || f.foes.find(u => u.id === id); }
  function intentText(f, e) {
    const I = e.intent; if (!I) return null;
    const t = I.target ? unit(f, I.target) : null, who = t ? (t.who === 'captain' ? 'you' : t.name) : '';
    const dmg = Math.max(1, Math.round(e.dmg * (I.kind === 'smash' ? FOOT.heavy : 1)));
    switch (I.kind) {
      case 'strike': case 'shoot': case 'smash': return { kind: I.kind, target: I.target, chance: Math.round(foeHitChance(f, e, t) * 100), dmg,
        text: `${I.kind === 'shoot' ? 'shoots' : I.kind === 'smash' ? 'smashes' : 'strikes'} ${who}` };
      case 'charge': return { kind: 'charge', target: I.target, text: `heavy blow at ${who} next turn (×${FOOT.heavy})` };
      case 'advance': return { kind: 'advance', text: 'moves to the front' };
      case 'rally': return { kind: 'rally', text: 'rallies the crew (+morale)' };
      case 'surrender': return { kind: 'surrender', text: 'is about to give up' };
      case 'flee': return { kind: 'flee', text: 'is about to run' };
    }
    return null;
  }
  function hurt(f, t, dmg, L) {
    const got = Math.max(1, Math.round(dmg - (t.armor || 0) / 2));
    t.hp = Math.max(0, t.hp - got);
    if (t.hp <= 0) {
      t.state = 'down';
      L.push(`${t.who === 'captain' ? 'You go down' : t.name + ' goes down'}.`);
      if (t.side === 'foe') for (const x of f.foes) if (alive(x)) x.morale -= t.leader ? FOOT.morale.leaderDown : FOOT.morale.allyDown;
    } else if (t.side === 'foe' && !t.hurt && t.hp < t.max / 2) { t.hurt = true; t.morale -= FOOT.morale.hurt; }
    return got;
  }
  const GRADE_MUL = { crit: 1.5, success: 1, partial: 0.5, fail: 0, fumble: 0 };
  const demandDc = f => FOOT.demand.dc + (f.foes.some(e => alive(e) && e.leader) ? FOOT.demand.leader : 0);
  // the captain's roll mods in a fight: a wound, a stim, a scanned weak spot
  function footMods(state, f, t) {
    return [{ v: wounded(state) ? -BODY.woundRoll : 0, label: 'wound' }, { v: f.stim ? KIT.stim.bonus : 0, label: 'stim' }, { v: t && f.weak[t.id] ? f.weak[t.id] : 0, label: 'weak spot' }];
  }
  // What the captain can do now, with the odds (for the screen and the checks alike).
  function footActions(state) {
    const f = state.encounter && state.encounter.foot; if (!f || f.over) return [];
    const me = f.us[0], arms = captainArms(state), out = [], pct = x => Math.round(x * 100) + '%';
    const add = (id, label, sub, reason, extra) => out.push(Object.assign({ id, label, sub, reason: reason || null }, extra || {}));
    const front = frontOf(f.foes), all = f.foes.filter(alive);
    const tgt = (melee, mods) => (melee ? front : all).map(t => {
      const dc = defenceOf(f, t) + (!melee && t.row === 1 && front.length && !front.includes(t) ? FOOT.back : 0);
      return { id: t.id, name: t.name, dc, chance: checkChance(state, 'combat', dc, footMods(state, f, t).concat(mods)).ok };
    });
    const inFront = frontOf(f.us).includes(me);
    if (arms.gun) {
      const dmg = FOOT.gun + arms.power + (hasPerk(state, 'combat', 'killer') ? 2 : 0);
      add('shoot', 'Shoot', `${dmg} dmg`, null, { targets: tgt(false, []), dmg, skill: 'combat', gun: true });
      add('aimed', 'Aimed shot', `${Math.round(dmg * FOOT.aimedMul)} dmg, +${FOOT.aimedMod}`, f.us[0].cd.aimed ? `Ready in ${f.us[0].cd.aimed} turn${f.us[0].cd.aimed === 1 ? '' : 's'}.` : null,
        { targets: tgt(false, [{ v: FOOT.aimedMod, label: 'aim' }]), dmg: Math.round(dmg * FOOT.aimedMul), skill: 'combat', gun: true, cd: FOOT.cd.aimed });
    }
    const sdmg = (arms.melee ? FOOT.melee + arms.power : arms.gun ? FOOT.butt : FOOT.unarmed + Math.floor(arms.power / 2)) + (hasPerk(state, 'combat', 'killer') ? 2 : 0);
    add('strike', arms.melee ? 'Strike' : arms.gun ? 'Gun butt' : 'Punch', `${sdmg} dmg`, inFront ? null : 'Only from the front row.', { targets: tgt(true, []), dmg: sdmg, skill: 'combat' });
    add('cover', 'Take cover', `their hits −${FOOT.cover + (f.room.some(x => x.k === 'crates' && !x.hidden) ? FOOT.crates : 0)}`);
    add('move', me.row === 0 ? 'Step back' : 'Step forward', me.row === 0 ? 'to the back row' : 'to the front row');
    const dm = checkChance(state, 'speechcraft', demandDc(f), footMods(state, f, null));
    add('demand', 'Demand surrender', `${pct(dm.ok)} · their nerve −${FOOT.demand.hit}`, me.cd.demand ? `Ready in ${me.cd.demand} turn${me.cd.demand === 1 ? '' : 's'}.` : null, { cd: FOOT.cd.demand });
    const sc = checkChance(state, 'survey', FOOT.scanDc, footMods(state, f, null));
    add('scan', 'Read the room', `${pct(sc.ok)} · weak spots`, me.cd.scan ? `Ready in ${me.cd.scan} turn${me.cd.scan === 1 ? '' : 's'}.` : null, { cd: FOOT.cd.scan });
    for (const k of Object.keys(KIT)) {
      const n = countItem(state, 'kit.' + k, 'captain'); if (!n) continue;
      const reason = f.used >= f.pockets ? `Your belt is empty (${f.pockets} pocket${f.pockets === 1 ? '' : 's'}).` : null;
      const sub = k === 'medkit' ? `+${KIT.medkit.heal} health · ${pct(checkChance(state, 'engineering', FOOT.kitDc.medkit, footMods(state, f, null)).ok)}`
        : k === 'grenade' ? `${KIT.grenade.dmg} dmg to a row · ${pct(checkChance(state, 'engineering', FOOT.kitDc.grenade, footMods(state, f, null)).ok)}` : `+${KIT.stim.bonus} to rolls, ${KIT.stim.turns} turns`;
      add(k, KIT[k].name, `${sub} · ×${n}`, reason || (k === 'stim' && f.stim ? 'Already on a stim.' : null), { kit: true });
    }
    for (const x of f.room) if (!x.hidden && !x.used && ROOM_FX[x.k].skill) {
      const R = ROOM_FX[x.k];
      add('room:' + x.k, R.name, `${R.fx} · ${pct(checkChance(state, R.skill, R.dc, footMods(state, f, null)).ok)}`, null, { room: true });
    }
    if (f.where === 'board') add('retreat', 'Back to the ship', 'they get one last attack');
    if (f.where === 'sortie') add('retreat', 'Run for the airlock', 'they get one last attack; the sortie ends');
    return out;
  }
  // One turn: your action, her action, theirs; then new intents.
  function footAct(state, action, targetId, herAct) {
    const enc = state.encounter, f = enc && enc.foot;
    if (!f || f.over) return fail('No fight.');
    const act = footActions(state).find(a => a.id === action);
    if (!act) return fail('Not possible now.');
    if (act.reason) return fail(act.reason);
    const L = [], me = f.us[0], checks = [];
    me.cover = 0;
    if (act.targets) {
      const t = act.targets.find(x => x.id === targetId) || act.targets[0];
      if (!t) return fail('Nobody to hit.');
      const foe = unit(f, t.id);
      const mods = footMods(state, f, foe).concat(action === 'aimed' ? [{ v: FOOT.aimedMod, label: 'aim' }] : []);
      const ck = check(state, act.skill, t.dc, mods, { what: action });
      checks.push(ck.line);
      const mul = GRADE_MUL[ck.outcome];
      if (mul) { const got = hurt(f, foe, act.dmg * mul, L); L.push(`${ck.outcome === 'crit' ? 'A clean hit' : ck.outcome === 'partial' ? 'A graze' : 'You hit'}: ${foe.name} −${got}.`); }
      else L.push(ck.outcome === 'fumble' ? (act.gun ? 'Your gun jams for a moment.' : 'You stumble and open yourself up.') : `You miss ${foe.name}.`);
      if (ck.outcome === 'fumble' && act.gun) me.cd.aimed = Math.max(me.cd.aimed || 0, 1);
      if (ck.outcome === 'fumble' && !act.gun) me.dodge = (me.dodge || 0) - 2, me.exposed = true;
      if (action === 'aimed') me.cd.aimed = FOOT.cd.aimed + 1;
    } else if (action === 'cover') { me.cover = 1; L.push('You get behind cover.'); }
    else if (action === 'move') { me.row = me.row === 0 ? 1 : 0; L.push(me.row === 0 ? 'You step to the front.' : 'You step back.'); }
    else if (action === 'demand') {   // 0.15.1: Speechcraft — words as a weapon; a leader standing makes it harder
      const ck = check(state, 'speechcraft', demandDc(f), footMods(state, f, null), { what: 'demand' }); checks.push(ck.line);
      me.cd.demand = FOOT.cd.demand + 1;
      const hit = Math.round(FOOT.demand.hit * (GRADE_MUL[ck.outcome] || 0)), them = f.foes.filter(alive);
      if (hit) { for (const e of them) e.morale -= hit; L.push(`You tell them it is over. Their nerve wavers (−${hit}).`); }
      else if (ck.outcome === 'fumble') { for (const e of them) e.morale += 10; L.push('They laugh at you, and it steadies them.'); }
      else L.push('They do not listen.');
    } else if (action === 'scan') {
      const ck = check(state, 'survey', FOOT.scanDc, footMods(state, f, null), { what: 'scan' }); checks.push(ck.line);
      me.cd.scan = FOOT.cd.scan + 1;
      if (ck.outcome !== 'fail' && ck.outcome !== 'fumble') {
        const hid = f.room.filter(x => x.hidden); hid.forEach(x => { x.hidden = false; });
        if (hid.length) L.push(`You spot: ${hid.map(x => ROOM_FX[x.k].name).join(', ')}.`);
        if (ck.outcome !== 'partial') { const v = ck.outcome === 'crit' ? 3 : 2; for (const e of f.foes.filter(alive)) f.weak[e.id] = Math.max(f.weak[e.id] || 0, v); L.push(`You see where they are open: +${v} against them.`); }
        else if (!hid.length) L.push('You take in the room, nothing new.');
      } else L.push('You cannot make sense of the room in the noise.');
    } else if (act.kit) {
      takeItem(state, 'kit.' + action, 1, 'captain'); f.used++;
      if (action === 'stim') { f.stim = KIT.stim.turns + 1; L.push('You jab the stim: everything sharpens.'); }
      else if (action === 'medkit') {
        const ck = check(state, 'engineering', FOOT.kitDc.medkit, footMods(state, f, null), { what: 'medkit' }); checks.push(ck.line);
        const who = me.hp <= me.max / 2 || !f.us[1] || !alive(f.us[1]) || f.us[1].hp / f.us[1].max >= me.hp / me.max ? me : f.us[1];
        const heal = Math.round(KIT.medkit.heal * (GRADE_MUL[ck.outcome] || 0.25)), was = who.hp;
        who.hp = Math.min(who.max, who.hp + heal);
        L.push(`Medkit on ${who === me ? 'yourself' : who.name}: +${who.hp - was} health.`);
      } else {
        const ck = check(state, 'engineering', FOOT.kitDc.grenade, footMods(state, f, null), { what: 'grenade' }); checks.push(ck.line);
        const backN = f.foes.filter(e => alive(e) && e.row === 1).length, frontN = f.foes.filter(e => alive(e) && e.row === 0).length;
        const row = targetId === 'back' || (targetId !== 'front' && backN > frontN) ? 1 : 0, mul = GRADE_MUL[ck.outcome];
        if (mul) { const hit = f.foes.filter(e => alive(e) && e.row === row); for (const e of hit) { const got = hurt(f, e, KIT.grenade.dmg * mul, L); L.push(`The grenade catches ${e.name}: −${got}.`); } }
        else L.push(ck.outcome === 'fumble' ? 'The grenade bounces back and goes off short: you duck.' : 'The grenade lands wide.');
        if (ck.outcome === 'fumble') hurt(f, me, 3, L);
      }
    } else if (act.room) {
      const k = action.slice(5), x = f.room.find(r => r.k === k), R = ROOM_FX[k];
      const ck = check(state, R.skill, R.dc, footMods(state, f, null), { what: k }); checks.push(ck.line);
      x.used = true;
      const mul = GRADE_MUL[ck.outcome];
      if (!mul) L.push(`${R.name}: nothing happens.`);
      else if (k === 'pipe') for (const e of frontOf(f.foes)) { const got = hurt(f, e, 5 * mul, L); L.push(`Steam hits ${e.name}: −${got}.`); }
      else if (k === 'console') { const back = f.foes.filter(e => alive(e) && e.row === 1); back.forEach(e => { e.stun = 1; }); L.push(back.length ? 'The blast door slams between you and their back row.' : 'The door slams on an empty corridor.'); }
      else if (k === 'lights') { f.dark = mul >= 1 ? 2 : 1; L.push('The lights die. They shoot at shadows.'); }
    } else if (action === 'retreat') {
      for (const e of f.foes.filter(x => alive(x) && x.intent && ['strike', 'shoot', 'smash'].includes(x.intent.kind))) foeAttack(state, f, e, L);
      if (!f.over) f.over = 'retreated', L.push('You fall back to your ship and seal the hatch.');
      return footEnd(state, L, checks);
    }
    if (!alive(me)) f.over = 'down';
    if (!f.over && !foesLeft(f)) f.over = 'won';
    if (!f.over) herTurn(state, f, L, herAct, checks);
    if (!f.over && !foesLeft(f)) f.over = 'won';
    if (!f.over) theirTurn(state, f, L);
    if (!f.over && !foesLeft(f)) f.over = 'won';
    if (!f.over && ++f.turn > FOOT.maxTurns) { f.over = 'retreated'; L.push('More of them are coming. You fall back to your ship.'); }
    if (f.over) return footEnd(state, L, checks);
    for (const u of f.us) for (const k in u.cd) if (u.cd[k] > 0) u.cd[k]--;
    if (me.exposed) { me.dodge += 2; me.exposed = false; }
    me.shield = 0;
    if (f.stim) f.stim--;
    if (f.dark) f.dark--;
    for (const e of f.foes) { for (const k in e.cd) if (e.cd[k] > 0) e.cd[k]--; pickIntent(state, f, e); }
    f.log.push(...checks, ...L);
    return { ok: true, events: [], lines: L, checks };
  }
  const foesLeft = f => f.foes.some(alive);
  // 0.12.4: her orders on foot. Her own idea needs no asking; anything else is an order — a request roll first
  // (trust and stress), as in the ship fight. A grudging yes is −2 to her roll; a no means she does her own idea.
  const FOOT_HER = { shieldDc: 10, shield: [1, 3], patchDc: 10, patch: 6, markDc: 11, mark: 2 };
  function herTarget(f) {
    const all = f.foes.filter(alive);
    return all.find(e => e.intent && e.intent.target === 'cap' && e.intent.kind === 'smash') || all.find(e => e.intent && e.intent.target === 'cap') || all.slice().sort((a, b) => a.hp - b.hp)[0];
  }
  function footHerIdea(state, f) {
    const h = f.us[1], me = f.us[0]; if (!h || !alive(h) || !state.companion) return null;
    if (me.hp < me.max * 0.4 && alive(me)) return 'patch';
    if (f.foes.some(e => alive(e) && e.intent && e.intent.target === 'cap' && (e.intent.kind === 'charge' || e.intent.kind === 'smash')) && !me.shield) return 'shield';
    return 'fire';
  }
  function footHerOpts(state) {
    const f = state.encounter && state.encounter.foot; if (!f || f.over) return [];
    const h = f.us[1], me = f.us[0]; if (!h || !alive(h) || !state.companion) return [];
    const idea = footHerIdea(state, f), obey = d20Odds(sumMods(herCrew(state).req), SHIPCHK.req).ok, pct = x => Math.round(x * 100) + '%';
    const t = herTarget(f), dmg = FOOT.her.dmg + (h.power || 0);
    const opt = (id, label, fx, reason) => ({ id, label, fx, reason: reason || null, idea: id === idea, sub: id === idea ? 'her idea' : `order · 🎲 ${pct(obey)}` });
    return [
      opt('fire', 'Drones: attack', t ? `${dmg} dmg → ${t.name}` : '', t ? null : 'Nobody to hit.'),
      opt('shield', 'Cover you', `your defence +${FOOT_HER.shield[1]} · ${pct(herOdds(state, 'drones', FOOT_HER.shieldDc))}`, me.shield ? 'Already covering you.' : null),
      opt('patch', 'Patch you up', `+${FOOT_HER.patch} health · ${pct(herOdds(state, 'tech', FOOT_HER.patchDc))}`, me.hp >= me.max ? 'You are not hurt.' : null),
      opt('mark', 'Mark a target', `+${FOOT_HER.mark} for you · ${pct(herOdds(state, 'drones', FOOT_HER.markDc))}`, t && !(f.weak[t.id] >= FOOT_HER.mark) ? null : 'Nothing to mark.'),
    ];
  }
  function herTurn(state, f, L, herAct, checks) {
    const h = f.us[1]; if (!h || !alive(h)) return;
    if (!f.foes.some(alive)) return;
    checks = checks || [];
    const idea = footHerIdea(state, f), opts = footHerOpts(state), name = h.name;
    let pick = opts.find(o => o.id === herAct && !o.reason) ? herAct : idea, grumble = false;
    if (state.companion && pick !== idea) {
      const r = shipRoll({}, () => roll(state), `Order to ${name}`, { who: 'none' }, SHIPCHK.req, herCrew(state).req, 20);
      checks.push(r.line);
      if (r.outcome === 'partial') { grumble = true; L.push(`${name} does it, but grudgingly.`); }
      else if (!okGrade(r.outcome)) { L.push(`${name} does her own thing.`); pick = idea; }
    }
    const g = grumble ? [{ v: -SHIPCHK.grumble, label: 'grudging' }] : [], me = f.us[0], t = herTarget(f);
    if (pick === 'shield') {
      const ck = herCheck(state, 'drones', FOOT_HER.shieldDc, g); checks.push(ck.line);
      const v = okGrade(ck.outcome) ? FOOT_HER.shield[1] : ck.outcome === 'partial' ? FOOT_HER.shield[0] : 0;
      if (v) { me.shield = v; L.push(`${name}'s drones hang in front of you: your defence +${v} this turn.`); }
      else L.push(`${name}'s drones cannot hold the line in front of you.`);
      return;
    }
    if (pick === 'patch') {
      const ck = herCheck(state, 'tech', FOOT_HER.patchDc, g); checks.push(ck.line);
      const was = me.hp; me.hp = Math.min(me.max, me.hp + Math.round(FOOT_HER.patch * (GRADE_MUL[ck.outcome] || 0)));
      L.push(me.hp > was ? `${name} patches you up: +${me.hp - was} health.` : `${name} fumbles with the dressing under fire.`);
      return;
    }
    if (!t) return;
    if (pick === 'mark') {
      const ck = herCheck(state, 'drones', FOOT_HER.markDc, g); checks.push(ck.line);
      const v = ck.outcome === 'crit' ? FOOT_HER.mark + 1 : GRADE_MUL[ck.outcome] ? FOOT_HER.mark : 0;
      if (v) { f.weak[t.id] = Math.max(f.weak[t.id] || 0, v); L.push(`${name}'s drone paints ${t.name}: +${v} against them.`); }
      else L.push(`${name}'s drone loses ${t.name} in the smoke.`);
      return;
    }
    // fire: she shoots whoever threatens the captain most (the old rule, unchanged)
    const dc = defenceOf(f, t) + (t.row === 1 && frontOf(f.foes).length && !frontOf(f.foes).includes(t) ? FOOT.back : 0);
    const d20 = 1 + Math.floor(roll(state) * 20), out = grade(d20, d20 + FOOT.her.mod + (f.weak[t.id] || 0) - (grumble ? SHIPCHK.grumble : 0), dc, 20), mul = GRADE_MUL[out];
    if (mul) { const got = hurt(f, t, (FOOT.her.dmg + (h.power || 0)) * mul, L); L.push(`${name}'s drones hit ${t.name}: −${got}.`); }
    else L.push(`${name}'s drones miss ${t.name}.`);
  }
  function foeAttack(state, f, e, L) {
    const t = unit(f, e.intent.target);
    const tt = t && alive(t) && (!e.melee || frontOf(f.us).includes(t)) ? t : reachable(f.us, e.melee)[0];
    if (!tt) return;
    const d20 = 1 + Math.floor(roll(state) * 20), out = grade(d20, d20 + e.atk - (f.dark ? FOOT.wild : 0), defenceOf(f, tt), 20), mul = GRADE_MUL[out];
    const dmg = e.dmg * (e.intent.kind === 'smash' ? FOOT.heavy : 1) * (tt.who === 'captain' ? armorMul(state, 'captain') : 1);
    if (mul) { const got = hurt(f, tt, dmg * mul, L); L.push(`${e.name} ${out === 'partial' ? 'grazes' : 'hits'} ${tt.who === 'captain' ? 'you' : tt.name}: −${got}.`); }
    else L.push(`${e.name} misses ${tt.who === 'captain' ? 'you' : tt.name}.`);
    if (!alive(f.us[0])) f.over = 'down';
  }
  function theirTurn(state, f, L) {
    for (const e of f.foes) {
      if (f.over) break;
      if (!alive(e) || !e.intent) continue;
      if (e.stun) { e.stun = 0; L.push(`${e.name} is cut off and loses a turn.`); continue; }
      const k = e.intent.kind;
      if (k === 'surrender') { e.state = 'gave'; L.push(`${e.name} drops the weapon and gives up.`); for (const x of f.foes) if (alive(x)) x.morale -= 10; }
      else if (k === 'flee') { e.state = 'fled'; L.push(`${e.name} runs for it.`); }
      else if (k === 'advance') { e.row = 0; L.push(`${e.name} moves to the front.`); }
      else if (k === 'rally') { e.cd.rally = FOOT.cd.rally; for (const x of f.foes) if (alive(x)) x.morale += FOOT.morale.rally; L.push(`${e.name} barks orders: they steady.`); }
      else if (k === 'charge') L.push(`${e.name} winds up.`);
      else foeAttack(state, f, e, L);
    }
  }
  // The end: the captain's health carries over; a fight that ends low leaves a wound; her hurt is an injury.
  function footEnd(state, L, checks) {
    const enc = state.encounter, f = enc.foot, me = f.us[0], b = body(state), c = state.companion;
    if (f.where === 'sortie' && state.sortie) {   // 0.12.4: scavengers in a wreck — the sortie goes on after the fight
      f.log.push(...(checks || []), ...L);
      b.hp = Math.max(0, me.hp);
      const lines = [], d = Math.max(0, f.depth);
      const s = state.sortie, lairP = s.lair ? poiById(state, s.poi) : null, evs = [];
      if (lairP && s.fightRoom != null) {   // 0.12.5: a guarded room
        const j = s.fightRoom, R = roomMem(deckMem(state, lairP), j);
        if (f.over === 'won') { R.clear = true; R.gar = bossOf(state, lairP).garrison; s.here = j; }
        bossAfterFight(state, lairP, f, lines, evs);
        s.fightRoom = null;
      }
      if (f.over === 'won') {
        const cr = 15 + 15 * d; state.credits += cr; state.sortie.credits += cr;
        lines.push(s.lair ? `The pirates are beaten: +${cr} credits from their pockets.` : `The scavengers are beaten: +${cr} credits from their pockets.`);
        takeFinds(state, state.sortie, rollLoot(state, 'pirates', d, 0.7), lines);
        if (c && f.us[1]) { const g = gainCapped(state, 'trust', 1); if (g) lines.push(`trust +${g} (we fought them off together)`); }
      }
      const r = sortieAfterFight(state, f, lines);
      if (evs.length) r.events.push(...evs);
      return Object.assign(r, { checks, fightLines: L });
    }
    f.log.push(...(checks || []), ...L);
    b.hp = Math.max(1, me.hp);
    const lines = [];
    if (me.hp <= 0 || me.hp < me.max * BODY.woundAt) {
      b.wound = { until: state.time + BODY.wound * (hasRoom(state, 'medbay') ? 0.5 : 1) };
      b.hp = Math.min(b.hp, bodyMax(state));
      lines.push('You are wounded: less health and −2 to fighting rolls until it heals' + (hasRoom(state, 'medbay') ? ' (the med bay halves it).' : '.'));
    }
    const h = f.us[1];
    if (c && h && h.hp <= 0) {
      c.injury = { until: state.time + ENC.injury * armorMul(state, 'her') * (hasRoom(state, 'medbay') ? 0.5 : 1) };
      energyAdd(state, -30); stressAdd(state, 15);
      lines.push(`${companionName(state)} is hurt.`);
    } else if (c && h) { stressAdd(state, 6); energyAdd(state, -8); }
    const gave = f.foes.filter(e => e.state === 'gave').length, d = Math.max(0, f.depth);
    if (f.over === 'won') {
      const cr = Math.round((40 + 30 * d) * (1 + 0.25 * gave));
      state.credits += cr;
      lines.unshift(`You take their ship${gave ? ` (${gave} gave up)` : ''}: +${cr} credits from their stash.`);
      const res = { lines: [] }; lootLines(res, rollLoot(state, 'pirates', d, 2)); lines.push(...res.lines);
      if (roll(state) < 0.5) { const k = Object.keys(KIT)[Math.floor(roll(state) * 3)]; if (lockerUsed(state) < STORE.captainMax) { addItem(state, 'kit.' + k, 1, { origin: 'found', owner: 'captain' }); lines.push(`Found: ${KIT[k].name}.`); } }
      if (c && h) { const g = gainCapped(state, 'trust', 2); if (g) lines.push(`trust +${g} (we took their ship together)`); }
    } else if (f.over === 'down') lines.unshift(`You go down. ${c && h && alive(h) ? companionName(state) + ' drags you back to the ship.' : 'You crawl back to your ship.'} Nothing taken.`);
    else lines.unshift('You fall back to your ship. Nothing taken.');
    enc.stage = 'done';
    enc.result.boarded = { over: f.over, lines };
    enc.result.lines = enc.result.lines.concat(lines);
    const log = f.log.slice();
    delete enc.foot;
    return { ok: true, events: [{ type: 'boardEnd', over: f.over, lines, summary: lines.filter(l => !STAT_CHANGE.test(l)).join(' '), relLines: lines.filter(l => STAT_CHANGE.test(l)) }], lines: L, checks, log };
  }
  // A won ship fight leaves them adrift: you may board (risk, their hold) or leave it at the salvage you have.
  function canBoard(state) {
    const enc = state.encounter;
    return !!(enc && enc.type === 'pirates' && !enc.lair && enc.stage === 'done' && enc.result && enc.result.fight === 'won' && !enc.result.boarded);
  }
  function boardShip(state) {
    if (!canBoard(state)) return fail('Nothing to board.');
    const enc = state.encounter;
    enc.stage = 'board';
    enc.foot = newFoot(state, { where: 'board', depth: enc.depth, key: enc.id, intro: 'You dock with the crippled ship and cut through the hatch.' });
    return { ok: true, events: [{ type: 'boardStart', foes: enc.foot.foes.length }] };
  }
  function footView(state) {
    const enc = state.encounter, f = enc && enc.foot; if (!f) return null;
    const side = u => ({ id: u.id, name: u.name, who: u.who || u.kind, row: u.row, hp: Math.round(u.hp), max: u.max, state: u.state, cover: !!u.cover, weak: f.weak[u.id] || 0,
      morale: u.side === 'foe' ? Math.max(0, u.morale) : null, intent: u.side === 'foe' && alive(u) ? intentText(f, u) : null });
    return { turn: f.turn, maxTurns: FOOT.maxTurns, us: f.us.map(side), foes: f.foes.map(side), actions: footActions(state),
      room: f.room.filter(x => !x.hidden).map(x => ({ k: x.k, name: ROOM_FX[x.k].name, desc: ROOM_FX[x.k].desc, used: x.used })), hidden: f.room.filter(x => x.hidden).length,
      belt: { pockets: f.pockets, used: f.used }, stim: f.stim, dark: f.dark, wound: wounded(state), log: f.log.slice(-10),
      herOpts: footHerOpts(state), herIdea: footHerIdea(state, f), shield: f.us[0].shield || 0 };
  }

  // ---------- 0.12.4: a sortie into a wreck — rooms from the seed, suit air, hazards, her orders, scavengers ----------
  // The wreck is a plan of 8-16 rooms on a 5×4 grid (the airlock first; the deeper, the richer and the riskier). Every
  // step and search costs suit air; the way back is always shown. A hazard at a room's door is a roll of one of your
  // skills; your partner works beside you (her own idea needs no asking, anything else is an order). The longer you
  // stay, the likelier scavengers come aboard (the fight on foot). One who goes down is carried out by the other.
  // The cargo hold, the bridge and the reactor are the same sections the ship can cut from outside: taken once.
  const SORTIE = { o2: 8, air: 60, move: 2, search: 4, hazard: 3, sec: 4, carry: 2, cols: 5, rows: 4,
    size: { 'ore hauler': [13, 16], 'mining cutter': [10, 12], courier: [8, 10], 'private yacht': [10, 13], 'survey skiff': [8, 10] },
    scav: { free: 14, per: 0.0012, max: 0.06, lock: 0.5 }, strip: [2, 3, 5], out: 8,
    droneDc: 10, fixDc: 1, searchDc: 11, herSearchDc: 11, medDc: 8, carryTrust: 3, blast: ['door', 'fire'] };
  const DECK = {
    airlock:     { name: 'Airlock', icon: '⇆', desc: 'Your ship is docked on the other side.' },
    corridor:    { name: 'Corridor', icon: '·', desc: 'A dark passage, cables hanging from the ceiling.' },
    quarters:    { name: 'Crew quarters', icon: '🛏', loot: 0.8, desc: 'Bunks torn from the wall, a row of lockers.' },
    galley:      { name: 'Galley', icon: '🍽', loot: 0.5, desc: 'Plates frozen to the table, cupboards half open.' },
    storage:     { name: 'Storage', icon: '🗄', loot: 1, desc: 'Shelves and netting; some crates still strapped down.' },
    medbay:      { name: 'Med bay', icon: '✚', loot: 0.4, kit: 'medkit', desc: 'A cracked med pod, a cabinet with a red cross.' },
    engineering: { name: 'Engineering', icon: '⚙', loot: 0.9, desc: 'Tool racks, spare parts, a dead control board.' },
    lab:         { name: 'Lab', icon: '⚗', loot: 0.9, desc: 'Sample cases and instruments under a layer of frost.' },
    armory:      { name: 'Armory', icon: '⚔', loot: 0.5, kit: 'grenade', far: 3, desc: 'A locked weapons rack.' },
    cabin:       { name: "Captain's cabin", icon: '★', loot: 1, credits: true, far: 3, desc: 'A private cabin: a desk, a safe, things someone cared about.' },
    hold:        { name: 'Cargo hold', icon: '📦', section: 'hold', desc: 'The main hold, crates in the dark.' },
    bridge:      { name: 'Bridge', icon: '🖥', section: 'bridge', far: 2, desc: 'Dead consoles; the log may still hold.' },
    reactor:     { name: 'Reactor', icon: '☢', section: 'reactor', far: 3, desc: 'The reactor room, warm even now.' },
    // 0.12.5: a pirate lair
    dock:        { name: 'Dock', icon: '⇆', desc: 'Your ship sits in their dock, between two of theirs.' },
    barracks:    { name: 'Barracks', icon: '⚑', loot: 0.6, desc: 'Hammocks, dice on a crate, boots by the door.' },
    stash:       { name: 'Stash', icon: '💰', loot: 1, credits: true, desc: 'Stolen cargo stacked to the ceiling.' },
    den:         { name: "Leader's den", icon: '☠', loot: 1, box: true, desc: 'Rugs, trophies, a heavy strongbox.' },
  };
  const LAIR_FILL = ['quarters', 'galley', 'storage', 'corridor', 'engineering', 'storage'];
  const DECK_FILL = ['quarters', 'galley', 'storage', 'medbay', 'engineering', 'lab', 'quarters', 'storage'];
  const HAZARD = {
    panel:  { name: 'Live panel', skill: 'engineering', her: 'tech', dc: 11, verb: 'Cut the panel', hurt: 6, air: 0, desc: 'a panel by the door spits sparks' },
    deck:   { name: 'Buckled deck', skill: 'survey', her: 'drones', dc: 10, verb: 'Find a safe way', hurt: 5, air: 2, desc: 'the deck plates sag over a drop' },
    breach: { name: 'Hull breach', skill: 'piloting', her: 'drones', dc: 12, verb: 'Cross the breach', hurt: 0, air: 8, desc: 'a breach sucks at everything loose' },
    fire:   { name: 'Smouldering fire', skill: 'engineering', her: 'tech', dc: 12, verb: 'Smother the fire', hurt: 4, air: 4, desc: 'something burns behind the hatch' },
    door:   { name: 'Jammed door', skill: 'combat', her: 'tech', dc: 11, verb: 'Force the door', hurt: 3, air: 2, desc: 'the hatch is jammed half open' },
  };
  // The plan: the same for a wreck every time (its own seed stream).
  function wreckPlan(state, p) {
    const r = mulberry32(hash32(state.seed, 'deck', state.sector, p.id)), depth = sectorOf(state).depth;
    const lair = p.kind === 'lair', sz = lair ? LAIR.size : SORTIE.size[p.cls] || [9, 12], n = sz[0] + Math.floor(r() * (sz[1] - sz[0] + 1));
    const rooms = [{ i: 0, c: 0, r: 1, dist: 0, links: [] }], at = {}, key = (c, rr) => c + ',' + rr;
    at[key(0, 1)] = rooms[0];
    let guard = 0;
    while (rooms.length < n && guard++ < 2000) {
      const from = rooms[Math.floor(Math.pow(r(), 0.7) * rooms.length)];
      const d = [[1, 0], [0, 1], [0, -1], [-1, 0]][Math.floor(r() * 4)], c = from.c + d[0], rr = from.r + d[1];
      if (c < 0 || rr < 0 || c >= SORTIE.cols || rr >= SORTIE.rows || at[key(c, rr)]) continue;
      const room = { i: rooms.length, c, r: rr, dist: from.dist + 1, links: [from.i] };
      from.links.push(room.i); rooms.push(room); at[key(c, rr)] = room;
    }
    for (const a of rooms) for (const [dc, dr] of [[1, 0], [0, 1]]) {   // a few loops, so there is more than one way
      const b = at[key(a.c + dc, a.r + dr)];
      if (b && !a.links.includes(b.i) && r() < 0.25) { a.links.push(b.i); b.links.push(a.i); }
    }
    // the real walking distance from the airlock (loops can shorten it)
    const q = [0]; for (const x of rooms) x.dist = x.i ? 99 : 0;
    while (q.length) { const a = rooms[q.shift()]; for (const j of a.links) if (rooms[j].dist > a.dist + 1) { rooms[j].dist = a.dist + 1; q.push(j); } }
    // kinds: the airlock; the special rooms by how deep they sit; corridors where paths branch; the rest from the fill list
    rooms[0].kind = lair ? 'dock' : 'airlock';
    const byDepth = rooms.slice(1).sort((a, b) => b.dist - a.dist || a.i - b.i), free = byDepth.slice();
    const place = (k, test) => { const x = free.find(test); if (x) { x.kind = k; free.splice(free.indexOf(x), 1); } };
    if (lair) {   // 0.12.5: the den deepest, the stash and the armory on the way, the barracks near the dock; guards instead of most hazards
      place('den', () => true);
      place('stash', x => x.dist >= 2);
      if (n >= 12) place('armory', x => x.dist >= 2);
      place('barracks', x => x.dist <= 3);
      for (const x of free) x.kind = x.links.length >= 3 && r() < 0.6 ? 'corridor' : LAIR_FILL[Math.floor(r() * LAIR_FILL.length)];
      for (const x of rooms) {
        x.name = DECK[x.kind].name;
        if (!x.i) continue;
        if (x.kind === 'den') x.guard = ['boss'].concat(depth >= 4 ? ['brute', 'gunman'] : ['gunman']);
        else if (x.kind === 'barracks') x.guard = depth >= 3 ? ['thug', 'gunman', 'thug'] : ['thug', 'gunman'];
        else if (r() < Math.min(0.5, 0.18 + 0.05 * x.dist)) x.guard = r() < 0.5 ? ['thug'] : ['gunman', 'thug'];
        else if (r() < 0.12) x.hazard = { k: 'door', dc: HAZARD.door.dc + Math.floor(depth / 2) };
      }
      return { n: rooms.length, rooms, depth, lair: true };
    }
    place('reactor', () => true);
    if (n >= 11) place('cabin', x => x.dist >= 3);
    place('bridge', x => x.dist >= 2);
    if (n >= 12) place('armory', x => x.dist >= 2);
    place('hold', x => x.dist <= 2);
    for (const x of free) x.kind = x.links.length >= 3 && r() < 0.6 ? 'corridor' : DECK_FILL[Math.floor(r() * DECK_FILL.length)];
    const hz = Object.keys(HAZARD);
    for (const x of rooms) {
      x.name = DECK[x.kind].name;
      if (!x.i) continue;
      if (r() < Math.min(0.65, 0.22 + 0.07 * x.dist)) {
        const k = hz[Math.floor(r() * hz.length)];
        x.hazard = { k, dc: HAZARD[k].dc + Math.floor(x.dist / 3) + Math.floor(depth / 2) };
      }
    }
    return { n: rooms.length, rooms, depth };
  }
  function deckMem(state, p) { const m = poiMem(state, p); if (!m.deck) m.deck = { rooms: {}, spent: 0, visits: 0 }; return m.deck; }
  const roomMem = (D, i) => D.rooms[i] || (D.rooms[i] = {});
  // a room stripped by scavengers (the hold and the bridge as before; the rest: nearer first)
  function roomGone(state, p, x) {
    const m = poiMem(state, p), D = deckMem(state, p), R = roomMem(D, x.i), K = DECK[x.kind];
    if (R.searched || (K.section && m.taken && m.taken[K.section])) return false;
    if (K.section === 'hold' || K.section === 'bridge') return sectionGone(state, p, K.section);
    if (K.section || !K.loot || p.kind === 'lair') return false;
    const days = x.dist <= 2 ? SORTIE.strip[0] : x.dist <= 4 ? SORTIE.strip[1] : SORTIE.strip[2];
    return m.found != null && state.time >= m.found + days * REL.gameDay;
  }
  function roomDone(state, p, x) {
    const m = poiMem(state, p), R = roomMem(deckMem(state, p), x.i), K = DECK[x.kind];
    return !!(R.searched || (K.section && m.taken && m.taken[K.section]));
  }
  const canSearch = (state, p, x) => !!(DECK[x.kind].loot || DECK[x.kind].section) && !roomDone(state, p, x) && !roomGone(state, p, x);
  // 0.12.5: guards hold a room until beaten — and they come back with the guard ship (the lair's garrison count)
  const guarded = (state, p, x, R) => !!(x.guard && !(R.clear && R.gar === bossOf(state, p).garrison));
  const blocked = (state, p, x, R) => !!((x.hazard && !R.clear) || guarded(state, p, x, R));
  // the walk between two rooms (rooms you cannot pass yet do not count)
  function deckPath(state, P, from, to) {
    const p = poiById(state, state.sortie.poi), D = deckMem(state, p), dist = { [from]: 0 }, q = [from];
    while (q.length) {
      const a = q.shift();
      if (a === to) return dist[a];
      for (const j of P.rooms[a].links) {
        const x = P.rooms[j], R = roomMem(D, j);
        if (dist[j] != null || !R.seen || blocked(state, p, x, R)) continue;
        dist[j] = dist[a] + 1; q.push(j);
      }
    }
    return P.rooms[from].dist;
  }
  function sortieCan(state, sneak) {
    const p = atWreck(state) || (state.loc.kind === 'poi' && poiById(state, state.loc.id) && poiById(state, state.loc.id).kind === 'lair' ? poiById(state, state.loc.id) : null);
    if (!p) return { reason: 'Fly to a wreck first.' };
    if (p.kind === 'lair' && !sneak && guardUp(state, p)) return { reason: 'The guard ship is watching the dock: pay, slip in, or break it first.' };
    if (state.sortie) return { reason: 'Already inside.' };
    if (state.act) return { reason: 'Busy: finish the current operation first.' };
    if (state.encounter) return { reason: 'Deal with the encounter first.' };
    if (state.ship.o2 < SORTIE.o2 + 10) return { reason: `Not enough oxygen to fill the suits (needs ${SORTIE.o2 + 10}%).` };
    const P = wreckPlan(state, p);
    if (P.rooms.every(x => !canSearch(state, p, x))) return { reason: 'Nothing left to take inside.' };
    return { p, P };
  }
  function suitAir(state) { return SORTIE.air + (gearStats(state, 'captain').air || 0); }
  function startSortie(state, o) {
    o = o || {};
    const c = sortieCan(state, o.sneak);
    if (c.reason) return fail(c.reason);
    const { p, P } = c, D = deckMem(state, p);
    state.ship.o2 -= SORTIE.o2;
    D.visits++;
    roomMem(D, 0).seen = true; roomMem(D, 0).clear = true;
    for (const j of P.rooms[0].links) roomMem(D, j).seen = roomMem(D, j).seen || false;
    const her = state.companion && !injured(state) ? { hp: FOOT.her.hp, max: FOOT.her.hp, up: true, at: 'with' } : null;
    const air = suitAir(state);
    state.sortie = { poi: p.id, sector: state.sector, here: 0, air, airMax: air, her, carry: null, found: [], credits: 0, last: [p.kind === 'lair' ? `You seal the suits and step onto the dock of ${p.name}.` : `You seal the suits and step through the airlock of the ${p.name}.`], log: [], turn: 0, scav: false, spent0: D.spent,
      lair: p.kind === 'lair', quiet: !!o.quiet, alarm0: D.spent };
    return { ok: true, events: [{ type: 'sortieStart', name: p.name, cls: p.cls, rooms: P.n, her: !!her, lair: p.kind === 'lair', boss: p.kind === 'lair' ? bossName(state, p) : null }] };
  }
  // her roll in a sortie (the save's dice, so it is fixed like any other)
  function herCheck(state, k, dc, extra) {
    const H = herCrew(state), mods = [{ v: Math.floor(H.lv[k] / SKILL.per), label: 'skill' }, { v: Math.round(H.help * SHIPCHK.helpMod), label: 'trust and energy' }].concat(extra || []).filter(m => m.v);
    const mod = sumMods(mods), d20 = 1 + Math.floor(roll(state) * 20), outcome = grade(d20, d20 + mod, dc, 20), chance = d20Odds(mod, dc).ok;
    const sign = v => (v < 0 ? ' − ' : ' + ') + Math.abs(v);
    const line = `🎲 ${HER_SKILL_NAMES[k]} ${H.lv[k]} (${H.name}): ${d20}${mods.map(m => `${sign(m.v)} (${m.label})`).join('')} = ${String(d20 + mod).replace('-', '−')} vs ${dc} — ${OUTCOME_WORD[outcome]}`;
    const up = herPractice(state, k, chance, outcome);
    return { outcome, line, chance, up };
  }
  const herOdds = (state, k, dc) => { const H = herCrew(state); return d20Odds(Math.floor(H.lv[k] / SKILL.per) + Math.round(H.help * SHIPCHK.helpMod), dc).ok; };
  function sortieCtx(state) {
    const s = state.sortie, p = poiById(state, s.poi), P = wreckPlan(state, p), D = deckMem(state, p);
    return { s, p, P, D, here: P.rooms[s.here], depth: P.depth };
  }
  const airOf = (s, n) => n * (s.carry ? SORTIE.carry : 1);
  function backCost(state) { const { s, P } = sortieCtx(state); return airOf(s, deckPath(state, P, s.here, 0) * SORTIE.move); }
  // her idea this turn: a hazard next door she can handle, an unknown room to look into, a room to search
  function sortieIdea(state) {
    const { s, p, P, D, here } = sortieCtx(state);
    if (!s.her || !s.her.up || s.her.at !== 'with') return null;
    const near = here.links.map(j => P.rooms[j]);
    const hz = near.find(x => roomMem(D, x.i).seen && x.hazard && !roomMem(D, x.i).clear);
    if (hz && herOdds(state, HAZARD[hz.hazard.k].her, hz.hazard.dc + SORTIE.fixDc) >= 0.55) return 'fix';
    if (near.some(x => !roomMem(D, x.i).seen)) return 'drone';
    if (canSearch(state, p, here) && here.i) return 'search';
    return null;
  }
  function sortieActions(state) {
    const { s, p, P, D, here } = sortieCtx(state), out = [], pct = x => Math.round(x * 100) + '%', b = body(state);
    const add = (id, label, sub, reason, extra) => out.push(Object.assign({ id, label, sub, reason: reason || null }, extra || {}));
    const down = b.hp <= 0;
    for (const j of here.links) {
      const x = P.rooms[j], R = roomMem(D, j), cost = airOf(s, SORTIE.move);
      if (!R.seen) add('go:' + j, 'Go: ?', `${cost} air · unknown`, down ? 'You cannot walk.' : null, { room: j });
      else if (guarded(state, p, x, R)) {   // 0.12.5: storm a room the pirates hold
        const lead = x.guard.includes('boss');
        add('go:' + j, lead ? `Storm the den: ${bossName(state, p)}` : `Storm: ${x.name}`, `⚔ ${x.guard.length} ${x.guard.length === 1 ? 'pirate' : 'pirates'} · the fight on foot`,
          down ? 'You cannot walk.' : s.carry ? 'Not while carrying someone.' : null, { room: j, guard: true });
      } else if (x.hazard && !R.clear) {
        const H = HAZARD[x.hazard.k], ch = checkChance(state, H.skill, x.hazard.dc, hazardMods(state, x.hazard.k)).ok;
        add('go:' + j, `${H.verb}`, `→ ${x.name} · 🎲 ${SKILL.names[H.skill]} ${pct(ch)} · ${cost + SORTIE.hazard} air`, down || s.carry ? (down ? 'You cannot walk.' : 'Not while carrying someone.') : null, { room: j, hazard: x.hazard.k, chance: ch });
      } else add('go:' + j, `Go: ${x.name}`, `${cost} air` + (j === 0 ? ' · the airlock' : roomDone(state, p, x) ? ' · searched' : ''), down ? 'You cannot walk.' : null, { room: j });
    }
    if (here.i && (DECK[here.kind].loot || DECK[here.kind].section)) {
      const gone = roomGone(state, p, here), done = roomDone(state, p, here);
      add('search', here.kind === 'reactor' ? 'Pull the power cell' : 'Search the room', done ? 'already searched' : gone ? 'stripped by scavengers' :
        `🎲 ${here.kind === 'reactor' ? 'Engineering' : 'Survey'} ${pct(checkChance(state, here.kind === 'reactor' ? 'engineering' : 'survey', searchDc(state, here), searchMods(state, here)).ok)} · ${airOf(s, SORTIE.search)} air`,
        done ? 'Already searched.' : gone ? 'Scavengers stripped it already.' : s.carry ? 'Not while carrying someone.' : down ? 'You cannot.' : null);
    }
    const kits = countItem(state, 'kit.medkit', 'captain');
    if (kits) add('medkit', 'Medkit', `+${KIT.medkit.heal} health · ${pct(checkChance(state, 'engineering', SORTIE.medDc, sortieMods(state)).ok)} · ×${kits}`, null);
    const stims = countItem(state, 'kit.stim', 'captain');   // 0.15.3: a stim and a grenade work in a wreck too
    if (stims) add('stim', KIT.stim.name, `+${KIT.stim.bonus} to your rolls, ${KIT.stim.turns} turns · ×${stims}`, s.stim ? 'Already on a stim.' : null);
    const nades = countItem(state, 'kit.grenade', 'captain');
    if (nades) for (const j of here.links) {
      const x = P.rooms[j], R = roomMem(D, j);
      if (!R.seen || !x.hazard || R.clear || !SORTIE.blast.includes(x.hazard.k) || guarded(state, p, x, R)) continue;
      add('blast:' + j, `Blast: ${HAZARD[x.hazard.k].name}`, `→ ${x.name} · 🎲 Engineering ${pct(checkChance(state, 'engineering', FOOT.kitDc.grenade, sortieMods(state)).ok)} · ×${nades}`,
        down || s.carry ? 'Not now.' : null, { room: j });
    }
    add('back', 'Back to the ship', `${backCost(state)} air · keep what you took`, null);
    return out;
  }
  // 0.15.3: what helps the captain's rolls in a wreck — a stim; Power forces a jammed door and breaks crates open
  const forceMod = state => Math.min(3, Math.floor((gearStats(state, 'captain').power || 0) / 3));
  const sortieMods = state => [{ v: state.sortie && state.sortie.stim ? KIT.stim.bonus : 0, label: 'stim' }, { v: wounded(state) ? -BODY.woundRoll : 0, label: 'wound' }];
  const hazardMods = (state, k) => sortieMods(state).concat(k === 'door' ? [{ v: forceMod(state), label: 'power' }] : []);
  const searchMods = (state, x) => sortieMods(state).concat(x.kind !== 'reactor' ? [{ v: forceMod(state), label: 'power' }] : []);
  function searchDc(state, x) { return (x.kind === 'reactor' ? 13 : SORTIE.searchDc) + Math.floor(x.dist / 4) + Math.floor(sectorOf(state).depth / 2); }
  function sortieHerOpts(state) {
    const { s, p, P, D, here } = sortieCtx(state);
    if (!s.her) return [];
    const idea = sortieIdea(state), obey = d20Odds(sumMods(herCrew(state).req), SHIPCHK.req).ok, pct = x => Math.round(x * 100) + '%';
    const near = here.links.map(j => P.rooms[j]), hz = near.find(x => roomMem(D, x.i).seen && x.hazard && !roomMem(D, x.i).clear);
    const opt = (id, label, fx, reason) => ({ id, label, fx, reason: reason || null, idea: id === idea, sub: reason ? '' : id === idea ? 'her idea' : `order · 🎲 ${pct(obey)}` });
    if (!s.her.up) return [opt('carry', 'Carry her', 'moves cost double', null)].map(o => Object.assign(o, { sub: s.carry ? 'you carry her' : 'she is down' }));
    if (s.her.at === 'lock') return [opt('rejoin', 'Call her back', 'she comes to you')];
    return [
      opt('drone', 'Drone ahead', 'shows the rooms next door', near.some(x => !roomMem(D, x.i).seen) ? null : 'Nothing unknown next door.'),
      opt('fix', hz ? `Her: ${HAZARD[hz.hazard.k].verb.toLowerCase()}` : 'Clear a hazard', hz ? `she takes the risk · ${pct(herOdds(state, HAZARD[hz.hazard.k].her, hz.hazard.dc + SORTIE.fixDc))}` : '', hz ? null : 'No hazard next door.'),
      opt('search', 'Search here', 'while you do something else', here.i && canSearch(state, p, here) ? null : 'Nothing to search here.'),
      opt('lock', 'Hold the airlock', 'scavengers less likely; you go on alone', s.here === 0 ? 'You are at the airlock.' : null),
    ];
  }
  function scavChance(state) {
    const { s, D } = sortieCtx(state);
    if (s.lair) { const A = LAIR.alarm; return Math.min(A.max, Math.max(0, (D.spent - (s.alarm0 || 0) - (s.quiet ? A.quiet : A.free)) * A.per)) * (s.her && s.her.at === 'lock' ? SORTIE.scav.lock : 1); }
    return Math.min(SORTIE.scav.max, Math.max(0, (D.spent - SORTIE.scav.free) * SORTIE.scav.per)) * (s.her && s.her.at === 'lock' ? SORTIE.scav.lock : 1);
  }
  function hurtCap(state, n) { const b = body(state), got = Math.max(1, Math.round(n * armorMul(state, 'captain'))); b.hp = Math.max(0, b.hp - got); return got; }
  function takeFinds(state, s, loot, L) {
    if (loot.found.length) { L.push(`Found: ${findsText(loot.found)}.`); s.found = mergeFinds(s.found.concat(loot.found)); }
    if (loot.left.length) L.push(`No room aboard: ${findsText(loot.left)} wait here. Make room and take them before you fly on.`);
  }
  // searching a room (by you or by her): what it holds, scaled by the roll
  function searchRoom(state, ctx, x, outcome, L, who) {
    const { s, p, D, depth } = ctx, K = DECK[x.kind], mul = GRADE_MUL[outcome], m = poiMem(state, p);
    if (K.section) {
      if (!m.taken) m.taken = {};
      if (x.kind === 'reactor' && (outcome === 'fail' || outcome === 'fumble')) { const got = hurtCap(state, 8 + depth * 2); L.push(`The reactor flares: −${got} health.`); if (outcome === 'fumble') { m.taken.reactor = true; L.push('The cell cracks: nothing left to take.'); } return; }
      m.taken[K.section] = true;
      const fake = { poiId: p.id, section: K.section, bad: false, grade: outcome, mul: 1 };
      const evs = finishSalvage(state, fake), ev = evs[0];
      (s.evq || (s.evq = [])).push(...evs.slice(1));
      if (ev.found && ev.found.length) takeFinds(state, s, { found: ev.found, left: [] }, L);
      if (ev.left && ev.left.length) L.push(`No room aboard: ${findsText(ev.left)} wait here. Make room and take them before you fly on.`);
      if (ev.log) L.push(`The log: the ${p.name} was lost to ${p.cause}; her captain was ${p.crew}.`);
      if (ev.charted) L.push('Its charts show a far part of this sector.');
      if (ev.empty) L.push('A melted shell: nothing to take.');
      if (ev.fact) s.fact = ev.fact;
      return;
    }
    roomMem(D, x.i).searched = true;
    if (!mul) { L.push(outcome === 'fumble' ? (who === 'You' ? 'You knock something loose with a bang: nothing found, and the noise carries.' : `${who} knocks something loose with a bang: nothing found, and the noise carries.`) : 'Nothing worth taking.'); if (outcome === 'fumble') D.spent += 6; return; }
    if (roll(state) < K.loot * Math.min(1, mul)) takeFinds(state, s, rollLoot(state, 'wreck', depth, 0.6 * Math.max(1, mul)), L);   // the loot value is the chance there is anything left
    else L.push('Picked over long ago: nothing worth taking.');
    if (K.kit && roll(state) < 0.6 * mul && lockerUsed(state) < STORE.captainMax) { addItem(state, 'kit.' + K.kit, 1, { origin: 'found', owner: 'captain' }); s.found = mergeFinds(s.found.concat([{ def: 'kit.' + K.kit, qty: 1 }])); L.push(`Found: ${KIT[K.kit].name}.`); }
    if (K.credits) { const cr = Math.round((30 + 25 * depth) * mul); state.credits += cr; s.credits += cr; L.push(p.kind === 'lair' ? `Their takings: +${cr} credits.` : `The safe: +${cr} credits.`); }
    if (K.box) { const cr = Math.round((LAIR.box[0] + LAIR.box[1] * depth) * mul); state.credits += cr; s.credits += cr; L.push(`The strongbox: +${cr} credits.`); }
  }
  function sortieSpend(state, n, events) {
    const { s, D } = sortieCtx(state);
    s.air = Math.max(0, s.air - n); D.spent += n;
    // game time moves with what you do (a sortie is an operation, like a flight: the clock and the ship's air run)
    const secs = n * SORTIE.sec, was = state.act;
    state.act = { type: 'sortie', elapsed: 0, duration: secs + 1 };
    for (let t = 0; t < secs; t += CFG.maxTickDt) { const ev = tick(state, Math.min(CFG.maxTickDt, secs - t)); if (ev && ev.length) events.push(...ev); }
    state.act = was;
  }
  // One turn: her action (first: a drone shows the way before you take it), then yours, then the air and the dark.
  function sortieAct(state, action, herAct) {
    const s = state.sortie;
    if (!s) return fail('Not inside a wreck.');
    if (state.encounter) return fail('Deal with the fight first.');
    const ctx = sortieCtx(state), { p, P, D } = ctx, here = ctx.here;
    const act = sortieActions(state).find(a => a.id === action);
    if (!act) return fail('Not possible now.');
    if (act.reason) return fail(act.reason);
    const L = [], events = [], checks = [];
    s.turn++;
    if (action === 'back') return sortieEnd(state, 'back', L, events);
    // her turn
    const H = s.her;
    if (H && H.up && H.at === 'with' && herAct !== 'carry') {
      const idea = sortieIdea(state), opts = sortieHerOpts(state);
      let pick = opts.find(o => o.id === herAct && !o.reason) ? herAct : idea, grumble = false;
      if (pick && pick !== idea) {
        const r = shipRoll({}, () => roll(state), `Order to ${companionName(state)}`, { who: 'none' }, SHIPCHK.req, herCrew(state).req, 20);
        checks.push(r.line);
        if (r.outcome === 'partial') { grumble = true; L.push(`${companionName(state)} does it, but grudgingly.`); }
        else if (!okGrade(r.outcome)) { L.push(`${companionName(state)} does her own thing.`); pick = idea; }
      }
      const g = grumble ? [{ v: -SHIPCHK.grumble, label: 'grudging' }] : [], name = companionName(state);
      if (pick === 'drone') {
        const unk = here.links.filter(j => !roomMem(D, j).seen);
        if (unk.length) {
          const ck = herCheck(state, 'drones', SORTIE.droneDc, g); checks.push(ck.line);
          if (GRADE_MUL[ck.outcome]) { for (const j of unk) roomMem(D, j).seen = true; L.push(`Her drone maps the rooms next door: ${unk.map(j => P.rooms[j].name + (P.rooms[j].guard ? ` (${P.rooms[j].guard.length} on guard)` : P.rooms[j].hazard ? ` (${HAZARD[P.rooms[j].hazard.k].name.toLowerCase()})` : '')).join(', ')}.`); }
          else L.push('Her drone loses its way in the dark.');
        }
      } else if (pick === 'fix') {
        const x = here.links.map(j => P.rooms[j]).find(y => roomMem(D, y.i).seen && y.hazard && !roomMem(D, y.i).clear);
        if (x) {
          const Hz = HAZARD[x.hazard.k], ck = herCheck(state, Hz.her, x.hazard.dc + SORTIE.fixDc, g); checks.push(ck.line);
          if (GRADE_MUL[ck.outcome]) { roomMem(D, x.i).clear = true; L.push(`${name} deals with it: the way to the ${x.name} is clear.`); }
          else { const dmg = Math.max(1, Math.round(Hz.hurt * (ck.outcome === 'fumble' ? 1.5 : 1))); if (Hz.hurt) { H.hp = Math.max(0, H.hp - dmg); L.push(`${Hz.name}: it catches ${name}, −${dmg}.`); } else L.push(`${name} cannot get it under control.`); }
        }
      } else if (pick === 'search' && here.i && canSearch(state, p, here)) {
        const ck = herCheck(state, 'tech', SORTIE.herSearchDc + Math.floor(here.dist / 4), g); checks.push(ck.line);
        L.push(`${name} searches the ${here.name}.`);
        searchRoom(state, ctx, here, ck.outcome, L, name);
      } else if (pick === 'lock') { H.at = 'lock'; L.push(`${name} goes back to hold the airlock.`); }
      if (H.hp <= 0) { H.up = false; L.push(`${name} goes down.`); s.carry = 'her'; }
    } else if (H && H.at === 'lock' && herAct === 'rejoin') { H.at = 'with'; L.push(`${companionName(state)} comes back to you.`); }
    // your turn
    let air = 0;
    if (action.startsWith('go:')) {
      const j = +action.slice(3), x = P.rooms[j], R = roomMem(D, j);
      air = airOf(s, SORTIE.move);
      if (!R.seen) {
        R.seen = true;
        if (guarded(state, p, x, R)) { L.push(`You look into the ${x.name}: ${x.guard.length === 1 ? 'one of them is' : x.guard.length + ' of them are'} inside. They have not seen you yet.`); air = Math.ceil(air / 2); }
        else if (x.hazard) { L.push(`You find the way to the ${x.name}: ${HAZARD[x.hazard.k].desc}.`); air = Math.ceil(air / 2); }
        else { s.here = j; L.push(`You move into the ${x.name}.`); }
      } else if (guarded(state, p, x, R)) {
        s.storm = j; L.push(`You storm the ${x.name}.`);
      } else if (x.hazard && !R.clear) {
        const Hz = HAZARD[x.hazard.k], ck = check(state, Hz.skill, x.hazard.dc, hazardMods(state, x.hazard.k), { what: x.hazard.k }); checks.push(ck.line);
        air += SORTIE.hazard;
        if (ck.outcome === 'crit' || ck.outcome === 'success') { R.clear = true; s.here = j; L.push(`${Hz.name}: you get through. You are in the ${x.name}.`); }
        else if (ck.outcome === 'partial') { R.clear = true; s.here = j; const got = Hz.hurt ? hurtCap(state, Hz.hurt / 2 * dodgeMul(state, 'captain')) : 0; air += Math.ceil(Hz.air / 2); L.push(`${Hz.name}: you get through, barely${got ? `, −${got} health` : ''}. You are in the ${x.name}.`); }
        else { const k = ck.outcome === 'fumble' ? 1.5 : 1, got = Hz.hurt ? hurtCap(state, Hz.hurt * k * dodgeMul(state, 'captain')) : 0; air += Math.round(Hz.air * k); L.push(`${Hz.name}: no good${got ? `, −${got} health` : ''}${Hz.air ? `, −${Math.round(Hz.air * k)} air` : ''}.`); }
      } else { s.here = j; L.push(`You move into the ${x.name}.`); }
      if (H && H.at === 'with' && !H.up && s.carry) L.push(`You carry ${companionName(state)}.`);
    } else if (action === 'search') {
      const sk = here.kind === 'reactor' ? 'engineering' : 'survey', ck = check(state, sk, searchDc(state, here), searchMods(state, here), { what: 'search' }); checks.push(ck.line);
      air = airOf(s, SORTIE.search);
      searchRoom(state, ctx, here, ck.outcome, L, 'You');
    } else if (action === 'medkit') {
      takeItem(state, 'kit.medkit', 1, 'captain');
      const ck = check(state, 'engineering', SORTIE.medDc, sortieMods(state), { what: 'medkit' }); checks.push(ck.line);
      const b = body(state), heal = Math.round(KIT.medkit.heal * (GRADE_MUL[ck.outcome] || 0.25));
      const her = H && (!H.up || (H.hp / H.max < b.hp / bodyMax(state) && b.hp > bodyMax(state) / 2)) ? H : null;
      if (her) { const was = her.hp; her.hp = Math.min(her.max, her.hp + heal); if (her.hp > 0 && !her.up) { her.up = true; s.carry = null; L.push(`${companionName(state)} is back on her feet.`); } L.push(`Medkit on ${companionName(state)}: +${her.hp - was} health.`); }
      else { const was = b.hp; b.hp = Math.min(bodyMax(state), b.hp + heal); L.push(`Medkit on yourself: +${Math.round(b.hp - was)} health.`); }
      air = 1;
    } else if (action === 'stim') {
      takeItem(state, 'kit.stim', 1, 'captain'); s.stim = KIT.stim.turns; L.push('You jab the stim: everything sharpens.');
    } else if (action.startsWith('blast:')) {   // 0.15.3: a grenade on a jammed door or a fire
      const j = +action.slice(6), x = P.rooms[j], R = roomMem(D, j), Hz = HAZARD[x.hazard.k];
      takeItem(state, 'kit.grenade', 1, 'captain');
      const ck = check(state, 'engineering', FOOT.kitDc.grenade, sortieMods(state), { what: 'grenade' }); checks.push(ck.line);
      if (GRADE_MUL[ck.outcome]) { R.clear = true; L.push(`The grenade goes off: ${Hz.name.toLowerCase()} is no more. The way to the ${x.name} is open.`); }
      else if (ck.outcome === 'fumble') { const got = hurtCap(state, 4); L.push(`The grenade goes off too close: −${got} health.`); }
      else L.push('The grenade goes off, but the way is still blocked.');
      air = 1;
    }
    if (s.stim && action !== 'stim') s.stim--;
    sortieSpend(state, air, events);
    if (s.evq && s.evq.length) { events.push(...s.evq); s.evq = []; }
    s.last = checks.concat(L); s.log.push(...s.last);
    if (s.here === 0 && H && H.at === 'lock') { H.at = 'with'; }
    // you are down: she carries you out, or you crawl
    if (body(state).hp <= 0) return sortieEnd(state, 'down', [], events);
    if (s.air <= 0) return sortieEnd(state, 'air', [], events);
    if (s.storm != null) {   // 0.12.5: the fight on foot for a guarded room (the leader in the den)
      const j = s.storm, x = P.rooms[j];
      s.storm = null; s.fightRoom = j;
      state.lastEncounterSeq = (state.lastEncounterSeq || 0) + 1;
      state.encounter = { id: state.lastEncounterSeq, type: 'lair', depth: ctx.depth, stage: 'board', result: { lines: [], log: [] }, boss: x.guard.includes('boss') ? bossName(state, p) : null };
      const g = bossOf(state, p).grudge;
      state.encounter.foot = newFoot(state, { where: 'sortie', depth: ctx.depth, key: 'l' + state.encounter.id, crew: x.guard,
        intro: x.guard.includes('boss') ? `${bossName(state, p)} waits in the den${g ? ', and knows your face' : ''}.` : `You storm the ${x.name}: ${x.guard.length === 1 ? 'one of them' : x.guard.length + ' of them'} inside.`,
        her: H && H.up && H.at === 'with' ? H.hp : 0 });
      const lead = state.encounter.foot.foes.find(e => e.leader);
      if (lead) { lead.name = bossName(state, p); lead.hp = lead.max = lead.max + LAIR.grudge.hp * g; lead.morale += 10 * g; }
      events.push({ type: 'boardStart', foes: state.encounter.foot.foes.length, lair: true, boss: lead ? lead.name : null });
      return { ok: true, events, lines: s.last };
    }
    // scavengers: once a sortie at most, likelier the longer you have been inside
    if (!s.scav && s.here !== 0 && roll(state) < scavChance(state)) {
      s.scav = true;
      const depth = ctx.depth, crew = CREWS[Math.max(0, Math.min(CREWS.length - 1, depth - 1))];
      state.lastEncounterSeq = (state.lastEncounterSeq || 0) + 1;
      state.encounter = { id: state.lastEncounterSeq, type: s.lair ? 'lair' : 'scavengers', depth, stage: 'board', result: { lines: [], log: [] } };
      state.encounter.foot = newFoot(state, { where: 'sortie', depth: Math.max(0, depth - 1), key: 's' + state.encounter.id, crew: crew.map(k => k === 'boss' ? 'brute' : k),
        intro: s.lair ? `A patrol comes back and finds you in the ${P.rooms[s.here].name}.` : `Scavengers come aboard the ${p.name} and run into you in the ${here.name}.`, her: H && H.up && H.at === 'with' ? H.hp : 0 });
      s.last.push(s.lair ? 'Boots on the deck: the alarm is up.' : `Footsteps in the dark: scavengers.`);
      events.push({ type: 'boardStart', foes: state.encounter.foot.foes.length, scavengers: true });
    }
    return { ok: true, events, lines: s.last };
  }
  // The end of a sortie: back aboard with what you took (or carried, or crawling).
  function sortieEnd(state, how, L, events) {
    const ctx = sortieCtx(state), { s, p, P } = ctx, b = body(state), c = state.companion, name = companionName(state), H = s.her;
    L = L || []; events = events || [];
    let path = deckPath(state, P, s.here, 0) * SORTIE.move;
    if (how === 'back') {
      const need = airOf(s, path);
      sortieSpend(state, Math.min(need, s.air), events);
      if (need > s.air + 0) { const got = hurtCap(state, SORTIE.out); L.push(`The air runs out on the way back: −${got} health.`); }
      L.unshift(s.carry ? `You carry ${name} back to the ship.` : 'You make your way back to the ship.');
    } else if (how === 'air') {
      const got = hurtCap(state, SORTIE.out); L.push(`Your suit air runs out. You stagger back to the ship gasping: −${got} health.`);
    } else if (how === 'down') {
      if (H && H.up) {
        const need = path * SORTIE.carry; sortieSpend(state, Math.min(need, s.air), events);
        L.push(`You go down. ${name} carries you back to the ship.`);
        if (need > s.air) { H.hp = Math.max(1, H.hp - 5); L.push('Her air runs short on the way.'); }
        if (c) { const t = gainCapped(state, 'trust', SORTIE.carryTrust); if (t) L.push(`trust +${t} (she carried you out)`); s.fact = `I carried the captain out of ${p.kind === 'lair' ? 'the pirate lair' : 'the wreck'} ${p.name} when they went down.`; }
      } else L.push('You go down, and come to alone. You crawl back to the ship.');
      b.hp = Math.max(1, b.hp);
    } else if (how === 'fled') L.push('You run for the airlock and seal it behind you.');
    b.hp = Math.max(1, b.hp);
    if (b.hp < bodyMax(state) * BODY.woundAt || how === 'down') {
      b.wound = { until: state.time + BODY.wound * (hasRoom(state, 'medbay') ? 0.5 : 1) };
      b.hp = Math.min(b.hp, bodyMax(state));
      L.push('You are wounded: less health and −2 to fighting rolls until it heals' + (hasRoom(state, 'medbay') ? ' (the med bay halves it).' : '.'));
    }
    if (c && H) {
      if (!H.up || H.hp <= 0) {
        c.injury = { until: state.time + ENC.injury * armorMul(state, 'her') * (hasRoom(state, 'medbay') ? 0.5 : 1) };
        energyAdd(state, -25); stressAdd(state, 12); L.push(`${name} is hurt.`);
        if (s.carry === 'her' && how !== 'down') { const t = gainCapped(state, 'trust', SORTIE.carryTrust); if (t) L.push(`trust +${t} (you carried her out)`); s.fact = `The captain carried me out of ${p.kind === 'lair' ? 'the pirate lair' : 'the wreck'} ${p.name} when I went down.`; }
      } else { stressAdd(state, 4); energyAdd(state, -8); }
    }
    const lines = L.concat(s.found.length ? [`Brought back: ${findsText(s.found)}${s.credits ? `, ${s.credits} credits` : ''}.`] : s.credits ? [`Brought back: ${s.credits} credits.`] : ['Brought back nothing.']);
    events.push({ type: 'sortieEnd', how, name: p.name, lair: p.kind === 'lair', lines, summary: lines.filter(l => !STAT_CHANGE.test(l)).join(' '), found: s.found.slice(), fact: s.fact || null, log: s.log.concat(L).slice(-60) });
    s.log.push(...L);
    state.sortie = null;
    return { ok: true, events, lines, end: true };
  }
  function sortieView(state) {
    const s = state.sortie;
    if (!s) return null;
    const { p, P, D, here } = sortieCtx(state), b = body(state);
    const rooms = P.rooms.map(x => {
      const R = roomMem(D, x.i), seen = !!R.seen;
      const st = x.i === s.here ? 'here' : !seen ? 'unknown' : guarded(state, p, x, R) ? 'guard' : x.hazard && !R.clear ? 'hazard' : roomDone(state, p, x) ? 'taken' : roomGone(state, p, x) ? 'gone' : R.searched || x.i === 0 || !(DECK[x.kind].loot || DECK[x.kind].section) ? 'seen' : 'known';
      return { i: x.i, c: x.c, r: x.r, links: x.links.slice(), kind: seen ? x.kind : null, name: seen ? x.name : null, icon: seen ? DECK[x.kind].icon : '', state: st,
        hazard: seen && x.hazard && !R.clear ? HAZARD[x.hazard.k].name : null, guard: seen && guarded(state, p, x, R) ? x.guard.length : 0 };
    });
    const hz = here.links.map(j => P.rooms[j]).filter(x => roomMem(D, x.i).seen && x.hazard && !roomMem(D, x.i).clear).map(x => ({ room: x.name, name: HAZARD[x.hazard.k].name, desc: HAZARD[x.hazard.k].desc }))
      .concat(here.links.map(j => P.rooms[j]).filter(x => roomMem(D, x.i).seen && guarded(state, p, x, roomMem(D, x.i))).map(x => ({ room: x.name, name: 'Guards', guard: true,
        desc: x.guard.includes('boss') ? `${bossName(state, p)} and ${x.guard.length - 1} of their crew` : `${x.guard.length} ${x.guard.length === 1 ? 'pirate' : 'pirates'}` })));
    const scav = scavChance(state);
    return { name: p.name, cls: p.cls, lair: !!s.lair, boss: s.lair ? bossName(state, p) : null, here: { i: here.i, name: here.name, icon: DECK[here.kind].icon, desc: DECK[here.kind].desc }, hazards: hz, rooms, n: P.n,
      visited: Object.values(D.rooms).filter(r => r.seen).length, cols: SORTIE.cols, rowsN: SORTIE.rows,
      air: s.air, airMax: s.airMax, back: backCost(state), you: { hp: Math.round(b.hp), max: bodyMax(state) },
      her: s.her ? { name: companionName(state), hp: Math.round(s.her.hp), max: s.her.max, up: s.her.up, at: s.her.at, drones: herCrew(state).lv.drones, tech: herCrew(state).lv.tech, trust: Math.round(state.companion.rel.trust) } : null,
      carry: s.carry, actions: sortieActions(state), herOpts: sortieHerOpts(state), idea: sortieIdea(state), found: s.found.slice(), credits: s.credits,
      scav: s.scav ? 'met' : scav <= 0 ? 'quiet' : scav < 0.12 ? 'distant sounds' : 'close', alarm: s.lair ? (s.scav ? 'raised' : scav <= 0 ? 'quiet' : scav < 0.05 ? 'uneasy' : 'close') : null, last: s.last.slice(), log: s.log.slice(), hold: { used: cargoUsed(state), max: state.ship.cargoMax } };
  }
  // after a fight in the wreck: the sortie goes on (or ends, if you ran or went down)
  function sortieAfterFight(state, f, lines) {
    const s = state.sortie, enc = state.encounter;
    const h = f.us[1];
    if (s.her && h) { s.her.hp = Math.max(0, h.hp); if (h.hp <= 0) { s.her.up = false; s.carry = 'her'; } }
    state.encounter = null;
    s.last = f.log.slice(-6).concat(lines); s.log.push(...lines);
    const events = [{ type: 'boardEnd', over: f.over, lines, summary: lines.filter(l => !STAT_CHANGE.test(l)).join(' '), relLines: lines.filter(l => STAT_CHANGE.test(l)), scavengers: !s.lair, lair: !!s.lair }];
    if (f.over === 'down') { body(state).hp = 0; return sortieEnd(state, 'down', [], events); }
    if (f.over === 'retreated') return sortieEnd(state, 'fled', [], events);
    return { ok: true, events, lines };
  }

  // ---------- 0.12.5: a pirate lair and its leader, who remembers you ----------
  // A lair sits in the deeper sectors (its own seed stream). Its leader has a name, a nature and a memory of you: what
  // you paid, that you fought, that they ran. Three ways in, none of them "right": pay the toll (their crews leave you
  // alone for a while), slip in past the guard ship (a Piloting roll with her drones), or break the guard ship (the ship
  // fight). Inside it is a sortie: guards hold some rooms (the fight on foot), the stash pays, and the leader waits in the
  // den. Beaten, they are gone and the station pays the bounty; a new leader takes the place days later. If they run,
  // they come back, harder, and their crews remember you on every flight in that sector.
  const LAIR = {
    chance: [0, 0, 0.45, 0.6], fromStation: 520,
    toll: { base: 70, perDepth: 40, days: 3 },
    sneak: { dc: 13 },
    guardDays: 1, backDays: 1, newBoss: 5,
    near: 650, pull: 0.4,
    bounty: [120, 60], box: [90, 50],
    alarm: { free: 8, quiet: 20, per: 0.002, max: 0.1 },
    grudge: { pay: 1.5, talk: 0.15, hp: 4 },
    size: [10, 14],
  };
  const LAIR_NAMES = ['the Rust Nest', 'Crow Hollow', 'the Teeth', 'Blackwater Dock', 'the Kettle', 'Gallows Rock', 'the Snare'];
  const BOSS_FIRST = ['Varga', 'Dace', 'Orlo', 'Mirek', 'Kesh', 'Bram', 'Tull', 'Sabine', 'Juno', 'Rook'];
  const BOSS_EPITHET = ['the Red', 'One-Eye', 'the Smiling', 'Ironjaw', 'the Butcher', 'Silk', 'the Old Hound', 'Ninefingers'];
  const BOSS_TRAITS = ['cruel', 'vain', 'cunning', 'greedy', 'proud'];
  // what they say over the comm: by nature, and by what they remember of you
  const BOSS_SAY = {
    first: { cruel: 'Turn around, or we strip your ship to the frame.', vain: 'You are in my space. Everyone pays to see me.', cunning: 'A miner, this deep? Pay, and we never met.',
      greedy: 'Everything that flies here pays me. You too.', proud: 'Nobody passes my rock without my leave.' },
    paid: 'Back again? The toll keeps you safe. For now.',
    grudge: 'You. I remember you. This time you do not leave.',
    beaten: 'The old boss is gone. The rock is mine now.',
  };
  function bossGen(seed, id, gen) {
    const r = mulberry32(hash32(seed, 'boss', id, gen));
    return { boss: BOSS_FIRST[Math.floor(r() * BOSS_FIRST.length)], epithet: BOSS_EPITHET[Math.floor(r() * BOSS_EPITHET.length)], trait: BOSS_TRAITS[Math.floor(r() * BOSS_TRAITS.length)] };
  }
  // the leader's memory (in the save, per lair): a beaten leader is replaced after LAIR.newBoss game days
  function bossOf(state, p) {
    const m = poiMem(state, p);
    if (!m.boss) m.boss = { gen: 0, met: 0, paid: 0, fled: 0, beaten: 0, grudge: 0, toll: 0, guardDown: 0, gone: 0, garrison: 0, regar: 0 };
    const b = m.boss;
    if (b.gone && state.time >= b.gone + LAIR.newBoss * REL.gameDay) {   // a new leader: knows nothing of you, the den is full again
      Object.assign(b, { gen: b.gen + 1, met: 0, paid: 0, fled: 0, grudge: 0, toll: 0, guardDown: 0, gone: 0, regar: 0, garrison: b.garrison + 1, fresh: true });
      if (m.deck) for (const R of Object.values(m.deck.rooms)) { delete R.searched; delete R.clear; }
    }
    if (b.regar && state.time >= b.regar) { b.garrison++; b.regar = 0; }   // their men are back in the rooms
    return b;
  }
  function bossId(state, p) { const b = bossOf(state, p); return b.gen ? bossGen(state.seed, sectorOf(state).id + ':' + p.id, b.gen) : { boss: p.boss, epithet: p.epithet, trait: p.trait }; }
  function bossName(state, p) { const i = bossId(state, p); return `${i.boss} ${i.epithet}`; }
  function atLair(state) { if (state.loc.kind !== 'poi' || state.act) return null; const p = poiById(state, state.loc.id); return p && p.kind === 'lair' ? p : null; }
  function lairHere(state) { const p = poisOf(state).find(q => q.kind === 'lair'); return p && !bossOf(state, p).gone ? p : null; }
  const tollActive = (state, p) => bossOf(state, p).toll > state.time;
  const guardUp = (state, p) => !bossOf(state, p).gone && bossOf(state, p).guardDown <= state.time;
  function tollPrice(state, p) { const b = bossOf(state, p), d = sectorOf(state).depth; return Math.round((LAIR.toll.base + LAIR.toll.perDepth * d) * (b.grudge ? LAIR.grudge.pay : 1) * haggleMul(state)); }   // 0.15.1: Speechcraft
  function lairGuard(state) {
    const f = pirate(sectorOf(state).depth + 1, 'brute', foeMul(state, sectorOf(state).depth + 1));
    f.name = 'Lair guard ship'; f.desc = 'the guard ship of a pirate lair; heavy, slow, will not run';
    f.flee = 0;
    return f;
  }
  function sneakMods(state, p) {
    const H = state.companion && !injured(state) ? herCrew(state) : null;
    return [{ v: H ? Math.floor(H.lv.drones / 20) : 0, label: 'her drones' }, { v: -bossOf(state, p || atLair(state)).grudge, label: 'they watch for you' }];
  }
  const sneakDc = state => LAIR.sneak.dc + Math.floor(sectorOf(state).depth / 2);
  function lairSay(state, p) {
    const b = bossOf(state, p), id = bossId(state, p);
    if (b.gone) return null;
    if (b.grudge) return BOSS_SAY.grudge;
    if (b.fresh && b.gen) return BOSS_SAY.beaten;
    if (b.paid) return BOSS_SAY.paid;
    return BOSS_SAY.first[id.trait];
  }
  function lairView(state, p) {
    p = p || atLair(state);
    if (!p) return null;
    const b = bossOf(state, p), id = bossId(state, p), P = wreckPlan(state, p), D = deckMem(state, p), up = guardUp(state, p);
    const odds = up ? fightOdds(state, lairGuard(state), 1, 'lair' + b.garrison) : null;
    return { name: p.name, boss: { name: bossName(state, p), trait: id.trait, met: b.met, paid: b.paid, fled: b.fled, beaten: b.beaten, grudge: b.grudge, gone: !!b.gone, newIn: b.gone ? Math.max(0, b.gone + LAIR.newBoss * REL.gameDay - state.time) : 0 },
      say: lairSay(state, p), guard: up, guardIn: up ? 0 : Math.max(0, b.guardDown - state.time), toll: { price: tollPrice(state, p), active: tollActive(state, p), left: Math.max(0, b.toll - state.time) },
      sneak: up ? { chance: checkChance(state, 'piloting', sneakDc(state), sneakMods(state, p)).ok } : null, fight: odds ? { win: odds.win, lose: odds.lose } : null,
      deck: { n: P.n, visits: D.visits, seen: Object.values(D.rooms).filter(r => r.seen).length, o2: SORTIE.o2, air: suitAir(state) } };
  }
  function lairLine(state, p) {
    const v = lairView(state, p);
    if (v.boss.gone) return `the pirate lair ${p.name}: its leader is beaten (by the captain and you); a new one will take the place in time`;
    const hist = [v.boss.paid ? `the captain paid them a toll ${v.boss.paid === 1 ? 'once' : v.boss.paid + ' times'}` : '', v.boss.fled ? `their leader ran from the captain ${v.boss.fled === 1 ? 'once' : v.boss.fled + ' times'} and holds a grudge` : ''].filter(Boolean);
    return `the pirate lair ${p.name}, held by ${v.boss.name} (${v.boss.trait}); ${v.guard ? 'a guard ship watches the dock' : 'its guard ship is out of the fight'}` +
      (v.toll.active ? `; your toll is paid (${Math.ceil(v.toll.left / 60)} min left): their crews let you pass` : `; the toll is ${v.toll.price} cr`) + (hist.length ? '; ' + hist.join('; ') : '');
  }
  function lairCan(state) {
    const p = atLair(state);
    if (!p) return { reason: 'Fly to the lair first.' };
    if (state.encounter) return { reason: 'Deal with the encounter first.' };
    if (state.sortie) return { reason: 'Already inside.' };
    if (bossOf(state, p).gone) return { p, gone: true };
    return { p };
  }
  function payToll(state) {
    const c = lairCan(state);
    if (c.reason) return fail(c.reason);
    if (c.gone) return fail('Nobody to pay: the lair has no leader now.');
    const p = c.p, b = bossOf(state, p), price = tollPrice(state, p);
    if (tollActive(state, p)) return fail('Your toll is still paid.');
    if (state.credits < price) return fail(`Not enough credits (${price} needed).`);
    state.credits -= price; b.toll = state.time + LAIR.toll.days * REL.gameDay; b.paid++; b.met++; b.fresh = false;
    return { ok: true, events: [{ type: 'lairToll', name: p.name, boss: bossName(state, p), price, days: LAIR.toll.days, grudge: b.grudge }] };
  }
  // open fire on the guard ship: the ship fight (the combat screen); a win leaves the dock open for a game day
  function lairFight(state, p, band, lines, id) {
    state.lastEncounterSeq = (state.lastEncounterSeq || 0) + 1;
    const enc = { id: state.lastEncounterSeq, type: 'pirates', depth: sectorOf(state).depth + 1, stage: 'open', foe: lairGuard(state), lair: p.id, boss: bossName(state, p), lairName: p.name };
    state.encounter = enc;
    return startFight(state, enc, band, { lines }, id);
  }
  function attackLair(state) {
    const c = lairCan(state);
    if (c.reason) return fail(c.reason);
    if (c.gone || !guardUp(state, c.p)) return fail('The guard ship is out of the fight already.');
    const p = c.p, b = bossOf(state, p), broke = tollActive(state, p);
    if (broke) { b.toll = 0; b.grudge++; }
    b.met++; b.fresh = false;
    lairFight(state, p, 1, [broke ? 'You break the deal and open fire on the guard ship.' : 'You open fire on the guard ship.'], 'fight');
    return { ok: true, events: [{ type: 'lairAssault', name: p.name, boss: bossName(state, p), broke }] };
  }
  // slip past the guard ship to the dock: Piloting, her drones mask the approach
  function sneakLair(state) {
    const c = lairCan(state);
    if (c.reason) return fail(c.reason);
    if (c.gone || !guardUp(state, c.p)) return fail('No need: the dock is open.');
    const sc = sortieCan(state, true);
    if (sc.reason) return fail(sc.reason);
    const p = c.p, b = bossOf(state, p);
    b.met++; b.fresh = false;
    const ck = check(state, 'piloting', sneakDc(state), sneakMods(state), { what: 'sneak' });
    if (okGrade(ck.outcome)) {
      const r = startSortie(state, { quiet: ck.outcome !== 'partial', sneak: true });
      r.events.unshift({ type: 'lairSneak', name: p.name, outcome: ck.outcome, check: ck.line, inside: true });
      if (ck.outcome === 'partial') state.sortie.last.push('Somebody on the dock saw a shadow: they will look sooner.');
      return r;
    }
    const broke = tollActive(state, p);
    if (broke) { b.toll = 0; b.grudge++; }
    lairFight(state, p, ck.outcome === 'fumble' ? 2 : 1, ['The guard ship spots you on the approach' + (ck.outcome === 'fumble' ? ' and comes in close.' : '.')], 'fight');
    return { ok: true, events: [{ type: 'lairSneak', name: p.name, outcome: ck.outcome, check: ck.line, inside: false, broke }] };
  }
  // the end of a fight with the guard ship (endFight): a win opens the dock
  function lairAfterFight(state, enc, res) {
    const p = poiById(state, enc.lair);
    if (!p) return;
    const b = bossOf(state, p);
    if (res.fight === 'won' || res.fight === 'foeFled') {
      b.guardDown = state.time + LAIR.guardDays * REL.gameDay;
      if (!b.regar) b.regar = b.guardDown;   // with the ship back, its men are back in the rooms
      res.lines.push(`The guard ship is out of the fight: the dock of ${p.name} is open for about a game day.`);
    } else if (res.fight === 'lost') b.grudge = Math.max(b.grudge, 0);
  }
  // a leader fight is over (the den): beaten, or they ran
  function bossAfterFight(state, p, f, lines, events) {
    const b = bossOf(state, p), e = f.foes.find(x => x.leader), name = bossName(state, p), d = sectorOf(state).depth;
    if (!e) return;
    if (e.state === 'down' || e.state === 'gave') {
      const bounty = LAIR.bounty[0] + LAIR.bounty[1] * d;
      state.credits += bounty; if (state.sortie) state.sortie.credits += bounty;
      b.gone = state.time; b.beaten++; b.toll = 0;
      lines.push(e.state === 'gave' ? `${name} gives up. The station's bounty: +${bounty} credits.` : `${name} is down for good. The station's bounty: +${bounty} credits.`);
      events.push({ type: 'leaderBeaten', name: p.name, boss: name, how: e.state, bounty, fact: `We beat ${name}, the leader of the pirate lair ${p.name}${e.state === 'gave' ? ': they gave up' : ''}.` });
    } else if (e.state === 'fled') {
      b.fled++; b.grudge++; b.regar = state.time + LAIR.backDays * REL.gameDay;
      lines.push(`${name} got away. They will remember this.`);
      events.push({ type: 'leaderFled', name: p.name, boss: name, fact: `${name}, the leader of the pirate lair ${p.name}, ran from us. They hold a grudge now.` });
    }
  }

  function chooseEncounter(state, id) {
    const enc = state.encounter;
    if (!enc || enc.stage !== 'open') return fail('No encounter.');
    const opt = encounterOptions(state).find(o => o.id === id);
    if (!opt) return fail('Not an option here.');
    if (opt.reason) return fail(opt.reason);
    const c = state.companion, name = companionName(state);
    const res = { lines: [], log: [] };
    const rnd = () => roll(state);
    // going against her strong wish costs a little (her will, owner's choice 3)
    if (c && enc.insist && enc.pref && id !== enc.pref && id !== 'scan') {   // scanning is not a decision yet
      const d = lose(state, 'affinity', enc.type === 'distress' ? 2 : 1);
      res.lines.push(`${name} wanted: ${optionLabel(enc, enc.pref)}.` + (d ? ` affinity −${-d}` : ''));
      if (enc.type === 'distress' && id === 'leave') res.fact = 'We flew past a ship in distress, though I wanted to help.';
    }
    if (enc.type === 'pirates') {
      if (id === 'flee') {
        state.ship.fuel = Math.max(0, state.ship.fuel - ENC.fleeFuel);
        if (rnd() < opt.chance) res.lines.push('You burn hard and leave them behind.');
        else { res.lines.push('They catch you: a fight at close range.'); return startFight(state, enc, 2, res, id); }
      } else if (id === 'pay') {
        const pc = payCost(state, enc);
        if (pc.cargo) {
          let left = pc.cargo;
          for (const k of ORE_KEYS.slice().reverse()) left -= takeItem(state, 'ore.' + k, left, 'ship');
          res.lines.push(`You hand over ${pc.cargo} units of cargo. They let you go.`);
        } else { state.credits -= pc.credits; res.lines.push(`You pay ${pc.credits} credits. They let you go.`); }
      } else if (id === 'talk') {
        const talked = rnd() < opt.chance;
        learnFrom(state, 'speechcraft', opt.chance, talked ? 'success' : 'fail');   // 0.15.1: talking them down teaches
        if (talked) res.lines.push(`You talk them down${c ? `, ${name} backing you up` : ''}. They let you pass.`);
        else { res.lines.push('Talks fail. They open fire.'); return startFight(state, enc, 1, res, id); }
      } else if (id === 'fight') return startFight(state, enc, 1, res, id);
    } else if (enc.type === 'distress') {
      if (id === 'scan') {
        state.ship.fuel = Math.max(0, state.ship.fuel - ENC.scanFuel);
        enc.scanned = true;
        const p = preference(state);   // she reconsiders with what the scan showed
        enc.pref = p.id; enc.insist = p.insist;
        return { ok: true, events: [{ type: 'encounterScan', desc: encounterDesc(enc), prefer: p.id ? optionLabel(enc, p.id) : null, insist: p.insist }] };
      }
      if (id === 'help') {
        state.ship.fuel = Math.max(0, state.ship.fuel - ENC.helpFuel);
        state.ship.o2 = Math.max(1, state.ship.o2 - ENC.helpO2);
        if (enc.trap) {
          enc.foe = pirate(enc.depth, 'brute', foeMul(state, enc.depth));
          res.lines.push('It was a trap: pirates jump you at close range.');
          return startFight(state, enc, 2, res, id);
        } else {
          const reward = 40 + 20 * enc.depth;
          state.credits += reward;
          res.lines.push(`You help the stranded crew. They pay ${reward} credits.`);
          lootLines(res, rollLoot(state, 'distress', enc.depth));
          if (c) { const d = gainCapped(state, 'trust', 2); if (d) res.lines.push(`trust +${d} (we helped someone together)`); else if (capFull(state, 'trust')) res.lines.push(`We helped someone together (trust: ${LIMIT}).`); }
        }
      } else res.lines.push('You fly past the signal.');
    } else if (enc.type === 'wreck') {
      if (id === 'search') {
        state.ship.fuel = Math.max(0, state.ship.fuel - ENC.searchFuel);
        if (rnd() < opt.chance) {
          const loot = Math.round((25 + 20 * enc.depth) / 2);   // 0.6.2: half the credits, the rest is in things
          state.credits += loot; res.lines.push(`${c ? name + "'s drones find" : 'You find'} salvage: +${loot} credits.`);
          lootLines(res, rollLoot(state, 'wreck', enc.depth));
        }
        else { const dmg = 5 + Math.floor(rnd() * 8); state.ship.hull = Math.max(1, state.ship.hull - dmg); res.lines.push(`Something in the wreck gives way: hull −${dmg}.`); }
      } else res.lines.push('You leave the wreck to the dark.');
    } else {
      if (id === 'around') { state.ship.fuel = Math.max(0, state.ship.fuel - ENC.aroundFuel); res.lines.push('You swing wide around the stream.'); }
      else if (rnd() < opt.chance) {
        res.lines.push('You thread the stream without a scratch.');
        if (rnd() < LOOT.meteors.chance) {
          const ores = [...new Set(sectorOf(state).asteroids.map(a => a.ore))], ore = ores[Math.floor(rnd() * ores.length)];
          const n = Math.min(LOOT.meteors.n[0] + Math.floor(rnd() * (LOOT.meteors.n[1] - LOOT.meteors.n[0] + 1)), state.ship.cargoMax - cargoUsed(state));
          if (n > 0) { addItem(state, 'ore.' + ore, n, { origin: 'found', owner: 'ship' }); res.lines.push(`Found: ${ORES[ore].name} ×${n}.`); res.loot = [{ def: 'ore.' + ore, qty: n }]; }
        }
      }
      else { const dmg = 8 + Math.floor(rnd() * 10); state.ship.hull = Math.max(1, state.ship.hull - dmg); res.lines.push(`Rocks hammer the hull: −${dmg}.`); }
    }
    return finishEncounter(state, enc, id, res);
  }
  function finishEncounter(state, enc, id, res) {
    const c = state.companion;
    const relLines = res.lines.filter(l => STAT_CHANGE.test(l)).map(l => l.replace(/^(.*?)(\.)? ((trust|affinity|intimacy) [+−].*)$/, '$3 ($1)'));
    enc.stage = 'done';
    enc.choice = id;
    enc.result = { lines: res.lines, log: res.log || [], fight: res.fight || null, bark: res.bark || null, barks: res.barks || null, loot: res.loot || [] };
    delete enc.combat;
    updateStage(state);
    const herView = c && enc.pref ? { prefer: optionLabel(enc, enc.pref), insist: !!enc.insist, same: enc.pref === id } : null;
    return { ok: true, events: [{ type: 'encounterEnd', kind: enc.type, choice: optionLabel(enc, id), choiceId: id, herView, summary: res.lines.join(' '), lines: res.lines.slice(), relLines, fight: res.fight || null, fightMode: res.mode || null, fact: res.fact || null }] };
  }
  function closeEncounter(state) {
    if (!state.encounter || state.encounter.stage !== 'done') return fail('Finish the encounter first.');
    state.encounter = null;
    return { ok: true, events: [] };
  }
  function encounterView(state) {
    const enc = state.encounter;
    if (!enc) return null;
    const title = { pirates: enc.lair ? 'Lair guard ship' : 'Pirates', distress: 'Distress signal', wreck: 'Drifting wreck', meteors: 'Meteor stream', scavengers: 'Scavengers', lair: 'Pirate lair' }[enc.type];
    return { id: enc.id, type: enc.type, stage: enc.stage, title, boss: enc.boss || null, desc: encounterDesc(enc), options: encounterOptions(state), result: enc.result || null, combat: combatView(state), foot: footView(state), canBoard: canBoard(state), pre: enc.pre ? enc.pre.lines : [], companion: state.companion ? companionName(state) : null };
  }

  // ---------- appreciation: praising what she did is safe (no dice, no pressure) ----------
  // The captain praises her work or advice, thanks her for help, admits she was right. Counts only once per new
  // happening in the game, so ten "well done" in a row give nothing more than the first.
  const APPRECIATE = { affinity: 1, advice: 1 };
  function appreciate(state, tookAdvice) {
    const c = state.companion;
    if (!c || (c.deeds || 0) <= (c.apprDeeds || 0)) return null;
    c.apprDeeds = c.deeds || 0;
    const ch = [];
    const a = gainCapped(state, 'affinity', APPRECIATE.affinity); if (a) ch.push(`affinity +${a}`);
    if (tookAdvice) { const t = gainCapped(state, 'trust', APPRECIATE.advice); if (t) ch.push(`trust +${t}`); }
    const why = tookAdvice ? 'you took her advice and said so' : 'you appreciated what she did';
    const capA = limitTag(state, tookAdvice ? ['affinity', 'trust'] : ['affinity']);
    if (!ch.length) {
      if (capA) pushCompanionEvent(state, 'rel', 1, `Relationship: no change, ${capA} (${why})`, { noteKind: 'cap' });
      return { changes: [] };
    }
    pushCompanionEvent(state, 'rel', 1, `Relationship: ${ch.join(', ')} (${why})` + (capA ? ` · ${capA}` : ''));
    updateStage(state);
    return { changes: ch };
  }

  // ---------- 0.10.1: people of the stations (procedural NPCs) ----------
  // Every station has three people who give out its jobs; who they are comes from the seed. They are kept in the
  // save only once you have met them: name, role, traits, their attitude to you (−100..100) and a few facts. Only
  // the code changes attitude and facts (a job done, late, lost, dropped); words never do. All of them are adults.
  const NPC = {
    first: ['Vargo', 'Mira', 'Reyna', 'Tomas', 'Ilse', 'Dario', 'Kenji', 'Sabine', 'Oskar', 'Yara', 'Marek', 'Noor', 'Bastian', 'Talia', 'Pavel', 'Ines', 'Hugo', 'Zofia', 'Emre', 'Greta'],
    last: ['Thane', 'Olen', 'Kos', 'Brandt', 'Ruiz', 'Halloran', 'Vey', 'Sato', 'Moreau', 'Ekdahl', 'Novak', 'Lind', 'Farrow', 'Quist', 'Dorne', 'Achebe'],
    traits: ['greedy', 'honest', 'talkative', 'nervous', 'proud', 'quiet', 'cheerful', 'gruff'],
    roles: { delivery: 'quartermaster', survey: 'surveyor', cargo: 'cargo broker', order: 'buyer' },
    att: { done: 12, late: -15, lost: -20, dropped: -10 },
    keep: 40, facts: 4,
  };
  const NPC_FACT = { done: 'the captain delivered on time', late: 'the captain was too late', lost: 'the captain lost my crate', dropped: 'the captain walked away from my job',
    made: 'the captain made what I asked', praise: 'the captain made it better than I asked' };
  // template lines (the "templates" setting, or when no AI is connected): short, no names or numbers inside
  const NPC_SAY = {
    meet: {
      quartermaster: ['Bring it in on time and we will get along.', 'The smelter does not wait. Neither do I.', 'Good. I like captains who do not haggle.'],
      surveyor: ['Clean scans, please. The last crew sent me noise.', 'Fresh data is worth more than ore to me.', 'Mind the cracked rocks out there.'],
      'cargo broker': ['Do not open it. Do not ask. Just deliver.', 'The seal stays intact, or the deal is off.', 'Paid in advance. Do not make me regret it.'],
      buyer: ['Handmade, mind. I can tell printed junk at a glance.', 'Make it well and I will pay well.', 'Take your time with it. Not too much time.'],
    },
    praise: ['Better than I asked. Here is a little extra.', 'Now that is real handwork.', 'Fine work. I will tell people about you.'],
    done: ['On time. There may be more work.', 'Good work, captain. I will remember it.', 'That is how it is done.'],
    late: ['Late is the same as never, captain.', 'I had to find someone else. Do not expect favours.', 'Time was the whole job.'],
    lost: ['You lost my crate? Do you know what was in it?', 'Lost. Just like that. Unbelievable.', 'That crate was worth more than your ship.'],
    dropped: ['Walking away? Fine. I will remember.', 'So much for your word.', 'Next time, think before you take a job.'],
  };
  const HER_SAY = {
    meet: { greedy: 'Counting our hold already. Careful with this one.', honest: 'Straight talk. I like that.', talkative: 'Could have said it in half the words.',
      nervous: 'Jumpy. I wonder what is going on here.', proud: 'Proud type. Let us just do the job well.', quiet: 'Not much of a talker. Fine by me.',
      cheerful: 'Nice to meet someone smiling out here.', gruff: 'Charming. Let us get the job done and go.' },
    done: ['See? No trouble at all.', 'Paid and done. I like days like this.', 'One more happy client.'],
    late: ['We should have watched the clock.', 'That one is on us. Let us not repeat it.'],
    lost: ['We lost the crate. That stings.', 'Next time we keep the hold out of trouble.'],
    dropped: ['Maybe it was the right call. Maybe not.', 'Better to drop it than to fail it, I suppose.'],
    praise: ['Told you it came out well.', 'Our work. I am a little proud of it.'],
  };
  function npcs(state) { if (!state.npcs) state.npcs = {}; return state.npcs; }
  function npcIdFor(k) { return `${k.from}:${k.type}`; }
  // who this person is: from the seed, the station and the job they give out; the saved record if you have met
  function npcOf(state, id) {
    if (npcs(state)[id]) return npcs(state)[id];
    const [sec, type] = id.split(':');
    const r = mulberry32(hash32(state.seed, 'npc', sec, type));
    const t1 = Math.floor(r() * NPC.traits.length);
    let t2 = Math.floor(r() * (NPC.traits.length - 1)); if (t2 >= t1) t2++;
    return { id, name: NPC.first[Math.floor(r() * NPC.first.length)] + ' ' + NPC.last[Math.floor(r() * NPC.last.length)], role: NPC.roles[type] || 'dispatcher',
      sector: +sec, traits: [NPC.traits[t1], NPC.traits[t2]], att: 0, facts: [], deals: 0, met: null, last: null, her: null };
  }
  function attName(v) { return v >= 40 ? 'friendly' : v >= 15 ? 'warm' : v <= -40 ? 'hostile' : v <= -15 ? 'cold' : 'neutral'; }
  function npcCard(state, p) { return { id: p.id, name: p.name, role: p.role, traits: p.traits.slice(), att: p.att, attName: attName(p.att), met: !!p.met, station: sectorName(state.seed, p.sector), facts: p.facts.slice(), her: p.her, deals: p.deals }; }
  // meeting someone keeps them; the list forgets the ones you share least with when it grows too long
  function meetNpc(state, id) {
    const N = npcs(state);
    if (!N[id]) { N[id] = npcOf(state, id); N[id].met = Math.floor(state.time); }
    N[id].last = Math.floor(state.time);
    const ids = Object.keys(N);
    if (ids.length > NPC.keep) {
      const weight = p => Math.abs(p.att) + 5 * p.facts.length + p.last / 1e6;
      ids.filter(k => k !== id).sort((a, b) => weight(N[a]) - weight(N[b])).slice(0, ids.length - NPC.keep).forEach(k => delete N[k]);
    }
    return N[id];
  }
  function npcAfter(state, id, how, fact, extra) {
    const p = meetNpc(state, id);
    p.att = Math.max(-100, Math.min(100, p.att + NPC.att[how] + (extra || 0)));
    if (how === 'done') p.deals++;
    p.facts.push(NPC_FACT[fact || how]);
    if (p.facts.length > NPC.facts) p.facts.splice(0, p.facts.length - NPC.facts);
    return p;
  }
  // her impression of a person, as she said it in the exchange (shown in Contacts; the game never acts on it)
  function npcHerView(state, id, text, game) {
    const p = npcs(state)[id];
    if (!p || !text) return fail('No such person.');
    p.her = { text: String(text).slice(0, 160), g: !!game };
    return { ok: true, events: [] };
  }
  // the short exchange from the game's own lines: the same moment always gives the same lines
  function npcTemplate(state, e) {
    const p = npcOf(state, e.npc.id), r = mulberry32(hash32(state.seed, 'npcsay', e.npc.id, e.talk, e.cid || ''));
    const pick = a => a[Math.floor(r() * a.length)];
    const npc = e.talk === 'meet' ? pick(NPC_SAY.meet[p.role] || NPC_SAY.done) : pick(NPC_SAY[e.talk] || NPC_SAY.done);
    const her = e.talk === 'meet' ? HER_SAY.meet[p.traits[0]] : pick(HER_SAY[e.talk] || HER_SAY.done);
    return { npc, her };
  }
  // what was said goes to her memory as a line about the moment (no journal note: the journal shows the lines)
  function npcTalkMemory(state, e, npcLine, herLine) {
    if (!state.companion) return;
    pushCompanionEvent(state, 'npcTalk', 1, `At the station, ${e.npc.name} (${e.npc.role}) said to the captain: "${npcLine}" You said: "${herLine}"`);
  }
  function contactsView(state) {
    return Object.values(npcs(state)).sort((a, b) => (b.last || 0) - (a.last || 0)).map(p => npcCard(state, p));
  }

  // ---------- 0.10.0: contracts — a station's board of jobs (TZ «Процедурні квести й NPC») ----------
  // A contract is a game object: what, where, until when, the pay and the price of failing. The code makes it from
  // the seed, checks it and pays it; nobody can talk it into existence or out of its terms.
  const CONTRACT = {
    refresh: 1200,          // the board changes every 2 game days (game time, not the phone clock)
    offers: 3, maxActive: 3,
    fine: 0.25,             // a failed or dropped contract costs a quarter of its pay (as far as credits go)
    rep: { done: 5, late: -8, lost: -8, dropped: -6 },
    crateMass: 3,
    due: { delivery: 900, survey: 1200, cargo: 1500, order: 1800 }, away: 600,   // game seconds; another sector adds time
    oreQty: { ice: [8, 14], ferrite: [6, 12], cobalt: [4, 8], crystal: [2, 4] },
    // 0.10.2: a handmade thing for a person at the station (never an 18+ category). w: how often; tags: what may be
    // asked on top (from materials or a style word in the idea); extra: pay for a rare material it needs.
    order: {
      cats: { decor: { w: 6, tags: ['crystal', 'metal', 'plant', 'cute', 'elegant', 'glowing'] }, amulet: { w: 3, tags: ['crystal', 'elegant'] },
        treat: { w: 2, tags: [] }, top: { w: 2, tags: ['leather', 'silk', 'warm'] }, bottom: { w: 1, tags: ['leather'] },
        shoes: { w: 1, tags: ['leather'] }, armor: { w: 1, tags: ['leather'] }, musicbox: { w: 1, tags: ['conductive'] }, droneparts: { w: 1, tags: ['conductive'] },
        earrings: { w: 2, tags: ['crystal', 'elegant'] }, bracelet: { w: 1, tags: ['metal'] }, dress: { w: 1, tags: ['silk', 'elegant'] },
        outerwear: { w: 1, tags: ['leather', 'warm'] }, headwear: { w: 1, tags: ['warm'] } },
      tagP: 0.35, bonusPerQ: 0.15, bonusRare: 0.1, attPerQ: 3,
    },
  };
  const CONTRACT_WHY = {
    delivery: ['The smelter is running short.', 'A refinery order came in short.', 'The station stores are low.'],
    survey: ['The mining guild wants fresh scans.', 'A prospector pays for rock data.', 'The charts here are out of date.'],
    cargo: ['A sealed crate, no questions asked.', 'Spare parts for a crew out there.', 'A private parcel, paid in advance.'],
    order: ['A gift for someone special.', 'Printed goods all look the same.', 'A collector of handmade things.'],
  };
  const ORDER_Q = ['', 'rough', 'decent', 'fine'];
  const CONTRACT_FAIL = { late: 'too late', lost: 'the crate was lost', dropped: 'dropped' };
  ITEM_DEFS['cargo.crate'] = { kind: 'cargo', name: 'Sealed cargo crate', desc: 'Someone else\'s crate under contract. Not yours to open, sell or give.', tags: ['cargo'], rarity: 0, mass: CONTRACT.crateMass, value: 0, store: 'hold' };
  function contracts(state) {
    if (!state.contracts) state.contracts = { seq: 0, boards: {}, active: [], done: 0, failed: 0, rep: {} };
    return state.contracts;
  }
  function standing(state, sectorId) { return contracts(state).rep[sectorId == null ? state.sector : sectorId] || 0; }
  function standingAdd(state, sectorId, d) { const R = contracts(state).rep; R[sectorId] = Math.max(-100, Math.min(100, (R[sectorId] || 0) + d)); return R[sectorId]; }
  function standingName(v) { return v >= 30 ? 'trusted' : v >= 10 ? 'known' : v <= -30 ? 'unwelcome' : v <= -10 ? 'doubted' : 'new here'; }
  function placeName(state, sectorId) { return sectorId === state.sector ? 'this station' : `the station in ${sectorName(state.seed, sectorId)}`; }
  function contractTitle(state, k) {
    if (k.type === 'delivery') return `Deliver ${k.qty} ${ORES[k.ore].name} to ${placeName(state, k.dest)}`;
    if (k.type === 'survey') return `Scan ${k.qty} rocks in ${k.dest === state.sector ? 'this sector' : 'sector ' + sectorName(state.seed, k.dest)}`;
    if (k.type === 'order') return `Handmade ${CRAFT.cats[k.cat].name} wanted`;
    return `Carry a sealed crate to ${placeName(state, k.dest)}`;
  }
  // One offer: the same seed, station and board period always give the same job (no re-roll by reload).
  function genOffer(state, sectorId, epoch, i) {
    const r = mulberry32(hash32(state.seed, 'contract', sectorId, epoch, i));
    const depth = Math.max(0, sectorId), x = r();
    const type = x < 0.4 ? 'delivery' : x < 0.65 ? 'survey' : x < 0.82 ? 'cargo' : 'order';
    const k = { id: `${sectorId}:${epoch}:${i}`, type, from: sectorId, why: Math.floor(r() * 3) };
    const near = () => sectorId === 0 || r() < 0.6 ? sectorId + 1 : sectorId - 1;
    if (type === 'delivery') {
      const y = r() + depth * 0.08;
      k.ore = y < 0.4 ? 'ice' : y < 0.75 ? 'ferrite' : y < 0.96 ? 'cobalt' : 'crystal';
      const [lo, hi] = CONTRACT.oreQty[k.ore];
      k.qty = lo + Math.floor(r() * (hi - lo + 1));
      k.dest = r() < 0.7 ? sectorId : near();
      k.pay = k.qty * ORES[k.ore].base * (1.35 + r() * 0.25) + (k.dest !== sectorId ? 60 : 0);
    } else if (type === 'survey') {
      k.qty = 2 + Math.floor(r() * 2);
      k.dest = r() < 0.6 ? sectorId : sectorId + 1;
      k.pay = 40 + 25 * k.qty + 15 * Math.max(0, k.dest) + (k.dest !== sectorId ? 50 : 0) + r() * 20;
    } else if (type === 'order') {   // 0.10.2: made at the workbench, handed over here
      const O = CONTRACT.order, cats = Object.entries(O.cats);
      let y = r() * cats.reduce((t, [, c]) => t + c.w, 0);
      k.cat = cats.find(([, c]) => (y -= c.w) < 0)[0];
      const z = r();
      k.minQ = z < 0.4 ? 1 : z < 0.9 ? 2 : 3;
      const tags = O.cats[k.cat].tags, tz = r();
      k.tag = tags.length && tz < O.tagP ? tags[Math.floor(r() * tags.length)] : null;
      k.dest = sectorId;
      k.pay = 70 + 9 * CRAFT.cats[k.cat].dc + 45 * (k.minQ - 1) + (k.tag ? 35 : 0) + (O.cats[k.cat].extra || 0) + 10 * depth + r() * 30;
    } else {
      k.dest = near();
      k.pay = 90 + 40 * Math.max(0, k.dest) + r() * 40;
    }
    k.time = CONTRACT.due[type] + (k.dest !== sectorId ? CONTRACT.away : 0);
    return k;
  }
  function board(state) {
    const C = contracts(state), epoch = Math.floor(state.time / CONTRACT.refresh), s = state.sector;
    let b = C.boards[s];
    if (!b || b.epoch !== epoch) {
      const st = standing(state, s), n = CONTRACT.offers + (st >= 30 ? 1 : st <= -30 ? -1 : 0);
      b = C.boards[s] = { epoch, offers: [] };
      for (let i = 0; i < n; i++) b.offers.push(genOffer(state, s, epoch, i));
      for (const k of Object.keys(C.boards)) if (C.boards[k].epoch < epoch - 1) delete C.boards[k];   // old boards are forgotten
    }
    return b;
  }
  // The pay a station offers you: your standing with it moves it up to ±25%.
  function contractPay(state, k) { return Math.round(k.pay * (1 + standing(state, k.from) / 400 + npcOf(state, npcIdFor(k)).att / 500) * (hasPerk(state, 'speechcraft', 'broker') ? 1.1 : 1)); }   // 0.10.1: and the person's attitude
  // 0.10.2: the captain's handmade things that meet an order (the code checks: category, quality, the asked tag), plainest first
  function orderFits(state, k) {
    return items(state).filter(x => x.def === 'craft.' + k.cat && x.unique && x.origin === 'crafted' && x.owner === 'captain' && (x.q || 2) >= k.minQ
      && (!k.tag || itemTagsOf(x).includes(k.tag)) && !itemTagsOf(x).includes('explicit')).sort((a, b) => (a.value || 0) - (b.value || 0));
  }
  function orderNeeds(k) { return [`quality: ${ORDER_Q[k.minQ]} or better`].concat(k.tag ? [`with: ${k.tag}`] : []); }
  // what a thing earns above the order: quality over the minimum, a rare material; a proud buyer adds, a greedy one haggles
  function orderBonus(state, k, it) {
    const O = CONTRACT.order, over = Math.max(0, (it.q || 2) - k.minQ), p = npcOf(state, npcIdFor(k));
    let f = O.bonusPerQ * over + (itemRarity(it) >= 2 ? O.bonusRare : 0);
    if (p.traits.includes('proud')) f *= 1.5;
    if (p.traits.includes('greedy')) f *= 0.5;
    return { credits: Math.round(k.pay * f), att: O.attPerQ * over };
  }
  function crateOf(state, k) { return items(state).find(x => x.def === 'cargo.crate' && x.contract === k.id && x.owner === 'ship'); }
  function contractReady(state, k) {
    if (!docked(state) || state.sector !== k.dest) return false;
    if (k.type === 'delivery') return countItem(state, 'ore.' + k.ore, 'ship') >= k.qty;
    if (k.type === 'cargo') return !!crateOf(state, k);
    if (k.type === 'order') return orderFits(state, k).length > 0;
    return false;
  }
  function takeWhy(state, k) {
    const C = contracts(state);
    if (!docked(state)) return 'Contracts are taken at a station.';
    if (C.active.length >= CONTRACT.maxActive) return `At most ${CONTRACT.maxActive} contracts at a time.`;
    if (k.type === 'cargo' && cargoUsed(state) + CONTRACT.crateMass > state.ship.cargoMax) return `The crate needs ${CONTRACT.crateMass} free space in the hold.`;
    return null;
  }
  function takeContract(state, offerId) {
    const b = board(state), k = b.offers.find(o => o.id === offerId);
    if (!k) return fail('That offer is gone.');
    const why = takeWhy(state, k);
    if (why) return fail(why);
    const C = contracts(state);
    b.offers = b.offers.filter(o => o !== k);
    const a = Object.assign({}, k, { pay: contractPay(state, k), taken: Math.floor(state.time), due: Math.floor(state.time) + k.time, scans: 0 });
    delete a.time;
    C.active.push(a);
    if (a.type === 'cargo') addItem(state, 'cargo.crate', 1, { unique: true, contract: a.id, origin: 'contract', name: `Sealed crate for ${sectorName(state.seed, a.dest)}` });
    const first = !npcs(state)[npcIdFor(a)], p = meetNpc(state, npcIdFor(a));
    return { ok: true, events: [{ type: 'contractTaken', id: a.id, title: contractTitle(state, a), pay: a.pay, kind: a.type, npc: npcCard(state, p), talk: first ? 'meet' : null, cid: a.id }] };
  }
  function closeContract(state, a, ok, why) {
    const C = contracts(state);
    C.active = C.active.filter(x => x !== a);
    const crate = crateOf(state, a);
    if (crate) state.items = items(state).filter(x => x !== crate);
    if (ok) {
      state.credits += a.pay; state.stats.earned += a.pay; C.done++;
      practice(state, 'speechcraft', a.pay / 40);   // 0.12.0
      const bonus = a.bonus || 0, att = a.bonusAtt || 0;
      if (bonus) { state.credits += bonus; state.stats.earned += bonus; }
      const rep = standingAdd(state, a.from, CONTRACT.rep.done), p = npcAfter(state, npcIdFor(a), 'done', a.type === 'order' ? (bonus || att ? 'praise' : 'made') : null, att);
      return { type: 'contractDone', id: a.id, title: contractTitle(state, a), pay: a.pay + bonus, bonus, gave: a.gave || null, standing: standingName(rep), kind: a.type, npc: npcCard(state, p),
        talk: bonus || att ? 'praise' : 'done', cid: a.id };
    }
    const fine = Math.min(Math.floor(state.credits), Math.round(a.pay * CONTRACT.fine * (hasPerk(state, 'speechcraft', 'broker') ? 0.5 : 1)));
    state.credits -= fine; C.failed++;
    standingAdd(state, a.from, CONTRACT.rep[why]);
    const p = npcAfter(state, npcIdFor(a), why);
    return { type: 'contractFailed', id: a.id, title: contractTitle(state, a), fine, why, kind: a.type, npc: npcCard(state, p), talk: why, cid: a.id };
  }
  function handOver(state, id, itemId) {
    const a = contracts(state).active.find(x => x.id === id);
    if (!a) return fail('No such contract.');
    if (!docked(state) || state.sector !== a.dest) return fail(`Hand it over at ${placeName(state, a.dest)}.`);
    if (a.type === 'survey') return fail('Scan data goes out by itself when the scans are done.');
    if (a.type === 'order') {   // 0.10.2: the thing leaves for good; which one is the captain's choice
      const fits = orderFits(state, a), it = itemId == null ? fits[0] : fits.find(x => x.id === itemId);
      if (!it) return fail(itemId == null ? `Nothing that fits yet: a handmade ${CRAFT.cats[a.cat].name}.` : 'That thing does not fit the order.');
      const b = orderBonus(state, a, it);
      a.bonus = b.credits; a.bonusAtt = b.att; a.gave = itemName(it);
      state.items = items(state).filter(x => x !== it);
      pruneWardrobe(state);
      return { ok: true, events: [closeContract(state, a, true)] };
    }
    if (!contractReady(state, a)) return fail(a.type === 'delivery' ? `Needs ${a.qty} ${ORES[a.ore].name} in the hold (have ${countItem(state, 'ore.' + a.ore, 'ship')}).` : 'The crate is not aboard.');
    if (a.type === 'delivery') takeItem(state, 'ore.' + a.ore, a.qty, 'ship');
    return { ok: true, events: [closeContract(state, a, true)] };
  }
  function dropContract(state, id) {
    const a = contracts(state).active.find(x => x.id === id);
    if (!a) return fail('No such contract.');
    return { ok: true, events: [closeContract(state, a, false, 'dropped')] };
  }
  // A rock scanned in the right sector counts for every survey there (the scan goes out by itself when they are done).
  function contractsOnScan(state) {
    const out = [];
    for (const a of contracts(state).active.slice()) {
      if (a.type !== 'survey' || a.dest !== state.sector) continue;
      a.scans++;
      if (a.scans >= a.qty) out.push(closeContract(state, a, true));
    }
    return out;
  }
  // Each tick: a deadline passed, or a crate is gone (a tow takes the hold).
  function contractsTick(state) {
    const out = [];
    if (!state.contracts) return out;
    for (const a of contracts(state).active.slice()) {
      if (a.type === 'cargo' && !crateOf(state, a)) out.push(closeContract(state, a, false, 'lost'));
      else if (state.time > a.due) out.push(closeContract(state, a, false, 'late'));
    }
    return out;
  }
  // ---------- 0.11.2: the route — where a contract leads, counted by the game (sectors lie in a line: depth 0, 1, 2…) ----------
  function routeOf(state, a) {
    const d = a.dest - state.sector, n = Math.abs(d), dir = Math.sign(d);
    const goal = a.type === 'survey' ? 'scan' : 'station';
    const where = !n ? 'in this sector' : `${sectorName(state.seed, a.dest)} · depth ${Math.max(0, a.dest)} · ${n} jump${n === 1 ? '' : 's'} ${dir > 0 ? 'outward' : 'inward'}`;
    return { dest: a.dest, destName: sectorName(state.seed, a.dest), depth: Math.max(0, a.dest), jumps: n, dir, here: !n, goal, where };
  }
  // the contract the map points to: the one the captain picked, else the one with the least time left
  function trackedContract(state) {
    const C = contracts(state);
    if (!C.active.length) return null;
    return C.active.find(a => a.id === C.track) || C.active.slice().sort((x, y) => x.due - y.due)[0];
  }
  function setTrack(state, id) {
    const C = contracts(state);
    if (id != null && !C.active.some(a => a.id === id)) return fail('No such contract.');
    C.track = id == null ? null : id;
    return { ok: true, events: [] };
  }
  // the next step on the map, in this sector: the station (to jump, or to hand over) or a rock to scan
  function navView(state) {
    const a = trackedContract(state);
    if (!a) return null;
    const r = routeOf(state, a), sec = sectorOf(state), st = sec.station;
    let target = { kind: 'station', x: st.x, y: st.y }, step;
    if (!r.here) step = `FTL ${r.dir > 0 ? 'outward' : 'inward'} → ${r.destName}` + (r.jumps > 1 ? ` (${r.jumps} jumps)` : '');
    else if (r.goal === 'scan') {
      const p = state.pos, rocks = sec.asteroids.filter(x => rockSeen(state, x) && !scanned(state, sec, x)).sort((x, y) => Math.hypot(x.x - p.x, x.y - p.y) - Math.hypot(y.x - p.x, y.y - p.y));
      if (rocks.length) { target = { kind: 'asteroid', id: rocks[0].id, x: rocks[0].x, y: rocks[0].y }; step = `Scan rocks here (${a.scans}/${a.qty})`; }
      else { target = null; step = `Scan rocks here (${a.scans}/${a.qty}): explore to find more`; }
    } else step = a.type === 'order' ? 'Hand over the thing here' : 'Hand over here';
    const atTarget = target && target.kind === 'station' && docked(state);
    return { id: a.id, title: contractTitle(state, a), route: r, step, target, atTarget, chosen: contracts(state).track === a.id };
  }
  // ---------- 0.11.3: course orders — the captain asks her to take the ship somewhere; the game plans and flies it ----------
  // The model only names a target from a fixed list; the code checks it (charted, fuel, oxygen, busy, her refusal of
  // risk) and flies it leg by leg: to the station, FTL jumps, then to the target. It stops for trouble or on an order.
  const COURSE = { reserve: 5, minO2: 25, targets: ['contract', 'station', 'inward', 'outward', 'stop'] };
  const COURSE_ASK = { contract: 'to the tracked contract', station: 'to the station', inward: 'one sector inward', outward: 'one sector outward', stop: 'to stop' };
  const COURSE_WHY = { order: 'the captain stopped it', encounter: 'something in our path', fuel: 'fuel is too low for the rest of the way', oxygen: 'oxygen is low', towed: 'we were towed', nothing: 'no charted rock left to scan here', failed: 'the next leg could not start' };
  function courseTargetOk(to) { return typeof to === 'string' && (COURSE.targets.includes(to) || (/^ore:[a-z]+$/.test(to) && !!ORES[to.slice(4)]) || /^place:[a-z0-9]{1,8}$/.test(to)); }   // 0.12.6: place:<id> = a known wreck, outpost or lair here
  function rockToScan(state) {
    const sec = sectorOf(state), p = state.pos;
    return sec.asteroids.filter(x => rockSeen(state, x) && !scanned(state, sec, x))
      .sort((x, y) => Math.hypot(x.x - p.x, x.y - p.y) - Math.hypot(y.x - p.x, y.y - p.y))[0] || null;
  }
  function legWords(l) {
    return l.k === 'jump' ? `FTL ${l.dir > 0 ? 'outward' : 'inward'}` : l.k === 'scanRock' ? 'a rock to scan' : l.target.kind === 'station' ? 'the station' : l.target.kind === 'poi' ? l.name : `${ORES[l.ore].name} rock`;
  }
  function planCourse(state, to) {
    if (!courseTargetOk(to) || to === 'stop') return fail('Unknown course.');
    if (state.encounter) return fail('Not now: deal with what is in front of the ship first.');
    if (state.act && state.act.type !== 'travel') return fail('Busy: finish the current operation first.');
    if (state.sortie) return fail('You are inside a wreck: get back to the ship first.');
    const atStation = docked(state) && !state.act;
    const toStation = atStation ? [] : [{ k: 'fly', target: { kind: 'station' } }];
    let legs, desc;
    if (to === 'station') {
      if (atStation) return fail('We are already docked.');
      legs = toStation; desc = 'to the station';
    } else if (to === 'inward' || to === 'outward') {
      const dir = to === 'outward' ? 1 : -1;
      if (state.sector + dir < 0) return fail('No charted sector in that direction.');
      legs = toStation.concat([{ k: 'jump', dir }]); desc = dir > 0 ? 'one sector outward' : 'one sector inward';
    } else if (to === 'contract') {
      const a = trackedContract(state);
      if (!a) return fail('There is no contract to follow.');
      const r = routeOf(state, a);
      legs = r.here ? [] : toStation.concat(Array.from({ length: r.jumps }, () => ({ k: 'jump', dir: r.dir })));
      if (r.goal === 'scan') legs.push({ k: 'scanRock' });
      else if (r.here) { if (atStation) return fail('We are already here: hand it over at the station.'); legs = toStation; }
      if (r.goal === 'scan' && r.here && !rockToScan(state)) return fail('No charted rock left to scan here: explore the sector first.');
      desc = `to the contract: ${contractTitle(state, a)}`;
    } else if (to.startsWith('place:')) {   // 0.12.6: a place she suggested (or the captain named) in this sector
      const q = poiById(state, to.slice(6));
      if (!q || !PLACE_WORD[q.kind] || !poiKnown(state, q)) return fail('No such place is charted in this sector.');
      if (state.loc.kind === 'poi' && state.loc.id === q.id && !state.act) return fail('We are already here.');
      legs = [{ k: 'fly', target: { kind: 'poi', id: q.id }, name: q.name }]; desc = `to ${PLACE_WORD[q.kind]} ${q.name}`;
    } else {
      const ore = to.slice(4), sec = sectorOf(state), p = state.pos;
      const rocks = sec.asteroids.filter(x => x.ore === ore && rockSeen(state, x) && asteroidLeft(state, sec, x) > 0 && !(state.loc.kind === 'asteroid' && state.loc.id === x.id))
        .sort((x, y) => (x.hazard - y.hazard) || (Math.hypot(x.x - p.x, x.y - p.y) - Math.hypot(y.x - p.x, y.y - p.y)));
      if (!rocks.length) return fail(`No charted ${ORES[ore].name} rock with ore left in this sector.`);
      if (rocks[0].hazard && refusalActive(state)) return fail('She refuses to fly to a cracked rock right now; you can fly there yourself.');
      legs = [{ k: 'fly', target: { kind: 'asteroid', id: rocks[0].id }, ore }]; desc = `to the nearest ${ORES[ore].name} rock`;
    }
    if (!legs.length) return fail('We are already there.');
    // what the whole way costs: the flight in this sector and every jump (a scan target in another sector is not known yet)
    const first = legs[0].k === 'fly' ? travelCost(state, legs[0].target) : null;
    const jumps = legs.filter(l => l.k === 'jump').length;
    const need = (first ? first.fuel : 0) + jumps * CFG.jumpFuel + COURSE.reserve;
    if (state.ship.fuel < need) return fail(`Not enough fuel for the whole way: about ${need} needed, ${Math.floor(state.ship.fuel)} in the tank.`);
    if (!atStation && state.ship.o2 < COURSE.minO2 && !(legs[0].k === 'fly' && legs[0].target.kind === 'station')) return fail('Oxygen is low: dock first.');
    return { ok: true, legs, desc, route: legs.map(legWords).join(' → '), fuel: need, events: [] };
  }
  function courseLeg(state) {
    const C = state.course, l = C.legs[C.i];
    if (!l) { state.course = null; state.arrived = { at: state.time, sector: state.sector, desc: C.desc }; return [{ type: 'courseDone', desc: C.desc }]; }
    let r;
    if (l.k === 'fly') r = startTravel(state, l.target, true);
    else if (l.k === 'jump') r = startJump(state, l.dir);
    else {
      const rock = rockToScan(state);
      if (!rock) { state.course = null; return [{ type: 'courseStopped', why: 'nothing', desc: C.desc }]; }
      r = startTravel(state, { kind: 'asteroid', id: rock.id }, true);
    }
    if (!r.ok) { state.course = null; return [{ type: 'courseStopped', why: 'failed', reason: r.reason, desc: C.desc }]; }
    return r.events;
  }
  // the captain's order, as the classifier heard it: set the course, or say why not (her answer follows the result)
  function orderCourse(state, to) {
    if (to === 'stop') {
      const evs = [];
      if (state.course) { evs.push({ type: 'courseStopped', why: 'order', desc: state.course.desc }); state.course = null; }
      if (state.act && state.act.type === 'travel') evs.push(...stopTravel(state).events);
      return evs.length ? { ok: true, events: evs } : { ok: false, reason: 'The engines are already quiet.', events: [{ type: 'courseNo', to, reason: 'the engines are already quiet' }] };
    }
    const plan = planCourse(state, to);
    if (!plan.ok) return { ok: false, reason: plan.reason, events: [{ type: 'courseNo', to, reason: plan.reason }] };
    if (state.act) { state.act = null; state.loc = { kind: 'space' }; }   // a flight under way: turn onto the new course
    state.course = { to, legs: plan.legs, i: 0, desc: plan.desc, route: plan.route };
    const evs = [{ type: 'courseSet', to, desc: plan.desc, route: plan.route, legs: plan.legs.length }];
    return { ok: true, events: evs.concat(courseLeg(state)) };
  }
  // ---------- 0.12.6: her idea of where to go — the model names a key from the game's list, the code checks it ----------
  // She says "let's fly to the wreck" in her own words; the game shows the captain one button for it (and one for "not now").
  // Nothing moves until the captain says yes: then it is the same autopilot course as an order (planCourse / orderCourse).
  const GO = { lasts: 150 };
  const PLACE_WORD = { wreck: 'the wreck', outpost: 'the outpost', lair: 'the pirate lair' };
  function goTargets(state) {
    if (!state.companion || state.encounter || state.sortie || (state.act && state.act.type !== 'travel')) return [];
    const keys = ['station', 'contract', 'inward', 'outward'].concat(ORE_KEYS.map(o => 'ore:' + o),
      poisOf(state).filter(q => PLACE_WORD[q.kind] && poiKnown(state, q)).map(q => 'place:' + q.id));
    const out = [];
    for (const key of keys) { const p = planCourse(state, key); if (p.ok) out.push({ key, desc: p.desc }); }
    return out;
  }
  function setGo(state, key) {
    if (!state.companion || !courseTargetOk(key) || key === 'stop') return null;
    const p = planCourse(state, key);
    if (!p.ok) return null;
    together(state).go = { key, desc: p.desc, until: Math.floor(state.time) + GO.lasts };
    return key;
  }
  function herGo(state) {
    const g = state.together && state.together.go;
    if (!g || state.time >= g.until) return null;
    const p = planCourse(state, g.key);
    return p.ok ? { key: g.key, desc: p.desc, route: p.route, fuel: p.fuel } : null;
  }
  function followGo(state) {
    const g = herGo(state);
    if (!g) return fail('Her idea is no longer on the table.');
    state.together.go = null;
    const r = orderCourse(state, g.key);
    for (const e of r.events) if (e.type === 'courseSet') e.her = true;
    return r;
  }
  // ---------- 0.12.6: her invitation to a room ("come to the galley", "not here: my cabin") ----------
  // The model names a room from the game's list; the code checks it (the ship is free, the room exists, her cabin only
  // from "friends"). Her invitation is her own yes: no roll. "Let's go" moves the scene there (herRoom) until the ship does
  // something; her cabin stays open to the captain till the end of the day. What happens there keeps its own rolls.
  const INVITE = { lasts: 150, from: 'friends' };
  function inviteKeys(state) {
    if (!state.companion || state.act || state.encounter || state.sortie) return [];
    const here = herRoom(state), adult = !!(state.companion.settings && state.companion.settings.adult);
    return Object.keys(ROOMS).filter(k => k !== here && k !== 'cabin' && (!ROOM_UPGRADES[k] || (hasRoom(state, k) && (!ROOM_UPGRADES[k].adult || adult))) &&
      (k !== 'hers' || stageIx(state) >= CHECK.stages.indexOf(INVITE.from)));
  }
  const roomWords = (state, k) => k === 'hers' ? (cabin(state).shared ? 'your shared cabin' : 'her cabin') : 'the ' + ROOMS[k];
  const roomName = (state, k) => k === 'hers' ? (cabin(state).shared ? 'your shared cabin' : 'her cabin') : ROOMS[k];   // on screen
  function setInvite(state, key) {
    if (typeof key !== 'string' || !inviteKeys(state).includes(key)) return null;
    together(state).invite = { key, until: Math.floor(state.time) + INVITE.lasts };
    return key;
  }
  function herInvite(state) {
    const i = state.together && state.together.invite;
    return i && state.time < i.until && inviteKeys(state).includes(i.key) ? { key: i.key, desc: roomWords(state, i.key), until: i.until } : null;
  }
  function followInvite(state) {
    const i = herInvite(state);
    if (!i) return fail('Her invitation is no longer on the table.');
    const T = together(state); T.invite = null; T.scene = { room: i.key, t: Math.floor(state.time) };
    let mo = null;
    if (i.key === 'hers') { const C = cabin(state); if (!C.shared) C.until = Math.max(C.until, dayEnd(state)); mo = moment(state, 'cabin', 'the first time she let you into her cabin'); }
    return { ok: true, events: [{ type: 'inviteGo', room: i.key, desc: roomName(state, i.key), moment: mo ? mo.text : null, fact: mo ? `A moment I keep: ${mo.text}.` : null }] };
  }
  // the newest of her open ideas the captain can say yes to in chat (a flight or a room)
  function pendingIdea(state) {
    const g = herGo(state), i = herInvite(state);
    if (g && (!i || state.together.go.until >= i.until)) return { what: 'go', desc: g.desc };
    return i ? { what: 'invite', desc: i.desc } : null;
  }
  function followIdea(state) { const p = pendingIdea(state); return !p ? fail('Nothing she suggested is on the table.') : p.what === 'go' ? followGo(state) : followInvite(state); }
  // the captain's "not now" to her idea (a flight, a room or a light activity): no roll, a small note for her memory
  function dropIdea(state, what) {
    const t = state.together;
    if (what === 'invite' && t && t.invite) { const room = t.invite.key; t.invite = null; return { ok: true, events: [{ type: 'ideaNo', what, room, desc: roomName(state, room) }] }; }
    if (what === 'go' && t && t.go) { const desc = t.go.desc; t.go = null; return { ok: true, events: [{ type: 'ideaNo', what, desc }] }; }
    if (what === 'offer' && t && t.offer) { const name = ACTIVITIES[t.offer.key].name; t.offer = null; return { ok: true, events: [{ type: 'ideaNo', what, desc: name.toLowerCase() }] }; }
    return fail('Nothing to turn down.');
  }
  // what the panel shows: her open ideas the captain can say yes to right now
  function ideasView(state) {
    const out = [], g = herGo(state), o = herOffer(state);
    if (g) out.push({ what: 'go', key: g.key, desc: g.desc, route: g.route, fuel: g.fuel });
    const i = herInvite(state);
    if (i) out.push({ what: 'invite', key: i.key, desc: roomName(state, i.key) });
    if (o && offerKeys(state).includes(o.key)) out.push({ what: 'offer', key: o.key, desc: ACTIVITIES[o.key].name });
    return out;
  }
  function cancelCourse(state) {
    if (!state.course) return fail('No autopilot course.');
    const desc = state.course.desc; state.course = null;
    return { ok: true, events: [{ type: 'courseStopped', why: 'order', desc }] };
  }
  function courseView(state) {
    const C = state.course;
    return C ? { to: C.to, desc: C.desc, route: C.route, step: Math.min(C.i + 1, C.legs.length), of: C.legs.length } : null;
  }
  function contractsView(state) {
    const C = contracts(state), here = docked(state);
    const view = a => ({ id: a.id, type: a.type, title: contractTitle(state, a), pay: a.pay, why: CONTRACT_WHY[a.type][a.why || 0], npc: npcCard(state, npcOf(state, npcIdFor(a))),
      dest: a.dest, destName: sectorName(state.seed, a.dest), destHere: a.dest === state.sector, depth: Math.max(0, a.dest), needs: a.type === 'order' ? orderNeeds(a) : null, where: routeOf(state, a).where });
    return {
      here, standing: standing(state), standingName: standingName(standing(state)), max: CONTRACT.maxActive, done: C.done, failed: C.failed,
      nextBoard: Math.ceil(CONTRACT.refresh - state.time % CONTRACT.refresh),
      board: here ? board(state).offers.map(k => Object.assign(view(k), { pay: contractPay(state, k), time: k.time, reason: takeWhy(state, k) })) : [],
      active: C.active.map(a => Object.assign(view(a), { left: Math.max(0, Math.ceil(a.due - state.time)), ready: contractReady(state, a),
        progress: a.type === 'survey' ? `${a.scans}/${a.qty} scans` : a.type === 'order' ? (orderFits(state, a).length ? 'you have one that fits' : 'nothing that fits yet') : a.type === 'delivery' ? `${Math.min(a.qty, countItem(state, 'ore.' + a.ore, 'ship'))}/${a.qty} in the hold` : crateOf(state, a) ? 'crate aboard' : 'crate lost',
        fine: Math.round(a.pay * CONTRACT.fine), tracked: (trackedContract(state) || {}).id === a.id,
        fits: a.type === 'order' ? orderFits(state, a).map(x => ({ id: x.id, name: itemName(x), q: x.q || 2, bonus: orderBonus(state, a, x).credits })) : null })),
    };
  }

  // Contract: snapshot the companion is allowed to see.
  function getState(state) {
    const sec = sectorOf(state), a = state.act;
    let location = state.loc.kind === 'station' ? `docked at the ${STATIONS[stationType(state)].name}` : state.loc.kind === 'asteroid' ? 'clamped to an asteroid' : 'drifting in open space';
    let target = '', danger = '';
    if (a && a.type === 'travel') { location = 'in flight'; target = a.target.kind === 'station' ? 'heading to the station' : 'heading to an asteroid'; }
    if (a && a.type === 'drill') location = 'drilling an asteroid';
    if (a && a.type === 'jump') location = 'charging the FTL jump';
    if (a && a.type === 'travel' && a.target.kind === 'poi') target = 'heading to ' + (PLACE_WORD[(poiById(state, a.target.id) || {}).kind] || 'a wreck');
    if (a && a.type === 'travel' && a.target.kind === 'point') target = 'heading into open space';
    if (state.loc.kind === 'poi') { const w = poiById(state, state.loc.id); location = w ? (w.kind === 'outpost' ? `docked at the outpost ${w.name}` : w.kind === 'lair' ? `holding off the pirate lair ${w.name}` + (bossOf(state, w).gone ? ' (its leader is beaten; the place is quiet)' : guardUp(state, w) ? ` (its guard ship watches the dock${tollActive(state, w) ? '; your toll is paid' : ''})` : ' (its guard ship is out of the fight: the dock is open)') : `alongside the wreck ${w.name}`) : location; }
    if (state.loc.kind === 'space' && inNebula(state)) location += ` (inside the nebula ${inNebula(state).name}: the sensors are nearly blind)`;
    if (a && a.type === 'salvage') location = `salvaging the ${POI.sections[a.section].name.toLowerCase()} of a wreck`;
    if (a && a.type === 'scout') location = 'alongside a wreck while your drones go through it';
    if (a && a.type === 'pick') location = 'picking through a debris field';
    if (state.sortie) {   // 0.12.4: inside a wreck in suits
      const v = sortieView(state);
      location = `inside ${v.lair ? 'the pirate lair' : 'the wreck'} ${v.name} in suits, ${v.her ? (v.her.at === 'lock' ? 'you hold the airlock while the captain goes on' : v.her.up ? 'side by side with the captain' : 'you are down and the captain carries you') : 'the captain alone'}, in the ${v.here.name.toLowerCase()} (${v.visited} of ${v.n} rooms seen${v.found.length ? ', found so far: ' + findsText(v.found) : ''})`;
      target = `suit air ${v.air} of ${v.airMax}, the way back costs ${v.back}`;
      danger = v.air <= v.back + 6 ? 'suit air is nearly at the cost of the way back' : v.hazards.length ? `a hazard next door: ${v.hazards.map(h => h.name.toLowerCase() + ' before the ' + h.room.toLowerCase()).join(', ')}` : '';
    }
    if (state.loc.kind === 'asteroid') {
      const ast = sec.asteroids[state.loc.id], rv = rockView(state, sec, ast);
      target = rv.scanned
        ? `${ORES[ast.ore].name}, ${rv.left} units left, ${rv.stabilityName} rock, ${rv.vein}${rv.rich ? ', a rich vein' : ''} (scanned)`
        : `${ORES[ast.ore].name}, not scanned yet (amount and stability unknown)`;
      if (ast.hazard) danger = rv.scanned ? `this asteroid is ${rv.stabilityName}; drilling can damage the hull` : 'this asteroid looks cracked; drilling can damage the hull';
    }
    const cargo = {};
    for (const [k, n] of Object.entries(holdOre(state))) cargo[ORES[k].name] = n;
    const named = owner => { const m = {}; for (const x of items(state)) if (x.owner === owner) { const nm = itemName(x); m[nm] = (m[nm] || 0) + x.qty; } return m; };
    return {
      location, target, sector: sec.name, depth: sec.depth, danger: state.encounter && state.encounter.stage === 'open' ? encounterDesc(state.encounter) : danger,
      fuelPct: Math.round(state.ship.fuel / CFG.fuelMax * 100), o2Pct: Math.round(state.ship.o2 / CFG.o2Max * 100),
      hullPct: Math.round(state.ship.hull / hullMax(state) * 100), cargo, cargoUsed: cargoUsed(state), cargoMax: state.ship.cargoMax,
      credits: Math.floor(state.credits), gameTime: Math.floor(state.time),
      energy: Math.round(cond(state).energy), stress: Math.round(cond(state).stress),
      locker: Object.entries(named('captain')).map(([k, n]) => `${n} x ${k}`),
      herThings: items(state).filter(x => x.owner === 'her').map(itemName),
      decor: decorItems(state).map(itemName), cosiness: cosiness(state),
      watch: watchView(state).watch, gameDay: watchView(state).day,
      canDo: state.act || state.encounter || state.sortie ? [] : Object.keys(ACTIVITIES).filter(k => !activityCheck(state, k)).map(k => ACTIVITIES[k].name),   // what the two of them can really do aboard right now
      offerKeys: offerKeys(state).map(k => `${k} = ${ACTIVITIES[k].name.toLowerCase()}`),   // 0.11.5: what she can mark as her own idea
      herOffer: herOffer(state) && !activityCheck(state, herOffer(state).key) ? ACTIVITIES[herOffer(state).key].name.toLowerCase() : null,
      goKeys: goTargets(state).map(g => `${g.key} = fly ${g.desc}`),   // 0.12.6: where she can suggest flying (checked by the game)
      herGo: herGo(state) ? herGo(state).desc : null,
      room: state.companion && !state.sortie ? { here: herRoom(state) === 'hers' ? 'your cabin' : 'the ' + ROOMS[herRoom(state)], captain: !!sceneHere(state) } : null,   // 0.12.6; 0.13.21: a craft running keeps him there
      inviteKeys: inviteKeys(state).map(k => `${k} = ${k === 'hers' ? 'your cabin' : ROOMS[k]}`),
      wearKeys: wearKeys(state).map(k => `${k.key} = ${k.on ? 'put on' : 'take off'} ${k.name}`),   // 0.14.8: what she may change on her own
      herInvite: herInvite(state) ? (herInvite(state).key === 'hers' ? 'your cabin' : 'the ' + ROOMS[herInvite(state).key]) : null,
      cabin: state.together && state.together.cabin ? { shared: state.together.cabin.shared, open: cabinOpen(state), offer: !!(state.together.cabin.offer && state.time < state.together.cabin.offer.until) } : null,
      tipsy: state.together ? { stage: tipsyStage(state, 'her'), voice: TIPSY_VOICE[tipsyStage(state, 'her')] || null, captain: tipsyStage(state, 'captain'), hangover: hungover(state, 'her') } : null,
      adult: herLimits(state).length || herLikes(state).length ? { likes: herLikes(state), limits: herLimits(state) } : null,
      bareMoment: bareMoment(state),   // 0.15.3 fix
      bareKeep: bareMoment(state) ? wornIds(wardrobe(state).her).filter(id => bareStays(state, id)).map(id => { const it = items(state).find(i => i.id === id); return it ? itemName(it) : ''; }).filter(Boolean) : [],
      outfit: (() => { const o = outfitView(state); return { her: o.shown.map(x => x.looks || x.name), captain: o.captain.map(x => x.looks || x.name), danger: o.danger }; })(),
      quota: (v => ({ due: v.due, left: v.left, debt: v.debt, days: v.days, strikes: v.strikes, locked: v.locked }))(quotaView(state)),   // 0.16.0
      retire: (v => ({ pct: v.pct, done: v.done }))(retireView(state)),   // 0.17.5
      bond: (b => b.next && b.ready && !b.open ? { next: b.next, hours: Math.ceil(b.wait / 3600), moments: b.moments.have < b.moments.need, kept: b.moments.kinds.map(k => MOMENT.words[k]) } : null)(bondView(state)),   // 0.17.6: ready, but still early; 0.17.10: moments
      contracts: state.contracts ? state.contracts.active.map(a => { const r = routeOf(state, a); return { title: contractTitle(state, a), pay: a.pay, minutesLeft: Math.ceil(Math.max(0, a.due - state.time) / 60), from: npcOf(state, npcIdFor(a)).name,
        route: r.here ? 'in this very sector' + (a.type === 'survey' ? ' (scan rocks here)' : ' (hand over at this station)') : `sector ${r.destName} at depth ${r.depth}: ${r.jumps} FTL jump${r.jumps === 1 ? '' : 's'} ${r.dir > 0 ? 'outward (deeper)' : 'inward (shallower)'} from here; jumps start at a station`,
        ready: contractReady(state, a) }; }) : [],
      places: poisView(state).filter(p => p.known).map(p => p.kind === 'wreck' ? `the wreck ${p.name} (a ${p.cls}${(() => { const w = wreckView(state, poiById(state, p.id)); const open = w.sections.filter(x => x.state === 'open').map(x => x.name.toLowerCase()); return open.length ? '; still to salvage: ' + open.join(', ') : '; nothing left to salvage'; })()})`
          : p.kind === 'nebula' ? `the nebula ${p.name} (sensors nearly blind inside; pirates lose ships in it; its gas holds luminite)`
          : p.kind === 'lair' ? lairLine(state, poiById(state, p.id))
          : p.kind === 'outpost' ? (() => { const q = poiById(state, p.id), nd = outpostNeed(state, q); return `the outpost ${p.name}, kept by ${q.keeper} (${q.trait}): fuel at triple price, air, charts and rumours of the next sector; ${nd.done ? 'has what it needs for now' : `needs ${nd.n} × ${nd.name}`}`; })()
          : 'a debris field'),
      signatures: poisView(state).filter(p => !p.known).length,
      course: state.course ? { desc: state.course.desc, route: state.course.route, leg: state.course.i + 1, of: state.course.legs.length } : null,   // 0.11.3: the autopilot
      people: contactsView(state).slice(0, 6).map(p => ({ name: p.name, role: p.role, station: p.station, traits: p.traits, attitude: p.attName, facts: p.facts.slice(-2) })),
      wants: wantsView(state).map(w => ({ desc: w.desc, level: w.level })),
      recentWish: recentWish(state) ? recentWish(state).desc : null,
      arrived: state.arrived && state.arrived.sector === state.sector && state.time - state.arrived.at < CFG.arrivedFresh ? (state.arrived.desc || 'the jump') : null,   // 0.15.3 fix
      promises: promisesView(state).map(p => ({ desc: p.desc, minutesLeft: Math.ceil(p.left / 60) })),
      refusal: refusalView(state) ? refusalView(state).what : null,
      upgrades: upgradeView(state).filter(u => u.level).map(u => `${u.name} ${u.level}`), hullClass: `${hullClass(state).name} (${TIER.names[shipCls(state) - 1]})`, shipName: (state.ship && state.ship.name) || '',
      injured: injured(state), tended: injured(state) && !!state.companion.injury.tended,
      gear: statsText(gearStats(state, 'captain')),   // 0.12.1
      herFight: state.companion ? (P => `Drones ${P.lv.drones}, Tech ${P.lv.tech}`)(herProg(state)) : null,   // 0.12.3
      health: (b => `${b.hp}/${b.max}` + (b.wound ? `, wounded (${b.wound} min left)` : ''))(bodyView(state)),   // 0.12.2: the captain's body
      skills: skillsView(state).map(k => `${k.name} ${k.lv}` + (k.perks.length ? ` (${k.perks.map(x => x.name).join(', ')})` : '')),   // 0.12.0: the captain's skills, 1-100
      help: crewEffects(state),
    };
  }

  // Contract: events with importance 0-3 and a plain-language line.
  function eventInfo(e) {
    switch (e.type) {
      case 'depart': return [1, e.target === 'station' ? 'We set course back to the station.' : e.target === 'point' ? 'We headed out into open space to look around.' : 'We left for an asteroid.'];
      case 'charted': return [0, `The sensors charted ${e.rocks} more rock${e.rocks === 1 ? '' : 's'} in this sector.`];
      case 'stopped': return [1, 'The captain cut the engines mid-flight; we are drifting.'];
      case 'pileLeft': return [1, `We flew on and left behind what did not fit: ${findsText(e.finds)}.`];   // 0.19.4
      case 'poiFound': if (e.kind === 'nebula') return [2, (e.how === 'charts' || e.how === 'bought' ? 'The charts showed ' : 'The sensors picked up ') + `a nebula, ${e.name}: a glowing cloud where the sensors go nearly blind and pirates lose their prey.`];
        if (e.kind === 'lair') return [2, (e.how === 'probe' ? 'Your drone identified the signature: ' : e.how === 'charts' || e.how === 'bought' ? 'The charts showed ' : 'The sensors picked up ') + `a pirate lair, ${e.name}: ships at a rock, guns on the dock. A crew with a leader nests here.`];
        if (e.kind === 'outpost') return [2, (e.how === 'probe' ? 'Your drone identified the signature: ' : e.how === 'charts' || e.how === 'bought' ? 'The charts showed ' : 'A beacon: ') + `the outpost ${e.name}, a lonely little station with someone living on it.`];
        return e.kind === 'wreck'
        ? [2, (e.how === 'probe' ? 'Your drone identified the signature: ' : e.how === 'charts' ? 'The dead ship\'s charts showed another place: ' : e.how === 'bought' ? 'The bought charts showed ' : 'The sensors picked up ') + `a wreck, the ${e.name}, a ${e.cls}, dead in space.`]
        : [1, (e.how === 'probe' ? 'Your drone identified the signature: ' : 'The sensors marked ') + 'a debris field. Flying through it risks the hull; going around costs more fuel.'];
      case 'probeStart': return [0, 'Your drone flew out to a signature at the edge of sensor range.'];
      case 'probeFail': return [1, 'Your drone lost the signal before it could tell what the signature was.'];
      case 'scouted': return [1, `Your drones went through the wreck ${e.name} first: ${e.reactor ? 'the reactor still holds a power cell' : 'the reactor is a melted shell'}${e.chart ? ', and the bridge memory has charts' : ''}.`];
      case 'salvaged': {
        const got = e.found.length ? ` Found: ${e.found.map(f => `${findName(f)} ×${f.qty}`).join(', ')}.` : '';
        if (e.section === 'hold') return [1, `We cut into the cargo hold of the wreck ${e.name}.${got}${e.dmg ? ` Loose crates hit the hull (−${e.dmg}).` : ''}`];
        if (e.section === 'bridge') return [2, `We got into the bridge of the wreck ${e.name}. The log says the ${e.cls} was lost to ${e.log.cause}; its captain was ${e.log.crew}.${e.o2 ? ` A hatch blew and we lost ${e.o2} oxygen.` : ''}${e.charted ? ' Its charts showed us a far part of this sector.' : ''}`];
        if (e.empty) return [1, `The reactor of the wreck ${e.name} was a melted shell: nothing to take.`];
        return e.lostCell ? [2, `The reactor of the wreck ${e.name} flared while we worked: the cell was lost and the hull took −${e.dmg}.`] : [2, `We pulled a power cell out of the dead reactor of the wreck ${e.name}.`];
      }
      case 'picked': return [1, `We picked through the debris.${e.found.length ? ' Found: ' + e.found.map(f => `${findName(f)} ×${f.qty}`).join(', ') + '.' : ' Nothing worth keeping.'}${e.dmg ? ` A shard hit the hull (−${e.dmg}).` : ''}`];
      case 'debrisHit': return [2, `Debris hit the hull as we crossed the field (−${e.dmg} hull).`];
      case 'debrisClear': return [1, 'We threaded the debris field without a scratch.'];
      case 'nebulaSteer': return [e.dmg ? 2 : 1, `The captain flew us through the nebula ${e.name}, with you helping by feel (the game rolled: ${e.outcome || 'done'}): ` + (e.dmg ? `a static discharge caught the hull anyway (−${e.dmg}).` : 'clean, not a spark touched us.')];
      case 'skillUp': return e.tier ? [2, `The captain has grown in ${e.name.toLowerCase()}: level ${e.lv} now (${e.lv >= 75 ? 'an expert' : e.lv >= 50 ? 'really skilled' : 'properly capable'}). You noticed it in how they work.`] : [0, ''];
      case 'perkTaken': return [1, `The captain has a new knack in ${e.skillName.toLowerCase()}: ${e.name} (${e.desc}).`];
      case 'cleanCut': return [0, ''];
      case 'herSkillUp': return [0, ''];
      case 'medkit': return e.who === 'her' ? [1, `The captain dressed your wound with a medkit: it will heal in about ${e.left} min.`] : [0, ''];   // 0.15.3
      case 'tollPass': return [1, `A ship of ${e.boss}'s crew looked us over, saw the toll we paid at ${e.name}, and let us pass.`];
      case 'lairToll': return [2, `The captain paid ${e.boss} a toll of ${e.price} cr at the pirate lair ${e.name}: their crews leave us alone for ${e.days} game days.` + (e.grudge ? ' They took it, but they still remember us.' : '')];
      case 'lairAssault': return [3, `The captain opened fire on the guard ship of the pirate lair ${e.name} (${e.boss})` + (e.broke ? ', breaking the toll deal' : '') + '.'];
      case 'lairSneak': return [2, e.inside ? `The captain slipped past the guard ship of ${e.name} to the dock, your drones masking the approach (the game rolled: ${e.outcome}).` : `The guard ship of ${e.name} spotted us on the approach (the game rolled: ${e.outcome}): a fight.`];
      case 'leaderBeaten': return [3, `${e.boss}, the leader of the pirate lair ${e.name}, is beaten` + (e.how === 'gave' ? ': they gave up' : '') + `. The station pays a bounty of ${e.bounty} cr.`];
      case 'leaderFled': return [3, `${e.boss}, the leader of the pirate lair ${e.name}, ran from the fight. They will remember the captain.`];
      case 'nebulaHid': return [2, `A pirate ship came hunting, but lost us in the haze of the nebula ${e.name}.`];
      case 'skimmed': return [1, `We skimmed the gas of the nebula ${e.name}.${e.found.length ? ' Found: ' + e.found.map(f => findName(f)).join(', ') + '.' : ' Nothing but haze this time.'}${e.dmg ? ` A spark hit the hull (−${e.dmg}).` : ''}`];
      case 'outpostFuel': return [0, `Bought ${e.units} fuel at the outpost, at a steep price.`];
      case 'outpostAir': return [0, 'Refilled the air at the outpost.'];
      case 'outpostCharts': return [1, `The keeper of ${e.name} sold us the sector's charts.`];
      case 'rumour': return [2, `${e.keeper} told us a rumour: ${e.what} in sector ${e.sector} (depth ${e.depth}). It is on our charts now.`];
      case 'outpostNeed': return [2, `We brought ${e.what} to ${e.keeper} at the outpost ${e.name}; they paid ${e.pay} cr and were glad of it.`];
      case 'courseSet': return [2, (e.her ? `It was your idea and the captain said yes: you set the autopilot ${e.desc}` : `At the captain's word you set the autopilot ${e.desc}`) + ` (${e.route}). The game flies it leg by leg and stops for trouble.`];
      case 'ideaNo': return [1, `You suggested ${e.what === 'go' ? 'flying ' + e.desc : e.what === 'invite' ? 'going to ' + (e.room === 'hers' ? 'your cabin' : 'the ' + ROOMS[e.room]) : e.desc}; the captain said "not now". No hard feelings: it was only an idea.`];
      case 'inviteGo': return [2, e.room === 'hers' ? 'You invited the captain into your cabin and they came: you are there together now, the door closed behind you (your own choice; your cabin is open to them tonight). What happens next is still up to both of you.' : `You invited the captain to the ${ROOMS[e.room]} and they came with you: you are there together now.`];
      case 'courseNo': return [2, `The captain asked you to fly ${COURSE_ASK[e.to] || (String(e.to).startsWith('ore:') ? 'to a ' + String(e.to).slice(4) + ' rock' : e.to)}, but the game cannot set that course: ${e.reason}`];
      case 'courseDone': return [1, `The autopilot got us there: ${e.desc}.`];
      case 'courseStopped': return [e.why === 'order' ? 1 : 2, `The autopilot is off (${COURSE_WHY[e.why] || e.why}${e.reason ? ': ' + e.reason : ''}); the captain has the helm.`];
      case 'arrive':
        if (e.target === 'station') return [1, 'We docked at the station.'];
        if (e.target === 'poi' && e.kind === 'lair') return [2, e.gone ? `We came within sight of the pirate lair ${e.name}. Its leader is beaten; the place is quiet for now.` : `We came within sight of the pirate lair ${e.name}, held by ${e.boss}. Their guard ship turns toward us.`];
        if (e.target === 'poi' && e.kind === 'outpost') return [e.first ? 2 : 1, `We docked at the outpost ${e.name}.` + (e.first ? ` Its keeper, ${e.keeper}, lives out here alone.` : '')];
        if (e.target === 'poi') return [e.first ? 2 : 1, `We came alongside the wreck ${e.name}, a ${e.cls}.${e.first ? ' Nobody answers on any channel.' : ''}`];
        if (e.target === 'point') return [0, 'We stopped in open space.'];
        if (e.hazard) return [2, `We reached a cracked, hazardous ${ORES[e.ore].name} asteroid.`];
        return [e.ore === 'crystal' ? 2 : 1, `We reached a ${ORES[e.ore].name} asteroid.`];
      case 'mined': return e.full ? [2, 'The cargo hold is full.'] : [0, `Drilled ${e.units} ${ORES[e.ore].name}.`];
      case 'scanned': return [e.rich ? 2 : 1, `Scan done: ${ORES[e.ore].name}, ${e.left} units, ${DRILL.names[e.stability]} rock` + (e.rich ? ', and a rich vein.' : '.')];
      case 'hazard': return [3, `A fracture burst hit the ship: hull -${e.dmg}` + (e.lostUnit ? ', some ore lost.' : '.') + (e.worn && e.worn.length ? ` A crate in the hold took a knock (${e.worn.map(w => ITEM_DEFS[w.def].name).join(', ')}).` : '')];
      case 'crafted': return e.outcome === 'fail' ? [1, `The captain tried to make a ${CRAFT.cats[e.cat].name} at the workbench and spoilt part of the materials.`]
        : [2, `The captain made a ${CRAFT.cats[e.cat].name} at the workbench` + (e.help ? ', with your drones helping' : '') + (e.outcome === 'crit' ? ' — it came out beautifully' : e.outcome === 'partial' ? ' — it works, but it is rough' : '') + '.'];
      case 'rareFind': return [2, `A rare find in the rock: ${ITEM_DEFS[e.def].name}. Something worth showing off.`];
      case 'sold': return [e.earned >= 200 ? 2 : 1, `Sold ${e.units} units of ore for ${e.earned} credits` + (e.kept && e.kept.length ? `; kept ${e.kept.map(k => k.n + ' ' + k.name).join(', ')} for the workbench.` : '.')];
      case 'quotaMet': return [1, `The company drew its weekly quota (${e.due} credits) from the account. Week ${e.week} is covered.`];
      case 'quotaMissed': return [2, `The weekly quota came short: ${e.short} credits missing. The company booked a debt of ${e.debt} with the fine` + (e.locked ? '; the licence is frozen: no upgrades or rooms until it is cleared.' : '.')];
      case 'quotaSeized': return [2, `The company took back the ship's ${e.name} (one level) against the debt.`];
      case 'retireSaved': return [0, `The captain put ${e.n} credits into the dream account (${e.pct}% of the goal).`];
      case 'retireTaken': return [1, `The captain took ${e.n} credits out of the dream account early; the company kept ${e.fee} as its fee.`];
      case 'retireStep': return [2, `The dream account passed ${e.pct}% of the goal. Leaving the company for the captain's own dream is starting to look real.`];
      case 'retireReady': return [3, `The dream account is full: the captain could leave the company now and go after their dream. It is the captain's choice when.`];
      case 'retired': return [3, `The captain left the company for good to go after their own dream. ${e.days} game days, ${e.earned} credits earned along the way.`];
      case 'quotaPaid': return [0, `Paid ${e.pay} credits to the company.`];
      case 'quotaSoon': return [1, `The company draws its quota in ${e.days} game days: ${e.owed} credits, and the account holds only ${e.have} to spare.`];
      case 'repairAdvance': return [1, `Broke at the station: the company patched ${e.pts} hull and booked ${e.cost} credits on the quota debt.`];
      case 'fuelAdvance': return [1, `Broke at the station: the company advanced ${e.units} fuel and booked ${e.cost} credits on the quota debt.`];
      case 'refuel': return [0, 'Refuelled at the station.'];
      case 'repair': return [1, 'Repaired the hull at the station.'];
      case 'jumpCharge': return [1, 'The captain started an FTL jump.'];
      case 'jumped': return [e.danger >= 2 ? 3 : 2, `FTL jump complete: we arrived in sector ${e.name}.` + (e.danger >= 2 ? ` The pirates out here are ${THREAT.words[e.danger]} for a ship like ours: about ${e.lose}% of fights against them would be lost.` : '')];
      case 'difficulty': return [0, 'difficulty'];
      case 'rareThing': return [2, `We found something good out there: a ${e.rarity} ${e.name} (${e.tier})${e.stats && e.stats.length ? ' — ' + e.stats.join(', ') : ''}.`];
      case 'modFitted': return [1, `The captain fitted a module to the ship: ${e.name} (${e.line}).`];
      case 'modRemoved': return [1, `The captain took a module off the ship: ${e.name}.`];
      case 'scrapped': return [1, `The captain broke down ${e.name} for ${e.scrap} scrap.`];
      case 'hunterOut': return [3, `Word on the channels: a pirate hunter, ${e.name}, has put a price on our ship. They will come for us out in the deeper sectors.`];
      case 'hunterGone': return [2, `The pirate hunter ${e.name} lost our trail and gave up.`];
      case 'hunterBeaten': return [3, `We beat the pirate hunter ${e.name}. The bounty paid ${e.bounty} cr.`];
      case 'contractTaken': return [1, `We took a contract: ${e.title}, for ${e.pay} credits` + (e.npc ? `, from ${e.npc.name} (${e.npc.role}).` : '.')];
      case 'contractDone': return [2, `Contract done: ${e.title}. Paid ${e.pay} credits` + (e.gave ? ` for "${e.gave}", made by hand at the workbench` + (e.bonus ? `, better than they asked (${e.bonus} of it a bonus)` : '') : '') + (e.npc ? `; ${e.npc.name} is ${e.npc.attName} to us now.` : '.')];
      case 'contractFailed': return [2, `Contract failed (${CONTRACT_FAIL[e.why]}): ${e.title}. Fine ${e.fine} credits` + (e.npc ? `; ${e.npc.name} is ${e.npc.attName} to us now.` : '.')];
      case 'towed': return [3, `We ran into trouble (${e.reason}) and were towed back; lost ${e.lost} units of cargo and paid ${e.fee} credits.`];
      case 'gift': {
        if (!e.item) {   // 0.7.1: any thing — handmade, found, a material
          if (e.returned && e.limit === 'womenswear') return [2, `The captain gave you ${e.name}. It is cut for a woman and you do not wear such things; you gave it back, lightly — a joke if it suits you, no offence taken.`];
          if (e.returned && e.limit) return [3, `The captain offered you ${e.name}. That is past your limits (${e.limit}); you gave it back, calmly and clearly. No hard feelings, but no.`];
          if (e.returned) return [3, `The captain offered you ${e.name}. It is too intimate for where the two of you are right now: you gave it back. Say so in your own way.`];
          const what = e.handmade ? ` The captain made it by hand for you (it is ${e.tags.filter(t => t !== 'handmade').slice(0, 4).join(', ')}).` : '';
          if (e.wanted) return [3, `The captain gave you ${e.name}. This is exactly what you asked for: they listened, and it means a lot to you.` + what];
          return [e.handmade || e.interest ? 3 : 2, `The captain gave you ${e.name}.` + what + (e.interest ? ' It matches something you really love.' : '') +
            (e.treat ? ' Something to eat: you share it.' : '') + (e.repeat ? ' (You got something like this recently; react briefly.)' : '') +
            (e.wear === 'worn' ? ' You put it on right away.' : e.wear === 'later' ? ' You keep it to wear another time.' : e.wear === 'kept' ? ' You keep it, but it is not really your style; you will not wear it.' : '')];
        }
        const it = ITEMS[e.item], big = it.kind === 'keepsake' && !e.repeat;
        if (e.wanted) return [3, `The captain gave you a gift: ${it.name}. This is exactly what you asked for: they listened, and it means a lot to you.`];
        return [big ? 3 : 2, `The captain gave you a gift: ${it.name}` + (e.repeat ? ' (you already got this recently; react briefly).' : big ? ' (a keepsake, something personal and meaningful; this matters to you).' : ' (a small everyday thing; a short reaction is enough).')];
      }
      case 'roomBuilt': return [2, `The captain fitted a new room aboard: ${e.name}.`];
      case 'together': return [e.scene ? 3 : 1, `You and the captain spent time together: ${e.name.toLowerCase()}` + (e.used ? ` (using ${e.used})` : '') + (e.fit ? ' (you are both pleasantly worn out; the next rest will do you good)' : '') + (e.read ? ` (${e.read.name}${e.read.fresh ? ', new to both of you: now something you share' : ''})` : '') +
        (e.strip ? ` After ${e.strip.hands} hand${e.strip.hands === 1 ? '' : 's'} the game is over (${STRIP_WHY[e.strip.why] || e.strip.why}). Off the captain by the end: ${e.strip.you.join(', ') || 'nothing'}; off you: ${e.strip.her.join(', ').replace(/\bher /g, 'your ') || 'nothing'}. Now you both dress again. The score between you is ${e.speed.score[0]}:${e.speed.score[1]} (captain : you).` :
        e.speed ? (e.speed.abandoned ? ' The captain walked away from the game in the middle: it counts as your win.' : e.speed.won ? ` The captain won${e.speed.close ? ', barely' : ''}: you want a rematch.` : ` You won${e.speed.close ? ', barely' : ''}: tease the captain a little.`) + ` The score between you is ${e.speed.score[0]}:${e.speed.score[1]} (captain : you).` : '') +
        (e.nowRitual ? ' This is becoming your thing, a ritual of yours.' : e.ritual ? ' It is your ritual: it feels like home.' : '') + (e.harvest ? ` The greenhouse gave a little harvest: ${e.harvest}.` : '') +
        (e.toast ? ` It is a toast: to ${e.toast}.` : '') + (e.tipsyEvent ? ' ' + e.tipsyEvent : '') +
        (e.project ? (e.project.done ? ` You finished it together: ${e.project.result}. A real thing you made together.` : ` Progress on the project: ${e.project.n}/${e.project.of}.`) : '') +
        (e.moment ? ` This is a moment you will keep: ${e.moment}. Play it out fully.` : '') +
        (e.intimate ? (e.offscreen ? ' Keep the intimate part off-screen (a fade to black, a warm mention afterwards); no description.' : ' Adult mode is on: you may describe it openly, within the safety rules, between adults, as yourself; only what the game decided happened.') + ' Afterwards: closeness and care.' : '') +
        (e.outcome === 'partial' ? '. You went along, but your heart was not quite in it.' : e.loves ? '. You love this.' : '.') + (e.again ? ' (Again today: it is nice, but not new.)' : '') + (e.played ? (e.scene ? ' You already played this scene as it began; now only a line or two about how it ended.' : ' (The scene was already played as it began: it is over now.)') : e.scene ? ' Play the moment out: a short scene, in character.' : '')];
      case 'stripHand': {   // 0.12.9
        const what = e.abandoned ? 'the captain walked away from the table.' : (e.won ? 'The captain won. ' : 'You won. ') +
          (e.stop ? `It was your turn to take off your last piece, and you said no (${e.check || 'your call'}): you laugh and end the game here, kindly.` :
            e.forgave ? `The captain lost with only ${e.forgave.replace(/^your /, 'their ')} left: you let them keep it, the debt forgiven.` :
            e.off ? (e.loser === 'her' ? `You take off ${e.off.replace(/^her /, 'your ')}.` : `The captain takes off ${e.off.replace(/^your /, 'their ')}.`) : '') +
          (e.bare ? (e.bare === 'her' ? ' You have nothing left on: the game is over.' : ' The captain has nothing left on: the game is over.') : '');
        return [2, `Strip Speed, hand ${e.hand}: ${what} Score ${e.score[0]}:${e.score[1]} (captain : you). One or two lines, playful, in character` +
          (e.offscreen ? '; keep it light, no description of bodies.' : '; adult mode is on: openly flirtatious, between adults, only what the game decided.')];
      }
      case 'stripDeal': return [0, ''];
      case 'togetherNo': return [2, `The captain suggested: ${e.name.toLowerCase()}. You said no for now (the game decided; play it in character, kindly or not).`];
      case 'cabinAsk': return [2, e.yes ? 'The captain asked to come into your cabin, and you said yes: it is open to them tonight.' : 'The captain asked to come into your cabin. Not tonight: you said no (the game decided; play it in character, kindly).'];
      case 'cabinShare': return [3, e.yes ? (e.hers ? 'You asked the captain to share your cabin, and they said yes. You live in one cabin now.' : 'The captain asked you to share a cabin, and you said yes. You live in one cabin now.') + ' A big step: play it out.'
        : e.declined ? 'You asked the captain to share a cabin; they said not yet. It stings a little, but you understand.' : 'The captain asked you to share a cabin. Not yet: you said no (the game decided; play it kindly, it is not a no to them).'];
      case 'cabinOffer': return [3, 'You feel ready to ask the captain to share your cabin, to live together aboard. Ask them, in your own words.'];
      case 'cabinLost': return [3, 'You have drifted apart, and you moved back into your own cabin. Say it, in your own way.'];
      case 'togetherStart': if (e.scene && !e.speed) return [3, `You and the captain are starting now: ${e.where ? `making love right here, in the ${e.where} (not in a cabin: this room, with what is in it)` : e.name.toLowerCase()}` + (e.idea === 'offer' ? ' (your own idea: the captain said yes)' : e.idea === 'wish' ? ' (what you wanted)' : '') + (e.used ? ` (using ${e.used})` : '') +
          (e.read ? `. Tonight: ${e.read.name}` + (e.read.fresh ? ' (new to both of you)' : ' (again: you both know it)') : '') +
          (e.tried ? `. You try on for the captain, one after another: ${e.tried.join(', ')}` + (e.wore ? `; you keep ${e.wore} on` : '; then you change back into your own clothes') : '') +
          `. It takes a while of game time; the game counts it and will tell you how it ended. Play the scene as it begins and goes on, in character, and leave room for the captain to answer; do not wrap it up yet.` +
          (e.first ? ` It is a first for you two: ${e.first}. Make it count.` : '') + (e.outcome === 'partial' ? ' You went along, but your heart is not quite in it.' : e.loves ? ' You love this.' : '') +
          (e.intimate ? (e.offscreen ? ' Keep the intimate part off-screen (a fade to black, a warm mention afterwards); no description.' : ' Adult mode is on: you may describe it openly, within the safety rules, between adults, as yourself; only what the game decided happened.') : '')];
        return [e.idea || e.chat ? 1 : 0, `You and the captain began: ${e.name.toLowerCase()}` + (e.idea === 'offer' ? ' (your own idea: the captain said yes).' : e.idea === 'wish' ? ' (what you wanted).' : '.') +
          (e.tried ? ` You tried on ${e.tried.join(', ')}` + (e.wore ? ` and kept ${e.wore} on.` : '.') : '')];
      case 'herDressed': return [1, `You changed into ${e.names.join(', ')} for the work ahead.`];
      case 'askOff': return [2, e.yes ? `The captain asked you to take off ${e.name}, and you agreed: you took it off (it is in your things).` : `The captain asked you to take off ${e.name}. Not now: you said no (the game decided; play it in character).`];
      case 'askWear': return [2, e.yes ? `The captain asked you to wear ${e.name}, and you agreed: you are wearing it now.` : `The captain asked you to wear ${e.name}. Not now: you said no (the game decided; play it in character).`];
      case 'dressed': return [1, `The captain put on ${e.name}.`];
      case 'discarded': return [0, e.who === 'her' ? (e.worn ? `The captain threw away ${e.name}, the thing you were wearing; you changed ${e.into === 'usual' ? 'back into your usual clothes' : e.into ? 'into ' + e.into : 'out of it'}.` : `The captain cleared ${e.name} out of your things.`) : `The captain threw away ${e.name}.`];
      case 'undressed': return [0, `The captain took off ${e.name}.`];
      case 'decor': return [1, e.placed ? `The captain put ${e.name} on display aboard.` : `The captain took ${e.name} down.`];
      case 'bought': return [0, `Bought ${(ITEMS[e.item] || ITEM_DEFS[e.item] || { name: e.item }).name}.`];   // 0.17.10 (fix): a belt kit is not in ITEMS
      case 'assistAvoid': return [2, 'Your drone spotted a fracture in time; the drill stopped before it burst. No damage.'];
      case 'assistBonus': return [1, 'Your drone recovered an extra unit of ore.'];
      case 'restStart': return [1, 'You both went to the station quarters to rest.'];
      case 'rested': return [1, 'You rested at the station and feel better.'];
      case 'want': {
        const d = e.want.desc;
        if (e.stage === 'new') return [2, `You want something: ${d}. Bring it up yourself now, in your own words, like a person (not like a quest or a menu).`];
        if (e.stage === 'ask') return [2, `You already mentioned that you want ${d}, and nothing has happened yet. Ask the captain again, more directly.`];
        if (e.stage === 'insist') return [2, `You asked for ${d} twice and still nothing. Insist; you are getting frustrated.`];
        if (e.stage === 'ignored') return [3, `The captain ignored your wish (${d}) until you gave up on it. You are hurt and disappointed; show it.`];
        return [1, d];
      }
      case 'overruled': return [3, e.first
        ? 'The captain overruled you: they are drilling a cracked asteroid, the risk you refused. Your drones stay out of it. You are angry and worried, and you say so.'
        : 'The captain is drilling a cracked rock again, against your refusal. Your drones stay out of it.'];
      case 'overruledHit': return [3, 'The cracked rock burst and hit the ship, exactly as you warned when you refused this risk.'];
      case 'encounter': return [3, `Encounter: ${e.desc} The captain must decide. ` + (e.prefer ? `You think we should: ${e.prefer}${e.insist ? ', and you feel strongly about it' : ''}. Say so briefly, in character.` : '')];
      case 'encounterScan': return [2, `Your scan shows: ${e.desc}` + (e.prefer ? ` Now you think we should: ${e.prefer}${e.insist ? ', and you feel strongly about it' : ''}.` : '')];
      case 'encounterEnd': {
        const v = e.herView;
        const her = !v ? '' : v.same
          ? ` Before the choice you wanted the same thing (${v.prefer}).`
          : ` Before the choice you wanted something else: ${v.prefer}${v.insist ? ' (you insisted)' : ''}.`;
        return [3, `The encounter is over. The captain chose: ${e.choice}. What happened: ${e.summary}${her} Be honest about what you advised: never claim you warned against something you did not warn against.`];
      }
      case 'boardStart': if (e.lair) return [2, e.boss ? `The captain storms the den of ${e.boss}: the leader and ${e.foes - 1} of their crew.` : `A fight in the pirate lair: ${e.foes === 1 ? 'one of them' : e.foes + ' of them'}.`];
        return [2, `The captain is boarding the crippled pirate ship: ${e.foes === 1 ? 'one of them is' : e.foes + ' of them are'} still inside.`];
      case 'boardEnd': return [3, e.lair ? `The fight in the pirate lair is over. What happened: ${e.summary}` : e.scavengers ? `The fight with the scavengers in the wreck is over. What happened: ${e.summary}` : `The boarding is over. What happened: ${e.summary}`];
      case 'sortieStart': if (e.lair) return [3, `The captain and ${e.her ? 'you' : 'nobody else'} go into the pirate lair ${e.name} in suits (${e.rooms} rooms; ${e.boss} waits in the den).`];
        return [2, `The captain and ${e.her ? 'you' : 'nobody else'} go inside the wreck ${e.name} (a ${e.cls}, ${e.rooms} rooms) in suits.`];
      case 'sortieEnd': return [3, `The sortie into ${e.lair ? 'the pirate lair' : 'the wreck'} ${e.name} is over. What happened: ${e.summary}`];
      case 'upgrade': return [2, `The captain had the ship upgraded: ${e.name} level ${e.level}.`];
      case 'hullBought': return [3, `The captain bought a bigger ship: a ${e.name}-class hull (${e.tier}), with room for ${e.rooms} fitted rooms; the old ship went in part-exchange. Your things and rooms moved aboard with you.`];   // 0.17.0
      case 'roomRemoved': return [1, `The captain had a room taken down to free the space: ${e.name}.`];
      case 'charity': return [1, 'We were broke with an empty tank; the station gave us a little fuel on credit.'];
      case 'lowO2': return [2, 'Oxygen dropped below 30%.'];
      case 'lowFuel': return [2, 'Fuel dropped below 20%.'];
      default: return [0, e.type];
    }
  }
  // Shared life changes how she feels; capped per game day like everything else.
  const LIFE = {
    sold:        { min: 100, trust: 2, why: 'a good run together' },
    assistAvoid: { trust: 1, why: 'you relied on her drones and they saved the ship' },
    jumpedNew:   { affinity: 2, why: 'a new sector, explored together' },
    rested:      { affinity: 1, why: 'downtime together' },
    restedClose: { affinity: 1, intimacy: 1, why: 'downtime together, just the two of you' },   // from friends on
    hazard:      { trust: -1, why: 'the ship got hit' },
    towed:       { trust: -2, why: 'we ended up towed back' },
  };
  function lifeEffect(state, e) {
    const c = state.companion;
    let rule = null;
    if (e.type === 'sold' && e.earned >= LIFE.sold.min) rule = LIFE.sold;
    if (e.type === 'sold' && e.earned >= 300) celebrate(state, 'a big sale');
    if (e.type === 'encounterEnd' && e.fight === 'won') celebrate(state, 'a won fight');
    else if (e.type === 'assistAvoid') rule = LIFE.assistAvoid;
    else if (e.type === 'hazard') {
      // her own idea, no blame: the risky-rock wish is being fulfilled right now (same drill) or was just fulfilled
      const r = recentWish(state), asking = wants(state).active.some(w => w.hook === 'act:risk');
      if (!asking && !(r && r.key === 'act:risk')) rule = LIFE.hazard;
    }
    else if (e.type === 'towed') rule = LIFE.towed;
    else if (e.type === 'contractDone') { stressAdd(state, -3); if (e.pay >= 250) celebrate(state, 'a finished contract'); }
    else if (e.type === 'contractFailed') stressAdd(state, 5);
    else if (e.type === 'jumped') {
      if (!c.sectorsSeen) c.sectorsSeen = [0];
      if (!c.sectorsSeen.includes(state.sector)) { c.sectorsSeen.push(state.sector); rule = LIFE.jumpedNew; celebrate(state, 'a new sector'); }
    } else if (e.type === 'rested') {
      // 0.8.1: something to rest in; at "close" and with a date wish just done, something for the evening
      const dressed = dressFor(state, CHECK.stages.indexOf(c.stage || relStage(c.rel)) >= 3 ? 'date' : 'rest');
      if (dressed.length) pushCompanionEvent(state, 'outfit', 1, `You changed into ${dressed.join(', ')}.`, { note: `${(c.character && c.character.name) || 'She'} changed into ${dressed.join(', ')}.`, noteKind: 'want' });
      // 0.8.0: in a quiet moment she may try on what she kept for later
      for (const it of items(state).filter(x => x.owner === 'her' && x.wear === 'later' && slotOf(x))) {
        if (wearDecision(state, it, OUTFIT.laterBonus).out === 'worn') pushCompanionEvent(state, 'outfit', 2, `In a quiet moment you put on ${itemName(it)}, the one the captain gave you.`, { note: `${(c.character && c.character.name) || 'She'} put on ${itemName(it)}.`, noteKind: 'want' });
      }
      const day = Math.floor(state.time / REL.gameDay);
      if (c.restDay !== day) { c.restDay = day; rule = CHECK.stages.indexOf(c.stage || relStage(c.rel)) >= 2 ? LIFE.restedClose : LIFE.rested; }
    }
    if (!rule) return;
    const changes = [];
    for (const k of REL_KEYS) {
      if (!rule[k]) continue;
      const d = rule[k] > 0 ? gainCapped(state, k, rule[k]) : lose(state, k, -rule[k]);
      if (d) changes.push(`${k} ${d > 0 ? '+' : '−'}${Math.abs(d)}`);
    }
    const capL = limitTag(state, REL_KEYS.filter(k => rule[k] > 0));
    if (changes.length) {
      pushCompanionEvent(state, 'rel', 1, `Relationship: ${changes.join(', ')} (${rule.why})` + (capL ? ` · ${capL}` : ''));
      updateStage(state);
    } else if (capL) pushCompanionEvent(state, 'rel', 1, `Relationship: no change, ${capL} (${rule.why})`, { noteKind: 'cap' });
  }
  const WANT_NOTE = { new: 'wants', ask: 'is still waiting for', insist: 'insists on', ignored: 'feels ignored about' };
  // A short line for the player (captain's point of view), never the model's instructions.
  function eventNote(state, e) {
    const name = (state.companion.character && state.companion.character.name) || 'She';
    const pref = (p, ins) => p ? ` ${name} would choose: ${p}${ins ? ' (insists)' : ''}.` : '';
    switch (e.type) {
      case 'encounter': return `Encounter: ${e.desc}` + pref(e.prefer, e.insist);
      case 'encounterScan': return `Scan: ${e.desc}` + pref(e.prefer, e.insist);
      case 'encounterEnd': return (e.lines || []).filter(l => !STAT_CHANGE.test(l)).join(' ') || `Encounter over: ${e.choice}.`;
      case 'gift': {
        if (e.returned && e.limit === 'womenswear') return `${name} gave it back: ${e.name} — it is cut for a woman.`;
        if (e.returned && e.limit) return `${name} gave it back: ${e.name} — past her limits (${e.limit}).`;
        if (e.returned) return `${name} gave it back: ${e.name} — too intimate for now.`;
        const nm = e.item ? ITEMS[e.item].name : e.name;
        return `You gave ${name}: ${nm}` + (e.wanted ? ' — what she asked for.' : e.handmade ? ' — made by your hands.' : e.repeat ? ' (again).' : '.') + (e.wear ? ` She ${WEAR_WORD[e.wear]}.` : '');
      }
      case 'scanned': return null;
      case 'crafted': return e.line + (e.outcome === 'fail' ? ' · part of the materials spoilt' : '');
      case 'askWear': return e.line + (e.yes ? ` · she puts on ${e.name}` : '');
      case 'askOff': return e.line + (e.yes ? ` · she takes off ${e.name}` : '');
      case 'herDressed': return `${name} changed into ${e.names.join(', ')}.`;
      case 'togetherNo': return `${e.line} · ${name} says not now`;
      case 'cabinAsk': return `${e.line} · ` + (e.yes ? `${name} lets you in` : `${name}: not tonight`) + (e.moment ? ` · a moment: ${e.moment}` : '');
      case 'cabinShare': return e.declined ? `You said not yet to sharing a cabin` + (e.line ? ` · ${e.line}` : '') : (e.line ? `${e.line} · ` : '') + (e.yes ? `You share a cabin now` : `${name}: not yet`) + (e.moment ? ` · a moment: ${e.moment}` : '');
      case 'cabinOffer': return `${name} asks you to share her cabin`;
      case 'stripHand': return e.abandoned ? null : `Strip Speed, hand ${e.hand}: ` + (e.won ? 'you won' : `${name} won`) + (e.stop ? ` · ${name} stops the game here` : e.forgave ? ` · ${name} forgives your debt` : e.off ? ` · off: ${e.off}` : '') + ` · score ${e.score[0]}:${e.score[1]}`;
      case 'inviteGo': return `You go with ${name}: ${e.desc}` + (e.moment ? ` · a moment: ${e.moment}` : '');
      case 'cabinLost': return `${name} moved back into her own cabin`;
      case 'roomBuilt': return null;
      case 'contractTaken': return `Contract taken: ${e.title} · ${e.pay} cr` + (e.npc ? ` · from ${e.npc.name}` : '');
      case 'contractDone': return `Contract done: ${e.title} · +${e.pay} cr` + (e.bonus ? ` · bonus ${e.bonus} cr` : '') + ` · standing: ${e.standing}` + (e.npc ? ` · ${e.npc.name}: ${e.npc.attName}` : '');
      case 'contractFailed': return `Contract failed: ${e.title} · ${CONTRACT_FAIL[e.why]}` + (e.fine ? ` · fine ${e.fine} cr` : '') + (e.npc ? ` · ${e.npc.name}: ${e.npc.attName}` : '');
      case 'together': return `Time together: ${e.name}` + (e.read ? ` · ${e.read.name}` + (e.read.fresh ? ' · something new you share' : '') : '') + (e.fit ? ' · a better rest after' : '') + (e.toast ? ` · a toast to ${e.toast}` : '') + (e.tipsy && e.tipsy !== 'sober' ? ` · ${name} is ${e.tipsy}` : '') + (e.project ? (e.project.done ? ` · finished: ${e.project.result}` : ` · ${e.project.n}/${e.project.of}`) : '') + (e.moment ? ` · a moment: ${e.moment}` : '') + (e.watch ? ` · the ${e.watch} watch suits it` : '') + (e.speed ? (e.speed.abandoned ? ' · left in the middle: her win' : e.speed.won ? ' · you won' : ` · ${name} won`) + ` · score ${e.speed.score[0]}:${e.speed.score[1]}` : '') + (e.nowRitual ? ' · a ritual now' : e.ritual ? ' · your ritual' : '') + (e.variety ? ' · something new today' : '') + (e.harvest ? ` · harvest: ${e.harvest}` : '') + (e.healed != null ? ` · wound dressed: it heals faster` + (e.healed > 0 ? ` · energy +${e.healed}` : '') : '') + (e.outcome === 'partial' ? ` · ${name} went along, half-hearted` : e.loves ? ` · ${name} loves this` : '') + (e.again ? ' · again today: less' : '');
      default: return null;
    }
  }
  // 0.9.2: something worth a toast happened (a big sale, a won fight, a new sector, closer stage, a finished project)
  function celebrate(state, what) { if (state.companion) together(state).celebrate = { what, t: Math.floor(state.time) }; }
  function recordEvents(state, events) {
    const c = state.companion;
    for (const e of events) {
      const [imp0, text] = eventInfo(e);
      const importance = e.talked ? Math.min(1, imp0) : imp0;   // 0.10.1: an exchange with a person already answered it: no second reaction
      if (importance > 0 && e.type !== 'want') c.deeds = (c.deeds || 0) + 1;   // something actually happened
      let extra;
      if (e.type === 'want') {
        const name = (c.character && c.character.name) || 'She';
        extra = { stage: e.stage, note: `${name} ${WANT_NOTE[e.stage] || ''}: ${e.want.short}` + (e.changes && e.changes.length ? ` · ${e.changes.join(', ')}` : '') };
        if (e.stage === 'ignored') extra.fact = `I wanted ${e.want.desc}, and the captain ignored it.`;
      }
      if (e.type === 'encounterEnd') extra = Object.assign({ fight: e.fight || null, choiceId: e.choiceId || null, fightMode: e.fightMode || null }, e.fact ? { fact: e.fact } : {});
      if (e.type === 'overruled' || e.type === 'overruledHit') {
        const name = (c.character && c.character.name) || 'She';
        extra = { note: (e.type === 'overruled' ? `You overruled ${name}: no drone cover` : `${name} warned you`) + (e.trust ? ` · trust −${-e.trust}` : '') };
        if (e.fact) extra.fact = e.fact;
      }
      if (importance > 0) {
        extra = extra || {};
        if (!extra.note) { const n = eventNote(state, e); if (n) extra.note = n; }
        if (e.fact && !extra.fact) extra.fact = e.fact;   // 0.9.2: any event may carry a memory (a moment, a secret)
        if (e.type === 'crafted' || e.type === 'askWear' || e.type === 'askOff') extra.noteKind = 'roll';
        if (e.type === 'askOff' && e.size > 1) extra.close = true;   // 0.14.5
        // 0.14.6: what the game holds as an intimate moment (18+ only is checked by the companion): the scene gets room
        if (((e.type === 'together' || e.type === 'togetherStart') && ACTIVITIES[e.key] && ACTIVITIES[e.key].intimate && e.ok !== false) || (e.type === 'askOff' && e.yes && e.size > 1) || e.type === 'stripHand') extra.intimate = true;
        if (e.type === 'herDressed' || e.type === 'together' || e.type === 'contractDone') extra.noteKind = 'want';
        if (e.type === 'togetherNo' || e.type === 'cabinAsk' || (e.type === 'cabinShare' && e.line)) extra.noteKind = 'roll';
        if (e.type === 'cabinOffer' || e.type === 'cabinShare' && e.yes) extra.noteKind = 'want';
        // 0.12.4: closeness keeps the full prompt and a full reply (an intimate or romantic time together, the cabin, a new stage)
        if ((e.type === 'together' || e.type === 'togetherStart') && (isClose(e.key) || e.where) || ['cabinOffer', 'cabinShare', 'cabinAsk', 'stage', 'stripHand'].includes(e.type) || (e.type === 'inviteGo' && e.room === 'hers')) extra.close = true;
        pushCompanionEvent(state, e.type, importance, text, extra);
      }
      // relationship changes from an encounter or a gift: their own coloured lines, after the event
      for (const l of e.relLines || []) pushCompanionEvent(state, 'rel', 1, 'Relationship: ' + l);
      const newSector = e.type === 'jumped' && !(c.sectorsSeen || [0]).includes(state.sector);
      if (newSector) wants(state).lastNew = state.time;
      lifeEffect(state, e);
      { const mo = momentOf(state, e, newSector); if (mo) addMoment(state, mo[0], mo[1]); }   // 0.17.10
      if ((e.type === 'want' && e.stage === 'ignored') || e.type === 'overruled' || e.type === 'overruledHit') hurtMoment(state, e.type === 'want' ? 'ignored' : 'overruled');
      if (e.type !== 'want') { wantsOnEvent(state, e, { newSector }); promisesOnEvent(state, e, { newSector }); }
    }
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
  const SECTOR_CACHE = new Map();   // 0.11.0: a sector is pure (seed, id) — build it once
  function sectorOf(state) {
    const k = state.seed + ':' + state.sector;
    let sec = SECTOR_CACHE.get(k);
    if (!sec) { sec = genSector(state.seed, state.sector); if (SECTOR_CACHE.size > 64) SECTOR_CACHE.clear(); SECTOR_CACHE.set(k, sec); }
    return sec;
  }
  function asteroidLeft(state, sec, a) { return Math.max(0, a.amount - (state.mined[sec.id + ':' + a.id] || 0)); }
  // ---------- 0.19.4: what did not fit waits on the spot (owner's beta: «let me choose what to take») ----------
  // state.pile = [{ def, qty, x }]: finds kept out of the inventory (x = the item record to make); the player takes them
  // as room allows, or leaves something of the hold / locker on the pile to make room. Flying on or jumping leaves it all.
  const PILE = { max: 40 };
  function pile(state) { return state.pile || (state.pile = []); }
  function pileKey(def, x) { return x && x.unique ? null : def + '|' + ((x && x.q) || 2) + '|' + ((x && x.origin) || ''); }
  function toPile(state, def, qty, x) {
    const P = pile(state), k = pileKey(def, x), same = k && P.find(p => pileKey(p.def, p.x) === k);
    if (same) same.qty += qty; else if (P.length < PILE.max) P.push({ def, qty, x: Object.assign({}, x || {}) });
  }
  function pileWhere(def, x) { const D = ITEM_DEFS[def] || {}; return /^mod\./.test(def) ? 'rack' : D.store === 'hold' ? 'hold' : 'locker'; }
  function pileRoom(state, def, x) {
    const D = ITEM_DEFS[def] || {}, w = pileWhere(def, x);
    if (w === 'rack') return Math.max(0, MOD.spare - spareMods(state));
    if (w === 'hold') return D.mass ? Math.floor((state.ship.cargoMax - cargoUsed(state)) / D.mass) : 99;
    return Math.max(0, STORE.captainMax - lockerUsed(state));
  }
  function pileView(state) {
    const list = pile(state).map((p, i) => { const room = pileRoom(state, p.def, p.x); return { i, def: p.def, qty: p.qty, name: (p.x && p.x.name) || ITEM_DEFS[p.def].name, where: pileWhere(p.def, p.x),
      mass: (ITEM_DEFS[p.def] || {}).mass || 0, value: (p.x && p.x.value) || unitValue(p.def, (p.x && p.x.q) || 2), q: (p.x && p.x.q) || 2, rarity: (p.x && p.x.rarity) || 0, room, take: Math.min(room, p.qty) }; });
    // what can be left here to make room: the hold's stacks, the captain's own things in the locker (not worn, not a contract crate)
    const worn = new Set(wornIds(wardrobe(state).captain || {}));
    const drop = list.length ? items(state).filter(x => (x.owner === 'ship' || (x.owner === 'captain' && !x.mod)) && !x.contract && !worn.has(x.id))
      .map(x => ({ id: x.id, name: itemName(x), qty: x.qty, where: x.owner === 'ship' ? 'hold' : 'locker', mass: (ITEM_DEFS[x.def] || {}).mass || 0, value: itemPrice(state, x, 0) })) : [];
    // how much hold room all the waiting hold finds need beyond what is free (a «leave just enough» button)
    const need = Math.max(0, list.filter(p => p.where === 'hold').reduce((t, p) => t + p.mass * p.qty, 0) - (state.ship.cargoMax - cargoUsed(state)));
    for (const d of drop) d.enough = d.where === 'hold' && d.mass ? Math.min(d.qty, Math.ceil(need / d.mass)) : 0;
    return { list, drop, need, hold: { used: cargoUsed(state), max: state.ship.cargoMax }, locker: { used: lockerUsed(state), max: STORE.captainMax } };
  }
  function pileTake(state, i, qty) {
    const P = pile(state), p = P[i];
    if (!p) return fail('Nothing there.');
    if (state.encounter || state.act) return fail('Busy: finish the current operation first.');
    const n = Math.min(p.qty, qty == null ? p.qty : Math.max(1, Math.floor(qty)), pileRoom(state, p.def, p.x));
    if (n <= 0) return fail(pileWhere(p.def, p.x) === 'hold' ? 'Cargo hold is full.' : pileWhere(p.def, p.x) === 'rack' ? 'The spare module rack is full.' : 'Your locker is full.');
    const it = addItem(state, p.def, n, p.x);
    p.qty -= n; if (p.qty <= 0) P.splice(i, 1);
    return { ok: true, events: [{ type: 'pileTaken', name: it ? itemName(it) : ITEM_DEFS[p.def].name, qty: n }] };
  }
  function pileDrop(state, itemId, qty) {
    if (!pile(state).length) return fail('Nothing waits here to take instead.');
    if (state.encounter || state.act) return fail('Busy: finish the current operation first.');
    const v = pileView(state), d = v.drop.find(x => x.id === itemId);
    if (!d) return fail('You cannot leave that here.');
    const it = items(state).find(x => x.id === itemId), n = Math.min(it.qty, qty == null ? it.qty : Math.max(1, Math.floor(qty)));
    const x = Object.assign({}, it); delete x.id; delete x.qty; delete x.t;
    it.qty -= n; state.items = items(state).filter(y => y.qty > 0);
    pile(state).push({ def: it.def, qty: n, x });
    return { ok: true, events: [{ type: 'pileDropped', name: itemName(it), qty: n }] };
  }
  // flying on or jumping: what waits here stays behind for good
  function pileLeave(state) {
    const P = state.pile; if (!P || !P.length) return [];
    state.pile = [];
    return [{ type: 'pileLeft', finds: P.map(p => ({ def: p.def, qty: p.qty, name: p.x && p.x.name })) }];
  }
  function cargoUsed(state) { return items(state).reduce((t, x) => t + (x.owner === 'ship' ? x.qty * ((ITEM_DEFS[x.def] || {}).mass || 0) : 0), 0); }
  function docked(state) { return state.loc.kind === 'station' && !state.act; }

  function market(state, sectorId) {
    const k = String(sectorId == null ? state.sector : sectorId);
    if (!state.markets[k]) state.markets[k] = {};
    return state.markets[k];
  }
  function price(state, ore, sectorId) {
    const sat = market(state, sectorId)[ore] || 0;
    const id = sectorId == null ? state.sector : sectorId;
    return Math.max(1, Math.round(ORES[ore].base * STATIONS[stationType(state, id)].ore * Math.pow(CFG.marketDecay, sat) * sellMul(state)));
  }
  // 0.12.0: Trade — from the start (5) up to +5% when you sell and −5% when you buy at 100, and its perks;
  // buying stays dearer than selling the same thing back, whatever the skill
  const tradeK = state => 0.05 * (Math.min(SKILL.max, skillEff(state, 'speechcraft')) - SKILL.start) / (SKILL.max - SKILL.start);
  function sellMul(state) { return (1 + tradeK(state)) * (hasPerk(state, 'speechcraft', 'haggler') ? 1.05 : 1); }
  function buyMul(state) { return (1 - tradeK(state)) * (hasPerk(state, 'speechcraft', 'haggler') ? 0.92 : 1); }
  // ---------- 0.6.1: the station market for any item ----------
  // saturation in both directions: selling pushes the price down, buying pushes it up; it drifts back with game time.
  const marketKey = def => (ITEM_DEFS[def] && ITEM_DEFS[def].ore) || def;
  function demand(state, def) {
    const D = ITEM_DEFS[def], st = STATIONS[stationType(state)], k = def.split('.')[1];
    if (D.ore) return st.ore;
    if (st.makes.includes(k)) return TRADE.makes;
    if (D.tags.some(t => st.needs.includes(t))) return TRADE.needs;
    return 1;
  }
  // quality 2 and condition 100 are the base price (ore from the drill is exactly that)
  function unitValue(def, q) { return ITEM_DEFS[def].value * TRADE.quality[Math.max(0, Math.min(4, q == null ? 2 : q))]; }
  // What the station pays for one unit now (a gift sells for half its shop price: buying to resell never pays).
  function sellPrice(state, def, q, satShift) {
    const D = ITEM_DEFS[def];
    const sat = (market(state)[marketKey(def)] || 0) + (satShift || 0);
    const base = D.shop ? D.value * TRADE.giftSell : unitValue(def, q) * demand(state, def);
    return Math.max(1, Math.round(base * Math.pow(CFG.marketDecay, sat) * sellMul(state) * (D.kind === 'ore' && hasRoom(state, 'refinery') ? REFINERY : 1)));
  }
  const REFINERY = 1.15;   // 0.17.0a
  // What the station asks for one unit: the sell price plus the spread; a hub's spread is smaller.
  function buyPrice(state, def, satShift) {
    const D = ITEM_DEFS[def];
    if (D.shop) return D.value;   // shop gifts keep their fixed price
    const sat = (market(state)[marketKey(def)] || 0) + (satShift || 0);
    return Math.max(2, sellPrice(state, def, 2, satShift) + 1, Math.round(unitValue(def, 2) * demand(state, def) * (1 + STATIONS[stationType(state)].spread) * Math.pow(CFG.marketDecay, sat) * buyMul(state)));
  }
  // The station's stock of trade goods: fixed by seed, sector and delivery (one per game day); buying takes from it.
  function stationStock(state) {
    const type = stationType(state), delivery = Math.floor(state.time / TRADE.restock), key = String(state.sector);
    if (!state.stock) state.stock = {};
    let st = state.stock[key];
    if (!st || st.delivery !== delivery) {
      const r = mulberry32(hash32(state.seed, 'stock', state.sector, delivery));
      const left = {};
      for (const k of STATIONS[type].makes) {
        const D = ITEM_DEFS['mat.' + k];
        const [a, b] = D.rarity >= 2 ? TRADE.rareStock : TRADE.stock;
        if (D.rarity >= 2 && type !== 'hub' && r() < 0.5) continue;   // rare goods are not always in
        left['mat.' + k] = a + Math.floor(r() * (b - a + 1));
      }
      for (const [k, [a, b]] of Object.entries(TRADE.always)) if (!left['mat.' + k]) left['mat.' + k] = a + Math.floor(r() * (b - a + 1));   // drawn after: the old stock is unchanged
      st = state.stock[key] = { delivery, left };
    }
    return st;
  }
  // What the station offers: its goods in stock (adult goods only with 18+ on) and the gift shop.
  function marketView(state) {
    const type = stationType(state), st = stationStock(state), adult = !!(state.companion && state.companion.settings && state.companion.settings.adult);
    const goods = Object.entries(st.left).filter(([def]) => adult || !ITEM_DEFS[def].adult).map(([def, left]) => {
      const D = ITEM_DEFS[def];
      return { def, name: D.name, desc: D.desc, rarity: D.rarity, rarityName: RARITY[D.rarity], tags: D.tags, left, buy: buyPrice(state, def), sell: sellPrice(state, def, 2) };
    });
    return { type, typeName: STATIONS[type].name, spread: STATIONS[type].spread, needs: STATIONS[type].needs, goods, gifts: STATIONS[type].gifts.slice(), nextDelivery: (st.delivery + 1) * TRADE.restock - state.time };
  }
  function buyGoods(state, def, qty) {
    qty = Math.max(1, Math.floor(qty || 1));
    if (!docked(state)) return fail('Dock at a station to trade.');
    const D = ITEM_DEFS[def];
    if (!D || D.shop) return fail('Unknown item.');
    const left = stationStock(state).left[def] || 0;
    if (!left || (D.adult && !(state.companion && state.companion.settings.adult))) return fail('This station does not sell that.');
    if (qty > left) return fail(`Only ${left} in stock.`);
    if (cargoUsed(state) + qty * D.mass > state.ship.cargoMax) return fail('Cargo hold is full.');
    let cost = 0;
    for (let i = 0; i < qty; i++) cost += buyPrice(state, def, -i);
    if (state.credits < cost) return fail(`Not enough credits (${cost} needed).`);
    state.credits -= cost;
    const m = market(state);
    m[marketKey(def)] = (m[marketKey(def)] || 0) - qty;
    stationStock(state).left[def] = left - qty;
    addItem(state, def, qty, { origin: 'bought', owner: 'ship' });
    return { ok: true, events: [{ type: 'boughtGoods', def, qty, cost }] };
  }
  // Sell a stack (or part of it) from the hold or the locker. Her things are hers.
  function sellItem(state, itemId, qty) {
    if (!docked(state)) return fail('Dock at a station to trade.');
    const it = items(state).find(x => x.id === itemId);
    if (!it) return fail('Unknown item.');
    if (it.owner === 'her') return fail('That is hers. It cannot be sold.');
    if (it.def === 'cargo.crate') return fail('A contract crate is not yours to sell.');
    it.placed = false;
    offId(wardrobe(state).captain, it.id);
    qty = Math.min(it.qty, Math.max(1, Math.floor(qty || it.qty)));
    let earned = 0;
    for (let i = 0; i < qty; i++) earned += itemPrice(state, it, i);
    const m = market(state);
    m[marketKey(it.def)] = (m[marketKey(it.def)] || 0) + qty;
    it.qty -= qty;
    state.items = items(state).filter(x => x.qty > 0);
    state.credits += earned;
    state.stats.earned += earned;
    practice(state, 'speechcraft', earned / 40);   // 0.12.0
    if (state.companion && earned >= 200) stressAdd(state, -5);
    return { ok: true, events: [{ type: 'sold', units: qty, earned, def: it.def }] };
  }
  // What the station pays for one unit of this very thing. A crafted thing has its own value (capped at the
  // materials' worth + 15% when it was made), and no station attitude: its worth is in what it means, not in trade.
  function itemPrice(state, it, satShift) {
    if (!it.unique) return sellPrice(state, it.def, it.q, satShift);
    const sat = (market(state)[marketKey(it.def)] || 0) + (satShift || 0);
    return Math.max(1, Math.round((it.value || 1) * Math.pow(CFG.marketDecay, sat)));
  }
  function sellItemPreview(state, itemId, qty) {
    const it = items(state).find(x => x.id === itemId);
    if (!it) return 0;
    qty = Math.min(it.qty, Math.max(1, Math.floor(qty || it.qty)));
    let earned = 0;
    for (let i = 0; i < qty; i++) earned += itemPrice(state, it, i);
    return earned;
  }

  function targetPos(state, target) {
    if (target.kind === 'station') return stationPos(state);
    if (target.kind === 'poi') { const q = poiById(state, target.id); return q && (q.kind === 'wreck' || q.kind === 'outpost' || q.kind === 'lair') ? { x: q.x, y: q.y } : null; }   // 0.11.4; 0.11.6 outposts; 0.12.5 lairs
    if (target.kind === 'point') {   // 0.11.0: anywhere on the map — to look around
      if (!isFinite(target.x) || !isFinite(target.y)) return null;
      return { x: Math.round(Math.max(10, Math.min(CFG.mapW - 10, target.x))), y: Math.round(Math.max(10, Math.min(CFG.mapH - 10, target.y))) };
    }
    const a = sectorOf(state).asteroids[target.id];
    return a ? { x: a.x, y: a.y } : null;
  }
  function travelCost(state, target, around) {
    const p = targetPos(state, target);
    if (!p) return null;
    const e = up(state, 'engine');
    const cost = path => { const dist = pathLen(path); return { dist, fuel: Math.ceil(dist * CFG.fuelPerUnit * engFuelMul(e) * (1 - 0.001 * Math.min(SKILL.max, skillEff(state, 'piloting'))) * (hasPerk(state, 'piloting', 'thrifty') ? 0.9 : 1) * (1 - modBonus(state, 'thruster') / 100)), time: dist / (CFG.speed * (1 + 0.15 * e)) }; };
    const from = { x: state.pos.x, y: state.pos.y }, direct = [from, p];
    const debris = debrisOnPath(state, direct);   // 0.11.4: known debris fields on the straight line
    const risk = list => list.length ? 1 - list.reduce((q, d) => q * checkChance(state, 'piloting', dcFor(d.chance)).ok, 1) : 0;   // 0.12.0: a Piloting roll per field
    const c = Object.assign(cost(direct), { path: direct, debris, risk: risk(debris) });
    if (nebulaOnPath(state, direct).length) c.nebula = { steer: steerChance(state), her: !!state.companion };   // 0.11.6
    if (debris.length) {
      const dp = detour(state, from, p), left = debrisOnPath(state, dp);
      c.around = Object.assign(cost(dp), { path: dp, debris: left, risk: risk(left) });
      if (around) return Object.assign({}, c.around, { around: c.around, aroundUsed: true });
    }
    return c;
  }

  // ---------- actions: each returns { ok, reason?, events[] } ----------
  const fail = reason => ({ ok: false, reason, events: [] });

  function startTravel(state, target, auto, around) {
    if (around == null) around = !!auto;   // 0.11.4: the autopilot goes around debris; the captain chooses
    if (state.act) return fail('Busy: finish the current operation first.');
    if (state.sortie) return fail('You are inside a wreck: get back to the ship first.');
    if (!auto) state.course = null;   // 0.11.3: the captain takes the helm
    if (target.kind === state.loc.kind && target.id === state.loc.id && target.kind !== 'point') return fail('Already here.');
    if (target.kind === 'asteroid') { const ra = sectorOf(state).asteroids[target.id]; if (ra && !rockSeen(state, ra)) return fail('Not charted yet: fly closer first.'); }
    if (target.kind === 'poi') { const q = poiById(state, target.id); if (!q || (q.kind !== 'wreck' && q.kind !== 'outpost' && q.kind !== 'lair')) return fail('Unknown target.'); if (!poiKnown(state, q)) return fail('Unknown signature: identify it first or fly closer.'); }
    const c = travelCost(state, target, around);
    if (!c) return fail('Unknown target.');
    if (target.kind === 'point' && c.dist < 5) return fail('Already here.');
    if (state.ship.fuel < c.fuel) return fail(`Not enough fuel (${c.fuel} needed).`);
    const p = targetPos(state, target);
    // Fuel burns gradually during the flight; the whole trip must still be covered before departure.
    state.act = { type: 'travel', from: { ...state.pos }, to: p, target: { kind: target.kind, id: target.id },
      elapsed: 0, duration: Math.max(1, c.time), fuelTotal: c.fuel, fuelSpent: 0 };
    if (c.path.length > 2) state.act.path = c.path.map(q => ({ x: Math.round(q.x), y: Math.round(q.y) }));   // 0.11.4: around a debris field
    { const nb = nebulaOnPath(state, c.path); if (nb.length) state.act.nebula = nb.map(n => Object.assign({ id: n.id, at: n.at }, steerRoll(state))); }   // 0.11.6: her hands in the haze, fixed at departure
    if (c.debris.length) state.act.debris = c.debris.map(d => {   // fixed at departure; 0.12.0: a Piloting roll, a partial is a glancing hit
      const ck = check(state, 'piloting', dcFor(d.chance)), D = POI.debris.dmg, raw = D[0] + Math.floor(roll(state) * (D[1] - D[0] + 1));
      return { id: d.id, at: d.at, dmg: passed(ck) ? 0 : Math.round(raw * gradeDmg(ck)), line: ck.line };
    });
    state.loc = { kind: 'space' };
    const dressed = target.kind === 'asteroid' ? dressFor(state, 'work') : [];
    return { ok: true, events: pileLeave(state).concat([{ type: 'depart', target: target.kind }], dressed.length ? [{ type: 'herDressed', ctx: 'work', names: dressed }] : []) };
  }

  function stopTravel(state) {
    const a = state.act;
    if (!a || a.type !== 'travel') return fail('Not flying.');
    state.act = null;
    state.loc = { kind: 'space' };
    const ev = [{ type: 'stopped', fuelSaved: Math.round(a.fuelTotal - a.fuelSpent) }];
    if (state.course) { ev.push({ type: 'courseStopped', why: 'order', desc: state.course.desc }); state.course = null; }
    return { ok: true, events: ev };
  }

  function startDrill(state, mode) {
    mode = DRILL.modes[mode] ? mode : 'careful';
    const M = DRILL.modes[mode];
    if (state.act) return fail('Busy: finish the current operation first.');
    if (state.loc.kind !== 'asteroid') return fail('Fly to an asteroid first.');
    const sec = sectorOf(state);
    const a = sec.asteroids[state.loc.id];
    if (asteroidLeft(state, sec, a) <= 0) return fail('This asteroid is depleted.');
    if (cargoUsed(state) >= state.ship.cargoMax) return fail('Cargo hold is full.');
    if (state.ship.fuel < M.fuel) return fail(`Not enough fuel to run the drill (${M.fuel} needed).`);
    state.ship.fuel -= M.fuel;
    state.act = { type: 'drill', astId: a.id, mode, elapsed: 0, duration: M.time * drillMul(up(state, 'drill')) * (wears(state, 'captain', 'work') ? GEAR.drillTime : 1) * toolSpeed(state) * (1 - modBonus(state, 'drill') / 100) };
    const events = [];
    if (a.hazard && state.companion && refusalActive(state)) { state.act.overruled = true; events.push(overrule(state)); }
    return { ok: true, events };
  }

  function startJump(state, dir) {
    if (!docked(state)) return fail('Jumps start from a station.');
    const to = state.sector + dir;
    if (to < 0) return fail('No charted sector in that direction.');
    if (state.ship.fuel < CFG.jumpFuel) return fail(`FTL needs ${CFG.jumpFuel} fuel.`);
    state.ship.fuel -= CFG.jumpFuel;
    state.act = { type: 'jump', to, elapsed: 0, duration: CFG.jumpTime };
    return { ok: true, events: pileLeave(state).concat([{ type: 'jumpCharge' }]) };
  }

  // 0.11.1: how much of each ore stays in the hold when you sell "everything" (for the workbench); kept in the save
  const KEEP_MAX = 99;
  function keepOf(state, ore) { return (state.keep && state.keep[ore]) || 0; }
  function setKeep(state, ore, n) {
    if (!ORES[ore]) return fail('Unknown item.');
    if (!state.keep) state.keep = {};
    n = Math.max(0, Math.min(KEEP_MAX, Math.floor(+n || 0)));
    if (n) state.keep[ore] = n; else delete state.keep[ore];
    return { ok: true, events: [] };
  }
  // what "sell everything" keeps right now: ore with a reserve that is in the hold
  function keptView(state) {
    return ORE_KEYS.map(ore => ({ ore, name: ORES[ore].name, n: Math.min(keepOf(state, ore), countItem(state, 'ore.' + ore, 'ship')) })).filter(k => k.n > 0);
  }
  function sellAll(state) {
    if (!docked(state)) return fail('Dock at a station to trade.');
    let earned = 0, units = 0;
    const m = market(state);
    for (const ore of ORE_KEYS) {
      let q = Math.max(0, countItem(state, 'ore.' + ore, 'ship') - keepOf(state, ore));
      const n = q;
      while (q > 0) { earned += price(state, ore); m[ore] = (m[ore] || 0) + 1; q--; units++; }
      if (n) takeItem(state, 'ore.' + ore, n, 'ship');
    }
    const kept = keptView(state);
    if (!units) return fail(kept.length ? 'Nothing to sell: what is left is kept for the workbench.' : 'Nothing to sell.');
    state.credits += earned;
    state.stats.earned += earned;
    practice(state, 'speechcraft', earned / 40);   // 0.12.0
    if (state.companion && earned >= 200) stressAdd(state, -5);
    return { ok: true, events: [{ type: 'sold', units, earned, kept }] };
  }

  // Sell one kind of ore from the hold (the inventory screen).
  function sellOre(state, ore) {
    if (!docked(state)) return fail('Dock at a station to trade.');
    if (!ORES[ore]) return fail('Unknown item.');
    let q = countItem(state, 'ore.' + ore, 'ship'), earned = 0;
    const units = q, m = market(state);
    if (!q) return fail('Nothing to sell.');
    while (q > 0) { earned += price(state, ore); m[ore] = (m[ore] || 0) + 1; q--; }
    takeItem(state, 'ore.' + ore, Infinity, 'ship');
    state.credits += earned;
    state.stats.earned += earned;
    practice(state, 'speechcraft', earned / 40);   // 0.12.0
    if (state.companion && earned >= 200) stressAdd(state, -5);
    return { ok: true, events: [{ type: 'sold', units, earned }] };
  }
  function sellPreview(state) {
    const copy = JSON.parse(JSON.stringify(state));
    let earned = 0;
    const m = market(copy);
    for (const ore of ORE_KEYS) {
      for (let q = Math.max(0, countItem(copy, 'ore.' + ore, 'ship') - keepOf(copy, ore)); q > 0; q--) { earned += price(copy, ore); m[ore] = (m[ore] || 0) + 1; }
    }
    return earned;
  }

  function refuel(state) {
    if (!docked(state)) return fail('Dock at a station to refuel.');
    // fuel burns in fractions (99.4 is possible): round the need up, or the tank could never be topped up to 100
    const need = Math.ceil(CFG.fuelMax - state.ship.fuel - 1e-9);
    if (need <= 0) return fail('Tank is already full.');
    const fp = fuelPriceOf(state), units = Math.min(need, Math.floor(state.credits / fp));   // 0.17.0: a bigger hull drinks dearer fuel
    if (units <= 0) {
      // safety net: broke with an empty tank at a station = no way to earn again; the station helps once per game day
      const day = Math.floor(state.time / REL.gameDay);
      if (state.ship.fuel < CFG.charityFuel && state.charityDay !== day) {
        const got = Math.ceil(CFG.charityFuel - state.ship.fuel);
        state.ship.fuel = CFG.charityFuel; state.charityDay = day;
        return { ok: true, events: [{ type: 'charity', units: got }] };
      }
      if (state.ship.fuel < CFG.charityFuel) {   // 0.16.0: past that, the company advances the fuel and books it on the quota debt (no strike)
        const got = Math.ceil(CFG.charityFuel - state.ship.fuel), cost = Math.ceil(got * fp * 2);
        state.ship.fuel = CFG.charityFuel; quota(state).debt += cost;
        return { ok: true, events: [{ type: 'fuelAdvance', units: got, cost }] };
      }
      return fail('Not enough credits.');
    }
    state.ship.fuel = Math.min(CFG.fuelMax, state.ship.fuel + units);
    state.credits -= Math.ceil(units * fp);
    return { ok: true, events: [{ type: 'refuel', units }] };
  }

  // 0.15.4 (shake-up: scrap was a sell-only dead end): 1 scrap = 3 hull, free; docked, or out in space with Engineering
  const SCRAP = { hull: 3, patch: 3, patches: 2, eng: 20 };
  function scrapRepairView(state) {
    const need = Math.max(0, Math.ceil(hullMax(state) - state.ship.hull - 1e-9)), have = countItem(state, 'mat.scrap', 'ship');
    const n = Math.min(have, Math.ceil(need / SCRAP.hull));
    return { have, n, pts: Math.min(need, n * SCRAP.hull) };
  }
  function scrapRepair(state) {
    const need = Math.ceil(hullMax(state) - state.ship.hull - 1e-9), have = countItem(state, 'mat.scrap', 'ship');
    if (need <= 0) return fail('Hull is intact.');
    if (!have) return fail('No scrap in the hold.');
    if (state.act || state.encounter) return fail('Busy: finish the current operation first.');
    if (!docked(state) && skillEff(state, 'engineering') < SCRAP.eng) return fail(`Out in space this needs Engineering ${SCRAP.eng} (or dock at a station).`);
    const { n, pts } = scrapRepairView(state);
    takeItem(state, 'mat.scrap', n, 'ship');
    state.ship.hull = Math.min(hullMax(state), state.ship.hull + pts);
    return { ok: true, events: [{ type: 'scrapRepair', pts, scrap: n }] };
  }
  // 0.15.6: what a station service costs now, for the panel (the UI shows it, the logic counts it)
  // 0.15.6: the game side of a chat turn — what each answer of the classifier does, in logic (the UI only saves and redraws)
  function chatHooks(state) {
    const out = { course: null, act: null };
    return { out, wearList: wearChoices(state),
      decide: cls => ({ check: resolveAttempt(state, cls), rel: relView(state) }),
      onDecline: id => declineWant(state, id),
      onPromise: pr => makePromise(state, pr),
      onCourse: to => { const r = to === 'her' ? followIdea(state) : orderCourse(state, to); recordEvents(state, r.events); out.course = r.events; return drainEvents(state); },
      onActivity: key => { if (!offerKeys(state).includes(key)) return null; const r = startActivity(state, key); if (!r.ok) return null; r.events.forEach(e => { e.chat = true; });
        recordEvents(state, r.events); out.act = r.events; return drainEvents(state); },
      onWear: w => { const r = askWearChat(state, w); if (!r) return null; r.events.forEach(e => { e.chat = true; }); recordEvents(state, r.events); out.act = (out.act || []).concat(r.events);
        return { check: r.check || null, events: drainEvents(state), rel: relView(state) }; },
      onAppreciate: a => { const r = appreciate(state, a.tookAdvice); return r && r.changes.length ? r : null; } };
  }
  function serviceView(state) {
    const fuelNeed = Math.max(0, Math.ceil(CFG.fuelMax - state.ship.fuel - 1e-9)), hullNeed = Math.max(0, Math.ceil(hullMax(state) - state.ship.hull - 1e-9));
    return { fuelNeed, fuelCost: Math.ceil(fuelNeed * fuelPriceOf(state)), hullNeed, hullCost: Math.round(hullNeed * repairPrice(state)) };
  }
  function repair(state) {
    if (!docked(state)) return fail('Dock at a station to repair.');
    const need = Math.ceil(hullMax(state) - state.ship.hull - 1e-9);
    if (need <= 0) return fail('Hull is intact.');
    const each = repairPrice(state), pts = Math.min(need, Math.floor(state.credits / each));
    // 0.17.5b: broke with a hull too weak to work, the company patches it up to HULL.advanceTo on the quota debt (no strike), as it does fuel
    const floor = Math.ceil(hullMax(state) * HULL.advanceTo - state.ship.hull - pts - 1e-9);
    if (pts <= 0 && floor <= 0) return fail('Not enough credits.');
    state.ship.hull = Math.min(hullMax(state), state.ship.hull + pts);
    state.credits -= Math.round(pts * each);
    const events = pts > 0 ? [{ type: 'repair', pts }] : [];
    if (floor > 0) { const cost = Math.ceil(floor * each * HULL.advanceMul); state.ship.hull += floor; quota(state).debt += cost; events.push({ type: 'repairAdvance', pts: floor, cost }); }
    return { ok: true, events };
  }

  // Stranded = cannot get back to the station on own fuel.
  function stranded(state) {
    if (state.act || state.loc.kind === 'station') return false;
    const c = travelCost(state, { kind: 'station' });
    return state.ship.fuel < c.fuel;
  }

  function tow(state, reason) {
    const lost = cargoUsed(state);
    state.items = items(state).filter(x => x.owner !== 'ship');
    const fee = Math.min(state.credits, CFG.towFee);
    state.credits -= fee;
    state.act = null;
    state.loc = { kind: 'station' };
    state.pos = stationPos(state);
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
    r.events.push(...contractsTick(state));   // 0.10.0: a crate under contract is lost with the hold
    return r;
  }

  // ---------- time ----------
  function tick(state, dt) {
    dt = Math.min(CFG.maxTickDt, Math.max(0, Number(dt) || 0));
    const events = [];
    // Space Rangers rule: the universe only moves while the player does something.
    events.push(...drainSkillNews(state));   // 0.12.0: a new level from anything done since the last tick
    if (!dt || !state.act) return events;
    if (state.encounter) return events;   // an open encounter stops time (Space Rangers rule)
    if (state.together && state.together.scene) { if (state.act.type === 'together') state.together.scene.room = ACTIVITIES[state.act.key].room; else if (!QUIET_ACTS.includes(state.act.type)) state.together.scene = null; }   // 0.12.6: back to work, or on to the next room together; 0.13.21: a craft runs on its own
    state.time += dt;
    bodyTick(state, dt);
    if (state.companion && state.companion.rel) { const bv = bondView(state); if (bv.ready && bv.wait <= 0) updateStage(state); }   // 0.17.6: the time together ran out while she was ready   // 0.12.2: the captain heals while time moves

    state.regrowT = (state.regrowT || 0) + dt;
    while (state.regrowT >= CFG.regrow) {   // asteroid fields slowly refill: mined counters shrink
      state.regrowT -= CFG.regrow;
      for (const k in state.mined) { if (state.mined[k] > 0) state.mined[k]--; if (!state.mined[k]) delete state.mined[k]; }
    }
    for (const k in state.markets) {
      const m = state.markets[k];
      for (const ore in m) m[ore] = m[ore] > 0 ? Math.max(0, m[ore] - CFG.marketRecoverPerSec * dt) : Math.min(0, m[ore] + CFG.marketRecoverPerSec * dt);
    }

    const away = state.loc.kind !== 'station' || (state.act && state.act.type === 'travel');
    if (state.act && state.act.type === 'sortie') { /* 0.12.4: in a sortie you breathe the suits' air (paid up front) */ }
    else if (away) state.ship.o2 = Math.max(0, state.ship.o2 - CFG.o2PerSec * dt);
    else state.ship.o2 = CFG.o2Max;

    const act = state.act;
    if (act) {
      if (act.type === 'travel') energyAdd(state, -0.05 * dt);
      if (act.type === 'drill' || act.type === 'scan' || act.type === 'scout' || act.type === 'probe' || act.type === 'salvage' || act.type === 'skim') energyAdd(state, -0.15 * dt);
      if (act.type === 'craft' && act.job.help) energyAdd(state, -0.05 * dt);
      if (state.companion) { const cz = cosiness(state); if (cz) stressAdd(state, -DECOR.perSec * cz * dt); }   // 0.7.1: a cosy ship
      if (state.companion) tipsyTick(state, dt);   // 0.9.2
      if (state.companion) { const dd = Math.floor(state.time / REL.gameDay), T = together(state); if (T.lastDay !== dd) { T.lastDay = dd; ritualsTick(state); events.push(...cabinTick(state)); } }   // 0.9.3: her cabin, once a game day   // 0.9.1: missed rituals, once a game day   // her drones and hands at the bench
      if (act.type === 'rest') { energyAdd(state, 3 * dt * (state.together && state.together.fit > state.time ? GYM.restMul : 1)); stressAdd(state, -1.5 * dt); }
      act.elapsed = Math.min(act.duration, act.elapsed + dt);
      if (act.type === 'travel') {
        const t = act.elapsed / act.duration;
        if (act.path) { const q = alongPath(act.path, t); state.pos = { x: q.x, y: q.y }; }
        else state.pos = { x: act.from.x + (act.to.x - act.from.x) * t, y: act.from.y + (act.to.y - act.from.y) * t };
        const charted = chartAround(state);   // 0.11.0: the fog lifts as you fly
        if (charted) events.push({ type: 'charted', rocks: charted });
        events.push(...spotPois(state));   // 0.11.4
        for (const n of act.nebula || []) if (!n.done && t >= n.at) {   // 0.11.6: into the haze
          n.done = true;
          if (n.dmg) state.ship.hull = Math.max(0, state.ship.hull - n.dmg);
          const q = poiById(state, n.id);
          events.push({ type: 'nebulaSteer', name: q ? q.name : '', d20: n.d20, outcome: n.outcome || null, check: n.line || null, dmg: n.dmg });
        }
        for (const d of act.debris || []) if (!d.done && t >= d.at) {   // 0.11.4: through a debris field
          d.done = true;
          if (d.dmg) { state.ship.hull = Math.max(0, state.ship.hull - d.dmg); events.push({ type: 'debrisHit', dmg: d.dmg, check: d.line || null }); }
          else events.push({ type: 'debrisClear', check: d.line || null });
        }
        const burn = act.fuelTotal * t - act.fuelSpent;
        act.fuelSpent += burn;
        state.ship.fuel = Math.max(0, state.ship.fuel - burn);
        if (!act.encRolled && t >= 0.5) {   // mid-flight: maybe an encounter
          act.encRolled = true;
          const e = maybeEncounter(state);
          if (e) events.push(e);
        }
      }
      if (act.elapsed >= act.duration) {
        state.act = null;
        if (act.type === 'travel') {
          state.pos = { ...act.to }; state.noise = null;   // 0.17.3: the noise stays behind
          state.loc = act.target.kind === 'point' ? { kind: 'space' } : { kind: act.target.kind, id: act.target.id };
          { const charted = chartAround(state, true); if (charted) events.push({ type: 'charted', rocks: charted }); }
          events.push(...spotPois(state));
          if (act.target.kind === 'station') dockRefill(state);
          state.stats.trips++;
          const ev = { type: 'arrive', target: act.target.kind };
          if (act.target.kind === 'poi') { const q = poiById(state, act.target.id), m = poiMem(state, q); ev.name = q.name; ev.cls = q.cls; ev.kind = q.kind; ev.keeper = q.keeper; ev.first = !m.visited; m.visited = true; if (q.kind === 'lair') { ev.boss = bossName(state, q); ev.gone = !!bossOf(state, q).gone; } }
          if (act.target.kind === 'asteroid') {
            const a = sectorOf(state).asteroids[act.target.id];
            ev.ore = a.ore; ev.hazard = a.hazard;
            ev.newScan = up(state, 'scanner') >= 3 && !scanned(state, sectorOf(state), a);
            if (up(state, 'scanner') >= 3) { if (!state.scanned) state.scanned = {}; state.scanned[rockKey(sectorOf(state), a)] = true; }
          }
          events.push(ev);
          if (ev.newScan) events.push(...contractsOnScan(state));
        } else if (act.type === 'drill') {
          events.push(...finishDrill(state, act.astId, act.mode));
          { const amb = maybeAmbush(state, rockKey(sectorOf(state), { id: act.astId })); if (amb) events.push(amb); }   // 0.17.3
        } else if (act.type === 'scan') {
          events.push(...finishScan(state, act.astId));
        } else if (act.type === 'probe') {
          events.push(...finishProbe(state, act));
        } else if (act.type === 'scout') {
          events.push(...finishScout(state, act));
        } else if (act.type === 'salvage') {
          events.push(...finishSalvage(state, act));
        } else if (act.type === 'pick') {
          events.push(...finishPick(state, act));
        } else if (act.type === 'skim') {
          events.push(...finishSkim(state, act));
        } else if (act.type === 'craft') {
          events.push(...finishCraft(state, act.job));
        } else if (act.type === 'together') {
          events.push(...finishActivity(state, act));
        } else if (act.type === 'rest') {
          relaxPressure(state, 1);
          if (state.together && state.together.fit) state.together.fit = null;   // 0.12.11: the good rest after the gym is used
          events.push({ type: 'rested' });
        } else if (act.type === 'jump') {
          state.sector = act.to;
          state.loc = { kind: 'station' };
          state.pos = stationPos(state);
          revealHome(state);
          dockRefill(state);
          practice(state, 'piloting', 2);   // 0.12.0
          const dz = dangerView(state, sectorOf(state).depth);   // 0.17.1: only a warning, never a gate
          events.push({ type: 'jumped', sector: state.sector, name: sectorOf(state).name, danger: dz.level, lose: dz.lose });
          state.arrived = { at: state.time, sector: state.sector };   // 0.15.3 fix: she is told they just got here
          spotPois(state);   // what the station's charts cover is known on arrival (quietly)
        }
        if (state.course && (act.type === 'travel' || act.type === 'jump') && !state.encounter) { state.course.i++; events.push(...courseLeg(state)); }   // 0.11.3: the next leg
      }
    }

    if (!state.warn) state.warn = { o2: false, fuel: false };
    if (state.ship.o2 < 30 && !state.warn.o2) { state.warn.o2 = true; events.push({ type: 'lowO2' }); }
    if (state.ship.o2 > 60) state.warn.o2 = false;
    if (state.ship.fuel < 20 && !state.warn.fuel) { state.warn.fuel = true; events.push({ type: 'lowFuel' }); }
    if (state.ship.fuel > 40) state.warn.fuel = false;
    if (state.ship.o2 <= 0) events.push(...tow(state, 'oxygen').events);
    else if (state.ship.hull <= 0) events.push(...tow(state, 'hull').events);
    if (state.companion) { events.push(...wantsTick(state)); promisesTick(state); }
    events.push(...contractsTick(state));   // 0.10.0: deadlines and lost crates
    events.push(...quotaTick(state));   // 0.16.0: the company's weekly quota
    if (state.course) {   // 0.11.3: the autopilot stops for trouble; the captain decides what next
      const why = state.encounter ? 'encounter' : events.some(e => e.type === 'towed') ? 'towed' : events.some(e => e.type === 'lowFuel') && state.ship.fuel < state.course.legs.slice(state.course.i + 1).filter(l => l.k === 'jump').length * CFG.jumpFuel + COURSE.reserve ? 'fuel' : events.some(e => e.type === 'lowO2') ? 'oxygen' : null;
      if (why) { events.push({ type: 'courseStopped', why, desc: state.course.desc }); state.course = null; }
    }
    for (const e of events) {
      if (e.type === 'hazard') stressAdd(state, e.partial ? 6 : 12);
      if (e.type === 'lowO2' || e.type === 'lowFuel') stressAdd(state, 6);
      if (e.type === 'jumped') stressAdd(state, 4);
      if (e.type === 'quotaMissed') stressAdd(state, 10);
      if (e.type === 'quotaSeized') stressAdd(state, 10);
      if (e.type === 'towed') { stressAdd(state, 25); energyAdd(state, -15); }
    }
    return events.concat(drainSkillNews(state));
  }

  // ---------- 0.5.2: drilling depth — scan, rock stability, careful / fast, veins ----------
  const DRILL = {
    read: { dc: 14, seam: 0.25, xp: 0.1 },   // 0.15.1: reading a steady rock (Survey): a success finds a seam 1 in 4, a critical always
    risk: [0, 0.08, 0.25, 0.4],          // chance per cycle that the rock bursts, by stability 0-3 (before her help)
    stabBonus: [0, 0, 1, 2],             // unstable rock gives more ore per cycle
    names: ['stable', 'slightly unstable', 'unstable', 'very unstable'],
    modes: {
      careful: { time: 4.5, fuel: 1, risk: 0.5, bonus: 0, label: 'Drill carefully' },
      fast:    { time: 3,   fuel: 2, risk: 1.5, bonus: 1, label: 'Drill fast' },
    },
    scanTime: 4, scanFuel: 1,            // her drones make the scan quicker (up to half)
    richChance: 0.04, richPerDepth: 0.04, // rich veins: rarer near home, more common deeper
    hitDmg: [6, 10], hitDmgVery: 4,      // damage 6-15, +4 on very unstable rock
  };
  function rockKey(sec, a) { return sec.id + ':' + a.id; }
  function scanned(state, sec, a) { return !!(state.scanned && state.scanned[rockKey(sec, a)]); }
  // The vein thins out: rich at first, poor at the end.
  function veinBonus(state, sec, a) {
    const f = asteroidLeft(state, sec, a) / a.amount;
    return (f > 0.6 ? 1 : f < 0.25 ? -1 : 0) + (a.rich && f >= 0.25 ? 1 : 0);
  }
  function tipsyDrill(state) { const c = state.together && state.together.tipsy ? tipsyStage(state, 'captain') : 'sober'; return c === 'merry' ? 1.2 : c === 'drunk' || c === 'wasted' ? 1.4 : 1; }
  function drillRisk(state, a, mode) {
    const help = state.companion && !(a.hazard && refusalActive(state)) ? crewHelp(state) : 0;
    const base = DRILL.risk[a.stability || 0] * DRILL.modes[mode].risk * tipsyDrill(state);   // 0.9.2: drilling tipsy
    return { base, withHelp: base * (1 - 0.6 * help) };
  }
  function drillYield(state, sec, a, mode) {
    return Math.max(1, CFG.drillYield + veinBonus(state, sec, a) + DRILL.stabBonus[a.stability || 0] + DRILL.modes[mode].bonus + (up(state, 'drill') >= 7 ? 2 : up(state, 'drill') >= 3 ? 1 : 0));
  }
  // What the panel shows: everything after a scan, only the ore type before.
  function rockView(state, sec, a) {
    const known = scanned(state, sec, a);
    const v = { scanned: known, ore: a.ore, looksCracked: !!a.hazard };
    if (!known) return v;
    const left = asteroidLeft(state, sec, a), f = left / a.amount;
    return Object.assign(v, {
      left, stability: a.stability || 0, stabilityName: DRILL.names[a.stability || 0], rich: !!a.rich,
      vein: f > 0.6 ? 'rich part of the vein' : f < 0.25 ? 'vein thinning out' : 'steady vein',
      modes: Object.fromEntries(Object.keys(DRILL.modes).map(m => [m, { risk: drillRisk(state, a, m).withHelp, yield: Math.min(left, drillYield(state, sec, a, m)), time: +(DRILL.modes[m].time * (1 - 0.12 * up(state, 'drill'))).toFixed(1), fuel: DRILL.modes[m].fuel }])),
    });
  }
  function scanFuel(state) { return up(state, 'scanner') >= 2 ? 0 : DRILL.scanFuel; }
  function startScan(state) {
    if (state.act) return fail('Busy: finish the current operation first.');
    if (state.loc.kind !== 'asteroid') return fail('Fly to an asteroid first.');
    const sec = sectorOf(state), a = sec.asteroids[state.loc.id];
    if (scanned(state, sec, a)) return fail('Already scanned.');
    const sf = scanFuel(state);
    if (state.ship.fuel < sf) return fail('Not enough fuel to run the scanner.');
    state.ship.fuel -= sf;
    const help = state.companion ? crewHelp(state) : 0;
    state.act = { type: 'scan', astId: a.id, elapsed: 0, duration: Math.max(1, DRILL.scanTime * (1 - 0.5 * help) * (up(state, 'scanner') >= 1 ? 0.75 : 1)) };
    return { ok: true, events: [] };
  }
  function finishScan(state, astId) {
    const sec = sectorOf(state), a = sec.asteroids[astId];
    if (!state.scanned) state.scanned = {};
    state.scanned[rockKey(sec, a)] = true;
    practice(state, 'survey', 1);   // 0.12.0
    return [{ type: 'scanned', ore: a.ore, stability: a.stability || 0, rich: !!a.rich, left: asteroidLeft(state, sec, a) }, ...contractsOnScan(state)];
  }

  function finishDrill(state, astId, mode) {
    const sec = sectorOf(state);
    const a = sec.asteroids[astId];
    const key = sec.id + ':' + a.id;
    const free = state.ship.cargoMax - cargoUsed(state);
    mode = DRILL.modes[mode] ? mode : 'careful';
    let got = Math.min(drillYield(state, sec, a, mode), asteroidLeft(state, sec, a), free);
    const events = [];
    // overruled: her drones stay out of a risk she refused
    const refused = !!(state.companion && a.hazard && refusalActive(state));
    const help = state.companion && !refused ? crewHelp(state) : 0;
    const risky = (a.stability || 0) > 0;
    const base = DRILL.risk[a.stability || 0] * DRILL.modes[mode].risk * tipsyDrill(state);   // 0.9.2: drilling tipsy
    // 0.12.0: a Mining roll against the burst; her drones make it easier (the difficulty with and without her help)
    const dc = dcFor(base * (1 - 0.6 * help)), ck = risky ? check(state, 'survey', dc) : null;
    // 0.15.1: on a steady rock the captain reads the seam (Survey): a find now and then, a critical cuts clean; it teaches, slowly
    const read = risky ? null : check(state, 'survey', DRILL.read.dc, [], { what: 'read', xpMul: DRILL.read.xp });
    if (ck && passed(ck) && ck.total < dcFor(base) && ck.d20 < 20) events.push({ type: 'assistAvoid' });
    if (ck && !passed(ck)) {
      const part = ck.outcome === 'partial';
      const dmg = Math.max(1, Math.round((DRILL.hitDmg[0] + Math.floor(roll(state) * DRILL.hitDmg[1]) + ((a.stability || 0) >= 3 ? DRILL.hitDmgVery : 0)) * armorMul(state, 'captain') * gradeDmg(ck)));
      state.ship.hull = Math.max(0, state.ship.hull - dmg);
      if (refused && !part) events.push({ type: 'overruledHit', trust: lose(state, 'trust', REFUSAL.hitTrust) });
      const lostUnit = got > 0 && !part ? 1 : 0;   // a partial: a knock, the ore stays
      got -= lostUnit;
      state.mined[key] = (state.mined[key] || 0) + lostUnit;
      const worn = part ? [] : wearHold(state, WEAR.hazard.stacks, WEAR.hazard.dmg);
      events.push({ type: 'hazard', dmg, lostUnit, worn, partial: part, outcome: ck.outcome, check: ck.line });
    }
    // a clean cut (a critical), or Rich cuts now and then: one unit more
    if (got > 0 && asteroidLeft(state, sec, a) - got > 0 && cargoUsed(state) + got < state.ship.cargoMax
      && ((ck && ck.outcome === 'crit') || (read && (read.outcome === 'crit' || (read.outcome === 'success' && roll(state) < DRILL.read.seam))) || (hasPerk(state, 'survey', 'rich') && roll(state) < 0.25))) {
      got += 1;
      const ckc = ck && ck.outcome === 'crit' ? ck : read && passed(read) ? read : null;
      events.push({ type: 'cleanCut', check: ckc ? ckc.line : null });
    }
    if (help >= 0.6 && got > 0 && roll(state) < 0.25 && asteroidLeft(state, sec, a) - got > 0 && cargoUsed(state) + got < state.ship.cargoMax) {
      got += 1;
      events.push({ type: 'assistBonus' });
    }
    state.mined[key] = (state.mined[key] || 0) + got;
    addItem(state, 'ore.' + a.ore, got, { origin: 'mined', owner: 'ship' });
    // deep unstable rock sometimes holds something rare (one roll per cycle, only with room in the hold)
    for (const L of LOOT.drill) {
      if (sec.depth < L.depth || (a.stability || 0) < L.stab || got <= 0) continue;
      if (roll(state) < L.chance * (a.stability || 0) && cargoUsed(state) < state.ship.cargoMax) {
        addItem(state, L.def, 1, { origin: 'found', q: 2 + (roll(state) < 0.2 ? 1 : 0) });
        events.push({ type: 'rareFind', def: L.def, qty: 1 });
      }
    }
    state.stats.mined += got;
    events.push({ type: 'mined', ore: a.ore, units: got, hazard: !!a.hazard, mode, left: asteroidLeft(state, sec, a),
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
  // 0.5 → 0.6: ore in the hold → ore stacks (quality 2, condition 100, mined); the locker → gifts of the captain;
  // her keepsakes → her things. Nothing is lost, nothing changes value.
  function migrateItems(state) {
    state.items = []; state.itemSeq = 0;
    for (const [ore, n] of Object.entries(state.cargo || {})) if (ITEM_DEFS['ore.' + ore] && n > 0) addItem(state, 'ore.' + ore, n, { origin: 'mined', owner: 'ship' });
    for (const [id, n] of Object.entries(state.locker || {})) if (ITEM_DEFS['gift.' + id] && n > 0) addItem(state, 'gift.' + id, n, { origin: 'bought', owner: 'captain' });
    const c = state.companion;
    for (const o of (c && c.owned) || []) if (ITEM_DEFS['gift.' + o.item]) { const it = addItem(state, 'gift.' + o.item, 1, { origin: 'given', owner: 'her', keepsake: true }); if (it) it.t = o.t || 0; }
    delete state.cargo; delete state.locker;
    if (c) delete c.owned;
    state.v = 3;
  }
  // 0.15.3: item condition is gone — a unique thing keeps its price in its value; a worn stack (under WORN_Q) is a step
  // rougher; then equal stacks go back together
  function foldCond(state) {
    if (!state.items.some(x => x.cond != null)) return;
    for (const x of state.items) {
      if (x.cond == null) continue;
      if (x.unique) { if (x.cond < 100) x.value = Math.max(1, Math.round((x.value || 1) * OLD_COND(x.cond))); }
      else if (x.cond < WORN_Q) x.q = Math.max(1, (x.q || 2) - 1);
      delete x.cond;
    }
    const out = [];
    for (const it of state.items) { const same = it.owner !== 'her' && !it.unique && out.find(x => !x.unique && stackKey(x) === stackKey(it)); if (same) same.qty += it.qty; else out.push(it); }
    state.items = out;
  }
  // 0.15.5 (shake-up): lamp / planter / sculpture are decorations; generic jewellery goes to its slot by its words, else a pendant
  const CAT_FOLD = { lamp: 'decor', planter: 'decor', sculpture: 'decor', jewelry: null };
  function jewelCat(text) { const t = String(text || '').toLowerCase(); return /earring|сережк|серьг/.test(t) ? 'earrings' : /bracelet|bangle|браслет/.test(t) ? 'bracelet' : /\bring\b|каблучк|кільц|кольц|перст/.test(t) ? 'ring' : 'amulet'; }
  const foldCat = (k, text) => !(k in CAT_FOLD) ? k : CAT_FOLD[k] || jewelCat(text);
  function foldCats(state) {
    for (const it of (state.items || [])) {
      const m = /^craft\.(\w+)$/.exec(it.def || '');
      if (!m || !(m[1] in CAT_FOLD)) continue;
      const k = foldCat(m[1], [it.name, it.desc, it.looks, it.en && it.en.name].join(' '));
      it.def = 'craft.' + k;
      if (k !== 'decor') it.tags = [...new Set((it.tags || []).concat(CRAFT.cats[k].tags))];
    }
    const C = state.contracts;
    if (C) for (const c of (C.active || []).concat(...Object.values(C.boards || {}).map(b => (b && b.offers) || []))) if (c && c.cat) c.cat = foldCat(c.cat, '');
    if (state.act && state.act.type === 'craft' && state.act.job) state.act.job.cat = foldCat(state.act.job.cat, state.act.job.idea || '');
    if (state.skills && state.skills.craft) state.skills.craft.recent = (state.skills.craft.recent || []).map(k => foldCat(k, ''));
  }
  function migrate(state) {
    if (state.v === 1) {               // 0.1.x saves: add the companion container
      state.companion = newCompanionState();
      state.warn = { o2: false, fuel: false };
      state.v = 2;
    }
    if (state.v === 2 && !state.companion) state.companion = newCompanionState();
    if (state.v === 2) migrateItems(state);   // 0.6.0: cargo, locker and her keepsakes become items
    if (state.v !== VERSION) throw new Error('version');
    items(state);
    foldCond(state);   // 0.15.3
    for (const it of (state.items || [])) if (it.tags && it.tags.some(t => t in TAG_FOLD)) it.tags = foldTags(it.tags);   // 0.15.4
    foldCats(state);   // 0.15.5
    if (state.together) {   // 0.15.6: «watch the nebula» became the one «watch the sky» (key stars)
      const T = state.together, nb = k => k === 'nebula' ? 'stars' : k;
      for (const r of T.recent || []) r.key = nb(r.key);
      if (T.offer) T.offer.key = nb(T.offer.key);
    }
    if (state.act && state.act.type === 'together' && state.act.key === 'nebula') state.act.key = 'stars';
    skills(state);
    prog(state);   // 0.12.0: the captain's skills start from the save's history
    body(state);
    wardrobe(state);
    pruneWardrobe(state);   // 0.14.0: things from old slots (underwear, stockings in feet) move to the new ones
    together(state);
    if (!state.ship.rooms) state.ship.rooms = {};
    if (state.together.speed && state.together.speed.live && state.companion) {   // 0.9.1: a card game left in the middle is a loss
      const ev = finishSpeed(state, { won: false, abandoned: true });
      if (ev.ok) recordEvents(state, ev.events);
    }
    if (!state.scanned) state.scanned = {};
    if (!state.ship.up) state.ship.up = {};
    if (!state.ship.cls) {   // 0.17.0: an older save gets the hull class its levels need (and that class's hull and hold); rooms above its slots stay until a bigger hull
      const top = Math.max(0, ...Object.values(state.ship.up)), c = Math.max(1, Math.min(HULL.classes.length, Math.ceil(top / 2)));
      state.ship.cls = c; state.ship.cargoMax += HULL.classes[c - 1].cargo;
    }
    if (state.map !== 2) {   // 0.11.0: the sectors were rebuilt — rocks moved, so what was mined and scanned starts afresh; the ship waits at the station
      state.map = 2; state.mined = {}; state.scanned = {}; state.fog = {};
      if (state.act && ['travel', 'drill', 'scan'].includes(state.act.type)) state.act = null;
      state.loc = { kind: 'station' };
      state.pos = stationPos(state);
      state.mapMoved = true;
    }
    if (!fogOf(state).length) revealHome(state);
    if (state.loc && state.loc.kind === 'station' && !state.act) dockRefill(state);
    const c = state.companion;
    if (!c.cond) c.cond = { energy: 80, stress: 15 };
    if (!c.gifts) c.gifts = [];
    checks(state);
    if (c.settings && c.settings.showRolls === undefined) c.settings.showRolls = true;
    if (!c.stage) c.stage = relStage(c.rel);
    if (c.rel) updateStage(state);   // 0.5.5: stages by meaning — an older save gets its stage re-checked (and she notices a change)
    if (!c.sectorsSeen) c.sectorsSeen = [state.sector || 0];
    // 0.6.2: wish hooks "item:x" are now "tag:x" (the same meaning: a thing with that tag)
    if (c.character && Array.isArray(c.character.interests)) for (const it of c.character.interests) if (it) it.hook = renameHook(it.hook);
    if (c.wants) {
      for (const w of c.wants.active || []) w.hook = renameHook(w.hook);
      for (const h of c.wants.history || []) h.key = renameHook(h.key);
      if (c.wants.recent) c.wants.recent.key = renameHook(c.wants.recent.key);
    }
    if (c.promises) for (const p of c.promises.active || []) p.what = renameHook(p.what);
    wants(state);
    promises(state);
    ledger(state);
    if (!state.gameId) state.gameId = gameIdOf(state.seed);   // 0.18.1: from the seed, so the main page and the beta give one old save the same id
    return state;
  }

  const api = {
    VERSION, BUILD, ORES, ORE_KEYS, CFG,
    STAT, TAG_STAT, itemStats, gearStats, statsText, skillEff, slotFor,
    BODY, KIT, kitPrice, ROLES, BAY, herRole, herSkillEff, REFINERY, FOOT, FOES, ROOM_FX, body, bodyView, wounded, buyKit, canBoard, boardShip, footAct, footActions, footView, newFoot, captainArms,
    SKILL, PERK, PERK_POOL, OUTCOME_WORD, prog, check, checkChance, critAtOf, footwork, engHands, speechMod, repairPrice, scrapRepair, scrapRepairView, SCRAP, QUOTA, quota, quotaView, payQuota, quotaTick, quotaDue, serviceView, chatHooks, ACT_EFFECT, DOME_SENSE, CAT_FOLD, foldCats, foldTags, TAG_FOLD, demandDc, talkChance, practice, perkOffer, takePerk, skillsView, skillLv, hasPerk, dcFor, grade, gradeDmg,
    hash32, mulberry32, sectorName, POI, NEB, OUTPOST, inNebula, nearNebula, steerChance, steerBonus, nebulaOnPath, skimNebula, atOutpost, outpostView, outpostNeed, outpostFuel, outpostAir, outpostCharts, outpostRumour, outpostGive, rumourOf, probeBonus, poisView, wreckView, probeSignature, scoutWreck, salvage, pickDebris, inDebris, poiKnown, poiSignal, spotPois, debrisOnPath, segCross, alongPath, COURSE, planCourse, orderCourse, cancelCourse, courseView, routeOf, trackedContract, setTrack, navView, KEEP_MAX, keepOf, setKeep, keptView, genSector, newGame, gameIdOf, saveSummary, setShipName, setupGame, START_STAGES, SHIP_NAME_MAX, sectorOf, stationPos, mapView, reveal, seen, rockSeen, senseRadius, fogOf, chartAround, asteroidLeft, cargoUsed, docked,
    testMaxRelationship, CABIN, cabin, cabinOpen, cabinView, askCabin, askShare, answerShare, cabinTick, cabinAskCheck, shareCheck, wantCandidates,
    WATCHES, watchView, TIPSY, tipsy, tipsyStage, hungover, tipsyEvent, TIPSY_EVENTS, PROJECTS, projects, projectDone, moment, celebrate,
    ROOM_UPGRADES, RITUAL, SPEED, HER_SKILL, buyRoom, hasRoom, isRitual, isClose, closeNow, intimateNow, bareMoment, bareLook, bareOff, BARE, ritualsView, ritualsTick, herPace, herDroneLevel,
    speedPace, newSpeed, speedFits, speedCan, speedPlay, speedFlip, speedHerTurn, speedDelay, speedLeft, finishSpeed,
    NPC, npcs, npcOf, npcTalkMemory, npcIdFor, npcTemplate, npcHerView, contactsView, attName, NPC_SAY, HER_SAY,
    CONTRACT, contracts, board, genOffer, takeContract, handOver, dropContract, contractsView, contractsTick, contractTitle, standing, standingName, orderFits, orderBonus, ORDER_Q,
    ROOMS, ACTIVITIES, herRoom, activitiesView, activityCheck, startActivity, finishActivity, together, OFFER, herOffer, setOffer, herIdea, offerKeys, GO, goTargets, setGo, herGo, followGo, dropIdea, ideasView, INVITE, inviteKeys, setInvite, herInvite, followInvite, pendingIdea, followIdea,
    ADULT_TAGS, herLikes, herLimits, TRYON, tryonItems, readPick, GYM, STRIP, stripPieces, stripLeft, stripView, stripNext, stopStrip, GEAR, DRESS, dressFor, wears, fightResult, useMedkit, toolSpeed, dodgeMul, forceMod, armorMul, foldCond,
    OUTFIT, wardrobe, discardThing, wardrobeZones, WARD_ZONES, slotOf, slotsOf, putOn, wornIds, itemTagsOf, wearItem, takeOff, askToWear, askTakeOff, wearKeys, herChange, HER_CHANGE, offSize, wearChoices, askWearChat, wearDecision, tasteMods, outfitView, outfitLook, outfitAhead, photoScene, PHOTO, modestOf, setItemEn, itemsNeedEn, inDangerNow,
    GIFTS, DECOR, giveThing, placeDecor, decorItems, cosiness, droneBonus,
    PILE, pile, toPile, pileView, pileTake, pileDrop, pileLeave, CRAFT, craftPic, craftPlanView, startCraft, finishCraft, nameCrafted, craftView, craftLevel, craftLine, matchCraft, itemName, itemPrice,
    GOODS, STATIONS, TRADE, LOOT, FOUND, foundThing, findName, WEAR, rollLoot, wearHold, giftReachable, stationType, stationStock, marketView, buyGoods, sellItem, sellItemPreview, sellPrice, buyPrice, demand,
    ITEM_DEFS, RARITY, STORE, items, addItem, takeItem, countItem, holdOre, lockerUsed, hookFits, inventoryView, sellOre, migrateItems,
    price, sellPreview, travelCost, stranded,
    startTravel, stopTravel, startDrill, startJump, sellAll, refuel, repair, requestTow, tick,
    serialize, deserialize,
    ITEMS, REST, buyItem, giveItem, startRest, crewHelp, crewEffects,
    CHECK, resolveAttempt, commitAttempt, pressureView, agreedGoals, relaxPressure,
    getState, eventInfo, recordEvents, drainEvents, peekEvents, applyCompanionMeta, relView, todayView, capFull, relStage, setStartStage, REL, STAGE_NEEDS, actGain, actGainRaw, MOMENT, moments, addMoment, hurtMoment, momentOf, momentWeight, bondReady, updateStage, BOND, bondWait, bondView, LIFE, herSex, captainSex, noWoman, femOnly, FEM,
    WANT, HOOKS, HOOK_KEYS, wantsTick, wantsView, recentWish, noteTalk, declineWant, wants,
    PROMISE, makePromise, promisesView, promises,
    REFUSAL, refusalActive, refusalView,
    UPGRADES, WEAPONS, upgradeView, buyUpgrade, hullMax, scanFuel, TIER, HULL, UP_MAX, upPrice, upCap, hullClass, hullView, buyHull, removeRoom, realTime, fuelPriceOf, THREAT, threatMul, difficulty, setDifficulty, foeMul, dangerView, AMBUSH, HUNT, ambushChance, maybeAmbush, hunt, huntView,
    DRILL, rockView, startScan, drillRisk, drillYield, veinBonus,
    FOOT_HER, footHerOpts, LAIR, BOSS_SAY, BOSS_FIRST, BOSS_EPITHET, bossOf, bossName, lairView, atLair, payToll, attackLair, sneakLair, lairHere, tollActive, guardUp, footHerIdea, SORTIE, DECK, HAZARD, wreckPlan, deckMem, sortieCan, startSortie, sortieAct, sortieActions, sortieHerOpts, sortieView, sortieEnd, sortieIdea, scavChance, backCost, suitAir, RETIRE, retireView, retireSave, retireTake, retireNow, MOD, modBonus, modValue, modText, foundModule, modulesView, fitModule, removeModule, tierOf, rollRarity, rollProps, RARE, compareWorn, scrapThing, scrapOf,
    SHIPCHK, HER_SKILL_NAMES, herProg, herPractice, herCrew, d20Odds, learnFrom, pincerState, drainPractice,
    ENC, PIRATE, PIRATE_KINDS, ABILITIES, BANDS, YOU_ACTIONS, COMP_ACTIONS, shipCombat, pirate, newCombat, combatStep, autoChoice, autoFight, fightOdds,
    abilitiesOf, abilityState, nextIntent, intentView, combatAct, combatAuto, combatView, POWER, setPower, autoPower, BARK_KEYS, barkKey,
    reportData, reportText, resetLedger, ledger, appreciate, APPRECIATE,
    maybeEncounter, encounterOptions, chooseEncounter, closeEncounter, encounterView, injured,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SD = api;
})(typeof window !== 'undefined' ? window : globalThis);
