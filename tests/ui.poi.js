// Browser test of the points of interest (0.11.4): node tests/ui.poi.js
// A signature in the fog → her drone probes it → a wreck on the map; at the wreck: her drones scout, the cargo hold is
// salvaged; a debris field on the way offers "through" or "around"; inside a field you can pick through it; Ukrainian.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  fs.mkdirSync(path.join(__dirname, '..', 'shots'), { recursive: true });
  // a seed whose home sector has a wreck beyond the station's charts and a debris field away from the edges
  let seed = 0;
  for (let sd = 1; sd < 500 && !seed; sd++) {
    const g = SD.newGame(sd), sec = SD.sectorOf(g), w = sec.pois.find(p => p.kind === 'wreck' && p.reactor), d = sec.pois.find(p => p.kind === 'debris');
    if (w && d && !SD.poiKnown(g, w) && d.x - d.rad > 90 && d.x + d.rad < SD.CFG.mapW - 90 && Math.hypot(d.x - sec.station.x, d.y - sec.station.y) > d.rad + 200) seed = sd;
  }
  const fresh = () => { const s = SD.newGame(seed); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.lastEncounter = 1e9; return s; };
  const s0 = fresh(), sec = SD.sectorOf(s0), w = sec.pois.find(p => p.kind === 'wreck' && p.reactor), d = sec.pois.find(p => p.kind === 'debris');
  const browser = await chromium.launch();
  const errors = [];
  const PAGE = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const open = async (st, lang) => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await page.addInitScript(([v, l]) => { localStorage.setItem('spacedream.save', v); if (l) localStorage.setItem('spacedream.uilang', l); }, [SD.serialize(st), lang]);
    await page.goto(PAGE); await page.waitForTimeout(400);
    return page;
  };
  const saved = page => page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));
  const idle = (page, ms) => page.waitForFunction(() => !JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).act, null, { timeout: ms || 20000 }).catch(() => errors.push('the action did not finish'));
  const tapWorld = async (page, x, y) => {   // a tap on a world point: from the camera to the screen
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(50);   // the panel may have scrolled the page: the map must be on screen
    const pt = await page.evaluate(([x, y]) => { const m = document.getElementById('map'), r = m.getBoundingClientRect(), v = m.getAttribute('viewBox').split(' ').map(Number); return { x: r.left + (x - v[0]) / v[2] * r.width, y: r.top + (y - v[1]) / v[3] * r.height }; }, [x, y]);
    await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(250);
  };

  // 1. a signature: the edge of the charts reaches near the wreck
  {
    const s = fresh(), st = SD.stationPos(s), L = Math.hypot(w.x - st.x, w.y - st.y);
    SD.reveal(s, w.x - (w.x - st.x) / L * 200, w.y - (w.y - st.y) / L * 200, 120);
    const page = await open(s);
    await page.click('.mapctl button[data-z="all"]'); await page.waitForTimeout(200);
    if (!(await page.$('g[data-kind="sig"]'))) errors.push('no signature on the map');
    await tapWorld(page, w.x, w.y);
    const pn = await page.textContent('#panel');
    if (!pn.includes('Unknown signature') || !pn.includes('Ask her to probe it') || !/d20 \+ \d+ vs 11/.test(pn)) errors.push('the signature panel: ' + pn.slice(0, 200));
    await page.screenshot({ path: 'shots/p1-signature.png' });
    for (let i = 0; i < 8; i++) {
      await page.locator('#panel button', { hasText: 'Ask her to probe it' }).click();
      await idle(page, 12000);
      const st2 = await saved(page);
      if (st2.pois && st2.pois['0:' + w.id] && st2.pois['0:' + w.id].found != null) break;
      // 0.12.0: the probe is a roll and can fail: try again (the signature stays selected; a second tap would deselect it)
      if (!(await page.textContent('#panel')).includes('Ask her to probe it')) await tapWorld(page, w.x, w.y);
    }
    if (!(await page.$('g[data-kind="poi"]'))) errors.push('the probed wreck is not on the map');
    await page.screenshot({ path: 'shots/p2-wreck-found.png' });
    await page.close();
  }
  // 2. at the wreck: scout, then the cargo hold
  {
    const s = fresh(); s.pois['0:' + w.id] = { found: 0 }; s.loc = { kind: 'poi', id: w.id }; s.pos = { x: w.x, y: w.y };
    const page = await open(s);
    let pn = await page.textContent('#panel');
    for (const x of ['Wreck', w.name, 'Cargo hold', 'Bridge', 'Reactor', 'Send her drones in first', 'Scavengers will be here']) if (!pn.includes(x)) errors.push('wreck card lacks: ' + x);
    await page.locator('#panel button', { hasText: 'Send her drones in first' }).click(); await idle(page);
    pn = await page.textContent('#panel');
    if (!pn.includes('an intact power cell')) errors.push('scouting showed nothing: ' + pn.slice(0, 300));
    const n0 = (await saved(page)).items.length;
    await page.locator('#panel button', { hasText: /^Cargo hold/ }).click(); await idle(page);
    if (!((await saved(page)).items.length > n0)) errors.push('the hold gave nothing');
    if ((await page.textContent('#panel')).match(/Cargo hold\s*done/) === null) errors.push('the hold is not marked done');
    await page.screenshot({ path: 'shots/p3-wreck.png', fullPage: true });
    await page.close();
  }
  // 3. a debris field in the way: through or around
  {
    const s = fresh(); s.pois['0:' + d.id] = { found: 0 }; s.loc = { kind: 'space' }; s.pos = { x: d.x - d.rad - 50, y: d.y }; SD.reveal(s, d.x, d.y, d.rad + 120);
    const page = await open(s);
    await page.click('.mapctl button[data-z="all"]'); await page.waitForTimeout(200);
    await tapWorld(page, d.x + d.rad + 50, d.y);
    const pn = await page.textContent('#panel');
    if (!pn.includes('Fly through the debris') || !pn.includes('Fly around it') || !/hull hit \d+%/.test(pn)) errors.push('no choice through / around: ' + pn.slice(0, 300));
    await page.screenshot({ path: 'shots/p4-debris-choice.png' });
    await page.locator('#panel button', { hasText: 'Fly around it' }).click(); await page.waitForTimeout(200);
    const a = (await saved(page)).act;
    if (!a || !a.path || a.debris) errors.push('around: no detour path');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: 'shots/p5-around.png' });
    await page.close();
  }
  // 4. inside the field: pick through it
  {
    const s = fresh(); s.pois['0:' + d.id] = { found: 0 }; s.loc = { kind: 'space' }; s.pos = { x: d.x, y: d.y }; SD.reveal(s, d.x, d.y, d.rad + 120);
    const page = await open(s);
    const pn = await page.textContent('#panel');
    if (!pn.includes('Inside a debris field') || !pn.includes('Pick through the debris')) errors.push('no debris card: ' + pn.slice(0, 200));
    await page.locator('#panel button', { hasText: 'Pick through the debris' }).click(); await idle(page);
    const it = (await saved(page)).items.filter(x => x.origin === 'found');
    if (!it.length) errors.push('picking found nothing');
    await page.close();
  }
  // 5. Ukrainian
  {
    const s = fresh(); s.pois['0:' + w.id] = { found: 0 }; s.loc = { kind: 'poi', id: w.id }; s.pos = { x: w.x, y: w.y };
    const page = await open(s, 'uk');
    const t = await page.textContent('#panel');
    for (const x of ['Уламки корабля', 'Трюм', 'Місток', 'Реактор', 'Спершу послати її дронів', 'Сміттярі будуть тут', w.name]) if (!t.includes(x)) errors.push('uk lacks: ' + x);
    if (/Send her drones|Scavengers|Reactor|dead in space/.test(t)) errors.push('English left: ' + t.slice(0, 300));
    await page.screenshot({ path: 'shots/p6-wreck-uk.png', fullPage: true });
    await page.close();
  }
  console.log({ seed, errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
