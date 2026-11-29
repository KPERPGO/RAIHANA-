const ROOT = require('path').resolve(__dirname, '..');
// Fast buttons on POS (LTH 29 Nov 2026: "fast buttons to sell the fast moving items"). By default the quick buttons go to the
// fast-moving items: sold on the most days of the 30 days before today, worked out once a day (today's sales wait for tomorrow).
// ⚡ marks items sold on 10 days or more. One tap adds the unit the item is usually sold in, at that unit's set price; prices are never made up.
const { chromium, XLSX_FILE } = require('./pw');
let fails = 0; const ok = (m, c, x) => { console.log(c ? 'ok  ' : 'FAIL', m, x === undefined ? '' : JSON.stringify(x)); if (!c) fails++; };
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript({ path: ROOT + '/tests/fake.js' });
  await p.route('**/xlsx.full.min.js', r => r.fulfill({ path: XLSX_FILE, contentType: 'text/javascript' }));
  await p.route('https://fonts.googleapis.com/**', r => r.fulfill({ body: '', contentType: 'text/css' }));
  await p.goto('file://' + ROOT + '/tests/erp-artifact-test.html'); await p.waitForTimeout(800);
  await p.evaluate(async () => {
    Object.assign(__store, {products:{}, sales:{}, moves:{}, customers:{}, custpays:{}, chronic:{}, expenses:{}, closes:{}, counts:{}, staff:{}, shifts:{}, events:{}});
    __seed('suppliers', [{id:'SUP-T', name:'Test supplier', creditDays:30}]);
    const names = ['Alpha','Beta','Cetal','Delta','Omega','Zinc'];
    __seed('invoices', [{id:'INV-T', supplierId:'SUP-T', invoiceNo:'T1', date:addDays(today(), -40), type:'credit', status:'Approved for Posting', printedTotal:names.length * 10000, lidSeq:names.length,
      lines:names.map((n, i) => ({lid:String(i), desc:n + ' Syrup', name:n, form:'Syrup', qty:20, price:500, value:10000, batch:'B' + i, expiry:'2028-01'}))}]);
  });
  await p.waitForTimeout(300);
  await p.evaluate(async () => {
    const id = n => catalog().find(x => x.name === n).id;
    for (const x of catalog()) await write('products/' + x.id, {id:x.id, sellBox:6000});
    // Alpha: sold by the strip (1 box = 3 strips × 10 tablets, strip price 2,250 set by the owner) on 12 different days
    await write('products/' + id('Alpha'), {id:id('Alpha'), sellBox:6000, sellMid:2250, sub:30, subName:'tablet', midName:'strip', midN:10});
    // Zinc: has strips but no price for any level: it must stay on box, with no price made up
    await write('products/' + id('Zinc'), {id:id('Zinc'), sub:30, subName:'tablet', midName:'strip', midN:10});
    let n = 0; const sale = (name, d, mode = 'box') => write('sales/Q' + (++n), {id:'Q' + n, no:'q', date:d, at:d + 'T10:00:00.000Z', lines:[{pid:id(name), mode, qty:1, total:5000, alloc:[]}], total:5000, method:'cash'});
    for (let d = 1; d <= 12; d++) await sale('Alpha', addDays(today(), -d), d === 5 ? 'box' : 'mid');
    for (let k = 0; k < 20; k++) await sale('Beta', addDays(today(), -2));     // many receipts, but only on one day
    for (let d = 1; d <= 4; d++) await sale('Delta', addDays(today(), -d));
    for (let d = 1; d <= 3; d++) await sale('Zinc', addDays(today(), -d), 'mid');
    for (let k = 0; k < 30; k++) await sale('Cetal', today());                 // today: waits for tomorrow, so the buttons stay put all day
    await sale('Omega', addDays(today(), -45));                                 // older than 30 days
    S.tab = 'sell'; S.cart = []; render();
  });
  await p.waitForTimeout(250);
  const btns = () => p.evaluate(() => [...document.querySelectorAll('.quick button')].map(e => ({name:e.querySelector('b').textContent, fast:e.classList.contains('fast'), mode:e.dataset.xaddmode, price:e.querySelector('.num')?.textContent || '', bolt:!!e.querySelector('.qf')})));
  let q = await btns();
  ok('Default: fast-moving items, most days sold first', q.map(x => x.name).join() === 'Alpha,Delta,Zinc,Beta', q.map(x => x.name));
  ok('Today\'s and old sales do not move the buttons', !q.some(x => x.name === 'Cetal' || x.name === 'Omega'));
  ok('⚡ only on items sold on 10 days or more', q.filter(x => x.fast && x.bolt).map(x => x.name).join() === 'Alpha', q);
  ok('Alpha\'s button sells a strip at the strip price', q[0].mode === 'mid' && q[0].price === '2,250', q[0]);
  ok('Zinc has no price: stays on box and shows no price', q[2].mode === 'box' && q[2].price === '', q[2]);
  ok('Settings default is "Fast-moving items"', await p.evaluate(() => QUICK_EVERY() === 'fast'));
  // one tap → one strip in the bill; a second tap adds to the same line
  for (let k = 0; k < 2; k++) { await p.evaluate(() => { closeSheet(); document.querySelector('.quick button[data-xadd]').click(); }); await p.waitForTimeout(150); }
  let cart = await p.evaluate(() => S.cart.map(c => ({mode:c.mode, qty:c.qty, price:c.price})));
  ok('Two taps = one strip line with qty 2 at 2,250', cart.length === 1 && cart[0].mode === 'mid' && cart[0].qty === 2 && cart[0].price === 2250, cart);
  // searching and adding still adds a box, as before
  await p.evaluate(() => { const x = catalog().find(q => q.name === 'Alpha'); addToCart(x.id); });
  cart = await p.evaluate(() => S.cart.map(c => c.mode + ':' + c.qty));
  ok('Adding from search still adds a box line', cart.join() === 'mid:2,box:1', cart);
  // Zinc's button: box line, no price
  await p.evaluate(() => { S.cart = []; saveCart(); render(); [...document.querySelectorAll('.quick button')].find(e => e.querySelector('b').textContent === 'Zinc').click(); });
  cart = await p.evaluate(() => S.cart.map(c => ({mode:c.mode, price:c.price})));
  ok('Zinc button adds a box with no made-up price', cart.length === 1 && cart[0].mode === 'box' && cart[0].price == null, cart);
  // the owner can still choose weekly best sellers
  await p.evaluate(async () => { await write('meta/erp', {...E.cfg, quickEvery:'week'}); }); await p.waitForTimeout(250); await p.evaluate(() => { closeSheet(); render(); });
  q = await btns(); ok('Owner can switch to weekly best sellers (most receipts first)', q.length && q.every(x => !x.fast) && q[0].name === 'Beta', q.map(x => x.name));
  // Arabic labels
  await p.evaluate(async () => { await write('meta/erp', {...E.cfg, quickEvery:'fast'}); S.tab = 'settings'; render(); closeSheet(); }); await p.evaluate(() => $('#langBtn').click()); await p.waitForTimeout(300);
  ok('Settings choice translated', await p.evaluate(() => /سريعة البيع/.test($('#sQuickEvery').selectedOptions[0].textContent)));
  ok('No page errors', !errs.length, errs);
  console.log(fails ? `${fails} FAILED` : 'PASS fast buttons'); await b.close(); process.exit(fails ? 1 : 0);
})();
