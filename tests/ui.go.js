// Browser test of her idea on the panel (0.12.6): node tests/ui.go.js
// She suggested a flight (meta "go", checked by the game) and a light activity ("offer"): the panel shows one card with
// "Let's fly" / "Let's do it" and "Not now". "Let's fly" sets the autopilot to the place; "Not now" drops the idea. Then Ukrainian.
const { chromium } = require('playwright');
const path = require('path');
const SD = require('../src/logic.js');
const C = require('../src/companion.js');

function goGame() {
  for (let seed = 1; seed < 400; seed++) {
    const s = SD.newGame(seed);
    const w = (SD.sectorOf(s).pois || []).find(q => q.kind === 'wreck'); if (!w) continue;
    s.companion.character = C.defaultCharacter(); s.companion.memory = C.newMemory(); s.companion.wants.active = [];
    s.pois = s.pois || {}; s.pois[s.sector + ':' + w.id] = { found: 0 }; s.time = 5000;
    if (!SD.setGo(s, 'place:' + w.id)) continue;
    SD.setOffer(s, 'coffee');
    return { s, w };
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
  {
    const { s, w } = goGame();
    const p = await open(s, 'en');
    const card = p.locator('#panel .card.idea');
    if (!(await card.count())) errors.push('no idea card');
    else {
      const txt = await card.innerText();
      for (const t of ['her idea', 'Fly to the wreck ' + w.name, "Let's fly", "Let's do it", 'Not now', 'her idea: no roll']) if (!txt.includes(t)) errors.push('card: lacks ' + t);
      await p.screenshot({ path: 'shots/go-card.png' });
      // "Not now" on the activity: only the flight is left
      await card.locator('button', { hasText: 'Not now' }).nth(1).click(); await p.waitForTimeout(200);
      if (/Let's do it/.test(await p.locator('#panel').innerText())) errors.push('"Not now" did not drop the activity');
      await p.locator('#panel .card.idea button', { hasText: "Let's fly" }).click(); await p.waitForTimeout(300);
      const after = await p.locator('#panel').innerText();
      if (!/Autopilot/.test(after) || !/En route to the wreck/.test(after)) errors.push('"Let\'s fly" did not set the course: ' + after.slice(0, 200));
      if (await p.locator('#panel .card.idea').count()) errors.push('the card stays after "Let\'s fly"');
      await p.screenshot({ path: 'shots/go-flying.png' });
    }
    await p.close();
  }
  {
    const { s } = goGame();
    const p = await open(s, 'uk');
    const txt = (await p.locator('#panel .card.idea').innerText()).replace(/Lyra/g, '');
    const left = txt.match(/\b(her|idea|Fly|wreck|fly|Not|now|roll|fuel|autopilot|Let)\b/g) || [];
    if (left.length) errors.push('uk card: English left: ' + [...new Set(left)].join(', ') + ' | ' + txt);
    await p.screenshot({ path: 'shots/go-uk.png' });
    await p.close();
  }
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
