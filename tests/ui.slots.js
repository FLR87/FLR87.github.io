// Browser test: node tests/ui.slots.js — 0.18.2 save slots: a new game keeps the old one in the list, Load switches back
// (save + journal), Delete asks twice and keeps the photos; an imported save of another game goes beside this one.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const errors = [], url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const s = SD.newGame(11); s.credits = 777;
  Object.assign(s.companion.settings, { provider: 'kobold', model: 'test/model', adult: true });   // the player's AI setup follows every game
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.addInitScript(v => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v);
    localStorage.setItem('spacedream.journal', JSON.stringify({ list: [{ k: 'sys', text: 'OLD GAME LINE' }], seen: 0, unread: { her: 0, other: 0 }, ev: [] })); sessionStorage.setItem('seeded', '1'); } }, SD.serialize(s));
  await page.goto(url); await page.waitForTimeout(800);
  const cr = () => page.locator('#credits').innerText();
  const settings = async () => { await page.click('nav button[data-view="settings"]'); await page.waitForTimeout(200); };
  const slots = () => page.locator('.slot[data-slot]').count();
  const setup = async why => { const g = SD.deserialize(await page.evaluate(() => localStorage.getItem('spacedream.save'))), st = g.companion.settings;
    if (!(st.provider === 'kobold' && st.model === 'test/model' && st.adult === true)) errors.push('the AI settings did not follow ' + why + ': ' + JSON.stringify(st)); return g; };
  if (await cr() !== '777 cr') errors.push('the seeded save did not load: ' + await cr());
  await settings();
  if (await slots() !== 0) errors.push('a list before any other game');
  // a new game: the old one goes into the list
  await page.click('button:has-text("Start new game")'); await page.waitForTimeout(100);
  for (let i = 0; i < 3; i++) await page.click('#newgame [data-ng="next"]');   // 0.18.3: through the new-game screen as it comes
  await page.waitForTimeout(300);
  if (await cr() !== '100 cr') errors.push('no new game: ' + await cr());
  if ((await setup('the new game')).companion.memory.messages.length > 2) errors.push('the new game did not start with a fresh memory');
  await settings();
  if (await slots() !== 1) errors.push('the old game is not in the list');
  if (!/777 cr/.test(await page.locator('.slot[data-slot]').innerText())) errors.push('the slot card does not show the old game');
  await page.screenshot({ path: 'shots/slots1.png', fullPage: true });
  // Load: back to the old game, with its journal; the new one waits in the list
  await page.click('.slot[data-slot] button:has-text("Load")');
  await page.waitForLoadState('load'); await page.waitForTimeout(900);
  if (await cr() !== '777 cr') errors.push('Load did not bring the old game back: ' + await cr());
  await setup('the loaded game');
  const jr = await page.evaluate(() => localStorage.getItem('spacedream.journal') || '');
  if (!/OLD GAME LINE/.test(jr)) errors.push('the old journal did not come back');
  await settings();
  if (await slots() !== 1 || !/100 cr/.test(await page.locator('.slot[data-slot]').innerText())) errors.push('the new game is not kept in the list');
  // Delete asks twice; a photo of that game stays
  const other = await page.locator('.slot[data-slot]').getAttribute('data-slot');
  await page.evaluate(g => new Promise(ok => { const r = indexedDB.open('spacedream-pictures', 4); r.onupgradeneeded = () => { for (const n of ['refs', 'looks', 'photos', 'shown']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); };
    r.onsuccess = () => { const tx = r.result.transaction('photos', 'readwrite'); tx.objectStore('photos').put({ id: 'phslot1', src: 'data:image/png;base64,iVBORw0KGgo=', created: 1, caption: 'x', day: 1, clock: '01:00', aspect: '2:3', game: g }); tx.oncomplete = () => ok(); }; }), other);
  await page.click('.slot[data-slot] button:has-text("Delete")'); await page.waitForTimeout(150);
  if (await slots() !== 1) errors.push('Delete did not ask first');
  await page.click('.slot[data-slot] button:has-text("Tap again to delete")'); await page.waitForTimeout(200);
  if (await slots() !== 0) errors.push('the game is not deleted');
  if (await page.evaluate(g => localStorage.getItem('spacedream.slot.' + g), other)) errors.push('the deleted save is still stored');
  const ph = await page.evaluate(() => new Promise(ok => { const r = indexedDB.open('spacedream-pictures', 4); r.onsuccess = () => { const g = r.result.transaction('photos').objectStore('photos').get('phslot1'); g.onsuccess = () => ok(!!g.result); }; }));
  if (!ph) errors.push('deleting a game deleted its photo');
  // import another game's save: this one goes into the list
  const t = SD.newGame(12); t.credits = 333;
  await page.fill('#io', SD.serialize(t)).catch(async () => { await page.click('summary:has-text("Backup option")'); await page.fill('#io', SD.serialize(t)); });
  await page.click('button:has-text("Load from text")'); await page.waitForTimeout(300);
  if (await cr() !== '333 cr') errors.push('the import did not load: ' + await cr());
  await setup('the imported game');
  await settings();
  if (await slots() !== 1 || !/777 cr/.test(await page.locator('.slot[data-slot]').innerText())) errors.push('the game before the import is not kept');
  await page.screenshot({ path: 'shots/slots2.png', fullPage: true });
  console.log({ errors });
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
