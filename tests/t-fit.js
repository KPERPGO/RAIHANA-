// Every screen fits the window: no sideways scrolling and nothing cut off at the right or left edge, on phone, tablet, desktop and wide screens, in English and Arabic.
const { chromium } = require('./pw'); const rd = require('./fixture');
const SIZES = [[360, 640], [390, 844], [844, 390], [768, 1024], [1024, 768], [1280, 800], [1440, 900], [1920, 1080]];
const SHOTS = process.env.FIT_SHOTS;
(async () => {
  const b = await chromium.launch(); let fails = 0, n = 0;
  for (const [w, h] of SIZES) for (const lang of ['en', 'ar']) {
    const page = await b.newPage({ viewport: { width: w, height: h }, hasTouch: w < 900, isMobile: w < 900 }); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('http://localhost:8765/index.html'); await page.waitForTimeout(900);
    await page.evaluate(async ([inv, sup, pay, lang]) => { await ERP_LOCAL.put('invoices/' + inv.id, inv); await ERP_LOCAL.put('suppliers/' + sup.id, sup); await ERP_LOCAL.put('payments/' + pay.id, pay);
      if (lang === 'ar' && S.lang !== 'ar') document.getElementById('langBtn').click(); }, [rd('invoices/PI-2026-0001.json'), rd('suppliers/SUP-001.json'), rd('payments/PAY-MVHWUD41.json'), lang]);
    await page.waitForTimeout(500);
    const tabs = await page.evaluate(() => [...document.querySelectorAll('nav.tabs [data-tab]')].filter(x => !x.hidden).map(x => x.dataset.tab));
    for (const t of tabs) {
      await page.evaluate(t => { S.tab = t; render(); scrollTo(0, 0); }, t); await page.waitForTimeout(250); n++;
      const r = await page.evaluate(() => {
        const W = document.documentElement.clientWidth, out = [];
        const sw = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
        if (sw > W + 1) out.push('page scrolls sideways ' + sw + '>' + W);
        // anything visible that sticks out past the window edge and is not inside a box that scrolls on its own
        for (const el of document.querySelectorAll('body *')) { const q = el.getBoundingClientRect(); if (!q.width || !q.height) continue;
          if (q.right <= W + 1 && q.left >= -1) continue; const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.position === 'fixed' && (q.right < 0 || q.left > W)) continue;
          let p = el.parentElement, clipped = false; while (p && p !== document.body) { const o = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(o.overflowX)) { const pq = p.getBoundingClientRect(); if (pq.right <= W + 1 && pq.left >= -1) { clipped = true; break; } } p = p.parentElement; }
          if (!clipped) { out.push((el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + [...el.classList].join('.')) + ' ' + Math.round(q.left) + '..' + Math.round(q.right)); if (out.length > 4) break; } }
        return out; });
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${w}x${h}-${lang}-${t}.png` });
      if (r.length) { fails++; console.log('FAIL', w + 'x' + h, lang, t, r.join(' | ')); }
    }
    if (errs.length) { fails++; console.log('FAIL PAGEERR', w, lang, errs); }
    await page.close();
  }
  // full screen button (computer, Android, iPad): shown where the browser allows it, turns full screen on and off; the device setting is saved
  { const page = await b.newPage({ viewport: { width: 1280, height: 800 } }); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('http://localhost:8765/index.html'); await page.waitForTimeout(900);
    const can = await page.evaluate(() => document.fullscreenEnabled);
    const vis = await page.evaluate(() => { const b = document.getElementById('fsBtn'), q = b.getBoundingClientRect(); return !b.hidden && q.width >= 36 && q.right <= innerWidth; });
    if (can && !vis) { fails++; console.log('FAIL full screen button not shown'); }
    if (can) { await page.click('#fsBtn'); await page.waitForTimeout(400);
      const on = await page.evaluate(() => ({el: !!document.fullscreenElement, pressed: document.getElementById('fsBtn').getAttribute('aria-pressed'), label: document.getElementById('fsBtn').getAttribute('aria-label')}));
      if (!on.el || on.pressed !== 'true' || on.label !== 'Exit full screen') { fails++; console.log('FAIL full screen did not turn on', JSON.stringify(on)); }
      await page.click('#fsBtn'); await page.waitForTimeout(400);
      if (await page.evaluate(() => !!document.fullscreenElement)) { fails++; console.log('FAIL full screen did not turn off'); } }
    const set = await page.evaluate(async () => { S.tab = 'settings'; render(); await new Promise(r => setTimeout(r, 100)); const c = document.getElementById('sFsAuto'); if (!c) return 'missing'; const was = c.checked; c.click(); return [was, JSON.parse(localStorage.getItem('erp.fsAuto'))]; });
    if (can && (set === 'missing' || set[0] !== false || set[1] !== true)) { fails++; console.log('FAIL full screen setting', JSON.stringify(set)); }
    if (errs.length) { fails++; console.log('FAIL PAGEERR full screen', errs); }
    await page.close(); }
  console.log(fails ? `${fails} FAILED` : `PASS every screen fits: ${n} screen checks, ${SIZES.length} sizes × 2 languages`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
