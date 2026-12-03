// Browser test of boarding (0.12.2): node tests/ui.board.js
// A won pirate fight offers "Board them"; the fight on foot opens full-screen: the field in two rows, intents, the last
// turn, actions; an action then a tap on a foe makes a turn; the fight ends in a result. Then the same screen in Ukrainian.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

function wonGame(lang) {
  const s = SD.newGame(21);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  s.encounter = { id: 'ui-board', type: 'pirates', depth: 2, stage: 'done', foe: SD.pirate ? SD.pirate(2, 'brute') : { name: 'Pirate brute' },
    result: { fight: 'won', lines: ['You won. Salvage: +80 credits.'], log: [], loot: [], bark: null, barks: null } };
  const gun = SD.addItem(s, 'craft.gun', 1, { unique: true, origin: 'crafted', owner: 'captain', q: 3, cond: 100, rarity: 1, value: 40,
    tags: ['metal', 'tech', 'conductive', 'handmade'].concat(SD.CRAFT.cats.gun.tags), name: 'Blue Spark', named: true });
  SD.wearItem(s, gun.id);
  SD.prog(s).lv.shooting = 70;
  SD.addItem(s, 'kit.medkit', 1, { origin: 'bought', owner: 'captain' });
  return s;
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  for (const lang of ['en', 'uk']) {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await p.addInitScript(([v, l]) => { localStorage.setItem('spacedream.uilang', l); localStorage.setItem('spacedream.save', v); }, [SD.serialize(wonGame(lang)), lang]);
    await p.goto(url); await p.waitForTimeout(600);
    const scr = p.locator('#screen-combat');
    const boardBtn = scr.locator('button', { hasText: lang === 'en' ? 'Board them' : 'На абордаж' });
    if (!(await boardBtn.count())) { errors.push(lang + ': no board button: ' + (await scr.innerText()).slice(0, 300)); await p.close(); continue; }
    await boardBtn.click(); await p.waitForTimeout(200);
    const txt = await scr.innerText();
    if (lang === 'en') {
      if (!/Their back row/i.test(txt) || !/corridor/i.test(txt) || !/Last turn/i.test(txt)) errors.push('en: field not drawn: ' + txt.slice(0, 400));
      if (!/🎯\d+%/.test(txt)) errors.push('en: no hit chance on the foes');
      if (!/(shoots|strikes|winds up|moves to the front)/.test(txt)) errors.push('en: no intents');
    } else {
      const left = (txt.match(/\b(Their|Last turn|corridor|Shoot|Take cover|Read the room|shoots|strikes|Turn \d)\b/g) || []);
      if (left.length) errors.push('uk: English left: ' + left.join(', '));
    }
    await p.screenshot({ path: `shots/board-${lang}.png` });
    // fight: tap the selected action's first target until it ends
    let guard = 0;
    while (guard++ < 25 && await scr.locator('.ft').count()) {
      const foe = scr.locator('.ft button.u.pick').first();
      if (await foe.count()) await foe.click(); else await scr.locator('.ft .btns.g button:not(.off)').first().click();
      await p.waitForTimeout(80);
    }
    const end = await scr.innerText();
    if (await scr.locator('.ft').count()) errors.push(lang + ': the fight did not end');
    else if (lang === 'en' && !/(Their ship is yours|You went down|You fell back)/.test(end)) errors.push('en: no result title: ' + end.slice(0, 300));
    await p.screenshot({ path: `shots/board-${lang}-end.png` });
    const st = await p.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));
    if (!st.encounter || !st.encounter.result.boarded) errors.push(lang + ': no boarded result in the save');
    await p.close();
  }
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
