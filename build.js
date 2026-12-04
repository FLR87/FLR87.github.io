// Build: node build.js  ->  dist/spacedream.html (one self-contained file, works offline on PC and phone)
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, 'src/index.html'), 'utf8');
const logic = fs.readFileSync(path.join(__dirname, 'src/logic.js'), 'utf8');
if (!html.includes('/*LOGIC*/')) throw new Error('placeholder missing');
const companion = fs.readFileSync(path.join(__dirname, 'src/companion.js'), 'utf8');
const uiCompanion = fs.readFileSync(path.join(__dirname, 'src/ui-companion.js'), 'utf8');
const avatar = fs.readFileSync(path.join(__dirname, 'src/avatar-lyra.js'), 'utf8');   // 0.13.1: the default Lyra's picture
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
fs.writeFileSync(path.join(site, 'index.html'), page.replace('/* companion UI: ui-companion.js */', () => uiCompanion));
fs.writeFileSync(path.join(site, 'logic.js'), logicStamped);
fs.writeFileSync(path.join(site, 'companion.js'), companion);
fs.writeFileSync(path.join(site, 'i18n.js'), i18n);
fs.writeFileSync(path.join(site, 'avatar.js'), avatar);
fs.copyFileSync(path.join(__dirname, 'tools/SpaceDream-ComfyUI-Setup.bat'), path.join(site, 'SpaceDream-ComfyUI-Setup.bat'));   // 0.13.4: the one-click ComfyUI installer
console.log('site/ written');
