// SpaceDream — the new ship fight (prototype, 0.19 line). Rules only, no DOM, no AI.
// One turn: energy and a hand of cards drawn from the ship's deck. A fight is a group of 1-4 enemy ships; each shows
// its move for this turn (a list of hits, maybe shields, maybe a special). You pick a target for each gun card:
// what dies before the end of the turn does not hit. Every part of a move has its own answers, no card wins alone:
//   shots — shields          missiles — go through shields: drones shoot them down
//   one big hit (heavy shot, ram, bomb) — a hard burn dodges it (before firing; the guns then do less)
//   charging — deal enough to it this turn or jam it   shields up / shields from a tender — jam, pierce, or hold fire
//   breaking off — finish it or jam it                 tenders and carriers — kill them first, or jam them
// Enemies answer the fight: missiles when you hide behind shields, fury when a friend dies, the last tender runs.
// Guns heat up: too much shooting in a row overheats and costs energy next turn.
// 1d: the deck is the ship. The gun model sets a family of cards (lasers, plasma, rails, ion, fusion); shields, engine,
// armour, drill and scanner levels set the numbers and open better cards; the hull class sets energy and hand; modules
// work all fight long (relics); the captain's skills and her role skills sharpen the cards. Enemies grow by tier.
(function (root) {
  'use strict';
  const FIGHT = {
    breakAt: 10, maxFoes: 4, rage: 1.3, hideAt: 10, foeHull: 1.2, foeDmg: 1.3,
    diff: { easy: 0.85, normal: 1, hard: 1.1 },
    // enemies by tier (T1-T5): hull and damage multipliers
    tierHull: [0.68, 1.31, 1.53, 2.32, 4.51], tierDmg: [1.58, 2.23, 3.68, 4.6, 7.0],
  };
  // ---------------- her in the fight (2): stress, the breaking point, afflictions and virtues ----------------
  // Stress comes from what the fight does to the ship (the hull lost, big hits, an EMP, a boarder on the hull) and eases with kills.
  // At 100: a resolve roll d20 + trust/10 vs dc. Success: a virtue (she acts on her own, for us); failure: an affliction
  // (she acts on her own, against the plan). A second 100 while afflicted: she is out for the fight (her cards dead).
  const HER = { crisis: 100, dc: 19, hull: 40, big: 0.15, bigS: 5, emp: 5, latch: 6, kill: 3, killSmall: 1, calmAt: 30, vir: 50, aff: 70,
    steady: 15, rest: 30, restCost: 2, winEase: 10,
    moods: {
      panic:    { aff: true, name: 'Panicking', text: 'Two Panic cards in the deck: in hand at the end of the turn, +8 stress each; play one to calm her a little.' },
      stubborn: { aff: true, name: 'Stubborn', text: 'She argues every order: her cards cost 1 more.' },
      reckless: { aff: true, name: 'Reckless', text: 'She plays one of her cards herself at the start of the turn, on our energy, at a random target; our shields −25%.' },
      steady:   { vir: true, name: 'Steady', text: 'She breaks the worst charge, EMP or boarding herself each turn (or downs a missile).' },
      fierce:   { vir: true, name: 'Fierce', text: 'Her calm lifts the crew: guns +10%.' },
    } };
  // ---------------- the ship (the same keys as the game: up levels 0-10, hull class 1-5, modules { k, v }) ----------------
  const WEAPONS = [{ name: 'mining laser', dmg: 8 }, { name: 'pulse laser', dmg: 9 }, { name: 'heavy laser', dmg: 10 }, { name: 'plasma lance', dmg: 12 },
    { name: 'twin plasma lance', dmg: 13 }, { name: 'rail driver', dmg: 14 }, { name: 'heavy rail driver', dmg: 16 }, { name: 'ion cannon', dmg: 17 },
    { name: 'heavy ion cannon', dmg: 19 }, { name: 'fusion lance', dmg: 21 }, { name: 'nova lance', dmg: 23 }];
  const CLASSES = [
    { name: 'Scout', hull: 0, energy: 3, hand: 5, extra: 0 }, { name: 'Prospector', hull: 20, energy: 3, hand: 5, extra: 1 },
    { name: 'Hauler', hull: 40, energy: 4, hand: 6, extra: 2 }, { name: 'Frigate', hull: 70, energy: 4, hand: 6, extra: 3 },
    { name: 'Cruiser', hull: 100, energy: 5, hand: 7, extra: 4 }];
  const MODS = { shield: 'Shield booster', plating: 'Armour plating', gun: 'Weapon coupler', thruster: 'Efficient thruster', drill: 'Drill governor', scanner: 'Sensor array' };
  // a stock ship for each tier (what a captain who keeps up usually flies)
  const PRESETS = {
    T1: { cls: 1, up: { weapon: 1, shields: 1, engine: 1, armor: 1, drill: 1, scanner: 1 }, mods: [], her: { drones: 20, tech: 20 }, sk: { piloting: 15, combat: 15, engineering: 15, survey: 15, speechcraft: 15 } },
    T2: { cls: 2, up: { weapon: 3, shields: 3, engine: 2, armor: 3, drill: 2, scanner: 2 }, mods: [{ k: 'gun', v: 3 }], her: { drones: 35, tech: 35 }, sk: { piloting: 30, combat: 30, engineering: 30, survey: 30, speechcraft: 30 } },
    T3: { cls: 3, up: { weapon: 5, shields: 5, engine: 4, armor: 5, drill: 3, scanner: 3 }, mods: [{ k: 'shield', v: 6 }, { k: 'plating', v: 20 }], her: { drones: 50, tech: 50 }, sk: { piloting: 45, combat: 45, engineering: 45, survey: 45, speechcraft: 45 } },
    T4: { cls: 4, up: { weapon: 7, shields: 7, engine: 6, armor: 7, drill: 4, scanner: 4 }, mods: [{ k: 'gun', v: 6 }, { k: 'shield', v: 8 }, { k: 'thruster', v: 8 }], her: { drones: 65, tech: 65 }, sk: { piloting: 60, combat: 60, engineering: 60, survey: 60, speechcraft: 60 } },
    T5: { cls: 5, up: { weapon: 9, shields: 9, engine: 8, armor: 9, drill: 5, scanner: 5 }, mods: [{ k: 'gun', v: 8 }, { k: 'shield', v: 10 }, { k: 'plating', v: 40 }, { k: 'scanner', v: 60 }, { k: 'thruster', v: 10 }], her: { drones: 80, tech: 80 }, sk: { piloting: 75, combat: 75, engineering: 75, survey: 75, speechcraft: 75 } },
  };
  // a random ship of a tier (the same budget, another mix: another gun family, other modules)
  function randomShip(tier, seed) {
    const f = { r: (seed >>> 0) || 7 }; rng(f);
    const t = Math.max(1, Math.min(5, tier)), P = JSON.parse(JSON.stringify(PRESETS['T' + t])), cap = 2 * t;
    for (const k of Object.keys(P.up)) P.up[k] = Math.max(0, Math.min(cap, P.up[k] + Math.floor(rng(f) * 3) - 1));
    P.up.weapon = Math.max(0, Math.min(10, cap - 3 + Math.floor(rng(f) * 4)));
    const kinds = Object.keys(MODS), n = t - 1 + (rng(f) < 0.5 ? 1 : 0);
    P.mods = [];
    for (let i = 0; i < Math.min(n, t); i++) { const k = kinds[Math.floor(rng(f) * kinds.length)]; P.mods.push({ k, v: Math.round({ shield: 3, plating: 10, gun: 2, thruster: 4, drill: 4, scanner: 30 }[k] * (1 + 0.5 * (t - 1))) }); }
    return P;
  }
  // The gun families. d = the gun's damage on the fight's scale. Each: a basic shot, a heavy shot, a special.
  const FAMILY = [[0, 2, 'laser'], [3, 4, 'plasma'], [5, 6, 'rail'], [7, 8, 'ion'], [9, 10, 'fusion']];
  const familyOf = w => FAMILY.find(x => w >= x[0] && w <= x[1])[2];
  const GUNS = {
    laser: d => ({
      gun:     { name: 'Laser', cost: 1, dmg: d, heat: 0, aim: true, note: 'cool: no heat' },
      heavy:   { name: 'Focused beam', cost: 2, dmg: Math.round(2.4 * d), heat: 2, aim: true },
      special: { name: 'Sweep', cost: 1, all: Math.round(0.8 * d), heat: 1 } }),
    plasma: (d, w) => ({
      gun:     w === 4 ? { name: 'Twin bolt', cost: 1, dmg: Math.round(0.6 * d), hits: 2, heat: 1, aim: true } : { name: 'Plasma bolt', cost: 1, dmg: d, heat: 1, aim: true },
      heavy:   { name: 'Plasma lance', cost: 2, dmg: Math.round(2.2 * d), heat: 2, aim: true },
      special: { name: 'Plasma burn', cost: 1, dmg: Math.round(0.5 * d), dot: Math.round(0.6 * d), heat: 1, aim: true } }),
    rail: d => ({
      gun:     { name: 'Rail slug', cost: 1, dmg: d, pierce: Math.round(0.8 * d), heat: 2, aim: true },
      heavy:   { name: 'Overcharged rail', cost: 2, dmg: Math.round(2.5 * d), pierce: 999, heat: 3, aim: true },
      special: { name: 'Shrapnel round', cost: 1, dmg: Math.round(0.7 * d), splash: Math.round(0.5 * d), heat: 1, aim: true } }),
    ion: d => ({
      gun:     { name: 'Ion bolt', cost: 1, dmg: Math.round(0.85 * d), vsShield: 2, heat: 1, aim: true },
      heavy:   { name: 'Ion lance', cost: 2, dmg: Math.round(2 * d), shock: true, heat: 2, aim: true },
      special: { name: 'Ion storm', cost: 1, all: Math.round(0.45 * d), strip: true, heat: 2 } }),
    fusion: d => ({
      gun:     { name: 'Fusion bolt', cost: 1, dmg: d, heat: 1, aim: true },
      heavy:   { name: 'Nova burst', cost: 3, dmg: Math.round(3.3 * d), splash: Math.round(0.8 * d), heat: 3, aim: true },
      special: { name: 'Fusion sweep', cost: 2, all: Math.round(1.0 * d), heat: 2 } }),
  };
  // ---------------- the workbench (1f): card properties, the same as loot ones ----------------
  // A material's tag decides the property; quality q 1-3 comes from the Engineering roll. One property per card.
  const PROPS = {
    sharp:  { name: 'sharpened', tag: 'metal', desc: 'damage +12% a quality step',
      fits: c => !!(c.dmg || c.all) && !c.down, apply: (c, q) => { for (const x of ['dmg', 'all', 'splash', 'dot']) if (c[x]) c[x] = Math.round(c[x] * (1 + 0.12 * q)); } },
    pierce: { name: 'piercing', tag: 'crystal', desc: 'goes through shields and armour (all of them from good quality); each hit breaks its armour for good',
      fits: c => !!c.dmg && c.aim === true && c.pierce !== 999 && !c.self, apply: (c, q) => { c.pierce = q >= 2 ? 999 : Math.max(c.pierce || 0, Math.round(c.dmg * 0.8)); c.sunder = q; } },
    chain:  { name: 'chained', tag: 'conductive', desc: 'the shot arcs on to the weakest other ship (30-50% of it)',
      fits: c => !!c.dmg && c.aim === true && !c.self && !c.chain, apply: (c, q) => { c.chain = Math.round(c.dmg * (0.2 + 0.1 * q)); } },
    light:  { name: 'light', tag: 'gem', desc: 'costs 1 less, but weaker (−35% … −15% by quality)',
      fits: c => c.cost >= 2, apply: (c, q) => { c.cost -= 1; const m = [0, 0.65, 0.75, 0.85][q]; for (const x of ['dmg', 'all', 'splash', 'heal', 'block']) if (c[x]) c[x] = Math.round(c[x] * m); } },
    hold:   { name: 'braced', tag: 'flexible', desc: 'shields +20% a step; the best make also holds next turn',
      fits: c => !!c.block, apply: (c, q) => { c.block = Math.round(c.block * (1 + 0.2 * q)); if (q >= 3) c.keep = true; } },
    feed:   { name: 'tuned', tag: 'tech', desc: 'her cards: drones +1 down and harder, scan +1 card and sharper, jam opens weak spots, patch +25% a step',
      fits: c => !!(c.down || c.scan || c.jam || c.heal), apply: (c, q) => { if (c.down) { c.down += 1; c.dmg = Math.round(c.dmg * (1 + 0.2 * q)); } if (c.scan) { c.draw += 1; c.weak = Math.round(c.weak * (1 + 0.2 * q)); } if (c.jam) c.weakTo = Math.round(c.weak0 || 3) * q; if (c.heal) c.heal = Math.round(c.heal * (1 + 0.25 * q)); } },
  };
  const BENCH = { minDeck: 8, drop: 3, mod: 2, scrapWin: 2, findCard: 0.35, mats: ['metal', 'crystal', 'conductive', 'gem', 'flexible', 'tech'], matW: [4, 2, 3, 1, 3, 2] };
  // what an edit list does to the deck: found cards in, properties on one copy each, cards out
  function applyEdits(cards, deck, E, d, w) {
    for (const a of E.add || []) { const k = a.fam + '.' + a.kind; if (!cards[k]) cards[k] = Object.assign(GUNS[a.fam](d, w)[a.kind], { found: true }); deck.push(k); }
    (E.mods || []).forEach((m, i) => {
      const at = deck.indexOf(m.k), P = PROPS[m.p]; if (at < 0 || !P || !cards[m.k] || !P.fits(cards[m.k])) return;
      const k = m.k + '~' + i, c = JSON.parse(JSON.stringify(cards[m.k]));
      P.apply(c, m.q); c.name = c.name + ' (' + P.name + (m.q > 1 ? ' ' + '+'.repeat(m.q - 1) : '') + ')'; c.prop = m.p; c.q = m.q; c.base = m.k;
      cards[k] = c; deck[at] = k;
    });
    for (const k of E.drop || []) { if (deck.length <= BENCH.minDeck) break; const at = deck.indexOf(k); if (at >= 0) deck.splice(at, 1); }
  }
  const lv = (s, k) => (s.up && s.up[k]) || 0;
  const modSum = (s, k) => (s.mods || []).reduce((t, m) => t + (m.k === k ? m.v : 0), 0);
  const skill = (s, k) => (s.sk && s.sk[k]) || 0;
  // The ship → its fight: hull, energy, hand, heat limit, its cards and deck, what works all fight long.
  function shipDeck(s) {
    if (typeof s === 'string') s = PRESETS[s] || PRESETS.T1;
    s = s || PRESETS.T1;
    const C = CLASSES[Math.max(1, Math.min(5, s.cls || 1)) - 1], w = Math.max(0, Math.min(10, lv(s, 'weapon')));
    const fam = familyOf(w), d = Math.round(0.6 * (WEAPONS[w].dmg + modSum(s, 'gun')));
    const cards = GUNS[fam](d, w);
    const sh = lv(s, 'shields'), block = Math.round(0.45 * (10 + 5 * sh + modSum(s, 'shield')));
    cards.shield = { name: 'Raise shields', cost: 1, block };
    if (sh >= 4) cards.lattice = { name: 'Shield lattice', cost: 1, block: Math.round(0.8 * block), keep: true };
    const eng = lv(s, 'engine'), pil = skill(s, 'piloting');
    cards.burn = eng >= 4 ? { name: 'Evasive pattern', cost: 1, dodge: 2 } : { name: 'Hard burn', cost: 1, dodge: 1 };
    const dr = lv(s, 'drill');
    if (dr >= 2) cards.ram = { name: 'Drill ram', cost: 1, dmg: Math.round(0.5 * d + 2 * dr + modSum(s, 'drill') / 2), self: 4, close: 2, aim: true };
    const hd = (s.her && s.her.drones) || 0, ht = (s.her && s.her.tech) || 0, scn = lv(s, 'scanner');
    const armor = lv(s, 'armor'), hull = Math.round(0.6 * (100 + 20 * armor + C.hull + modSum(s, 'plating')));
    cards.drones = { name: 'Drones', cost: 1, her: true, aim: 'free', down: 2 + (hd >= 50 ? 1 : 0), dmg: 4 + Math.floor(hd / 15) + Math.round(0.15 * d) };
    cards.jam = { name: 'Jam', cost: 1, her: true, aim: true, jam: true };
    cards.scan = { name: 'Scan', cost: 1, her: true, scan: true, weak: 2 + scn + Math.round(0.1 * d), draw: 1 + (skill(s, 'survey') >= 60 ? 1 : 0) };
    cards.patch = { name: 'Patch', cost: 2, her: true, heal: Math.round(0.15 * hull + ht / 10) };
    cards.talk = { name: 'Talk to her', cost: 1, calm: HER.steady + Math.floor(skill(s, 'speechcraft') / 5) };
    // the deck: the gun (basic ×3-4, heavy, special ×1-2), shields ×3 (one lattice from level 4), the burn, the ram, her four
    const deck = [];
    const add = (k, n) => { for (let i = 0; i < n; i++) deck.push(k); };
    add('gun', 3 + (C.extra >= 2 ? 1 : 0)); add('heavy', 1); add('special', 1 + (C.extra >= 3 ? 1 : 0));
    add('shield', cards.lattice ? 2 : 3); if (cards.lattice) add('lattice', 1 + (C.extra >= 4 ? 1 : 0));
    add('burn', 1); if (cards.ram) add('ram', 1);
    add('drones', 1); add('jam', 1); add('scan', 1); add('patch', 1); add('talk', 1);
    if (s.edits) applyEdits(cards, deck, s.edits, d, w);
    const relics = [];
    const plate = armor >= 9 ? 3 : armor >= 6 ? 2 : armor >= 3 ? 1 : 0;
    if (plate) relics.push(`Plating: every hit −${plate}.`);
    const heatMax = 4 + (skill(s, 'engineering') >= 40 ? 1 : 0) + (skill(s, 'engineering') >= 80 ? 1 : 0);
    const crit = Math.min(0.25, skill(s, 'combat') / 400);
    const burnMul = Math.min(0.8, 0.5 + pil / 400 + (eng >= 8 ? 0.1 : 0));
    if (modSum(s, 'thruster')) relics.push('Efficient thruster: the first burn of the fight costs nothing.');
    if (modSum(s, 'scanner')) relics.push('Sensor array: the first turn starts scanned.');
    if (modSum(s, 'gun')) relics.push(`Weapon coupler: guns +${Math.round(0.6 * modSum(s, 'gun'))}.`);
    if (modSum(s, 'shield')) relics.push(`Shield booster: shields +${Math.round(0.45 * modSum(s, 'shield'))}.`);
    if (modSum(s, 'plating')) relics.push(`Armour plating: hull +${Math.round(0.6 * modSum(s, 'plating'))}.`);
    if (modSum(s, 'drill') && cards.ram) relics.push('Drill governor: the ram hits harder.');
    for (const k of Object.keys(cards)) cards[k].text = cardText(cards[k], { burnMul, heatMax });
    return { cls: C.name, gun: WEAPONS[w].name, family: fam, hull, energy: C.energy, hand: C.hand, heatMax, crit, burnMul, plate,
      freeBurn: !!modSum(s, 'thruster'), scanFirst: !!modSum(s, 'scanner'), cards, deck, relics };
  }
  function cardText(c, o) {
    const t = [];
    if (c.dmg && !c.down && !c.self) t.push(`${c.hits ? c.hits + '×' : ''}${c.dmg} damage to one ship`);
    if (c.pierce) t.push(c.pierce >= 999 ? 'pierces all shields' : `pierces ${c.pierce} shields`);
    if (c.vsShield) t.push('double against shields');
    if (c.splash) t.push(`${c.splash} to every other ship`);
    if (c.chain) t.push(`then ${c.chain} arcs to the weakest other ship`);
    if (c.sunder) t.push(`each hit breaks ${c.sunder} of its armour for good`);
    if (c.dot) t.push(`then ${c.dot} a turn for 2 turns, through shields`);
    if (c.shock) t.push('its biggest hit this turn −50%');
    if (c.all) t.push(`${c.all} damage to every ship`);
    if (c.strip) t.push('all their shields drop');
    if (c.block) t.push(`block ${c.block}` + (c.keep ? ', and again next turn' : ' this turn') + ' (not missiles)');
    if (c.dodge) t.push(`dodge the ${c.dodge > 1 ? c.dodge + ' biggest hits' : 'biggest single hit'}; only before you fire, the guns then do ${Math.round(100 * o.burnMul)}%`);
    if (c.self) t.push(`${c.dmg} damage, double to a ship that closed in; we take ${c.self}`);
    if (c.down) t.push(`shoot down ${c.down} missiles; with none coming, ${c.dmg} damage through shields to one ship`);
    if (c.jam) t.push('one ship: hits −50%, shields drop, its charge, escape, repair, launch or shield fails');
    if (c.scan) t.push(`see their next moves; weak spots, guns +${c.weak} this turn; draw ${c.draw}`);
    if (c.heal) t.push(`repair ${c.heal} hull`);
    if (c.calm) t.push(`her stress −${c.calm}; low enough (${HER.calmAt}), an affliction lifts`);
    if (c.weakTo) t.push(`guns +${c.weakTo} against it this turn`);
    if (c.heat) t.push(`heat +${c.heat}`);
    if (c.note) t.push(c.note);
    const s = t.join('. ') + '.';
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  // ---------------- a run of fights with the workbench between them (the test page; the game will use its own items) ----------------
  function newRun(ship) { return { ship: typeof ship === 'string' ? ship : JSON.parse(JSON.stringify(ship)), scrap: 0, mats: {}, edits: { add: [], mods: [], drop: [] }, offer: null, wins: 0, lost: 0, last: null, stress: 0, trust: 50 }; }
  function runShip(run) {
    const b = JSON.parse(JSON.stringify(typeof run.ship === 'string' ? PRESETS[run.ship] || PRESETS.T1 : run.ship));
    b.edits = run.edits; return b;
  }
  // after a fight: a win brings scrap, a material and sometimes a gun card of another family; a loss loses the hold (materials, half the scrap)
  function runAfter(run, f, rnd) {
    const out = { result: f.result, scrap: 0, mat: null, offer: null, lostMats: 0, lostScrap: 0 };
    if (f.result === 'won') {
      run.wins++; out.scrap = BENCH.scrapWin + f.killed; run.scrap += out.scrap;
      let x = rnd() * BENCH.matW.reduce((a, b) => a + b, 0), m = BENCH.mats[0];
      for (let i = 0; i < BENCH.mats.length; i++) { x -= BENCH.matW[i]; if (x < 0) { m = BENCH.mats[i]; break; } }
      run.mats[m] = (run.mats[m] || 0) + 1; out.mat = m;
      if (rnd() < BENCH.findCard) {
        const S = shipDeck(runShip(run)), fams = Object.keys(GUNS).filter(x => x !== S.family), kinds = ['gun', 'heavy', 'special'];
        run.offer = out.offer = { fam: fams[Math.floor(rnd() * fams.length)], kind: kinds[Math.floor(rnd() * kinds.length)] };
      }
    } else if (f.result === 'lost') {
      run.lost++; out.lostMats = Object.values(run.mats).reduce((a, b) => a + b, 0); run.mats = {};
      out.lostScrap = Math.ceil(run.scrap / 2); run.scrap -= out.lostScrap; run.offer = null;
    }
    // her stress goes with her into the next fight (a win eases it a little; a mood ends with the fight)
    out.stress0 = run.stress || 0;
    const H = f.her || { stress: out.stress0, broke: 0, held: 0, out: false };
    run.stress = Math.max(0, Math.min(HER.crisis - 1, H.stress - (f.result === 'won' ? HER.winEase : 0)));
    out.stress = run.stress; out.broke = H.broke; out.held = H.held; out.out = H.out;
    run.last = out; return out;
  }
  function benchView(run) {
    const sh = runShip(run), S = shipDeck(sh), seen = {}, list = [];
    for (const k of S.deck) {
      if (seen[k]) { seen[k].n++; continue; }
      const c = S.cards[k], props = c.prop ? [] : Object.keys(PROPS).filter(p => PROPS[p].fits(c)).map(p => ({ p, name: PROPS[p].name, tag: PROPS[p].tag, desc: PROPS[p].desc,
        ok: (run.mats[PROPS[p].tag] || 0) >= 1 && run.scrap >= BENCH.mod }));
      list.push(seen[k] = { k, name: c.name, text: c.text, cost: c.cost, her: !!c.her, found: !!c.found, prop: c.prop || null, n: 1, props, canDrop: run.scrap >= BENCH.drop && S.deck.length > BENCH.minDeck });
    }
    let offer = null;
    if (run.offer) { const d = Math.round(0.6 * (WEAPONS[Math.max(0, Math.min(10, lv(sh, 'weapon')))].dmg + modSum(sh, 'gun'))), c = GUNS[run.offer.fam](d, 0)[run.offer.kind];
      offer = { fam: run.offer.fam, kind: run.offer.kind, name: c.name, text: cardText(c, { burnMul: S.burnMul, heatMax: S.heatMax }), cost: c.cost }; }
    const eng = skill(sh, 'engineering'), tech = (sh.her && sh.her.tech) || 0;
    return { scrap: run.scrap, mats: run.mats, wins: run.wins, lost: run.lost, size: S.deck.length, min: BENCH.minDeck, price: { drop: BENCH.drop, mod: BENCH.mod }, list, offer,
      roll: { bonus: Math.floor(eng / 10 + tech / 20), q2: 14, q3: 22 }, last: run.last,
      her: { stress: run.stress || 0, trust: run.trust == null ? 50 : run.trust, rest: HER.rest, restCost: HER.restCost, canRest: (run.stress || 0) > 0 && run.scrap >= HER.restCost } };
  }
  function benchDrop(run, k) {
    const v = benchView(run), c = v.list.find(x => x.k === k);
    if (!c || !c.canDrop) return { ok: false, reason: run.scrap < BENCH.drop ? `Needs ${BENCH.drop} scrap.` : 'The deck is at its smallest.' };
    run.scrap -= BENCH.drop; run.edits.drop.push(k); return { ok: true };
  }
  // the Engineering roll (d20 + Engineering/10 + her Tech/20) sets the quality: 14+ good, 22+ fine
  function benchMod(run, k, p, rnd) {
    const v = benchView(run), c = v.list.find(x => x.k === k), P = PROPS[p];
    if (!c || !P || c.prop || !P.fits(shipDeck(runShip(run)).cards[k])) return { ok: false, reason: 'That does not fit this card.' };
    if ((run.mats[P.tag] || 0) < 1) return { ok: false, reason: `Needs a ${P.tag} material.` };
    if (run.scrap < BENCH.mod) return { ok: false, reason: `Needs ${BENCH.mod} scrap.` };
    const die = 1 + Math.floor(rnd() * 20), tot = die + v.roll.bonus, q = tot >= v.roll.q3 ? 3 : tot >= v.roll.q2 ? 2 : 1;
    run.mats[P.tag]--; run.scrap -= BENCH.mod; run.edits.mods.push({ k, p, q });
    return { ok: true, q, die, tot };
  }
  // time with her between fights: stress −30 for 2 scrap (the scrap buys the hours)
  function benchRest(run) {
    if (!(run.stress > 0)) return { ok: false, reason: 'She is calm.' };
    if (run.scrap < HER.restCost) return { ok: false, reason: `Needs ${HER.restCost} scrap.` };
    run.scrap -= HER.restCost; run.stress = Math.max(0, run.stress - HER.rest); return { ok: true, stress: run.stress };
  }
  function benchTake(run) { if (!run.offer) return { ok: false }; run.edits.add.push(run.offer); run.offer = null; return { ok: true }; }
  function benchSkip(run) { if (!run.offer) return { ok: false }; run.offer = null; run.scrap += 1; return { ok: true }; }
  // ---------------- the enemies ----------------
  // A move: [key, weight, name, hits ([dmg, 'm' for a missile]), own shields, extra]. `main`: a real warship.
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
    // deeper (1e): each brings a new problem, not just bigger numbers
    hulk:    { name: 'Ironclad', hull: 44, desc: 'armour: every hit on it loses some; few big hits or piercing', main: true, armor: 2,
      moves: [['broadside', 2, 'Broadside', [[8], [8]]], ['slam', 2, 'Heavy cannon', [[17]]], ['brace', 1, 'Shields up', [], 10]] },
    phantom: { name: 'Phantom', hull: 34, desc: 'cloaks, then strikes from the dark', main: true,
      moves: [['fade', 2, 'Cloaking', []], ['shot', 2, 'Shot', [[7]]], ['twin', 1, 'Twin shot', [[5], [5]]]], strike: 18 },
    layer:   { name: 'Minelayer', hull: 34, desc: 'lays mines that blow through shields', main: true,
      moves: [['lay', 3, 'Laying a mine', [], 0, { launch: 1, spawn: 'mine' }], ['shot', 2, 'Shot', [[6], [6]]], ['brace', 1, 'Shields up', [], 10]] },
    mine:    { name: 'Mine', hull: 6, desc: 'blows next turn, through shields', junk: true, moves: [], blast: 14 },
    pod:     { name: 'Boarding pod', hull: 14, desc: 'latches on: hull breaches in our deck', junk: true, moves: [] },
    emp:     { name: 'Disruptor', hull: 36, desc: 'EMP: less energy and fewer cards', main: true,
      moves: [['emp', 2, 'EMP charge', [], 0, { emp: 1 }], ['shot', 2, 'Shot', [[8]]], ['pulse', 1, 'Pulse', [[5], [5], [5]]]] },
  };
  // leaders (T4+): one main ship of the group carries a trait
  const TRAITS = {
    commander: { name: 'commander', desc: 'its friends hit 20% harder while it lives' },
    iron:      { name: 'iron-plated', desc: 'thick armour', armor: 1.5 },
    veteran:   { name: 'veteran', desc: 'a tough old hull', hull: 1.3 },
  };
  // Groups (one is picked per fight). `w`: how often, `mul`: its own strength.
  const GROUPS = {
    lone:    { name: 'A lone brute', foes: ['brute'], w: 1, mul: 1.15 },
    pair:    { name: 'Raider and wingman', foes: ['raider', 'fighter'], w: 2, mul: 1.1 },
    escort:  { name: 'Gunship with escort', foes: ['gunship', 'fighter', 'fighter'], w: 2, mul: 0.88 },
    nest:    { name: 'Carrier', foes: ['carrier', 'fighter'], w: 2, mul: 1.1 },
    wall:    { name: 'Shielded brute', foes: ['brute', 'tender'], w: 2, mul: 0.9 },
    swarm:   { name: 'Swarm', foes: ['fighter', 'fighter', 'fighter', 'bomber'], w: 2 },
    crew:    { name: 'Raider crew', foes: ['raider', 'repair', 'fighter'], w: 2, mul: 0.84 },
    strike:  { name: 'Bomber strike', foes: ['bomber', 'bomber', 'tender', 'fighter'], w: 2, mul: 1.1 },
    // `from`: the first tier they appear at
    iron:    { name: 'Ironclad', foes: ['hulk', 'fighter'], w: 3, from: 2, mul: 1.1 },
    ghost:   { name: 'Phantom raid', foes: ['phantom', 'fighter', 'fighter'], w: 3, from: 2 },
    mines:   { name: 'Minefield', foes: ['layer', 'raider'], w: 3, from: 3, mul: 0.95 },
    board:   { name: 'Boarders', foes: ['brute', 'pod', 'pod'], w: 3, from: 3, mul: 1.15 },
    disrupt: { name: 'Disruptor wing', foes: ['emp', 'raider'], w: 3, from: 4, mul: 0.8 },
    hunt:    { name: 'Hunting pack', foes: ['hulk', 'phantom', 'tender'], w: 3, from: 4, mul: 0.7 },
  };
  const groupsAt = tier => Object.keys(GROUPS).filter(k => (GROUPS[k].from || 1) <= Math.floor(tier));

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
  // a tier may be fractional (depth between two tiers): geometric steps between the table's values
  function tierMul(a, t) {
    const i = Math.max(0, Math.min(a.length - 1, Math.floor(t) - 1)), j = Math.min(a.length - 1, i + 1), k = t - 1 - i;
    return a[i] * Math.pow(a[j] / a[i], Math.max(0, Math.min(1, k)));
  }
  // o: { seed, group, diff, ship (a preset key like 'T3' or a ship object), tier (the enemies' tier, 1-5; default the ship's) }
  function newFight(o) {
    o = o || {};
    const S = shipDeck(o.ship || 'T1');
    const tier = Math.max(1, Math.min(5, +o.tier || (typeof o.ship === 'string' ? +o.ship.slice(1) : (o.ship && o.ship.cls) || 1)));
    const D = FIGHT.diff[o.diff] || 1;
    const f = { r: (o.seed >>> 0) || 1, turn: 0, diff: FIGHT.diff[o.diff] ? o.diff : 'normal', tier, uid: 0, S, cards: S.cards,
      hm: D * tierMul(FIGHT.tierHull, tier), dm: D * tierMul(FIGHT.tierDmg, tier), leader: 0,
      you: { hull: S.hull, hullMax: S.hull, block: 0, blockNext: 0, heat: 0, overheat: false, energy: 0, dodge: 0, drones: 0, weak: 0, fired: false, spool: false, lastBlock: 0, burns: 0 },
      her: { name: o.herName || 'Lyra', stress: Math.max(0, Math.min(99, +o.stress || 0)), trust: o.trust == null ? 50 : Math.max(0, Math.min(100, +o.trust)), mood: null, out: false, roll: null, broke: 0, held: 0 },
      foes: [], gone: [], killed: 0, fled: 0, draw: [], discard: [], hand: [], seen: false, log: [], result: null };
    rng(f); f.hr = ((o.seed >>> 0) ^ 0x5bd1e995) >>> 0 || 3;
    const gk = GROUPS[o.group] ? o.group : weighted(f, groupsAt(tier), k => GROUPS[k].w);
    f.group = gk; f.groupName = GROUPS[gk].name; f.hm *= GROUPS[gk].mul || 1; f.dm *= GROUPS[gk].mul || 1;
    f.cards = Object.assign({}, S.cards, { breach: breachCard(f), panic: { name: 'Panic', cost: 1, exhaust: true, junk: true, panic: 8,
      text: 'She is panicking. Play it: talk her through it (stress −8, the card is gone). Still in hand at the end of the turn: her stress +8.' } });
    const lead = o.trait !== undefined ? o.trait : (tier >= 4 && rng(f) < (tier >= 5 ? 0.75 : 0.4) ? weighted(f, Object.keys(TRAITS), () => 1) : null);
    for (const k of GROUPS[gk].foes) {
      const foe = addFoe(f, k, lead && FOES[k].main && !f.foes.some(x => x.trait) ? lead : null);
      if (foe.trait) f.leader = foe.id;
    }
    if (o.mood && HER.moods[o.mood]) { f.her.mood = o.mood; if (o.mood === 'panic') f.discard.push('panic', 'panic'); }
    if (o.out) f.her.out = true;
    f.draw = shuffle(f, (o.deck || S.deck).slice());
    startTurn(f);
    if (S.scanFirst) f.seen = true;
    return f;
  }
  const breakAt = f => Math.round(FIGHT.breakAt * f.hm);
  // a hull breach (from a boarding pod): a card that hurts while it sits in the hand; playing it seals it for good
  function breachCard(f) {
    const dmg = Math.round(4 * f.dm * FIGHT.foeDmg);
    return { name: 'Hull breach', cost: 1, exhaust: true, breach: dmg, junk: true,
      text: `Seal it: the card is gone for good. Still in hand at the end of the turn: ${dmg} damage to us.` };
  }
  function addFoe(f, kind, trait) {
    const F = FOES[kind], T = trait ? TRAITS[trait] : {};
    const hull = Math.round(F.hull * f.hm * FIGHT.foeHull * (T.hull || 1));
    const same = f.foes.concat(f.gone).filter(x => x.kind === kind).length;
    const armor = (F.armor || 0) + (T.armor || 0);
    const foe = { id: ++f.uid, kind, name: F.name + (same ? ' ' + String.fromCharCode(65 + same) : '') + (trait ? ', ' + T.name : ''),
      desc: F.desc + (trait ? '; ' + T.desc : ''), main: !!F.main, support: !!F.support, junk: !!F.junk, trait: trait || null,
      armor: armor ? Math.max(1, Math.round(armor * Math.max(1, 1 + 0.5 * (f.tier - 2)))) : 0, cloaked: false, seen: false,
      hull, hullMax: hull, block: 0, given: 0, guardTo: 0, taken: 0, jammed: false, shock: false, dot: 0, dotTurns: 0, close: false, triedFlee: false, rage: 0, intent: null, next: null };
    f.foes.push(foe);
    foe.next = pickMove(f, foe, null);
    return foe;
  }
  function move(f, foe, k, name, hits, block, extra) {
    const led = f.foes.some(x => x.trait === 'commander' && x !== foe) ? 1.2 : 1;
    const D = n => Math.round(n * f.dm * FIGHT.foeDmg * (foe.rage ? FIGHT.rage : 1) * led);
    const x = Object.assign({}, extra || {});
    if (x.guard) x.guard = Math.round(x.guard * f.hm);
    if (x.fix) x.fix = Math.round(x.fix * f.hm);
    return Object.assign({ k, name: (foe.rage && hits && hits.length ? 'Furious ' + name.toLowerCase() : name),
      hits: (hits || []).map(h => ({ dmg: D(h[0]), m: h[1] === 'm', t: h[1] === 't' })), block: block ? Math.round(block * f.hm) : 0 }, x);
  }
  const others = (f, foe) => f.foes.filter(x => x !== foe && x.hull > 0);
  // The move after `prev` (prev = the one the foe is doing now), from the fight as it stands.
  function pickMove(f, foe, prev) {
    const F = FOES[foe.kind];
    if (prev && prev.k === 'charge') return move(f, foe, 'heavy', 'Heavy shot', [[F.heavy]]);
    if (prev && prev.k === 'close') return rng(f) < 0.75 ? move(f, foe, 'ram', 'Ram', [[F.ram]]) : move(f, foe, 'broadside', 'Broadside', [[7], [7]]);
    if (prev && prev.k === 'arm') return move(f, foe, 'bomb', 'Bomb', [[F.bomb, 'm']]);
    if (prev && prev.k === 'fade') return move(f, foe, 'strike', 'Strike from the dark', [[F.strike]]);
    if (foe.kind === 'mine') return prev ? move(f, foe, 'blast', 'Blast', [[F.blast, 't']]) : move(f, foe, 'tick', 'Ticking', []);
    if (foe.kind === 'pod') return prev && prev.k === 'approach' ? move(f, foe, 'latch', 'Latching on', []) : move(f, foe, 'approach', 'Closing in', []);
    if (F.fleeAt && !foe.triedFlee && foe.hull <= foe.hullMax * F.fleeAt) { foe.triedFlee = true; return move(f, foe, 'flee', 'Breaking off', []); }
    if (foe.support && !others(f, foe).length) return move(f, foe, 'flee', 'Breaking off', []);   // a tender alone runs
    const mates = others(f, foe);
    const can = F.moves.filter(m => {
      const x = m[5] || {};
      if (x.guard && !mates.length) return false;
      if (x.fix && !mates.some(a => a.hullMax - a.hull >= 6 * f.hm)) return false;
      if (x.launch && f.foes.filter(a => a.hull > 0).length >= FIGHT.maxFoes) return false;
      return true;
    });
    const hide = f.you.lastBlock >= FIGHT.hideAt * f.dm;   // we hid behind shields last turn: missiles look better to them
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
  // ---- her stress ----
  function stressAdd(f, n, why) {
    const h = f.her; if (!n || h.out) return;
    h.stress = Math.max(0, Math.min(HER.crisis, h.stress + n));
    if (n > 0 && h.stress >= HER.crisis) crisis(f, why);
  }
  function setMood(f, k) {
    const h = f.her; h.mood = k;
    if (k === 'panic') f.discard.push('panic', 'panic');
  }
  // the breaking point: a resolve roll, or out if she breaks a second time
  // her rolls have their own stream: what we play never changes how she takes the breaking point
  function herRng(f) { const g = { r: f.hr }; const x = rng(g); f.hr = g.r; return x; }
  function crisis(f, why) {
    const h = f.her;
    if (h.mood && HER.moods[h.mood].aff) { h.out = true; h.mood = null; log(f, `${h.name} breaks down${why ? ' (' + why + ')' : ''}: she is out of this fight. Her cards are dead.`); return; }
    const die = 1 + Math.floor(herRng(f) * 20), bonus = Math.floor(h.trust / 10), tot = die + bonus, ok = tot >= HER.dc;
    h.roll = { die, bonus, tot, dc: HER.dc, ok };
    const pool = ok ? ['steady', 'fierce'] : ['panic', 'stubborn', 'reckless'];
    const k = pool[Math.floor(herRng(f) * pool.length)];
    if (ok) h.held++; else h.broke++;
    h.stress = ok ? HER.vir : HER.aff;
    setMood(f, k);
    log(f, `${h.name} at breaking point: resolve ${die}+${bonus} = ${tot} vs ${HER.dc}. ` + (ok ? `She holds: ${HER.moods[k].name.toLowerCase()}.` : `She breaks: ${HER.moods[k].name.toLowerCase()}.`));
  }
  // what the turn's hits will do to her: the hull lost and every big hit
  function stressOf(f, inc) {
    const hm = f.you.hullMax;
    let n = Math.round(HER.hull * inc.hull / hm);
    for (const h of inc.hits) if (h.left >= HER.big * hm) n += HER.bigS;
    return n;
  }
  const herCost = f => f.her.mood === 'stubborn' ? 1 : 0;
  // a mood acts at the start of the turn
  function moodAct(f) {
    const h = f.her, vis = f.foes.filter(x => !hidden(x));
    if (h.mood === 'steady') {
      const rank = foe => { const it = foe.intent; return foe.jammed ? -1 : it.k === 'charge' || it.k === 'emp' || it.k === 'latch' ? 1 : -1; };
      const t = vis.slice().sort((a, b) => rank(b) - rank(a))[0];
      if (t && rank(t) >= 0) { t.jammed = true; t.block = 0; dropGuard(f, t); log(f, `${h.name} jams ${t.name} on her own.`); }
      else if (missilesNow(f)) { f.you.drones += 1; log(f, `${h.name} sends a drone at the missiles on her own.`); }
    }
    if (h.mood === 'reckless') {
      const i = f.hand.findIndex(k => f.cards[k].her);
      if (i >= 0) {
        const k = f.hand[i], t = vis.length ? vis[Math.floor(rng(f) * vis.length)].id : null;
        const r = play(f, i, t);
        if (r.ok) log(f, `${h.name} plays ${f.cards[k].name.toLowerCase()} herself, without asking.`);
      }
    }
  }
  function startTurn(f) {
    const y = f.you;
    f.turn++;
    if (y.spool) { f.result = 'escaped'; return; }
    y.lastBlock = y.block;
    y.energy = f.S.energy - (y.overheat ? 1 : 0) - (y.emp ? 1 : 0); y.overheat = false;
    const handN = f.S.hand - (y.emp ? 1 : 0); y.emp = 0;
    y.block = y.blockNext; y.blockNext = 0; y.dodge = 0; y.drones = 0; y.weak = 0; y.fired = false; f.seen = false;
    for (const foe of f.foes) { foe.jammed = false; foe.shock = false; foe.weakTo = 0; foe.taken = 0; foe.block = 0; foe.given = 0; foe.guardTo = 0; foe.seen = false; }
    for (const foe of f.foes) { foe.intent = foe.next; foe.next = pickMove(f, foe, foe.intent); foe.cloaked = foe.intent.k === 'fade'; }
    // what goes up as the move is shown: its own shields, a tender's shields on a friend (the biggest one)
    for (const foe of f.foes) {
      const it = foe.intent;
      if (it.block) foe.block += it.block;
      if (it.guard) {
        const to = others(f, foe).sort((a, b) => (b.main - a.main) || (b.hull - a.hull))[0];
        if (to) { to.block += it.guard; foe.given = it.guard; foe.guardTo = to.id; }
      }
    }
    drawCards(f, handN);
    if (f.her.mood) moodAct(f);
  }
  function log(f, s) { f.log.push(s); if (f.log.length > 40) f.log.shift(); }
  const foeById = (f, id) => f.foes.find(x => x.id === id);
  function dropGuard(f, foe) {   // the shields a tender gave go down with it
    if (!foe.given) return;
    const to = foeById(f, foe.guardTo);
    if (to) to.block = Math.max(0, to.block - foe.given);
    foe.given = 0;
  }
  // one hit on a ship. o: { through (no shields), pierce (ignores that much of the shields), vsShield (shields take it ×k) }
  function hitFoe(f, foe, dmg, o) {
    o = o || {};
    let b = 0;
    if (!o.through) {
      const reach = Math.max(0, foe.block - (o.pierce || 0)), k = o.vsShield || 1;
      const use = Math.min(reach, dmg * k);
      foe.block -= use; b = use; dmg -= use / k;
    }
    let ar = 0;
    if (foe.armor && !o.pierce && !o.melt) { ar = Math.min(dmg, foe.armor); dmg -= ar; }
    const h = Math.min(foe.hull, Math.round(dmg));
    foe.hull -= h; foe.taken += h;
    if (foe.hull <= 0) kill(f, foe);
    return { blocked: Math.round(b), hull: h, armor: ar };
  }
  function kill(f, foe) {
    if (!f.foes.includes(foe)) return;
    dropGuard(f, foe);
    f.foes = f.foes.filter(x => x !== foe); f.gone.push(foe); f.killed++;
    if (!foe.junk) stressAdd(f, -(foe.main ? HER.kill : HER.killSmall));
    log(f, `${foe.name} breaks apart.`);
    if (!foe.junk) for (const x of f.foes) if (x.main || foe.main) x.rage = 1;   // a friend died: the next real hit is harder
    for (const x of f.foes) x.next = pickMove(f, x, x.intent);
    checkEnd(f);
  }
  function checkEnd(f) {
    if (f.result) return;
    if (f.you.hull <= 0) { f.result = 'lost'; log(f, 'The hull gives. We are crippled.'); return; }
    if (!f.foes.some(x => !x.junk)) { f.foes = []; f.result = f.killed ? 'won' : 'fled'; }
  }
  const missilesNow = f => f.foes.some(x => x.intent && x.intent.hits.some(h => h.m));
  // what a gun card does per hit now (weak spots add, a burn lowers)
  function gunDmg(f, C) { const base = C.dmg || C.all || 0; return Math.round((base + f.you.weak) * (f.you.dodge ? f.S.burnMul : 1) * (f.her.mood === 'fierce' ? 1.1 : 1)); }
  const isGun = C => !!(C.heat != null && (C.dmg || C.all));
  // Can card i be played now (on target t, a foe id, when it aims)?
  function cardState(f, i, t) {
    const k = f.hand[i], C = f.cards[k];
    if (!C) return { ok: false, reason: 'No card.' };
    if (f.result) return { ok: false, reason: 'The fight is over.' };
    const cost = costOf(f, k);
    if (C.her && f.her.out) return { ok: false, reason: `${f.her.name} is out of the fight.` };
    if (C.calm && (f.her.out || (f.her.stress < 10 && !f.her.mood))) return { ok: false, reason: f.her.out ? `${f.her.name} cannot hear you now.` : 'She is calm.' };
    if (f.you.energy < cost) return { ok: false, reason: 'Not enough energy.' };
    if (C.heal && f.you.hull >= f.you.hullMax) return { ok: false, reason: 'The hull is whole.' };
    if (C.dodge && f.you.fired) return { ok: false, reason: 'Not after firing: the guns are locked on.' };
    if (C.dodge && f.you.dodge) return { ok: false, reason: 'Already burning.' };
    if (C.scan && f.you.weak) return { ok: false, reason: 'Already scanned.' };
    if (C.jam && t != null && foeById(f, t) && foeById(f, t).jammed) return { ok: false, reason: 'Already jammed.' };
    if (t != null && hidden(foeById(f, t)) && needsAim(f, k)) return { ok: false, reason: 'Cloaked: scan to find it.' };
    if (t == null && needsAim(f, k) && f.foes.length && f.foes.every(hidden)) return { ok: false, reason: 'Cloaked: scan to find it.' };
    return { ok: true, aim: needsAim(f, k), cost };
  }
  const hidden = foe => !!(foe && foe.cloaked && !foe.seen);
  const costOf = (f, k) => f.cards[k].dodge && f.S.freeBurn && !f.you.burns ? 0 : Math.max(0, f.cards[k].cost + (f.cards[k].her ? herCost(f) : 0));
  // does this card need a target right now (drones only when no missiles are coming)
  function needsAim(f, k) { const C = f.cards[k]; return C.aim === true || (C.aim === 'free' && !missilesNow(f)); }
  function play(f, i, t) {
    const st = cardState(f, i, t);
    if (!st.ok) return st;
    const k = f.hand[i], C = f.cards[k], y = f.you;
    let foe = null;
    if (st.aim) {
      const vis = f.foes.filter(x => !hidden(x));
      foe = t != null ? foeById(f, t) : (vis.length === 1 ? vis[0] : null);
      if (!foe) return { ok: false, reason: 'Pick a target.', aim: true };
    }
    y.energy -= st.cost; f.hand.splice(i, 1); if (!C.exhaust) f.discard.push(k);
    if (C.breach) log(f, 'Breach sealed.');
    if (isGun(C) || C.self) {
      const crit = f.S.crit && rng(f) < f.S.crit, mul = crit ? 1.5 : 1;
      if (C.heat) y.heat += C.heat;
      if (isGun(C)) y.fired = true;
      if (C.dmg && foe) {
        const name = foe.name, close = C.close && foe.close ? C.close : 1;
        let d = Math.round((gunDmg(f, C) + (isGun(C) ? foe.weakTo || 0 : 0)) * mul * close), tot = 0, blk = 0;
        for (let n = 0; n < (C.hits || 1); n++) { if (!f.foes.includes(foe)) break; const r = hitFoe(f, foe, d, { pierce: C.pierce, vsShield: C.vsShield }); tot += r.hull; blk += r.blocked; }
        log(f, `${C.name}${crit ? ' (critical)' : ''} → ${name}: ${tot}` + (blk ? ` (${blk} on shields)` : '') + '.');
        if (C.dot && f.foes.includes(foe)) { foe.dot = Math.max(foe.dot, C.dot); foe.dotTurns = 2; }
        if (C.shock && f.foes.includes(foe)) foe.shock = true;
        if (C.splash) { let s2 = 0; for (const x of f.foes.slice()) if (x !== foe && !hidden(x)) s2 += hitFoe(f, x, Math.round(C.splash * mul)).hull; if (s2) log(f, `Splash: ${s2} to the others.`); }
        if (C.sunder && f.foes.includes(foe) && foe.armor) { foe.armor = Math.max(0, foe.armor - C.sunder * (C.hits || 1)); log(f, `${foe.name}: armour broken, ${foe.armor} left.`); }
        if (C.chain) { const to = f.foes.filter(x => x !== foe && !hidden(x)).sort((a, b) => a.hull - b.hull)[0];
          if (to) { const nm = to.name, r = hitFoe(f, to, Math.round(C.chain * mul)); log(f, `The shot arcs to ${nm}: ${r.hull}.`); } }
        if (C.self) { y.hull = Math.max(0, y.hull - C.self); log(f, `The ram costs us ${C.self}.`); }
      }
      if (C.all) {
        if (C.strip) for (const x of f.foes) if (!hidden(x)) { x.block = 0; dropGuard(f, x); }
        const d = Math.round(gunDmg(f, C) * mul); let tot = 0;
        for (const x of f.foes.slice()) if (!hidden(x)) tot += hitFoe(f, x, d).hull;
        log(f, `${C.name}${crit ? ' (critical)' : ''}: ${tot} damage in all` + (C.strip ? ', their shields are down.' : '.'));
      }
    }
    if (C.block) { const b = Math.round(C.block * (f.her.mood === 'reckless' ? 0.75 : 1)); if (C.keep) y.blockNext += b; y.block += b; log(f, `${C.name}: block ${y.block}${C.keep ? ', it holds next turn too' : ''}.`); }
    if (C.dodge) { y.dodge = C.dodge; y.burns++; log(f, `${C.name}: their ${C.dodge > 1 ? C.dodge + ' biggest hits' : 'biggest hit'} will miss. Our guns are weaker now.`); }
    if (C.down) {
      if (!foe) { y.drones += C.down; log(f, 'Drones out: they will meet the missiles.'); }
      else { const name = foe.name, r = hitFoe(f, foe, C.dmg, { through: true }); log(f, `Drones → ${name}: ${r.hull} through shields.`); }
    }
    if (C.jam && C.weakTo) foe.weakTo = (foe.weakTo || 0) + C.weakTo;
    if (C.jam) { foe.jammed = true; foe.block = 0; dropGuard(f, foe); log(f, `Jammed: ${foe.name} stutters.`); }
    if (C.scan) { for (const x of f.foes) if (x.cloaked) { x.seen = true; log(f, `Scan: ${x.name} found in the dark.`); }
      f.seen = true; y.weak = C.weak; drawCards(f, C.draw); log(f, `Scan: their next moves are on the screen; weak spots, guns +${C.weak}.`); }
    if (C.heal) { const h = Math.min(C.heal, y.hullMax - y.hull); y.hull += h; log(f, `Patch: +${h} hull.`); }
    if (C.calm || C.panic) {
      const H = f.her; H.stress = Math.max(0, H.stress - (C.calm || C.panic));
      if (H.mood && HER.moods[H.mood].aff && H.stress <= HER.calmAt) { log(f, `${H.name} steadies: no longer ${HER.moods[H.mood].name.toLowerCase()}.`); H.mood = null; f.draw = f.draw.filter(x => x !== 'panic'); f.discard = f.discard.filter(x => x !== 'panic'); }
      else log(f, `${C.calm ? 'You talk to her' : 'You talk her through the panic'}: stress ${H.stress}.`);
    }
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
    const y = f.you, out = { hull: 0, blocked: 0, dodged: 0, shot: 0, plated: 0, hits: [] };
    for (const foe of f.foes) {
      const big = foe.shock && foe.intent.hits.length ? foe.intent.hits.reduce((a, h, n) => h.dmg > foe.intent.hits[a].dmg ? n : a, 0) : -1;
      foe.intent.hits.forEach((h, n) => {
        let d = h.dmg; if (foe.jammed) d = Math.round(d / 2); if (n === big) d = Math.round(d / 2);
        out.hits.push({ foe: foe.id, n, dmg: d, m: h.m, t: h.t, fate: 'hull', left: 0 });
      });
    }
    const hits = out.hits;
    for (let n = 0; n < y.dodge; n++) { const left = hits.filter(h => h.fate === 'hull'); if (!left.length) break; const big = left.reduce((a, b) => b.dmg > a.dmg ? b : a); big.fate = 'dodged'; out.dodged += big.dmg; }
    let dr = y.drones;
    for (const h of hits.filter(h => h.m && h.fate === 'hull').sort((a, b) => b.dmg - a.dmg)) if (dr > 0) { dr--; h.fate = 'shot'; out.shot += h.dmg; }
    let block = y.block;
    for (const h of hits) {
      if (h.fate !== 'hull') continue;
      let d = Math.max(0, h.dmg - f.S.plate); out.plated += h.dmg - d;
      if (!h.m && !h.t) { const b = Math.min(block, d); block -= b; d -= b; out.blocked += b; }
      h.left = d; out.hull += d;
    }
    out.breach = f.hand.reduce((a, k) => a + (f.cards[k].breach || 0), 0); out.hull += out.breach;
    out.stress = f.her.out ? 0 : stressOf(f, out) + 8 * f.hand.filter(k => k === 'panic').length
      + f.foes.reduce((a, foe) => a + (!broken(f, foe, foe.intent) && foe.intent.k === 'emp' ? HER.emp : 0) + (!foe.jammed && foe.intent.k === 'latch' ? HER.latch : 0), 0);
    return out;
  }
  const broken = (f, foe, it) => foe.jammed || ((it.k === 'charge' || it.k === 'emp') && foe.taken >= breakAt(f)) || (it.k === 'fade' && foe.taken > 0);
  function endTurn(f) {
    if (f.result) return { ok: false, reason: 'The fight is over.' };
    const y = f.you, inc = incoming(f);
    for (const foe of f.foes) {
      const it = foe.intent, mine = inc.hits.filter(h => h.foe === foe.id);
      if (mine.length) {
        const d = mine.reduce((a, h) => a + h.left, 0), why = [];
        if (mine.some(h => h.fate === 'dodged')) why.push('dodged');
        if (mine.some(h => h.fate === 'shot')) why.push('shot down');
        if (mine.some(h => h.fate === 'hull' && h.left < h.dmg - f.S.plate)) why.push('on shields');
        if (f.S.plate && mine.some(h => h.fate === 'hull')) why.push('plating');
        log(f, `${foe.name}, ${it.name.toLowerCase()}: ${d} to the hull` + (why.length ? ` (${why.join(', ')}).` : '.'));
      }
    }
    if (inc.breach) log(f, `Hull breaches: ${inc.breach} to the hull.`);
    y.hull = Math.max(0, y.hull - inc.hull);
    const pan = 8 * f.hand.filter(k => k === 'panic').length;
    if (pan) log(f, `${f.her.name}'s panic grows: stress +${pan}.`);
    stressAdd(f, stressOf(f, inc) + pan, 'the hits');
    for (const foe of f.foes.slice()) {
      const it = foe.intent;
      if (it.k === 'charge') {
        if (broken(f, foe, it)) { log(f, `${foe.name}: the charge is broken.`); foe.next = pickMove(f, foe, null); }
        else log(f, `${foe.name} finishes charging: a heavy shot is coming.`);
      }
      if (it.k === 'flee') {
        if (foe.jammed) log(f, `${foe.name}: the drive is jammed, it cannot break off.`);
        else { dropGuard(f, foe); f.foes = f.foes.filter(x => x !== foe); f.gone.push(foe); f.fled++; log(f, `${foe.name} breaks off and is gone.`); continue; }
      }
      if (it.k === 'fade') {
        if (broken(f, foe, it)) { log(f, `${foe.name}: hit in the dark, the strike is lost.`); foe.next = pickMove(f, foe, null); }
        else log(f, `${foe.name} is somewhere in the dark: a strike is coming.`);
      }
      if (it.k === 'emp') {
        if (broken(f, foe, it)) log(f, `${foe.name}: the EMP is broken.`);
        else { y.emp = 1; log(f, `${foe.name}: EMP hits us. −1 energy and −1 card next turn.`); stressAdd(f, HER.emp, 'the EMP'); }
      }
      if (it.k === 'blast') { f.foes = f.foes.filter(x => x !== foe); f.gone.push(foe); continue; }
      if (it.k === 'latch') {
        if (foe.jammed) { log(f, `${foe.name}: jammed, it cannot latch on.`); foe.next = pickMove(f, foe, null); }
        else { f.foes = f.foes.filter(x => x !== foe); f.gone.push(foe); f.discard.push('breach', 'breach'); log(f, `${foe.name} latches on: two hull breaches in our deck.`); stressAdd(f, HER.latch, 'boarders on the hull'); continue; }
      }
      if (it.k === 'close') foe.close = true;
      if (it.k === 'ram') { foe.close = false; if (!inc.hits.some(h => h.foe === foe.id && h.fate === 'dodged')) { const r = hitFoe(f, foe, Math.round(4 * f.hm), { through: true }); log(f, `The ram costs ${foe.name} ${r.hull} too.`); } }
      if (it.fix && foe.hull > 0 && f.foes.includes(foe)) {
        if (foe.jammed) log(f, `${foe.name}: the repair fails.`);
        else { const to = others(f, foe).sort((a, b) => (b.hullMax - b.hull) - (a.hullMax - a.hull))[0];
          if (to) { const h = Math.min(it.fix, to.hullMax - to.hull); to.hull += h; log(f, `${foe.name} repairs ${to.name}: +${h}.`); } }
      }
      if (it.launch && foe.hull > 0 && f.foes.includes(foe)) {
        if (foe.jammed) log(f, `${foe.name}: the launch fails.`);
        else if (f.foes.length < FIGHT.maxFoes) { const n = addFoe(f, it.spawn || 'fighter'); log(f, `${foe.name} ${it.spawn === 'mine' ? 'lays' : 'launches'} ${n.name}.`); }
      }
    }
    // plasma burns (through shields)
    for (const foe of f.foes.slice()) if (foe.dotTurns > 0) { const name = foe.name, r = hitFoe(f, foe, foe.dot, { through: true, melt: true }); foe.dotTurns--; log(f, `${name} burns: ${r.hull}.`); }
    checkEnd(f);
    // heat: too much shooting overheats the guns
    if (y.heat >= f.S.heatMax) { y.overheat = true; y.heat = 0; log(f, 'The guns overheat: −1 energy next turn.'); }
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
    if (it.k === 'charge') hint.push(`Next: heavy shot. Deal ${breakAt(f)} to it or jam it.`);
    if (it.k === 'arm') hint.push('Next: a heavy bomb (a missile).');
    if (it.k === 'flee') hint.push('Finish it or jam it.');
    if (it.k === 'close') hint.push('Next: likely a ram.');
    if (it.k === 'fade') hint.push(foe.seen ? 'Found by the scan: hit it now and its strike is lost.' : 'Cloaked: no target. A scan finds it; a hit then breaks the strike.');
    if (it.k === 'tick') hint.push('Blows next turn, through shields: kill it or dodge.');
    if (it.k === 'blast') hint.push('Through shields: dodge it.');
    if (it.spawn === 'mine') hint.push('A mine at the end of the turn. Jam stops it.');
    if (it.k === 'approach') hint.push('Kill it before it latches on.');
    if (it.k === 'latch') hint.push('Latches on at the end of the turn: two hull breaches in our deck. Kill or jam it.');
    if (it.emp) hint.push(`EMP: −1 energy and −1 card next turn. Deal ${breakAt(f)} to it or jam it.`);
    if (it.guard) { const to = foeById(f, foe.guardTo); hint.push(`Shields on ${to ? to.name : 'a friend'}: kill or jam it to drop them.`); }
    if (it.fix) hint.push('Repairs the most hurt friend at the end of the turn. Jam stops it.');
    if (it.launch && !it.spawn) hint.push('A new fighter at the end of the turn. Jam stops it.');
    if (it.block) hint.push('Its shields are up: jam, pierce or hold fire.');
    if (mis.length) hint.push('Missiles: drones.');
    if (shots.length) hint.push('Shots: shields.');
    if (it.hits.length === 1 && it.hits[0].dmg >= 12 * f.dm) hint.push('One big hit: a burn.');
    const icon = { fade: 'cloak', strike: 'heavy', tick: 'mine', blast: 'heavy', approach: 'close', latch: 'board', emp: 'emp', charge: 'charge', flee: 'flee', close: 'close', ram: 'ram', heavy: 'heavy', brace: 'shield', guard: 'shield', fix: 'fix', launch: 'launch', arm: 'charge', bomb: 'heavy' }[it.k]
      || (mis.length && !shots.length ? 'missile' : 'gun');
    return { k: it.k, icon, title: it.name, hits: it.hits.map(h => ({ dmg: h.dmg, m: h.m, t: h.t })), block: it.block || 0, hint: hint.join(' ') };
  }
  function view(f) {
    const inc = incoming(f);
    return {
      turn: f.turn, result: f.result, diff: f.diff, tier: f.tier, group: f.groupName, killed: f.killed, fled: f.fled,
      ship: { cls: f.S.cls, gun: f.S.gun, family: f.S.family, relics: f.S.relics, energy: f.S.energy, deck: f.S.deck.map(k => f.cards[k].name) },
      you: Object.assign({}, f.you, { heatMax: f.S.heatMax, energyMax: f.S.energy }),
      foes: f.foes.map(foe => ({ id: foe.id, kind: foe.kind, name: foe.name, desc: foe.desc, armor: foe.armor, cloaked: hidden(foe), found: foe.cloaked && foe.seen, trait: foe.trait, hull: foe.hull, hullMax: foe.hullMax, block: foe.block, jammed: foe.jammed, shock: foe.shock, burning: foe.dotTurns > 0, rage: !!foe.rage,
        move: moveText(f, foe, foe.intent), next: f.seen ? moveText(f, foe, foe.next) : null,
        hits: inc.hits.filter(h => h.foe === foe.id),
        broken: (foe.intent.k === 'charge' || foe.intent.k === 'emp' || foe.intent.k === 'fade' || foe.intent.k === 'latch' || foe.intent.k === 'flee' || foe.intent.fix || foe.intent.launch) && broken(f, foe, foe.intent),
        breakAt: foe.intent.k === 'charge' || foe.intent.k === 'emp' ? { need: breakAt(f), done: foe.taken } : null })),
      incoming: inc,
      her: Object.assign({}, f.her, { crisis: HER.crisis, calmAt: HER.calmAt, gain: inc.stress, mood: f.her.mood ? Object.assign({ k: f.her.mood }, HER.moods[f.her.mood]) : null,
        chance: Math.max(0, Math.min(100, Math.round(100 * (21 - (HER.dc - Math.floor(f.her.trust / 10))) / 20))) }),
      hand: f.hand.map((k, i) => Object.assign({ k, i }, f.cards[k], cardState(f, i), { cost: costOf(f, k) }, isGun(f.cards[k]) ? { now: gunDmg(f, f.cards[k]) } : {})),
      draw: f.draw.length, discard: f.discard.length, canSpool: !f.result && f.you.energy >= 2,
      log: f.log.slice(-7),
    };
  }
  const api = { FIGHT, HER, WEAPONS, CLASSES, PRESETS, GUNS, FOES, GROUPS, TRAITS, groupsAt, PROPS, BENCH, newRun, runShip, runAfter, benchView, benchDrop, benchMod, benchRest, benchTake, benchSkip, shipDeck, randomShip, familyOf, newFight, play, endTurn, spool, incoming, view, moveText, cardState, needsAim, gunDmg, breakAt, tierMul };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FX = api;
})(typeof window !== 'undefined' ? window : globalThis);
