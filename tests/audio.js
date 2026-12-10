// Daily voice message: shown in "today" on the cold path (NRT users too, with a note), not gradual; plays, completes its task, replays from the day sheet.
const { chromium, devices } = require('playwright');
// a 2-second 440 Hz wav, served in place of a real recording
function toneWav(sec = 2, rate = 8000) {
  const n = sec * rate, b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(60 * Math.sin(2 * Math.PI * 440 * i / rate));
  return b;
}
(async () => {
  const b = await chromium.launch();
  // service workers off so the test can stand in for the recording
  const p = await (await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, serviceWorkers: 'block' })).newPage();
  const errs = [], R = [];
  const ok = (name, cond, extra = '') => R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await p.route('**/media/audio/**', r => r.fulfill({ status: 200, contentType: 'audio/wav', body: toneWav() }));
  await p.goto(process.env.NAQA_URL || 'http://localhost:8765/index.html'); await p.waitForTimeout(500);
  const user = async (mode, nrt, audioDays = [4]) => {
    await p.evaluate(([mode, nrt]) => {
      const s = normalize(Object.assign({}, defaults(), { onboarded: true, quitMode: mode, useNRT: nrt, startDateISO: new Date(Date.now() - 3.3 * 864e5).toISOString(), askedMissed: dateKey(), lastBackup: Date.now(), legendSeen: true }));
      s.trustBefore = Date.now(); s.badgesSeen = BADGES.map(x => x.id);
      localStorage.setItem('naqa_v2', JSON.stringify(s));
    }, [mode, nrt]);
    await p.reload(); await p.waitForTimeout(500);
    await p.evaluate(days => { Object.keys(AUDIO).forEach(k => delete AUDIO[k]); days.forEach(d => { AUDIO[d] = 'day-' + String(d).padStart(2, '0') + '.m4a'; }); go('today'); }, audioDays);
    await p.waitForTimeout(300);
  };
  const nextIsAudio = () => p.evaluate(() => !!document.querySelector('.next-task [data-au]'));

  await user('cold_turkey', false);
  ok('message is the first task of the day', await nextIsAudio());
  await p.click('.next-task .au-btn'); await p.waitForTimeout(1200);
  ok('tapping play plays it', await p.evaluate(() => AUD.el && !AUD.el.paused && parseFloat(document.querySelector('.next-task .au-track i').style.width) > 0));
  await p.waitForTimeout(2200);
  ok('hearing it completes the task', await p.evaluate(() => !!(state.tasks['4'] && state.tasks['4'].audio)));
  ok('then the plan moves on', !(await nextIsAudio()));
  await p.evaluate(() => openDay(4)); await p.waitForTimeout(400);
  ok('the day sheet can replay it', await p.isVisible('#sheet-body [data-au="4"]'));
  await p.click('#sheet-body [data-action="audioRead"]'); await p.waitForTimeout(700);
  ok('"read it" shows the text', (await p.textContent('#sheet-body')).includes('يومك الرابع'));
  await p.evaluate(() => closeSheet()); await p.waitForTimeout(300);
  await p.evaluate(() => openDay(9)); await p.waitForTimeout(300);
  ok('no message before its day', !(await p.$('#sheet-body [data-au]')));
  await p.evaluate(() => closeSheet()); await p.waitForTimeout(300);

  await user('cold_turkey', false, [5]);
  ok('no task when the day has no recording', !(await nextIsAudio()));
  await user('gradual', false);
  ok('gradual path gets no message', !(await nextIsAudio()));
  await user('cold_turkey', true);
  ok('NRT users get it, with a note', await nextIsAudio() && (await p.textContent('.next-task')).includes('بديل طبي'));

  // the silent clip played inside the tap must not count as hearing it (slow network)
  await user('cold_turkey', false);
  await p.unroute('**/media/audio/**');
  await p.route('**/media/audio/**', async r => { await new Promise(f => setTimeout(f, 2500)); r.fulfill({ status: 200, contentType: 'audio/wav', body: toneWav() }); });
  await p.click('.next-task .au-btn'); await p.waitForTimeout(1200);
  ok('still loading is not "heard"', await p.evaluate(() => !(state.tasks['4'] && state.tasks['4'].audio)));

  console.log(R.join('\n')); console.log(errs.join('\n') || 'NO ERRORS');
  if (errs.length || R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
  await b.close();
})();
