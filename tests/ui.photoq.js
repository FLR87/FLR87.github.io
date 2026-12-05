// Browser test of the photo queue (0.15.3 fix): node tests/ui.photoq.js
// ComfyUI is mocked and holds its pictures until told. Two photos are asked; the page is reloaded while ComfyUI draws:
// both waiting previews come back, the one ComfyUI already drew is picked up from its history (no second prompt),
// and the next one is sent. ✕ on a waiting photo takes it out of the queue; on the one being drawn it interrupts ComfyUI.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
const NODES = {
  UnetLoaderGGUF: { unet_name: ['Qwen-Image-Edit-2509-Q4_K_M.gguf'] }, VAELoader: { vae_name: ['qwen_image_vae.safetensors'] },
  CLIPLoader: { clip_name: ['qwen_2.5_vl_7b_fp8_scaled.safetensors'] }, TextEncodeQwenImageEditPlus: { prompt: 'STRING' },
  LoraLoaderModelOnly: { lora_name: ['Qwen-Image-Edit-2509-Lightning-8steps-V1.0-bf16.safetensors'] }, CFGNorm: { strength: 'FLOAT' },
};
function game() {
  const s = SD.newGame(5);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  Object.assign(s.companion.settings, { provider: 'stub', picProvider: 'comfy', comfyUrl: 'http://127.0.0.1:8188', dailyLimit: 0 });
  SD.setStartStage(s, 'friends');
  return s;
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [], prompts = [], hit = { interrupt: 0, del: 0 };
  let n = 0, ready = new Set();
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const H = { 'access-control-allow-origin': '*' };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/http:\/\/127\.0\.0\.1:8188\/.*/, async route => {
    const u = new URL(route.request().url()), p = u.pathname;
    const json = b => route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify(b) });
    if (p.startsWith('/object_info/')) { const k = p.slice(13), nd = NODES[k]; return json(nd ? { [k]: { input: { required: Object.fromEntries(Object.entries(nd).map(([a, v]) => [a, [v]])) } } } : {}); }
    if (p === '/upload/image') return json({ name: 'spacedream-ref.jpg', subfolder: '', type: 'input' });
    if (p === '/prompt') { prompts.push(1); return json({ prompt_id: 'id' + (++n), number: n }); }
    if (p === '/queue' && route.request().method() === 'GET') return json({ queue_running: [[0, 'id' + n]], queue_pending: [] });
    if (p === '/queue') { hit.del++; return json({}); }
    if (p === '/interrupt') { hit.interrupt++; return json({}); }
    if (p.startsWith('/history/')) { const id = p.slice(9); return json(ready.has(id) ? { [id]: { status: { status_str: 'success', completed: true }, outputs: { save: { images: [{ filename: id + '.png', subfolder: '', type: 'output' }] } } } } : {}); }
    if (p === '/view') return route.fulfill({ status: 200, contentType: 'image/png', headers: H, body: PNG });
    return route.fulfill({ status: 404, headers: H, body: '' });
  });
  const open = async s => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    if (s) await p.addInitScript(v => { if (!localStorage.getItem('spacedream.save')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); } }, SD.serialize(s));
    await p.goto(url); await p.waitForTimeout(800);
    await p.click('#jbar'); await p.waitForTimeout(200);
    return p;
  };
  const take = async p => { await p.click('#chatcam'); await p.waitForTimeout(150); await p.click('#photosheet [data-ph="take"]'); await p.waitForTimeout(300); };
  const waiting = p => p.locator('#chatlog .msg.photo.wait').count();

  let p = await open(game());
  await take(p); await take(p);
  await p.waitForTimeout(1500);
  if (await waiting(p) !== 2) errors.push('two waiting previews expected, got ' + await waiting(p));
  if (prompts.length !== 1) errors.push('one prompt at a time expected, got ' + prompts.length);
  await p.close();
  // the page reloads while ComfyUI draws id1
  ready.add('id1');
  p = await open(null);
  await p.waitForTimeout(3000);
  if (await p.locator('#chatlog .msg.photo:not(.wait) img').count() !== 1) errors.push('the photo ComfyUI drew during the reload was not picked up');
  if (prompts.length !== 2) errors.push('after the reload only the second photo is sent, prompts: ' + prompts.length);
  if (await waiting(p) !== 1) errors.push('the second photo should still wait');
  // ✕ on the one being drawn: ComfyUI is interrupted, the preview goes, no failure line
  await p.click('#chatlog .msg.photo.wait [data-phx]'); await p.waitForTimeout(300);
  ready.add('id2'); await p.waitForTimeout(2500);
  if (await waiting(p)) errors.push('the cancelled photo still waits');
  if (!hit.interrupt) errors.push('ComfyUI was not interrupted');
  if (await p.locator('#chatlog .msg.photo:not(.wait) img').count() !== 1) errors.push('a cancelled photo was still added');
  if (await p.locator('#chatlog', { hasText: 'The photo failed' }).count()) errors.push('a cancel reads as a failure');
  // ✕ on one still in the queue: it never reaches ComfyUI
  await take(p); await take(p); await p.waitForTimeout(300);
  const before = prompts.length;
  await p.locator('#chatlog .msg.photo.wait [data-phx]').last().click(); await p.waitForTimeout(300);
  ready.add('id3'); await p.waitForTimeout(3000);
  if (prompts.length !== before) errors.push('the queued photo that was cancelled was sent anyway');
  const left = await p.evaluate(() => localStorage.getItem('spacedream.photoq'));
  if (left !== '[]') errors.push('the stored queue is not empty: ' + left);
  await browser.close();
  console.log({ errors });
  if (errors.length) process.exit(1);
})();
