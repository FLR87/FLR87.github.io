// Pace / usage simulation: an attentive captain plays with the real game functions (model off).
// node tools/sim.js [hours=2.5] [seeds=6] [logicPath]  (prints a summary; raw runs go to SIM_OUT or the temp dir)
const fs = require('fs'), vm = require('vm');
const HOURS = +process.argv[2] || 2.5, SEEDS = +process.argv[3] || 6;
const DIFF = process.env.SIM_DIFF || 'normal';   // 0.17.1: easy / normal / hard
const LOGIC = process.argv[4] || require('path').join(__dirname, '..', 'src', 'logic.js');
// SIM_STYLE: careful (default) | rusher (jumps deep at once) | farmer (stays near home) | careless (takes bad fights, flies on low tanks)
const STYLE = process.env.SIM_STYLE || 'careful';

// ---- instrumented copy of logic.js: counts calls of every top-level function, checks per skill, fight actions
function load() {
  let src = fs.readFileSync(LOGIC, 'utf8');
  src = src.replace(/^( {2}function (\w+)\(([^)]*)\) \{)$/gm, (m, a, name) => `${a} __H.fn[${JSON.stringify(name)}]=(__H.fn[${JSON.stringify(name)}]||0)+1;`);
  src = src.replace('function check(state, k, dc, mods, o) { ', 'function check(state, k, dc, mods, o) { __H.chk[k]=(__H.chk[k]||0)+1; ');
  src = src.replace('function shipRoll(cb, rnd, who, sk, dc, mods, critAt, steady) { ', 'function shipRoll(cb, rnd, who, sk, dc, mods, critAt, steady) { if(__H.live)__H.chk[(sk.who==="cap"?"":"her.")+sk.k]=(__H.chk[(sk.who==="cap"?"":"her.")+sk.k]||0)+1; ');
  src = src.replace('function combatStep(cb, action, compAct, rnd, help, name) { ', 'function combatStep(cb, action, compAct, rnd, help, name) { if(__H.live){__H.ship[action]=(__H.ship[action]||0)+1; if(compAct)__H.shipHer[compAct]=(__H.shipHer[compAct]||0)+1;} ');
  src = src.replace('function herCheck(state, k, dc, extra) { ', 'function herCheck(state, k, dc, extra) { __H.chk["her."+k]=(__H.chk["her."+k]||0)+1; ');
  const H = { fn: {}, chk: {}, ship: {}, shipHer: {} };
  const mod = { exports: {} };
  vm.runInNewContext(src, { module: mod, __H: H, console, Math, JSON, Object, Array, String, Number, Set, Map, RegExp, Date, Error, globalThis: {} });
  return { S: mod.exports, H };
}

const sum = (o, k, v) => { o[k] = (o[k] || 0) + (v == null ? 1 : v); };
function invCount(S, s) { const m = {}; for (const x of S.items(s)) sum(m, (x.owner === 'her' ? 'her:' : '') + x.def, x.qty || 1); return m; }

