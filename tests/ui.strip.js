// Browser test of strip Speed (0.12.9): node tests/ui.strip.js
// 18+ on, "close", her cabin open: "Strip Speed" in her cabin; with her yes the Speed screen opens with the stakes
// (what is still on, both sides); "Leave" ends the game and both dress again. Then the Ukrainian screen.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

function game() {
  for (let seed = 1; seed < 300; seed++) {
    const s = SD.newGame(seed);
    s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
    s.companion.settings.adult = true; s.companion.settings.sceneMode = 'short'; s.time = 5000;
    SD.setStartStage(s, 'close'); s.companion.cond = { energy: 90, stress: 5 };
    SD.setInvite(s, 'hers'); SD.followInvite(s);
    const t = SD.deserialize(SD.serialize(s));
    if (SD.startActivity(t, 'strip', false).events[0].type === 'togetherStart') return s;   // her yes, the same roll on the page
  }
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
    const p = await open(game(), 'en');
    const btn = p.locator('#screen-interior .room.here button', { hasText: 'Strip Speed' });
    if (!(await btn.count())) errors.push('no Strip Speed in her cabin');
    else {
      await btn.click(); await p.waitForTimeout(400);
      const txt = await p.locator('#screen-interior').innerText();
      for (const t of ['Strip Speed', '4 left on', 'You: 4 left on', 'Leave', 'ends the game']) if (!txt.includes(t)) errors.push('strip screen: lacks ' + t);
      await p.screenshot({ path: 'shots/strip.png' });
      await p.locator('#screen-interior button', { hasText: 'Leave' }).click(); await p.waitForTimeout(300);
      if (/4 left on/.test(await p.locator('#screen-interior').innerText())) errors.push('Leave did not end the game');
      const saved = await p.evaluate(() => localStorage.getItem('spacedream.save'));
      if (/"strip":\{"hand"/.test(saved)) errors.push('the series is still in the save');
    }
    await p.close();
  }
  {
    const p = await open(game(), 'uk');
    const btn = p.locator('#screen-interior .room.here button', { hasText: '«Спід» на роздягання' });
    if (!(await btn.count())) errors.push('uk: no strip Speed');
    else {
      await btn.click(); await p.waitForTimeout(400);
      const txt = (await p.locator('#screen-interior').innerText()).replace(/Lyra/g, '');
      const left = txt.match(/\b(Strip|Speed|left|on|Leave|ends|game|You|cards)\b/g) || [];
      if (left.length) errors.push('uk strip: English left: ' + [...new Set(left)].join(', '));
      await p.screenshot({ path: 'shots/strip-uk.png' });
    }
    await p.close();
  }
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
