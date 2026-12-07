// Browser test of her picture (0.13.1): node tests/ui.picture.js
// OpenRouter's image endpoint is mocked. The default Lyra shows her built-in picture in the bubble and the editor; in
// Comms → Character a red bikini and "Make 4 variants" send four requests (adult, her age, her looks, red), the spend is
// counted as pictures; a tap picks a variant, "Pick this one" makes it hers (the bubble shows it, it is remembered in this
// browser and survives a new page); the archive brings the built-in one back. On the test stub the button only explains.
const { chromium } = require('playwright');
const path = require('path');
const zlib = require('zlib');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

// a tiny valid JPEG-like picture is not needed: a 1×1 PNG is enough for the page (it only shows and shrinks it)
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
function game(provider) {
  const s = SD.newGame(5);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  s.companion.settings.provider = provider; s.companion.settings.model = 'test/model'; s.companion.settings.dailyLimit = 1;
  return s;
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [], bodies = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route('https://openrouter.ai/api/v1/images', async route => {
    bodies.push(JSON.parse(route.request().postData()));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [{ b64_json: PNG }], usage: { cost: 0.018 } }) });
  });
  const open = async (s, seed) => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    if (s) await p.addInitScript(v => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); localStorage.setItem('spacedream.apikey', 'sk-or-test'); sessionStorage.setItem('seeded', '1'); } }, SD.serialize(s));
    await p.goto(url); await p.waitForTimeout(700);
    return p;
  };
  const p = await open(game('openrouter'));
  // the built-in picture is ~36k characters; the mocked 1×1 one, shrunk to a JPEG, is a few hundred
  const bubbleKind = pg => pg.evaluate(() => { const i = document.querySelector('#avatar img'); return !i ? 'none' : i.src.length > 20000 ? 'builtin' : 'picked'; });
  const bubbleSrc = () => bubbleKind(p);
  if (await bubbleSrc() !== 'builtin') errors.push('the default Lyra has no built-in picture in the bubble');
  await p.click('nav button[data-view="comms"]'); await p.waitForTimeout(150);
  await p.locator('#view-comms button', { hasText: /^Character/ }).first().click(); await p.waitForTimeout(300);
  if (!(await p.locator('#picbox .pic .now img').count())) errors.push('the editor does not show her picture');
  if (!/copper-red/.test(await p.inputValue('#ce-looks'))) errors.push('the looks field is empty');
  await p.click('#picbox [data-pc="red"]'); await p.waitForTimeout(100);
  await p.screenshot({ path: 'shots/picture1.png', fullPage: false });
  await p.fill('#pic-top', 'a black sports crop top'); await p.waitForTimeout(100);   // 0.17.9: her own top, the bikini bottoms stay
  await p.locator('#picbox button', { hasText: /^Make 4 variants/ }).click();
  await p.waitForSelector('#picbox .vgrid .v img', { timeout: 5000 }).catch(() => errors.push('no variants shown'));
  await p.waitForTimeout(300);
  if (bodies.length !== 4) errors.push('expected 4 requests, got ' + bodies.length);
  const b = bodies[0] || {};
  if (!/adult woman, 29 years old/.test(b.prompt || '') || !/red bikini/.test(b.prompt || '') || !/copper-red/.test(b.prompt || '')) errors.push('prompt: ' + (b.prompt || '').slice(0, 200));
  if (!/on top a black sports crop top, below simple red bikini bottoms/.test(b.prompt || '')) errors.push('own top not in the prompt');
  if (new Set(bodies.map(x => x.seed)).size !== bodies.length) errors.push('the seeds repeat');
  if (b.model !== C.PIC.model) errors.push('model: ' + b.model);
  const spend = await p.evaluate(() => JSON.parse(localStorage.getItem('spacedream.spend') || '{}'));
  if (!(spend.by && Math.abs(spend.by.picture - 0.072) < 1e-6)) errors.push('spend: ' + JSON.stringify(spend));
  await p.locator('#picbox .vgrid .v').nth(2).click(); await p.waitForTimeout(150);
  await p.screenshot({ path: 'shots/picture2.png', fullPage: true });
  await p.locator('#picbox button', { hasText: /^Pick this one/ }).click(); await p.waitForTimeout(400);
  if (await bubbleSrc() !== 'picked') errors.push('the picked picture is not in the bubble: ' + await bubbleSrc());
  const ref = await p.evaluate(() => localStorage.getItem('spacedream.avatar.ref'));
  if (!ref) errors.push('the picked picture is not remembered');
  const save = await p.evaluate(() => localStorage.getItem('spacedream.save'));
  if (/data:image/.test(save)) errors.push('a picture got into the save');
  // a new page: the picture comes back from the browser store
  const p2 = await open(null);
  if (await bubbleKind(p2) !== 'picked') errors.push('the picture did not survive a new page: ' + await bubbleKind(p2));
  // the archive: the built-in one again
  // 0.13.14: the archive is a list of faces
  if (!/Faces \(2\)/.test(await p.locator('#picbox').innerText())) errors.push('no faces list');
  await p.locator('#picbox .face', { hasText: 'Built-in Lyra' }).click(); await p.waitForTimeout(300);
  if (await bubbleSrc() !== 'builtin') errors.push('the archive did not bring the built-in picture back');
  await p.close(); await p2.close();
  // on the test stub the button only says why
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const q = await ctx2.newPage(); q.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await q.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); }, SD.serialize(game('stub')));
  await q.goto(url); await q.waitForTimeout(600);
  await q.click('nav button[data-view="comms"]'); await q.waitForTimeout(150);
  await q.locator('#view-comms button', { hasText: /^Character/ }).first().click(); await q.waitForTimeout(300);
  const before = bodies.length;
  await q.locator('#picbox button', { hasText: /^Make 4 variants/ }).click(); await q.waitForTimeout(200);
  if (bodies.length !== before) errors.push('the stub sent a picture request');
  if (!/Pictures need OpenRouter/.test(await q.locator('#view-comms').innerText())) errors.push('no reason on the stub');
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
