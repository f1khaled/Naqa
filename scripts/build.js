// Builds index.html from src/index.template.html by inlining the Lucide icon set (ISC).
// Usage: node scripts/build.js   (requires `npm i lucide-static@0.460.0` once, or an existing icons.json)
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const tpl = fs.readFileSync(path.join(root, 'src/index.template.html'), 'utf8');
const srcDir = process.env.LUCIDE_DIR || path.join(root, 'node_modules/lucide-static/icons');
// Required: direct ic('x') / data-i="x" usages. Optional: any quoted token that names a Lucide icon (data tables, ternaries).
const required = new Set([...tpl.matchAll(/(?:ic\(\s*'|data-i=")([a-z0-9-]+)/g)].map(m => m[1]));
const quoted = [...tpl.matchAll(/'([a-z][a-z0-9-]+)'/g)].map(m => m[1]).filter(n => fs.existsSync(path.join(srcDir, n + '.svg')));
const used = [...new Set([...required, ...quoted])];
const icons = {}; const missing = [];
for (const n of used) {
  const f = path.join(srcDir, n + '.svg');
  if (!fs.existsSync(f)) { missing.push(n); continue; }
  icons[n] = fs.readFileSync(f, 'utf8').replace(/[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>[\s\S]*/, '').replace(/\s*\n\s*/g, '').replace(/ \/>/g, '/>');
}
if (missing.length) { console.error('Missing icons:', missing.join(', ')); process.exit(1); }
// Daily voice messages: media/audio/day-NN.(m4a|mp3|aac). The app only offers the days found here.
const audioDir = path.join(root, 'media/audio'), audio = {};
if (fs.existsSync(audioDir)) for (const f of fs.readdirSync(audioDir).sort()) {
  const m = f.match(/^day-(\d{2})\.(m4a|mp3|aac)$/);
  // ?v= changes when a day is re-recorded, so the cached copy is replaced
  if (m && +m[1] >= 1 && +m[1] <= 30) audio[+m[1]] = f + '?v=' + fs.statSync(path.join(audioDir, f)).size.toString(36);
}
// Their text ("read it instead") comes from content/audio-scripts.md -> media/transcripts.json
const scripts = path.join(root, 'content/audio-scripts.md');
if (fs.existsSync(scripts)) {
  const toInt = t => +t.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const body = fs.readFileSync(scripts, 'utf8').split('\n## مقاطع الموشن')[0], tr = {};
  for (const sec of body.split('\n### ').slice(1)) {
    const nl = sec.indexOf('\n'), m = sec.slice(0, nl).match(/^اليوم ([٠-٩]+)/);
    if (m) tr[toInt(m[1])] = sec.slice(nl).replace(/\n---[\s\S]*$/, '').trim();
  }
  fs.mkdirSync(path.join(root, 'media'), { recursive: true });
  fs.writeFileSync(path.join(root, 'media/transcripts.json'), JSON.stringify(tr));
}
// Activation codes: only 8-byte hashes reach the page (keys/*.txt, made by scripts/codes.js)
const hashes = f => { const p = path.join(root, 'keys', f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').split('\n').map(l => l.split(' ')[0]).filter(h => /^[0-9a-f]{16}$/.test(h)) : []; };
const valid = hashes('valid.txt'), revoked = hashes('revoked.txt');
const b64 = list => Buffer.from(list.join(''), 'hex').toString('base64');
// the version shown under «أنا» is the service-worker cache number, so it changes with every release
const ver = +((fs.readFileSync(path.join(root, 'sw.js'), 'utf8').match(/naqa-v(\d+)/) || [])[1] || 0);
fs.writeFileSync(path.join(root, 'index.html'), tpl.replace('__VER__', ver).replace('__ICONS__', JSON.stringify(icons)).replace('__AUDIO__', JSON.stringify(audio))
  .replace('__KEYS__', JSON.stringify(b64(valid))).replace('__REVOKED__', JSON.stringify(b64(revoked))));
console.log('index.html built with', Object.keys(icons).length, 'icons,', Object.keys(audio).length, 'voice messages and', valid.length, 'activation codes' + (revoked.length ? ' (' + revoked.length + ' revoked)' : ''));
