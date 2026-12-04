// Browser test of her pictures through KoboldCpp on the player's PC (0.13.3): node tests/ui.kobold.js
// KoboldCpp is mocked (/sdapi/v1/txt2img, /sdapi/v1/sd-models). Settings → Companion AI: «Her pictures» = KoboldCpp shows its
// address and model preset (no OpenRouter key field while the text runs on the stub), «Check the image model» names the model.
// «Make 4 variants» sends four requests one after another (no reference, the negative prompt), costs nothing; a picked
// variant is hers. Her jacket is drawn with her reference (extra_images). A plain model draws no outfits and says why.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
function game(preset, jacket) {
  const s = SD.newGame(5);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  Object.assign(s.companion.settings, { provider: 'stub', picProvider: 'kobold', picUrl: 'http://localhost:5001', picPreset: preset, dailyLimit: 0 });
  SD.setStartStage(s, 'friends');
  if (jacket) {
    const it = SD.addItem(s, 'craft.top', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'Teal flight jacket', tags: SD.CRAFT.cats.top.tags.concat(['handmade']), named: true, looks: 'a teal flight jacket' });
    s.wardrobe.her.top = it.id;
  }
  return s;
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [], bodies = [];
  let inflight = 0, maxInflight = 0;
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const ctxFor = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route('http://localhost:5001/sdapi/v1/txt2img', async route => {
      inflight++; maxInflight = Math.max(maxInflight, inflight);
      bodies.push(JSON.parse(route.request().postData()));
      await new Promise(r => setTimeout(r, 150));
      inflight--;
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ images: [PNG], parameters: {}, info: '' }) });
    });
    await ctx.route('http://localhost:5001/sdapi/v1/sd-models', route => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([{ title: 'flux1-kontext-dev-Q4_K_S', model_name: 'flux1-kontext-dev-Q4_K_S' }]) }));
    return ctx;
  };
  const open = async (ctx, s, avOpen) => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await p.addInitScript(([v, o]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); if (o) localStorage.setItem('spacedream.avatar', JSON.stringify({ side: 'left', y: 0.36, open: true })); sessionStorage.setItem('seeded', '1'); } }, [SD.serialize(s), avOpen]);
    await p.goto(url); await p.waitForTimeout(700);
    return p;
  };

  // 1. settings + four variants
  let ctx = await ctxFor();
  let p = await open(ctx, game('kontext'));
  await p.click('nav button[data-view="settings"]'); await p.waitForTimeout(200);
  if (await p.inputValue('#ai-pprov') !== 'kobold') errors.push('Her pictures is not KoboldCpp');
  if (!(await p.locator('#ai-pkb').isVisible())) errors.push('no KoboldCpp picture fields');
  if (await p.locator('#ai-keyw').isVisible()) errors.push('the OpenRouter key field shows with nothing on OpenRouter');
  if (await p.locator('#ai-por').isVisible()) errors.push('the OpenRouter picture model shows for KoboldCpp');
  await p.locator('#ai-pkb button', { hasText: /^Check the image model/ }).click(); await p.waitForTimeout(300);
  if (!/flux1-kontext-dev/.test(await p.locator('#view-settings').innerText())) errors.push('the check did not name the model');
  await p.locator('#ai-pkb').scrollIntoViewIfNeeded();
  await p.screenshot({ path: 'shots/kobold1.png' });
  await p.selectOption('#ai-pprov', 'openrouter'); await p.waitForTimeout(100);
  if (!(await p.locator('#ai-keyw').isVisible()) || !(await p.locator('#ai-por').isVisible()) || await p.locator('#ai-pkb').isVisible()) errors.push('switching to OpenRouter did not swap the fields');
  await p.selectOption('#ai-pprov', 'kobold'); await p.waitForTimeout(100);
  await p.click('nav button[data-view="comms"]'); await p.waitForTimeout(150);
  await p.locator('#view-comms button', { hasText: /^Character/ }).first().click(); await p.waitForTimeout(300);
  if (!/free/.test(await p.locator('#picbox').innerText())) errors.push('the button does not say it is free');
  await p.locator('#picbox button', { hasText: /^Make 4 variants/ }).click();
  await p.waitForTimeout(250);
  if (!/Drawing \d of 4 on your PC/.test(await p.locator('#picbox').innerText())) errors.push('no progress line');
  await p.waitForSelector('#picbox .vgrid .v img', { timeout: 8000 }).catch(() => errors.push('no variants shown'));
  await p.waitForTimeout(300);
  if (bodies.length !== 4) errors.push('expected 4 requests, got ' + bodies.length);
  if (maxInflight > 1) errors.push('requests ran at once: ' + maxInflight);
  const b = bodies[0] || {};
  if (b.extra_images) errors.push('the variants sent a reference');
  if (!/adult woman, 29 years old/.test(b.prompt || '') || !/nudity/.test(b.negative_prompt || '')) errors.push('prompt: ' + JSON.stringify(b).slice(0, 200));
  if (!(b.cfg_scale === 1 && b.distilled_guidance === 2.5)) errors.push('not the Kontext preset: ' + b.cfg_scale);
  const spend = await p.evaluate(() => JSON.parse(localStorage.getItem('spacedream.spend') || '{}'));
  if (spend.by && spend.by.picture) errors.push('KoboldCpp pictures were counted as spending');
  await p.locator('#picbox .vgrid .v').nth(1).click(); await p.waitForTimeout(150);
  await p.locator('#picbox button', { hasText: /^Pick this one/ }).click(); await p.waitForTimeout(400);
  const kind = await p.evaluate(() => { const i = document.querySelector('#avatar img'); return i && i.src.length < 20000 ? 'picked' : 'other'; });
  if (kind !== 'picked') errors.push('the picked variant is not hers');
  await ctx.close();

  // 2. her jacket with Kontext: drawn from her reference
  ctx = await ctxFor(); const n0 = bodies.length;
  p = await open(ctx, game('kontext', true), true); await p.waitForTimeout(800);
  if (bodies.length !== n0 + 1) errors.push('the outfit: expected 1 request, got ' + (bodies.length - n0));
  const o = bodies[n0] || {};
  if (!(o.extra_images && o.extra_images.length === 1 && /^data:image/.test(o.extra_images[0]))) errors.push('the outfit has no reference');
  if (!/Now she wears: a teal flight jacket/.test(o.prompt || '')) errors.push('outfit prompt: ' + (o.prompt || '').slice(0, 200));
  await ctx.close();

  // 3. a plain model: no outfit, and the window says why
  ctx = await ctxFor(); const n1 = bodies.length;
  p = await open(ctx, game('plain', true), true); await p.waitForTimeout(600);
  if (bodies.length !== n1) errors.push('a plain model drew an outfit');
  if (!/does not take a reference/.test(await p.locator('#avatarx').innerText())) errors.push('no reason for a plain model');
  await ctx.close();

  console.log({ errors, requests: bodies.length });
  await browser.close();
  if (errors.length) process.exit(1);
})();
