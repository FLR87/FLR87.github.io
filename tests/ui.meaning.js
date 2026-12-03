// Browser test of the meaning layer (shop, gift, reaction, rest, crew card): node tests/ui.meaning.js
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errors = [], prompts = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.route('https://openrouter.ai/api/v1/chat/completions', route => {
    const body = JSON.parse(route.request().postData());
    prompts.push(body.messages[0].content);
    page.evaluate(n => { window.__calls = n; }, prompts.length).catch(() => {});
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: '*She turns the coffee bag in her hands.* "Real beans? You remembered."\n<meta>{"mood":"happy","rel":{"affinity":1},"hint":null}</meta>' } }], usage: { cost: 0.0005 } }) });
  });
  await page.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html')));
  await page.waitForTimeout(400);
  await page.click('nav button:has-text("Settings")');
  await page.selectOption('#ai-prov', 'openrouter');
  await page.fill('#ai-key', 'sk-or-x'); await page.fill('#ai-model', 'm/x');
  await page.click('button:has-text("Save AI settings")');

  // shop: buy coffee (25 cr)
  await page.click('nav button:has-text("Map")');
  await page.click('button:has-text("Shop")');
  await page.click('button:has-text("Real coffee beans")');
  const cr = await page.textContent('#credits');
  if (cr !== '75 cr') errors.push('coffee did not cost 25: ' + cr);
  await page.screenshot({ path: 'shots/m1-shop.png', fullPage: true });

  // give it from comms -> forced reaction from the model
  await page.click('nav button:has-text("Comms")');
  const e0 = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).companion.cond.energy);
  await page.click('[data-give="coffee"]');
  await page.click('#jbar');
  await page.waitForFunction(() => document.getElementById('chatlog').innerText.includes('You remembered'));
  await page.click('#jclose');
  const st = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));
  if (!(st.companion.cond.energy > e0)) errors.push('coffee did not raise energy');
  if (st.items.some(x => x.def === 'gift.coffee' && x.owner === 'captain')) errors.push('coffee still in locker');
  const sys = prompts[prompts.length - 1];
  if (!/gave you a gift: Real coffee beans/.test(sys)) errors.push('gift event not in prompt');
  if (!/Your own condition: energy \d+%/.test(sys)) errors.push('condition not in prompt');
  await page.screenshot({ path: 'shots/m2-gift.png', fullPage: true });

  // two quick gifts in a row: the second reaction must be queued, not dropped
  await page.click('nav button:has-text("Map")');
  if (!(await page.isVisible('button:has-text("Station snacks")'))) await page.click('button:has-text("Shop")');
  await page.click('button:has-text("Station snacks")');
  await page.click('button:has-text("Station snacks")');
  await page.click('nav button:has-text("Comms")');
  const before = prompts.length;
  await page.click('[data-give="snacks"]');
  await page.click('[data-give="snacks"]');
  await page.waitForFunction(n => window.__calls >= n, before + 2, { timeout: 8000 }).catch(() => {});
  if (prompts.length < before + 2) errors.push(`second gift got no reaction (${prompts.length - before} calls)`);

  // rest
  await page.click('nav button:has-text("Map")');
  await page.click('button:has-text("Rest in quarters")');
  await page.waitForSelector('text=Resting in the station quarters');
  await page.waitForSelector('button:has-text("Sell cargo")', { timeout: 30000 });
  const restPrice = await page.evaluate(() => SD.REST.price);
  if ((await page.textContent('#credits')) !== (55 - restPrice) + ' cr') errors.push(`rest did not cost ${restPrice}: ` + await page.textContent('#credits'));

  // docked after the rest: oxygen must be full
  const o2 = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).ship.o2);
  if (o2 !== 100) errors.push('oxygen not full while docked: ' + o2);

  // crew card on the ship tab
  await page.click('nav button:has-text("Ship")');
  const crew = await page.innerText('#view-ship');
  if (!/Crew · Lyra/.test(crew) || !/Help in the field/.test(crew)) errors.push('crew card missing');
  await page.screenshot({ path: 'shots/m3-crew.png', fullPage: true });

  console.log({ calls: prompts.length, errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
