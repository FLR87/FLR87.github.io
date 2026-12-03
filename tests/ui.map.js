// Browser test of the open sector (0.11.0): node tests/ui.map.js
// The camera over the map: pinch with two fingers, drag with one, the buttons, a double tap; a tap on empty space
// plans a flight there; the zoom survives a reload; an older save gets the notice and waits at the new station.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  fs.mkdirSync(path.join(__dirname, '..', 'shots'), { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  const PAGE = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const s = SD.newGame(41); s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  const open = async (save, lang) => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await page.addInitScript(([v, l]) => { if (v) localStorage.setItem('spacedream.save', v); if (l) localStorage.setItem('spacedream.uilang', l); }, [save, lang]);
    await page.goto(PAGE);
    await page.waitForTimeout(400);
    return page;
  };
  const vb = page => page.evaluate(() => document.getElementById('map').getAttribute('viewBox').split(' ').map(Number));
  const ptr = (page, type, id, x, y) => page.dispatchEvent('#map', type, { pointerId: id, clientX: x, clientY: y, isPrimary: id === 1 });

  const page = await open(SD.serialize(s));
  const box = await page.locator('#map').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  if (box.height < 844 * 0.25) errors.push('the map is too small: ' + box.height);
  const v0 = await vb(page);

  // pinch out: two fingers apart -> closer (a narrower view)
  await ptr(page, 'pointerdown', 1, cx - 30, cy); await ptr(page, 'pointerdown', 2, cx + 30, cy);
  for (let i = 1; i <= 5; i++) { await ptr(page, 'pointermove', 1, cx - 30 - i * 12, cy); await ptr(page, 'pointermove', 2, cx + 30 + i * 12, cy); }
  await ptr(page, 'pointerup', 2, cx + 90, cy); await ptr(page, 'pointerup', 1, cx - 90, cy);
  const v1 = await vb(page);
  if (!(v1[2] < v0[2] * 0.7)) errors.push(`pinch out did not zoom in: ${v0[2]} -> ${v1[2]}`);
  if (Math.abs((v1[0] + v1[2] / 2) - (v0[0] + v0[2] / 2)) > 5) errors.push('pinch did not keep the point between the fingers');
  // pinch in: closer together -> farther
  await ptr(page, 'pointerdown', 1, cx - 90, cy); await ptr(page, 'pointerdown', 2, cx + 90, cy);
  for (let i = 1; i <= 5; i++) { await ptr(page, 'pointermove', 1, cx - 90 + i * 14, cy); await ptr(page, 'pointermove', 2, cx + 90 - i * 14, cy); }
  await ptr(page, 'pointerup', 1, cx - 20, cy); await ptr(page, 'pointerup', 2, cx + 20, cy);
  const v2 = await vb(page);
  if (!(v2[2] > v1[2] * 1.5)) errors.push(`pinch in did not zoom out: ${v1[2]} -> ${v2[2]}`);
  // drag with one finger: the view moves, nothing gets selected
  await page.click('.mapctl button[data-z="in"]');
  const v3 = await vb(page);
  await ptr(page, 'pointerdown', 1, cx, cy); for (let i = 1; i <= 4; i++) await ptr(page, 'pointermove', 1, cx + i * 20, cy + i * 10); await ptr(page, 'pointerup', 1, cx + 80, cy + 40);
  const v4 = await vb(page);
  if (!(v4[0] < v3[0] - 20)) errors.push(`drag did not pan: ${v3[0]} -> ${v4[0]}`);
  if ((await page.textContent('#panel')).includes('Open space')) errors.push('a drag selected a point');
  // the whole sector, then the ship
  await page.click('.mapctl button[data-z="all"]');
  if (!/whole sector/.test(await page.textContent('#zoomlbl'))) errors.push('no "whole sector" label');
  const va = await vb(page);
  if (!(va[2] >= SD.CFG.mapW * 0.99 && va[3] >= SD.CFG.mapH * 0.99)) errors.push('the whole sector is not in view: ' + va);
  await page.screenshot({ path: 'shots/m1-whole.png' });
  // a tap on empty, uncharted space: Open space, Fly here
  await page.mouse.click(box.x + box.width * 0.85, box.y + box.height * 0.08);
  await page.waitForTimeout(350);
  const pt = await page.textContent('#panel');
  if (!pt.includes('Open space') || !pt.includes('Fly here')) errors.push('a tap on empty space did not plan a flight: ' + pt.slice(0, 200));
  await page.screenshot({ path: 'shots/m2-point.png' });
  await page.click('#panel button:has-text("Fly here")');
  await page.waitForTimeout(300);
  if ((await page.evaluate(() => (JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).act || {}).type)) !== 'travel') errors.push('no flight into open space');
  // double tap zooms in
  await page.click('.mapctl button[data-z="all"]');
  const vd = await vb(page);
  await page.mouse.click(cx, cy); await page.waitForTimeout(80); await page.mouse.click(cx, cy);
  await page.waitForTimeout(200);
  const ve = await vb(page);
  if (!(ve[2] < vd[2] * 0.7)) errors.push(`double tap did not zoom in: ${vd[2]} -> ${ve[2]}`);
  const cam = await page.evaluate(() => localStorage.getItem('spacedream.cam'));
  await page.close();
  // the zoom is kept for the next visit
  {
    const p2 = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await p2.addInitScript(([v, c]) => { localStorage.setItem('spacedream.save', v); localStorage.setItem('spacedream.cam', c); }, [SD.serialize(s), cam]);
    await p2.goto(PAGE); await p2.waitForTimeout(400);
    const z = JSON.parse(cam).z, w = (await vb(p2))[2], bw = (await p2.locator('#map').boundingBox()).width;
    if (Math.abs(bw / w - z) > 0.05 * z) errors.push(`zoom not kept: ${z} vs ${bw / w}`);
    await p2.close();
  }
  // an older save: the notice, the ship at the new station
  {
    const o = SD.newGame(41); o.companion.character = C.defaultCharacter(); o.companion.memory = C.newMemory();
    delete o.map; delete o.fog; o.mined = { '0:2': 4 }; o.loc = { kind: 'asteroid', id: 2 }; o.pos = { x: 120, y: 60 };
    const p3 = await open(SD.serialize(o));
    const jr = await p3.evaluate(() => JSON.parse(localStorage.getItem('spacedream.journal') || '{}').list || []);
    if (!jr.some(x => /charted anew/.test(x.text))) errors.push('no notice for an older save');
    const st = await p3.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));
    if (st.loc.kind !== 'station' || st.map !== 2) errors.push('older save not moved to the station');
    await p3.close();
  }
  // Ukrainian
  {
    const u = await open(SD.serialize(s), 'uk');
    await u.click('.mapctl button[data-z="all"]');
    const b = await u.locator('#map').boundingBox();
    await u.mouse.click(b.x + b.width * 0.85, b.y + b.height * 0.08); await u.waitForTimeout(350);
    const t = await u.textContent('#panel') + await u.textContent('#zoomlbl') + await u.textContent('#legend');
    for (const w of ['Відкритий космос', 'увесь сектор', 'не розвідано']) if (!t.includes(w)) errors.push('uk lacks: ' + w);
    if (/Open space|whole sector|uncharted/.test(t)) errors.push('English left on the uk map');
    await u.screenshot({ path: 'shots/m3-uk.png' });
    await u.close();
  }
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
