// Browser test of a pirate lair (0.12.5): node tests/ui.lair.js
// The lair on the map; in sight of it, the panel (the leader's line, the toll, slipping in, the guard ship). Paying the
// toll; then with the dock open, "Go inside" opens the sortie screen with guarded rooms; storming the den opens the fight
// on foot with the leader's name. Then the panel and the sortie screen in Ukrainian with no English left.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

function lairGame(seed0) {
  for (let seed = seed0 || 1; seed < 500; seed++) {
    const s = SD.newGame(seed);
    s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
    s.companion.rel.trust = 62; s.credits = 1500; s.sector = 2;
    const p = (SD.sectorOf(s).pois || []).find(q => q.kind === 'lair'); if (!p) continue;
    s.pos = { x: p.x, y: p.y }; s.loc = { kind: 'poi', id: p.id };
    SD.bossOf(s, p); s.pois[s.sector + ':' + p.id].found = 0;
    return { s, p };
  }
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const open = async (s, lang) => {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await p.addInitScript(([v, l]) => { localStorage.setItem('spacedream.uilang', l); localStorage.setItem('spacedream.save', v); }, [SD.serialize(s), lang]);
    await p.goto(url); await p.waitForTimeout(600);
    return p;
  };
  // 1. the panel, the toll
  {
    const { s, p: L } = lairGame();
    const p = await open(s, 'en');
    if (!(await p.locator('#map g[data-kind="poi"]', { hasText: 'pirate lair' }).count())) errors.push('no lair on the map');
    const panel = p.locator('#panel');
    const txt = await panel.innerText();
    for (const t of ['Pirate lair', L.name, SD.bossName(s, L), 'a guard ship watches the dock', 'Pay the toll', 'Slip in to the dock', 'Attack the guard ship', 'Piloting']) if (!txt.includes(t)) errors.push('panel: lacks ' + t);
    if (await panel.locator('button', { hasText: 'Go inside' }).count()) errors.push('"Go inside" while the guard ship watches');
    await p.screenshot({ path: 'shots/lair-panel.png', fullPage: true });
    const c0 = Number((await p.locator('#credits').innerText()).replace(/\D/g, ''));
    await panel.locator('button', { hasText: 'Pay the toll' }).click(); await p.waitForTimeout(200);
    const c1 = Number((await p.locator('#credits').innerText()).replace(/\D/g, ''));
    if (!(c1 < c0)) errors.push('the toll did not take credits');
    if (!/your toll is paid/.test(await panel.innerText())) errors.push('the panel does not show the paid toll');
    await p.close();
  }
  // 2. the dock open: inside, guarded rooms, the den and the leader
  {
    const { s, p: L } = lairGame();
    SD.bossOf(s, L).guardDown = s.time + 1e6;
    const pg = await open(s, 'en');
    const go = pg.locator('#panel button', { hasText: 'Go inside' });
    if (!(await go.count())) errors.push('no "Go inside" with the dock open');
    else {
      await go.click(); await pg.waitForTimeout(300);
      const scr = pg.locator('#screen-sortie');
      if (!(await scr.isVisible())) errors.push('the sortie screen did not open');
      const txt = await scr.innerText();
      for (const t of ['Pirate lair', 'Dock', 'alarm: quiet']) if (!txt.includes(t)) errors.push('lair sortie: lacks ' + t);
      await pg.close();
      // straight to the den door (the walk is the 0.12.4 sortie)
      const P = SD.wreckPlan(s, L), D = SD.deckMem(s, L), den = P.rooms.find(x => x.kind === 'den');
      SD.startSortie(s);
      for (const x of P.rooms) { const R = D.rooms[x.i] || (D.rooms[x.i] = {}); R.seen = true; if (x.hazard || (x.guard && x !== den)) { R.clear = true; R.gar = SD.bossOf(s, L).garrison; } }
      s.sortie.here = den.links[0];
      const p2 = await open(s, 'en');
      const scr2 = p2.locator('#screen-sortie');
      const storm = scr2.locator('.btns.g button', { hasText: 'Storm the den' });
      if (!(await storm.count())) errors.push('no "Storm the den"');
      if (!(await scr2.locator('.plan svg text', { hasText: '☠' }).count())) errors.push('the den is not marked on the plan');
      await p2.screenshot({ path: 'shots/lair-inside.png', fullPage: true });
      if (await storm.count()) {
        await storm.click(); await p2.waitForTimeout(300);
        const cb = p2.locator('#screen-combat');
        if (!(await cb.isVisible())) errors.push('no fight on foot after storming the den');
        else if (!(await cb.innerText()).includes(SD.bossName(s, L))) errors.push('the fight does not name the leader');
        await p2.screenshot({ path: 'shots/lair-den.png', fullPage: true });
      }
      await p2.close();
    }
  }
  // 3. Ukrainian: the panel and the sortie screen
  {
    const { s } = lairGame();
    const p = await open(s, 'uk');
    const txt = (await p.locator('#panel').innerText()).replace(/Lyra/g, '');
    const left = txt.match(/\b(Pirate|lair|held|guard|ship|watches|dock|Pay|toll|Slip|Attack|Piloting|drones|mask|fight|win|lose|boarded|their|crews|pass|game|days)\b/g) || [];
    if (left.length) errors.push('uk panel: English left: ' + [...new Set(left)].join(', '));
    await p.close();
    const g = lairGame(); SD.bossOf(g.s, g.p).guardDown = g.s.time + 1e6; SD.startSortie(g.s);
    const p2 = await open(g.s, 'uk');
    const t2 = (await p2.locator('#screen-sortie').innerText()).replace(/Lyra/g, '');
    const left2 = t2.match(/\b(Pirate|lair|Dock|alarm|quiet|Storm|Guards|pirates|Barracks|Stash)\b/g) || [];
    if (left2.length) errors.push('uk sortie: English left: ' + [...new Set(left2)].join(', '));
    await p2.screenshot({ path: 'shots/lair-uk.png', fullPage: true });
    await p2.close();
  }
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
