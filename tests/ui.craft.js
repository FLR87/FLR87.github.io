// Browser test of the workbench (0.7.0): node tests/ui.craft.js
// Ship tab → Workbench: pick materials, write an idea, plan (the test stub maps it), craft, wait for the game time,
// the result is in the locker (or part of the materials came back), the roll is in the chat; the screen in Ukrainian.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  // a game whose roll succeeds, so the whole way to a finished thing is tested (the dice are fixed by the seed)
  const make = seed => {
    const g = SD.newGame(seed); g.credits = 300;
    g.companion.character = C.defaultCharacter(); g.companion.memory = C.newMemory();
    g.companion.rel.trust = 70; g.companion.cond = { energy: 100, stress: 0 };   // her help on the roll
    SD.addItem(g, 'mat.electronics', 1, { origin: 'bought', owner: 'ship' });
    SD.addItem(g, 'mat.luminite', 1, { origin: 'found', owner: 'ship' });
    return g;
  };
  let s;
  for (let seed = 31; ; seed++) {
    s = make(seed);
    const t = SD.deserialize(SD.serialize(s)), ids = t.items.map(x => x.id);
    SD.startCraft(t, { cat: 'decor', stackIds: ids });
    if (t.act && t.act.job.outcome !== 'fail') break;
  }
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
  const bench = () => page.locator('#view-ship .card[data-fold="Workbench"]');
  if (!(await bench().textContent()).includes('Engineering 5 (+0 to the roll)')) errors.push('no workbench card');

  // plan: pick both materials, write the idea
  await bench().locator('button.chip', { hasText: 'Electronics' }).click(); await page.waitForTimeout(100);
  await bench().locator('button.chip', { hasText: 'Luminite' }).click(); await page.waitForTimeout(100);
  await page.fill('#bench-idea', 'a little night light for her cabin');
  await bench().locator('button', { hasText: /^Plan it/ }).click();
  await page.waitForFunction(() => document.querySelector('#view-ship').innerText.includes('It will be'), null, { timeout: 5000 }).catch(() => errors.push('no plan'));
  const plan = await bench().textContent();
  for (const x of ['It will be: decoration', 'Uses:', 'Chance', 'epic']) if (!plan.includes(x)) errors.push('plan lacks: ' + x);
  await page.screenshot({ path: 'shots/craft-plan.png', fullPage: true });

  // craft: the game time runs (about a minute of game time at 10 ticks a second of real time)
  await bench().locator('button', { hasText: /^Craft/ }).click(); await page.waitForTimeout(200);
  const st = await saved();
  if (!st.act || st.act.type !== 'craft') errors.push('the craft did not start');
  if (st.items.some(x => x.def === 'mat.luminite')) errors.push('the materials are still in the hold');
  // owner's request 04.12: the work need not be watched — "Skip to the end" passes the same game time at once
  const skip = bench().locator('button', { hasText: /^⏩ Skip to the end/ });
  if (!(await skip.count())) errors.push('no skip button on the busy workbench');
  else { const t0 = st.time; await skip.click(); await page.waitForTimeout(300); const sk = await saved(); if (sk.act) errors.push('the skip did not finish the work'); if (!(sk.time > t0 + 30)) errors.push('the skip did not pass the game time'); }
  await page.waitForFunction(() => !JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).act, null, { timeout: 90000 }).catch(() => errors.push('the craft never finished'));
  await page.waitForTimeout(400);
  const end = await saved();
  const made = end.items.find(x => x.unique);
  const back = end.items.filter(x => x.def.startsWith('mat.')).length;
  if (!made && !back) errors.push('neither a thing nor materials back');
  if (made && !(made.owner === 'captain' && made.tags.includes('handmade') && made.tags.includes('glowing'))) errors.push('the thing is wrong: ' + JSON.stringify(made));
  if (!end.companion.events.some(e => e.type === 'crafted' && /🛠 Craft \(decoration\)/.test(e.note || ''))) errors.push('no roll line for the chat');
  if (made) {
    await page.click('nav button[data-view="ship"]'); await page.waitForTimeout(150);
    await page.locator('#view-ship button', { hasText: /^Mine/ }).click(); await page.waitForTimeout(150);
    const mine = await page.textContent('#view-ship .card');
    if (!mine.includes('handmade') || !mine.includes(made.name)) errors.push('the thing is not in the locker view: ' + made.name);
  }
  await page.screenshot({ path: 'shots/craft-done.png', fullPage: true });

  // 0.7.1: put the lamp on display (cosier), then give it to her: it becomes hers, she hears it was handmade
  if (made) {
    const row = () => page.locator('#view-ship .item.inv', { hasText: made.name });
    await row().locator('button', { hasText: /^Put on display/ }).click(); await page.waitForTimeout(150);
    if (!(await page.textContent('#view-ship .card')).match(/Cosiness [1-9]/)) errors.push('cosiness did not grow');
    await row().locator('button', { hasText: /^Give/ }).click(); await page.waitForTimeout(300);
    const g = await saved();
    const lamp = g.items.find(x => x.id === made.id);
    if (!lamp || lamp.owner !== 'her' || !lamp.keepsake) errors.push('the lamp is not hers');
    if (!g.companion.events.some(e => e.type === 'gift' && /made by your hands/.test(e.note || ''))) errors.push('no handmade gift note');
    await page.locator('#view-ship button', { hasText: /^Hers/ }).click(); await page.waitForTimeout(150);
    if (!(await page.textContent('#view-ship .card')).includes(made.name)) errors.push('the lamp is not listed as hers');
  }

  // the workbench in Ukrainian (a fresh page, not reload(): see tests/ui.inventory.js)
  const saveNow = await page.evaluate(() => localStorage.getItem('spacedream.save'));
  const pageUk = await browser.newPage({ viewport: { width: 390, height: 844 } });
  pageUk.on('pageerror', e => errors.push('pageerror (uk): ' + e.message));
  await pageUk.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'uk'); localStorage.setItem('spacedream.save', v); }, saveNow);
  await pageUk.goto(url); await pageUk.waitForTimeout(400);
  await pageUk.click('nav button[data-view="ship"]'); await pageUk.waitForTimeout(150);
  const uk = await pageUk.textContent('#view-ship');
  for (const x of ['Верстак', 'Інженерія 5', 'Спланувати']) if (!uk.includes(x)) errors.push('Ukrainian workbench lacks: ' + x);
  const misses = await pageUk.evaluate(() => [...I18N.misses]);
  if (misses.filter(m => m !== 'Lyra').length) console.log('Still in English:', misses);

  console.log({ made: made ? made.name : null, back, errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
