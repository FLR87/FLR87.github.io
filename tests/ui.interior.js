// Browser test of the ship interior (0.9.0): node tests/ui.interior.js
// Comms → "Time together" opens the full-screen interior: rooms, where she is, activities with their chance; start one,
// game time runs, the effects land; the tabs leave the interior; the screen in Ukrainian.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  // a game whose first roll says yes to coffee, so the whole way is tested (the dice are fixed by the seed)
  let s;
  for (let seed = 71; ; seed++) {
    s = SD.newGame(seed); s.time = 5000;
    s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
    s.companion.settings.sceneMode = 'short';
    const t = SD.deserialize(SD.serialize(s));
    if (SD.startActivity(t, 'coffee').events[0].type === 'togetherStart') break;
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

  await page.click('nav button[data-view="comms"]'); await page.waitForTimeout(150);
  await page.locator('#view-comms button', { hasText: /^Time together/ }).click(); await page.waitForTimeout(200);
  if (!(await page.evaluate(() => document.body.classList.contains('mode-interior')))) errors.push('the interior did not open');
  const t = await page.textContent('#screen-interior');
  for (const x of ['Aboard the ship', 'Bridge', 'Galley', 'Your cabin', 'Her cabin', 'Workshop', 'is here', 'Coffee and a talk', 'she joins']) if (!t.includes(x)) errors.push('interior lacks: ' + x);
  if (!(await page.locator('.room.here', { hasText: 'Galley' }).count())) errors.push('docked: she should be in the galley');
  await page.screenshot({ path: 'shots/interior.png', fullPage: true });

  // coffee: time runs, then the effects
  const a0 = (await saved()).companion.rel.affinity;
  await page.locator('#screen-interior button', { hasText: /^Coffee and a talk/ }).click(); await page.waitForTimeout(200);
  if ((await saved()).act?.type !== 'together') errors.push('the activity did not start');
  // 0.11.7: no need to watch it — skip to the end (the same game time passes at once)
  const t0 = (await saved()).time;
  await page.locator('#screen-interior button', { hasText: /Skip to the end/ }).click(); await page.waitForTimeout(200);
  { const st = await saved(); if (st.act) errors.push('skip did not finish the activity'); else if (st.time - t0 < SD.ACTIVITIES.coffee.time - 1) errors.push('skip did not pass the game time'); }
  await page.waitForFunction(() => !JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).act, null, { timeout: 60000 }).catch(() => errors.push('the activity never finished'));
  await page.waitForTimeout(300);
  const end = await saved();
  if (!(end.companion.rel.affinity > a0)) errors.push('no effect after coffee');
  if (!end.companion.events.some(e => e.type === 'together' && /Time together: Coffee and a talk/.test(e.note || ''))) errors.push('no chat note');

  // 0.9.1: a game of Speed — tap the cards that fit until someone wins; the score is saved
  const sp0 = await saved();
  await page.click('nav button[data-view="comms"]'); await page.waitForTimeout(100);
  await page.locator('#view-comms button', { hasText: /^Time together/ }).click(); await page.waitForTimeout(200);
  let played = false;
  for (let tries = 0; tries < 6 && !played; tries++) {
    await page.locator('#screen-interior button', { hasText: /^Play Speed/ }).click(); await page.waitForTimeout(200);
    played = (await page.textContent('#screen-interior')).includes('cards left');
  }
  if (!played) errors.push('Speed did not start (she said no six times?)');
  else {
    for (let i = 0; i < 400; i++) {
      const done = await page.locator('.cbresult').count();
      if (done) break;
      const fit = page.locator('.sp-hand button.primary');
      if (await fit.count()) await fit.first().click();
      await page.waitForTimeout(120);
    }
    if (!(await page.locator('.cbresult').count())) errors.push('the game did not end');
    const sp = (await saved()).together.speed;
    if (!sp || sp.live || sp.captain + sp.her < 1) errors.push('the score was not saved: ' + JSON.stringify(sp));
    await page.screenshot({ path: 'shots/speed.png', fullPage: true });
    await page.locator('#screen-interior button', { hasText: /^Back/ }).first().click(); await page.waitForTimeout(150);
  }

  // 0.9.2: the watch by the clock; the drinks machine — fit it, have a drink, she gets tipsy, a moment is kept
  if (!/Day \d+/.test(await page.textContent('#watch'))) errors.push('no watch by the clock');
  const dr = await saved(); dr.credits = 2000; dr.ship.rooms = Object.assign(dr.ship.rooms || {}, { bar: true });
  for (let k = 0; k < 60; k++) {   // a game where she says yes to the drink (the dice follow rng)
    const t = SD.deserialize(SD.serialize(Object.assign(SD.newGame(1), dr)));
    const r = SD.startActivity(t, 'drink'); if (r.ok && r.events[0].type === 'togetherStart') break;
    dr.rng += 1;
  }
  const pageD = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  pageD.on('pageerror', e => errors.push('pageerror (drink): ' + e.message));
  await pageD.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); }, SD.serialize(Object.assign(SD.newGame(1), dr)));
  await pageD.goto(url); await pageD.waitForTimeout(400);
  await pageD.click('nav button[data-view="comms"]'); await pageD.waitForTimeout(100);
  await pageD.locator('#view-comms button', { hasText: /^Time together/ }).click(); await pageD.waitForTimeout(200);
  const di = await pageD.textContent('#screen-interior');
  for (const x of ['watch, day', 'Have a drink together', 'Build a drone from scratch']) if (!di.includes(x)) errors.push('interior lacks: ' + x);
  await pageD.locator('#screen-interior button', { hasText: /^Have a drink together/ }).click(); await pageD.waitForTimeout(200);
  const savedD = () => pageD.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));
  if ((await savedD()).act?.type === 'together') {
    await pageD.waitForFunction(() => !JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).act, null, { timeout: 60000 }).catch(() => errors.push('the drink never finished'));
    await pageD.waitForTimeout(300);
    const g = await savedD();
    if (!(g.together.tipsy && g.together.tipsy.her > 0)) errors.push('she is not tipsy after a drink');
    if (!(g.together.moments || []).some(m => m.key === 'drink')) errors.push('no moment for the first drink');
    if (!(await pageD.textContent('#screen-interior')).includes('Moments you keep')) errors.push('moments not shown');
    await pageD.screenshot({ path: 'shots/interior-drink.png', fullPage: true });
  } else console.log('she said no to the drink (dice); the drink part is skipped');

  // 0.9.3: her cabin — closed; ask to come in (a game whose roll says yes), it opens, the closeness activities are there
  const cl = SD.deserialize(SD.serialize(s)); SD.setStartStage(cl, 'close'); cl.companion.cond = { energy: 80, stress: 10 }; cl.companion.mood = 'happy';
  for (let k = 0; k < 80; k++) { const t = SD.deserialize(SD.serialize(cl)); if (SD.askCabin(t).events[0].yes) break; cl.rng += 1; }
  const pageC = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  pageC.on('pageerror', e => errors.push('pageerror (cabin): ' + e.message));
  await pageC.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); }, SD.serialize(cl));
  await pageC.goto(url); await pageC.waitForTimeout(400);
  await pageC.click('nav button[data-view="comms"]'); await pageC.waitForTimeout(100);
  await pageC.locator('#view-comms button', { hasText: /^Time together/ }).click(); await pageC.waitForTimeout(200);
  if (!(await pageC.textContent('#screen-interior')).includes('Closed: her space.')) errors.push('her cabin is not shown as closed');
  await pageC.locator('#screen-interior button', { hasText: /^Ask to come in/ }).click(); await pageC.waitForTimeout(300);
  const cg = await pageC.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));
  if (!(cg.together.cabin && cg.together.cabin.until > cg.time)) errors.push('her cabin did not open after a yes');
  const ct = await pageC.textContent('#screen-interior');
  for (const x of ['She invited you in', 'Hold each other', 'Make love', 'Ask to share a cabin']) if (!ct.includes(x)) errors.push('cabin lacks: ' + x);
  await pageC.screenshot({ path: 'shots/interior-cabin.png', fullPage: true });

  // a tab leaves the interior
  await page.click('nav button[data-view="ship"]'); await page.waitForTimeout(200);
  if (await page.evaluate(() => document.body.classList.contains('mode-interior'))) errors.push('the tab did not leave the interior');
  if (!(await page.isVisible('#view-ship'))) errors.push('ship tab not shown');

  // Ukrainian
  const saveNow = await page.evaluate(() => localStorage.getItem('spacedream.save'));
  const pageUk = await browser.newPage({ viewport: { width: 390, height: 844 } });
  pageUk.on('pageerror', e => errors.push('pageerror (uk): ' + e.message));
  await pageUk.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'uk'); localStorage.setItem('spacedream.save', v); }, saveNow);
  await pageUk.goto(url); await pageUk.waitForTimeout(400);
  await pageUk.click('nav button[data-view="ship"]'); await pageUk.waitForTimeout(150);
  await pageUk.locator('#view-ship button', { hasText: /^Інтер'єр корабля/ }).click(); await pageUk.waitForTimeout(200);
  const uk = await pageUk.textContent('#screen-interior');
  for (const x of ['На борту', 'Камбуз', 'Кава й розмова']) if (!uk.includes(x)) errors.push('Ukrainian interior lacks: ' + x);
  const misses = (await pageUk.evaluate(() => [...I18N.misses])).filter(m => m !== 'Lyra');
  if (misses.length) errors.push('still English: ' + misses.join(' | '));
  await pageUk.screenshot({ path: 'shots/interior-uk.png', fullPage: true });

  // buying a room from the interior: the credits in the header change at once (owner's bug 04.12)
  {
    const g = SD.newGame(71); g.credits = 2000; g.companion.character = C.defaultCharacter(); g.companion.memory = C.newMemory();
    const pg = await browser.newPage({ viewport: { width: 390, height: 844 } });
    pg.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await pg.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); }, SD.serialize(g));
    await pg.goto(url); await pg.waitForTimeout(300);
    await pg.click('nav button[data-view="ship"]'); await pg.waitForTimeout(150);
    await pg.locator('#view-ship button', { hasText: /^Ship interior/ }).click(); await pg.waitForTimeout(200);
    const before = await pg.textContent('#credits');
    const room = pg.locator('#screen-interior .btns button:not(.off)').filter({ hasText: / cr · / }).first();
    if (!(await room.count())) errors.push('no room to buy in the interior');
    else {
      await room.click(); await pg.waitForTimeout(150);
      const after = await pg.textContent('#credits');
      if (after === before) errors.push(`credits in the header did not change after buying a room (${before})`);
    }
    await pg.close();
  }
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
