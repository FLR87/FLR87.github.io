// Browser test of a sortie into a wreck (0.12.4): node tests/ui.sortie.js
// Alongside a wreck: "Go inside" opens the sortie screen (the plan, suit air with the way back, the room, your move, her panel).
// An order to her (not her idea) makes a request roll. Scavengers open the fight on foot with her orders; running for the
// airlock ends the sortie with a result screen; "Return to map" goes back. Then the screen in Ukrainian with no English left.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

function wreckGame(seed0) {
  for (let seed = seed0 || 1; seed < 500; seed++) {
    const s = SD.newGame(seed);
    s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
    s.companion.rel.trust = 62;
    const w = (SD.sectorOf(s).pois || []).find(p => p.kind === 'wreck'); if (!w) continue;
    s.loc = { kind: 'poi', id: w.id };
    return s;
  }
}
// a game in the middle of a sortie with scavengers met (played by the real rules until they come)
function scavGame() {
  for (let seed = 1; seed < 500; seed++) {
    const s = wreckGame(seed); if (!s || !SD.startSortie(s).ok) continue;
    for (let i = 0; i < 40 && s.sortie && !s.encounter; i++) {
      const a = SD.sortieActions(s).filter(x => !x.reason && x.id !== 'back' && x.id !== 'medkit');
      const go = a.filter(x => x.id.startsWith('go:')), pick = a.find(x => x.id === 'search') || go[i % Math.max(1, go.length)];
      if (!pick) break;
      SD.sortieAct(s, pick.id);
    }
    if (s.sortie && s.encounter && s.encounter.foot && s.encounter.foot.us[1]) return s;
  }
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const errors = [];
  const url = 'file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html'));
  const open = async (s, lang) => {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await p.addInitScript(([v, l]) => { localStorage.setItem('spacedream.uilang', l); localStorage.setItem('spacedream.save', v); }, [SD.serialize(s), lang]);
    await p.goto(url); await p.waitForTimeout(600);
    return p;
  };
  // 1. go inside, look around, give an order
  {
    const p = await open(wreckGame(), 'en');
    const go = p.locator('#panel button', { hasText: 'Go inside' });
    if (!(await go.count())) errors.push('no "Go inside" button at a wreck');
    else {
      await go.click(); await p.waitForTimeout(300);
      const scr = p.locator('#screen-sortie');
      if (!(await scr.isVisible())) errors.push('the sortie screen did not open');
      if (!(await scr.locator('.plan svg rect').count())) errors.push('no plan');
      const txt = await scr.innerText();
      for (const t of ['Suit air', 'back:', 'Airlock', 'Your move', 'Back to the ship', 'her idea', 'scavengers: quiet']) if (!txt.includes(t)) errors.push('sortie: lacks ' + t);
      if ((await scr.locator('.lyr .btns.g4 button').count()) !== 4) errors.push('her panel should have 4 actions');
      // walk one room in, then order her (not her idea) and act
      await scr.locator('.btns.g button:not(.off)', { hasText: /^Go/ }).first().click(); await p.waitForTimeout(200);
      const ord = scr.locator('.lyr .btns.g4 button:not(.off)', { hasText: 'order' }).first();
      if (await ord.count()) {
        await ord.click(); await p.waitForTimeout(100);
        if (!(await scr.locator('.lyr button.pick', { hasText: 'order' }).count())) errors.push('the order is not marked as picked');
        await scr.locator('.btns.g button:not(.off)').first().click(); await p.waitForTimeout(200);
        if (!/Order to Lyra/.test(await scr.innerText())) errors.push('no request roll after an order');
      } else errors.push('no order to give');
      // the tabs are locked
      await p.locator('nav button[data-view="ship"]').click(); await p.waitForTimeout(100);
      if (!(await scr.isVisible())) errors.push('a tab left the sortie');
      await scr.locator('.btns.g button', { hasText: 'Back to the ship' }).click(); await p.waitForTimeout(200);
      if (!/Back aboard|Out of air/.test(await scr.innerText())) errors.push('no result screen after going back');
      await p.screenshot({ path: 'shots/sortie-end.png', fullPage: true });
      await scr.locator('button', { hasText: 'Return to map' }).click(); await p.waitForTimeout(200);
      if (await scr.isVisible()) errors.push('the result screen did not close');
      if (!/seen \d+/.test(await p.locator('#panel').innerText())) errors.push('the wreck panel does not remember the rooms seen');
    }
    await p.close();
  }
  // 2. scavengers: the fight on foot with her orders, then running for the airlock
  {
    const s = scavGame();
    if (!s) errors.push('no scavengers in the test games');
    else {
      const p = await open(s, 'en');
      const scr = p.locator('#screen-combat');
      const txt = await scr.innerText();
      if (!txt.includes('Scavengers')) errors.push('scav: no Scavengers title');
      if ((await scr.locator('.lyr .btns.g4 button').count()) !== 4) errors.push('scav: her panel should have 4 orders');
      for (const t of ['her idea', 'Run for the airlock']) if (!txt.includes(t)) errors.push('scav: lacks ' + t);
      await p.screenshot({ path: 'shots/sortie-scav.png', fullPage: true });
      const ord = scr.locator('.lyr .btns.g4 button:not(.off)', { hasText: 'order' }).first();
      if (await ord.count()) { await ord.click(); await p.waitForTimeout(100); await scr.locator('.btns.g button', { hasText: 'Take cover' }).click(); await p.waitForTimeout(200);
        if (!(await scr.isVisible()) || !/Order to Lyra/.test(await p.locator('body').innerText())) errors.push('scav: no request roll after an order'); }
      if (await scr.isVisible()) { await scr.locator('.btns.g button', { hasText: 'Run for the airlock' }).click(); await p.waitForTimeout(300); }
      const so = p.locator('#screen-sortie');
      if (!(await so.isVisible())) errors.push('scav: not back on the sortie screen');
      await p.close();
    }
  }
  // 3. Ukrainian
  {
    const s = wreckGame(); SD.startSortie(s);
    const p = await open(s, 'uk');
    const scr = p.locator('#screen-sortie');
    const txt = (await scr.innerText()).replace(/Lyra/g, '');
    const left = txt.match(/\b(Suit|air|back|Your|move|Go|Back|ship|order|idea|Drone|Drones|Tech|trust|Taken|nothing|hold|scavengers|quiet|Rooms|seen|inside|Airlock|Search|Hold|Clear|hazard|with you)\b/g) || [];
    if (left.length) errors.push('uk: English left: ' + [...new Set(left)].join(', '));
    await p.screenshot({ path: 'shots/sortie-uk.png', fullPage: true });
    await p.close();
  }
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
