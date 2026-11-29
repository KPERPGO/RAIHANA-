// Accounts step 2: Zain Cash / Qi / Bank accounts, Move money, day close carry and cash taken out, day close difference booked, statement checks.
const { chromium } = require('./pw');
(async () => {
  const b = await chromium.launch(); let fails = 0; const ok = (c, name, got) => { console.log((c ? 'PASS' : 'FAIL') + ' - ' + name + (c ? '' : '  :: ' + JSON.stringify(got))); if (!c) fails++; };
  const pin = page => page.evaluate(() => { const el = document.getElementById('ownerPin'); if (!el || el.hidden) return; for (const ch of '1234') el.querySelector(`[data-opin="${ch}"]`).click(); el.querySelector('[data-opinok]')?.click(); });
  for (const lang of ['en', 'ar']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 800 } }), page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await ctx.addInitScript(l => { try { if (!sessionStorage.s) { sessionStorage.s = 1; localStorage.setItem('rp.lang', l); } } catch (e) {} }, JSON.stringify(lang));
    await page.goto('http://localhost:8765/index.html'); await page.waitForTimeout(1200);
    await page.click('nav.tabs [data-tab="staff"]'); await page.click('[data-xstaff="__new"]'); await page.fill('#fName', 'Owner'); await page.fill('#fPin', '1234'); await page.click('#staffForm button[type=submit]'); await page.waitForTimeout(700);
    const r = await page.evaluate(() => { const d = today(), y = addDays(d, -1);
      E.sales.push({ id: 'S1', no: 1, date: d, at: d + 'T08:00:00Z', total: 1000, method: 'cash', lines: [] }, { id: 'S2', no: 2, date: d, total: 600, method: 'card', via: 'zain', lines: [] },
        { id: 'S3', no: 3, date: d, total: 400, method: 'split', card: 300, via: 'qi', lines: [] }, { id: 'S4', no: 4, date: d, total: 200, method: 'card', lines: [] });
      S.payments.push({ id: 'P1', supplierId: 'SP1', amount: 250, date: d, method: 'Bank transfer', verified: true });
      // an old close (before this version) does not carry over
      E.closes.push({ id: y, counted: 5000, expected: 5000, diff: 0, at: y + 'T20:00:00Z' });
      const bal = bkBal(bkEntries(), null, d), n = c => bkNet(bal, c), dc = dayCash(d);
      return { zain: n('1011'), qi: n('1012'), card: n('1010'), bank: n('1020'), draw: n('3100'), carry: dc.carry, exp: dc.expected }; });
    ok(r.zain === 600 && r.qi === 300 && r.card === 200, lang + ' card, Zain Cash and Qi sales go to their own accounts', r);
    ok(r.bank === -250, lang + ' a supplier paid by bank transfer comes out of the bank', r);
    ok(r.carry === 0 && r.exp === 1100, lang + ' an old day close does not carry over; expected = cash sales 1,100', r);
    // Move money: owner takes 500 from the box
    await page.evaluate(() => { S.tab = 'money'; render(); }); await page.waitForTimeout(300);
    await page.click('[data-xmove="1"]'); await page.waitForTimeout(200);
    await page.selectOption('#mvType', 'draw'); await page.fill('#mvAmt', '500'); await page.click('#mvForm button[type=submit]'); await page.waitForTimeout(300); await pin(page); await page.waitForTimeout(600);
    const m = await page.evaluate(() => ({ n: E.journal.filter(j => j.kind === 'move' && !j.atClose).length, exp: dayCash(today()).expected, cash: bkNet(bkBal(bkEntries(), null, today()), '1000') }));
    ok(m.n === 1 && m.exp === 600, lang + ' owner took 500: expected cash drops to 600', m);
    // card money arrives in the bank with a fee
    await page.click('[data-xmove="1"]'); await page.waitForTimeout(200);
    await page.selectOption('#mvType', 'land'); await page.waitForTimeout(100);
    ok(await page.isVisible('#mvFee'), lang + ' fee box shows for money arriving in the bank');
    await page.selectOption('#mvFrom', '1011'); await page.fill('#mvAmt', '580'); await page.fill('#mvFee', '20'); await page.click('#mvForm button[type=submit]'); await page.waitForTimeout(300); await pin(page); await page.waitForTimeout(600);
    const l = await page.evaluate(() => { const b = bkBal(bkEntries(), null, today()); return { zain: bkNet(b, '1011'), bank: bkNet(b, '1020'), fee: bkNet(b, '5110') }; });
    ok(l.zain === 0 && l.bank === 330 && l.fee === 20, lang + ' Zain money arrived: wallet empty, bank +580, fee 20', l);
    // day close: counted 1,550 (50 short), owner takes 1,000
    await page.fill('#clAmt', '550'); await page.fill('#clTake', '300'); await page.click('#closeForm button[type=submit]'); await page.waitForTimeout(700);
    const c = await page.evaluate(() => { const cl = closeOf(today()), b = bkBal(bkEntries(), null, today()); return { diff: cl.diff, v: cl.v, short: bkNet(b, '5310'), cash: bkNet(b, '1000'), carryTomorrow: carryInto(addDays(today(), 1)), mv: E.journal.filter(j => j.atClose && j.date === today() && !j.voided).length }; });
    ok(c.diff === -50 && c.v === 2 && c.short === 50, lang + ' day close: 50 short is booked as cash over and short', c);
    ok(c.mv === 1 && c.carryTomorrow === 250 && c.cash === 250, lang + ' cash taken out at close: tomorrow starts with 250 and the books agree', c);
    // update the close with nothing taken: the take-out move is cancelled
    await page.evaluate(() => render()); await page.waitForTimeout(200);
    await page.fill('#clTake', ''); await page.click('#closeForm button[type=submit]'); await page.waitForTimeout(400); await pin(page); await page.waitForTimeout(700);
    ok(await page.evaluate(() => carryInto(addDays(today(), 1)) === 550 && !E.journal.some(j => j.atClose && j.date === today() && !j.voided)), lang + ' changing the close to nothing taken cancels the take-out');
    // books still balance; balance sheet agrees; checks page
    const bs = await page.evaluate(() => { const en = bkEntries(); return en.every(e => Math.round(e.lines.reduce((a, l) => a + l.dr - l.cr, 0)) === 0); });
    ok(bs, lang + ' every entry has equal debit and credit');
    await page.evaluate(() => { S.tab = 'books'; S.bk.view = 'bs'; render(); }); await page.waitForTimeout(300);
    ok(!/differ|تختلف/.test(await page.textContent('main#view')), lang + ' balance sheet balances with drawings and the new accounts');
    await page.click('[data-xbkview="chk"]'); await page.waitForTimeout(200);
    const cash = await page.evaluate(() => [...document.querySelectorAll('.chk')].find(x => /1000|Cash box|صندوق/.test(x.textContent) && x.querySelector('.pill'))?.className);
    ok(/ok/.test(cash || ''), lang + ' Checks: cash box matches the last day close', cash);
    await page.fill('#st1012', '300'); await page.click('form.stmt[data-acct="1012"] button'); await page.waitForTimeout(300);
    ok(await page.evaluate(() => E.cfg.stmt?.['1012']?.amt === 300 && [...document.querySelectorAll('.chk.ok')].some(x => /Qi|كي/.test(x.textContent))), lang + ' Qi statement balance saved and matches');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), lang + ' Checks page fits the phone width');
    ok(!errs.length, lang + ' no page errors', errs);
    await ctx.close();
  }
  await b.close(); console.log(fails ? fails + ' FAILED' : 'PASS all accounts step 2 checks'); process.exit(fails ? 1 : 0);
})();
