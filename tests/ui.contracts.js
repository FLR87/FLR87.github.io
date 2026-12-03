// Browser test of the contract board (0.10.0): node tests/ui.contracts.js
// Station → Contracts: the board, taking a delivery, handing it over for the pay, the line of taken contracts on the
// map, dropping one with a confirming second tap; then the same screen in Ukrainian.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

(async () => {
  // a seed whose first board has a delivery to this very station
  let s, k;
  for (let seed = 1; seed < 500; seed++) {
    s = SD.newGame(seed);
    k = SD.board(s).offers.find(o => o.type === 'delivery' && o.dest === 0);
    if (k && SD.board(s).offers.some(o => o !== k && o.type !== 'cargo')) break;
  }
  s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory();
  delete s.contracts;   // the page makes the same board from the seed
  SD.addItem(s, 'ore.' + k.ore, k.qty, { origin: 'mined', owner: 'ship' });
  fs.mkdirSync(path.join(__dirname, '..', 'shots'), { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  const open = async lang => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await page.addInitScript(([v, l]) => { localStorage.setItem('spacedream.save', v); if (l) localStorage.setItem('spacedream.uilang', l); }, [SD.serialize(s), lang]);
    await page.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html')));
    await page.waitForTimeout(400);
    return page;
  };
  const save = page => page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data));

  const page = await open(null);
  await page.click('#panel button:has-text("Contracts")');
  const board = await page.textContent('#panel');
  if (!board.includes('The board') || !board.includes('Standing here: new here')) errors.push('board not shown');
  const title = `Deliver ${k.qty} ${SD.ORES[k.ore].name} to this station`;
  if (!board.includes(title)) errors.push('delivery offer missing: ' + title);
  await page.screenshot({ path: 'shots/k1-board.png', fullPage: true });
  await page.click(`#panel button:has-text("${title}")`);
  await page.waitForTimeout(150);
  const cr0 = (await save(page)).credits;
  await page.locator('#panel button', { hasText: /^Hand over/ }).click();
  await page.waitForTimeout(150);
  const st = await save(page);
  if (!(st.credits > cr0)) errors.push('not paid: ' + cr0 + ' -> ' + st.credits);
  if (st.contracts.done !== 1 || st.contracts.active.length) errors.push('contract not closed');
  if (st.items.some(x => x.def === 'ore.' + k.ore && x.owner === 'ship')) errors.push('ore not handed over');
  // the journal got the note
  const jbar = await page.textContent('#jbar');
  if (!/Contract done/.test(jbar) && !/Contract done/.test(JSON.stringify(st.companion.events))) errors.push('no journal note: ' + jbar);
  // 0.10.1: the person who gave the job: met, a word at the meeting and at the hand-over (templates: no AI), in Contacts
  const person = Object.values(st.npcs || {})[0];
  if (!person || person.att !== SD.NPC.att.done || person.deals !== 1 || !person.her) errors.push('person not kept right: ' + JSON.stringify(person));
  const jr = await page.evaluate(() => JSON.parse(localStorage.getItem('spacedream.journal') || '{}'));
  const entries = jr.list;
  const npcLines = (Array.isArray(entries) ? entries : []).filter(x => x.k === 'npc');
  if (npcLines.length !== 2 || npcLines.some(x => x.who !== person.name)) errors.push('npc lines in the journal: ' + JSON.stringify(npcLines));
  await page.click('#jbar'); await page.waitForTimeout(150);
  if ((await page.locator('#chatlog .msg.npc').count()) !== 2) errors.push('npc lines not shown in the journal');
  await page.screenshot({ path: 'shots/k4-npc-journal.png' });
  await page.click('nav button:has-text("Comms")');
  await page.locator('#view-comms button', { hasText: /^Contacts/ }).click();
  const contacts = await page.textContent('#view-comms');
  if (!contacts.includes(person.name) || !contacts.includes('the captain delivered on time')) errors.push('contacts lack the person: ' + contacts.slice(0, 300));
  await page.screenshot({ path: 'shots/k5-contacts.png', fullPage: true });
  await page.click('#view-comms button:text-is("Back")');
  await page.click('nav button:has-text("Map")');

  // take another, close the menu: the line of taken contracts shows on the map panel
  const other = await page.locator('#panel .btns.one button:not(.off)').first();
  await other.click(); await page.waitForTimeout(150);
  await page.click('#panel button:has-text("Contracts")');
  await page.waitForTimeout(150);
  if (!(await page.locator('#panel .constrip').count())) errors.push('no line of taken contracts');
  await page.screenshot({ path: 'shots/k2-strip.png', fullPage: true });
  // drop needs a second tap
  await page.click('#panel button:has-text("Contracts")');
  await page.locator('#panel button', { hasText: /^Drop it/ }).click();
  if ((await save(page)).contracts.active.length !== 1) errors.push('dropped on the first tap');
  await page.click('#panel button:has-text("Tap again to drop it")');
  await page.waitForTimeout(150);
  const st2 = await save(page);
  if (st2.contracts.active.length || st2.contracts.failed !== 1) errors.push('not dropped on the second tap');
  await page.close();

  // Ukrainian
  const uk = await open('uk');
  await uk.click('#panel button:has-text("Контракти")');
  await uk.waitForTimeout(200);
  const ukText = await uk.textContent('#panel');
  for (const t of ['Дошка', 'Репутація тут', 'нове обличчя']) if (!ukText.includes(t)) errors.push('uk board lacks: ' + t);
  if (/quartermaster|surveyor|cargo broker|greedy|honest|talkative|nervous|proud|quiet|cheerful|gruff|new face/.test(ukText)) errors.push('people not translated on the uk board');
  if (/Deliver|The board|Standing here/.test(ukText)) errors.push('English left on the uk board: ' + ukText.slice(0, 200));
  await uk.screenshot({ path: 'shots/k3-board-uk.png', fullPage: true });

  // the AI writes the exchange (mocked OpenRouter): both lines come from the model, in one call
  {
    const t = SD.deserialize(SD.serialize(s));
    Object.assign(t.companion.settings, { provider: 'openrouter', model: 'test/m', react: true, dailyLimit: 5 });
    const pg = await browser.newPage({ viewport: { width: 390, height: 844 } });
    pg.on('pageerror', e => errors.push('pageerror: ' + e.message));
    let npcCalls = 0;
    await pg.route('https://openrouter.ai/api/v1/chat/completions', async route => {
      const sys = JSON.parse(route.request().postData()).messages[0].content;
      const content = sys.startsWith('[TASK:NPC]') ? (npcCalls++, '{"npc":"Model line from the station.","her":"Model line from her."}') : 'Okay.\n<meta>{"mood":"calm","rel":{"trust":0,"affinity":0,"intimacy":0},"hint":null}</meta>';
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 100, cost: 0.0001 } }) });
    });
    await pg.addInitScript(([v]) => { localStorage.setItem('spacedream.save', v); localStorage.setItem('spacedream.apikey', 'sk-or-test'); }, [SD.serialize(t)]);
    await pg.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html')));
    await pg.waitForTimeout(400);
    await pg.click('#panel button:has-text("Contracts")');
    await pg.click(`#panel button:has-text("${title}")`);
    await pg.waitForFunction(() => document.getElementById('jbar').textContent.includes('Model line'), null, { timeout: 5000 }).catch(() => errors.push('AI exchange did not arrive'));
    await pg.waitForTimeout(300);
    const jr2 = await pg.evaluate(() => JSON.parse(localStorage.getItem('spacedream.journal') || '{}').list || []);
    if (npcCalls !== 1) errors.push('NPC calls: ' + npcCalls);
    if (!jr2.some(x => x.k === 'npc' && x.text === 'Model line from the station.' && !x.g)) errors.push('model NPC line not in the journal');
    if (!jr2.some(x => x.k === 'her' && x.text === 'Model line from her.')) errors.push('her model line not in the journal');
    const st3 = await save(pg);
    const pp = Object.values(st3.npcs || {})[0];
    if (!pp || !pp.her || pp.her.text !== 'Model line from her.') errors.push('her view not kept: ' + JSON.stringify(pp && pp.her));
    await pg.close();
  }

  // 0.10.2: a workbench order — the needs on the board, a handmade thing to choose, the bonus for quality over the order
  {
    let o, k2;
    for (let seed = 1; seed < 800 && !k2; seed++) { o = SD.newGame(seed); k2 = SD.board(o).offers.find(x => x.type === 'order' && x.minQ < 3); }
    o.companion.character = C.defaultCharacter(); o.companion.memory = C.newMemory(); delete o.contracts;
    const mk = (q, name) => SD.addItem(o, 'craft.' + k2.cat, 1, { unique: true, origin: 'crafted', owner: 'captain', q, cond: 100, rarity: 0, tags: SD.CRAFT.cats[k2.cat].tags.concat('handmade', k2.tag || []), value: 40 + q, name, named: true });
    mk(k2.minQ, 'Plain one'); mk(3, 'Best one');
    const go = async lang => {
      const pg = await browser.newPage({ viewport: { width: 390, height: 844 } });
      pg.on('pageerror', e => errors.push('pageerror: ' + e.message));
      await pg.addInitScript(([v, l]) => { localStorage.setItem('spacedream.save', v); if (l) localStorage.setItem('spacedream.uilang', l); }, [SD.serialize(o), lang]);
      await pg.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html')));
      await pg.waitForTimeout(400);
      return pg;
    };
    const pg = await go(null);
    await pg.click('#panel button:has-text("Contracts")');
    const t2 = `Handmade ${SD.CRAFT.cats[k2.cat].name} wanted`;
    const bt = await pg.textContent('#panel');
    if (!bt.includes(t2) || !bt.includes('or better')) errors.push('order offer not shown: ' + t2);
    await pg.click(`#panel button:has-text("${t2}")`); await pg.waitForTimeout(150);
    const hb = pg.locator('#panel button', { hasText: /^Hand over/ });
    if ((await hb.count()) !== 2) errors.push('two things to choose from: ' + (await hb.count()));
    await pg.screenshot({ path: 'shots/k6-order.png', fullPage: true });
    const cr = (await save(pg)).credits;
    await pg.locator('#panel button', { hasText: 'Best one' }).click(); await pg.waitForTimeout(150);
    const so = await save(pg);
    if (!(so.credits - cr > SD.contracts(o).active.length + 0 && so.contracts.done === 1)) errors.push('order not paid');
    if (so.items.some(x => x.name === 'Best one') || !so.items.some(x => x.name === 'Plain one')) errors.push('the wrong thing left');
    await pg.close();
    const ukp = await go('uk');
    await ukp.click('#panel button:has-text("Контракти")'); await ukp.waitForTimeout(200);
    const ut = await ukp.textContent('#panel');
    if (!/ручної роботи/.test(ut) || /wanted|or better|buyer|handmade things/.test(ut)) errors.push('order not translated: ' + ut.slice(0, 300));
    await ukp.screenshot({ path: 'shots/k7-order-uk.png', fullPage: true });
    await ukp.close();
  }

  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
