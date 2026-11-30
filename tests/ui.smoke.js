// Browser smoke test: node tests/ui.smoke.js  (plays one short loop on a phone-sized screen)
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.join(__dirname, '../dist/spacedream.html'));
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'shots/1-station.png', fullPage: true });

  // pick the nearest non-hazard asteroid
  const id = await page.evaluate(() => {
    const gs = [...document.querySelectorAll('g[data-kind="asteroid"]')];
    return gs[0].dataset.id;
  });
  await page.dispatchEvent(`g[data-kind="asteroid"][data-id="${id}"]`, 'pointerdown');
  await page.waitForTimeout(200);
  await page.screenshot({ path: 'shots/2-selected.png', fullPage: true });
  await page.click('button:has-text("Fly here")');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'shots/3-flying.png', fullPage: true });
  await page.click('button:has-text("Stop engines")');
  await page.waitForSelector('text=Drifting in open space');
  await page.screenshot({ path: 'shots/3b-drifting.png', fullPage: true });
  await page.dispatchEvent(`g[data-kind="asteroid"][data-id="${id}"]`, 'pointerdown');
  await page.click('button:has-text("Fly here")');
  await page.waitForSelector('button:has-text("Drill")', { timeout: 40000 });
  for (let i = 0; i < 3; i++) {
    await page.click('button:has-text("Drill")');
    await page.waitForTimeout(3300);
  }
  await page.screenshot({ path: 'shots/4-drilled.png', fullPage: true });
  await page.click('button:has-text("Return to station")');
  await page.waitForSelector('button:has-text("Sell cargo")', { timeout: 40000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'shots/5-back.png', fullPage: true });
  await page.click('button:has-text("Sell cargo")');
  await page.waitForTimeout(300);
  const credits = await page.textContent('#credits');
  await page.screenshot({ path: 'shots/6-sold.png', fullPage: true });

  // reload: save must persist
  await page.reload();
  await page.waitForTimeout(400);
  const after = await page.textContent('#credits');
  await page.click('nav button:has-text("Ship")');
  await page.screenshot({ path: 'shots/7-ship.png', fullPage: true });
  await page.click('nav button:has-text("Settings")');
  await page.screenshot({ path: 'shots/8-settings.png', fullPage: true });
  console.log({ credits, afterReload: after, errors });
  await browser.close();
  if (errors.length || credits !== after) process.exit(1);
})();
