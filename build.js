// Build: node build.js  ->  dist/spacedream.html (one self-contained file, works offline on PC and phone)
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, 'src/index.html'), 'utf8');
const logic = fs.readFileSync(path.join(__dirname, 'src/logic.js'), 'utf8');
if (!html.includes('/*LOGIC*/')) throw new Error('placeholder missing');
const out = html.replace('/*LOGIC*/', () => logic);
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist/spacedream.html'), out);
console.log('built dist/spacedream.html', (out.length / 1024).toFixed(1) + ' KB');
