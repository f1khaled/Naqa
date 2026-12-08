// Activation gate: code screen, wrong / short / revoked codes, a valid code opens the app and stays open,
// a revoked code locks it again, the iPhone install guide, and the in-app browser (TikTok) screen.
// The gate is off on localhost, so the test opens ?gate=1 and swaps in hashes of its own test codes.
const { chromium, devices } = require('playwright');
const crypto = require('crypto');
const h8 = body => crypto.createHash('sha256').update('naqa:' + body).digest('hex').slice(0, 16);
const b64 = list => Buffer.from(list.join(''), 'hex').toString('base64');
const GOOD = 'TEST00000001', BAD_REVOKED = 'TEST00000002';
const URL = (process.env.NAQA_URL || 'http://localhost:8765/index.html') + '?gate=1';

(async () => {
  const b = await chromium.launch();
  const errs = [], R = [];
  const ok = (name, cond, extra = '') => R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
  const page = async (ctxOpts = {}, init) => {
    const ctx = await b.newContext({ deviceScaleFactor: 1, serviceWorkers: 'block', ...ctxOpts });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
    if (init) await p.addInitScript(init);
    await p.route('**/index.html*', async r => {
      const res = await r.fetch(); let html = await res.text();
      html = html.replace(/const KEYS = "[^"]*";/, `const KEYS = "${b64([h8(GOOD), h8(BAD_REVOKED)])}";`)
        .replace(/const REVOKED = "[^"]*";/, `const REVOKED = "${b64([h8(BAD_REVOKED)])}";`);
      r.fulfill({ response: res, body: html, headers: { ...res.headers(), 'content-type': 'text/html; charset=utf-8' } });
    });
    await p.goto(URL); await p.waitForTimeout(700);
    return p;
  };
  const gateShown = p => p.isVisible('#gate');
  const err = p => p.textContent('#gate-err');
  const tryCode = async (p, code) => { await p.fill('#gate-code', code); await p.click('#gate-actions .btn'); await p.waitForTimeout(400); };

  // desktop: straight to the code
  let p = await page({ viewport: { width: 420, height: 860 } });
  ok('gate shows the code screen first', await gateShown(p) && await p.isVisible('#gate-code') && await p.isHidden('#onb'));
  await tryCode(p, 'NQ-1234');
  ok('short code says it is incomplete', /ناقص/.test(await err(p)));
  await tryCode(p, 'NQ-ZZZZ-ZZZZ-ZZZZ');
  ok('wrong code is refused', /ما ضبط/.test(await err(p)) && await gateShown(p));
  await tryCode(p, 'NQ-TEST-0000-0002');
  ok('revoked code is refused', /موقوف/.test(await err(p)) && await gateShown(p));
  await tryCode(p, ' nq test oooo oooi ');
  ok('valid code typed loosely opens onboarding', !(await gateShown(p)) && await p.isVisible('#onb'));
  ok('it remembers the code', await p.evaluate(() => localStorage.getItem('naqa_key')) === GOOD);
  await p.reload(); await p.waitForTimeout(700);
  ok('stays open after reload', !(await gateShown(p)) && await p.isVisible('#onb'));
  // a user with a plan keeps it
  await p.evaluate(() => { const s = normalize(Object.assign({}, defaults(), { onboarded: true, startDateISO: new Date(Date.now() - 2 * 864e5).toISOString(), askedMissed: dateKey() })); localStorage.setItem('naqa_v2', JSON.stringify(s)); localStorage.removeItem('naqa_key'); });
  await p.reload(); await p.waitForTimeout(700);
  await tryCode(p, 'NQ-TEST-0000-0001');
  ok('an existing plan goes straight to today', !(await gateShown(p)) && await p.isHidden('#onb') && (await p.textContent('#view-today')).length > 50);
  await p.evaluate(() => localStorage.setItem('naqa_key', 'TEST00000002'));
  await p.reload(); await p.waitForTimeout(700);
  ok('a code revoked later locks the app', await gateShown(p));
  ok('plan data is kept while locked', await p.evaluate(() => JSON.parse(localStorage.getItem('naqa_v2')).onboarded === true));
  await p.goto(URL.replace('?gate=1', '')); await p.waitForTimeout(500);
  ok('no gate on a local dev server', !(await gateShown(p)));
  await p.context().close();

  // iPhone Safari, not added yet: install guide, then "continue in the browser"
  p = await page({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  ok('iPhone Safari shows how to add it', await gateShown(p) && /الشاشة الرئيسية/.test(await p.textContent('#gate-body')) && !(await p.isVisible('#gate-code')));
  await p.click('[data-action="gateSkip"]'); await p.waitForTimeout(300);
  ok('"continue in the browser" asks for the code', await p.isVisible('#gate-code'));
  await p.context().close();

  // iPhone home-screen app: the code right away
  p = await page({ ...devices['iPhone 13'], deviceScaleFactor: 1 }, () => Object.defineProperty(navigator, 'standalone', { get: () => true }));
  ok('home-screen app asks for the code', await p.isVisible('#gate-code'));
  await p.context().close();

  // TikTok in-app browser
  const tt = devices['iPhone 13'].userAgent + ' musical_ly_37.0.0 BytedanceWebview/d8a21c6';
  p = await page({ ...devices['iPhone 13'], deviceScaleFactor: 1, userAgent: tt });
  ok('TikTok browser says open it in Safari', /سفاري/.test(await p.textContent('#gate-body')) && await p.isVisible('[data-action="gateCopy"]'));
  await p.screenshot({ path: 'tests/output/gate-tiktok.png' });
  await p.context().close();

  await b.close();
  console.log(R.join('\n'));
  if (errs.length) console.log(errs.join('\n'));
  process.exit(R.some(r => r.startsWith('FAIL')) || errs.length ? 1 : 0);
})();
