// Browser test of a photo of the moment (0.13.20): node tests/ui.photo.js
// ComfyUI is mocked. 📷 in the journal opens the sheet (size, Solo / Pair, «Show in the chat», «Allow 18+» only with 18+ on
// a local model); «Take the photo» puts a waiting preview into the chat, then the photo with the stub's caption; the prompt
// has the size, her jacket from the game, the captain in Pair, and keeps her dressed. The preview opens full screen and
// closes; the gallery lists it; delete asks twice. With 18+ and the toggle her lingerie is drawn as is (the 18+ LoRA joins).
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
const NODES = {
  UnetLoaderGGUF: { unet_name: ['Qwen-Image-Edit-2509-Q4_K_M.gguf'] }, VAELoader: { vae_name: ['qwen_image_vae.safetensors'] },
  CLIPLoader: { clip_name: ['qwen_2.5_vl_7b_fp8_scaled.safetensors'] }, TextEncodeQwenImageEditPlus: { prompt: 'STRING' },
  LoraLoaderModelOnly: { lora_name: ['Qwen-Image-Edit-2509-Lightning-8steps-V1.0-bf16.safetensors', 'qwen-image-edit-plus-nsfw-lora.safetensors'] }, CFGNorm: { strength: 'FLOAT' },
};
function game(adult) {
  const s = SD.newGame(5);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  s.companion.character.playerLooks = 'Tall, short grey hair, a scar on the chin.';
  Object.assign(s.companion.settings, { provider: 'stub', picProvider: 'comfy', comfyUrl: 'http://127.0.0.1:8188', dailyLimit: 0, adult: !!adult });
  SD.setStartStage(s, 'friends');
  const it = SD.addItem(s, 'craft.top', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'Teal flight jacket', tags: SD.CRAFT.cats.top.tags.concat(['handmade']), named: true, looks: 'a teal flight jacket' });
  s.wardrobe.her.top = it.id;
  if (adult) {
    const l = SD.addItem(s, 'craft.lingerie', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 40, name: 'Silk Whisper', looks: 'black silk lingerie', tags: SD.CRAFT.cats.lingerie.tags.concat(['handmade']), named: true });
    s.wardrobe.her.underwear = l.id;
  }
  return s;
}
const posText = g => (g.pos && g.pos.inputs.prompt) || '', negText = g => (g.neg && g.neg.inputs.prompt) || '';

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [], prompts = [];
  let n = 0;
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const H = { 'access-control-allow-origin': '*' };
  const ctxFor = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route(/http:\/\/127\.0\.0\.1:8188\/.*/, async route => {
      const u = new URL(route.request().url()), p = u.pathname;
      const json = b => route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify(b) });
      if (p.startsWith('/object_info/')) { const k = p.slice(13), nd = NODES[k]; return json(nd ? { [k]: { input: { required: Object.fromEntries(Object.entries(nd).map(([a, v]) => [a, [v]])) } } } : {}); }
      if (p === '/upload/image') return json({ name: 'spacedream-ref.jpg', subfolder: '', type: 'input' });
      if (p === '/prompt') { prompts.push(JSON.parse(route.request().postData()).prompt); await new Promise(ok => setTimeout(ok, 400)); return json({ prompt_id: 'id' + (++n), number: n }); }
      if (p.startsWith('/history/')) { const id = p.slice(9); return json({ [id]: { status: { status_str: 'success', completed: true }, outputs: { save: { images: [{ filename: id + '.png', subfolder: '', type: 'output' }] } } } }); }
      if (p === '/view') return route.fulfill({ status: 200, contentType: 'image/png', headers: H, body: PNG });
      return route.fulfill({ status: 404, headers: H, body: '' });
    });
    return ctx;
  };
  const open = async (ctx, s) => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    if (s) await p.addInitScript(v => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); sessionStorage.setItem('seeded', '1'); } }, SD.serialize(s));
    await p.goto(url); await p.waitForTimeout(800);
    await p.click('#jbar'); await p.waitForTimeout(200);
    return p;
  };
  const photosIn = p => p.evaluate(() => new Promise(ok => { const r = indexedDB.open('spacedream-pictures'); r.onsuccess = () => { const g = r.result.transaction('photos').objectStore('photos').getAll(); g.onsuccess = () => ok(g.result.length); }; }));

  // plain: 3:2, Pair
  let ctx = await ctxFor();
  let p = await open(ctx, game(false));
  await p.click('#chatcam'); await p.waitForTimeout(200);
  if (!(await p.locator('#photosheet .sheet').isVisible())) errors.push('the sheet did not open');
  if (await p.locator('#photosheet [data-pht="adult"]').count()) errors.push('«Allow 18+» shows with 18+ off');
  await p.screenshot({ path: 'shots/photo1.png' });
  await p.click('#photosheet [data-phs="3:2"]'); await p.click('#photosheet [data-phm="pair"]');
  await p.click('#photosheet [data-ph="take"]'); await p.waitForTimeout(150);
  if (await p.locator('#photosheet .sheet').count()) errors.push('the sheet did not close on «Take the photo»');
  if (!(await p.locator('#chatlog .msg.photo.wait').count())) errors.push('no waiting preview in the chat');
  await p.waitForSelector('#chatlog .msg.photo:not(.wait) img', { timeout: 15000 }).catch(() => errors.push('no photo in the chat'));
  const g = prompts[0] || {};
  if (!(g.lat && g.lat.inputs.width === 1248 && g.lat.inputs.height === 832)) errors.push('3:2 is not 1248×832: ' + JSON.stringify(g.lat && g.lat.inputs));
  if (!/teal flight jacket/.test(posText(g))) errors.push('her jacket is not in the prompt');
  if (!/the captain, an adult man: Tall, short grey hair/.test(posText(g))) errors.push('the captain is not in the Pair prompt');
  if (!/leans on the nearest rail/.test(posText(g))) errors.push('the pose from the call is not in the prompt');
  if (!/nudity/.test(negText(g)) || g.lora18) errors.push('a plain photo is not kept dressed');
  const t1 = await p.locator('#chatlog').innerText();
  if (!/A quiet moment aboard\./.test(t1)) errors.push('no caption in the chat');
  if (await photosIn(p) !== 1) errors.push('the photo is not stored');
  const tagged = await p.evaluate(() => new Promise(ok => { const r = indexedDB.open('spacedream-pictures'); r.onsuccess = () => { const g = r.result.transaction('photos').objectStore('photos').getAll(); g.onsuccess = () => ok(g.result.map(x => x.game)); }; }));
  if (!(tagged[0] && /^g/.test(tagged[0]))) errors.push('the photo carries no game id: ' + JSON.stringify(tagged));
  const mem = await p.evaluate(() => JSON.parse(localStorage.getItem('spacedream.save') || '{}'));
  if (!/took a photo of the two of you together/.test(JSON.stringify(mem))) errors.push('her memory does not know about the photo');
  await p.screenshot({ path: 'shots/photo2.png' });
  // the full view and back
  await p.click('#chatlog .msg.photo'); await p.waitForTimeout(200);
  if (!(await p.locator('#photoview .pview .img img').isVisible())) errors.push('the photo did not open full screen');
  await p.screenshot({ path: 'shots/photo3.png' });
  await p.click('#photoview [data-pv="close"]'); await p.waitForTimeout(150);
  if (await p.locator('#photoview .pview').count()) errors.push('✕ did not close the full view');
  // a new page keeps it (the browser store), the gallery lists it, delete asks twice
  await p.close();
  p = await open(ctx, null);
  await p.waitForSelector('#chatlog .msg.photo img', { timeout: 5000 }).catch(() => errors.push('the photo is gone after reopening'));
  await p.click('#chatcam'); await p.click('#photosheet [data-ph="gallery"]'); await p.waitForTimeout(200);
  if (await p.locator('#photoview .grid .t').count() !== 1) errors.push('the gallery does not list the photo');
  await p.click('#photoview .grid .t'); await p.waitForTimeout(150);
  await p.click('#photoview [data-pv="del"]'); await p.waitForTimeout(100);
  if (!(await p.locator('#photoview button', { hasText: /^Tap again to delete/ }).count())) errors.push('delete does not ask first');
  await p.click('#photoview [data-pv="del"]'); await p.waitForTimeout(300);
  if (await p.locator('#photoview .grid .t').count() !== 0) errors.push('the photo is not deleted from the gallery');
  if (await photosIn(p) !== 0) errors.push('the photo is still stored');
  await p.click('#photoview [data-pv="close"]'); await p.waitForTimeout(150);
  if (!/The photo is deleted/.test(await p.locator('#chatlog').innerText())) errors.push('the chat does not say the photo is deleted');
  // 0.18.1: one game, one album — a photo of another game is kept, out of this game's gallery
  await p.evaluate(() => new Promise(ok => { const r = indexedDB.open('spacedream-pictures'); r.onsuccess = () => { const tx = r.result.transaction('photos', 'readwrite');
    tx.objectStore('photos').put({ id: 'phother1', src: document.querySelector('#avatar img') ? document.querySelector('#avatar img').src : 'data:image/png;base64,iVBORw0KGgo=', created: Date.now(), caption: 'Old times.', day: 3, clock: '10:00', aspect: '2:3', pair: false, game: 'gother-1' });
    tx.oncomplete = () => ok(); }; }));
  await p.close();
  p = await open(ctx, null);
  await p.click('#chatcam'); await p.click('#photosheet [data-ph="gallery"]'); await p.waitForTimeout(200);
  if (await p.locator('#photoview .grid .t').count() !== 0) errors.push('another game\'s photo shows in this game\'s album');
  if (!(await p.locator('#photoview [data-pv="others"]').count())) errors.push('no «Other games» tab');
  await p.click('#photoview [data-pv="others"]'); await p.waitForTimeout(150);
  if (await p.locator('#photoview .album[data-album="gother-1"] .grid .t').count() !== 1) errors.push('the other game\'s album does not list its photo');
  await p.screenshot({ path: 'shots/photo4.png' });
  if (await photosIn(p) !== 1) errors.push('the other game\'s photo is not kept');
  await p.click('#photoview [data-pv="close"]');
  await ctx.close();

  // 18+ on a local model: off → her lingerie is a modest stand-in; the toggle → drawn as is, with the 18+ LoRA
  ctx = await ctxFor(); prompts.length = 0;
  p = await open(ctx, game(true));
  await p.click('#chatcam'); await p.waitForTimeout(150);
  if (!(await p.locator('#photosheet [data-pht="adult"]').count())) errors.push('no «Allow 18+» with 18+ on a local model');
  await p.click('#photosheet [data-ph="take"]');
  await p.waitForSelector('#chatlog .msg.photo:not(.wait) img', { timeout: 15000 }).catch(() => errors.push('no first 18+ test photo'));
  if (/black silk lingerie/.test(posText(prompts[0] || {})) || (prompts[0] || {}).lora18) errors.push('the toggle off still drew her lingerie as is');
  await p.click('#chatcam'); await p.click('#photosheet [data-pht="adult"]'); await p.click('#photosheet [data-ph="take"]');
  await p.waitForFunction(() => document.querySelectorAll('#chatlog .msg.photo:not(.wait) img').length >= 2, null, { timeout: 15000 }).catch(() => errors.push('no second 18+ test photo'));
  const g2 = prompts[1] || {};
  if (!/black silk lingerie/.test(posText(g2)) || !g2.lora18 || /nudity/.test(negText(g2))) errors.push('the 18+ photo is not drawn as the game has it');
  if (!(g2.lat && g2.lat.inputs.width === 832)) errors.push('2:3 is not 832 wide');
  await ctx.close();

  console.log({ errors, prompts: prompts.length });
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
