// Browser test of her pictures through ComfyUI on the player's PC (0.13.4): node tests/ui.comfy.js
// ComfyUI is mocked (/object_info, /upload/image, /prompt, /history, /view). Settings → «Her pictures» = ComfyUI shows its
// address, the installer link and «Check ComfyUI» (names the model it found). «Make 4 variants» queues four prompts one
// after another (no reference), costs nothing; her jacket is drawn with her reference uploaded first.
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
function game(jacket, lace) {
  const s = SD.newGame(5);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  Object.assign(s.companion.settings, { provider: 'stub', picProvider: 'comfy', comfyUrl: 'http://127.0.0.1:8188', dailyLimit: 0 });
  SD.setStartStage(s, 'friends');
  if (jacket) {
    const it = SD.addItem(s, 'craft.top', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 30, name: 'Teal flight jacket', tags: SD.CRAFT.cats.top.tags.concat(['handmade']), named: true, looks: 'a teal flight jacket' });
    s.wardrobe.her.top = it.id;
  }
  if (lace) {   // 0.13.5: 18+ on + a local model: her explicit things are drawn too
    s.companion.settings.adult = true;
    const it = SD.addItem(s, 'craft.lingerie', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, cond: 100, rarity: 1, value: 40, name: 'Silk Whisper', looks: 'black silk lingerie', tags: SD.CRAFT.cats.lingerie.tags.concat(['handmade']), named: true });
    s.wardrobe.her.underwear = it.id;
  }
  return s;
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [], prompts = [], uploads = [];
  let n = 0;
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const H = { 'access-control-allow-origin': '*' };
  const ctxFor = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route(/http:\/\/127\.0\.0\.1:8188\/.*/, async route => {
      const u = new URL(route.request().url()), p = u.pathname;
      const json = b => route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify(b) });
      if (p.startsWith('/object_info/')) { const k = p.slice(13), nd = NODES[k]; return json(nd ? { [k]: { input: { required: Object.fromEntries(Object.entries(nd).map(([a, v]) => [a, [v]])) } } } : {}); }
      if (p === '/upload/image') { uploads.push(route.request().postDataBuffer().length); return json({ name: 'spacedream-ref.jpg', subfolder: '', type: 'input' }); }
      if (p === '/prompt') { prompts.push(JSON.parse(route.request().postData()).prompt); return json({ prompt_id: 'id' + (++n), number: n }); }
      if (p.startsWith('/history/')) { const id = p.slice(9); return json({ [id]: { status: { status_str: 'success', completed: true }, outputs: { save: { images: [{ filename: id + '.png', subfolder: '', type: 'output' }] } } } }); }
      if (p === '/view') return route.fulfill({ status: 200, contentType: 'image/png', headers: H, body: PNG });
      return route.fulfill({ status: 404, headers: H, body: '' });
    });
    return ctx;
  };
  const open = async (ctx, s, avOpen) => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await p.addInitScript(([v, o]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); if (o) localStorage.setItem('spacedream.avatar', JSON.stringify({ side: 'left', y: 0.36, open: true })); sessionStorage.setItem('seeded', '1'); } }, [SD.serialize(s), avOpen]);
    await p.goto(url); await p.waitForTimeout(700);
    return p;
  };

  let ctx = await ctxFor();
  let p = await open(ctx, game());
  await p.click('nav button[data-view="settings"]'); await p.waitForTimeout(200);
  if (await p.inputValue('#ai-pprov') !== 'comfy') errors.push('Her pictures is not ComfyUI');
  if (!(await p.locator('#ai-pcf').isVisible()) || await p.locator('#ai-pkb').isVisible()) errors.push('wrong picture fields for ComfyUI');
  if (!(await p.locator('#ai-pcf button', { hasText: /^Get the installer/ }).count())) errors.push('no installer button');
  await p.locator('#ai-pcf button', { hasText: /^Check ComfyUI/ }).click(); await p.waitForTimeout(400);
  if (!/ComfyUI is ready: Qwen Image Edit \+ Lightning \+ 18\+ LoRA/.test(await p.locator('#view-settings').innerText())) errors.push('the check did not name the pack');
  await p.locator('#ai-pcf').scrollIntoViewIfNeeded();
  await p.screenshot({ path: 'shots/comfy1.png' });
  await p.click('nav button[data-view="comms"]'); await p.waitForTimeout(150);
  await p.locator('#view-comms button', { hasText: /^Character/ }).first().click(); await p.waitForTimeout(300);
  await p.locator('#picbox button', { hasText: /^Make 4 variants/ }).click();
  await p.waitForSelector('#picbox .vgrid .v img', { timeout: 20000 }).catch(() => errors.push('no variants shown'));
  await p.waitForTimeout(300);
  if (prompts.length !== 4) errors.push('expected 4 prompts, got ' + prompts.length);
  if (uploads.length) errors.push('the variants uploaded a reference');
  const g = prompts[0] || {};
  if (g.lora18) errors.push('the anatomy LoRA joined the bikini variants');
  if (!(g.ks && g.ks.inputs.steps === 8 && g.unet.inputs.unet_name === 'Qwen-Image-Edit-2509-Q4_K_M.gguf')) errors.push('workflow: ' + JSON.stringify(g).slice(0, 200));
  if (!/adult woman, 29 years old/.test(g.pos ? g.pos.inputs.prompt : '')) errors.push('the prompt is not hers');
  const spend = await p.evaluate(() => JSON.parse(localStorage.getItem('spacedream.spend') || '{}'));
  if (spend.by && spend.by.picture) errors.push('ComfyUI pictures were counted as spending');
  if (await p.locator('#picbox button', { hasText: /^Nude variants/ }).count()) errors.push('the nude test shows without 18+');
  await ctx.close();

  ctx = await ctxFor(); const n0 = prompts.length;
  p = await open(ctx, game(true), true); await p.waitForTimeout(3500);
  if (prompts.length !== n0 + 1) errors.push('the outfit: expected 1 prompt, got ' + (prompts.length - n0));
  if (uploads.length !== 1) errors.push('her reference was not uploaded: ' + uploads.length);
  const o = prompts[n0] || {};
  if (!(o.img && o.img.inputs.image === 'spacedream-ref.jpg' && o.pos && /Now she wears: a teal flight jacket/.test(o.pos.inputs.prompt))) errors.push('outfit workflow: ' + JSON.stringify(o.pos || {}).slice(0, 200));
  const m = await p.evaluate(() => { const i = document.querySelector('#avatarx img'); return i ? i.src.length : 0; });
  if (!(m > 0 && m < 20000)) errors.push('the drawn outfit is not shown: ' + m);
  await ctx.close();

  ctx = await ctxFor(); const n1 = prompts.length;
  p = await open(ctx, game(false, true), true); await p.waitForTimeout(3500);
  const x = prompts[n1] || {};
  if (!(x.pos && /black silk lingerie/.test(x.pos.inputs.prompt) && /only what is listed/.test(x.pos.inputs.prompt))) errors.push('18+: the explicit thing is not drawn: ' + JSON.stringify(x.pos || {}).slice(0, 200));
  if (x.neg && /nudity/.test(x.neg.inputs.prompt)) errors.push('18+: the negative prompt still forbids nudity');
  if (!x.lora18) errors.push('18+: the anatomy LoRA did not join an explicit look');
  // 0.13.9: the nude test in her card (18+ and ComfyUI only)
  await p.click('nav button[data-view="comms"]'); await p.waitForTimeout(150);
  await p.locator('#view-comms button', { hasText: /^Character/ }).first().click(); await p.waitForTimeout(300);
  const n2 = prompts.length;
  await p.locator('#picbox button', { hasText: /^Nude variants/ }).click();
  await p.waitForSelector('#picbox [data-pn="3"] img', { timeout: 30000 }).catch(() => errors.push('the nude variants showed fewer than 4'));
  const z = prompts[n2] || {};
  // 0.13.13: drawn from her looks text (no reference), like the bikini variants
  if (!(z.pos && /completely naked/.test(z.pos.inputs.prompt) && /Looks: /.test(z.pos.inputs.prompt) && !z.img && z.neg && !/nudity/.test(z.neg.inputs.prompt) && z.lora18)) errors.push('nude test workflow: ' + JSON.stringify(z.pos || {}).slice(0, 200));
  // 0.13.14: start nude — four nude variants, the picked one dressed in the bikini, kept as one face with its nude base
  await p.locator('#picbox [data-pnf]').click(); await p.waitForTimeout(100);
  const n3 = prompts.length;
  await p.locator('#picbox button', { hasText: /^Make 4 variants/ }).click();
  await p.waitForSelector('#picbox [data-pv="3"] img', { timeout: 30000 }).catch(() => errors.push('start nude: fewer than 4 variants'));
  const nv = prompts[n3] || {};
  if (!(nv.pos && /completely naked/.test(nv.pos.inputs.prompt) && !nv.img && nv.lora18)) errors.push('start nude: the variants are not nude: ' + JSON.stringify(nv.pos || {}).slice(0, 160));
  await p.locator('#picbox [data-pv="1"]').click(); await p.waitForTimeout(100);
  const n4 = prompts.length;
  await p.locator('#picbox button', { hasText: /^Pick and dress her/ }).click();
  await p.waitForSelector('#picbox [data-pz="d"] img', { timeout: 20000 }).catch(() => errors.push('start nude: no dressed picture'));
  const dv = prompts[n4] || {};
  if (!(dv.pos && /^Dress her in a simple/.test(dv.pos.inputs.prompt) && dv.img && !dv.lora18)) errors.push('start nude: the dressing workflow: ' + JSON.stringify(dv.pos || {}).slice(0, 160));
  await p.screenshot({ path: 'shots/comfy_pair.png', fullPage: true });
  await p.locator('#picbox button', { hasText: /^Use this face/ }).click(); await p.waitForTimeout(400);
  const face = await p.evaluate(() => new Promise(ok => { const id = localStorage.getItem('spacedream.avatar.ref'); const r = indexedDB.open('spacedream-pictures'); r.onsuccess = () => { const g = r.result.transaction('refs').objectStore('refs').get(id); g.onsuccess = () => ok(g.result && { nude: !!g.result.nude, src: !!g.result.src }); g.onerror = () => ok(null); }; r.onerror = () => ok(null); }));
  if (!(face && face.nude && face.src)) errors.push('start nude: the face has no nude base: ' + JSON.stringify(face));
  if (!/nude base ✓/.test(await p.locator('#picbox').innerText())) errors.push('start nude: the faces list does not show the nude base');
  await p.screenshot({ path: 'shots/comfy_faces.png', fullPage: true });
  await ctx.close();

  // 0.13.18: draw ahead — the jacket she wears, then its second version; then the queue is empty
  ctx = await ctxFor();
  await ctx.addInitScript(() => { localStorage.setItem('spacedream.avatar.ahead', JSON.stringify({ on: true, limit: 10 })); });
  p = await open(ctx, game(true));
  const n5 = prompts.length;
  await p.click('nav button[data-view="comms"]'); await p.waitForTimeout(150);
  await p.locator('#view-comms button', { hasText: /^Character/ }).first().click(); await p.waitForTimeout(300);
  if (!(await p.locator('#picbox [data-ahead]').count())) errors.push('no «Draw ahead» switch with ComfyUI');
  for (let i = 0; i < 40 && !/Every likely look is drawn/.test(await p.locator('#picbox').innerText()); i++) await p.waitForTimeout(500);
  const at = await p.locator('#picbox').innerText();
  if (!/Drawing ahead: 2 of 10 · 0 in the queue\. Every likely look is drawn/.test(at)) errors.push('draw ahead: ' + (at.match(/Drawing ahead[^\n]*/) || [at.slice(-200)])[0]);
  const ap = prompts.slice(n5);
  if (!(ap.length === 2 && ap.every(g => /teal flight jacket/.test(g.pos.inputs.prompt)))) errors.push('draw ahead drew: ' + ap.map(g => g.pos.inputs.prompt.slice(0, 80)).join(' | '));
  await ctx.close();

  console.log({ errors, prompts: prompts.length });
  await browser.close();
  if (errors.length) process.exit(1);
})();