function play(seed) {
  const { S, H } = load();
  const s = S.newGame(seed); if (S.setDifficulty) S.setDifficulty(s, DIFF);
  s.companion.character = { name: 'Lyra', interests: ['tag:music', 'tag:tech', 'act:drill'] };
  // 0.17.10: play with a ready companion's card (her hooks and sliders weigh the moments): SIM_CHAR=lyra|zoya|vera|…
  if (process.env.SIM_CHAR) s.companion.character = require('../src/companion.js').presetCharacter(process.env.SIM_CHAR);
  s.companion.settings = Object.assign(s.companion.settings || {}, { adult: true });
  const R = { earn: {}, spend: {}, got: {}, used: {}, enc: {}, acts: {}, craft: {}, foot: 0, footAct: {}, sortie: 0, sortieAct: {}, contracts: {}, gifts: 0, upgrades: [], rooms: [], perks: [], kitsUsed: 0, stuck: 0, fightRes: {}, news: [], hourly: [] };
  const news = what => R.news.push([Math.round(s.time / 60), what]);   // something new for the player: a buy, a room, a knack, a deeper sector, a find to wear
  const END = HOURS * 3600;
  const CHAT = process.env.SIM_CHAT === undefined ? 3 : +process.env.SIM_CHAT;
  // 0.17.10: the page hands every event to her (recordEvents: moments, wants, promises); the bot does the same (SIM_REC=0: off)
  const REC = process.env.SIM_REC !== '0', rec = ev => { if (REC && ev && ev.length && S.recordEvents) S.recordEvents(s, ev); return ev; };
  const run = secs => { const ev = []; for (let i = 0; i < secs * 4 && s.act && !s.encounter; i++) ev.push(...S.tick(s, 0.25)); return rec(ev); };
  // track inventory and credit flows of one call
  function T(kind, fn) {
    const a = invCount(S, s), c = s.credits, r = fn(), b = invCount(S, s), dc = s.credits - c;
    if (r && Array.isArray(r.events)) rec(r.events);
    if (dc > 0) sum(R.earn, kind, dc); else if (dc < 0) sum(R.spend, kind, -dc);
    for (const k of new Set(Object.keys(a).concat(Object.keys(b)))) {
      const d = (b[k] || 0) - (a[k] || 0); if (!d) continue;
      if (k.startsWith('her:')) continue;
      if (d > 0) { R.got[k] = R.got[k] || {}; sum(R.got[k], kind, d); } else { R.used[k] = R.used[k] || {}; sum(R.used[k], kind, -d); }
    }
    return r;
  }
  const dzCache = {};
  function dz(sec) { if (!S.dangerView) return 0; const up = s.ship.up || {}; const k = [sec, s.ship.cls, up.weapon, up.shields, up.armor, up.engine, s.difficulty].join(); if (dzCache[k] == null) dzCache[k] = S.dangerView(s, S.genSector(s.seed, sec).depth).level; return dzCache[k]; }
  const okOut = () => STYLE === 'rusher' || dz(s.sector + 1) <= (STYLE === 'careless' || DIFF === 'hard' ? 1 : 0);   // on hard a captain accepts «risky»
  function settle(ev) { for (const e of ev || []) if (e.type === 'encounter') sum(R.enc, e.kind); }

  function encounter() {
    const enc = s.encounter;
    if (enc.stage === 'open') {
      const o = S.encounterOptions(s).filter(x => !x.reason);
      let pick;
      if (enc.type === 'pirates') { const f = o.find(x => x.id === 'fight'); pick = f && f.chance >= (STYLE === 'careless' ? 0.25 : STYLE === 'rusher' ? 0.45 : 0.7) ? 'fight' : (o.find(x => x.id === 'talk' && x.chance > 0.5) || o.find(x => x.id === 'flee') || o.find(x => x.id === 'pay') || f).id; }
      else if (enc.type === 'distress') pick = enc.scanned ? (enc.trap ? 'leave' : 'help') : (o.find(x => x.id === 'scan') ? 'scan' : 'help');
      else if (enc.type === 'wreck') pick = 'search';
      else pick = o.find(x => x.id === 'through') && o.find(x => x.id === 'through').chance > 0.6 ? 'through' : (o.find(x => x.id === 'around') || o[0]).id;
      sum(R.enc, enc.type + ':' + pick); if (enc.ambush) sum(R, 'ambush'); if (enc.hunter) sum(R, 'hunter');   // 0.17.3
      T('encounter:' + enc.type, () => S.chooseEncounter(s, pick));
      return;
    }
    if (enc.stage === 'fight') { H.live = true; sum(R, 'shipFights'); T('shipFight', () => S.combatAuto(s)); H.live = false; const fr = s.encounter && s.encounter.result; sum(R.fightRes, (fr && fr.fight) || 'none'); return; }
    if (S.canBoard(s) && enc.stage !== 'board') { if (s.body.hp > 15) { T('board', () => S.boardShip(s)); R.foot++; } else { T('encounter', () => S.closeEncounter(s)); } return; }
    if (enc.stage === 'board' || enc.foot) { foot(); return; }
    T('encounter', () => S.closeEncounter(s));
  }
  function foot() {
    for (let i = 0; i < 40 && s.encounter && s.encounter.foot && !s.encounter.foot.over; i++) {
      const A = S.footActions(s).filter(a => !a.reason);
      const me = S.footView(s).us.find(u => u.id === 'cap');
      let a = (me && me.hp < me.max * 0.4 && A.find(x => x.id.startsWith('kit:medkit'))) || A.find(x => x.id.startsWith('kit:grenade') && i === 0) || A.find(x => x.id.startsWith('room:')) || A.find(x => x.id === 'aimed') || A.find(x => x.id === 'shoot') || A.find(x => x.id === 'strike') || A.find(x => x.id === 'cover') || A[0];
      if (!a) break;
      sum(R.footAct, a.id.split(':').slice(0, 2).join(':'));
      if (a.id.startsWith('kit')) R.kitsUsed++;
      const herO = (S.footHerOpts ? S.footHerOpts(s) : []).find(x => x.idea && !x.reason);
      const r = T('foot', () => S.footAct(s, a.id, a.targets ? a.targets[0].id : null, herO ? herO.id : undefined));
      if (!r.ok && !r.end) { R.stuck++; if (process.env.SIMDBG) console.error('stuck foot', a.id, r.reason); break; }
    }
    if (s.encounter && (!s.encounter.foot || s.encounter.foot.over) && !s.sortie) T('encounter', () => S.closeEncounter(s));
  }
  function sortie() {
    for (let i = 0; i < 80 && s.sortie; i++) {
      if (s.encounter) { foot(); if (s.encounter) T('encounter', () => S.closeEncounter(s)); continue; }
      const A = S.sortieActions(s).filter(a => !a.reason), V = S.sortieView(s);
      const low = s.sortie.air < 18 || s.body.hp < 10;
      let a = low ? A.find(x => x.id === 'back') : (A.find(x => x.id === 'search') || A.find(x => x.id.startsWith('fix') || x.hazard) || A.find(x => x.id.startsWith('go:') && /\?/.test(x.label)) || A.find(x => x.id.startsWith('go:') && !/Airlock/.test(x.label)) || A.find(x => x.id === 'back'));
      if (!a) a = A[0]; if (!a) break;
      const herO = S.sortieHerOpts(s).find(x => x.idea && !x.reason);
      sum(R.sortieAct, a.id.split(':')[0]);
      const r = T('sortie', () => S.sortieAct(s, a.id, herO ? herO.id : undefined));
      if (!r.ok && !s.encounter) { R.stuck++; if (process.env.SIMDBG) console.error('stuck sortie', a.id, r.reason); break; }
      run(60);
    }
  }
  function docked() {
    T('sellOre', () => S.sellAll(s));
    if (S.scrapRepair) T('scrapRepair', () => S.scrapRepair(s));   // 0.15.4: scrap first, credits for the rest
    // sell surplus materials (keep 4 of each for the workbench; 6 scrap for emergency patches)
    for (const x of S.items(s).filter(x => x.owner === 'ship' && /^mat\./.test(x.def))) {
      const keep = x.def === 'mat.scrap' ? 6 : 4, n = S.countItem(s, x.def, 'ship'); if (n > keep && S.sellItem) T('sellMat', () => S.sellItem(s, x.id, Math.min(x.qty, n - keep)));
    }
    T('fuel', () => S.refuel(s)); T('repair', () => S.repair(s));
    // 0.16.0: the company's quota — pay what is owed when the week is close or a debt runs; keep it in reserve before buying
    const QV = S.quotaView ? S.quotaView(s) : null;
    if (QV && QV.owed > 0 && (QV.debt > 0 || QV.days < 3)) T('quota', () => S.payQuota(s));
    const QV2 = S.quotaView ? S.quotaView(s) : null, reserve = QV2 && (QV2.debt > 0 || QV2.days < 4) ? QV2.owed + S.QUOTA.keep + 100 : 0;   // keep the quota in reserve only near the due day (or with a debt): earlier, invest
    // knacks
    for (const k of S.SKILL.list) { const o = S.perkOffer(s, k); if (o && o.length) { T('perk', () => S.takePerk(s, k, o[0].key || o[0])); R.perks.push(k + ':' + (o[0].key || o[0])); news('perk:' + k); } }
    // upgrades and rooms
    // 0.17.0: a bigger hull once every system is at this hull's cap (or the rooms are full and money is there)
    if (S.hullView) { const hv = S.hullView(s), uv = S.upgradeView(s), capped = process.env.SIM_HULL_OLD ? uv.every(u => u.level >= u.max) : uv.reduce((t, u) => t + u.level, 0) >= 0.6 * uv.reduce((t, u) => t + u.max, 0); /* 0.17.9: a captain takes the bigger hull once the ship is ~60 % upgraded, not only when every system is capped */ if (hv.next && (capped || hv.rooms.used >= hv.rooms.slots) && s.credits > hv.next.cost + 300 + reserve) { const r = T('hull', () => S.buyHull(s)); if (r.ok) { R.upgrades.push('HULL' + hv.next.cls + '@' + Math.round(s.time / 60) + 'm'); news('hull:' + hv.next.cls); } } }
    const order = ['weapon', 'shields', 'hold', 'drill', 'armor', 'engine', 'scanner'];
    for (const k of order) { const u = S.upgradeView(s).find(x => x.key === k); if (u && u.next && u.level < u.max && s.credits > u.next + 120 + reserve + (S.serviceView ? (sv => sv.fuelCost + sv.hullCost)(S.serviceView(s)) + Math.round(S.hullMax(s) * 0.5 * S.repairPrice(s)) : 0)) { const r = T('upgrade', () => S.buyUpgrade(s, k)); if (r.ok) { R.upgrades.push(k + Math.round(s.time / 60) + 'm'); news('up:' + k); } } }
    // 0.17.4b: fit the best modules — a free slot takes the strongest spare; a full set swaps the weakest of a kind for a better one
    if (S.modulesView) for (let g = 0; g < 6; g++) { const mv = S.modulesView(s), sp = mv.spare[0]; if (!sp) break;
      if (!mv.full) { if (T('mod', () => S.fitModule(s, sp.id)).ok) { R.mods = (R.mods || 0) + 1; news('mod:' + sp.k + sp.v); } continue; }
      const b = mv.spare.find(x => x.cmp === 'better'); if (!b) { for (const x of mv.spare.filter(x => x.cmp === 'worse' || x.cmp === 'same')) T('scrapMod', () => S.scrapThing(s, x.id)); break; } const w = mv.fitted.filter(f => f.k === b.k).sort((x, y) => x.v - y.v)[0];
      if (!S.removeModule(s, w.id).ok || !S.fitModule(s, b.id).ok) break; R.mods = (R.mods || 0) + 1; news('mod:' + b.k + b.v); }
    // 0.17.5: the retirement account — a quarter of the spare from class III on, all of it once nothing is left to buy; retire when it can
    if (S.retireView) { const rv = S.retireView(s), hv = S.hullView(s), done = !hv.next && S.upgradeView(s).every(u => u.level >= u.max);
      const free = rv.spare - (done ? 0 : 3000 + 2 * S.quotaView(s).next); if (!rv.done && ((s.ship.cls || 1) >= 3 || done) && free > 500) { const n = Math.floor(free * (done ? 1 : 0.25)); if (T('retire', () => S.retireSave(s, n)).ok) R.saved = (R.saved || 0) + n; }
      if (S.retireView(s).can) { if (S.retireNow(s).ok) { R.retiredAt = Math.round(s.time / 60); news('retired'); } } }
    for (const k of ['refinery', 'music', 'bay', 'bar', 'gym', 'medbay', 'armory', 'greenhouse', 'dome', 'shower']) if (!S.hasRoom(s, k) && s.credits > S.ROOM_UPGRADES[k].price + 600 + reserve) { const r = T('room', () => S.buyRoom(s, k)); if (r.ok) { R.rooms.push(k + '@' + Math.round(s.time / 60) + 'm'); news('room:' + k); } }
    if (s.credits > 250 && S.countItem(s, 'kit.medkit', 'captain') < 2) T('kits', () => S.buyKit(s, 'medkit'));
    if (s.credits > 400 && S.countItem(s, 'kit.grenade', 'captain') < 1) T('kits', () => S.buyKit(s, 'grenade'));
    // a gift a game day: her wish if any, else something she likes
    const day = Math.floor(s.time / 600);
    if (R.giftDay !== day && s.credits > 150 + reserve) {
      const st = S.stationStock ? null : null;
      for (const id of ['vinyl', 'modkit', 'scifi', 'film', 'coffee', 'snacks']) { const r = T('gift', () => S.buyItem(s, id)); if (r.ok) { const it = S.items(s).filter(x => x.def === 'gift.' + id && x.owner === 'captain').pop(); if (it) T('gift', () => S.giveThing(s, it.id)); R.gifts++; R.giftDay = day; break; } }
    }
    // contracts: take one, hand over what fits
    const C = S.contractsView(s);
    for (const a of (C.active || [])) { const r = T('contract', () => S.handOver(s, a.id)); if (r && r.ok) sum(R.contracts, 'done:' + a.type); if (a.type === 'order') { for (const it of S.items(s).filter(x => x.owner === 'captain' && /^craft\./.test(x.def))) { const r2 = T('contract', () => S.handOver(s, a.id, it.id)); if (r2 && r2.ok) { sum(R.contracts, 'done:order'); break; } } } }
    if ((C.active || []).length < 2) for (const o of (C.offers || C.board || [])) { const r = T('contract', () => S.takeContract(s, o.id)); if (r.ok) { sum(R.contracts, 'took:' + o.type); break; } }
  }
  function tryCraft() {
    const mats = S.items(s).filter(x => x.owner !== 'her' && (/^mat\./.test(x.def) || /^ore\./.test(x.def)));
    const cats = ['gun', 'melee', 'armor', 'helmet', 'gloves', 'belt', 'pack', 'tool', 'ring', 'amulet', 'shield', 'top', 'bottom', 'dress', 'shoes', 'earrings', 'bracelet', 'lingerie', 'decor', 'lamp', 'musicbox', 'droneparts', 'treat', 'planter', 'sculpture'];
    const start = (R.craftI = ((R.craftI || 0) + 1)) % cats.length;
    for (let j = 0; j < cats.length; j++) {
      const cat = cats[(start + j) % cats.length];
      for (let a = 0; a < mats.length; a++) for (let b = a; b < mats.length; b++) {
        const ids = a === b ? [mats[a].id] : [mats[a].id, mats[b].id];
        const v = S.craftPlanView(s, { cat, stackIds: ids, tags: [] });
        if (!v.ok) continue;
        const r = T('craft', () => S.startCraft(s, { cat, stackIds: ids, tags: [] }));
        if (!r.ok) continue;
        sum(R.craft, cat);
        T('craft', () => run(400));
        // wear gear, give clothes to her, place decor
        const it = S.items(s).filter(x => x.def === 'craft.' + cat && x.owner === 'captain').pop();
        if (it) {
          const k = S.CRAFT.cats[cat].kind;
          if (['weapon', 'armor'].includes(k) || ['ring', 'amulet', 'tool'].includes(cat)) T('wear', () => S.wearItem(s, it.id));
          else if (k === 'decor') T('decor', () => S.placeDecor(s, it.id));
          else if (k !== 'consumable') { T('giveThing', () => S.giveThing(s, it.id)); R.gifts++; }
          else T('giveThing', () => S.giveThing(s, it.id));
        }
        return true;
      }
    }
    return false;
  }
  function together() {
    const v = S.activitiesView(s);
    const l = v.list.filter(a => !a.reason && a.today === 0 && !a.project && !S.ACTIVITIES[a.key].minigame).sort((a, b) => (b.chance || 1) - (a.chance || 1));
    const a = l[0]; if (!a) return;
    const r = T('activity:' + a.key, () => S.startActivity(s, a.key));
    if (!r.ok) return;
    sum(R.acts, a.key);
    if (s.act && s.act.type === 'together') T('activity:' + a.key, () => run(200));
  }
  function pois() {
    const P = S.poisView(s).filter(p => p.known);
    for (const p of P) {
      const mem = s.pois && s.pois[s.sector + ':' + p.id] || {};
      if (mem.simDone) continue;
      if (p.kind === 'wreck' || p.kind === 'lair' || p.kind === 'outpost' || p.kind === 'debris' || p.kind === 'nebula') {
        if (p.kind === 'lair') {   // the bot leaves lairs alone
        (s.pois[s.sector + ':' + p.id] = s.pois[s.sector + ':' + p.id] || {}).simDone = true; continue; }
        const r = T('fly', () => S.startTravel(s, { kind: 'poi', id: p.id }));
        if (!r.ok) continue;
        settle(T('fly', () => run(400)));
        if (s.encounter) return true;
        const m = (s.pois[s.sector + ':' + p.id] = s.pois[s.sector + ':' + p.id] || {});
        m.simDone = true;
        if (p.kind === 'wreck') {
          sum(R.acts, 'poi:wreck');
          if (s.body.hp > 20 && S.startSortie(s).ok) { R.sortie++; sortie(); }
          else { T('salvage', () => S.scoutWreck(s)); T('salvage', () => run(200)); for (const sec of (S.wreckView(s, p.id) || { sections: [] }).sections) { const r2 = T('salvage', () => S.salvage(s, sec.key)); if (r2.ok) T('salvage', () => run(200)); if (s.encounter) return true; } }
        } else if (p.kind === 'debris') { sum(R.acts, 'poi:debris'); for (let i = 0; i < 3; i++) { const r2 = T('debris', () => S.pickDebris(s)); if (!r2.ok) break; T('debris', () => run(200)); } }
        else if (p.kind === 'outpost') { sum(R.acts, 'poi:outpost'); T('outpost', () => S.outpostGive(s)); }
        else if (p.kind === 'nebula') { sum(R.acts, 'poi:nebula'); const r2 = T('skim', () => S.skimNebula(s)); if (r2.ok) T('skim', () => run(200)); }
        return true;
      }
    }
    return false;
  }
  function mine() {
    const sec = S.sectorOf(s);
    const rocks = sec.asteroids.filter(a => S.asteroidLeft(s, sec, a) > 2 && S.rockSeen(s, a)).sort((a, b) => Math.hypot(a.x - s.pos.x, a.y - s.pos.y) - Math.hypot(b.x - s.pos.x, b.y - s.pos.y));
    const a = rocks[0] || sec.asteroids.find(a => S.asteroidLeft(s, sec, a) > 2);
    if (!a) return false;
    const here = s.loc.kind === 'asteroid' && s.loc.id === a.id;
    if (!here) { if (!T('fly', () => S.startTravel(s, { kind: 'asteroid', id: a.id })).ok) return false;
    settle(T('fly', () => run(400))); if (s.encounter) return true; }
    if (S.up && s.ship.up && !(s.ship.up.scanner >= 3)) { if (T('scan', () => S.startScan(s)).ok) T('scan', () => run(60)); }
    for (let i = 0; i < 30 && !s.encounter; i++) {
      const mode = a.hazard || (a.stability || 0) >= 2 ? 'careful' : 'careful';
      const r = T('drill', () => S.startDrill(s, mode)); if (!r.ok) break;
      settle(T('drill', () => run(60)));
      if (S.cargoUsed(s) >= s.ship.cargoMax || s.ship.fuel < 25 || s.ship.o2 < 30) break;
    }
    return true;
  }
  function home() { if (S.docked(s)) return; T('fly', () => S.startTravel(s, { kind: 'station' })); settle(T('fly', () => run(600))); }

  let guard = 0, lastT = -1, same = 0;
  while (s.time < END && guard++ < 20000) {
    if (s.time === lastT) { if (++same > 40) { R.stuck++; if (process.env.SIMDBG) console.error('stuck time', JSON.stringify({ enc: s.encounter && s.encounter.stage, act: s.act && s.act.type, sortie: !!s.sortie, loc: s.loc, cr: s.credits, hull: Math.round(s.ship.hull), hmax: S.hullMax(s), fuel: Math.round(s.ship.fuel), o2: s.ship.o2, cargo: S.cargoUsed(s), cmax: s.ship.cargoMax })); s.encounter = null; s.act = null; s.sortie = null; same = 0; } } else { same = 0; lastT = s.time; }
    if (process.env.SIM_COND && Math.floor(s.time / 900) !== R.condQ) { R.condQ = Math.floor(s.time / 900); console.error('cond', R.condQ * 15, JSON.stringify(s.companion.cond), JSON.stringify(s.companion.injury || null), (s.stats || {}).mined, s.act && s.act.type, s.credits, s.sector, s.companion.stage, s.course ? "course" : "", s.ship.up ? JSON.stringify(s.ship.up) : ""); }
    if (s.time >= (R.hourly.length + 1) * 3600) { const e = Object.values(R.earn).reduce((t, x) => t + x, 0); R.hourly.push({ h: R.hourly.length + 1, cr: s.credits, earned: Math.round(e), sector: s.sector, cls: s.ship.cls || 1, levels: Object.values(s.ship.up || {}).reduce((t, x) => t + x, 0), rooms: Object.keys(s.ship.rooms || {}).length, fights: R.shipFights || 0, lost: (R.fightRes || {}).lost || 0, repair: Math.round(R.spend.repair || 0), fuel: Math.round(R.spend.fuel || 0), quota: Math.round(R.spend.quota || 0), hunter: R.hunter || 0, stuck: R.stuck || 0 }); }
    if (s.sector > (R.maxSector || 0)) { R.maxSector = s.sector; news('sector:' + s.sector); }
    // 0.17.6: a warm talker — SIM_CHAT replies a game day, each +2 trust / affinity / intimacy as the model may give (0 = no chat)
    { const day = Math.floor(s.time / S.REL.gameDay); if (CHAT && day !== R.chatDay) { R.chatDay = day; for (let i = 0; i < CHAT; i++) S.applyCompanionMeta(s, { rel: { trust: 2, affinity: 2, intimacy: 2 } }); }
      R.stages = R.stages || {}; if (!(s.companion.stage in R.stages)) R.stages[s.companion.stage] = Math.round(s.time / 60); if (process.env.SIM_MOM && !(s.companion.stage + 'm' in R.stages)) { R.stages[s.companion.stage + 'm'] = 1; console.error('stage', s.companion.stage, Math.round(s.time/60), JSON.stringify(s.companion.moments)); } }
    { const nf = S.items(s).filter(x => x.origin === 'found' && /^(wear|craft|gear)/.test(x.def || '') || (x.origin === 'found' && x.en)).length; if (nf > (R.finds || 0)) { R.finds = nf; news('find'); } }
    if (s.encounter) { encounter(); continue; }
    if (s.sortie) { sortie(); if (s.sortie) { T('sortie', () => S.sortieAct(s, 'back')); } continue; }
    if (s.act) { settle(run(300)); continue; }
    if (S.stranded(s)) { sum(R, 'tows'); T('tow', () => S.requestTow(s)); continue; }   // 0.16.0: out of fuel and credits
    if (S.docked(s)) {
      docked();
      if (S.cond ? false : (S.getState(s).energy < 35)) { T('rest', () => S.startRest(s)); run(60); }
      together();
      tryCraft();
      // deeper when ready: weapon+shields bought and two upgrades a sector deeper
      const up = s.ship.up || {}, wantC = Math.min(4, Math.floor(((up.weapon || 0) + (up.shields || 0) + (up.armor || 0)) / 2)), want = STYLE === 'rusher' ? 6 : STYLE === 'farmer' ? Math.min(1, wantC) : wantC;
      // 0.17.1: a sensible captain reads the danger warning: deeper only where it is calm (careless: risky too), back out of a dangerous one
      if (STYLE !== 'rusher' && S.dangerView && s.ship.fuel >= 60 && s.sector > 0 && dz(s.sector) >= (STYLE === 'careless' ? 3 : 2)) { T('jump', () => S.startJump(s, -1)); settle(run(30)); if (s.encounter) continue; continue; }
      if (s.sector < want && s.ship.fuel >= 60 && okOut()) { T('jump', () => S.startJump(s, 1)); settle(run(30)); if (s.encounter) continue; R.jumps = (R.jumps || 0) + 1; continue; }
    }
    const lowF = STYLE === 'careless' ? 18 : 30, lowH = STYLE === 'careless' ? 0.3 : 0.5;
    if (!S.docked(s) && (S.cargoUsed(s) >= s.ship.cargoMax * 0.8 || s.ship.fuel < lowF || s.ship.o2 < 40 || s.ship.hull < S.hullMax(s) * lowH)) { home(); continue; }   // broke at a station (what it could buy is bought): go out and mine anyway
    if (pois()) continue;
    if (process.env.TR) console.error("t", Math.round(s.time), "sec", s.sector, "cr", s.credits, "fuel", Math.round(s.ship.fuel), "cargo", S.cargoUsed(s), "loc", s.loc.kind, "hull", Math.round(s.ship.hull));
    if (!mine()) { if (process.env.TR) console.error("no mine");  home(); if (S.docked(s)) { T('jump', () => S.startJump(s, s.sector > 0 && ((Math.floor(s.time) % 10) < 3 || !okOut()) ? -1 : 1)); run(30); } }
  }
  { const e = Object.values(R.earn).reduce((t, x) => t + x, 0); while (R.hourly.length < Math.floor(HOURS)) R.hourly.push({ h: R.hourly.length + 1, cr: s.credits, earned: Math.round(e), sector: s.sector, cls: s.ship.cls || 1, levels: Object.values(s.ship.up || {}).reduce((t, x) => t + x, 0), rooms: Object.keys(s.ship.rooms || {}).length, fights: R.shipFights || 0, lost: (R.fightRes || {}).lost || 0, repair: Math.round(R.spend.repair || 0), fuel: Math.round(R.spend.fuel || 0), quota: Math.round(R.spend.quota || 0), hunter: R.hunter || 0, stuck: R.stuck || 0 }); }
  // final state
  const P = S.prog(s), HP = S.herProg(s), hs = { pace: (s.together || {}).pace || 0 };
  const gearCap = S.gearStats(s, 'captain'), gearHer = S.gearStats(s, 'her');
  return { R, H, s: { hunt: s.hunt, retire: s.retire, ship: { mods: s.ship.mods || [] }, time: Math.round(s.time / 60), credits: s.credits, sector: s.sector, up: s.ship.up, rooms: s.ship.rooms, stage: s.companion.stage, rel: s.companion.rel,
    skills: Object.fromEntries(S.SKILL.list.map(k => [k, S.skillLv(s, k)])), her: HP && HP.lv, herSkills: hs, gearCap, gearHer, worn: S.wardrobe(s), items: S.items(s).length, quota: s.quota || null } };
}

