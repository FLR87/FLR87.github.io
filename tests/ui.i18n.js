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
  if (!(await page.textContent('#say')).includes('Системи в мережі')) errors.push('her first line not translated: ' + await page.textContent('#say'));
  await page.locator('#panel button', { hasText: 'Покращення' }).click();
  await page.waitForTimeout(150);
  if (!(await page.textContent('#panel')).includes('Броня корпусу')) errors.push('upgrade names not translated');

  // ship tab
  await page.click('nav button[data-view="ship"]'); await page.waitForTimeout(150);
  const ship = await page.textContent('#view-ship');
  for (const t of ['Трюм', 'Кобальт', 'Екіпаж', 'Енергія']) if (!ship.includes(t)) errors.push('ship tab lacks: ' + t);

  // comms: her card; the player's own words stay as typed
  await page.click('nav button[data-view="comms"]'); await page.waitForTimeout(150);
  const comms = await page.textContent('#view-comms');
  for (const t of ['Довіра', 'Симпатія', 'Близькість', 'Настрій:', 'Звіт']) if (!comms.includes(t)) errors.push('comms lacks: ' + t);
  if (!(await page.getAttribute('#chatin', 'placeholder')).startsWith('Скажи щось')) errors.push('chat placeholder not translated');
  await page.fill('#chatin', 'Report Map Send');
  await page.click('#chatsend'); await page.waitForTimeout(600);
  const mine = await page.locator('.msg.me').last().textContent();
  if (mine !== 'Report Map Send') errors.push('the player\'s message was translated: ' + mine);

  // character editor and memory
  await page.locator('#view-comms button', { hasText: 'Персонаж' }).click(); await page.waitForTimeout(150);
  if (!(await page.textContent('#view-comms')).includes('Зберегти персонажа')) errors.push('editor not translated');
  const stageOpt = await page.evaluate(() => [...document.querySelectorAll('#ce-stage option')].map(o => o.value + '=' + o.textContent).join(','));
  if (stageOpt !== 'acquaintances=знайомі,friends=друзі,close=близькі,devoted=віддані') errors.push('stage options: ' + stageOpt);
  if (await page.inputValue('#ce-name') !== 'Lyra') errors.push('a field value was translated');
  await page.locator('#view-comms button', { hasText: 'Назад до чату' }).click(); await page.waitForTimeout(100);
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

  console.log('Still in English (no translation yet):\n' + misses.map(m => '  · ' + m).join('\n'));
  console.log({ errors });
  await browser.close();
  if (errors.length) process.exit(1);
})();
