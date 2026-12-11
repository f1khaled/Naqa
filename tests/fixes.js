// Fixes from the five-tester round: a pouch marks only its own plan day, the gradual hold keeps the old
// allowance, the gradual counter after day 28 sees logged pouches, restart clears the old plan, dual forms,
// and a pasted order message still finds the code.
const { chromium, devices } = require('playwright');
const URL = process.env.NAQA_URL || 'http://localhost:8765/index.html';

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const errs = [], R = [];
  const ok = (name, cond, extra = '') => R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  // 10pm on day 2 of a quit that started 1:30pm the day before (the night case)
  await p.clock.install({ time: new Date('2026-12-20T22:00:00') });
  await p.goto(URL); await p.waitForTimeout(500);
  const setUser = async (o, back) => {
    await p.evaluate(([o, back]) => {
      const s = normalize(Object.assign({}, defaults(), { onboarded: true, askedMissed: dateKey(), lastBackup: Date.now(), legendSeen: true }, o));
      if (back != null) s.startDateISO = new Date(Date.now() - back * 864e5).toISOString();
      s.trustBefore = Date.now(); s.badgesSeen = BADGES.map(x => x.id);
      localStorage.setItem('naqa_v2', JSON.stringify(s));
    }, [o, back]);
    await p.reload(); await p.waitForTimeout(500);
  };

  await setUser({ quitMode: 'cold_turkey', startDateISO: new Date('2026-12-19T13:30:00').toISOString() });
  await p.evaluate(() => go('today')); await p.waitForTimeout(200);
  await p.click('[data-action="usedPouch"]'); await p.waitForTimeout(400);
  await p.click('#us-save'); await p.waitForTimeout(400);
  const night = await p.evaluate(() => { const m = metrics(); return { day: m.day, d1: dayStatus(1, m), d2: overOn(2, m) }; });
  ok('a pouch at night marks its own day, not the clean one before', night.day === 2 && night.d1 === 'done' && night.d2, JSON.stringify(night));

  // gradual hold: day 8, allowance dropped 6 -> 4; holding keeps 6 for days 8-14 only
  await setUser({ quitMode: 'gradual', dailyPouches: 8 }, 7.3);
  const hold = await p.evaluate(() => { ACTIONS.taperHold(); const m = metrics(); return { now: m.allowed, d7: dayLimit(7, m), d8: dayLimit(8, m), d14: dayLimit(14, m), d15: dayLimit(15, m), a15: allowance(15) }; });
  ok('holding keeps the allowance they struggled with', hold.now === 6 && hold.d8 === 6 && hold.d14 === 6, JSON.stringify(hold));
  ok('the hold ends on a day boundary', hold.d15 === hold.a15 && hold.d7 === 6, JSON.stringify(hold));

  // gradual after day 28: a logged pouch restarts the nicotine-free time
  await setUser({ quitMode: 'gradual', dailyPouches: 8 }, 31.5);
  const before = await p.evaluate(() => metrics().cleanH);
  await p.evaluate(() => { state.slips.push({ ts: Date.now() - 36e5, lesson: '', pouches: 1 }); save(); });
  const after = await p.evaluate(() => { const m = metrics(); return { h: m.cleanH, st: dayStatus(32, Object.assign({}, m, { day: 33 })) }; });
  ok('gradual counter sees a pouch after day 28', before > 48 && after.h < 2, JSON.stringify({ before, after }));

  // restart the challenge: the new day 1 starts empty
  await setUser({ quitMode: 'cold_turkey' }, 9.5);
  await p.evaluate(() => { state.tasks['1'] = { audio: true, ch: true }; state.tasks['3'] = { ch: true }; state.completedChallenges = { 1: true, 3: true }; save(); ACTIONS.resetCounter(); });
  await p.waitForTimeout(400); await p.click('#rs-go'); await p.waitForTimeout(400);
  const rs = await p.evaluate(() => ({ day: metrics().day, tasks: Object.keys(state.tasks), ch: Object.keys(state.completedChallenges).length }));
  ok('restart starts an empty day 1', rs.day === 1 && !rs.tasks.includes('1') && !rs.tasks.includes('3') && rs.ch === 0, JSON.stringify(rs));

  // dual forms on the big counter
  const forms = await p.evaluate(() => {
    const keep = state.startDateISO, out = {};
    state.startDateISO = new Date(Date.now() - 5 * 6e4).toISOString(); let c = counterParts(metrics()); out.min5 = c.big + ' ' + c.unit;
    state.startDateISO = new Date(Date.now() - 2.2 * 36e5).toISOString(); c = counterParts(metrics()); out.h2 = c.big + ' ' + c.unit;
    state.startDateISO = keep; return out;
  });
  ok('dual and plural on the counter', /دقائق/.test(forms.min5) && /^ساعتين/.test(forms.h2), JSON.stringify(forms));

  // a start date set in the past: the days before they first opened the app get one question, not just the last 7
  await p.evaluate(() => {
    const s = normalize(Object.assign({}, defaults(), { onboarded: true, quitMode: 'cold_turkey', lastBackup: Date.now(), legendSeen: true }));
    s.startDateISO = new Date(Date.now() - 20.3 * 864e5).toISOString(); s.badgesSeen = BADGES.map(x => x.id);
    s.seen = { a: [Date.now() - 1.2 * 864e5, Date.now() - 864e5] };
    localStorage.setItem('naqa_v2', JSON.stringify(s));
  });
  await p.reload(); await p.waitForTimeout(1500);
  const pre = await p.evaluate(() => ({ sheet: !!document.querySelector('#pre-yes'), pre: preUseDays(metrics()).length }));
  await p.click('#pre-yes').catch(() => {}); await p.waitForTimeout(500);
  const filled = await p.evaluate(() => { const m = metrics(); return { unknown: unknownDays(m).length, clean: cleanDays(m) }; });
  ok('a past start date asks once about all the days before the app, and «yes» fills the tree', pre.sheet && pre.pre >= 18 && filled.unknown === 0 && filled.clean === 20, JSON.stringify({ pre, filled }));

  // a whole pasted order message
  ok('code is found inside a pasted message', await p.evaluate(() => keyNorm('شكراً لطلبك! رمزك: nq-3qtz-p9j3-y1ex — احتفظ فيه') === '3QTZP9J3Y1EX'));

  await b.close();
  console.log(R.join('\n'));
  console.log(errs.join('\n') || 'NO ERRORS');
  process.exit(R.some(r => r.startsWith('FAIL')) || errs.length ? 1 : 0);
})();
