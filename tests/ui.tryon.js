// Browser test of the try-on (0.12.8): node tests/ui.tryon.js
// 18+ on, "close", her cabin open, a lingerie gift of hers: the interior offers "She tries things on for you" in her cabin;
// tapping it starts it (short mode) and the journal line names what she tries on. With 18+ off the activity is not listed.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

function game(adult) {
  const s = SD.newGame(5);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  s.companion.settings.adult = adult; s.companion.settings.sceneMode = 'short'; s.time = 5000;
  SD.setStartStage(s, 'close'); s.companion.cond = { energy: 90, stress: 5 };
  SD.setInvite(s, 'hers'); SD.followInvite(s);
  SD.addItem(s, 'craft.lingerie', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 40, name: 'Silk Whisper', tags: SD.CRAFT.cats.lingerie.tags.concat(['handmade', 'silk']), named: true });
  return s;
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const open = async (s, lang) => {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await p.addInitScript(([v, l]) => { localStorage.setItem('spacedream.uilang', l); localStorage.setItem('spacedream.save', v); }, [SD.serialize(s), lang]);
    await p.goto(url); await p.waitForTimeout(600);
    await p.click('nav button[data-view="comms"]'); await p.waitForTimeout(150);
    await p.locator('#view-comms button', { hasText: /^(Time together|Час разом)/ }).first().click(); await p.waitForTimeout(300);
    return p;
  };
  {
    const p = await open(game(true), 'en');
    const btn = p.locator('#screen-interior .room.here button', { hasText: 'She tries things on for you' });
    if (!(await btn.count())) errors.push('no try-on in her cabin');
    else {
      if (await btn.isDisabled()) errors.push('try-on is disabled');
      await p.screenshot({ path: 'shots/tryon.png' });
      await btn.click(); await p.waitForTimeout(300);
      const log = await p.evaluate(() => (localStorage.getItem('spacedream.journal') || '').slice(-1500));
      if (!/she tries on: Silk Whisper|says not now/.test(log)) errors.push('journal: ' + log.slice(0, 300));
    }
    await p.close();
  }
  {
    const p = await open(game(false), 'en');
    if (await p.locator('#screen-interior button', { hasText: 'She tries things on for you' }).count()) errors.push('try-on listed without 18+');
    await p.close();
  }
  {
    const p = await open(game(true), 'uk');
    if (!(await p.locator('#screen-interior button', { hasText: 'Вона приміряє для тебе' }).count())) errors.push('uk: no translated try-on');
    await p.close();
  }
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
