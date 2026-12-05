// Browser test of the skills (0.12.0): node tests/ui.skills.js
// The Ship tab shows the captain's skills; a knack at 25 waits at the top and is taken with a tap; a new level and a
// roll show in the journal. In Ukrainian.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  const s = SD.newGame(31); s.time = 3000;
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  s.prog.lv.survey = 25; s.prog.lv.piloting = 20;
  s.prog.news.push({ type: 'skillUp', skill: 'piloting', name: 'Piloting', lv: 21, tier: false, perk: false });
  // a pick through debris about to finish: its roll shows in the journal
  s.loc = { kind: 'space' };
  s.act = { type: 'pick', poiId: 'none', elapsed: 0, duration: 0.3, bad: false, line: '🎲 Engineering 12: 14 + 1 (skill) = 15 vs 4 — success' };
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'uk-UA' });
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await p.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'uk'); localStorage.setItem('spacedream.save', v); }, SD.serialize(s));
  await p.goto(url); await p.waitForTimeout(1200);
  const saved = () => p.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));

  await p.click('nav button[data-view="ship"]'); await p.waitForTimeout(200);
  const ship = await p.textContent('#view-ship');
  if (!/Навички/.test(ship)) errors.push('no skills card');
  if (!/Оберіть хист: Розвідка 25/.test(ship)) errors.push('no knack to choose: ' + ship.slice(0, 500));
  if (!/Пілотування 2[01]/.test(ship)) errors.push('piloting not shown');
  await p.screenshot({ path: 'shots/skills-offer.png', fullPage: true });
  const first = SD.perkOffer(s, 'survey')[0];
  await p.locator('#skills button').first().click(); await p.waitForTimeout(200);
  const st = await saved();
  if (!st.prog.perks.survey.includes(first)) errors.push('the knack was not taken: ' + JSON.stringify(st.prog.perks.survey));
  const after = await p.textContent('#view-ship');
  if (/Оберіть хист/.test(after)) errors.push('the choice is still there');
  await p.locator('#skills').screenshot({ path: 'shots/skills-card.png' });

  await p.click('#jbar'); await p.waitForTimeout(200);
  const log = await p.textContent('#chatlog');
  if (!/Навичка росте: Пілотування 21\./.test(log)) errors.push('no level-up line: ' + log.slice(-500));
  if (!/🎲 Інженерія 12: 14 \+ 1 \(навичка\) = 15 проти 4 — успіх/.test(log)) errors.push('no roll line: ' + log.slice(-500));
  if (!/Новий хист:/.test(log)) errors.push('no knack line');
  await p.screenshot({ path: 'shots/skills-journal.png' });

  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
