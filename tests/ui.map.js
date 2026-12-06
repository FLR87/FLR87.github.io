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
  const zk = box.width / va[2], atW = (wx, wy) => [box.x + (wx - va[0]) * zk, box.y + (wy - va[1]) * zk];   // 0.16.2: a world point on screen
  if (va[0] < -5) {   // a wide map: bands beside the sector; a tap there does nothing (0.16.2)
    await page.mouse.click(box.x + 3, box.y + box.height / 2); await page.waitForTimeout(350);
    if ((await page.textContent('#panel')).includes('Open space')) errors.push('a tap outside the sector planned a flight');
  }
  await page.mouse.click(...atW(SD.CFG.mapW * 0.85, SD.CFG.mapH * 0.08));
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
  // 0.11.2: the route of a contract — the gold marker, the arrow at the edge, the jump menu points the way, Track
  {
    const r = SD.newGame(41); r.companion.character = C.defaultCharacter(); r.companion.memory = C.newMemory(); r.items = [];
    let k1 = null, k0 = null;
    for (let e = 0; e < 80 && !(k1 && k0); e++) { r.time = e * SD.CONTRACT.refresh; for (const o of SD.board(r).offers) { if (!k1 && o.dest === 1 && o.type !== 'cargo') { SD.takeContract(r, o.id); k1 = o; } else if (!k0 && o.dest === 0 && o.type === 'delivery') { SD.takeContract(r, o.id); k0 = o; } } }
    SD.setTrack(r, k1.id);
    const st = SD.stationPos(r); r.loc = { kind: 'space' }; r.pos = { x: st.x + (st.x < 500 ? 260 : -260), y: st.y + (st.y < 600 ? 200 : -200) };
    const rp = await open(SD.serialize(r));
    if (!(await rp.$('#navline'))) errors.push('no route line to the tracked contract');
    const lbl = await rp.evaluate(() => [...document.querySelectorAll('#map text')].map(t => t.textContent).join(' | '));
    if (!/📍 FTL outward → /.test(lbl)) errors.push('no marker label: ' + lbl.slice(0, 200));
    const strip = await rp.textContent('#panel');
    if (!/depth 1/.test(strip) || !/1 jump outward/.test(strip)) errors.push('the strip does not say where: ' + strip.slice(0, 300));
    await rp.screenshot({ path: 'shots/m4-route.png' });
    // zoom in on the ship: the station is off screen, the arrow at the edge points to it
    await rp.click('.mapctl button[data-z="ship"]'); for (let i = 0; i < 4; i++) await rp.click('.mapctl button[data-z="in"]');
    await rp.waitForTimeout(150);
    if (await rp.evaluate(() => document.getElementById('navarrow').hidden)) errors.push('no edge arrow when the target is off screen');
    await rp.screenshot({ path: 'shots/m5-arrow.png' });
    await rp.close();
    // docked: the contracts list says where and lets you track; the jump menu marks the way
    r.loc = { kind: 'station' }; r.pos = { x: st.x, y: st.y };
    const dp = await open(SD.serialize(r));
    await dp.click('#panel button:has-text("Contracts")'); await dp.waitForTimeout(150);
    const cl = await dp.textContent('#panel');
    if (!cl.includes('in this sector') || !cl.includes('depth 1')) errors.push('the contracts list lacks the route');
    const tb = dp.locator('#panel button', { hasText: /^Track/ });
    if ((await tb.count()) !== 1) errors.push('expected one Track button (for the untracked one): ' + await tb.count());
    else { await tb.click(); await dp.waitForTimeout(200);
      const tr = await dp.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).contracts.track);
      if (tr !== k0.id) errors.push('Track did not switch: ' + tr); }
    await dp.screenshot({ path: 'shots/m6-track.png', fullPage: true });
    await dp.click('#panel button:has-text("Contracts")');
    const jb = dp.locator('#panel button', { hasText: /^FTL jump|Jump/ }).first();
    if (await jb.count()) { await jb.click(); await dp.waitForTimeout(150);
      if (!/📋 1 contract that way/.test(await dp.textContent('#panel'))) errors.push('the jump menu does not mark the way'); }
    else errors.push('no jump button');
    await dp.screenshot({ path: 'shots/m7-jump.png', fullPage: true });
    await dp.close();
    // the same in Ukrainian
    r.loc = { kind: 'space' }; r.pos = { x: st.x + (st.x < 500 ? 260 : -260), y: st.y + (st.y < 600 ? 200 : -200) }; SD.setTrack(r, k1.id);
    const up = await open(SD.serialize(r), 'uk');
    const ut = await up.textContent('#panel') + await up.evaluate(() => [...document.querySelectorAll('#map text')].map(t => t.textContent).join(' '));
    if (!/глибина 1/.test(ut) || !/стрибок назовні/.test(ut) || !/FTL назовні/.test(ut)) errors.push('uk route lacks words: ' + ut.slice(0, 300));
    if (/jump outward|depth 1|this station|Scan \d|rocks in sector/.test(ut)) errors.push('English left in the uk route: ' + ut.slice(0, 400));
    await up.screenshot({ path: 'shots/m8-route-uk.png' });
    await up.close();
  }
  // 0.11.3: a course order in the chat (no AI: the test stub hears the keywords) — the autopilot flies, the panel shows it, it can be turned off
  {
    const r = SD.newGame(41); r.companion.character = C.defaultCharacter(); r.companion.memory = C.newMemory(); r.items = []; r.lastEncounter = 1e9;
    let k1 = null; for (let e = 0; e < 80 && !k1; e++) { r.time = e * SD.CONTRACT.refresh; k1 = SD.board(r).offers.find(o => o.dest === 1 && o.type !== 'cargo'); }
    SD.takeContract(r, k1.id);
    const rock = SD.sectorOf(r).asteroids.filter(a => SD.rockSeen(r, a)).sort((a, b) => Math.hypot(b.x - SD.stationPos(r).x, b.y - SD.stationPos(r).y) - Math.hypot(a.x - SD.stationPos(r).x, a.y - SD.stationPos(r).y))[0];
    r.loc = { kind: 'asteroid', id: rock.id }; r.pos = { x: rock.x, y: rock.y };
    const cp = await open(SD.serialize(r), 'uk');
    await cp.click('#jbar'); await cp.fill('#chatin', 'Ліро, вези нас до активного квесту'); await cp.click('#chatsend');
    await cp.waitForFunction(() => { const s = JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data); return !!s.course; }, null, { timeout: 5000 }).catch(() => errors.push('the chat order set no course'));
    const log = await cp.textContent('#chatlog');
    if (!/Автопілот: до контракту/.test(log)) errors.push('no autopilot line in the journal: ' + log.slice(-300));
    await cp.screenshot({ path: 'shots/m9-course-chat.png' });
    await cp.click('#jclose'); await cp.waitForTimeout(300);
    const pn = await cp.textContent('#panel');
    if (!/Автопілот/.test(pn) || !/етап 1 з \d/.test(pn)) errors.push('the panel does not show the autopilot: ' + pn.slice(0, 300));
    await cp.screenshot({ path: 'shots/m10-autopilot.png' });
    await cp.locator('#panel button', { hasText: 'Вимкнути автопілот' }).click(); await cp.waitForTimeout(200);
    const st = await cp.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));
    if (st.course) errors.push('the autopilot did not turn off');
    if (!st.act || st.act.type !== 'travel') errors.push('turning the autopilot off should leave this leg flying');
    await cp.close();
  }
  // Ukrainian
  {
    const u = await open(SD.serialize(s), 'uk');
    await u.click('.mapctl button[data-z="all"]');
    const b = await u.locator('#map').boundingBox(), uv = (await u.getAttribute('#map', 'viewBox')).split(' ').map(Number), uz = b.width / uv[2];
    await u.mouse.click(b.x + (SD.CFG.mapW * 0.85 - uv[0]) * uz, b.y + (SD.CFG.mapH * 0.08 - uv[1]) * uz); await u.waitForTimeout(350);   // inside the sector (0.16.2)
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
