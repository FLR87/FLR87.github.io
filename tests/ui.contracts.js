// Browser test of the contract board (0.10.0): node tests/ui.contracts.js
// Station → Contracts: the board, taking a delivery, handing it over for the pay, the line of taken contracts on the
// map, dropping one with a confirming second tap; then the same screen in Ukrainian.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  // a seed whose first board has a delivery to this very station
  let s, k;
  for (let seed = 1; seed < 500; seed++) {
    s = SD.newGame(seed);
    k = SD.board(s).offers.find(o => o.type === 'delivery' && o.dest === 0);
    if (k && SD.board(s).offers.some(o => o !== k && o.type !== 'cargo')) break;
  }
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  delete s.contracts;   // the page makes the same board from the seed
  SD.addItem(s, 'ore.' + k.ore, k.qty, { origin: 'mined', owner: 'ship' });
  fs.mkdirSync(path.join(__dirname, '..', 'shots'), { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  const open = async lang => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await page.addInitScript(([v, l]) => { localStorage.setItem('spacedream.save', v); if (l) localStorage.setItem('spacedream.uilang', l); }, [SD.serialize(s), lang]);
    await page.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html')));
    await page.waitForTimeout(400);
    return page;
  };
  const save = page => page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));

  const page = await open(null);
  await page.click('#panel button:has-text("Contracts")');
  const board = await page.textContent('#panel');
  if (!board.includes('The board') || !board.includes('Standing here: new here')) errors.push('board not shown');
  const title = `Deliver ${k.qty} ${SD.ORES[k.ore].name} to this station`;
  if (!board.includes(title)) errors.push('delivery offer missing: ' + title);
  await page.screenshot({ path: 'shots/k1-board.png', fullPage: true });
  await page.click(`#panel button:has-text("${title}")`);
  await page.waitForTimeout(150);
  const cr0 = (await save(page)).credits;
  await page.locator('#panel button', { hasText: /^Hand over/ }).click();
  await page.waitForTimeout(150);
  const st = await save(page);
  if (!(st.credits > cr0)) errors.push('not paid: ' + cr0 + ' -> ' + st.credits);
  if (st.contracts.done !== 1 || st.contracts.active.length) errors.push('contract not closed');
  if (st.items.some(x => x.def === 'ore.' + k.ore && x.owner === 'ship')) errors.push('ore not handed over');
  // the journal got the note
  const jbar = await page.textContent('#jbar');
  if (!/Contract done/.test(jbar) && !/Contract done/.test(JSON.stringify(st.companion.events))) errors.push('no journal note: ' + jbar);

  // take another, close the menu: the line of taken contracts shows on the map panel
  const other = await page.locator('#panel .btns.one button:not(.off)').first();
  await other.click(); await page.waitForTimeout(150);
  await page.click('#panel button:has-text("Contracts")');
  await page.waitForTimeout(150);
  if (!(await page.locator('#panel .constrip').count())) errors.push('no line of taken contracts');
  await page.screenshot({ path: 'shots/k2-strip.png', fullPage: true });
  // drop needs a second tap
  await page.click('#panel button:has-text("Contracts")');
  await page.locator('#panel button', { hasText: /^Drop it/ }).click();
  if ((await save(page)).contracts.active.length !== 1) errors.push('dropped on the first tap');
  await page.click('#panel button:has-text("Tap again to drop it")');
  await page.waitForTimeout(150);
  const st2 = await save(page);
  if (st2.contracts.active.length || st2.contracts.failed !== 1) errors.push('not dropped on the second tap');
  await page.close();

  // Ukrainian
  const uk = await open('uk');
  await uk.click('#panel button:has-text("Контракти")');
  await uk.waitForTimeout(200);
  const ukText = await uk.textContent('#panel');
  for (const t of ['Дошка', 'Репутація тут']) if (!ukText.includes(t)) errors.push('uk board lacks: ' + t);
  if (/Deliver|The board|Standing here/.test(ukText)) errors.push('English left on the uk board: ' + ukText.slice(0, 200));
  await uk.screenshot({ path: 'shots/k3-board-uk.png', fullPage: true });

  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
