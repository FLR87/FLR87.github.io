// Browser test of the ship fight (0.12.3): node tests/ui.ship.js
// The compact screen: their ship and intent, the range, your ship and power, the last turn with the dice, your move, her
// panel (her idea, orders with the obey chance, the pincer). An order then Fire makes a turn with a request roll.
// Then the same screen in Ukrainian with no English left.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

function fightGame() {
  const s = SD.newGame(21);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  s.companion.rel.trust = 62;
  s.encounter = { id: 9, type: 'pirates', depth: 2, stage: 'open', foe: SD.pirate(2, 'brute') };
  SD.chooseEncounter(s, 'fight');
  return s;
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  for (const lang of ['en', 'uk']) {
    const s = fightGame();
    if (s.encounter.stage !== 'fight') { errors.push('no fight in the test game'); break; }
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await p.addInitScript(([v, l]) => { localStorage.setItem('spacedream.uilang', l); localStorage.setItem('spacedream.save', v); }, [SD.serialize(s), lang]);
    await p.goto(url); await p.waitForTimeout(600);
    const scr = p.locator('#screen-combat');
    if (!(await scr.locator('.sf').count())) { errors.push(lang + ': no compact ship fight screen'); await p.close(); continue; }
    if ((await scr.locator('.lyr .btns.g4 button').count()) !== 4) errors.push(lang + ': her panel should have 4 actions');
    if (!(await scr.locator('.lyr .joint button').count())) errors.push(lang + ': no pincer button');
    if (lang === 'en') {
      const txt = await scr.innerText();
      for (const t of ['Your move', 'this turn', 'her idea', 'order · 🎲', 'Together: Pincer', '🎲 Piloting']) if (!txt.includes(t)) errors.push('en: lacks ' + t);
      // order her to do something other than her idea, then fire
      const other = scr.locator('.lyr .btns.g4 button', { hasText: 'order' }).first();
      await other.click(); await p.waitForTimeout(100);
      if (!(await scr.locator('.lyr button.pick', { hasText: 'order' }).count())) errors.push('en: the order is not marked as picked');
      await scr.locator('.btns.g button', { hasText: /^Fire/ }).click(); await p.waitForTimeout(200);
      const after = await scr.innerText();
      if (!/Order to Lyra/.test(after)) errors.push('en: no request roll after an order: ' + after.slice(0, 500));
      if (!/🎲 Shooting \d+/.test(after)) errors.push('en: no Shooting roll in the last turn');
    } else {
      const txt = (await scr.innerText()).replace(/Lyra/g, '');
      const left = txt.match(/\b(Your|Fire|order|Next|Drones|Tech|trust|Together|Pincer|Piloting|Shooting|adjust|this turn|Last turn)\b/g) || [];
      if (left.length) errors.push('uk: English left: ' + [...new Set(left)].join(', '));
    }
    await p.screenshot({ path: `shots/ship-${lang}.png`, fullPage: true });
    await p.close();
  }
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
