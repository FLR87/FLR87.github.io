// Build: node build.js  ->  dist/spacedream.html (one self-contained file, works offline on PC and phone)
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, 'src/index.html'), 'utf8');
const logic = fs.readFileSync(path.join(__dirname, 'src/logic.js'), 'utf8');
if (!html.includes('/*LOGIC*/')) throw new Error('placeholder missing');
const companion = fs.readFileSync(path.join(__dirname, 'src/companion.js'), 'utf8');
const uiCompanion = fs.readFileSync(path.join(__dirname, 'src/ui-companion.js'), 'utf8');
for (const ph of ['/*COMPANION*/', '/*UI_COMPANION*/']) if (!html.includes(ph)) throw new Error('placeholder missing ' + ph);
const out = html.replace('/*LOGIC*/', () => logic).replace('/*COMPANION*/', () => companion).replace('/*UI_COMPANION*/', () => uiCompanion);
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
const build = (logic.match(/BUILD = '([^']+)'/) || [])[1];
if (!build) throw new Error('BUILD constant missing in logic.js');
const name = `spacedream-v${build}.html`;
fs.writeFileSync(path.join(__dirname, 'dist', name), out);
fs.writeFileSync(path.join(__dirname, 'dist/spacedream.html'), out);   // stable name for tests
console.log('built dist/' + name, (out.length / 1024).toFixed(1) + ' KB');
