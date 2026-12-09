// Browser test of the face screen (0.13.16): node tests/ui.faces.js
// A face and three of its looks are put into the browser store (one look with two older versions, one explicit). Tapping the
// face in use opens its screen: the name is kept, the explicit look shows only with 18+ on a local model, a look opens its
// versions, «Use this version» swaps it in, «Delete this version» and «Delete the look» work, «Delete this face» asks twice.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

const PX = c => 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="2" height="3"><rect width="2" height="3" fill="${c}"/></svg>`).toString('base64');
function game(adult) {
  const s = SD.newGame(5);
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
  Object.assign(s.companion.settings, { provider: 'stub', picProvider: 'comfy', comfyUrl: 'http://127.0.0.1:8188', adult: !!adult });
  return s;
}
const FACE = { id: 'pface1', src: PX('#123'), full: PX('#124'), nude: PX('#125'), seed: 4242, model: 'comfyui', created: Date.now() };
const LOOKS = [
  { id: 'pface1#@usual#', src: PX('#a00'), created: 3, label: 'her usual clothes', explicit: false, old: [{ src: PX('#a01'), created: 2 }, { src: PX('#a02'), created: 1 }] },
  { id: 'pface1#top:a teal flight jacket', src: PX('#0a0'), created: 2, old: [] },
  { id: 'pface1#underwear:black silk lingerie', src: PX('#00a'), created: 1, label: 'black silk lingerie', explicit: true, old: [] },
];
const PHOTO = { id: 'phtest1', src: PX('#555'), full: PX('#556'), created: 5, caption: 'At the porthole', day: 2, clock: '21:10', room: 'galley', sector: 'Tyche-726', aspect: '2:3', pair: false, explicit: false, face: 'pface1', model: 'comfyui' };   // 0.14.9

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const run = async adult => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const seed = await ctx.newPage();
    await seed.addInitScript(v => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); localStorage.setItem('spacedream.avatar.ref', 'pface1'); sessionStorage.setItem('seeded', '1'); } }, SD.serialize(game(adult)));
    await seed.goto(url); await seed.waitForTimeout(500);
    await seed.evaluate(([f, ls]) => new Promise(ok => { const r = indexedDB.open('spacedream-pictures', 4);
      r.onupgradeneeded = () => { for (const n of ['refs', 'looks', 'photos', 'shown']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); };
      r.onsuccess = () => { const tx = r.result.transaction(['refs', 'looks'], 'readwrite'); tx.objectStore('refs').put(f); for (const l of ls) tx.objectStore('looks').put(l); tx.oncomplete = () => { r.result.close(); ok(); }; }; }), [FACE, LOOKS]);
    await seed.close();
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await p.goto(url); await p.waitForTimeout(700);
    await p.click('nav button[data-view="comms"]'); await p.waitForTimeout(150);
    await p.locator('#view-comms button', { hasText: /^Character/ }).first().click(); await p.waitForTimeout(300);
    await p.locator('#picbox .face.on').click(); await p.waitForTimeout(200);
    const txt = await p.locator('#picbox').innerText();
    const want = adult ? 'Looks (3) · pictures (5)' : 'Looks (2) · pictures (4)';
    if (!txt.includes(want)) errors.push(`${adult ? '18+' : 'plain'}: the face screen says ` + txt.slice(0, 200));
    if (/black silk lingerie/.test(txt) !== adult) errors.push('the explicit look shows wrongly (18+ ' + adult + ')');
    if (!!(await p.locator('#picbox [data-fz="nude"]').count()) !== adult) errors.push('the nude base shows wrongly (18+ ' + adult + ')');
    if (!/teal flight jacket/.test(txt)) errors.push('an older look has no label read from its key');
    await ctx.close();
    return adult ? null : null;
  };
  await run(false);
  // with 18+: name, versions, deleting
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const seed = await ctx.newPage();
  await seed.addInitScript(v => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); localStorage.setItem('spacedream.avatar.ref', 'pface1'); sessionStorage.setItem('seeded', '1'); } }, SD.serialize(game(true)));
  await seed.goto(url); await seed.waitForTimeout(500);
  await seed.evaluate(([f, ls, ph]) => new Promise(ok => { const r = indexedDB.open('spacedream-pictures', 4);
    r.onupgradeneeded = () => { for (const n of ['refs', 'looks', 'photos', 'shown']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); };
    r.onsuccess = () => { const tx = r.result.transaction(['refs', 'looks', 'photos'], 'readwrite'); tx.objectStore('refs').put(f); for (const l of ls) tx.objectStore('looks').put(l); tx.objectStore('photos').put(ph); tx.oncomplete = () => { r.result.close(); ok(); }; }; }), [FACE, LOOKS, PHOTO]);
  await seed.close();
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await p.goto(url); await p.waitForTimeout(700);
  await p.click('nav button[data-view="comms"]'); await p.waitForTimeout(150);
  await p.locator('#view-comms button', { hasText: /^Character/ }).first().click(); await p.waitForTimeout(300);
  await p.locator('#picbox .face.on').click(); await p.waitForTimeout(200);
  await p.fill('#fc-name', 'Lyra — red ponytail'); await p.locator('#fc-name').dispatchEvent('change'); await p.waitForTimeout(200);
  // the usual look: three versions; use the oldest
  await p.locator('#picbox [data-fl]', { hasText: 'her usual clothes' }).click(); await p.waitForTimeout(150);
  if (await p.locator('#picbox [data-fv]').count() !== 3) errors.push('the usual look does not show 3 versions');
  await p.locator('#picbox [data-fv="2"]').click(); await p.waitForTimeout(100);
  await p.locator('#picbox button', { hasText: /^Use this version/ }).click(); await p.waitForTimeout(300);
  const used = await p.evaluate(() => new Promise(ok => { const r = indexedDB.open('spacedream-pictures'); r.onsuccess = () => { const g = r.result.transaction('looks').objectStore('looks').get('pface1#@usual#'); g.onsuccess = () => ok(g.result); }; }));
  if (!(used && used.created === 1 && used.old.length === 2)) errors.push('«Use this version» did not swap: ' + JSON.stringify(used && { c: used.created, n: used.old.length }));
  await p.locator('#picbox [data-fv="1"]').click(); await p.waitForTimeout(100);
  await p.locator('#picbox button', { hasText: /^Delete this version/ }).click(); await p.waitForTimeout(300);
  if (await p.locator('#picbox [data-fv]').count() !== 2) errors.push('«Delete this version» did not delete');
  await p.locator('#picbox button', { hasText: /^Delete the look/ }).click(); await p.waitForTimeout(300);
  if (!(await p.locator('#picbox').innerText()).includes('Looks (2)')) errors.push('«Delete the look» did not delete');
  await p.screenshot({ path: 'shots/faces1.png', fullPage: true });
  // 0.13.17: export this face to a file
  const fs = require('fs');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('#picbox button', { hasText: /^Export this face/ }).click()]);
  const file = await dl.path(), pack = JSON.parse(fs.readFileSync(file, 'utf8')); fs.copyFileSync(file, 'shots/faces.pack.json');
  if (!(pack.format === 'spacedream-pics' && pack.faces.length === 1 && pack.faces[0].nude && pack.looks.length === 2 && pack.photos && pack.photos.length === 1 && pack.photos[0].caption === 'At the porthole' && /\.spacedream-pics$/.test(dl.suggestedFilename()))) errors.push('the exported file: ' + JSON.stringify({ f: pack.format, faces: pack.faces.length, looks: pack.looks.length, name: dl.suggestedFilename() }));
  if (/sk-|apikey|"companion"/.test(JSON.stringify(pack))) errors.push('the picture file holds more than pictures');
  // 0.18.4: the face screen has its own import (the same file back: nothing new, the note says so right here)
  { const [ch] = await Promise.all([p.waitForEvent('filechooser'), p.locator('#picbox button', { hasText: /^Import from a file/ }).click()]); await ch.setFiles(file); await p.waitForTimeout(600);
    const tf = await p.locator('#picbox').innerText();
    if (!/Export this face/.test(tf) || !/Imported: 0 faces, 0 looks, 0 photos, 0 pictures/.test(tf)) errors.push('import on the face screen: ' + (tf.match(/Imported[^\n]*/) || ['no note'])[0]); }
  await p.locator('#picbox button', { hasText: /^Delete this face/ }).click(); await p.waitForTimeout(150);
  if (!(await p.locator('#picbox button', { hasText: /^Tap again to delete/ }).count())) errors.push('deleting a face does not ask first');
  await p.locator('#picbox button', { hasText: /^Tap again to delete/ }).click(); await p.waitForTimeout(400);
  const left = await p.evaluate(() => new Promise(ok => { const r = indexedDB.open('spacedream-pictures'); r.onsuccess = () => { const tx = r.result.transaction(['refs', 'looks']); const a = tx.objectStore('refs').getAll(), b = tx.objectStore('looks').getAll(); tx.oncomplete = () => ok([a.result.length, b.result.length]); }; }));
  if (left[0] !== 0 || left[1] !== 0) errors.push('the face or its looks are still stored: ' + left);
  if (!/The face is deleted/.test(await p.locator('#picbox').innerText())) errors.push('no note after deleting the face');
  // import it back: everything returns; a second import adds nothing
  if (!/18\+ pictures/.test(await p.locator('#picbox').innerText()) === false) errors.push('the 18+ warning shows with nothing stored');
  const imp = async () => { const [ch] = await Promise.all([p.waitForEvent('filechooser'), p.locator('#picbox button', { hasText: /^Import from a file/ }).click()]); await ch.setFiles(file); await p.waitForTimeout(600); return p.locator('#picbox').innerText(); };
  let t = await imp();
  if (!/Imported: 1 faces, 2 looks, 0 photos, 3 pictures; 1 were already here/.test(t)) errors.push('first import: ' + (t.match(/Imported[^\n]*/) || [t.slice(-200)])[0]);
  if (!/Faces \(2\)/.test(t) || !/Lyra — red ponytail/.test(t)) errors.push('the imported face is not listed with its name');
  if (!/Keep it private/.test(t)) errors.push('no 18+ warning with a nude base stored');
  t = await imp();
  if (!/Imported: 0 faces, 0 looks, 0 photos, 0 pictures; 4 were already here/.test(t)) errors.push('second import: ' + (t.match(/Imported[^\n]*/) || [t.slice(-200)])[0]);
  fs.writeFileSync('shots/faces.bad.json', '{"format":"other"}');
  const [ch2] = await Promise.all([p.waitForEvent('filechooser'), p.locator('#picbox button', { hasText: /^Import from a file/ }).click()]); await ch2.setFiles('shots/faces.bad.json'); await p.waitForTimeout(400);
  if (!/not a SpaceDream pictures file/.test(await p.locator('#picbox').innerText())) errors.push('a wrong file is not refused');
  await p.screenshot({ path: 'shots/faces2.png', fullPage: true });
  await ctx.close();
  { // 0.14.9: a clean browser gets the photo from the file
    const c2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const q = await c2.newPage();
    await q.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'en'); localStorage.setItem('spacedream.save', v); }, SD.serialize(game(true)));
    q.on('pageerror', e => errors.push('pageerror (clean): ' + e.message));
    await q.goto(url); await q.waitForTimeout(700);
    await q.click('nav button[data-view="comms"]'); await q.waitForTimeout(150);
    await q.locator('#view-comms button', { hasText: /^Character/ }).first().click(); await q.waitForTimeout(300);
    const [ch3] = await Promise.all([q.waitForEvent('filechooser'), q.locator('#picbox button', { hasText: /^Import from a file/ }).click()]); await ch3.setFiles('shots/faces.pack.json'); await q.waitForTimeout(600);
    const tq = await q.locator('#picbox').innerText();
    if (!/Imported: 1 faces, 2 looks, 1 photos, 4 pictures; 0 were already here/.test(tq)) errors.push('clean import: ' + (tq.match(/Imported[^\n]*/) || [tq.slice(-200)])[0]);
    const got = await q.evaluate(() => new Promise(ok => { const r = indexedDB.open('spacedream-pictures'); r.onsuccess = () => { const g = r.result.transaction('photos').objectStore('photos').get('phtest1'); g.onsuccess = () => ok(g.result); }; }));
    if (!(got && got.caption === 'At the porthole' && got.face === 'pface1')) errors.push('the photo is not stored: ' + JSON.stringify(got && got.caption));
    await c2.close();
  }
  console.log({ errors });
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
