const { chromium, devices } = require('playwright');
const fs = require('fs');
(async () => {
  fs.mkdirSync('tests/output', { recursive: true });
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = [], R = [];
  const ok = (name, cond, extra = '') => R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/fonts/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
  const shot = async (n, full) => { await p.waitForTimeout(400); await p.screenshot({ path: `tests/output/${n}.png`, fullPage: !!full }); };
  const tab = async t => { await p.evaluate(() => { if (!document.getElementById('sheet-layer').hidden) closeSheet(); state.badgesSeen = BADGES.map(b => b.id); document.querySelectorAll('.celebrate').forEach(e => e.remove()); }); await p.click(`.tab[data-tab="${t}"]`); await p.waitForTimeout(250); };
  await p.goto((process.env.NAQA_URL || 'http://localhost:8765/index.html')); await p.waitForTimeout(600);
  ok('no age gate', !(await p.isDisabled('[data-action="onbNext"]')) && !(await p.$('[data-action="onbAge"]')));
  ok('dark is default', await p.evaluate(() => document.documentElement.dataset.theme === 'dark' && state.theme === 'dark'));
  await p.fill('#o-name', 'سالم'); await shot('00-welcome');
  await p.click('[data-action="onbNext"]');
  await p.click('[data-action="onbTTFU"][data-v="0"]'); await p.click('[data-action="onbNight"]');
  await p.fill('#o-daily', '20'); await p.fill('#o-mg', '16');
  await p.click('[data-action="onbTrig"][data-v="coffee"]'); await p.click('[data-action="onbTrig"][data-v="gaming"]');
  await shot('01-usage', true); await p.click('[data-action="onbNext"]');
  await shot('02-path');
  ok('high dependence detected', (await p.textContent('#onb-body')).includes('عالٍ'));
  await p.click('[data-action="onbMode"][data-v="cold_turkey"]'); await p.click('[data-action="onbNRT"]'); await p.click('[data-action="onbNext"]');
  await p.click('[data-action="onbReason"][data-v="من أجل عائلتي"]'); await shot('02b-why', true); await p.click('[data-action="onbNext"]');
  ok('quit day defaults to «now», first and recommended', await p.evaluate(() => { const b = document.querySelector('[data-action="onbQuit"]'); return b.dataset.v === 'now' && b.getAttribute('aria-pressed') === 'true' && b.textContent.includes('موصى به') && document.querySelectorAll('[data-action="onbQuit"] .chip').length === 1; }));
  await p.click('[data-action="onbQuit"][data-v="d3"]'); await p.click('[data-action="onbNext"]'); await shot('03-plan');
  ok('onboarding has 5 steps', (await p.$$eval('#onb-steps i', a => a.length)) === 5);
  await p.click('[data-action="onbFinish"]'); await p.waitForTimeout(600);
  const big = await p.textContent('[data-live="big"]');
  ok('prep countdown says 3 days', big.trim() === '٣', big);
  await shot('04-prep');

  // Bug 1: export/import roundtrip keeps data
  await p.click('[data-action="quitNow"]'); await p.waitForTimeout(400);
  await p.evaluate(() => { state.supporter = { name: 'فهد', phone: '' }; state.shields.push({ when: 'شربت قهوتي', then: 'علك' }); state.letter = 'رسالة طويلة للاختبار هنا'; save(); });
  const snap = () => p.evaluate(() => JSON.stringify({ n: state.name, r: state.reasons, t: state.triggers, s: state.supporter, sh: state.shields.length, l: state.letter, nrt: state.useNRT, th: state.theme }));
  const dataBefore = await snap();
  fs.writeFileSync('tests/output/backup.json', await p.evaluate(() => JSON.stringify(state)));
  await p.evaluate(() => { state.name = 'X'; state.reasons = []; save(); });
  await p.setInputFiles('#import-file', 'tests/output/backup.json'); await p.waitForTimeout(500);
  const dataAfter = await snap();
  ok('import restores all data', dataBefore === dataAfter, dataAfter);

  // Bug 2: editing the goal must not reset the plan
  await p.evaluate(() => { state.startDateISO = new Date(Date.now() - 9.4 * 864e5).toISOString(); state.badgesSeen = ['h24', 'h72', 'd7']; state.askedMissed = dateKey(); save(); });
  await p.reload(); await p.waitForTimeout(600);
  const hBefore = await p.evaluate(() => state.history.length + '|' + state.startDateISO);
  await tab('me'); await p.click('#view-me [data-action="editGoal"]'); await p.fill('#o-gname', 'عطر');
  await p.click('[data-action="onbNext"]'); await p.click('[data-action="onbNext"]'); await p.click('[data-action="onbFinish"]'); await p.waitForTimeout(400);
  const hAfter = await p.evaluate(() => state.history.length + '|' + state.startDateISO);
  ok('editing goal keeps plan', hBefore === hAfter, hBefore + ' vs ' + hAfter);

  // Bug 3: taper hold keeps the day and the allowance
  await p.evaluate(() => { state.quitMode = 'gradual'; for (let i = 1; i <= 3; i++) { const d = new Date(); d.setDate(d.getDate() - i); state.taperDailyLogs[dateKey(d)] = 30; } state.alertAck = ''; save(); });
  await tab('today');
  const before = await p.evaluate(() => { const m = metrics(); return m.day + '/' + m.allowed; });
  const hasHold = await p.isVisible('[data-action="taperHold"]'); ok('hold card shows', hasHold);
  if (hasHold) await p.click('[data-action="taperHold"]');
  const after = await p.evaluate(() => { const m = metrics(); return m.day + '/' + m.allowed; });
  ok('hold keeps day and allowance', before === after, before + ' -> ' + after);
  await shot('05-gradual', true);

  // Bug 4: gradual after day 30 shows the real nicotine-free time
  await p.evaluate(() => { state.startDateISO = new Date(Date.now() - 31 * 864e5).toISOString(); state.taperHold = null; save(); });
  await tab('journey'); await tab('today');
  const lbl = await p.textContent('[data-live="lbl"]'), big2 = await p.textContent('[data-live="big"]'), unit2 = await p.textContent('[data-live="unit"]');
  ok('gradual free counter honest', !(big2.includes('٣١') || big2.includes('٣٠')), lbl + ' ' + big2 + ' ' + unit2);

  // Bug 5: one logging path in gradual zero days
  await p.evaluate(() => { state.startDateISO = new Date(Date.now() - 28.3 * 864e5).toISOString(); save(); });
  await tab('journey'); await tab('today');
  ok('single log path day 29 gradual', !(await p.isVisible('[data-action="usedPouch"]')) && await p.isVisible('[data-action="taperAdd"]'));

  // Cold mode screens
  await p.evaluate(() => { state.quitMode = 'cold_turkey'; state.startDateISO = new Date(Date.now() - 12.2 * 864e5).toISOString(); state.firstUse = Date.parse(state.startDateISO) - 6e4; state.badgesSeen = BADGES.filter(b => b.ok(metrics())).map(b => b.id); state.lastBackup = 0; state.backupNudge = ''; save(); });
  // Honest days: time keeps counting, but a day earns its leaf only once we know how it went
  const honestA = await p.evaluate(() => { const m = metrics(); return { unk: unknownDays(m).length, clean: cleanDays(m) }; });
  ok('days without the app stay unconfirmed', honestA.unk > 0, JSON.stringify(honestA));
  await tab('journey');
  await p.click('[data-action="reviewDays"]'); await p.waitForTimeout(400); await shot('06a-review');
  ok('review starts with nothing chosen', await p.isDisabled('#rv-save'));
  await p.click('.rv-row >> nth=0 >> [data-v="1"]');
  const nRows = await p.locator('.rv-row').count();
  for (let i = 1; i < nRows; i++) await p.click(`.rv-row >> nth=${i} >> [data-v="0"]`);
  await p.click('#rv-save'); await p.waitForTimeout(400);
  const honestB = await p.evaluate(() => { const m = metrics(); const st = Array.from({ length: 12 }, (_, i) => dayStatus(i + 1, m)); return { unk: unknownDays(m).length, clean: cleanDays(m), slip: st.filter(x => x === 'slip').length }; });
  ok('review confirms the days, a slip stays honest', honestB.unk === 0 && honestB.slip >= 1 && honestB.clean === 12 - honestB.slip, JSON.stringify(honestB));
  ok('upgrade trusts days before it', await p.evaluate(() => {
    const keep = state; state = normalize({ v: 4, onboarded: true, quitMode: 'cold_turkey', startDateISO: new Date(Date.now() - 9.5 * 864e5).toISOString() });
    const r = unknownDays(metrics()).length === 0 && state.v === 5; state = keep; return r;
  }));
  await tab('today'); await shot('06-today'); await shot('06-today-full', true);
  await p.click('#view-today .sky'); await p.waitForTimeout(800);
  const cap = await p.textContent('#sheet-body p.small'), leavesTxt = await p.evaluate(n => leavesW(n), honestB.clean);
  ok('caption counts confirmed days', cap.includes(leavesTxt), cap);
  await p.evaluate(() => closeSheet()); await p.waitForTimeout(350);
  const heroTxt = await p.evaluate(() => { const c = counterParts(metrics()); return c.lbl + ' ' + c.big + ' ' + c.unit; });
  ok('a slip costs that day only, no reset', heroTxt.startsWith('عدّيت') && heroTxt.includes(await p.evaluate(n => nf(n), honestB.clean)), heroTxt);
  await p.click('#rest-tasks summary'); await shot('07-rest-open', true);
  await tab('me'); await p.click('#view-me [data-action="settings"]'); await shot('08-settings', true);
  await p.click('#sheet-body [data-action="reminders"]'); await shot('09-reminders');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#rm-go')]);
  const ics = fs.readFileSync(await dl.path(), 'utf8');
  ok('ics generated', ics.includes('BEGIN:VEVENT') && ics.includes('RRULE:FREQ=DAILY'));
  fs.writeFileSync('tests/output/reminders.ics', ics);
  await tab('journey'); await shot('10-journey', true); await p.click('[data-action="jBody"]'); await p.waitForTimeout(400); ok('body sheet opens', await p.isVisible('#sheet-body .timeline')); await p.evaluate(() => closeSheet()); await p.waitForTimeout(350);
  // Journey map: one station per day — passed days open, today glows, the rest stay locked
  const mapState = await p.$$eval('#jmap .mnode[data-action="mapDay"]', els => els.map(e => e.dataset.st));
  ok('map has 30 day stations', mapState.length === 30, mapState.length);
  ok('map: 12 open, today is 13, 17 locked', mapState.filter(x => x === 'done' || x === 'slip').length === 12 && mapState.includes('slip') && mapState[12] === 'cur' && mapState.filter(x => x === 'locked').length === 17, mapState.join(','));
  await p.click('#jmap .mnode[data-day="20"]'); await p.waitForTimeout(300);
  ok('locked station stays closed', !(await p.isVisible('#sheet-body')) && (await p.textContent('#toast-text')).includes('مقفلة'), await p.textContent('#toast-text'));
  await p.click('#jmap .mnode[data-day="5"]'); await p.waitForTimeout(400);
  ok('open station shows its day', (await p.textContent('#sheet-body')).includes('اليوم ٥'));
  await p.evaluate(() => closeSheet()); await p.waitForTimeout(350);
  await p.evaluate(() => { state.startDateISO = new Date(Date.now() + 2.5 * 864e5).toISOString(); save(); go('journey'); });
  ok('prep: every day is locked', (await p.$$eval('#jmap .mnode.done, #jmap .mnode[data-day].cur', e => e.length)) === 0 && await p.isVisible('#jmap .mnode.cur[data-tab="today"]'));
  await p.evaluate(() => { state.startDateISO = new Date(Date.now() - 12.2 * 864e5).toISOString(); save(); });
  // SOS session: breathing and the 'I made it' button fit on one screen; reminder keeps breathing behind
  await tab('sos'); await p.click('#view-sos [data-action="sessionStart"]'); await p.waitForTimeout(1500);
  const fit = await p.evaluate(() => { const v = el => { const r = document.querySelector(el).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }; return v('#br-orb') && v('[data-action="sessionWon"]') && v('#ss-timer'); });
  ok('session fits one screen', fit);
  const tm = await p.textContent('#ss-timer');
  ok('timer has no leading zero', /^[٠-٩]:[٠-٩]{2}$/.test(tm) && !tm.startsWith('٠'), tm);
  // the first inhale must grow gradually, not snap to full size
  const discK = () => p.evaluate(() => document.querySelector('.ss-disc').getBoundingClientRect().width / document.querySelector('.ss-guide').getBoundingClientRect().width);
  const k0 = await discK(); await p.waitForTimeout(2000); const k1 = await discK();
  ok('first inhale grows smoothly', k0 < .65 && k1 > k0 + .05 && k1 < .97, k0.toFixed(2) + ' -> ' + k1.toFixed(2));
  await p.click('[data-action="sessionRemind"]'); await p.waitForTimeout(2200);
  ok('reminder opens over breathing', await p.isVisible('#sheet-body') && await p.evaluate(() => !!br.timer));
  await p.evaluate(() => { closeSheet(); closeSession(); }); await p.waitForTimeout(400);
  await p.evaluate(() => { state.theme = 'dark'; save(); applyTheme(); });
  await tab('today'); await shot('11-dark');
  const txt = await p.evaluate(() => document.body.innerText);
  ok('no wrong duals', !/[٠-٩]+ (يومان|ساعتان)|بعد يومان/.test(txt));
  const ov = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok('no overflow', ov === 0);
  console.log(R.join('\n')); console.log(errs.join('\n') || 'NO ERRORS');
  if (errs.length || R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
  await b.close();
})();
