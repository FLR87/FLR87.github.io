// Run: node tests/logic.test.js
const assert = require('assert');
const SD = require('../src/logic.js');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const run = (s, secs) => { const ev = []; for (let i = 0; i < secs * 10; i++) ev.push(...SD.tick(s, 0.1)); return ev; };
const flyTo = (s, target) => { const r = SD.startTravel(s, target); assert.ok(r.ok, r.reason); run(s, Math.ceil(s.act.duration) + 1); };

test('sector generation is deterministic', () => {
  assert.deepStrictEqual(SD.genSector(42, 3), SD.genSector(42, 3));
  assert.notDeepStrictEqual(SD.genSector(42, 3), SD.genSector(43, 3));
});

test('balance over 1000 seeds: sane counts, deeper sectors are richer', () => {
  let shallow = 0, deep = 0, hazShallow = 0, hazDeep = 0;
  for (let seed = 1; seed <= 1000; seed++) {
    const a = SD.genSector(seed, 0), b = SD.genSector(seed, 5);
    assert.ok(a.asteroids.length >= 6 && a.asteroids.length <= 9, 'asteroid count');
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
  while (SD.startDrill(s).ok && guard++ < 100) run(s, SD.CFG.drillTime + 0.2);
  const left = SD.asteroidLeft(s, sec, a);
  assert.ok(left === 0 || SD.cargoUsed(s) === s.ship.cargoMax);
  assert.ok(SD.cargoUsed(s) <= s.ship.cargoMax);
  if (left === 0) assert.strictEqual(SD.startDrill(s).reason, 'This asteroid is depleted.');
});

test('market saturates when dumping one ore, then recovers over time', () => {
  const s = SD.newGame(5);
  const p0 = SD.price(s, 'ferrite');
  s.cargo.ferrite = 30;
  const r = SD.sellAll(s);
  assert.ok(r.ok);
  const p1 = SD.price(s, 'ferrite');
  assert.ok(p1 < p0 * 0.3, `price ${p0} -> ${p1}`);
  assert.ok(r.events[0].earned < 30 * p0 * 0.6, 'bulk sale is penalised');
  run(s, 60 * 20);
  assert.strictEqual(SD.price(s, 'ferrite'), p1, 'idle time does not heal the market');
  s.ship.fuel = 1e6;
  for (let i = 0; i < 20; i++) { SD.startJump(s, i % 2 ? -1 : 1); run(s, SD.CFG.jumpTime + 0.5); }
  assert.ok(SD.price(s, 'ferrite') > p1, 'market recovers as game time passes');
});

test('sell preview matches actual sale', () => {
  const s = SD.newGame(5);
  s.cargo = { ice: 7, crystal: 3 };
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
    run(s, SD.CFG.drillTime + 0.2);
    outcomes.push(JSON.stringify([s.ship.hull, s.cargo, s.rng]));
  }
  assert.strictEqual(new Set(outcomes).size, 1);
  // and hazards really do happen sometimes across consecutive drills
  const s = SD.deserialize(save);
  let hits = 0;
  for (let i = 0; i < 40; i++) {
    s.cargo = {}; s.mined = {}; s.ship.hull = 100;
    SD.startDrill(s);
    if (run(s, SD.CFG.drillTime + 0.2).some(e => e.type === 'hazard')) hits++;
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
  s.cargo.ice = 5;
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
    while (SD.startDrill(s).ok) run(s, SD.CFG.drillTime + 0.2);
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
  assert.ok(SD.buyItem(s, 'vinyl').ok && SD.buyItem(s, 'vinyl').ok);
  assert.strictEqual(s.credits, 500 - 2 * SD.ITEMS.vinyl.price);
  s.companion.cond.stress = 80;
  SD.giveItem(s, 'vinyl');
  const drop1 = 80 - s.companion.cond.stress;
  const st = s.companion.cond.stress;
  SD.giveItem(s, 'vinyl');
  const drop2 = st - s.companion.cond.stress;
  assert.ok(drop1 === 25 && drop2 === 12.5, `${drop1} ${drop2}`);
  assert.strictEqual(s.companion.owned.length, 2);
  assert.ok(!s.locker.vinyl);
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
      s.cargo = {}; s.mined = {}; s.ship.hull = 100; s.companion.rel.trust = trust; s.companion.cond = { energy: 90, stress: 5 };
      SD.startDrill(s);
      if (run(s, SD.CFG.drillTime + 0.2).some(e => e.type === 'hazard')) n++;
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

for (const [name, fn] of tests) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}
console.log(`\n${passed}/${tests.length} passed`);
