// Browser test of the nebula and the outpost (0.11.6): node tests/ui.nebula.js
// Both on the map; at the outpost: the keeper, fuel at triple price, charts, a rumour, the need given; inside the nebula:
// skim the gas; a flight across it shows her steering odds; Ukrainian.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  fs.mkdirSync(path.join(__dirname, '..', 'shots'), { recursive: true });
  let seed = 0;
  for (let sd = 1; sd < 800 && !seed; sd++) {
    const sec = SD.sectorOf(SD.newGame(sd)), n = sec.pois.find(p => p.kind === 'nebula'), o = sec.pois.find(p => p.kind === 'outpost');
    if (n && o && n.x - n.rad > 80 && n.x + n.rad < SD.CFG.mapW - 80) seed = sd;
  }
  const fresh = () => {
    const s = SD.newGame(seed); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.lastEncounter = 1e9; s.credits = 600;
    for (const p of SD.sectorOf(s).pois) if (p.kind === 'nebula' || p.kind === 'outpost') s.pois[s.sector + ':' + p.id] = { found: 0 };
    return s;
  };
  const sec = SD.sectorOf(fresh()), n = sec.pois.find(p => p.kind === 'nebula'), o = sec.pois.find(p => p.kind === 'outpost');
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
  const idle = (page, ms) => page.waitForFunction(() => !JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).act, null, { timeout: ms || 30000 }).catch(() => errors.push('the action did not finish'));
  const tapWorld = async (page, x, y) => {
    const pt = await page.evaluate(([x, y]) => { const m = document.getElementById('map'), r = m.getBoundingClientRect(), v = m.getAttribute('viewBox').split(' ').map(Number); return { x: r.left + (x - v[0]) / v[2] * r.width, y: r.top + (y - v[1]) / v[3] * r.height }; }, [x, y]);
    await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(250);
  };

  // 1. the map: a nebula cloud and an outpost; fly to the outpost
  {
    const s = fresh();
    const page = await open(s);
    if (!(await page.locator('#map text', { hasText: 'nebula' }).count())) errors.push('no nebula on the map');
    if (!(await page.locator('#map g[data-kind="poi"]', { hasText: o.name }).count())) errors.push('no outpost on the map');
    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '⤢'); if (b) b.click(); });
    await page.waitForTimeout(200);
    await page.screenshot({ path: 'shots/n1-map.png' });
    await page.locator(`#map g[data-kind="poi"][data-id="${o.id}"]`).click(); await page.waitForTimeout(250);
    const pn = await page.textContent('#panel');
    if (!/Outpost/.test(pn) || !pn.includes(o.keeper)) errors.push('the outpost card: ' + pn.slice(0, 200));
    await page.close();
  }
  // 2. docked at the outpost: fuel, charts, a rumour, the need
  {
    const s = fresh(); s.loc = { kind: 'poi', id: o.id }; s.pos = { x: o.x, y: o.y }; s.ship.fuel = 40; s.ship.o2 = 50;
    const nd = SD.outpostNeed(s, o), def = nd.key === 'ice' ? 'ore.ice' : nd.key === 'food' ? 'mat.spices' : 'mat.scrap';
    SD.addItem(s, def, nd.n, { origin: 'found' });
    const page = await open(s);
    const pn = await page.textContent('#panel');
    for (const x of ['Outpost', o.keeper, 'Buy fuel', 'triple price', 'Refill air', 'Buy their charts', 'Ask for rumours', 'Give what they need']) if (!pn.includes(x)) errors.push('the outpost lacks: ' + x);
    await page.screenshot({ path: 'shots/n2-outpost.png' });
    const cr0 = (await saved(page)).credits;
    await page.locator('#panel button', { hasText: 'Buy fuel' }).click(); await page.waitForTimeout(200);
    let st = await saved(page);
    if (st.ship.fuel !== 100 || cr0 - st.credits !== 60 * 3) errors.push(`fuel at triple price: ${st.ship.fuel}, paid ${cr0 - st.credits}`);
    await page.locator('#panel button', { hasText: 'Buy their charts' }).click(); await page.waitForTimeout(200);
    await page.locator('#panel button', { hasText: 'Give what they need' }).click(); await page.waitForTimeout(250);
    st = await saved(page);
    if (!st.pois[st.sector + ':' + o.id].needDone && st.pois[st.sector + ':' + o.id].needDone !== 0) errors.push('the need was not given');
    const log = await page.evaluate(() => [...document.querySelectorAll('#chatlog .sys, #chatlog div')].map(x => x.textContent).join('\n'));
    await page.click('#jbar'); await page.waitForTimeout(200);
    const jl = await page.textContent('#chatlog');
    if (!/Charts bought/.test(jl)) errors.push('no charts line');
    if (!/Brought .*: \+\d+ cr/.test(jl)) errors.push('no need line: ' + jl.slice(-300));
    await page.screenshot({ path: 'shots/n3-journal.png' });
    await page.close();
  }
  // 3. inside the nebula: skim; a flight across it shows her odds
  {
    const s = fresh(); s.loc = { kind: 'space' }; s.pos = { x: n.x, y: n.y };
    const page = await open(s);
    const pn = await page.textContent('#panel');
    if (!/Inside the nebula/.test(pn) || !/Skim the gas/.test(pn)) errors.push('the nebula card: ' + pn.slice(0, 200));
    await page.screenshot({ path: 'shots/n4-inside.png' });
    await page.locator('#panel button', { hasText: 'Skim the gas' }).click();
    await idle(page);
    const st = await saved(page);
    if (st.ship.fuel !== s.ship.fuel - SD.NEB.skim.fuel) errors.push('skimming spent no fuel');
    await page.close();
    const t = fresh(); t.loc = { kind: 'space' }; t.pos = { x: n.x - n.rad - 50, y: n.y };
    SD.reveal(t, n.x + n.rad + 50, n.y, 120);
    const p2 = await open(t);
    await tapWorld(p2, n.x + n.rad + 50, n.y);
    const pt = await p2.textContent('#panel');
    if (!/she steers through a nebula: \d+% clean/.test(pt)) errors.push('no steering odds: ' + pt.slice(0, 300));
    await p2.close();
  }
  // 4. Ukrainian
  {
    const s = fresh(); s.loc = { kind: 'poi', id: o.id }; s.pos = { x: o.x, y: o.y }; s.ship.fuel = 50;
    const page = await open(s, 'uk');
    const pn = await page.textContent('#panel');
    if (!/Аванпост/.test(pn) || !/Купити паливо/.test(pn) || !/потрійна ціна/.test(pn)) errors.push('uk outpost: ' + pn.slice(0, 300));
    const misses = (await page.evaluate(() => [...I18N.misses])).filter(m => !/^(Lyra)$/.test(m));
    if (misses.length) errors.push('still English (uk): ' + misses.join(' | '));
    await page.screenshot({ path: 'shots/n5-outpost-uk.png' });
    await page.close();
    const u = fresh(); u.loc = { kind: 'space' }; u.pos = { x: n.x, y: n.y };
    const p2 = await open(u, 'uk');
    const t2 = await p2.textContent('#panel');
    if (!/У туманності/.test(t2) || !/Прочесати газ/.test(t2)) errors.push('uk nebula: ' + t2.slice(0, 300));
    const m2 = (await p2.evaluate(() => [...I18N.misses])).filter(m => !/^(Lyra)$/.test(m));
    if (m2.length) errors.push('still English (uk nebula): ' + m2.join(' | '));
    await p2.screenshot({ path: 'shots/n6-nebula-uk.png' });
    await p2.close();
  }
  console.log({ seed, errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
