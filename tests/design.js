// Design review round (v23-v24): what five designers found, kept fixed. Re-renders do not replay the entrance,
// the big number never starts at zero, a sheet follows the finger, focus stays inside a sheet, the slip
// after «نجدة» takes the one logging path, and Today shows its action without scrolling. v25 (batch 4): switches
// slide in place, the session fades out, day 30 breaks the tin in a full-scene celebration, and the map grows leaves.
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

  // 13. settings change in place, so a switch and the theme pill slide instead of jumping
  await p.evaluate(() => go('me')); await p.waitForTimeout(300);
  await p.click('#view-me [data-action="settings"]'); await p.waitForTimeout(500);
  const sw = await p.evaluate(() => { const el = document.querySelector('#sheet-body .switch[data-action="haptics"]'); window.__sw = el; return el && el.getAttribute('aria-checked'); });
  await p.click('#sheet-body .switch[data-action="haptics"]'); await p.waitForTimeout(100);
  await p.click('#sheet-body [data-action="theme"][data-v="light"]'); await p.waitForTimeout(100);
  const inPlace = await p.evaluate(() => {
    const el = document.querySelector('#sheet-body .switch[data-action="haptics"]'), seg = document.querySelector('#sheet-body .seg.pill');
    return { same: el === window.__sw, checked: el.getAttribute('aria-checked'), i: seg.style.getPropertyValue('--i'), theme: document.documentElement.dataset.theme };
  });
  await p.click('#sheet-body [data-action="theme"][data-v="dark"]'); await p.click('#sheet-body .switch[data-action="haptics"]');
  ok('settings switches and the theme pill slide in place', sw === 'true' && inPlace.same && inPlace.checked === 'false' && inPlace.i === '0' && inPlace.theme === 'light', JSON.stringify(inPlace));
  await p.evaluate(() => closeSheet()); await p.waitForTimeout(500);

  // 14. the session leaves with a calm fade (it is closed at once; a still copy fades)
  await p.evaluate(() => sessionStart()); await p.waitForTimeout(600);
  const fade = await p.evaluate(() => { closeSession(); return { hidden: document.getElementById('session').hidden, ghost: !!document.querySelector('.session.ss-ghost'), inert: document.querySelector('.app').inert }; });
  await p.waitForTimeout(500);
  const gone = await p.evaluate(() => !document.querySelector('.session.ss-ghost'));
  ok('the SOS session fades out and leaves nothing behind', fade.hidden && fade.ghost && !fade.inert && gone, JSON.stringify({ fade, gone }));

  // 15. day 30: the celebration is the scene — the tin breaks, no medal — with its own ids
  await setUser({ quitMode: 'cold_turkey' }, 30.2);
  await p.evaluate(() => celebrate(BADGES.find(x => x.id === 'd30'))); await p.waitForTimeout(300);
  const c30 = await p.evaluate(() => {
    const c = document.querySelector('.celebrate');
    return { scene: !!c.querySelector('.cel-scene svg'), medal: !!c.querySelector('.cel-medal'), shards: c.querySelectorAll('.shard').length, whole: !!c.querySelector('.can-whole'), roots: c.querySelectorAll('.root').length, ids: document.querySelectorAll('[id="skyG"]').length };
  });
  await p.evaluate(() => document.querySelectorAll('.celebrate').forEach(e => e.remove()));
  ok('day 30 celebrates with the scene: the tin breaks and the roots spread', c30.scene && !c30.medal && c30.shards === 3 && c30.whole && c30.roots >= 4 && c30.ids === 1, JSON.stringify(c30));

  // 16. the map: done days carry a leaf, one lock on the next station only, fog over what is ahead
  await setUser({ quitMode: 'cold_turkey' }, 12.3);
  await p.evaluate(() => go('journey')); await p.waitForTimeout(700);
  const map = await p.evaluate(() => ({ leaves: document.querySelectorAll('#jmap .mnode.done .mleaf').length, next: document.querySelectorAll('#jmap .mnode.locked.next').length, locks: [...document.querySelectorAll('#jmap .mnode.locked')].filter(n => n.querySelector('.ic') && !n.classList.contains('gold') && !n.classList.contains('final')).length, fog: !!document.querySelector('#jmap .map-fog') }));
  ok('the map shows leaves, one lock and fog ahead', map.leaves >= 8 && map.next === 1 && map.locks <= 1 && map.fog, JSON.stringify(map));

  // 17. opening from «ابدأ» never blinks: once the session is shown it stays shown
  await p.evaluate(() => { document.querySelectorAll('.celebrate').forEach(e => e.remove()); go('sos'); }); await p.waitForTimeout(500);
  await p.click('.sos-orb');
  const blink = await p.evaluate(async () => {
    // the opacity of the session's own children (a child's opacity is not inherited by getComputedStyle)
    const se = document.getElementById('session'), seen = [];
    for (let i = 0; i < 35; i++) { seen.push(Math.min(...[...se.children].map(c => +getComputedStyle(c).opacity))); await new Promise(r => setTimeout(r, 40)); }
    const peak = seen.findIndex(o => o > .98);
    return { peak, dip: peak < 0 ? 0 : Math.min(...seen.slice(peak)), seen: seen.map(o => o.toFixed(2)).join(' ') };
  });
  await p.evaluate(() => closeSession()); await p.waitForTimeout(450);
  ok('opening the session from «ابدأ» does not blink', blink.peak >= 0 && blink.dip > .95, JSON.stringify(blink));

  // 18. «أنا» shows the real version (the service-worker cache number), not a fixed one
  await p.evaluate(() => go('me')); await p.waitForTimeout(300);
  const ver = await p.evaluate(() => { const t = document.getElementById('view-me').textContent.match(/الإصدار\s+(\S+)/); return t && t[1]; });
  const swv = require('fs').readFileSync(require('path').join(__dirname, '..', 'sw.js'), 'utf8').match(/naqa-v(\d+)/)[1];
  ok('«أنا» shows the release number', ver === new Intl.NumberFormat('ar-EG').format(+swv), ver + ' vs ' + swv);

  // 19. the morning moment: leaves the user has not seen yet grow in, once
  await setUser({ quitMode: 'cold_turkey' }, 12.3);
  await p.evaluate(() => { state.leafSeen = state.leafSeen.slice(0, -2); save(); });
  await p.reload(); await p.waitForTimeout(600);
  const grow = await p.evaluate(() => { const first = document.querySelectorAll('#view-today .lgrow').length, glint = document.querySelectorAll('#view-today .glint').length; RENDER.today(); return { first, glint, again: document.querySelectorAll('#view-today .lgrow').length }; });
  ok('new leaves grow in once, with a glint', grow.first === 2 && grow.glint === 2 && grow.again === 0, JSON.stringify(grow));

  // 20. touching the tree rustles it and shows its leaves, then the legend opens
  await p.click('#view-today .sky'); await p.waitForTimeout(120);
  const touch = await p.evaluate(() => ({ rustle: document.querySelector('#view-today .sky').classList.contains('rustle'), pop: (document.querySelector('#view-today .leaf-pop') || {}).textContent || '', sheet: !document.getElementById('sheet-layer').hidden }));
  await p.waitForTimeout(600);
  const legend = await p.evaluate(() => !document.getElementById('sheet-layer').hidden);
  await p.evaluate(() => closeSheet()); await p.waitForTimeout(450);
  ok('touching the tree rustles it, then explains it', touch.rustle && /ورق/.test(touch.pop) && !touch.sheet && legend, JSON.stringify({ touch, legend }));

  // 21. life in the sky: a shooting star at night, birds in the morning, none on the still share card
  const life = await p.evaluate(() => { const m = metrics(); return { night: sceneSVG(m, { hour: 22 }).includes('class="meteor"'), morning: sceneSVG(m, { hour: 8 }).includes('class="bird"'), noon: sceneSVG(m, { hour: 13 }).includes('class="bird"'), still: /meteor|class="bird"|lgrow/.test(sceneSVG(m, { static: true, hour: 22 }) + sceneSVG(m, { static: true, hour: 8 })) }; });
  ok('a shooting star at night and birds in the morning', life.night && life.morning && !life.noon && !life.still, JSON.stringify(life));

  R.forEach(r => console.log(r));
  if (errs.length) { console.log(errs.join('\n')); }
  const fails = R.filter(r => r.startsWith('FAIL')).length + errs.length;
  await b.close();
  process.exit(fails ? 1 : 0);
})();
