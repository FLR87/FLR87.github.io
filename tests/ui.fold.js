// Browser test of folding cards (0.14.7): node tests/ui.fold.js
// Ship tab: a tap on a card's title folds it to the title and a summary; it stays folded on a new page; a tap opens it.
// Settings: the Companion AI card folds in place. A card that needs a choice (a knack) stays open.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  const s = SD.newGame(41); s.time = 5000;
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  const errors = [];
  await ctx.addInitScript(v => { if (!localStorage.getItem('test-seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); localStorage.setItem('test-seeded', '1'); } }, SD.serialize(s));
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const open = async () => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push('pageerror: ' + e.message)); await p.goto(url); await p.waitForTimeout(300); await p.click('nav button[data-view="ship"]'); await p.waitForTimeout(150); return p; };
  let p = await open();
  const inv = () => p.locator('#view-ship .card[data-fold="Inventory"]');
  if (!(await inv().count())) errors.push('no inventory card with a fold key');
  await inv().locator('h3').click(); await p.waitForTimeout(150);
  if (!(await inv().evaluate(c => c.classList.contains('shut')))) errors.push('the inventory did not fold');
  if (!/hold \d+\/\d+ · mine \d+ · hers \d+/.test(await inv().locator('h3').textContent())) errors.push('no summary: ' + await inv().locator('h3').textContent());
  if (await inv().locator('.btns').first().isVisible()) errors.push('the folded card still shows its body');
  await p.screenshot({ path: 'shots/fold.png', fullPage: true });
  await p.close();
  p = await open();
  if (!(await inv().evaluate(c => c.classList.contains('shut')))) errors.push('folding was not kept');
  await inv().locator('h3').click(); await p.waitForTimeout(150);
  if (await inv().evaluate(c => c.classList.contains('shut'))) errors.push('the inventory did not open');
  // settings: folds in place, what was typed stays
  await p.click('nav button[data-view="settings"]'); await p.waitForTimeout(150);
  const was = await p.isChecked('#ai-rolls'); await p.click('#ai-rolls');
  const ai = p.locator('#view-settings .card[data-fold="Companion AI"]');
  await ai.locator('h3').click(); await p.waitForTimeout(100);
  if (!(await ai.evaluate(c => c.classList.contains('shut')))) errors.push('the AI card did not fold');
  await ai.locator('h3').click(); await p.waitForTimeout(100);
  if ((await p.isChecked('#ai-rolls')) === was) errors.push('folding lost what was changed');
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
