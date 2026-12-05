// Browser test of the wardrobe (0.8.0): node tests/ui.wardrobe.js
// Ship tab → Wardrobe: the captain wears a crafted top, takes it off, gives another one to her; her decision shows;
// asking her to wear it rolls dice (a 🎲 line); her card in Comms says what she wears; the screen in Ukrainian.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  const s = SD.newGame(41); s.time = 5000;
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  SD.setStartStage(s, 'friends');
  const top = (name, looks) => SD.addItem(s, 'craft.top', 1, { unique: true, origin: 'crafted', owner: 'captain', q: 2, cond: 100, rarity: 1, value: 30,
    name, looks, tags: ['clothing', 'handmade'], named: true });
  top('Grey work shirt', 'a plain grey shirt'); top('Blue sweater', 'a soft blue sweater with a crooked collar');
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.addInitScript(v => { if (!localStorage.getItem('test-seeded')) { localStorage.setItem('spacedream.save', v); localStorage.setItem('test-seeded', '1'); } }, SD.serialize(s));
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  await page.goto(url); await page.waitForTimeout(300);
  const saved = () => page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));
  await page.click('nav button[data-view="ship"]'); await page.waitForTimeout(150);
  const card = () => page.locator('#view-ship .card', { hasText: 'Wardrobe' });

  // the captain dresses
  await card().locator('.item.inv', { hasText: 'Grey work shirt' }).locator('button', { hasText: /^Wear/ }).click(); await page.waitForTimeout(150);
  if ((await saved()).wardrobe.captain.top == null) errors.push('the captain did not put it on');
  if (!(await card().locator('.zh[data-zone="body"]').count())) errors.push('no Body zone');   // 0.14.3: grouped by zone
  await card().locator('.item.inv', { hasText: 'Grey work shirt' }).locator('button', { hasText: /^Take off/ }).click(); await page.waitForTimeout(150);
  if ((await saved()).wardrobe.captain.top != null) errors.push('take off did not work');

  // give the sweater to her (inventory → Mine → Give); her decision shows in the wardrobe
  await page.locator('#view-ship button', { hasText: /^Mine/ }).click(); await page.waitForTimeout(150);
  await page.locator('#view-ship .item.inv', { hasText: 'Blue sweater' }).locator('button', { hasText: /^Give/ }).click(); await page.waitForTimeout(300);
  const g = await saved(), sw = g.items.find(x => x.name === 'Blue sweater');
  if (!sw || sw.owner !== 'her' || !['worn', 'later', 'kept'].includes(sw.wear)) errors.push('no decision about the sweater: ' + JSON.stringify(sw));
  await card().locator('.btns button').nth(1).click(); await page.waitForTimeout(150);   // 0.14.3: her side
  const hersText = await card().textContent();
  if (!/wearing it|for later|not her style/.test(hersText)) errors.push('her decision is not shown');
  if (sw && sw.wear !== 'worn') {
    await card().locator('.item.inv', { hasText: 'Blue sweater' }).locator('button', { hasText: /^Ask her to wear it/ }).click(); await page.waitForTimeout(300);
    const a = await saved();
    if (!a.companion.events.some(e => e.type === 'askWear' && /🎲 Request \(wear top\)/.test(e.note || ''))) errors.push('no roll line for the ask');
  }
  await page.screenshot({ path: 'shots/wardrobe.png', fullPage: true });
  // her card says what she wears (when she wears it)
  const w = await saved();
  await page.click('nav button[data-view="comms"]'); await page.waitForTimeout(200);
  const comms = await page.textContent('#view-comms');
  if (w.wardrobe.her.top != null && !comms.includes('Wearing: Blue sweater')) errors.push('her card does not say what she wears');

  // 0.8.1: her adult side in the editor (with 18+ on): mark a limit and a like, save, the game keeps them
  const ad = await saved(); ad.companion.settings.adult = true;
  const pageA = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  pageA.on('pageerror', e => errors.push('pageerror (adult): ' + e.message));
  await pageA.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); }, SD.serialize(Object.assign(SD.newGame(1), ad)));
  await pageA.goto(url); await pageA.waitForTimeout(400);
  await pageA.click('nav button[data-view="comms"]'); await pageA.waitForTimeout(150);
  await pageA.locator('#view-comms button', { hasText: /^Character/ }).click(); await pageA.waitForTimeout(150);
  if (!(await pageA.textContent('#view-comms')).includes('Her adult side (18+)')) errors.push('no adult side in the editor');
  await pageA.check('[data-limit="toy"]'); await pageA.check('[data-like="silk"]');
  await pageA.locator('#view-comms button', { hasText: /^Save character/ }).click(); await pageA.waitForTimeout(200);
  const ch = await pageA.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).companion.character);
  if (!(ch.limits || []).includes('toy') || !(ch.likes || []).includes('silk')) errors.push('likes / limits not saved: ' + JSON.stringify([ch.likes, ch.limits]));

  // Ukrainian
  const saveNow = await page.evaluate(() => localStorage.getItem('spacedream.save'));
  const pageUk = await browser.newPage({ viewport: { width: 390, height: 844 } });
  pageUk.on('pageerror', e => errors.push('pageerror (uk): ' + e.message));
  await pageUk.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'uk'); localStorage.setItem('spacedream.save', v); }, saveNow);
  await pageUk.goto(url); await pageUk.waitForTimeout(400);
  await pageUk.click('nav button[data-view="ship"]'); await pageUk.waitForTimeout(150);
  const uk = await pageUk.textContent('#view-ship');
  for (const x of ['Гардероб', 'Ти']) if (!uk.includes(x)) errors.push('Ukrainian wardrobe lacks: ' + x);
  const misses = (await pageUk.evaluate(() => [...I18N.misses])).filter(m => m !== 'Lyra');
  if (misses.length) errors.push('still English: ' + misses.join(' | '));

  console.log({ decision: sw && sw.wear, errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
