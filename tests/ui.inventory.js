// Browser test of the inventory (0.6.0): node tests/ui.inventory.js
// Ship tab → Inventory: Hold / Mine / Hers tabs, stacks, the kind filter, selling one ore, giving a gift; then the same
// screen in Ukrainian. Also opens a 0.5-format save (cargo / locker / owned) and checks nothing is lost.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  const s = SD.newGame(21); s.credits = 600;
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  SD.addItem(s, 'ore.crystal', 3, { origin: 'mined', owner: 'ship' }); SD.addItem(s, 'ore.ice', 6, { origin: 'mined', owner: 'ship' });
  SD.buyItem(s, 'coffee'); SD.buyItem(s, 'scifi'); SD.addItem(s, 'gift.vinyl', 1, { origin: 'bought', owner: 'captain' }); SD.giveItem(s, 'vinyl');
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.addInitScript(v => { if (!localStorage.getItem('test-seeded')) { localStorage.setItem('spacedream.save', v); localStorage.setItem('test-seeded', '1'); } }, SD.serialize(s));
  await page.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html')));
  await page.waitForTimeout(300);
  const saved = () => page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));
  await page.click('nav button[data-view="ship"]'); await page.waitForTimeout(150);
  const inv = () => page.textContent('#view-ship .card');

  // Hold: two ore stacks, sell one kind
  let t = await inv();
  for (const x of ['Inventory', 'Hold', '9/30', 'Crystal', '×3', 'rare', 'Ice', '×6', 'Sell all ore']) if (!t.includes(x)) errors.push('hold lacks: ' + x);
  const cr = (await saved()).credits;
  await page.locator('#view-ship .item.inv', { hasText: 'Crystal' }).locator('button', { hasText: /^Sell/ }).click(); await page.waitForTimeout(200);
  const after = await saved();
  if (!(after.credits > cr)) errors.push('selling crystal earned nothing');
  if (after.items.some(x => x.def === 'ore.crystal')) errors.push('crystal still in the hold');
  if (!after.items.some(x => x.def === 'ore.ice' && x.qty === 6)) errors.push('ice was touched');
  if ((await inv()).includes('Crystal')) errors.push('crystal still listed');
  // 0.11.1: sell part of a stack (half of 6 ice), then keep 2 for the workbench and "sell all ore" leaves them
  {
    const ice = () => page.locator('#view-ship .item.inv', { hasText: 'Ice' });
    await ice().locator('button.chip', { hasText: /^half$/ }).click(); await page.waitForTimeout(150);
    if (!(await ice().textContent()).includes('Sell 3')) errors.push('half did not set 3');
    await page.screenshot({ path: 'shots/inv-sell-part.png', fullPage: true });
    await ice().locator('button', { hasText: /^Sell 3/ }).click(); await page.waitForTimeout(200);
    if ((await saved()).items.find(x => x.def === 'ore.ice').qty !== 3) errors.push('not 3 ice left');
    const keepPlus = () => ice().locator('.qtyrow.keep button.chip', { hasText: '+' });
    await keepPlus().click(); await page.waitForTimeout(100); await keepPlus().click(); await page.waitForTimeout(150);
    if ((await saved()).keep.ice !== 2) errors.push('keep not saved: ' + JSON.stringify((await saved()).keep));
    if (!(await inv()).includes('keeping Ice ×2')) errors.push('"sell all ore" does not say what it keeps');
    await page.locator('#view-ship button', { hasText: /^Sell all ore/ }).click(); await page.waitForTimeout(200);
    const k = await saved();
    if ((k.items.find(x => x.def === 'ore.ice') || {}).qty !== 2) errors.push('the reserve was sold');
    await page.screenshot({ path: 'shots/inv-keep.png', fullPage: true });
  }

  // Mine: a gift and a food item → the kind filter shows up; give the book
  await page.locator('#view-ship button', { hasText: /^Mine/ }).click(); await page.waitForTimeout(150);
  t = await inv();
  for (const x of ['Sci-fi novel datachip', 'Real coffee beans', '2/20', 'All', 'Gifts', 'Food & drink']) if (!t.includes(x)) errors.push('mine lacks: ' + x);
  await page.locator('#view-ship button.chip', { hasText: 'Gifts' }).click(); await page.waitForTimeout(150);
  if ((await inv()).includes('Real coffee beans')) errors.push('the filter did not hide food');
  await page.locator('#view-ship .item.inv', { hasText: 'Sci-fi' }).locator('button', { hasText: /^Give/ }).click(); await page.waitForTimeout(300);
  const g = await saved();
  if (g.items.some(x => x.def === 'gift.scifi' && x.owner === 'captain')) errors.push('the book is still in the locker');
  if (!g.items.some(x => x.def === 'gift.scifi' && x.owner === 'her' && x.keepsake)) errors.push('the book is not hers');

  // Hers: both keepsakes
  await page.locator('#view-ship button', { hasText: /^Hers/ }).click(); await page.waitForTimeout(150);
  t = await inv();
  for (const x of ['Vintage vinyl record', 'Sci-fi novel datachip', 'keepsake', 'cannot be sold']) if (!t.includes(x)) errors.push('hers lacks: ' + x);
  if (await page.locator('#view-ship .item.inv button').count()) errors.push('her things have buttons');
  await page.screenshot({ path: 'shots/inv-hers.png', fullPage: true });

  // 0.6.1: the station shop sells its trade goods (home = a mining station: scrap metal, polymer); they go to the hold
  await page.click('nav button[data-view="map"]'); await page.waitForTimeout(150);
  if (!(await page.textContent('#panel')).includes('Mining station')) errors.push('the station type is not shown');
  await page.locator('#panel button', { hasText: /^Shop/ }).click(); await page.waitForTimeout(150);
  const shop = await page.textContent('#panel');
  for (const x of ['Scrap metal', 'Polymer sheets', 'left', 'Next delivery']) if (!shop.includes(x)) errors.push('shop lacks: ' + x);
  await page.locator('#panel button', { hasText: /^Scrap metal/ }).click(); await page.waitForTimeout(200);
  if (!(await saved()).items.some(x => x.def === 'mat.scrap' && x.owner === 'ship')) errors.push('bought scrap is not in the hold');
  await page.click('nav button[data-view="ship"]'); await page.waitForTimeout(150);
  await page.locator('#view-ship button', { hasText: /^Hold/ }).click(); await page.waitForTimeout(150);
  if (!(await inv()).includes('Scrap metal')) errors.push('scrap not listed in the hold');
  await page.locator('#view-ship .item.inv', { hasText: 'Scrap metal' }).locator('button', { hasText: /^Sell/ }).click(); await page.waitForTimeout(200);
  if ((await saved()).items.some(x => x.def === 'mat.scrap')) errors.push('scrap was not sold');

  // the same screen in Ukrainian
  // (a fresh page, not reload(): on file:// pages Chromium sometimes reloads with the localStorage of the first load)
  const saveNow = await page.evaluate(() => localStorage.getItem('spacedream.save'));
  const pageUk = await browser.newPage({ viewport: { width: 390, height: 844 } });
  pageUk.on('pageerror', e => errors.push('pageerror (uk): ' + e.message));
  await pageUk.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'uk'); localStorage.setItem('spacedream.save', v); }, saveNow);
  await pageUk.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html')));
  await pageUk.waitForTimeout(400);
  await pageUk.click('nav button[data-view="ship"]'); await pageUk.waitForTimeout(150);
  t = await pageUk.textContent('#view-ship .card');
  for (const x of ['Інвентар', 'Трюм', 'Моє', 'Її', 'Лід', 'звичайна', 'Продати всю руду']) if (!t.includes(x)) errors.push('Ukrainian inventory lacks: ' + x);
  await pageUk.screenshot({ path: 'shots/inv-uk.png', fullPage: true });

  // a 0.5-format save opens with everything in place
  const old = SD.newGame(9); old.companion.character = C.defaultCharacter(); old.companion.memory = C.newMemory();
  delete old.items; delete old.itemSeq; old.v = 2; old.cargo = { ferrite: 12 }; old.locker = { snacks: 3 }; old.companion.owned = [{ item: 'modkit', t: 50 }];
  const page2 = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  page2.on('pageerror', e => errors.push('pageerror (old save): ' + e.message));
  await page2.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); }, SD.serialize(old));
  await page2.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html')));
  await page2.waitForTimeout(300);
  await page2.click('nav button[data-view="ship"]'); await page2.waitForTimeout(150);
  const t2 = await page2.textContent('#view-ship .card');
  if (!t2.includes('Ferrite') || !t2.includes('×12') || !t2.includes('12/30')) errors.push('old save: hold wrong: ' + t2.slice(0, 120));
  await page2.locator('#view-ship button', { hasText: /^Hers/ }).click(); await page2.waitForTimeout(150);
  if (!(await page2.textContent('#view-ship .card')).includes('Drone mod kit')) errors.push('old save: her keepsake lost');

  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
