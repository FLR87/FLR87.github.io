// Build: node build.js  ->  dist/spacedream.html (one self-contained file, works offline on PC and phone)
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, 'src/index.html'), 'utf8');
const logic = fs.readFileSync(path.join(__dirname, 'src/logic.js'), 'utf8');
if (!html.includes('/*LOGIC*/')) throw new Error('placeholder missing');
const companion = fs.readFileSync(path.join(__dirname, 'src/companion.js'), 'utf8');
const uiCompanion = fs.readFileSync(path.join(__dirname, 'src/ui-companion.js'), 'utf8');
const avatar = fs.readFileSync(path.join(__dirname, 'src/avatar-lyra.js'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, 'src/avatar-presets.js'), 'utf8');   // 0.13.1: the default Lyra's picture; 0.17.7: the ready companions' pictures
for (const ph of ['/*COMPANION*/', '/*UI_COMPANION*/', '/*AVATAR*/']) if (!html.includes(ph)) throw new Error('placeholder missing ' + ph);
// i18n: the engine and every dictionary (src/lang-*.js), one script
const i18n = [fs.readFileSync(path.join(__dirname, 'src/i18n.js'), 'utf8')].concat(
  fs.readdirSync(path.join(__dirname, 'src')).filter(f => /^lang-[a-z]+\.js$/.test(f)).sort().map(f => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8'))).join('\n');
if (!html.includes('/*I18N*/')) throw new Error('placeholder missing /*I18N*/');
const out = html.replace('/*I18N*/', () => i18n).replace('/*LOGIC*/', () => logic).replace('/*COMPANION*/', () => companion).replace('/*AVATAR*/', () => avatar).replace('/*UI_COMPANION*/', () => uiCompanion);
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
const build = (logic.match(/BUILD = '([^']+)'/) || [])[1];
if (!build) throw new Error('BUILD constant missing in logic.js');
const counterFile = path.join(__dirname, 'build-number.txt');
const n = (parseInt(fs.existsSync(counterFile) ? fs.readFileSync(counterFile, 'utf8') : '0', 10) || 0) + 1;
fs.writeFileSync(counterFile, String(n));
const full = `${build}.${n}`;
const stamped = out.replace(`BUILD = '${build}'`, `BUILD = '${full}'`);
const name = `spacedream-v${build}.html`;
fs.writeFileSync(path.join(__dirname, 'dist', name), stamped);
fs.writeFileSync(path.join(__dirname, 'dist/spacedream.html'), stamped);
console.log('build', full);
console.log('built dist/' + name, (out.length / 1024).toFixed(1) + ' KB');

// ---- site/ : the same game split into files for GitHub Pages (only changed files need to be pushed) ----
const site = path.join(__dirname, 'site');
fs.mkdirSync(site, { recursive: true });
const logicStamped = logic.replace(`BUILD = '${build}'`, `BUILD = '${full}'`);
const page = html
  // ?v=<build> makes the browser fetch fresh JS with a fresh page (Pages caches files for ~10 min, mixed versions could break)
  .replace('<script>\n/*I18N*/\n</script>', `<script src="i18n.js?v=${full}"></script>`)
  .replace('<script>\n/*LOGIC*/\n</script>', `<script src="logic.js?v=${full}"></script>`)
  .replace('<script>\n/*COMPANION*/\n</script>', `<script src="companion.js?v=${full}"></script>`)
  .replace('<script>\n/*AVATAR*/\n</script>', `<script src="avatar.js?v=${full}"></script>`)
  .replace('/*UI_COMPANION*/', '/* companion UI: ui-companion.js */');
if (page.includes('/*LOGIC*/') || page.includes('/*COMPANION*/') || page.includes('/*AVATAR*/') || page.includes('/*I18N*/')) throw new Error('site split failed');
// the companion UI code lives inside the main page script (it shares its scope), so it stays inline
const sitePage = page.replace('/* companion UI: ui-companion.js */', () => uiCompanion);
// 0.16.4: the beta. Once stable/ exists, the site's root serves that approved snapshot and the fresh build goes to site/beta/
// with its own save, journal, photo queue and map camera (the API key, the language, pictures and settings stay shared).
// The first open of the beta copies the main save (the main one is never changed). node build.js --promote makes the fresh build stable.
const BETA_KEYS = ['save', 'journal', 'photoq', 'cam', 'slots', 'slot'];
function betaPage(p) {
  for (const k of BETA_KEYS) { const a = `'spacedream.${k}'`; if (!p.includes(a)) throw new Error('beta key missing ' + a); p = p.split(a).join(`'spacedream-beta.${k}'`); }
  const ld = 'try { raw = localStorage.getItem(SAVE_KEY); } catch (e) {}';
  if (!p.includes(ld)) throw new Error('beta: the save loader changed');
  p = p.replace(ld, "try { raw = localStorage.getItem(SAVE_KEY) || localStorage.getItem('spacedream.save'); } catch (e) {}   // the beta starts from a copy of the main save");
  p = p.replace(/<title>([^<]*)<\/title>/, '<title>$1 BETA</title>');
  return p.replace('</body>', '<div style="position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:999;background:#a33;color:#fff;font:bold 10px sans-serif;padding:1px 8px;border-radius:0 0 6px 6px;pointer-events:none">BETA</div>\n</body>');
}
function writeSite(dir, beta) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), beta ? betaPage(sitePage) : sitePage);
  fs.writeFileSync(path.join(dir, 'logic.js'), logicStamped);
  fs.writeFileSync(path.join(dir, 'companion.js'), companion);
  fs.writeFileSync(path.join(dir, 'i18n.js'), i18n);
  fs.writeFileSync(path.join(dir, 'avatar.js'), avatar);
  fs.copyFileSync(path.join(__dirname, 'tools/SpaceDream-ComfyUI-Setup.bat'), path.join(dir, 'SpaceDream-ComfyUI-Setup.bat'));   // 0.13.4: the one-click ComfyUI installer
}
const stable = path.join(__dirname, 'stable'), promote = process.argv.includes('--promote');
if (promote) { writeSite(stable, false); console.log('stable/ promoted to ' + full); }
if (fs.existsSync(stable)) {
  for (const f of fs.readdirSync(stable)) fs.copyFileSync(path.join(stable, f), path.join(site, f));
  writeSite(path.join(site, 'beta'), true);
  console.log('site/ written: the root is stable/, the fresh build is site/beta/');
} else { writeSite(site, false); console.log('site/ written'); }
// 0.19 (prototype): the new ship fight on its own page, straight into a fight (src/fight.js + src/fight-proto.html)
const fightPage = fs.readFileSync(path.join(__dirname, 'src/fight-proto.html'), 'utf8');
if (!fightPage.includes('/*FIGHT*/')) throw new Error('placeholder missing /*FIGHT*/');
const fightOut = fightPage.replace('/*FIGHT*/', () => fs.readFileSync(path.join(__dirname, 'src/fight.js'), 'utf8'));
fs.writeFileSync(path.join(__dirname, 'dist/fight.html'), fightOut);
fs.writeFileSync(path.join(fs.existsSync(stable) ? path.join(site, 'beta') : site, 'fight.html'), fightOut);
console.log('fight test: dist/fight.html, site/' + (fs.existsSync(stable) ? 'beta/' : '') + 'fight.html');
// 0.19 (side page): watch a film together with the companion (src/watch.js + src/watch.html). It reads the game save, never writes it.
const watchPage = fs.readFileSync(path.join(__dirname, 'src/watch.html'), 'utf8');
for (const ph of ['/*LOGIC*/', '/*COMPANION*/', '/*WATCH*/']) if (!watchPage.includes(ph)) throw new Error('watch placeholder missing ' + ph);
const watchOut = watchPage.replace('/*LOGIC*/', () => logicStamped).replace('/*COMPANION*/', () => companion)
  .replace('/*WATCH*/', () => fs.readFileSync(path.join(__dirname, 'src/watch.js'), 'utf8'));
fs.writeFileSync(path.join(__dirname, 'dist/watch.html'), watchOut);
fs.writeFileSync(path.join(fs.existsSync(stable) ? path.join(site, 'beta') : site, 'watch.html'), watchOut);
console.log('watch together: dist/watch.html, site/' + (fs.existsSync(stable) ? 'beta/' : '') + 'watch.html');
