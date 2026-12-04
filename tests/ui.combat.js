// Browser test of the full-screen combat mode: node tests/ui.combat.js
// Enter a fight from a pirate encounter, check the screen and the locked tabs, move power, take a turn,
// reload (same turn, same numbers), finish with Auto, return to the map.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');
const run = (s, secs) => { const ev = []; for (let i = 0; i < secs * 10; i++) ev.push(...SD.tick(s, 0.1)); return ev; };

(async () => {
  // a save with an open pirate encounter (deterministic)
  let s;
  for (let seed = 1; seed < 3000; seed++) {
    s = SD.newGame(seed); s.sector = 2; s.stats.trips = 5;
    s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
    const a = SD.sectorOf(s).asteroids[0];
    SD.startTravel(s, { kind: 'asteroid', id: a.id });
    const e = run(s, 400).find(x => x.type === 'encounter');
    if (e && e.kind === 'pirates') break;
  }
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  // seed the save once (a localStorage flag: sessionStorage does not survive a reload of a file:// sub-page)
  await page.addInitScript(v => { if (!localStorage.getItem('test-seeded')) { localStorage.setItem('spacedream.save', v); localStorage.setItem('test-seeded', '1'); } }, SD.serialize(s));
  await page.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html')));
  await page.waitForTimeout(400);
  const shot = n => page.screenshot({ path: `shots/k${n}.png`, fullPage: true });
  const inCombat = () => page.evaluate(() => document.body.classList.contains('mode-combat'));

  // 1. the encounter panel on the map, then Fight
  await page.waitForSelector('.card.enc');
  if (await inCombat()) errors.push('combat mode before choosing to fight');
  await page.locator('.card.enc button', { hasText: /^Fight/ }).click();
  await page.waitForTimeout(200);
  if (!(await inCombat())) errors.push('Fight did not open the combat screen');
  if (await page.isVisible('#view-map')) errors.push('the map is still visible during the fight');
  if (!(await page.isVisible('#screen-combat'))) errors.push('combat screen hidden');
  const locked = await page.evaluate(() => [...document.querySelectorAll('nav button')].every(b => b.classList.contains('locked')));
  if (!locked) errors.push('tabs not locked');
  await page.click('nav button:has-text("Comms")');
  await page.waitForTimeout(150);
  if (!(await inCombat()) || await page.isVisible('#view-comms')) errors.push('a locked tab opened during the fight');
  for (const t of ['Your ship', 'Next:', '⚡ 4/4']) if (!(await page.textContent('#screen-combat')).includes(t)) errors.push('combat screen lacks: ' + t);
  await shot(1);

  // 2. move power: shields down, weapons up
  const pips = () => page.evaluate(() => [...document.querySelectorAll('#screen-combat .prow .pips')].map(p => (p.textContent.match(/●/g) || []).length).join(','));
  await page.locator('#screen-combat .pw button', { hasText: 'adjust' }).click();   // 0.12.3: the power controls fold under the ship card
  await page.waitForTimeout(100);
  if (await pips() !== '2,1,1') errors.push('standard power is not 2/1/1: ' + await pips());
  await page.locator('#screen-combat .prow').nth(1).locator('button', { hasText: '−' }).click();
  await page.locator('#screen-combat .prow').nth(0).locator('button', { hasText: '+' }).click();
  await page.waitForTimeout(150);
  if (await pips() !== '3,0,1') errors.push('power did not move: ' + await pips());

  // 3. one turn
  await page.locator('#screen-combat button', { hasText: /^Fire/ }).click();
  await page.waitForTimeout(200);
  const turnText = async () => (await page.textContent('.cbhead .turn')).trim();
  if (await turnText() !== 'Turn 2/10') errors.push('turn did not advance: ' + await turnText());
  const before = await page.evaluate(() => { const c = JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).encounter.combat; return JSON.stringify([c.turn, c.you.hull, c.foe.hull, c.power, c.log.length]); });

  // 4. reload: the same turn, nothing re-rolled
  await page.reload(); await page.waitForTimeout(400);
  if (!(await inCombat())) errors.push('after reload the fight screen is gone');
  if (await turnText() !== 'Turn 2/10') errors.push('after reload turn is ' + await turnText());
  await page.locator('#screen-combat .pw button', { hasText: 'adjust' }).click(); await page.waitForTimeout(100);
  if (await pips() !== '3,0,1') errors.push('after reload power is ' + await pips());
  const after = await page.evaluate(() => { const c = JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).encounter.combat; return JSON.stringify([c.turn, c.you.hull, c.foe.hull, c.power, c.log.length]); });
  if (before !== after) errors.push(`state changed on reload: ${before} -> ${after}`);
  await shot(2);

  // 5. Auto, the result, back to the map
  await page.locator('#screen-combat button', { hasText: /^Auto/ }).click();
  await page.waitForSelector('.cbresult');
  const title = await page.textContent('.cbresult h2');
  if (!/Victory|They ran|Escaped|Boarded|Ships pulled apart/.test(title)) errors.push('no result title: ' + title);
  if (!(await inCombat())) errors.push('the result should still be on the combat screen');
  await shot(3);
  await page.locator('.cbresult button', { hasText: 'Return to map' }).click();
  await page.waitForTimeout(250);
  if (await inCombat()) errors.push('still in combat mode after Return to map');
  if (!(await page.isVisible('#view-map'))) errors.push('map not shown after the fight');
  const unlocked = await page.evaluate(() => [...document.querySelectorAll('nav button')].every(b => !b.classList.contains('locked')));
  if (!unlocked) errors.push('tabs still locked after the fight');
  await page.click('nav button:has-text("Comms")');
  await page.waitForTimeout(150);
  if (!(await page.isVisible('#view-comms'))) errors.push('tabs do not work after the fight');

  console.log({ result: title, errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
