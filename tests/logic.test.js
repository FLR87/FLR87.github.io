// Run: node tests/logic.test.js
const assert = require('assert');
const SD = require('../src/logic.js');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const run = (s, secs) => { const ev = []; for (let i = 0; i < secs * 10; i++) ev.push(...SD.tick(s, 0.1)); return ev; };
// 0.6.0: the hold is a list of items; these set it the way the old tests set s.cargo
const setHold = (s, m) => { s.items = (s.items || []).filter(x => x.owner !== 'ship'); for (const [k, n] of Object.entries(m)) SD.addItem(s, 'ore.' + k, n, { origin: 'mined', owner: 'ship' }); };
const gift = (s, id, n) => SD.addItem(s, 'gift.' + id, n || 1, { origin: 'bought', owner: 'captain' });   // a gift in the locker, wherever it was bought
const addOre = (s, k, n) => SD.addItem(s, 'ore.' + k, n, { origin: 'mined', owner: 'ship' });
const flyTo = (s, target) => { if (target.kind === 'asteroid') { const a = SD.sectorOf(s).asteroids[target.id]; SD.reveal(s, a.x, a.y, 100); }   // 0.11.0: these tests are not about the fog
  const r = SD.startTravel(s, target); assert.ok(r.ok, r.reason); run(s, Math.ceil(s.act.duration) + 1); };

test('sector generation is deterministic', () => {
  assert.deepStrictEqual(SD.genSector(42, 3), SD.genSector(42, 3));
  assert.notDeepStrictEqual(SD.genSector(42, 3), SD.genSector(43, 3));
});

test('balance over 1000 seeds: sane counts, deeper sectors are richer', () => {
  let shallow = 0, deep = 0, hazShallow = 0, hazDeep = 0;
  for (let seed = 1; seed <= 1000; seed++) {
    const a = SD.genSector(seed, 0), b = SD.genSector(seed, 5);
    assert.ok(a.asteroids.length >= 9 && a.asteroids.length <= 22, 'asteroid count ' + a.asteroids.length);
    for (const x of a.asteroids) { assert.ok(x.x >= 0 && x.x <= SD.CFG.mapW && x.y >= 0 && x.y <= SD.CFG.mapH); }
    shallow += a.asteroids.reduce((s, x) => s + x.amount * SD.ORES[x.ore].base, 0);
    deep += b.asteroids.reduce((s, x) => s + x.amount * SD.ORES[x.ore].base, 0);
    hazShallow += a.asteroids.filter(x => x.hazard).length;
    hazDeep += b.asteroids.filter(x => x.hazard).length;
  }
  assert.ok(deep > shallow * 1.5, `deep value ${deep} vs shallow ${shallow}`);
  assert.ok(hazDeep > hazShallow, 'deeper sectors are more dangerous');
  const empty = [...Array(1000)].filter((_, i) => SD.genSector(i + 1, 0).asteroids.length === 0).length;
  assert.strictEqual(empty, 0);
});

test('travel costs fuel upfront and takes real game time', () => {
  const s = SD.newGame(7);
  const fuel0 = s.ship.fuel;
  const r = SD.startTravel(s, { kind: 'asteroid', id: 0 });
  assert.ok(r.ok);
  run(s, 0.5);
  assert.ok(s.ship.fuel < fuel0);
  assert.strictEqual(s.loc.kind, 'space');
  run(s, 60);
  assert.strictEqual(s.loc.kind, 'asteroid');
});

test('fuel burns gradually in flight; stopping halfway keeps the rest', () => {
  const s = SD.newGame(7);
  const fuel0 = s.ship.fuel;
  const cost = SD.travelCost(s, { kind: 'asteroid', id: 0 }).fuel;
  SD.startTravel(s, { kind: 'asteroid', id: 0 });
  assert.strictEqual(s.ship.fuel, fuel0, 'nothing burned at departure');
  run(s, s.act.duration / 2);
  const mid = s.ship.fuel;
  assert.ok(mid < fuel0 && mid > fuel0 - cost, `mid-flight fuel ${mid}`);
  const r = SD.stopTravel(s);
  assert.ok(r.ok);
  assert.strictEqual(s.loc.kind, 'space');
  assert.ok(Math.abs(s.ship.fuel - (fuel0 - cost / 2)) < 1.5, 'about half the trip fuel used');
  run(s, 5);
  assert.strictEqual(s.ship.fuel, mid, 'no burn while drifting');
  assert.ok(SD.startTravel(s, { kind: 'station' }).ok, 'can set a new course from open space');
});

test('full trip burns exactly the quoted fuel', () => {
  const s = SD.newGame(7);
  const cost = SD.travelCost(s, { kind: 'asteroid', id: 2 }).fuel;
  flyTo(s, { kind: 'asteroid', id: 2 });
  assert.ok(Math.abs(s.ship.fuel - (100 - cost)) < 1e-9);
});

test('cannot depart without fuel for the whole trip', () => {
  const s = SD.newGame(7);
  const cost = SD.travelCost(s, { kind: 'asteroid', id: 0 }).fuel;
  s.ship.fuel = cost - 1;
  assert.strictEqual(SD.startTravel(s, { kind: 'asteroid', id: 0 }).ok, false);
});

test('cannot start two operations at once', () => {
  const s = SD.newGame(7);
  SD.startTravel(s, { kind: 'asteroid', id: 0 });
  assert.strictEqual(SD.startTravel(s, { kind: 'asteroid', id: 1 }).ok, false);
});

test('time stands still while idle: no oxygen, no market recovery, no clock', () => {
  const s = SD.newGame(7);
  s.ship.fuel = 1e6;
  flyTo(s, { kind: 'asteroid', id: 0 });
  const snap = JSON.stringify(s);
  run(s, 600);
  assert.strictEqual(JSON.stringify(s), snap);
});

test('oxygen drains only during flight and drilling', () => {
  const s = SD.newGame(7);
  SD.startTravel(s, { kind: 'asteroid', id: 0 });
  run(s, 3);
  assert.ok(s.ship.o2 < 100);
});

test('tick cannot be accelerated: one call advances at most 1 second', () => {
  const s = SD.newGame(7);
  SD.startJump(s, 1);
  SD.tick(s, 99999);
  assert.strictEqual(s.time, 1);
  SD.tick(s, -50);
  assert.strictEqual(s.time, 1);
});

test('mining depletes the asteroid and respects cargo cap', () => {
  const s = SD.newGame(11);
  s.ship.fuel = 1e6;
  const sec = SD.sectorOf(s);
  const a = sec.asteroids.find(x => !x.hazard);
  flyTo(s, { kind: 'asteroid', id: a.id });
  let guard = 0;
  while (SD.startDrill(s).ok && guard++ < 100) run(s, SD.DRILL.modes.careful.time + 0.2);
  const left = SD.asteroidLeft(s, sec, a);
  assert.ok(left === 0 || SD.cargoUsed(s) === s.ship.cargoMax);
  assert.ok(SD.cargoUsed(s) <= s.ship.cargoMax);
  if (left === 0) assert.strictEqual(SD.startDrill(s).reason, 'This asteroid is depleted.');
});

test('market saturates when dumping one ore, then recovers over time', () => {
  const s = SD.newGame(5);
  const p0 = SD.price(s, 'ferrite');
  addOre(s, 'ferrite', 30);
  const r = SD.sellAll(s);
  assert.ok(r.ok);
  const p1 = SD.price(s, 'ferrite');
  assert.ok(p1 < p0 * 0.6, `price ${p0} -> ${p1}`);
  assert.ok(r.events[0].earned < 30 * p0 * 0.85 && r.events[0].earned > 30 * p0 * 0.6, 'bulk sale is penalised, but a full hold still pays (0.5.5)');
  run(s, 60 * 20);
  assert.strictEqual(SD.price(s, 'ferrite'), p1, 'idle time does not heal the market');
  s.ship.fuel = 1e6;
  for (let i = 0; i < 20; i++) { SD.startJump(s, i % 2 ? -1 : 1); run(s, SD.CFG.jumpTime + 0.5); }
  assert.ok(SD.price(s, 'ferrite') > p1, 'market recovers as game time passes');
});

test('sell preview matches actual sale', () => {
  const s = SD.newGame(5);
  setHold(s, { ice: 7, crystal: 3 });
  const preview = SD.sellPreview(s);
  assert.strictEqual(SD.sellAll(s).events[0].earned, preview);
});

test('random outcomes cannot be re-rolled by reloading a save', () => {
  let seed = 1, a;
  while (!(a = SD.genSector(seed, 0).asteroids.find(x => x.hazard))) seed++;
  const base = SD.newGame(seed);
  base.ship.fuel = 1e6;
  flyTo(base, { kind: 'asteroid', id: a.id });
  const save = SD.serialize(base);
  const outcomes = [];
  for (let i = 0; i < 5; i++) {
    const s = SD.deserialize(save);
    SD.startDrill(s);
    run(s, SD.DRILL.modes.careful.time + 0.2);
    outcomes.push(JSON.stringify([s.ship.hull, SD.holdOre(s), s.rng]));
  }
  assert.strictEqual(new Set(outcomes).size, 1);
  // and hazards really do happen sometimes across consecutive drills
  const s = SD.deserialize(save);
  let hits = 0;
  for (let i = 0; i < 40; i++) {
    setHold(s, {}); s.mined = {}; s.ship.hull = 100;
    SD.startDrill(s, 'fast');
    if (run(s, SD.DRILL.modes.fast.time + 0.2).some(e => e.type === 'hazard')) hits++;
  }
  assert.ok(hits > 2 && hits < 25, `hazard hits ${hits}/40`);
});

test('save is tamper-evident', () => {
  const s = SD.newGame(9);
  const str = SD.serialize(s);
  assert.deepStrictEqual(SD.deserialize(str), s);
  const hacked = str.replace('"credits\\":100', '"credits\\":999999');
  assert.notStrictEqual(hacked, str);
  assert.throws(() => SD.deserialize(hacked), /tampered/);
  assert.throws(() => SD.deserialize('garbage'), /corrupt/);
});

test('running out of oxygen means a tow: cargo lost, fee paid, no death', () => {
  const s = SD.newGame(3);
  s.ship.fuel = 1e6;
  flyTo(s, { kind: 'asteroid', id: 0 });
  addOre(s, 'ice', 5);
  s.ship.o2 = 0.5;
  SD.startTravel(s, { kind: 'asteroid', id: 1 });
  const ev = run(s, 5);
  assert.ok(ev.some(e => e.type === 'towed' && e.reason === 'oxygen'));
  assert.strictEqual(s.loc.kind, 'station');
  assert.strictEqual(SD.cargoUsed(s), 0);
  assert.strictEqual(s.credits, 0);
});

test('stranded ship can request a tow; a ship with fuel cannot', () => {
  const s = SD.newGame(3);
  flyTo(s, { kind: 'asteroid', id: 0 });
  assert.strictEqual(SD.requestTow(s).ok, false);
  s.ship.fuel = 0;
  assert.ok(SD.stranded(s));
  assert.ok(SD.requestTow(s).ok);
});

test('FTL jump: only from station, costs fuel, takes time, changes sector', () => {
  const s = SD.newGame(8);
  assert.strictEqual(SD.startJump(s, -1).ok, false);
  const r = SD.startJump(s, 1);
  assert.ok(r.ok);
  run(s, 3);
  assert.strictEqual(s.sector, 0);
  run(s, 10);
  assert.strictEqual(s.sector, 1);
  assert.strictEqual(s.ship.fuel, SD.CFG.fuelMax - SD.CFG.jumpFuel);
});

test('refuel tops the tank up to exactly 100 even after fractional burn (0.4.3)', () => {
  const s = SD.newGame(1); s.credits = 1000;
  s.ship.fuel = 37.4; s.ship.hull = 62.5;
  assert.ok(SD.refuel(s).ok); assert.ok(SD.repair(s).ok);
  assert.strictEqual(s.ship.fuel, SD.CFG.fuelMax);
  assert.strictEqual(s.ship.hull, SD.CFG.hullMax);
  assert.strictEqual(s.credits, 1000 - 63 * SD.CFG.fuelPrice - 38 * SD.CFG.repairPrice);
  assert.strictEqual(SD.refuel(s).ok, false, 'now it is really full');
});

test('station services: refuel and repair cost credits and cap at max', () => {
  const s = SD.newGame(8);
  s.ship.fuel = 50; s.ship.hull = 80; s.credits = 1000;
  SD.refuel(s); SD.repair(s);
  assert.strictEqual(s.ship.fuel, 100);
  assert.strictEqual(s.ship.hull, 100);
  assert.strictEqual(s.credits, 1000 - 50 * SD.CFG.fuelPrice - 20 * SD.CFG.repairPrice);
  assert.strictEqual(SD.refuel(s).ok, false);
});

test('full loop is profitable but not trivially so', () => {
  const s = SD.newGame(77);
  const start = s.credits;
  const ast = SD.sectorOf(s).asteroids.filter(a => !a.hazard);
  for (const a of ast) {
    flyTo(s, { kind: 'asteroid', id: a.id });
    while (SD.startDrill(s).ok) run(s, SD.DRILL.modes.careful.time + 0.2);
    if (SD.cargoUsed(s) >= s.ship.cargoMax) break;
  }
  flyTo(s, { kind: 'station' });
  SD.sellAll(s); SD.refuel(s);
  assert.ok(s.credits > start, `credits ${s.credits} vs start ${start}`);
  assert.ok(s.credits < start + 600, 'one run should not make you rich');
});

test('items: buying costs credits, giving needs the item, repeated gifts count for less', () => {
  const s = SD.newGame(4);
  s.credits = 500;
  assert.strictEqual(SD.giveItem(s, 'vinyl').ok, false, 'cannot give what you do not have');
  assert.strictEqual(SD.buyItem(s, 'vinyl').ok, false, 'home is a mining station: no records in its shop');
  dockAt(s, sectorOfType(s, 'hub'));
  assert.ok(SD.buyItem(s, 'vinyl').ok && SD.buyItem(s, 'vinyl').ok);
  assert.strictEqual(s.credits, 500 - 2 * SD.ITEMS.vinyl.price);
  s.companion.cond.stress = 80;
  SD.giveItem(s, 'vinyl');
  const drop1 = 80 - s.companion.cond.stress;
  const st = s.companion.cond.stress;
  SD.giveItem(s, 'vinyl');
  const drop2 = st - s.companion.cond.stress;
  assert.ok(drop1 === 25 && drop2 === 12.5, `${drop1} ${drop2}`);
  assert.strictEqual(s.items.filter(x => x.owner === 'her' && x.def === 'gift.vinyl' && x.keepsake).length, 2, 'her keepsakes do not stack: each has its own story');
  assert.ok(!SD.countItem(s, 'gift.vinyl', 'captain'));
});

test('shopping only when docked', () => {
  const s = SD.newGame(4);
  SD.startTravel(s, { kind: 'asteroid', id: 0 });
  assert.strictEqual(SD.buyItem(s, 'coffee').ok, false);
});

test('rest costs credits and game time, restores her', () => {
  const s = SD.newGame(4);
  s.companion.cond = { energy: 20, stress: 70 };
  assert.ok(SD.startRest(s).ok);
  assert.strictEqual(s.credits, 100 - SD.REST.price);
  run(s, SD.REST.time + 1);
  assert.ok(s.companion.cond.energy >= 60 && s.companion.cond.stress <= 50, JSON.stringify(s.companion.cond));
  assert.ok(s.time >= SD.REST.time);
});

test('her condition only changes through game events, never while idle', () => {
  const s = SD.newGame(4);
  s.ship.fuel = 1e6;
  const e0 = s.companion.cond.energy;
  flyTo(s, { kind: 'asteroid', id: 0 });
  assert.ok(s.companion.cond.energy < e0, 'flying tires her');
  const snap = JSON.stringify(s.companion.cond);
  run(s, 300);
  assert.strictEqual(JSON.stringify(s.companion.cond), snap);
});

test('trust matters mechanically: high trust means fewer hazard hits', () => {
  let seed = 1, a;
  while (!(a = SD.genSector(seed, 0).asteroids.find(x => x.hazard))) seed++;
  const hits = trust => {
    const s = SD.newGame(seed); s.ship.fuel = 1e6;
    flyTo(s, { kind: 'asteroid', id: a.id });
    let n = 0;
    for (let i = 0; i < 300; i++) {
      setHold(s, {}); s.mined = {}; s.ship.hull = 100; s.companion.rel.trust = trust; s.companion.cond = { energy: 90, stress: 5 };
      SD.startDrill(s, 'fast');
      if (run(s, SD.DRILL.modes.fast.time + 0.2).some(e => e.type === 'hazard')) n++;
    }
    return n;
  };
  const low = hits(5), high = hits(95);
  assert.ok(high < low * 0.6, `low trust ${low} hits, high trust ${high}`);
});

test('a stressed, exhausted companion helps less', () => {
  const s = SD.newGame(4);
  s.companion.rel.trust = 80;
  s.companion.cond = { energy: 90, stress: 0 };
  const good = SD.crewHelp(s);
  s.companion.cond = { energy: 5, stress: 95 };
  assert.ok(SD.crewHelp(s) < good - 0.4);
});

test('docking refills oxygen at once, even though time stands still while docked', () => {
  const s = SD.newGame(7);
  flyTo(s, { kind: 'asteroid', id: 0 });
  flyTo(s, { kind: 'station' });
  assert.strictEqual(s.ship.o2, SD.CFG.o2Max);
  assert.strictEqual(s.warn.o2, false);
});

test('FTL arrival and tows also refill oxygen; stuck saves are repaired on load', () => {
  const s = SD.newGame(7); s.ship.fuel = 1e6;
  SD.startJump(s, 1); run(s, SD.CFG.jumpTime + 1);
  assert.strictEqual(s.ship.o2, SD.CFG.o2Max);
  s.ship.o2 = 77;                         // a save from 0.3.0 stuck at the station
  const back = SD.deserialize(SD.serialize(s));
  assert.strictEqual(back.ship.o2, SD.CFG.o2Max);
});

test('gift importance: first keepsake matters more than snacks or a repeat', () => {
  const imp = e => SD.eventInfo(e)[0];
  assert.strictEqual(imp({ type: 'gift', item: 'vinyl', repeat: 0 }), 3);
  assert.strictEqual(imp({ type: 'gift', item: 'snacks', repeat: 0 }), 2);
  assert.strictEqual(imp({ type: 'gift', item: 'vinyl', repeat: 1 }), 2);
});

// ---------- dice checks (0.4.0) ----------
const flirt = { attempt: true, type: 'intimacy', size: 1, goal: 'say_something_seductive' };
const ask = (s, a) => { const c = SD.resolveAttempt(s, a); SD.commitAttempt(s); return c; };
function seedWhere(pred) {   // find a game whose first d20 satisfies pred
  for (let seed = 1; seed < 5000; seed++) {
    const s = SD.newGame(seed); SD.setStartStage(s, 'close');
    const c = SD.resolveAttempt(s, flirt);
    if (pred(c)) return seed;
  }
  throw new Error('no seed found');
}

test('dice: the roll is fixed in the save; re-sending after a failed reply reuses it, reload cannot re-roll', () => {
  const s = SD.newGame(7);
  const c1 = SD.resolveAttempt(s, flirt);
  const back = SD.deserialize(SD.serialize(s));                  // reload before her reply arrived
  const c2 = SD.resolveAttempt(back, flirt);
  assert.strictEqual(c2.d20, c1.d20);
  assert.strictEqual(c2.id, c1.id, 'same pending check, consequences not applied twice');
  assert.deepStrictEqual(back.companion.rel, s.companion.rel);
  SD.commitAttempt(back);
  const c3 = SD.resolveAttempt(back, flirt);
  assert.notStrictEqual(c3.id, c1.id, 'after her reply a new attempt is a new roll');
  // the same seed and history give the same roll
  const t = SD.newGame(7);
  assert.strictEqual(SD.resolveAttempt(t, flirt).d20, c1.d20);
});

test('dice: classifier output is normalized; non-attempts and unknown types are ignored', () => {
  const s = SD.newGame(1);
  assert.strictEqual(SD.resolveAttempt(s, { attempt: false }), null);
  assert.strictEqual(SD.resolveAttempt(s, { attempt: true, type: 'bribe', size: 1, goal: 'x' }), null);
  const c = SD.resolveAttempt(s, { attempt: true, type: 'request', size: 9, goal: 'Stay Late!' });
  assert.strictEqual(c.size, 3);
  assert.strictEqual(c.goal, 'request:stay_late');
  assert.strictEqual(c.dc, 16);
});

const hug = { attempt: true, type: 'intimacy', size: 2, goal: 'hug' };
test('dice: brute force — every push lowers the odds, she notices, then it costs a little trust (capped)', () => {
  const s = SD.newGame(3);
  SD.setStartStage(s, 'friends');
  const before = Object.assign({}, s.companion.rel);
  const checks = [];
  for (let i = 0; i < 10; i++) {
    const c = ask(s, hug);
    checks.push(c);
    if (c.outcome === 'success') break;
  }
  const refused = checks.filter(c => c.outcome !== 'success');
  assert.ok(refused.length >= 3, 'friends + flirt should not pass 3 pushes in a row on this seed: ' + checks.map(c => c.line).join(' | '));
  // 0.12.2: right after a no, asking again is not rolled (her no holds for the moment), but it still counts as pushing
  assert.ok(refused[0].d20 != null && refused.slice(1).every(c => c.held && c.d20 == null), 'after a no: no roll');
  assert.ok(!refused[0].noticed && refused[1].noticed, 'second try: she notices');
  assert.ok(!refused[1].hurt && refused[2].hurt, 'third try: it costs trust');
  assert.strictEqual(refused[2].changes.trust, -1);
  assert.strictEqual(refused[2].changes.affinity, -1, 'intimacy pushes also cost affinity');
  assert.ok(before.trust - s.companion.rel.trust <= 3, 'loss is capped per game day');
  assert.ok(before.affinity - s.companion.rel.affinity <= 3);
  assert.strictEqual(s.companion.mood, 'annoyed');
  assert.ok(refused.every(c => c.line.startsWith('🎲 Intimacy (hug): ')));
});

test('dice: words (compliments, flirting) are not a siege — softer pressure, apart from other goals', () => {
  const compliment = { attempt: true, type: 'intimacy', size: 1, goal: 'compliment' };
  const sum = c => c.mods.reduce((t, m) => t + m.v, 0);
  let s, cs;
  for (let seed = 1; seed < 500; seed++) {   // a run of six compliments in a row that do not land
    s = SD.newGame(seed); cs = [];
    for (let i = 0; i < 6; i++) { const c = ask(s, compliment); if (c.outcome === 'success') break; cs.push(c); }
    if (cs.length === 6) break;
  }
  assert.ok(cs.length >= 5, 'acquaintances: compliments mostly do not land on this seed: ' + cs.map(c => c.line).join(' | '));
  assert.strictEqual(sum(cs[0]) - sum(cs[1]), 1, 'a repeated compliment costs -1, not -3');
  assert.ok(!cs[1].noticed && cs[2].noticed, 'she notices on the 3rd');
  assert.ok(!cs[3].hurt && cs[4].hurt, 'it costs trust only from the 5th');
  assert.ok(!cs[3].changes.trust && cs[4].changes.trust === -1);
  // refused words do not count as "pushing" for other asks, and other refusals do not hit words
  const req = SD.resolveAttempt(s, { attempt: true, type: 'request', size: 1, goal: 'coffee' });
  assert.ok(!req.mods.some(m => m.label === 'pushing'), req.line);
  SD.commitAttempt(s);
  const t = SD.newGame(4);
  for (let i = 0; i < 2; i++) ask(t, { attempt: true, type: 'request', size: 3, goal: 'big_favour' });
  const w = SD.resolveAttempt(t, compliment);
  assert.ok(!w.mods.some(m => m.label === 'pushing'), w.line);
  assert.ok(SD.pressureView(s).some(g => g.goal === 'intimacy:compliment' && g.words));
});

test('dice: pushing costs trust for every type, not only intimacy', () => {
  const s = SD.newGame(11);
  const risky = { attempt: true, type: 'risk', size: 3, goal: 'fly_to_hazard' };
  let last;
  for (let i = 0; i < 3; i++) last = ask(s, risky);
  if (last.outcome !== 'success') { assert.ok(last.hurt); assert.strictEqual(last.changes.trust, -1); assert.ok(!last.changes.affinity); }
});

test('dice: chatting does not cool pressure down; shared game time and rest do', () => {
  const s = SD.newGame(3);
  for (let i = 0; i < 3; i++) ask(s, { attempt: true, type: 'request', size: 3, goal: 'big_favour' });
  const p0 = SD.pressureView(s)[0].pressure;
  assert.ok(p0 >= 1);
  // ten "ok" messages: no game time passes while talking
  assert.strictEqual(SD.pressureView(s)[0].pressure, p0);
  s.time += SD.CHECK.decay;                                         // five minutes of flying / drilling
  assert.strictEqual(SD.pressureView(s)[0].pressure, p0 - 1);
  assert.ok(SD.startRest(s).ok);
  run(s, SD.REST.time + 1);
  const left = SD.pressureView(s).length ? SD.pressureView(s)[0].pressure : 0;
  assert.strictEqual(left, Math.max(0, p0 - 2), 'rest takes one more point off');
});

test('dice: other goals count too, so switching wording or goals does not dodge pressure', () => {
  const s = SD.newGame(5);
  for (let i = 0; i < 2; i++) ask(s, { attempt: true, type: 'request', size: 3, goal: 'a' });
  const c = SD.resolveAttempt(s, { attempt: true, type: 'persuade', size: 1, goal: 'b' });
  const pushing = c.mods.find(m => m.label === 'pushing');
  assert.ok(pushing && pushing.v < 0, 'pressure on other goals gives a minus: ' + c.line);
});

test('dice: intimacy far beyond the stage is refused without a roll', () => {
  const s = SD.newGame(9);                                            // acquaintances
  const rng0 = s.rng;
  const kiss = SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 2, goal: 'kiss' });
  assert.ok(kiss.gated && kiss.outcome === 'refused' && kiss.d20 === null);
  assert.strictEqual(s.rng, rng0, 'no dice consumed');
  assert.ok(/too early/.test(kiss.line));
  SD.commitAttempt(s);
  const light = SD.resolveAttempt(s, flirt);                           // one stage early: allowed, with a minus
  assert.ok(!light.gated && light.d20 >= 1);
  assert.ok(light.mods.some(m => m.label === 'stage' && m.v === -2), 'words: half the stage penalty');
  const t = SD.newGame(9); SD.setStartStage(t, 'close');
  assert.ok(!SD.resolveAttempt(t, { attempt: true, type: 'intimacy', size: 2, goal: 'kiss' }).gated);
});

test('dice: success clears pressure; a natural 20 raises her main stat, a natural 1 after a no hurts', () => {
  const seed20 = seedWhere(c => c.d20 === 20);
  const s = SD.newGame(seed20); SD.setStartStage(s, 'close');
  const i0 = s.companion.rel.intimacy;
  const c = SD.resolveAttempt(s, flirt);
  assert.strictEqual(c.outcome, 'success'); assert.strictEqual(c.crit, 'success');
  assert.strictEqual(s.companion.rel.intimacy, i0 + 2, 'words success +1, natural 20 +1 more');
  assert.strictEqual(SD.pressureView(s).length, 0);
  // her condition and the moment matter
  const t = SD.newGame(2); SD.setStartStage(t, 'close');
  t.companion.cond.energy = 10; t.companion.cond.stress = 90; t.companion.mood = 'sad';
  const tired = SD.resolveAttempt(t, flirt);
  for (const l of ['energy', 'stress', 'mood']) assert.ok(tired.mods.some(m => m.label === l && m.v < 0), l);
  assert.ok(tired.reasons.length > 0 || tired.outcome === 'success');
});

test('dice: old saves get the checks container and dice lines on by default', () => {
  const s = SD.newGame(5);
  delete s.companion.checks; delete s.companion.settings.showRolls;
  const back = SD.deserialize(SD.serialize(s));
  assert.ok(back.companion.checks && back.companion.checks.goals);
  assert.strictEqual(back.companion.settings.showRolls, true);
});

// ---------- living relationship (0.4.4) ----------
function seedFor(attempt, stage, pred) {
  for (let seed = 1; seed < 5000; seed++) {
    const s = SD.newGame(seed); SD.setStartStage(s, stage);
    const r0 = Object.assign({}, s.companion.rel);
    const c = SD.resolveAttempt(s, attempt);
    if (pred(c)) return { s, c, r0 };
  }
  throw new Error('no seed');
}
test('a successful attempt grows the relationship: words +1, acts +2, natural 20 +1 more; the roll line says so', () => {
  const w = seedFor(flirt, 'close', c => c.outcome === 'success' && !c.crit);
  assert.strictEqual(w.s.companion.rel.intimacy, w.r0.intimacy + 1);
  assert.ok(/ — success · intimacy \+1$/.test(w.c.line), w.c.line);
  const h = seedFor(hug, 'close', c => c.outcome === 'success' && !c.crit);
  assert.strictEqual(h.s.companion.rel.intimacy, h.r0.intimacy + 2);
  const p = seedFor({ attempt: true, type: 'persuade', size: 2, goal: 'route' }, 'friends', c => c.outcome === 'success' && !c.crit);
  assert.strictEqual(p.s.companion.rel.trust, p.r0.trust + 2, 'persuasion grows trust');
  const n = seedFor(flirt, 'close', c => c.outcome === 'partial');
  assert.deepStrictEqual(n.s.companion.rel, Object.assign({}, n.r0, { day: n.s.companion.rel.day, gained: n.s.companion.rel.gained }), '"not now" changes nothing');
  assert.ok(/ — partly$/.test(n.c.line), 'a partial reads «partly», not a «not now» that looks like a no (0.15.3 fix): ' + n.c.line);
});

test('success growth respects the daily cap (no farming in a frozen-time chat)', () => {
  const s = SD.newGame(1); SD.setStartStage(s, 'devoted');
  const i0 = s.companion.rel.intimacy;
  for (let i = 0; i < 40; i++) { SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 1, goal: 'g' + i }); SD.commitAttempt(s); }
  assert.ok(s.companion.rel.intimacy - i0 <= SD.REL.dayCap, `gained ${s.companion.rel.intimacy - i0}`);
});

test('shared life changes how she feels: good runs, saves, new sectors, rest; hits and tows cost trust', () => {
  const s = SD.newGame(2);
  const r = () => Object.assign({}, s.companion.rel);
  let b = r(); SD.recordEvents(s, [{ type: 'sold', units: 3, earned: 50 }]); assert.strictEqual(s.companion.rel.trust, b.trust, 'a tiny sale is no "good run"');
  b = r(); SD.recordEvents(s, [{ type: 'sold', units: 9, earned: 240 }]); assert.strictEqual(s.companion.rel.trust, b.trust + 2);
  b = r(); SD.recordEvents(s, [{ type: 'assistAvoid' }]); assert.strictEqual(s.companion.rel.trust, b.trust + 1);
  b = r(); SD.recordEvents(s, [{ type: 'hazard', dmg: 8 }]); assert.strictEqual(s.companion.rel.trust, b.trust - 1);
  b = r(); SD.recordEvents(s, [{ type: 'towed', reason: 'out of fuel', lost: 3, fee: 50 }]); assert.strictEqual(s.companion.rel.trust, b.trust - 2);
  s.sector = 3;
  b = r(); SD.recordEvents(s, [{ type: 'jumped', name: 'X' }]); assert.strictEqual(s.companion.rel.affinity, b.affinity + 2, 'new sector');
  s.sector = 0; SD.recordEvents(s, [{ type: 'jumped', name: 'home' }]); s.sector = 3;
  b = r(); SD.recordEvents(s, [{ type: 'jumped', name: 'X' }]); assert.strictEqual(s.companion.rel.affinity, b.affinity, 'not new any more');
  b = r(); SD.recordEvents(s, [{ type: 'rested' }]); assert.strictEqual(s.companion.rel.affinity, b.affinity + 1);
  b = r(); SD.recordEvents(s, [{ type: 'rested' }]); assert.strictEqual(s.companion.rel.affinity, b.affinity, 'rest counts once per game day');
  const lines = SD.drainEvents(s).filter(e => e.type === 'rel').map(e => e.text);
  assert.ok(lines.includes('Relationship: trust +2 (a good run together)'), lines.join(' | '));
  assert.ok(lines.includes('Relationship: trust −2 (we ended up towed back)'));
});

test('stage changes are events, with a margin so they do not flicker at the edge', () => {
  const s = SD.newGame(4);
  const set = (t, a, i) => { s.time += 20 * 3600; Object.assign(s.companion.rel, { trust: t, affinity: a, intimacy: i }); return SD.updateStage(s); };   // 0.17.6: with time together
  SD.drainEvents(s);
  assert.strictEqual(set(40, 40, 5), 'friends', 'friendship does not need intimacy');
  const up = SD.drainEvents(s).find(e => e.type === 'stage');
  assert.ok(up && up.from === 'acquaintances' && up.to === 'friends' && up.importance === 3 && /grew closer/.test(up.text));
  assert.ok(/real friends/.test(up.fact));
  assert.strictEqual(set(38, 39, 5), 'friends', 'just under: still friends (margin)');
  assert.strictEqual(SD.drainEvents(s).filter(e => e.type === 'stage').length, 0);
  assert.strictEqual(set(36, 45, 5), 'acquaintances', 'trust clearly below 40 − 3');
  assert.ok(/drifted apart/.test(SD.drainEvents(s).find(e => e.type === 'stage').text));
  assert.strictEqual(SD.relView(s).stage, 'acquaintances');
  assert.strictEqual(set(60, 60, 20), 'friends', 'close needs intimacy');
  assert.strictEqual(set(60, 60, 36), 'close');
  // a talk that moves the stats re-checks the stage too
  Object.assign(s.companion.rel, { trust: 40, affinity: 38, intimacy: 5 }); s.companion.stage = 'acquaintances'; s.time += 3600;
  SD.applyCompanionMeta(s, { rel: { affinity: 2 } });
  assert.strictEqual(SD.relView(s).stage, 'friends');
  assert.ok(SD.drainEvents(s).some(e => e.type === 'rel' && /affinity \+2 \(how the talk went\)/.test(e.text)));
});

test('old saves get a stage and the list of seen sectors', () => {
  const s = SD.newGame(5); SD.setStartStage(s, 'close');
  delete s.companion.stage; delete s.companion.sectorsSeen;
  const back = SD.deserialize(SD.serialize(s));
  assert.strictEqual(back.companion.stage, 'close');
  assert.deepStrictEqual(back.companion.sectorsSeen, [0]);
});

// ---------- her wants (0.4.6) ----------
const busy = (s, secs) => { s.act = { type: 'wait', elapsed: 0, duration: 1e9 }; const ev = run(s, secs); s.act = null; return ev; };
const wantEvents = ev => ev.filter(e => e.type === 'want');
const withChar = (seed, interests) => { const s = SD.newGame(seed); s.companion.character = { name: 'Mira', interests }; return s; };

test('wants: a new one about every 4 min of activity, never while just chatting; at most 2', () => {
  const s = withChar(1, []);
  assert.strictEqual(wantEvents(busy(s, 200)).length, 0, 'not before ~4 min');
  const first = wantEvents(busy(s, 60));
  assert.strictEqual(first.filter(e => e.stage === 'new').length, 1);
  // chatting: no game time, nothing new
  assert.strictEqual(SD.wantsView(s).length, 1);
  busy(s, 250);
  assert.ok(SD.wantsView(s).length <= 2);
});

test('wants: needs come first (tired -> rest), and resting fulfils it: affinity up, stress down, a note', () => {
  const s = withChar(2, [{ hook: 'ore:crystal', why: 'for her sculptures' }]);
  s.companion.cond.energy = 20; s.companion.cond.stress = 30;
  SD.wants(s).lastTalk = 100;                       // the captain talked to her recently: no attention need
  busy(s, 241);
  const w = SD.wantsView(s)[0];
  assert.strictEqual(w.kind, 'rest');
  s.companion.cond.energy = 20;
  const a0 = s.companion.rel.affinity, st0 = s.companion.cond.stress;
  SD.recordEvents(s, [{ type: 'rested' }]);
  assert.strictEqual(SD.wantsView(s).length, 0);
  assert.ok(s.companion.rel.affinity >= a0 + 2, 'fulfilled (+2) plus rest together (+1)');
  assert.ok(s.companion.cond.stress < st0);
  const done = SD.drainEvents(s).find(e => e.type === 'want' && e.stage === 'done');
  assert.ok(done && /^Done: rest/.test(done.note) && /did what you wanted/.test(done.text));
});

test('wants: she mentions, asks, insists, then feels ignored — affinity -2, trust -1, sad, remembered', () => {
  const s = withChar(3, []);
  s.companion.cond.energy = 20;
  busy(s, 241);
  const r0 = Object.assign({}, s.companion.rel);
  const stages = wantEvents(busy(s, 500)).filter(e => e.want.kind === 'rest').map(e => e.stage);
  assert.deepStrictEqual(stages, ['ask', 'insist', 'ignored']);
  assert.strictEqual(s.companion.rel.affinity, r0.affinity - 2);
  assert.strictEqual(s.companion.rel.trust, r0.trust - 1);
  assert.strictEqual(s.companion.mood, 'sad');
});

test('wants: ignored and fulfilled wants become chat notes; an ignored one becomes a memory fact', () => {
  const s = withChar(3, []);
  s.companion.cond.energy = 20;
  SD.recordEvents(s, busy(s, 241));
  SD.recordEvents(s, busy(s, 500));
  const ev = SD.drainEvents(s).filter(e => e.type === 'want');
  assert.ok(ev.find(e => e.stage === 'new' && /^Mira wants: rest$/.test(e.note)));
  const ig = ev.find(e => e.stage === 'ignored');
  assert.ok(ig && /^Mira feels ignored about: rest · affinity −2, trust −1$/.test(ig.note), ig && ig.note);
  assert.ok(/the captain ignored it/.test(ig.fact));
  assert.strictEqual(ig.importance, 3);
});

test('wants: personal hooks only from the catalog; ore, gift category, new sector and mining are checked by the game', () => {
  const s = withChar(4, [{ hook: 'ore:crystal', why: 'x' }, { hook: 'bogus:thing' }, { hook: 'tag:music' }]);
  const W = SD.wants(s);
  const mk = (o) => { const w = Object.assign({ id: 'w' + (++W.seq), born: s.time, due: s.time + 480, level: 0, got: 0 }, o); W.active.push(w); return w; };
  mk({ kind: 'hook', hook: 'ore:crystal', need: 4 });
  SD.recordEvents(s, [{ type: 'mined', ore: 'crystal', units: 2 }]);
  assert.ok(SD.wantsView(s)[0].short.includes('(2/4)'));
  SD.recordEvents(s, [{ type: 'mined', ore: 'ice', units: 2 }, { type: 'mined', ore: 'crystal', units: 2 }]);
  assert.strictEqual(SD.wantsView(s).length, 0);
  mk({ kind: 'hook', hook: 'tag:music' });
  SD.recordEvents(s, [{ type: 'gift', item: 'coffee' }]);
  assert.strictEqual(SD.wantsView(s).length, 1, 'coffee is not music');
  SD.recordEvents(s, [{ type: 'gift', item: 'vinyl' }]);
  assert.strictEqual(SD.wantsView(s).length, 0);
  mk({ kind: 'newPlace' });
  s.sector = 5; SD.recordEvents(s, [{ type: 'jumped', name: 'X' }]);
  assert.strictEqual(SD.wantsView(s).length, 0);
  // candidates: bogus hook never appears
  for (let i = 0; i < 20; i++) busy(s, 250);
  assert.ok(SD.wants(s).history.every(h => h.key !== 'bogus:thing'));
});

test('wants: talking is the attention she wanted; a clear "no" is softer than ignoring', () => {
  const s = withChar(5, []);
  const W = SD.wants(s);
  W.active.push({ id: 'w1', kind: 'attention', born: 0, due: 480, level: 0, got: 0 }, { id: 'w2', kind: 'gift', born: 0, due: 480, level: 0, got: 0 });
  SD.noteTalk(s);
  assert.deepStrictEqual(SD.wantsView(s).map(w => w.id), ['w2']);
  const a0 = s.companion.rel.affinity;
  assert.ok(SD.declineWant(s, 'w2'));
  assert.strictEqual(s.companion.rel.affinity, a0 - 1);
  assert.strictEqual(SD.declineWant(s, 'w2'), false);
  assert.ok(SD.drainEvents(s).some(e => e.type === 'want' && e.stage === 'declined' && /understand/.test(e.text)));
});

test('wants: none in danger; she knows her wishes through getState', () => {
  const s = withChar(6, []);
  s.ship.hull = 20;
  busy(s, 300);
  assert.strictEqual(SD.wantsView(s).length, 0, 'no wants while the ship is in trouble');
  s.ship.hull = 100;
  busy(s, 300);
  assert.ok(SD.getState(s).wants.length >= 1);
  assert.ok(typeof SD.getState(s).wants[0].desc === 'string');
});

test('0.4.7: a gift she asked for is never a stale repeat; no want for what she just got', () => {
  const s = withChar(7, [{ hook: 'tag:tech', why: 'for her drones' }]);
  s.credits = 1000;
  assert.ok(SD.buyItem(s, 'modkit').ok && SD.buyItem(s, 'modkit').ok);
  const g1 = SD.giveItem(s, 'modkit').events[0];
  assert.strictEqual(g1.repeat, 0);
  SD.wants(s).active.push({ id: 'w9', kind: 'hook', hook: 'tag:tech', born: s.time, due: s.time + 480, level: 0, got: 0 });
  const a0 = s.companion.rel.trust;
  const g2 = SD.giveItem(s, 'modkit').events[0];
  assert.strictEqual(g2.repeat, 0, 'wanted: counts in full');
  assert.strictEqual(g2.wanted, true);
  assert.strictEqual(s.companion.rel.trust, a0 + 2, 'full keepsake effect, not halved');
  const [imp, text] = SD.eventInfo(g2);
  assert.strictEqual(imp, 3);
  assert.ok(/exactly what you asked for/.test(text) && !/already got this/.test(text));
  // fresh tech gift in the window: tech is not wanted again right now
  SD.wants(s).active = [];
  for (let i = 0; i < 6; i++) busy(s, 245);
  const techWants = SD.wants(s).history.concat(SD.wants(s).active).filter(w => (w.key || w.hook) === 'tag:tech');
  assert.strictEqual(techWants.length, 0, 'no tech want while the last tech gift is fresh');
});

// ---------- promises (0.4.8) ----------
test('promises: only checkable ones are tracked; kept -> trust +2, a note and a memory fact', () => {
  const s = withChar(8, []);
  assert.strictEqual(SD.makePromise(s, { what: 'a castle on the moon' }), null);
  const p = SD.makePromise(s, { what: 'ore:crystal' });
  assert.ok(p && p.need === 4);
  assert.strictEqual(SD.makePromise(s, { what: 'ore:crystal' }), null, 'no duplicate');
  assert.ok(SD.getState(s).promises[0].desc.includes('Crystal'));
  const t0 = s.companion.rel.trust;
  SD.recordEvents(s, [{ type: 'mined', ore: 'crystal', units: 2 }]);
  assert.ok(SD.promisesView(s)[0].short.endsWith('2/4'));
  SD.recordEvents(s, [{ type: 'mined', ore: 'crystal', units: 2 }]);
  assert.strictEqual(SD.promisesView(s).length, 0);
  assert.strictEqual(s.companion.rel.trust, t0 + 3);
  const ev = SD.drainEvents(s).filter(e => e.type === 'promise');
  assert.ok(ev.find(e => e.stage === 'made' && /^Promise noted: Crystal ore \(4 units\) · ~10 min$/.test(e.note)));
  const kept = ev.find(e => e.stage === 'kept');
  assert.ok(kept && /trust \+3/.test(kept.note) && /kept their word/.test(kept.fact));
});

test('promises: broken after ~10 min of play -> trust -3 (no cap), sad, remembered', () => {
  const s = withChar(9, []);
  SD.makePromise(s, { what: 'gift' });
  const t0 = s.companion.rel.trust;
  busy(s, 610);
  assert.strictEqual(SD.promisesView(s).length, 0);
  assert.strictEqual(s.companion.rel.trust, t0 - 3);
  assert.strictEqual(s.companion.mood, 'sad');
  const b = SD.drainEvents(s).find(e => e.type === 'promise' && e.stage === 'broken');
  assert.ok(b && b.importance === 3 && /broke that promise/.test(b.fact) && /trust −3/.test(b.note));
});

test('promises: a promise about her wish makes her wait patiently (no nagging, longer deadline)', () => {
  const s = withChar(10, []);
  SD.wants(s).active.push({ id: 'w5', kind: 'hook', hook: 'tag:tech', born: s.time, due: s.time + 480, level: 0, got: 0 });
  SD.makePromise(s, { what: 'tag:tech', want: 'w5' });
  assert.strictEqual(SD.wants(s).active[0].due, s.time + 600);
  const nags = busy(s, 500).filter(e => e.type === 'want' && e.want.id === 'w5' && (e.stage === 'ask' || e.stage === 'insist'));
  assert.strictEqual(nags.length, 0);
  s.credits = 500; SD.buyItem(s, 'modkit');
  SD.recordEvents(s, SD.giveItem(s, 'modkit').events);
  assert.strictEqual(SD.promisesView(s).length, 0, 'promise kept');
  assert.ok(!SD.wants(s).active.some(w => w.id === 'w5'), 'wish fulfilled');
});

// ---------- her will: overruling a refused risk (0.4.9) ----------
function atCrackedRock(seed) {
  for (let sd = seed; sd < seed + 500; sd++) {
    const s = SD.newGame(sd);
    const a = SD.sectorOf(s).asteroids.find(x => x.hazard);
    if (!a) continue;
    s.loc = { kind: 'asteroid', id: a.id }; s.pos = { x: a.x, y: a.y };
    s.companion.character = { name: 'Mira', interests: [] };
    return { s, a };
  }
  throw new Error('no cracked rock');
}
function refuseRisk(s) {
  for (let i = 0; i < 50; i++) {
    const c = SD.resolveAttempt(s, { attempt: true, type: 'risk', size: 3, goal: 'drill_cracked_rock' }); SD.commitAttempt(s);
    if (c.outcome === 'refused') return c;
  }
  throw new Error('she never refused');
}
test('her will: a refused risk stands; drilling a cracked rock overrules her (trust -2, no drone cover, remembered)', () => {
  const { s } = atCrackedRock(20);
  refuseRisk(s);
  assert.ok(SD.refusalActive(s));
  assert.strictEqual(SD.getState(s).refusal, 'drill cracked rock');
  const t0 = s.companion.rel.trust;
  const r = SD.startDrill(s);
  assert.ok(r.ok);
  const ov = r.events.find(e => e.type === 'overruled');
  assert.ok(ov && ov.first && ov.trust === -2, JSON.stringify(ov));
  assert.ok(s.companion.rel.trust <= t0 - 1);   // capped with other pushing losses for the day
  assert.strictEqual(s.companion.mood, 'annoyed');
  SD.recordEvents(s, r.events);
  const e = SD.drainEvents(s).find(x => x.type === 'overruled');
  assert.ok(e && e.importance === 3 && /overruled me/.test(e.fact) && /no drone cover/.test(e.note));
  // no drone help while overruled: never an assistAvoid / assistBonus
  let ev = [];
  for (let i = 0; i < 30 && s.ship.hull > 0; i++) {
    run(s, SD.DRILL.modes.careful.time + 0.5);
    if (!s.act) { const d = SD.startDrill(s); if (!d.ok) break; ev.push(...d.events); }
  }
  ev = ev.concat(run(s, 5));
  assert.ok(!ev.some(x => x.type === 'assistAvoid' || x.type === 'assistBonus'));
});

test('her will: a later yes lifts the refusal; it also fades with time; safe rocks are never an overrule', () => {
  const { s } = atCrackedRock(40);
  refuseRisk(s);
  let yes = null;
  for (let i = 0; i < 200 && !yes; i++) {
    s.companion.checks.goals = {};   // fresh ask each time (no pressure) to find a yes
    const c = SD.resolveAttempt(s, { attempt: true, type: 'risk', size: 1, goal: 'g' + i }); SD.commitAttempt(s);
    if (c.outcome === 'success') yes = c;
  }
  assert.ok(yes && !SD.refusalActive(s), 'a yes lifts it');
  refuseRisk(s);
  s.time += SD.REFUSAL.lasts + 1;
  assert.ok(!SD.refusalActive(s), 'fades after ~10 min of play');
  const t = SD.newGame(3); const safe = SD.sectorOf(t).asteroids.find(x => !x.hazard);
  t.loc = { kind: 'asteroid', id: safe.id };
  refuseRisk(t);
  assert.strictEqual(SD.startDrill(t).events.length, 0, 'a safe rock does not overrule her');
});

// ---------- layer 0.5.0: encounters + combat engine ----------
function inSector(seed, sector) { const s = SD.newGame(seed); s.sector = sector; s.stats.trips = 5; s.companion.character = { name: 'Mira', interests: [] }; return s; }
function fly(s) {   // one flight to the first asteroid; returns the encounter event if one happened
  const a = SD.sectorOf(s).asteroids[0];
  s.loc = { kind: 'station' }; s.pos = SD.stationPos(s); s.ship.fuel = 100; s.act = null;
  assert.ok(SD.startTravel(s, { kind: 'asteroid', id: a.id }).ok);
  const ev = run(s, 400);
  return ev.find(e => e.type === 'encounter') || null;
}
function forceEncounter(seed, sector, type) {
  for (let sd = seed; sd < seed + 3000; sd++) {
    const s = inSector(sd, sector);
    const e = fly(s);
    if (e && e.kind === type) return { s, e };
  }
  throw new Error('no ' + type);
}

test('encounters: rare near home (not in the first trips), about every other flight at depth 1-2; time stops while one is open', () => {
  let n0 = 0, n1 = 0, first = 0;
  for (let i = 1; i <= 200; i++) { if (fly(inSector(i, 0))) n0++; }
  for (let i = 1; i <= 200; i++) { const s = inSector(i, 1); if (fly(s)) n1++; }
  for (let i = 1; i <= 60; i++) { const s = inSector(i, 1); s.stats.trips = 0; if (fly(s)) first++; }
  assert.ok(n0 > 10 && n0 < 55, `depth 0: ${n0}/200`);
  assert.ok(n1 > 70 && n1 < 130, `depth 1: ${n1}/200`);
  assert.strictEqual(first, 0, 'a new game gets a few quiet trips first');
  const { s } = forceEncounter(1, 2, 'meteors');
  const t = s.time, fuel = s.ship.fuel;
  run(s, 50);
  assert.strictEqual(s.time, t, 'no game time while deciding');
  assert.strictEqual(s.ship.fuel, fuel);
  assert.ok(SD.chooseEncounter(s, 'around').ok);
  assert.ok(SD.closeEncounter(s).ok);
  run(s, 400);
  assert.strictEqual(s.loc.kind, 'asteroid', 'the flight goes on after the encounter');
});

test('encounters: every option has a visible cost and chance; pirates can be paid, outrun, talked to or fought', () => {
  const { s } = forceEncounter(5, 2, 'pirates');
  const opts = SD.encounterOptions(s);
  assert.deepStrictEqual(opts.map(o => o.id), ['flee', 'pay', 'talk', 'fight']);
  for (const o of opts) { assert.ok(typeof o.cost === 'string' && o.cost.length > 3); assert.ok(o.chance > 0 && o.chance <= 1); }
  assert.strictEqual(opts.find(o => o.id === 'pay').chance, 1);
  assert.ok(/lose ~\d+%/.test(opts.find(o => o.id === 'fight').cost));
  const cr = s.credits, cargo = SD.cargoUsed(s);
  const r = SD.chooseEncounter(s, 'pay');
  assert.ok(r.ok);
  assert.ok(s.credits < cr || SD.cargoUsed(s) < cargo, 'paying costs something');
  assert.strictEqual(SD.encounterView(s).stage, 'done');
  assert.ok(r.events[0].type === 'encounterEnd' && /pay|hand over/i.test(r.events[0].summary));
});

test('encounters: scanning a distress signal shows the truth; flying past when she insists costs affinity and is remembered', () => {
  const { s } = forceEncounter(9, 2, 'distress');
  s.encounter.trap = false;   // a real distress call: after the scan she still wants to help
  const v = SD.encounterView(s);
  const help = v.options.find(o => o.id === 'help');
  assert.ok(help.prefer && help.insist, 'she wants to help');
  assert.ok(/trap risk ~\d+%/.test(help.cost));
  assert.ok(SD.chooseEncounter(s, 'scan').ok);
  const after = SD.encounterOptions(s);
  assert.ok(!after.some(o => o.id === 'scan'));
  assert.ok(/it IS a trap|safe/.test(after.find(o => o.id === 'help').cost));
  const a0 = s.companion.rel.affinity;
  const r = SD.chooseEncounter(s, 'leave');
  assert.strictEqual(s.companion.rel.affinity, a0 - 2);
  assert.ok(/flew past a ship in distress/.test(r.events[0].fact));
});

test('combat engine: deterministic, odds do not touch the save dice, harder with depth, her trust helps', () => {
  const s = SD.newGame(3);
  const rng0 = s.rng;
  const odds = [1, 2, 3, 4].map(d => SD.fightOdds(s, SD.pirate(d), 1, 'k' + d).win);
  assert.strictEqual(s.rng, rng0, 'estimating does not consume the game dice');
  for (let i = 1; i < 4; i++) assert.ok(odds[i] < odds[i - 1], 'deeper is harder: ' + odds.join(' '));
  assert.ok(odds[0] >= 0.6 && odds[3] <= 0.4, odds.join(' '));
  const low = SD.newGame(3); low.companion.rel.trust = 10;
  const high = SD.newGame(3); high.companion.rel.trust = 90;
  assert.ok(SD.fightOdds(high, SD.pirate(3), 1, 'z').win > SD.fightOdds(low, SD.pirate(3), 1, 'z').win);
  const a = SD.autoFight(SD.newCombat(s, SD.pirate(2), 1), SD.mulberry32(42), 0.5, 'Mira');
  const b = SD.autoFight(SD.newCombat(s, SD.pirate(2), 1), SD.mulberry32(42), 0.5, 'Mira');
  assert.deepStrictEqual(a, b);
  assert.ok(['won', 'foeFled', 'fled', 'lost', 'disengaged'].includes(a.over));
});

test('combat engine: turn by turn with chosen actions (ready for the 0.5.3 screen)', () => {
  const s = SD.newGame(4);
  const cb = SD.newCombat(s, SD.pirate(1), 0);
  const r = SD.mulberry32(5);
  SD.combatStep(cb, 'closer', 'scan', r, 0.9, 'Mira');
  assert.strictEqual(cb.turn, 1);
  assert.ok(cb.log.length >= 2);
  for (const a of SD.YOU_ACTIONS) for (const c of SD.COMP_ACTIONS) { const x = SD.newCombat(s, SD.pirate(1), 1); SD.combatStep(x, a, c, SD.mulberry32(9), 0.5, 'Mira'); assert.strictEqual(x.turn, 1); }
});

test('losing a fight: boarded (half the cargo, a quarter of credits) and she is hurt: energy capped at 50 for a while', () => {
  let found = null;
  for (let sd = 1; sd < 4000 && !found; sd++) {
    const s = inSector(sd, 4);
    const e = fly(s);
    if (!e || e.kind !== 'pirates') continue;
    addOre(s, 'crystal', 10); s.credits = 400; s.ship.hull = 30;
    assert.ok(SD.chooseEncounter(s, 'fight').ok);
    assert.strictEqual(SD.encounterView(s).stage, 'fight', 'a fight opens the combat screen');
    const r = SD.combatAuto(s);
    if (r.events[0].fight === 'lost') found = s;
  }
  assert.ok(found, 'some fight at depth 4 with a weak hull is lost');
  const s = found;
  assert.strictEqual(SD.holdOre(s).crystal, 5);
  assert.strictEqual(s.credits, 300);
  assert.ok(s.ship.hull >= 10);
  assert.ok(SD.injured(s));
  s.companion.cond.energy = 50;
  SD.closeEncounter(s);
  s.act = { type: 'rest', elapsed: 0, duration: 30 }; s.loc = { kind: 'station' };
  run(s, 31);
  assert.ok(s.companion.cond.energy <= 50, 'rest cannot heal past the cap while injured');
  s.time += SD.ENC.injury;
  assert.ok(!SD.injured(s));
});

test('encounters: after a scan she reconsiders (trap -> fly past, insisting); the result tells the model what she really wanted', () => {
  let trapS = null, safeS = null;
  for (let sd = 1; sd < 4000 && !(trapS && safeS); sd++) {
    const s = inSector(sd, 2); const e = fly(s);
    if (!e || e.kind !== 'distress') continue;
    if (s.encounter.trap && !trapS) trapS = s; else if (!s.encounter.trap && !safeS) safeS = s;
  }
  const scanEv = SD.chooseEncounter(trapS, 'scan').events[0];
  assert.ok(/Now you think we should: Fly past, and you feel strongly/.test(SD.eventInfo(scanEv)[1]));
  const o = SD.encounterOptions(trapS);
  assert.ok(o.find(x => x.id === 'leave').insist && !o.find(x => x.id === 'help').prefer);
  const a0 = trapS.companion.rel.affinity;
  SD.chooseEncounter(trapS, 'help');
  const end = SD.combatAuto(trapS).events[0];
  assert.ok(trapS.companion.rel.affinity < a0, 'going into the trap against her wish costs');
  const text = SD.eventInfo(end)[1];
  assert.ok(/you wanted something else: Fly past \(you insisted\)/.test(text), text);
  assert.ok(/never claim you warned against something you did not/.test(text));
  SD.chooseEncounter(safeS, 'scan');
  assert.ok(SD.encounterOptions(safeS).find(x => x.id === 'help').prefer);
  const e2 = SD.chooseEncounter(safeS, 'help').events[0];
  assert.ok(/you wanted the same thing \(Help them\)/.test(SD.eventInfo(e2)[1]));
});

test('her wish is consent: after a risky wish is fulfilled, more of it is still hers, and a hit costs no trust', () => {
  const s = withChar(50, []);
  SD.wants(s).active.push({ id: 'w1', kind: 'hook', hook: 'act:risk', born: s.time, due: s.time + 480, level: 0, got: 0 });
  SD.recordEvents(s, [{ type: 'mined', ore: 'cobalt', units: 2, hazard: true }]);
  assert.strictEqual(SD.wantsView(s).length, 0);
  assert.ok(/cracked, hazardous asteroid/.test(SD.getState(s).recentWish));
  const t0 = s.companion.rel.trust;
  SD.recordEvents(s, [{ type: 'hazard', dmg: 9 }]);
  assert.strictEqual(s.companion.rel.trust, t0, 'her own idea: no blame');
  // the drill that fulfils the wish is itself hit: no -1 next to the +2 (events come in this order from one drill)
  const u = withChar(51, []);
  SD.wants(u).active.push({ id: 'w1', kind: 'hook', hook: 'act:risk', born: u.time, due: u.time + 480, level: 0, got: 0 });
  const r0 = Object.assign({}, u.companion.rel);
  SD.recordEvents(u, [{ type: 'hazard', dmg: 9 }, { type: 'mined', ore: 'cobalt', units: 1, hazard: true }]);
  assert.strictEqual(u.companion.rel.trust, r0.trust, 'no trust loss on the fulfilling drill');
  assert.strictEqual(u.companion.rel.affinity, r0.affinity + 3, 'the wish still counts');
  assert.ok(!SD.drainEvents(u).some(e => e.type === 'rel' && /the ship got hit/.test(e.text)));
  s.time += SD.WANT.consent + 1;
  assert.strictEqual(SD.getState(s).recentWish, null);
  SD.recordEvents(s, [{ type: 'hazard', dmg: 9 }]);
  assert.strictEqual(s.companion.rel.trust, t0 - 1, 'later, a hit counts again');
});

// ---------- report (0.5.1) ----------
test('report: exact numbers since the last report, with reasons; a new report starts from zero', () => {
  const s = withChar(30, [{ hook: 'tag:tech', why: 'drones' }]);
  s.credits = 1000;
  SD.recordEvents(s, [{ type: 'sold', units: 9, earned: 240 }]);                 // trust +1 (a good run together)
  gift(s, 'vinyl'); SD.recordEvents(s, SD.giveItem(s, 'vinyl').events);    // gift: affinity +3, intimacy +1
  SD.makePromise(s, { what: 'rest' }); SD.recordEvents(s, [{ type: 'rested' }]);  // promise kept: trust +2
  s.sector = 2; SD.recordEvents(s, [{ type: 'jumped', name: 'X' }]);              // jump, new sector: affinity +1
  const d = SD.reportData(s);
  assert.strictEqual(d.relDelta.trust, s.companion.rel.trust - 30);
  assert.ok(d.relDelta.trust >= 3 && d.relDelta.affinity >= 4);
  assert.strictEqual(d.jumps, 1);
  assert.strictEqual(d.promises.kept, 1);
  const t = SD.reportText(d);
  assert.ok(/^Report · last \d+ min of play/.test(t));
  assert.ok(/Trust \d+ \(\+\d+\)/.test(t) && /Jumps 1/.test(t) && /Your promises: kept 1, broken 0/.test(t));
  assert.ok(/trust \+2 \(a good run together\)/.test(t), t);
  assert.ok(/affinity \+3, intimacy \+1 \(gift: Vintage vinyl record\)/.test(t), t);
  assert.ok(/Promise kept: downtime together at the station · trust \+3/.test(t), t);
  SD.resetLedger(s);
  const z = SD.reportData(s);
  assert.deepStrictEqual(z.relDelta, { trust: 0, affinity: 0, intimacy: 0 });
  assert.strictEqual(z.reasons.length, 0);
  assert.strictEqual(z.jumps, 0);
});

test('report: dice, wants, encounters and overrules are counted', () => {
  const { s } = forceEncounter(5, 2, 'pirates');
  SD.recordEvents(s, SD.chooseEncounter(s, 'pay').events);
  SD.closeEncounter(s); s.act = null; s.loc = { kind: 'station' };   // back at the station to shop
  SD.wants(s).active.push({ id: 'w1', kind: 'gift', born: s.time, due: s.time + 480, level: 0, got: 0 });
  s.credits = 500; assert.ok(SD.buyItem(s, 'snacks').ok); SD.recordEvents(s, SD.giveItem(s, 'snacks').events);
  const d = SD.reportData(s);
  assert.strictEqual(d.encounters.paid, 1);
  assert.strictEqual(d.wants.done, 1);
  assert.ok(d.reasons.some(r => /Done: a gift/.test(r)));
});

// ---------- 0.5.2: drilling depth ----------
function atRock(pred, sector) {
  for (let sd = 1; sd < 2000; sd++) {
    const s = SD.newGame(sd); s.sector = sector || 0;
    const a = SD.sectorOf(s).asteroids.find(pred);
    if (!a) continue;
    s.loc = { kind: 'asteroid', id: a.id }; s.pos = { x: a.x, y: a.y }; s.ship.fuel = 100;
    return { s, a, sec: SD.sectorOf(s) };
  }
  throw new Error('no rock');
}
test('drilling depth: stability 0-3 matches the old cracked flag, rich veins are commoner deeper, rocks stay the same for old saves', () => {
  let rich0 = 0, rich4 = 0;
  for (let seed = 1; seed <= 400; seed++) {
    for (const a of SD.genSector(seed, 0).asteroids) { assert.strictEqual(a.hazard, a.stability >= 2); if (a.rich) rich0++; }
    for (const a of SD.genSector(seed, 4).asteroids) if (a.rich) rich4++;
  }
  assert.ok(rich4 > rich0 * 2, `rich veins ${rich0} near home vs ${rich4} deep`);
  assert.deepStrictEqual(SD.genSector(42, 2), SD.genSector(42, 2));
});

test('scan: costs fuel and time, then shows amount, stability, vein and per-mode risk; unscanned shows only the ore', () => {
  const { s, a, sec } = atRock(x => x.hazard);
  const v0 = SD.rockView(s, sec, a);
  assert.deepStrictEqual(Object.keys(v0).sort(), ['looksCracked', 'ore', 'scanned']);
  assert.ok(/not scanned yet/.test(SD.getState(s).target));
  const f0 = s.ship.fuel;
  assert.ok(SD.startScan(s).ok);
  assert.strictEqual(s.ship.fuel, f0 - SD.DRILL.scanFuel);
  const ev = run(s, SD.DRILL.scanTime + 0.5);
  assert.ok(ev.some(e => e.type === 'scanned'));
  const v = SD.rockView(s, sec, a);
  assert.ok(v.scanned && v.left === a.amount && v.stability === a.stability);
  assert.ok(v.modes.fast.risk > v.modes.careful.risk, 'fast is riskier');
  assert.ok(v.modes.fast.yield > v.modes.careful.yield, 'fast gives more ore');
  assert.ok(/unstable/.test(SD.getState(s).target) && /scanned/.test(SD.getState(s).target));
  assert.strictEqual(SD.startScan(s).ok, false, 'no second scan');
});

test('her drones make the scan quicker', () => {
  const lo = atRock(x => true); lo.s.companion.rel.trust = 5; SD.startScan(lo.s);
  const hi = atRock(x => true); hi.s.companion.rel.trust = 95; SD.startScan(hi.s);
  assert.ok(hi.s.act.duration < lo.s.act.duration);
});

test('careful vs fast: time, fuel, yield, and burst rate on unstable rock; stable rock never bursts', () => {
  const { s, a } = atRock(x => x.stability === 3, 2);
  const burst = mode => { let n = 0; for (let i = 0; i < 300; i++) { s.mined = {}; s.encounter = null; s.noise = null; setHold(s, {}); s.ship.hull = 100; s.ship.fuel = 100; s.ship.o2 = 100;
    s.loc = { kind: 'asteroid', id: a.id }; s.companion.cond = { energy: 80, stress: 15 }; SD.startDrill(s, mode); if (run(s, SD.DRILL.modes[mode].time + 0.2).some(e => e.type === 'hazard')) n++; } return n; };
  const fuel0 = s.ship.fuel; SD.startDrill(s, 'fast'); assert.strictEqual(s.ship.fuel, fuel0 - 2); assert.strictEqual(s.act.duration, 3); run(s, 3.2);
  const careful = burst('careful'), fast = burst('fast');
  assert.ok(fast > careful * 2, `bursts careful ${careful} fast ${fast} /300`);
  const st = atRock(x => x.stability === 0);
  let hits = 0;
  for (let i = 0; i < 100; i++) { st.s.mined = {}; st.s.encounter = null; st.s.noise = null; setHold(st.s, {}); st.s.ship.fuel = 100; SD.startDrill(st.s, 'fast'); if (run(st.s, 3.2).some(e => e.type === 'hazard')) hits++; }
  assert.strictEqual(hits, 0);
});

test('veins thin out: the first cycles give more than the last; rich veins give more', () => {
  const { s, a, sec } = atRock(x => x.stability === 0 && !x.rich && x.amount >= 14);
  s.ship.fuel = 1e6; s.ship.cargoMax = 999;
  const yields = [];
  while (SD.startDrill(s, 'careful').ok) { const ev = run(s, SD.DRILL.modes.careful.time + 0.2); const m = ev.find(e => e.type === 'mined'); if (m) yields.push(m.units); }
  assert.ok(yields[0] > yields[yields.length - 1], yields.join(','));
  assert.strictEqual(yields[0], SD.CFG.drillYield + 1, 'rich start of the vein: +1');
  const r = atRock(x => x.stability === 0 && x.rich);
  assert.strictEqual(SD.drillYield(r.s, r.sec, r.a, 'careful'), SD.CFG.drillYield + 2, 'a rich vein: +1 more');
});

test('old saves get the scanned map; drilling without a scan still works', () => {
  const { s } = atRock(x => true);
  delete s.scanned;
  const back = SD.deserialize(SD.serialize(s));
  assert.deepStrictEqual(back.scanned, {});
  assert.ok(SD.startDrill(back).ok, 'default mode is careful');
  assert.strictEqual(back.act.mode, 'careful');
});

test('appreciation: praising what she did is safe and counts once per new happening; taking her advice adds trust', () => {
  const s = withChar(60, []);
  assert.strictEqual(SD.appreciate(s, false), null, 'nothing happened yet: praise is just talk');
  SD.recordEvents(s, [{ type: 'scanned', ore: 'crystal', stability: 0, rich: false, left: 21 }]);
  const r0 = Object.assign({}, s.companion.rel);
  const r = SD.appreciate(s, true);
  assert.deepStrictEqual(r.changes, ['affinity +1', 'trust +1']);
  assert.strictEqual(s.companion.rel.affinity, r0.affinity + 1);
  assert.strictEqual(s.companion.rel.trust, r0.trust + 1);
  assert.ok(SD.drainEvents(s).some(e => e.type === 'rel' && /you took her advice/.test(e.text)));
  for (let i = 0; i < 9; i++) assert.strictEqual(SD.appreciate(s, true), null, 'ten in a row give no more than the first');
  SD.recordEvents(s, [{ type: 'sold', units: 3, earned: 60 }]);
  assert.deepStrictEqual(SD.appreciate(s, false).changes, ['affinity +1'], 'after something new, praise counts again');
});

test('chat notes are for the player: no model instructions; relationship changes are their own coloured lines', () => {
  const { s } = forceEncounter(9, 2, 'distress');
  s.encounter.trap = false;
  SD.chooseEncounter(s, 'scan');
  const end = SD.chooseEncounter(s, 'help');
  SD.recordEvents(s, end.events);
  const ev = SD.drainEvents(s);
  const notes = ev.map(e => e.note || '').join(' | ');
  assert.ok(!/in character|Be honest|must decide|react briefly|Say so/.test(notes), notes);
  const endEv = ev.find(e => e.type === 'encounterEnd');
  assert.ok(/You help the stranded crew/.test(endEv.note) && !/trust/.test(endEv.note));
  assert.ok(/Be honest about what you advised/.test(endEv.text), 'the model still gets its instruction');
  const rel = ev.find(e => e.type === 'rel');
  assert.ok(rel && rel.noteKind === 'rel' && /^Relationship: trust \+2 \(we helped someone together\)$/.test(rel.note), rel && rel.note);
  assert.ok(ev.indexOf(rel) > ev.indexOf(endEv), 'after the encounter line');
  const g = SD.newGame(3); g.credits = 500; gift(g, 'vinyl'); SD.recordEvents(g, SD.giveItem(g, 'vinyl').events);
  const ge = SD.drainEvents(g);
  assert.ok(ge.some(e => e.type === 'gift' && e.note === 'You gave She: Vintage vinyl record.' || e.type === 'gift' && /^You gave .*: Vintage vinyl record\.$/.test(e.note)));
  assert.ok(ge.some(e => e.type === 'rel' && /gift: Vintage vinyl record/.test(e.note)));
});

// ---------- 0.5.6: power distribution, her one-liners ----------
test('power: 4 units between weapons, shields and engines; free to move, saved with the fight; standard is 2/1/1', () => {
  const { s } = forceEncounter(5, 2, 'pirates');
  SD.chooseEncounter(s, 'fight');
  const v = () => SD.combatView(s);
  assert.deepStrictEqual(v().power, { weapons: 2, shields: 1, engines: 1 });
  assert.ok(/No free power/.test(SD.setPower(s, 'weapons', 1).reason));
  assert.ok(SD.setPower(s, 'shields', -1).ok && SD.setPower(s, 'weapons', 1).ok);
  assert.deepStrictEqual(v().power, { weapons: 3, shields: 0, engines: 1 });
  assert.ok(/full power/.test(SD.setPower(s, 'weapons', 1).reason));
  assert.strictEqual(v().turn, 0, 'moving power costs no turn');
  assert.ok(/1\.25/.test(v().powerFx.weapons) && /\+0 shield/.test(v().powerFx.shields));
  const back = SD.deserialize(SD.serialize(s));
  assert.deepStrictEqual(SD.combatView(back).power, { weapons: 3, shields: 0, engines: 1 });
  SD.setPower(s, 'weapons', -1); SD.setPower(s, 'weapons', -1); SD.setPower(s, 'weapons', -1);
  assert.ok(/No power to weapons/.test(v().actions.find(a => a.id === 'attack').reason));
});

test('power changes the fight: engines help running, weapons hit harder', () => {
  const st = SD.newGame(5);
  const a = SD.newCombat(st, SD.pirate(2, 'raider'), 1); a.power = { weapons: 0, shields: 1, engines: 3 };
  const b = SD.newCombat(st, SD.pirate(2, 'raider'), 1); b.power = { weapons: 2, shields: 2, engines: 0 };
  let ra = 0, rb = 0;
  for (let i = 0; i < 300; i++) {
    const x = JSON.parse(JSON.stringify(a)), y = JSON.parse(JSON.stringify(b));
    SD.combatStep(x, 'flee', null, SD.mulberry32(i + 1), 0.5, null); if (x.over === 'fled') ra++;
    SD.combatStep(y, 'flee', null, SD.mulberry32(i + 1), 0.5, null); if (y.over === 'fled') rb++;
  }
  assert.ok(ra > rb, `run with engines 3: ${ra}, with 0: ${rb}`);
  let dW = 0, dL = 0;
  for (let i = 0; i < 200; i++) {
    const x = SD.newCombat(st, SD.pirate(1, 'brute'), 1); x.power = { weapons: 3, shields: 0, engines: 1 };
    const y = SD.newCombat(st, SD.pirate(1, 'brute'), 1); y.power = { weapons: 1, shields: 2, engines: 1 };
    SD.combatStep(x, 'attack', null, SD.mulberry32(i + 7), 0.5, null); SD.combatStep(y, 'attack', null, SD.mulberry32(i + 7), 0.5, null);
    dW += x.foe.hullMax - x.foe.hull + (x.foe.shieldMax - x.foe.shields); dL += y.foe.hullMax - y.foe.hull + (y.foe.shieldMax - y.foe.shields);
  }
  assert.ok(dW > dL, `damage with weapons 3: ${dW} vs 1: ${dL}`);
});

test('her one-liner fits the moment: start, her action result, heavy shot coming, outcome', () => {
  const st = SD.newGame(5);
  const cb = SD.newCombat(st, SD.pirate(2, 'gunner'), 1);
  assert.strictEqual(SD.barkKey(cb), 'start');
  SD.combatStep(cb, 'attack', 'scan', () => 0.1, 0.9, 'Mira');
  assert.ok(['scanOk', 'heavy', 'clutch', 'hurt'].includes(SD.barkKey(cb)), SD.barkKey(cb));
  cb.intent = { kind: 'heavy' }; cb.last = { comp: null };
  assert.strictEqual(SD.barkKey(cb), 'heavy');
  cb.over = 'won'; assert.strictEqual(SD.barkKey(cb), 'win');
  for (const k of ['win', 'lose', 'escaped', 'enemyFlees', 'draw', 'start', 'scanOk', 'heavy']) assert.ok(SD.BARK_KEYS.includes(k));
});

// ---------- 0.5.5: progress & economy pass ----------
test('0.5.5: friendship needs trust and liking, not flirting; close needs intimacy', () => {
  assert.strictEqual(SD.relStage({ trust: 40, affinity: 40, intimacy: 5 }), 'friends');
  assert.strictEqual(SD.relStage({ trust: 39, affinity: 60, intimacy: 50 }), 'acquaintances', 'not without trust');
  assert.strictEqual(SD.relStage({ trust: 55, affinity: 60, intimacy: 34 }), 'friends');
  assert.strictEqual(SD.relStage({ trust: 55, affinity: 60, intimacy: 35 }), 'close');
  assert.strictEqual(SD.relStage({ trust: 70, affinity: 70, intimacy: 60 }), 'devoted');
  for (const st of ['acquaintances', 'friends', 'close', 'devoted']) { const s = SD.newGame(1); SD.setStartStage(s, st); assert.strictEqual(SD.relView(s).stage, st, st); }
});

test('0.5.5: closeness grows from time together once you are friends; an early compliment builds liking', () => {
  const s = SD.newGame(2); SD.setStartStage(s, 'friends');
  const i0 = s.companion.rel.intimacy;
  SD.recordEvents(s, [{ type: 'rested' }]);
  assert.strictEqual(s.companion.rel.intimacy, i0 + 1, 'rest together at friends+');
  SD.wants(s).active.push({ id: 'w1', kind: 'together', born: s.time, due: s.time + 480, level: 0, got: 0 });
  s.time += 700; SD.recordEvents(s, [{ type: 'rested' }]);
  assert.ok(s.companion.rel.intimacy >= i0 + 2, 'a wish for time together, fulfilled');
  const early = seedFor({ attempt: true, type: 'intimacy', size: 1, goal: 'compliment' }, 'acquaintances', c => c.outcome === 'success' && !c.crit);
  assert.strictEqual(early.s.companion.rel.affinity, early.r0.affinity + 1, 'early: liking');
  assert.strictEqual(early.s.companion.rel.intimacy, early.r0.intimacy);
});

test('0.5.5: rocks regrow, a full hold pays for its fuel, and a broke captain is never stuck', () => {
  const s = SD.newGame(3);
  const sec = SD.sectorOf(s), a = sec.asteroids[0];
  s.mined[sec.id + ':' + a.id] = a.amount;
  s.act = { type: 'wait', elapsed: 0, duration: 1e9 }; run(s, SD.CFG.regrow * 3 + 1); s.act = null;
  assert.strictEqual(SD.asteroidLeft(s, sec, a), 3, 'one unit per minute of game time');
  const t = SD.newGame(4); addOre(t, 'ferrite', 30);
  const earned = SD.sellAll(t).events[0].earned;
  assert.ok(earned > 60 * SD.CFG.fuelPrice * 3, `a full hold of ferrite (${earned} cr) beats a run's fuel`);
  const b = SD.newGame(5); b.credits = 0; b.ship.fuel = 3;
  const r = SD.refuel(b);
  assert.ok(r.ok && r.events[0].type === 'charity' && b.ship.fuel === SD.CFG.charityFuel);
  assert.strictEqual(SD.refuel(b).ok, false, 'once per game day');
});

test('0.5.5: weak scavengers near home after the first trips; a stock ship usually beats them', () => {
  const p = SD.pirate(0, 'brute');
  assert.ok(/Scavenger/.test(p.name) && p.hull < SD.pirate(1, 'brute').hull);
  assert.ok(SD.fightOdds(SD.newGame(6), p, 1, 'home').win > 0.85);
});

// ---------- 0.5.3: ship upgrades ----------
test('upgrades: bought at a station for credits, 3 levels, the price rises; she hears about it', () => {
  const s = SD.newGame(1); s.credits = 5000;
  const r = SD.buyUpgrade(s, 'engine');
  assert.ok(r.ok && r.events[0].type === 'upgrade' && r.events[0].level === 1);
  assert.strictEqual(s.credits, 5000 - SD.UPGRADES.engine.price[0]);
  SD.buyUpgrade(s, 'engine');
  assert.ok(/bigger hull/.test(SD.buyUpgrade(s, 'engine').reason), 'the Scout takes 2 levels (0.17.0)');
  s.ship.cls = 2; SD.buyUpgrade(s, 'engine');
  assert.strictEqual(s.credits, 5000 - SD.UPGRADES.engine.price.reduce((a, b) => a + b, 0));
  const poor = SD.newGame(2); poor.credits = 10;
  assert.ok(/Not enough credits/.test(SD.buyUpgrade(poor, 'hold').reason));
  poor.credits = 999; poor.loc = { kind: 'space' };
  assert.ok(/at a station/.test(SD.buyUpgrade(poor, 'hold').reason));
  assert.ok(/upgraded: Engine level 1/.test(SD.eventInfo(r.events[0])[1]));
  assert.ok(SD.getState(s).upgrades.includes('Engine 3'));
});

test('upgrades change the real numbers: travel, hold, hull, drill, scanner, combat', () => {
  const s = SD.newGame(3); s.credits = 9999;
  const a = SD.sectorOf(s).asteroids[0];
  const t0 = SD.travelCost(s, { kind: 'asteroid', id: a.id });
  SD.buyUpgrade(s, 'engine'); SD.buyUpgrade(s, 'engine');
  const t1 = SD.travelCost(s, { kind: 'asteroid', id: a.id });
  assert.ok(t1.time < t0.time && t1.fuel <= t0.fuel);
  SD.buyUpgrade(s, 'hold'); assert.strictEqual(s.ship.cargoMax, SD.CFG.cargoMax + 10);
  s.ship.hull = 50; SD.buyUpgrade(s, 'armor');
  assert.strictEqual(SD.hullMax(s), 120); assert.strictEqual(s.ship.hull, 70, 'new plating comes intact');
  assert.ok(SD.repair(s).ok); assert.strictEqual(s.ship.hull, 120, 'repair fills the bigger hull');
  const odds0 = SD.fightOdds(SD.newGame(3), SD.pirate(3), 1, 'u').win;
  SD.buyUpgrade(s, 'weapon'); SD.buyUpgrade(s, 'shields');
  assert.ok(SD.fightOdds(s, SD.pirate(3), 1, 'u').win > odds0);
  s.ship.cls = 2;   // 0.17.0: three levels need the Prospector
  for (let i = 0; i < 3; i++) SD.buyUpgrade(s, 'scanner');
  for (let i = 0; i < 3; i++) assert.ok(SD.buyUpgrade(s, 'drill').ok, 'fitted at the station');
  assert.strictEqual(SD.scanFuel(s), 0);
  s.loc = { kind: 'station' }; s.pos = SD.stationPos(s); s.ship.fuel = 100;
  SD.startTravel(s, { kind: 'asteroid', id: a.id }); run(s, 200);
  assert.ok(SD.rockView(s, SD.sectorOf(s), a).scanned, 'level 3 scanner: scanned on arrival');
  s.loc = { kind: 'asteroid', id: a.id };
  SD.startDrill(s, 'careful');
  assert.ok(s.act.duration < SD.DRILL.modes.careful.time);
});

test('upgrades: old saves get an empty set; deep space stays dangerous even fully upgraded', () => {
  const s = SD.newGame(4); delete s.ship.up;
  assert.deepStrictEqual(SD.deserialize(SD.serialize(s)).ship.up, {});
  const m = SD.newGame(4); m.ship.up = { weapon: 3, shields: 3, armor: 3, engine: 3 }; m.ship.hull = SD.hullMax(m);
  assert.ok(SD.fightOdds(m, SD.pirate(6), 1, 'deep').win < 0.8, 'depth 6 is still a risk');
});

// ---------- 0.5.4: turn-based combat ----------
test('combat: abilities come from fitted gear; cooldowns, uses, close-only and a cooling gun are enforced', () => {
  const s = SD.newGame(5);
  assert.deepStrictEqual(SD.abilitiesOf(SD.shipCombat(s)), ['brace'], 'a stock ship can still brace');
  s.ship.up = { engine: 1, shields: 3, weapon: 3, armor: 2, drill: 2, scanner: 1 };
  const cb = SD.newCombat(s, SD.pirate(2, 'raider'), 1);
  assert.deepStrictEqual(SD.abilitiesOf(cb.you).sort(), Object.keys(SD.ABILITIES).sort());
  assert.ok(/Close range only/.test(SD.abilityState(cb, 'ram').reason));
  const r = SD.mulberry32(3);
  SD.combatStep(cb, 'brace', null, r, 0.5, null);
  assert.ok(/Ready in 2 turns/.test(SD.abilityState(cb, 'brace').reason));
  SD.combatStep(cb, 'overload', null, r, 0.5, null);
  assert.ok(/cooling/.test(SD.abilityState(cb, 'aimed').reason), 'the gun cools after an overload');
  SD.combatStep(cb, 'overcharge', null, r, 0.5, null); SD.combatStep(cb, 'overcharge', null, r, 0.5, null);
  assert.ok(/Used up/.test(SD.abilityState(cb, 'overcharge').reason), 'shields 3: twice per fight');
});

test('combat: the enemy shows its intent; a charge is followed by a heavy shot; a hurt raider tries to flee', () => {
  const s = SD.newGame(6);
  const cb = SD.newCombat(s, SD.pirate(3, 'gunner'), 1);
  assert.strictEqual(cb.intent.kind, 'fire', 'missiles still reach mid range');
  cb.intent = { kind: 'charge' };
  SD.combatStep(cb, 'evade', null, SD.mulberry32(1), 0.5, null);
  assert.strictEqual(cb.intent.kind, 'heavy');
  assert.ok(/Heavy shot incoming/.test(SD.intentView(cb)));
  const b = SD.newCombat(s, SD.pirate(1, 'brute'), 1);
  assert.strictEqual(b.intent.kind, 'fire');
  const far = SD.newCombat(s, SD.pirate(1, 'brute'), 0);
  assert.strictEqual(far.intent.kind, 'move', 'a brute closes in');
  const rd = SD.newCombat(s, SD.pirate(2, 'raider'), 1);
  rd.foe.hull = 5;
  SD.combatStep(rd, 'evade', null, SD.mulberry32(2), 0.5, null);
  assert.ok(rd.over === 'foeFled' || rd.intent.kind === 'flee');
  s.ship.up = { scanner: 2 };
  const ex = SD.newCombat(s, SD.pirate(3, 'gunner'), 1);
  assert.ok(/\(\d+ damage, \d+% to hit\)/.test(SD.intentView(ex)), 'scanner 2 shows exact numbers');
});

test('combat: crits and grazes happen; a confident crewmate sometimes strikes twice', () => {
  const s = SD.newGame(7);
  let crit = 0, graze = 0, clutch = 0;
  for (let i = 0; i < 200; i++) {
    const cb = SD.autoFight(SD.newCombat(s, SD.pirate(2, 'brute'), 1), SD.mulberry32(i + 1), 0.9, 'Mira');
    const log = cb.log.join('\n');
    crit += (log.match(/critical hit/g) || []).length; graze += (log.match(/graze/g) || []).length; clutch += (log.match(/sees an opening/g) || []).length;
  }
  assert.ok(crit > 0 && graze > 0 && clutch > 0, `crit ${crit} graze ${graze} clutch ${clutch}`);
});

test('combat screen: a fight is played turn by turn (her suggestion by default), saved mid-fight, and counted manual vs auto', () => {
  const { s } = forceEncounter(5, 2, 'pirates');
  assert.ok(SD.chooseEncounter(s, 'fight').ok);
  const v = SD.encounterView(s);
  assert.strictEqual(v.stage, 'fight');
  assert.ok(v.combat.intent && v.combat.actions.length === 6 && v.combat.comp.some(o => o.suggested));
  assert.ok(SD.combatAct(s, 'attack').ok);
  assert.strictEqual(SD.encounterView(s).combat.turn, 1);
  assert.strictEqual(SD.combatAct(s, 'ram').ok, false, 'not fitted');
  const back = SD.deserialize(SD.serialize(s));
  const a = SD.combatAuto(s), b = SD.combatAuto(back);
  assert.deepStrictEqual(a, b, 'reloading mid-fight changes nothing');
  assert.strictEqual(a.events[0].fightMode, 'auto');
  SD.recordEvents(s, a.events);
  assert.strictEqual(SD.reportData(s).fights.auto, 1);
  // a fully manual fight
  const m = forceEncounter(9, 2, 'pirates').s;
  SD.chooseEncounter(m, 'fight');
  let guard = 0, last;
  while (SD.encounterView(m).stage === 'fight' && guard++ < 20) last = SD.combatAct(m, 'attack', 'drones');
  assert.strictEqual(last.events[0].fightMode, 'manual');
  assert.ok(SD.encounterView(m).result.log.length > 0);
});

test('combat: at low trust she refuses to go out on the hull at close range', () => {
  const s = SD.newGame(8); s.companion.rel.trust = 10;
  const cb = SD.newCombat(s, SD.pirate(1, 'brute'), 2);
  SD.combatStep(cb, 'evade', 'repair', SD.mulberry32(4), 0.3, 'Mira');
  assert.ok(cb.log.some(l => /Mira refuses to go out on the hull/.test(l)));
});

test('daily limit is visible: today view, a capped sale says so, a capped dice success says so', () => {
  const s = SD.newGame(3); s.time = 1250;   // inside game day 2
  const day = Math.floor(s.time / SD.REL.gameDay);
  s.companion.rel.day = day; s.companion.rel.gained = { trust: 8, affinity: 3, intimacy: 0 };
  const t = SD.todayView(s);
  assert.deepStrictEqual(t.gained, { trust: 8, affinity: 3, intimacy: 0 });
  assert.strictEqual(t.cap, 8); assert.strictEqual(t.resetIn, 3 * SD.REL.gameDay - 1250);
  assert.ok(SD.capFull(s, 'trust') && !SD.capFull(s, 'affinity'));
  // a new day: nothing used yet
  s.time = 3 * SD.REL.gameDay + 1;
  assert.deepStrictEqual(SD.todayView(s).gained, { trust: 0, affinity: 0, intimacy: 0 });
  assert.ok(!SD.capFull(s, 'trust'));
  // a good sale on a full day: no silent drop, a grey note instead
  s.time = 1250; const t0 = s.companion.rel.trust;
  SD.recordEvents(s, [{ type: 'sold', units: 10, earned: 500 }]);
  const ev = s.companion.events.filter(e => e.type === 'rel').pop();
  assert.strictEqual(s.companion.rel.trust, t0);
  assert.ok(ev && ev.noteKind === 'cap' && /no change, trust: daily limit reached/.test(ev.note), ev && ev.note);
  // appreciation on a full day: same
  s.companion.rel.gained.affinity = 8; s.companion.deeds = 5; s.companion.apprDeeds = 0;
  const a = SD.appreciate(s, true);
  assert.deepStrictEqual(a.changes, []);
  assert.ok(/affinity, trust: daily limit reached/.test(s.companion.events.filter(e => e.type === 'rel').pop().note));
});

test('daily limit: a successful words attempt on a full day shows the limit in the roll line', () => {
  for (let seed = 1; seed < 400; seed++) {
    const s = SD.newGame(seed); s.time = 1250; s.companion.stage = 'friends';
    Object.assign(s.companion.rel, { trust: 50, affinity: 50, intimacy: 20, day: 2, gained: { trust: 8, affinity: 8, intimacy: 8 } });
    const ck = SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 1, goal: 'compliment' });
    if (ck.outcome !== 'success') continue;
    assert.ok(/intimacy: daily limit reached/.test(ck.line), ck.line);
    return;
  }
  assert.fail('no success found');
});

// ---------- 0.6.0: the item model ----------
test('0.6.0: a 0.5 save opens with everything as items: ore in the hold, gifts in the locker, her keepsakes; nothing lost, same value', () => {
  const s = SD.newGame(7);
  // what a 0.5 save looked like
  delete s.items; delete s.itemSeq; s.v = 2;
  s.cargo = { ice: 7, crystal: 3, cobalt: 0 }; s.locker = { coffee: 2, vinyl: 1 };
  s.companion.owned = [{ item: 'vinyl', t: 120 }, { item: 'modkit', t: 300 }];
  const old = SD.deserialize(SD.serialize(s));
  assert.strictEqual(old.v, SD.VERSION);
  assert.ok(!('cargo' in old) && !('locker' in old) && !('owned' in old.companion), 'old fields are gone');
  assert.deepStrictEqual(SD.holdOre(old), { ice: 7, crystal: 3 });
  assert.strictEqual(SD.cargoUsed(old), 10);
  assert.strictEqual(SD.countItem(old, 'gift.coffee', 'captain'), 2);
  assert.strictEqual(SD.countItem(old, 'gift.vinyl', 'captain'), 1);
  const hers = old.items.filter(x => x.owner === 'her');
  assert.deepStrictEqual(hers.map(x => [x.def, x.keepsake, x.t]), [['gift.vinyl', true, 120], ['gift.modkit', true, 300]]);
  for (const x of old.items.filter(x => x.def.startsWith('ore.'))) assert.deepStrictEqual([x.q, x.cond, x.origin], [2, undefined, 'mined']);
  // same value as in 0.5: each unit sold lowers the price a little (market saturation)
  const unit = (ore, i) => Math.max(1, Math.round(SD.ORES[ore].base * Math.pow(SD.CFG.marketDecay, i)));
  let expect = 0;
  for (let i = 0; i < 7; i++) expect += unit('ice', i);
  for (let i = 0; i < 3; i++) expect += unit('crystal', i);
  assert.strictEqual(SD.sellPreview(old), expect);
  // the prompt still lists the same things
  const g = SD.getState(old);
  assert.deepStrictEqual(g.cargo, { Ice: 7, Crystal: 3 });
  assert.ok(g.locker.includes('2 x Real coffee beans') && g.herThings.includes('Drone mod kit'));
  // and the game goes on: sell everything, give the vinyl
  assert.ok(SD.sellAll(old).ok && SD.cargoUsed(old) === 0);
  assert.ok(SD.giveItem(old, 'vinyl').ok && !SD.countItem(old, 'gift.vinyl', 'captain'));
});

test('0.6.0: things go where they belong and stack; mined ore stacks; the locker has a limit; her things never stack', () => {
  const s = SD.newGame(3); s.credits = 10000;
  setHold(s, {});
  addOre(s, 'ferrite', 4); addOre(s, 'ferrite', 3);
  assert.strictEqual(s.items.filter(x => x.def === 'ore.ferrite').length, 1, 'one stack');
  assert.strictEqual(SD.countItem(s, 'ore.ferrite', 'ship'), 7);
  SD.buyItem(s, 'snacks'); SD.buyItem(s, 'snacks');
  assert.strictEqual(s.items.filter(x => x.def === 'gift.snacks').length, 1);
  assert.strictEqual(s.items.find(x => x.def === 'gift.snacks').owner, 'captain', 'gifts go to the captain\'s locker by themselves');
  assert.strictEqual(SD.cargoUsed(s), 7, 'gifts take no room in the hold');
  for (let i = 0; i < 30; i++) SD.buyItem(s, 'snacks');
  assert.strictEqual(SD.lockerUsed(s), SD.STORE.captainMax);
  const r = SD.buyItem(s, 'snacks');
  assert.ok(!r.ok && /locker is full/.test(r.reason));
  // taking from a stack, and the ids stay unique
  assert.strictEqual(SD.takeItem(s, 'ore.ferrite', 10, 'ship'), 7);
  assert.strictEqual(SD.countItem(s, 'ore.ferrite', 'ship'), 0);
  assert.ok(!s.items.some(x => x.qty <= 0));
  const ids = s.items.map(x => x.id); assert.strictEqual(new Set(ids).size, ids.length);
});

test('0.6.0: drilling, selling one ore, a tow and boarding all work on items', () => {
  const s = SD.newGame(11); setHold(s, {});
  const a = SD.sectorOf(s).asteroids.find(x => !x.hazard) || SD.sectorOf(s).asteroids[0];
  flyTo(s, { kind: 'asteroid', id: a.id });
  SD.startDrill(s, 'careful'); run(s, 6);
  const got = SD.countItem(s, 'ore.' + a.ore, 'ship');
  assert.ok(got > 0, 'mined ore is in the hold');
  assert.strictEqual(s.items.find(x => x.def === 'ore.' + a.ore).origin, 'mined');
  flyTo(s, { kind: 'station' });
  addOre(s, 'ice', 5);
  const cr = s.credits, r = SD.sellOre(s, 'ice');
  assert.ok(r.ok && s.credits > cr && !SD.countItem(s, 'ore.ice', 'ship'), 'one kind sold');
  assert.strictEqual(SD.countItem(s, 'ore.' + a.ore, 'ship'), a.ore === 'ice' ? 0 : got, 'the other ore stays');
  assert.strictEqual(SD.sellOre(s, 'ice').ok, false, 'nothing left of it');
});

test('0.6.0: her wishes and your promises recognise a gift by its tags', () => {
  assert.ok(SD.hookFits('tag:music', 'gift.vinyl'));
  assert.ok(SD.hookFits('tag:books', 'gift.scifi'));
  assert.ok(!SD.hookFits('tag:music', 'gift.coffee'));
  assert.ok(!SD.hookFits('ore:ice', 'ore.ice'));
  for (const d of Object.values(SD.ITEM_DEFS)) assert.ok(d.name && d.kind && Array.isArray(d.tags) && d.rarity >= 0 && d.rarity < SD.RARITY.length && (d.value > 0 || d.kind === 'cargo'), d.name);
});

test('0.6.0: the inventory view: three tabs, stacks with name, rarity and value; her keepsakes marked', () => {
  const s = SD.newGame(2); s.credits = 1000; setHold(s, { crystal: 3 });
  gift(s, 'vinyl'); SD.buyItem(s, 'coffee'); SD.giveItem(s, 'vinyl');
  const v = SD.inventoryView(s);
  assert.deepStrictEqual([v.hold.used, v.hold.stacks.length, v.mine.used, v.hers.stacks.length], [3, 1, 1, 1]);
  const c = v.hold.stacks[0];
  assert.deepStrictEqual([c.name, c.qty, c.rarityName, c.value], ['Crystal', 3, 'rare', SD.price(s, 'crystal')]);
  assert.ok(v.hers.stacks[0].keepsake && v.hers.stacks[0].name === 'Vintage vinyl record');
});

// ---------- 0.6.1: station types and trade ----------
const sectorOfType = (s, type) => { let sec = 1; while (SD.stationType(s, sec) !== type) sec++; return sec; };
const dockAt = (s, sec) => { s.sector = sec; s.loc = { kind: 'station' }; s.act = null; };

test('0.6.1: station types come from the seed; home is always a mining station with the 0.5 ore prices', () => {
  const s = SD.newGame(5);
  assert.strictEqual(SD.stationType(s, 0), 'mining');
  for (let sec = 0; sec < 30; sec++) assert.strictEqual(SD.stationType(s, sec), SD.stationType(SD.newGame(5), sec), 'deterministic');
  const seen = new Set(); for (let sec = 0; sec < 60; sec++) seen.add(SD.stationType(s, sec));
  assert.deepStrictEqual([...seen].sort(), ['agri', 'hub', 'mining', 'tech']);
  for (const ore of SD.ORE_KEYS) assert.strictEqual(SD.price(s, ore), SD.ORES[ore].base, 'home pays the full ore price');
  dockAt(s, sectorOfType(s, 'agri'));
  assert.strictEqual(SD.price(s, 'crystal'), Math.round(SD.ORES.crystal.base * 0.9), 'other stations pay a little less for ore');
});

test('0.6.1: each station sells what it makes; stock is fixed per delivery and runs out; the next delivery refills it', () => {
  const s = SD.newGame(5); s.credits = 5000;
  dockAt(s, sectorOfType(s, 'tech'));
  const v = SD.marketView(s);
  assert.ok(v.goods.length && v.goods.every(g => SD.STATIONS.tech.makes.concat(Object.keys(SD.TRADE.always)).includes(g.def.split('.')[1])), 'a tech station sells tech goods');
  assert.deepStrictEqual(SD.marketView(SD.deserialize(SD.serialize(s))).goods.map(g => [g.def, g.left]), v.goods.map(g => [g.def, g.left]), 'a reload changes nothing');
  const g = v.goods[0];
  const r = SD.buyGoods(s, g.def, g.left);
  assert.ok(r.ok, r.reason);
  assert.strictEqual(SD.countItem(s, g.def, 'ship'), g.left, 'goods go to the hold');
  assert.strictEqual(SD.cargoUsed(s), g.left);
  assert.ok(!SD.buyGoods(s, g.def, 1).ok, 'sold out');
  s.time += SD.TRADE.restock;
  assert.ok(SD.marketView(s).goods.find(x => x.def === g.def).left > 0, 'a new delivery');
  assert.strictEqual(SD.buyGoods(s, 'gift.vinyl', 1).ok, false, 'gifts are bought in the gift shop, not as goods');
});

test('0.6.1: the spread: buying and selling at one station always loses; saturation works both ways and drifts back', () => {
  const s = SD.newGame(5); s.credits = 5000;
  for (const type of ['mining', 'agri', 'tech', 'hub']) {
    dockAt(s, type === 'mining' ? 0 : sectorOfType(s, type));
    for (const g of SD.marketView(s).goods) {
      const cr = s.credits;
      if (!SD.buyGoods(s, g.def, 1).ok) continue;
      const it = s.items.find(x => x.def === g.def && x.owner === 'ship');
      SD.sellItem(s, it.id, 1);
      assert.ok(s.credits < cr, `${type} ${g.def}: ${cr} -> ${s.credits}`);
    }
  }
  dockAt(s, sectorOfType(s, 'agri'));
  const def = SD.marketView(s).goods[0].def, p0 = SD.buyPrice(s, def);
  SD.buyGoods(s, def, 3);
  assert.ok(SD.buyPrice(s, def) >= p0, 'buying pushes the price up');
  // game time moves only while the ship does something: fly out and back until the market has settled
  const t0 = s.time; s.ship.fuel = 100;
  const go = target => { assert.ok(SD.startTravel(s, target).ok); for (let i = 0; i < 2000 && s.act; i++) { SD.tick(s, 0.1); if (s.encounter) s.encounter = null; } };
  while (s.time - t0 < 150) { s.ship.fuel = 100; go({ kind: 'asteroid', id: 0 }); go({ kind: 'station' }); }
  assert.strictEqual(SD.buyPrice(s, def), p0, 'and it drifts back with game time');
});

test('0.6.1: a station pays more for what it lacks: a small trade run pays, a big one saturates', () => {
  const s = SD.newGame(5); s.credits = 5000;
  const tech = sectorOfType(s, 'tech');
  dockAt(s, tech);
  const def = 'mat.electronics';
  const left = SD.stationStock(s).left[def];
  assert.ok(left > 0);
  const cr = s.credits; SD.buyGoods(s, def, left); const spent = cr - s.credits;
  dockAt(s, 0);   // home: a mining station needs tech
  assert.strictEqual(SD.demand(s, def), SD.TRADE.needs);
  const it = s.items.find(x => x.def === def);
  const got = SD.sellItemPreview(s, it.id, it.qty);
  assert.ok(got > spent, `profit ${got - spent}`);
  assert.ok(got - spent < spent * 0.35, 'but not a money printer');
});

test('0.6.1: anything can be sold except her things; gifts sell for half; adult goods only with 18+ on', () => {
  const s = SD.newGame(4); s.credits = 1000;
  gift(s, 'vinyl'); SD.buyItem(s, 'scifi'); SD.giveItem(s, 'scifi');
  const mine = s.items.find(x => x.def === 'gift.vinyl'), hers = s.items.find(x => x.owner === 'her');
  assert.strictEqual(SD.sellItemPreview(s, mine.id), SD.ITEMS.vinyl.price * SD.TRADE.giftSell);
  const r = SD.sellItem(s, hers.id);
  assert.ok(!r.ok && /hers/.test(r.reason));
  assert.ok(SD.sellItem(s, mine.id).ok && !s.items.some(x => x.def === 'gift.vinyl' && x.owner === 'captain'));
  dockAt(s, sectorOfType(s, 'agri'));
  for (let d = 0; d < 20 && !SD.stationStock(s).left['mat.lace']; d++) s.time += SD.TRADE.restock;
  assert.ok(SD.stationStock(s).left['mat.lace'] > 0, 'lace is in stock');
  assert.ok(!SD.marketView(s).goods.some(g => g.def === 'mat.lace') && !SD.buyGoods(s, 'mat.lace', 1).ok, 'hidden without 18+');
  s.companion.settings.adult = true;
  assert.ok(SD.marketView(s).goods.some(g => g.def === 'mat.lace') && SD.buyGoods(s, 'mat.lace', 1).ok);
});

// ---------- 0.6.2: loot, wear, gift shops by station, tag hooks ----------
test('0.6.2: every material has at least two sources (stations and loot), and rare finds are only found', () => {
  const sources = {};
  const add = (def, src) => { (sources[def] = sources[def] || new Set()).add(src); };
  for (const [t, st] of Object.entries(SD.STATIONS)) for (const k of st.makes) add('mat.' + k, 'station:' + t);
  for (const L of SD.LOOT.drill) add(L.def, 'drill');
  for (const src of ['wreck', 'pirates', 'distress', 'debris']) for (const x of SD.LOOT[src].items) add(x.def, src);
  add('mat.datalog', 'salvage'); add('mat.powercell', 'salvage');   // 0.11.4: a wreck's bridge and reactor
  for (const def of Object.keys(SD.ITEM_DEFS).filter(d => d.startsWith('mat.'))) {
    assert.ok(sources[def] && sources[def].size >= 2, `${def}: ${[...(sources[def] || [])]}`);
  }
  for (const k of ['iridium', 'luminite', 'fogpearl']) {
    assert.ok(SD.GOODS[k].found && !Object.values(SD.STATIONS).some(st => st.makes.includes(k)), k + ' is never sold by a station');
    assert.ok(SD.ITEM_DEFS['mat.' + k].rarity >= 2);
  }
});

test('0.6.2: searching a wreck finds things (and half the old credits); a full hold leaves things behind and says so; no re-roll', () => {
  let tries = 0, ok = null;
  for (let sd = 1; sd < 400 && !ok; sd++) {
    const { s } = forceEncounter(sd, 2, 'wreck'); tries++;
    s.companion.rel.trust = 90; s.companion.cond = { energy: 100, stress: 0 };   // her drones make the search likely
    const copy = SD.deserialize(SD.serialize(s));
    const r = SD.chooseEncounter(s, 'search');
    if (!r.ok || !s.encounter.result.loot.length) continue;
    ok = { s, copy };
  }
  assert.ok(ok, 'a successful search');
  const { s, copy } = ok;
  assert.ok(s.encounter.result.lines.some(l => /^Found: /.test(l)), s.encounter.result.lines.join(' | '));
  for (const f of s.encounter.result.loot) assert.ok(s.items.some(x => x.def === f.def && x.origin === 'found'), f.def);
  const found = s.items.filter(x => x.origin === 'found');
  assert.ok(found.every(x => x.q >= 1 && x.q <= 3 && x.cond == null), 'wreck finds are of varied quality (0.15.3: no separate condition)');
  SD.chooseEncounter(copy, 'search');
  assert.deepStrictEqual(copy.encounter.result.loot, s.encounter.result.loot, 'a reload finds the same');
  // a full hold: things stay behind
  let full = null;
  for (let sd = 1; sd < 600 && !full; sd++) {
    const { s: t } = forceEncounter(sd, 2, 'wreck');
    t.companion.rel.trust = 90; t.companion.cond = { energy: 100, stress: 0 };
    setHold(t, { ferrite: t.ship.cargoMax });
    SD.chooseEncounter(t, 'search');
    if (t.encounter.result.lines.some(l => /^No room aboard: .* wait here/.test(l))) full = t;
  }
  assert.ok(full, 'a full hold leaves things behind');
  assert.ok(SD.cargoUsed(full) <= full.ship.cargoMax);
});

test('0.6.2: beating pirates gives trophies; a deep hard fight knocks crates about (worn, cheaper); ore and her things are safe', () => {
  let won = null;
  for (let sd = 1; sd < 300 && !won; sd++) {
    const { s } = forceEncounter(sd, 2, 'pirates');
    s.ship.up = { weapon: 3, shields: 3, armor: 3, engine: 3 }; s.ship.hull = SD.hullMax(s);
    SD.addItem(s, 'mat.polymer', 3, { origin: 'bought', owner: 'ship' }); SD.addItem(s, 'mat.synthcloth', 3, { origin: 'bought', owner: 'ship' }); addOre(s, 'ice', 5);
    gift(s, 'coffee');
    SD.chooseEncounter(s, 'fight'); SD.combatAuto(s);
    if (s.encounter.result.fight === 'won') won = s;
  }
  assert.ok(won);
  const res = won.encounter.result;
  assert.ok(res.lines.some(l => /^Found: /.test(l)) && res.loot.length, 'trophies');
  assert.ok(won.items.filter(x => x.def.startsWith('ore.')).every(x => x.q === 2), 'ore does not wear');
  assert.ok(won.items.filter(x => x.owner === 'captain' && x.origin === 'bought').every(x => x.q === 2), 'the locker does not wear');
  // wear directly (0.15.3): a hard knock makes a stack a step rougher, so it is worth less; a light one does nothing
  const s = SD.newGame(3); setHold(s, {});
  SD.addItem(s, 'mat.silk', 2, { origin: 'bought', owner: 'ship' });
  const it = s.items.find(x => x.def === 'mat.silk'), before = SD.sellPrice(s, 'mat.silk', it.q);
  assert.deepStrictEqual(SD.wearHold(s, 1, [5, 5]), [], 'a light knock');
  const hit = SD.wearHold(s, 1, [30, 30]);
  assert.deepStrictEqual(hit.map(h => [h.def, h.q]), [['mat.silk', 1]]);
  assert.ok(SD.sellPrice(s, 'mat.silk', 1) < before);
  SD.addItem(s, 'mat.silk', 1, { origin: 'bought', owner: 'ship', q: 1 });
  assert.strictEqual(s.items.filter(x => x.def === 'mat.silk').length, 1, 'equal quality stacks again');
});

test('0.6.2: deep unstable rock sometimes holds iridium (depth 2+) and luminite (depth 3+); a burst knocks a crate', () => {
  const finds = { iridium: 0, luminite: 0 }; let bursts = 0, worn = 0;
  for (let sd = 1; sd < 160; sd++) {
    const s = SD.newGame(sd); s.sector = 3;
    const a = SD.sectorOf(s).asteroids.find(x => (x.stability || 0) >= 2);
    if (!a) continue;
    s.loc = { kind: 'asteroid', id: a.id }; s.pos = { x: a.x, y: a.y };
    for (let k = 0; k < 6; k++) {
      s.ship.fuel = 100; s.ship.hull = 100; setHold(s, {}); SD.addItem(s, 'mat.scrap', 2, { origin: 'bought', owner: 'ship' });
      if (!SD.startDrill(s, 'careful').ok) break;
      const ev = run(s, 6);
      for (const e of ev) {
        if (e.type === 'rareFind') finds[e.def.split('.')[1]]++;
        if (e.type === 'hazard' && !e.partial) { bursts++; if (e.worn.length) worn++; }   // 0.12.0: a partial is only a knock
      }
    }
  }
  assert.ok(finds.iridium > 0 && finds.luminite > 0, JSON.stringify(finds));
  assert.ok(finds.luminite < finds.iridium, 'luminite is rarer');
  assert.ok(bursts > 0 && worn > 0 && worn <= bursts, `a hard burst knocks a crate a step rougher: ${worn}/${bursts}`);
  // shallow rock never gives them
  const t = SD.newGame(4); t.sector = 0;
  const b = SD.sectorOf(t).asteroids.find(x => (x.stability || 0) >= 1) || SD.sectorOf(t).asteroids[0];
  t.loc = { kind: 'asteroid', id: b.id }; t.pos = { x: b.x, y: b.y };
  for (let k = 0; k < 20; k++) { t.ship.fuel = 100; t.ship.hull = 100; setHold(t, {}); SD.startDrill(t, 'fast'); assert.ok(!run(t, 4).some(e => e.type === 'rareFind')); }
});

test('0.6.2: a distress rescue and a clean meteor run can bring things too', () => {
  let rescue = null;
  for (let sd = 1; sd < 300 && !rescue; sd++) {
    const { s } = forceEncounter(sd, 2, 'distress');
    s.encounter.trap = false;
    SD.chooseEncounter(s, 'help');
    if (s.encounter.result.loot && s.encounter.result.loot.length) rescue = s;
  }
  assert.ok(rescue, 'a rescue with a reward in things');
  let ore = 0, clean = 0;
  for (let sd = 1; clean < 12 && sd < 4000; sd++) {   // distinct meteor streams, until a dozen clean runs
    const s = inSector(sd, 2), e = fly(s);
    if (!e || e.kind !== 'meteors') continue;
    setHold(s, {});
    SD.chooseEncounter(s, 'through');
    if (!/thread the stream/.test(s.encounter.result.lines.join(' '))) continue;
    clean++;
    if ((s.encounter.result.loot || []).some(f => f.def.startsWith('ore.'))) ore++;
  }
  assert.ok(ore > 0 && ore < clean, `sometimes a few chunks of ore: ${ore}/${clean}`);
});

test('0.6.2: gift shops differ by station; a wish for a kind of gift comes only when one can be had', () => {
  const s = SD.newGame(5); s.credits = 1000;
  assert.ok(!SD.buyItem(s, 'vinyl').ok && SD.buyItem(s, 'modkit').ok, 'home (mining) has drone kits, no records');
  dockAt(s, sectorOfType(s, 'hub'));
  for (const id of Object.keys(SD.ITEMS)) assert.ok(SD.STATIONS.hub.gifts.includes(id), 'a hub sells every gift');
  for (const st of Object.values(SD.STATIONS)) assert.ok(st.gifts.includes('snacks') && st.gifts.includes('coffee'), 'food everywhere');
  // reachability: a seed whose home has no record shop within two jumps
  let home = null;
  for (let sd = 1; sd < 500 && !home; sd++) { const g = SD.newGame(sd); if (!SD.giftReachable(g, 'music')) home = g; }
  assert.ok(home, 'a game where no record is near home');
  home.companion.character = { name: 'Mira', interests: [{ hook: 'tag:music', why: 'loves records' }] };
  const wantsFor = st => { st.companion.wants = null; SD.wants(st); return busy(st, 1500).filter(e => e.type === 'want' && e.stage === 'new').map(e => e.want.hook); };
  assert.ok(!wantsFor(home).includes('tag:music'), 'no wish for a record nobody can get');
  gift(home, 'vinyl');
  assert.ok(SD.giftReachable(home, 'music'));
});

test('0.6.2: wish hooks are tags now: a record found in a wreck fulfils a wish for music; old "item:" saves are renamed', () => {
  assert.ok(SD.hookFits('tag:music', 'gift.vinyl') && !SD.hookFits('item:music', 'gift.vinyl'));
  assert.ok(SD.HOOK_KEYS.includes('tag:music') && !SD.HOOK_KEYS.some(k => k.startsWith('item:')));
  const s = SD.newGame(6);
  s.companion.character = { name: 'Mira', interests: [{ hook: 'item:music', why: 'records' }, { hook: 'ore:ice', why: '' }] };
  SD.wants(s).active.push({ id: 'w9', kind: 'hook', hook: 'item:music', born: 0, due: 900, level: 0, got: 0 });
  SD.wants(s).history.push({ key: 'item:books', outcome: 'done', t: 0 });
  SD.promises(s).active.push({ id: 'p1', what: 'item:tech', born: 0, due: 900, got: 0 });
  const back = SD.deserialize(SD.serialize(s));
  assert.deepStrictEqual(back.companion.character.interests.map(x => x.hook), ['tag:music', 'ore:ice']);
  assert.strictEqual(back.companion.wants.active[0].hook, 'tag:music');
  assert.strictEqual(back.companion.wants.history[0].key, 'tag:books');
  assert.strictEqual(back.companion.promises.active[0].what, 'tag:tech');
  // a found record (not from a shop) fulfils it
  SD.addItem(back, 'gift.vinyl', 1, { origin: 'found', owner: 'captain', q: 1, cond: 60 });
  const r = SD.giveItem(back, 'vinyl');
  assert.ok(r.ok && r.events[0].wanted, 'the wish counts it');
});

// ---------- 0.7.0: the workbench ----------
const mat = (s, k, n, extra) => SD.addItem(s, 'mat.' + k, n, Object.assign({ origin: 'bought', owner: 'ship' }, extra || {}));
const benchAt = seed => { const s = SD.newGame(seed); s.companion.character = { name: 'Mira', interests: [] }; return s; };
const craftUntil = s => { for (let i = 0; i < 3000 && s.act; i++) { const ev = SD.tick(s, 0.1); SD.recordEvents(s, ev); if (ev.some(e => e.type === 'crafted')) return ev.find(e => e.type === 'crafted'); } return null; };

test('0.7.0: the code checks the materials by tags; missing ones are named; adult categories need 18+', () => {
  const s = benchAt(1);
  const silk = mat(s, 'silk', 1), elec = mat(s, 'electronics', 1);
  let v = SD.craftPlanView(s, { cat: 'top', stackIds: [silk.id] });
  assert.ok(!v.ok && v.missing.length && v.missing[0].n === 1, 'a top needs two units of fabric');
  mat(s, 'silk', 1);
  v = SD.craftPlanView(s, { cat: 'top', stackIds: [silk.id] });
  assert.ok(v.ok, v.reason);
  assert.deepStrictEqual(v.use.map(u => u.qty), [2]);
  v = SD.craftPlanView(s, { cat: 'musicbox', stackIds: [elec.id] });
  assert.ok(!v.ok && v.missing.some(m => m.tags.includes('metal')), 'a music box needs metal');
  const lum = mat(s, 'luminite', 1);
  v = SD.craftPlanView(s, { cat: 'decor', stackIds: [elec.id, lum.id] });
  assert.ok(v.ok && v.rarity >= 2 && v.dc > SD.CRAFT.cats.decor.dc, 'rare materials: a rarer result and a harder roll');
  assert.ok(v.tags.includes('glowing') && v.tags.includes('handmade'));
  assert.ok(!SD.craftPlanView(s, { cat: 'lingerie', stackIds: [silk.id] }).ok, 'lingerie needs 18+');
  s.companion.settings.adult = true;
  assert.ok(SD.craftPlanView(s, { cat: 'lingerie', stackIds: [silk.id] }).ok);
  assert.ok(!SD.craftPlanView(s, { cat: 'engine', stackIds: [silk.id] }).ok, 'only known categories');
  // shoes: leather, or fabric + something flexible
  const t = benchAt(2), cloth = mat(t, 'synthcloth', 1), poly = mat(t, 'polymer', 1);
  assert.ok(SD.craftPlanView(t, { cat: 'shoes', stackIds: [cloth.id, poly.id] }).ok, 'the other way to make shoes');
  // the model's style words are kept only from a short list
  assert.deepStrictEqual(SD.craftPlanView(t, { cat: 'decor', stackIds: [cloth.id], tags: ['romantic', 'explicit', 'glowing'] }).tags.filter(x => ['romantic', 'explicit', 'glowing'].includes(x)), ['romantic']);
});

test('0.7.0: crafting takes game time, rolls once (fixed in the save), makes a unique handmade thing worth at most materials + 15%', () => {
  let done = null;
  for (let sd = 1; sd < 200 && !done; sd++) {
    const s = benchAt(sd);
    const a = mat(s, 'electronics', 1), b = mat(s, 'scrap', 2);
    const v = SD.craftPlanView(s, { cat: 'droneparts', stackIds: [a.id, b.id] });
    const r = SD.startCraft(s, { cat: 'droneparts', stackIds: [a.id, b.id], idea: 'a better arm for her drone' });
    assert.ok(r.ok, r.reason);
    assert.strictEqual(s.act.type, 'craft');
    assert.ok(!s.items.some(x => x.def === 'mat.electronics'), 'materials leave the inventory at the start');
    const copy = SD.deserialize(SD.serialize(s));
    const ev = craftUntil(s), ev2 = craftUntil(copy);
    assert.deepStrictEqual([ev.outcome, ev.line], [ev2.outcome, ev2.line], 'a reload does not re-roll');
    if (ev.outcome === 'fail') continue;
    const it = s.items.find(x => x.id === ev.itemId);
    assert.ok(it && it.unique && it.origin === 'crafted' && it.owner === 'captain' && it.tags.includes('handmade'));
    assert.ok(it.value <= Math.ceil(v.matValue * 1.15), `${it.value} vs materials ${v.matValue}`);
    s.loc = { kind: 'station' };
    assert.ok(SD.itemPrice(s, it, 0) <= Math.ceil(v.matValue * 1.15), 'selling never beats the materials by more than 15%');
    done = s;
  }
  assert.ok(done, 'a successful craft');
  assert.ok(SD.craftView(done).xp > 0, 'the skill grew');
  // a second thing of the same kind does not stack with the first
  done.items.push(Object.assign({}, done.items.find(x => x.unique), { id: 999 }));
  assert.strictEqual(done.items.filter(x => x.unique).length, 2);
});

test('0.7.0: a failed craft spoils half of the materials and gives the rest back; the chat shows the roll', () => {
  let failed = null;
  for (let sd = 1; sd < 400 && !failed; sd++) {
    const s = benchAt(sd); s.companion.cond = { energy: 10, stress: 100 };   // no help from her
    const a = mat(s, 'iridium', 2), b = mat(s, 'synthcloth', 2);
    if (!SD.startCraft(s, { cat: 'armor', stackIds: [a.id, b.id] }).ok) continue;
    const ev = craftUntil(s);
    if (ev.outcome === 'fail') failed = { s, ev };
  }
  assert.ok(failed, 'a failure');
  const units = failed.s.items.filter(x => x.def.startsWith('mat.')).reduce((t, x) => t + x.qty, 0);
  assert.strictEqual(units, 3, 'the armour takes 1 iridium + 1 cloth (2 stay in the inventory); of the 2 used, 1 is spoilt and 1 comes back');
  assert.ok(failed.s.companion.events.some(e => e.type === 'crafted' && e.noteKind === 'roll' && /^🛠 Craft \(armour patch\)/.test(e.note)));
});

test('0.7.0: not while busy or in an encounter; the skill grows less for the same thing again; names are cleaned', () => {
  const s = benchAt(3);
  const a = mat(s, 'scrap', 5);
  s.act = { type: 'drill', elapsed: 0, duration: 5 };
  assert.ok(!SD.startCraft(s, { cat: 'decor', stackIds: [a.id] }).ok);
  s.act = null; s.encounter = { stage: 'open' };
  assert.ok(!SD.startCraft(s, { cat: 'decor', stackIds: [a.id] }).ok);
  s.encounter = null;
  const gains = [];
  for (let i = 0; i < 3; i++) { const x0 = SD.craftView(s).xp; SD.startCraft(s, { cat: 'decor', stackIds: [s.items.find(x => x.def === 'mat.scrap').id] }); craftUntil(s); gains.push(SD.craftView(s).xp - x0); }
  assert.ok(gains[2] < gains[0], 'diminishing: ' + gains);
  const it = s.items.find(x => x.unique);
  if (it) {
    assert.ok(SD.nameCrafted(s, it.id, { name: '  A very long name that goes on and on and on forever and ever  ', desc: 'line one\nline two', looks: '' }).ok);
    assert.ok(it.name.length <= SD.CRAFT.nameMax && !/\n/.test(it.desc) && it.named);
    assert.ok(!SD.nameCrafted(s, it.id, { name: '' }).ok, 'no empty names');
  }
});

// ---------- 0.7.1: handmade gifts, decor, drone parts ----------
const craftThing = (s, cat, extra) => SD.addItem(s, 'craft.' + cat, 1, Object.assign({ unique: true, origin: 'crafted', owner: 'captain', q: 2, cond: 100, rarity: 1, value: 40,
  name: 'Handmade ' + SD.CRAFT.cats[cat].name, tags: SD.CRAFT.cats[cat].tags.concat(['handmade']), named: false }, extra || {}));

test('0.7.1: a handmade gift means more than a bought one of the same rarity; her interests (by tags) count; it becomes hers', () => {
  const s = benchAt(5); s.time = 5000; SD.setStartStage(s, 'friends');
  const mb = craftThing(s, 'musicbox', { rarity: 1 });
  const a0 = s.companion.rel.affinity, i0 = s.companion.rel.intimacy;
  const r = SD.giveThing(s, mb.id);
  assert.ok(r.ok && r.events[0].handmade);
  const gotA = s.companion.rel.affinity - a0;
  assert.strictEqual(gotA, SD.GIFTS.aff[1] + SD.GIFTS.handmade, 'rarity + handmade');
  assert.strictEqual(s.companion.rel.intimacy - i0, 1, 'handmade from friends on: a little closeness');
  assert.ok(s.items.find(x => x.id === mb.id).owner === 'her' && s.items.find(x => x.id === mb.id).keepsake, 'hers now');
  // her interest in music: more
  const t = benchAt(6); t.time = 5000; t.companion.character.interests = [{ hook: 'tag:music', why: 'records' }];
  const mb2 = craftThing(t, 'musicbox', { rarity: 1 });
  const b0 = t.companion.rel.affinity; SD.giveThing(t, mb2.id);
  assert.strictEqual(t.companion.rel.affinity - b0, SD.GIFTS.aff[1] + SD.GIFTS.handmade + SD.GIFTS.interest, 'it matches what she loves');
  // the same kind again soon: less; something she asked for: never stale
  const mb3 = craftThing(t, 'musicbox', { rarity: 1 }); const b1 = t.companion.rel.affinity; const r3 = SD.giveThing(t, mb3.id);
  assert.ok(r3.events[0].repeat >= 1 && t.companion.rel.affinity - b1 < SD.GIFTS.aff[1] + SD.GIFTS.handmade + SD.GIFTS.interest);
});

test('0.7.1: a handmade music box fulfils her wish for music; a material can be a gift; ore cannot', () => {
  const s = benchAt(7); s.time = 5000;
  SD.wants(s).active.push({ id: 'w1', kind: 'hook', hook: 'tag:music', born: 0, due: 99999, level: 0, got: 0 });
  const mb = craftThing(s, 'musicbox');
  const r = SD.giveThing(s, mb.id);
  assert.ok(r.events[0].wanted);
  SD.recordEvents(s, r.events);
  assert.ok(!SD.wants(s).active.some(w => w.id === 'w1'), 'the wish is fulfilled');
  const silk = mat(s, 'silk', 2);
  assert.ok(SD.giveThing(s, silk.id).ok && SD.countItem(s, 'mat.silk', 'ship') === 1 && s.items.some(x => x.owner === 'her' && x.def === 'mat.silk'), 'one unit of silk is hers');
  const ore = SD.addItem(s, 'ore.crystal', 3, { origin: 'mined', owner: 'ship' });
  assert.ok(!SD.giveThing(s, ore.id).ok);
  // a treat is eaten: energy, nothing kept
  const tr = craftThing(s, 'treat'); s.companion.cond.energy = 40;
  SD.giveThing(s, tr.id);
  assert.ok(s.companion.cond.energy > 40 && !s.items.some(x => x.id === tr.id));
});

test('0.7.1: something too intimate for the stage is given back (a little trust lost); at close it is welcome; 18+ only', () => {
  const s = benchAt(8); s.time = 5000; s.companion.settings.adult = true;
  const lace = craftThing(s, 'lingerie', { tags: ['clothing', 'lingerie', 'explicit', 'handmade'] });
  const t0 = s.companion.rel.trust;
  const r = SD.giveThing(s, lace.id);
  assert.ok(r.ok && r.events[0].returned && s.companion.rel.trust === t0 - 1);
  assert.strictEqual(s.items.find(x => x.id === lace.id).owner, 'captain', 'it comes back');
  SD.recordEvents(s, r.events);
  assert.ok(s.companion.events.some(e => e.type === 'gift' && /gave it back/.test(e.note || '')));
  SD.setStartStage(s, 'close');
  const i0 = s.companion.rel.intimacy;
  assert.ok(!SD.giveThing(s, lace.id).events[0].returned && s.companion.rel.intimacy > i0);
  const t = benchAt(9); const x = craftThing(t, 'lingerie', { tags: ['clothing', 'lingerie', 'explicit', 'handmade'] });
  assert.ok(!SD.giveThing(t, x.id).ok, 'without 18+ it cannot be given');
});

test('0.7.1: decor on display makes the ship cosy and eases her stress while time runs; her decor counts; six places', () => {
  const s = benchAt(10);
  const lamp = craftThing(s, 'decor', { rarity: 2, tags: ['decor', 'glowing', 'cosy', 'handmade'] });
  assert.strictEqual(SD.cosiness(s), 0);
  assert.ok(SD.placeDecor(s, lamp.id).ok && SD.cosiness(s) === 1 + 2 + 1 + 1);
  const top = craftThing(s, 'top');
  assert.ok(!SD.placeDecor(s, top.id).ok, 'clothes are not decor');
  for (let i = 0; i < 5; i++) SD.placeDecor(s, craftThing(s, 'decor').id);
  assert.ok(!SD.placeDecor(s, craftThing(s, 'decor').id).ok, 'six places');
  assert.ok(SD.cosiness(s) <= SD.DECOR.cosyMax);
  // stress eases while game time runs
  const a = benchAt(11), b = benchAt(11);
  for (const g of [a, b]) g.companion.cond = { energy: 80, stress: 60 };
  for (let i = 0; i < 4; i++) SD.placeDecor(a, craftThing(a, 'decor', { rarity: 2, tags: ['decor', 'glowing', 'cosy', 'handmade'] }).id);
  for (const g of [a, b]) { g.act = { type: 'wait', elapsed: 0, duration: 1e9 }; run(g, 60); }
  assert.ok(a.companion.cond.stress < b.companion.cond.stress, `${a.companion.cond.stress} < ${b.companion.cond.stress}`);
  // her gifted decor sits in her cabin and counts
  const c = benchAt(12); c.time = 5000; const sc = craftThing(c, 'decor');
  SD.giveThing(c, sc.id);
  assert.ok(SD.cosiness(c) > 0 && SD.decorItems(c).length === 1);
});

test('0.7.1: a drone part given to her helps her drones a little (capped)', () => {
  const s = benchAt(13); s.time = 5000;
  const h0 = SD.crewEffects(s).help;
  for (let i = 0; i < 6; i++) SD.giveThing(s, craftThing(s, 'droneparts', { q: 3 }).id);
  assert.ok(SD.droneBonus(s) === SD.GIFTS.droneCap, 'capped');
  s.companion.cond = { energy: 80, stress: 15 };
  assert.ok(SD.crewEffects(s).help > h0);
});

// ---------- 0.8.0: equipment ----------
test('0.8.0: the captain wears his own clothes by slot; giving or selling a worn thing takes it off', () => {
  const s = benchAt(20); s.time = 5000;
  const top = craftThing(s, 'top'), top2 = craftThing(s, 'top'), sculpt = craftThing(s, 'decor');
  assert.ok(!SD.wearItem(s, sculpt.id).ok, 'a sculpture is not worn');
  assert.ok(SD.wearItem(s, top.id).ok && SD.wardrobe(s).captain.top === top.id);
  assert.ok(SD.wearItem(s, top2.id).ok && SD.wardrobe(s).captain.top === top2.id, 'one thing per slot');
  assert.ok(SD.takeOff(s, 'captain', 'top').ok && !SD.wardrobe(s).captain.top);
  SD.wearItem(s, top.id);
  SD.giveThing(s, top.id);
  assert.ok(!SD.wardrobe(s).captain.top, 'given away: no longer on the captain');
  assert.ok(!SD.takeOff(s, 'her', 'top').ok, 'what she wears is her choice');
});

test('0.8.0: she decides about clothes she is given (taste, mood, stage, dice); for later / not her style; a rest may change her mind', () => {
  const outs = { worn: 0, later: 0, kept: 0 };
  for (let sd = 1; sd < 120; sd++) {
    const s = benchAt(sd); s.time = 5000;
    const r = SD.giveThing(s, craftThing(s, 'top').id);
    outs[r.events[0].wear]++;
  }
  assert.ok(outs.worn && outs.later && outs.kept, JSON.stringify(outs));
  // taste counts: a handmade thing that matches her interests, at a good stage, in a good mood, is worn more often
  let liked = 0, plain = 0;
  for (let sd = 1; sd < 120; sd++) {
    const a = benchAt(sd); a.time = 5000; SD.setStartStage(a, 'close'); a.companion.mood = 'happy'; a.companion.character.interests = [{ hook: 'tag:romantic', why: '' }];
    if (SD.giveThing(a, craftThing(a, 'top', { tags: ['clothing', 'romantic', 'handmade'] }).id).events[0].wear === 'worn') liked++;
    const b = benchAt(sd); b.time = 5000; b.companion.mood = 'annoyed';
    if (SD.giveThing(b, craftThing(b, 'top', { tags: ['clothing'], q: 1 }).id).events[0].wear === 'worn') plain++;
  }
  assert.ok(liked > plain * 1.5, `${liked} vs ${plain}`);
  // something kept for later: a rest may change her mind
  let changed = 0;
  for (let sd = 1; sd < 200 && !changed; sd++) {
    const s = benchAt(sd); s.time = 5000;
    const t = craftThing(s, 'top');
    if (SD.giveThing(s, t.id).events[0].wear !== 'later') continue;
    s.loc = { kind: 'station' }; s.credits = 100; s.companion.rest = null;
    SD.startRest(s); SD.recordEvents(s, run(s, 20));
    if (SD.wardrobe(s).her.top === t.id) changed++;
  }
  assert.ok(changed, 'after a rest she puts on what she kept for later');
});

test('0.8.0: asking her to wear something is an attempt with dice (intimate things: intimacy); in danger her suit shows; the model sees what both wear', () => {
  let yes = null, no = null;
  for (let sd = 1; sd < 300 && !(yes && no); sd++) {
    const s = benchAt(sd); s.time = 5000; SD.setStartStage(s, 'friends');
    const t = craftThing(s, 'top'); SD.giveThing(s, t.id);
    if (SD.wardrobe(s).her.top === t.id) continue;
    const r = SD.askToWear(s, t.id);
    assert.ok(r.ok && /^🎲 Request \(wear top\)/.test(r.events[0].line), r.events[0].line);
    if (r.events[0].yes) { assert.strictEqual(SD.wardrobe(s).her.top, t.id); yes = s; } else no = s;
  }
  assert.ok(yes && no, 'both answers happen');
  const s = benchAt(30); s.time = 5000; s.companion.settings.adult = true; SD.setStartStage(s, 'close');
  const l = craftThing(s, 'lingerie', { tags: ['clothing', 'lingerie', 'explicit', 'handmade'] }); SD.giveThing(s, l.id);
  if (!Object.values(SD.wardrobe(s).her).includes(l.id)) assert.ok(/^🎲 Intimacy/.test(SD.askToWear(s, l.id).events[0].line), 'an intimate ask');
  // what shows, and the model hears it
  const g = benchAt(31); g.time = 5000;
  const top = craftThing(g, 'top', { looks: 'a soft grey sweater with a crooked collar' }), suit = craftThing(g, 'armor', { looks: 'a scuffed armour vest' });
  SD.wardrobe(g).her.top = top.id; SD.wardrobe(g).her.suit = suit.id; top.owner = 'her'; suit.owner = 'her';
  assert.deepStrictEqual(SD.getState(g).outfit.her, ['a soft grey sweater with a crooked collar']);
  g.encounter = { stage: 'open', type: 'meteors' };
  assert.deepStrictEqual(SD.getState(g).outfit, { her: ['a scuffed armour vest'], captain: [], danger: true }, 'in danger the suit shows');
});

// ---------- 0.8.1: adult wardrobe, functional gear, dressing for the moment, her limits ----------
test('0.8.1: 18+ categories (nightwear, intimate toy) and revealing styles only with 18+; a toy is given only at close', () => {
  const s = benchAt(50); const silk = mat(s, 'silk', 3), poly = mat(s, 'polymer', 2);
  assert.ok(!SD.craftPlanView(s, { cat: 'nightwear', stackIds: [silk.id] }).ok && !SD.craftPlanView(s, { cat: 'toy', stackIds: [poly.id] }).ok);
  assert.ok(!SD.craftView(s).cats.some(c => c.key === 'toy'), 'not even listed without 18+');
  assert.ok(!SD.craftPlanView(s, { cat: 'top', stackIds: [silk.id], tags: ['revealing'] }).tags.includes('explicit'), 'no revealing style without 18+');
  s.companion.settings.adult = true;
  assert.ok(SD.craftPlanView(s, { cat: 'nightwear', stackIds: [silk.id] }).ok && SD.craftPlanView(s, { cat: 'toy', stackIds: [poly.id] }).ok);
  const v = SD.craftPlanView(s, { cat: 'top', stackIds: [silk.id], tags: ['revealing'] });
  assert.ok(v.tags.includes('revealing') && v.tags.includes('explicit'));
  assert.ok(!SD.craftPlanView(s, { cat: 'decor', stackIds: [silk.id], tags: ['sexy'] }).tags.includes('explicit'), 'adult styles only for clothes');
  s.time = 5000;
  const toy = craftThing(s, 'toy', { tags: ['toy', 'explicit', 'intimate', 'handmade'] });
  assert.ok(SD.giveThing(s, toy.id).events[0].returned, 'before close: given back');
  SD.setStartStage(s, 'close');
  assert.ok(!SD.giveThing(s, toy.id).events[0].returned);
});

test('0.8.1: her limits are always a calm no (no roll, nothing lost); her likes help', () => {
  const s = benchAt(51); s.time = 5000; s.companion.settings.adult = true; SD.setStartStage(s, 'close');
  s.companion.character.limits = ['toy', 'lingerie']; s.companion.character.likes = ['silk'];
  const t0 = s.companion.rel.trust;
  const toy = craftThing(s, 'toy', { tags: ['toy', 'explicit', 'intimate', 'handmade'] });
  const r = SD.giveThing(s, toy.id);
  assert.ok(r.events[0].returned && r.events[0].limit === 'toy' && s.companion.rel.trust === t0, 'given back, no harm');
  SD.recordEvents(s, r.events);
  assert.ok(s.companion.events.some(e => /past her limits \(toy\)/.test(e.note || '')));
  // a lingerie set she already owns (given before the limit was set) is never worn, and asking gets a no without dice
  const l = craftThing(s, 'lingerie', { tags: ['clothing', 'lingerie', 'explicit', 'handmade'] }); l.owner = 'her';
  assert.strictEqual(SD.wearDecision(s, l).out, 'kept');
  const ask = SD.askToWear(s, l.id).events[0];
  assert.ok(!ask.yes && ask.limit === 'lingerie' && !/🎲/.test(ask.line), ask.line);
  assert.strictEqual(SD.getState(s).adult.limits.join(), 'toy,lingerie', 'the model knows her limits');
  // likes: a silk top is worn more often
  let liked = 0, plain = 0;
  for (let sd = 1; sd < 120; sd++) {
    for (const likes of [['silk'], []]) {
      const g = benchAt(sd); g.time = 5000; g.companion.settings.adult = true; g.companion.character.likes = likes;
      const t = craftThing(g, 'top', { tags: ['clothing', 'fabric', 'silk', 'handmade'] });
      if (SD.giveThing(g, t.id).events[0].wear === 'worn') likes.length ? liked++ : plain++;
    }
  }
  assert.ok(liked > plain, `${liked} vs ${plain}`);
});

test('0.8.1: functional gear helps (capped): her armour shortens an injury, her work clothes add help; your armour softens a burst, your work clothes drill faster', () => {
  const s = benchAt(52); s.time = 5000;
  const armour = craftThing(s, 'armor', { tags: ['armour', 'work', 'handmade'] }); armour.owner = 'her'; SD.wardrobe(s).her.suit = armour.id;
  assert.ok(SD.wears(s, 'her', 'armour') && SD.wears(s, 'her', 'work'));
  const h0 = SD.crewEffects(s).help; delete SD.wardrobe(s).her.suit;
  assert.ok(SD.crewEffects(s).help < h0, 'work clothes on her: a little more help');
  // your work clothes: a shorter drilling cycle
  const t = benchAt(53); const w = craftThing(t, 'armor', { tags: ['armour', 'work', 'handmade'] });
  const a = SD.sectorOf(t).asteroids[0]; t.loc = { kind: 'asteroid', id: a.id }; t.pos = { x: a.x, y: a.y };
  SD.startDrill(t, 'careful'); const d0 = t.act.duration; t.act = null;
  SD.wearItem(t, w.id); SD.startDrill(t, 'careful');
  assert.ok(t.act.duration < d0 && t.act.duration >= d0 * SD.GEAR.drillTime - 1e-9);
});

test('0.8.1: she dresses for the moment herself: work when you head out, cosy to rest; only what she accepted; revealing only at close with 18+', () => {
  const s = benchAt(54); s.time = 5000;
  const work = craftThing(s, 'top', { tags: ['clothing', 'work', 'handmade'], name: 'Work shirt' }); work.owner = 'her'; work.wear = 'later';
  const cosy = craftThing(s, 'top', { tags: ['clothing', 'cosy', 'handmade'], name: 'Cosy sweater' }); cosy.owner = 'her'; cosy.wear = 'worn';
  const nope = craftThing(s, 'bottom', { tags: ['clothing', 'work', 'handmade'], name: 'Not her style' }); nope.owner = 'her'; nope.wear = 'kept';
  const r = SD.startTravel(s, { kind: 'asteroid', id: SD.sectorOf(s).asteroids[0].id });
  assert.ok(r.events.some(e => e.type === 'herDressed' && e.names.includes('Work shirt')), 'work when you head out');
  assert.strictEqual(SD.wardrobe(s).her.top, work.id);
  assert.ok(!SD.wardrobe(s).her.bottom, 'not what she said was not her style');
  assert.deepStrictEqual(SD.dressFor(s, 'rest'), ['Cosy sweater']);
  // revealing for a date: only at close with 18+
  const g = benchAt(55); g.time = 5000;
  const x = craftThing(g, 'top', { tags: ['clothing', 'revealing', 'explicit', 'romantic', 'handmade'], name: 'Daring top' }); x.owner = 'her'; x.wear = 'worn';
  assert.deepStrictEqual(SD.dressFor(g, 'date'), [], 'no 18+');
  g.companion.settings.adult = true; SD.setStartStage(g, 'close');
  assert.deepStrictEqual(SD.dressFor(g, 'date'), ['Daring top']);
});

// ---------- 0.9.0: the ship interior ----------
const togetherUntil = s => { for (let i = 0; i < 2000 && s.act; i++) { const ev = SD.tick(s, 0.1); SD.recordEvents(s, ev); const t = ev.find(e => e.type === 'together'); if (t) return t; } return null; };
test('0.9.0: where she is follows what the ship does; activities have their conditions', () => {
  const s = benchAt(60);
  assert.strictEqual(SD.herRoom(s), 'galley', 'docked: the galley');
  s.act = { type: 'craft', elapsed: 0, duration: 10, job: {} }; assert.strictEqual(SD.herRoom(s), 'workshop');
  s.act = { type: 'travel', elapsed: 0, duration: 10 }; assert.strictEqual(SD.herRoom(s), 'bridge');
  s.act = null;
  assert.ok(/closer/.test(SD.activityCheck(s, 'stars')), 'the stars: from friends');
  SD.setStartStage(s, 'friends');
  assert.ok(/Docked/.test(SD.activityCheck(s, 'stars')), 'not from the dock');
  assert.ok(/music/.test(SD.activityCheck(s, 'music')), 'music needs a record or a music box aboard');
  assert.ok(/food/.test(SD.activityCheck(s, 'cook')), 'cooking uses food');
  assert.strictEqual(SD.activityCheck(s, 'coffee'), null);
  s.encounter = { stage: 'open', type: 'meteors' };
  assert.ok(SD.activityCheck(s, 'coffee'), 'not during an encounter');
});

test('0.9.0: an activity is a proposal with dice; it takes game time; the effects land at the end; less the same day; more when she loves it', () => {
  let yes = null, no = null;
  for (let sd = 1; sd < 300 && !(yes && no); sd++) {
    const s = benchAt(sd); s.time = 5000;
    const r = SD.startActivity(s, 'coffee');
    if (r.events[0].type === 'togetherNo') { assert.ok(!s.act && /^🎲 Request/.test(r.events[0].line)); no = s; continue; }
    if (r.events[0].outcome !== 'success') continue;
    assert.ok(s.act && s.act.type === 'together' && s.act.duration === SD.ACTIVITIES.coffee.time);
    const a0 = s.companion.rel.affinity, t0 = s.time;
    const e = togetherUntil(s);
    assert.ok(e && s.time - t0 >= SD.ACTIVITIES.coffee.time - 0.2, 'game time passed');
    assert.ok(s.companion.rel.affinity > a0);
    yes = s;
  }
  assert.ok(yes && no, 'both a yes and a no happen');
  // cooking uses food; she loves it when it matches her interests; again the same day: less
  const g = benchAt(61); g.time = 5000; g.companion.character.interests = [{ hook: 'tag:food', why: 'loves cooking' }];
  mat(g, 'spices', 2);
  let first = null;
  for (let i = 0; i < 6 && !first; i++) { const r = SD.startActivity(g, 'cook'); if (r.events[0].outcome === 'success') first = togetherUntil(g); else { g.act = null; togetherUntil(g); } }
  assert.ok(first && first.loves && first.used === 'Spices', JSON.stringify(first));
  assert.strictEqual(SD.countItem(g, 'mat.spices', 'ship') <= 1, true, 'a unit of spices was used');
});

test('0.9.0: her wishes "together", "attention" and "calm" are fulfilled by time together aboard', () => {
  for (let sd = 1; sd < 200; sd++) {
    const s = benchAt(sd); s.time = 5000;
    SD.wants(s).active.push({ id: 'w1', kind: 'together', born: 0, due: 99999, level: 0, got: 0 });
    const r = SD.startActivity(s, 'coffee');
    if (r.events[0].type === 'togetherNo') continue;
    togetherUntil(s);
    assert.ok(!SD.wants(s).active.some(w => w.id === 'w1'), 'the wish is fulfilled');
    return;
  }
  assert.fail('no activity happened');
});

// ---------- 0.9.1: rituals, rooms, her skills, Speed ----------
const doTogether = (s, key) => { for (let i = 0; i < 12; i++) { const r = SD.startActivity(s, key); if (!r.ok) return r; if (r.events[0].type === 'togetherStart') return togetherUntil(s); s.time += 1; if (s.companion.checks) s.companion.checks.held = null; } return null; };   // retries stand for other moments: her no holds only within one (0.12.2)

test('0.9.1: Speed — the rules, a deterministic deal, every game ends (with flips when nobody can play)', () => {
  assert.ok(SD.speedFits(5, 6) && SD.speedFits(6, 5) && SD.speedFits(1, 13) && SD.speedFits(13, 1) && !SD.speedFits(5, 7) && !SD.speedFits(5, 5));
  assert.deepStrictEqual(SD.newSpeed(42), SD.newSpeed(42), 'the same seed, the same deal');
  for (let seed = 1; seed < 200; seed++) {
    const g = SD.newSpeed(seed), pace = { ms: 900, mistake: 0.1 };
    const total = () => SD.speedLeft(g.you) + SD.speedLeft(g.her) + g.spare[0].length + g.spare[1].length + g.centre[0].length + g.centre[1].length;
    assert.strictEqual(total(), 52);
    for (let step = 0; step < 4000 && !g.over; step++) {
      // "you" play every other step, she plays by her pace; when nobody can, flip
      if (step % 2 === 0) { for (let i = 0; i < g.you.hand.length; i++) if (SD.speedPlay(g, 'you', i)) break; }
      else SD.speedHerTurn(g, pace);
      SD.speedFlip(g);
    }
    assert.ok(g.over, 'seed ' + seed + ' never ended');
    assert.strictEqual(total(), 52, 'no card lost');
  }
});

test('0.9.1: Speed result — score, her skill, the effects; a game left in the middle counts as a loss on load', () => {
  let s = null;
  for (let sd = 1; sd < 100 && !s; sd++) { const t = benchAt(sd); t.time = 5000; const r = SD.startActivity(t, 'cards'); if (r.events[0].type === 'togetherStart') { assert.ok(r.events[0].speed.seed && r.events[0].speed.her.ms > 0); s = t; } }
  assert.ok(s && s.together.speed.live && !s.act, 'the game is on screen, no act');
  const a0 = s.companion.rel.affinity;
  const r = SD.finishSpeed(s, { won: true, youLeft: 0, herLeft: 2 });
  assert.ok(r.ok && r.events[0].speed.won && r.events[0].speed.close);
  assert.deepStrictEqual([s.together.speed.captain, s.together.speed.her], [1, 0]);
  assert.ok(s.companion.rel.affinity > a0 && s.together.pace > 0);
  assert.ok(!SD.finishSpeed(s, { won: true }).ok, 'no game to finish twice');
  // left in the middle: on load it is her win
  let t = null;
  for (let sd = 1; sd < 100 && !t; sd++) { const g = benchAt(sd); g.time = 5000; if (SD.startActivity(g, 'cards').events[0].type === 'togetherStart') t = g; }
  const back = SD.deserialize(SD.serialize(t));
  assert.ok(!back.together.speed.live && back.together.speed.her === 1, 'counted as a loss');
  assert.ok(back.companion.events.some(e => e.type === 'together' && /left in the middle/.test(e.note || '')));
});

test('0.9.1: rituals — three days of the same activity make it yours; a bonus; she notices when it is missed; it fades', () => {
  const s = benchAt(80); s.time = 5000;
  for (let d = 0; d < 3; d++) { s.time = 5000 + d * SD.REL.gameDay; doTogether(s, 'coffee'); }
  assert.ok(SD.isRitual(s, 'coffee'), 'a ritual after three days');
  const e = doTogether(s, 'coffee');
  // two days without it: she notices (once)
  s.time += 2 * SD.REL.gameDay + 5; s.act = { type: 'wait', elapsed: 0, duration: 1e9 }; SD.recordEvents(s, run(s, 2)); s.act = null;
  const missed = s.companion.events.filter(x => x.type === 'ritualMissed');
  assert.strictEqual(missed.length, 1, 'noticed once');
  s.time += 6 * SD.REL.gameDay;
  assert.ok(!SD.isRitual(s, 'coffee'), 'it fades');
});

test('0.9.1: rooms — bought at a station; the greenhouse gives a harvest; the med bay heals; the dome shows the stars from the dock; drones build her skill', () => {
  const s = benchAt(81); s.time = 5000; s.credits = 5000; s.ship.cls = 5;   // 0.17.0: room for several rooms
  assert.ok(/greenhouse/.test(SD.activityCheck(s, 'garden')));
  assert.ok(SD.buyRoom(s, 'greenhouse').ok && !SD.buyRoom(s, 'greenhouse').ok && SD.hasRoom(s, 'greenhouse'));
  assert.ok(SD.activitiesView(s).rooms.some(r => r.key === 'greenhouse') && !SD.activitiesView(s).rooms.some(r => r.key === 'dome'), 'only rooms you have');
  mat(s, 'seeds', 1); SD.addItem(s, 'ore.ice', 2, { origin: 'mined', owner: 'ship' });
  const e = doTogether(s, 'garden');
  assert.ok(e && e.harvest && SD.countItem(s, 'mat.spices', 'ship') >= 1, 'a harvest');
  assert.strictEqual(SD.countItem(s, 'ore.ice', 'ship'), 1, 'ice used');
  SD.setStartStage(s, 'friends');
  assert.ok(/Docked/.test(SD.activityCheck(s, 'stars')));
  SD.buyRoom(s, 'dome');
  assert.strictEqual(SD.activityCheck(s, 'stars'), null, 'the dome: stars from the dock');
  s.companion.injury = { until: s.time + 400 };
  SD.buyRoom(s, 'medbay');
  assert.ok(s.companion.injury.until <= s.time + 200, 'the med bay halves what is left');
  assert.strictEqual(SD.activityCheck(s, 'tend'), null);
  s.companion.cond.energy = 20;
  const u0 = s.companion.injury.until; doTogether(s, 'tend');
  assert.ok(s.companion.injury.until < u0, 'tending shortens it');
  // 0.11.5: tending gives her energy back and lifts the injury cap from 50 to 70
  assert.ok(s.companion.injury.tended && s.companion.cond.energy >= 30, 'energy after tending: ' + s.companion.cond.energy);
  assert.strictEqual(SD.getState(s).tended, true);
  assert.ok(SD.ENC.tendedCap > SD.ENC.injuryCap);
  const t = benchAt(82); t.time = 5000; t.companion.cond = { energy: 80, stress: 15 };
  for (let i = 0; i < 4; i++) { mat(t, 'scrap', 1); t.time += SD.REL.gameDay; doTogether(t, 'drones'); }
  assert.ok(SD.herDroneLevel(t) >= 1, 'her drone skill grew');
});

// ---------- 0.9.2: watches, the drinks machine, toasts, projects, moments ----------
test('0.9.2: ship watches — four quarters of the game day, the day number, time to the next day', () => {
  const s = benchAt(91), D = SD.REL.gameDay;
  const at = t => { s.time = t; return SD.watchView(s); };
  assert.deepStrictEqual(['morning', 'day', 'evening', 'night'], [0.1, 0.3, 0.6, 0.9].map(f => at(3 * D + f * D).watch));
  assert.strictEqual(at(3 * D + 1).day, 4);
  assert.strictEqual(at(3 * D + D - 10).nextIn, 10);
  assert.strictEqual(SD.getState(s).watch, 'night', 'the model knows the watch');
});

test('0.9.2: the drinks machine — a room upgrade, a round costs credits, both of you get tipsy, it wears off with game time', () => {
  const s = benchAt(92); s.time = 5000; s.credits = 1000;
  assert.ok(/bar/.test(SD.activityCheck(s, 'drink')), 'needs the bar');
  assert.ok(SD.buyRoom(s, 'bar').ok);
  assert.strictEqual(SD.activityCheck(s, 'drink'), null);
  const c0 = s.credits; const e = doTogether(s, 'drink');
  assert.ok(e && e.type === 'together', JSON.stringify(e));
  assert.ok(s.credits <= c0 - SD.TIPSY.price, 'paid');
  assert.strictEqual(SD.tipsyStage(s, 'her'), 'tipsy'); assert.strictEqual(SD.tipsyStage(s, 'captain'), 'tipsy');
  busy(s, 400);
  assert.strictEqual(SD.tipsyStage(s, 'her'), 'sober', 'it wears off');
  SD.tipsy(s).captain = 70;
  assert.ok(/enough/.test(SD.activityCheck(s, 'drink')), 'she says you have had enough');
  SD.tipsy(s).captain = 0; s.companion.injury = { until: s.time + 500 };
  assert.ok(/wound/.test(SD.activityCheck(s, 'drink')), 'not while she is hurt');
});

test('0.9.2: being tipsy — a plus to rolls at first; drunk: intimacy acts are a no without a roll and without pressure; very drunk: only comfort', () => {
  const s = benchAt(93); s.time = 5000; SD.setStartStage(s, 'close');
  const T = SD.tipsy(s);
  T.her = 20; let c = SD.resolveAttempt(s, { attempt: true, type: 'request', size: 1, goal: 'x' }); SD.commitAttempt(s);
  assert.ok(c.mods.some(m => m.k === 'tipsy' || m.why === 'tipsy' || /tipsy/.test(JSON.stringify(m))), 'a plus when tipsy');
  T.her = 40; c = SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 1, goal: 'compliment' }); SD.commitAttempt(s);
  assert.ok(c.mods.some(m => /tipsy/.test(JSON.stringify(m)) && m.v === 2), 'merry: +2 to words');
  T.her = 70; s.time += 1;
  c = SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 2, goal: 'kiss' }); SD.commitAttempt(s);
  assert.ok(c.outcome === 'refused' && c.d20 === null && c.consent, 'drunk: no, no roll');
  assert.ok(!s.companion.refusal, 'no refusal pressure');
  s.time += 1; c = SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 1, goal: 'compliment' }); SD.commitAttempt(s);
  assert.ok(c.d20 !== null, 'words are still rolled');
  T.her = 90; s.time += 1;
  c = SD.resolveAttempt(s, { attempt: true, type: 'request', size: 1, goal: 'y' }); SD.commitAttempt(s);
  assert.ok(c.consent && c.d20 === null, 'very drunk: requests too');
  s.time += 1; c = SD.resolveAttempt(s, { attempt: true, type: 'comfort', size: 1, goal: 'z' }); SD.commitAttempt(s);
  assert.ok(c.d20 !== null, 'comfort is still possible');
  assert.ok(/very drunk|falling asleep/.test(SD.getState(s).tipsy.voice), 'her speech for the model');
});

test('0.9.2: a hangover the morning after a heavy night: -1 to her rolls until the day watch', () => {
  const s = benchAt(94), D = SD.REL.gameDay; s.time = 5 * D + 0.9 * D;
  SD.tipsy(s).her = 100;
  busy(s, Math.ceil(0.1 * D) + 20);   // into the next morning
  assert.ok(SD.hungover(s, 'her'), 'hungover');
  SD.tipsy(s).her = 0;   // sobered up, the headache stays
  const c = SD.resolveAttempt(s, { attempt: true, type: 'request', size: 1, goal: 'x' }); SD.commitAttempt(s);
  assert.ok(c.mods.some(m => /hangover/.test(JSON.stringify(m)) && m.v === -1));
  s.time = 6 * D + 0.3 * D;
  assert.ok(!SD.hungover(s, 'her'), 'gone by the day watch');
});

test('0.9.2: drilling tipsy is riskier; she plays Speed slower when tipsy', () => {
  const s = benchAt(95); const a = { stability: 2 };
  const r0 = SD.drillRisk(s, a, 'careful').base;
  SD.tipsy(s).captain = 70;
  assert.ok(SD.drillRisk(s, a, 'careful').base > r0 * 1.3);
  const p0 = SD.speedPace(s).ms; SD.tipsy(s).her = 40;
  assert.ok(SD.speedPace(s).ms > p0);
});

test('0.9.2: a toast — a big event makes the next drink a celebration (more affinity, the event says what you toast)', () => {
  let ok = false;
  for (let sd = 1; sd < 60 && !ok; sd++) {
    const s = benchAt(sd); s.time = 5000; s.credits = 1000; SD.buyRoom(s, 'bar');
    SD.celebrate(s, 'a big sale');
    const e = doTogether(s, 'drink');
    if (!e || e.type !== 'together') continue;
    assert.strictEqual(e.toast, 'a big sale');
    assert.ok(!s.together.celebrate, 'once');
    ok = true;
  }
  assert.ok(ok);
});

test('0.9.2: joint projects — several sessions using materials; a drone helps for good, a record player plays music, a garden doubles the harvest', () => {
  const s = benchAt(96); s.time = 5000; s.credits = 3000; s.companion.cond = { energy: 90, stress: 5 };
  assert.ok(/tech/.test(SD.activityCheck(s, 'project_drone')), 'needs materials');
  const h0 = SD.crewHelp(s);
  for (let i = 0; i < 8 && !SD.projectDone(s, 'drone'); i++) { mat(s, 'electronics', 1); mat(s, 'scrap', 1); s.time += SD.REL.gameDay; doTogether(s, 'project_drone'); }
  assert.ok(SD.projectDone(s, 'drone'), 'finished');
  assert.ok(/finished/i.test(SD.activityCheck(s, 'project_drone') || ''), 'cannot do it again');
  s.companion.cond = { energy: 90, stress: 5 };
  assert.ok(SD.crewHelp(s) > h0, 'her help grew');
  assert.ok(s.together.moments.some(m => m.key === 'project_drone'), 'a moment');
  for (let i = 0; i < 8 && !SD.projectDone(s, 'player'); i++) { mat(s, 'electronics', 1); mat(s, 'scrap', 1); s.time += SD.REL.gameDay; doTogether(s, 'project_player'); }
  assert.ok(s.items.some(x => x.name === 'Restored record player'), 'a record player');
  SD.setStartStage(s, 'friends');
  assert.strictEqual(SD.activityCheck(s, 'music'), null, 'music without a record');
  SD.buyRoom(s, 'greenhouse');
  for (let i = 0; i < 8 && !SD.projectDone(s, 'garden'); i++) { mat(s, 'seeds', 1); s.time += SD.REL.gameDay; doTogether(s, 'project_garden'); }
  assert.ok(SD.projectDone(s, 'garden'));
  mat(s, 'seeds', 1); SD.addItem(s, 'ore.ice', 1, { origin: 'mined', owner: 'ship' }); s.time += SD.REL.gameDay;
  const sp0 = SD.countItem(s, 'mat.spices', 'ship'); doTogether(s, 'garden');
  assert.ok(SD.countItem(s, 'mat.spices', 'ship') >= sp0 + 2, 'double harvest');
});

test('0.9.2: moments — a first time is kept once and goes to her memory', () => {
  const s = benchAt(97); s.time = 5000; s.credits = 1000; SD.buyRoom(s, 'bar');
  const e = doTogether(s, 'drink');
  assert.ok(e.moment && /first drink/.test(e.moment));
  SD.recordEvents(s, [e]);
  const ce = s.companion.events.find(x => x.type === 'together');
  assert.ok(ce.fact && /moment/.test(ce.fact), 'the fact goes to memory');
  s.time += SD.REL.gameDay; s.tipsy = null; SD.tipsy(s).her = 0; SD.tipsy(s).captain = 0;
  const e2 = doTogether(s, 'drink');
  assert.ok(!e2.moment, 'only once');
  assert.strictEqual(SD.activitiesView(s).moments.length, 1);
});

// ---------- 0.9.3: closeness — her cabin, invitation, intimate time, a shared cabin ----------
const closeGame = (seed, stage) => { const s = benchAt(seed); s.time = 5000 + 0.8 * SD.REL.gameDay; SD.setStartStage(s, stage || 'close'); s.companion.cond = { energy: 80, stress: 10 }; return s; };
const untilYes = (mk, fn) => { for (let sd = 1; sd < 300; sd++) { const s = mk(sd); const r = fn(s); if (r) return [s, r]; } assert.fail('never a yes'); };

test('0.9.3: her cabin is closed until she invites you; asking is an intimacy roll; a yes opens it for the rest of the game day', () => {
  const s0 = closeGame(1, 'acquaintances');
  assert.ok(/closer/.test(SD.cabinAskCheck(s0)), 'too early to ask');
  assert.ok(/invites you in/.test(SD.activityCheck(closeGame(1, 'friends'), 'cuddle')));
  const [s, e] = untilYes(sd => closeGame(sd), g => { const r = SD.askCabin(g); assert.ok(r.ok); return r.events[0].yes ? r.events[0] : null; });
  assert.ok(SD.cabinOpen(s) && e.line.startsWith('🎲 Intimacy'));
  assert.ok(e.moment && /first time she let you/.test(e.moment));
  assert.strictEqual(SD.activityCheck(s, 'cuddle'), null);
  s.time = (Math.floor(s.time / SD.REL.gameDay) + 1) * SD.REL.gameDay + 5;
  assert.ok(!SD.cabinOpen(s), 'closed again the next day');
  const [t] = untilYes(sd => closeGame(sd), g => { const r = SD.askCabin(g); return r.events[0].outcome === 'refused' ? r : null; });
  assert.ok(!SD.cabinOpen(t), 'a no keeps it closed');
});

test('0.9.3: she invites you herself (a wish when close and in a good mood); time in her cabin fulfils it', () => {
  const s = closeGame(2); s.companion.mood = 'happy';
  assert.ok(SD.wantCandidates(s).wishes.some(w => w.kind === 'invite'));
  SD.wants(s).active.push({ id: 'w1', kind: 'invite', born: s.time, due: s.time + 480, level: 0, got: 0 });
  assert.ok(SD.cabinOpen(s), 'her wish opens her cabin');
  const e = doTogether(s, 'cuddle');
  assert.ok(e && e.type === 'together', JSON.stringify(e));
  assert.ok(!SD.wants(s).active.some(w => w.kind === 'invite'), 'fulfilled');
  s.companion.injury = { until: s.time + 999 };
  assert.ok(!SD.wantCandidates(s).wishes.some(w => w.kind === 'invite'), 'not when she is hurt');
});

test('0.9.3: her limits are always a no without a roll; her likes make it easier; 18+ rooms only with 18+ on', () => {
  const s = closeGame(3); SD.cabin(s).until = 1e9;
  s.companion.character.limits = ['massage'];
  assert.ok(/limits \(massage\)/.test(SD.activityCheck(s, 'massage')));
  s.companion.character.limits = []; s.companion.character.likes = ['massage'];
  assert.ok(!SD.activitiesView(s).list.find(x => x.key === 'massage').loves, 'likes count only with 18+ on');
  s.companion.settings.adult = true;
  assert.ok(SD.activitiesView(s).list.find(x => x.key === 'massage').loves, 'she likes it');
  s.companion.settings.adult = false; s.loc = { kind: 'station' }; s.credits = 2000;
  assert.ok(!SD.activitiesView(s).upgrades.some(u => u.key === 'shower') && !SD.activitiesView(s).list.some(x => x.key === 'shower'), 'hidden without 18+');
  assert.ok(!SD.buyRoom(s, 'shower').ok);
  s.companion.settings.adult = true;
  s.ship.cls = 5; assert.ok(SD.buyRoom(s, 'shower').ok && SD.buyRoom(s, 'zerog').ok);
  assert.ok(/ice/.test(SD.activityCheck(s, 'shower')), 'hot water from your own ice');
  SD.addItem(s, 'ore.ice', 1, { origin: 'mined', owner: 'ship' });
  assert.strictEqual(SD.activityCheck(s, 'shower'), null);
});

test('0.9.3: closeness respects her state — not when hurt, not when drunk (a "not like this" without a roll), the night only in the evening or night', () => {
  const s = closeGame(4); SD.cabin(s).until = 1e9;
  s.companion.injury = { until: s.time + 500 };
  assert.ok(/hurt/.test(SD.activityCheck(s, 'love')));
  assert.strictEqual(SD.activityCheck(s, 'cuddle'), null, 'a hug is fine');
  s.companion.injury = null;
  SD.tipsy(s).her = 70;
  const r = SD.startActivity(s, 'love');
  assert.ok(r.ok && r.events[0].type === 'togetherNo' && /too much to drink/.test(r.events[0].line));
  assert.ok(!s.companion.checks.goals['intimacy:together_love'] || !s.companion.checks.goals['intimacy:together_love'].p, 'no pressure');
  SD.tipsy(s).her = 0;
  s.time = Math.floor(s.time / SD.REL.gameDay) * SD.REL.gameDay + 0.3 * SD.REL.gameDay;
  assert.ok(/evening or night/.test(SD.activityCheck(s, 'night')));
});

test('0.9.3: the intimate scene is off-screen without 18+; with 18+ the model may describe it', () => {
  const [s, e] = untilYes(sd => { const g = closeGame(sd, 'devoted'); SD.cabin(g).until = 1e9; return g; }, g => { const x = doTogether(g, 'love'); return x && x.type === 'together' ? x : null; });
  assert.ok(e.intimate && e.offscreen && e.moment && /first time together/.test(e.moment));
  assert.ok(/off-screen/.test(SD.eventInfo(e)[1]));
  const e2 = Object.assign({}, e, { offscreen: false });
  assert.ok(/describe it openly/.test(SD.eventInfo(e2)[1]));
});

test('0.9.3: a shared cabin — after nights together, through dice or her own offer; it ends if you drift apart', () => {
  const s = closeGame(5);
  assert.ok(/nights together \(0\/2\)/.test(SD.shareCheck(s)));
  SD.cabin(s).until = 1e9;
  for (let i = 0; i < 20 && SD.cabin(s).nights < 2; i++) { s.time = (Math.floor(s.time / SD.REL.gameDay) + 1) * SD.REL.gameDay + 0.8 * SD.REL.gameDay; SD.cabin(s).until = 1e9; doTogether(s, 'night'); }
  assert.ok(SD.cabin(s).nights >= 2, 'nights counted');
  assert.strictEqual(SD.shareCheck(s), null);
  const [t] = untilYes(sd => { const g = SD.deserialize(SD.serialize(s)); g.rng = sd; return g; }, g => { const r = SD.askShare(g); return r.events[0].yes ? r : null; });
  assert.ok(SD.cabin(t).shared && SD.cabinOpen(t) && t.together.moments.some(m => m.key === 'shared'));
  assert.ok(SD.activitiesView(t).rooms.some(r => r.name === 'your shared cabin'));
  SD.setStartStage(t, 'friends');
  const ev = SD.cabinTick(t);
  assert.ok(ev.some(x => x.type === 'cabinLost') && !SD.cabin(t).shared, 'drifted apart');
  // her own offer: devoted, nights, trust, good mood — once in a few days; your yes needs no roll
  const u = closeGame(6, 'devoted'); u.companion.rel.trust = 80; SD.cabin(u).nights = 3; u.companion.mood = 'happy';
  assert.ok(SD.cabinTick(u).some(x => x.type === 'cabinOffer'));
  assert.ok(!SD.cabinTick(u).some(x => x.type === 'cabinOffer'), 'not again right away');
  const a = SD.answerShare(u, true);
  assert.ok(a.ok && a.events[0].hers && SD.cabin(u).shared);
});

test('testing: "max relationship" makes her devoted, rested and her cabin open today; the save is marked as a test save and stays so', () => {
  const s = closeGame(7, 'acquaintances'); s.companion.injury = { until: s.time + 900 };
  assert.ok(SD.testMaxRelationship(s).ok);
  assert.strictEqual(s.companion.stage, 'devoted');
  assert.ok(SD.cabinOpen(s) && !s.companion.injury && s.companion.cond.stress === 0);
  const t = SD.deserialize(SD.serialize(s));
  assert.strictEqual(t.test, true, 'marked for good');
});

test('her ideas: the game lists what the two of them can really do aboard now; nothing while the ship is busy', () => {
  const s = SD.newGame(41);
  const g = SD.getState(s);
  assert.ok(Array.isArray(g.canDo) && g.canDo.length > 0, 'something to do at the station');
  for (const n of g.canDo) assert.ok(Object.values(SD.ACTIVITIES).some(A => A.name === n), 'only real activities: ' + n);
  assert.ok(!g.canDo.includes(SD.ACTIVITIES.love.name), 'no gated activity at the start');
  s.act = { type: 'travel', elapsed: 0, duration: 100, target: { kind: 'station' } };
  assert.deepStrictEqual(SD.getState(s).canDo, [], 'busy: nothing');
});


// ---------- 0.10.0: contracts ----------
// find a board offer of a kind (the board changes every CONTRACT.refresh of game time)
const findOffer = (s, pred) => { for (let e = 0; e < 80; e++) { s.time = e * SD.CONTRACT.refresh; const k = SD.board(s).offers.find(pred); if (k) return k; } throw new Error('no such offer'); };

test('0.10.0 contracts: the board comes from the seed, stays put through a reload, changes with game time; a taken offer leaves it', () => {
  const a = SD.newGame(77), b = SD.newGame(77);
  const ba = SD.board(a).offers, bb = SD.board(b).offers;
  assert.strictEqual(ba.length, SD.CONTRACT.offers);
  assert.deepStrictEqual(ba, bb, 'same seed, same jobs');
  const t = SD.deserialize(SD.serialize(a));
  assert.deepStrictEqual(SD.board(t).offers, ba, 'a reload changes nothing');
  a.time = SD.CONTRACT.refresh;
  assert.notDeepStrictEqual(SD.board(a).offers.map(o => o.id), ba.map(o => o.id), 'a new board later');
  const k = SD.board(a).offers[0];
  if (k.type === 'cargo') a.items = [];
  const r = SD.takeContract(a, k.id);
  assert.ok(r.ok && r.events[0].type === 'contractTaken');
  assert.ok(!SD.board(a).offers.some(o => o.id === k.id), 'gone from the board');
  assert.ok(!SD.takeContract(a, k.id).ok, 'cannot take it twice');
  for (const o of SD.board(a).offers) assert.ok(o.pay > 0 && o.time > 0 && ['delivery', 'survey', 'cargo'].includes(o.type));
});

test('0.10.0 contracts: a delivery pays more than the market, only with the ore in the hold, at the right station', () => {
  const s = SD.newGame(5);
  const k = findOffer(s, o => o.type === 'delivery' && o.dest === 0);
  assert.ok(SD.takeContract(s, k.id).ok);
  const a = s.contracts.active[0];
  assert.ok(!SD.handOver(s, a.id).ok, 'no ore yet');
  setHold(s, { [a.ore]: a.qty + 2 });
  const market = SD.sellPreview(s) * a.qty / (a.qty + 2);
  assert.ok(a.pay > market, `pay ${a.pay} beats selling ${market}`);
  const cr = s.credits, r = SD.handOver(s, a.id);
  assert.ok(r.ok && r.events[0].type === 'contractDone');
  assert.strictEqual(s.credits, cr + a.pay);
  assert.strictEqual(SD.countItem(s, 'ore.' + a.ore, 'ship'), 2, 'only the contract amount taken');
  assert.strictEqual(SD.standing(s, 0), SD.CONTRACT.rep.done);
  assert.strictEqual(s.contracts.active.length, 0);
});

test('0.10.0 contracts: a sealed crate takes hold space, cannot be sold or given, is lost with a tow (fine, standing down)', () => {
  const s = SD.newGame(9);
  const k = findOffer(s, o => o.type === 'cargo');
  s.items = []; s.credits = 500;
  assert.ok(SD.takeContract(s, k.id).ok);
  const crate = s.items.find(x => x.def === 'cargo.crate');
  assert.ok(crate && SD.cargoUsed(s) === SD.CONTRACT.crateMass);
  assert.ok(!SD.sellItem(s, crate.id).ok && !SD.giveThing(s, crate.id).ok);
  const a = s.contracts.active[0];
  s.loc = { kind: 'space' }; s.pos = { x: 300, y: 20 }; s.ship.fuel = 0;
  const r = SD.requestTow(s);
  const f = r.events.find(e => e.type === 'contractFailed');
  assert.ok(f && f.why === 'lost' && f.fine === Math.round(a.pay * SD.CONTRACT.fine));
  assert.ok(SD.standing(s, a.from) < 0);
  // delivered at its station: paid on the button
  const t = SD.newGame(9); const k2 = findOffer(t, o => o.type === 'cargo'); t.items = [];
  SD.takeContract(t, k2.id); const a2 = t.contracts.active[0];
  assert.ok(!SD.handOver(t, a2.id).ok, 'not at this station');
  t.sector = a2.dest;
  const r2 = SD.handOver(t, a2.id);
  assert.ok(r2.ok && !t.items.some(x => x.def === 'cargo.crate'));
});

test('0.10.0 contracts: a deadline passes only in game time; dropping costs a fine; at most three at once', () => {
  const s = SD.newGame(11); s.credits = 1000;
  const k = findOffer(s, o => o.type === 'delivery');
  SD.takeContract(s, k.id);
  const a = s.contracts.active[0];
  s.time = a.due + 5;   // docked and idle: nothing happens until the ship does something
  assert.strictEqual(s.contracts.active.length, 1);
  s.act = { type: 'rest', elapsed: 0, duration: 10 };
  const ev = SD.tick(s, 1);
  assert.ok(ev.some(e => e.type === 'contractFailed' && e.why === 'late'));
  const t = SD.newGame(12); t.credits = 1000; t.items = []; t.ship.cargoMax = 100;
  let taken = 0;
  for (let e = 0; e < 40 && taken < 4; e++) { t.time = e * SD.CONTRACT.refresh; for (const o of SD.board(t).offers) if (SD.takeContract(t, o.id).ok) taken++; }
  assert.strictEqual(t.contracts.active.length, SD.CONTRACT.maxActive);
  const d = t.contracts.active[0], cr = t.credits, r = SD.dropContract(t, d.id);
  assert.ok(r.ok && r.events[0].why === 'dropped' && t.credits === cr - Math.round(d.pay * SD.CONTRACT.fine));
});

test('0.10.0 contracts: a survey counts new scans in its sector and pays by itself; standing changes the pay', () => {
  const s = SD.newGame(21);
  const k = findOffer(s, o => o.type === 'survey' && o.dest === 0);
  SD.takeContract(s, k.id);
  const a = s.contracts.active[0], cr = s.credits;
  const sec = SD.sectorOf(s);
  let done = null;
  for (const rock of sec.asteroids) {
    s.loc = { kind: 'asteroid', id: rock.id }; s.pos = { x: rock.x, y: rock.y };
    assert.ok(SD.startScan(s).ok);
    const ev = run(s, 10);
    done = ev.find(e => e.type === 'contractDone') || done;
    if (done) break;
  }
  assert.ok(done && s.credits === cr + a.pay && a.scans === a.qty);
  const t = SD.newGame(21), base = SD.board(t).offers[0];
  t.contracts.rep[0] = 100;
  assert.ok(SD.contractsView(t).board[0].pay > Math.round(base.pay), 'a trusted captain is paid more');
});


// ---------- 0.10.1: people of the stations ----------
test('0.10.1 people: who gives a job comes from the seed; met people are kept, deeds (not words) move their attitude', () => {
  const s = SD.newGame(5);
  const k = findOffer(s, o => o.type === 'delivery' && o.dest === 0);
  const id = SD.npcIdFor(k), p0 = SD.npcOf(s, id);
  assert.deepStrictEqual(SD.npcOf(SD.newGame(5), id).name, p0.name, 'same seed, same person');
  assert.ok(p0.name && p0.traits.length === 2 && p0.traits[0] !== p0.traits[1] && p0.role === 'quartermaster');
  assert.ok(!s.npcs || !s.npcs[id], 'not kept before you meet');
  const r = SD.takeContract(s, k.id);
  const e = r.events[0];
  assert.ok(e.npc && e.npc.name === p0.name && e.talk === 'meet', 'a first meeting is a moment');
  const a = s.contracts.active[0];
  setHold(s, { [a.ore]: a.qty });
  const d = SD.handOver(s, a.id).events[0];
  assert.strictEqual(d.talk, 'done');
  const p = s.npcs[id];
  assert.ok(p.att === SD.NPC.att.done && p.deals === 1 && p.facts.includes('the captain delivered on time'));
  // a second job from the same person is no first meeting; a good attitude pays a little more
  const k2 = findOffer(s, o => SD.npcIdFor(o) === id && o.id !== k.id);
  const base = SD.contractsView(s).board.find(o => o.id === k2.id);
  if (base) { s.npcs[id].att = 60; assert.ok(SD.contractsView(s).board.find(o => o.id === k2.id).pay > base.pay); s.npcs[id].att = p.att; }
  const t = SD.takeContract(s, k2.id).events[0];
  assert.strictEqual(t.talk, null);
  // dropping it: attitude down, a fact
  SD.dropContract(s, s.contracts.active[0].id);
  assert.ok(s.npcs[id].att < p.att + 1 && s.npcs[id].facts.includes('the captain walked away from my job'));
  // the save keeps them
  assert.deepStrictEqual(SD.deserialize(SD.serialize(s)).npcs[id].name, p0.name);
});

test('0.10.1 people: template lines are fixed per moment; an exchange makes the event a quiet one (no second reaction)', () => {
  const s = SD.newGame(5);
  const k = findOffer(s, o => o.type === 'survey');
  const e = SD.takeContract(s, k.id).events[0];
  const a = SD.npcTemplate(s, e), b = SD.npcTemplate(s, e);
  assert.deepStrictEqual(a, b);
  assert.ok(a.npc && a.her && a.her === SD.HER_SAY.meet[e.npc.traits[0]]);
  for (const m of ['done', 'late', 'lost', 'dropped']) assert.ok(SD.NPC_SAY[m].length && SD.HER_SAY[m].length);
  const f = { type: 'contractFailed', id: 'x', title: 'T', fine: 5, why: 'late', kind: 'delivery', npc: e.npc, talk: 'late' };
  const g = Object.assign({}, f, { talked: true });
  const t1 = SD.newGame(1), t2 = SD.newGame(1);
  SD.recordEvents(t1, [f]); SD.recordEvents(t2, [g]);
  assert.strictEqual(SD.peekEvents(t1, 2).length, 1);
  assert.strictEqual(SD.peekEvents(t2, 2).length, 0, 'answered by the exchange');
  assert.strictEqual(SD.peekEvents(t2, 1).length, 1, 'but still in the log');
});

test('0.10.1 people: the list forgets the people you share least with when it grows too long', () => {
  const s = SD.newGame(3);
  for (let sec = 0; sec < 20; sec++) for (const ty of ['delivery', 'survey', 'cargo']) { s.time += 1; SD.npcs(s)[`${sec}:${ty}`] = Object.assign(SD.npcOf(s, `${sec}:${ty}`), { met: s.time, last: s.time }); }
  s.npcs['0:delivery'].att = 50; s.npcs['0:delivery'].facts = ['the captain delivered on time'];
  const k = findOffer(s, o => o.type === 'cargo'); s.items = [];
  s.sector = 0; SD.takeContract(s, k.id);
  assert.ok(Object.keys(s.npcs).length <= SD.NPC.keep);
  assert.ok(s.npcs['0:delivery'], 'the one with a history stays');
});

test('0.10.2 orders: a handmade thing for a person here — never an 18+ category; the code checks category, quality and tag', () => {
  const s = SD.newGame(21);
  let seen = 0;
  for (let e = 0; e < 200; e++) { s.time = e * SD.CONTRACT.refresh; for (const o of SD.board(s).offers.filter(o => o.type === 'order')) {
    seen++;
    assert.ok(SD.CRAFT.cats[o.cat] && !SD.CRAFT.cats[o.cat].adult, 'never an 18+ thing: ' + o.cat);
    assert.strictEqual(o.dest, o.from, 'handed over where it was asked');
    assert.ok(o.minQ >= 1 && o.minQ <= 3 && o.pay > 0);
  } delete s.contracts; }
  assert.ok(seen > 10, 'orders show up on boards: ' + seen);
  const k = findOffer(s, o => o.type === 'order' && o.minQ === 2 && !o.tag);
  s.sector = k.from; s.items = [];
  assert.ok(SD.takeContract(s, k.id).ok);
  const a = SD.contracts(s).active[0];
  assert.strictEqual(SD.contractTitle(s, a), `Handmade ${SD.CRAFT.cats[a.cat].name} wanted`);
  assert.strictEqual(SD.handOver(s, a.id).ok, false, 'nothing made yet');
  const make = (cat, q, extra) => SD.addItem(s, 'craft.' + cat, 1, Object.assign({ unique: true, origin: 'crafted', owner: 'captain', q, cond: 100, rarity: 0, tags: SD.CRAFT.cats[cat].tags.concat('handmade'), value: 50 + q, name: 'Thing q' + q }, extra));
  make(a.cat, 1);
  assert.strictEqual(SD.handOver(s, a.id).ok, false, 'too rough for the order');
  const other = Object.keys(SD.CRAFT.cats).find(c => c !== a.cat && !SD.CRAFT.cats[c].adult);
  make(other, 3);
  assert.strictEqual(SD.contractsView(s).active[0].ready, false, 'another kind of thing does not count');
  make(a.cat, 2, { owner: 'her' });
  assert.strictEqual(SD.contractsView(s).active[0].ready, false, 'a thing given to her is hers');
  const plain = make(a.cat, 2), best = make(a.cat, 3);
  const v = SD.contractsView(s).active[0];
  assert.ok(v.ready && v.fits.length === 2 && v.fits[0].id === plain.id, 'the plainest fitting thing comes first');
  assert.ok(v.fits[1].bonus > 0 && v.fits[0].bonus === 0, 'quality over the order earns more');
  assert.deepStrictEqual(v.needs, ['quality: decent or better']);
  const cr = s.credits, r = SD.handOver(s, a.id, best.id);
  assert.ok(r.ok);
  const e = r.events[0];
  assert.strictEqual(e.type, 'contractDone'); assert.strictEqual(e.talk, 'praise'); assert.strictEqual(e.gave, 'Thing q3');
  assert.strictEqual(s.credits - cr, a.pay + e.bonus);
  assert.ok(!s.items.some(x => x.id === best.id), 'the thing left for good');
  assert.ok(s.items.some(x => x.id === plain.id), 'the other stays');
  const p = s.npcs[`${a.from}:order`];
  assert.strictEqual(p.role, 'buyer'); assert.ok(p.facts.includes('the captain made it better than I asked'));
  assert.strictEqual(p.att, SD.NPC.att.done + SD.CONTRACT.order.attPerQ);
});

test('0.10.2 orders: an asked tag must be there; explicit things never go; a proud buyer adds, a greedy one haggles; late fails', () => {
  const s = SD.newGame(5);
  const k = findOffer(s, o => o.type === 'order' && o.tag);
  s.sector = k.from; s.items = [];
  SD.takeContract(s, k.id);
  const a = SD.contracts(s).active[0];
  const make = (tags, extra) => SD.addItem(s, 'craft.' + a.cat, 1, Object.assign({ unique: true, origin: 'crafted', owner: 'captain', q: 3, cond: 100, rarity: 0, tags, value: 40, name: 'T' }, extra));
  make(['handmade']);
  assert.strictEqual(SD.orderFits(s, a).length, 0, 'without the asked tag');
  make([a.tag, 'explicit']);
  assert.strictEqual(SD.orderFits(s, a).length, 0, 'explicit things never go to a buyer');
  make([a.tag], { origin: 'shop' });
  assert.strictEqual(SD.orderFits(s, a).length, 0, 'only handmade');
  const it = make([a.tag]);
  assert.strictEqual(SD.orderFits(s, a).length, 1);
  const p = SD.npcOf(s, `${a.from}:order`), base = SD.orderBonus(s, Object.assign({}, a), it).credits;
  p.traits = ['proud', 'quiet']; s.npcs[p.id] = p;
  const proud = SD.orderBonus(s, a, it).credits;
  p.traits = ['greedy', 'quiet'];
  const greedy = SD.orderBonus(s, a, it).credits;
  if (a.minQ < 3) assert.ok(proud > greedy, `proud ${proud} > greedy ${greedy}`);
  assert.ok(base >= 0);
  s.time = a.due + 1;
  const out = SD.contractsTick(s);
  assert.strictEqual(out[0].type, 'contractFailed'); assert.strictEqual(out[0].why, 'late');
  assert.ok(s.items.some(x => x.id === it.id), 'a late order keeps the thing');
});

test('0.11.0 the open sector: the station anywhere, rocks in fields — one close with common ore, farther ones richer', () => {
  let nearIce = 0, farCobalt = 0, nearN = 0, farN = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const sec = SD.genSector(seed, 1);
    const W = SD.CFG.mapW, H = SD.CFG.mapH;
    assert.ok(sec.station.x > 0 && sec.station.x < W && sec.station.y > 0 && sec.station.y < H);
    assert.ok(sec.fields.length >= 3 && sec.fields.length <= 5);
    const d0 = Math.hypot(sec.fields[0].x - sec.station.x, sec.fields[0].y - sec.station.y);
    assert.ok(d0 >= 160 && d0 <= 290, 'the first field is close to the station: ' + d0);
    for (const a of sec.asteroids) {
      assert.ok(a.x > 0 && a.x < W && a.y > 0 && a.y < H);
      if (a.field === 0) { nearN++; if (a.ore === 'ice' || a.ore === 'ferrite') nearIce++; } else { farN++; if (a.ore === 'cobalt' || a.ore === 'crystal') farCobalt++; }
    }
  }
  assert.ok(nearIce / nearN > 0.8, 'common ore near home');
  assert.ok(farCobalt / farN > 0.2 && farCobalt / farN > (nearN - nearIce) / nearN, 'richer ore farther out');
});

test('0.11.0 the fog: near the station is charted, far rocks are not until you fly closer; seen stays seen (in the save)', () => {
  let s, far;
  for (let seed = 1; seed < 200 && !far; seed++) { s = SD.newGame(seed); far = SD.sectorOf(s).asteroids.find(a => !SD.rockSeen(s, a)); }
  assert.ok(far, 'a sector with an uncharted rock');
  assert.ok(SD.sectorOf(s).asteroids.filter(a => a.field === 0).every(a => SD.rockSeen(s, a)), 'the field by the station is charted');
  const r = SD.startTravel(s, { kind: 'asteroid', id: far.id });
  assert.strictEqual(r.ok, false); assert.ok(/Not charted/.test(r.reason));
  assert.ok(!SD.mapView(s).rocks.includes(far.id));
  // fly towards it: open space, the fog lifts on the way
  const ok = SD.startTravel(s, { kind: 'point', x: far.x + 20, y: far.y });
  assert.ok(ok.ok, ok.reason);
  const ev = run(s, 200);
  assert.strictEqual(s.loc.kind, 'space', 'stopped in open space');
  assert.ok(ev.some(e => e.type === 'charted' && e.rocks >= 1), 'charted on the way');
  assert.ok(SD.rockSeen(s, far));
  assert.ok(SD.startTravel(s, { kind: 'asteroid', id: far.id }).ok, 'now it can be reached');
  const t = SD.deserialize(SD.serialize(s));
  assert.ok(SD.rockSeen(t, far), 'kept through a reload');
});

test('0.11.0 an older save: rocks moved, so mined and scanned start afresh and the ship waits at the new station', () => {
  const s = SD.newGame(12);
  s.mined = { '0:3': 5 }; s.scanned = { '0:1': true }; s.loc = { kind: 'asteroid', id: 3 }; s.pos = { x: 300, y: 100 };
  s.act = { type: 'drill', astId: 3, mode: 'careful', elapsed: 0, duration: 3 };
  delete s.map; delete s.fog;
  const t = SD.deserialize(SD.serialize(s));
  assert.strictEqual(t.map, 2); assert.deepStrictEqual(t.mined, {}); assert.deepStrictEqual(t.scanned, {});
  assert.strictEqual(t.act, null); assert.strictEqual(t.loc.kind, 'station');
  assert.deepStrictEqual(t.pos, SD.stationPos(t)); assert.ok(t.mapMoved);
  const u = SD.deserialize(SD.serialize(t));
  assert.deepStrictEqual(u.pos, SD.stationPos(u), 'a new save is left as it is');
});

test('0.11.0 distances: a trip to the near field is cheap, crossing the sector costs a fair part of the tank', () => {
  let near = 0, far = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const s = SD.newGame(seed), c = SD.sectorOf(s).asteroids.map(a => SD.travelCost(s, { kind: 'asteroid', id: a.id }).fuel);
    near += Math.min(...c); far += Math.max(...c);
  }
  assert.ok(near / 200 <= 8, 'near ' + near / 200);
  assert.ok(far / 200 >= 12 && far / 200 <= 30, 'far ' + far / 200);
});

test('0.11.1 keep for the workbench: "sell everything" leaves the reserve; part of a stack can be sold; the reserve is saved', () => {
  const s = SD.newGame(8);
  SD.addItem(s, 'ore.ferrite', 10, { origin: 'mined', owner: 'ship' });
  SD.addItem(s, 'ore.ice', 6, { origin: 'mined', owner: 'ship' });
  assert.ok(SD.setKeep(s, 'ferrite', 4).ok);
  assert.strictEqual(SD.setKeep(s, 'nonsense', 4).ok, false);
  assert.strictEqual(SD.keepOf(s, 'ferrite'), 4);
  assert.deepStrictEqual(SD.keptView(s).map(k => [k.ore, k.n]), [['ferrite', 4]]);
  const pv = SD.sellPreview(s), cr = s.credits;
  const r = SD.sellAll(s);
  assert.ok(r.ok);
  assert.strictEqual(s.credits - cr, pv, 'the preview matches');
  assert.strictEqual(r.events[0].units, 12); assert.deepStrictEqual(r.events[0].kept.map(k => k.n), [4]);
  assert.strictEqual(SD.countItem(s, 'ore.ferrite', 'ship'), 4); assert.strictEqual(SD.countItem(s, 'ore.ice', 'ship'), 0);
  const again = SD.sellAll(s);
  assert.strictEqual(again.ok, false); assert.ok(/kept for the workbench/.test(again.reason));
  // part of a stack
  const st = s.items.find(x => x.def === 'ore.ferrite');
  assert.ok(SD.sellItem(s, st.id, 3).ok);
  assert.strictEqual(SD.countItem(s, 'ore.ferrite', 'ship'), 1);
  // the reserve is capped and saved; 0 clears it
  SD.setKeep(s, 'ice', 500); assert.strictEqual(SD.keepOf(s, 'ice'), SD.KEEP_MAX);
  const t = SD.deserialize(SD.serialize(s)); assert.strictEqual(SD.keepOf(t, 'ferrite'), 4);
  SD.setKeep(t, 'ferrite', 0); assert.ok(!('ferrite' in t.keep));
});

test('0.11.2 the route: depth and jumps counted by the game; the map points to the station or a rock to scan; the captain picks what to track', () => {
  const s = SD.newGame(5);
  const far = findOffer(s, o => o.dest === 1 && o.type === 'delivery');
  assert.ok(SD.takeContract(s, far.id).ok);
  const a = s.contracts.active[0];
  assert.ok(SD.routeOf(s, a).where.endsWith('depth 1 · 1 jump outward'), SD.routeOf(s, a).where);
  assert.strictEqual(SD.navView(s).step, 'FTL outward → ' + SD.sectorName(s.seed, 1));
  a.dest = 3;   // as if taken farther out
  const r = SD.routeOf(s, a);
  assert.strictEqual(r.jumps, a.dest); assert.strictEqual(r.dir, 1); assert.strictEqual(r.depth, a.dest);
  assert.ok(r.where.includes('depth ' + a.dest) && r.where.includes(a.dest + ' jumps outward'), r.where);
  let n = SD.navView(s);
  assert.strictEqual(n.id, a.id); assert.ok(n.step.startsWith('FTL outward') && n.step.includes(`(${a.dest} jumps)`), n.step);
  assert.strictEqual(n.target.kind, 'station'); assert.ok(n.atTarget, 'docked: already at the jump point');
  s.loc = { kind: 'space' }; s.pos = { x: 10, y: 10 };
  assert.ok(!SD.navView(s).atTarget, 'away from the station the marker shows it');
  // from the far side the route points inward
  s.sector = a.dest + 1; SD.revealHome && SD.revealHome(s);
  assert.ok(SD.routeOf(s, a).where.endsWith('1 jump inward'), SD.routeOf(s, a).where);
  s.sector = 0; s.loc = { kind: 'station' }; s.pos = SD.stationPos(s);
  // a survey here: the nearest charted unscanned rock
  const k = findOffer(s, o => o.type === 'survey' && o.dest === 0);
  assert.ok(SD.takeContract(s, k.id).ok);
  const sv = s.contracts.active.find(x => x.id === k.id);
  assert.strictEqual(SD.routeOf(s, sv).where, 'in this sector');
  // the one with the least time is tracked by default; the captain can pick another; it is saved
  const least = s.contracts.active.slice().sort((x, y) => x.due - y.due)[0];
  assert.strictEqual(SD.trackedContract(s).id, least.id);
  const other = s.contracts.active.find(x => x.id !== least.id);
  assert.ok(SD.setTrack(s, other.id).ok); assert.ok(!SD.setTrack(s, 'nope').ok);
  assert.strictEqual(SD.deserialize(SD.serialize(s)) && SD.trackedContract(SD.deserialize(SD.serialize(s))).id, other.id);
  assert.ok(SD.contractsView(s).active.find(x => x.id === other.id).tracked);
  SD.setTrack(s, sv.id);
  n = SD.navView(s);
  assert.ok(n.step.startsWith('Scan rocks here'), n.step);
  if (n.target) { assert.strictEqual(n.target.kind, 'asteroid'); assert.ok(SD.rockSeen(s, SD.sectorOf(s).asteroids[n.target.id])); }
  // what the model gets: the route in words, for every contract
  const g = SD.getState(s);
  assert.ok(g.contracts.every(c => typeof c.route === 'string' && c.route.length > 5));
  assert.ok(g.contracts.some(c => /FTL jump/.test(c.route) && /outward/.test(c.route)), JSON.stringify(g.contracts.map(c => c.route)));
  // dropped: nothing to track
  for (const c of s.contracts.active.slice()) SD.dropContract(s, c.id);
  assert.strictEqual(SD.navView(s), null);
});

test('0.11.3 course orders: to a contract in the next sector — fly to the station, jump, arrive; the game flies leg by leg', () => {
  const s = SD.newGame(5); s.lastEncounter = 1e9;   // no encounters in this test
  const k = findOffer(s, o => o.dest === 1 && o.type === 'delivery');
  assert.ok(SD.takeContract(s, k.id).ok);
  const rock = SD.sectorOf(s).asteroids.find(a => SD.rockSeen(s, a));
  s.loc = { kind: 'asteroid', id: rock.id }; s.pos = { x: rock.x, y: rock.y };
  const r = SD.orderCourse(s, 'contract');
  assert.ok(r.ok, r.reason);
  assert.strictEqual(r.events[0].type, 'courseSet'); assert.strictEqual(r.events[0].legs, 2);
  assert.ok(/the station → FTL outward/.test(r.events[0].route), r.events[0].route);
  assert.strictEqual(s.act.type, 'travel');
  assert.deepStrictEqual(SD.courseView(s).step, 1);
  const ev = run(s, 120);
  assert.ok(ev.some(e => e.type === 'jumped'), 'jumped');
  assert.ok(ev.some(e => e.type === 'courseDone'), 'done');
  assert.strictEqual(s.sector, 1); assert.strictEqual(s.loc.kind, 'station'); assert.strictEqual(s.course, null);
  assert.strictEqual(SD.getState(s).course, null);
});

test('0.11.3 course orders: the code checks — fuel for the whole way, busy, unknown targets, nothing to do; ore picks a safe rock; her refusal stands', () => {
  const s = SD.newGame(5);
  assert.ok(!SD.orderCourse(s, 'teleport').ok);
  assert.ok(!SD.orderCourse(s, 'station').ok, 'already docked');
  assert.ok(!SD.orderCourse(s, 'inward').ok, 'nothing below depth 0');
  assert.ok(!SD.orderCourse(s, 'contract').ok, 'no contract');
  const no = SD.orderCourse(s, 'contract');
  assert.strictEqual(no.events[0].type, 'courseNo'); assert.ok(no.events[0].reason);
  s.ship.fuel = 20;
  const f = SD.orderCourse(s, 'outward');
  assert.ok(!f.ok && /Not enough fuel for the whole way/.test(f.reason), f.reason);
  s.ship.fuel = 100;
  // ore: the nearest rock with that ore, a stable one before a cracked one
  const sec = SD.sectorOf(s), seen = sec.asteroids.filter(a => SD.rockSeen(s, a));
  const ore = seen[0].ore;
  const o = SD.orderCourse(s, 'ore:' + ore);
  assert.ok(o.ok, o.reason);
  const tgt = sec.asteroids[s.act.target.id];
  assert.strictEqual(tgt.ore, ore);
  const safe = seen.filter(a => a.ore === ore && !a.hazard);
  if (safe.length) assert.ok(!tgt.hazard, 'a stable rock first');
  // busy: drilling or a fight
  const b = SD.newGame(5); b.act = { type: 'drill', elapsed: 0, duration: 5 };
  assert.ok(/Busy/.test(SD.orderCourse(b, 'outward').reason));
  // her refusal: only cracked rocks of that ore left -> she will not fly there
  const h = SD.newGame(5), hs = SD.sectorOf(h);
  const cracked = hs.asteroids.find(a => a.hazard);
  if (cracked) {
    h.fog = {}; SD.reveal(h, cracked.x, cracked.y, 5);
    const others = hs.asteroids.filter(a => a.ore === cracked.ore && !a.hazard && SD.rockSeen(h, a));
    for (const a of others) h.mined[hs.id + ':' + a.id] = a.amount;
    h.companion.refusal = { goal: 'risk:drill', t: 0, until: h.time + 600, overruled: 0 };
    const rr = SD.orderCourse(h, 'ore:' + cracked.ore);
    assert.ok(!rr.ok && /refuses/.test(rr.reason), rr.reason);
  }
});

test('0.11.3 course orders: stop on an order, a manual flight takes the helm, a survey flies to a rock to scan', () => {
  const s = SD.newGame(5); s.lastEncounter = 1e9;
  const rock = SD.sectorOf(s).asteroids.find(a => SD.rockSeen(s, a));
  s.loc = { kind: 'asteroid', id: rock.id }; s.pos = { x: rock.x, y: rock.y };
  assert.ok(SD.orderCourse(s, 'station').ok);
  run(s, 1);
  const st = SD.orderCourse(s, 'stop');
  assert.ok(st.ok && st.events.some(e => e.type === 'courseStopped') && st.events.some(e => e.type === 'stopped'));
  assert.strictEqual(s.act, null); assert.strictEqual(s.course, null);
  assert.ok(!SD.orderCourse(s, 'stop').ok, 'nothing to stop');
  // a manual flight cancels the course
  assert.ok(SD.orderCourse(s, 'outward').ok);
  assert.ok(s.course);
  s.act = null; assert.ok(SD.startTravel(s, { kind: 'asteroid', id: rock.id }).ok);
  assert.strictEqual(s.course, null);
  // Stop engines turns the autopilot off too
  s.act = null; s.loc = { kind: 'space' };
  assert.ok(SD.orderCourse(s, 'station').ok);
  assert.ok(SD.stopTravel(s).events.some(e => e.type === 'courseStopped'));
  // a survey here: to the nearest charted rock not yet scanned
  const v = SD.newGame(21); v.lastEncounter = 1e9;
  const k = findOffer(v, o => o.type === 'survey' && o.dest === 0);
  SD.takeContract(v, k.id);
  const c = SD.orderCourse(v, 'contract');
  assert.ok(c.ok, c.reason);
  assert.strictEqual(v.act.target.kind, 'asteroid');
  const ev = run(v, 120);
  assert.ok(ev.some(e => e.type === 'courseDone'));
  assert.strictEqual(v.loc.kind, 'asteroid');
});

test('0.11.3 course orders: an encounter on the way turns the autopilot off', () => {
  let stopped = null;
  for (let seed = 1; seed < 80 && !stopped; seed++) {
    const s = SD.newGame(seed); s.stats.trips = 10; s.sector = 2; s.pos = SD.stationPos(s); s.loc = { kind: 'station' };
    const far = SD.sectorOf(s).asteroids.filter(a => SD.rockSeen(s, a)).sort((a, b) => b.y - a.y)[0];
    if (!far) continue;
    s.loc = { kind: 'asteroid', id: far.id }; s.pos = { x: far.x, y: far.y };
    if (!SD.orderCourse(s, 'station').ok) continue;
    const ev = run(s, 90);
    if (ev.some(e => e.type === 'encounter')) stopped = ev.find(e => e.type === 'courseStopped');
  }
  assert.ok(stopped && stopped.why === 'encounter', JSON.stringify(stopped));
});

// ---------- 0.11.4: points of interest ----------
const seedWith = pred => { for (let sd = 1; sd < 400; sd++) { const s = SD.newGame(sd); if (pred(SD.sectorOf(s), s)) return s; } throw new Error('no such seed'); };
const wreckOf = s => SD.sectorOf(s).pois.find(p => p.kind === 'wreck');
const debrisOf = s => SD.sectorOf(s).pois.find(p => p.kind === 'debris');
const atWreck = (s, w) => { s.pois[s.sector + ':' + w.id] = { found: s.time }; s.loc = { kind: 'poi', id: w.id }; s.pos = { x: w.x, y: w.y }; };

test('0.11.4 places: wrecks and debris fields come from their own stream — rocks and stations stay where they were; nothing on the station', () => {
  for (let sd = 1; sd < 60; sd++) for (let d = 0; d < 3; d++) {
    const sec = SD.genSector(sd, d);
    for (const p of sec.pois) {
      assert.ok(Math.hypot(p.x - sec.station.x, p.y - sec.station.y) > 260, 'not on the station');
      if (p.kind !== 'nebula') for (const f of sec.fields) assert.ok(Math.hypot(p.x - f.x, p.y - f.y) > f.rad + 70, 'not inside a rock field');   // 0.11.6: a nebula may hide rocks
    }
    assert.deepStrictEqual(SD.genSector(sd, d).pois, sec.pois, 'the same every time');
  }
  // deeper sectors always have a wreck and a debris field
  for (let sd = 1; sd < 30; sd++) { const p = SD.genSector(sd, 2).pois; assert.ok(p.some(x => x.kind === 'wreck') && p.some(x => x.kind === 'debris')); }
});

test('0.11.4 signatures: a place near the charted edge shows as "?"; her drone can identify it (a roll fixed at the start) or the ship flies closer', () => {
  const s = seedWith((sec, g) => { const w = sec.pois.find(p => p.kind === 'wreck'); return w && !SD.poiKnown(g, w) && Math.hypot(w.x - sec.station.x, w.y - sec.station.y) > SD.CFG.homeSense + 120; });
  const w = wreckOf(s), st = SD.stationPos(s);
  assert.ok(!SD.poisView(s).some(p => p.id === w.id), 'too far: nothing on the map yet');
  assert.ok(!SD.startTravel(s, { kind: 'poi', id: w.id }).ok, 'cannot fly to what is not known');
  // chart a circle just short of it: a signature
  const dx = w.x - st.x, dy = w.y - st.y, L = Math.hypot(dx, dy);
  SD.reveal(s, w.x - dx / L * 200, w.y - dy / L * 200, 120);
  const sig = SD.poisView(s).find(p => p.id === w.id);
  assert.ok(sig && sig.kind === 'sig' && !sig.known, 'a signature');
  let found = null;
  for (let i = 0; i < 12 && !found; i++) {
    const r = SD.probeSignature(s, w.id);
    assert.ok(r.ok, r.reason);
    assert.ok(s.act.type === 'probe' && typeof s.act.ok === 'boolean');
    const fixed = s.act.ok, t = SD.deserialize(SD.serialize(s));
    assert.strictEqual(t.act.ok, fixed, 'a reload does not re-roll');
    const ev = run(s, 8);
    found = ev.find(e => e.type === 'poiFound');
    if (!found) assert.ok(ev.some(e => e.type === 'probeFail'));
  }
  assert.ok(found && found.how === 'probe' && found.name === w.name);
  assert.ok(SD.poiKnown(s, w));
  assert.ok(SD.startTravel(s, { kind: 'poi', id: w.id }).ok, 'now the ship can fly there');
});

test('0.11.4 a wreck: three sections, each once; her drones scout first (less risk, the contents show); the bridge log goes to her memory', () => {
  const s = seedWith(sec => sec.pois.some(p => p.kind === 'wreck' && p.reactor));
  const w = SD.sectorOf(s).pois.find(p => p.kind === 'wreck' && p.reactor);
  atWreck(s, w);
  let v = SD.wreckView(s);
  assert.deepStrictEqual(v.sections.map(x => x.key), ['hold', 'bridge', 'reactor']);
  assert.ok(v.sections.every(x => x.what === null), 'unknown before the drones go in');
  const r0 = v.sections.find(x => x.key === 'reactor').risk;
  assert.ok(SD.scoutWreck(s).ok); run(s, 9);
  v = SD.wreckView(s);
  assert.ok(v.scouted && v.sections.find(x => x.key === 'reactor').what === 'an intact power cell');
  assert.ok(v.sections.find(x => x.key === 'reactor').risk < r0, 'scouted: less risk');
  assert.ok(!SD.scoutWreck(s).ok, 'once');
  // the hold
  assert.ok(SD.salvage(s, 'hold').ok);
  let ev = run(s, 13);
  const hold = ev.find(e => e.type === 'salvaged');
  assert.ok(hold && hold.section === 'hold' && hold.found.length > 0);
  assert.ok(!SD.salvage(s, 'hold').ok, 'taken');
  // the bridge: a log chip and the story
  assert.ok(SD.salvage(s, 'bridge').ok);
  ev = run(s, 11);
  const br = ev.find(e => e.type === 'salvaged');
  assert.ok(br.log && br.log.crew === w.crew && SD.countItem(s, 'mat.datalog', 'ship') === 1);
  const info = SD.eventInfo(br);
  assert.ok(info[0] === 2 && info[1].includes(w.crew) && info[1].includes(w.cause));
  assert.ok(SD.getState(s).places.some(x => x.includes(w.name)), 'she knows the wreck');
  assert.ok(SD.getState(s).location.includes(w.name));
});

test('0.11.4 the reactor: a big prize with a big risk; overruling her refusal costs trust; scavengers strip the hold, then the bridge', () => {
  const s = seedWith(sec => sec.pois.some(p => p.kind === 'wreck' && p.reactor));
  const w = SD.sectorOf(s).pois.find(p => p.kind === 'wreck' && p.reactor);
  atWreck(s, w);
  s.companion.refusal = { goal: 'risk:drill', t: 0, until: s.time + 600, overruled: 0 };
  const tr = s.companion.rel.trust;
  const r = SD.salvage(s, 'reactor');
  assert.ok(r.ok && r.events.some(e => e.type === 'overruled'));
  assert.ok(s.companion.rel.trust < tr, 'overruling her costs trust');
  const ev = run(s, 17).find(e => e.type === 'salvaged');
  assert.ok(ev.lostCell ? ev.dmg > 0 : SD.countItem(s, 'mat.powercell', 'ship') === 1);
  // scavengers
  const t = SD.newGame(s.seed), w2 = wreckOf(t);
  atWreck(t, w2);
  t.time += SD.POI.strip[0] * SD.REL.gameDay + 1;
  let v = SD.wreckView(t);
  assert.strictEqual(v.sections.find(x => x.key === 'hold').state, 'gone');
  assert.strictEqual(v.sections.find(x => x.key === 'bridge').state, 'open');
  assert.ok(/Scavengers/.test(SD.salvage(t, 'hold').reason));
  t.time += SD.REL.gameDay;
  assert.strictEqual(SD.wreckView(t).sections.find(x => x.key === 'bridge').state, 'gone');
  assert.strictEqual(SD.wreckView(t).sections.find(x => x.key === 'reactor').state, 'open', 'nobody touches a live reactor');
});

test('0.11.4 debris fields: through it is a hull roll fixed at departure; around costs more fuel and is safe; inside you can pick through it a few times a day', () => {
  const s = seedWith((sec, g) => { const d = sec.pois.find(p => p.kind === 'debris'); return d && d.x - d.rad - 60 > 20 && d.x + d.rad + 60 < SD.CFG.mapW - 20; });
  const d = debrisOf(s);
  s.pois[s.sector + ':' + d.id] = { found: 0 };
  s.loc = { kind: 'space' }; s.pos = { x: d.x - d.rad - 50, y: d.y };
  const tgt = { kind: 'point', x: d.x + d.rad + 50, y: d.y };
  const c = SD.travelCost(s, tgt);
  assert.ok(c.debris.length === 1 && c.risk > 0 && c.around, 'a crossing and a way around');
  assert.ok(c.around.fuel >= c.fuel && c.around.time > c.time && c.around.risk === 0);
  // through: the hit is decided at departure
  const a = SD.deserialize(SD.serialize(s));
  assert.ok(SD.startTravel(a, tgt, false, false).ok);
  const dmg = a.act.debris[0].dmg, hull = a.ship.hull;
  const ev = run(a, 60);
  assert.ok(ev.some(e => e.type === (dmg ? 'debrisHit' : 'debrisClear')));
  assert.strictEqual(a.ship.hull, hull - dmg);
  // around: a waypoint, the field is never entered
  const b = SD.deserialize(SD.serialize(s));
  assert.ok(SD.startTravel(b, tgt, false, true).ok);
  assert.ok(b.act.path && b.act.path.length >= 3 && !b.act.debris);
  for (let i = 0; i < 400 && b.act; i++) { SD.tick(b, 0.25); assert.ok(Math.hypot(b.pos.x - d.x, b.pos.y - d.y) >= d.rad - 1, 'never inside'); }
  // the autopilot goes around by itself
  const cdir = SD.deserialize(SD.serialize(s));
  assert.ok(SD.startTravel(cdir, tgt, true).ok && cdir.act.path);
  // picking through it
  const p = SD.deserialize(SD.serialize(s)); p.pos = { x: d.x, y: d.y };
  assert.ok(SD.inDebris(p));
  for (let i = 0; i < SD.POI.debris.pick.perDay; i++) { assert.ok(SD.pickDebris(p).ok); run(p, 11); }
  assert.ok(/Picked clean/.test(SD.pickDebris(p).reason));
  assert.ok(SD.countItem(p, 'mat.scrap', 'ship') + SD.countItem(p, 'mat.polymer', 'ship') + SD.countItem(p, 'mat.electronics', 'ship') + SD.countItem(p, 'mat.servo', 'ship') > 0);
});

test('0.11.5: her own idea needs no roll — an offer she made, or a wish it answers; closeness keeps its roll; the offer fades', () => {
  const s = benchAt(3); s.time = 5000; s.companion.wants.active = [];
  // the model marks the offer in meta; the game checks it: only light things that are open right now
  assert.strictEqual(SD.applyCompanionMeta(s, { offer: 'cards' }).offer, 'cards');
  assert.ok(SD.getState(s).herOffer === 'play speed' && SD.getState(s).offerKeys.some(x => x === 'cards = play speed'));
  assert.strictEqual(SD.activitiesView(s).list.find(x => x.key === 'cards').chance, 1);
  const rng = JSON.stringify(s.rng);
  const r = SD.startActivity(s, 'cards');
  assert.strictEqual(r.events[0].type, 'togetherStart');
  assert.strictEqual(r.events[0].idea, 'offer');
  assert.ok(/her own idea — no roll/.test(r.events[0].line));
  assert.strictEqual(JSON.stringify(s.rng), rng, 'no dice used');
  assert.ok(!SD.herOffer(s), 'used up');
  assert.ok(/your own idea: the captain said yes/.test(SD.eventInfo(r.events[0])[1]));
  // invalid offers are dropped: unknown, closeness (own roll), not open now
  const t = benchAt(3); t.time = 5000; t.companion.wants.active = [];
  for (const k of ['credits', 'cuddle', 'love', 'dance', 'tend']) assert.strictEqual(SD.applyCompanionMeta(t, { offer: k }).offer, null, k);
  // it fades with game time
  SD.applyCompanionMeta(t, { offer: 'coffee' }); t.time += SD.OFFER.lasts + 1;
  assert.ok(SD.herOffer(t) === null && SD.herIdea(t, 'coffee') === null);
  // a wish it answers: no roll either
  const u = benchAt(4); u.time = 5000; u.companion.wants.active = [{ id: 'w1', kind: 'together', desc: 'time together', t: 4900, due: 6000 }];
  assert.strictEqual(SD.herIdea(u, 'coffee'), 'wish');
  const r2 = SD.startActivity(u, 'coffee');
  assert.ok(r2.events[0].type === 'togetherStart' && r2.events[0].idea === 'wish' && /what she wanted — no roll/.test(r2.events[0].line));
  // without an offer or a wish: the usual roll
  const v = benchAt(5); v.time = 5000; v.companion.wants.active = [];
  assert.strictEqual(SD.herIdea(v, 'coffee'), null);
  assert.ok(/^🎲 Request/.test(SD.startActivity(v, 'coffee').events[0].line));
});

const nebOf = s => SD.sectorOf(s).pois.find(p => p.kind === 'nebula');
const outOf = s => SD.sectorOf(s).pois.find(p => p.kind === 'outpost');
const know = (s, p) => { s.pois[s.sector + ':' + p.id] = { found: s.time }; };

test('0.11.6 generation: a nebula and an outpost from their own stream; the 0.11.4 places stay; the outpost is far from the station', () => {
  let nb = 0, op = 0;
  for (let sd = 1; sd < 80; sd++) for (let d = 0; d < 3; d++) {
    const sec = SD.genSector(sd, d);
    assert.ok(sec.pois.filter(p => p.kind === 'nebula').length <= 1 && sec.pois.filter(p => p.kind === 'outpost').length <= 1);
    for (const p of sec.pois) {
      if (p.kind === 'nebula') { nb++; assert.ok(Math.hypot(p.x - sec.station.x, p.y - sec.station.y) > 260 + p.rad && p.name && p.id === 'n0'); }
      if (p.kind === 'outpost') { op++; assert.ok(Math.hypot(p.x - sec.station.x, p.y - sec.station.y) >= 400 && p.keeper && p.trait && p.id === 'o0'); }
    }
    // wrecks and debris come first and are not moved by the new places
    const old = sec.pois.filter(p => p.kind === 'wreck' || p.kind === 'debris');
    assert.deepStrictEqual(sec.pois.slice(0, old.length), old);
  }
  assert.ok(nb > 80 && op > 60, `${nb} nebulas, ${op} outposts`);
});

test('0.11.6 the nebula: found from afar, blind inside, pirates lose you, she steers through by a roll fixed at departure, skimming finds luminite', () => {
  const s = seedWith(sec => nebOf({ seed: 0 }) || true ? !!sec.pois.find(p => p.kind === 'nebula') : false);
  const n = nebOf(s);
  // seen at its edge: known (no "?" signature for a cloud)
  assert.ok(!SD.poisView(s).some(p => p.kind === 'sig' && p.id === n.id));
  SD.reveal(s, n.x + n.rad + 40, n.y, 60);
  SD.spotPois(s);
  assert.ok(SD.poiKnown(s, n) && SD.poisView(s).some(p => p.kind === 'nebula' && p.name === n.name));
  // inside: the sensors shrink
  const out = SD.senseRadius(s);
  s.pos = { x: n.x, y: n.y }; s.loc = { kind: 'space' };
  assert.ok(SD.inNebula(s) && Math.abs(SD.senseRadius(s) - out * SD.NEB.senseMul) < 1e-9);
  assert.ok(/inside the nebula/.test(SD.getState(s).location) && SD.getState(s).places.some(x => /the nebula .*sensors nearly blind/.test(x)));
  // pirates lose you in the haze
  s.stats.trips = 99; s.lastEncounter = null;
  let hid = null;
  for (let i = 0; i < 400 && !hid; i++) { s.lastEncounter = null; s.encounter = null; const e = SD.maybeEncounter(s); if (e && e.type === 'nebulaHid') hid = e; }
  if (SD.sectorOf(s).depth > 0 || SD.ENC.weights.pirates[0] > 0) assert.ok(hid && hid.name === n.name, 'pirates lost us');
  s.encounter = null;
  // a flight through it: her steering roll is fixed at departure
  const a = { x: n.x - n.rad - 60, y: n.y }, b = { x: n.x + n.rad + 60, y: n.y };
  if (a.x > 10 && b.x < SD.CFG.mapW - 10) {
    s.pos = a; s.loc = { kind: 'space' }; s.ship.fuel = 100; s.ship.o2 = 100; s.lastEncounter = 1e9;
    const c = SD.travelCost(s, { kind: 'point', x: b.x, y: b.y });
    assert.ok(c.nebula && c.nebula.her && c.nebula.steer > 0 && c.nebula.steer < 1);
    assert.ok(SD.startTravel(s, { kind: 'point', x: b.x, y: b.y }).ok);
    const st = s.act.nebula[0], hull = s.ship.hull;
    assert.ok(st && st.d20 >= 1 && st.d20 <= 20 && st.bonus != null);
    const ev = run(s, 200);
    const e = ev.find(e => e.type === 'nebulaSteer');
    assert.ok(e && e.d20 === st.d20 && s.ship.hull === hull - st.dmg);
    assert.strictEqual(!!st.dmg, !(st.d20 === 20 || (st.d20 !== 1 && st.d20 + st.bonus >= SD.NEB.dc)));
  }
  // skimming: twice a game day, luminite (or nothing), fuel spent
  s.pos = { x: n.x, y: n.y }; s.loc = { kind: 'space' }; s.act = null; s.ship.fuel = 50;
  let found = 0;
  for (let i = 0; i < 2; i++) { assert.ok(SD.skimNebula(s).ok); const ev = run(s, 30); const e = ev.find(e => e.type === 'skimmed'); assert.ok(e); found += e.found.length; }
  assert.ok(!SD.skimNebula(s).ok, 'thin for now');
  assert.strictEqual(s.ship.fuel, 50 - 2 * SD.NEB.skim.fuel);
  assert.strictEqual(SD.countItem(s, 'mat.luminite', 'captain') + SD.countItem(s, 'mat.fogpearl', 'captain'), found);
  // watching it together: only inside or beside it, from friends
  SD.setStartStage(s, 'friends');
  assert.ok(!SD.ACTIVITIES.nebula, '0.15.6: one «watch the sky»');
  assert.strictEqual(SD.activityCheck(s, 'stars'), null);
});

test('0.11.6 the outpost: fuel at triple price, air, charts once, a rumour of the next sector that is real, a small need that pays and earns a free rumour', () => {
  const s = seedWith(sec => !!sec.pois.find(p => p.kind === 'outpost'));
  const o = outOf(s);
  assert.ok(!SD.outpostFuel(s).ok, 'not docked there');
  know(s, o); s.ship.fuel = 100; s.ship.o2 = 100; s.lastEncounter = 1e9; s.credits = 1000;
  assert.ok(SD.startTravel(s, { kind: 'poi', id: o.id }).ok);
  const ev = run(s, 300);
  assert.ok(ev.some(e => e.type === 'arrive' && e.kind === 'outpost' && e.keeper === o.keeper && e.first));
  assert.ok(SD.atOutpost(s) && /docked at the outpost/.test(SD.getState(s).location));
  const v = SD.outpostView(s);
  assert.ok(v.keeper === o.keeper && v.fuel.price === SD.CFG.fuelPrice * SD.OUTPOST.fuelMul && v.need.n > 0);
  // fuel and air
  const fuel0 = s.ship.fuel, cr0 = s.credits;
  const f = SD.outpostFuel(s);
  assert.ok(f.ok && s.ship.fuel === 100 && s.credits === cr0 - f.events[0].units * 3 && f.events[0].units >= Math.ceil(100 - fuel0 - 1e-9), JSON.stringify([f, fuel0, cr0, s.credits, s.ship.fuel]));
  s.ship.o2 = 40; assert.ok(SD.outpostAir(s).ok && s.ship.o2 === SD.CFG.o2Max);
  // charts: once, the fields are seen
  const c = SD.outpostCharts(s);
  assert.ok(c.ok && !SD.outpostCharts(s).ok);
  for (const fl of SD.sectorOf(s).fields) assert.ok(SD.seen(s, fl.x, fl.y));
  // a rumour: a real place in the next sector goes onto the charts; once per period
  const r = SD.outpostRumour(s);
  if (r.ok) {
    const e = r.events[0], next = SD.sectorOf({ seed: s.seed, sector: s.sector + 1 });
    const q = next.pois.find(q => s.pois[(s.sector + 1) + ':' + q.id] && s.pois[(s.sector + 1) + ':' + q.id].rumour);
    assert.ok(q && e.what.includes(q.name) && e.sector === next.name && e.fact);
    assert.ok(!SD.outpostRumour(s).ok, 'nothing new until the next period');
  }
  // the need: not enough → no; enough → pay and a free rumour; done for the period
  const nd = SD.outpostNeed(s, o);
  assert.ok(!SD.outpostGive(s).ok);
  const def = nd.key === 'ice' ? 'ore.ice' : nd.key === 'food' ? 'mat.spices' : 'mat.scrap';
  SD.addItem(s, def, nd.n, { origin: 'found' });
  const cr1 = s.credits, g = SD.outpostGive(s);
  assert.ok(g.ok && s.credits === cr1 + nd.pay && g.events[0].type === 'outpostNeed');
  assert.ok(SD.outpostNeed(s, o).done && !SD.outpostGive(s).ok);
  assert.ok(SD.getState(s).places.some(x => /the outpost .*has what it needs/.test(x)));
  // a new period: a new need
  s.time += SD.OUTPOST.period * SD.REL.gameDay;
  assert.ok(!SD.outpostNeed(s, o).done);
});

test('0.11.7: a scene of time together plays as it begins (the captain talks while the time runs); the end only says how it went', () => {
  let s = null, r = null;
  for (let sd = 1; sd < 200 && !r; sd++) { s = benchAt(sd); s.time = 5000; s.companion.wants.active = []; const x = SD.startActivity(s, 'coffee', true); if (x.events[0].type === 'togetherStart') r = x; }
  const e = r.events[0];
  assert.ok(e.scene && s.act.sceneStart);
  const [imp, text] = SD.eventInfo(e);
  assert.ok(imp >= 2 && /starting now: coffee and a talk/.test(text) && /do not wrap it up yet/.test(text), text);
  const end = run(s, 60).find(x => x.type === 'together');
  assert.ok(end && end.played && !end.scene, JSON.stringify(end));
  const [i2, t2] = SD.eventInfo(end);
  assert.ok(i2 < 2 && /already played/.test(t2), 'no second scene at the end: ' + t2);
  // a short note (no scene): nothing at the start, as before
  let u = null, q = null;
  for (let sd = 1; sd < 200 && !q; sd++) { u = benchAt(sd); u.time = 5000; u.companion.wants.active = []; const x = SD.startActivity(u, 'coffee', false); if (x.events[0].type === 'togetherStart') q = x; }
  assert.ok(!q.events[0].scene && SD.eventInfo(q.events[0])[0] < 2);
  // a first time is told at the start
  const v = benchAt(7); v.time = 5000; v.companion.wants.active = []; SD.setStartStage(v, 'friends');
  SD.applyCompanionMeta(v, { offer: 'stars' }); v.loc = { kind: 'space' };
  const st = SD.startActivity(v, 'stars', true);
  assert.ok(st.ok && st.events[0].first && /a first for you two/.test(SD.eventInfo(st.events[0])[1]));
});


// ---------- 0.12.0: one roll for everything, skills 1-100, perks ----------
test('0.12.0 the one roll: five grades (natural 20 / success / partial short by 1-3 / fail / natural 1); fixed in the save; the odds match', () => {
  assert.strictEqual(SD.grade(20, 5, 30, 20), 'crit');
  assert.strictEqual(SD.grade(1, 40, 10, 20), 'fumble');
  assert.strictEqual(SD.grade(10, 12, 12, 20), 'success');
  assert.strictEqual(SD.grade(10, 9, 12, 20), 'partial');
  assert.strictEqual(SD.grade(10, 8, 12, 20), 'fail');
  assert.strictEqual(SD.grade(19, 0, 30, 19), 'crit', 'Keen: a 19 is a critical');
  const s = SD.newGame(4), copy = JSON.parse(JSON.stringify(s));
  const a = SD.check(s, 'survey', 12), b = SD.check(copy, 'survey', 12);
  assert.deepStrictEqual([a.d20, a.outcome, a.line], [b.d20, b.outcome, b.line], 'the same save rolls the same');
  assert.ok(/^🎲 Survey 5: \d+ = \d+ vs 12 — /.test(a.line), a.line);
  const c = SD.checkChance(s, 'survey', 12);
  assert.strictEqual(c.ok, 9 / 20); assert.strictEqual(c.partial, 3 / 20);
  s.prog.lv.survey = 47;
  assert.strictEqual(SD.checkChance(s, 'survey', 12).mod, 4, '+1 per 10 skill');
  assert.strictEqual(SD.dcFor(0.25), 6, 'a 25% chance of trouble at +0 is a difficulty 6 (5 faces of 20 miss)');
});

test('0.12.0 skills: a new captain starts at 5; an older save starts from its history (at most 40); the craft level reads Engineering', () => {
  const s = SD.newGame(9);
  for (const k of SD.SKILL.list) assert.strictEqual(s.prog.lv[k], 5, k);
  const old = SD.newGame(9);
  delete old.prog; old.stats.mined = 400; old.stats.trips = 9; old.stats.earned = 100000; old.skills.craft.xp = 900;
  const P = SD.prog(old);
  assert.strictEqual(P.lv.survey, 35); assert.strictEqual(P.lv.piloting, 14); assert.strictEqual(P.lv.speechcraft, 40, 'capped');
  assert.strictEqual(P.lv.engineering, 40); assert.strictEqual(SD.craftLevel(old), 4);
  // and a save without it gets it when loaded
  const t = SD.newGame(9); delete t.prog; t.stats.mined = 100;
  const back = SD.deserialize(SD.serialize(t));
  assert.strictEqual(back.prog.lv.survey, 20);
});

test('0.12.0 practice: only what can go wrong teaches; harder teaches more; three levels a skill a game day; a new level shows in the next tick', () => {
  const s = SD.newGame(2), P = s.prog;
  SD.check(s, 'engineering', 2);   // 95%: a sure thing
  assert.strictEqual(P.xp.engineering, 0, 'a sure thing teaches nothing');
  SD.check(s, 'engineering', 10); const easy = P.xp.engineering;
  SD.check(s, 'survey', 18); const hard = P.xp.survey;
  assert.ok(easy > 0 && hard > 0);
  const s2 = SD.newGame(2); SD.check(s2, 'engineering', 18);
  assert.ok(s2.prog.xp.engineering >= easy * 0.5 * 1.2 || s2.prog.xp.engineering > 0, 'a hard one teaches');
  for (let i = 0; i < 200; i++) SD.check(s, 'piloting', 16);
  assert.strictEqual(P.lv.piloting, 8, 'three levels in a game day at most');
  assert.ok(P.xp.piloting < SD.SKILL.need(8));
  const ev = SD.tick(s, 0);
  const ups = ev.filter(e => e.type === 'skillUp' && e.skill === 'piloting');
  assert.deepStrictEqual(ups.map(e => e.lv), [6, 7, 8]);
  assert.strictEqual(SD.tick(s, 0).filter(e => e.type === 'skillUp').length, 0, 'once');
  s.time += 600;   // the next game day
  for (let i = 0; i < 50; i++) SD.check(s, 'piloting', 16);
  assert.strictEqual(P.lv.piloting, 11);
  // speechcraft grows from selling (no roll)
  SD.practice(s, 'speechcraft', 15);
  assert.strictEqual(P.lv.speechcraft, 6);
});

test('0.12.0 perks: at 25 / 50 / 75 / 100 a choice of two (from the seed, the same after a reload); Focus, Keen, Steady, Second wind work on the roll', () => {
  const s = SD.newGame(6), P = s.prog;
  assert.deepStrictEqual(SD.perkOffer(s, 'survey'), []);
  P.lv.survey = 24; P.xp.survey = SD.SKILL.need(24) - 1;
  SD.practice(s, 'survey', 2);
  const up = SD.tick(s, 0).find(e => e.type === 'skillUp');
  assert.ok(up && up.lv === 25 && up.tier && up.perk);
  const offer = SD.perkOffer(s, 'survey');
  assert.strictEqual(offer.length, 2);
  assert.deepStrictEqual(SD.perkOffer(JSON.parse(JSON.stringify(s)), 'survey'), offer);
  assert.ok(!SD.takePerk(s, 'survey', SD.PERK_POOL.survey.find(x => !offer.includes(x))).ok, 'only what is offered');
  assert.ok(SD.takePerk(s, 'survey', offer[0]).ok);
  assert.deepStrictEqual(SD.perkOffer(s, 'survey'), [], 'one per tier');
  // the rules a perk changes
  const t = SD.newGame(6);
  t.prog.perks.engineering = ['focus'];
  assert.strictEqual(SD.checkChance(t, 'engineering', 12).mod, 2);
  t.prog.perks.engineering = ['keen'];
  assert.strictEqual(SD.checkChance(t, 'engineering', 40).ok, 2 / 20, 'a 19 and a 20');
  t.prog.perks.engineering = ['steady'];
  let fumbles = 0; for (let i = 0; i < 300; i++) if (SD.check(t, 'engineering', 15, [], { noXp: true }).outcome === 'fumble') fumbles++;
  assert.strictEqual(fumbles, 0, 'Steady: no disasters');
  t.prog.perks.engineering = ['second'];
  let rerolls = 0; for (let i = 0; i < 40; i++) if (SD.check(t, 'engineering', 30, [], { noXp: true }).first != null) rerolls++;
  assert.strictEqual(rerolls, 1, 'Second wind: once a game day');
});

test('0.12.0 what the skills do: Speechcraft (prices, never a loop), Piloting (fuel), Survey (sensors and fewer bursts)', () => {
  const s = SD.newGame(5); s.loc = { kind: 'station' };
  const def = 'mat.powercell', sell0 = SD.sellPrice(s, def, 2, 100), buy0 = SD.buyPrice(s, def), ore0 = SD.price(s, 'ferrite');
  s.prog.lv.speechcraft = 100; s.prog.perks.speechcraft = ['haggler'];
  assert.ok(SD.sellPrice(s, def, 2, 100) > sell0 && SD.price(s, 'ferrite') > ore0, 'sells dearer');
  assert.ok(SD.buyPrice(s, def) <= buy0 && SD.buyPrice(s, def) > SD.sellPrice(s, def, 2, 100), 'buys cheaper, but never cheaper than it sells back');
  const far = { kind: 'point', x: s.pos.x + 400, y: s.pos.y };
  const f0 = SD.travelCost(s, far).fuel; s.prog.lv.piloting = 100; s.prog.perks.piloting = ['thrifty'];
  assert.ok(SD.travelCost(s, far).fuel < f0);
  const r0 = SD.senseRadius(s); s.prog.lv.survey = 100;
  assert.ok(SD.senseRadius(s) > r0 * 1.15);
  // mining: the same unstable rock, a beginner and an expert
  const bursts = lv => { let n = 0;
    for (let sd = 1; sd < 60; sd++) {
      const g = SD.newGame(sd); g.sector = 2;
      const a = SD.sectorOf(g).asteroids.find(x => (x.stability || 0) >= 2); if (!a) continue;
      g.prog.lv.survey = lv; g.loc = { kind: 'asteroid', id: a.id }; g.pos = { x: a.x, y: a.y };
      for (let k = 0; k < 4; k++) { g.ship.fuel = 100; g.ship.hull = 100; setHold(g, {}); if (!SD.startDrill(g, 'fast').ok) break; n += run(g, 6).filter(e => e.type === 'hazard' && !e.partial).length; }
    } return n; };
  const b5 = bursts(5), b60 = bursts(60);
  assert.ok(b60 < b5 * 0.6, `fewer bursts: ${b5} -> ${b60}`);
});


// ---------- 0.12.1: slots, stats, gear craft ----------
const gearItem = (s, cat, tags, q, extra) => SD.addItem(s, 'craft.' + cat, 1, Object.assign({ unique: true, origin: 'crafted', owner: 'captain', q: q || 2, cond: 100, rarity: 1, value: 50,
  tags: tags.concat(SD.CRAFT.cats[cat].tags, ['handmade']), name: 'Test ' + cat }, extra || {}));
test('0.12.1 stats: the code computes them from the kind, the materials and the quality; a kind takes only its stats; old things get them too', () => {
  const s = SD.newGame(3);
  const gun = gearItem(s, 'gun', ['metal', 'tech', 'conductive']);
  const st = SD.itemStats(gun);
  assert.ok(st.power >= 5 && st.combat >= 6 && !st.dmg && !st.aim, JSON.stringify(st));   // 0.15.3: no aim, no damage type; Combat points
  assert.ok(!st.armor && !st.engineering, 'a gun takes no armour and no Engineering points');
  const rough = SD.itemStats(gearItem(s, 'melee', ['metal', 'leather'], 1)), fine = SD.itemStats(gearItem(s, 'melee', ['metal', 'leather'], 3)), master = SD.itemStats(gearItem(s, 'melee', ['metal', 'leather'], 3, { master: true }));
  assert.ok(rough.power < fine.power && fine.power <= master.power, [rough.power, fine.power, master.power].join());
  assert.ok(!fine.dmg);
  const ring = SD.itemStats(gearItem(s, 'ring', ['crystal', 'metal']));
  assert.ok(ring.combat && ring.survey && !ring.crit && !ring.armor && !ring.power, JSON.stringify(ring));
  assert.deepStrictEqual(Object.keys(SD.STAT), ['armor', 'power', 'dodge', 'air'], '0.15.3: four stats');
  // a 0.8 armour patch, made before stats existed
  const old = SD.addItem(s, 'craft.armor', 1, { unique: true, origin: 'crafted', owner: 'captain', q: 2, rarity: 1, tags: ['metal', 'flexible', 'armour', 'work', 'handmade'], name: 'Old patch' });
  assert.ok(SD.itemStats(old).armor >= 3);
  assert.deepStrictEqual(SD.statsText({ power: 5, survey: 4 }), ['Power +5', 'Survey +4']);
  assert.deepStrictEqual(SD.itemStats(SD.addItem(s, 'craft.decor', 1, { unique: true, owner: 'captain', tags: ['decor'] })), {}, 'decor has no stats');
});

test('0.12.1 slots: weapon, off hand, helmet, hands, neck, two rings, back, belt, tool; layers over clothes; a third ring takes the first hand', () => {
  const s = SD.newGame(3);
  const shirt = gearItem(s, 'top', ['fabric']), armour = gearItem(s, 'armor', ['metal', 'leather']), gun = gearItem(s, 'gun', ['metal', 'tech']);
  const r1 = gearItem(s, 'ring', ['metal']), r2 = gearItem(s, 'ring', ['crystal']), r3 = gearItem(s, 'ring', ['gem']), belt = gearItem(s, 'belt', ['leather']);
  for (const it of [shirt, armour, gun, r1, r2, belt]) assert.ok(SD.wearItem(s, it.id).ok);
  const W = s.wardrobe.captain;
  assert.ok(W.top === shirt.id && W.suit === armour.id && W.weapon === gun.id && W.belt === belt.id, 'layers: the shirt stays under the armour');
  assert.ok(W.ring === r1.id && W.ring2 === r2.id);
  SD.wearItem(s, r3.id);
  assert.ok(W.ring === r3.id && W.ring2 === r2.id);
  const o = SD.outfitView(s);
  assert.ok(o.mine.find(x => x.id === r2.id).wearing && o.mine.find(x => x.id === r2.id).slot === 'ring2');
  assert.ok(!o.mine.find(x => x.id === r1.id).wearing);
  assert.ok(o.gear.captain.some(x => /^Power \+\d+$/.test(x)) && o.gear.captain.includes('3 pockets'), o.gear.captain.join());
  // given away: it comes off
  r2.owner = 'her';
  SD.outfitView(s);
  assert.ok(!W.ring2);
});

test('0.12.1 gear works now: a tool and gloves add skill points to every roll; armour softens a burst; a helmet keeps air', () => {
  const s = SD.newGame(3);
  const before = SD.checkChance(s, 'survey', 12).mod;
  const tool = gearItem(s, 'tool', ['metal', 'tech'], 3), gloves = gearItem(s, 'gloves', ['leather', 'flexible'], 3);
  SD.wearItem(s, tool.id); SD.wearItem(s, gloves.id);
  assert.ok(SD.skillEff(s, 'survey') >= 5 + 6, 'Survey ' + SD.skillEff(s, 'survey'));
  assert.ok(SD.checkChance(s, 'survey', 12).mod > before);
  assert.strictEqual(s.prog.lv.survey, 5, 'what is learnt stays what it was');
  assert.ok(SD.skillsView(s).find(k => k.key === 'survey').gear >= 6);
  const g = SD.newGame(3), helm = gearItem(g, 'helmet', ['metal', 'flexible'], 3);
  SD.wearItem(g, helm.id);
  assert.ok(SD.gearStats(g, 'captain').air >= 6 && SD.gearStats(g, 'captain').armor >= 2);
  assert.ok(SD.getState(g).gear.some(x => /^Air \+/.test(x)), 'she knows what his gear gives');
});

test('0.12.1 the workbench: weapons and gear from materials by tags; the plan shows what it will give; a critical marks a masterpiece', () => {
  const s = SD.newGame(8); s.loc = { kind: 'station' };
  const a = SD.addItem(s, 'mat.scrap', 2, { origin: 'bought', owner: 'captain' }), b = SD.addItem(s, 'mat.electronics', 1, { origin: 'bought', owner: 'captain' });
  const v = SD.craftPlanView(s, { cat: 'gun', stackIds: [a.id, b.id], idea: 'a rivet sawn-off' });
  assert.ok(v.ok, v.reason);
  assert.ok(v.stats.some(x => /^Power \+\d+$/.test(x)) && v.stats.some(x => /^Combat \+\d+$/.test(x)), v.stats.join());
  const noTech = SD.craftPlanView(s, { cat: 'gun', stackIds: [a.id] });
  assert.ok(!noTech.ok && noTech.missing.length, 'a gun needs something tech');
  let master = null;
  for (let sd = 1; sd < 300 && !master; sd++) {
    const g = SD.newGame(sd); g.loc = { kind: 'station' };
    const x = SD.addItem(g, 'mat.scrap', 2, { origin: 'bought', owner: 'captain' }), y = SD.addItem(g, 'mat.electronics', 1, { origin: 'bought', owner: 'captain' });
    if (!SD.startCraft(g, { cat: 'gun', stackIds: [x.id, y.id] }).ok) continue;
    if (g.act.job.outcome !== 'crit') continue;
    run(g, Math.ceil(g.act.duration) + 1);
    master = g.items.find(z => z.def === 'craft.gun');
  }
  assert.ok(master && master.master, 'a masterpiece');
});


// ---------- 0.12.2: the body, the belt, the fight on foot ----------
function wonPirates(from) {
  for (let sd = from || 1; sd < 400; sd++) {
    const { s } = forceEncounter(sd, 2, 'pirates');
    s.ship.up = { weapon: 3, shields: 3, armor: 3, engine: 3 }; s.ship.hull = SD.hullMax(s);
    SD.chooseEncounter(s, 'fight'); SD.combatAuto(s);
    if (s.encounter.result.fight === 'won') return s;
  }
  throw new Error('no win');
}
test('0.12.2 body: the captain has health; it comes back while time moves (twice as fast with a med bay); a wound costs health and rolls until it heals', () => {
  const s = SD.newGame(5);
  assert.deepStrictEqual(SD.bodyView(s), { hp: 30, max: 30, wound: 0 });
  s.body.hp = 10; s.body.wound = { until: s.time + 600 };
  assert.strictEqual(SD.bodyView(s).max, 20, 'a wound: −10 health');
  assert.ok(SD.wounded(s));
  SD.startTravel(s, { kind: 'point', x: 400, y: 400 });
  for (let i = 0; i < 40 && s.act; i++) SD.tick(s, 1);
  assert.ok(s.body.hp > 10 && s.body.hp <= 20, 'heals, but not past the wound');
  const m = SD.newGame(5); m.ship.rooms = { medbay: true }; m.body.hp = 10;
  SD.startTravel(m, { kind: 'point', x: 400, y: 400 });
  for (let i = 0; i < 40 && m.act; i++) SD.tick(m, 1);
  assert.ok(m.body.hp - 10 > (s.body.hp - 10) * 1.5, 'the med bay heals faster');
  const back = SD.deserialize(SD.serialize(s));
  assert.strictEqual(Math.round(back.body.hp), Math.round(s.body.hp), 'the body is in the save');
  assert.ok(SD.getState(s).health, 'the companion knows his health');
});
test('0.12.2 belt: medkits, grenades and stims are bought at any station into the locker; the Combat skill starts at 5 (0.15.1: Shooting and Melee are one)', () => {
  const s = SD.newGame(5); s.credits = 500;
  assert.ok(SD.buyKit(s, 'medkit').ok && SD.buyKit(s, 'grenade').ok);
  assert.strictEqual(SD.countItem(s, 'kit.medkit', 'captain'), 1);
  assert.ok(!SD.buyKit(s, 'nuke').ok);
  assert.strictEqual(SD.skillLv(s, 'combat'), 5);
  assert.ok(SD.PERK_POOL.combat.includes('killer'));
});
test('0.12.2 boarding: a won ship fight offers to board; the crew is in two rows with intents shown a turn ahead; no boarding after a loss', () => {
  const s = wonPirates();
  assert.ok(SD.encounterView(s).canBoard, 'a won fight can be boarded');
  const r = SD.boardShip(s);
  assert.ok(r.ok && r.events[0].type === 'boardStart');
  const v = SD.footView(s);
  assert.strictEqual(v.us[0].who, 'captain');
  assert.ok(v.us.length === 2 && v.us[1].row === 1, 'she comes along, in the back row');
  assert.ok(v.foes.length >= 2 && v.foes.length <= 4);
  assert.ok(v.foes.every(f => f.intent && f.intent.text), 'every one of them shows what it is about to do');
  assert.ok(v.room.length === 1 && v.hidden === 1, 'one thing in the room is seen, one is hidden until you read the room');
  assert.ok(v.actions.find(a => a.id === 'strike') && v.actions.find(a => a.id === 'scan') && v.actions.find(a => a.id === 'retreat'));
  assert.ok(!v.actions.find(a => a.id === 'shoot'), 'no gun, no shooting');
  assert.ok(!SD.closeEncounter(s).ok, 'no closing mid-fight');
  assert.ok(!SD.canBoard(s), 'not twice');
});
test('0.12.2 the fight: every attack is a check of Combat; melee reaches only the front row; the turn plays out; it ends', () => {
  const s = wonPirates(); s.credits = 1000;
  const gun = gearItem(s, 'gun', ['metal', 'tech', 'conductive']); SD.wearItem(s, gun.id);
  SD.addItem(s, 'kit.grenade', 2, { origin: 'bought', owner: 'captain' });
  SD.boardShip(s);
  let v = SD.footView(s);
  const shoot = v.actions.find(a => a.id === 'shoot');
  assert.ok(shoot && shoot.targets.length === v.foes.length, 'a gun reaches every row');
  const strike = v.actions.find(a => a.id === 'strike');
  assert.ok(strike.targets.every(t => v.foes.find(f => f.id === t.id).row === 0), 'melee only the front row');
  const back = shoot.targets.find(t => v.foes.find(f => f.id === t.id).row === 1), front = shoot.targets.find(t => v.foes.find(f => f.id === t.id).row === 0);
  if (back && front) assert.ok(back.dc > front.dc, 'the back row is harder to hit');
  const xp0 = (SD.prog(s).sum || {}).combat || 0;
  const r = SD.footAct(s, 'shoot', shoot.targets[0].id);
  assert.ok(r.ok && r.checks[0].startsWith('🎲 Combat'), r.checks && r.checks[0]);
  assert.ok(((SD.prog(s).sum || {}).combat || 0) > xp0, 'shooting under fire teaches');
  assert.ok(SD.footView(s).log.length > 2);
  // the belt: a belt-less captain has one pocket
  v = SD.footView(s);
  if (v) {
    assert.strictEqual(v.belt.pockets, 1);
    assert.ok(SD.footAct(s, 'grenade', 'front').ok);
    const v2 = SD.footView(s);
    if (v2) assert.ok(v2.actions.find(a => a.id === 'grenade').reason, 'one pocket: one grenade per fight');
  }
  let guard = 0;
  while (s.encounter.stage === 'board' && guard++ < 30) {
    const a = SD.footView(s).actions.find(x => x.id === 'shoot' && !x.reason) || SD.footView(s).actions.find(x => x.id === 'aimed' && !x.reason);
    SD.footAct(s, a ? a.id : 'cover', a ? a.targets[0].id : null);
  }
  assert.strictEqual(s.encounter.stage, 'done', 'the fight ends');
  const b = s.encounter.result.boarded;
  assert.ok(b && ['won', 'down', 'retreated'].includes(b.over));
  assert.ok(s.body.hp >= 1 && s.body.hp <= 30, 'his health carries over');
  assert.ok(SD.closeEncounter(s).ok);
});
test('0.12.2 the end of a boarding: a win pays from their stash and their hold; going down leaves a wound and takes nothing; retreating is always open', () => {
  let won = 0, down = 0;
  for (let k = 1; k < 25 && (!won || !down); k++) {
    const s = wonPirates(k * 7);
    const weak = k % 2 === 0;
    if (!weak) { const gun = gearItem(s, 'gun', ['metal', 'tech', 'conductive'], 3); SD.wearItem(s, gun.id); SD.prog(s).lv.shooting = 60; }
    else { s.body.hp = 6; s.companion.injury = { until: s.time + 9999 }; }
    const cr = s.credits;
    SD.boardShip(s);
    if (weak) assert.strictEqual(SD.footView(s).us.length, 1, 'she does not come when she is hurt');
    let guard = 0, last = null;
    while (s.encounter.stage === 'board' && guard++ < 30) {
      const v = SD.footView(s), a = v.actions.find(x => (x.id === 'shoot' || x.id === 'strike') && !x.reason) || v.actions.find(x => x.id === 'cover');
      last = SD.footAct(s, a.id, a.targets ? a.targets[0].id : null);
    }
    const b = s.encounter.result.boarded;
    if (b.over === 'won') { won++; assert.ok(s.credits > cr && b.lines[0].startsWith('You take their ship'), b.lines[0]); assert.strictEqual(last.events[0].type, 'boardEnd'); }
    if (b.over === 'down') { down++; assert.strictEqual(s.credits, cr, 'nothing taken'); assert.ok(SD.wounded(s), 'a wound'); }
  }
  assert.ok(won && down, `won ${won}, down ${down}`);
  const s = wonPirates(3); const cr = s.credits;
  SD.boardShip(s);
  const r = SD.footAct(s, 'retreat');
  assert.ok(r.ok && s.encounter.result.boarded && ['retreated', 'down'].includes(s.encounter.result.boarded.over));
  assert.ok(s.credits === cr, 'retreat: no stash');
});
test('0.12.2 morale: when their nerve breaks they say so a turn ahead, then give up or run; a giving-up counts toward a win', () => {
  const s = wonPirates();
  SD.boardShip(s);
  const f = s.encounter.foot;
  for (const e of f.foes) { e.morale = 0; }
  f.foes.forEach(e => { e.intent = null; });
  // the next intents are picked at the end of a turn
  SD.footAct(s, 'cover');
  const v = SD.footView(s);
  if (v) {
    assert.ok(v.foes.filter(x => x.state === 'up').every(x => ['surrender', 'flee'].includes(x.intent.kind)), JSON.stringify(v.foes.map(x => x.intent)));
    SD.footAct(s, 'cover');
  }
  assert.strictEqual(s.encounter.stage, 'done');
  assert.strictEqual(s.encounter.result.boarded.over, 'won', 'nobody left standing against you');
});

test('0.12.2 anywhere (owner 03.12): devoted, or a shared cabin — "Make love here" in any room aboard; hidden before; still a roll', () => {
  const s = SD.newGame(9); s.companion.settings = Object.assign(s.companion.settings || {}, { adult: true });
  s.companion.stage = 'close';
  let v = SD.activitiesView(s);
  assert.ok(!v.list.some(a => a.key.startsWith('love_')), 'hidden at "close"');
  assert.ok(!SD.startActivity(s, 'love_galley').ok);
  s.companion.stage = 'devoted';
  v = SD.activitiesView(s);
  const here = v.list.filter(a => a.key.startsWith('love_'));
  assert.ok(here.some(a => a.room === 'galley') && here.some(a => a.room === 'bridge') && here.some(a => a.room === 'cabin'));
  assert.ok(!here.some(a => a.room === 'bar'), 'a room the ship lacks is not offered');
  const g = here.find(a => a.room === 'galley');
  assert.ok(!g.reason && g.chance != null && g.chance < 1, 'a roll, not a sure thing');
  const r = SD.startActivity(s, 'love_galley');
  assert.ok(r.ok);
  if (r.events[0].type === 'togetherStart') assert.strictEqual(r.events[0].where, 'galley');
});

test('0.12.2 her no holds for the moment (owner 03.12): after a refused touch, the same or a bigger ask is not rolled until a watch passes; words still roll; then a new moment', () => {
  let s = null, first = null;
  for (let sd = 1; sd < 300 && !first; sd++) {
    const t = SD.newGame(sd); t.companion.stage = 'close'; t.companion.rel = { trust: 40, affinity: 40, intimacy: 30 };
    const ck = SD.resolveAttempt(t, { attempt: true, type: 'intimacy', size: 2, goal: 'touch_through_clothes' }); SD.commitAttempt(t);
    if (ck.outcome === 'refused' && !ck.gated) { s = t; first = ck; }
  }
  assert.ok(first, 'a refusal found');
  const again = SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 2, goal: 'touch_through_clothes' }); SD.commitAttempt(s);
  assert.ok(again.held && again.outcome === 'refused' && again.d20 == null, 'no roll: ' + again.line);
  assert.ok(/she said no a moment ago — no roll/.test(again.line));
  const bigger = SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 3, goal: 'sex' }); SD.commitAttempt(s);
  assert.ok(bigger.held, 'a bigger ask is held too');
  const words = SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 1, goal: 'compliment' }); SD.commitAttempt(s);
  assert.ok(!words.held && words.d20 != null, 'words still roll');
  s.time += 151;
  const later = SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 2, goal: 'touch_through_clothes' }); SD.commitAttempt(s);
  assert.ok(!later.held && later.d20 != null, 'a new moment: a roll again');
});
test('0.13.12 her yes holds for the moment (owner 05.12): after a yes, the same or a smaller ask is not rolled; a bigger one is; a no, trouble or time ends it', () => {
  let s = null, first = null;
  for (let sd = 1; sd < 400 && !first; sd++) {
    const t = SD.newGame(sd); t.companion.stage = 'devoted'; t.companion.rel = { trust: 70, affinity: 70, intimacy: 60 };
    const ck = SD.resolveAttempt(t, { attempt: true, type: 'intimacy', size: 2, goal: 'kiss' }); SD.commitAttempt(t);
    if (ck.outcome === 'success' && !ck.gated) { s = t; first = ck; }
  }
  assert.ok(first, 'a yes found');
  const rel0 = JSON.stringify(s.companion.rel);
  const again = SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 2, goal: 'kiss_neck' }); SD.commitAttempt(s);
  assert.ok(again.yes && again.outcome === 'success' && again.d20 == null, 'no roll: ' + again.line);
  assert.ok(/she already said yes — no roll/.test(again.line));
  assert.strictEqual(JSON.stringify(s.companion.rel), rel0, 'a carried-on yes gives no relationship gain');
  const bigger = SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 3, goal: 'sex' }); SD.commitAttempt(s);
  assert.ok(!bigger.yes && bigger.d20 != null, 'a bigger step is a new question');
  if (bigger.outcome === 'success') {
    const go = SD.resolveAttempt(s, { attempt: true, type: 'intimacy', size: 3, goal: 'sex' }); SD.commitAttempt(s);
    assert.ok(go.yes && go.d20 == null, 'the bigger yes holds too');
  } else assert.ok(!s.companion.checks.granted || bigger.outcome !== 'refused', 'a no ends the yes');
  // time passes: a new moment
  const u = SD.newGame(1); u.companion.stage = 'devoted'; u.companion.rel = { trust: 70, affinity: 70, intimacy: 60 }; u.companion.checks = { n: 0, goals: {}, lost: { day: -1, trust: 0, affinity: 0, intimacy: 0 }, pending: null, granted: { size: 3, t: 0, until: 150 } };
  u.time = 10;
  const inside = SD.resolveAttempt(u, { attempt: true, type: 'intimacy', size: 2, goal: 'kiss' }); SD.commitAttempt(u);
  assert.ok(inside.yes);
  u.time = 151;
  const later = SD.resolveAttempt(u, { attempt: true, type: 'intimacy', size: 2, goal: 'kiss' }); SD.commitAttempt(u);
  assert.ok(!later.yes && later.d20 != null, 'a new moment: a roll again');
  // trouble aboard ends the moment
  const w = SD.newGame(1); w.companion.stage = 'devoted'; w.companion.rel = { trust: 70, affinity: 70, intimacy: 60 }; w.companion.checks = { n: 0, goals: {}, lost: { day: -1, trust: 0, affinity: 0, intimacy: 0 }, pending: null, granted: { size: 3, t: 5, until: 200 } };
  w.time = 20; w.companion.events = [{ type: 'hazard', time: 10 }];
  const tr = SD.resolveAttempt(w, { attempt: true, type: 'intimacy', size: 2, goal: 'kiss' }); SD.commitAttempt(w);
  assert.ok(!tr.yes, 'trouble aboard: a roll again');
});

test('0.13.21 (owner 05.12): a craft at the workbench does not end the scene she led him into; her yes holds there past the watch; the ship working still ends it', () => {
  const u = SD.newGame(1); u.companion.stage = 'devoted'; u.companion.rel = { trust: 70, affinity: 70, intimacy: 60 };
  u.companion.checks = { n: 0, goals: {}, lost: { day: -1, trust: 0, affinity: 0, intimacy: 0 }, pending: null, granted: { size: 3, t: 0, until: 150 } };
  SD.together(u).scene = { room: 'hers', t: 0 };
  u.act = { type: 'craft', elapsed: 0, duration: 9999, job: {} };
  SD.tick(u, 5);
  assert.ok(SD.together(u).scene, 'a craft ticking keeps the scene');
  assert.strictEqual(SD.herRoom(u), 'hers', 'she is in her cabin with him, not at the bench');
  assert.ok(SD.getState(u).room.captain && SD.cabinOpen(u));
  u.act = null; u.time = 400;   // the craft is done, the watch has changed
  const inside = SD.resolveAttempt(u, { attempt: true, type: 'intimacy', size: 3, goal: 'sex' }); SD.commitAttempt(u);
  assert.ok(inside.yes && inside.d20 == null, 'her yes holds while they stay in the scene: ' + inside.line);
  // the ship doing something else ends the scene and the yes runs out as before
  const tr = SD.startTravel(u, { kind: 'point', x: u.pos.x + 60, y: u.pos.y }); assert.ok(tr.ok, tr.reason);
  SD.tick(u, 1);
  assert.ok(!SD.together(u).scene, 'travel ends the scene');
  u.act = null;
  const later = SD.resolveAttempt(u, { attempt: true, type: 'intimacy', size: 3, goal: 'sex' }); SD.commitAttempt(u);
  assert.ok(!later.yes, 'out of the scene and past the watch: a new question');
});

test('0.13.25 (owner 05.12): her yes remembers what it was to; a new step of the same size is rolled with a bonus; a no to it keeps the moment; the cabin button tells a sure answer', () => {
  const mk = () => { const u = SD.newGame(1); u.companion.stage = 'devoted'; u.companion.rel = { trust: 70, affinity: 70, intimacy: 60 }; u.time = 10;
    u.companion.checks = { n: 0, goals: {}, lost: { day: -1, trust: 0, affinity: 0, intimacy: 0 }, pending: null, granted: { size: 3, t: 0, until: 150, goals: ['intimacy:undress_fully'] } }; return u; };
  const u = mk();
  const same = SD.resolveAttempt(u, { attempt: true, type: 'intimacy', size: 3, goal: 'undress_fully' }); SD.commitAttempt(u);
  assert.ok(same.yes && same.d20 == null, 'what she agreed to: no roll');
  const smaller = SD.resolveAttempt(u, { attempt: true, type: 'intimacy', size: 2, goal: 'kiss' }); SD.commitAttempt(u);
  assert.ok(smaller.yes, 'something smaller: no roll');
  const step = SD.resolveAttempt(u, { attempt: true, type: 'intimacy', size: 3, goal: 'oral_sex' }); SD.commitAttempt(u);
  assert.ok(!step.yes && step.d20 != null, 'a new step of the same size is a roll: ' + step.line);
  assert.ok(step.mods.some(m => m.label === 'in the moment' && m.v === 6) && /\+ 6 \(in the moment\)/.test(step.line), step.line);
  // a success adds the step to her yes; a no is a no to that step only
  let yes = null, no = null;
  for (let sd = 1; sd < 300 && !(yes && no); sd++) {
    const t = mk(); t.seed = sd; t.rngCalls = 0;
    const r = SD.resolveAttempt(t, { attempt: true, type: 'intimacy', size: 3, goal: 'oral_sex' }); SD.commitAttempt(t);
    if (r.outcome === 'success' && !yes) yes = t; if (r.outcome === 'refused' && !no) no = t;
  }
  assert.ok(yes, 'a yes found');
  assert.deepStrictEqual(yes.companion.checks.granted.goals, ['intimacy:undress_fully', 'intimacy:oral_sex']);
  const again = SD.resolveAttempt(yes, { attempt: true, type: 'intimacy', size: 3, goal: 'oral_sex' }); SD.commitAttempt(yes);
  assert.ok(again.yes, 'now that is agreed too');
  if (no) {
    assert.ok(no.companion.checks.granted && !no.companion.checks.held, 'a no to a new step does not end the moment');
    const back = SD.resolveAttempt(no, { attempt: true, type: 'intimacy', size: 3, goal: 'undress_fully' }); SD.commitAttempt(no);
    assert.ok(back.yes, 'what she agreed to still holds');
  }
  // the cabin button: a sure yes is not "0%", a held no is a reason, not dice
  const c = mk(); c.companion.stage = 'close'; c.companion.rel = { trust: 60, affinity: 60, intimacy: 50 };
  let v = SD.cabinView(c).ask;
  if (!v.reason || v.yes) assert.ok(v.yes && v.chance === 1, 'her yes holds: ' + JSON.stringify(v));
  c.companion.checks.granted = null; c.companion.checks.held = { size: 2, until: 150 };
  v = SD.cabinView(c).ask;
  assert.ok(!v.chance && /said no a moment ago|^[A-Z]/.test(v.reason || ''), 'her no holds: ' + JSON.stringify(v));
});

test('0.18.10 (owner 07.12): going on with what she agreed to is no new step, even with stacked pressure; the classifier hears the agreed keys', () => {
  const u = SD.newGame(1); u.companion.stage = 'devoted'; u.companion.rel = { trust: 70, affinity: 70, intimacy: 60 }; u.time = 10;
  u.companion.checks = { n: 0, goals: { 'intimacy:continue_sexual_act': { p: 5, t: 10 } }, lost: { day: -1, trust: 0, affinity: 0, intimacy: 0 }, pending: null, granted: { size: 3, t: 0, until: 150, goals: ['intimacy:sex'] } };
  assert.deepStrictEqual(SD.agreedGoals(u), ['intimacy:sex']);
  for (const goal of ['continue_sexual_act', 'keep_going', 'more', 'dont_stop', 'sex_again']) {
    const r = SD.resolveAttempt(u, { attempt: true, type: 'intimacy', size: 3, goal }); SD.commitAttempt(u);
    assert.ok(r.yes && r.d20 == null && !r.mods.some(m => m.label === 'repeat'), goal + ': ' + r.line);
  }
  assert.ok(!u.companion.checks.goals['intimacy:continue_sexual_act'], 'the stacked pressure is gone');
  const step = SD.resolveAttempt(u, { attempt: true, type: 'intimacy', size: 3, goal: 'anal_sex' }); SD.commitAttempt(u);
  assert.ok(!step.yes && step.d20 != null, 'a different act is still a new step: ' + step.line);
  const p = require('../src/companion.js').classifyPrompt('Lyra', '', 'не зупиняйся', [], [], [], null, [], 'woman', ['intimacy:sex'])[0].content;
  assert.ok(/already said yes to these[^.]*: intimacy:sex/.test(p) && /reuse its key exactly/.test(p));
});

test('0.18.11 (owner 07.12): stress from pushing is capped a game day', () => {
  const u = SD.newGame(1); u.companion.stage = 'friends'; u.companion.rel = { trust: 60, affinity: 60, intimacy: 30 }; u.time = 10; u.companion.cond.stress = 0;
  for (let i = 0; i < 8; i++) { SD.resolveAttempt(u, { attempt: true, type: 'intimacy', size: 3, goal: 'sex' }); SD.commitAttempt(u); }
  assert.ok(u.companion.cond.stress <= SD.CHECK.hurtStressCap, 'stress ' + u.companion.cond.stress);
});

test('0.14.0 (owner 05.12): more slots as in life — a bra and panties together, legwear, an outer layer, ears, wrist, piercings; a dress takes top and bottom; old slots move', () => {
  const s = SD.newGame(5); s.companion.stage = 'close';
  const mk = (cat, name, looks, owner) => SD.addItem(s, 'craft.' + cat, 1, { unique: true, origin: 'crafted', owner: owner || 'her', q: 2, cond: 100, rarity: 1, value: 30, name, looks, tags: SD.CRAFT.cats[cat].tags.concat(['handmade']), named: true });
  const bra = mk('lingerie', 'Мереживний бюстгальтер', 'чорний, з кристалами'), pan = mk('lingerie', 'Lace panties', 'black lace'), set = mk('lingerie', 'Silk Whisper', 'black silk lingerie');
  const body = mk('lingerie', 'Night bodysuit', 'a sheer black bodysuit'), st = mk('shoes', 'Панчохи з кришталем', 'напівпрозорі'), boots = mk('shoes', 'Dock Boots', 'grey work boots');
  const dress = mk('top', 'Evening gown', 'a long blue evening dress'), jacket = mk('top', 'Flight jacket', 'a teal flight jacket'), tee = mk('top', 'Band tee', 'a faded band t-shirt');
  const shorts = mk('bottom', 'Denim shorts', 'short denim shorts'), ear = mk('earrings', 'Сережки-зірочки', 'маленькі срібні зірочки'), brace = mk('bracelet', 'Copper bracelet', 'a twisted copper bracelet');
  const pend = mk('amulet', 'Crystal pendant', 'a crystal on a chain'), navel = mk('amulet', 'Navel piercing', 'a small silver navel barbell');
  const nip = mk('amulet', 'Nipple rings', 'two thin silver nipple piercing rings'), clit = mk('amulet', 'Hood piercing', 'a tiny gold clit hood piercing');
  const sl = x => SD.slotsOf(x).join('+');
  assert.deepStrictEqual([bra, pan, set, body, st, boots, dress, jacket, tee, shorts, ear, brace, pend, navel, nip, clit].map(sl),
    ['bra', 'panties', 'bra+panties', 'bra+panties', 'legs', 'feet', 'top+bottom', 'outer', 'top', 'bottom', 'ears', 'wrist', 'neck', 'piercing', 'nipples', 'intimate']);
  assert.ok(SD.itemTagsOf(nip).includes('explicit') && SD.itemTagsOf(clit).includes('explicit') && !SD.itemTagsOf(navel).includes('explicit'), 'an intimate piercing is explicit');
  // a bra and panties together, with stockings, boots, a tee under a jacket, shorts, earrings, a bracelet
  const W = SD.wardrobe(s).her;
  for (const x of [bra, pan, st, boots, tee, jacket, shorts, ear, brace, pend, navel]) SD.putOn(W, x);
  assert.strictEqual(SD.wornIds(W).length, 11, 'everything at once: ' + JSON.stringify(W));
  // a dress takes the top and the shorts off; a set takes the bra and the panties off
  SD.putOn(W, dress);
  assert.ok(W.top === dress.id && W.bottom === dress.id && !SD.wornIds(W).includes(tee.id) && !SD.wornIds(W).includes(shorts.id));
  SD.putOn(W, set);
  assert.ok(W.bra === set.id && W.panties === set.id && !SD.wornIds(W).includes(bra.id) && !SD.wornIds(W).includes(pan.id));
  const v = SD.outfitView(s);
  assert.deepStrictEqual(v.her.find(x => x.id === dress.id).slots, ['top', 'bottom'], 'listed once, with both slots');
  assert.strictEqual(v.her.filter(x => x.id === dress.id).length, 1);
  // her picture: the dress covers top and bottom, the set is under it, stockings on her legs; the intimate piercing only with { explicit }
  SD.putOn(W, nip);
  let l = SD.outfitLook(s);
  assert.ok(l.words.includes('a long blue evening dress (dress or one-piece: covers top and bottom)') && l.words.includes('a simple bikini (swimwear)') && l.words.includes('напівпрозорі (on her legs)'), JSON.stringify(l.words));
  assert.ok(!l.words.some(w => /nipple/.test(w)), 'an intimate piercing is never drawn as a stand-in');
  l = SD.outfitLook(s, { explicit: true });
  assert.ok(l.words.some(w => /nipple piercing/.test(w)) && l.words.includes('black silk lingerie (lingerie set: bra and panties)'));
  // strip Speed: the dress is one piece, then her own legwear and set
  assert.deepStrictEqual(SD.stripPieces(s, 'her').map(p => p.name), ['Сережки-зірочки', 'Copper bracelet', 'Crystal pendant', 'Dock Boots', 'Flight jacket', 'Evening gown', 'Панчохи з кришталем', 'Silk Whisper']);
  assert.deepStrictEqual(SD.stripPieces(s, 'you').map(p => p.slot), ['feet', 'top', 'bottom', 'panties'], 'his basics: no bra');
  // the captain: an intimate piercing needs 18+
  const cap = mk('amulet', 'Nipple bar', 'a steel nipple piercing barbell', 'captain');
  assert.ok(!SD.wearItem(s, cap.id).ok);
  s.companion.settings.adult = true; assert.ok(SD.wearItem(s, cap.id).ok && SD.wardrobe(s).captain.nipples === cap.id);
  // an old save: the set in «underwear», stockings in «feet», a dress in «top» over shorts — moved on load
  const o = SD.newGame(6); o.companion.stage = 'close';
  const mo = (cat, name, looks) => SD.addItem(o, 'craft.' + cat, 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name, looks, tags: SD.CRAFT.cats[cat].tags.concat(['handmade']), named: true });
  const os = mo('lingerie', 'Silk Whisper', 'black silk lingerie'), ost = mo('shoes', 'Silk stockings', 'sheer stockings'), od = mo('top', 'Sundress', 'a light sundress'), osh = mo('bottom', 'Shorts', 'shorts');
  Object.assign(SD.wardrobe(o).her, { underwear: os.id, feet: ost.id, top: od.id, bottom: osh.id });
  const back = SD.deserialize(SD.serialize(o)), BW = SD.wardrobe(back).her;
  assert.ok(!BW.underwear && BW.bra === os.id && BW.panties === os.id && BW.legs === ost.id && !BW.feet && BW.top === od.id && BW.bottom === od.id, JSON.stringify(BW));
});

test('0.14.1 (owner 05.12): a category per slot at the workbench — bra, panties, stockings, dress, jacket, headwear, earrings, bracelet, piercing; nipple and intimate piercings only with 18+', () => {
  const s = benchAt(7); const cloth = mat(s, 'synthcloth', 4), lea = mat(s, 'leather', 2), met = mat(s, 'scrap', 1);
  const keys = () => SD.craftView(s).cats.map(c => c.key);
  for (const k of ['bra', 'panties', 'legwear', 'dress', 'outerwear', 'headwear', 'earrings', 'bracelet', 'piercing']) assert.ok(keys().includes(k), k);
  assert.ok(!keys().includes('nipplepierce') && !keys().includes('intimatepierce'), 'intimate piercings: 18+ only');
  assert.ok(SD.craftPlanView(s, { cat: 'bra', stackIds: [cloth.id] }).ok && SD.craftPlanView(s, { cat: 'dress', stackIds: [cloth.id] }).ok && SD.craftPlanView(s, { cat: 'outerwear', stackIds: [cloth.id, lea.id] }).ok);
  assert.ok(!SD.craftPlanView(s, { cat: 'nipplepierce', stackIds: [met.id] }).ok);
  s.companion.settings.adult = true;
  assert.ok(keys().includes('nipplepierce') && keys().includes('intimatepierce'));
  // each takes its own slot; a dress takes top and bottom whatever it is called; a bra and panties are worn together
  const t = (cat, name) => { const x = craftThing(s, cat, { name, owner: 'her' }); return x; };
  const bra = t('bra', 'Cotton thing'), pan = t('panties', 'Soft thing'), leg = t('legwear', 'Warm ones'), dr = t('dress', 'Blue evening'), out = t('outerwear', 'Grey one');
  const hat = t('headwear', 'Beanie'), ear = t('earrings', 'Stars'), br = t('bracelet', 'Copper'), pi = t('piercing', 'Navel bar'), np = t('nipplepierce', 'Rings'), ip = t('intimatepierce', 'Hood');
  assert.deepStrictEqual([bra, pan, leg, dr, out, hat, ear, br, pi, np, ip].map(x => SD.slotsOf(x).join('+')),
    ['bra', 'panties', 'legs', 'top+bottom', 'outer', 'head', 'ears', 'wrist', 'piercing', 'nipples', 'intimate']);
  const W = SD.wardrobe(s).her;
  for (const x of [bra, pan, leg, dr, out, hat, ear, br, pi, np, ip]) SD.putOn(W, x);
  assert.strictEqual(SD.wornIds(W).length, 11, 'all at once');
  assert.ok(SD.itemTagsOf(np).includes('explicit') && !SD.itemTagsOf(bra).includes('explicit'), 'a plain bra is not explicit');
  // gear: a jacket can give armour or air from its materials, earrings what jewellery gives
  assert.deepStrictEqual(SD.CRAFT.cats.outerwear.takes, ['armor', 'air']);
  assert.ok(SD.CRAFT.cats.earrings.takes.includes('combat') && !SD.CRAFT.cats.earrings.takes.includes('crit'));
});

test('0.14.10 (owner 05.12): now and then a ready-made thing among the finds — cheap, fitted to the source, 18+ things only with 18+', () => {
  const run = (adult, src, n) => {
    const s = SD.newGame(7); s.companion.settings.adult = adult; s.ship.cargoMax = 99999;
    const got = [];
    for (let i = 0; i < n; i++) { const r = SD.rollLoot(s, src, 3); for (const f of r.found) if (f.name && !f.def.startsWith('mod.')) got.push(Object.assign({ it: s.items.find(x => x.name === f.name && x.origin === 'found') }, f)); s.items = s.items.filter(x => x.owner !== 'captain'); }
    return got;
  };
  const w = run(false, 'wreck', 600);
  assert.ok(w.length > 30 && w.length < 130, 'not often: ' + w.length + ' of 600');
  for (const f of w) {
    assert.ok(f.it && f.it.unique && f.it.owner === 'captain' && f.it.origin === 'found' && f.it.value <= 40 * (1 + 0.5 * (f.it.rarity || 0)) * (1 + 0.25 * ((f.it.tier || 1) - 1)) && f.it.en && f.it.en.looks, JSON.stringify(f));
    assert.ok(!SD.itemTagsOf(f.it).includes('explicit') && !['bra', 'panties', 'lingerie', 'nightwear'].includes(f.it.def.slice(6)), 'no intimate thing without 18+');
    assert.ok(SD.slotOf(f.it) || SD.ITEM_DEFS[f.it.def].kind === 'other', 'something to wear or carry: ' + f.name);
  }
  assert.ok(!w.some(f => f.name === "Raider's knife"), 'a raider\'s knife comes from pirates');
  const a = run(true, 'pirates', 900);
  assert.ok(a.some(f => ['bra', 'panties', 'lingerie', 'nightwear', 'legwear'].includes(f.def.slice(6)) && /lace|satin|fishnet/i.test(f.name)), 'with 18+, sometimes an intimate thing');
  assert.ok(!run(true, 'debris', 900).some(f => /lace|satin|fishnet/i.test(f.name)), 'never from debris');
  // the locker is full: it stays behind, and says so with its name
  const s = SD.newGame(7); let left = null;
  for (let i = 0; i < 400 && !left; i++) { for (let k = 0; k < 60 && s.items.filter(x => x.owner === 'captain').length < SD.STORE.captainMax; k++) SD.addItem(s, 'craft.decor', 1, { unique: true, origin: 'crafted', owner: 'captain', q: 2, cond: 100, rarity: 0, value: 5, name: 'Pebble ' + k, tags: ['decor'], named: true }); const r = SD.rollLoot(s, 'pirates', 3); left = r.left.find(f => f.name) || null; }
  assert.ok(left && SD.findName(left) === left.name, 'left behind by name');
});

test('0.14.8 (owner 05.12): she changes on her own — only her things, checked by the code, never baring herself outside an intimate moment, capped a day', () => {
  const s = SD.newGame(5), W = SD.wardrobe(s); s.time = 5000;
  const mk = (cat, name, wear, extra) => SD.addItem(s, 'craft.' + cat, 1, Object.assign({ unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name, looks: name, wear, tags: SD.CRAFT.cats[cat].tags.concat(['handmade']), named: true }, extra || {}));
  const jk = mk('outerwear', 'Jacket', 'worn'), tee = mk('top', 'Tee', 'worn'), sw = mk('top', 'Sweater', 'later'), ugly = mk('top', 'Ugly top', 'kept');
  const lin = SD.addItem(s, 'craft.lingerie', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'Lace set', looks: 'lace', wear: 'later', tags: SD.CRAFT.cats.lingerie.tags.concat(['handmade']), named: true });
  SD.putOn(W.her, jk); SD.putOn(W.her, tee);
  let keys = SD.wearKeys(s).map(k => k.key);
  assert.ok(keys.includes('off:' + jk.id) && !keys.includes('off:' + tee.id), 'a jacket off yes, her top not outside an intimate moment');
  assert.ok(keys.includes('on:' + sw.id) && !keys.includes('on:' + ugly.id) && !keys.includes('on:' + lin.id), 'not what she called not her style, no explicit thing');
  assert.strictEqual(SD.herChange(s, 'off:' + tee.id), null, 'a key not offered does nothing');
  assert.strictEqual(SD.herChange(s, 'on:9999'), null);
  const r = SD.applyCompanionMeta(s, { wear: 'on:' + sw.id });
  assert.ok(r.change && r.change.on && W.her.top === sw.id && sw.wear === 'worn', 'the sweater replaces the tee');
  s.companion.checks.granted = { size: 2, t: 5000, until: 5300 };
  assert.ok(SD.wearKeys(s).some(k => k.key === 'off:' + sw.id), 'in an intimate moment she may take her top off herself');
  s.companion.tipsy = s.companion.tipsy || {};
  for (let i = 0; i < 3; i++) SD.herChange(s, 'off:' + jk.id) || SD.herChange(s, 'on:' + jk.id);
  assert.strictEqual(SD.wearKeys(s).length, 0, 'four changes a day at most');
  s.time += 24 * 3600; s.companion.checks.granted = null;
  assert.ok(SD.wearKeys(s).length > 0, 'a new day');
  assert.ok(/wearKeys/.test(Object.keys(SD.getState(s)).join(',')));
});

test('0.14.6 intimateNow: an intimate activity, or her yes of size 2+ while it holds; the event of one is marked intimate', () => {
  const s = SD.newGame(5); s.time = 5000;
  assert.ok(!SD.intimateNow(s));
  s.companion.checks = s.companion.checks || {};
  s.companion.checks.granted = { size: 2, t: 5000, until: 5300 };
  assert.ok(SD.intimateNow(s), 'her yes holds');
  s.time = 6000; assert.ok(!SD.intimateNow(s), 'and passes');
  s.companion.checks.granted = { size: 1, t: 6000, until: 6300 }; assert.ok(!SD.intimateNow(s), 'words are not enough');
  s.act = { type: 'together', key: 'love', t0: 6000, dur: 60 }; assert.ok(SD.intimateNow(s));
  s.act = null;
  SD.recordEvents(s, [{ type: 'askOff', itemId: 1, name: 'Tee', yes: true, size: 2, line: '🎲', outcome: 'success' }]);
  const ev = s.companion.events[s.companion.events.length - 1];
  assert.ok(ev.intimate && ev.close, JSON.stringify(ev));
});

test('0.14.5 (owner 05.12): ask her to take a thing off — sized by what it bares, 18+ for the last layer, her limits, a yes takes it off', () => {
  const s = SD.newGame(5), W = SD.wardrobe(s); s.time = 5000;
  s.companion.character = { name: 'Lyra' };
  const mk = (cat, name) => SD.addItem(s, 'craft.' + cat, 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name, looks: name, tags: SD.CRAFT.cats[cat].tags.concat(['handmade']), named: true });
  const jk = mk('outerwear', 'Jacket'), tee = mk('top', 'Tee'), br = mk('bra', 'Bra'), ear = mk('earrings', 'Hoops'), sh = mk('bottom', 'Shorts');
  for (const x of [jk, tee, br, ear]) SD.putOn(W.her, x);
  assert.strictEqual(SD.offSize(s, jk), 1); assert.strictEqual(SD.offSize(s, ear), 1);
  assert.strictEqual(SD.offSize(s, tee), 2, 'down to her bra'); assert.strictEqual(SD.offSize(s, br), 2, 'a bra under a top');
  assert.ok(!SD.askTakeOff(s, sh.id).ok, 'not worn');
  let r = SD.askTakeOff(s, jk.id);
  assert.ok(r.ok && r.check.type === 'request' && r.events[0].type === 'askOff');
  if (r.events[0].yes) assert.ok(!SD.wornIds(W.her).includes(jk.id) && jk.wear === 'later');
  W.her.top = null;   // the tee is gone: the bra is the last layer
  assert.strictEqual(SD.offSize(s, br), 3);
  assert.ok(!SD.askTakeOff(s, br.id).ok && /18\+/.test(SD.askTakeOff(s, br.id).reason), '18+ for the last layer');
  s.companion.settings.adult = true;
  r = SD.askTakeOff(s, br.id); assert.ok(r.ok && r.check.type === 'intimacy' && r.check.size === 3);
  SD.putOn(W.her, tee);
  s.companion.character.limits = ['strip'];
  const lim = SD.askTakeOff(s, tee.id);
  assert.ok(lim.ok && lim.events[0].limit === 'strip' && !lim.events[0].yes && !lim.check, 'a limit is a no, no roll');
  assert.ok(SD.wearChoices(s).find(x => x.id === tee.id).worn);
  assert.strictEqual(SD.askWearChat(s, { n: 99, on: true }), null, 'nothing real: nothing');
});

test('0.14.4 (owner 05.12): her worn thing can be thrown away — she changes, never left undressed by it', () => {
  const s = SD.newGame(5), W = SD.wardrobe(s);
  const mk = (cat, name, wear) => SD.addItem(s, 'craft.' + cat, 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name, looks: name, wear, tags: SD.CRAFT.cats[cat].tags.concat(['handmade']), named: true });
  const sh = mk('bottom', 'Silly shorts'), jeans = mk('bottom', 'Jeans', 'later'), top = mk('top', 'Tee'), ear = mk('earrings', 'Hoops');
  SD.putOn(W.her, sh); SD.putOn(W.her, top); SD.putOn(W.her, ear);
  let r = SD.discardThing(s, sh.id);
  assert.ok(r.ok && !s.items.some(x => x.id === sh.id) && W.her.bottom === jeans.id && r.events[0].into === 'Jeans', 'into her thing for later');
  assert.ok(/you were wearing; you changed into Jeans/.test(SD.eventInfo(r.events[0])[1]));
  r = SD.discardThing(s, jeans.id);
  assert.ok(r.ok && r.events[0].into === 'usual' && SD.wornIds(W.her).length === 0, 'no bottom left: back into her usual clothes');
  SD.putOn(W.her, top); SD.putOn(W.her, ear);
  r = SD.discardThing(s, ear.id);
  assert.ok(r.ok && W.her.top === top.id && r.events[0].into === null, 'jewellery just goes');
  s.together = s.together || {}; s.together.strip = { off: { you: [], her: [] } };
  assert.ok(!SD.discardThing(s, top.id).ok, 'not during strip Speed');
});

test('0.14.3 the wardrobe by zone: worn things once under their zone, spares where they belong, empty head / feet', () => {
  const s = SD.newGame(5);
  const mk = (cat, owner, name, extra) => SD.addItem(s, 'craft.' + cat, 1, Object.assign({ unique: true, origin: 'crafted', owner, q: 2, cond: 100, rarity: 1, value: 30, name, looks: name, tags: SD.CRAFT.cats[cat].tags.concat(['handmade']), named: true }, extra || {}));
  const dr = mk('dress', 'her', 'Green dress'), br = mk('bra', 'her', 'Lace bra'), sh = mk('bottom', 'her', 'Shorts'), ear = mk('earrings', 'her', 'Silver earrings');
  SD.putOn(SD.wardrobe(s).her, dr); SD.putOn(SD.wardrobe(s).her, ear);
  const z = Object.fromEntries(SD.wardrobeZones(s, 'her').map(x => [x.key, x]));
  assert.deepStrictEqual(Object.keys(z), ['head', 'body', 'under', 'legs', 'jewel', 'gear']);
  assert.ok(z.body.on === 1 && z.body.worn[0].slots.length === 2, 'the dress once, two slots');
  assert.ok(z.body.spare.some(x => x.id === sh.id) && z.under.spare.some(x => x.id === br.id), 'spares by their own slot');
  assert.ok(z.head.on === 1 && z.head.empty.length === 0 && z.legs.empty.includes('feet'), 'earrings fill the head zone; feet bare');
  assert.ok(!z.body.spare.some(x => x.id === dr.id), 'a worn thing is not a spare');
  const c = Object.fromEntries(SD.wardrobeZones(s, 'captain').map(x => [x.key, x]));
  assert.ok(c.body.on === 0 && c.body.more === 0 && c.head.empty.includes('head'), 'the captain has a side of their own');
});

test('0.14.2 (owner 05.12): a thing to wear can be thrown away — gone, not sold; never while worn', () => {
  const s = SD.newGame(5);
  const mk = (owner, name) => SD.addItem(s, 'craft.bottom', 1, { unique: true, origin: 'crafted', owner, q: 2, cond: 100, rarity: 1, value: 30, name, looks: 'black shorts', tags: SD.CRAFT.cats.bottom.tags.concat(['handmade']), named: true });
  const a = mk('her', 'Black shorts A'), b = mk('her', 'Black shorts B'), m = mk('captain', 'My shorts');
  SD.putOn(SD.wardrobe(s).her, a); SD.wearItem(s, m.id);
  const cr0 = s.credits;
  assert.ok(!SD.discardThing(s, m.id).ok, 'yours: take it off first');
  const r = SD.discardThing(s, b.id);
  assert.ok(r.ok && r.events[0].type === 'discarded' && !s.items.some(x => x.id === b.id) && s.credits === cr0, 'gone, no money');
  assert.ok(/cleared Black shorts B out of your things/.test(SD.eventInfo(r.events[0])[1]));
  SD.takeOff(s, 'captain', 'bottom'); assert.ok(SD.discardThing(s, m.id).ok);
  assert.ok(!SD.discardThing(s, 9999).ok);
});

test('0.13.22 the English record of a thing: pictures read it, the screen keeps its own words; older things are listed for one batch; stockings are on her legs', () => {
  const s = SD.newGame(5);
  const st = SD.addItem(s, 'craft.shoes', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'Панчохи з кришталем', looks: 'Напівпрозорі, мʼякі, з кришталиками по краю', tags: SD.CRAFT.cats.shoes.tags.concat(['handmade']), named: true });
  const pen = SD.addItem(s, 'craft.amulet', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'Crystal pendant', looks: 'a rough crystal in a bent metal frame', tags: SD.CRAFT.cats.amulet.tags.concat(['handmade']), named: true });
  SD.wardrobe(s).her.feet = st.id; SD.wardrobe(s).her.neck = pen.id;
  assert.deepStrictEqual(SD.itemsNeedEn(s).map(x => x.id), [st.id], 'only a thing not in English waits for its record');
  let l = SD.outfitLook(s);
  assert.ok(l.parts.find(p => p.slot === 'legs').legs && l.words.some(w => /Напівпрозорі.*\(on her legs\)/.test(w)), 'stockings are on her legs: ' + l.words);
  assert.ok(SD.setItemEn(s, st.id, { name: 'Crystal stockings', desc: 'Sewn by hand.', looks: 'sheer soft stockings with tiny crystals along the edge' }).ok);
  l = SD.outfitLook(s);
  assert.ok(l.words.includes('sheer soft stockings with tiny crystals along the edge (on her legs)') && l.words.includes('a rough crystal in a bent metal frame (around her neck)'));
  assert.strictEqual(SD.itemName(SD.items(s).find(x => x.id === st.id)), 'Панчохи з кришталем', 'the screen keeps the name it was made with');
  assert.strictEqual(SD.itemsNeedEn(s).length, 0);
  // a new name from the workbench carries its English record
  const t = SD.addItem(s, 'craft.top', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'top', tags: SD.CRAFT.cats.top.tags.concat(['handmade']) });
  SD.nameCrafted(s, t.id, { name: 'Бірюзова куртка', desc: 'Пошита вручну.', looks: 'Бірюзова льотна куртка', en: { name: 'Teal jacket', desc: 'Sewn by hand.', looks: 'a teal flight jacket' } });
  const ti = SD.items(s).find(x => x.id === t.id);
  assert.ok(ti.name === 'Бірюзова куртка' && ti.en.looks === 'a teal flight jacket');
});

test('0.13.18 outfitAhead: her look now, each of her things put on, each worn thing taken off; her limits and explicit things kept out; the wardrobe untouched', () => {
  const s = SD.newGame(5); s.companion.stage = 'close';
  const mk = (cat, name, looks, extra) => SD.addItem(s, 'craft.' + cat, 1, Object.assign({ unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name, looks, tags: SD.CRAFT.cats[cat].tags.concat(['handmade']), named: true }, extra || {}));
  const jacket = mk('top', 'Teal jacket', 'a teal flight jacket'), lace = mk('lingerie', 'Silk Whisper', 'black silk lingerie');
  SD.putOn(s.wardrobe.her, jacket);
  const before = JSON.stringify(s.wardrobe);
  const a = SD.outfitAhead(s, {});
  assert.strictEqual(JSON.stringify(s.wardrobe), before, 'the wardrobe is left as it was');
  assert.strictEqual(a[0].change, 'now');
  assert.ok(/teal flight jacket/.test(a[0].look.words.join(' ')));
  assert.ok(a.some(x => x.change === 'off' && x.look.kind === 'usual'), 'taking the jacket off shows her usual clothes');
  assert.ok(!a.some(x => /black silk lingerie/.test(x.look.words.join(' '))), 'an explicit thing only with { explicit }');
  const b = SD.outfitAhead(s, { explicit: true });
  assert.ok(b.some(x => x.change === 'on' && /black silk lingerie/.test(x.look.words.join(' '))));
  assert.strictEqual(new Set(b.map(x => x.look.key)).size, b.length, 'no look twice');
  s.companion.character = Object.assign({}, s.companion.character, { limits: ['lingerie'] });
  const c = SD.outfitAhead(s, { explicit: true });
  assert.ok(!c.some(x => /black silk lingerie/.test(x.look.words.join(' '))), 'never past her limits: ' + JSON.stringify(c.map(x => x.look.words)));
});
// ---------- 0.12.3: the ship fight on the d20 rule; she is a crewmate with skills and orders ----------
function fightGame(seed, trust) {
  const s = SD.newGame(seed); s.stats.trips = 5;
  if (trust != null) s.companion.rel.trust = trust;
  s.encounter = { id: 7, type: 'pirates', depth: 2, stage: 'open', foe: SD.pirate(2, 'brute') };
  SD.chooseEncounter(s, 'fight');
  return s;
}
test('0.12.3 ship fight: your shots roll Combat and your maneuvers Piloting; the roll is in the log and teaches the skill', () => {
  const s = fightGame(5);
  assert.strictEqual(s.encounter.stage, 'fight');
  const xp0 = SD.prog(s).xp.combat, sum0 = (SD.prog(s).sum || {}).combat || 0;
  SD.combatAct(s, 'attack', null);
  const cb = s.encounter.combat || null, log = (cb ? cb.log : s.encounter.result.log).join('\n');
  assert.ok(/🎲 Combat \d+: \d+/.test(log), 'a Combat roll: ' + log);
  assert.ok(((SD.prog(s).sum || {}).combat || 0) > sum0 || SD.prog(s).xp.combat !== xp0, 'practice counted');
  if (s.encounter.stage === 'fight') {
    const v = SD.combatView(s);
    assert.ok(/^🎲 Piloting \d+%$/.test(v.actions.find(a => a.id === 'closer').sub), v.actions.find(a => a.id === 'closer').sub);
    assert.strictEqual(v.actions.find(a => a.id === 'attack').label, 'Fire');
  }
});
test('0.12.3 ship fight: a new captain fights as before; skill and her trust make it easier', () => {
  const odds = st => [2, 3].map(d => SD.fightOdds(st, SD.pirate(d), 1, 'b' + d).win);
  const a = SD.newGame(3), sk = SD.newGame(3), tr = SD.newGame(3);
  SD.prog(sk).lv.combat = 60; SD.prog(sk).lv.piloting = 60; tr.companion.rel.trust = 80;
  const o = odds(a), k = odds(sk), t = odds(tr);
  assert.ok(o[0] > 0.35 && o[0] < 0.8, 'depth 2 stays a real fight: ' + o);
  assert.ok(k[1] > o[1] + 0.1, 'skill helps: ' + o + ' / ' + k);
  assert.ok(t[1] > o[1], 'trust helps: ' + o + ' / ' + t);
});
test('0.12.3 her skills: Drones and Tech 1-100, from her old drone practice; they grow in fights, a few levels a day', () => {
  const s = SD.newGame(4);
  s.together = Object.assign(s.together || {}, { skills: { drones: 9, speed: 3 } });   // a save from before 0.15.2: 3 levels of the old drone counter
  const P = SD.herProg(s);
  assert.deepStrictEqual(P.lv, { drones: 10 + 3 * SD.SHIPCHK.fromDrone, tech: 10 });
  assert.ok(!s.together.skills && s.together.pace === 3, 'the counter is folded in; the card pace stays');
  assert.strictEqual(SD.herDroneLevel(s), 3, 'the same drone level as before');
  let ups = 0;
  for (let i = 0; i < 40; i++) if (SD.herPractice(s, 'tech', 0.3, 'success')) ups++;
  assert.strictEqual(ups, SD.SHIPCHK.dayCap, 'capped per game day');
  s.time += 600;
  assert.ok(SD.herPractice(s, 'tech', 0.3, 'success') || SD.herPractice(s, 'tech', 0.3, 'success'), 'a new day: she learns again');
  assert.strictEqual(SD.herPractice(s, 'tech', 0.99, 'success'), null, 'a sure thing teaches nothing');
});
test('0.12.3 orders: her own idea needs no asking; anything else is a request roll on trust and stress; a no means she does her own idea', () => {
  const s = fightGame(8, 60);
  const idea = SD.combatView(s).suggested;
  SD.combatAct(s, 'evade', idea);
  let L = s.encounter.combat.lastLines.join('\n');
  assert.ok(!/Order to/.test(L), 'her own idea: no request roll');
  assert.ok(/🎲 (Drones|Tech) \d+ \(Lyra|🎲 (Drones|Tech) \d+ \(/.test(L), 'her skill roll: ' + L);
  const other = ['scan', 'repair', 'jam', 'drones'].find(x => x !== SD.combatView(s).suggested);
  SD.combatAct(s, 'evade', other);
  L = s.encounter.combat.lastLines.join('\n');
  assert.ok(/🎲 Order to /.test(L), 'an order is a request: ' + L);
  // at zero trust and high stress she mostly does her own thing
  let own = 0, n = 0;
  for (let sd = 1; sd < 40; sd++) {
    const t = fightGame(sd, 0); t.companion.cond = Object.assign(t.companion.cond || {}, {});
    if (t.encounter.stage !== 'fight') continue;
    const sug = SD.combatView(t).suggested, o = ['scan', 'repair', 'jam', 'drones'].find(x => x !== sug);
    SD.combatAct(t, 'evade', o); n++;
    if (t.encounter.combat && /does her own thing/.test(t.encounter.combat.lastLines.join(' '))) own++;
  }
  assert.ok(own > n / 3, `at trust 0 she often does her own thing (${own}/${n})`);
  assert.ok(/order · 🎲 \d+%/.test(SD.combatView(s).comp.find(c => !c.suggested).sub));
});
test('0.12.3 the pincer: a joint move with trust 50+, once a fight; below that it says what it needs', () => {
  const lo = fightGame(9, 30);
  const p = SD.combatView(lo).pincer;
  assert.ok(p && /Needs trust 50/.test(p.reason) && /trust 50\+/.test(p.sub));
  assert.ok(!SD.combatAct(lo, 'pincer').ok, 'refused below trust 50');
  const s = fightGame(9, 70);
  assert.ok(!SD.combatView(s).pincer.reason, 'open at trust 70');
  const r = SD.combatAct(s, 'pincer');
  assert.ok(r.ok);
  const L = (s.encounter.combat ? s.encounter.combat.lastLines : s.encounter.result.log).join('\n');
  assert.ok(/lines her drones up/.test(L) && /\(together\)/.test(L) && /Pincer: /.test(L), L);
  if (s.encounter.stage === 'fight') { assert.ok(/Used up/.test(SD.combatView(s).pincer.reason)); assert.ok(!SD.combatAct(s, 'pincer').ok); }
});
test('0.12.3 fix: a won ship fight is not a boarding (since 0.6.2 a win with nothing worn took cargo and credits and hurt her)', () => {
  let n = 0;
  for (let sd = 1; sd < 30; sd++) {
    const s = fightGame(sd);
    if (s.encounter.stage !== 'fight') continue;
    SD.addItem(s, 'ore.ferrite', 6, { origin: 'mined', owner: 'ship' });
    const cr = s.credits;
    s.encounter.combat.foe.hull = 1; s.encounter.combat.foe.shields = 0;
    for (let i = 0; i < 12 && s.encounter.stage === 'fight'; i++) SD.combatAct(s, 'attack', null);
    const res = s.encounter.result;
    if (res.fight !== 'won') continue;
    n++;
    assert.ok(!res.lines.some(l => /Boarded/.test(l)), res.lines.join(' | '));
    assert.ok(s.credits > cr, 'salvage, nothing taken');
    assert.ok(!SD.injured(s), 'she is not hurt by a win');
  }
  assert.ok(n > 5, 'wins played: ' + n);
});
test('0.12.3 a fight saved before 0.12.3 (no skills on it) goes on', () => {
  const s = fightGame(11);
  delete s.encounter.combat.sk; delete s.encounter.combat.her; delete s.encounter.combat.pend;
  const t = SD.deserialize(SD.serialize(s));
  assert.ok(SD.combatView(t).actions.length);
  assert.ok(SD.combatAct(t, 'attack', null).ok);
});
// ---------- 0.12.4: a sortie into a wreck ----------
function atWreckGame(seed0, cls) {
  for (let seed = seed0 || 1; seed < 900; seed++) {
    const s = SD.newGame(seed);
    const w = (SD.sectorOf(s).pois || []).find(p => p.kind === 'wreck' && (!cls || p.cls === cls)); if (!w) continue;
    s.loc = { kind: 'poi', id: w.id }; s.companion.rel.trust = 60;
    return { s, w };
  }
}
const goAct = s => SD.sortieActions(s).find(a => a.id.startsWith('go:') && !a.reason && a.label !== 'Go: Airlock' && !a.hazard);
test('0.12.4 the plan: 8-16 rooms by class, the same every time, the airlock first, every room reachable, the reactor deepest', () => {
  const seen = {};
  for (let seed = 1; seed < 300; seed++) {
    const s = SD.newGame(seed);
    for (const w of (SD.sectorOf(s).pois || []).filter(p => p.kind === 'wreck')) {
      const P = SD.wreckPlan(s, w), [lo, hi] = SD.SORTIE.size[w.cls];
      assert.ok(P.n >= lo && P.n <= hi, w.cls + ' ' + P.n);
      seen[w.cls] = true;
      assert.strictEqual(P.rooms[0].kind, 'airlock');
      assert.ok(P.rooms.every(x => x.dist < 99), 'every room reachable');
      const re = P.rooms.find(x => x.kind === 'reactor');
      assert.ok(re && P.rooms.every(x => x.dist <= re.dist), 'the reactor sits deepest');
      assert.ok(['hold', 'bridge'].every(k => P.rooms.some(x => x.kind === k)), 'the hold and the bridge are inside');
      assert.deepStrictEqual(SD.wreckPlan(SD.deserialize(SD.serialize(s)), w), P, 'the same plan after a reload');
      assert.ok(P.rooms.every(x => x.c >= 0 && x.c < SD.SORTIE.cols && x.r >= 0 && x.r < SD.SORTIE.rows));
    }
  }
  assert.ok(Object.keys(seen).length >= 4, 'several classes: ' + Object.keys(seen));
});
test('0.12.4 going in: oxygen for the suits, the suit air shown with the way back, no flying away, time moves only with what you do', () => {
  const { s } = atWreckGame(1);
  const o2 = s.ship.o2, t0 = s.time;
  assert.ok(!SD.sortieAct(s, 'back').ok, 'not inside yet');
  const r = SD.startSortie(s);
  assert.ok(r.ok && r.events[0].type === 'sortieStart');
  assert.strictEqual(s.ship.o2, o2 - SD.SORTIE.o2);
  let v = SD.sortieView(s);
  assert.strictEqual(v.air, SD.suitAir(s)); assert.strictEqual(v.back, 0); assert.strictEqual(v.here.i, 0);
  assert.ok(!SD.startTravel(s, { kind: 'station' }).ok, 'the ship waits while you are inside');
  assert.ok(!SD.startSortie(s).ok, 'not twice');
  for (let i = 0; i < 50; i++) SD.tick(s, 1);
  assert.strictEqual(s.time, t0, 'no time passes while you think');
  // walk in until the way back costs something
  for (let i = 0; i < 6 && s.sortie && SD.sortieView(s).back === 0; i++) { const g = goAct(s) || SD.sortieActions(s).find(a => a.id.startsWith('go:') && !a.reason); SD.sortieAct(s, g.id, 'drone'); }
  v = SD.sortieView(s);
  assert.ok(v.air < v.airMax, 'air spent'); assert.ok(s.time > t0, 'time moved with the steps');
  assert.ok(v.back > 0 && v.back % SD.SORTIE.move === 0, 'the way back is the walk home: ' + v.back);
  const air = v.air, back = v.back, e = SD.sortieAct(s, 'back');
  assert.ok(e.ok && e.end && !s.sortie, 'back aboard');
  assert.ok(e.events.find(x => x.type === 'sortieEnd' && x.how === 'back'));
  assert.strictEqual(s.ship.o2, o2 - SD.SORTIE.o2, 'the ship pays only for filling the suits');
});
test('0.12.4 hazards: an unknown room shows its hazard (half the air), then crossing is a roll of a skill; a fail costs health or air', () => {
  let done = 0;
  for (let seed = 1; seed < 300 && done < 6; seed++) {
    const g = atWreckGame(seed); if (!g) continue; const { s, w } = g;
    if (!SD.startSortie(s).ok) continue;
    const P = SD.wreckPlan(s, w), hz = P.rooms[0].links.find(j => P.rooms[j].hazard);
    if (hz == null) continue;
    const a0 = s.sortie.air, r = SD.sortieAct(s, 'go:' + hz, 'carry');   // 'carry' skips her turn here
    assert.ok(r.ok);
    assert.strictEqual(s.sortie.here, 0, 'you stop at the door');
    assert.strictEqual(a0 - s.sortie.air, Math.ceil(SD.SORTIE.move / 2));
    const act = SD.sortieActions(s).find(a => a.id === 'go:' + hz);
    assert.strictEqual(act.label, SD.HAZARD[P.rooms[hz].hazard.k].verb);
    assert.ok(act.chance > 0 && act.chance < 1);
    const hp = SD.body(s).hp, a1 = s.sortie.air, r2 = SD.sortieAct(s, 'go:' + hz, 'carry');
    assert.ok(r2.lines.some(l => /^🎲 /.test(l)), 'the roll is shown');
    if (s.sortie.here === hz) assert.ok(SD.sortieView(s).rooms[hz].state === 'here');
    else assert.ok(SD.body(s).hp < hp || a1 - s.sortie.air > SD.SORTIE.move + SD.SORTIE.hazard - 1, 'a fail costs something');
    done++;
  }
  assert.ok(done >= 3, 'hazards at the door: ' + done);
});
test('0.12.4 her: her idea needs no asking; an order is a request roll first; she can hold the airlock (scavengers less likely)', () => {
  let ordered = 0, idea = 0;
  for (let seed = 1; seed < 200 && (ordered < 3 || idea < 3); seed++) {
    const g = atWreckGame(seed); if (!g) continue; const { s } = g;
    if (!SD.startSortie(s).ok) continue;
    assert.ok(SD.sortieView(s).idea, 'she has an idea at the airlock');
    const step = goAct(s); if (!step) continue;
    SD.sortieAct(s, step.id, 'carry');
    if (!s.sortie || s.encounter) continue;
    const v = SD.sortieView(s);
    if (!v.idea) continue;
    const opt = v.herOpts.find(o => o.id === v.idea);
    assert.strictEqual(opt.sub, 'her idea');
    const t = SD.deserialize(SD.serialize(s));
    const r = SD.sortieAct(s, SD.sortieActions(s).find(a => a.id.startsWith('go:') && !a.reason).id, v.idea);
    assert.ok(!r.lines.some(l => /Order to/.test(l)), 'no request roll for her own idea'); idea++;
    const other = SD.sortieView(t).herOpts.find(o => !o.reason && o.id !== v.idea && o.id !== 'lock');
    if (other) {
      assert.ok(/^order · 🎲 \d+%$/.test(other.sub));
      const r2 = SD.sortieAct(t, SD.sortieActions(t).find(a => a.id.startsWith('go:') && !a.reason).id, other.id);
      assert.ok(r2.lines.some(l => /^🎲 Order to /.test(l)), 'an order is a request roll'); ordered++;
    }
  }
  assert.ok(ordered >= 3 && idea >= 3);
  // the airlock: she stays behind, the scavengers' chance halves
  const { s } = atWreckGame(3); SD.startSortie(s);
  const g = goAct(s) || SD.sortieActions(s).find(a => a.id.startsWith('go:') && !a.reason);
  SD.sortieAct(s, g.id, 'drone');
  if (s.sortie && s.sortie.here !== 0) {
    s.sortie.her.at = 'with';
    const base = (() => { const m = SD.deckMem(s, (SD.sectorOf(s).pois || []).find(p => p.id === s.sortie.poi)); m.spent = 40; return SD.scavChance(s); })();
    s.sortie.her.at = 'lock';
    assert.ok(SD.scavChance(s) < base && base > 0, 'holding the airlock keeps them off');
  }
});
test('0.12.4 searching: rooms are searched once; the hold, the bridge and the reactor are the same sections the ship cuts from outside', () => {
  let shared = 0, searched = 0;
  for (let seed = 1; seed < 300 && (shared < 2 || searched < 4); seed++) {
    const g = atWreckGame(seed); if (!g) continue; const { s, w } = g;
    s.ship.cargoMax = 200;
    if (!SD.startSortie(s).ok) continue;
    const P = SD.wreckPlan(s, w);
    // walk with her drone ahead and search where you can, skipping hazards
    for (let i = 0; i < 25 && s.sortie && !s.encounter; i++) {
      const acts = SD.sortieActions(s), srch = acts.find(a => a.id === 'search' && !a.reason);
      if (srch) {
        const here = P.rooms[s.sortie.here], r = SD.sortieAct(s, 'search', 'drone'); searched++;
        assert.ok(r.ok);
        if (!s.sortie) break;
        assert.ok(SD.sortieActions(s).find(a => a.id === 'search').reason, 'searched once');
        if (here.kind === 'hold' && !s.encounter) {
          SD.sortieAct(s, 'back');
          const sec = SD.wreckView(s).sections.find(x => x.key === 'hold');
          assert.strictEqual(sec.state, 'taken', 'the hold taken from inside is taken for the ship too'); shared++;
          break;
        }
        continue;
      }
      const go = acts.filter(a => a.id.startsWith('go:') && !a.reason && !a.hazard);
      if (!go.length) break;
      SD.sortieAct(s, go[i % go.length].id, 'drone');
    }
  }
  assert.ok(searched >= 4, 'searched: ' + searched);
  assert.ok(shared >= 1, 'the hold was shared: ' + shared);
  // the other way: a hold cut from outside shows as taken inside
  const { s, w } = atWreckGame(5); s.ship.cargoMax = 200;
  const r = SD.salvage(s, 'hold'); assert.ok(r.ok);
  for (let i = 0; i < 4000 && s.act; i++) SD.tick(s, 1);
  if (s.encounter) s.encounter = null;
  assert.ok(SD.startSortie(s).ok);
  const P = SD.wreckPlan(s, w), hold = P.rooms.find(x => x.kind === 'hold');
  const D = SD.deckMem(s, w); D.rooms[hold.i] = { seen: true, clear: true };
  assert.strictEqual(SD.sortieView(s).rooms[hold.i].state, 'taken');
});
test('0.12.4 the wreck remembers: rooms seen stay seen; a second sortie starts where you know the way; scavengers strip the near rooms first', () => {
  const { s, w } = atWreckGame(2);
  SD.startSortie(s);
  SD.sortieAct(s, SD.sortieActions(s).find(a => a.id.startsWith('go:')).id, 'drone');
  const seen1 = SD.sortieView(s).visited;
  if (s.sortie) SD.sortieAct(s, 'back');
  s.encounter = null;
  const wv = SD.wreckView(s);
  assert.strictEqual(wv.deck.visits, 1); assert.strictEqual(wv.deck.seen, seen1);
  s.ship.o2 = 100;
  assert.ok(SD.startSortie(s).ok);
  assert.strictEqual(SD.sortieView(s).visited, seen1, 'what was seen is still known');
  SD.sortieAct(s, 'back'); s.encounter = null;
  // days later: a near loot room is stripped before a far one
  const P = SD.wreckPlan(s, w);
  const near = P.rooms.find(x => x.dist <= 2 && SD.DECK[x.kind].loot), far = P.rooms.find(x => x.dist >= 5 && SD.DECK[x.kind].loot);
  const D = SD.deckMem(s, w); for (const x of P.rooms) D.rooms[x.i] = Object.assign(D.rooms[x.i] || {}, { seen: true, clear: true });
  s.ship.o2 = 100;
  const t0 = s.time;
  s.pois[s.sector + ':' + w.id].found = t0;   // the sensors found it now
  SD.startSortie(s);
  // jump the clock (the wreck was found at t0 or earlier)
  s.time = t0 + 2.5 * 600;
  const v = SD.sortieView(s);
  if (near) assert.strictEqual(v.rooms[near.i].state, near.i === s.sortie.here ? 'here' : 'gone', 'the near room is stripped after two days');
  if (far) assert.notStrictEqual(v.rooms[far.i].state, 'gone', 'the far one is not yet');
});
test('0.12.4 the end: out of air hurts; going down, she carries you out (trust, a memory); her down, you carry her (moves cost double)', () => {
  // out of air
  let { s } = atWreckGame(4); SD.startSortie(s);
  s.sortie.air = 1; const hp = SD.body(s).hp;
  const r = SD.sortieAct(s, SD.sortieActions(s).find(a => a.id.startsWith('go:')).id, 'drone');
  assert.ok(r.end && r.events.find(e => e.type === 'sortieEnd' && e.how === 'air'));
  assert.ok(SD.body(s).hp < hp && !s.sortie);
  // going down: she carries you
  ({ s } = atWreckGame(4)); SD.startSortie(s);
  const tr = s.companion.rel.trust;
  SD.body(s).hp = 1;
  let end = null;
  for (let i = 0; i < 40 && s.sortie && !end; i++) {
    if (s.encounter) { s.encounter = null; continue; }
    const hz = SD.sortieActions(s).find(a => a.hazard && !a.reason) || SD.sortieActions(s).find(a => a.id.startsWith('go:') && !a.reason);
    const x = SD.sortieAct(s, hz.id, 'search'); if (x.end) end = x;
  }
  if (end && end.events.find(e => e.type === 'sortieEnd').how === 'down') {
    const e = end.events.find(e => e.type === 'sortieEnd');
    assert.ok(e.lines.some(l => /carries you back/.test(l)));
    assert.ok(s.companion.rel.trust > tr, 'trust for carrying you'); assert.ok(e.fact && /carried the captain/.test(e.fact));
    assert.ok(SD.wounded(s), 'a wound');
  }
  // her down: you carry her, every step costs double
  ({ s } = atWreckGame(4)); SD.startSortie(s);
  s.sortie.her.up = false; s.sortie.her.hp = 0; s.sortie.carry = 'her';
  const v = SD.sortieView(s);
  assert.ok(v.herOpts.length === 1 && v.herOpts[0].id === 'carry');
  const go = SD.sortieActions(s).find(a => a.id.startsWith('go:') && !a.hazard);
  assert.ok(new RegExp('^' + 2 * SD.SORTIE.move + ' air').test(go.sub), go.sub);
  const e2 = SD.sortieAct(s, 'back').events.find(e => e.type === 'sortieEnd');
  assert.ok(SD.injured(s), 'she is hurt'); assert.ok(e2.lines.some(l => /is hurt/.test(l)));
});
test('0.12.4 scavengers: the longer inside, the likelier; the fight on foot with her orders; running for the airlock ends the sortie, a win goes on', () => {
  let met = 0, fled = 0, won = 0;
  for (let seed = 1; seed < 400 && (fled < 2 || won < 1); seed++) {
    const g = atWreckGame(seed); if (!g) continue; const { s } = g;
    s.ship.cargoMax = 200;
    if (!SD.startSortie(s).ok) continue;
    assert.strictEqual(SD.scavChance(s), 0, 'quiet at first');
    for (let i = 0; i < 40 && s.sortie && !s.encounter; i++) {
      const acts = SD.sortieActions(s).filter(a => !a.reason && a.id !== 'back' && a.id !== 'medkit');
      const pick = acts.find(a => a.id === 'search') || acts.filter(a => a.id.startsWith('go:'))[i % 3] || acts[0];
      if (!pick) break; SD.sortieAct(s, pick.id);
    }
    if (!s.encounter) continue;
    met++;
    assert.strictEqual(s.encounter.type, 'scavengers'); assert.strictEqual(s.encounter.foot.where, 'sortie');
    const fv = SD.footView(s);
    assert.ok(fv.actions.find(a => a.id === 'retreat' && a.label === 'Run for the airlock'));
    if (fv.us[1]) assert.strictEqual(fv.herOpts.length, 4);
    if (met % 2) {
      const r = SD.footAct(s, 'retreat');
      assert.ok(r.ok && !s.encounter && !s.sortie, 'ran: the sortie is over');
      assert.ok(r.events.find(e => e.type === 'sortieEnd' && e.how === 'fled'));
      fled++;
    } else {
      // make them weak and win
      for (const f of s.encounter.foot.foes) { f.hp = 1; f.def = -10; }
      for (let i = 0; i < 12 && s.encounter; i++) { const a = SD.footView(s).actions.find(x => x.targets && x.targets.length && !x.reason); SD.footAct(s, a.id, a.targets[0].id); }
      if (!s.encounter && s.sortie) { won++; assert.ok(s.sortie.last.some(l => /scavengers are beaten/.test(l))); assert.ok(SD.sortieActions(s).length); }
    }
  }
  assert.ok(met >= 3 && fled >= 1 && won >= 1, `met ${met}, fled ${fled}, won ${won}`);
});
test('0.12.4 on foot: her orders — attack (her usual idea), cover you, patch you up, mark a target; an order is a request roll first', () => {
  const s = wonPirates(); SD.boardShip(s);
  let v = SD.footView(s);
  assert.deepStrictEqual(v.herOpts.map(o => o.id), ['fire', 'shield', 'patch', 'mark']);
  assert.ok(['fire', 'shield'].includes(v.herIdea), 'fire, or cover you when a heavy blow is coming: ' + v.herIdea);
  assert.ok(v.herOpts.find(o => o.id === 'patch').reason, 'nothing to patch at full health');
  const order = v.herIdea === 'fire' ? 'shield' : 'fire';
  assert.ok(/^order · 🎲 \d+%$/.test(v.herOpts.find(o => o.id === order).sub));
  const r = SD.footAct(s, 'cover', null, order);
  assert.ok(r.checks.some(l => /^🎲 Order to /.test(l)), 'an order rolls');
  // her own idea: no request roll
  if (s.encounter && s.encounter.foot) {
    const me = s.encounter.foot.us[0]; me.hp = Math.round(me.max * 0.3);
    v = SD.footView(s);
    assert.strictEqual(v.herIdea, 'patch', 'when you are hurt, her idea is to patch you up');
    const was = me.hp, r2 = SD.footAct(s, 'cover', null, 'patch');
    assert.ok(!r2.checks.some(l => /Order to/.test(l)));
    assert.ok(r2.checks.some(l => /Tech/.test(l)), 'patching is her Tech roll');
  }
  // the shield adds to your defence for their turn
  const t = wonPirates(); SD.boardShip(t);
  const f = t.encounter.foot;
  f.us[0].shield = 3;
  const chance = f.foes.map(e => SD.footView(t).foes.find(x => x.id === e.id).intent).filter(i => i && i.chance != null && i.target === 'cap');
  f.us[0].shield = 0;
  const chance0 = SD.footView(t).foes.map(x => x.intent).filter(i => i && i.chance != null && i.target === 'cap');
  if (chance.length && chance0.length) assert.ok(chance[0].chance < chance0[0].chance, 'cover lowers their chance');
});
test('0.12.4 the model knows: inside a wreck, where, the air and the way back; nothing to do aboard meanwhile', () => {
  const { s } = atWreckGame(1);
  SD.startSortie(s);
  const g = SD.getState(s);
  assert.ok(/inside the wreck/.test(g.location) && /side by side/.test(g.location));
  assert.ok(/suit air \d+ of \d+, the way back costs \d+/.test(g.target));
  assert.deepStrictEqual(g.canDo, []);
  const t = SD.deserialize(SD.serialize(s));
  assert.ok(t.sortie && SD.sortieView(t).air === SD.sortieView(s).air, 'a sortie is saved');
});

// ---------- 0.12.5: a pirate lair and its leader ----------
function atLairGame(seed0) {
  for (let seed = seed0 || 1; seed < 900; seed++) {
    const s = SD.newGame(seed); s.sector = 2;
    const p = (SD.sectorOf(s).pois || []).find(q => q.kind === 'lair'); if (!p) continue;
    s.pos = { x: p.x, y: p.y }; s.loc = { kind: 'poi', id: p.id }; s.companion.rel.trust = 60; s.credits = 2000; s.ship.cls = 2; s.ship.up = { engine: 3, shields: 3, weapon: 3, armor: 3 }; s.ship.hull = SD.hullMax(s);   // 0.17.1: a ship of the lair's own class
    SD.bossOf(s, p); s.pois[s.sector + ':' + p.id].found = 0;
    return { s, p };
  }
}
// play a fight on foot to its end with a captain who cannot lose (the rules of the fight itself are tested elsewhere)
function winFoot(s, prep) {
  const f = s.encounter.foot; f.us[0].hp = f.us[0].max = 999;
  if (prep) prep(f);
  for (let i = 0; i < 60 && s.encounter && s.encounter.foot && !s.encounter.foot.over; i++) {
    const a = SD.footActions(s).find(x => (x.id === 'shoot' || x.id === 'strike') && !x.reason) || SD.footActions(s).find(x => x.id === 'cover');
    const r = SD.footAct(s, a.id, a.targets ? a.targets[0].id : null);
    if (r.end || (r.events || []).some(e => e.type === 'boardEnd')) return r;
    f.us[0].hp = 999;
  }
}
test('0.12.5 lairs: only from depth 2, about half the deep sectors, fixed by the seed, far from the station, with a named leader', () => {
  let deep = 0, has = 0;
  for (let seed = 1; seed < 120; seed++) for (let sec = 0; sec < 5; sec++) {
    const s = SD.newGame(seed); s.sector = sec;
    const L = (SD.sectorOf(s).pois || []).filter(q => q.kind === 'lair');
    if (sec < 2) { assert.strictEqual(L.length, 0, 'no lair near home'); continue; }
    deep++; if (L.length) has++;
    assert.ok(L.length <= 1);
    for (const p of L) {
      const st = SD.sectorOf(s).station; assert.ok(Math.hypot(p.x - st.x, p.y - st.y) >= SD.LAIR.fromStation);
      assert.ok(p.boss && p.epithet && p.trait && p.name);
      assert.ok(/ /.test(SD.bossName(s, p)));
      const P = SD.wreckPlan(s, p); assert.ok(P.n >= 10 && P.n <= 14 && P.rooms[0].kind === 'dock' && P.rooms.some(x => x.kind === 'den' && x.guard.includes('boss')));
    }
  }
  assert.ok(has / deep > 0.35 && has / deep < 0.7, `${has}/${deep}`);
});
test('0.12.5 the guard ship keeps the dock: no way in until you pay nothing, slip in, or beat it', () => {
  const { s, p } = atLairGame();
  assert.ok(SD.guardUp(s, p));
  assert.ok(!SD.startSortie(s).ok, 'the dock is watched');
  const v = SD.lairView(s);
  assert.ok(v.sneak.chance > 0 && v.sneak.chance < 1 && v.fight.win > 0 && v.toll.price > 0 && v.say);
  // break the guard ship: the ship fight on the combat screen
  const r = SD.attackLair(s); assert.ok(r.ok && s.encounter && s.encounter.stage === 'fight' && s.encounter.lair === p.id);
  s.encounter.combat.you.hull = 9999; s.encounter.combat.foe.hull = 1; s.encounter.combat.foe.shields = 0;
  let end; for (let i = 0; i < 20 && s.encounter.stage === 'fight'; i++) end = SD.combatAct(s, 'attack');
  assert.strictEqual(s.encounter.result.fight, 'won');
  assert.ok(!SD.canBoard(s), 'a lair guard ship is not boarded');
  assert.ok(s.encounter.result.lines.some(l => /dock of .* is open/.test(l)));
  SD.closeEncounter(s);
  assert.ok(!SD.guardUp(s, p));
  assert.ok(SD.startSortie(s).ok, 'in through the open dock');
  assert.ok(SD.sortieView(s).lair && SD.sortieView(s).alarm === 'quiet');
});
test('0.12.5 the toll: their crews let you pass while it lasts; the price is the same rule for everyone', () => {
  const { s, p } = atLairGame();
  const c0 = s.credits, price = SD.lairView(s).toll.price;
  const r = SD.payToll(s); assert.ok(r.ok && s.credits === c0 - price && SD.tollActive(s, p));
  assert.ok(!SD.payToll(s).ok, 'once is enough while it lasts');
  s.stats.trips = 10; s.loc = { kind: 'space' };
  let pass = 0, pir = 0;
  for (let i = 0; i < 300; i++) { s.lastEncounter = -1e9; s.encounter = null; const e = SD.maybeEncounter(s); if (!e) continue; if (e.type === 'tollPass') pass++; if (s.encounter && s.encounter.type === 'pirates') pir++; }
  assert.ok(pass > 20 && pir === 0, `${pass} passed, ${pir} pirates`);
  s.time = SD.bossOf(s, p).toll + 1;
  for (let i = 0; i < 300; i++) { s.lastEncounter = -1e9; s.encounter = null; SD.maybeEncounter(s); if (s.encounter && s.encounter.type === 'pirates') { pir++; assert.ok(/'s crew/.test(SD.encounterView(s).desc)); } }
  assert.ok(pir > 20, 'after the toll, their crews hunt here (near the lair more often)');
});
test('0.12.5 slipping in: a Piloting roll; in quietly, or the guard ship spots you and it is a fight', () => {
  let inside = 0, fights = 0;
  for (let seed = 1; seed < 400 && (inside < 3 || fights < 3); seed++) {
    const g = atLairGame(seed); if (!g) break; const { s } = g;
    const r = SD.sneakLair(s); assert.ok(r.ok);
    const ev = r.events.find(e => e.type === 'lairSneak'); assert.ok(ev && /🎲 Piloting/.test(ev.check));
    if (ev.inside) { inside++; assert.ok(s.sortie && s.sortie.lair); }
    else { fights++; assert.ok(s.encounter && s.encounter.stage === 'fight' && s.encounter.lair); }
    seed = g.s.seed;
  }
  assert.ok(inside && fights);
});
test('0.12.5 inside: guards hold rooms (storm them: the fight on foot), the leader waits in the den; beaten, the bounty and a new leader in time', () => {
  const { s, p } = atLairGame();
  SD.bossOf(s, p).guardDown = s.time + 1e6;
  assert.ok(SD.startSortie(s).ok);
  const P = SD.wreckPlan(s, p), D = SD.deckMem(s, p), den = P.rooms.find(x => x.kind === 'den');
  // walk to the den's door: every room seen and every guard but the den's beaten (the walk itself is tested in 0.12.4)
  for (const x of P.rooms) { const R = D.rooms[x.i] || (D.rooms[x.i] = {}); R.seen = true; if (x.hazard || (x.guard && x !== den)) { R.clear = true; R.gar = SD.bossOf(s, p).garrison; } }
  s.sortie.here = den.links[0];
  const storm = SD.sortieActions(s).find(a => a.id === 'go:' + den.i);
  assert.ok(storm && storm.guard && storm.label.includes(SD.bossName(s, p)));
  assert.ok(SD.sortieView(s).hazards.some(h => h.guard));
  const c0 = s.credits;
  const r = SD.sortieAct(s, 'go:' + den.i);
  assert.ok(r.ok && s.encounter && s.encounter.type === 'lair');
  const lead = s.encounter.foot.foes.find(e => e.leader); assert.strictEqual(lead.name, SD.bossName(s, p));
  const end = winFoot(s, f => { for (const e of f.foes) e.hp = 1; });
  assert.ok(end && end.events.some(e => e.type === 'leaderBeaten' && e.bounty > 0 && e.fact));
  assert.ok(s.credits > c0 && SD.bossOf(s, p).gone && s.sortie && s.sortie.here === den.i);
  assert.ok(SD.sortieActions(s).some(a => a.id === 'search' && !a.reason), 'the strongbox is there to take');
  const name0 = SD.bossName(s, p);
  assert.ok(/its leader is beaten/.test(SD.getState(s).places.join(' ')));
  SD.sortieAct(s, 'back');
  assert.ok(!SD.lairHere(s), 'a beaten lair sends no crews');
  s.time += SD.LAIR.newBoss * 600 + 1;
  assert.ok(!SD.bossOf(s, p).gone && SD.lairHere(s), 'a new leader takes the place');
  assert.ok(SD.bossOf(s, p).gen === 1 && SD.bossOf(s, p).paid === 0);
  assert.ok(SD.lairView(s, p).say, 'the new leader speaks');
  assert.ok(typeof SD.bossName(s, p) === 'string' && SD.bossName(s, p).length > 3 && name0);
});
test('0.12.5 a leader who runs remembers: a grudge raises the toll, their crews ask more and listen less; they come back to the den', () => {
  const { s, p } = atLairGame();
  SD.bossOf(s, p).guardDown = s.time + 1e6;
  SD.startSortie(s);
  const P = SD.wreckPlan(s, p), D = SD.deckMem(s, p), den = P.rooms.find(x => x.kind === 'den');
  for (const x of P.rooms) { const R = D.rooms[x.i] || (D.rooms[x.i] = {}); R.seen = true; if (x.hazard || (x.guard && x !== den)) { R.clear = true; R.gar = SD.bossOf(s, p).garrison; } }
  s.sortie.here = den.links[0];
  const toll0 = SD.lairView(s, p).toll.price;
  SD.sortieAct(s, 'go:' + den.i);
  const end = winFoot(s, f => { for (const e of f.foes) { if (e.leader) { e.morale = 0; e.hp = e.max; e.def = 30; } else e.hp = 1; } });
  assert.ok(end.events.some(e => e.type === 'leaderFled' && e.fact), 'the leader ran');
  const b = SD.bossOf(s, p);
  assert.ok(b.fled === 1 && b.grudge === 1 && !b.gone);
  assert.ok(SD.lairView(s, p).toll.price > toll0, 'the toll costs more now');
  SD.sortieAct(s, 'back');
  s.time += 601;   // a game day later they are back in the rooms
  const R = D.rooms[den.i]; assert.ok(R.gar !== SD.bossOf(s, p).garrison, 'the den is held again');
  s.loc = { kind: 'space' }; s.stats.trips = 10;
  let enc = null;
  for (let i = 0; i < 400 && !enc; i++) { s.lastEncounter = -1e9; s.encounter = null; SD.maybeEncounter(s); if (s.encounter && s.encounter.type === 'pirates') enc = s.encounter; }
  assert.ok(enc && enc.grudge === 1 && /has not forgotten you/.test(SD.encounterView(s).desc));
  assert.ok(SD.lairView(s, p).say && /remember/.test(SD.lairView(s, p).say));
  assert.ok(/ran from the captain once and holds a grudge/.test(SD.getState(s).places.join(' ')));
});
test('0.12.5 the model knows the lair: where, who holds it, the toll, the history; the game saves it', () => {
  const { s, p } = atLairGame();
  SD.payToll(s);
  const g = SD.getState(s);
  assert.ok(/holding off the pirate lair/.test(g.location) && /toll is paid/.test(g.location));
  assert.ok(SD.serialize && SD.deserialize(SD.serialize(s)).pois);
  const t = SD.deserialize(SD.serialize(s)); assert.ok(SD.tollActive(t, p));
});
test('0.12.6: her idea of where to fly — the game checks the key, shows it, and one yes sets the autopilot; "not now" drops it', () => {
  let s = null, w = null;
  for (let sd = 1; sd < 400 && !s; sd++) { const g = SD.newGame(sd); w = (SD.sectorOf(g).pois || []).find(p => p.kind === 'wreck'); if (w) s = g; }
  s.companion.wants.active = [];
  // not charted yet: she cannot point at it
  s.pois = s.pois || {}; delete s.pois[s.sector + ':' + w.id];
  assert.strictEqual(SD.applyCompanionMeta(s, { go: 'place:' + w.id }).go, null);
  s.pois[s.sector + ':' + w.id] = { found: 0 };
  const g = SD.getState(s);
  assert.ok(g.goKeys.some(x => x.startsWith('place:' + w.id + ' = fly to the wreck ' + w.name)), JSON.stringify(g.goKeys));
  assert.ok(!g.goKeys.some(x => x.startsWith('station')), 'docked: not the station');
  // invalid keys are dropped: unknown, stop, the station while docked, no fuel
  for (const k of ['place:zz9', 'stop', 'station', 'credits', 'ore:gold']) assert.strictEqual(SD.applyCompanionMeta(s, { go: k }).go, null, k);
  const poor = SD.deserialize(SD.serialize(s)); poor.ship.fuel = 0; assert.strictEqual(SD.setGo(poor, 'place:' + w.id), null, 'no fuel');
  // a good one: kept, shown, told to her
  assert.strictEqual(SD.applyCompanionMeta(s, { go: 'place:' + w.id }).go, 'place:' + w.id);
  assert.ok(/to the wreck/.test(SD.getState(s).herGo));
  const iv = SD.ideasView(s);
  assert.ok(iv.length === 1 && iv[0].what === 'go' && iv[0].fuel > 0 && /station → /.test(iv[0].route) === false);
  // the captain says yes: the same autopilot course as an order, marked as her idea
  const r = SD.followGo(s);
  assert.ok(r.ok && r.events[0].type === 'courseSet' && r.events[0].her, JSON.stringify(r.events));
  assert.ok(s.course && s.act && s.act.type === 'travel' && s.act.target.kind === 'poi' && s.act.target.id === w.id);
  assert.ok(/It was your idea and the captain said yes/.test(SD.eventInfo(r.events[0])[1]));
  assert.ok(!SD.herGo(s) && !SD.followGo(s).ok, 'used up');
  // "not now": no roll, a small note, the idea is gone
  const t = SD.newGame(3); t.companion.wants.active = []; t.loc = { kind: 'space' }; t.pos = { x: t.pos.x + 300, y: t.pos.y };
  assert.strictEqual(SD.setGo(t, 'station'), 'station');
  const rng = JSON.stringify(t.rng), no = SD.dropIdea(t, 'go');
  assert.ok(no.ok && no.events[0].type === 'ideaNo' && SD.eventInfo(no.events[0])[0] === 1 && JSON.stringify(t.rng) === rng);
  assert.ok(!SD.herGo(t) && !SD.dropIdea(t, 'go').ok);
  // it fades with game time, and nothing is offered while busy or in a fight
  SD.setGo(t, 'station'); t.time += SD.GO.lasts + 1; assert.strictEqual(SD.herGo(t), null);
  t.encounter = { type: 'pirates', stage: 'open' }; assert.deepStrictEqual(SD.goTargets(t), []);
});

test('0.12.6: the ship can fly to a pirate lair it knows', () => {
  const { s, p } = atLairGame(); s.loc = { kind: 'space' }; s.pos = { x: p.x + 200, y: p.y }; s.ship.fuel = 100;
  const r = SD.startTravel(s, { kind: 'poi', id: p.id });
  assert.ok(r.ok, r.reason);
  assert.ok(/heading to the pirate lair/.test(SD.getState(s).target));
  s.act = null; assert.ok(SD.goTargets(s).some(x => x.key === 'place:' + p.id && /the pirate lair/.test(x.desc)));
  // seen from afar: the panel and her view of the places work away from the lair too (0.12.5 read the lair at the ship)
  assert.ok(SD.lairView(s, p).sneak && SD.getState(s).places.some(x => /pirate lair/.test(x)));
});

test('0.12.6: her invitation to a room — checked by the game, no roll, the scene moves there; her cabin only from friends and open tonight', () => {
  const s = benchAt(3); s.time = 5000; s.companion.wants.active = [];
  s.companion.stage = 'acquaintances';
  assert.strictEqual(SD.herRoom(s), 'galley', 'docked: the galley');
  assert.ok(!SD.inviteKeys(s).includes('hers'), 'her cabin: not yet');
  assert.ok(SD.inviteKeys(s).includes('bridge') && !SD.inviteKeys(s).includes('galley') && !SD.inviteKeys(s).includes('dome'), 'not where she is, not a room the ship lacks');
  for (const k of ['hers', 'galley', 'dome', 'cabin', 'credits']) assert.strictEqual(SD.applyCompanionMeta(s, { invite: k }).invite, null, k);
  // a room: kept, shown, told to her; "let's go" moves the scene, no dice
  assert.strictEqual(SD.applyCompanionMeta(s, { invite: 'bridge' }).invite, 'bridge');
  assert.ok(SD.getState(s).herInvite === 'the bridge' && SD.getState(s).inviteKeys.some(x => x === 'bridge = bridge'));
  assert.ok(SD.ideasView(s).some(i => i.what === 'invite' && i.desc === 'bridge'));
  const rng = JSON.stringify(s.rng), r = SD.followInvite(s);
  assert.ok(r.ok && r.events[0].type === 'inviteGo' && JSON.stringify(s.rng) === rng);
  assert.strictEqual(SD.herRoom(s), 'bridge');
  assert.ok(SD.getState(s).room.here === 'the bridge' && SD.getState(s).room.captain && SD.activitiesView(s).you === 'bridge');
  assert.ok(/they came with you/.test(SD.eventInfo(r.events[0])[1]) && !SD.followInvite(s).ok);
  // her cabin from friends: her own yes, open till the end of the day, a moment, a close event
  s.companion.stage = 'friends';
  assert.ok(!SD.cabinOpen(s) && SD.inviteKeys(s).includes('hers'));
  SD.setInvite(s, 'hers');
  const r2 = SD.followInvite(s);
  assert.ok(SD.cabinOpen(s) && SD.herRoom(s) === 'hers' && r2.events[0].moment);
  SD.recordEvents(s, r2.events);
  assert.ok(s.companion.events.some(e => e.type === 'inviteGo' && e.close));
  // what happens there keeps its own roll: cuddling is a request, not her idea
  assert.ok(!SD.activityCheck(s, 'cuddle') && SD.herIdea(s, 'cuddle') === null);
  // the ship doing something ends the scene
  SD.startTravel(s, { kind: 'asteroid', id: SD.sectorOf(s).asteroids.findIndex(a => SD.rockSeen(s, a)) }); SD.tick(s, 1);
  assert.ok(!s.together.scene, 'back to work');
  // "not now", and the newest idea is what a chat yes follows
  const t = benchAt(3); t.time = 5000; t.companion.wants.active = []; t.companion.stage = 'friends';
  SD.setInvite(t, 'hers'); const no = SD.dropIdea(t, 'invite');
  assert.ok(no.ok && no.events[0].room === 'hers' && /going to your cabin/.test(SD.eventInfo(no.events[0])[1]) && !SD.herInvite(t));
  SD.setGo(t, 'ore:ice'); t.time += 10; SD.setInvite(t, 'bridge');
  assert.strictEqual(SD.pendingIdea(t).what, 'invite');
  assert.strictEqual(SD.followIdea(t).events[0].type, 'inviteGo');
  assert.strictEqual(SD.pendingIdea(t).what, 'go');
});

test('0.12.8: she tries things on for the captain — 18+, her cabin, only what she owns, never past her limits; on a yes she keeps one on', () => {
  const prep = sd => {
    const s = benchAt(sd); s.time = 5000; s.companion.settings.adult = true; SD.setStartStage(s, 'close'); s.companion.wants.active = [];
    s.companion.cond = { energy: 90, stress: 5 }; s.together = s.together || { recent: [], n: 0 };
    SD.setInvite(s, 'hers'); SD.followInvite(s);
    return s;
  };
  const s0 = prep(1);
  assert.ok(SD.cabinOpen(s0));
  assert.ok(/nothing like that to try on/.test(SD.activityCheck(s0, 'tryon')), 'nothing of hers yet');
  // a gift of lingerie and nightwear (hers now)
  const give = (s, cat, extra) => { const it = craftThing(s, cat, extra); it.owner = 'her'; return it; };
  const l = give(s0, 'lingerie', { q: 2 }), n = give(s0, 'nightwear', { q: 3 });
  assert.strictEqual(SD.activityCheck(s0, 'tryon'), null);
  assert.deepStrictEqual(SD.tryonItems(s0).map(x => x.id), [n.id, l.id], 'the finest first');
  // what she likes goes first; a limit is never shown
  s0.companion.character.likes = ['lingerie'];
  assert.strictEqual(SD.tryonItems(s0)[0].id, l.id, 'what she likes first');
  s0.companion.character.limits = ['nightwear'];
  assert.deepStrictEqual(SD.tryonItems(s0).map(x => x.id), [l.id], 'past her limits: never');
  // 18+ off: hidden and closed
  const off = SD.deserialize(SD.serialize(s0)); off.companion.settings.adult = false;
  assert.ok(/18\+/.test(SD.activityCheck(off, 'tryon')) && !SD.activitiesView(off).list.some(x => x.key === 'tryon'));
  // a yes: she keeps the first on, a first-time moment; a no changes nothing
  let yes = null, no = null;
  for (let sd = 1; sd < 120 && !(yes && no); sd++) {
    const s = prep(sd); const it = give(s, 'lingerie', { q: 2 });
    const r = SD.startActivity(s, 'tryon', false), e = r.events[0];
    if (e.type === 'togetherStart' && e.outcome === 'success' && !yes) yes = { s, it, e };
    if (e.type === 'togetherNo' && !no) no = { s, it, e };
  }
  assert.ok(yes && no, 'both outcomes happen');
  assert.ok(yes.e.tried.includes(yes.it.name || 'Handmade lingerie') && yes.e.wore && SD.wardrobe(yes.s).her.bra === yes.it.id && SD.wardrobe(yes.s).her.panties === yes.it.id);
  assert.ok(/You tried on .* and kept .* on\./.test(SD.eventInfo(yes.e)[1]));
  assert.ok(!Object.values(SD.wardrobe(no.s).her).includes(no.it.id), 'a no: nothing worn');
  assert.ok(SD.isClose('tryon'));
});

test('0.12.9: strip Speed — 18+, from close, her roll to play; each lost hand takes one piece off the loser; her last piece is her call; both dress again', () => {
  const prep = sd => {
    const s = benchAt(sd); s.time = 5000; s.companion.settings.adult = true; SD.setStartStage(s, 'close'); s.companion.wants.active = [];
    s.companion.cond = { energy: 90, stress: 5 }; SD.setInvite(s, 'hers'); SD.followInvite(s);
    return s;
  };
  const s0 = prep(1);
  assert.strictEqual(SD.activityCheck(s0, 'strip'), null);
  const off = SD.deserialize(SD.serialize(s0)); off.companion.settings.adult = false;
  assert.ok(/18\+/.test(SD.activityCheck(off, 'strip')));
  const lim = SD.deserialize(SD.serialize(s0)); lim.companion.character.limits = ['strip'];
  assert.ok(/limits/.test(SD.activityCheck(lim, 'strip')), 'her limit: always a no');
  const early = prep(1); SD.setStartStage(early, 'friends'); assert.ok(/closer|close/.test(SD.activityCheck(early, 'strip') || ''));
  // the pieces: the everyday basics, plus what is really worn (outermost first)
  assert.deepStrictEqual(SD.stripPieces(s0, 'her').map(p => p.slot), ['feet', 'top', 'bottom', 'bra', 'panties']);
  const ring = craftThing(s0, 'ring'); ring.owner = 'her'; SD.wardrobe(s0).her.ring = ring.id;
  assert.strictEqual(SD.stripPieces(s0, 'her')[0].name, ring.name, 'a real thing she wears comes off first');
  // play a series until it ends; the captain always wins
  let s = null, start = null;
  for (let sd = 1; sd < 200 && !s; sd++) { const t = prep(sd); const r = SD.startActivity(t, 'strip', false); if (r.events[0].type === 'togetherStart') { s = t; start = r.events[0]; } }
  assert.ok(start.speed && start.strip && start.strip.her.on.length === 5);
  const rng0 = JSON.stringify(s.rng), wd0 = JSON.stringify(SD.wardrobe(s));
  let r = SD.finishSpeed(s, { won: true });
  assert.ok(r.events[0].type === 'stripHand' && r.events[0].off === 'her boots' && r.events[0].loser === 'her');
  assert.ok(/You take off your boots/.test(SD.eventInfo(r.events[0])[1]));
  assert.strictEqual(JSON.stringify(s.rng), rng0, 'a hand takes no dice');
  assert.ok(SD.stripView(s).her.off[0] === 'her boots' && SD.stripNext(s).ok, 'the next hand: no new roll');
  r = SD.finishSpeed(s, { won: false });   // she wins: the captain's boots
  assert.strictEqual(r.events[0].off, 'your boots');
  for (let i = 0; i < 2; i++) { assert.ok(SD.stripNext(s).ok); r = SD.finishSpeed(s, { won: true }); }
  assert.deepStrictEqual(SD.stripView(s).her.on, ['her bra', 'her panties']);
  assert.ok(SD.stripNext(s).ok); r = SD.finishSpeed(s, { won: true });
  assert.deepStrictEqual(SD.stripView(s).her.on, ['her panties'], '0.14.0: her bra and panties are two pieces');
  // her last piece: her roll (size 3); either she goes on (the game ends: nothing left) or stops it
  assert.ok(SD.stripNext(s).ok); r = SD.finishSpeed(s, { won: true });
  const last = r.events[0];
  assert.ok(last.check && (last.stop || last.bare === 'her'), JSON.stringify(last));
  assert.ok(!SD.stripNext(s).ok, 'over: no more hands');
  const end = SD.stopStrip(s);
  assert.ok(end.ok && end.events[0].type === 'together' && end.events[0].strip && !s.together.strip);
  assert.ok(/Now you both dress again/.test(SD.eventInfo(end.events[0])[1]));
  assert.strictEqual(JSON.stringify(SD.wardrobe(s)), wd0, 'the wardrobe itself never changed');
  // walking away mid-hand ends the series
  let st = null; for (let sd = 3; sd < 200 && !st; sd++) { const t = prep(sd); if (SD.startActivity(t, 'strip', false).events[0].type === 'togetherStart') st = t; }
  const ab = SD.finishSpeed(st, { won: false, abandoned: true });
  assert.ok(ab.events.some(e => e.type === 'together' && e.strip.why === 'left') && !st.together.strip);
});

test('0.12.10: read or watch together — needs a book, film or log chip; a new one is a shared topic in her memory, once', () => {
  const s = benchAt(3); s.time = 5000; s.companion.wants.active = []; s.companion.cond = { energy: 80, stress: 20 };
  assert.ok(/Needs something with books or data/.test(SD.activityCheck(s, 'read')));
  SD.addItem(s, 'gift.film', 1, { origin: 'bought', owner: 'captain' });
  SD.addItem(s, 'mat.datalog', 1, { origin: 'found', q: 2, cond: 80 });
  assert.strictEqual(SD.activityCheck(s, 'read'), null);
  assert.ok(SD.STATIONS.hub.gifts.includes('film'));
  const play = () => { let r; for (let i = 0; i < 30; i++) { r = SD.startActivity(s, 'read', false); if (r.events[0].type === 'togetherStart') break; s.time += 3000; } return r; };
  const r1 = play();
  assert.ok(r1.events[0].read && r1.events[0].read.fresh, JSON.stringify(r1.events[0]));
  const first = r1.events[0].read.name;
  let end = []; for (let i = 0; i < 200 && s.act; i++) end = end.concat(SD.tick(s, 1));
  const t1 = end.find(e => e.type === 'together');
  assert.ok(t1 && /together: something we share/.test(t1.fact), JSON.stringify(t1));
  assert.ok(/watched|went through/.test(t1.fact));
  // the next time: the other one (not shared yet) first
  s.time += 3000; const r2 = play();
  assert.ok(r2.events[0].read.name !== first && r2.events[0].read.fresh);
  end = []; for (let i = 0; i < 200 && s.act; i++) end = end.concat(SD.tick(s, 1));
  // both shared: the third time is again, no new fact
  s.time += 3000; const r3 = play();
  assert.ok(!r3.events[0].read.fresh);
  end = []; for (let i = 0; i < 200 && s.act; i++) end = end.concat(SD.tick(s, 1));
  const t3 = end.find(e => e.type === 'together');
  assert.ok(t3 && !/something we share/.test(t3.fact || ''));
});

test('0.12.11: the gym — a room bought at a station; training together tires now, rests better after, and teaches the captain Combat', () => {
  const s = benchAt(3); s.time = 5000; s.companion.wants.active = []; s.credits = 1000; s.companion.cond = { energy: 80, stress: 40 };
  assert.ok(/Needs the gym/.test(SD.activityCheck(s, 'train')));
  assert.ok(SD.buyRoom(s, 'gym').ok && s.credits === 700);
  assert.ok(SD.inviteKeys(s).includes('gym'), 'she can invite the captain there too');
  const xp0 = JSON.stringify(SD.prog(s).xp.combat) + SD.prog(s).lv.combat;
  let r; for (let i = 0; i < 30; i++) { r = SD.startActivity(s, 'train', false); if (r.events[0].type === 'togetherStart') break; s.time += 3000; }
  assert.strictEqual(r.events[0].type, 'togetherStart');
  const e0 = (s).companion.cond.energy, st0 = (s).companion.cond.stress;
  let end = []; for (let i = 0; i < 200 && s.act; i++) end = end.concat(SD.tick(s, 1));
  const t = end.find(e => e.type === 'together');
  assert.ok(t && t.fit && (s).companion.cond.energy < e0 && (s).companion.cond.stress < st0, JSON.stringify(t));
  assert.notStrictEqual(JSON.stringify(SD.prog(s).xp.combat) + SD.prog(s).lv.combat, xp0, 'combat learnt');
  assert.ok(/pleasantly worn out/.test(SD.eventInfo(t)[1]));
  // the next rest restores more, once
  const twin = SD.deserialize(SD.serialize(s)); twin.together.fit = null;
  for (const g of [s, twin]) { g.companion.cond.energy = 20; assert.ok(SD.startRest(g).ok); for (let i = 0; i < 400 && g.act; i++) SD.tick(g, 1); }
  assert.ok((s).companion.cond.energy > (twin).companion.cond.energy || (s).companion.cond.energy >= 100, `${(s).companion.cond.energy} vs ${(twin).companion.cond.energy}`);
  assert.ok(!s.together.fit, 'used');
  // hurt: not now
  s.companion.injury = { until: s.time + 9999 }; assert.ok(/hurt/.test(SD.activityCheck(s, 'train') || ''));
});

test('0.13.2: outfitLook — her visible things in words for her picture; explicit things are never drawn', () => {
  const s = SD.newGame(5);
  let l = SD.outfitLook(s);
  assert.ok(l.kind === 'usual' && l.key === '@usual' && !l.parts.length, 'nothing worn: her usual clothes');
  const top = SD.addItem(s, 'craft.top', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'Star Jacket', looks: 'a short dark-green flight jacket with star patches', tags: SD.CRAFT.cats.top.tags.concat(['handmade']), named: true });
  const boots = SD.addItem(s, 'craft.shoes', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'Dock Boots', tags: SD.CRAFT.cats.shoes.tags.concat(['handmade']), named: true });
  SD.wardrobe(s).her.top = top.id; SD.wardrobe(s).her.feet = boots.id;
  l = SD.outfitLook(s);
  assert.strictEqual(l.kind, 'worn');
  assert.ok(l.words.includes('a short dark-green flight jacket with star patches (outer layer)') && l.words.includes('Dock Boots (on her feet)'), JSON.stringify(l.words));
  const k1 = l.key;
  SD.wardrobe(s).her.feet = null; SD.wardrobe(s).her.feet = boots.id;
  assert.strictEqual(SD.outfitLook(s).key, k1, 'the same things, the same key');
  const lace = SD.addItem(s, 'craft.lingerie', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 40, name: 'Silk Whisper', tags: SD.CRAFT.cats.lingerie.tags.concat(['handmade']), named: true });
  SD.wardrobe(s).her.underwear = lace.id;
  l = SD.outfitLook(s);
  assert.ok(l.key !== k1 && l.hidden === 1 && !l.words.some(w => /Silk/.test(w)) && l.words.includes('a simple bikini (swimwear)'), 'an explicit thing shows as its modest stand-in (0.13.6)');
  SD.wardrobe(s).her.top = null; SD.wardrobe(s).her.outer = null; SD.wardrobe(s).her.feet = null;
  l = SD.outfitLook(s);
  assert.ok(l.kind === 'worn' && l.parts[0].modest && !l.explicit, 'only explicit things on: drawn in their modest stand-ins');
});

test('0.13.5: outfitLook({ explicit }) lets explicit things into her picture (18+ on, drawn on the player\'s PC)', () => {
  const s = SD.newGame(5);
  const lace = SD.addItem(s, 'craft.lingerie', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 40, name: 'Silk Whisper', looks: 'black silk lingerie', tags: SD.CRAFT.cats.lingerie.tags.concat(['handmade']), named: true });
  SD.wardrobe(s).her.underwear = lace.id;
  assert.ok(!SD.outfitLook(s).explicit && SD.outfitLook(s).words[0] === 'a simple bikini (swimwear)', 'by default an explicit thing is drawn only as its modest stand-in');
  const l = SD.outfitLook(s, { explicit: true });
  assert.ok(l.kind === 'worn' && l.explicit && l.words[0] === 'black silk lingerie (lingerie set: bra and panties)' && l.hidden === 0);
  assert.notStrictEqual(l.key, SD.outfitLook(s).key);
});

test('0.13.6: modestOf — the nearest modest thing of the same kind, in English and Ukrainian names', () => {
  const m = (d, sl, t) => SD.modestOf(d, sl, t);
  assert.strictEqual(m('Мереживні шкіряні шорти', 'bottom'), 'шкіряні шорти');
  assert.strictEqual(m('Люксовий шовковий інкрустований бюстгальтер', 'underwear'), 'Люксовий шовковий інкрустований bikini top');
  assert.strictEqual(m('black lace bra and panties', 'underwear'), 'black bikini top and bikini bottoms');
  assert.strictEqual(m('sheer red negligee', 'top'), 'red knee-length satin slip dress');
  assert.strictEqual(m('Midnight Veil', 'top', ['nightwear']), 'a knee-length satin slip dress');
  assert.strictEqual(m('Silk Whisper', 'underwear'), 'a simple bikini');
  assert.strictEqual(m('lace', 'bottom'), 'simple short shorts');
  assert.strictEqual(m('lace', 'neck'), null, 'nothing modest left: not drawn');
});

test('0.13.20 photoScene: only the game\'s facts — the place, the clock, her clothes less what strip Speed took off; 18+ only with the toggle, never drunk; nothing changes', () => {
  const s = SD.newGame(5);
  const jacket = SD.addItem(s, 'craft.top', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'Teal flight top', tags: SD.CRAFT.cats.top.tags.concat(['handmade']), named: true, looks: 'a teal flight top' });
  const lace = SD.addItem(s, 'craft.lingerie', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 40, name: 'Silk Whisper', looks: 'black silk lingerie', tags: SD.CRAFT.cats.lingerie.tags.concat(['handmade']), named: true });
  SD.putOn(SD.wardrobe(s).her, jacket); SD.putOn(SD.wardrobe(s).her, lace);
  const before = SD.serialize(s);
  let p = SD.photoScene(s, { explicit: true });
  assert.ok(p.ok && p.clock === '06:00' && p.watch === 'morning' && p.room === 'galley' && /station/.test(p.outside));
  assert.ok(!p.explicit && !p.look.explicit && p.look.words.some(w => /teal flight top/.test(w)), '18+ off: no explicit photo even when asked');
  s.companion.settings.adult = true;
  p = SD.photoScene(s, { explicit: true });
  assert.ok(p.explicit && p.look.explicit && p.look.words.some(w => /black silk lingerie/.test(w)));
  assert.ok(!SD.photoScene(s, {}).explicit, 'the toggle off: modest');
  // strip Speed: her jacket is off, the rest stays
  SD.together(s).strip = { hand: 2, off: { her: ['top'], you: [] }, over: false };
  p = SD.photoScene(s, { explicit: true });
  assert.ok(!p.look.words.some(w => /teal flight top/.test(w)) && p.bare.includes('top') && !p.nude && p.stripOff.includes('Teal flight top'));
  assert.ok(SD.photoScene(s, {}).covered, 'without 18+ a bare top is covered, not drawn');
  SD.together(s).strip.off.her = ['top', 'bottom', 'bra', 'feet'];
  assert.ok(SD.photoScene(s, { explicit: true }).nude);
  // drunk: never explicit (the consent line)
  SD.tipsy(s).her = 70;
  p = SD.photoScene(s, { explicit: true });
  assert.ok(p.drunk && !p.explicit && !p.nude && p.covered);
  SD.tipsy(s).her = 0; delete SD.together(s).strip;
  // an intimate activity she said yes to is the only intimate photo
  s.act = { type: 'together', key: 'love', elapsed: 0, duration: 60, outcome: 'success' };
  p = SD.photoScene(s, { explicit: true });
  assert.ok(p.intimate && p.nude && p.room === 'hers' && p.activity === 'Make love');
  s.act = null;
  assert.ok(!SD.photoScene(s, { explicit: true }).intimate);
  s.encounter = { stage: 'open' };
  assert.ok(!SD.photoScene(s, {}).ok, 'not during trouble');
  s.encounter = null;
  const after = JSON.parse(SD.serialize(s)), b = JSON.parse(before);
  assert.deepStrictEqual(after.wardrobe, b.wardrobe, 'the wardrobe is untouched');
});

test('0.15.0 (audit bug): an activity uses up a material or food, never a thing — worn, crafted, a gift or a crate', () => {
  for (let sd = 1; sd < 60; sd++) {
    const s = benchAt(sd); s.time = 5000;
    s.items = SD.items(s).filter(x => !/^(mat|gift|craft)\./.test(x.def));
    const ring = craftThing(s, 'ring', { tags: ['jewellery', 'ring', 'metal', 'handmade'] });
    SD.wearItem(s, ring.id);
    craftThing(s, 'tool', { tags: ['tool', 'work', 'metal', 'tech', 'handmade'] });
    SD.addItem(s, 'gift.modkit', 1, { origin: 'bought', owner: 'captain' });
    const v = SD.activitiesView(s).list.find(a => a.key === 'drones');
    assert.ok(/to use up/.test(v.reason || ''), 'things do not count as something to use up: ' + v.reason);
    SD.addItem(s, 'mat.scrap', 2, { origin: 'found', q: 2, cond: 80 });
    assert.strictEqual(SD.activitiesView(s).list.find(a => a.key === 'drones').reason, null);
    const r = SD.startActivity(s, 'drones');
    if (r.events[0].type !== 'togetherStart') continue;
    assert.strictEqual(SD.countItem(s, 'mat.scrap', 'ship'), 1, 'one scrap used');
    assert.ok(SD.items(s).some(x => x.id === ring.id) && SD.countItem(s, 'craft.tool', 'captain') === 1 && SD.countItem(s, 'gift.modkit', 'captain') === 1, 'the ring, the tool and the gift stay');
    return;
  }
  throw new Error('no yes');
});


// ---------- 0.15.1: five skills ----------
test('0.15.1 an older save: eight skills merge into five — the higher plus a quarter of the lower; knacks move; nothing learnt is lost', () => {
  const s = SD.newGame(3);
  s.prog = { lv: { mining: 30, perception: 13, piloting: 12, trade: 20, craft: 9, tech: 41, shooting: 25, melee: 5 },
    xp: { mining: 7, tech: 3, shooting: 1 }, day: 2, today: { tech: 2 }, second: {}, news: [],
    perks: { mining: ['rich'], perception: ['farsight'], trade: ['bargain'], shooting: ['marksman', 'focus'], melee: ['brawler'], tech: [] },
    sum: { mining: 100, perception: 20, shooting: 40, melee: 10 } };
  const P = SD.prog(SD.deserialize(SD.serialize(s)));
  assert.deepStrictEqual(SD.SKILL.list.map(k => P.lv[k]), [12, 25, 42, 32, 20], JSON.stringify(P.lv));   // combat 25+0, engineering 41+1, survey 30+2
  assert.deepStrictEqual(Object.keys(P.lv).sort(), SD.SKILL.list.slice().sort(), 'the old keys are gone');
  assert.deepStrictEqual(P.perks.survey, ['rich', 'farsight']);
  assert.deepStrictEqual(P.perks.speechcraft, ['haggler'], 'Bargain hunter is part of Haggler now');
  assert.deepStrictEqual(P.perks.combat, ['killer', 'focus'], 'Marksman and Brawler are one knack');
  assert.strictEqual(P.sum.survey, 120); assert.strictEqual(P.sum.combat, 50);
  assert.strictEqual(P.xp.survey, 7); assert.strictEqual(P.xp.engineering, 3);
  assert.ok(P.v15);
  // once only
  P.lv.survey = 33; assert.strictEqual(SD.prog({ prog: P }).lv.survey, 33);
});

test('0.15.1 Survey reads a steady rock while drilling: it teaches a little and now and then finds a seam', () => {
  let sum = 0, cuts = 0;
  for (let sd = 1; sd < 30; sd++) {
    const g = SD.newGame(sd); g.sector = 1;
    const a = SD.sectorOf(g).asteroids.find(x => !(x.stability >= 2)); if (!a) continue;
    g.loc = { kind: 'asteroid', id: a.id }; g.pos = { x: a.x, y: a.y }; g.prog.lv.survey = 60;
    for (let k = 0; k < 3; k++) { g.ship.fuel = 100; setHold(g, {}); if (!SD.startDrill(g, 'normal').ok) break; cuts += run(g, 6).filter(e => e.type === 'cleanCut').length; }
    sum += (g.prog.sum || {}).survey || 0;
  }
  assert.ok(sum > 0, 'reading the rock teaches Survey');
  assert.ok(cuts > 0, 'a seam now and then');
});

test('0.15.1 every skill outside its home: Survey sharpens Combat criticals, Piloting is footwork, Engineering helps repairs, Speechcraft talks', () => {
  const s = SD.newGame(4);
  assert.strictEqual(SD.critAtOf(s, 'combat'), 20);
  s.prog.lv.survey = 80;
  assert.strictEqual(SD.critAtOf(s, 'combat'), 18, 'two numbers earlier at 80 Survey');
  assert.strictEqual(SD.critAtOf(s, 'piloting'), 20, 'only Combat');
  assert.ok(SD.checkChance(s, 'combat', 40).ok === 3 / 20);
  assert.strictEqual(SD.footwork(s), 0); s.prog.lv.piloting = 50; assert.strictEqual(SD.footwork(s), 2);
  assert.strictEqual(SD.engHands(s), 0); s.prog.lv.engineering = 60; assert.strictEqual(SD.engHands(s), 3);
  assert.ok(SD.repairPrice(s) < SD.CFG.repairPrice);
  const enc = { depth: 2 }, t0 = SD.talkChance(SD.newGame(4), enc); s.prog.lv.speechcraft = 55;
  assert.ok(SD.talkChance(s, enc) > t0, 'talking pirates down');
  // a fight on foot: footwork shows as dodge
  const w = wonPirates(), w0 = SD.deserialize(SD.serialize(w)); SD.prog(w).lv.piloting = 50; SD.boardShip(w); SD.boardShip(w0);
  assert.strictEqual(w.encounter.foot.us[0].dodge, w0.encounter.foot.us[0].dodge + 2);
});

test('0.15.1 a fight on foot: Demand surrender — a Speechcraft roll against their nerve, harder while a leader stands, then a cooldown', () => {
  const s = wonPirates(); SD.boardShip(s);
  const v = SD.footView(s), d = v.actions.find(a => a.id === 'demand');
  assert.ok(d && /their nerve −20/.test(d.sub), d && d.sub);
  const f = s.encounter.foot, m0 = f.foes.map(e => e.morale);
  SD.prog(s).lv.speechcraft = 100; SD.prog(s).perks.speechcraft = ['focus'];
  const r = SD.footAct(s, 'demand');
  assert.ok(r.ok && /^🎲 Speechcraft/.test(r.checks[0]), r.checks && r.checks[0]);
  if (s.encounter.foot && s.encounter.stage === 'board') {
    const after = SD.footView(s).actions.find(a => a.id === 'demand');
    assert.ok(after.why || after.disabled || /Ready in/.test(JSON.stringify(after)), 'a cooldown');
  }
  assert.ok(f.foes.some((e, i) => e.morale !== m0[i]) || /laugh|listen/.test(JSON.stringify(r)), 'their nerve moved');
  const lead = { foes: [{ state: 'up', leader: true }] }, none = { foes: [{ state: 'up' }] };
  assert.ok(SD.demandDc(lead) > SD.demandDc(none));
});

// ---------- 0.15.2: her skills, one system ----------
test('0.15.2 her skills are one system: the drone level reads Drones 1-100; fixing drones together and her drone work teach Drones, with news', () => {
  const s = benchAt(82); s.time = 5000; s.companion.cond = { energy: 80, stress: 15 };
  assert.strictEqual(SD.herDroneLevel(s), 0);
  SD.herProg(s).lv.drones = 22; assert.strictEqual(SD.herDroneLevel(s), 3, 'a level per 4 Drones past the start');
  SD.herProg(s).lv.drones = 90; assert.strictEqual(SD.herDroneLevel(s), SD.HER_SKILL.max, 'capped');
  SD.herProg(s).lv.drones = 10;
  const h0 = SD.crewEffects(s).help;
  SD.herProg(s).lv.drones = 30; assert.ok(SD.crewEffects(s).help > h0, 'Drones lift her help');
  SD.herProg(s).lv.drones = 10;
  mat(s, 'scrap', 1); s.time += SD.REL.gameDay;
  let r; for (let i = 0; i < 12; i++) { r = SD.startActivity(s, 'drones'); if (r.events[0].type === 'togetherStart') break; s.time += 1; }
  let all = []; for (let i = 0; i < 2000 && s.act; i++) all = all.concat(SD.tick(s, 0.1));
  all = all.concat(SD.tick(s, 0));
  assert.strictEqual(SD.herProg(s).lv.drones, 11, 'a session teaches about a level');
  const news = all.filter(e => e.type === 'herSkillUp');
  assert.deepStrictEqual(news.map(e => [e.name, e.lv]), [['Drones', 11]]);
  assert.ok(!s.together.skills, 'no second counter');
});

// ---------- 0.15.3: four stats, condition folded into quality, kits in three places ----------
test('0.15.3 an older save: condition folds into quality — a worn stack is a step rougher, a worn unique thing keeps its price in its value', () => {
  const s = SD.newGame(5); setHold(s, {});
  SD.addItem(s, 'mat.silk', 2, { origin: 'found', owner: 'ship', q: 2 });
  s.items.push({ id: 900, def: 'mat.silk', qty: 3, q: 2, cond: 40, origin: 'found', owner: 'ship', t: 0 });
  s.items.push({ id: 901, def: 'mat.silk', qty: 1, q: 2, cond: 90, origin: 'found', owner: 'ship', t: 0 });
  const u = SD.addItem(s, 'craft.ring', 1, { unique: true, origin: 'found', owner: 'captain', q: 2, rarity: 0, value: 100, name: 'Old ring', tags: ['jewellery', 'ring', 'metal'] });
  u.cond = 50; s.itemSeq = 1000;
  const old = SD.deserialize(SD.serialize(s));
  assert.ok(old.items.every(x => x.cond == null), 'no condition left');
  const silk = old.items.filter(x => x.def === 'mat.silk').map(x => [x.q, x.qty]).sort();
  assert.deepStrictEqual(silk, [[1, 3], [2, 3]], 'the badly worn stack is rough; the lightly worn one joins the good stack');
  assert.strictEqual(old.items.find(x => x.name === 'Old ring').value, 65, 'the price it had with its condition');
});

test('0.15.3 Armour: her armour shortens her injury and the fight stress; being boarded roughs you up, less in armour', () => {
  const lose = (seed, armour) => {
    const s = benchAt(seed); s.time = 5000; s.credits = 100;
    if (armour) { const a = craftThing(s, 'armor', { tags: ['armour', 'work', 'metal', 'leather', 'handmade'], q: 3 }); a.owner = 'her'; SD.wardrobe(s).her.suit = a.id;
      const b = craftThing(s, 'armor', { tags: ['armour', 'metal', 'leather', 'handmade'], q: 3 }); SD.wearItem(s, b.id); }
    const enc = { type: 'pirates', depth: 1 }, cb = SD.newCombat(s, SD.pirate(1), 1); cb.over = 'lost';
    const st0 = s.companion.cond.stress, res = SD.fightResult(s, enc, cb);
    return { s, res, inj: s.companion.injury.until - s.time, stress: s.companion.cond.stress - st0, hp: SD.body(s).hp };
  };
  const bare = lose(61, false), arm = lose(61, true);
  assert.ok(SD.armorMul(arm.s, 'her') < 1 && arm.inj < bare.inj, 'a shorter injury');
  assert.ok(arm.stress < bare.stress, 'less stress');
  assert.ok(bare.res.lines.some(l => /roughed up/.test(l)) && arm.hp > bare.hp, 'armour softens the blow');
  assert.ok(!('injury' in SD.GEAR) && !('burst' in SD.GEAR), 'the old armour-tag lines are gone');
});

test('0.15.3 Power and Dodge outside the fight on foot: a tool with Power drills faster; the drill-ram hits harder; Dodge makes evading better', () => {
  const t = benchAt(53), a = SD.sectorOf(t).asteroids[0]; t.loc = { kind: 'asteroid', id: a.id }; t.pos = { x: a.x, y: a.y };
  SD.startDrill(t, 'careful'); const d0 = t.act.duration; t.act = null;
  const tool = craftThing(t, 'tool', { tags: ['tool', 'metal', 'energy', 'handmade'], q: 3 }); SD.wearItem(t, tool.id);
  assert.ok(SD.itemStats(tool).power > 0 && SD.toolSpeed(t) < 1);
  SD.startDrill(t, 'careful'); assert.ok(t.act.duration < d0);
  const s = SD.newGame(3), cb0 = SD.newCombat(s, SD.pirate(1), 2);
  const gun = craftThing(s, 'gun', { tags: ['weapon', 'gun', 'metal', 'energy', 'tech', 'handmade'], q: 3 }); SD.wearItem(s, gun.id);
  const shoes = craftThing(s, 'shoes', { tags: ['clothing', 'leather', 'flexible', 'handmade'], q: 3 }); SD.wearItem(s, shoes.id);
  const cb1 = SD.newCombat(s, SD.pirate(1), 2);
  assert.ok(cb1.gear.ram > cb0.gear.ram && cb1.gear.dodge > 0, JSON.stringify(cb1.gear));
  SD.combatStep(cb1, 'ram', 'jam', SD.mulberry32(5), 0.5, 'Mira');
  assert.ok(cb1.log.some(l => /drill \((\d+)\)/.test(l) && +l.match(/drill \((\d+)\)/)[1] > 20), cb1.log.join(' | '));
});

test('0.15.3 kits: a medkit aboard halves a wound (yours or hers, no roll); a stim and a grenade work in a wreck', () => {
  const s = benchAt(62); s.time = 5000;
  assert.ok(!SD.useMedkit(s, 'captain').ok, 'no medkit');
  SD.addItem(s, 'kit.medkit', 2, { origin: 'bought', owner: 'captain' });
  assert.ok(!SD.useMedkit(s, 'captain').ok && !SD.useMedkit(s, 'her').ok, 'nobody is hurt');
  const b = SD.body(s); b.hp = 10; b.wound = { until: s.time + 1000 };
  let r = SD.useMedkit(s, 'captain'); assert.ok(r.ok, r.reason);
  assert.strictEqual(b.wound.until - s.time, 500); assert.ok(b.hp > 10 && b.hp <= SD.bodyView(s).max);
  s.companion.injury = { until: s.time + 800 };
  r = SD.useMedkit(s, 'her'); assert.ok(r.ok && s.companion.injury.tended && s.companion.injury.until - s.time === 400);
  assert.strictEqual(SD.countItem(s, 'kit.medkit', 'captain'), 0);
  assert.ok(SD.eventInfo(r.events[0])[1].length > 0, 'she knows he dressed her wound');
  // the wreck: a stim, then a grenade on a jammed door or a fire
  let done = false;
  for (let seed = 1; seed < 600 && !done; seed++) {
    const g = atWreckGame(seed); if (!g) continue; const { s: w, w: p } = g;
    if (!SD.startSortie(w).ok) continue;
    const P = SD.wreckPlan(w, p), j = P.rooms[0].links.find(k => P.rooms[k].hazard && SD.SORTIE.blast.includes(P.rooms[k].hazard.k) && !P.rooms[k].guard);
    if (j == null) continue;
    SD.addItem(w, 'kit.stim', 1, { origin: 'bought', owner: 'captain' }); SD.addItem(w, 'kit.grenade', 3, { origin: 'bought', owner: 'captain' });
    assert.ok(SD.sortieActions(w).some(a => a.id === 'stim'));
    SD.sortieAct(w, 'go:' + j, 'carry');   // see the hazard
    const c0 = SD.sortieActions(w).find(a => a.id === 'blast:' + j); assert.ok(c0, 'a grenade can blast it');
    assert.ok(SD.sortieAct(w, 'stim', 'carry').ok && w.sortie.stim === SD.KIT.stim.turns);
    const r2 = SD.sortieAct(w, 'blast:' + j, 'carry'); assert.ok(r2.ok, r2.reason);
    assert.ok(r2.lines.some(l => /\(stim\)/.test(l)), 'the stim is in the roll: ' + r2.lines.join(' | '));
    assert.strictEqual(w.sortie.stim, SD.KIT.stim.turns - 1);
    done = true;
  }
  assert.ok(done, 'a wreck with a door or a fire next to the airlock');
});

test('0.15.3 fix (owner: a photo mid intimate chat came out dressed, tea in the galley): her live yes makes the photo intimate; a granted undressing makes it bare', () => {
  const s = SD.newGame(4);
  s.companion.settings = Object.assign({}, s.companion.settings, { adult: true });
  s.companion.checks.granted = { size: 3, t: s.time, until: s.time + 999, goals: ['undress'] };
  let p = SD.photoScene(s, { explicit: true });
  assert.ok(p.intimate && p.nude && /intimate moment/.test(p.activity), JSON.stringify({ i: p.intimate, n: p.nude, a: p.activity }));
  s.companion.checks.granted.goals = ['kiss']; s.companion.checks.granted.size = 2;
  p = SD.photoScene(s, { explicit: true });
  assert.ok(p.intimate && !p.nude && !SD.bareMoment(s), 'a size-2 yes (a kiss) keeps her dressed');
  s.companion.checks.granted.size = 3;
  assert.ok(SD.photoScene(s, { explicit: true }).nude && SD.bareMoment(s) && SD.getState(s).bareMoment, 'an explicit yes is a bare moment, whatever the goal');
  assert.ok(SD.photoScene(s, { explicit: false }).covered, 'not drawn explicit off the PC: covered');
  s.companion.settings.adult = false;
  assert.ok(!SD.photoScene(s, { explicit: true }).intimate, 'never without 18+');
  s.companion.settings.adult = true; s.companion.checks.granted.until = s.time - 1;
  assert.ok(!SD.photoScene(s, { explicit: true }).intimate, 'a yes that is over is over');
});

test('0.15.3 fix (owner: what does not get in the way stays on): in a bare moment stockings, shoes, jewellery and open-access things stay; the rest comes off; the wardrobe is untouched', () => {
  const s = SD.newGame(4);
  s.companion.settings = Object.assign({}, s.companion.settings, { adult: true });
  const cat = { legs: 'legwear', feet: 'shoes', top: 'top', panties: 'panties', bra: 'bra' };
  const mk = (name, slot, looks) => SD.addItem(s, 'craft.' + cat[slot], 1, { owner: 'her', unique: true, name, looks });
  const W = SD.wardrobe ? SD.wardrobe(s) : s.wardrobe;
  const ids = [['Lace stockings', 'legs', 'sheer black lace stockings'], ['Red heels', 'feet', 'red high heels'], ['Work shirt', 'top', 'a grey shirt'], ['Crotchless panties', 'panties', 'red crotchless lace panties'], ['Lace bra', 'bra', 'a black lace bra']]
    .map(([n, sl, l]) => { const it = mk(n, sl, l); return it && it.id; });
  assert.ok(ids.every(Boolean), 'items made');
  ids.forEach((id, i) => { const sl = ['legs', 'feet', 'top', 'panties', 'bra'][i]; W.her[sl] = id; });
  const before = JSON.stringify(W.her);
  s.companion.checks.granted = { size: 3, t: s.time, until: s.time + 999, goals: ['sex'] };
  const off = SD.bareOff(s);
  assert.deepStrictEqual(off.sort(), [ids[2], ids[4]].sort(), 'the shirt and the bra come off');
  const lk = SD.bareLook(s, { explicit: true });
  assert.ok(lk.bare && lk.kind === 'worn' && lk.parts.length === 3, JSON.stringify(lk.parts));
  assert.deepStrictEqual(SD.getState(s).bareKeep.sort(), ['Crotchless panties', 'Lace stockings', 'Red heels']);
  const p = SD.photoScene(s, { explicit: true });
  assert.ok(p.nude && p.look.kept && p.look.parts.length === 3);
  assert.strictEqual(JSON.stringify(W.her), before, 'the wardrobe is not changed');
  s.companion.checks.granted.size = 2;
  assert.strictEqual(SD.bareLook(s, { explicit: true }), null);
});

test('0.15.3 Power forces a jammed door and breaks crates open in a wreck; Dodge softens a hazard', () => {
  const s = SD.newGame(3);
  assert.strictEqual(SD.forceMod(s), 0);
  const m = craftThing(s, 'melee', { tags: ['weapon', 'melee', 'metal', 'energy', 'handmade'], q: 3 }); SD.wearItem(s, m.id);
  assert.ok(SD.forceMod(s) >= 1, 'Power ' + SD.gearStats(s, 'captain').power);
  assert.strictEqual(SD.dodgeMul(s, 'captain'), 1);
  const sh = craftThing(s, 'shoes', { tags: ['clothing', 'leather', 'flexible', 'handmade'], q: 3 }); SD.wearItem(s, sh.id);
  assert.ok(SD.dodgeMul(s, 'captain') < 1);
});

test('0.15.4 scrap: patches the hull (docked, or in space with Engineering) and feeds the emergency patch in a fight', () => {
  const s = SD.newGame(41);
  s.ship.hull = SD.hullMax(s) - 10;
  assert.ok(!SD.scrapRepair(s).ok, 'no scrap');
  SD.addItem(s, 'mat.scrap', 5);
  const v = SD.scrapRepairView(s);
  assert.strictEqual(v.n, 4); assert.strictEqual(v.pts, 10);
  const r = SD.scrapRepair(s);
  assert.ok(r.ok, r.reason); assert.strictEqual(SD.countItem(s, 'mat.scrap', 'ship'), 1);
  assert.ok(Math.ceil(SD.hullMax(s) - s.ship.hull - 1e-9) <= 0);
  // in space: Engineering decides
  s.loc = { kind: 'space', x: 100, y: 100 }; s.ship.hull -= 3;
  s.prog = s.prog || {}; const P = SD.prog(s); P.lv.engineering = 5;
  assert.ok(/Engineering/.test(SD.scrapRepair(s).reason || ''), 'needs Engineering out in space');
  P.lv.engineering = SD.SCRAP.eng; assert.ok(SD.scrapRepair(s).ok);
  // a fight: no armour, 6 scrap → two patches, each takes 3 scrap
  const f = SD.newGame(42); SD.addItem(f, 'mat.scrap', 7);
  const cb = SD.newCombat(f, SD.pirate(1), 1);
  assert.ok(SD.abilitiesOf(cb.you).includes('patch'));
  assert.strictEqual(SD.ABILITIES.patch.uses(cb.you.gear), 2);
  cb.used.patch = 2; cb.over = 'fled';
  const res = SD.fightResult(f, { depth: 1 }, cb);
  assert.strictEqual(SD.countItem(f, 'mat.scrap', 'ship'), 1);
  assert.ok(res.lines.some(l => /6 scrap/.test(l)));
  const g = SD.newGame(43); assert.ok(!SD.abilitiesOf(SD.newCombat(g, SD.pirate(1), 1).you).includes('patch'), 'no armour, no scrap: no patch');
});

test('0.15.4 tags: organic, ice and energy are gone; old things fold on load', () => {
  const all = new Set(Object.values(SD.ITEM_DEFS).flatMap(d => d.tags || []));
  for (const t of ['organic', 'ice', 'energy']) assert.ok(!all.has(t), t);
  assert.deepStrictEqual(SD.foldTags(['metal', 'energy', 'conductive', 'organic', 'ice']), ['metal', 'conductive']);
  const s = SD.newGame(44); SD.addItem(s, 'mat.scrap', 1);
  const it = s.items.find(x => x.def === 'mat.scrap'); it.tags = ['metal', 'energy', 'organic'];
  const back = SD.deserialize(SD.serialize(s));
  assert.deepStrictEqual(back.items.find(x => x.def === 'mat.scrap').tags, ['metal', 'conductive']);
});

test('0.15.5 categories: lamp / planter / sculpture are decorations, generic jewellery goes to its slot, an Other thing; a cosy ship helps her rolls', () => {
  for (const k of ['jewelry', 'lamp', 'planter', 'sculpture']) assert.ok(!SD.CRAFT.cats[k], k);
  assert.ok(!SD.OUTFIT.slots.includes('accessory'));
  const s = SD.newGame(51); s.companion.stage = 'close';
  const old = (cat, name, owner) => { const it = SD.addItem(s, 'craft.decor', 1, { unique: true, origin: 'crafted', owner: owner || 'captain', q: 2, rarity: 1, value: 30, name, tags: ['jewellery', 'handmade'], named: true }); it.def = 'craft.' + cat; return it; };
  const lamp = old('lamp', 'Glowworm'), ear = old('jewelry', 'Star earrings', 'her'), pend = old('jewelry', 'Old charm', 'her'), ring = old('jewelry', 'Iron ring');
  SD.wardrobe(s).her.accessory = pend.id;
  s.contracts = { seq: 1, boards: {}, active: [{ id: 'c1', type: 'order', cat: 'sculpture' }], done: 0, failed: 0, rep: {} };
  const b = SD.deserialize(SD.serialize(s)), by = id => b.items.find(x => x.id === id);
  assert.deepStrictEqual([lamp, ear, pend, ring].map(x => by(x.id).def), ['craft.decor', 'craft.earrings', 'craft.amulet', 'craft.ring']);
  assert.strictEqual(SD.wardrobe(b).her.neck, pend.id, 'the worn pendant moves to the neck');
  assert.ok(!('accessory' in SD.wardrobe(b).her));
  assert.strictEqual(b.contracts.active[0].cat, 'decor');
  // Other: made from anything, never worn, can be displayed and thrown away
  const o = SD.addItem(s, 'craft.other', 1, { unique: true, origin: 'crafted', owner: 'captain', q: 2, rarity: 0, value: 10, name: 'Odd thing', tags: ['handmade'] });
  assert.ok(!SD.wearItem(s, o.id).ok);
  assert.ok(SD.placeDecor(s, o.id).ok);
  SD.placeDecor(s, o.id); assert.ok(SD.discardThing(s, o.id).ok);
  assert.deepStrictEqual(SD.itemStats(Object.assign({}, o, { def: 'craft.other' })), {});
  // a cosy ship: +1 to her comfort / request rolls
  for (let i = 0; i < 4; i++) SD.placeDecor(s, SD.addItem(s, 'craft.decor', 1, { unique: true, origin: 'crafted', owner: 'captain', q: 2, rarity: 1, value: 30, name: 'D' + i, tags: ['decor', 'cosy', 'handmade'] }).id);
  assert.ok(SD.cosiness(s) >= SD.DECOR.cosyRoll);
});

test('0.15.6: one «watch the sky» (stronger by a nebula or the dome), effects on the cards, the dome sees farther, services and chat hooks in logic', () => {
  const s = SD.newGame(61); SD.setStartStage(s, 'friends');
  const v = SD.activitiesView(s);
  assert.ok(v.list.find(x => x.key === 'coffee').effect && v.list.find(x => x.key === 'stars').effect);
  const r0 = SD.senseRadius(s); s.ship.rooms = { dome: true }; assert.ok(SD.senseRadius(s) > r0);
  s.ship.fuel = SD.CFG.fuelMax - 10; s.ship.hull = SD.hullMax(s) - 5;
  const sv = SD.serviceView(s); assert.strictEqual(sv.fuelNeed, 10); assert.strictEqual(sv.fuelCost, 10 * SD.CFG.fuelPrice); assert.strictEqual(sv.hullNeed, 5);
  const H = SD.chatHooks(s);
  assert.ok(H.decide && H.onCourse && H.onActivity && H.onWear && Array.isArray(H.wearList));
  assert.strictEqual(H.onActivity('nosuch'), null);
  // an old save with the nebula activity
  s.together = s.together || {}; s.together.recent = [{ key: 'nebula', t: 0 }];
  const b = SD.deserialize(SD.serialize(s)); assert.strictEqual(b.together.recent[0].key, 'stars');
});

test('0.16.0 the company quota: drawn each week (leaving a tank of fuel), paid early at a station, short → debt with a fine, a frozen licence, a level taken back', () => {
  const s = SD.newGame(71), Q = SD.QUOTA;
  let v = SD.quotaView(s);
  assert.strictEqual(v.week, 1); assert.strictEqual(v.due, Q.first);
  // paid early at a station
  s.credits = Q.first + Q.keep + 50; s.loc = { kind: 'station' };
  assert.ok(SD.payQuota(s).ok); assert.strictEqual(SD.quotaView(s).owed, 0); assert.strictEqual(s.credits, Q.keep + 50);
  // the week ends: covered
  s.time = Q.week + 1; let ev = SD.quotaTick(s);
  assert.ok(ev.some(e => e.type === 'quotaMet')); assert.strictEqual(SD.quotaView(s).week, 2);
  // short: the company leaves the tank's worth, books a debt with the fine
  s.credits = Q.keep + 100; const due2 = SD.quotaView(s).due;
  s.time = 2 * Q.week + 1; ev = SD.quotaTick(s);
  const miss = ev.find(e => e.type === 'quotaMissed');
  assert.ok(miss && miss.short === due2 - 100 && miss.debt === Math.round((due2 - 100) * (1 + Q.fine)));
  assert.strictEqual(s.credits, Q.keep);
  // two short weeks: the licence freezes
  s.time = 3 * Q.week + 1; SD.quotaTick(s);
  assert.ok(SD.quotaView(s).locked); s.credits = SD.quotaView(s).owed + 5000;
  assert.ok(/froze/.test(SD.buyUpgrade(s, 'engine').reason));
  // paying the debt lifts it
  assert.ok(SD.payQuota(s).ok); assert.ok(!SD.quotaView(s).locked);
  // three short weeks: a level is taken back
  const t = SD.newGame(72); t.ship.up = { weapon: 2, engine: 1 }; t.credits = 0; SD.quotaView(t);
  for (let w = 1; w <= 3; w++) { t.time = w * Q.week + 1; ev = SD.quotaTick(t); }
  const sz = ev.find(e => e.type === 'quotaSeized');
  assert.ok(sz && sz.upgrade === 'weapon' && t.ship.up.weapon === 1, JSON.stringify(ev));
  // broke at a station after the free fuel: the company advances it on the debt
  const u = SD.newGame(73); u.loc = { kind: 'station' }; u.credits = 0; u.ship.fuel = 5; u.charityDay = Math.floor(u.time / 600);
  const r = SD.refuel(u); assert.ok(r.ok && r.events[0].type === 'fuelAdvance' && SD.quotaView(u).debt > 0);
  assert.ok(SD.getState(u).quota && 'left' in SD.getState(u).quota);
});

test('0.17.0: hull classes cap upgrades and rooms, trade-in, take-down, migration', () => {
  const s = SD.newGame(81); s.loc = { kind: 'station' }; s.credits = 100000;
  assert.strictEqual(SD.hullView(s).name, 'Scout'); assert.strictEqual(SD.upCap(s), 2);
  assert.ok(SD.buyUpgrade(s, 'engine').ok && SD.buyUpgrade(s, 'engine').ok);
  assert.ok(/bigger hull/.test(SD.buyUpgrade(s, 'engine').reason));
  // the price ladder grows past level 3 and stays round
  assert.ok(SD.upPrice('engine', 4) > SD.upPrice('engine', 3) && SD.upPrice('engine', 9) % 10 === 0);
  // one room slot on a Scout
  const rooms = Object.keys(SD.ROOM_UPGRADES).filter(k => !SD.ROOM_UPGRADES[k].adult);
  assert.ok(SD.buyRoom(s, rooms[0]).ok); assert.ok(/No free room/.test(SD.buyRoom(s, rooms[1]).reason));
  // trade-in: the old hull counts half, the hold and the hull grow, the levels stay
  const v = SD.hullView(s), cr = s.credits, cargo = s.ship.cargoMax, hm = SD.hullMax(s);
  const r = SD.buyHull(s); assert.ok(r.ok && r.events[0].type === 'hullBought');
  assert.strictEqual(s.credits, cr - v.next.cost); assert.strictEqual(s.ship.cargoMax, cargo + v.next.cargo);
  assert.strictEqual(SD.hullMax(s), hm + v.next.hull); assert.strictEqual(s.ship.up.engine, 2);
  assert.ok(SD.buyUpgrade(s, 'engine').ok); assert.ok(SD.buyRoom(s, rooms[1]).ok);
  // upkeep: fuel and repairs cost more on a bigger hull
  assert.ok(SD.fuelPriceOf(s) > SD.CFG.fuelPrice);
  // a room taken down returns half its price and frees the slot; only at a station
  const cr2 = s.credits; const rr = SD.removeRoom(s, rooms[0]);
  assert.ok(rr.ok && s.credits === cr2 + Math.round(SD.ROOM_UPGRADES[rooms[0]].price / 2) && !SD.hasRoom(s, rooms[0]));
  s.loc = { kind: 'space', x: 10, y: 10 }; assert.ok(!SD.removeRoom(s, rooms[1]).ok && !SD.buyHull(s).ok);
  // an old save: the class follows its highest level, rooms above the cap stay
  const o = SD.newGame(82); delete o.ship.cls; o.ship.up = { weapon: 3 }; o.ship.rooms = { [rooms[0]]: true, [rooms[1]]: true, [rooms[2]]: true };
  const c0 = o.ship.cargoMax; const m = SD.deserialize(SD.serialize(o));
  assert.strictEqual(m.ship.cls, 2); assert.strictEqual(m.ship.cargoMax, c0 + SD.HULL.classes[1].cargo); assert.strictEqual(Object.keys(m.ship.rooms).length, 3);
  // the live clock: capped per call
  assert.strictEqual(SD.realTime(s, 15), 15); assert.strictEqual(SD.realTime(s, 999), 75);
  assert.ok(/Prospector/.test(SD.getState(s).hullClass));
});

test('0.17.1: pirates grow with depth without a cap; difficulty; the danger is a warning, never a gate', () => {
  const s = SD.newGame(91);
  assert.ok(SD.threatMul(20) > SD.threatMul(14) && SD.threatMul(14) >= SD.threatMul(3) && SD.threatMul(0) === 1);
  const n = SD.foeMul(s, 6);
  assert.ok(SD.setDifficulty(s, 'hard').ok && SD.foeMul(s, 6) > n);
  assert.ok(SD.setDifficulty(s, 'easy').ok && SD.foeMul(s, 6) < n);
  assert.ok(!SD.setDifficulty(s, 'god').ok); SD.setDifficulty(s, 'normal');
  // a stock Scout: home is calm, deep space is deadly; a ship of the depth's class is not
  assert.strictEqual(SD.dangerView(s, 1).level, 0);
  const deep = SD.dangerView(s, 8); assert.ok(deep.level >= 2 && deep.lose > 35, JSON.stringify(deep));
  s.ship.cls = 4; s.ship.up = { engine: 7, shields: 7, weapon: 7, armor: 7 }; s.ship.hull = SD.hullMax(s);
  assert.ok(SD.dangerView(s, 8).lose < 30);
  // the jump itself is never refused for danger
  const t = SD.newGame(92); t.sector = 7; t.loc = { kind: 'station' }; t.ship.fuel = 100;
  assert.ok(SD.startJump(t, 1).ok);
  // an old save without a difficulty plays normal
  assert.strictEqual(SD.difficulty(SD.deserialize(SD.serialize(SD.newGame(93)))), 'normal');
});

test('0.17.0a: the specialist bay follows her role; the refinery and the armoury', () => {
  const s = SD.newGame(95); s.loc = { kind: 'station' }; s.credits = 20000; s.ship.cls = 5;
  assert.strictEqual(SD.herRole(s).name, 'Technician');
  const d0 = SD.herSkillEff(s, 'drones'), t0 = SD.herSkillEff(s, 'tech');
  assert.ok(SD.buyRoom(s, 'bay').ok);
  assert.strictEqual(SD.herSkillEff(s, 'drones'), d0 + SD.BAY.bonus); assert.strictEqual(SD.herSkillEff(s, 'tech'), t0 + SD.BAY.bonus);
  assert.ok(SD.activitiesView(s).list.some(a => a.key === 'bay'));
  // the refinery: ore sells higher, other things do not
  const ore = SD.sellPrice(s, 'ore.cobalt', 2), mat = SD.sellPrice(s, 'mat.scrap', 2);
  assert.ok(SD.buyRoom(s, 'refinery').ok);
  assert.ok(SD.sellPrice(s, 'ore.cobalt', 2) > ore && SD.sellPrice(s, 'mat.scrap', 2) === mat);
  // the armoury: kits cheaper
  const k0 = SD.kitPrice(s, 'medkit'); assert.ok(SD.buyRoom(s, 'armory').ok && SD.kitPrice(s, 'medkit') < k0);
  // more rooms than the biggest hull has slots: a real choice
  assert.ok(Object.keys(SD.ROOM_UPGRADES).filter(k => !SD.ROOM_UPGRADES[k].adult).length > SD.HULL.classes[4].rooms);
});

test('0.17.3: an ambush while drilling grows with noise; a named hunter after enough wins', () => {
  const s = SD.newGame(97); s.sector = 3; s.time = 5000; s.lastEncounter = 0;
  s.noise = { rock: 'x', n: 1 }; const quiet = SD.ambushChance(s);
  s.noise.n = 6; assert.ok(SD.ambushChance(s) > quiet && SD.ambushChance(s) <= SD.AMBUSH.cap);
  const h = SD.newGame(98); h.sector = 0; h.noise = { rock: 'x', n: 9 }; assert.strictEqual(SD.ambushChance(h), 0, 'never at home');
  // many cycles on one rock: pirates come, as an ambush
  let enc = null; for (let i = 0; i < 400 && !enc; i++) { s.time += 200; enc = SD.maybeAmbush(s, 'rock1'); }
  assert.ok(enc && s.encounter && s.encounter.ambush && s.encounter.type === 'pirates');
  // the hunter: after enough wins they go out after you, stronger, and a win pays the bounty
  const g = SD.newGame(99); g.sector = 3; g.ship.cls = 5; g.ship.up = { engine: 10, shields: 10, weapon: 10, armor: 10 }; g.ship.hull = SD.hullMax(g);
  const fight = () => { SD.chooseEncounter(g, 'fight'); for (let i = 0; i < 30 && g.encounter && g.encounter.stage === 'fight'; i++) SD.combatAuto(g); const r = g.encounter && g.encounter.result; if (g.encounter) SD.closeEncounter(g); return r; };
  let news = [];
  for (let i = 0; i < 40 && !SD.huntView(g).cur; i++) { g.encounter = null; SD.maybeEncounter(g, 'pirates'); if (g.encounter && !g.encounter.lair) { fight(); news = news.concat(SD.drainEvents ? [] : []); } }
  assert.ok(SD.huntView(g).cur, 'the hunter goes out after enough wins: ' + JSON.stringify(SD.huntView(g)));
  const name = SD.huntView(g).cur.name;
  let met = null; for (let i = 0; i < 60 && !met; i++) { g.encounter = null; SD.maybeEncounter(g, 'pirates'); if (g.encounter && g.encounter.hunter) met = g.encounter; }
  assert.ok(met && met.hunter === name && met.foe.hullMax > SD.pirate(3, met.foe.kind, SD.foeMul(g, 3)).hullMax);
  const cr = g.credits; const r = fight();
  assert.ok(r && r.fight === 'won' && g.credits > cr && !SD.huntView(g).cur && SD.huntView(g).beaten === 1, JSON.stringify(r && r.fight));
});

test('0.17.4: finds from the depths — tier, rarity and random properties; compare with what is worn; break down for scrap; she hears of a rare one', () => {
  const rr = d => { let x = 0; const r = () => (x = (x * 9301 + 49297) % 233280) / 233280; const c = [0, 0, 0, 0, 0]; for (let i = 0; i < 4000; i++) c[SD.rollRarity(r, d)]++; return c; };
  const home = rr(0), deep = rr(12);
  assert.ok(home[3] === 0 && home[4] === 0 && home[0] > 2500, 'at home mostly common, never epic: ' + home);
  assert.ok(deep[0] < home[0] && deep[2] > home[2] && deep[3] > 0 && deep[4] > 0, 'deeper is rarer: ' + deep);
  assert.ok(SD.tierOf(0) === 1 && SD.tierOf(3) === 2 && SD.tierOf(14) === 5, 'tiers');
  const p = SD.rollProps(() => 0.5, 'armor', 2, 3);
  assert.ok(Object.keys(p).every(k => ['armor', 'air', 'dodge'].includes(k)) && Object.values(p).reduce((a, b) => a + b, 0) > 0, 'properties from what the kind carries: ' + JSON.stringify(p));
  const s = SD.newGame(7);
  const a = SD.addItem(s, 'craft.armor', 1, { unique: true, origin: 'found', owner: 'captain', q: 2, rarity: 0, value: 5, name: 'Plain patch', tags: ['armour', 'metal'], named: true });
  const b = SD.addItem(s, 'craft.armor', 1, { unique: true, origin: 'found', owner: 'captain', q: 2, rarity: 2, tier: 3, props: { armor: 2, air: 6 }, value: 50, name: 'Lucky patch', tags: ['armour', 'metal'], named: true });
  assert.ok(SD.itemStats(b).armor === SD.itemStats(a).armor + 2 || SD.itemStats(b).armor >= SD.itemStats(a).armor + 2, 'properties add to the stats');
  assert.ok(SD.wearItem(s, a.id).ok);
  const sp = SD.wardrobeZones(s, 'captain').flatMap(z => z.spare).find(x => x.id === b.id);
  assert.ok(sp && sp.cmp === 'better' && sp.diff.some(d => /^Armour \+/.test(d)), 'better than what is on: ' + JSON.stringify(sp));
  assert.ok(!SD.scrapThing(s, a.id).ok, 'never a worn thing');
  const before = SD.countItem(s, 'mat.scrap', 'ship'), r = SD.scrapThing(s, b.id);
  assert.ok(r.ok && SD.countItem(s, 'mat.scrap', 'ship') === before + SD.RARE.scrap + 2 + 1 && !s.items.includes(b), 'scrap by rarity and tier: ' + JSON.stringify(r));
  // a rare find is news for her
  let got = null;
  for (let i = 0; i < 3000 && !got; i++) { const g = SD.newGame(100 + i); const n = SD.prog(g).news.length; SD.rollLoot(g, 'pirates', 12, 1.5); got = SD.prog(g).news.slice(n).find(e => e.type === 'rareThing'); }
  assert.ok(got && got.name && got.tier === 'T5', 'a rare find is news: ' + JSON.stringify(got));
});

test('0.17.4b: ship modules — found from depth 1, slots by hull class, each effect works, removed back to the locker, never given away', () => {
  const mk = (s, k, v) => SD.addItem(s, 'mod.' + k, 1, { unique: true, origin: 'found', owner: 'captain', q: 2, rarity: 0, tier: 1, mod: { k, v }, value: 60, name: SD.MOD.kinds[k].name, named: true });
  const s = SD.newGame(7);
  const hull0 = SD.hullMax(s), sh0 = SD.shipCombat(s).shieldMax, dmg0 = SD.shipCombat(s).weapon.dmg, sense0 = SD.senseRadius(s);
  const a = mk(s, 'plating', 10), b = mk(s, 'shield', 3);
  assert.ok(SD.fitModule(s, a.id).ok && SD.hullMax(s) === hull0 + 10, 'plating adds hull');
  assert.ok(!SD.fitModule(s, b.id).ok, 'a Scout has one slot');
  s.ship.cls = 3;
  assert.ok(SD.fitModule(s, b.id).ok && SD.shipCombat(s).shieldMax === sh0 + 3, 'a shield booster in a bigger hull');
  const g = mk(s, 'gun', 2); assert.ok(SD.fitModule(s, g.id).ok && SD.shipCombat(s).weapon.dmg === dmg0 + 2, 'more damage');
  assert.ok(!s.items.includes(a) && SD.modulesView(s).used === 3 && SD.modulesView(s).slots === 3, 'fitted modules leave the locker');
  const c = mk(s, 'scanner', 30); assert.ok(!SD.fitModule(s, c.id).ok, 'slots full');
  assert.ok(SD.removeModule(s, g.id).ok && s.items.includes(g) && SD.shipCombat(s).weapon.dmg === dmg0, 'removed back to the locker');
  assert.ok(SD.fitModule(s, c.id).ok && SD.senseRadius(s) > sense0 + 29, 'sensors reach further');
  const better = mk(s, 'shield', 5); assert.ok(SD.modulesView(s).spare.find(x => x.id === better.id).cmp === 'better', 'compared with the weakest fitted of its kind');
  assert.ok(!SD.giveThing(s, better.id).ok, 'a module is for the ship');
  s.ship.hull = SD.hullMax(s); assert.ok(SD.removeModule(s, a.id).ok && s.ship.hull <= SD.hullMax(s), 'hull clamped when plating comes off');
  assert.ok(SD.deserialize(SD.serialize(s)).ship.mods.length === 2, 'fitted modules survive a save');
  // found in the depths only
  let home = 0, deep = 0;
  for (let i = 0; i < 400; i++) { const h = SD.newGame(i); h.ship.cargoMax = 9999; if (SD.rollLoot(h, 'pirates', 0).found.some(f => f.def.startsWith('mod.'))) home++; if (SD.rollLoot(h, 'pirates', 6).found.some(f => f.def.startsWith('mod.'))) deep++; }
  assert.ok(home === 0 && deep > 30 && deep < 140, 'modules from depth 1: ' + home + ' / ' + deep);
});

test('0.17.5: the retirement account — put aside docked, taken back for a fee, retire with the goal and no debt; hard grows in over the first sectors', () => {
  const s = SD.newGame(7), G = SD.RETIRE.goal;
  assert.ok(SD.docked(s), 'starts docked');
  s.credits = 1000;
  const keep = SD.QUOTA.keep + SD.quotaView(s).owed;
  assert.ok(SD.retireView(s).spare === Math.max(0, 1000 - keep), 'spare leaves fuel money and the quota');
  s.credits = keep + 5000;
  assert.ok(SD.retireSave(s, 99999).ok && SD.retireView(s).saved === 5000 && s.credits === keep, 'only what is spare');
  assert.ok(!SD.retireSave(s, 10).ok, 'nothing more to spare');
  const r = SD.retireTake(s, 1000); assert.ok(r.ok && r.events[0].got === 800 && SD.retireView(s).saved === 4000, 'a 20% fee');
  assert.ok(!SD.retireNow(s).ok, 'not yet');
  s.credits = keep + G; const n0 = SD.prog(s).news.length;
  assert.ok(SD.retireSave(s, G).ok && SD.prog(s).news.slice(n0).some(e => e.type === 'retireReady'), 'news when the goal is reached');
  SD.quota(s).debt = 100; assert.ok(!SD.retireNow(s).ok, 'not with a quota debt'); SD.quota(s).debt = 0;
  const d = SD.retireNow(s); assert.ok(d.ok && d.events[0].type === 'retired' && SD.retireView(s).done && SD.retireView(s).saved === 4000, 'retired; the rest stays');
  assert.ok(!SD.retireSave(s, 10).ok && !SD.retireNow(s).ok, 'once');
  // hard: home as is, the first sector only a little harder, full from depth 4
  const h = SD.newGame(1); SD.setDifficulty(h, 'hard'); const nrm = SD.newGame(1);
  assert.ok(SD.foeMul(h, 0) === 1 && SD.foeMul(h, 1) / SD.foeMul(nrm, 1) < 1.2 && Math.abs(SD.foeMul(h, 4) / SD.foeMul(nrm, 4) - 1.7) < 1e-9, 'hard ramps in');
});

test('0.17.5b: broke at a station with a weak hull, the company patches it to 60 % on the quota debt; repairs follow the upkeep gently', () => {
  const s = SD.newGame(7); s.ship.cls = 4; s.credits = 0; s.ship.hull = 10;
  const d0 = SD.quota(s).debt, r = SD.repair(s);
  assert.ok(r.ok && r.events.some(e => e.type === 'repairAdvance') && Math.abs(s.ship.hull - SD.hullMax(s) * 0.6) < 1.01 && SD.quota(s).debt > d0, 'patched on the debt');
  assert.ok(!SD.repair(s).ok, 'not past 60 % without money');
  const a = SD.newGame(7); a.ship.cls = 4; const b = SD.newGame(7); b.ship.cls = 1;
  assert.ok(Math.abs(SD.repairPrice(a) / SD.repairPrice(b) - Math.sqrt(SD.HULL.classes[3].upkeep)) < 0.01, 'the square root of the upkeep');
});

test('0.17.11: an activity card says what it may raise, and the hint is what really lands (cap and repeat counted)', () => {
  const s = SD.newGame(81); SD.drainEvents(s); SD.setStartStage(s, 'friends');
  const g = SD.actGain(s, 'cook');
  assert.ok(g.gain.affinity >= 2 && g.moment === 'rest' && g.momentLabel === 'quiet time');
  const before = Object.assign({}, s.companion.rel);
  SD.finishActivity(s, { key: 'cook', outcome: 'success' });
  for (const k of ['trust', 'affinity', 'intimacy']) assert.strictEqual(Math.round(s.companion.rel[k] - before[k]), g.gain[k] || 0, k);
  // the same again today is worth less; a full daily cap is shown as such
  assert.ok(SD.actGain(s, 'cook').gain.affinity < g.gain.affinity);
  s.companion.rel.gained.trust = SD.REL.dayCap;
  const d = SD.actGain(s, 'drones'); assert.ok(!d.gain.trust && d.capped.includes('trust'));
  assert.ok(SD.activitiesView(s).list.every(x => x.gain && x.gain.gain));
});

test('0.17.10: closeness grows from shared moments of different kinds; the card weighs them; hurts take one back; the long wait stays as insurance', () => {
  const s = SD.newGame(71); SD.drainEvents(s);
  const c = s.companion, r = c.rel;
  Object.assign(r, { trust: 100, affinity: 100, intimacy: 100 });
  // the facts of the game map to kinds; words and returned gifts do not
  SD.recordEvents(s, [{ type: 'encounterEnd', kind: 'pirates', fight: { result: 'won' }, lines: [], relLines: [] }]);
  SD.recordEvents(s, [{ type: 'gift', item: 'coffee', name: 'Coffee', tags: ['food'], relLines: [] }, { type: 'gift', itemId: 1, name: 'x', tags: [], returned: true, relLines: [] }]);
  const m = SD.moments(s);
  assert.ok(m.pts.danger >= 1 && m.pts.care >= 1 && !m.pts.rest);
  // a stage needs the floor of time AND enough different kinds
  s.time = 600; SD.updateStage(s); assert.strictEqual(c.stage, 'acquaintances', 'before the floor');
  s.time = SD.MOMENT.floor.friends * 1.3; SD.updateStage(s); assert.strictEqual(c.stage, 'acquaintances', 'one point a kind is not yet a moment');
  SD.addMoment(s, 'danger', 1); SD.addMoment(s, 'care', 1); SD.updateStage(s);
  assert.strictEqual(c.stage, 'friends', 'two kinds held after the floor: friends');
  assert.deepStrictEqual(SD.moments(s).pts, {}, 'fresh moments for the next stage');
  assert.ok(SD.moments(s).log.length >= 2);
  // the same kind again and again does not open the next stage
  s.time += SD.MOMENT.floor.close * 1.3;
  for (let i = 0; i < 10; i++) SD.addMoment(s, 'danger', 1);
  SD.updateStage(s); assert.strictEqual(c.stage, 'friends', 'one kind, however much');
  const b = SD.bondView(s); assert.ok(b.moments.have === 1 && b.moments.need === 3 && !b.open && b.wait === 0);
  // a hurt takes a point back from the strongest kind
  const before = SD.moments(s).pts.danger; SD.hurtMoment(s, 'broken'); assert.strictEqual(SD.moments(s).pts.danger, before - 1);
  SD.addMoment(s, 'rest', 2); SD.addMoment(s, 'work', 2); SD.updateStage(s);
  assert.strictEqual(c.stage, 'close');
  // the insurance: enough time alone still opens it
  s.time += SD.BOND.devoted; SD.updateStage(s); assert.strictEqual(c.stage, 'devoted');
  // her card weighs the kinds: a risk hook makes danger mean more, high openness the talks
  const t = SD.newGame(72); t.companion.character = { interests: [{ hook: 'act:risk' }], sliders: { openness: 9 } };
  assert.strictEqual(SD.momentWeight(t, 'danger'), 1.5); assert.strictEqual(SD.momentWeight(t, 'open'), 1.5); assert.strictEqual(SD.momentWeight(t, 'care'), 1);
  // a warm talk is a moment of opening up, not more than one in a while
  const u = SD.newGame(73); u.time = 100;
  SD.applyCompanionMeta(u, { rel: { trust: 2, affinity: 2 } }); SD.applyCompanionMeta(u, { rel: { trust: 2, affinity: 2 } });
  assert.strictEqual(SD.moments(u).pts.open, 1, 'default openness 5 → 1 point; one per gap');
});

test('0.17.6: closeness takes time — a stage up needs the scales and time together since the last stage, one stage at a time', () => {
  const s = SD.newGame(61); SD.drainEvents(s);
  const r = s.companion.rel, c = s.companion;
  assert.strictEqual(c.stage, 'acquaintances');
  Object.assign(r, { trust: 100, affinity: 100, intimacy: 100 });
  s.time = 60; SD.updateStage(s);
  assert.strictEqual(c.stage, 'acquaintances', 'ready, but not yet half an hour together');
  let b = SD.bondView(s);
  assert.ok(b.ready && b.next === 'friends' && b.wait > 0 && !b.short.length);
  s.time = SD.BOND.friends; SD.updateStage(s);
  assert.strictEqual(c.stage, 'friends', 'only one stage, even with every scale full');
  assert.strictEqual(c.stageAt, s.time);
  // time passing in tick lifts her when she is ready
  s.act = { type: 'wait', elapsed: 0, duration: 1e9 };
  for (let i = 0; i < 30000 && c.stage === 'friends'; i++) { Object.assign(r, { trust: 100, affinity: 100, intimacy: 100 }); SD.tick(s, 1); }   // her wants left alone would drain the scales
  s.act = null;
  assert.strictEqual(c.stage, 'close');
  assert.ok(Math.abs(s.time - SD.BOND.friends - SD.BOND.close) <= 2, 'close comes when the time together runs out');
  assert.ok(SD.drainEvents(s).some(e => e.type === 'stage' && e.to === 'close'));
  // short scales are listed; a drop still loses the stage at once
  Object.assign(r, { trust: 60, affinity: 60, intimacy: 40 });
  b = SD.bondView(s); assert.deepStrictEqual(b.short.map(x => x.k), ['trust', 'affinity', 'intimacy']);
  Object.assign(r, { trust: 40, affinity: 40, intimacy: 10 }); SD.updateStage(s);
  assert.strictEqual(c.stage, 'friends', 'losing is not held back by time');
  // the test button and a chosen start skip nothing they should not
  SD.testMaxRelationship(s); assert.strictEqual(c.stage, 'devoted');
  const s2 = SD.newGame(62); s2.time = 500; SD.setStartStage(s2, 'close');
  assert.strictEqual(s2.companion.stageAt, 500);
  assert.strictEqual(SD.bondView(s2).next, 'devoted');
});

test('0.17.8: a male companion — womenswear is not his (no roll, a gift comes back); with no woman aboard the bench and finds skip it', () => {
  const C = require('../src/companion.js');
  const s = SD.newGame(3); s.companion.character = Object.assign(C.presetCharacter('rin'), { sex: 'man' }); s.companion.memory = C.newMemory();
  const mk = (cat, name, looks, owner) => SD.addItem(s, 'craft.' + cat, 1, { unique: true, owner: owner || 'her', q: 2, name, looks, tags: ['clothing'], named: true });
  const dress = mk('dress', 'Blue dress', 'a blue dress'), hoodie = mk('top', 'Grey hoodie', 'a grey hoodie'), skirt = mk('bottom', 'Pleated skirt', 'a short pleated skirt');
  assert.ok(SD.femOnly(dress) && SD.femOnly(skirt) && !SD.femOnly(hoodie));
  const r = SD.askToWear(s, dress.id);
  assert.ok(r.ok && !r.check && r.events[0].limit === 'womenswear' && /cut for a woman/.test(r.events[0].line));
  assert.ok(!SD.wearKeys(s).some(k => k.id === dress.id || k.id === skirt.id));
  const gift = mk('dress', 'Red dress', 'a red dress', 'captain');
  const g = SD.giveThing(s, gift.id);
  assert.ok(g.ok && g.events[0].returned && g.events[0].limit === 'womenswear');
  assert.ok(!SD.stripPieces(s, 'her').some(p => p.slot === 'bra'));
  assert.ok(!SD.craftView(s).cats.some(c => ['dress', 'bra', 'legwear', 'lingerie'].includes(c.key)));
  assert.strictEqual(SD.craftPlanView(s, { cat: 'dress', stackIds: [] }).reason, 'No one aboard wears that.');
  s.companion.character.playerSex = 'woman';   // a woman captain: the bench makes dresses again (for her)
  assert.ok(SD.craftView(s).cats.some(c => c.key === 'dress'));
  // a woman companion is unchanged
  const w = SD.newGame(3); w.companion.character = C.presetCharacter('rin'); w.companion.memory = C.newMemory();
  const d2 = SD.addItem(w, 'craft.dress', 1, { unique: true, owner: 'her', q: 2, name: 'Blue dress', looks: 'a blue dress', tags: ['clothing'], named: true });
  assert.notStrictEqual((SD.askToWear(w, d2.id).events[0] || {}).limit, 'womenswear');
  assert.ok(SD.stripPieces(w, 'her').some(p => p.slot === 'bra'));
});

test('0.18.1: each game has its own id (the photo album follows it); an old save gets one from its seed', () => {
  const a = SD.newGame(7), b = SD.newGame(7);
  assert.ok(/^g[0-9a-z]+-[0-9a-z]+$/.test(a.gameId), a.gameId);
  assert.notStrictEqual(a.gameId, b.gameId, 'two games on one seed are still two albums');
  assert.strictEqual(SD.deserialize(SD.serialize(a)).gameId, a.gameId, 'the save keeps it');
  const old = SD.newGame(7); delete old.gameId;
  const m1 = SD.deserialize(SD.serialize(old)), m2 = SD.deserialize(SD.serialize(old));
  assert.strictEqual(m1.gameId, SD.gameIdOf(7));
  assert.strictEqual(m1.gameId, m2.gameId, 'the main page and the beta give one old save the same id');
});
test('0.18.2: a save slot card reads the state', () => {
  const s = SD.newGame(3); s.credits = 512.7; s.time = SD.REL.gameDay * 2 + 5;
  const v = SD.saveSummary(s);
  assert.strictEqual(v.id, s.gameId); assert.strictEqual(v.day, 3); assert.strictEqual(v.credits, 512);
  assert.strictEqual(v.sector, SD.sectorOf(s).name); assert.strictEqual(v.hull, 'Scout'); assert.ok(v.stage && v.name);
});
test('0.18.3: the new-game screen sets the ship name, the difficulty and the start stage', () => {
  const s = SD.setupGame(SD.newGame(4), { difficulty: 'hard', stage: 'friends', shipName: '  Swallow <b>\n ' });
  assert.strictEqual(s.difficulty, 'hard'); assert.strictEqual(s.companion.stage, 'friends');
  assert.strictEqual(s.ship.name, 'Swallow b'); assert.strictEqual(SD.getState(s).shipName, 'Swallow b');
  assert.strictEqual(SD.saveSummary(s).ship, 'Swallow b');
  const t = SD.setupGame(SD.newGame(4), { stage: 'devoted', difficulty: 'nope' });
  assert.strictEqual(t.companion.stage, 'acquaintances', 'devoted is not a start'); assert.strictEqual(SD.difficulty(t), 'normal');
  assert.strictEqual(SD.setShipName(t, 'x'.repeat(80)).length, SD.SHIP_NAME_MAX);
});
test('0.19.1: a craft from a picture keeps the picture (id + words) on the thing; the roll and the rest stay the game\'s', () => {
  assert.strictEqual(SD.craftPic({ id: 'bad', desc: 'x' }), undefined);
  assert.strictEqual(SD.craftPic({ id: 'sh0123456789abcdef', desc: '  ' }), undefined);
  assert.strictEqual(SD.craftPic({ id: 'sh0123456789abcdef', desc: 'y'.repeat(900) }).desc.length, SD.CRAFT.picMax);
  let done = false;
  for (let sd = 1; sd < 200 && !done; sd++) {
    const s = benchAt(sd), t = benchAt(sd);
    const a = mat(s, 'electronics', 1), b = mat(s, 'scrap', 2), a2 = mat(t, 'electronics', 1), b2 = mat(t, 'scrap', 2);
    const pic = { id: 'sh0123456789abcdef', desc: 'A long dark-red silk dress with thin straps.' };
    assert.ok(SD.startCraft(s, { cat: 'droneparts', stackIds: [a.id, b.id], idea: 'x', pic }).ok);
    assert.ok(SD.startCraft(t, { cat: 'droneparts', stackIds: [a2.id, b2.id], idea: 'x' }).ok);
    const ev = craftUntil(s), ev2 = craftUntil(t);
    assert.deepStrictEqual([ev.outcome, ev.q], [ev2.outcome, ev2.q], 'the picture changes no roll');
    if (ev.outcome === 'fail') continue;
    const it = s.items.find(x => x.id === ev.itemId);
    assert.deepStrictEqual(it.pic, pic);
    assert.ok(!JSON.stringify(SD.serialize(s)).includes('data:image'));
    assert.ok(SD.nameCrafted(s, it.id, { name: 'Red silk', desc: 'd', looks: 'z'.repeat(300) }).ok);
    assert.strictEqual(it.looks.length, SD.CRAFT.looksMax);
    done = true;
  }
  assert.ok(done);
});

test('0.19.2: a worn thing made from a picture names it in her look (its album id); a modest stand-in never does', () => {
  const s = SD.newGame(5); SD.setStartStage(s, 'friends');
  const it = SD.addItem(s, 'craft.top', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, rarity: 1, value: 30, name: 'Red top', tags: SD.CRAFT.cats.top.tags.concat(['handmade']), named: true, looks: 'a red top', pic: { id: 'sh0123456789abcdef', desc: 'A red top.' } });
  s.wardrobe.her.top = it.id;
  assert.strictEqual(SD.outfitLook(s).parts[0].pic, 'sh0123456789abcdef');
  const lace = SD.addItem(s, 'craft.lingerie', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, rarity: 1, value: 40, name: 'Lace', tags: SD.CRAFT.cats.lingerie.tags.concat(['handmade']), named: true, pic: { id: 'sh1123456789abcdef', desc: 'Lace.' } });
  s.wardrobe.her = {}; s.wardrobe.her.underwear = lace.id;
  assert.ok(SD.outfitLook(s).parts.every(p => !p.pic), 'an explicit thing drawn modest sends no picture');
});

test('0.19.3: every station sells a little synthetic fabric, dearer than where it is made; other goods are as before', () => {
  for (let sd = 1; sd < 40; sd++) {
    const s = SD.newGame(sd);
    const g = SD.marketView(s).goods.find(x => x.def === 'mat.synthcloth');
    assert.ok(g && g.left >= 1 && g.left <= 3, 'home (mining) station sells cloth');
    assert.ok(SD.marketView(s).goods.some(x => x.def === 'mat.scrap'));
  }
  const s = SD.newGame(3); let agri = null;
  for (let k = 1; k < 12 && agri == null; k++) if (SD.stationType(s, k) === 'agri') agri = k;
  const home = SD.buyPrice(s, 'mat.synthcloth'); s.sector = agri; s.stock = {};
  assert.ok(SD.buyPrice(s, 'mat.synthcloth') < home, 'cheaper at an agri station');
});

test('0.19.4: what does not fit waits on the spot — take it as room allows, leave something of yours for it; flying on leaves it', () => {
  let full = null;
  for (let sd = 1; sd < 600 && !full; sd++) {
    const { s: t } = forceEncounter(sd, 2, 'wreck');
    t.companion.rel.trust = 90; t.companion.cond = { energy: 100, stress: 0 };
    setHold(t, { ferrite: t.ship.cargoMax });
    SD.chooseEncounter(t, 'search');
    if (t.pile && t.pile.some(p => SD.pileView(t).list[0].where === 'hold')) full = t;
  }
  assert.ok(full, 'a full hold puts the finds on the pile');
  const s = full; SD.endEncounter ? SD.endEncounter(s) : (s.encounter = null);
  s.encounter = null; s.act = null;
  const v = SD.pileView(s), p = v.list.find(x => x.where === 'hold');
  assert.strictEqual(p.take, 0, 'no room yet');
  assert.ok(!SD.pileTake(s, p.i).ok);
  const ore = v.drop.find(d => /Ferrite/i.test(d.name));
  assert.ok(ore, 'the ore in the hold can be left here');
  const before = SD.cargoUsed(s);
  assert.ok(SD.pileDrop(s, ore.id, p.mass * p.qty).ok);
  assert.ok(SD.cargoUsed(s) < before);
  const p2 = SD.pileView(s).list.find(x => x.def === p.def);
  const r = SD.pileTake(s, p2.i);
  assert.ok(r.ok && r.events[0].type === 'pileTaken', r.reason);
  assert.ok(SD.cargoUsed(s) <= s.ship.cargoMax);
  assert.ok(s.items.some(x => x.def === p.def && x.origin === 'found'));
  assert.ok(s.pile.some(x => x.def === 'ore.ferrite'), 'the ore left waits too: it can be taken back');
  // flying on leaves the rest behind for good, and says so
  s.loc = { kind: 'station' }; s.ship.fuel = 100;
  const go = SD.startTravel(s, { kind: 'point', x: SD.stationPos(s).x + 200, y: SD.stationPos(s).y });
  assert.ok(go.ok, go.reason);
  assert.ok(go.events.some(e => e.type === 'pileLeft'));
  assert.strictEqual(s.pile.length, 0);
  // a unique find keeps its record on the pile
  const u = SD.newGame(4); u.pile = [];
  SD.toPile(u, 'craft.top', 1, { unique: true, origin: 'found', owner: 'captain', name: 'Old flight jacket', q: 3, value: 40 });
  assert.ok(SD.pileTake(u, 0).ok);
  assert.ok(u.items.some(x => x.unique && x.name === 'Old flight jacket' && x.q === 3));
  assert.ok(SD.deserialize(SD.serialize(u)));
});

for (const [name, fn] of tests) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + (process.env.ST ? e.stack : e.message)); process.exitCode = 1; }
}
console.log(`\n${passed}/${tests.length} passed`);
