// Browser test of «craft from a picture» (0.19.1): node tests/ui.craftpic.js
// Workbench → «From a picture» opens the album sheet for the bench; a file is read once (the test stub's eyes), the bench shows it
// with its words; plan + craft: the finished thing keeps the picture's id and words (never the picture itself).
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');
(async () => {
  const make = seed => {
    const g = SD.newGame(seed); g.credits = 300;
    g.companion.character = C.defaultCharacter(); g.companion.memory = C.newMemory();
    Object.assign(g.companion.settings, { provider: 'stub', dailyLimit: 0 });
    g.companion.rel.trust = 70; g.companion.cond = { energy: 100, stress: 0 };
    SD.addItem(g, 'mat.silk', 2, { origin: 'bought', owner: 'ship' });
    SD.addItem(g, 'mat.synthcloth', 2, { origin: 'bought', owner: 'ship' });
    return g;
  };
  let s;
  for (let seed = 31; ; seed++) {
    s = make(seed);
    const t = SD.deserialize(SD.serialize(s)), ids = t.items.map(x => x.id);
    SD.startCraft(t, { cat: 'dress', stackIds: ids });
    if (t.act && t.act.job.outcome !== 'fail') break;
  }
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.addInitScript(v => { if (!localStorage.getItem('test-seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); localStorage.setItem('test-seeded', '1'); } }, SD.serialize(s));
  await page.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'))); await page.waitForTimeout(400);
  const saved = () => page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));
  await page.click('nav button[data-view="ship"]'); await page.waitForTimeout(150);
  const bench = () => page.locator('#view-ship .card[data-fold="Workbench"]');
  await bench().locator('button.chip', { hasText: 'Silk' }).click(); await page.waitForTimeout(100);
  await bench().locator('button.chip', { hasText: 'Synthetic fabric' }).click(); await page.waitForTimeout(100);
  await page.fill('#bench-idea', 'a dress like this');
  await bench().locator('button', { hasText: /^From a picture/ }).click(); await page.waitForTimeout(150);
  if (!/A picture of the thing/.test(await page.textContent('#showsheet'))) errors.push('the sheet is not in the craft mode');
  await page.setInputFiles('#showfile', path.join(__dirname, 'fixture-show.jpg'));
  await page.waitForSelector('.benchpic', { timeout: 8000 }).catch(() => errors.push('the bench shows no picture'));
  if (!/silk/.test(await bench().textContent())) errors.push('the bench lacks the picture words');
  if ((await page.inputValue('#bench-idea')) !== 'a dress like this') errors.push('the idea was lost');
  await page.screenshot({ path: 'shots/ui-craftpic.png' });
  await bench().locator('button', { hasText: /^Plan it/ }).click();
  await page.waitForFunction(() => document.querySelector('#view-ship').innerText.includes('It will be'), null, { timeout: 5000 }).catch(() => errors.push('no plan'));
  if (!/It will be: dress/.test(await bench().textContent())) errors.push('not a dress');
  await bench().locator('button', { hasText: /^Craft/ }).click(); await page.waitForTimeout(200);
  const skip = bench().locator('button', { hasText: /^⏩ Skip to the end/ });
  if (await skip.count()) await skip.click();
  await page.waitForFunction(() => !JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).act, null, { timeout: 30000 }).catch(() => errors.push('the craft never finished'));
  await page.waitForTimeout(600);
  const end = await saved(), it = end.items.find(x => x.origin === 'crafted');
  if (!it || !it.pic || !/^sh[0-9a-f]{16}$/.test(it.pic.id) || !/silk/.test(it.pic.desc)) errors.push('the thing lacks its picture: ' + JSON.stringify(it && it.pic));
  if (JSON.stringify(end).includes('data:image')) errors.push('a picture went into the save');
  if (await page.locator('.benchpic').count()) errors.push('the bench still holds the picture');
  await browser.close();
  console.log(errors.length ? 'FAIL\n  ' + errors.join('\n  ') : 'ui.craftpic: ok');
  if (errors.length) process.exitCode = 1;
})();
