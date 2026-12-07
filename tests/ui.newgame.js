// Browser test: node tests/ui.newgame.js — 0.18.3 the new-game screen: the captain (name, sex, looks), the companion
// (the one you have with a fresh memory, or a ready one with her face), the start (difficulty, stage, the ship's name).
// The game open before goes into the Games list; the AI settings follow; an adult check stops a bad captain text.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const errors = [], url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const s = SD.newGame(21); s.credits = 555; Object.assign(s.companion.settings, { provider: 'kobold', model: 'm/x' });
  s.companion.character = { name: 'Nadia', age: 30, role: 'Pilot', appearance: 'grey overalls', looks: 'short black hair', backstory: 'Flew freighters.', directive: '', example: '', player: 'Player: a quiet captain.', playerSex: 'man', sliders: { sarcasm: 7, openness: 5, jealousy: 2, initiative: 5 }, interests: [] };
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.addInitScript(v => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); sessionStorage.setItem('seeded', '1'); } }, SD.serialize(s));
  await page.goto(url); await page.waitForTimeout(900);
  const saved = async () => SD.deserialize(await page.evaluate(() => localStorage.getItem('spacedream.save')));
  const open = async () => { await page.click('nav button[data-view="settings"]'); await page.waitForTimeout(150); await page.click('button:has-text("Start new game")'); await page.waitForTimeout(200); };
  const next = () => page.click('#newgame [data-ng="next"]');
  // 1) ✕ cancels: nothing changes
  await open();
  if (!(await page.locator('#newgame .ngw').isVisible())) errors.push('the new-game screen did not open');
  await page.click('#newgame [data-ng="close"]'); await page.waitForTimeout(150);
  if (await page.locator('#newgame .ngw').count() || (await saved()).credits !== 555) errors.push('✕ did not just close the screen');
  // 2) a bad captain text stops on the first step
  await open();
  await page.fill('#ng-looks', 'a 15 year old boy');
  await next(); await page.waitForTimeout(100);
  if (!(await page.locator('#newgame .ngerr').count()) || !(await page.locator('#ng-name').count())) errors.push('a minor captain was let through');
  // 3) the captain, a ready companion, the start
  await page.fill('#ng-looks', 'Tall, short dark hair.'); await page.fill('#ng-name', 'Andriy');
  await page.click('#newgame [data-ng="sex"][data-v="woman"]');
  await next(); await page.click('#newgame [data-ng="comp"][data-p="zoya"]'); await next();
  await page.click('#newgame [data-ng="diff"][data-v="hard"]'); await page.click('#newgame [data-ng="stage"][data-v="friends"]'); await page.fill('#ng-ship', 'Swallow');
  if (!/Andriy · Zoya · friends · Hard · «Swallow»/.test(await page.locator('#newgame .ngsum').innerText())) errors.push('the summary is wrong: ' + await page.locator('#newgame .ngsum').innerText());
  await next(); await page.waitForTimeout(700);
  let g = await saved(); const c = g.companion.character;
  if (c.name !== 'Zoya' || c.playerName !== 'Andriy' || c.playerSex !== 'woman' || c.playerLooks !== 'Tall, short dark hair.') errors.push('the new character is wrong: ' + JSON.stringify({ n: c.name, p: c.playerName, s: c.playerSex }));
  if (/a quiet captain/.test(c.player) === false) errors.push('the captain\'s own «who you are» was replaced: ' + c.player);
  if (g.ship.name !== 'Swallow' || g.difficulty !== 'hard' || g.companion.stage !== 'friends') errors.push('the start is wrong: ' + JSON.stringify([g.ship.name, g.difficulty, g.companion.stage]));
  if (g.credits !== 100 || g.companion.memory.messages.length > 3) errors.push('not a fresh game');
  if (g.companion.settings.provider !== 'kobold') errors.push('the AI settings did not follow');
  if (!/^preset-zoya-/.test(String(c.face || ''))) errors.push('Zoya did not bring her face: ' + c.face);
  if (!(g.companion.memory.keyMemories || '').length) errors.push('Zoya came without her key memories');
  await page.click('nav button[data-view="settings"]'); await page.waitForTimeout(150);
  if (!/555 cr/.test(await page.locator('.slot[data-slot]').innerText())) errors.push('the game before is not in the list');
  // 4) «the one you have now»: the same card, a fresh memory, the default line follows
  await open(); await next(); await page.click('#newgame [data-ng="comp"][data-v="current"]'); await next(); await next(); await page.waitForTimeout(700);
  g = await saved();
  if (g.companion.character.name !== 'Zoya' || g.companion.character.playerName !== 'Andriy' || g.ship.name !== 'Swallow') errors.push('«the one you have now» did not keep her and you: ' + JSON.stringify([g.companion.character.name, g.ship.name]));
  if (g.companion.memory.messages.length > 3) errors.push('«the one you have now» kept the memory');
  await page.screenshot({ path: 'shots/newgame.png' });
  // 5) a fresh browser (Lyra's default «who you are») picks Vera: the default line follows her
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } }), p2 = await ctx2.newPage();
  p2.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await p2.addInitScript(() => localStorage.setItem('spacedream.uilang', 'en'));
  await p2.goto(url); await p2.waitForTimeout(900);
  await p2.click('nav button[data-view="settings"]'); await p2.click('button:has-text("Start new game")');
  await p2.click('#newgame [data-ng="next"]'); await p2.click('#newgame [data-ng="comp"][data-p="vera"]'); await p2.click('#newgame [data-ng="next"]'); await p2.click('#newgame [data-ng="next"]'); await p2.waitForTimeout(600);
  const v = SD.deserialize(await p2.evaluate(() => localStorage.getItem('spacedream.save'))).companion.character;
  if (v.name !== 'Vera' || !/Vera/.test(v.player) || /Lyra/.test(v.player)) errors.push('the default «who you are» did not follow Vera: ' + v.player);
  await ctx2.close();
  console.log({ errors });
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
