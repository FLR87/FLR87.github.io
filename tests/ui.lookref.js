// Browser test of a thing's own picture as a reference (0.19.2): node tests/ui.lookref.js
// She wears a dress made from a picture (item.pic → the album, IndexedDB 'shown'). Her outfit picture sends her reference
// and the dress's picture (OpenRouter mocked), and the prompt names it picture 2. Without the album record: one reference only.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const PIC = 'sh0123456789abcdef', JPG = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(__dirname, 'fixture-show.jpg')).toString('base64');
function game() {
  const s = SD.newGame(5);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  Object.assign(s.companion.settings, { provider: 'openrouter', model: 'test/model', dailyLimit: 1 });
  SD.setStartStage(s, 'friends');
  const it = SD.addItem(s, 'craft.top', 1, { unique: true, origin: 'crafted', owner: 'her', q: 2, rarity: 1, value: 30, name: 'Red silk top', tags: SD.CRAFT.cats.top.tags.concat(['handmade']), named: true,
    looks: 'a dark-red silk top with thin straps', pic: { id: PIC, desc: 'A dark-red silk top with thin straps.' } });
  s.wardrobe.her.top = it.id;
  return s;
}
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const run = async album => {
    const bodies = [];
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route('https://openrouter.ai/api/v1/images', async route => {
      bodies.push(JSON.parse(route.request().postData()));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [{ b64_json: PNG }], usage: { cost: 0.01 } }) });
    });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await p.addInitScript(([v, rec]) => {
      if (sessionStorage.getItem('seeded')) return;
      localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); localStorage.setItem('spacedream.apikey', 'sk-or-test');
      localStorage.setItem('spacedream.avatar', JSON.stringify({ side: 'left', y: 0.36, open: true })); sessionStorage.setItem('seeded', '1');
      if (rec) {
        const r = indexedDB.open('spacedream-pictures', 4);
        r.onupgradeneeded = () => { for (const n of ['refs', 'looks', 'photos', 'shown']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); };
        r.onsuccess = () => { r.result.transaction('shown', 'readwrite').objectStore('shown').put(rec); r.result.close(); };
      }
    }, [SD.serialize(game()), album ? { id: PIC, src: JPG, desc: 'A dark-red silk top with thin straps.', kind: 'garment', created: 1 } : null]);
    await p.goto(url); await p.waitForTimeout(400);
    await p.reload(); await p.waitForTimeout(1500);
    await ctx.close();
    return bodies;
  };
  const a = await run(true), b0 = a[0] || {};
  if (!(b0.input_references && b0.input_references.length === 2)) errors.push('with the album: refs ' + (b0.input_references && b0.input_references.length));
  else if (b0.input_references[1].image_url.url !== JPG) errors.push('the second reference is not the dress picture');
  if (!/exactly as in picture 2/.test(b0.prompt || '') || !/Picture 2 shows only clothing/.test(b0.prompt || '')) errors.push('prompt: ' + (b0.prompt || '').slice(0, 300));
  const b = await run(false), b1 = b[0] || {};
  if (!(b1.input_references && b1.input_references.length === 1)) errors.push('without the album: refs ' + (b1.input_references && b1.input_references.length));
  if (/picture 2/.test(b1.prompt || '')) errors.push('without the album the prompt names picture 2');
  await browser.close();
  console.log(errors.length ? 'FAIL\n  ' + errors.join('\n  ') : 'ui.lookref: ok');
  if (errors.length) process.exitCode = 1;
})();
