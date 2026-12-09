// Browser test of what waits on the spot (0.19.4): node tests/ui.pile.js
// A full hold and two finds waiting: the map panel shows them; «Make room» lists what the captain carries; leaving ore
// makes room, the find is taken aboard; the left ore now waits on the pile.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');
function game() {
  const s = SD.newGame(9);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  Object.assign(s.companion.settings, { provider: 'stub', dailyLimit: 0 });
  SD.addItem(s, 'ore.ferrite', s.ship.cargoMax, { origin: 'mined', owner: 'ship' });
  s.pile = [{ def: 'mat.electronics', qty: 1, x: { origin: 'found', q: 2 } }, { def: 'mat.servo', qty: 1, x: { origin: 'found', q: 3 } }];
  return s;
}
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.addInitScript(v => { if (!localStorage.getItem('test-seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); localStorage.setItem('test-seeded', '1'); } }, SD.serialize(game()));
  await page.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'))); await page.waitForTimeout(500);
  const saved = () => page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));
  const card = page.locator('.card.pile');
  if (!(await card.count())) errors.push('no pile card');
  else {
    const t = await card.innerText();
    for (const x of ['Waiting here', 'Electronics', 'Servo motors', 'Flying on leaves the rest behind']) if (!t.includes(x)) errors.push('card lacks ' + x);
    await card.locator('button', { hasText: /^Make room/ }).click(); await page.waitForTimeout(150);
    await page.screenshot({ path: 'shots/ui-pile.png', fullPage: true });
    await card.locator('.row', { hasText: 'Ferrite' }).locator('button', { hasText: /^Leave 2/ }).click(); await page.waitForTimeout(150);
    await card.locator('.row', { hasText: 'Electronics' }).locator('button', { hasText: /^Take/ }).click(); await page.waitForTimeout(150);
    const s = await saved();
    if (!s.items.some(x => x.def === 'mat.electronics')) errors.push('electronics not taken');
    if (!s.pile.some(x => x.def === 'ore.ferrite')) errors.push('the left ore is not on the pile');
    if (s.pile.some(x => x.def === 'mat.electronics')) errors.push('electronics still on the pile');
  }
  await browser.close();
  console.log(errors.length ? 'FAIL\n  ' + errors.join('\n  ') : 'ui.pile: ok');
  if (errors.length) process.exitCode = 1;
})();
