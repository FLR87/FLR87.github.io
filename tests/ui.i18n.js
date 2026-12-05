// Browser test of the interface language: node tests/ui.i18n.js
// Start in English, switch to Ukrainian in Settings (the conversation language follows), walk every tab,
// check key lines are translated and the player's own text is not, switch back to English.
// Prints the English lines still shown without a translation (coverage report, not a failure).
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html')));
  await page.waitForTimeout(300);
  const nav = () => page.evaluate(() => [...document.querySelectorAll('nav button')].map(b => b.textContent).join(','));
  if (await nav() !== 'Map,Comms,Ship,Settings') errors.push('English start: ' + await nav());

  // switch to Ukrainian
  await page.click('nav button[data-view="settings"]');
  await page.selectOption('#ui-lang', 'uk');
  await page.waitForLoadState('load'); await page.waitForTimeout(400);
  if (await nav() !== 'Карта,Зв\'язок,Корабель,Налаштування') errors.push('Ukrainian tabs: ' + await nav());
  const chatLang = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).companion.settings.lang);
  if (chatLang !== 'Ukrainian') errors.push('conversation language did not follow: ' + chatLang);

  // map at the station
  const panel = await page.textContent('#panel');
  for (const t of ['Продати вантаж', 'Заправитись', 'Покращення', 'Відпочити в каюті']) if (!panel.includes(t)) errors.push('station panel lacks: ' + t);
  if (!(await page.textContent('#bars')).includes('Паливо')) errors.push('bars not translated');
  if (!(await page.textContent('#jbar')).includes('Системи в мережі')) errors.push('her first line not translated: ' + await page.textContent('#jbar'));
  await page.locator('#panel button', { hasText: 'Покращення' }).click();
  await page.waitForTimeout(150);
  if (!(await page.textContent('#panel')).includes('Броня корпусу')) errors.push('upgrade names not translated');

  // ship tab
  await page.click('nav button[data-view="ship"]'); await page.waitForTimeout(150);
  const ship = await page.textContent('#view-ship');
  for (const t of ['Інвентар', 'Трюм', 'Екіпаж', 'Енергія']) if (!ship.includes(t)) errors.push('ship tab lacks: ' + t);

  // comms: her card; the player's own words stay as typed
  await page.click('nav button[data-view="comms"]'); await page.waitForTimeout(150);
  const comms = await page.textContent('#view-comms');
  for (const t of ['Довіра', 'Симпатія', 'Близькість', 'Настрій:', 'Звіт']) if (!comms.includes(t)) errors.push('comms lacks: ' + t);
  await page.click('#jbar'); await page.waitForTimeout(150);
  if (!(await page.textContent('#jstat')).includes('енергія')) errors.push('journal header not translated: ' + await page.textContent('#jstat'));
  if (!(await page.getAttribute('#chatin', 'placeholder')).startsWith('Скажи щось')) errors.push('chat placeholder not translated');
  await page.fill('#chatin', 'Report Map Send');
  await page.click('#chatsend'); await page.waitForTimeout(600);
  const mine = await page.locator('.msg.me').last().textContent();
  if (mine !== 'Report Map Send') errors.push('the player\'s message was translated: ' + mine);
  await page.click('#jclose'); await page.waitForTimeout(100);

  // character editor and memory
  await page.locator('#view-comms button', { hasText: 'Персонаж' }).click(); await page.waitForTimeout(150);
  if (!(await page.textContent('#view-comms')).includes('Зберегти персонажа')) errors.push('editor not translated');
  const stageOpt = await page.evaluate(() => [...document.querySelectorAll('#ce-stage option')].map(o => o.value + '=' + o.textContent).join(','));
  if (stageOpt !== 'acquaintances=знайомі,friends=друзі,close=близькі,devoted=віддані') errors.push('stage options: ' + stageOpt);
  if (await page.inputValue('#ce-name') !== 'Lyra') errors.push('a field value was translated');
  await page.locator('#view-comms button', { hasText: /^Назад$/ }).click(); await page.waitForTimeout(100);
  await page.locator('#view-comms button', { hasText: 'Пам\'ять' }).click(); await page.waitForTimeout(150);
  if (!(await page.textContent('#view-comms')).includes('Ключові спогади')) errors.push('memory screen not translated');

  // settings, then back to English
  await page.click('nav button[data-view="settings"]'); await page.waitForTimeout(150);
  const set = await page.textContent('#view-settings');
  for (const t of ['Мова', 'ШІ компаньйона', 'Мова розмови', 'Експортувати сейв']) if (!set.includes(t)) errors.push('settings lack: ' + t);
  if (await page.inputValue('#ai-lang') !== 'Ukrainian') errors.push('conversation language select: ' + await page.inputValue('#ai-lang'));
  const misses = await page.evaluate(() => [...I18N.misses]);
  await page.screenshot({ path: 'shots/i18n-uk.png' });
  await page.selectOption('#ui-lang', 'en');
  await page.waitForLoadState('load'); await page.waitForTimeout(400);
  if (await nav() !== 'Map,Comms,Ship,Settings') errors.push('back to English: ' + await nav());
  const chatLang2 = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).companion.settings.lang);
  if (chatLang2 !== 'English') errors.push('conversation language did not follow back: ' + chatLang2);

  // Russian: tabs, the station, the conversation language follows
  await page.click('nav button[data-view="settings"]');
  await page.selectOption('#ui-lang', 'ru');
  await page.waitForLoadState('load'); await page.waitForTimeout(400);
  if (await nav() !== 'Карта,Связь,Корабль,Настройки') errors.push('Russian tabs: ' + await nav());
  if (!(await page.textContent('#panel')).includes('Продать груз')) errors.push('Russian station panel');
  const chatLang3 = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('spacedream.save')).data).companion.settings.lang);
  if (chatLang3 !== 'Russian') errors.push('conversation language did not follow to Russian: ' + chatLang3);
  misses.push(...await page.evaluate(() => [...I18N.misses]));
  await page.screenshot({ path: 'shots/i18n-ru.png' });

  // an encounter and a fight in Ukrainian: the game's own messages are translated too
  const SD = require('../src/logic.js'), C = require('../src/companion.js');
  const run = (st, secs) => { for (let i = 0; i < secs * 10; i++) SD.tick(st, 0.1); };
  let g;
  for (let seed = 1; seed < 3000; seed++) {
    g = SD.newGame(seed); g.sector = 2; g.stats.trips = 5;
    g.companion.character = C.defaultCharacter(); g.companion.memory = C.newMemory(); g.companion.settings.lang = 'Ukrainian';
    SD.startTravel(g, { kind: 'asteroid', id: SD.sectorOf(g).asteroids[0].id }); run(g, 400);
    if (g.encounter && g.encounter.type === 'pirates') break;
  }
  const page2 = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page2.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page2.addInitScript(v => { localStorage.setItem('spacedream.uilang', 'uk'); if (!localStorage.getItem('test-seeded')) { localStorage.setItem('spacedream.save', v); localStorage.setItem('test-seeded', '1'); } }, SD.serialize(g));
  await page2.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html')));
  await page2.waitForSelector('.card.enc'); await page2.waitForTimeout(200);
  const enc = await page2.textContent('.card.enc');
  for (const t of ['Пірати', 'перетинає нам курс', 'Тікати', 'Відкупитися', 'Домовитися', 'Битися']) if (!enc.includes(t)) errors.push('encounter lacks: ' + t);
  await page2.locator('.card.enc button', { hasText: /^Битися/ }).click(); await page2.waitForTimeout(250);
  const fight = await page2.textContent('#screen-combat');
  for (const t of ['Твій корабель', 'Хід 1/10', 'Далі:', 'Вогонь', 'Ухилитись', 'Авто']) if (!fight.includes(t)) errors.push('combat screen lacks: ' + t);
  await page2.locator('#screen-combat button', { hasText: /^Вогонь/ }).click(); await page2.waitForTimeout(250);
  await page2.locator('#screen-combat button', { hasText: /^Авто/ }).click();
  await page2.waitForSelector('.cbresult');
  const res = await page2.textContent('.cbresult h2');
  if (!/Перемога|Вони втекли|Втекли|Абордаж|Кораблі розійшлися/.test(res)) errors.push('result title: ' + res);
  await page2.screenshot({ path: 'shots/i18n-uk-fight.png', fullPage: true });
  misses.push(...await page2.evaluate(() => [...I18N.misses]));

  console.log('Still in English (no translation yet):\n' + [...new Set(misses)].map(m => '  · ' + m).join('\n'));
  // 0.15.3 (a friend's screenshot): the game's own template lines in the chat (a contact's line, her canned answer) are
  // translated; her and the player's own words are not
  const p3 = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await p3.addInitScript(() => { localStorage.setItem('spacedream.uilang', 'ru'); localStorage.setItem('spacedream.journal', JSON.stringify({ list: [
    { k: 'npc', text: 'The smelter does not wait. Neither do I.', g: 1, who: 'Yara Novak' }, { k: 'her', text: 'Straight talk. I like that.', g: 1 },
    { k: 'her', text: 'Straight talk. I like that.' }, { k: 'me', text: 'Refuelled +41.' }], seen: 0, unread: { her: 1, other: 1 } })); });
  await p3.goto('file://' + path.join(__dirname, (process.env.SD_PAGE || '../dist/spacedream.html')));
  await p3.waitForTimeout(500); await p3.click('#jbar'); await p3.waitForTimeout(500);
  const msgs = await p3.evaluate(() => [...document.querySelectorAll('#chatlog .msg')].slice(-4).map(x => x.textContent));
  if (!/Плавильня не ждёт/.test(msgs[0]) || !/Говорит прямо/.test(msgs[1])) errors.push('template lines in the chat not translated: ' + msgs.join(' | '));
  if (!/Straight talk/.test(msgs[2]) || !/Refuelled/.test(msgs[3])) errors.push('her or the player\'s own words were translated: ' + msgs.join(' | '));
  await p3.close();
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
