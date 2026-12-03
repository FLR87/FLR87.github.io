// Browser test of her own idea (0.11.5): node tests/ui.idea.js
// She invited the captain to cards: the interior shows "her idea"; "let's play" in the chat (test stub, no AI)
// starts the real card game with no roll, and the journal says why. In Ukrainian.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  const s = SD.newGame(71); s.time = 5000;
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  if (SD.applyCompanionMeta(s, { offer: 'cards' }).offer !== 'cards') throw new Error('the offer was not kept');
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const open = async () => {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'uk-UA' });
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await p.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'uk'); localStorage.setItem('spacedream.save', v); }, SD.serialize(s));
    await p.goto(url); await p.waitForTimeout(400);
    return p;
  };
  const saved = p => p.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));

  // the interior: the card game is marked as her idea
  const a = await open();
  await a.click('nav button[data-view="ship"]'); await a.waitForTimeout(150);
  await a.locator('#view-ship button', { hasText: /^Інтер'єр корабля/ }).click(); await a.waitForTimeout(200);
  const it = await a.textContent('#screen-interior');
  if (!/її ідея: вона з радістю/.test(it)) errors.push('the interior does not mark her idea: ' + it.slice(0, 400));
  await a.screenshot({ path: 'shots/idea-interior.png' });
  await a.close();

  // the chat: "let's play" starts the card game, no roll
  const b = await open();
  await b.click('#jbar'); await b.fill('#chatin', 'Пішли грати в карти'); await b.click('#chatsend');
  await b.waitForFunction(() => document.body.classList.contains('mode-interior') && /Спід|Speed/.test(document.querySelector('#screen-interior').textContent), null, { timeout: 6000 })
    .catch(() => errors.push('the card game did not open'));
  const st = await saved(b);
  if (!st.together || !st.together.speed || !st.together.speed.live) errors.push('no live card game in the save');
  if (st.together && st.together.offer) errors.push('the offer should be used up');
  await b.screenshot({ path: 'shots/idea-speed.png' });
  await b.click('#jbar'); await b.waitForTimeout(200);
  const log = await b.textContent('#chatlog');
  if (!/її власна ідея — без кидка/.test(log)) errors.push('the journal does not say it was her idea: ' + log.slice(-400));
  if (/Request|Прохання/.test(log)) errors.push('a chat roll was made anyway: ' + log.slice(-400));
  await b.screenshot({ path: 'shots/idea-journal.png' });

  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
