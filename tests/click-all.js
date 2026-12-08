// Taps every actionable control on every screen, in several user states, and records errors.
const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/fonts|vibrate/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
  p.on('dialog', d => d.dismiss());
  await p.goto((process.env.NAQA_URL || 'http://localhost:8765/index.html')); await p.waitForTimeout(800);
  const STATES = [
    { name: 'prep-cold', days: -2, mode: 'cold_turkey' },
    { name: 'day1-cold', days: .3, mode: 'cold_turkey' },
    { name: 'day13-cold', days: 12.2, mode: 'cold_turkey' },
    { name: 'day10-gradual', days: 9.3, mode: 'gradual' },
    { name: 'day29-gradual', days: 28.4, mode: 'gradual' },
    { name: 'free-40', days: 40, mode: 'cold_turkey' }
  ];
  const skip = new Set(['wipe', 'import', 'share', 'export', 'tab', 'closeSheet', 'gameStart']);
  let clicks = 0;
  for (const st of STATES) {
    for (const tab of ['today', 'journey', 'sos', 'me']) {
      const reset = async () => {
        await p.evaluate((st) => {
          const s = normalize(Object.assign({}, defaults(), { onboarded: true, name: 'سالم', legendSeen: false, triggers: ['coffee', 'drive', 'gaming'], reasons: ['من أجل عائلتي', 'توفير المال'],
            startDateISO: new Date(Date.now() - st.days * 864e5).toISOString(), quitMode: st.mode, completedChallenges: { 1: true, 3: true }, askedMissed: dateKey(), lastBackup: 0,
            cravings: [{ id: 1, ts: Date.now() - 3600e3, trigger: 'coffee', intensity: 2, outcome: 'won' }], shields: [{ when: 'شربت قهوتي', then: 'علك' }], letter: 'رسالة اختبار طويلة كفاية' }));
          s.badgesSeen = BADGES.map(b => b.id);
          localStorage.setItem('naqa_v2', JSON.stringify(s));
        }, st);
        await p.reload(); await p.waitForTimeout(700);
        await p.evaluate((t) => go(t), tab); await p.waitForTimeout(150);
      };
      await reset();
      const n = await p.$$eval(`#view-${tab} [data-action]`, els => els.length);
      for (let i = 0; i < n; i++) {
        const info = await p.evaluate(([tab, i]) => { const el = document.querySelectorAll(`#view-${tab} [data-action]`)[i]; return el ? { a: el.dataset.action, dis: el.disabled, vis: !!(el.offsetWidth || el.offsetHeight) } : null; }, [tab, i]);
        if (!info || info.dis || skip.has(info.a)) continue;
        try {
          await p.evaluate(([tab, i]) => { const el = document.querySelectorAll(`#view-${tab} [data-action]`)[i]; if (el) el.click(); }, [tab, i]);
          clicks++;
          await p.waitForTimeout(120);
          // interact one level deeper inside a sheet if one opened
          const inner = await p.$$eval('#sheet-body [data-action], #sheet-body button[id]', els => els.length);
          if (inner) {
            await p.evaluate(() => { const b = [...document.querySelectorAll('#sheet-body button')].find(x => !x.disabled && x.dataset.action !== 'wipe' && x.id !== 'wp-go' && x.id !== 'rs-go' && x.dataset.action !== 'import' && x.dataset.action !== 'export'); if (b) b.click(); });
            clicks++;
            await p.waitForTimeout(120);
          }
        } catch (e) { errs.push(`CLICK ${st.name}/${tab}/${info.a}: ${e.message}`); }
        await p.evaluate(() => { if (typeof closeSheet === 'function' && !document.getElementById('sheet-layer').hidden) closeSheet(); if (!document.getElementById('session').hidden) closeSession(); if (!document.getElementById('onb').hidden) closeOnb(); document.querySelectorAll('.celebrate').forEach(e => e.remove()); });
        await p.waitForTimeout(280);
        const still = await p.evaluate((tab) => currentTab === tab, tab);
        if (!still) await p.evaluate((t) => go(t), tab);
      }
    }
  }
  // the onboarding flow end to end for both paths
  for (const mode of ['cold_turkey', 'gradual']) {
    await p.evaluate(() => { localStorage.clear(); }); await p.reload(); await p.waitForTimeout(900);
    await p.click('[data-action="onbNext"]');
    await p.click('[data-action="onbNext"]');
    await p.click(`[data-action="onbMode"][data-v="${mode}"]`); await p.click('[data-action="onbNext"]');
    await p.click('[data-action="onbNext"]');
    for (const q of ['now', 'd1', 'custom', 'd3']) await p.click(`[data-action="onbQuit"][data-v="${q}"]`);
    await p.click('[data-action="onbNext"]'); await p.click('[data-action="onbFinish"]'); await p.waitForTimeout(600);
    const ok = await p.evaluate(() => state.onboarded && document.getElementById('onb').hidden);
    if (!ok) errs.push('ONBOARDING did not finish for ' + mode);
  }
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (overflow) errs.push('horizontal overflow ' + overflow);
  console.log('clicks:', clicks);
  console.log(errs.length ? errs.join('\n') : 'NO ERRORS');
  if (errs.length) process.exitCode = 1;
  await b.close();
})();
