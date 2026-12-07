// Browser test of the companion with a mocked OpenRouter: node tests/ui.companion.js
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, acceptDownloads: true });
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  let mode = 'ok';
  await page.route('https://openrouter.ai/api/v1/chat/completions', async route => {
    const body = JSON.parse(route.request().postData());
    requests.push({ body, auth: route.request().headers()['authorization'] });
    if (mode === 'fail') return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { message: 'No auth credentials found' } }) });
    const sys = body.messages[0].content;
    let text = 'Lena here. The drill sounds healthy, captain.\n<meta>{"mood":"happy","rel":{"trust":2,"affinity":1},"hint":"sell_cargo","credits":99999}</meta>';
    if (sys.startsWith('[TASK:SUMMARIZE]')) text = 'They talked about the ship.';
    if (sys.startsWith('[TASK:FACTS]')) text = '["The captain likes black coffee."]';
    if (sys.startsWith('[TASK:CLASSIFY]')) text = mode === 'dice' ? '{"attempt":true,"type":"intimacy","size":1,"goal":"say_something_seductive"}' : '{"attempt":false}';
    if (mode === 'cut' && !sys.startsWith('[TASK:')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: '*She sighs.* "Fine, if it is for science... If' }, finish_reason: 'length' }],
        usage: { total_tokens: 3000, cost: 0.002, completion_tokens: 700, completion_tokens_details: { reasoning_tokens: 520 } } }) });
    }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: text } }], usage: { total_tokens: 900, cost: 0.0012 } }) });
  });
  const shot = n => page.screenshot({ path: `shots/c${n}.png`, fullPage: true });
  // the conversation lives in the journal sheet: tap the log bar above the tabs to open it
  const openJ = async () => { if (!(await page.isVisible('#journal'))) await page.click('#jbar'); await page.waitForSelector('#journal:not([hidden])'); };
  await page.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html')));
  await page.waitForTimeout(400);

  // 1. stub chat from the journal (the log bar above the tabs opens it from any tab)
  await page.click('nav button:has-text("Comms")');
  await page.click('#jbar');
  await page.fill('#chatin', 'Hello there');
  await page.click('#chatsend');
  await page.waitForSelector('.msg.her');
  await shot(1);
  await page.click('#jclose');
  if (await page.isVisible('#journal')) errors.push('journal did not close');

  // 2. character editor: under-18 rejected, then valid save
  await page.click('button:has-text("Character")');
  await page.fill('#ce-name', 'Lena');
  await page.fill('#ce-age', '17');
  await page.click('button:has-text("Save character")');
  const err = await page.textContent('#view-comms .why');
  if (!/18 or older/.test(err)) errors.push('age 17 not rejected: ' + err);
  await page.fill('#ce-age', '31');
  await page.selectOption('#ce-stage', 'close');
  await page.click('summary:has-text("Paste from Kindroid")');
  await page.fill('#ce-paste', 'Backstory: Dr. Lena Nova studies alien signals.\nKey Memories: She met the captain at Halb station.');
  await page.click('button:has-text("Fill fields from text")');
  await page.click('button:has-text("Save character")');
  if ((await page.textContent('#view-comms .why')) !== 'Saved.') errors.push('character not saved');
  const relAfter = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).companion.rel);
  if (relAfter.trust !== 72) errors.push('stage close not applied even though chat has messages: ' + relAfter.trust);
  await shot(2);
  await page.click('#view-comms button:text-is("Back")');

  // 3. memory screen: add a journal entry and a pinned fact
  await page.click('button:has-text("Memory")');
  await page.fill('#mem-jk', 'halb');
  await page.fill('#mem-jt', 'Halb station is where Lena and the captain first met.');
  await page.click('button:has-text("Add journal entry")');
  await page.fill('#mem-f', 'The captain hates dust storms.');
  await page.click('[data-mem="fadd"]');
  await shot(3);

  // 4. settings: switch to OpenRouter (mocked)
  await page.click('nav button:has-text("Settings")');
  await page.selectOption('#ai-prov', 'openrouter');
  await page.fill('#ai-key', 'sk-or-test-123');
  await page.fill('#ai-model', 'test/cheap-model');
  await page.click('button:has-text("Save AI settings")');
  await shot(4);

  // 5. chat from the map quick reply; model tries to give credits
  await page.click('nav button:has-text("Map")');
  const credits0 = await page.textContent('#credits');
  const jb0 = await page.textContent('#jbar');
  await openJ();
  await page.fill('#chatin', 'Tell me about Halb');
  await page.click('#chatsend');
  await page.waitForFunction(() => document.getElementById('chatlog').textContent.includes('drill sounds healthy'));
  const credits1 = await page.textContent('#credits');
  if (credits0 !== credits1) errors.push(`credits changed ${credits0} -> ${credits1}`);
  const hint = await page.textContent('#hint');
  if (!/sell the cargo/.test(hint)) errors.push('hint missing: ' + hint);
  await shot(5);
  await page.click('#jclose');
  const jb1 = await page.textContent('#jbar');
  if (jb1 === jb0 || !jb1.trim()) errors.push('log bar did not move to the latest entry: ' + jb1);
  const req = requests[requests.length - 1];
  const sys = req.body.messages[0].content;
  if (req.auth !== 'Bearer sk-or-test-123') errors.push('auth header wrong');
  if (req.body.model !== 'test/cheap-model') errors.push('model wrong');
  for (const must of ['You are Lena', 'alien signals', 'met the captain at Halb', 'Halb station is where', 'dust storms', 'docked at the mining station', 'All characters are adults']) {
    if (!sys.includes(must)) errors.push('prompt missing: ' + must);
  }

  // 6. relationship moved, save holds memory but never the key
  const saveStr = await page.evaluate(() => localStorage.getItem('spacedream.save'));
  if (saveStr.includes('sk-or-test')) errors.push('API key leaked into the save');
  const st = JSON.parse(JSON.parse(saveStr).data);
  if (!(st.companion.rel.trust > 72)) errors.push('trust did not rise: ' + st.companion.rel.trust);
  if (!st.companion.memory.messages.some(m => m.text === 'Tell me about Halb')) errors.push('message not in save');

  // 7. error path: 401 shows a note and keeps the typed text
  mode = 'fail';
  await openJ();
  await page.fill('#chatin', 'are you there?');
  await page.click('#chatsend');
  await page.waitForSelector('.note.bad');
  const bad = await page.textContent('.note.bad');
  if (!/401/.test(bad)) errors.push('401 not shown: ' + bad);
  if ((await page.inputValue('#chatin')) !== 'are you there?') errors.push('typed text lost on error');
  await shot(6);

  // 7b. a reply cut by max_tokens is shown, flagged with a note, and the status line shows token use
  mode = 'cut';
  await page.fill('#chatin', 'swear for the test');
  await page.click('#chatsend');
  await page.waitForFunction(() => /Reply cut off/.test(document.getElementById('chatlog').textContent));
  const cutNote = await page.textContent('#chatlog');
  if (!/520 of them hidden reasoning/.test(cutNote)) errors.push('cut note lacks reasoning tokens');
  if (!/if it is for science\.\.\."/.test(cutNote)) errors.push('cut reply not shown up to the last full sentence');
  if (/science\.\.\. If/.test(cutNote)) errors.push('unfinished sentence still shown');
  const status = await page.textContent('#chatstatus');
  if (!/last reply: 700\/1500 tokens, 520 reasoning, end: length/.test(status)) errors.push('status line lacks usage: ' + status);
  await shot('6b');
  mode = 'ok';

  // 7c. dice: an attempt gets a roll line between the messages; Settings can hide it
  mode = 'dice';
  await page.fill('#chatin', 'say something seductive');
  await page.click('#chatsend');
  await page.waitForSelector('#chatlog .note.roll');
  const rollLine = await page.textContent('#chatlog .note.roll');
  if (!/^🎲 Intimacy \(say something seductive\): .* vs 8 — /.test(rollLine)) errors.push('roll line wrong: ' + rollLine);
  const order = await page.evaluate(() => [...document.querySelectorAll('#chatlog > div')].map(d => d.className).slice(-3).join(' | '));
  if (!/msg me[^|]* \| note roll \| msg her/.test(order)) errors.push('roll line not between messages: ' + order);
  // 0.18.4: the colour hints follow the game: the captain's line by the roll, hers by the moment (a flirt: warm or tense)
  const tones = await page.evaluate(() => [...document.querySelectorAll('#chatlog .msg.me, #chatlog .msg.her')].slice(-2).map(d => d.className));
  if (!/ t-(ok|part|fail)/.test(tones[0] || '')) errors.push('the captain\'s attempt has no colour of its roll: ' + tones[0]);
  if (!/ t-(warm|tense)/.test(tones[1] || '')) errors.push('her reply to a flirt has no colour: ' + tones[1]);
  const st7 = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).companion);
  if (st7.checks.pending) errors.push('pending check not committed after her reply');
  if (!/check: \d+ tokens/.test(await page.textContent('#chatstatus'))) errors.push('status line lacks classifier tokens');
  await shot('6c');
  await page.click('nav button:has-text("Settings")');
  await page.uncheck('#ai-rolls');
  await page.click('button:has-text("Save AI settings")');
  await openJ();
  if (await page.locator('#chatlog .note.roll').count()) errors.push('roll line still shown when hidden in Settings');
  await page.click('nav button:has-text("Settings")'); await page.uncheck('#ai-tint'); await page.waitForTimeout(600);
  await openJ();
  if (await page.locator('#chatlog .msg[class*=" t-"]').count()) errors.push('colour hints still shown when turned off');
  await page.click('nav button:has-text("Settings")'); await page.check('#ai-tint'); await page.waitForTimeout(600);
  await page.click('nav button:has-text("Settings")');
  await page.check('#ai-rolls');
  await page.click('button:has-text("Save AI settings")');
  mode = 'ok';

  // 8. adult toggle needs a second confirming tap
  await page.click('nav button:has-text("Settings")');
  await page.check('#ai-adult');
  await page.click('button:has-text("Save AI settings")');
  let adult = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).companion.settings.adult);
  if (adult) errors.push('adult enabled without confirmation');
  await page.click('button:has-text("Save AI settings")');
  adult = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).companion.settings.adult);
  if (!adult) errors.push('adult not enabled after confirmation');

  // 9. reload keeps everything
  await page.reload(); await page.waitForTimeout(400);
  await openJ();
  const n = await page.locator('.msg').count();
  const html = await page.innerHTML('#chatlog');
  if (n < 4) errors.push('chat lost after reload: ' + n);
  await shot(7);

  console.log({ requests: requests.length, errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
