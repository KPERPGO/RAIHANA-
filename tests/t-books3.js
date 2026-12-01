// Accounts step 3: month close freezes the month (balances + check number), blocks every save dated inside it, reopen with a reason.
const { chromium } = require('./pw');
(async () => {
  const b = await chromium.launch(); let fails = 0; const ok = (c, name, got) => { console.log((c ? 'PASS' : 'FAIL') + ' - ' + name + (c ? '' : '  :: ' + JSON.stringify(got))); if (!c) fails++; };
  const pin = page => page.evaluate(() => { const el = document.getElementById('ownerPin'); if (!el || el.hidden) return; for (const ch of '1234') el.querySelector(`[data-opin="${ch}"]`).click(); el.querySelector('[data-opinok]')?.click(); });
  const tryWrite = (page, path, data, merge) => page.evaluate(async ([p, d, m]) => { try { await write(p, d, m); return 'saved'; } catch (e) { return e.message; } }, [path, data, merge]);
  for (const lang of ['en', 'ar']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 800 } }), page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await ctx.addInitScript(l => { try { if (!sessionStorage.s) { sessionStorage.s = 1; localStorage.setItem('rp.lang', l); } } catch (e) {} }, JSON.stringify(lang));
    await page.goto('http://localhost:8765/index.html'); await page.waitForTimeout(1200);
    await page.click('nav.tabs [data-tab="staff"]'); await page.click('[data-xstaff="__new"]'); await page.fill('#fName', 'Owner'); await page.fill('#fPin', '1234'); await page.click('#staffForm button[type=submit]'); await page.waitForTimeout(700);
    const pm = await page.evaluate(async () => { const t = today(), [y, m] = t.split('-').map(Number), pm = m === 1 ? (y - 1) + '-12' : y + '-' + String(m - 1).padStart(2, '0'), d = pm + '-15';
      await write('expenses/X1', { id: 'X1', category: 'Rent', amount: 300, date: d, fromCash: true, at: d + 'T09:00:00Z' });
      await write('sales/S1', { id: 'S1', no: 1, date: d, total: 1000, method: 'cash', lines: [], at: d + 'T10:00:00Z' });
      await write('invoices/I1', { id: 'I1', supplierId: 'SP1', invoiceNo: 'A1', date: d, status: 'Awaiting Approval', lines: [], printedTotal: 500 });
      return pm; });
    await page.evaluate(() => { S.tab = 'books'; S.bk.view = 'lock'; render(); }); await page.waitForTimeout(300);
    ok(await page.evaluate(m => [...document.querySelectorAll('#bkCloseM option')].some(o => o.value === m), pm), lang + ' last month can be closed', pm);
    await page.selectOption('#bkCloseM', pm); await page.click('[data-xbkclose="1"]'); await page.waitForTimeout(300);
    const needNote = await page.evaluate(() => [$('#bkErr').textContent, E.cfg.lockTo || null]);
    ok(!needNote[1] && (needNote[0] === '' || /red|حمراء/.test(needNote[0])), lang + ' red checks ask for a note before closing', needNote);
    await page.fill('#bkCloseNote', 'Opening stock not entered yet'); await page.click('[data-xbkclose="1"]'); await page.waitForTimeout(400); await pin(page); await page.waitForTimeout(900);
    const c = await page.evaluate(() => ({ lk: E.cfg.lockTo, n: (E.cfg.closed || []).length, seal: E.cfg.lockSeal, snap: E.cfg.lockSnap?.['1000'] }));
    ok(c.lk === pm + '-' + String(new Date(Date.UTC(+pm.slice(0, 4), +pm.slice(5), 0)).getUTCDate()).padStart(2, '0') && c.n >= 1 && /^[0-9a-f]{16}$/.test(c.seal || '') && c.snap === 700, lang + ' month closed with balances and a check number', c);
    const d = pm + '-15';
    ok(/closed up to|مغلقة حتى/.test(await tryWrite(page, 'expenses/X2', { id: 'X2', category: 'Rent', amount: 5, date: d, fromCash: true })), lang + ' a new expense dated in the closed month is refused');
    ok(/closed up to|مغلقة حتى/.test(await tryWrite(page, 'sales/S1', { voided: true }, true)), lang + ' cancelling a sale in the closed month is refused');
    ok(/closed up to|مغلقة حتى/.test(await tryWrite(page, 'expenses/X1', { date: await page.evaluate(() => today()) }, true)), lang + ' moving a record out of the closed month is refused');
    ok(await tryWrite(page, 'invoices/I1', { status: 'Approved for Posting', updatedAt: 'x' }, true) === 'saved', lang + ' approving an old invoice is still allowed (no money moves)');
    ok(/closed up to|مغلقة حتى/.test(await tryWrite(page, 'invoices/I1', { status: 'On Hold' }, true)), lang + ' putting an old invoice On Hold is refused (it moves money)');
    ok(await tryWrite(page, 'expenses/X3', { id: 'X3', category: 'Rent', amount: 5, date: await page.evaluate(() => today()), fromCash: true }) === 'saved', lang + ' a correction dated today is saved');
    await page.click('[data-xbkview="chk"]'); await page.waitForTimeout(800);
    ok(await page.evaluate(() => [...document.querySelectorAll('.chk.ok')].some(x => /Closed months|الأشهر المغلقة/.test(x.textContent))), lang + ' Checks: closed months unchanged');
    // reopen with a reason
    await page.click('[data-xbkview="lock"]'); await page.waitForTimeout(200); await page.click('[data-xbkreopen]'); await page.waitForTimeout(200);
    await page.fill('#bkReason', 'Forgot an expense'); await page.click('#bkReopenForm button[type=submit]'); await page.waitForTimeout(300); await pin(page); await page.waitForTimeout(800);
    const r = await page.evaluate(() => ({ lk: E.cfg.lockTo, re: (E.cfg.closed || []).filter(c => c.reopenedAt).map(c => c.reason) }));
    ok(r.lk == null && r.re.includes('Forgot an expense'), lang + ' reopen: lock removed, reason logged', r);
    ok(await tryWrite(page, 'expenses/X2', { id: 'X2', category: 'Rent', amount: 5, date: d, fromCash: true }) === 'saved', lang + ' after reopening, the month can be changed');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), lang + ' Close month fits the phone width');
    ok(!errs.length, lang + ' no page errors', errs);
    await ctx.close();
  }
  await b.close(); console.log(fails ? fails + ' FAILED' : 'PASS all month close checks'); process.exit(fails ? 1 : 0);
})();
