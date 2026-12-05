// Browser test of her outfit picture (0.13.2): node tests/ui.outfit.js
// OpenRouter's image endpoint is mocked. The default Lyra in her usual clothes shows the built-in usual picture with no
// request. Wearing a jacket she made, her open window sends one request (her reference + the jacket's words), shows the
// drawn picture and keeps it: a new page shows it with no new request. With only an explicit thing on, nothing is drawn.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
function game(wear) {
  const s = SD.newGame(5);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  s.companion.settings.provider = 'openrouter'; s.companion.settings.model = 'test/model'; s.companion.settings.dailyLimit = 1;
  SD.setStartStage(s, 'friends');
  if (wear === 'jacket') {
    const it = SD.addItem(s, 'craft.top', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'Teal flight jacket', tags: SD.CRAFT.cats.top.tags.concat(['handmade']), named: true, looks: 'a teal flight jacket' });
    s.wardrobe.her.top = it.id;
  }
  if (wear === 'lace') {
    const it = SD.addItem(s, 'craft.lingerie', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 40, name: 'Silk Whisper', tags: SD.CRAFT.cats.lingerie.tags.concat(['handmade']), named: true });
    s.wardrobe.her.underwear = it.id;
  }
  return s;
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [], bodies = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const run = async (wear, check) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route('https://openrouter.ai/api/v1/images', async route => {
      bodies.push(JSON.parse(route.request().postData()));
      await new Promise(r => setTimeout(r, 1500));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [{ b64_json: PNG }], usage: { cost: 0.018 } }) });
    });
    const open = async () => {
      const p = await ctx.newPage();
      p.on('pageerror', e => errors.push('pageerror: ' + e.message));
      await p.addInitScript(v => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); localStorage.setItem('spacedream.apikey', 'sk-or-test'); localStorage.setItem('spacedream.avatar', JSON.stringify({ side: 'left', y: 0.36, open: true })); sessionStorage.setItem('seeded', '1'); } }, SD.serialize(game(wear)));
      await p.goto(url); await p.waitForTimeout(700);
      return p;
    };
    await check(open);
    await ctx.close();
  };
  const imgLen = p => p.evaluate(() => { const i = document.querySelector('#avatarx img'); return i ? i.src.length : 0; });
  const builtinUsual = n => n > 20000;

  // 1. her usual clothes: the built-in usual picture, no request
  await run(null, async open => {
    const p = await open();
    if (!builtinUsual(await imgLen(p))) errors.push('the usual look is not the built-in usual picture');
    if (bodies.length) errors.push('the usual look sent a request');
    await p.screenshot({ path: 'shots/outfit1.png' });
  });
  // 2. a jacket: one request, drawn, kept for a new page
  await run('jacket', async open => {
    const p = await open();
    await p.waitForTimeout(100);
    if (!/Drawing her outfit/.test(await p.locator('#avatarx').innerText())) errors.push('no "drawing" line while it draws');
    await p.waitForTimeout(2000);
    if (bodies.length !== 1) errors.push('expected 1 request, got ' + bodies.length);
    const b = bodies[0] || {};
    if (!/Now she wears: a teal flight jacket \(outer layer\)/.test(b.prompt || '')) errors.push('prompt: ' + (b.prompt || '').slice(0, 300));
    if (!(b.input_references && b.input_references.length === 1)) errors.push('no reference sent');
    const n = await imgLen(p);
    if (!(n > 0 && n < 20000)) errors.push('the drawn picture is not shown: ' + n);
    if (/Drawing her outfit/.test(await p.locator('#avatarx').innerText())) errors.push('still "drawing"');
    if (!(await p.locator('#avatarx button[data-av="redraw"]').count())) errors.push('no redraw button');
    await p.screenshot({ path: 'shots/outfit2.png' });
    const q = await open(); await q.waitForTimeout(500);
    if (bodies.length !== 1) errors.push('a new page drew it again: ' + bodies.length);
    const m = await imgLen(q);
    if (!(m > 0 && m < 20000)) errors.push('the kept picture is not shown on a new page: ' + m);
  });
  // 3. only an explicit thing on (0.13.6): drawn as its modest stand-in, never as it is
  const before = bodies.length;
  await run('lace', async open => {
    const p = await open(); await p.waitForTimeout(2600);
    const b = bodies[before] || {};
    if (bodies.length !== before + 1) errors.push('the stand-in was not drawn: ' + (bodies.length - before));
    if (!/Now she wears: a simple bikini \(swimwear\)/.test(b.prompt || '') || /Silk/.test(b.prompt || '')) errors.push('stand-in prompt: ' + (b.prompt || '').slice(0, 200));
    if (!/No shoes: barefoot/.test(b.prompt || '')) errors.push('nothing on her feet is not barefoot');
  });
  console.log({ errors, requests: bodies.length });
  await browser.close();
  if (errors.length) process.exit(1);
})();