const out = [];
for (let i = 1; i <= SEEDS; i++) if (!process.env.ONLY || +process.env.ONLY === i * 11) out.push(play(i * 11));
fs.writeFileSync(process.env.SIM_OUT || require('path').join(require('os').tmpdir(), 'sim.out.json'), JSON.stringify(out, null, 1));
// summary
const avg = f => out.reduce((t, o) => t + (f(o) || 0), 0) / out.length;
const merge = f => { const m = {}; for (const o of out) for (const [k, v] of Object.entries(f(o) || {})) m[k] = (m[k] || 0) + v / out.length; return m; };
const r1 = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 10) / 10]).sort((a, b) => b[1] - a[1]));
const gaps = o => { const t = o.R.news.map(x => x[0]).concat([Math.round(o.s.time)]); let g = 0, p = 0; for (const x of t) { g = Math.max(g, x - p); p = x; } return g; };
const lastNew = o => o.R.news.length ? o.R.news[o.R.news.length - 1][0] : 0;
const fr = merge(o => o.R.fightRes), frN = Object.values(fr).reduce((t, x) => t + x, 0) || 1;
console.log('style', STYLE, 'fights/h', (avg(o => o.R.shipFights || 0) / HOURS).toFixed(1), 'lost %', Math.round(100 * (fr.lost || 0) / frN), 'results', r1(fr));
console.log('ambush/h', (avg(o => o.R.ambush || 0) / HOURS).toFixed(2), 'hunter meets', avg(o => o.R.hunter || 0).toFixed(1), 'hunters beaten', avg(o => (o.s && o.s.hunt && o.s.hunt.n) || 0).toFixed(1), 'modules fitted', avg(o => o.R.mods || 0).toFixed(1), 'retire %', avg(o => (o.s && o.s.retire && Math.floor(o.s.retire.saved / 1500)) || 0).toFixed(0), 'retired at min', JSON.stringify(out.map(o => o.R.retiredAt || null)), 'slots', avg(o => ((o.s && o.s.ship.mods) || []).length).toFixed(1));
console.log('news', avg(o => o.R.news.length).toFixed(1), 'last new at min', Math.round(avg(lastNew)), 'longest gap min', Math.round(avg(gaps)), 'max sector', avg(o => o.R.maxSector || 0).toFixed(1));
console.log('hourly', JSON.stringify([...Array(Math.floor(HOURS)).keys()].map(i => { const a = out.map(o => o.R.hourly[i]).filter(Boolean); const m = k => a.length ? Math.round(a.reduce((t, x) => t + x[k], 0) / a.length) : 0; return Object.assign({ h: i + 1 }, ...Object.keys(a[0] || {}).filter(k => k !== 'h').map(k => ({ [k]: k === 'cls' ? Math.round(a.reduce((t, x) => t + x[k], 0) / a.length * 10) / 10 : m(k) }))); })));
console.log('stage reached at h', JSON.stringify(['friends', 'close', 'devoted'].map(k => [k, out.map(o => o.R.stages && o.R.stages[k] != null ? +(o.R.stages[k] / 60).toFixed(1) : null)])));
console.log('minutes', avg(o => o.s.time), 'credits', Math.round(avg(o => o.s.credits)), 'sector', avg(o => o.s.sector), 'stuck', avg(o => o.R.stuck));
console.log('skills', r1(merge(o => o.s.skills)));
console.log('her prog', r1(merge(o => o.s.her)), 'card pace', r1(merge(o => o.s.herSkills)));
console.log('checks', r1(merge(o => o.H.chk)));
console.log('ship actions', r1(merge(o => o.H.ship)), 'her', r1(merge(o => o.H.shipHer)));
console.log('enc', r1(merge(o => o.R.enc)));
console.log('foot fights', avg(o => o.R.foot), 'foot acts', r1(merge(o => o.R.footAct)), 'sorties', avg(o => o.R.sortie), r1(merge(o => o.R.sortieAct)));
console.log('acts', r1(merge(o => o.R.acts)));
console.log('craft', r1(merge(o => o.R.craft)));
console.log('contracts', r1(merge(o => o.R.contracts)));
console.log('earn', r1(merge(o => o.R.earn)));
console.log('spend', r1(merge(o => o.R.spend)));
console.log('gear cap', r1(merge(o => Object.fromEntries(Object.entries(o.s.gearCap).filter(([k, v]) => typeof v === 'number')))), 'her', r1(merge(o => Object.fromEntries(Object.entries(o.s.gearHer).filter(([k, v]) => typeof v === 'number')))));
console.log('upgrades', out.map(o => o.R.upgrades.join(' ')).join(' | '));
console.log('rooms', out.map(o => o.R.rooms.join(' ')).join(' | '));
console.log('perks', out.map(o => o.R.perks.join(' ')).join(' | '));
const got = {}, used = {};
for (const o of out) { for (const [d, m] of Object.entries(o.R.got)) for (const [k, v] of Object.entries(m)) { got[d] = got[d] || {}; got[d][k] = (got[d][k] || 0) + v / out.length; } for (const [d, m] of Object.entries(o.R.used)) for (const [k, v] of Object.entries(m)) { used[d] = used[d] || {}; used[d][k] = (used[d][k] || 0) + v / out.length; } }
console.log('MATERIAL FLOW (per run): def | got from | used by');
for (const d of Object.keys(Object.assign({}, got, used)).sort()) console.log(d, '|', JSON.stringify(r1(got[d] || {})), '|', JSON.stringify(r1(used[d] || {})));
const fnKeys = ['captainArms', 'armorMul', 'suitAir', 'pocketsOf', 'finishDrill', 'travelCost', 'steerRoll', 'skimNebula', 'probeSignature', 'spotPois', 'salvage', 'pickDebris', 'finishScan', 'senseRadius', 'sellOre', 'closeContract', 'craftPlanView', 'finishActivity', 'speedPace', 'tipsyEvent', 'herChange', 'cosiness', 'outpostGive', 'droneBonus', 'crewHelp'];
console.log('fn hits', r1(Object.fromEntries(fnKeys.map(k => [k, avg(o => o.H.fn[k])]))));
