/* SpaceDream - core game logic (no UI, no AI). Pure functions over a plain state object. */
(function (root) {
  'use strict';

  const VERSION = 2;          // save format version
  const BUILD = '0.4.9.17';      // game build, shown in-game and in the file name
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
      settings: { provider: 'stub', model: '', koboldUrl: 'http://localhost:5001', lang: 'English', adult: false, dailyLimit: 0.5, react: true, showRolls: true },
      rel: { trust: 30, affinity: 25, intimacy: 5, day: 0, gained: { trust: 0, affinity: 0, intimacy: 0 } },
      mood: 'calm', events: [], seq: 0, seen: 0, lastReact: -1e9, stage: 'acquaintances', sectorsSeen: [0],
      cond: { energy: 80, stress: 15 },   // computed by the game from events; nobody can talk it away
      owned: [],                           // keepsakes she was given: [{ item, t }]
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
  }
  function relStage(rel) {
    const avg = (rel.trust + rel.affinity + rel.intimacy) / 3;
    return avg >= 75 ? 'devoted' : avg >= 55 ? 'close' : avg >= 35 ? 'friends' : avg >= 15 ? 'acquaintances' : 'strangers';
  }
  const STAGES = ['strangers', 'acquaintances', 'friends', 'close', 'devoted'];
  const STAGE_AT = { acquaintances: 15, friends: 35, close: 55, devoted: 75 };
  const STAGE_SLACK = 2;   // a stage is lost only when the average falls 2 below its threshold: no flicker at the edge
  const STAGE_FACT = {
    strangers: 'The captain and I are strangers again; whatever we had is gone.',
    acquaintances: 'The captain and I are acquaintances: we work together and are getting to know each other.',
    friends: 'The captain and I became real friends.',
    close: 'The captain and I grew close; there is attraction between us.',
    devoted: 'The captain and I are deeply bonded, together in all but name.',
  };
  // Re-check the stage after any relationship change. A change is an event she reacts to and remembers.
  function updateStage(state) {
    const c = state.companion, r = c.rel;
    const avg = (r.trust + r.affinity + r.intimacy) / 3;
    let i = STAGES.indexOf(c.stage || relStage(r));
    if (i < 0) i = STAGES.indexOf(relStage(r));
    const from = STAGES[i];
    while (i < STAGES.length - 1 && avg >= STAGE_AT[STAGES[i + 1]]) i++;
    while (i > 0 && avg < STAGE_AT[STAGES[i]] - STAGE_SLACK) i--;
    c.stage = STAGES[i];
    if (c.stage !== from) {
      const up = STAGES.indexOf(c.stage) > STAGES.indexOf(from);
      pushCompanionEvent(state, 'stage', 3, `Your relationship with the captain has changed: ${up ? 'you grew closer and are now' : 'you drifted apart and are now'} ${c.stage} (before: ${from}).`, { from, to: c.stage, fact: STAGE_FACT[c.stage] });
    }
    return c.stage;
  }
  function pushCompanionEvent(state, type, importance, text, extra) {
    const c = state.companion;
    c.events.push(Object.assign({ seq: ++c.seq, type, importance, text, time: Math.floor(state.time) }, extra || {}));
    if (c.events.length > 20) c.events.splice(0, c.events.length - 20);
  }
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
    if (Object.keys(applied).length) {
      pushCompanionEvent(state, 'rel', 1, 'Relationship: ' + Object.entries(applied).map(([k, d]) => `${k} ${d > 0 ? '+' : '−'}${Math.abs(d)}`).join(', ') + ' (how the talk went)');
      updateStage(state);
    }
    return { applied, mood: c.mood, hint };
  }

  // ---------- meaning layer: things that exist, her condition, her real help ----------
  const ITEMS = {
    snacks:  { name: 'Station snacks',        price: 10,  cat: 'food',  kind: 'consumable', desc: 'Small energy boost.',              fx: { energy: 8,  stress: -3 } },
    coffee:  { name: 'Real coffee beans',     price: 25,  cat: 'food',  kind: 'consumable', desc: 'Good coffee. Energy up.',          fx: { energy: 22, stress: -6 } },
    scifi:   { name: 'Sci-fi novel datachip', price: 40,  cat: 'books', kind: 'keepsake',   desc: 'Something to read in downtime.',   fx: { stress: -15, affinity: 2 } },
    modkit:  { name: 'Drone mod kit',         price: 90,  cat: 'tech',  kind: 'keepsake',   desc: 'Toys for her drones.',             fx: { stress: -10, trust: 2 } },
    vinyl:   { name: 'Vintage vinyl record',  price: 120, cat: 'music', kind: 'keepsake',   desc: 'Rare record. She would love it.',  fx: { stress: -25, affinity: 3, intimacy: 1 } },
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
    // something she asked for never counts as a stale repeat: it is what she wanted
    const wanted = (c.wants ? c.wants.active : []).some(w => w.kind === 'gift' || w.kind === 'calm' || w.hook === 'item:' + it.cat);
    const same = wanted ? 0 : c.gifts.filter(g => g.item === id && state.time - g.t < GIFT_WINDOW).length;
    const mult = Math.pow(0.5, same);
    state.locker[id]--;
    if (!state.locker[id]) delete state.locker[id];
    if (it.fx.energy) energyAdd(state, it.fx.energy * mult);
    if (it.fx.stress) stressAdd(state, it.fx.stress * mult);
    for (const k of REL_KEYS) if (it.fx[k]) c.rel[k] = clamp01(c.rel[k] + Math.round(it.fx[k] * mult));
    c.gifts.push({ item: id, t: state.time });
    if (c.gifts.length > 40) c.gifts.splice(0, c.gifts.length - 40);
    if (it.kind === 'keepsake') { if (!c.owned) c.owned = []; c.owned.push({ item: id, t: Math.floor(state.time) }); }
    updateStage(state);
    return { ok: true, events: [{ type: 'gift', item: id, repeat: same, wanted }] };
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
    noticeAt: 1,                // pressure on this goal before the attempt: 1 = she notices you push
    hurtAt: 2,                  // 2+ = she understands what is going on: trust (and affinity for intimacy) -1, stress +5
    hurtDayCap: 3,              // max loss per stat per game day from pushing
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
    for (const [key, w] of Object.entries(CHECK.stat[a.type])) sv += rel[key] * w;
    const sm = Math.max(-5, Math.min(5, Math.round((sv - 50) / 10)));
    const main = CHECK.main[a.type];
    add(sm, 'relationship', sm < 0 ? `your ${main} toward the captain is still low` : `you have real ${main} toward the captain`);
    if (a.type === 'intimacy') add(CHECK.stageMod[stage], 'stage', CHECK.stageMod[stage] < 0 ? `it is early in your relationship (${stage}) for this` : `you are ${stage}, this fits where you are`);
    if (k.energy < 30) add(-2, 'energy', 'you are exhausted');
    if (k.stress > 80) add(-4, 'stress', 'you are badly stressed');
    else if (k.stress > 60) add(-2, 'stress', 'you are stressed');
    const moodMod = { annoyed: -2, sad: -2, tired: -1, worried: -1, happy: 1, playful: 1, excited: 1, tender: a.type === 'intimacy' ? 2 : 1 }[mood] || 0;
    add(moodMod, 'mood', moodMod < 0 ? `you are ${mood}` : `you are in a good mood (${mood})`);
    if ((c.gifts || []).some(g => state.time - g.t < CHECK.giftWindow)) add(1, 'gift', 'you are still warm from the captain\'s gift');
    if ((c.events || []).some(e => (e.type === 'hazard' || e.type === 'towed') && state.time - e.time < CHECK.badWindow)) add(-2, 'trouble', 'something bad just happened to the ship; you are not in the mood');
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
        stressAdd(state, 5);
      }
      if (noticed) c.mood = 'annoyed';
    }

    const reasons = mods.filter(m => outcome === 'success' ? m.v > 0 : outcome === 'refused' ? m.v < 0 : true)
      .sort((x, y) => Math.abs(y.v) - Math.abs(x.v)).slice(0, 4).map(m => m.why);
    if (gated) reasons.unshift(`it is far too early in your relationship (${stage}) for this`);
    const word = gated ? 'refused (too early)' : crit === 'success' ? 'critical success' : crit === 'fail' ? 'critical fail' : outcome === 'partial' ? 'not now' : outcome;
    const sign = v => (v < 0 ? ' − ' : ' + ') + Math.abs(v);
    const what = `${cap(a.type)} (${a.goal.replace(/^[a-z]+:/, '').replace(/_/g, ' ')})`;   // shows how the classifier read the message
    const line = gated
      ? `🎲 ${what}: too early for this (${stage}) — refused`
      : `🎲 ${what}: ${d20}${mods.map(m => `${sign(m.v)} (${m.label})`).join('')} = ${String(total).replace('-', '−')} vs ${dc} — ${word}`;
    const changeText = Object.entries(changes).map(([k, d]) => `${k} ${d > 0 ? '+' : '−'}${Math.abs(d)}`).join(', ');
    const fullLine = changeText ? `${line} · ${changeText}` : line;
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
  };
  // Personal wants come only from this catalog: things the game can verify. The model picks hooks from the character sheet.
  const HOOKS = {
    'ore:ice': 'Ice ore', 'ore:ferrite': 'Ferrite ore', 'ore:cobalt': 'Cobalt ore', 'ore:crystal': 'Crystal ore',
    'item:music': 'music', 'item:books': 'books', 'item:tech': 'tech', 'item:food': 'food and drinks',
    'place:new_sector': 'new sectors', 'place:deep_sector': 'deep sectors',
    'act:rest': 'downtime', 'act:drill': 'mining runs', 'act:risk': 'risky work on cracked rocks',
  };
  const HOOK_KEYS = Object.keys(HOOKS);
  const UNIVERSAL = ['rest', 'calm', 'attention', 'together', 'date', 'newPlace', 'gift'];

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
      case 'newPlace': return 'to see a new sector (an FTL jump somewhere new)';
      case 'gift': return 'a small gift from the captain';
    }
    const [k, v] = String(w.hook || '').split(':');
    if (k === 'ore') return `${ORES[v].name} ore: mine ${w.need} units${why}`;
    if (k === 'item') return `a gift: ${{ music: 'something with music', books: 'a book', tech: 'some tech', food: 'something to eat or drink' }[v]}${why}`;
    if (v === 'new_sector') return `to see a new sector${why}`;
    if (v === 'deep_sector') return `to go to a deeper sector (depth 2 or more)${why}`;
    if (v === 'rest') return `downtime together at the station${why}`;
    if (v === 'drill') return `a proper mining run: drill ${w.need} units${why}`;
    if (v === 'risk') return `to drill a cracked, hazardous asteroid${why}`;
    return 'something';
  }
  function wantShort(w) {
    if (w.kind !== 'hook') return { rest: 'rest', calm: 'some quiet', attention: 'your attention', together: 'time together', date: 'a date', newPlace: 'a new sector', gift: 'a gift' }[w.kind];
    const [k, v] = w.hook.split(':');
    if (k === 'ore') return `${ORES[v].name} ×${w.need}` + (w.got ? ` (${w.got}/${w.need})` : '');
    if (k === 'item') return `a gift: ${v}`;
    return { new_sector: 'a new sector', deep_sector: 'a deep sector', rest: 'downtime together', drill: `a mining run (${w.got || 0}/${w.need})`, risk: 'a risky rock' }[v];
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
    else if (stage === 2) add(wishes, { kind: 'together' });
    if (state.time - W.lastNew > WANT.newPlaceAfter) add(wishes, { kind: 'newPlace' });
    if (state.time - lastGift > WANT.giftAfter) add(wishes, { kind: 'gift' });
    const justGot = cat => (c.gifts || []).some(g => ITEMS[g.item] && ITEMS[g.item].cat === cat && state.time - g.t < GIFT_WINDOW);
    for (const it of interests(state)) {
      if (it.hook.startsWith('item:') && justGot(it.hook.slice(5))) continue;   // she just got this kind of thing: no want for it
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
    const ch = [];
    const d = gainCapped(state, 'affinity', 2); if (d) ch.push(`affinity +${d}`);
    stressAdd(state, -10);
    if (c.mood === 'sad' || c.mood === 'annoyed') c.mood = 'happy';
    pushCompanionEvent(state, 'want', 2, `The captain did what you wanted: ${wantDesc(w)}. You are glad, and it means something to you.`, { stage: 'done', note: `Done: ${wantShort(w)}` + (ch.length ? ` · ${ch.join(', ')}` : '') });
    if (ch.length) updateStage(state);
  }
  // Does this game event fulfil one of her wants?
  function wantsOnEvent(state, e, ctx) {
    const W = wants(state);
    for (const w of W.active.slice()) {
      const h = w.hook || '';
      let done = false;
      if (e.type === 'rested') done = ['rest', 'calm', 'together', 'date'].includes(w.kind) || h === 'act:rest';
      else if (e.type === 'gift') {
        const cat = ITEMS[e.item] && ITEMS[e.item].cat;
        done = w.kind === 'gift' || w.kind === 'calm' || h === 'item:' + cat;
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
    kept: 2,       // trust when kept (daily cap applies)
    broken: 3,     // trust when broken (no cap: a broken word is a deliberate thing)
    targets: ['rest', 'gift', 'item:music', 'item:books', 'item:tech', 'item:food', 'ore:ice', 'ore:ferrite', 'ore:cobalt', 'ore:crystal',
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
    if (k === 'item') return `a gift: ${{ music: 'something with music', books: 'a book', tech: 'some tech', food: 'something to eat or drink' }[v]}`;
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
      pushCompanionEvent(state, 'promise', 3, `The captain broke a promise to you: ${promiseDesc(p)}. It did not happen. You are hurt; it is about their word, not the thing.`,
        { stage: 'broken', note: `Promise broken: ${promiseShort(p)}` + (d ? ` · trust −${-d}` : ''), fact: `The captain promised me ${promiseDesc(p)} and broke that promise.` });
      updateStage(state);
    }
  }
  function keepPromise(state, p) {
    const P = promises(state);
    P.active.splice(P.active.indexOf(p), 1);
    const d = gainCapped(state, 'trust', PROMISE.kept);
    pushCompanionEvent(state, 'promise', 2, `The captain kept a promise to you: ${promiseDesc(p)}. They kept their word.`,
      { stage: 'kept', note: `Promise kept: ${promiseShort(p)}` + (d ? ` · trust +${d}` : ''), fact: `The captain promised me ${promiseDesc(p)} and kept their word.` });
    if (d) updateStage(state);
  }
  function promisesOnEvent(state, e, ctx) {
    for (const p of promises(state).active.slice()) {
      const w = p.what;
      let done = false;
      if (e.type === 'rested') done = w === 'rest';
      else if (e.type === 'gift') done = w === 'gift' || w === 'item:' + (ITEMS[e.item] && ITEMS[e.item].cat);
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
      wants: wantsView(state).map(w => ({ desc: w.desc, level: w.level })),
      promises: promisesView(state).map(p => ({ desc: p.desc, minutesLeft: Math.ceil(p.left / 60) })),
      refusal: refusalView(state) ? refusalView(state).what : null,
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
        if (e.wanted) return [3, `The captain gave you a gift: ${it.name}. This is exactly what you asked for: they listened, and it means a lot to you.`];
        return [big ? 3 : 2, `The captain gave you a gift: ${it.name}` + (e.repeat ? ' (you already got this recently; react briefly).' : big ? ' (a keepsake, something personal and meaningful; this matters to you).' : ' (a small everyday thing; a short reaction is enough).')];
      }
      case 'bought': return [0, `Bought ${ITEMS[e.item].name}.`];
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
      case 'lowO2': return [2, 'Oxygen dropped below 30%.'];
      case 'lowFuel': return [2, 'Fuel dropped below 20%.'];
      default: return [0, e.type];
    }
  }
  // Shared life changes how she feels; capped per game day like everything else.
  const LIFE = {
    sold:        { min: 100, trust: 1, why: 'a good run together' },
    assistAvoid: { trust: 1, why: 'you relied on her drones and they saved the ship' },
    jumpedNew:   { affinity: 1, why: 'a new sector, explored together' },
    rested:      { affinity: 1, why: 'downtime together' },
    hazard:      { trust: -1, why: 'the ship got hit' },
    towed:       { trust: -2, why: 'we ended up towed back' },
  };
  function lifeEffect(state, e) {
    const c = state.companion;
    let rule = null;
    if (e.type === 'sold' && e.earned >= LIFE.sold.min) rule = LIFE.sold;
    else if (e.type === 'assistAvoid') rule = LIFE.assistAvoid;
    else if (e.type === 'hazard') rule = LIFE.hazard;
    else if (e.type === 'towed') rule = LIFE.towed;
    else if (e.type === 'jumped') {
      if (!c.sectorsSeen) c.sectorsSeen = [0];
      if (!c.sectorsSeen.includes(state.sector)) { c.sectorsSeen.push(state.sector); rule = LIFE.jumpedNew; }
    } else if (e.type === 'rested') {
      const day = Math.floor(state.time / REL.gameDay);
      if (c.restDay !== day) { c.restDay = day; rule = LIFE.rested; }
    }
    if (!rule) return;
    const changes = [];
    for (const k of REL_KEYS) {
      if (!rule[k]) continue;
      const d = rule[k] > 0 ? gainCapped(state, k, rule[k]) : lose(state, k, -rule[k]);
      if (d) changes.push(`${k} ${d > 0 ? '+' : '−'}${Math.abs(d)}`);
    }
    if (changes.length) {
      pushCompanionEvent(state, 'rel', 1, `Relationship: ${changes.join(', ')} (${rule.why})`);
      updateStage(state);
    }
  }
  const WANT_NOTE = { new: 'wants', ask: 'is still waiting for', insist: 'insists on', ignored: 'feels ignored about' };
  function recordEvents(state, events) {
    const c = state.companion;
    for (const e of events) {
      const [importance, text] = eventInfo(e);
      let extra;
      if (e.type === 'want') {
        const name = (c.character && c.character.name) || 'She';
        extra = { stage: e.stage, note: `${name} ${WANT_NOTE[e.stage] || ''}: ${e.want.short}` + (e.changes && e.changes.length ? ` · ${e.changes.join(', ')}` : '') };
        if (e.stage === 'ignored') extra.fact = `I wanted ${e.want.desc}, and the captain ignored it.`;
      }
      if (e.type === 'overruled' || e.type === 'overruledHit') {
        const name = (c.character && c.character.name) || 'She';
        extra = { note: (e.type === 'overruled' ? `You overruled ${name}: no drone cover` : `${name} warned you`) + (e.trust ? ` · trust −${-e.trust}` : '') };
        if (e.fact) extra.fact = e.fact;
      }
      if (importance > 0) pushCompanionEvent(state, e.type, importance, text, extra);
      const newSector = e.type === 'jumped' && !(c.sectorsSeen || [0]).includes(state.sector);
      if (newSector) wants(state).lastNew = state.time;
      lifeEffect(state, e);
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
    // fuel burns in fractions (99.4 is possible): round the need up, or the tank could never be topped up to 100
    const need = Math.ceil(CFG.fuelMax - state.ship.fuel - 1e-9);
    if (need <= 0) return fail('Tank is already full.');
    const units = Math.min(need, Math.floor(state.credits / CFG.fuelPrice));
    if (units <= 0) return fail('Not enough credits.');
    state.ship.fuel = Math.min(CFG.fuelMax, state.ship.fuel + units);
    state.credits -= units * CFG.fuelPrice;
    return { ok: true, events: [{ type: 'refuel', units }] };
  }

  function repair(state) {
    if (!docked(state)) return fail('Dock at a station to repair.');
    const need = Math.ceil(CFG.hullMax - state.ship.hull - 1e-9);
    if (need <= 0) return fail('Hull is intact.');
    const pts = Math.min(need, Math.floor(state.credits / CFG.repairPrice));
    if (pts <= 0) return fail('Not enough credits.');
    state.ship.hull = Math.min(CFG.hullMax, state.ship.hull + pts);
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
          relaxPressure(state, 1);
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
    if (state.companion) { events.push(...wantsTick(state)); promisesTick(state); }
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
    // overruled: her drones stay out of a risk she refused
    const refused = !!(state.companion && a.hazard && refusalActive(state));
    const help = state.companion && !refused ? crewHelp(state) : 0;
    const hazardRoll = a.hazard ? roll(state) : 1;
    if (a.hazard && hazardRoll >= CFG.hazardChance * (1 - 0.6 * help) && hazardRoll < CFG.hazardChance) {
      events.push({ type: 'assistAvoid' });
    }
    if (a.hazard && hazardRoll < CFG.hazardChance * (1 - 0.6 * help)) {
      const dmg = 6 + Math.floor(roll(state) * 10);
      state.ship.hull = Math.max(0, state.ship.hull - dmg);
      if (refused) events.push({ type: 'overruledHit', trust: lose(state, 'trust', REFUSAL.hitTrust) });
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
    events.push({ type: 'mined', ore: a.ore, units: got, hazard: !!a.hazard, left: asteroidLeft(state, sec, a),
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
    checks(state);
    if (c.settings && c.settings.showRolls === undefined) c.settings.showRolls = true;
    if (!c.stage) c.stage = relStage(c.rel);
    if (!c.sectorsSeen) c.sectorsSeen = [state.sector || 0];
    wants(state);
    promises(state);
    return state;
  }

  const api = {
    VERSION, BUILD, ORES, ORE_KEYS, CFG,
    hash32, mulberry32, genSector, newGame, sectorOf, asteroidLeft, cargoUsed, docked,
    price, sellPreview, travelCost, stranded,
    startTravel, stopTravel, startDrill, startJump, sellAll, refuel, repair, requestTow, tick,
    serialize, deserialize,
    ITEMS, REST, buyItem, giveItem, startRest, crewHelp, crewEffects,
    CHECK, resolveAttempt, commitAttempt, pressureView, relaxPressure,
    getState, eventInfo, recordEvents, drainEvents, peekEvents, applyCompanionMeta, relView, relStage, setStartStage, REL, updateStage, LIFE,
    WANT, HOOKS, HOOK_KEYS, wantsTick, wantsView, noteTalk, declineWant, wants,
    PROMISE, makePromise, promisesView, promises,
    REFUSAL, refusalActive, refusalView,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SD = api;
})(typeof window !== 'undefined' ? window : globalThis);
