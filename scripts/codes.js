// Activation codes. The app only holds a short hash of each code, so the codes themselves never enter the repo.
//   node scripts/codes.js new <count> <label> <outfile>   make codes: hashes go to keys/valid.txt, the codes to <outfile> (outside the repo)
//   node scripts/codes.js revoke <code> [note]            stop a code (a refund): its hash goes to keys/revoked.txt
//   node scripts/codes.js check <code>                    valid, revoked, or unknown
// Then: npm run build. A code looks like NQ-7K2M-P9QX-4TRB (12 Crockford base32 characters = 60 bits).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..'), dir = path.join(root, 'keys');
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
// must match keyNorm() in the app
const norm = s => {
  const hit = String(s || '').match(/N\s*Q[\s\-–]*([0-9A-Z]{4})[\s\-–]*([0-9A-Z]{4})[\s\-–]*([0-9A-Z]{4})(?![0-9A-Z])/i);
  if (hit) s = hit[1] + hit[2] + hit[3];
  s = String(s || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).toUpperCase().replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
  return s.length === 14 && s.startsWith('NQ') ? s.slice(2) : s;
};
const hash = body => crypto.createHash('sha256').update('naqa:' + body).digest('hex').slice(0, 16);
const read = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').map(l => l.split(' ')[0]).filter(h => /^[0-9a-f]{16}$/.test(h)) : [];
const VALID = path.join(dir, 'valid.txt'), REVOKED = path.join(dir, 'revoked.txt');
const [cmd, a, b, c] = process.argv.slice(2);
fs.mkdirSync(dir, { recursive: true });

if (cmd === 'new') {
  const n = parseInt(a, 10), label = (b || '').replace(/\s+/g, '-'), out = c && path.resolve(c);
  if (!(n > 0 && n <= 5000) || !label || !out) { console.error('usage: new <count 1-5000> <label> <outfile>'); process.exit(1); }
  if (!path.relative(root, out).startsWith('..')) { console.error('write the codes outside the repo, they are secret'); process.exit(1); }
  const have = new Set(read(VALID)), codes = [];
  while (codes.length < n) {
    let body = ''; for (let i = 0; i < 12; i++) body += ABC[crypto.randomInt(32)];
    const h = hash(body); if (have.has(h)) continue; have.add(h);
    codes.push('NQ-' + body.match(/.{4}/g).join('-'));
  }
  fs.appendFileSync(VALID, codes.map(k => hash(norm(k)) + ' ' + label).join('\n') + '\n');
  fs.writeFileSync(out, codes.join('\n') + '\n');
  console.log(n, 'codes ->', out, '| total valid:', have.size);
} else if (cmd === 'revoke') {
  const body = norm(a); if (body.length !== 12) { console.error('not a code'); process.exit(1); }
  fs.appendFileSync(REVOKED, hash(body) + ' ' + (b || '').replace(/\s+/g, '-') + '\n');
  console.log('revoked', a, read(VALID).includes(hash(body)) ? '' : '(it was not in the valid list)');
} else if (cmd === 'check') {
  const h = hash(norm(a));
  console.log(read(REVOKED).includes(h) ? 'revoked' : read(VALID).includes(h) ? 'valid' : 'unknown');
} else { console.error('commands: new, revoke, check'); process.exit(1); }
