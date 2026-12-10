// Design review round (v23-v24): what five designers found, kept fixed. Re-renders do not replay the entrance,
// the big number never starts at zero, a sheet follows the finger, focus stays inside a sheet, the slip
// after «نجدة» takes the one logging path, and Today shows its action without scrolling.
const { chromium, devices } = require('playwright');
const URL = process.env.NAQA_URL || 'http://localhost:8765/index.html';

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const errs = [], R = [];
  const ok = (name, cond, extra = '') => R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await p.clock.install({ time: new Date('2026-12-20T13:00:00') });
  await p.goto(URL); await p.waitForTimeout(500);
  const setUser = async (o, back, extra = {}) => {
    await p.evaluate(([o, back, extra]) => {
      const s = normalize(Object.assign({}, defaults(), { onboarded: true, askedMissed: dateKey(), lastBackup: Date.now(), legendSeen: true }, o, extra));
      if (back != null) s.startDateISO = new Date(Date.now() - back * 864e5).toISOString();
      s.trustBefore = Date.now(); s.badgesSeen = BADGES.map(x => x.id);
      localStorage.setItem('naqa_v2', JSON.stringify(s));
    }, [o, back, extra]);
    await p.reload(); await p.waitForTimeout(800);
  };

  // 1. a tap re-renders without replaying the entrance (no flash of every card)
  await setUser({ quitMode: 'cold_turkey' }, 5.3);
  await p.waitForTimeout(800);
  const flash = await p.evaluate(async () => {
    RENDER.today();
    await new Promise(r => setTimeout(r, 40));
    return { enter: document.querySelector('#view-today').classList.contains('enter'), op: getComputedStyle(document.querySelector('#view-today .card.plan')).opacity };
  });
  ok('re-render does not replay the entrance', !flash.enter && Number(flash.op) > .95, JSON.stringify(flash));

  // 2. the big number never shows zero when Today opens
  const zero = await p.evaluate(async () => {
    const seen = new Set(); go('journey'); go('today');
    const el = document.querySelector('[data-live="big"]');
    for (let i = 0; i < 20; i++) { seen.add(el.textContent); await new Promise(r => setTimeout(r, 30)); }
    return [...seen];
  });
  ok('the big number never starts from zero', !zero.includes('٠'), JSON.stringify(zero));

  // 3. VoiceOver hears the number, not only «وش يعني المشهد؟»
  const label = await p.getAttribute('#view-today .sky', 'aria-label');
  ok('the scene button is named with the counter', /بدون|عدّيت/.test(label) && label.includes('وش يعني المشهد'), label);

  // 4. Today: the first action is above the tab bar on an iPhone 13 in Safari
  const pos = await p.evaluate(() => {
    const a = document.querySelector('.next-task .btn, .next-task .au'); const t = document.querySelector('.tabbar').getBoundingClientRect().top;
    return { a: Math.round(a.getBoundingClientRect().top), t: Math.round(t) };
  });
  ok('today shows its action without scrolling', pos.a < pos.t - 24, JSON.stringify(pos));

  // 5. a sheet: the page behind is inert, focus is inside, and it all comes back after
  await p.click('[data-action="usedPouch"]'); await p.waitForTimeout(500);
  const inSheet = await p.evaluate(() => ({ inert: document.querySelector('.app').inert && document.querySelector('.tabbar').inert, focus: !!document.activeElement.closest('.sheet'), named: !!document.querySelector('.sheet').getAttribute('aria-labelledby') }));
  await p.evaluate(() => closeSheet()); await p.waitForTimeout(400);
  const after = await p.evaluate(() => ({ inert: document.querySelector('.app').inert || document.querySelector('.tabbar').inert }));
  ok('a sheet keeps focus and the page behind is inert', inSheet.inert && inSheet.focus && inSheet.named && !after.inert, JSON.stringify({ inSheet, after }));

  // 6. drag to dismiss: the sheet follows the finger
  await p.evaluate(() => openLegend()); await p.waitForTimeout(650);
  const grab = await p.locator('.sheet-grab').boundingBox();
  const top0 = await p.evaluate(() => document.querySelector('.sheet').getBoundingClientRect().top);
  await p.mouse.move(grab.x + grab.width / 2, grab.y + 10); await p.mouse.down();
  for (let i = 1; i <= 8; i++) await p.mouse.move(grab.x + grab.width / 2, grab.y + 10 + i * 10);
  const top1 = await p.evaluate(() => document.querySelector('.sheet').getBoundingClientRect().top);
  await p.mouse.move(grab.x + grab.width / 2, grab.y + 10 + 30); await p.mouse.up(); await p.waitForTimeout(500);
  const back = await p.evaluate(() => ({ top: document.querySelector('.sheet').getBoundingClientRect().top, open: !document.getElementById('sheet-layer').hidden }));
  ok('the sheet follows the finger and settles back', top1 - top0 > 60 && back.open && Math.abs(back.top - top0) < 3, JSON.stringify({ top0, top1, back }));
  await p.evaluate(() => closeSheet()); await p.waitForTimeout(400);

  // 7. «تعثّرت» after «نجدة» takes the one logging path, and gradual counts the pouch
  await setUser({ quitMode: 'gradual', dailyPouches: 10 }, 9.3);
  await p.evaluate(() => sessionStart()); await p.waitForTimeout(300);
  await p.evaluate(() => ACTIONS.sessionWon && ACTIONS.sessionWon()); await p.waitForTimeout(500);
  const hasOut = await p.isVisible('#sheet-body [data-out="slip"]');
  if (hasOut) { await p.click('#sheet-body [data-out="slip"]'); await p.waitForTimeout(500); }
  const usedOpen = await p.isVisible('#us-save');
  if (usedOpen) { await p.click('#us-save'); await p.waitForTimeout(400); }
  const slip = await p.evaluate(() => { const m = metrics(); return { used: m.usedToday, session: !document.getElementById('session').hidden, sos: isTaskDone(taskScope(m), { id: 'sos' }) }; });
  ok('slip after SOS opens the one log path and counts for gradual', hasOut && usedOpen && slip.used === 1 && !slip.session, JSON.stringify(slip));
  await p.evaluate(() => closeSheet()); await p.waitForTimeout(400);

  // 8. «نجدة» in the tab bar only looks selected when it is
  const sosBg = await p.evaluate(() => {
    go('today'); const a = getComputedStyle(document.querySelector('.tab-sos .sos-core')).backgroundColor;
    go('sos'); const b = getComputedStyle(document.querySelector('.tab-sos .sos-core')).backgroundColor;
    return { a, b };
  });
  ok('the SOS tab is filled only when active', sosBg.a !== sosBg.b, JSON.stringify(sosBg));

  // 9. reduce motion keeps the breathing disc moving slowly
  await p.emulateMedia({ reducedMotion: 'reduce' });
  const dur = await p.evaluate(() => { const st = document.getElementById('br-orb'); st.style.setProperty('--dur', '4s'); return getComputedStyle(document.querySelector('.ss-disc')).transitionDuration; });
  ok('reduce motion keeps the breathing pace', dur === '4s', dur);
  await p.emulateMedia({ reducedMotion: 'no-preference' });

  // 10. no request leaves the app (fonts are local; no font service)
  const ext = [];
  p.on('request', r => { if (!r.url().startsWith('http://localhost')) ext.push(r.url()); });
  await p.reload(); await p.waitForTimeout(900);
  ok('no request to any outside server', ext.length === 0, JSON.stringify(ext.slice(0, 3)));

  // 11. the «شجرتي» card is story-sized
  const card = await p.evaluate(async () => {
    const orig = HTMLCanvasElement.prototype.toBlob; let size = null;
    HTMLCanvasElement.prototype.toBlob = function (cb, t) { size = [this.width, this.height]; return orig.call(this, cb, t); };
    const keepA = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () {};
    await shareCard();
    HTMLCanvasElement.prototype.toBlob = orig; HTMLAnchorElement.prototype.click = keepA;
    return size;
  });
  ok('the share card is 1080×1920', card && card[0] === 1080 && card[1] === 1920, JSON.stringify(card));

  // 12. «ابدأ» stays still to tap, and its circle carries into the session
  await p.evaluate(() => go('sos')); await p.waitForTimeout(500);
  await p.click('.sos-orb'); await p.waitForTimeout(60);
  const flip = await p.evaluate(() => ({ open: !document.getElementById('session').hidden, moving: getComputedStyle(document.getElementById('br-orb')).transform !== 'none' }));
  await p.waitForTimeout(800);
  const settled = await p.evaluate(() => getComputedStyle(document.getElementById('br-orb')).transform === 'none');
  ok('the start circle becomes the session disc', flip.open && flip.moving && settled, JSON.stringify({ flip, settled }));
  await p.evaluate(() => closeSession());

  R.forEach(r => console.log(r));
  if (errs.length) { console.log(errs.join('\n')); }
  const fails = R.filter(r => r.startsWith('FAIL')).length + errs.length;
  await b.close();
  process.exit(fails ? 1 : 0);
})();
