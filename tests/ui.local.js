// Browser test of the companion's AI on the player's PC (0.15.1): node tests/ui.local.js
// LM Studio is mocked (/v1/models, /v1/chat/completions on localhost:1234, CORS on, a token required).
// Settings → Companion AI → «Your PC»: the program list sets the address and its CORS hint; without the token the check says
// it asks for one; with it the models load; saved, a chat line goes to LM Studio with the chosen model and the token, and her
// answer comes back without the model's thoughts. The token is kept on the device, never in the save.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [], chats = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const s = SD.newGame(7);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const authed = r => r.headers().authorization === 'Bearer sekret';
  await ctx.route('http://localhost:1234/v1/models', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (!authed(route.request())) return route.fulfill({ status: 401, headers: cors, contentType: 'application/json', body: '{"error":"unauthorized"}' });
    route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ data: [{ id: 'mistral-nemo-12b' }, { id: 'mistral-small-24b' }] }) });
  });
  await ctx.route('http://localhost:1234/v1/chat/completions', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (!authed(route.request())) return route.fulfill({ status: 401, headers: cors, body: '{}' });
    const b = JSON.parse(route.request().postData()); chats.push(b);
    route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: '<think>be warm</think>*Lyra looks up from the console.* "Local and warm, captain."' }, finish_reason: 'stop' }], usage: { total_tokens: 50 } }) });
  });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await p.addInitScript(v => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); sessionStorage.setItem('seeded', '1'); } }, SD.serialize(s));
  await p.goto(url); await p.waitForTimeout(700);
  await p.click('nav button[data-view="settings"]'); await p.waitForTimeout(200);
  await p.selectOption('#ai-prov', 'kobold'); await p.waitForTimeout(100);
  if (!(await p.locator('#ai-kb').isVisible())) errors.push('no PC fields');
  await p.selectOption('#ai-lapp', 'lmstudio'); await p.waitForTimeout(100);
  if (await p.inputValue('#ai-url') !== 'http://localhost:1234') errors.push('the address did not follow the program: ' + await p.inputValue('#ai-url'));
  if (!/Enable CORS/.test(await p.textContent('#ai-lhint'))) errors.push('no CORS hint for LM Studio');
  await p.locator('#ai-kb button', { hasText: /^Check and load models/ }).click(); await p.waitForTimeout(300);
  if (!/asks for an API token/.test(await p.locator('#view-settings').innerText())) errors.push('no token message');
  await p.fill('#ai-ltok', 'sekret');
  await p.locator('#ai-kb button', { hasText: /^Check and load models/ }).click(); await p.waitForTimeout(300);
  if (!/LM Studio answers\. Models: mistral-nemo-12b, mistral-small-24b/.test(await p.locator('#view-settings').innerText())) errors.push('models not listed');
  await p.fill('#ai-lmodel', 'mistral-small-24b');
  await p.screenshot({ path: 'shots/local-settings.png', fullPage: true });
  await p.locator('button', { hasText: /^Save AI settings/ }).click(); await p.waitForTimeout(200);
  await p.locator('button', { hasText: /^Test connection/ }).click(); await p.waitForTimeout(400);
  if (!/Connected/.test(await p.locator('#view-settings').innerText())) errors.push('test connection failed: ' + (await p.locator('#view-settings').innerText()).slice(-300));
  const save = await p.evaluate(() => localStorage.getItem('spacedream.save'));
  if (/sekret/.test(save)) errors.push('the token went into the save');
  const st = JSON.parse(JSON.parse(save).data).companion.settings;
  if (st.provider !== 'kobold' || st.localApp !== 'lmstudio' || st.localModel !== 'mistral-small-24b') errors.push('settings not saved: ' + JSON.stringify(st));
  chats.length = 0;
  await p.click('#jbar'); await p.waitForSelector('#journal:not([hidden])');
  await p.fill('#chatin', 'Hello there'); await p.click('#chatsend'); await p.waitForTimeout(1200);
  const log = await p.textContent('#chatlog');
  if (!/Local and warm, captain/.test(log)) errors.push('her answer is not in the journal: ' + log.slice(-300));
  if (/be warm/.test(log)) errors.push('the model\'s thoughts reached the journal');
  if (!chats.length || !chats.every(b => b.model === 'mistral-small-24b')) errors.push('the chosen model was not used: ' + chats.map(b => b.model));
  await p.screenshot({ path: 'shots/local-chat.png' });
  console.log({ calls: chats.length, errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
