// Builds netlify/functions/_verses.json from the verse list in index.html (the only copy you edit).
// Netlify runs this on every deploy (netlify.toml).
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const m = html.match(/const V = (\[[\s\S]*?\n\s*\]);/);
if (!m) throw new Error('Verse list not found in index.html');
const verses = vm.runInNewContext('(' + m[1] + ')').map(({ r, t }) => ({ r, t }));
if (verses.length < 20) throw new Error('Verse list looks wrong: ' + verses.length);
fs.writeFileSync(path.join(root, 'netlify/functions/_verses.json'), JSON.stringify(verses, null, 1) + '\n');
console.log('verses:', verses.length);
