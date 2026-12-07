// Browser test of her avatar window (0.13.0): node tests/ui.avatar.js
// The bubble shows on the map (left edge); a tap opens her full height with what she wears; a drag to the right snaps it to the right
// edge (remembered in localStorage); pushed against the edge it peeks; in the journal the bubble is gone and the header
// portrait grows on a tap; a fight folds an open window back to the bubble.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

function game() {
  const s = SD.newGame(5);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  SD.setStartStage(s, 'friends');
  return s;
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await p.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); }, SD.serialize(game()));
  await p.goto(url); await p.waitForTimeout(600);
  const box = () => p.locator('#avatar').boundingBox();
  const tap = async () => { const b = await box(); await p.mouse.move(b.x + 29, b.y + 29); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(250); };
  if (!(await p.locator('#avatar').isVisible())) errors.push('no bubble on the map');
  let b = await box();
  if (!(b.x < 20)) errors.push('bubble should start on the left: ' + b.x);
  // 0.18.0: left alone she waits behind the edge; a tap on the handle shows her, the next tap opens the window
  if (!(await p.evaluate(() => document.getElementById('avatar').classList.contains('peek')))) errors.push('she should start behind the edge');
  { const hb = await p.locator('#avatar .avb').boundingBox(); await p.mouse.move(hb.x + hb.width - 6, hb.y + 29); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(250); }
  if (await p.evaluate(() => document.getElementById('avatar').classList.contains('peek'))) errors.push('a tap on the handle did not show her');
  if (await p.locator('#avatarx').isVisible()) errors.push('the handle tap should not open the window yet');
  await p.waitForTimeout(8600);
  if (!(await p.evaluate(() => document.getElementById('avatar').classList.contains('peek')))) errors.push('left alone, she did not slip back behind the edge');
  { const hb = await p.locator('#avatar .avb').boundingBox(); await p.mouse.move(hb.x + hb.width - 6, hb.y + 29); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(250); }
  await tap();
  if (!(await p.locator('#avatarx').isVisible())) errors.push('tap did not open her full height');
  else if (!/Everyday clothes/.test(await p.locator('#avatarx').innerText())) errors.push('open window does not say what she wears');
  await p.click('#avatarx button[data-av="fold"]'); await p.waitForTimeout(200);
  if (await p.locator('#avatarx').isVisible()) errors.push('fold did not close the window');
  // drag to the right half: snaps to the right edge, saved
  b = await box();
  await p.mouse.move(b.x + 29, b.y + 29); await p.mouse.down(); await p.mouse.move(240, 420, { steps: 6 }); await p.mouse.move(300, 450, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(250);
  b = await box();
  if (!(b.x > 300)) errors.push('drag did not snap to the right: ' + b.x);
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('spacedream.avatar') || '{}'));
  if (saved.side !== 'right') errors.push('side not remembered: ' + JSON.stringify(saved));
  if (await p.locator('#avatarx').isVisible()) errors.push('a drag should not open the window');
  // pushed against the edge: peeks; a tap brings it back without opening
  await p.mouse.move(b.x + 29, b.y + 29); await p.mouse.down(); await p.mouse.move(386, 500, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(400);
  if (!(await p.evaluate(() => document.getElementById('avatar').classList.contains('peek')))) errors.push('no peek at the edge');
  const pb = await p.locator('#avatar .avb').boundingBox();
  await p.mouse.move(pb.x + 8, pb.y + 29); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(300);
  if (await p.evaluate(() => document.getElementById('avatar').classList.contains('peek'))) errors.push('tap did not bring it out of the peek');
  // the journal: no bubble, the header portrait grows on a tap
  await tap();
  await p.click('#jbar'); await p.waitForTimeout(250);
  if (await p.locator('#avatar').isVisible() || await p.locator('#avatarx').isVisible()) errors.push('the avatar floats over the journal');
  const a0 = await p.locator('#ava').boundingBox();
  await p.click('#ava'); await p.waitForTimeout(350);
  const a1 = await p.locator('#ava').boundingBox();
  if (!(a1.width > a0.width * 2)) errors.push('header portrait did not grow');
  if (Math.abs(a1.width - a1.height) > 2) errors.push('header portrait is not square');
  if (!/Wearing: Everyday clothes/.test(await p.locator('#jwear').innerText())) errors.push('journal does not say what she wears');
  await p.click('#jclose'); await p.waitForTimeout(250);
  if (!(await p.locator('#avatarx').isVisible())) errors.push('the open window did not come back after the journal');
  await p.close();
  // a full-screen mode folds it: an open window, then a fight
  let f;
  for (let seed = 1; seed < 3000; seed++) {
    f = SD.newGame(seed); f.sector = 2; f.stats.trips = 5;
    f.companion.character = C.defaultCharacter(); f.companion.memory = C.newMemory();
    SD.startTravel(f, { kind: 'asteroid', id: SD.sectorOf(f).asteroids[0].id });
    let hit = null; for (let k = 0; k < 4000 && !hit; k++) hit = SD.tick(f, 0.1).find(x => x.type === 'encounter');
    if (hit && hit.kind === 'pirates') break;
  }
  const q = await browser.newPage({ viewport: { width: 390, height: 844 } });
  q.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await q.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); localStorage.setItem('spacedream.avatar', JSON.stringify({ side: 'right', y: 0.6, open: true })); }, SD.serialize(f));
  await q.goto(url); await q.waitForTimeout(500);
  if (!(await q.locator('#avatarx').isVisible())) errors.push('the remembered open window did not open');
  await q.locator('.card.enc button', { hasText: /^Fight/ }).click(); await q.waitForTimeout(300);
  if (await q.locator('#avatarx').isVisible()) errors.push('the fight did not fold the window');
  if (!(await q.evaluate(() => document.getElementById('avatar').classList.contains('peek')))) errors.push('the bubble is not half behind the edge in the fight');
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
