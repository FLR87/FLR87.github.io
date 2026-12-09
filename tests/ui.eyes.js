// Browser test of «show her a picture» (0.19.0): node tests/ui.eyes.js
// The test stub reads the picture (her eyes). 📎 in the journal opens the sheet; a file becomes a small picture waiting above the
// reply box; sent with words, the journal shows it with the line, her memory keeps that she saw it, and the album (IndexedDB
// 'shown') keeps the picture and its words. Shown again from the album: no second reading, the album marks it ✓, her memory counts two.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');
function game() {
  const s = SD.newGame(7);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  Object.assign(s.companion.settings, { provider: 'stub', dailyLimit: 0 });
  return s;
}
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [], fails = [];
  const ok = (c, m) => { if (!c) fails.push(m); };
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await p.addInitScript(v => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); sessionStorage.setItem('seeded', '1'); } }, SD.serialize(game()));
    await p.goto(url); await p.waitForTimeout(800);
    await p.click('#jbar'); await p.waitForTimeout(200);
    await p.click('#chatpic'); await p.waitForTimeout(150);
    ok(await p.isVisible('#showsheet .sheet'), 'the sheet opens');
    ok(/Nothing shown yet/.test(await p.textContent('#showsheet')), 'the album starts empty');
    await p.setInputFiles('#showfile', path.join(__dirname, 'fixture-show.jpg')); await p.waitForTimeout(400);
    ok(await p.isHidden('#showsheet .sheet'), 'a picked file closes the sheet');
    ok(await p.isVisible('#showchip img'), 'the picture waits above the reply box');
    await p.fill('#chatin', 'Look what I found'); await p.click('#chatsend'); await p.waitForTimeout(900);
    ok(await p.isVisible('#chatlog .msg.me .shimg img'), 'the journal shows the picture with the line');
    ok(await p.isHidden('#showchip'), 'the waiting picture is gone after sending');
    const shown = await p.evaluate(() => new Promise(r => { const q = indexedDB.open('spacedream-pictures'); q.onsuccess = () => { const g = q.result.transaction('shown').objectStore('shown').getAll(); g.onsuccess = () => r(g.result); }; }));
    ok(shown.length === 1 && /silk/.test(shown[0].desc) && /^data:image\/jpeg/.test(shown[0].src), 'the album keeps the picture and its words');
    const saved = await p.evaluate(() => localStorage.getItem('spacedream.save'));
    ok(/showed me a picture/.test(saved) && /shown/.test(saved), 'her memory keeps that she saw it');
    ok(!/data:image/.test(saved), 'the picture never goes into the save');
    // again, from the album
    await p.click('#chatpic'); await p.waitForTimeout(150);
    ok(await p.isVisible('#showsheet .sht b'), 'the album marks it as seen in this game');
    await p.click('#showsheet .sht'); await p.waitForTimeout(100);
    await p.screenshot({ path: path.join(__dirname, '../shots/ui-eyes-album.png') });
    await p.click('#showsheet [data-sh="use"]'); await p.waitForTimeout(100);
    await p.click('#chatsend'); await p.waitForTimeout(900);
    const saved2 = await p.evaluate(() => localStorage.getItem('spacedream.save'));
    ok(/\\?"n\\?":2/.test(saved2), 'shown twice: her memory counts two');
    ok((await p.$$('#chatlog .msg.me .shimg img')).length === 2, 'both lines show the picture');
    await p.screenshot({ path: path.join(__dirname, '../shots/ui-eyes.png') });
    await ctx.close();
  } catch (e) { fails.push('crash: ' + e.message); }
  await browser.close();
  for (const e of errors) fails.push(e);
  if (fails.length) { console.log('FAIL\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('ui.eyes: ok');
})();
