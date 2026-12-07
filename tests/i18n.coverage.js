// Translation coverage (a report, never a failure): node tests/i18n.coverage.js [lang]
// Plays many situations through the real logic (encounters of every kind with every choice, fights with every action,
// dice, wishes, promises, gifts, sales, the report), collects every line the player can see and lists the ones that
// are still English, fully or in part. SAMPLE=40 also prints random English → translation pairs to read.
// Lines written only for the model (the reasons behind a dice roll) are not shown to the player and are skipped.
const R = require('path').join(__dirname, '..') + '/';
const SD = require(R + 'src/logic.js'), C = require(R + 'src/companion.js'), I = require(R + 'src/i18n.js');
for (const f of require('fs').readdirSync(R + 'src').filter(f => /^lang-[a-z]+\.js$/.test(f))) require(R + 'src/' + f);
I.setLang(process.argv[2] || 'uk');
if (process.env.MALE) I.setSex('man');   // 0.17.8: MALE=1 also lists the lines that still speak of her in a male game
const seen = new Map();   // line -> where
const put = (where, x) => { if (x == null) return; if (Array.isArray(x)) return x.forEach(y => put(where, y)); x = String(x); if (/[A-Za-z]{2}/.test(x) && !seen.has(x)) seen.set(x, where); };
const run = (s, secs) => { const ev = []; for (let i = 0; i < secs * 10; i++) ev.push(...SD.tick(s, 0.1)); SD.recordEvents(s, ev); return ev; };
const game = seed => { const s = SD.newGame(seed); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); return s; };
const clone = s => SD.deserialize(SD.serialize(s));
const notes = s => { for (const e of s.companion.events) put('note', e.note); };
const tryAll = (s, where) => {
  for (const [fn, args] of [['sellAll', []], ['refuel', []], ['repair', []], ['startScan', []], ['startDrill', ['careful']], ['startDrill', ['fast']], ['startRest', []], ['startJump', [1]], ['startJump', [-1]],
    ['buyItem', ['vinyl']], ['giveItem', ['vinyl']], ['buyUpgrade', ['engine']], ['requestTow', []], ['stopTravel', []], ['closeEncounter', []], ['combatAct', ['attack']], ['setPower', ['weapons', 1]], ['chooseEncounter', ['x']], ['startTravel', [{ kind: 'station' }]]]) {
    try { const r = SD[fn](clone(s), ...args); if (!r.ok) put(where + ' ' + fn, r.reason); } catch (e) {}
  }
};
const views = (s, where) => {
  const v = SD.encounterView(s);
  if (v) {
    put(where, [v.title, v.desc, v.pre]); for (const o of v.options) put(where + ' opt', [o.label, o.cost, o.reason]);
    if (v.result) put(where + ' result', [v.result.lines, v.result.log]);
  }
  const cv = SD.combatView(s);
  if (cv) {
    put('combat', [cv.foe.name, cv.foe.desc, cv.you.weapon, cv.foe.weapon, cv.intent, Object.values(cv.powerFx), cv.log]);
    for (const o of cv.actions.concat(cv.abilities, cv.comp)) put('combat act', [o.label, o.sub, o.reason]);
  }
  for (const w of SD.wantsView(s)) put('want', [w.short]);
  for (const p of SD.promisesView(s)) put('promise', [p.short]);
  const rf = SD.refusalView(s); if (rf) put('refusal', rf.what);
  notes(s);
};
// 1. encounters of every kind, every option, fights to the end with every action
let kinds = {};
for (let seed = 1; seed < 400; seed++) {
  const s = game(seed); s.sector = 1 + seed % 4; s.stats.trips = 5; s.credits = 500; SD.addItem(s, 'ore.cobalt', 6, { origin: 'mined', owner: 'ship' });
  if (seed % 3 === 0) s.companion.rel.trust = 10;
  const a = SD.sectorOf(s).asteroids[0];
  SD.startTravel(s, { kind: 'asteroid', id: a.id });
  run(s, 300);
  if (!s.encounter) continue;
  kinds[s.encounter.type] = (kinds[s.encounter.type] || 0) + 1;
  views(s, 'enc'); tryAll(s, 'enc');
  for (const o of SD.encounterView(s).options) {
    const t = clone(s);
    let r = SD.chooseEncounter(t, o.id); if (!r.ok) { put('enc fail', r.reason); continue; }
    SD.recordEvents(t, r.events); views(t, 'enc after ' + o.id);
    if (t.encounter && t.encounter.stage === 'open') for (const o2 of SD.encounterView(t).options) { const u = clone(t); const r2 = SD.chooseEncounter(u, o2.id); if (r2.ok) { SD.recordEvents(u, r2.events); views(u, 'enc2'); } }
    if (t.encounter && t.encounter.stage === 'fight') {
      const acts = ['attack', 'closer', 'farther', 'evade', 'shields', 'flee', 'aimed', 'overload', 'afterburner', 'emp', 'decoy'];
      const comps = ['scan', 'repair', 'jam', 'drones'];
      let i = seed;
      while (t.encounter.stage === 'fight' && i < seed + 40) {
        if (i % 5 === 0) SD.setPower(t, ['weapons', 'shields', 'engines'][i % 3], i % 2 ? 1 : -1);
        r = SD.combatAct(t, acts[i % acts.length], comps[i % 4]); i++;
        if (!r.ok) { put('combat fail', r.reason); r = SD.combatAct(t, 'attack', comps[i % 4]); }
        if (r.ok) SD.recordEvents(t, r.events);
        views(t, 'fight');
      }
      if (t.encounter.stage === 'fight') { r = SD.combatAuto(t); SD.recordEvents(t, r.events); }
      views(t, 'fight end');
    }
  }
}
// 2. a long life: wants, promises, gifts, attempts, rest, sales, hazards, report
for (let seed = 1; seed < 40; seed++) {
  const s = game(seed); s.credits = 2000; s.stats.trips = 0;
  if (seed % 4 === 1) SD.setStartStage(s, ['acquaintances', 'friends', 'close', 'devoted'][seed % 4]);
  SD.makePromise(s, { what: 'gift' }); SD.makePromise(s, { what: 'ore:crystal' }); SD.makePromise(s, { what: 'rest' });
  for (let k = 0; k < 12; k++) {
    tryAll(s, 'act');
    const sec = SD.sectorOf(s), a = sec.asteroids[(seed + k) % sec.asteroids.length];
    SD.startTravel(s, { kind: 'asteroid', id: a.id }); run(s, 60);
    if (s.encounter) { const o = SD.encounterView(s).options[0]; if (s.encounter.stage === 'open') SD.recordEvents(s, SD.chooseEncounter(s, o.id).events || []); if (s.encounter && s.encounter.stage === 'fight') SD.recordEvents(s, SD.combatAuto(s).events); views(s, 'life'); SD.closeEncounter(s); }
    put('rock', [SD.rockView(s, sec, a).vein]); tryAll(s, 'rock');
    SD.startScan(s); run(s, 20); SD.startDrill(s, k % 2 ? 'fast' : 'careful'); run(s, 30); SD.startDrill(s, 'careful'); run(s, 30);
    views(s, 'life');
    SD.startTravel(s, { kind: 'station' }); run(s, 60);
    for (const fn of ['sellAll', 'refuel', 'repair']) { const r = SD[fn](s); if (r.ok) SD.recordEvents(s, r.events); }
    const it = Object.keys(SD.ITEMS)[k % 5]; SD.buyItem(s, it); const g = SD.giveItem(s, it); if (g.ok) SD.recordEvents(s, g.events);
    if (k % 3 === 0) { SD.startRest(s); run(s, 20); }
    if (k === 6) { SD.startJump(s, 1); run(s, 30); }
    for (const [type, size, goal] of [['intimacy', 1, 'compliment'], ['intimacy', 2, 'kiss'], ['intimacy', 3, 'sex'], ['persuade', 1, 'change_mind'], ['request', 2, 'favour'], ['risk', 2, 'fly_to_hazard'], ['comfort', 1, 'cheer_up']]) {
      const ck = SD.resolveAttempt(s, { attempt: true, type, size, goal }); put('roll', ck.line); SD.commitAttempt(s);
    }
    const ap = SD.appreciate(s, k % 2 === 0); s.companion.deeds = (s.companion.deeds || 0) + 1;
    views(s, 'life');
    run(s, 0);
  }
  put('report', SD.reportText(SD.reportData(s)).split('\n'));
  for (const m of s.companion.memory.messages || []) put('mem', m.note);
}
// 3. the workbench (0.7.0): plan reasons, the roll line, the template name and description
for (let seed = 1; seed < 30; seed++) {
  const s = game(seed); s.companion.settings.adult = seed % 2 === 0;
  if (seed % 3 === 0) { s.companion.character.limits = ['toy', 'lingerie']; s.companion.character.likes = ['silk']; }   // 0.8.1: her limits and likes
  const ids = ['silk', 'electronics', 'luminite', 'scrap', 'spices', 'seeds', 'leather', 'polymer'].map(k => SD.addItem(s, 'mat.' + k, 2, { origin: 'bought', owner: 'ship' }).id);
  for (const cat of Object.keys(SD.CRAFT.cats).concat(['engine'])) {
    const pick = [ids[seed % ids.length], ids[(seed + 3) % ids.length]];
    const v = SD.craftPlanView(s, { cat, stackIds: pick });
    put('craft plan', v.reason); if (v.catName) put('craft plan', [v.catName, v.rarityName]);
    const t = clone(s);
    if (!SD.startCraft(t, { cat, stackIds: pick }).ok) continue;
    for (let i = 0; i < 2000 && t.act; i++) SD.recordEvents(t, SD.tick(t, 0.1));
    notes(t);
    for (const x of t.items.filter(x => x.unique)) put('craft item', [x.name, x.desc]);
    // 0.7.1: put it on display, give it (or have it given back), and what the chat says
    for (const x of t.items.filter(x => x.unique)) { const r = SD.placeDecor(t, x.id); if (!r.ok) put('decor', r.reason); else SD.recordEvents(t, r.events); }
    for (const x of t.items.filter(x => x.unique || x.def.startsWith('mat.'))) { const r = SD.giveThing(t, x.id); if (r.ok) SD.recordEvents(t, r.events); else put('give', r.reason); }
    // 0.8.0: ask her to wear what she was given; the captain wears and takes off
    for (const x of t.items.filter(x => x.owner === 'her' && x.unique)) { const r = SD.askToWear(t, x.id); if (r.ok) SD.recordEvents(t, r.events); else put('wear', r.reason); }
    put('wear', [SD.takeOff(t, 'her', 'top').reason, SD.takeOff(t, 'captain', 'head').reason]);
    for (const ctx of ['work', 'rest', 'date']) SD.dressFor(t, ctx);
    const dr = SD.startTravel(t, { kind: 'asteroid', id: SD.sectorOf(t).asteroids[0].id }); if (dr.ok) SD.recordEvents(t, dr.events); notes(t);
    notes(t);
  }
}
// 4. the ship interior (0.9.0): every activity's reason, a yes, a no, the notes
for (let seed = 1; seed < 40; seed++) {
  const s = game(seed); s.time = 5000 + seed * 100; if (seed % 2) SD.setStartStage(s, 'friends');
  if (seed % 4 === 1) { s.credits = 5000; for (const k of Object.keys(SD.ROOM_UPGRADES)) { const r = SD.buyRoom(s, k); if (r.ok) SD.recordEvents(s, r.events); else put('room', r.reason); } put('room', SD.buyRoom(s, 'dome').reason); s.companion.injury = { until: s.time + 300 }; SD.addItem(s, 'mat.seeds', 2, { origin: 'bought', owner: 'ship' }); SD.addItem(s, 'ore.ice', 2, { origin: 'mined', owner: 'ship' }); }
  for (const u of SD.activitiesView(s).upgrades) put('room', [u.name, u.what]);
  { const t = clone(s); const r = SD.startActivity(t, 'cards'); if (r.ok && r.events[0].speed) { SD.recordEvents(t, SD.finishSpeed(t, { won: seed % 2 === 0, youLeft: 1, herLeft: 2 }).events); notes(t); } }
  { const t = clone(s); if (SD.startActivity(t, 'cards').ok) { const back = SD.deserialize(SD.serialize(t)); notes(back); } }
  if (seed % 3 === 0) { s.loc = { kind: 'space' }; SD.addItem(s, 'gift.vinyl', 1, { origin: 'bought', owner: 'captain' }); SD.addItem(s, 'mat.spices', 2, { origin: 'bought', owner: 'ship' }); SD.addItem(s, 'mat.scrap', 2, { origin: 'bought', owner: 'ship' }); }
  for (const x of SD.activitiesView(s).list) put('interior', [x.reason, x.name]);
  for (const key of Object.keys(SD.ACTIVITIES)) {
    const t = clone(s); const r = SD.startActivity(t, key, seed % 2 === 0);
    if (!r.ok) { put('interior', r.reason); continue; }
    SD.recordEvents(t, r.events);
    for (let i = 0; i < 1000 && t.act; i++) SD.recordEvents(t, SD.tick(t, 0.1));
    notes(t);
  }
}
// 5. 0.9.2: drinks (every stage, toasts, tipsy events), projects to the end, moments, the consent line, watches
for (let seed = 1; seed < 30; seed++) {
  const s = game(seed); s.time = 5000 + seed * 137; s.credits = 9000; SD.setStartStage(s, seed % 2 ? 'close' : 'friends');
  for (const k of Object.keys(SD.ROOM_UPGRADES)) SD.buyRoom(s, k);
  if (seed % 3 === 0) SD.celebrate(s, ['a big sale', 'a won fight', 'a new sector', 'the two of you growing closer', 'a finished project'][seed % 5]);
  for (let i = 0; i < 6; i++) {
    put('interior', SD.activityCheck(s, 'drink'));
    const r = SD.startActivity(s, 'drink', seed % 2 === 0); if (!r.ok) { put('interior', r.reason); SD.tipsy(s).captain = 0; continue; }
    SD.recordEvents(s, r.events);
    for (let j = 0; j < 1000 && s.act; j++) SD.recordEvents(s, SD.tick(s, 0.1));
    notes(s); SD.tipsy(s).captain = 0;
  }
  for (const [type, size] of [['intimacy', 2], ['request', 1], ['intimacy', 3]]) { s.time += 1; const c = SD.resolveAttempt(s, { attempt: true, type, size, goal: 'kiss' }); SD.commitAttempt(s); if (c) put('check', c.line); }
  for (const k of Object.keys(SD.PROJECTS)) for (let i = 0; i < 8; i++) {
    SD.addItem(s, 'mat.electronics', 1, { origin: 'bought', owner: 'ship' }); SD.addItem(s, 'mat.scrap', 1, { origin: 'bought', owner: 'ship' }); SD.addItem(s, 'mat.seeds', 1, { origin: 'bought', owner: 'ship' });
    s.time += SD.REL.gameDay; SD.tipsy(s).her = 0;
    const r = SD.startActivity(s, 'project_' + k, i % 2 === 0); if (!r.ok) { put('interior', r.reason); continue; }
    SD.recordEvents(s, r.events); for (let j = 0; j < 1000 && s.act; j++) SD.recordEvents(s, SD.tick(s, 0.1)); notes(s);
  }
  const v = SD.activitiesView(s);
  put('interior', v.moments.map(m => m.text)); put('interior', v.toast); put('interior', v.list.map(x => x.project && x.project.result));
  for (const x of v.list) put('interior', [x.reason, x.name]);
  for (const x of s.items.filter(x => x.unique)) put('craft item', [x.name, x.looks]);
}
// 6. 0.9.3: her cabin — asks, invitations, closeness activities (18+ on and off), a shared cabin, her offer, drifting apart
for (let seed = 1; seed < 40; seed++) {
  const s = game(seed); s.time = 5000 + 0.8 * SD.REL.gameDay + seed; SD.setStartStage(s, ['friends', 'close', 'devoted'][seed % 3]); s.companion.settings.adult = seed % 2 === 0; s.credits = 5000;
  if (seed % 5 === 0) s.companion.character.limits = ['massage', 'shower'];
  if (seed % 4 === 0) s.companion.injury = { until: s.time + 300 };
  if (seed % 7 === 0) SD.tipsy(s).her = 70;
  for (const k of Object.keys(SD.ROOM_UPGRADES)) { const r = SD.buyRoom(s, k); if (!r.ok) put('room', r.reason); }
  for (const u of SD.activitiesView(s).upgrades) put('room', [u.name, u.what]);
  put('interior', [SD.cabinAskCheck(s), SD.shareCheck(s)]);
  for (const x of SD.activitiesView(s).list) put('interior', [x.reason, x.name]);
  for (const x of SD.activitiesView(s).rooms) put('interior', x.name);
  { const t = clone(s); const r = SD.askCabin(t); if (r.ok) { SD.recordEvents(t, r.events); notes(t); } else put('interior', r.reason); }
  SD.cabin(s).until = 1e9; SD.addItem(s, 'ore.ice', 3, { origin: 'mined', owner: 'ship' });
  for (const x of SD.activitiesView(s).list) put('interior', x.reason);
  for (const key of ['cuddle', 'massage', 'night', 'love', 'shower', 'zerog']) {
    const t = clone(s); const r = SD.startActivity(t, key, seed % 2 === 0);
    if (!r.ok) { put('interior', r.reason); continue; }
    SD.recordEvents(t, r.events); for (let i = 0; i < 2000 && t.act; i++) SD.recordEvents(t, SD.tick(t, 0.1)); notes(t);
  }
  SD.cabin(s).nights = 3; s.companion.rel.trust = 80; s.companion.mood = 'happy';
  { const t = clone(s); const r = SD.askShare(t); if (r.ok) { SD.recordEvents(t, r.events); notes(t); for (const x of SD.activitiesView(t).rooms) put('interior', x.name); } else put('interior', r.reason); put('interior', SD.shareCheck(t)); }
  { const t = clone(s); SD.recordEvents(t, SD.cabinTick(t)); notes(t); for (const yes of [true, false]) { const u = clone(t); const r = SD.answerShare(u, yes); if (r.ok) { SD.recordEvents(u, r.events); notes(u); SD.setStartStage(u, 'acquaintances'); SD.recordEvents(u, SD.cabinTick(u)); notes(u); } else put('interior', r.reason); } }
  { const t = clone(s); t.companion.mood = 'happy'; t.companion.cond = { energy: 80, stress: 10 }; t.companion.injury = null; SD.tipsy(t).her = 0; t.companion.wants.next = 0; for (let i = 0; i < 30; i++) { t.act = { type: 'wait', elapsed: 0, duration: 1e9 }; SD.recordEvents(t, SD.tick(t, 1)); t.act = null; } notes(t); }
}
// 7. 0.10.0: contracts — the board, taking, handing over, dropping, failing
for (let seed = 1; seed <= 30; seed++) {
  const s = SD.newGame(seed); s.companion.character = { name: 'Lyra' }; s.credits = 500;
  for (let e = 0; e < 3; e++) {
    s.time = e * SD.CONTRACT.refresh;
    const v = SD.contractsView(s);
    put('contract', [v.standingName]); for (const c of v.board) put('contract', [c.title, c.why, c.reason]);
    for (const c of v.board) { const t = clone(s); const r = SD.takeContract(t, c.id); if (!r.ok) { put('contract', r.reason); continue; }
      SD.recordEvents(t, r.events); notes(t);
      for (const a of SD.contractsView(t).active) { put('contract', [a.title, a.progress]); const h = SD.handOver(t, a.id); if (!h.ok) put('contract', h.reason); }
      const u = clone(t); SD.recordEvents(u, SD.dropContract(u, t.contracts.active[0].id).events); notes(u);
      const w = clone(t); w.time = 1e7; w.act = { type: 'rest', elapsed: 0, duration: 10 }; SD.recordEvents(w, SD.tick(w, 1)); notes(w);
      if (t.contracts.active[0].type === 'delivery') { const x = clone(t), a = x.contracts.active[0]; x.sector = a.dest; SD.addItem(x, 'ore.' + a.ore, a.qty, { origin: 'mined', owner: 'ship' }); SD.recordEvents(x, SD.handOver(x, a.id).events); notes(x); }
      for (const it of SD.inventoryView(t).hold.stacks) put('contract', [it.name, it.desc]);
      for (const it of t.items) { const g = SD.giveThing(clone(t), it.id); if (!g.ok) put('contract', g.reason); const so = SD.sellItem(clone(t), it.id); if (!so.ok) put('contract', so.reason); }
    }
  }
}
// 8. 0.10.1: people of the stations — cards, template lines, notes with names
for (let seed = 1; seed <= 20; seed++) {
  const s = SD.newGame(seed); s.companion.character = { name: 'Lyra' };
  for (const ty of ['delivery', 'survey', 'cargo']) { const p = SD.npcOf(s, '0:' + ty); put('people', [p.role, ...p.traits]); }
  for (const a of [-50, -20, 0, 20, 50]) put('people', SD.attName(a));
  for (const m of ['done', 'late', 'lost', 'dropped']) put('people', [...SD.NPC_SAY[m], ...SD.HER_SAY[m]]);
  for (const r of Object.keys(SD.NPC_SAY.meet)) put('people', SD.NPC_SAY.meet[r]);
  put('people', Object.values(SD.HER_SAY.meet));
  for (const p of SD.contactsView(s)) put('people', p.facts);
}
for (const f of ['the captain delivered on time', 'the captain was too late', 'the captain lost my crate', 'the captain walked away from my job']) put('people', f);
// 9. 0.10.2: workbench orders — needs, progress, a hand-over with a bonus, the buyer's words
for (let seed = 1; seed <= 30; seed++) {
  const s = SD.newGame(seed); s.companion.character = { name: 'Lyra' };
  for (let e = 0; e < 6; e++) {
    s.time = e * SD.CONTRACT.refresh;
    for (const c of SD.contractsView(s).board.filter(c => c.type === 'order')) {
      const t = clone(s); const r = SD.takeContract(t, c.id); if (!r.ok) continue;
      SD.recordEvents(t, r.events); notes(t);
      const a = t.contracts.active[0], v = SD.contractsView(t).active[0];
      put('order', [v.title, v.progress, ...v.needs]);
      const h = SD.handOver(t, a.id); if (!h.ok) put('order', h.reason);
      SD.addItem(t, 'craft.' + a.cat, 1, { unique: true, origin: 'crafted', owner: 'captain', q: 3, cond: 100, rarity: 2, tags: [a.tag || 'handmade'], value: 80, name: 'Handmade ' + SD.CRAFT.cats[a.cat].name });
      put('order', SD.contractsView(t).active[0].progress);
      SD.recordEvents(t, SD.handOver(t, a.id).events); notes(t);
      for (const p of SD.contactsView(t)) put('order', [p.role, ...p.facts]);
    }
  }
}
put('order', [...SD.NPC_SAY.praise, ...SD.HER_SAY.praise, ...SD.NPC_SAY.meet.buyer]);
// 10. 0.11.0: the open sector — an uncharted rock, a flight into open space
for (let seed = 1; seed <= 20; seed++) {
  const s = SD.newGame(seed), far = SD.sectorOf(s).asteroids.find(a => !SD.rockSeen(s, a));
  if (far) { const r = SD.startTravel(s, { kind: 'asteroid', id: far.id }); if (!r.ok) put('map', r.reason); }
  for (const n of [1, 2, 5]) put('map', `Sensors charted ${n} new rock${n === 1 ? '' : 's'}.`);
  put('map', ['whole sector', 'uncharted', 'Open space', 'Charted space, nothing marked here.', 'Uncharted. Fly there and the sensors will chart what is around.', 'Heading into open space', 'Stopped in open space.']);
}
// 11. 0.12.4: sorties into wrecks — the plan, every action, her orders, scavengers on foot with her orders, the end
for (let seed = 1; seed <= 60; seed++) {
  const s = game(seed); s.companion.rel.trust = 55;
  const w = (SD.sectorOf(s).pois || []).find(p => p.kind === 'wreck'); if (!w) continue;
  s.loc = { kind: 'poi', id: w.id };
  if (seed % 3 === 0) { SD.addItem(s, 'kit.medkit', 2, { origin: 'bought', owner: 'captain' }); }
  const st = SD.startSortie(s); if (!st.ok) { put('sortie', st.reason); continue; }
  SD.recordEvents(s, st.events);
  for (let i = 0; i < 60 && s.sortie; i++) {
    if (s.encounter && s.encounter.foot) {
      const fv = SD.footView(s); put('sortie foot', [fv.log]); for (const a of fv.actions) put('sortie foot', [a.label, a.sub, a.reason]); for (const o of fv.herOpts) put('sortie foot', [o.label, o.fx, o.sub, o.reason]);
      for (const e of fv.foes) if (e.intent) put('sortie foot', e.intent.text);
      const ops = ['fire', 'shield', 'patch', 'mark'], a = fv.actions.find(x => x.id === (i % 4 === 3 ? 'retreat' : 'shoot')) || fv.actions.find(x => x.id === 'strike') || fv.actions[0];
      const r = SD.footAct(s, a.id, null, ops[i % 4]); if (r.ok) { put('sortie foot', [r.lines, r.checks]); SD.recordEvents(s, r.events); for (const e of r.events) put('sortie', [e.lines]); }
      continue;
    }
    const v = SD.sortieView(s);
    put('sortie', [v.here.name, v.here.desc, v.cls[0].toUpperCase() + v.cls.slice(1), 'scavengers: ' + v.scav, v.last]); for (const h of v.hazards) put('sortie', [h.name, h.room, h.desc]);
    for (const x of v.rooms) put('sortie', x.name);
    for (const a of v.actions) put('sortie act', [a.label, a.sub, a.reason]); for (const o of v.herOpts) put('sortie her', [o.label, o.fx, o.sub, o.reason]);
    const ok = v.actions.filter(a => !a.reason && a.id !== 'back'), pick = i > 30 ? v.actions.find(a => a.id === 'back') : ok[(seed + i) % Math.max(1, ok.length)] || v.actions.find(a => a.id === 'back');
    const her = v.herOpts.filter(o => !o.reason)[(i + seed) % 3];
    const r = SD.sortieAct(s, pick.id, her && her.id);
    if (!r.ok) { put('sortie', r.reason); break; }
    SD.recordEvents(s, r.events); put('sortie', r.lines); for (const e of r.events) put('sortie', [e.lines, e.check]);
  }
  notes(s);
}
// 12. 0.12.5: a pirate lair — the panel, the toll, slipping in, the guard ship, guards inside, the leader, crews that remember
for (let seed = 1; seed <= 80; seed++) {
  const s = game(seed); s.sector = 2 + (seed % 2); s.companion.rel.trust = 55; s.credits = 3000;
  const p = (SD.sectorOf(s).pois || []).find(q => q.kind === 'lair'); if (!p) continue;
  s.pos = { x: p.x, y: p.y }; s.loc = { kind: 'poi', id: p.id }; SD.bossOf(s, p); s.pois[s.sector + ':' + p.id].found = 0;
  const lv = SD.lairView(s);
  put('lair', [lv.say, 'Pirate lair', `held by ${lv.boss.name}`, 'a guard ship watches the dock', 'the guard ship is out of the fight', 'your toll is paid', 'Its leader is beaten; the place is quiet for now.',
    `Its leader is beaten. The rock is quiet; a new leader will take it in ~${seed} min of play.`, `the guard ship is out of the fight: the dock is open ~${seed} min`, `your toll is paid: ~${seed} min`, `paid ${seed % 3 + 1}×`, `ran from you ${seed % 3 + 1}×`, 'holds a grudge',
    'Pay the toll', 'paid', `${lv.toll.price} cr · their crews let you pass for ${SD.LAIR.toll.days} game days`, 'Slip in to the dock', `🎲 Piloting ${Math.round(lv.sneak.chance * 100)}% · her drones mask you · fail: a fight`,
    'Attack the guard ship', `win ~${Math.round(lv.fight.win * 100)}% · lose ~${Math.round(lv.fight.lose * 100)}%: boarded · breaks the deal`, 'pirate lair', `In sight of the pirate lair ${p.name}.`, `Sensors: a pirate lair, ${p.name}.`, `Her drone identified it: a pirate lair, ${p.name}.`,
    `Rumour: a pirate lair, ${p.name}, in sector ${SD.sectorOf(s).name} (depth 3). On the charts now.`, `Toll paid to ${lv.boss.name}: −${lv.toll.price} cr. Their crews let you pass for 3 game days.`, 'You break the deal and open fire on the guard ship.', 'You open fire on the guard ship.',
    'You slip in to the dock unseen.', 'The guard ship spots you: a fight.', `${lv.boss.name} is beaten: +${200 + seed} cr bounty.`, `${lv.boss.name} got away. They will remember this.`, `A ship of ${lv.boss.name}'s crew saw your toll and let you pass.`,
    `Into the pirate lair ${p.name}: 12 rooms.`, 'alarm: quiet', 'alarm: uneasy', 'alarm: close', 'alarm: raised', '⚔ Pirate lair', 'Lair guard ship']);
  put('lair', [...Object.values(SD.BOSS_SAY.first), SD.BOSS_SAY.paid, SD.BOSS_SAY.grudge, SD.BOSS_SAY.beaten]);
  put('lair', [SD.startSortie(s).reason, SD.payToll(game(1)).reason]);
  if (seed % 3 === 0) { const r = SD.payToll(s); put('lair', r.reason); put('lair', SD.payToll(s).reason); }
  if (seed % 3 === 1) { const r = SD.attackLair(s); if (r.ok) { put('lair', [SD.encounterView(s).title, SD.encounterView(s).desc, s.encounter.combat.foe.name, s.encounter.combat.foe.desc]); s.encounter.combat.you.hull = 999; s.encounter.combat.foe.hull = 1;
    for (let i = 0; i < 20 && s.encounter.stage === 'fight'; i++) { const e = SD.combatAct(s, 'attack'); if (e.events) for (const x of e.events) put('lair', [x.lines]); } put('lair', SD.encounterView(s).result.lines); SD.closeEncounter(s); put('lair', [SD.attackLair(s).reason, SD.sneakLair(s).reason]); } }
  if (seed % 3 === 2) { const r = SD.sneakLair(s); put('lair', [r.reason]); if (r.ok && s.encounter) { put('lair', [SD.encounterView(s).desc]); s.encounter = null; SD.bossOf(s, p).guardDown = s.time + 1e6; } }
  if (!s.sortie) { SD.bossOf(s, p).guardDown = s.time + 1e6; const st = SD.startSortie(s); if (!st.ok) { put('lair', st.reason); continue; } SD.recordEvents(s, st.events); }
  if (seed % 2) { const P = SD.wreckPlan(s, p), D = SD.deckMem(s, p), den = P.rooms.find(x => x.kind === 'den'); for (const x of P.rooms) { (D.rooms[x.i] = D.rooms[x.i] || {}).seen = true; } s.sortie.here = den.links[0]; }
  for (let i = 0; i < 60 && s.sortie; i++) {
    if (s.encounter && s.encounter.foot) {
      const fv = SD.footView(s); put('lair foot', [fv.log]); for (const a of fv.actions) put('lair foot', [a.label, a.sub, a.reason]); for (const e of fv.foes) { put('lair foot', e.name); if (e.intent) put('lair foot', e.intent.text); }
      if (i % 5 === 0) { const lead = s.encounter.foot.foes.find(e => e.leader); if (lead && seed % 4 === 1) lead.morale = 0; s.encounter.foot.us[0].hp = 99; for (const e of s.encounter.foot.foes) if (!e.leader) e.hp = 1; }
      const a = fv.actions.find(x => x.id === 'shoot' && !x.reason) || fv.actions.find(x => x.id === 'strike' && !x.reason) || fv.actions[0];
      const r = SD.footAct(s, a.id, null, 'fire'); if (r.ok) { put('lair foot', [r.lines, r.checks]); SD.recordEvents(s, r.events); for (const e of r.events) put('lair', [e.lines]); }
      continue;
    }
    const v = SD.sortieView(s);
    put('lair', [v.here.name, v.here.desc, v.cls[0].toUpperCase() + v.cls.slice(1), 'alarm: ' + v.alarm, v.last]); for (const h of v.hazards) put('lair', [h.name, h.room, h.desc]);
    for (const x of v.rooms) put('lair', x.name);
    for (const a of v.actions) put('lair act', [a.label, a.sub, a.reason]);
    const storm = v.actions.find(a => a.guard && !a.reason), ok = v.actions.filter(a => !a.reason && a.id !== 'back');
    const pick = i > 40 ? v.actions.find(a => a.id === 'back') : storm || ok[(seed + i) % Math.max(1, ok.length)] || v.actions.find(a => a.id === 'back');
    const r = SD.sortieAct(s, pick.id, 'drone');
    if (!r.ok) { put('lair', r.reason); break; }
    SD.recordEvents(s, r.events); put('lair', r.lines); for (const e of r.events) put('lair', [e.lines, e.check]);
  }
  notes(s);
  // their crews out hunting
  s.sortie = null; s.encounter = null; s.loc = { kind: 'space' }; s.stats.trips = 10;
  for (let i = 0; i < 80; i++) { s.lastEncounter = -1e9; s.encounter = null; const e = SD.maybeEncounter(s); if (s.encounter) { put('lair enc', SD.encounterView(s).desc); for (const o of SD.encounterView(s).options) put('lair enc', [o.label, o.cost, o.reason]); } }
}
for (const k of Object.keys(SD.DECK)) put('sortie', [SD.DECK[k].name, SD.DECK[k].desc]);
for (const k of Object.keys(SD.HAZARD)) put('sortie', [SD.HAZARD[k].name, SD.HAZARD[k].desc, SD.HAZARD[k].verb]);
const miss = [...seen].filter(([x]) => I.tr(x) === x);
if (process.env.MALE) {
  const she = { en: /\b(she|her|hers|herself)\b/i, uk: /(^|[^а-яіїєґ'])(вона|її|їй|неї)(?![а-яіїєґ'])/i, ru: /(^|[^а-яё])(она|её|ей|неё)(?![а-яё])/i }[I.lang];
  const left = [...seen.keys()].filter(x => she.test(I.tr(x)));
  console.log('## MALE: still about her (' + left.length + ')'); for (const x of left.sort()) console.log('  ' + JSON.stringify(x) + ' → ' + JSON.stringify(I.tr(x)));
}
console.error('encounter kinds', kinds, 'lines', seen.size, 'untranslated', miss.length);
const by = {}; for (const [x, w] of miss) (by[w.split(' ')[0]] = by[w.split(' ')[0]] || []).push(x);
for (const [w, xs] of Object.entries(by)) { console.log('## ' + w + ' (' + xs.length + ')'); for (const x of xs.sort()) console.log('  ' + JSON.stringify(x)); }
// partial: an English word left inside a translated line
const part = new Set();
for (const [x] of seen) { const t = I.tr(x); if (t !== x && /[A-Za-z]{3,}/.test(t.replace(/Lyra|FTL|Kindroid|OpenRouter/g, ''))) part.add(t.replace(/\d+/g, '#')); }
console.log('## PARTIAL (' + part.size + ')'); for (const t of [...part].sort()) console.log('  ' + t);
if (process.env.SAMPLE) { const all = [...seen.keys()].filter(x => !/^(you |your |the captain|it is |something bad|🎲|Why|Feels)/.test(x)); const pick = new Set(); let r = 7; while (pick.size < +process.env.SAMPLE) { r = (r * 1103515245 + 12345) % 2147483648; pick.add(all[r % all.length]); } for (const x of pick) console.log('EN: ' + x + '\nUK: ' + I.tr(x) + '\n'); }
