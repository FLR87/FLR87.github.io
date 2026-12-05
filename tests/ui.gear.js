// Browser test of gear (0.12.1): node tests/ui.gear.js
// The workbench plans a gun from scrap + electronics and shows what it will give; the wardrobe puts a gun, a tool and
// two rings on the captain, shows each thing's stats and the gear in all; the skills card shows the gear bonus. In Ukrainian.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  const s = SD.newGame(12); s.loc = { kind: 'station' };
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  const mk = (cat, tags, name, q) => SD.addItem(s, 'craft.' + cat, 1, { unique: true, origin: 'crafted', owner: 'captain', q: q || 2, cond: 100, rarity: 1, value: 40,
    tags: tags.concat(SD.CRAFT.cats[cat].tags, ['handmade']), name, named: true });
  const gun = mk('gun', ['metal', 'tech'], 'Обріз клепальника з люмініту', 3), tool = mk('tool', ['metal', 'tech'], 'Бур-різак'), r1 = mk('ring', ['crystal'], 'Кристальний перстень'), r2 = mk('ring', ['metal'], 'Залізний перстень');
  SD.addItem(s, 'mat.scrap', 2, { origin: 'bought', owner: 'captain' }); SD.addItem(s, 'mat.electronics', 1, { origin: 'bought', owner: 'captain' });
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'uk-UA' });
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await p.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'uk'); localStorage.setItem('spacedream.save', v); }, SD.serialize(s));
  await p.goto(url); await p.waitForTimeout(600);
  const saved = () => p.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));
  await p.click('nav button[data-view="ship"]'); await p.waitForTimeout(200);

  // the workbench: a gun, and what it will give
  const bench = () => p.locator('#view-ship .card:has(h3:text-is("Верстак"))');
  await bench().locator('button.chip', { hasText: 'Scrap metal' }).click().catch(() => errors.push('no scrap chip')); await p.waitForTimeout(100);
  await bench().locator('button.chip', { hasText: 'Electronics' }).click().catch(() => errors.push('no electronics chip')); await p.waitForTimeout(100);
  await p.fill('#bench-idea', 'обріз клепальника з магнітним прикладом');
  await bench().locator('button', { hasText: /^Спланувати/ }).click();
  await p.waitForFunction(() => /Дасть:/.test(document.querySelector('#view-ship').innerText), null, { timeout: 5000 }).catch(() => errors.push('no stats in the plan'));
  const plan = await bench().textContent();
  if (!/вогнепальна зброя/.test(plan)) errors.push('not planned as a gun: ' + plan.slice(0, 300));
  if (!/Сила \+\d+ \(енергія\)/.test(plan)) errors.push('the plan does not show the power: ' + plan.slice(0, 500));
  await bench().screenshot({ path: 'shots/gear-plan.png' });

  // the wardrobe: wear them
  const card = () => p.locator('#view-ship .card:has(h3:text-is("Гардероб"))');
  await card().locator('.zh[data-zone="gear"] button').click(); await p.waitForTimeout(100);   // 0.14.3: Gear is folded while nothing there is on
  for (const name of ['Обріз клепальника', 'Бур-різак', 'Кристальний перстень', 'Залізний перстень']) {
    await card().locator('.item.inv', { hasText: name }).locator('button', { hasText: /^Вдягнути/ }).click().catch(() => errors.push('no wear button for ' + name));
    await p.waitForTimeout(150);
  }
  const st = await saved(), W = st.wardrobe.captain;
  if (W.weapon !== gun.id || W.tool !== tool.id || W.ring !== r1.id || W.ring2 !== r2.id) errors.push('slots: ' + JSON.stringify(W));
  const txt = await card().textContent();
  if (!/Спорядження разом:/.test(txt)) errors.push('no gear in all');
  if (!/Видобуток \+\d+/.test(txt) || !/Сила \+\d+ \(кінетика\)/.test(txt)) errors.push('stats not shown: ' + txt.slice(0, 600));
  if (!/зброя/.test(txt) || !/перстень/.test(txt)) errors.push('slot names not shown');
  await card().screenshot({ path: 'shots/gear-wardrobe.png' });
  const sk = await p.locator('#skills').textContent();
  if (!/Видобуток 5 · спорядження \+\d+/.test(sk)) errors.push('the skills card lacks the gear bonus: ' + sk.slice(0, 300));
  await p.locator('#skills').screenshot({ path: 'shots/gear-skills.png' });

  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
