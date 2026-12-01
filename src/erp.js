/* ---------- Raihana ERP modules (2026-10-21): stock by batch, cashier, customers on debt,
   chronic patient cards with shortage alerts, money (cash box, expenses, profit), settings.
   Stock is worked out from the purchase invoices: what came in, minus returns, sales and write-offs. ---------- */
const E = {staff:[], shifts:[], journal:[], prods:[], sales:[], moves:[], customers:[], custpays:[], chronic:[], expenses:[], closes:[], counts:[], events:[], cfg:{}};
/* several sales open at once: one tab per customer at the counter */
S.tabs = lsGet("erp.tabs", null) || [{n:1, lines:lsGet("erp.cart", []), meta:lsGet("erp.cartMeta", {})}];
S.tabAt = Math.min(lsGet("erp.tabAt", 0), S.tabs.length - 1); S.sellPeriod = lsGet("erp.sellPeriod", "today");
const actTab = () => S.tabs[S.tabAt] || (S.tabs[S.tabAt = 0] = S.tabs[0] || {n:1, lines:[], meta:{}});
Object.defineProperty(S, "cart", {get: () => actTab().lines, set: v => { actTab().lines = v; }});
Object.defineProperty(S, "cartMeta", {get: () => actTab().meta, set: v => { actTab().meta = v; }});
function newTab(){ const used = new Set(S.tabs.map(t => t.n)); let n = 1; while (used.has(n)) n++; S.tabs.push({n, lines:[], meta:{}}); S.tabAt = S.tabs.length - 1; saveCart(); }
function closeTab(i){ S.tabs.splice(i, 1); if (!S.tabs.length) S.tabs.push({n:1, lines:[], meta:{}}); S.tabAt = Math.min(S.tabAt, S.tabs.length - 1); saveCart(); }
S.sellQ = ""; S.stockF = "all"; S.stockQ = ""; S.chrQ = ""; S.moneyM = today().slice(0,7);
const UNUSABLE = ["Damaged","Wrong item","Short expiry"];
const EXP_CATS = ["Rent","Salaries","Electricity","Generator","Internet and phone","Transport","Cleaning","Other"];
const ALERT_DAYS = () => isNum(E.cfg.alertDays) ? E.cfg.alertDays : 7;
const hkey = s => { let h = 5381; for (const ch of s) h = ((h << 5) + h + ch.charCodeAt(0)) >>> 0; return "P" + h.toString(36); };
// a product is named by its line text, unless the line remembers the product it was first saved as (see ERP_KEEP_PRODUCT)
const pidOf = l => l.pid || hkey(prodKey(l));
// audit F-05: correcting a line's name, dose or pack keeps it the same product, so its prices, stock and sales stay together
window.ERP_KEEP_PRODUCT = (old, inv) => { if (!old) return; const was = {}; (old.lines || []).forEach((l, j) => was[String(l.lid ?? j)] = pidOf(l));
  inv.lines.forEach(l => { const w = was[l.lid]; if (w && !l.pid && w !== hkey(prodKey(l))) l.pid = w; }); };
const nowIso = () => new Date().toISOString();
const pad2 = n => String(n).padStart(2, "0");
const hm = iso => { if (!iso) return ""; const d = new Date(iso); return isNaN(d) ? "" : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const localDT = iso => { const d = new Date(iso); return `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const hrsTxt = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h ${pad2(m % 60)}m`; };
const ym = d => (d || today()).slice(0,7);
const monthLen = m => new Date(+m.slice(0,4), +m.slice(5,7), 0).getDate();
const nextYm = m => { const y = +m.slice(0,4), mo = +m.slice(5,7); return mo === 12 ? `${y+1}-01` : `${y}-${String(mo+1).padStart(2,"0")}`; };
const newId = p => p + "-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2,5).toUpperCase();
const saveCart = () => { lsSet("erp.tabs", S.tabs); lsSet("erp.tabAt", S.tabAt); };

/* ---- catalogue: one product per name + dose + form + pack, built from every invoice line, plus your own settings ---- */
/* catalog and stock use are worked out once per screen draw and reused (cleared on every draw, data change and save) */
// worked-out values kept for one screen drawing; cleared whenever data changes or the screen is drawn again
const MEMO = {}; const clearMemo = () => { MEMO.cat = MEMO.used = MEMO.use = MEMO.disc = null; };
function catalog(){ return MEMO.cat || (MEMO.cat = buildCatalog()); }
function buildCatalog(){
  const map = new Map();
  for (const inv of S.invoices){ if (inv.status === "On Hold") continue;
    (inv.lines || []).forEach((l, k) => { const id = pidOf(l), a = attrs(l); let p = map.get(id);
      if (!p){ p = {id, name:a.name || l.desc, strength:a.strength, form:a.form, pack:a.pack, blisters:a.blisters, fridge:a.fridge, desc:l.desc, lines:[], lastDate:""}; map.set(id, p); }
      p.lines.push({inv, k, l}); if ((inv.date || "") >= p.lastDate){ p.lastDate = inv.date || ""; p.fridge = a.fridge; } }); }
  for (const m of E.prods){ let p = map.get(m.id); if (!p){ p = {id:m.id, name:m.name || "Item", strength:m.strength, form:m.form, pack:null, blisters:null, fridge:!!m.fridge, desc:"", lines:[], lastDate:""}; map.set(m.id, p); } p.m = m; }
  for (const p of map.values()){ const m = p.m || {};
    if (m.name) p.name = m.name; if (m.strength) p.strength = m.strength; if (m.form) p.form = m.form;
    const L = isNum(m.sub) && m.sub > 0 ? {sub:m.sub, subName:m.subName || "piece", midName:m.midName || "", midN:isNum(m.midN) ? m.midN : null, own:true} : levelDefaults(p);
    p.sub = L.sub; p.subName = p.sub > 1 ? L.subName : "box"; p.midName = p.sub > 1 && L.midN > 1 && L.midN < p.sub ? L.midName : ""; p.midN = p.midName ? L.midN : null; p.levelsOwn = !!L.own;
    p.legacyPer = isNum(m.sub) && m.sub > 0 ? m.sub : 1;
    p.barcode = m.barcode || ""; p.sellBox = isNum(m.sellBox) ? m.sellBox : null;
    p.sellMid = isNum(m.sellMid) ? m.sellMid : (p.sellBox && p.midName ? Math.ceil(p.sellBox / (p.sub / p.midN) / 250) * 250 : null);
    p.sellSub = isNum(m.sellSub) ? m.sellSub : (p.sellBox && p.sub > 1 ? Math.ceil(p.sellBox / p.sub / 250) * 250 : null);
    p.min = isNum(m.min) ? m.min : null; p.sci = m.sci || ""; p.shelf = m.shelf || ""; }
  return [...map.values()].sort((a,b) => String(a.name).localeCompare(String(b.name)));
}
/* packaging levels. Stock is counted in the smallest unit; every sale and stock change also stores how many
   smallest units a box had at that moment ("per"), so changing the levels later never changes past stock */
const PIECE_FORMS = {"Ampoule":"ampoule","Vial":"vial","Pen":"pen","Prefilled syringe":"syringe","Suppository":"suppository","Pessary":"pessary","Vaginal capsule":"capsule","Sachet":"sachet","Needle":"needle"};
function levelDefaults(p){
  const f = p.form || "", pack = isNum(p.pack) && p.pack > 1 ? p.pack : null, bl = isNum(p.blisters) && p.blisters > 1 ? p.blisters : null;
  if (/^(Tablet|Capsule)$/.test(f) && pack){
    const small = f === "Tablet" ? "tablet" : "capsule";
    if (bl && pack > bl && pack % bl === 0) return {sub:pack, subName:small, midName:"strip", midN:pack / bl};
    return {sub:pack, subName:small, midName:"", midN:null};
  }
  if (PIECE_FORMS[f] && pack) return {sub:pack, subName:PIECE_FORMS[f], midName:"", midN:null};
  return {sub:1, subName:"box", midName:"", midN:null};
}
const unitPer = (p, mode) => mode === "mid" ? n0(p.midN) || 1 : mode === "sub" ? 1 : p.sub;
const unitName = (p, mode) => mode === "mid" ? p.midName : mode === "sub" ? p.subName : "box";
const lvlPrice = (p, mode) => mode === "mid" ? p.sellMid : mode === "sub" ? p.sellSub : p.sellBox;
// lowest price staff may charge without the owner (audit P-01): the unit's set price, else the box price shared out; null: no price set at all
const floorPrice = (p, mode) => { const own = lvlPrice(p, mode); return isNum(own) ? own : isNum(p.sellBox) ? Math.floor(p.sellBox / p.sub * unitPer(p, mode)) : null; };
const unitModes = p => ["box", ...(p.midName ? ["mid"] : []), ...(p.sub > 1 ? ["sub"] : [])];
const unitOpts = (p, sel) => unitModes(p).map(k => `<option value="${k}" ${sel === k ? "selected" : ""}>${esc(k === "box" ? "Box" : unitName(p, k))}</option>`).join("");
const levelText = p => p.sub <= 1 ? "Box only" : p.midName ? `1 box = ${p.sub / p.midN} ${p.midName}s × ${p.midN} ${p.subName}s` : `1 box = ${p.sub} ${p.subName}s`;
const r6 = v => Math.round(v * 1e6) / 1e6;
/* money rules: amounts of money are whole IQD, rounded once when they are saved. Unit costs keep all their decimals
   (cost of one tablet can be 412.5 IQD) and are only rounded on screen, so totals add up exactly */
const wIQD = v => Math.round(n0(v));
const lineTot = c => wIQD(n0(c.qty) * wIQD(c.price));
// the sale discount is typed in IQD, or as a % of the subtotal (meta.discPct); either way it is saved as whole IQD
const cartTotals = (lines, meta) => { const sub = lines.reduce((a,c) => a + lineTot(c), 0), raw = meta?.discMode === "pct" ? sub * Math.min(100, Math.max(0, n0(meta.discPct))) / 100 : meta?.disc, disc = Math.min(sub, Math.max(0, wIQD(raw))); return {sub, disc, total: sub - disc}; };
/* PRICING: the one place every price and profit % is worked out (Pricing, bulk %, import, item card, Sell, Excel).
   Formulas as given by the owner; m is a decimal (25% = 0.25):
     Markup % = (Selling price − Cost) ÷ Cost × 100          Selling price = Cost × (1 + m)
     Margin % = (Selling price − Cost) ÷ Selling price × 100  Selling price = Cost ÷ (1 − m)
   Nothing is rounded inside; only the final selling price is rounded (whole IQD, or the step the owner picks). */
const PRICING = {
  markupPct: (sp, cp) => isNum(sp) && isNum(cp) && cp > 0 ? (sp - cp) / cp * 100 : null,
  marginPct: (sp, cp) => isNum(sp) && isNum(cp) && sp > 0 ? (sp - cp) / sp * 100 : null,
  fromMarkup: (cp, pct) => isNum(cp) && cp > 0 && isNum(pct) && pct > -100 ? cp * (1 + pct / 100) : null,
  fromMargin: (cp, pct) => isNum(cp) && cp > 0 && isNum(pct) && pct < 100 ? cp / (1 - pct / 100) : null,
  price: (cp, pct, mode) => mode === "margin" ? PRICING.fromMargin(cp, pct) : PRICING.fromMarkup(cp, pct),
  round: (v, step) => isNum(v) ? (step > 1 ? Math.round(v / step) * step : Math.round(v)) : null,
  pctTxt: v => isNum(v) ? `${Math.round(v * 10) / 10}%` : "—"
};
const subCostNow = p => { const c = lastCostBox(p); return isNum(c) ? c / p.sub : null; }; // used when stock had no batch left
function usedMap(fresh){ if (fresh) return buildUsed(); return MEMO.used || (MEMO.used = buildUsed()); } // fresh: the caller changes it
function buildUsed(){
  const u = {}, add = (key, q, per, cost) => { const x = u[key] || (u[key] = {b:0, raw:0, c:0}); if (isNum(per) && per > 0) x.b += n0(q) / per; else x.raw += n0(q); x.c += n0(q) * n0(cost); };
  for (const s of E.sales) if (!s.voided) for (const ln of s.lines || []) for (const a of ln.alloc || []) add(a.key, a.q, a.per, a.cost);
  for (const m of E.moves) if (!m.voided) add(m.key, m.q, m.per, m.cost);
  return u;
}
const usedBoxes = (used, key, p) => { const x = used[key]; return x ? x.b + x.raw / p.legacyPer : 0; };
// cost of one sellable unit from this invoice line: net cost after every discount, spread over paid + bonus
// (each invoice's discounts are worked out once, not once for every batch line and every screen part that asks)
function subCost(inv, k, p){ const m = MEMO.disc || (MEMO.disc = new Map()); let d = m.get(inv); if (!d) m.set(inv, d = itemDiscounts(inv)); const r = d.rows[k]; return r && isNum(r.perUnit) ? r.perUnit / p.sub : null; }
// a batch is one invoice line, named by its permanent line id (old lines: their position)
const lineKey = (inv, k) => inv.id + ":" + (inv.lines?.[k]?.lid ?? k);
function lineInUse(invId, lid){
  const key = invId + ":" + lid;
  if (E.sales.some(s => !s.voided && (s.lines || []).some(ln => (ln.alloc || []).some(a => a.key === key)))) return "it has sales";
  if (E.moves.some(m => !m.voided && m.key === key)) return "it has stock changes";
  if (S.credits.some(x => x.invoiceId === invId && (x.lines || []).some(y => String(y.lid ?? y.k) === lid))) return "it has a return to the supplier";
  return "";
}
function batchesOf(p, used){
  return p.lines.map(({inv, k, l}) => {
    const key = lineKey(inv, k), rl = inv.receivedLines?.[k];
    let boxes = n0(l.qty) + n0(l.bonus);
    if (rl && isNum(rl.qty)) boxes = UNUSABLE.includes(rl.issue) ? 0 : rl.qty;
    const outB = n0(returnedQty(inv.id, k)) + usedBoxes(used, key, p), inn = r6(boxes * p.sub);
    const ml = monthsLeft(l.expiry);
    return {key, inv, k, l, batch:l.batch || "", expiry:l.expiry || "", in:inn, left:r6((boxes - outB) * p.sub), cost:subCost(inv, k, p), expired: ml !== null && ml < 0, ml};
  }).sort((a,b) => (a.expiry || "9999").localeCompare(b.expiry || "9999"));
}
function stockOf(p, used){
  const bs = batchesOf(p, used), adj = r6(usedBoxes(used, "adj:" + p.id, p) * p.sub);
  const good = r6(bs.filter(b => !b.expired).reduce((a,b) => a + b.left, 0) - adj);
  const exp = bs.filter(b => b.expired).reduce((a,b) => a + Math.max(0, b.left), 0);
  const next = bs.find(b => b.left > 0 && !b.expired);
  // value at cost: what is left in each batch, plus stock found at a count (minus stock sold with no batch left)
  const value = Math.max(0, bs.reduce((a,b) => a + Math.max(0, b.left) * n0(b.cost), 0) - n0(used["adj:" + p.id]?.c));
  return {bs, good, exp, next, value};
}
const UNIT_AR = {tablet:"حبة", tablets:"حبات", capsule:"كبسولة", capsules:"كبسولات", suppository:"تحميلة", suppositorys:"تحاميل", pessary:"تحميلة مهبلية", pessarys:"تحاميل مهبلية", needle:"إبرة", needles:"إبر", blister:"شريط", blisters:"أشرطة", bottle:"قنينة", bottles:"قناني", tube:"أنبوب", tubes:"أنابيب", box:"علبة", boxes:"علب", strip:"شريط", strips:"أشرطة", piece:"حبة", pieces:"حبات", pen:"قلم", pens:"أقلام", ampoule:"أمبولة", ampoules:"أمبولات", vial:"فيال", vials:"فيالات", syringe:"سرنجة", syringes:"سرنجات", sachet:"كيس", sachets:"أكياس"};
const unitW = w => S.lang === "ar" ? (UNIT_AR[w] || w) : w;
function qtyText(p, q){
  if (!isNum(q)) return "—"; const neg = q < 0; q = Math.abs(q);
  q = Math.round(q * 1000) / 1000;
  if (p.sub <= 1) return (neg ? "−" : "") + q + " " + unitW(q === 1 ? "box" : "boxes");
  const b = Math.floor(q / p.sub + 1e-9); let r = Math.round((q - b * p.sub) * 1000) / 1000; const parts = [b ? `${b} ${unitW(b === 1 ? "box" : "boxes")}` : ""];
  if (p.midName){ const m = Math.floor(r / p.midN + 1e-9); r = Math.round((r - m * p.midN) * 1000) / 1000; if (m) parts.push(`${m} ${unitW(p.midName + (m === 1 ? "" : "s"))}`); }
  if (r) parts.push(`${r} ${unitW(p.subName + (r === 1 ? "" : "s"))}`);
  return (neg ? "−" : "") + parts.filter(Boolean).join(" + ") || "0";
}
const pname = p => `${p.name}${p.strength ? " " + p.strength : ""}`;
/* ---- USAGE: how fast each item sells, from the receipts (owner's request, 23 Oct 2026). An item sold down to zero stays
   in the catalogue. Every item gets its use per day, week and month, a safe level to keep so it never runs out, and flags
   for low, fast-moving and stagnant stock. Worked out fresh from the records already in the app; nothing new is saved.
     Per day     = smallest units sold in the last 90 days ÷ the days of that window the item has been here (at least 7)
     Safe level  = per day × (supplier delivery days + extra safety days), rounded up to whole boxes
     Order up to = per day × days to order for (at least the safe level); the shortage list suggests that minus what you have
     Fast-moving = sold on at least 10 of the last 30 days. Stagnant = in stock, here and not sold for N days (default 60)
   "Alert when below" typed on an item wins over the worked-out safe level. ---- */
const FC_DEF = {fcLead:2, fcSafety:5, fcOrder:30, fcSlow:60};
const fcCfg = k => isNum(E.cfg[k]) && E.cfg[k] >= 0 ? E.cfg[k] : FC_DEF[k];
const FAST_DAYS = 10;
const fcSaved = () => Object.fromEntries([["fcLead", "#sLead", 60], ["fcSafety", "#sSafety", 60], ["fcOrder", "#sOrder", 180], ["fcSlow", "#sSlow", 730]].map(([k, id, max]) => { const v = parseNum($(id)?.value ?? ""); return [k, isNum(v) && v >= 0 ? Math.min(max, Math.round(v)) : FC_DEF[k]]; }));
const dayGap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
function usageMap(){ return MEMO.use || (MEMO.use = buildUsage()); }
function buildUsage(){
  const t = today(), d90 = addDays(t, -89), d30 = addDays(t, -29), d7 = addDays(t, -6), byId = Object.fromEntries(catalog().map(p => [p.id, p])), u = {};
  for (const s of E.sales){ if (s.voided || !s.date) continue;
    for (const ln of s.lines || []){ const p = byId[ln.pid]; if (!p) continue;
      const x = u[p.id] || (u[p.id] = {q90:0, q30:0, q7:0, days30:new Set(), first:s.date, last:s.date});
      if (s.date < x.first) x.first = s.date; if (s.date > x.last) x.last = s.date;
      if (s.date < d90) continue;
      // same sum as the stock: each batch taken is q smallest units of a box that held "per" of them then
      const q = (ln.alloc || []).reduce((a, y) => a + n0(y.q) / (isNum(y.per) && y.per > 0 ? y.per : p.legacyPer) * p.sub, 0);
      x.q90 += q; if (s.date >= d30){ x.q30 += q; x.days30.add(s.date); } if (s.date >= d7) x.q7 += q; } }
  return u;
}
function usageOf(p, s){
  const t = today(), x = usageMap()[p.id] || {q90:0, q30:0, q7:0, days30:new Set(), first:"", last:""};
  const here = [x.first, ...p.lines.map(l => l.inv.date)].filter(Boolean).sort()[0] || t, age = Math.max(0, dayGap(here, t));
  const span = Math.max(7, Math.min(90, age + 1)), day = x.q90 / span;
  const auto = day > 0 ? Math.ceil(day * (fcCfg("fcLead") + fcCfg("fcSafety")) / p.sub - 1e-9) * p.sub : null;
  const safe = p.min !== null ? p.min * p.sub : auto, upTo = Math.max(safe || 0, day * fcCfg("fcOrder"));
  const idle = x.last ? dayGap(x.last, t) : age, slow = fcCfg("fcSlow");
  return {day, week:day * 7, month:day * 30, sold30:x.q30, sold7:x.q7, days30:x.days30.size, last:x.last, auto, safe, own:p.min !== null, upTo,
    daysLeft: day > 0 ? Math.max(0, s.good) / day : null, fast: x.days30.size >= FAST_DAYS, stagnant: s.good > 0 && age >= slow && idle >= slow, idle};
}
// out, low (below the safe level) or "" for one item
const stockLevel = (p, s, u) => s.good <= 0 ? (p.lines.length || p.min !== null || u.day > 0 ? "out" : "") : isNum(u.safe) && s.good < u.safe - 1e-9 ? "low" : "";
function lowStock(cat, used){ return cat.filter(p => { const s = stockOf(p, used); return !!stockLevel(p, s, usageOf(p, s)); }); }
// a rate of use as stock words, to one decimal of the smallest unit ("2.5 tablets", "1 box + 3 tablets")
const rateTxt = (p, q) => qtyText(p, Math.round(q * 10) / 10);
const daysTxt = d => d === null ? "—" : d < 1 ? "less than 1 day" : `${Math.floor(d)} day${Math.floor(d) === 1 ? "" : "s"}`;
function usageHtml(p, s){
  const u = usageOf(p, s), r = (l, v, word) => `<div class="r"><span>${l}</span><span${word ? "" : ` class="num"`}>${esc(v)}</span></div>`;
  return `<div class="sum" id="pUsage"><b>Sales and safe stock</b>
    ${u.day > 0 ? r("Sold per day (average)", rateTxt(p, u.day)) + r("Per week", rateTxt(p, u.week)) + r("Per month", rateTxt(p, u.month)) + r("Sold in the last 30 days", rateTxt(p, u.sold30)) + r("Stock lasts about", daysTxt(u.daysLeft), true) : `<p class="note">No sales in the last 90 days yet, so there is no average.</p>`}
    ${u.last ? r("Last sold", u.last) : r("Last sold", "never", true)}
    ${isNum(u.safe) ? r(u.own ? "Safe level (set by you)" : "Safe level (worked out)", qtyText(p, u.safe)) + r("Order up to", qtyText(p, Math.ceil(u.upTo / p.sub - 1e-9) * p.sub)) : ""}
    <div class="chips">${u.fast ? `<span class="pill good">Fast-moving</span>` : ""}${u.stagnant ? `<span class="pill warn">Stagnant: not sold for ${u.idle} days</span>` : ""}</div>
    <p class="note">Safe level = sold per day × ${fcCfg("fcLead") + fcCfg("fcSafety")} days (delivery ${fcCfg("fcLead")} + safety ${fcCfg("fcSafety")}), rounded up to whole boxes. "Alert when below" wins when you fill it in. Change the days in Settings.</p></div>`;
}

/* every movement of one item, newest first: what came in, what was sold, written off, returned and counted, by whom */
function stockHistory(p, s){
  const out = [], who = x => x.staffByName || x.staffName || (x.lastBy ? whoName(x.lastBy) : "");
  for (const b of s.bs) out.push({at:b.inv.createdAt || b.inv.date, date:b.inv.date, what:"Came in", ref:`${supName(b.inv.supplierId)} · ${b.inv.invoiceNo || ""}${b.batch ? " · batch " + b.batch : ""}`, q:b.in, who:""});
  for (const x of E.sales) for (const l of x.lines || []) if (l.pid === p.id){ const q = (l.alloc || []).reduce((a, y) => a + n0(y.q), 0);
    out.push({at:x.at, date:x.date, what: x.voided ? "Sold, then cancelled" : "Sold", ref:`Receipt ${x.no || x.id}${x.approvedBy && (l.alloc || []).some(y => String(y.key).startsWith("adj:")) ? " · past the stock, owner approved" : ""}`, q: x.voided ? 0 : -q, who:x.staffName || ""}); }
  for (const x of E.moves) if (x.pid === p.id && !x.voided) out.push({at:x.at, date:x.date, what:x.reason, ref:x.note || "", q:-n0(x.q), who:who(x) + (x.approvedBy && x.approvedBy !== x.staffBy ? " · approved" : "")});
  const keys = new Map(p.lines.map(({inv, k}) => [inv.id + ":" + k, true]));
  for (const c of S.credits) for (const y of c.lines || []) if (keys.has(c.invoiceId + ":" + y.k)) out.push({at:c.date, date:c.date, what:"Returned to supplier", ref:`${supName(c.supplierId)}${c.verified ? "" : " · not confirmed yet"}`, q:-n0(y.qty) * p.sub, who:""});
  for (const c of E.counts) for (const y of c.lines || []) if (y.pid === p.id) out.push({at:c.at, date:c.date, what:"Stocktake", ref:`counted ${qtyText(p, y.counted)}, system ${qtyText(p, y.system)}`, q:0, who:c.approvedBy ? whoName(c.approvedBy) : ""});
  return out.sort((a, b) => String(b.at || b.date || "").localeCompare(String(a.at || a.date || "")));
}
function stockHistoryHtml(p, s){
  const h = stockHistory(p, s); if (!h.length) return "";
  return `<div class="sec"><h2>Stock history</h2><div class="list">${h.slice(0, 60).map(x => `<div class="row" style="cursor:default"><span class="main"><span class="t">${esc(x.what)}</span><span class="s">${esc(String(x.at || x.date || "").slice(0, 16).replace("T", " "))}${x.ref ? " · " + esc(x.ref) : ""}${x.who ? " · " + esc(x.who) : ""}</span></span><span class="end num">${x.q ? (x.q > 0 ? "+" : "−") + esc(qtyText(p, Math.abs(x.q))) : ""}</span></div>`).join("")}</div>${h.length > 60 ? `<p class="note">Showing the newest 60. The Excel download has all of them.</p>` : ""}</div>`;
}

/* ---- stock alerts: each names the item, how much, when, and what to do. The owner can switch types off in Settings ---- */
const ALERT_TYPES = [["neg","Stock below zero"],["out","Out of stock"],["low","Low stock"],["expired","Expired stock"],["expiring","Expiring in 3 months"],["stagnant","Stagnant stock (not selling)"],["blocked","Sales blocked"],["override","Sold past the stock"],["diff","Stocktake differences"],["dup","Possible duplicate items"],["unapproved","Stock changes without approval"],["sync","Cloud sync failed"],["storage","Phone storage almost full"]];
function stockAlerts(){
  const off = new Set(E.cfg.alertsOff || []), cat = catalog(), used = usedMap(), out = [], since = addDays(today(), -7), add = (type, sev, p, what, qty, when, act) => { if (!off.has(type)) out.push({type, sev, pid:p?.id || "", name: p ? pname(p) : "", what, qty, when, act}); };
  for (const p of cat){ const s = stockOf(p, used), u = usageOf(p, s), lv = stockLevel(p, s, u);
    if (s.good < -1e-6 || s.bs.some(b => b.left < -1e-6)) add("neg", 3, p, "Stock below zero", qtyText(p, Math.min(s.good, ...s.bs.map(b => b.left))), "", "Do a stocktake for this item.");
    else if (lv === "out") add("out", u.fast ? 3 : 2, p, u.fast ? "Out of stock · fast-moving" : "Out of stock", "0", p.lastDate ? `last bought ${p.lastDate}` : "", "Restock it, or remove it from open sales.");
    else if (lv === "low") add("low", u.fast ? 2 : 1, p, u.fast ? "Low stock · fast-moving" : "Low stock", qtyText(p, s.good), `safe level ${qtyText(p, u.safe)}${u.daysLeft !== null ? ` · about ${Math.floor(u.daysLeft)} days left` : ""}`, "Order more.");
    if (u.stagnant) add("stagnant", 1, p, "Stagnant stock", qtyText(p, s.good), u.last ? `not sold for ${u.idle} days` : `never sold in ${u.idle} days`, "Put it in front, return it to the supplier, or stop ordering it.");
    for (const b of s.bs){ if (b.left <= 1e-6) continue;
      if (b.expired) add("expired", 2, p, "Expired stock", qtyText(p, b.left), `batch ${b.batch || "—"} · ${b.expiry}`, "Write it off or return it to the supplier.");
      else if (b.ml !== null && b.ml <= 3) add("expiring", 1, p, "Expiring in 3 months", qtyText(p, b.left), `batch ${b.batch || "—"} · ${b.expiry}`, "Sell it first or return it to the supplier."); } }
  const byId = Object.fromEntries(cat.map(p => [p.id, p]));
  for (const e of E.events) if (e.type === "blocked_sale" && e.date >= since){ const p = byId[e.pid]; add("blocked", 1, p || {id:e.pid, name:e.name}, "Sale blocked", p ? `${qtyText(p, e.want)} wanted · ${qtyText(p, e.avail)} available` : "", `${String(e.at).slice(0, 16).replace("T", " ")}${e.staffName ? " · " + e.staffName : ""}`, "Restock it."); }
  for (const x of E.sales) if (!x.voided && x.date >= since && x.approvedBy) for (const l of x.lines || []) if ((l.alloc || []).some(a => String(a.key).startsWith("adj:"))){ const p = byId[l.pid]; add("override", 1, p || {id:l.pid, name:l.name}, "Sold past the stock", p ? qtyText(p, (l.alloc || []).filter(a => String(a.key).startsWith("adj:")).reduce((a, y) => a + n0(y.q), 0)) : "", `${x.date} · receipt ${x.no || ""} · approved by ${whoName(x.approvedBy) || "owner"}`, "Do a stocktake for this item."); }
  const lastCount = [...E.counts].sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")))[0];
  if (lastCount && lastCount.date >= addDays(today(), -30)) for (const y of lastCount.lines || []) if (y.diff){ const p = byId[y.pid]; add("diff", 1, p || {id:y.pid, name:y.name}, "Stocktake difference", p ? (y.diff > 0 ? "+" : "−") + qtyText(p, Math.abs(y.diff)) : String(y.diff), lastCount.date, "Check why: a sale not entered, a loss, or a counting mistake."); }
  if (!off.has("dup")){ const groups = {}; for (const p of cat){ const k = normName(`${p.name} ${p.strength || ""}`); (groups[k] = groups[k] || []).push(p); }
    for (const g of Object.values(groups)) if (g.length > 1) add("dup", 1, g[0], "Possible duplicate items", `${g.length} items`, g.map(pname).join(" / "), "Open each item and check the pack size; if they are the same, use one name on new invoices."); }
  for (const m of E.moves) if (!m.voided && !m.approvedBy && m.note !== "Stocktaking" && m.date >= addDays(today(), -30)){ const p = byId[m.pid]; add("unapproved", 2, p || {id:m.pid, name:m.pid}, "Stock change without approval", p ? qtyText(p, Math.abs(m.q)) : "", `${m.date} · ${m.reason}${m.staffByName ? " · " + m.staffByName : ""}`, "Check this change with the person who made it."); }
  if (window.ERP_SYNC?.cfg?.() && ERP_SYNC.signedOut?.()) add("sync", 3, null, "Cloud sync stopped: signed out", `${ERP_SYNC.pending()} waiting`, "", "Open Settings and type the cloud password again.");
  else if (window.ERP_SYNC?.cfg?.() && ERP_SYNC.status?.state === "error") add("sync", 3, null, "Cloud sync failed", "", ERP_SYNC.status.msg || "", "Open Settings and tap Sync now.");
  const st = window.ERP_STORE?.info; if (st && st.pct >= 0.8) add("storage", 3, null, "Phone storage almost full", `${Math.round(st.pct * 100)}%`, `${mbText(st.usage)} / ${mbText(st.quota)}`, "Download a full backup in Settings, then free space on the phone (old photos, videos, apps). Don't delete this app or its website data.");
  return out.sort((a, b) => b.sev - a.sev);
}
const mbText = b => b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : Math.max(0.1, b / 1e6).toFixed(1) + " MB";
function alertRow(a){ return `<button type="button" class="alert row" ${a.pid ? `data-xprod="${esc(a.pid)}"` : `data-tab="settings"`}><span class="dot ${a.sev >= 2 ? "bad" : ""}"></span><span class="main" style="display:grid;gap:2px"><span><b>${esc(a.name || "")}</b>${a.name ? " · " : ""}<span>${esc(a.what)}</span>${a.qty ? ` · <span style="unicode-bidi:isolate">${esc(a.qty)}</span>` : ""}</span><span class="s">${a.when ? `<span>${esc(a.when)}</span> · ` : ""}<span>${esc(a.act)}</span></span></span></button>`; }
function alertsHome(){
  const all = stockAlerts(); if (!all.length) return "";
  const counts = ALERT_TYPES.map(([k, l]) => [k, l, all.filter(a => a.type === k).length]).filter(x => x[2]);
  return `<section class="sec"><div class="sechead"><h2>Stock alerts</h2>${all.length > 6 ? `<button type="button" data-xalerts="1">See all ${all.length}</button>` : ""}</div>
    <div class="chips">${counts.map(([k, l, n]) => `<button type="button" data-xalerts="${k}">${esc(l)} · ${n}</button>`).join("")}</div>
    <div class="list">${all.slice(0, 6).map(alertRow).join("")}</div></section>`;
}
function alertsSheet(type){ const all = stockAlerts().filter(a => type === "1" || a.type === type);
  openSheet("Stock alerts", `<div class="list">${all.slice(0, 300).map(alertRow).join("") || `<div class="empty">No alerts.</div>`}</div>${all.length > 300 ? `<p class="note">Showing the first 300.</p>` : ""}`); }
function alertSettings(){ const off = new Set(E.cfg.alertsOff || []);
  return `<fieldset style="border:0;padding:0;margin:0;display:grid;gap:6px"><b style="font-size:14px">Stock alerts on Home</b><div class="permgrid">${ALERT_TYPES.map(([k, l]) => `<label class="check"><input type="checkbox" data-xalert="${k}" ${off.has(k) ? "" : "checked"}> ${esc(l)}</label>`).join("")}</div><p class="note">Low stock uses "Alert when below" on each item, or the safe level worked out from its sales when that is empty.</p></fieldset>`; }

/* ---- STOCK: the one stock check. Every save that takes stock out (sale, write-off, return to the supplier, invoice
   edit, receiving) asks it right before writing, with stock worked out fresh at that moment, not what the screen showed.
   Nothing may take a batch below zero. The one exception, by the owner's rule (22 Oct 2026): selling past zero, only
   with the owner's PIN. Staff are never offered it. Zero stock never removes an item: it stays in every list. ---- */
const STOCK = {
  // boxes already taken out of one invoice line: sold, written off or counted less (and returned, unless left out)
  outBoxes(inv, k, p, used, noReturns){ return usedBoxes(used, lineKey(inv, k), p || {legacyPer:1}) + (noReturns ? 0 : n0(returnedQty(inv.id, k))); },
  shortText: (p, avail) => avail > 0 ? `${pname(p)}: NOT ENOUGH STOCK — Available quantity: ${qtyText(p, avail)}. This sale cannot be completed. Lower the quantity or remove the item from the invoice.`
    : `${pname(p)}: OUT OF STOCK — Available quantity: 0. This sale cannot be completed. Restock the item or remove it from the invoice.`,
  // blocked attempts are kept as small records, so the owner sees them in the alerts
  async log(type, data){ if (S.readOnly) return; const id = newId("EV"); try { await write("events/" + id, {id, type, at:nowIso(), date:today(), staffId:S.staff?.id || null, staffName:S.staff?.name || "", ...data}); } catch(e){ /* an alert record must never stop the work */ } },
  // a new invoice line that is not an item you have, but looks like one: ask before making a second item
  sameAs:{},
  // largest whole number of boxes that can still go back to the supplier from one invoice line (null: not known here)
  retMax(inv, k){ const l = inv.lines?.[k], p = l && catalog().find(x => x.id === pidOf(l)); if (!p) return null;
    const b = stockOf(p, usedMap(true)).bs.find(x => x.key === lineKey(inv, k)); return b ? Math.max(0, Math.floor(b.left / p.sub + 1e-9)) : null; }
};
const boxesText = (p, boxes) => p ? qtyText(p, r6(boxes * p.sub)) : String(r6(boxes));
window.ERP_INV_GUARD = inv => {
  const old = inv.id ? S.invoices.find(x => x.id === inv.id) : null, used = usedMap(true), cat = catalog(), msgs = [];
  if (old){ const pos = {}; (old.lines || []).forEach((l, j) => pos[String(l.lid ?? j)] = j);
    inv.lines.forEach((l, i) => { const j = l.lid == null ? undefined : pos[l.lid]; if (j === undefined) return;
      if (isNum(old.receivedLines?.[j]?.qty)) return; // stock follows the received count, not the invoice quantity
      const p = cat.find(x => x.id === pidOf(old.lines[j])), out = STOCK.outBoxes(old, j, p, used);
      if (n0(l.qty) + n0(l.bonus) < out - 1e-6) msgs.push(`Line ${i + 1} (${l.desc}): ${boxesText(p, out)} already sold, written off or returned. Paid + bonus can't be less than that. Cancel those first.`); }); }
  if (msgs.length) return msgs.map(m => `<span style="display:block">${esc(m)}</span>`).join("");
  const ids = new Set(cat.map(x => x.id)), match = itemMatcher(), ask = [];
  inv.lines.forEach((l, i) => { if (l.pid || (old && l.lid != null) || !l.desc) return; const key = prodKey(l), id = hkey(key); if (ids.has(id)) return;
    const ans = STOCK.sameAs[key]; if (ans === "new") return; if (ans){ l.pid = ans; return; }
    const a = attrs(l); let m = match(`${a.name || ""} ${a.strength || ""}`.trim(), ""); if (!m.pid) m = match(l.desc, "");
    if (m.pid && m.pid !== id) ask.push({i, l, key, pid:m.pid}); });
  if (!ask.length) return "";
  return `<b style="display:block">Is this an item you already have?</b>${ask.map(x => { const p = cat.find(y => y.id === x.pid);
    return `<label style="color:var(--fg)">Line ${x.i + 1}: ${esc(x.l.desc)}<select data-xsame="${esc(x.key)}"><option value="">Choose…</option><option value="${esc(x.pid)}">Same item as ${esc(pname(p))}</option><option value="new">A new item</option></select></label>`; }).join("")}<span style="display:block">Choose for each line, then tap Save again.</span>`;
};
window.ERP_RECV_GUARD = (inv, rl) => { const used = usedMap(true), cat = catalog();
  for (const [k, r] of Object.entries(rl)){ const l = inv.lines?.[+k]; if (!l) continue; const p = cat.find(x => x.id === pidOf(l)), usable = UNUSABLE.includes(r.issue) ? 0 : n0(r.qty), out = STOCK.outBoxes(inv, +k, p, used, true);
    if (usable < out - 1e-6) return `${l.desc}: ${boxesText(p, out)} already sold or written off. The usable received quantity can't be less than that.`; }
  return ""; };
window.ERP_RET_MAX = (inv, k) => STOCK.retMax(inv, k);
window.ERP_RET_GUARD = (invId, pick) => { const inv = S.invoices.find(i => i.id === invId); if (!inv) return "";
  for (const [k, v] of Object.entries(pick || {})){ if (!(v > 0)) continue; const max = STOCK.retMax(inv, +k);
    if (max !== null && v > max) return `${inv.lines[+k]?.desc}: only ${max} left from this invoice line (the rest was sold or written off). Stock can't go below zero.`; }
  return ""; };

/* ---- chronic patient cards ---- */
function chrDate(c){
  const m0 = ym(), given = c.given || {};
  const m = given[m0] ? nextYm(m0) : m0, d = Math.min(Math.max(1, n0(c.day) || 1), monthLen(m));
  return `${m}-${String(d).padStart(2,"0")}`;
}
const chrNeedQty = (md, p) => n0(md.qty) * unitPer(p, md.mode === "sub" || md.mode === "mid" ? md.mode : "box");
function chronicNeeds(withinDays){
  const cat = catalog(), byId = Object.fromEntries(cat.map(p => [p.id, p])), used = usedMap(), lim = addDays(today(), withinDays);
  const need = {};
  const cards = E.chronic.filter(c => c.active !== false && !c.deleted);
  for (const c of cards){ const d = chrDate(c); if (withinDays !== null && d > lim) continue;
    for (const md of c.meds || []){ const p = byId[md.pid]; if (!p) continue; const n = need[p.id] || (need[p.id] = {p, q:0, cards:[]}); n.q += chrNeedQty(md, p); n.cards.push(c); } }
  return Object.values(need).map(n => { const have = stockOf(n.p, used).good; return {...n, have, short: Math.max(0, n.q - have), missing: have <= 0}; }).sort((a,b) => b.short - a.short);
}
function chrStatus(c, needsSoon){
  const d = chrDate(c), dl = days(today(), d), cat = catalog(), byId = Object.fromEntries(cat.map(p => [p.id, p])), used = usedMap();
  const shortMeds = (c.meds || []).filter(md => { const p = byId[md.pid]; return !p || stockOf(p, used).good < chrNeedQty(md, p); });
  return {d, dl, shortMeds, givenThis: !!(c.given || {})[ym()]};
}

/* ---- money ---- */
function saleCost(s){ return (s.lines || []).reduce((a,ln) => a + (ln.alloc || []).reduce((b,x) => b + n0(x.q) * n0(x.cost), 0), 0); }
/* customer returns (audit P-03): part of a receipt comes back. Each return is stock-change records (moves) that carry
   saleId: back on the shelf puts the units back on the same batch (q below 0); damaged keeps them out (q 0). The refund
   sits on the same records, so the cash box, the customer's debt, the dashboard and monthly money all read it from there */
const saleReturns = sid => E.moves.filter(m => !m.voided && m.saleId === sid);
const returnedOf = (sid, li) => saleReturns(sid).filter(m => m.saleLine === li).reduce((a, m) => a + n0(m.rq), 0);
const refundsWhere = f => E.moves.filter(m => !m.voided && m.saleId && f(m));
const pinOn = () => E.cfg.pinOff !== true; // owner's switch (LTH, 15 Nov 2026): off = nobody types a PIN to sign in or to approve
const debtOn = () => E.cfg.debtOn === true; // owner's rule (22 Oct 2026): no selling on debt unless switched on in Settings
// how a sale was paid. "split" = part card, part cash: the card part is kept on the sale, the rest is cash
const payOf = s => { const t = n0(s.total); if (s.method === "debt") return {cash:0, card:0, debt:t};
  const card = s.method === "card" ? t : s.method === "split" ? Math.min(t, n0(s.card)) : 0; return {cash:t - card, card, debt:0}; };
/* the non-cash part of a sale (method card, or the card part of split) is paid by card, Zain Cash or Qi card (s.via; old
   sales have none and count as card). All three stay out of the cash box; they are only told apart in totals and on the receipt. */
const VIA = {card:"Card", zain:"Zain Cash", qi:"Qi card"};
const viaOf = s => VIA[s && s.via] ? s.via : "card", viaName = s => VIA[viaOf(s)];
function viaTotals(ss, rets = []){ // non-cash sales by kind, less refunds given back the same way
  const o = {card:0, zain:0, qi:0}; for (const s of ss) o[viaOf(s)] += payOf(s).card;
  for (const m of rets) if (m.refundBy === "card") o[viaOf(E.sales.find(x => x.id === m.saleId))] -= n0(m.refund);
  return o;
}
const payText = s => { const p = payOf(s), v = viaOf(s); return s.method === "debt" ? "On debt" : s.method === "split" ? `Cash ${f0(p.cash)} + ${v === "card" ? "card" : VIA[v]} ${f0(p.card)}` : s.method === "card" ? VIA[v] : "Cash"; };
function custBalance(cid){
  const debt = E.sales.filter(s => !s.voided && s.method === "debt" && s.customerId === cid).reduce((a,s) => a + n0(s.total), 0)
    - refundsWhere(m => m.refundBy === "debt" && m.customerId === cid).reduce((a, m) => a + n0(m.refund), 0);
  const paid = E.custpays.filter(x => !x.voided && x.customerId === cid).reduce((a,x) => a + n0(x.amount), 0);
  return {debt, paid, bal: debt - paid};
}
function cashParts(d, keep){ // d = null: any date (a shift can run past midnight); keep() then picks the time window
  const sum = (arr, f) => arr.reduce((a, x) => a + n0(f(x)), 0), on = x => d == null || x.date === d;
  const sales = sum(E.sales.filter(s => keep(s) && on(s)), s => payOf(s).cash);
  const cin = sum(E.custpays.filter(x => keep(x) && on(x)), x => x.amount);
  const sup = sum(S.payments.filter(p => p.verified && (d == null ? keep(p) : p.date === d) && /cash/i.test(p.method || "")), p => p.amount);
  const exp = sum(E.expenses.filter(x => keep(x) && on(x) && x.fromCash !== false), x => x.amount);
  const debtSales = sum(E.sales.filter(s => keep(s) && on(s)), s => payOf(s).debt), cardSales = sum(E.sales.filter(s => keep(s) && on(s)), s => payOf(s).card);
  const ref = sum(E.moves.filter(m => keep(m) && m.saleId && on(m) && m.refundBy === "cash"), m => m.refund); // cash given back for returns
  const via = viaTotals(E.sales.filter(s => keep(s) && on(s)));
  // money moved in or out of the drawer by hand (to the bank, owner took or added). Cash taken out at the day close
  // happens after the count, so it belongs to the next day's starting cash, not to the day being closed
  const mv = sum(E.journal.filter(j => j.kind === "move" && keep(j) && on(j) && !(d != null && j.atClose)), cashOfMove);
  return {sales, cin, sup, exp, ref, debtSales, cardSales, via, mv, expected: sales + cin - sup - exp - ref + mv};
}
const closeOf = d => E.closes.find(x => x.id === d) || null;
const cashOfMove = j => (j.lines || []).reduce((a, l) => l.acct === "1000" ? a + n0(l.dr) - n0(l.cr) : a, 0);
/* cash already in the drawer when a day starts: what was counted at the last day close, less what was taken out after
   counting. Only closes saved by this version (v 2) carry over: older closes counted the day's takings alone */
function carryInto(d){
  const prev = E.closes.filter(c => !c.voided && c.v === 2 && c.id < d && isNum(c.counted)).sort((a, b) => a.id < b.id ? 1 : -1)[0]; if (!prev) return 0;
  return n0(prev.counted) + E.journal.filter(j => j.kind === "move" && !j.voided && j.date === prev.id && (j.atClose || (j.at || "") > (prev.at || ""))).reduce((a, j) => a + cashOfMove(j), 0);
}
// a closed day shows what it was closed with; sales, payments and cancels made after closing are shown apart ("after")
function dayCash(d){
  const carry = carryInto(d), withCarry = x => ({...x, carry, expected: x.expected + carry});
  const now = withCarry(cashParts(d, x => !x.voided)), cut = closeOf(d)?.at; if (!cut) return {...now, after:0};
  const atClose = withCarry(cashParts(d, x => (x.at || "") <= cut && (!x.voided || (x.voidedAt || "") > cut)));
  return {...atClose, closed:true, after: now.expected - atClose.expected, now};
}
function monthMoney(m){
  const ss = E.sales.filter(s => !s.voided && ym(s.date) === m);
  const rets = refundsWhere(x => ym(x.date) === m), refunds = rets.reduce((a, x) => a + n0(x.refund), 0), retCost = rets.reduce((a, x) => a + n0(x.q) * n0(x.cost), 0);
  const sales = ss.reduce((a,s) => a + n0(s.total), 0) - refunds, cost = ss.reduce((a,s) => a + saleCost(s), 0) + retCost; // returned stock (q below 0) lowers the cost
  const exps = E.expenses.filter(x => !x.voided && ym(x.date) === m), expenses = exps.reduce((a,x) => a + n0(x.amount), 0);
  const byCat = {}; exps.forEach(x => byCat[x.category] = (byCat[x.category] || 0) + n0(x.amount));
  const mv = E.moves.filter(x => !x.voided && !x.saleId && ym(x.date) === m), writeoff = mv.reduce((a,x) => a + n0(x.q) * n0(x.cost), 0); // found stock has q below 0, so it lowers the loss
  const noCost = ss.some(s => (s.lines || []).some(ln => (ln.alloc || []).some(a => !isNum(a.cost)))) || mv.some(x => !isNum(x.cost));
  return {count: ss.length, sales, refunds, cost, gross: sales - cost, expenses, byCat, writeoff, net: sales - cost - expenses - writeoff, noCost, purchases: monthStats(m).purchases};
}

/* ---------- views ---------- */
function periodRange(k){
  const d = today(); if (k === "today") return [d, d];
  if (k === "week"){ const t = new Date(), back = (t.getDay() + 1) % 7; return [addDays(d, -back), d]; } // week starts Saturday
  return [d.slice(0,8) + "01", d];
}
function inPeriod(s, k){
  if (S.sellStaff && s.staffId !== S.sellStaff) return false;
  if (k === "custom"){ const t = localDT(s.at || s.date); return (!S.sellFrom || t >= S.sellFrom) && (!S.sellTo || t <= S.sellTo); }
  const [from, to] = periodRange(k); return s.date >= from && s.date <= to;
}
function salesStats(k){
  const [from, to] = k === "custom" ? [S.sellFrom || "", S.sellTo || ""] : periodRange(k), ss = E.sales.filter(s => !s.voided && inPeriod(s, k));
  const rets = refundsWhere(m => inPeriod(m, k)), refunds = rets.reduce((a, m) => a + n0(m.refund), 0), cashRef = rets.filter(m => m.refundBy === "cash").reduce((a, m) => a + n0(m.refund), 0), cardRef = rets.filter(m => m.refundBy === "card").reduce((a, m) => a + n0(m.refund), 0);
  const total = ss.reduce((a,s) => a + n0(s.total), 0) - refunds, cost = ss.reduce((a,s) => a + saleCost(s), 0) + rets.reduce((a, m) => a + n0(m.q) * n0(m.cost), 0);
  const items = {}; ss.forEach(s => (s.lines || []).forEach(l => { const x = items[l.pid] || (items[l.pid] = {pid:l.pid, name:l.name, qty:0, total:0, unit:l.unit}); x.total += n0(l.total); x.qty += n0(l.qty); }));
  const hours = Array(24).fill(0); ss.forEach(s => { const h = new Date(s.at || s.date).getHours(); if (isFinite(h)) hours[h] += n0(s.total); });
  const days = {}; ss.forEach(s => days[s.date] = (days[s.date] || 0) + n0(s.total));
  return {from, to, count:ss.length, total, cash:ss.reduce((a,s) => a + payOf(s).cash, 0) - cashRef, card:ss.reduce((a,s) => a + payOf(s).card, 0) - cardRef, debt:ss.reduce((a,s) => a + payOf(s).debt, 0) - (refunds - cashRef - cardRef), refunds, via:viaTotals(ss, rets), disc:ss.reduce((a,s) => a + n0(s.discount), 0), profit:total - cost, avg: ss.length ? total / ss.length : 0, top:Object.values(items).sort((a,b) => b.total - a.total).slice(0,5), hours, days, voided:E.sales.filter(s => s.voided && inPeriod(s, k)).length,
    byStaff:Object.values(ss.reduce((m, s) => { const id = s.staffId || "-", x = m[id] || (m[id] = {id, name:s.staffName || "No login", count:0, total:0}); x.count++; x.total += n0(s.total); return m; }, {})).sort((a,b) => b.total - a.total)};
}
/* quick buttons on Sell: the owner's pinned items come first and always keep their place. The other places go to the
   best sellers (how many receipts an item was on), worked out once per period (by default the week, from Saturday) from the
   sales before it, so the buttons stay put while staff learn them. Out-of-stock best sellers are skipped. */
const QUICK_N = () => [8, 12, 16].includes(E.cfg.quickN) ? E.cfg.quickN : 12;
const QUICK_EVERY = () => ["day", "week", "month", "pinned"].includes(E.cfg.quickEvery) ? E.cfg.quickEvery : "week";
function quickItems(cat, used){
  const every = QUICK_EVERY(), start = every === "day" ? today() : every === "month" ? today().slice(0, 8) + "01" : periodRange("week")[0];
  const pinned = cat.filter(p => p.m?.quick).sort((a, b) => pname(a).localeCompare(pname(b)));
  const rank = (from, to) => { const score = {}; E.sales.filter(s => !s.voided && s.date >= from && s.date < to).forEach(s => new Set((s.lines || []).map(l => l.pid)).forEach(pid => score[pid] = (score[pid] || 0) + 1)); return score; };
  let score = {};
  if (every !== "pinned"){ score = rank(addDays(start, every === "month" ? -30 : -7), start);
    if (!Object.keys(score).length) score = rank(addDays(start, -30), addDays(today(), 1)); } // a new pharmacy: use what has been sold so far
  const top = cat.filter(p => !p.m?.quick && score[p.id] && stockOf(p, used).good > 0).sort((a, b) => score[b.id] - score[a.id] || pname(a).localeCompare(pname(b)));
  return [...pinned, ...top].slice(0, QUICK_N()).map(p => ({p, s:stockOf(p, used)}));
}
function sellDash(){
  const k = S.sellPeriod, st = salesStats(k), f = v => Math.round(v).toLocaleString("en-US");
  const maxH = Math.max(1, ...st.hours), hrs = st.hours.map((v, h) => ({v, h})).filter(x => x.v);
  const dayList = Object.entries(st.days).sort(), maxD = Math.max(1, ...dayList.map(x => x[1]));
  const staffOpts = E.staff.filter(x => !x.deleted);
  return `<section class="sec"><div class="sechead"><h2>Sales · <span class="num" id="liveClock">${esc(localDT(nowIso()).replace("T", " "))}</span> <span class="pill good">Live</span></h2></div>
    <div class="chips" role="group" aria-label="Period">${[["today","Today"],["week","This week"],["month","This month"],["custom","Pick dates and times"]].map(([v,l]) => `<button type="button" data-xper="${v}" aria-pressed="${k === v}">${l}</button>`).join("")}</div>
    ${k === "custom" ? `<div class="grid2"><label>From<input type="datetime-local" id="sellFrom" value="${esc(S.sellFrom || today() + "T00:00")}"></label><label>To<input type="datetime-local" id="sellTo" value="${esc(S.sellTo || today() + "T23:59")}"></label></div>` : ""}
    ${staffOpts.length ? `<label>Pharmacist<select id="sellStaff"><option value="">Everyone</option>${staffOpts.map(x => `<option value="${esc(x.id)}" ${S.sellStaff === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>` : ""}
    <div class="kpis">
      <div class="kpi lead"><span class="l">${k === "today" ? "Sold today" : k === "week" ? "Sold this week" : k === "month" ? "Sold this month" : "Sold in this time"}</span><span class="v num">${iqd(st.total)}</span><span class="l">${st.count} receipts · average ${iqd(st.avg)}</span></div>
      <div class="kpi"><span class="l">Cash</span><span class="v num">${iqd(st.cash)}</span></div>
      ${Object.keys(VIA).filter(v => st.via[v]).map(v => `<div class="kpi"><span class="l">${VIA[v]}</span><span class="v num">${iqd(st.via[v])}</span></div>`).join("")}
      ${!debtOn() && !st.debt ? "" : `<div class="kpi"><span class="l">On debt</span><span class="v num" style="color:var(--${st.debt ? "warn" : "fg"})">${iqd(st.debt)}</span></div>`}
      <div class="kpi"><span class="l">Profit (after cost)</span><span class="v num" style="color:var(--good)">${iqd(st.profit)}</span><span class="l">${st.total ? "Margin " + PRICING.pctTxt(PRICING.marginPct(st.total, st.total - st.profit)) : "—"}</span></div>
      <div class="kpi"><span class="l">Discounts given</span><span class="v num">${iqd(st.disc)}</span>${st.voided ? `<span class="l">${st.voided} cancelled</span>` : ""}${st.refunds ? `<span class="l">Returns −${iqd(st.refunds)}</span>` : ""}</div>
    </div>
    ${st.count ? `<div class="grid2 stack" style="align-items:start">
      <div class="list"><div class="row" style="cursor:default"><span class="main"><span class="t">Top items</span></span></div>${st.top.map(x => `<button type="button" class="row" data-xprod="${esc(x.pid)}"><span class="main"><span class="t">${esc(x.name)}</span><span class="s"><span class="num">${x.qty}</span> sold</span></span><span class="end num">${iqd(x.total)}</span></button>`).join("")}</div>
      <div class="list" style="padding:12px 14px;display:grid;gap:6px"><b>${k === "today" ? "Busy hours" : "By day"}</b>
        ${(k === "today" ? hrs.map(x => [String(x.h).padStart(2,"0") + ":00", x.v, maxH]) : dayList.map(([d, v]) => [d.slice(5), v, maxD])).map(([l, v, m]) => `<div style="display:grid;grid-template-columns:48px minmax(0,1fr) auto;gap:8px;align-items:center;font-size:12.5px"><span class="num note">${l}</span><span style="height:12px;border-radius:6px;background:var(--sunk);overflow:hidden"><span style="display:block;height:100%;width:${Math.round(v / m * 100)}%;background:linear-gradient(90deg,var(--accent),var(--accent2))"></span></span><span class="num">${v ? f(v) : ""}</span></div>`).join("")}</div>
    </div>
    ${st.byStaff.length > 1 || (st.byStaff[0] && st.byStaff[0].id !== "-") ? `<div class="list"><div class="row" style="cursor:default"><span class="main"><span class="t">By pharmacist</span></span></div>${st.byStaff.map(x => `<div class="row" style="cursor:default"><span class="main"><span class="t">${esc(x.name)}</span><span class="s"><span class="num">${x.count}</span> receipts</span></span><span class="end num">${iqd(x.total)}</span></div>`).join("")}</div>` : ""}` : `<p class="note">No sales ${k === "today" ? "today" : k === "week" ? "this week" : "this month"} yet.</p>`}</section>`;
}
// item photo for the quick button: cut to a square and made small (128 px JPEG, a few KB) so it syncs quickly
function photoSmall(file){
  return new Promise((ok, bad) => { const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const n = 128, c = document.createElement("canvas"), k = Math.min(img.width, img.height); c.width = c.height = n;
      c.getContext("2d").drawImage(img, (img.width - k) / 2, (img.height - k) / 2, k, k, 0, 0, n, n); URL.revokeObjectURL(url); ok(c.toDataURL("image/jpeg", 0.75)); };
    img.onerror = () => { URL.revokeObjectURL(url); bad(new Error("bad image")); }; img.src = url; });
}
// the till's search box shows a barcode with "Tx" (treatment) instead of words: scan or type into it
const SCAN_ICON = `<svg class="scanico" viewBox="0 0 46 24" width="46" height="24" aria-hidden="true"><g fill="currentColor"><rect x="1" y="3" width="2" height="18"/><rect x="5" y="3" width="1" height="18"/><rect x="8" y="3" width="3" height="18"/><rect x="13" y="3" width="1" height="18"/><rect x="16" y="3" width="2" height="18"/><rect x="20" y="3" width="1" height="18"/></g><text x="24" y="17.5" font-size="13" font-weight="700" font-family="var(--sans)" fill="var(--accent2)">Tx</text></svg>`;
// search results: A to Z, or the fastest sellers of the last 30 days first (owner's choice in Settings)
const SEARCH_SORT = () => E.cfg.searchSort === "fast" ? "fast" : "az";
function searchSort(list){
  const byName = (a, b) => pname(a).localeCompare(pname(b));
  if (SEARCH_SORT() !== "fast") return list.sort(byName);
  const since = addDays(today(), -30), n = {}; E.sales.filter(s => !s.voided && s.date >= since).forEach(s => (s.lines || []).forEach(l => n[l.pid] = (n[l.pid] || 0) + n0(l.qty) * n0(l.per || 1)));
  return list.sort((a, b) => (n[b.id] || 0) - (n[a.id] || 0) || byName(a, b));
}
/* Sell is the till (POS). Two parts: the inputs (open sales, search, quick buttons, payment) and the invoice (items and totals).
   Phone: inputs on top, invoice under them. Tablet and computer: invoice on the left, inputs on the right (see .pos in build.py). */
function sellView(){
  const cat = catalog(), used = usedMap(), q = S.sellQ.trim().toLowerCase();
  const hits = q ? searchSort(cat.filter(p => (p.barcode && p.barcode === S.sellQ.trim()) || [p.name, p.strength, p.form, p.sci, p.desc, p.barcode].join(" ").toLowerCase().includes(q))).slice(0, 12) : [];
  const byId = Object.fromEntries(cat.map(p => [p.id, p]));
  const lines = S.cart.map((c, i) => ({c, i, p: byId[c.pid]})).filter(x => x.p);
  const {sub, disc, total} = cartTotals(lines.map(x => x.c), S.cartMeta), pay = cartPay(total);
  const chr = S.cartMeta.chronicId ? E.chronic.find(c => c.id === S.cartMeta.chronicId) : null;
  const tabName = t => { const ch = t.meta?.chronicId && E.chronic.find(c => c.id === t.meta.chronicId); const cu = t.meta?.customerId && E.customers.find(c => c.id === t.meta.customerId); return ch ? ch.name : cu ? cu.name : t.meta?.newName || `Customer ${t.n}`; };
  const tabSum = t => cartTotals(t.lines || [], t.meta).total;
  const quick = quickItems(cat, used);
  const inputs = `<section class="sec posin">
    <div class="tabsale" role="tablist" aria-label="Open sales">${S.tabs.map((t, i) => `<button type="button" role="tab" aria-selected="${i === S.tabAt}" data-xtab="${i}"><span>${esc(tabName(t))}</span>${(t.lines || []).length ? `<span class="num">${iqd(Math.max(0, tabSum(t)))}</span>` : `<span>empty</span>`}</button>`).join("")}<button type="button" class="add" data-xnewtab="1" aria-label="New customer">+ Customer</button></div>
    <div style="display:flex;gap:8px"><span class="scanbox">${SCAN_ICON}<input id="sellQ" type="search" autocomplete="off" enterkeyhint="search" aria-label="Scan barcode or type a name" value="${esc(S.sellQ)}"></span>${window.BarcodeDetector && window.ERP_MODE === "device" ? `<button type="button" data-xcam="1" aria-label="Scan with camera">📷</button>` : ""}</div>
    <p class="note kbdhint">Keys: F2 search · ↑ ↓ results · F4 unit · + − quantity · F9 save · F10 print <button type="button" class="linkbtn" data-xkeys="1">All keys</button></p>
    ${q ? `<div class="list">${hits.length ? hits.map(p => { const s = stockOf(p, used); return `<button type="button" class="row" data-xadd="${esc(p.id)}"><span class="main"><span class="t">${esc(pname(p))}</span><span class="s">${esc(p.form || "")}${p.fridge ? " · براد" : ""} · ${esc(qtyText(p, s.good))} in stock${s.next ? ` · exp ${esc(s.next.expiry)}` : ""}</span></span><span class="end num">${p.sellBox ? iqd(p.sellBox) : `<span class="pill warn">No price</span>`}</span></button>`; }).join("") : `<div class="empty">No item matches. Items appear here once they are on a purchase invoice, or add one under Stock.</div>`}</div>` : ""}
    ${!q && quick.length ? `<div class="quick" role="group" aria-label="Quick buttons">${quick.map(({p, s}) => `<button type="button" data-xadd="${esc(p.id)}" class="${[s.good <= 0 ? "out" : "", p.m?.quick ? "pin" : "", p.m?.photo ? "ph" : ""].join(" ").trim()}" title="${esc(pname(p))}">${p.m?.photo ? `<img class="qph" src="${esc(p.m.photo)}" alt="">` : ""}<b>${esc(p.name)}</b><span class="qs">${esc(p.strength ? p.strength.slice(0, 28) : p.form || "")}</span>${s.good <= 0 ? `<span class="pill bad">Out</span>` : p.sellBox ? `<span class="num">${f0(p.sellBox)}</span>` : `<span class="qs">No price</span>`}</button>`).join("")}</div>` : !q ? `<p class="note">Quick buttons appear here for the items you sell most. You can also pin an item: open it under Stock and tick "Quick button on Sell".</p>` : ""}
    ${lines.length ? payForm(sub, total, pay) : ""}
  </section>`;
  const bill = `<section class="sec posbill" aria-label="Invoice"><div class="sechead"><h2>${esc(tabName(actTab()))}</h2><div class="actions">${lines.length ? `<button type="button" data-xclear="1">Clear</button>` : ""}${S.tabs.length > 1 ? `<button type="button" class="danger" data-xclosetab="1">Close</button>` : ""}</div></div>
    ${chr ? `<div class="banner">Chronic card: <b>${esc(chr.name)}</b>. Saving this sale marks this month as given.</div>` : ""}
    ${closeOf(today()) ? `<div class="banner">Today's cash box is already closed. Sales saved now show under "Changes after closing" in Money.</div>` : ""}
    <div class="list">${lines.length ? lines.map(({c, i, p}) => { const s = stockOf(p, used), needQ = n0(c.qty) * unitPer(p, c.mode);
      return `<div class="lineedit">
        <div class="lh"><b style="color:var(--fg)">${esc(pname(p))}</b><button type="button" class="danger" data-xrm="${i}" style="padding:4px 10px">Remove</button></div>
        <div class="stepper"><button type="button" data-xstep="${i}" data-d="-1" aria-label="One less">−</button><input class="num" inputmode="decimal" data-xq="${i}" value="${esc(c.qty)}" aria-label="Quantity"><button type="button" data-xstep="${i}" data-d="1" aria-label="One more">+</button>
          <select data-xmode="${i}" aria-label="Sell by">${unitOpts(p, c.mode)}</select></div>
        <div class="grid2"><label>Price each (IQD)<input class="num" inputmode="numeric" data-xp="${i}" value="${esc(c.price ?? "")}" placeholder="Enter price"></label>
          <label>Line total<input class="num" value="${lineTot(c).toLocaleString("en-US")}" disabled></label></div>
        ${needQ > s.good ? `<span class="err">${esc(s.good <= 0 ? STOCK.shortText(p, 0) : `Only ${qtyText(p, s.good)} in stock.`)}</span>` : ""}${!isNum(c.price) ? `<span class="err">Enter a price. Set the usual price under Stock so it fills in next time.</span>` : ""}
      </div>`; }).join("") : `<div class="empty">Tap a quick button, scan, or search an item to start this sale.</div>`}</div>
    ${lines.length ? `<div class="sum billsum">
      <div class="r"><span>Subtotal</span><span class="num">${iqd(sub)}</span></div>
      ${disc ? `<div class="r"><span>Discount</span><span class="num">−${iqd(disc)}</span></div>` : ""}
      <div class="r big"><span>Total</span><span class="num">${iqd(total)}</span></div>
      ${pay.method === "debt" ? `<div class="r"><span>On debt</span><span class="num">${iqd(total)}</span></div>` : `<div class="r" id="billCardRow" ${pay.card ? "" : "hidden"}><span>${VIA[pay.via]}</span><span class="num" id="billCard">${iqd(pay.card)}</span></div><div class="r"><span>Cash</span><span class="num" id="billCash">${iqd(pay.cash)}</span></div>`}
    </div>` : ""}
  </section>`;
  // phone: one part at a time, with a switch at the bottom (Items / Invoice); wider screens show both and hide the switch
  const pane = S.posPane === "bill" ? "bill" : "in", n = lines.reduce((a, x) => a + n0(x.c.qty), 0);
  const sw = `<div class="posswitch" role="tablist" aria-label="Till parts"><button type="button" role="tab" data-xpane="in" aria-selected="${pane === "in"}">Items</button><button type="button" role="tab" data-xpane="bill" aria-selected="${pane === "bill"}"><span>Invoice</span>${lines.length ? ` <span class="num">${n} · ${iqd(total)}</span>` : ""}</button></div>`;
  return `<div class="pos" data-pane="${pane}">${inputs}${bill}${sw}</div>
  <section class="sec"><div class="sechead"><h2>Receipts</h2><span class="note">${esc(S.sellPeriod === "custom" ? [S.sellFrom, S.sellTo].filter(Boolean).join(" to ").replace(/T/g, " ") : periodRange(S.sellPeriod).join(" to "))}</span></div>
    <div class="list">${E.sales.filter(s => inPeriod(s, S.sellPeriod)).sort((a,b) => (b.at || "").localeCompare(a.at || "")).slice(0, 50).map(saleRow).join("") || `<div class="empty">No receipts yet.</div>`}</div></section>`;
}
/* payment: by default the whole total is cash. The pharmacist types what goes on the card and the rest is cash,
   or taps All cash / All card. Cash received and change are for the cash part only. */
function cartPay(total){
  const m = S.cartMeta.method;
  if (m === "debt" && debtOn()) return {method:"debt", card:0, cash:0, over:false, via:"card"};
  const typed = wIQD(n0(S.cartMeta.card)), card = m === "card" ? total : Math.max(0, Math.min(total, typed));
  return {method: total > 0 && card >= total ? "card" : card > 0 ? "split" : "cash", card, cash:total - card, over: m !== "card" && typed > total, via:viaOf(S.cartMeta)};
}
function payForm(sub, total, pay){
  const debt = pay.method === "debt", m = S.cartMeta.method, given = S.cartMeta.given;
  return `<form id="sellForm" class="sum paybox" style="gap:10px">
      <div class="chips paykind" role="group" aria-label="Payment"><button type="button" data-xpay="cash" aria-pressed="${!debt && pay.method === "cash"}">All cash</button>${Object.keys(VIA).map(v => `<button type="button" data-xpay="${v}" aria-pressed="${!debt && m === "card" && pay.via === v}">All ${v === "card" ? "card" : VIA[v]}</button>`).join("")}${debtOn() ? `<button type="button" data-xpay="debt" aria-pressed="${debt}">On debt (دين)</button>` : ""}</div>
      ${debt ? "" : `<div class="grid2"><label>Non-cash part paid by<select id="xVia">${Object.keys(VIA).map(v => `<option value="${v}" ${pay.via === v ? "selected" : ""}>${VIA[v]}</option>`).join("")}</select></label><label>${pay.via === "card" ? "Card amount (IQD)" : VIA[pay.via] + " amount (IQD)"}<input id="xCard" class="num" inputmode="numeric" placeholder="0" value="${esc(m === "card" ? total : S.cartMeta.card ?? "")}"></label><label>Cash part<input id="xCashPart" class="num" value="${f0(pay.cash)}" disabled></label></div>
      <p class="err" id="xCardErr">${pay.over ? `The card amount is more than the total (${esc(f0(total))} IQD).` : ""}</p>
      <div class="grid2" ${pay.cash > 0 ? "" : "hidden"} id="xCashRow"><label>Cash received (IQD)<input id="xGiven" class="num" inputmode="numeric" value="${esc(given ?? "")}"></label><label>Change to give back<input id="xChange" class="num" value="${isNum(given) && given >= pay.cash ? (given - pay.cash).toLocaleString("en-US") : ""}" disabled></label></div>`}
      ${(() => { const pct = S.cartMeta.discMode === "pct"; return `<div class="discrow"><label>${pct ? "Discount (%)" : "Discount (IQD)"}<input id="xDisc" class="num" inputmode="decimal" value="${esc((pct ? S.cartMeta.discPct : S.cartMeta.disc) ?? "")}"></label>
        <div class="chips" role="group" aria-label="Discount as"><button type="button" data-xdisc="iqd" aria-pressed="${!pct}">IQD</button><button type="button" data-xdisc="pct" aria-pressed="${pct}">%</button></div></div>
        ${pct && sub ? `<p class="note" id="xDiscIqd">= <span class="num">${iqd(cartTotals(S.cart, S.cartMeta).disc)}</span></p>` : ""}`; })()}
      <label>${debt ? "Customer" : "Customer (optional)"}<select id="xCust"><option value="">${debt ? "Choose customer" : "No customer"}</option>${E.customers.filter(c => !c.deleted).map(c => `<option value="${esc(c.id)}" ${S.cartMeta.customerId === c.id ? "selected" : ""}>${esc(c.name)}${c.phone ? " · " + esc(c.phone) : ""}</option>`).join("")}<option value="__new" ${S.cartMeta.customerId === "__new" ? "selected" : ""}>+ New customer</option></select></label>
      ${S.cartMeta.customerId === "__new" ? `<div class="grid2"><label>Customer name<input id="xCName" value="${esc(S.cartMeta.newName || "")}"></label><label>Phone<input id="xCPhone" inputmode="tel" value="${esc(S.cartMeta.newPhone || "")}"></label></div>` : ""}
      <div class="r big"><span>Total</span><span class="num">${iqd(total)}</span></div>
      <p class="err" id="xErr">${S.sellErr && S.sellErr.cart === JSON.stringify(S.cart) ? S.sellErr.html : ""}</p>
      <button type="submit" class="primary paybtn">Save sale · ${iqd(total)}</button></form>`;
}
// card amount or cash received typed: only the numbers next to them change, so the box keeps the keyboard
function payLive(){
  const total = cartTotals(S.cart, S.cartMeta).total, pay = cartPay(total), set = (id, v) => { const el = $(id); if (el) el.value = v; };
  set("#xCashPart", f0(pay.cash)); const row = $("#xCashRow"); if (row) row.hidden = !(pay.cash > 0);
  const g = S.cartMeta.given; set("#xChange", isNum(g) && g >= pay.cash ? (g - pay.cash).toLocaleString("en-US") : "");
  const e = $("#xCardErr"); if (e) e.textContent = pay.over ? `The card amount is more than the total (${f0(total)} IQD).` : "";
  const bc = $("#billCash"), bk = $("#billCard"), br = $("#billCardRow"); if (bc) bc.textContent = iqd(pay.cash); if (bk) bk.textContent = iqd(pay.card); if (br) br.hidden = !pay.card;
}
const f0 = v => Math.round(v).toLocaleString("en-US");
function saleRow(s){
  const cu = E.customers.find(c => c.id === s.customerId);
  return `<button type="button" class="row" data-xsale="${esc(s.id)}"><span class="main"><span class="t">Receipt <span class="num">${esc(s.no || s.id)}</span>${cu ? " · " + esc(cu.name) : ""}</span><span class="s">${esc(s.date)} ${esc(hm(s.at))} · ${(s.lines || []).length} items${s.staffName ? " · " + esc(s.staffName) : ""} · ${esc(payText(s))}</span></span><span class="end"><span class="num">${iqd(s.total)}</span>${s.voided ? `<span class="pill bad">Cancelled</span>` : ""}</span></button>`;
}
function stockView(){
  const cat = catalog(), used = usedMap(), q = S.stockQ.trim().toLowerCase();
  const rows = cat.map(p => { const s = stockOf(p, used), u = usageOf(p, s); return {p, s, u, lv:stockLevel(p, s, u)}; });
  const f = S.stockF;
  const passK = (f, {p, s, u, lv}) => f === "out" ? s.good <= 0 : f === "low" ? !!lv : f === "fast" ? u.fast : f === "stagnant" ? u.stagnant : f === "noexp" ? s.bs.some(b => b.left > 1e-6 && !b.expiry) : f === "exp" ? s.bs.some(b => b.left > 0 && b.ml !== null && b.ml >= 0 && b.ml <= 3) : f === "expired" ? s.exp > 0 : f === "fridge" ? p.fridge : f === "noprice" ? !p.sellBox : true;
  const pass = r => passK(f, r);
  const list = rows.filter(pass).filter(({p}) => !q || [p.name, p.strength, p.form, p.sci, p.barcode, p.desc].join(" ").toLowerCase().includes(q));
  const cnt = k => rows.filter(r => passK(k, r)).length;
  const value = rows.reduce((a,r) => a + r.s.value, 0);
  return `<section class="kpis"><div class="kpi lead"><span class="l">Stock value at cost (after discounts and bonus)</span><span class="v num">${iqd(value)}</span></div>
    <div class="kpi"><span class="l">Items</span><span class="v num">${cat.length}</span></div><div class="kpi"><span class="l">Low or out of stock</span><span class="v num" style="color:var(--bad)">${cnt("low")}</span></div></section>
  <section class="sec"><div class="sechead"><h2>Stock</h2><div class="actions">${canUse("newinv") ? `<button type="button" data-xstockdoc="1">+ Stock from PDF or photo</button>` : ""}<button type="button" data-xreorder="1">Reorder list</button><button type="button" class="primary" data-xcount="1">Stocktaking</button><button type="button" data-xprod="__new">+ Item</button></div></div>
    <input id="stockQ" type="search" placeholder="Name, dose, barcode" value="${esc(S.stockQ)}">
    <div class="chips">${[["all","All"],["out","Out of stock"],["low","Low"],["fast","Fast-moving"],["stagnant","Stagnant"],["exp","Expiring 3 months"],["expired","Expired"],["noexp","No expiry date"],["fridge","Refrigerated"],["noprice","No sell price"]].map(([k,l]) => `<button type="button" data-xsf="${k}" aria-pressed="${f === k}">${l} · ${cnt(k)}</button>`).join("")}</div>
    <div class="list">${list.length ? list.map(({p, s, u, lv}) => `<button type="button" class="row" data-xprod="${esc(p.id)}"><span class="main"><span class="t">${esc(pname(p))}</span><span class="s">${esc(p.form || "")}${p.fridge ? " · براد" : ""}${u.day > 0 ? ` · sells ${esc(rateTxt(p, u.week))} a week` : ""}${s.next ? ` · next expiry ${esc(s.next.expiry)}` : ""}${s.exp ? ` · ${esc(qtyText(p, s.exp))} expired` : ""}${p.shelf ? ` · shelf ${esc(p.shelf)}` : ""}</span></span><span class="end"><span class="num">${esc(qtyText(p, s.good))}</span>${lv === "out" || s.good <= 0 ? `<span class="pill bad">Out</span>` : lv === "low" ? `<span class="pill warn">Low</span>` : ""}${u.fast ? `<span class="pill good">Fast</span>` : u.stagnant ? `<span class="pill warn">Stagnant</span>` : ""}${p.sellBox ? `<span class="s num">${iqd(p.sellBox)}</span>` : `<span class="pill">No price</span>`}</span></button>`).join("") : `<div class="empty">No items here.</div>`}</div>
    <p class="note">Stock comes from your purchase invoices (paid + bonus, or what you counted in Receiving), minus returns to suppliers, sales and write-offs. Expired batches are not sold.</p></section>`;
}
function prodSheet(id){
  if (S.prodPhoto && S.prodPhoto.id !== id) S.prodPhoto = null; // a photo picked but not saved belongs to the item it was picked for
  const cat = catalog(), p = id === "__new" ? {id:"__new", name:"", strength:"", form:"", sub:1, subName:"piece", lines:[], fridge:false} : cat.find(x => x.id === id); if (!p) return;
  const used = usedMap(), s = id === "__new" ? null : stockOf(p, used), m = p.m || {};
  openSheet(id === "__new" ? "Add item" : pname(p), `
    ${s ? `<div class="sum"><div class="r big"><span>In stock</span><span class="num">${esc(qtyText(p, s.good))}</span></div>${s.exp ? `<div class="r"><span>Expired, not for sale</span><span class="num">${esc(qtyText(p, s.exp))}</span></div>` : ""}<div class="r"><span>Value at cost</span><span class="num">${iqd(s.value)}</span></div></div>${usageHtml(p, s)}` : ""}
    <form id="prodForm" data-id="${esc(p.id)}" style="display:grid;gap:12px">
      <div class="grid2 stack"><label>Name<input id="pName" value="${esc(m.name || p.name || "")}" required></label><label>Dose<input id="pStr" value="${esc(m.strength || p.strength || "")}"></label></div>
      <div class="grid2"><label>Dosage form<input id="pForm" list="formList" value="${esc(m.form || p.form || "")}"></label><label>Scientific name<input id="pSci" value="${esc(m.sci || "")}"></label></div>
      <div class="grid2"><label>Barcode<input id="pBar" class="num" inputmode="numeric" value="${esc(m.barcode || "")}" placeholder="Scan into this box"></label><label>Shelf / place<input id="pShelf" value="${esc(m.shelf || "")}"></label></div>
      <div class="sum levels" style="gap:10px"><b>Packaging and prices</b>
        <p class="note">${p.levelsOwn ? "Set by you." : `Starting setup for ${esc(p.form || "this item")}${p.blisters ? `, from "${p.blisters}×" on the invoice` : isNum(p.pack) && p.pack > 1 ? `, from pack ${p.pack} on the invoice` : ""}. Change it to match the box.`} Now: <b>${esc(levelText(p))}</b></p>
        <div class="grid2"><label>Box price (IQD)<input id="pSellBox" class="num" inputmode="numeric" value="${esc(m.sellBox ?? "")}"></label><span class="note" id="pProfit">${(() => { const c = lastCostBox(p); return isNum(c) ? `Cost per box ${f0(c)}${isNum(m.sellBox) ? ` · Markup ${PRICING.pctTxt(PRICING.markupPct(m.sellBox, c))} · Margin ${PRICING.pctTxt(PRICING.marginPct(m.sellBox, c))}` : ""}` : "No invoice cost yet"; })()}</span></div>
        <div class="grid2"><label>Middle unit<select id="pMidName">${["","strip","blister","bottle","tube","sachet"].map(u => `<option value="${u}" ${p.midName === u ? "selected" : ""}>${u || "None"}</option>`).join("")}</select></label><label>How many in one box<input id="pMidCount" class="num" inputmode="numeric" value="${p.midName ? p.sub / p.midN : ""}"></label></div>
        <div class="grid2"><label>Price per middle unit (IQD)<input id="pSellMid" class="num" inputmode="numeric" value="${esc(m.sellMid ?? "")}" placeholder="${p.sellMid && !isNum(m.sellMid) ? "auto " + f0(p.sellMid) : ""}"></label><span></span></div>
        <div class="grid2"><label>Smallest unit<select id="pSubName">${["","tablet","capsule","piece","ampoule","vial","pen","syringe","suppository","pessary","sachet","needle","strip"].map(u => `<option value="${u}" ${(p.sub > 1 ? p.subName : "") === u ? "selected" : ""}>${u || "None"}</option>`).join("")}</select></label><label>How many in one ${p.midName ? "middle unit" : "box"}<input id="pSubCount" class="num" inputmode="numeric" value="${p.sub > 1 ? (p.midName ? p.midN : p.sub) : ""}"></label></div>
        <div class="grid2"><label>Price per smallest unit (IQD)<input id="pSellSub" class="num" inputmode="numeric" value="${esc(m.sellSub ?? "")}" placeholder="${p.sellSub && !isNum(m.sellSub) ? "auto " + f0(p.sellSub) : ""}"></label><span></span></div>
        <p class="note">Example for tablets: box → strip (3 in a box) → tablet (10 in a strip). For syrup or cream, leave both as None. Stock already sold or counted stays exact if you change this later.</p></div>
      <div class="grid2"><label>Alert when below (boxes)<input id="pMin" class="num" inputmode="numeric" value="${esc(m.min ?? "")}" placeholder="${s && isNum(usageOf(p, s).auto) ? "auto " + usageOf(p, s).auto / p.sub : "auto"}"></label><label class="check" style="align-self:end"><input type="checkbox" id="pCold" ${p.fridge ? "checked" : ""}> Refrigerated (براد)</label></div>
      <label class="check"><input type="checkbox" id="pQuick" ${m.quick ? "checked" : ""}> Quick button on Sell</label>
      ${(() => { const ph = S.prodPhoto?.id === p.id ? S.prodPhoto.v : m.photo; return `<div class="photorow"><span class="phbox" id="pPhotoBox">${ph ? `<img src="${esc(ph)}" alt="">` : ""}</span><label>Photo on the quick button (optional)<input type="file" id="pPhoto" accept="image/*"></label>${ph ? `<button type="button" class="danger" data-xphotodel="1">Remove photo</button>` : ""}</div>`; })()}
      ${s && s.bs.length && s.bs.some(b => b.left !== b.in) && p.sub !== (isNum(m.sub) ? m.sub : 1) ? "" : ""}
      <p class="err" id="pErr"></p><button type="submit" class="primary">Save item</button></form>
    ${s ? `<div class="sec"><h2>Batches (nearest expiry sold first)</h2><div class="tablewrap"><table><thead><tr><th>Batch</th><th>Expiry</th><th>Supplier · invoice</th><th class="n">Came in</th><th class="n">Left</th><th class="n">Cost each</th></tr></thead><tbody>
      ${s.bs.map(b => `<tr><td class="num">${esc(b.batch || "—")}</td><td class="num">${esc(b.expiry || "Not provided")}${b.expired ? ` <span class="pill bad">Expired</span>` : b.ml !== null && b.ml <= 3 ? ` <span class="pill warn">Soon</span>` : ""}</td><td>${esc(supName(b.inv.supplierId))} · ${esc(b.inv.invoiceNo)}</td><td class="n num">${esc(qtyText(p, b.in))}</td><td class="n num"><b>${esc(qtyText(p, b.left))}</b></td><td class="n num">${isNum(b.cost) ? Math.round(b.cost).toLocaleString("en-US") : "—"}</td></tr>`).join("") || `<tr><td colspan="6" class="note">No batches yet.</td></tr>`}</tbody></table></div></div>
    <form id="adjForm" data-id="${esc(p.id)}" class="sum" style="gap:10px"><b>Write off or correct stock</b>
      <div class="grid2"><label>Batch<select id="aKey">${s.bs.map(b => `<option value="${esc(b.key)}">${esc(b.batch || "no batch")} · ${esc(b.expiry || "")} · ${esc(qtyText(p, b.left))} left</option>`).join("")}<option value="adj:${esc(p.id)}">No batch</option></select></label>
      <label>Reason<select id="aReason">${["Expired","Damaged","Lost or missing","Count correction (less found)","Count correction (more found)","Used in pharmacy","Other"].map(r => `<option>${r}</option>`).join("")}</select></label></div>
      <div class="grid2"><label>Quantity<input id="aQty" class="num" inputmode="decimal" required></label><label>Unit<select id="aUnit">${unitOpts(p, "box")}</select></label></div>
      <label>Note<input id="aNote"></label><p class="err" id="aErr"></p><button type="submit">Save stock change</button></form>
    ${(m.priceHistory || []).length ? `<div class="sec"><h2>Price history</h2><div class="list">${[...m.priceHistory].reverse().map(h => `<div class="row" style="cursor:default"><span class="main"><span class="t num">${isNum(h.oldBox) ? f0(h.oldBox) : "—"} → ${isNum(h.box) ? f0(h.box) : "—"} IQD</span><span class="s">${esc((h.at || "").slice(0,10))} · ${esc(h.source || "")}${h.by ? " · " + esc(whoName(h.by)) : ""}</span></span></div>`).join("")}</div></div>` : ""}
    ${s ? stockHistoryHtml(p, s) : ""}` : ""}`);
}
function chronicView(){
  const soon = chronicNeeds(ALERT_DAYS()), month = chronicNeeds(null), short = soon.filter(n => n.short > 0);
  const q = S.chrQ.trim().toLowerCase();
  const cards = E.chronic.filter(c => !c.deleted).filter(c => !q || [c.name, c.phone, c.notes].join(" ").toLowerCase().includes(q)).map(c => ({c, st: chrStatus(c)})).sort((a,b) => a.st.d.localeCompare(b.st.d));
  const due = cards.filter(x => x.c.active !== false && x.st.dl <= ALERT_DAYS());
  return `<section class="kpis"><div class="kpi lead"><span class="l">Chronic patients</span><span class="v num">${E.chronic.filter(c => !c.deleted && c.active !== false).length}</span></div>
    <div class="kpi"><span class="l">Due in ${ALERT_DAYS()} days</span><span class="v num">${due.length}</span></div><div class="kpi"><span class="l">Medicines short for them</span><span class="v num" style="color:${short.length ? "var(--bad)" : "inherit"}">${short.length}</span></div></section>
  ${short.length ? `<section class="sec"><div class="sechead"><h2>Order before the pickup date</h2></div><div class="list">${short.map(n => `<button type="button" class="alert row" data-xprod="${esc(n.p.id)}"><span class="dot ${n.missing ? "bad" : ""}"></span><span><b>${esc(pname(n.p))}</b>: ${n.missing ? "missing (0 in stock)" : `have ${esc(qtyText(n.p, n.have))}`}, need ${esc(qtyText(n.p, n.q))} for ${n.cards.length} patient${n.cards.length === 1 ? "" : "s"} (${n.cards.map(c => esc(c.name)).join(", ")}). Order at least <b>${esc(qtyText(n.p, n.short))}</b>.</span></button>`).join("")}</div></section>` : due.length ? `<div class="banner" style="background:var(--good-bg);color:var(--good)">Stock covers every patient due in the next ${ALERT_DAYS()} days.</div>` : ""}
  <section class="sec"><div class="sechead"><h2>Patient cards</h2><button type="button" class="primary" data-xchr="__new">+ Card</button></div>
    <input id="chrQ" type="search" placeholder="Patient name or phone" value="${esc(S.chrQ)}">
    <div class="list">${cards.length ? cards.map(({c, st}) => `<button type="button" class="row" data-xchr="${esc(c.id)}"><span class="main"><span class="t">${esc(c.name)}${c.active === false ? ` <span class="pill">Stopped</span>` : ""}</span><span class="s">Every month on day ${esc(c.day)} · ${(c.meds || []).length} medicines${c.phone ? " · " + esc(c.phone) : ""}</span></span><span class="end"><span class="num">${esc(st.d)}</span>${st.givenThis ? `<span class="pill good">Given this month</span>` : st.dl < 0 ? `<span class="pill bad">${-st.dl} days late</span>` : st.dl <= ALERT_DAYS() ? `<span class="pill warn">In ${st.dl} days</span>` : ""}${st.shortMeds.length && c.active !== false ? `<span class="pill bad">${st.shortMeds.length} short</span>` : ""}</span></button>`).join("") : `<div class="empty">No chronic cards yet. Add a patient with the medicines they take every month and the day they collect them.</div>`}</div></section>
  ${month.length ? `<section class="sec"><div class="sechead"><h2>One full month for all patients</h2></div><div class="tablewrap"><table><thead><tr><th>Medicine</th><th class="n">Patients</th><th class="n">Needed per month</th><th class="n">In stock</th><th class="n">To order</th></tr></thead><tbody>${month.map(n => `<tr><td>${esc(pname(n.p))}</td><td class="n num">${n.cards.length}</td><td class="n num">${esc(qtyText(n.p, n.q))}</td><td class="n num">${esc(qtyText(n.p, n.have))}</td><td class="n num">${n.short ? `<b style="color:var(--bad)">${esc(qtyText(n.p, n.short))}</b>` : "—"}</td></tr>`).join("")}</tbody></table></div></section>` : ""}`;
}
function chrSheet(id){
  const c = id === "__new" ? {id:"__new", name:"", phone:"", day:"", meds:[], active:true, notes:""} : E.chronic.find(x => x.id === id); if (!c) return;
  S.chrMeds = (c.meds || []).map(m => ({...m}));
  const st = id === "__new" ? null : chrStatus(c);
  openSheet(id === "__new" ? "New chronic card" : c.name, `
    ${st ? `<div class="sum"><div class="r big"><span>Next pickup</span><span class="num">${esc(st.d)}</span></div><div class="r"><span>This month</span><span>${st.givenThis ? "Given ✓" : "Not given yet"}</span></div>${st.shortMeds.length ? `<div class="r"><span>Short in stock</span><span class="err">${st.shortMeds.length} medicine${st.shortMeds.length === 1 ? "" : "s"}</span></div>` : ""}</div>
      <div class="actions">${st.givenThis ? "" : `<button type="button" class="primary" data-xgive="${esc(c.id)}">Give this month's medicines</button>`}${st.givenThis ? `<button type="button" data-xungive="${esc(c.id)}">Mark not given this month</button>` : `<button type="button" data-xgivenoff="${esc(c.id)}">Mark given (no sale)</button>`}</div>` : ""}
    <form id="chrForm" data-id="${esc(c.id)}" style="display:grid;gap:12px">
      <div class="grid2 stack"><label>Patient name<input id="cName" value="${esc(c.name)}" required></label><label>Phone<input id="cPhone" inputmode="tel" value="${esc(c.phone || "")}"></label></div>
      <div class="grid2"><label>Pickup day each month (1 to 31)<input id="cDay" class="num" inputmode="numeric" value="${esc(c.day)}" required></label><label class="check" style="align-self:end"><input type="checkbox" id="cActive" ${c.active !== false ? "checked" : ""}> Active</label></div>
      <div class="sec"><h2>Monthly medicines</h2><div id="chrMeds"></div>
        <input id="cAddQ" type="search" autocomplete="off" placeholder="Type to search your stock, then tap a medicine">
        <div id="chrPickBox" class="list" style="max-height:280px;overflow-y:auto;-webkit-overflow-scrolling:touch"></div></div>
      <label>Notes (doctor, diagnosis, allergies)<textarea id="chrNotes">${esc(c.notes || "")}</textarea></label>
      <p class="err" id="cErr"></p><button type="submit" class="primary">Save card</button>
      ${id === "__new" ? "" : `<button type="button" class="danger" data-xchrdel="${esc(c.id)}">Delete card</button>`}</form>`);
  drawChrMeds(); drawChrPick();
}
function drawChrPick(){
  const box = $("#chrPickBox"); if (!box) return; const q = ($("#cAddQ")?.value || "").trim().toLowerCase(), used = usedMap(), have = new Set(S.chrMeds.map(m => m.pid));
  const list = catalog().filter(p => !q || [p.name, p.strength, p.form, p.sci, p.desc, p.barcode].join(" ").toLowerCase().includes(q) || p.barcode === q);
  box.innerHTML = list.length ? list.map(p => { const s = stockOf(p, used); return `<button type="button" class="row" data-xcpick="${esc(p.id)}" ${have.has(p.id) ? "disabled" : ""}><span class="main"><span class="t">${esc(pname(p))}</span><span class="s">${esc(p.form || "")}${p.fridge ? " · براد" : ""}${have.has(p.id) ? " · already on this card" : ""}</span></span><span class="end"><span class="num">${esc(qtyText(p, s.good))}</span>${s.good <= 0 ? `<span class="pill bad">Out</span>` : ""}</span></button>`; }).join("") : `<div class="empty">No medicine in stock matches. Add new items under Stock first.</div>`;
}
function drawChrMeds(){
  const box = $("#chrMeds"); if (!box) return; const cat = catalog(), byId = Object.fromEntries(cat.map(p => [p.id, p])), used = usedMap();
  box.innerHTML = S.chrMeds.length ? `<div class="list">${S.chrMeds.map((m, i) => { const p = byId[m.pid]; const have = p ? stockOf(p, used).good : 0;
    return `<div class="lineedit" style="border:0;border-top:1px solid var(--line);border-radius:0"><div class="lh"><b style="color:var(--fg)">${esc(p ? pname(p) : "Item not found")}</b><button type="button" class="danger" data-xcrm="${i}" style="padding:4px 10px">Remove</button></div>
      <div class="lg"><label>Each month<input class="num" inputmode="decimal" data-xcq="${i}" value="${esc(m.qty)}"></label><label>Unit<select data-xcm="${i}">${p ? unitOpts(p, m.mode || "box") : `<option value="box">Box</option>`}</select></label><label>In stock<input value="${p ? esc(qtyText(p, have)) : "—"}" disabled></label></div>
      ${p && have < chrNeedQty(m, p) ? `<span class="err">${have <= 0 ? "Missing: none in stock." : "Not enough in stock for this month."}</span>` : ""}</div>`; }).join("")}</div>` : `<p class="note">No medicines yet.</p>`;
}
function customersView(){
  const rows = E.customers.filter(c => !c.deleted).map(c => ({c, b: custBalance(c.id)})).sort((a,b) => b.b.bal - a.b.bal);
  const tot = rows.reduce((a,r) => a + Math.max(0, r.b.bal), 0);
  return `${debtOn() || tot ? `<section class="kpis"><div class="kpi lead"><span class="l">Customers owe you (دين)</span><span class="v num">${iqd(tot)}</span></div></section>` : ""}
  <section class="sec"><div class="sechead"><h2>Customers</h2><button type="button" class="primary" data-xcust="__new">+ Customer</button></div>
    <div class="list">${rows.length ? rows.map(({c, b}) => `<button type="button" class="row" data-xcust="${esc(c.id)}"><span class="main"><span class="t">${esc(c.name)}</span><span class="s">${esc(c.phone || "")}${E.chronic.some(x => x.customerId === c.id || x.name === c.name) ? " · chronic card" : ""}</span></span><span class="end num" style="color:var(--${b.bal > 0 ? "bad" : "good"})">${iqd(b.bal)}</span></button>`).join("") : `<div class="empty">No customers yet. They are added when you sell on debt, or here.</div>`}</div></section>`;
}
function custSheet(id){
  const c = id === "__new" ? {id:"__new", name:"", phone:"", notes:""} : E.customers.find(x => x.id === id); if (!c) return;
  const b = id === "__new" ? null : custBalance(c.id);
  const ss = E.sales.filter(s => s.customerId === c.id && !s.voided).sort((a,b) => (b.at || "").localeCompare(a.at || ""));
  const ps = E.custpays.filter(x => x.customerId === c.id && !x.voided).sort((a,b) => (b.date || "").localeCompare(a.date || ""));
  openSheet(id === "__new" ? "Add customer" : c.name, `
    ${b && (debtOn() || b.debt || b.paid) ? `<div class="sum"><div class="r"><span>Bought on debt</span><span class="num">${iqd(b.debt)}</span></div><div class="r"><span>Paid</span><span class="num">−${iqd(b.paid)}</span></div><div class="r big"><span>Still owes</span><span class="num" style="color:var(--${b.bal > 0 ? "bad" : "good"})">${iqd(b.bal)}</span></div></div>
    <form id="cpForm" data-id="${esc(c.id)}" class="sum" style="gap:10px"><b>Customer paid</b><div class="grid2"><label>Amount (IQD)<input id="cpAmt" class="num" inputmode="numeric" value="${b.bal > 0 ? b.bal : ""}" required></label><label>Date<input id="cpDate" type="date" value="${today()}"></label></div><label>Note<input id="cpNote"></label><p class="err" id="cpErr"></p><button type="submit" class="primary">Save payment</button></form>` : ""}
    <form id="custForm" data-id="${esc(c.id)}" style="display:grid;gap:12px"><div class="grid2 stack"><label>Name<input id="kName" value="${esc(c.name)}" required></label><label>Phone<input id="kPhone" inputmode="tel" value="${esc(c.phone || "")}"></label></div><label>Notes<textarea id="kNotes">${esc(c.notes || "")}</textarea></label><button type="submit">Save customer</button></form>
    ${ss.length ? `<div class="sec"><h2>Purchases</h2><div class="list">${ss.map(saleRow).join("")}</div></div>` : ""}
    ${ps.length ? `<div class="sec"><h2>Payments</h2><div class="list">${ps.map(x => `<div class="row" style="cursor:default"><span class="main"><span class="t">${esc(x.date)}</span><span class="s">${esc(x.note || "")}</span></span><span class="end"><span class="num">${iqd(x.amount)}</span><button type="button" class="danger" data-xcpvoid="${esc(x.id)}" style="padding:4px 10px">Cancel</button></span></div>`).join("")}</div></div>` : ""}`);
}
function moneyView(){
  const d = today(), dc = dayCash(d), cl = E.closes.find(x => x.id === d), mm = monthMoney(S.moneyM);
  const exps = E.expenses.filter(x => !x.voided && ym(x.date) === S.moneyM).sort((a,b) => (b.date || "").localeCompare(a.date || ""));
  return `<section class="sec"><div class="sechead"><h2>Cash box today · ${esc(d)}</h2>${isOwner() ? `<button type="button" data-xmove="1">Move money</button>` : ""}</div>
    <div class="sum">${dc.carry ? `<div class="r"><span>In the box at the start of the day</span><span class="num">${iqd(dc.carry)}</span></div>` : ""}<div class="r"><span>Cash sales</span><span class="num">${iqd(dc.sales)}</span></div><div class="r"><span>Customers paid debt</span><span class="num">+${iqd(dc.cin)}</span></div><div class="r"><span>Paid to suppliers in cash</span><span class="num">−${iqd(dc.sup)}</span></div><div class="r"><span>Expenses from the box</span><span class="num">−${iqd(dc.exp)}</span></div>${dc.mv ? `<div class="r"><span>Money moved by hand (bank, owner)</span><span class="num">${dc.mv > 0 ? "+" : "−"}${iqd(Math.abs(dc.mv))}</span></div>` : ""}<div class="r big"><span>Cash that should be in the box</span><span class="num">${iqd(dc.expected)}</span></div><div class="r"><span>Sold on debt today (not in the box)</span><span class="num">${iqd(dc.debtSales)}</span></div>${Object.keys(VIA).filter(v => v === "card" || dc.via[v]).map(v => `<div class="r"><span>${({card:"Paid by card today (not in the box)", zain:"Paid by Zain Cash today (not in the box)", qi:"Paid by Qi card today (not in the box)"})[v]}</span><span class="num">${iqd(dc.via[v])}</span></div>`).join("")}
    ${dc.closed && dc.after ? `<div class="r"><span>Changes after closing (new sales, payments, cancels)</span><span class="num" style="color:var(--warn)">${dc.after > 0 ? "+" : "−"}${iqd(Math.abs(dc.after))}</span></div>` : ""}</div>
    <form id="closeForm" class="sum" style="gap:10px"><b>Close the day</b><label>Cash counted in the box (IQD)<input id="clAmt" class="num" inputmode="numeric" value="${cl ? esc(cl.counted) : ""}" required></label>${cl ? `<p class="note">Closed${cl.lastBy ? " by " + esc(whoName(cl.lastBy)) : ""}: difference <b class="num" style="color:var(--${Math.abs(cl.diff) <= TOL ? "good" : "bad"})">${iqd(cl.diff)}</b></p>` : ""}<div class="grid2"><label>Cash taken out after counting (IQD)<input id="clTake" class="num" inputmode="numeric" value="${cl && cl.takeOut ? esc(cl.takeOut) : ""}" placeholder="0"></label><label>Taken by<select id="clTo"><option value="owner" ${cl?.takeTo === "bank" ? "" : "selected"}>Owner</option><option value="bank" ${cl?.takeTo === "bank" ? "selected" : ""}>To the bank</option></select></label></div><p class="note">What you leave in the box is tomorrow's starting cash.</p><label>Note<input id="clNote" value="${esc(cl?.note || "")}"></label><p class="err" id="clErr"></p><button type="submit">${cl ? "Update day close" : "Save day close"}</button></form></section>
  <section class="sec"><div class="sechead"><h2>Profit by month</h2><input id="moneyM" type="month" value="${esc(S.moneyM)}" style="width:auto"></div>
    ${moneyCharts(S.moneyM)}
    <div class="sum"><div class="r"><span>Sales (${mm.count})</span><span class="num">${iqd(mm.sales)}</span></div><div class="r"><span>Cost of what was sold</span><span class="num">−${iqd(mm.cost)}</span></div><div class="r big"><span>Gross profit</span><span class="num">${iqd(mm.gross)}</span></div><div class="r"><span>Expenses</span><span class="num">−${iqd(mm.expenses)}</span></div><div class="r"><span>${mm.writeoff < 0 ? "Extra stock found at counts" : "Expired, damaged or lost stock (less any found)"}</span><span class="num">${mm.writeoff < 0 ? "+" : "−"}${iqd(Math.abs(mm.writeoff))}</span></div><div class="r big"><span>Net profit</span><span class="num" style="color:var(--${mm.net >= 0 ? "good" : "bad"})">${iqd(mm.net)}</span></div><div class="r"><span>Bought from suppliers this month</span><span class="num">${iqd(mm.purchases)}</span></div></div>
    ${mm.noCost ? `<p class="note">Some sales or stock changes have no cost because the item has no purchase invoice yet, so profit may be a little off.</p>` : ""}</section>
  <section class="sec"><div class="sechead"><h2>Expenses</h2><button type="button" class="primary" data-xexp="1">+ Expense</button></div>
    <div class="list">${exps.length ? exps.map(x => `<div class="row" style="cursor:default"><span class="main"><span class="t">${esc(x.category)}</span><span class="s">${esc(x.date)}${x.note ? " · " + esc(x.note) : ""}${x.fromCash === false ? " · not from cash box" : ""}</span></span><span class="end"><span class="num">${iqd(x.amount)}</span><button type="button" class="danger" data-xexpvoid="${esc(x.id)}" style="padding:4px 10px">Cancel</button></span></div>`).join("") : `<div class="empty">No expenses this month.</div>`}</div>
    ${Object.keys(mm.byCat).length ? `<div style="margin-top:10px">${expenseChart(mm.byCat)}</div>` : ""}</section>${movesSection(S.moneyM)}`;
}
function quickSettings(){
  const pins = catalog().filter(p => p.m?.quick).sort((a, b) => pname(a).localeCompare(pname(b)));
  return `<div class="sum" style="gap:10px"><b>Quick buttons on Sell</b>
    <div class="grid2"><label>How many buttons<select id="sQuickN">${[8, 12, 16].map(n => `<option value="${n}" ${QUICK_N() === n ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    <label>Change the best sellers<select id="sQuickEvery">${[["week", "Every week (Saturday)"], ["day", "Every day"], ["month", "Every month"], ["pinned", "Never: only my pinned items"]].map(([v, l]) => `<option value="${v}" ${QUICK_EVERY() === v ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
    <p class="note">Pinned items always come first and stay in the same place every day. To pin or unpin an item, open it under Stock and tick "Quick button on Sell". The other buttons go to the items on the most receipts, and stay put until the next change.</p>
    <label>Search results on Sell<select id="sSearchSort"><option value="az" ${SEARCH_SORT() === "az" ? "selected" : ""}>A to Z</option><option value="fast" ${SEARCH_SORT() === "fast" ? "selected" : ""}>Fastest selling first (last 30 days)</option></select></label>
    ${pins.length ? `<p class="note"><span>Pinned now:</span> <span data-keep>${pins.map(p => esc(pname(p))).join(" · ")}</span></p>` : `<p class="note">No pinned items yet.</p>`}</div>`;
}
function settingsView(){
  const sy = window.ERP_SYNC, c = sy?.cfg();
  return `<section class="sec"><h2>Settings</h2>
    <form id="cfgForm" class="sum" style="gap:10px"><div class="grid2 stack"><label>Pharmacy name on receipts<input id="cfgName" value="${esc(E.cfg.name || "صيدلية ريحانة · Raihana Pharmacy")}"></label><label>Phone on receipts<input id="cfgPhone" value="${esc(E.cfg.phone || "")}"></label></div>
      <label>Receipt printer paper<select id="sPaper"><option value="80" ${PAPER() === "80" ? "selected" : ""}>80 mm (wide)</option><option value="58" ${PAPER() === "58" ? "selected" : ""}>58 mm (small)</option></select></label>
      <label>Warn about chronic pickups this many days ahead<input id="sDays" class="num" inputmode="numeric" value="${ALERT_DAYS()}"></label>
      <label class="check"><input type="checkbox" id="sDebt" ${debtOn() ? "checked" : ""}> Allow selling on debt (دين)</label>
      <label class="check"><input type="checkbox" id="sPinOn" ${pinOn() ? "checked" : ""}> Ask for a PIN to sign in and for owner approvals</label>
      <p class="note">When this is off, tapping a name signs that person in with no PIN, and staff actions that need the owner go through without a PIN. Each person can change their own PIN with Change PIN at the top.</p>
      <fieldset style="border:0;padding:0;margin:0;display:grid;gap:6px"><b style="font-size:14px">Safe stock and shortage list</b><div class="grid2 stack">
        <label>Days the supplier takes to deliver<input id="sLead" class="num" inputmode="numeric" value="${fcCfg("fcLead")}"></label><label>Extra safety days<input id="sSafety" class="num" inputmode="numeric" value="${fcCfg("fcSafety")}"></label>
        <label>Order enough for this many days<input id="sOrder" class="num" inputmode="numeric" value="${fcCfg("fcOrder")}"></label><label>Stagnant after this many days without a sale<input id="sSlow" class="num" inputmode="numeric" value="${fcCfg("fcSlow")}"></label></div>
        <p class="note">Each item's safe level = what it sells per day (average of the last 90 days) × (delivery days + safety days). Below that it goes on the shortage list, and it leaves the list once enough stock comes in.</p></fieldset>
      <label>Discount staff may give without your PIN (% of the receipt)<input id="sDisc" class="num" inputmode="decimal" value="${esc(n0(E.cfg.staffDiscPct))}"></label>
      <p class="note">Staff also need your PIN to sell below the set price, cancel a sale or payment or expense, write off or add stock, and save a stocktake. Nobody can sell more than the stock shows; only the owner can, with the owner PIN.</p>${alertSettings()}${quickSettings()}${botSettings()}<button type="submit">Save settings</button></form></section>
  <section class="sec"><h2>Where your data is</h2><div class="sum">
    ${window.ERP_MODE === "claude" ? `<p>You are using the claude.ai version. Data is saved online in your Claude account and shared on every device where you open this link. It needs internet. Photo scan works here.</p>` :
    `<p>Installed app. Data is saved on this device first, so it works with no internet.</p>
     <div class="r"><span>Cloud sync</span><span>${!c ? "Not connected" : sy.status.state === "ok" ? "✓ Up to date" : sy.status.state === "offline" ? "Offline, will sync later" : sy.signedOut?.() ? "Signed out: type the password again below" : sy.status.state === "error" ? esc(sy.status.msg || "Error") : "Connecting…"}</span></div>
     ${c && sy.lastOk?.() ? `<div class="r"><span>Last good sync</span><span class="num">${esc(localDT(sy.lastOk()).replace("T", " "))}</span></div>` : ""}
     <div class="r"><span>Changes waiting to upload</span><span class="num">${sy.pending()}</span></div>
     ${(st => st ? `<div class="r"><span>Space used on this device</span><span class="num ${st.pct >= 0.8 ? "err" : ""}">${mbText(st.usage)} / ${mbText(st.quota)} (${Math.round(st.pct * 100)}%)</span></div>${st.persisted === false ? `<p class="note">The phone may clear this app's data if it runs out of space. Keep cloud sync on and download a backup now and then.</p>` : ""}` : "")(window.ERP_STORE?.info)}
     ${c && sy.status.conflicts ? `<p class="err">${sy.status.conflicts} change(s) were not applied because another device saved the same record first. This device now shows the other version; yours is kept in the cloud (table erp_conflicts). <button type="button" data-xclearconf="1">OK, I saw it</button></p>` : ""}
     ${c && sy.signedOut?.() ? `<form id="reloginForm" style="display:grid;gap:10px"><p class="note" style="color:var(--bad)">The cloud signed this device out, usually because the sync password was changed. Nothing is lost: the ${sy.pending()} change(s) above stay on this device and upload as soon as you sign in again.</p><p class="note">Email: <b>${esc(c.email)}</b></p><label>Password<input id="zPass" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off"></label><label class="check"><input type="checkbox" id="zShow"> Show the password</label><p class="err" id="zErr"></p><button type="submit" class="primary">Sign in again</button></form>` : ""}
     ${c ? `<p class="note">${sy.signedOut?.() ? "Cloud account" : "Signed in as"} ${esc(c.email)}.</p><div class="actions"><button type="button" data-xsync="1">Sync now</button><button type="button" class="danger" data-xlogout="1">Sign out of sync</button></div>` :
     `<form id="syncForm" style="display:grid;gap:10px"><p class="note">Connect your pharmacy's cloud so every device shows the same data. You need the four things from Supabase. Type the password yourself; it is never saved in a file.</p><label>Project URL<input id="yUrl" placeholder="https://xxxx.supabase.co" autocapitalize="none" autocorrect="off" spellcheck="false"></label><label>Public key (Publishable key)<input id="yKey" autocapitalize="none" autocorrect="off" spellcheck="false"></label><div class="grid2 stack"><label>Email<input id="yEmail" type="email" autocapitalize="none" autocorrect="off"></label><label>Password<input id="yPass" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off"></label></div><label class="check"><input type="checkbox" id="yShow"> Show the password</label><p class="err" id="yErr"></p><button type="submit" class="primary">Connect</button></form>`}`}
  </div></section>
  ${pushSettings()}
  <section class="sec"><h2>Help</h2><div class="sum"><button type="button" data-xguide="1">Show the tour and tips again</button></div></section>
  <section class="sec"><h2>Backup</h2><div class="sum"><p>Full backup of everything (invoices, payments, stock changes, sales, customers, chronic cards, expenses) as one file. Keep it on another device or in Google Drive.</p>
    <div class="actions"><button type="button" class="primary" data-xbackup="1" ${S.dl ? "" : "disabled"}>Download full backup</button><button type="button" data-act="export" ${S.dl ? "" : "disabled"}>Download Excel</button></div>
    ${S.readOnly ? "" : `<label>Restore from a backup file<input type="file" id="restoreIn" accept="application/json,.json"></label><p class="note">You see what will change before anything is saved. Nothing is deleted, and nothing you changed or cancelled after the backup is undone.</p>`}</div></section>
  <section class="sec"><h2>Install on phone or computer</h2><div class="sum"><p><b>iPhone:</b> open the app link in Safari, tap Share, then Add to Home Screen.</p><p><b>Android:</b> open the link in Chrome, tap the menu, then Install app.</p><p><b>Computer:</b> open the link in Chrome or Edge and click the install icon in the address bar.</p></div></section>`;
}

/* ---- stocktaking: count the shelves, the app shows the difference and fixes stock in one step ---- */
S.count = lsGet("erp.count", null);
function countSheet(){
  if (!S.count) S.count = {started:nowIso(), counts:{}, q:""};
  const cat = catalog(), used = usedMap(), q = (S.count.q || "").trim().toLowerCase();
  const list = cat.filter(p => !q || [p.name, p.strength, p.form, p.barcode, p.shelf].join(" ").toLowerCase().includes(q) || p.barcode === q);
  const done = Object.keys(S.count.counts).length;
  openSheet("Stocktaking", `<p class="note">Count what is on the shelf and in the fridge, not expired stock. Type boxes and loose small units. You can stop and come back; the count is kept on this device until you save it.</p>
    <div class="actions"><button type="button" data-xctfile="1">Fill from Excel or CSV</button></div>
    <input id="ctQ" type="search" placeholder="Scan barcode or type a name" value="${esc(S.count.q || "")}">
    <div class="list" id="ctList">${list.map(p => { const sys = stockOf(p, used).good, c = S.count.counts[p.id], b = c !== undefined ? Math.floor(c / p.sub) : "", r = c !== undefined && p.sub > 1 ? c - Math.floor(c / p.sub) * p.sub : "";
      const mm = c !== undefined && p.midName ? Math.floor((c - Math.floor(c / p.sub) * p.sub) / p.midN) : "", rr = c !== undefined && p.sub > 1 ? c - Math.floor(c / p.sub) * p.sub - (p.midName ? n0(mm) * p.midN : 0) : "";
      return `<div class="lineedit" data-ct="${esc(p.id)}" style="border:0;border-top:1px solid var(--line);border-radius:0"><div class="lh"><b style="color:var(--fg)">${esc(pname(p))}</b><span>System: <span class="num">${esc(qtyText(p, sys))}</span></span></div>
        <div class="lg"><label>Boxes counted<input class="num" inputmode="numeric" data-ctb="${esc(p.id)}" value="${b}"></label>${p.midName ? `<label>Loose ${esc(p.midName)}s<input class="num" inputmode="numeric" data-ctm="${esc(p.id)}" value="${mm}"></label>` : ""}${p.sub > 1 ? `<label>Loose ${esc(p.subName)}s<input class="num" inputmode="numeric" data-cts="${esc(p.id)}" value="${rr}"></label>` : ""}<label>Difference<input data-ctd="${esc(p.id)}" value="${c === undefined ? "" : esc(c === sys ? "Matches ✓" : (c > sys ? "+" : "−") + qtyText(p, Math.abs(c - sys)))}" disabled></label></div></div>`; }).join("") || `<div class="empty">No item matches.</div>`}</div>
    <div class="sum"><div class="r"><span>Items counted</span><span class="num" id="ctDone">${done}</span></div><p class="err" id="ctErr"></p>
    <div class="actions"><button type="button" class="primary" data-xctsave="1">Save count and fix stock</button><button type="button" class="danger" data-xctdrop="1">Throw away this count</button></div></div>
    ${E.counts.length ? `<div class="sec"><h2>Past stocktakes</h2><div class="list">${[...E.counts].sort((a,b) => (b.at || "").localeCompare(a.at || "")).slice(0,10).map(x => `<div class="row" style="cursor:default"><span class="main"><span class="t">${esc(x.date)}</span><span class="s">${(x.lines || []).length} items counted · ${(x.lines || []).filter(l => l.diff).length} differences${x.lastBy ? " · " + esc(whoName(x.lastBy)) : ""}</span></span><span class="end num">${iqd(x.valueDiff)}</span></div>`).join("")}</div></div>` : ""}`);
}
function ctRead(pid){
  const p = catalog().find(x => x.id === pid); if (!p) return;
  const v = a => parseNum(document.querySelector(`[data-${a}="${pid}"]`)?.value), b = v("ctb"), mm = v("ctm"), r = v("cts");
  if (!isNum(b) && !isNum(r) && !isNum(mm)) delete S.count.counts[pid]; else S.count.counts[pid] = n0(b) * p.sub + n0(mm) * n0(p.midN) + n0(r);
  lsSet("erp.count", S.count);
  const sys = stockOf(p, usedMap()).good, c = S.count.counts[pid], d = document.querySelector(`[data-ctd="${pid}"]`);
  if (d) d.value = c === undefined ? "" : c === sys ? "Matches ✓" : (c > sys ? "+" : "−") + qtyText(p, Math.abs(c - sys));
  const dn = $("#ctDone"); if (dn) dn.textContent = Object.keys(S.count.counts).length;
}
async function ctSave(btn){
  const entries = Object.entries(S.count?.counts || {}); if (!entries.length){ $("#ctErr").textContent = "Count at least one item."; return; }
  btn.disabled = true;
  try {
    const by = await ownerOK([`Save stocktaking and correct stock (${entries.length} items counted)`]); if (!by){ $("#ctErr").textContent = NEED_OWNER; return; }
    const cat = catalog(), used = usedMap(true), lines = [], ops = []; let valueDiff = 0;
    const mv = m => { const mid = newId("MV") + ops.length; ops.push({path:"moves/" + mid, data:{id:mid, ...m, note:"Stocktaking", date:today(), at:nowIso()}}); };
    for (const [pid, counted] of entries){ const p = cat.find(x => x.id === pid); if (!p) continue;
      const st = stockOf(p, used), sys = st.good, diff = counted - sys; lines.push({pid, name:pname(p), system:sys, counted, diff});
      if (!diff) continue;
      if (diff < 0){ let need = -diff; // less found: take it from the nearest-expiry batches first
        for (const b of st.bs){ if (need <= 0) break; if (b.expired || b.left <= 0) continue; const q = r6(Math.min(b.left, need));
          mv({pid, key:b.key, q, per:p.sub, reason:"Count correction (less found)", cost: isNum(b.cost) ? b.cost : null}); valueDiff -= q * n0(b.cost); need -= q; }
        if (need > 0){ const c0 = subCostNow(p); mv({pid, key:"adj:" + pid, q:need, per:p.sub, reason:"Count correction (less found)", cost:c0}); valueDiff -= need * n0(c0); }
      } else { const cost = st.next?.cost ?? st.bs[st.bs.length - 1]?.cost ?? null;
        mv({pid, key:"adj:" + pid, q:-diff, per:p.sub, reason:"Count correction (more found)", cost: isNum(cost) ? cost : null}); valueDiff += diff * n0(cost); }
    }
    // every correction and the stocktake record are saved together: a failed save corrects nothing, so trying again never corrects twice
    const cid = newId("ST"); ops.push({path:"counts/" + cid, data:{id:cid, date:today(), at:nowIso(), started:S.count.started, lines, valueDiff:Math.round(valueDiff), approvedBy:by}});
    await writeMany(ops);
    S.count = null; lsSet("erp.count", null); closeSheet(); toast(`Stocktaking saved. ${lines.filter(l => l.diff).length} items corrected.`);
  } catch(x){ $("#ctErr").textContent = x.message; } finally { btn.disabled = false; }
}
document.addEventListener("input", ev => { const t = ev.target;
  if (t.id === "ccAmt"){ const v = Math.round(Number(t.value.replace(/[,\s]/g, ""))), e = S.countExp; if (t.value.trim() && isFinite(v) && isNum(e)){ const el = $("#ccDiff"); el.textContent = diffTxt(v - e); el.className = v === e ? "note" : "err"; if (S.lang === "ar") translate(el); } return; }
  if (t.dataset.ctb || t.dataset.cts || t.dataset.ctm) ctRead(t.dataset.ctb || t.dataset.cts || t.dataset.ctm);
  if (t.id === "ctQ"){ S.count.q = t.value; lsSet("erp.count", S.count); countSheet(); const q = $("#ctQ"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
});
document.addEventListener("click", ev => { const t = ev.target.closest("button"); if (!t) return;
  if (t.dataset.xcount){ countSheet(); }
  if (t.dataset.xctsave){ ctSave(t); }
  if (t.dataset.xctdrop){ if (t.dataset.sure !== "1"){ t.dataset.sure = "1"; t.textContent = "Tap again to throw it away"; return; } S.count = null; lsSet("erp.count", null); closeSheet(); toast("Count thrown away."); }
});

/* ---- pricing: one by one, many at once with a % on cost, or import a price file from the old system ---- */
S.pr = {mode:"markup", ...(lsGet("erp.prDraft", null) || {edits:{}, sel:[], f:"all", q:"", pct:"", round:250})};
const prSave = () => lsSet("erp.prDraft", S.pr);
function lastCostBox(p){ // newest invoice line's cost per box, after every discount and the bonus
  const l = [...p.lines].sort((a,b) => (b.inv.date || "").localeCompare(a.inv.date || ""))[0]; if (!l) return null;
  const c = subCost(l.inv, l.k, p); return isNum(c) ? c * p.sub : null;
}
const roundTo = PRICING.round;
function prVal(p, k){ const e = S.pr.edits[p.id]; return e && k in e ? e[k] : (k === "box" ? p.m?.sellBox ?? null : k === "mid" ? p.m?.sellMid ?? null : p.m?.sellSub ?? null); }
/* markup is profit as a % of cost; profit margin is profit as a % of the sell price. 20% markup = 16.7% margin */
const prProfit = r => S.pr.mode === "margin" ? PRICING.marginPct(r.box, r.cost) : PRICING.markupPct(r.box, r.cost);
function marginTxt(price, cost){ const mu = PRICING.markupPct(price, cost), mg = PRICING.marginPct(price, cost); if (mu === null) return "";
  return `<b class="num">${f0(price - cost)}</b><div class="note"><span ${S.pr.mode === "markup" ? 'style="font-weight:700;color:var(--fg)"' : ""}>Markup ${PRICING.pctTxt(mu)}</span> · <span ${S.pr.mode === "margin" ? 'style="font-weight:700;color:var(--fg)"' : ""}>Margin ${PRICING.pctTxt(mg)}</span></div>`; }
function pricingView(){
  const cat = catalog(), q = S.pr.q.trim().toLowerCase(), f = S.pr.f, sel = new Set(S.pr.sel);
  const rows = cat.map(p => ({p, cost:lastCostBox(p), box:prVal(p, "box")}));
  const passF = (k, r) => k === "noprice" ? !isNum(r.box) : k === "below" ? isNum(r.box) && isNum(r.cost) && r.box < r.cost : k === "low" ? isNum(r.box) && isNum(r.cost) && r.box >= r.cost && prProfit(r) < 10 : k === "changed" ? !!S.pr.edits[r.p.id] : true;
  const list = rows.filter(r => passF(f, r)).filter(({p}) => !q || [p.name, p.strength, p.form, p.barcode, p.sci].join(" ").toLowerCase().includes(q));
  const nChanged = Object.keys(S.pr.edits).length, priced = rows.filter(r => isNum(r.p.m?.sellBox)).length;
  return `<section class="kpis"><div class="kpi lead"><span class="l">Items with a sell price</span><span class="v num">${priced} / ${cat.length}</span></div>
    <button type="button" class="kpi tap" data-xprf="noprice"><span class="l">No sell price</span><span class="v num" style="color:var(--warn)">${rows.filter(r => !isNum(r.p.m?.sellBox)).length}</span><span class="l">tap to see</span></button>
    <button type="button" class="kpi tap" data-xprf="below"><span class="l">Selling below cost</span><span class="v num" style="color:var(--bad)">${rows.filter(r => passF("below", r)).length}</span><span class="l">tap to see</span></button></section>
  <section class="sec"><div class="sechead"><h2>Pricing</h2><div class="actions"><button type="button" data-ximp="1">Import price file</button></div></div>
    <input id="prQ" type="search" placeholder="Name, dose, barcode" value="${esc(S.pr.q)}">
    <div class="chips">${[["all","All"],["noprice","No price"],["below","Below cost"],["low",`${S.pr.mode === "margin" ? "Margin" : "Markup"} under 10%`],["changed","Changed, not saved"]].map(([k,l]) => `<button type="button" data-xprf="${k}" aria-pressed="${f === k}">${l} · ${rows.filter(r => passF(k, r)).length}</button>`).join("")}</div>
    <div class="sum" style="gap:10px"><b>Change many at once</b>
      <div class="chips" role="group" aria-label="Work out price by">${[["markup","Markup on cost"],["margin","Profit margin on sell price"]].map(([k,l]) => `<button type="button" data-xprmode="${k}" aria-pressed="${S.pr.mode === k}">${l}</button>`).join("")}</div>
      <div class="note formula">${S.pr.mode === "margin" ? `<div>Margin % = (Selling price − Cost) ÷ Selling price × 100</div><div>Selling price = Cost ÷ (1 − Margin)</div><div>Example: cost 10,000 and margin 20% (0.20): 10,000 ÷ 0.80 = 12,500</div>` : `<div>Markup % = (Selling price − Cost) ÷ Cost × 100</div><div>Selling price = Cost × (1 + Markup)</div><div>Example: cost 10,000 and markup 20% (0.20): 10,000 × 1.20 = 12,000</div>`}</div>
      <div class="grid2"><label>${S.pr.mode === "margin" ? "Profit margin (%)" : "Markup (%)"}<input id="prPct" class="num" inputmode="decimal" value="${esc(S.pr.pct)}" placeholder="e.g. 20"></label>
      <label>Round to<select id="prRound">${[[250,"250 IQD"],[500,"500 IQD"],[1000,"1,000 IQD"],[1,"No rounding"]].map(([v,l]) => `<option value="${v}" ${+S.pr.round === v ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
      <div class="actions"><button type="button" data-xprapply="sel">Apply to ticked (${sel.size})</button><button type="button" data-xprapply="all">Apply to all shown (${list.length})</button><button type="button" data-xprsel="all">Tick all shown</button>${sel.size ? `<button type="button" data-xprsel="none">Untick all</button>` : ""}</div>
      <p class="note">This only fills in the prices below so you can check them. Nothing is saved until you tap Save. Cost is the newest invoice's cost per box after every discount and the bonus.</p></div>
    <div class="tablewrap"><table class="prt"><thead><tr><th></th><th>Item</th><th class="n">Cost per box</th><th class="n">Sell per box</th><th class="n">Profit per box</th><th class="n">Sell per middle unit</th><th class="n">Sell per smallest unit</th></tr></thead><tbody>
    ${list.map(({p, cost, box}) => { const sub = prVal(p, "sub"), ch = !!S.pr.edits[p.id];
      return `<tr ${ch ? 'class="chg"' : ""}><td class="ck"><input type="checkbox" data-xprck="${esc(p.id)}" ${sel.has(p.id) ? "checked" : ""} aria-label="Tick ${esc(p.name)}"></td><td class="nm"><b>${esc(p.name)}</b><div class="note">${esc(p.strength || p.form || "")}${p.barcode ? " · " + esc(p.barcode) : ""}</div><div class="note">${esc(levelText(p))}</div></td>
        <td class="n num" data-l="Cost per box">${isNum(cost) ? f0(cost) : "—"}</td><td class="n" data-l="Sell per box"><input class="num" inputmode="numeric" data-xprb="${esc(p.id)}" value="${isNum(box) ? box : ""}" style="width:110px;text-align:end"></td>
        <td class="n" data-l="Profit per box" data-xprm="${esc(p.id)}" style="color:var(--${isNum(box) && isNum(cost) && box < cost ? "bad" : "good"})">${marginTxt(box, cost)}</td>
        <td class="n" data-l="Sell per middle unit">${p.midName ? (() => { const mv = prVal(p, "mid"); return `<input class="num" inputmode="numeric" data-xprmid="${esc(p.id)}" value="${isNum(mv) ? mv : ""}" placeholder="${p.sellMid && !isNum(mv) ? "auto " + f0(p.sellMid) : esc(p.midName)}" style="width:100px;text-align:end">`; })() : `<span class="note">—</span>`}</td>
        <td class="n" data-l="Sell per smallest unit">${p.sub > 1 ? `<input class="num" inputmode="numeric" data-xprs="${esc(p.id)}" value="${isNum(sub) ? sub : ""}" placeholder="${p.sellSub && !isNum(sub) ? "auto " + f0(p.sellSub) : esc(p.subName)}" style="width:100px;text-align:end">` : `<span class="note">box only</span>`}</td></tr>`; }).join("") || `<tr><td colspan="7" class="note">No items here.</td></tr>`}</tbody></table></div>
    <div class="sticky-save" ${nChanged ? "" : "hidden"}><span><b class="num">${nChanged}</b> prices changed</span><div class="actions"><button type="button" data-xprdrop="1">Undo changes</button><button type="button" class="primary" data-xprsave="1">Save ${nChanged} prices</button></div></div>
  </section>`;
}
function prSet(pid, k, v){
  const p = catalog().find(x => x.id === pid); if (!p) return;
  const e = S.pr.edits[pid] || {}; e[k] = v;
  const same = (e.box === undefined || e.box === (p.m?.sellBox ?? null)) && (e.sub === undefined || e.sub === (p.m?.sellSub ?? null)) && (e.mid === undefined || e.mid === (p.m?.sellMid ?? null));
  if (same) delete S.pr.edits[pid]; else S.pr.edits[pid] = e; prSave();
}
async function prSaveAll(btn, edits, source){
  if (!canUse("pricing")) throw new Error("The owner has not given you this screen.");
  const cat = catalog(), ids = Object.keys(edits); if (!ids.length) return 0; btn && (btn.disabled = true);
  const ops = [];
  try {
    for (const pid of ids){ const p = cat.find(x => x.id === pid); if (!p) continue; const e = edits[pid], m = p.m || {};
      const box = "box" in e ? e.box : m.sellBox ?? null, sub = "sub" in e ? e.sub : m.sellSub ?? null, mid = "mid" in e ? e.mid : m.sellMid ?? null;
      const cost = lastCostBox(p), hist = [...(m.priceHistory || []), {at:nowIso(), by:S.meId, box, mid, sub, oldBox:m.sellBox ?? null, oldMid:m.sellMid ?? null, oldSub:m.sellSub ?? null, cost, markupPct:PRICING.markupPct(box, cost), marginPct:PRICING.marginPct(box, cost), mode:S.pr.mode, source}].slice(-30);
      ops.push({path:"products/" + pid, data:{...m, id:pid, sellBox:box, sellMid:mid, sellSub:sub, priceHistory:hist, ...(e.barcode && !m.barcode ? {barcode:e.barcode} : {})}}); }
    await writeMany(ops); // all the new prices, or none: an import that fails half-way leaves the old prices as they were
  } finally { btn && (btn.disabled = false); }
  return ops.length;
}
/* reading Excel or CSV files: shared by the price import, the invoice upload and the stocktaking upload */
const normName = v => String(v ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
function guessCol(headers, words, taken = []){ return headers.findIndex((h, i) => !taken.includes(i) && words.some(w => normName(h).includes(normName(w)))); }
// guess each column in turn, so one column is never picked twice
function guessCols(headers, spec){ const map = {}, taken = []; for (const [k, words] of spec){ map[k] = guessCol(headers, words, taken); if (map[k] >= 0) taken.push(map[k]); } return map; }
const cellNum = v => { const x = typeof v === "number" ? v : parseNum(v); return isNum(x) ? x : null; };
const numColOf = (rows, i) => rows.slice(0, 20).filter(r => isNum(cellNum(r[i]))).length >= Math.min(3, rows.length);
const pickSheet = fn => { const inp = document.createElement("input"); inp.type = "file"; inp.accept = ".xlsx,.xls,.csv,text/csv"; inp.onchange = () => inp.files[0] && fn(inp.files[0]); inp.click(); };
async function readSheetFile(file){
  if (!window.XLSX){ toast("The Excel reader didn't load. Check the internet connection and try again."); return null; }
  try {
    const wb = /\.(csv|txt)$/i.test(file.name) ? XLSX.read((await file.text()).replace(/^\uFEFF/, ""), {type:"string"}) : XLSX.read(await file.arrayBuffer(), {type:"array"}), ws = wb.Sheets[wb.SheetNames[0]];
    const grid = XLSX.utils.sheet_to_json(ws, {header:1, defval:"", raw:true}).filter(r => r.some(c => String(c).trim() !== ""));
    if (grid.length < 2){ toast("That file has no rows."); return null; }
    let hi = grid.slice(0, 10).findIndex(r => r.filter(c => typeof c === "string" && c.trim()).length >= 2); if (hi < 0) hi = 0;
    return {file:file.name, headers:grid[hi].map((h, i) => String(h).trim() || `Column ${i + 1}`), rows:grid.slice(hi + 1)};
  } catch(e){ toast("That file couldn't be read. Use .xlsx, .xls or .csv."); return null; }
}
// find a stock item for a row of a file: barcode first, then exact name, then a close name that the user must check
// "20 mg" and "20mg" are the same dose when matching names
const matchKey = v => normName(v).replace(/(\d)\s+(?=\p{L})/gu, "$1");
function itemMatcher(){
  const cat = catalog(), by = {}; cat.forEach(p => { by[matchKey(pname(p))] = p; by[matchKey(p.name)] = by[matchKey(p.name)] || p; });
  return (name, bc) => {
    let p = bc && cat.find(x => x.barcode && x.barcode === bc), how = p ? "barcode" : "";
    if (!p && name){ p = by[matchKey(name)]; if (p) how = "name"; }
    if (!p && name){ const t = new Set(matchKey(name).split(" ").filter(w => w.length > 1)); let best = null, sc = 0;
      for (const x of cat){ const u = matchKey(pname(x)).split(" ").filter(w => w.length > 1); if (!u.length || !t.size) continue; const hit = u.filter(w => t.has(w)).length; const s2 = hit / Math.max(t.size, Math.min(u.length, 4)); if (s2 > sc){ sc = s2; best = x; } }
      if (best && sc >= 0.5){ p = best; how = "check"; } }
    return {pid: p ? p.id : "", how};
  };
}
const NAME_WORDS = ["name","item","product","drug","description","اسم","المادة","الصنف","المنتج","البيان"], BARCODE_WORDS = ["barcode","bar code","code","ean","باركود","الباركود"];

/* import a price list: Excel or CSV from MyPharma or any old system */
async function readPriceFile(file){
  const F = await readSheetFile(file); if (!F) return;
  const {headers, rows} = F;
  const map = {name: guessCol(headers, NAME_WORDS), barcode: guessCol(headers, BARCODE_WORDS),
    price: guessCol(headers, ["sell","retail","price","بيع","سعر"]), mid: guessCol(headers, ["strip","blister","شريط"]), sub: guessCol(headers, ["piece","tablet","unit price","حبة","مفرد"])};
  if (map.sub === map.price) map.sub = -1; if (map.mid === map.price) map.mid = -1; if (map.mid === map.sub) map.sub = -1;
  if (map.name < 0) map.name = headers.findIndex((h, i) => !numColOf(rows, i));
  if (map.price < 0){ for (let i = headers.length - 1; i >= 0; i--) if (i !== map.barcode && numColOf(rows, i)){ map.price = i; break; } }
  S.imp = {...F, map}; impMatch(); impSheet();
}
function impMatch(){
  const I = S.imp, match = itemMatcher(), cell = (r, k) => I.map[k] >= 0 ? r[I.map[k]] : "";
  const num = v => { const x = cellNum(v); return x > 0 ? x : null; };
  I.out = I.rows.map((r, i) => {
    const name = String(cell(r, "name") ?? "").trim(), bc = String(cell(r, "barcode") ?? "").trim(), price = num(cell(r, "price")), sub = num(cell(r, "sub")), mid = num(cell(r, "mid"));
    const {pid, how} = match(name, bc);
    return {i, name, bc, price, sub, mid, pid, how, use: !!pid && how !== "check" && !!price};
  });
}
function impSheet(){
  const I = S.imp, cat = catalog(), ok = I.out.filter(o => o.use).length, opts = h => `<option value="-1">Not in file</option>` + I.headers.map((x, i) => `<option value="${i}" ${h === i ? "selected" : ""}>${esc(x)}</option>`).join("");
  const sorted = [...I.out].sort((a,b) => ({check:0, "":1, name:2, barcode:3}[a.how] - ({check:0, "":1, name:2, barcode:3}[b.how])));
  openSheet("Import prices", `<p class="note">${esc(I.file)} · ${I.rows.length} rows. Check which column is which, then check the matches. Only ticked rows are saved.</p>
    <div class="grid2"><label>Item name column<select data-ximap="name">${opts(I.map.name)}</select></label><label>Barcode column<select data-ximap="barcode">${opts(I.map.barcode)}</select></label>
    <label>Sell price per box column<select data-ximap="price">${opts(I.map.price)}</select></label><label>Middle unit (strip) price column<select data-ximap="mid">${opts(I.map.mid ?? -1)}</select></label><label>Smallest unit price column<select data-ximap="sub">${opts(I.map.sub)}</select></label></div>
    <div class="sum"><div class="r"><span>Matched by barcode</span><span class="num">${I.out.filter(o => o.how === "barcode").length}</span></div><div class="r"><span>Matched by name</span><span class="num">${I.out.filter(o => o.how === "name").length}</span></div><div class="r"><span>Close match, please check</span><span class="num">${I.out.filter(o => o.how === "check").length}</span></div><div class="r"><span>Not in your stock</span><span class="num">${I.out.filter(o => !o.pid).length}</span></div></div>
    <div class="tablewrap"><table><thead><tr><th>Save</th><th>In the file</th><th>Your item</th><th class="n">Now</th><th class="n">From file</th></tr></thead><tbody>
    ${sorted.slice(0, 400).map(o => { const p = cat.find(x => x.id === o.pid); return `<tr><td><input type="checkbox" data-ximuse="${o.i}" ${o.use ? "checked" : ""} ${!o.pid || !o.price ? "disabled" : ""} aria-label="Save this row"></td><td>${esc(o.name || "—")}${o.bc ? `<div class="note num">${esc(o.bc)}</div>` : ""}</td>
      <td><select data-ximpid="${o.i}" style="min-width:180px"><option value="">Not in stock · skip</option>${cat.map(x => `<option value="${esc(x.id)}" ${x.id === o.pid ? "selected" : ""}>${esc(pname(x))}</option>`).join("")}</select>${o.how === "check" ? `<span class="pill warn">Check</span>` : o.how ? `<span class="pill good">${o.how === "barcode" ? "Barcode" : "Name"}</span>` : ""}</td>
      <td class="n num">${p && isNum(p.m?.sellBox) ? f0(p.m.sellBox) : "—"}</td><td class="n num"><b>${o.price ? f0(o.price) : "—"}</b>${o.mid ? `<div class="note">${f0(o.mid)} middle</div>` : ""}${o.sub ? `<div class="note">${f0(o.sub)} smallest</div>` : ""}</td></tr>`; }).join("")}</tbody></table></div>
    ${I.rows.length > 400 ? `<p class="note">Showing the first 400 rows. All matched rows are still saved.</p>` : ""}
    <label class="check"><input type="checkbox" id="imBar" checked> Also save the barcode from the file when the item has none</label>
    <p class="err" id="imErr"></p><button type="button" class="primary" data-ximsave="1">Save ${ok} prices from the file</button>`);
}

// a pop-up that changes to a different page starts at its top, so the "check these" note is the first thing seen
const sheetTop = () => document.querySelectorAll("#sheet, #sheet *").forEach(el => { if (el.scrollTop) el.scrollTop = 0; });
/* ---- fill a new purchase invoice from an Excel or CSV file. Only what is in the file is filled in:
   a blank price, batch or expiry stays blank, and nothing is saved until the invoice form's Save ---- */
const INV_COLS = [["bonus","Bonus qty",["bonus","free","بونص","مجاني","هدية"]],["discPct","Discount %",["discount %","disc %","نسبة الخصم","خصم %"]],["discAmt","Discount (IQD)",["discount","disc","خصم"]],
  ["expiry","Expiry",["expiry","exp","expire","الصلاحية","انتهاء"]],["batch","Batch",["batch","lot","باج","الوجبة","وجبة"]],["cold","Refrigerated",["fridge","cold","refrigerat","براد","تبريد"]],
  ["value","Line value",["value","amount","total","line total","القيمة","المبلغ","الاجمالي","الإجمالي"]],["price","Unit price",["unit price","price","cost","السعر","سعر"]],["qty","Paid qty",["qty","quantity","الكمية","العدد"]],["desc","Product",NAME_WORDS]];
const TOTAL_ROW = /^(total|sub ?total|grand total|net|المجموع|الاجمالي|الإجمالي|المجموع الصافي|الصافي)(?=[\s:.]|$)/i; // \b does not work after Arabic letters
const YES = /^(yes|y|true|1|x|✓|✔|نعم|براد)$/i;
// expiry as YYYY-MM from an Excel date, 2027-05, 05/2027, 5/27 or 15/05/2027 (day first). Anything else stays blank and is flagged.
function expiryOf(v){
  if (v === "" || v == null) return {v:""};
  if (typeof v === "number" && v > 20000 && v < 80000) return {v:new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 7)};
  const s = String(v).trim().replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)), mm = n => n >= 1 && n <= 12, two = n => String(n).padStart(2, "0");
  let m = s.match(/^(\d{4})[-\/.](\d{1,2})(?:[-\/.]\d{1,2})?$/); if (m && mm(+m[2])) return {v:`${m[1]}-${two(+m[2])}`};
  m = s.match(/^(?:\d{1,2}[-\/.])?(\d{1,2})[-\/.](\d{4}|\d{2})$/); if (m && mm(+m[1])) return {v:`${m[2].length === 2 ? 2000 + +m[2] : m[2]}-${two(+m[1])}`};
  return {v:"", bad:s};
}
async function readInvoiceFile(file){
  const F = await readSheetFile(file); if (!F) return;
  const map = guessCols(F.headers, INV_COLS.map(([k, , w]) => [k, w]));
  if (map.desc < 0) map.desc = F.headers.findIndex((h, i) => !Object.values(map).includes(i) && !numColOf(F.rows, i));
  S.invImp = {...F, map, base:S.invImpBase}; invImpParse(); invImpSheet();
}
function invImpParse(){
  const I = S.invImp, cell = (r, k) => I.map[k] >= 0 ? r[I.map[k]] : "", lines = [], flags = []; let skipped = 0, merged = 0;
  const plain = d => normName(String(d).replace(/\(?\s*براد\s*\)?/g, ""));
  I.rows.forEach((r, i) => {
    const desc = String(cell(r, "desc") ?? "").trim(), qty = cellNum(cell(r, "qty")), price = cellNum(cell(r, "price")), value = cellNum(cell(r, "value")), row = i + 1;
    if (!desc && !isNum(qty)) { skipped++; return; }
    if (TOTAL_ROW.test(desc) && !(qty > 0)) { skipped++; return; }
    const prev = lines[lines.length - 1];
    // the owner's rule: a quantity with no value is bonus for the priced line of the same product above it
    if (qty > 0 && !isNum(price) && !isNum(value) && prev && isNum(prev.price) && (!desc || plain(desc) === plain(prev.desc))){
      prev.bonus = n0(prev.bonus) + qty; prev.note = [prev.note, `Row ${row}: qty ${qty} with no value = bonus`].filter(Boolean).join(" · "); merged++; return; }
    const ex = expiryOf(cell(r, "expiry")), dp = cellNum(cell(r, "discPct")), da = cellNum(cell(r, "discAmt")), b = cellNum(cell(r, "bonus"));
    const l = {desc, qty, bonus: b > 0 ? b : null, price, value, discPct: dp > 0 ? dp : null, discAmt: !(dp > 0) && da > 0 ? da : null,
      batch: String(cell(r, "batch") ?? "").trim(), expiry: ex.v, cold: /براد/.test(desc) || YES.test(String(cell(r, "cold") ?? "").trim())};
    if (!desc) flags.push(`Row ${row}: no product name.`);
    if (ex.bad) flags.push(`Row ${row}: expiry "${ex.bad}" not understood, left blank.`);
    if (qty > 0 && !isNum(price) && !isNum(value)) l.note = "No value in the file; no matching priced line above";
    lines.push(l);
  });
  Object.assign(I, {lines, flags, skipped, merged});
}
function invImpSheet(){
  const I = S.invImp, opts = h => `<option value="-1">Not in file</option>` + I.headers.map((x, i) => `<option value="${i}" ${h === i ? "selected" : ""}>${esc(x)}</option>`).join("");
  const blank = k => I.lines.filter(l => !isNum(l[k]) && !l[k]).length;
  openSheet("Fill invoice from a file", `<p class="note">${esc(I.file)} · ${I.rows.length} rows. Check which column is which. Nothing is saved now: the lines go into the invoice form, where you check them against the paper and tap Save.</p>
    <div class="grid2">${[...INV_COLS].reverse().map(([k, label]) => `<label>${esc(label)} column<select data-xiicol="${k}">${opts(I.map[k])}</select></label>`).join("")}</div>
    <div class="sum"><div class="r"><span>Invoice lines</span><span class="num">${I.lines.length}</span></div>${I.merged ? `<div class="r"><span>Bonus rows joined to the line above</span><span class="num">${I.merged}</span></div>` : ""}${I.skipped ? `<div class="r"><span>Empty or total rows left out</span><span class="num">${I.skipped}</span></div>` : ""}
      <div class="r"><span>Lines with no price</span><span class="num">${blank("price")}</span></div><div class="r"><span>Lines with no batch</span><span class="num">${blank("batch")}</span></div><div class="r"><span>Lines with no expiry</span><span class="num">${blank("expiry")}</span></div>
      ${I.flags.slice(0, 12).map(f => `<div class="note">• ${esc(f)}</div>`).join("")}${I.flags.length > 12 ? `<div class="note">• ${I.flags.length - 12} more</div>` : ""}</div>
    <div class="tablewrap"><table><thead><tr><th>Product</th><th class="n">Qty</th><th class="n">Bonus</th><th class="n">Price</th><th class="n">Value</th><th>Batch</th><th>Expiry</th></tr></thead><tbody>
    ${I.lines.slice(0, 60).map(l => `<tr><td>${esc(l.desc || "—")}${l.cold ? ` <span class="pill">براد</span>` : ""}</td><td class="n num">${isNum(l.qty) ? f0(l.qty) : "—"}</td><td class="n num">${l.bonus ? f0(l.bonus) : ""}</td><td class="n num">${isNum(l.price) ? f0(l.price) : "—"}</td><td class="n num">${isNum(l.value) ? f0(l.value) : "—"}</td><td>${esc(l.batch || "—")}</td><td class="num">${esc(l.expiry || "—")}</td></tr>`).join("")}</tbody></table></div>
    ${I.lines.length > 60 ? `<p class="note">Showing the first 60 lines. All of them go into the invoice.</p>` : ""}
    <p class="err" id="iiErr"></p><div class="actions"><button type="button" class="primary" data-xiifill="1">Put ${I.lines.length} lines into the invoice</button><button type="button" data-xiiback="1">Back to the invoice</button></div>`);
}
function invImpFill(){
  const I = S.invImp; if (!I.lines.length){ $("#iiErr").textContent = "No lines found. Check the Product and Paid qty columns."; return; }
  const base = I.base || {supplierId:S.suppliers[0]?.id || "__new", date:today(), type:"credit", lines:[]}, kept = (base.lines || []).filter(l => l.desc || isNum(l.qty));
  const ex = base.extraction || {}, uncertain = [...(ex.uncertain || []), ...I.flags];
  const pre = {...base, lines:[...kept, ...I.lines], extraction:{...ex, uncertain:[...new Set(uncertain)], at:nowIso(), source: ex.source === "photo" ? "photo" : "file", file:I.file}};
  S.invImp = null; S.invImpBase = null; invoiceForm(null, pre); sheetTop();
  toast(`${I.lines.length} lines filled in from the file. Check them, then tap Save invoice.`);
}

/* ---- fill the stocktaking count from an Excel or CSV file (for example a count made on paper and typed up).
   The numbers go into the open count for review; saving still needs the owner, as with a count typed by hand ---- */
const CT_COLS = [["loose","Loose small units",["loose","pieces","tablets","units","مفرد","حبة","حبات"]],["count","Count",["count","counted","qty","quantity","stock","on hand","balance","boxes","الكمية","العدد","الرصيد","الجرد","المخزون"]],["barcode","Barcode",BARCODE_WORDS],["name","Item name",NAME_WORDS]];
async function readCountFile(file){
  const F = await readSheetFile(file); if (!F) return;
  const map = guessCols(F.headers, CT_COLS.map(([k, , w]) => [k, w]));
  if (map.name < 0) map.name = F.headers.findIndex((h, i) => !Object.values(map).includes(i) && !numColOf(F.rows, i));
  if (map.count < 0){ for (let i = F.headers.length - 1; i >= 0; i--) if (!Object.values(map).includes(i) && numColOf(F.rows, i)){ map.count = i; break; } }
  S.ctImp = {...F, map, unit:"box"}; ctImpMatch(); ctImpSheet();
}
function ctImpMatch(){
  const I = S.ctImp, match = itemMatcher(), cell = (r, k) => I.map[k] >= 0 ? r[I.map[k]] : "";
  I.out = I.rows.map((r, i) => {
    const name = String(cell(r, "name") ?? "").trim(), bc = String(cell(r, "barcode") ?? "").trim(), c = cellNum(cell(r, "count")), lo = cellNum(cell(r, "loose"));
    const ok = (isNum(c) && c >= 0) || (isNum(lo) && lo >= 0), {pid, how} = name || bc ? match(name, bc) : {pid:"", how:""};
    return {i, name, bc, count: isNum(c) && c >= 0 ? c : null, loose: isNum(lo) && lo >= 0 ? lo : null, ok, pid, how, use: ok && !!pid && how !== "check"};
  }).filter(o => o.name || o.bc);
}
// the count column is boxes or smallest units (owner picks); loose units are always smallest units
const ctImpUnits = (o, p) => (o.count == null ? 0 : S.ctImp.unit === "box" ? o.count * p.sub : o.count) + n0(o.loose);
function ctImpSheet(){
  const I = S.ctImp, cat = catalog(), used = usedMap(), opts = h => `<option value="-1">Not in file</option>` + I.headers.map((x, i) => `<option value="${i}" ${h === i ? "selected" : ""}>${esc(x)}</option>`).join("");
  const sorted = [...I.out].sort((a,b) => ({check:0, "":1, name:2, barcode:3}[a.how] - ({check:0, "":1, name:2, barcode:3}[b.how]))), ok = I.out.filter(o => o.use).length;
  openSheet("Fill count from a file", `<p class="note">${esc(I.file)} · ${I.out.length} rows. Check which column is which, then check the matches. Ticked rows go into the count; you still check them and the owner saves the count.</p>
    <div class="grid2">${[...CT_COLS].reverse().map(([k, label]) => `<label>${esc(label)} column<select data-xcicol="${k}">${opts(I.map[k])}</select></label>`).join("")}
      <label>The count column is in<select id="ciUnit"><option value="box" ${I.unit === "box" ? "selected" : ""}>Boxes</option><option value="sub" ${I.unit === "sub" ? "selected" : ""}>Smallest units (tablets, pieces)</option></select></label></div>
    <div class="sum"><div class="r"><span>Matched by barcode</span><span class="num">${I.out.filter(o => o.how === "barcode").length}</span></div><div class="r"><span>Matched by name</span><span class="num">${I.out.filter(o => o.how === "name").length}</span></div><div class="r"><span>Close match, please check</span><span class="num">${I.out.filter(o => o.how === "check").length}</span></div><div class="r"><span>Not in your stock</span><span class="num">${I.out.filter(o => !o.pid).length}</span></div>${I.out.some(o => !o.ok) ? `<div class="r"><span>No count in the row</span><span class="num">${I.out.filter(o => !o.ok).length}</span></div>` : ""}</div>
    <div class="tablewrap"><table><thead><tr><th>Use</th><th>In the file</th><th>Your item</th><th class="n">System</th><th class="n">Counted</th></tr></thead><tbody>
    ${sorted.slice(0, 400).map(o => { const p = cat.find(x => x.id === o.pid); return `<tr><td><input type="checkbox" data-xciuse="${o.i}" ${o.use ? "checked" : ""} ${!o.pid || !o.ok ? "disabled" : ""} aria-label="Use this row"></td><td>${esc(o.name || "—")}${o.bc ? `<div class="note num">${esc(o.bc)}</div>` : ""}</td>
      <td><select data-xcipid="${o.i}" style="min-width:180px"><option value="">Not in stock · skip</option>${cat.map(x => `<option value="${esc(x.id)}" ${x.id === o.pid ? "selected" : ""}>${esc(pname(x))}</option>`).join("")}</select>${o.how === "check" ? `<span class="pill warn">Check</span>` : o.how ? `<span class="pill good">${o.how === "barcode" ? "Barcode" : "Name"}</span>` : ""}</td>
      <td class="n num">${p ? esc(qtyText(p, stockOf(p, used).good)) : "—"}</td><td class="n num"><b>${p && o.ok ? esc(qtyText(p, ctImpUnits(o, p))) : o.ok ? esc(String(o.count ?? "") + (o.loose ? " + " + o.loose : "")) : "—"}</b></td></tr>`; }).join("")}</tbody></table></div>
    ${I.out.length > 400 ? `<p class="note">Showing the first 400 rows. All ticked rows are still used.</p>` : ""}
    <p class="err" id="ciErr"></p><div class="actions"><button type="button" class="primary" data-xcifill="1">Put ${ok} items into the count</button><button type="button" data-xciback="1">Back to the count</button></div>`);
}
function ctImpFill(){
  const I = S.ctImp, cat = catalog(), use = I.out.filter(o => o.use && o.pid && o.ok); if (!use.length){ $("#ciErr").textContent = "Tick at least one row."; return; }
  if (!S.count) S.count = {started:nowIso(), counts:{}, q:""};
  const add = {}; for (const o of use){ const p = cat.find(x => x.id === o.pid); if (p) add[o.pid] = n0(add[o.pid]) + ctImpUnits(o, p); } // the same item on two rows (shelf + fridge) is added up
  Object.assign(S.count.counts, add); lsSet("erp.count", S.count); S.ctImp = null; countSheet(); sheetTop();
  toast(`${Object.keys(add).length} items filled in from the file. Check them, then save the count.`);
}
/* ---- STOCK FROM A PDF OR PHOTO (roadmap phase B). The supplier's invoice (PDF, or photos of the paper) is kept with the
   invoice and shown beside the form while the lines are typed in by hand. It is free: nothing reads it automatically.
   A reader (AI) can be added later in INVDOC.readers: it may only fill the form, every field stays editable, and the
   check-before-saving screen below still comes before anything is saved. Copies stay on this device. ---- */
const INVDOC = {
  MAX_PDF: 15 * 1024 * 1024, MAX_SIDE: 2200,
  urls: {}, // file id (and turned copies) -> picture address for this session
  view: {page:0, zoom:1, rot:0, min:false},
  // later: {label, can(doc) -> true/false, read(file) -> invoice in the same shape as the photo reader (EXTRACT in the base app)}
  readers: [],
  docsOf: i => i?.docs?.length ? i.docs : i?.photo ? [{id:i.photo, type:"image/jpeg", name:"Photo"}] : [],
  isPdf: d => /pdf/i.test(d.type || "") || /\.pdf$/i.test(d.name || ""),
  async blob(id){
    if (window.ERP_MODE !== "device") return null;
    const db = await new Promise((res, rej) => { const r = indexedDB.open("raihana-erp"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    try { return await new Promise((res, rej) => { const q = db.transaction("blobs", "readonly").objectStore("blobs").get(id); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); }); }
    finally { db.close(); }
  },
  async url(id){
    if (this.urls[id]) return this.urls[id];
    if (window.ERP_MODE !== "device") return "/_blob/" + id; // claude.ai serves its saved files itself
    const b = await this.blob(id).catch(() => null); return b ? (this.urls[id] = URL.createObjectURL(b)) : null;
  },
  // a picture turned by 90° steps, for photos taken sideways (only the picture on screen is turned, the saved copy stays as it was)
  async turned(id, rot){
    const key = id + "@" + rot; if (!rot) return this.url(id); if (this.urls[key]) return this.urls[key];
    const src = await this.url(id); if (!src) return null;
    const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
    const c = document.createElement("canvas"), side = rot % 180 !== 0; c.width = side ? img.naturalHeight : img.naturalWidth; c.height = side ? img.naturalWidth : img.naturalHeight;
    const g = c.getContext("2d"); g.translate(c.width / 2, c.height / 2); g.rotate(rot * Math.PI / 180); g.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    const b = await new Promise(res => c.toBlob(res, "image/jpeg", .85)); return b ? (this.urls[key] = URL.createObjectURL(b)) : src;
  },
  // phone photos are made smaller (longest side 2200 px, still sharp enough to read) so the phone does not fill up
  async shrink(file){
    try {
      const bmp = await createImageBitmap(file, {imageOrientation:"from-image"}), k = Math.min(1, this.MAX_SIDE / Math.max(bmp.width, bmp.height));
      if (k >= 1 && file.size < 1.5e6) return file;
      const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const b = await new Promise(res => c.toBlob(res, "image/jpeg", .82)); return b && b.size < file.size ? new File([b], (file.name || "photo").replace(/\.\w+$/, "") + ".jpg", {type:"image/jpeg"}) : file;
    } catch(e){ return file; }
  },
  pick(camera){
    const inp = document.createElement("input"); inp.type = "file";
    if (camera){ inp.accept = "image/*"; inp.capture = "environment"; } else { inp.accept = "application/pdf,.pdf,image/*"; inp.multiple = true; }
    inp.onchange = () => inp.files?.length && this.add([...inp.files]); inp.click();
  },
  async add(files){
    const d = S.draft; if (!d || !$("#invForm")) return;
    if (!S.assets){ toast("Files can't be kept here."); return; }
    const docs = [...this.docsOf(d)]; let added = 0;
    for (const f0 of files){
      const pdf = this.isPdf(f0);
      if (!pdf && !/^image\//.test(f0.type || "")){ toast("Choose a PDF or a photo."); continue; }
      if (pdf && f0.size > this.MAX_PDF){ toast("This PDF is too big (more than 15 MB)."); continue; }
      const f = pdf ? f0 : await this.shrink(f0), type = pdf ? "application/pdf" : f.type || "image/jpeg";
      try { const r = await S.assets.upload(f, {type}); this.urls[r.id] = URL.createObjectURL(f); docs.push({id:r.id, type, name:f0.name || (pdf ? "Invoice.pdf" : "Photo"), size:f.size, at:nowIso()}); added++; }
      catch(e){ toast(/quota|full/i.test(String(e?.name) + String(e?.message)) ? "This device's storage is full, so the file was not kept." : "This file could not be kept. Try again."); }
    }
    if (!added) return;
    d.docs = docs; this.view = {page:docs.length - added, zoom:1, rot:0, min:false}; this.draw();
    toast(added === 1 ? "Attached. Type the lines while you look at it." : `${added} files attached.`);
  },
  remove(k){ const d = S.draft, docs = [...this.docsOf(d)], gone = docs.splice(k, 1)[0]; if (!gone) return;
    d.docs = docs; if (d.photo === gone.id) d.photo = docs.find(x => !this.isPdf(x))?.id || null;
    this.view.page = Math.max(0, Math.min(this.view.page, docs.length - 1)); this.draw(); },
  panel(i){
    const docs = this.docsOf(i), v = this.view, k = Math.min(v.page, Math.max(0, docs.length - 1)), doc = docs[k], reader = doc && this.readers.find(r => r.can(doc));
    const add = `<button type="button" data-xdocadd="file">Attach PDF or photo</button><button type="button" data-xdocadd="cam">Take photo</button>`;
    if (!doc) return `<div id="invDoc" class="invdoc none"><div class="dh"><b>Supplier's invoice</b><span class="note">Attach the PDF or take a photo of the paper, then type the lines while you look at it. Optional. The copy is kept on this device with the invoice.</span></div><div class="actions">${add}</div></div>`;
    return `<div id="invDoc" class="invdoc${v.min ? " min" : ""}" style="--z:${v.zoom}">
      <div class="dh"><b>Supplier's invoice</b>${docs.length > 1 ? `<span class="pages">${docs.map((x, j) => `<button type="button" data-xdocpage="${j}" class="${j === k ? "on" : ""}" aria-label="Page ${j + 1}">${j + 1}</button>`).join("")}</span>` : ""}
        <span class="tools">${this.isPdf(doc) ? "" : `<button type="button" data-xdoczoom="-1" aria-label="Smaller">−</button><button type="button" data-xdoczoom="1" aria-label="Bigger">+</button><button type="button" data-xdocrot="1" aria-label="Turn">⟳</button>`}<button type="button" data-xdocopen="${k}">Full size</button><button type="button" data-xdocmin="1">${v.min ? "Show" : "Hide"}</button></span></div>
      <div class="dv">${this.isPdf(doc) ? `<iframe data-docid="${esc(doc.id)}" title="Invoice PDF"></iframe>` : `<img data-docid="${esc(doc.id)}" data-rot="${v.rot}" alt="Photo of the supplier's invoice">`}</div>
      <div class="actions small">${add}<button type="button" class="danger" data-xdocdel="${k}">Remove this ${this.isPdf(doc) ? "PDF" : "photo"}</button>${reader ? `<button type="button" data-xdocread="${k}">${esc(reader.label)}</button>` : ""}</div></div>`;
  },
  // read-only copy on the invoice's own page
  detail(i){ const docs = this.docsOf(i); if (!docs.length) return "";
    return `<details class="invdocs"><summary>Supplier's invoice (${docs.length})</summary>${docs.map((d, j) => `<div class="dv">${this.isPdf(d) ? `<iframe data-docid="${esc(d.id)}" title="Invoice PDF"></iframe>` : `<img class="photo" data-docid="${esc(d.id)}" alt="Photo of the supplier's invoice">`}</div><div class="actions"><button type="button" data-xdocopen="${j}" data-inv="${esc(i.id)}">Full size</button></div>`).join("")}</details>`; },
  draw(){ const box = $("#invDoc"); if (!box || !S.draft) return; box.outerHTML = this.panel(S.draft); this.fit(); },
  // the copy stays in view while the lines are typed: under the window's title on a phone, on the left on a wide screen
  fit(){ const box = $("#invDoc"), panel = box?.closest(".panel"); if (!box || !panel) return;
    box.style.top = (panel.querySelector(".ph")?.offsetHeight || 0) + "px";
    panel.classList.toggle("withdoc", !box.classList.contains("none"));
    box.style.setProperty("--rows", [...box.parentElement.children].filter(el => el !== box && getComputedStyle(el).display !== "none").length || 1); this.fill(box); },
  fill(root){ (root || document).querySelectorAll("[data-docid]:not([data-filled])").forEach(async el => { el.dataset.filled = "1";
    const u = el.tagName === "IMG" ? await this.turned(el.dataset.docid, +el.dataset.rot || 0) : await this.url(el.dataset.docid);
    if (u) el.src = u; else el.replaceWith(Object.assign(document.createElement("p"), {className:"note", textContent:"This copy is on another device."})); }); },
  async open(k, invId){ const i = invId ? S.invoices.find(x => x.id === invId) : S.draft, d = this.docsOf(i)[k]; if (!d) return;
    const u = await this.url(d.id); if (!u){ toast("This copy is on another device."); return; }
    const w = window.open(u, "_blank"); if (!w) location.assign(u); },
  // a reader fills a new invoice the same way the Excel upload does: into the form, for checking; the attached copies stay
  async read(k){ const d = S.draft, doc = this.docsOf(d)[k], rd = doc && this.readers.find(r => r.can(doc)); if (!rd || !$("#invForm")) return;
    if (d.id){ toast("Reading fills a new invoice only."); return; }
    try { const b = await this.blob(doc.id) || await fetch(await this.url(doc.id)).then(x => x.blob()), pre = await rd.read(new File([b], doc.name || "invoice", {type:doc.type}));
      if (pre) invoiceForm(null, {...readInvoice(), ...pre, docs:this.docsOf(d), photo:d.photo || null}); }
    catch(e){ toast("It could not be read. Type the lines by hand."); } }
};
// the wide two-part window is only for an invoice with a copy attached
new MutationObserver(() => { const box = $("#invDoc"); $("#sheet .panel")?.classList.toggle("withdoc", !!box && !box.classList.contains("none")); INVDOC.fill($("#sheet")); }).observe($("#sheetBody"), {childList:true, subtree:true});
window.ERP_DOC_PANEL = i => { INVDOC.view = {page:0, zoom:1, rot:0, min:false}; setTimeout(() => INVDOC.fit()); return INVDOC.panel(i); };
window.ERP_DOCS_VIEW = i => INVDOC.detail(i);

/* ---- check before saving: every invoice save (new or changed) first shows what goes into stock, line by line, with
   anything missing named ("Not provided"), nothing filled in for it. Stock changes only when the owner taps Confirm ---- */
const INVREVIEW = {sig:null, ok:null, rows:[]};
const PRINTED_EMPTY = l => l.desc || isNum(l.qty) || isNum(l.price); // the same lines saveInvoice keeps
window.ERP_INV_REVIEW = inv => {
  const sig = JSON.stringify(inv);
  if (INVREVIEW.ok && INVREVIEW.ok === sig){ INVREVIEW.ok = null; return false; }
  INVREVIEW.ok = null; INVREVIEW.sig = sig;
  const form = $("#invForm"); if (!form) return false;
  // a settled invoice needs its reason first, so the owner is not asked to confirm a save that then stops
  const old = inv.id ? S.invoices.find(x => x.id === inv.id) : null;
  if (old && needsReason(old) && !$("#fReason")?.value.trim() && diffFields(old, inv, INV_FIELDS).length){ $("#formErr").textContent = "Write the reason for the change."; return true; }
  INVREVIEW.rows = readLines().map((l, i) => [l, i]).filter(([l]) => PRINTED_EMPTY(l)).map(x => x[1]); // line on screen for each saved line
  const box = form.parentElement; let rv = $("#invReview");
  if (!rv){ rv = document.createElement("div"); rv.id = "invReview"; rv.className = "sec"; form.before(rv); }
  rv.innerHTML = reviewHtml(inv);
  [...box.children].forEach(el => { if (el !== rv && el.id !== "invDoc") el.classList.add("rvhide"); });
  INVDOC.fit(); sheetTop(); rv.querySelector("[data-xrvok]")?.focus({preventScroll:true});
  return true;
};
function reviewHtml(inv){
  const cat = catalog(), used = usedMap(), c = calc(inv), rows = itemDiscounts(inv).rows, old = inv.id ? S.invoices.find(x => x.id === inv.id) : null;
  const oldBoxes = {}; (old?.lines || []).forEach((l, j) => oldBoxes[String(l.lid ?? j)] = n0(l.qty) + n0(l.bonus));
  let boxesIn = 0, warn = 0; const fresh = new Set();
  const lines = inv.lines.map((l, k) => {
    const p = cat.find(x => x.id === pidOf(l)), a = attrs(l), boxes = n0(l.qty) + n0(l.bonus), ml = monthsLeft(l.expiry), r = rows[k];
    const was = l.lid != null && oldBoxes[l.lid] !== undefined ? oldBoxes[l.lid] : null, change = was === null ? boxes : boxes - was;
    boxesIn += change; if (!p) fresh.add(pidOf(l));
    const flags = [];
    if (!(n0(l.qty) > 0) && !(n0(l.bonus) > 0)) flags.push(`<span>No quantity: this line adds nothing to stock.</span>`);
    if (n0(l.qty) > 0 && !isNum(l.price) && !isNum(l.value)){ const pr = k > 0 ? inv.lines[k - 1] : null;
      flags.push(`<span>No price and no value.</span>${pr && isNum(pr.price) ? ` <button type="button" data-xrvbonus="${k}">It is bonus for line ${k}</button>` : ` <span>Type the price, or remove the line.</span>`}`); }
    else if (!isNum(l.price) && n0(l.qty) > 0) flags.push(`<span>No unit price: this item's cost will be 0 and its profit will look too high.</span>`);
    if (lineBad(l)) flags.push(`<span>Qty × price doesn't equal the printed value.</span>`);
    if (!l.batch) flags.push(`<span>Batch not provided.</span>`);
    if (!l.expiry) flags.push(`<span>Expiry not provided.</span>`);
    else if (ml !== null && ml < 0) flags.push(`<span>Already expired.</span>`);
    else if (ml !== null && ml < 6) flags.push(`<span>Expires in less than 6 months.</span>`);
    if (/براد/.test(l.desc || "") && !l.cold) flags.push(`<span>Says براد but Refrigerated is not ticked.</span> <button type="button" data-xrvcold="${k}">Tick Refrigerated</button>`);
    warn += flags.length;
    return `<div class="rvline${flags.length ? " flag" : ""}"><div class="r"><span><b>${esc(a.name || l.desc || "—")}</b>${a.strength ? ` <span class="note">${esc(a.strength)}</span>` : ""}${l.cold ? ` <span class="pill">❄ براد</span>` : ""}${p ? "" : ` <span class="pill">New item</span>`}</span>
        <span class="num">${change >= 0 ? "+" : "−"}${f0(Math.abs(change))}</span></div>
      <div class="note"><span>Paid</span> <span class="num">${isNum(l.qty) ? f0(l.qty) : "—"}</span> · <span>Bonus</span> <span class="num">${f0(n0(l.bonus))}</span>${was !== null ? ` · <span>Was</span> <span class="num">${f0(was)}</span>` : ""} · <span>Batch</span> ${l.batch ? `<span class="num">${esc(l.batch)}</span>` : `<i>Not provided</i>`} · <span>Expiry</span> ${l.expiry ? `<span class="num">${esc(l.expiry)}</span>` : `<i>Not provided</i>`}</div>
      <div class="note"><span>Cost per box after discount and bonus</span> <span class="num">${r && isNum(r.perUnit) && r.perUnit > 0 ? iqd(r.perUnit) : "—"}</span>${p ? ` · <span>In stock now</span> <span class="num">${esc(qtyText(p, stockOf(p, used).good))}</span>` : ""}</div>
      ${flags.map(f => `<div class="rvflag">${f}</div>`).join("")}</div>`;
  });
  const docs = INVDOC.docsOf(inv).length;
  return `<h2>${old ? "Check the changes before saving" : "Check before adding to stock"}</h2>
    <div class="banner">Nothing is saved yet. Stock changes only when you tap Confirm. Blank batches, expiry dates and prices stay blank: nothing is filled in for you.</div>
    <div class="sum"><div class="r"><span>${esc(supName(inv.supplierId) === "__new" ? inv.newSupplierName || "New supplier" : supName(inv.supplierId))}</span><span class="num">${esc(inv.invoiceNo || "")} · ${esc(inv.date || "")}</span></div>
      <div class="r"><span>Lines</span><span class="num">${inv.lines.length}</span></div>
      <div class="r"><span>Boxes into stock (paid + bonus)</span><span class="num">${boxesIn >= 0 ? "+" : "−"}${f0(Math.abs(boxesIn))}</span></div>
      ${fresh.size ? `<div class="r"><span>New items</span><span class="num">${fresh.size}</span></div>` : ""}
      <div class="r big"><span>Total after discount</span><span class="num">${iqd(c.total)}</span></div>
      <div class="r"><span>Printed total</span><span class="num">${iqd(inv.printedTotal)}</span></div>
      ${c.okTol ? "" : `<div class="err">The lines don't add up to the printed total. It will be saved as "Validation Required" until it is fixed.</div>`}
      <div class="r"><span>Things to check</span><span class="num" style="color:var(--${warn ? "warn" : "good"})">${warn}</span></div>
      ${docs ? "" : `<div class="note">No PDF or photo attached.</div>`}</div>
    <div class="list rvlist">${lines.join("")}</div>
    <div class="actions"><button type="button" class="primary" data-xrvok="1">${old ? "Confirm and save" : "Confirm and add to stock"}</button><button type="button" data-xrvback="1">Back to edit</button></div>`;
}
function reviewBack(){ $("#invReview")?.remove(); document.querySelectorAll("#sheetBody .rvhide").forEach(el => el.classList.remove("rvhide")); INVREVIEW.ok = null; INVDOC.fit(); }
async function reviewConfirm(btn){
  btn.disabled = true; INVREVIEW.ok = INVREVIEW.sig;
  try { await saveInvoice({preventDefault(){}}); }
  finally { INVREVIEW.ok = null; if ($("#invForm")){ reviewBack(); $("#formErr")?.scrollIntoView({block:"center"}); } } // still open: the save stopped, show why
}
// the owner's rule: a quantity with no value is bonus for the priced line above; join it there, then check again
function reviewFix(kind, k){
  const els = [...document.querySelectorAll("#lines .lineedit")], el = els[INVREVIEW.rows[k]]; if (!el) return;
  const g = (e, f) => e.querySelector(`[data-f="${f}"]`);
  if (kind === "cold") g(el, "cold").checked = true;
  if (kind === "bonus"){ const up = els[INVREVIEW.rows[k - 1]]; if (!up) return;
    const q = parseNum(g(el, "qty").value), uq = parseNum(g(up, "qty").value), b = bonusFrom(uq, parseNum(g(up, "bonusIn").value), g(up, "bonusMode").value);
    g(up, "bonusMode").value = "packs"; g(up, "bonusIn").value = n0(b) + n0(q); el.remove(); }
  liveSum(); $("#invForm").requestSubmit();
}
document.addEventListener("click", ev => { const t = ev.target.closest("button"); if (!t) return; const d = t.dataset;
  if (d.xoversell){ S.oversell = true; $("#sellForm")?.requestSubmit(); }
  if (d.xalerts) alertsSheet(d.xalerts);
  if (d.xdocadd) INVDOC.pick(d.xdocadd === "cam");
  if (d.xdocpage){ Object.assign(INVDOC.view, {page:+d.xdocpage, zoom:1, rot:0}); INVDOC.draw(); }
  if (d.xdoczoom){ INVDOC.view.zoom = Math.min(4, Math.max(1, INVDOC.view.zoom + +d.xdoczoom * .5)); $("#invDoc")?.style.setProperty("--z", INVDOC.view.zoom); }
  if (d.xdocrot){ INVDOC.view.rot = (INVDOC.view.rot + 90) % 360; INVDOC.draw(); }
  if (d.xdocmin){ INVDOC.view.min = !INVDOC.view.min; INVDOC.draw(); }
  if (d.xdocopen) INVDOC.open(+d.xdocopen, d.inv);
  if (d.xdocdel) INVDOC.remove(+d.xdocdel);
  if (d.xdocread) INVDOC.read(+d.xdocread);
  if (d.xrvok) reviewConfirm(t);
  if (d.xrvback) reviewBack();
  if (d.xrvbonus) reviewFix("bonus", +d.xrvbonus);
  if (d.xrvcold) reviewFix("cold", +d.xrvcold);
  if (d.xstockdoc){ invoiceForm(null); INVDOC.pick(false); }
  if (d.xinvfile){ S.invImpBase = $("#invForm") ? readInvoice() : null; pickSheet(readInvoiceFile); }
  if (d.xiifill) invImpFill();
  if (d.xiiback){ const b = S.invImp?.base; S.invImp = null; S.invImpBase = null; b ? invoiceForm(null, b) : invoiceForm(null); }
  if (d.xctfile) pickSheet(readCountFile);
  if (d.xcifill) ctImpFill();
  if (d.xciback){ S.ctImp = null; countSheet(); }
});
document.addEventListener("change", ev => { const t = ev.target, d = t.dataset;
  if (d.xsame !== undefined){ if (t.value) STOCK.sameAs[d.xsame] = t.value; else delete STOCK.sameAs[d.xsame]; }
  if (d.xiicol){ S.invImp.map[d.xiicol] = +t.value; invImpParse(); invImpSheet(); }
  if (d.xcicol){ S.ctImp.map[d.xcicol] = +t.value; ctImpMatch(); ctImpSheet(); }
  if (t.id === "ciUnit"){ S.ctImp.unit = t.value; ctImpSheet(); }
  if (d.xciuse !== undefined){ S.ctImp.out.find(o => o.i === +d.xciuse).use = t.checked; const b = document.querySelector("[data-xcifill]"); if (b) b.textContent = `Put ${S.ctImp.out.filter(o => o.use).length} items into the count`; }
  if (d.xcipid !== undefined){ const o = S.ctImp.out.find(o => o.i === +d.xcipid); o.pid = t.value; o.how = t.value ? "name" : ""; o.use = !!t.value && o.ok; ctImpSheet(); }
});

/* ---- staff: PIN login per pharmacist, shifts from login to logout, work hours and salary ---- */
S.session = lsGet("erp.session", null); S.staff = null; S.staffM = today().slice(0,7);
/* screen permissions: the owner ticks which screens each employee may use. "newinv" is the + Invoice / Scan buttons.
   Staff stays owner-only, so nobody can give themselves more screens */
const PERM_SCREENS = [["newinv","New purchase invoice"],["books","Accounts"],["home","Home"],["sell","POS"],["stock","Stock"],["pricing","Pricing"],["chronic","Chronic"],["invoices","Invoices"],["items","Items"],["payments","Payments"],["suppliers","Suppliers"],["customers","Customers"],["money","Cash box"],["reports","Reports"],["settings","Settings"]];
Object.assign(AR, {"Forgot PIN?":"نسيت الرمز؟","Change PIN":"تغيير الرمز","PIN now":"الرمز الحالي","Save new PIN":"حفظ الرمز الجديد","New PIN saved.":"تم حفظ الرمز الجديد.","The PIN now is wrong.":"الرمز الحالي خاطئ.","Forgot it? Lock the screen, tap your name, then Forgot PIN?":"نسيته؟ اقفل الشاشة واضغط اسمك ثم نسيت الرمز؟","Forgot it? Ask the owner to set a new one in Staff.":"نسيته؟ اطلب من المالك وضع رمز جديد من الموظفين.","Ask for a PIN to sign in and for owner approvals":"طلب الرمز عند الدخول ولموافقات المالك","When this is off, tapping a name signs that person in with no PIN, and staff actions that need the owner go through without a PIN. Each person can change their own PIN with Change PIN at the top.":"عند إيقافه، الضغط على الاسم يُدخل الشخص بدون رمز، وأعمال الموظفين التي تحتاج المالك تمر بدون رمز. كل شخص يستطيع تغيير رمزه من تغيير الرمز في الأعلى.","New PIN (4 to 6 digits)":"الرمز الجديد (4 إلى 6 أرقام)","New PIN again":"الرمز الجديد مرة أخرى","Set new PIN":"حفظ الرمز الجديد","The two PINs are not the same.":"الرمزان غير متطابقين.","New PIN saved. Enter it to start your shift.":"تم حفظ الرمز الجديد. أدخله لبدء دوامك.","Type the email and password you use for the pharmacy's cloud (Supabase). Your sales, stock and invoices are not touched.":"اكتب البريد وكلمة المرور التي تستخدمها لسحابة الصيدلية (Supabase). لن تتغير المبيعات أو المخزون أو الفواتير.","This device is not connected to the cloud. Also type the Project URL and the Publishable key (Supabase: Project Settings, then API Keys). They are only used to check your password once. This does not connect the device or change any records.":"هذا الجهاز غير مربوط بالسحابة. اكتب أيضاً رابط المشروع والمفتاح العام (Supabase: Project Settings ثم API Keys). يُستخدمان فقط للتحقق من كلمة المرور مرة واحدة، ولا يربطان الجهاز ولا يغيران أي سجل.","Publishable key":"المفتاح العام","Type the Project URL and the Publishable key from Supabase.":"اكتب رابط المشروع والمفتاح العام من Supabase.","The PIN can only be reset in the installed app.":"يمكن تغيير الرمز فقط في التطبيق المثبت.","Type the email and password.":"اكتب البريد وكلمة المرور.","Can't reach the cloud. Check the internet and try again.":"لا يمكن الوصول للسحابة. تأكد من الإنترنت وحاول مرة أخرى.","This account is not on the pharmacy list.":"هذا الحساب ليس في قائمة الصيدلية.","PIN must be 4 to 6 digits.":"الرمز يجب أن يكون من 4 إلى 6 أرقام.","Email":"البريد","Password":"كلمة المرور","Cancel":"إلغاء"});
AR_RX.push([/^Set a new PIN for (.+)$/, "رمز جديد لـ: $1"]);
const DEFAULT_PERMS = ["sell","newinv"];
const myPerms = () => { const me = S.staff && (E.staff.find(x => x.id === S.staff.id) || S.staff); return Array.isArray(me?.perms) ? me.perms : DEFAULT_PERMS; };
const canUse = k => isOwner() || (k !== "staff" && myPerms().includes(k));
// PINs are stored as a slow PBKDF2 hash ("p2$..."); older quick SHA-256 hashes still work and are upgraded at the next good login
async function pinHash2(id, pin){ const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const b = await crypto.subtle.deriveBits({name:"PBKDF2", hash:"SHA-256", salt:new TextEncoder().encode("raihana|" + id), iterations:150000}, k, 256); return "p2$" + Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, "0")).join(""); }
async function pinHash(id, pin){ const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("raihana|" + id + "|" + pin)); return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, "0")).join(""); }
const activeStaff = () => E.staff.filter(x => !x.deleted && x.active !== false);
const hasOwner = () => activeStaff().some(x => x.role === "owner");
// until an owner is added, whoever uses the app counts as the owner, so nobody can be locked out of Staff
const isOwner = () => !hasOwner() || S.staff?.role === "owner";
const LATE_H = 14; // an open shift older than this is probably forgotten: it counts only this long until the owner sets the real end
function shiftSpan(sh, from, to){ // [start, end] in ms of a shift inside [from, to)
  const st = Date.parse(sh.start), a = Math.max(st, from ? Date.parse(from) : -Infinity), b = Math.min(sh.end ? Date.parse(sh.end) : Math.min(Date.now(), st + LATE_H * 36e5), to ? Date.parse(to) : Infinity);
  return b > a ? [a, b] : null;
}
function shiftHours(sh, from, to){ const sp = shiftSpan(sh, from, to); return sp ? (sp[1] - sp[0]) / 36e5 : 0; }
function unionHours(list, from, to){ // overlapping shifts of one person (two devices, a forgotten shift) count once, so a day never passes 24 hours
  const spans = list.map(x => shiftSpan(x, from, to)).filter(Boolean).sort((a, b) => a[0] - b[0]); let tot = 0, cur = null;
  for (const sp of spans){ if (cur && sp[0] <= cur[1]) cur[1] = Math.max(cur[1], sp[1]); else { if (cur) tot += cur[1] - cur[0]; cur = [...sp]; } }
  return (tot + (cur ? cur[1] - cur[0] : 0)) / 36e5;
}
function monthWork(staffId, m){
  const from = new Date(+m.slice(0,4), +m.slice(5,7) - 1, 1).toISOString(), to = new Date(+m.slice(0,4), +m.slice(5,7), 1).toISOString();
  const sh = E.shifts.filter(x => x.staffId === staffId && !x.voided && shiftHours(x, from, to) > 0).sort((a,b) => a.start.localeCompare(b.start));
  const hours = unionHours(sh, from, to), days = new Set(sh.map(x => localDT(x.start).slice(0,10))).size;
  const st = E.staff.find(x => x.id === staffId) || {}, rate = n0(st.rate);
  const pay = wIQD(st.payType === "monthly" ? (isNum(st.expHours) && st.expHours > 0 && st.prorate ? rate * Math.min(1, hours / st.expHours) : rate) : st.payType === "daily" ? rate * days : rate * hours);
  const sales = E.sales.filter(s => !s.voided && s.staffId === staffId && ym(s.date) === m);
  return {sh, hours, days, pay, sales:sales.reduce((a,s) => a + n0(s.total), 0), count:sales.length, open: sh.find(x => !x.end)};
}
function lockHtml(){
  const list = activeStaff(), sel = S.lockSel && list.find(x => x.id === S.lockSel);
  return `<div class="lockin"><div class="lockhead"><b>Raihana Pharmacy</b> <span class="ar">صيدلية ريحانة</span><span class="num" id="lockClock">${esc(localDT(nowIso()).replace("T", " "))}</span></div>
    ${sel ? `<p>Hello <b>${esc(sel.name)}</b>. Enter your PIN to start your shift.</p>
      <div class="pindots">${[0,1,2,3,4,5].map(i => `<span class="${(S.lockPin || "").length > i ? "on" : ""}"></span>`).join("")}</div><p class="err" id="lockErr">${esc(S.lockErr || "")}</p>
      <div class="pinpad">${[1,2,3,4,5,6,7,8,9].map(n => `<button type="button" data-xpin="${n}">${n}</button>`).join("")}<button type="button" data-xpinback="1" aria-label="Back">←</button><button type="button" data-xpin="0">0</button><button type="button" class="primary" data-xpinok="1">OK</button></div>
      ${sel.role === "owner" ? `<button type="button" data-xforgot="1" style="width:100%">Forgot PIN?</button>` : ""}
      <button type="button" data-xlocksel="" style="width:100%">Choose another name</button>` :
    `<p>Who is working now?</p><div class="lockstaff">${list.map(x => { const o = E.shifts.find(y => y.staffId === x.id && !y.end && !y.voided); return `<button type="button" data-xlocksel="${esc(x.id)}"><b>${esc(x.name)}</b><span>${esc(x.role === "owner" ? "Owner" : x.role === "cashier" ? "Cashier" : "Pharmacist")}${o ? " · on shift since " + esc(hm(o.start)) : ""}</span></button>`; }).join("")}</div>`}</div>`;
}
function drawLock(){
  let el = $("#lockScreen"); const need = S.ready && activeStaff().length && !S.staff;
  if (!need){ if (el) el.remove(); return; }
  if (!el){ el = document.createElement("div"); el.id = "lockScreen"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); document.body.appendChild(el); }
  el.innerHTML = lockHtml(); if (S.lang === "ar") translate(el);
}
async function tryLogin(){
  const st = activeStaff().find(x => x.id === S.lockSel), pin = S.lockPin || ""; if (!st) return;
  if (pinOn()){ if (pin.length < 4){ S.lockErr = "PIN is 4 to 6 digits."; drawLock(); return; }
  const ck = await pinCheck(st, pin); if (!ck.ok){ S.lockErr = pinErr(ck); S.lockPin = ""; drawLock(); return; } }
  const opened = E.shifts.filter(x => x.staffId === st.id && !x.end && !x.voided).sort((p, q) => p.start < q.start ? -1 : 1);
  let sh = opened[0]; // one open shift per account, on any device: log in again and it carries on
  for (const dup of opened.slice(1)){ try { await write("shifts/" + dup.id, {voided:true, voidReason:"duplicate open shift"}, true); } catch(e){} }
  const fresh = !sh; if (fresh){ sh = {id:newId("SH"), staffId:st.id, staffName:st.name, start:nowIso(), end:null, device:DEVICE_ID}; await write("shifts/" + sh.id, sh); }
  S.session = {staffId:st.id, shiftId:sh.id}; lsSet("erp.session", S.session); S.staff = st; S.lockSel = null; S.lockPin = ""; S.lockErr = ""; S.homeDone = true; if (st.role !== "owner" && canUse("sell")) S.tab = "sell"; // cashier and pharmacist start on the Sell screen
  drawLock(); render(); toast(`Shift started at ${hm(sh.start)}. Welcome ${st.name}.`); syncNow();
  if (fresh) cashSheet("open");
}
/* ---- cash count at every shift start and end: what the drawer should hold, what was counted, and the difference ---- */
const curShift = () => S.session && E.shifts.find(x => x.id === S.session.shiftId) || null;
const stampOf = x => x.at || x.createdAt || "";
function shiftCash(sh, end){ return cashParts(null, x => !x.voided && stampOf(x) >= sh.start && stampOf(x) <= end); }
function drawerNow(sh){ // the last end-of-shift count is what should be in the drawer when the next shift starts
  const prev = E.shifts.filter(x => x.id !== sh.id && !x.voided && x.end && isNum(x.closeCount)).sort((a,b) => b.end.localeCompare(a.end))[0];
  return prev ? prev.closeCount : null; }
function shiftExpected(sh, end){ const base = isNum(sh.openCount) ? sh.openCount : drawerNow(sh), c = shiftCash(sh, end);
  return {base, c, expected: base === null ? null : base + c.expected}; }
function syncNow(){ try { if (window.ERP_SYNC?.cfg?.()) window.ERP_SYNC.run(); } catch(e){ /* sync problems show in Settings */ } }
function cashLine(sh){ // one line per count, red when the drawer did not match
  const one = (l, c, d) => isNum(c) ? `<span class="s${isNum(d) && d ? " bad" : ""}">${l}: ${iqd(c)}${isNum(d) ? " · " + diffTxt(d) : ""}</span>` : "";
  return one("Cash at start", sh.openCount, sh.openDiff) + one("Cash at end", sh.closeCount, sh.closeDiff); }
const diffTxt = d => d === 0 ? "Matches ✓" : d < 0 ? `Short by ${iqd(-d)}` : `Extra ${iqd(d)}`;
function cashSheet(kind){
  const sh = curShift(); if (!sh) return; const end = kind === "end";
  const x = end ? shiftExpected(sh, nowIso()) : {expected: drawerNow(sh)}, c = x.c;
  S.countExp = x.expected;
  openSheet(end ? "Count the cash: end of shift" : "Count the cash: start of shift", `<div class="sum">
    ${end ? `<div class="r"><span>Counted at the start</span><span class="num">${x.base === null ? "Not counted" : iqd(x.base)}</span></div>
    <div class="r"><span>Cash sales</span><span class="num">${iqd(c.sales)}</span></div>
    ${c.cin ? `<div class="r"><span>Customer payments</span><span class="num">${iqd(c.cin)}</span></div>` : ""}
    ${c.ref ? `<div class="r"><span>Cash given back for returns</span><span class="num">−${iqd(c.ref)}</span></div>` : ""}
    ${c.exp ? `<div class="r"><span>Expenses paid from the drawer</span><span class="num">−${iqd(c.exp)}</span></div>` : ""}
    ${c.sup ? `<div class="r"><span>Supplier payments in cash</span><span class="num">−${iqd(c.sup)}</span></div>` : ""}` : ""}
    <div class="r"><b>Should be in the drawer</b><b class="num">${x.expected === null ? "Not known yet" : iqd(x.expected)}</b></div></div>
    <label>Cash you counted (IQD)<input id="ccAmt" type="text" inputmode="numeric" autocomplete="off"></label>
    <p class="note" id="ccDiff">${end ? "Count every note in the drawer. The owner sees any difference." : "Count the drawer before you sell. The owner sees any difference."}</p><p class="err" id="ccErr"></p>
    <button type="button" class="primary" data-xcashcount="${kind}">${end ? "Save count and end shift" : "Save count"}</button>`);
  setTimeout(() => $("#ccAmt")?.focus(), 50);
}
async function saveCashCount(kind, btn){
  const sh = curShift(), raw = ($("#ccAmt")?.value || "").replace(/[,\s]/g, ""), amt = Math.round(Number(raw));
  if (!sh) return; if (raw === "" || !isFinite(amt) || amt < 0){ $("#ccErr").textContent = "Type the cash you counted."; return; }
  btn.disabled = true;
  try {
    if (kind === "open"){ const e = drawerNow(sh);
      await write("shifts/" + sh.id, {openCount:amt, openExpected:e, openDiff:e === null ? null : amt - e}, true);
      closeSheet(); toast(e === null || amt === e ? "Cash count saved." : `Cash count saved. ${diffTxt(amt - e)}.`); render(); syncNow(); return; }
    const end = nowIso(), x = shiftExpected(sh, end);
    await write("shifts/" + sh.id, {closeCount:amt, closeExpected:x.expected, closeDiff:x.expected === null ? null : amt - x.expected}, true);
    closeSheet(); syncNow(); await endShift(false, end);
  } catch(e){ $("#ccErr").textContent = e.message; btn.disabled = false; }
}
async function endShift(lockOnly, at){
  if (!S.staff) return; const nm = S.staff.name;
  if (!lockOnly) try { pushNoteSave(true); } catch(e){ /* the morning list never stops a shift ending */ }
  if (!lockOnly){ const end = at || nowIso(), ids = new Set(E.shifts.filter(x => x.staffId === S.staff.id && !x.end && !x.voided).map(x => x.id)); if (S.session?.shiftId) ids.add(S.session.shiftId);
    try { await writeMany([...ids].map(id => ({path:"shifts/" + id, data:{end}, merge:true}))); } catch(e){ toast(e.message); return; } } // closes every open shift of this person, so none is left running
  S.session = lockOnly ? S.session : null; lsSet("erp.session", S.session); S.staff = null; S.lockSel = null;
  if (lockOnly){ S.lockSel = null; } render(); drawLock(); toast(lockOnly ? "Screen locked." : `Shift ended for ${nm}.`);
}
const DEVICE_ID = lsGet("erp.device", null) || (() => { const id = "D" + Math.random().toString(36).slice(2, 9); lsSet("erp.device", id); return id; })();
function staffView(){
  const list = E.staff.filter(x => !x.deleted), m = S.staffM;
  if (!list.length) return `<section class="sec"><h2>Staff and shifts</h2><div class="sum" style="gap:10px"><p>Add yourself first as the <b>owner</b>. After that, the app asks for a PIN when it opens, and you choose which screens each employee can use.</p><button type="button" class="primary" data-xstaff="__new">+ Add the owner (you)</button></div></section>`;
  const rows = list.map(x => ({x, w:monthWork(x.id, m)}));
  const late = E.shifts.filter(x => !x.end && !x.voided && Date.now() - Date.parse(x.start) > 14 * 36e5);
  return `<section class="kpis"><div class="kpi lead"><span class="l">Salaries for ${esc(m)}</span><span class="v num">${iqd(rows.reduce((a,r) => a + r.w.pay, 0))}</span><span class="l">${hrsTxt(rows.reduce((a,r) => a + r.w.hours, 0))} worked</span></div>
    <div class="kpi"><span class="l">On shift now</span><span class="v num">${E.shifts.filter(x => !x.end && !x.voided).length}</span></div><div class="kpi"><span class="l">Staff</span><span class="v num">${activeStaff().length}</span></div></section>
  ${!hasOwner() ? `<div class="banner bad" style="border:0">There is no owner yet, so everyone sees every screen. Add yourself as the owner (Role: Owner) to protect the owner screens.</div>` : ""}
  ${(() => { const off = E.shifts.filter(x => !x.voided && (x.start || "").slice(0,7) === m && ((isNum(x.openDiff) && x.openDiff) || (isNum(x.closeDiff) && x.closeDiff))); return off.length ? `<div class="banner bad" style="border:0">${off.length} cash count${off.length === 1 ? "" : "s"} did not match this month. Open the person below to see each shift.</div>` : ""; })()}
  ${late.length ? `<div class="banner bad" style="border:0">${late.length} shift${late.length === 1 ? "" : "s"} open for more than 14 hours. Someone may have forgotten to end their shift. Until you set the real end, each counts only 14 hours. ${isOwner() ? `<button type="button" data-xfixlate="1">Close them now</button>` : ""}</div>` : ""}
  <section class="sec"><div class="sechead"><h2>Staff</h2><div class="actions"><input id="staffM" type="month" value="${esc(m)}" style="width:auto"><button type="button" class="primary" data-xstaff="__new">+ Staff</button></div></div>
    <div class="list">${rows.map(({x, w}) => `<button type="button" class="row" data-xstaff="${esc(x.id)}"><span class="main"><span class="t">${esc(x.name)} <span class="pill">${esc(x.role === "owner" ? "Owner" : x.role === "cashier" ? "Cashier" : "Pharmacist")}</span>${x.active === false ? ` <span class="pill">Stopped</span>` : ""}</span><span class="s">${hrsTxt(w.hours)} · ${w.days} days · ${w.count} sales ${iqd(w.sales)}${w.open ? ` · on shift since ${esc(hm(w.open.start))}` : ""}</span></span><span class="end"><span class="num">${iqd(w.pay)}</span><span class="s">${esc(x.payType === "monthly" ? "monthly" : x.payType === "daily" ? "per day" : "per hour")}</span></span></button>`).join("")}</div>
    <p class="note">Hours run from login to "End shift". Salary: per hour = rate × hours; per day = rate × days worked; monthly = fixed, or shared by hours worked if you tick that option.</p></section>`;
}
function staffSheet(id){
  const x = id === "__new" ? {id:"__new", name:"", role: hasOwner() ? "pharmacist" : "owner", payType:"hourly", rate:null, active:true} : E.staff.find(y => y.id === id); if (!x) return;
  const w = id === "__new" ? null : monthWork(x.id, S.staffM);
  openSheet(id === "__new" ? "Add staff" : x.name, `
    ${w ? `<div class="sum"><div class="r"><span>Month</span><span class="num">${esc(S.staffM)}</span></div><div class="r"><span>Hours worked</span><span class="num">${hrsTxt(w.hours)}</span></div><div class="r"><span>Days worked</span><span class="num">${w.days}</span></div><div class="r"><span>Sales made</span><span class="num">${w.count} · ${iqd(w.sales)}</span></div><div class="r big"><span>Salary</span><span class="num">${iqd(w.pay)}</span></div></div>` : ""}
    <form id="staffForm" data-id="${esc(x.id)}" style="display:grid;gap:12px">
      <div class="grid2 stack"><label>Name<input id="fName" value="${esc(x.name)}" required></label><label>Role<select id="fRole">${[["owner","Owner (sees everything)"],["pharmacist","Pharmacist"],["cashier","Cashier"]].map(([v,l]) => `<option value="${v}" ${x.role === v ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
      <div class="grid2"><label>${id === "__new" ? "PIN (4 to 6 digits)" : "New PIN (leave empty to keep)"}<input id="fPin" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6"></label><label>Phone<input id="fPhone" inputmode="tel" value="${esc(x.phone || "")}"></label></div>
      <div class="grid2"><label>Paid<select id="fPay">${[["hourly","Per hour"],["daily","Per day worked"],["monthly","Monthly salary"]].map(([v,l]) => `<option value="${v}" ${x.payType === v ? "selected" : ""}>${l}</option>`).join("")}</select></label><label>Rate (IQD)<input id="fRate" class="num" inputmode="numeric" value="${esc(x.rate ?? "")}"></label></div>
      <div class="grid2"><label>Expected hours per month (monthly only)<input id="fExp" class="num" inputmode="numeric" value="${esc(x.expHours ?? "")}"></label><label class="check" style="align-self:end"><input type="checkbox" id="fPro" ${x.prorate ? "checked" : ""}> Pay monthly salary by hours worked</label></div>
      <fieldset id="fPerms" class="sum" style="gap:8px" ${x.role === "owner" ? "hidden" : ""}><b>Screens this person can use</b>
        <div class="permgrid">${PERM_SCREENS.map(([k,l]) => `<label class="check"><input type="checkbox" data-fperm="${k}" ${(Array.isArray(x.perms) ? x.perms : DEFAULT_PERMS).includes(k) ? "checked" : ""}> ${l}</label>`).join("")}</div>
        <p class="note">Staff is for the owner only.</p></fieldset>
      <label class="check"><input type="checkbox" id="fActive" ${x.active !== false ? "checked" : ""}> Can log in</label>
      <p class="err" id="fErr"></p><button type="submit" class="primary">Save</button></form>
    ${w ? `<div class="sec"><h2>Shifts in ${esc(S.staffM)}</h2><div class="list">${w.sh.length ? [...w.sh].reverse().map(sh => `<div class="row" style="cursor:default;flex-wrap:wrap"><span class="main"><span class="t num">${esc(localDT(sh.start).replace("T", " "))} → ${sh.end ? esc(hm(sh.end)) : "now"}</span><span class="s">${hrsTxt(shiftHours(sh))}${sh.fixedBy ? " · end time fixed by owner" : ""}</span>${cashLine(sh)}</span><span class="end">${isOwner() ? `<label style="font-size:12px">End<input type="datetime-local" data-xshend="${esc(sh.id)}" value="${sh.end ? esc(localDT(sh.end)) : ""}" style="min-width:190px"></label>` : ""}</span></div>`).join("") : `<div class="empty">No shifts this month.</div>`}</div></div>` : ""}`);
}
document.addEventListener("click", ev => { const t = ev.target.closest("[data-hold],[data-approve]"); if (!t) return;
  if (t.dataset.approve !== undefined){ if (!isOwner()){ ev.preventDefault(); ev.stopImmediatePropagation(); toast("Only the owner can approve invoices."); return; }
    const by = $("#apBy"); if (by && S.staff?.name) by.value = S.staff.name; return; }
  const inv = S.invoices.find(i => i.id === t.dataset.hold); if (!inv || inv.status === "On Hold") return;
  const why = (inv.lines || []).map((l, k) => lineInUse(inv.id, String(l.lid ?? k))).find(Boolean);
  if (why){ ev.preventDefault(); ev.stopImmediatePropagation(); toast(`This invoice can't be put on hold because a line ${why}.`); }
}, true);
document.addEventListener("click", ev => { const t = ev.target.closest("[data-delline]"), el = t?.closest(".lineedit"); if (!el || !S.draft?.id || !el.dataset.lid) return;
  const why = lineInUse(S.draft.id, el.dataset.lid); if (!why) return;
  ev.preventDefault(); ev.stopImmediatePropagation(); toast(`This line can't be removed because ${why}. Cancel those first, or correct the line instead.`);
}, true);
document.addEventListener("click", ev => { const t = ev.target.closest("[data-tab],[data-tab-go],[data-xgo],#addBtn,#scanBtn"); if (!t) return;
  const k = t.id === "addBtn" || t.id === "scanBtn" ? "newinv" : t.dataset.tab || t.dataset.tabGo || t.dataset.xgo;
  if (k && !canUse(k)){ ev.preventDefault(); ev.stopImmediatePropagation(); toast("The owner has not given you this screen."); }
}, true);
/* Menu button shows or hides the list of screens; the choice is kept on this device */
function navShut(on){ document.body.classList.toggle("navshut", on); lsSet("erp.navShut", on);
  const m = document.querySelector("nav.tabs .navmenu"); if (m) m.setAttribute("aria-expanded", String(!on)); }
navShut(lsGet("erp.navShut") === true);

document.addEventListener("click", ev => { const t = ev.target.closest("button"); if (!t) return; const d = t.dataset;
  if (d.xmenu){ navShut(!document.body.classList.contains("navshut")); return; }
  if (d.xgo){ closeSheet(); S.tab = d.xgo; render(); return; }
  if (d.xlocksel !== undefined){ S.lockSel = d.xlocksel || null; S.lockPin = ""; S.lockErr = ""; if (S.lockSel && !pinOn()){ tryLogin(); return; } drawLock(); return; }
  if (d.xmypin){ myPinSheet(); return; }
  if (d.xpin !== undefined){ if ((S.lockPin || "").length < 6){ S.lockPin = (S.lockPin || "") + d.xpin; S.lockErr = ""; } drawLock(); if (S.lockPin.length === 6) tryLogin(); return; }
  if (d.xpinback){ S.lockPin = (S.lockPin || "").slice(0, -1); drawLock(); return; }
  if (d.xpinok){ tryLogin(); return; }
  if (d.xforgot){ pinReset(S.lockSel); return; }
  if (d.xstaff){ if (!isOwner()){ toast("Only the owner can do this."); return; } staffSheet(d.xstaff); return; }
  if (d.xendshift){ if (t.dataset.sure !== "1"){ t.dataset.sure = "1"; t.textContent = "Tap again to end shift"; setTimeout(() => { t.dataset.sure = ""; t.textContent = "End shift"; }, 4000); return; } if (curShift()) cashSheet("end"); else endShift(false); return; }
  if (d.xlock){ endShift(true); return; }
  if (d.xcashcount){ saveCashCount(d.xcashcount, t); return; }
  if (d.xcountopen){ cashSheet("open"); return; }
});
document.addEventListener("keydown", ev => { if (!$("#lockScreen") || !S.lockSel) return; if (/^\d$/.test(ev.key)){ S.lockPin = ((S.lockPin || "") + ev.key).slice(0, 6); drawLock(); } else if (ev.key === "Backspace"){ S.lockPin = (S.lockPin || "").slice(0, -1); drawLock(); } else if (ev.key === "Enter") tryLogin(); });
document.addEventListener("change", async ev => { const t = ev.target;
  if (t.id === "staffM" && t.value){ S.staffM = t.value; render(); }
  if (t.id === "fRole"){ const fp = $("#fPerms"); if (fp) fp.hidden = t.value === "owner"; }
  if (t.dataset.xshend && t.value){ if (!isOwner()){ toast("Only the owner can do this."); return; } const sh = E.shifts.find(x => x.id === t.dataset.xshend); const end = new Date(t.value).toISOString(); if (end <= sh.start){ toast("End must be after the start."); return; }
    try { await write("shifts/" + sh.id, {end, fixedBy:S.staff?.id || null}, true); toast("Shift end saved."); staffSheet(sh.staffId); } catch(e){ toast(e.message); } }
});
document.addEventListener("submit", async ev => { if (ev.target.id !== "staffForm") return; ev.preventDefault();
  if (!isOwner()){ toast("Only the owner can do this."); return; }
  const f = ev.target, err = $("#fErr"), isNew = f.dataset.id === "__new", id = isNew ? newId("ST") : f.dataset.id, name = $("#fName").value.trim(), pin = $("#fPin").value.trim();
  if (!name){ err.textContent = "Enter the name."; return; }
  if ((isNew || pin) && !/^\d{4,6}$/.test(pin)){ err.textContent = "PIN must be 4 to 6 digits."; return; }
  const old = E.staff.find(x => x.id === id) || {}, role = $("#fRole").value;
  if (!isNew && old.role === "owner" && role !== "owner" && activeStaff().filter(x => x.role === "owner").length < 2){ err.textContent = "Keep at least one owner."; return; }
  if (role !== "owner" && !activeStaff().some(x => x.role === "owner" && x.id !== id)){ err.textContent = "Add yourself as the owner first, so you keep every screen. Choose Role: Owner."; return; }
  const rate = parseNum($("#fRate").value), exp = parseNum($("#fExp").value);
  const doc = {...old, id, name, role, phone:$("#fPhone").value.trim(), payType:$("#fPay").value, rate:isNum(rate) ? rate : null, expHours:isNum(exp) ? exp : null, prorate:$("#fPro").checked, active:$("#fActive").checked, perms:[...document.querySelectorAll("[data-fperm]")].filter(c => c.checked).map(c => c.dataset.fperm), createdAt:old.createdAt || nowIso()};
  if (pin) doc.pinHash = await pinHash2(id, pin);
  // adding the first owner: the person at the device is the owner, so switch to them (ending any other open shift here)
  const first = isNew && role === "owner" && !hasOwner(), prevShift = first && S.session?.shiftId;
  if (first) S.staff = doc;
  try { await write("staff/" + id, doc); toast("Saved."); if (first){ S.staff = doc; const sh = {id:newId("SH"), staffId:id, staffName:name, start:nowIso(), end:null, device:DEVICE_ID}; S.session = {staffId:id, shiftId:sh.id}; lsSet("erp.session", S.session); await write("shifts/" + sh.id, sh); if (prevShift) await write("shifts/" + prevShift, {end:nowIso()}, true); } closeSheet(); render(); } catch(x){ err.textContent = x.message; }
});
setInterval(() => { const t = localDT(nowIso()).replace("T", " "); ["liveClock","lockClock","topClock"].forEach(i => { const el = document.getElementById(i); if (el && el.textContent !== t) el.textContent = t; }); }, 1000);
function staffAfterData(){
  // keep the signed-in person in step with the data; a shift ended elsewhere signs this device out
  if (S.session){ const st = activeStaff().find(x => x.id === S.session.staffId), sh = E.shifts.find(x => x.id === S.session.shiftId);
    if (st && sh && !sh.end){ S.staff = st; if (!S.homeDone){ S.homeDone = true; if (st.role !== "owner" && canUse("sell")) S.tab = "sell"; } } else if (E.staff.length && (E.shifts.length || !st)){ S.staff = null; if (sh?.end || !st){ S.session = null; lsSet("erp.session", null); } } }
  drawLock();
}

/* ---------- owner approval (audit F-02, F-04) ----------
   Screens only decide what people see. Sensitive actions also check here when they save: a member of staff can do them
   only if the owner types their PIN on the spot. */
// LTH, 15 Nov 2026: no waiting after a wrong PIN, on purpose ("remove it with no negotiations"). A wrong PIN only says so.
try { localStorage.removeItem("erp.pinFail"); } catch(e){ /* the old wait list is no longer used */ }
async function pinCheck(st, pin){
  const v2 = String(st.pinHash || "").startsWith("p2$");
  if ((v2 ? await pinHash2(st.id, pin) : await pinHash(st.id, pin)) !== st.pinHash) return {ok:false};
  if (!v2) write("staff/" + st.id, {pinHash:await pinHash2(st.id, pin)}, true).catch(() => {});
  return {ok:true};
}
/* forgot PIN (LTH, 15 Nov 2026): only an owner, and only by signing in again with the pharmacy's cloud email and password.
   The server checks the password and the member list, so a wrong guess here costs nothing on this device and nothing is unlocked
   without the cloud account. Staff who forget their PIN ask the owner, who sets a new one in Staff. */
function pinReset(id){
  const o = activeStaff().find(x => x.id === id && x.role === "owner"); if (!o || $("#pinReset")) return;
  const cloud = !!window.ERP_SYNC?.cfg?.();
  const el = document.createElement("div"); el.id = "pinReset"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); document.body.appendChild(el);
  el.innerHTML = `<form class="lockin" id="pinResetForm" autocomplete="off"><b>Set a new PIN for ${esc(o.name)}</b>
    <p class="note">Type the email and password you use for the pharmacy's cloud (Supabase). Your sales, stock and invoices are not touched.</p>
    ${cloud ? "" : `<p class="note">This device is not connected to the cloud. Also type the Project URL and the Publishable key (Supabase: Project Settings, then API Keys). They are only used to check your password once. This does not connect the device or change any records.</p>
      <label>Project URL<input id="rUrl" placeholder="https://xxxx.supabase.co" autocapitalize="none" autocorrect="off" spellcheck="false"></label>
      <label>Publishable key<input id="rKey" autocapitalize="none" autocorrect="off" spellcheck="false"></label>`}
    <label>Email<input id="rEmail" type="email" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(cloud ? window.ERP_SYNC.cfg().email || "" : "")}"></label>
    <label>Password<input id="rPass" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off"></label>
    <div class="grid2"><label>New PIN (4 to 6 digits)<input id="rPin" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6"></label><label>New PIN again<input id="rPin2" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6"></label></div>
    <p class="err" id="rErr"></p><button type="submit" class="primary" id="rGo">Set new PIN</button>
    <button type="button" data-rcancel="1">Cancel</button></form>`;
  if (S.lang === "ar") translate(el);
  const close = () => el.remove();
  el.addEventListener("click", ev => { ev.stopPropagation(); if (ev.target.closest("[data-rcancel]")) close(); });
  el.addEventListener("keydown", ev => { ev.stopPropagation(); if (ev.key === "Escape") close(); });
  el.addEventListener("submit", async ev => { ev.preventDefault(); ev.stopPropagation();
    const err = $("#rErr"), go = $("#rGo"), pin = $("#rPin").value.trim(), say = m => { err.textContent = m; if (S.lang === "ar") translate(err); };
    if (!/^\d{4,6}$/.test(pin)){ say("PIN must be 4 to 6 digits."); return; }
    if (pin !== $("#rPin2").value.trim()){ say("The two PINs are not the same."); return; }
    go.disabled = true; say("");
    try { if (!window.ERP_SYNC?.verify) throw new Error("The PIN can only be reset in the installed app.");
      await window.ERP_SYNC.verify($("#rEmail").value, $("#rPass").value, cloud ? null : $("#rUrl").value, cloud ? null : $("#rKey").value);
      const cur = E.staff.find(x => x.id === o.id); if (!cur || cur.role !== "owner") throw new Error("Only the owner can do this.");
      await write("staff/" + o.id, {pinHash:await pinHash2(o.id, pin), pinResetAt:nowIso()}, true);
      close(); S.lockSel = o.id; S.lockPin = ""; S.lockErr = ""; drawLock(); toast("New PIN saved. Enter it to start your shift."); syncNow();
    } catch(e){ say(e.message); go.disabled = false; }
  });
  setTimeout(() => $("#rPass")?.focus(), 0);
}
const pinErr = () => "Wrong PIN. Try again.";
/* change my own PIN (LTH, 15 Nov 2026): anyone signed in, after typing the PIN they have now. The owner can still set anyone's PIN in Staff. */
function myPinSheet(){
  const me = S.staff && E.staff.find(x => x.id === S.staff.id); if (!me) return;
  openSheet("Change PIN", `<form id="myPinForm" style="display:grid;gap:10px" autocomplete="off"><p class="note">${esc(me.name)}</p>
    ${me.pinHash ? `<label>PIN now<input id="mpOld" type="password" inputmode="numeric" autocomplete="current-password" maxlength="6"></label>` : ""}
    <div class="grid2"><label>New PIN (4 to 6 digits)<input id="mpNew" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6"></label><label>New PIN again<input id="mpNew2" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6"></label></div>
    ${me.role === "owner" ? `<p class="note">Forgot it? Lock the screen, tap your name, then Forgot PIN?</p>` : `<p class="note">Forgot it? Ask the owner to set a new one in Staff.</p>`}
    <p class="err" id="mpErr"></p><button type="submit" class="primary">Save new PIN</button></form>`);
  setTimeout(() => $(me.pinHash ? "#mpOld" : "#mpNew")?.focus(), 0);
}
document.addEventListener("submit", async ev => { if (ev.target.id !== "myPinForm") return; ev.preventDefault();
  const me = S.staff && E.staff.find(x => x.id === S.staff.id), err = $("#mpErr"), pin = $("#mpNew").value.trim(), say = m => { err.textContent = m; if (S.lang === "ar") translate(err); };
  if (!me) return;
  if (me.pinHash && !(await pinCheck(me, $("#mpOld").value.trim())).ok){ say("The PIN now is wrong."); return; }
  if (!/^\d{4,6}$/.test(pin)){ say("PIN must be 4 to 6 digits."); return; }
  if (pin !== $("#mpNew2").value.trim()){ say("The two PINs are not the same."); return; }
  try { await write("staff/" + me.id, {pinHash:await pinHash2(me.id, pin)}, true); closeSheet(); toast("New PIN saved."); } catch(e){ say(e.message); }
});
// resolves to the approving owner's id (the person themself when they are the owner), or null when cancelled
function ownerOK(why, o = {}){ // o.always: ask the PIN even when the owner is the one signed in
  const owners = activeStaff().filter(x => x.role === "owner" && x.pinHash);
  if (isOwner() && !(o.always && owners.length)) return Promise.resolve(S.staff?.id || "owner");
  if (!pinOn() && owners.length) return Promise.resolve(owners[0].id); // the owner switched PINs off: approvals need no PIN
  if (!owners.length) return Promise.resolve(null);
  return new Promise(done => {
    const st = {sel: owners.length === 1 ? owners[0].id : owners.find(x => x.id === S.staff?.id)?.id || null, pin:"", err:""};
    const el = document.createElement("div"); el.id = "ownerPin"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); document.body.appendChild(el);
    const finish = v => { el.remove(); document.removeEventListener("keydown", key, true); done(v); };
    const draw = () => { const o = owners.find(x => x.id === st.sel);
      el.innerHTML = `<div class="lockin"><b>Owner approval needed</b><ul class="note" style="margin:0;padding-inline-start:18px">${why.map(w => `<li>${esc(w)}</li>`).join("")}</ul>
        ${o ? `<p>${esc(o.name)}, enter your PIN to allow this.</p><div class="pindots">${[0,1,2,3,4,5].map(i => `<span class="${st.pin.length > i ? "on" : ""}"></span>`).join("")}</div><p class="err">${esc(st.err)}</p>
          <div class="pinpad">${[1,2,3,4,5,6,7,8,9].map(n => `<button type="button" data-opin="${n}">${n}</button>`).join("")}<button type="button" data-opinback="1" aria-label="Back">←</button><button type="button" data-opin="0">0</button><button type="button" class="primary" data-opinok="1">OK</button></div>`
        : `<div class="lockstaff">${owners.map(x => `<button type="button" data-osel="${esc(x.id)}"><b>${esc(x.name)}</b><span>Owner</span></button>`).join("")}</div>`}
        <button type="button" data-ocancel="1">Cancel</button></div>`;
      if (S.lang === "ar") translate(el); };
    const ok = async () => { const o = owners.find(x => x.id === st.sel); if (!o) return;
      if (st.pin.length < 4){ st.err = "PIN is 4 to 6 digits."; return draw(); }
      const r = await pinCheck(o, st.pin); st.pin = ""; if (r.ok) return finish(o.id); st.err = pinErr(r); draw(); };
    const press = d => { if (st.pin.length < 6) st.pin += d; st.err = ""; draw(); if (st.pin.length === 6) ok(); };
    el.addEventListener("click", ev => { const b = ev.target.closest("button"); ev.stopPropagation(); if (!b) return; const d = b.dataset;
      if (d.ocancel) return finish(null); if (d.osel){ st.sel = d.osel; return draw(); }
      if (d.opin !== undefined) return press(d.opin); if (d.opinback){ st.pin = st.pin.slice(0, -1); return draw(); } if (d.opinok) ok(); });
    const key = ev => { if (/^\d$/.test(ev.key) && st.sel) press(ev.key); else if (ev.key === "Backspace"){ st.pin = st.pin.slice(0, -1); draw(); } else if (ev.key === "Enter") ok(); else if (ev.key === "Escape") finish(null); else return; ev.preventDefault(); ev.stopPropagation(); };
    document.addEventListener("keydown", key, true); draw();
  });
}
const NEED_OWNER = "Not saved: this needs the owner's approval.";

/* ---------- actions ---------- */
function addToCart(pid, keep){
  const p = catalog().find(x => x.id === pid); if (!p) return;
  if (!keep && !S.cart.some(c => c.pid === pid)){ const alt = soonerSame(p); if (alt && !S.cart.some(c => c.pid === alt.q.id)){ soonerSheet(p, alt); return; } }
  const ex = S.cart.find(c => c.pid === pid && c.mode === "box");
  if (ex) ex.qty = n0(ex.qty) + 1; else S.cart.push({pid, mode:"box", qty:1, price:p.sellBox});
  S.sellQ = ""; saveCart(); render(); setTimeout(() => $("#sellQ")?.focus(), 0);
}
// one receipt number per bill: it is given the first time Save is pressed and kept with the bill until the sale is saved.
// A second tap, a retry after an error, or a bill reopened after the app closed saves the same receipt again, never a second sale.
async function saveSale(e){
  e.preventDefault(); if (S.saving) return; S.saving = true;
  try {
    const done = S.cartMeta.saleId && E.sales.find(s => s.id === S.cartMeta.saleId);
    if (done){ closeTab(S.tabAt); render(); toast("This sale was already saved."); receiptSheet(done.id); return; }
    if (!S.cartMeta.saleId){ S.cartMeta.saleId = newId("SL"); saveCart(); }
    await saveSaleNow();
  } finally { S.saving = false; }
}
async function saveSaleNow(){
  const force = S.oversell === true; S.oversell = false; // set only by the "Owner: sell anyway" button
  const err = $("#xErr"), cat = catalog(), byId = Object.fromEntries(cat.map(p => [p.id, p])), used = usedMap(true);
  const lines = S.cart.map(c => ({c, p: byId[c.pid]})).filter(x => x.p && n0(x.c.qty) > 0);
  if (!lines.length){ err.textContent = "Add at least one item."; return; }
  if (lines.some(x => !isNum(x.c.price))){ err.textContent = "Every item needs a price."; return; }
  const frac = lines.find(x => !Number.isInteger(n0(x.c.qty))); // audit P-06: no half bottles; a part of a box is sold as strips or tablets
  if (frac){ err.textContent = `${pname(frac.p)}: the quantity must be a whole number. To sell part of a box, choose the strip or tablet unit.`; return; }
  const debt = S.cartMeta.method === "debt" && debtOn();
  let customerId = S.cartMeta.customerId || null;
  if (debt && !customerId){ err.textContent = "Choose the customer for a debt sale."; return; }
  const newName = customerId === "__new" ? ($("#xCName")?.value || "").trim() : ""; if (customerId === "__new" && !newName){ err.textContent = "Enter the customer's name."; return; }
  const out = [], why = [], short = []; let overs = false;
  for (const {c, p} of lines){
    let need = r6(n0(c.qty) * unitPer(p, c.mode)); const alloc = [];
    for (const b of stockOf(p, used).bs){ if (need <= 0) break; if (b.expired || b.left <= 0) continue; const q = r6(Math.min(b.left, need)); alloc.push({key:b.key, batch:b.batch, expiry:b.expiry, q, per:p.sub, cost: isNum(b.cost) ? b.cost : null}); const ux = used[b.key] || (used[b.key] = {b:0, raw:0}); ux.b += q / p.sub; need = r6(need - q); }
    if (need > 0){ // stock found at a stocktake has no batch: it is sold after the batches, at the newest cost
      const st = stockOf(p, used), free = r6(st.good - st.bs.filter(b => !b.expired && b.left > 0).reduce((a, b) => a + b.left, 0));
      if (free > 0){ const q = r6(Math.min(free, need)), ak = "adj:" + p.id; alloc.push({key:ak, batch:"", expiry:"", q, per:p.sub, cost:subCostNow(p)}); const ux = used[ak] || (used[ak] = {b:0, raw:0, c:0}); ux.b += q / p.sub; need = r6(need - q); } }
    if (need > 0){ if (!force){ short.push({p, want:r6(n0(c.qty) * unitPer(p, c.mode)), avail:r6(n0(c.qty) * unitPer(p, c.mode) - need)}); continue; }
      alloc.push({key:"adj:" + p.id, batch:"", expiry:"", q:need, per:p.sub, cost:subCostNow(p)}); why.push(`Sell ${pname(p)} past the stock (${qtyText(p, need)} more than shown)`); overs = true; }
    const list = floorPrice(p, c.mode); if (!isNum(list)) why.push(`${pname(p)} has no set price (sold at ${f0(c.price)} IQD)`); else if (wIQD(c.price) < list) why.push(`${pname(p)} at ${f0(c.price)} instead of ${f0(list)} IQD`);
    out.push({pid:p.id, name:pname(p), mode:c.mode, unit: unitName(p, c.mode), per:unitPer(p, c.mode), qty:n0(c.qty), price:wIQD(c.price), total:lineTot(c), alloc});
  }
  if (short.length){ // checked again here, at the moment of saving: never sold past zero without the owner
    short.forEach(x => STOCK.log("blocked_sale", {pid:x.p.id, name:pname(x.p), want:x.want, avail:x.avail}));
    // kept in S so the message stays when the screen redraws (the alert record above redraws it), until the cart changes
    S.sellErr = {cart:JSON.stringify(S.cart), html: short.map(x => `<span style="display:block">${esc(STOCK.shortText(x.p, x.avail))}</span>`).join("") + `<button type="button" data-xoversell="1" style="margin-top:8px">Owner: sell anyway (owner PIN)</button>`};
    err.innerHTML = S.sellErr.html; return; }
  S.sellErr = null;
  const {sub, disc} = cartTotals(lines.map(x => x.c), S.cartMeta);
  const pay = cartPay(sub - disc), method = pay.method;
  if (pay.over){ err.textContent = `The card amount is more than the total (${f0(sub - disc)} IQD).`; return; }
  const given = pay.cash > 0 ? parseNum($("#xGiven")?.value) : null; // audit P-07: cash received is for the cash part
  if (isNum(given) && wIQD(given) < pay.cash){ err.textContent = method === "split" ? `Cash received (${f0(given)} IQD) is less than the cash part (${f0(pay.cash)} IQD).` : `Cash received (${f0(given)} IQD) is less than the total (${f0(sub - disc)} IQD). Take the rest${debtOn() ? `, or choose "On debt"` : ", or put part on the card"}.`; return; }
  const discMax = Math.floor(sub * n0(E.cfg.staffDiscPct) / 100); if (disc > discMax) why.push(`Discount ${f0(disc)} IQD (staff may give up to ${f0(discMax)})`);
  let approvedBy = null; if (why.length && (!isOwner() || overs)){ approvedBy = await ownerOK(why, {always:overs}); if (!approvedBy){ err.textContent = NEED_OWNER; return; } }
  const ops = []; // the sale, a new customer and the chronic card's month are saved together, all or none
  if (customerId === "__new"){ customerId = newId("CU"); ops.push({path:"customers/" + customerId, data:{id:customerId, name:newName, phone:($("#xCPhone")?.value || "").trim(), createdAt:nowIso()}}); }
  const id = S.cartMeta.saleId, d = today(), pre = d.replace(/-/g,"").slice(2) + "-" + DEVICE_ID.slice(1, 4).toUpperCase() + "-", no = pre + String(E.sales.filter(s => s.date === d && String(s.no || "").startsWith(pre)).length + 1).padStart(3,"0");
  const sale = {id, no, date:d, at:nowIso(), staffId:S.staff?.id || null, staffName:S.staff?.name || "", shiftId:S.session?.shiftId || null, lines:out, subtotal:sub, discount:disc, ...(disc && S.cartMeta.discMode === "pct" ? {discPct:n0(S.cartMeta.discPct)} : {}), total:sub - disc, method, ...(method === "split" ? {card:pay.card, cash:pay.cash} : {}), ...((method === "card" || method === "split") && pay.via !== "card" ? {via:pay.via} : {}), customerId, chronicId:S.cartMeta.chronicId || null, createdBy:S.meId, ...(isNum(given) ? {given:wIQD(given), change:wIQD(given) - pay.cash} : {}), ...(approvedBy ? {approvedBy, approvedFor:why} : {})};
  try {
    ops.push({path:"sales/" + id, data:sale});
    if (sale.chronicId){ const ch = E.chronic.find(x => x.id === sale.chronicId); if (ch) ops.push({path:"chronic/" + ch.id, data:{given:{...(ch.given || {}), [ym(d)]:id}}, merge:true}); }
    await writeMany(ops);
    closeTab(S.tabAt); render(); toast(sale.change > 0 ? `Sale saved. Give back ${f0(sale.change)} IQD.` : "Sale saved."); receiptSheet(id, sale);
  } catch(x){ err.textContent = x.message; S.sellErr = {cart:JSON.stringify(S.cart), html:esc(x.message)}; } // kept when the screen redraws
}
const viaPaid = (s, split) => ({card:["Paid by card", "Paid by cash and card"], zain:["Paid by Zain Cash", "Paid by cash and Zain Cash"], qi:["Paid by Qi card", "Paid by cash and Qi card"]})[viaOf(s)][split ? 1 : 0];
const PAPER = () => E.cfg.paper === "58" ? "58" : "80"; // receipt printer roll width; 80 mm prints 72 mm wide, 58 mm prints 48 mm
function receiptHtml(s){
  const cu = E.customers.find(c => c.id === s.customerId);
  return `<div id="receipt" style="font-family:var(--mono);font-size:13px;background:#fff;color:#000;padding:12px;border-radius:8px;max-width:320px;margin:0 auto">
    <div style="text-align:center;font-weight:600">${esc(E.cfg.name || "صيدلية ريحانة · Raihana Pharmacy")}</div>${E.cfg.phone ? `<div style="text-align:center">${esc(E.cfg.phone)}</div>` : ""}
    <div style="text-align:center">Receipt ${esc(s.no)} · ${esc(s.date)} ${esc(hm(s.at))}</div>${s.staffName ? `<div style="text-align:center">Pharmacist: ${esc(s.staffName)}</div>` : ""}<hr>
    ${(s.lines || []).map(l => `<div>${esc(l.name)}</div><div style="display:flex;justify-content:space-between"><span>${l.qty} ${esc(l.unit)} × ${Math.round(l.price).toLocaleString("en-US")}</span><span>${Math.round(l.total).toLocaleString("en-US")}</span></div>`).join("")}<hr>
    ${s.discount ? `<div style="display:flex;justify-content:space-between"><span>Discount${s.discPct ? ` ${s.discPct}%` : ""}</span><span>−${Math.round(s.discount).toLocaleString("en-US")}</span></div>` : ""}
    <div style="display:flex;justify-content:space-between;font-weight:600"><span>Total IQD</span><span>${Math.round(s.total).toLocaleString("en-US")}</span></div>
    ${s.method === "split" ? `<div style="display:flex;justify-content:space-between"><span>${viaName(s)}</span><span>${Math.round(payOf(s).card).toLocaleString("en-US")}</span></div>${isNum(s.given) ? "" : `<div style="display:flex;justify-content:space-between"><span>Cash</span><span>${Math.round(payOf(s).cash).toLocaleString("en-US")}</span></div>`}` : ""}
    ${isNum(s.given) ? `<div style="display:flex;justify-content:space-between"><span>Cash</span><span>${Math.round(s.given).toLocaleString("en-US")}</span></div><div style="display:flex;justify-content:space-between"><span>Change</span><span>${Math.round(s.change).toLocaleString("en-US")}</span></div>` : ""}
    <div>${s.method === "debt" ? `On debt: ${esc(cu?.name || "")}` : s.method === "card" ? `${viaPaid(s)}${cu ? " · " + esc(cu.name) : ""}` : s.method === "split" ? `${viaPaid(s, true)}${cu ? " · " + esc(cu.name) : ""}` : `Paid cash${cu ? " · " + esc(cu.name) : ""}`}</div><div style="text-align:center;margin-top:6px">شكراً لزيارتكم</div></div>`;
}
function receiptSheet(id, fresh){
  const s = fresh || E.sales.find(x => x.id === id); if (!s) return;
  openSheet("Receipt " + (s.no || ""), `${receiptHtml(s)}
    <div class="actions"><button type="button" class="primary" data-xprint="${esc(s.id)}">Print receipt</button>${s.voided ? `<span class="pill bad">Cancelled</span>` : S.readOnly ? "" : `${(s.lines || []).some((l, i) => returnedOf(s.id, i) < n0(l.qty)) ? `<button type="button" data-xsaleret="${esc(s.id)}">Return items</button>` : ""}<button type="button" class="danger" data-xsalevoid="${esc(s.id)}">Cancel sale (stock goes back)</button>`}</div>
    ${saleReturns(s.id).filter(m => m.rq).length ? `<div class="sec"><h2>Returns</h2><div class="list">${saleReturns(s.id).filter(m => m.rq).map(m => { const l = s.lines?.[m.saleLine] || {}; return `<div class="row" style="cursor:default"><span class="main"><span class="t">${esc(l.name || "")} · <span class="num">${m.rq}</span> ${esc(l.unit || "")}</span><span class="s">${esc(m.date)} · ${esc(m.reason)}${m.note ? " · " + esc(m.note) : ""}</span></span><span class="end num">−${iqd(m.refund)}</span></div>`; }).join("")}</div></div>` : ""}
    ${s.voided && s.voidReason ? `<p class="note">Cancelled: ${esc(s.voidReason)}</p>` : ""}
    ${window.ERP_MODE === "claude" ? `<p class="note">Printing works in the installed app. On claude.ai you can show this screen to the customer.</p>` : ""}
    <div class="sec"><h2>Batches used</h2><div class="list">${(s.lines || []).map(l => `<div class="row" style="cursor:default"><span class="main"><span class="t">${esc(l.name)}</span><span class="s">${(l.alloc || []).map(a => `${a.batch ? "batch " + esc(a.batch) : "no batch"}${a.expiry ? " exp " + esc(a.expiry) : ""} × ${a.q}`).join(", ")}</span></span></div>`).join("")}</div></div>`);
}
function giveChronic(id){
  const c = E.chronic.find(x => x.id === id); if (!c) return; const cat = catalog(), byId = Object.fromEntries(cat.map(p => [p.id, p]));
  const open = S.tabs.findIndex(t => t.meta?.chronicId === c.id); if (open >= 0) S.tabAt = open; else if (S.cart.length) newTab();
  S.cart = (c.meds || []).filter(m => byId[m.pid]).map(m => { const p = byId[m.pid]; const mode = unitModes(p).includes(m.mode) ? m.mode : "box"; return {pid:m.pid, mode, qty:n0(m.qty), price:lvlPrice(p, mode)}; });
  const cu = E.customers.find(x => x.id === c.customerId);
  S.cartMeta = {chronicId:c.id, customerId: cu ? cu.id : null}; saveCart(); closeSheet(); S.tab = "sell"; render(); window.scrollTo(0,0);
}
function returnSheet(id){
  const s = E.sales.find(x => x.id === id); if (!s || s.voided) return;
  openSheet("Return items", `<form id="retForm" data-id="${esc(s.id)}" style="display:grid;gap:12px"><p class="note">Receipt <span class="num">${esc(s.no)}</span> · ${esc(s.date)}</p>
    ${(s.lines || []).map((l, i) => { const left = r6(n0(l.qty) - returnedOf(s.id, i)); return `<label><span>${esc(l.name)}</span> <span class="note">sold <span class="num">${l.qty}</span> ${esc(l.unit)}${left < n0(l.qty) ? ` · <span class="num">${left}</span> can still come back` : ""}</span><input class="num" inputmode="numeric" data-xrq="${i}" placeholder="0" ${left <= 0 ? "disabled" : ""}></label>`; }).join("")}
    <label>What happens to the items<select id="rWhere"><option value="shelf">Back on the shelf (stock goes back)</option><option value="damaged">Damaged or opened (stock stays out)</option></select></label>
    <label>Reason<input id="rReason"></label>
    ${s.method === "split" ? `<label>Give the refund back by<select id="rBy"><option value="cash">Cash, from the cash box</option><option value="card">${viaName(s)}</option></select></label>` : ""}
    <p class="note"><span>${s.method === "split" ? `This receipt was paid ${esc(payText(s))} IQD.` : s.method === "debt" ? "The refund comes off the customer's debt." : s.method === "card" ? ({card:"The refund goes back to the customer's card, not from the cash box.", zain:"The refund goes back to the customer's Zain Cash, not from the cash box.", qi:"The refund goes back to the customer's Qi card, not from the cash box."})[viaOf(s)] : "The refund is paid from the cash box."}</span> <span>Needs the owner's PIN.</span></p>
    <p class="err" id="rErr"></p><button type="submit" class="primary">Save return</button></form>`);
}
async function saveReturn(f){
  const s = E.sales.find(x => x.id === f.dataset.id), err = $("#rErr"); if (!s || s.voided) return;
  const picks = [...f.querySelectorAll("[data-xrq]")].map(el => ({i:+el.dataset.xrq, q:parseNum(el.value)})).filter(x => isNum(x.q) && x.q !== 0);
  if (!picks.length){ err.textContent = "Enter how many come back."; return; }
  for (const x of picks){ const l = s.lines[x.i], left = r6(n0(l.qty) - returnedOf(s.id, x.i));
    if (!(x.q > 0) || !Number.isInteger(x.q)){ err.textContent = `${l.name}: enter a whole number.`; return; }
    if (x.q > left + 1e-9){ err.textContent = `${l.name}: only ${left} ${l.unit} can come back from this receipt.`; return; } }
  const reason = $("#rReason").value.trim(), shelf = $("#rWhere").value === "shelf"; if (!reason){ err.textContent = "Write the reason for the return."; return; }
  const share = n0(s.subtotal) > 0 ? 1 - n0(s.discount) / n0(s.subtotal) : 1; // the receipt discount is shared out over the lines
  const parts = picks.map(x => { const l = s.lines[x.i]; return {x, l, refund: wIQD(x.q * n0(l.total) / n0(l.qty) * share)}; }), total = parts.reduce((a, y) => a + y.refund, 0);
  const by = await ownerOK([`Return ${parts.map(y => `${y.x.q} ${y.l.unit} ${y.l.name}`).join(", ")} from receipt ${s.no} (refund ${iqd(total)})`]); if (!by){ err.textContent = NEED_OWNER; return; }
  const rid = newId("RT"), at = nowIso(), recs = [], refundBy = s.method === "debt" ? "debt" : s.method === "card" ? "card" : s.method === "split" && $("#rBy")?.value === "card" ? "card" : "cash";
  for (const {x, l, refund} of parts){
    const base = {pid:l.pid, saleId:s.id, saleNo:s.no, saleLine:x.i, returnId:rid, customerId:s.customerId || null, refundBy, note:reason, date:today(), at, staffId:S.staff?.id || null, approvedBy:by};
    const alloc = l.alloc || [];
    if (!shelf){ recs.push({...base, key:alloc[0]?.key || "adj:" + l.pid, q:0, per:alloc[0]?.per ?? null, cost:0, reason:"Customer return (damaged)", rq:x.q, refund}); continue; }
    let units = r6(x.q * n0(l.per)), first = true;
    for (const a of [...alloc].reverse()){ if (units <= 1e-9) break; // newest batch taken goes back first, never more than this receipt took from it
      const back = [...saleReturns(s.id), ...recs].filter(m => m.key === a.key && m.saleLine === x.i).reduce((t, m) => t - n0(m.q), 0), q = r6(Math.min(units, n0(a.q) - back)); if (q <= 0) continue;
      recs.push({...base, key:a.key, q:-q, per:a.per, cost:a.cost, reason:"Customer return", rq: first ? x.q : 0, refund: first ? refund : 0}); first = false; units = r6(units - q); }
  }
  try { await writeMany(recs.map((r, i) => { const mid = newId("MV") + i; return {path:"moves/" + mid, data:{id:mid, ...r}}; })); } // all lines of the return, or none
  catch(e){ err.textContent = e.message; return; }
  closeSheet(); toast(`Return saved. Refund ${iqd(total)}.`); receiptSheet(s.id);
}
async function cancelSale(id){
  const s = E.sales.find(x => x.id === id), reason = ($("#voidReason")?.value || "").trim(); if (!s) return;
  if (saleReturns(id).length){ toast("Items from this receipt were already returned. Return the rest instead of cancelling."); return; }
  if (!reason){ toast("Write the reason for cancelling."); $("#voidReason")?.focus(); return; }
  const by = await ownerOK([`Cancel receipt ${s.no} (${iqd(s.total)})`]); if (!by){ toast(NEED_OWNER); return; }
  try {
    const ops = [{path:"sales/" + id, data:{voided:true, voidedAt:nowIso(), voidReason:reason, voidedBy:S.staff?.id || null, approvedBy:by}, merge:true}];
    const ch = s.chronicId && E.chronic.find(c => c.id === s.chronicId), m = ch && Object.keys(ch.given || {}).find(k => ch.given[k] === id);
    if (m){ const g = {...ch.given}; delete g[m]; ops.push({path:"chronic/" + ch.id, data:{given:g}, merge:true}); }
    await writeMany(ops);
    closeSheet(); toast("Sale cancelled. Stock is back.");
  } catch(e){ toast(e.message); }
}
async function cancelRecord(coll, id, what, after){
  const by = await ownerOK([`Cancel ${what}`]); if (!by){ toast(NEED_OWNER); return; }
  try { await write(coll + "/" + id, {voided:true, voidedAt:nowIso(), voidedBy:S.staff?.id || null, approvedBy:by}, true); after(); } catch(e){ toast(e.message); }
}
async function backupAll(btn){
  if (!S.dl){ toast("Download isn't available here."); return; } btn.disabled = true;
  try {
    const data = {app:"Raihana ERP", version:1, exportedAt:nowIso(), collections:{suppliers:S.suppliers, invoices:S.invoices, payments:S.allPayments || S.payments, credits:S.allCredits, meta:Object.entries(S.meta || {}).map(([id, v]) => ({id, ...v})), products:E.prods, sales:E.sales, moves:E.moves, customers:E.customers, custpays:E.custpays, chronic:E.chronic, expenses:E.expenses, closes:E.closes, counts:E.counts, staff:E.staff, shifts:E.shifts, journal:E.journal}};
    await S.dl.save({filename:`Raihana_ERP_Backup_${today()}.json`, data:new Blob([JSON.stringify(data)], {type:"application/json"})});
    toast("Backup saved."); window.markBackup?.();
  } catch(e){ toast(e?.code === "declined" ? "Download cancelled." : "Backup failed. Try again."); } finally { btn.disabled = false; }
}
/* restore (audit F-03): shows what will change first, adds records that are missing, and replaces a record only when the
   file's copy is newer. A record changed or cancelled on this device after the backup is always kept as it is. */
const RESTORE_COLLS = ["journal","suppliers","invoices","payments","credits","meta","products","sales","moves","customers","custpays","chronic","expenses","closes","counts","staff","shifts","events"];
const recStamp = d => [d?.lastAt, d?.updatedAt, d?.voidedAt, d?.deletedAt, d?.staffAt, d?.at, d?.createdAt].filter(x => typeof x === "string").sort().pop() || "";
function deviceColl(coll){
  return ({suppliers:S.suppliers, invoices:S.invoices, payments:S.allPayments || S.payments, credits:S.allCredits || S.credits, meta:Object.entries(S.meta || {}).map(([id, v]) => ({id, ...v})),
    products:E.prods, sales:E.sales, moves:E.moves, customers:E.customers, custpays:E.custpays, chronic:E.chronic, expenses:E.expenses, closes:E.closes, counts:E.counts, staff:E.staff, shifts:E.shifts, journal:E.journal})[coll] || [];
}
function restorePlan(j){
  const plan = {add:[], replace:[], keep:0, same:0};
  for (const coll of RESTORE_COLLS){ const have = new Map(deviceColl(coll).map(d => [d.id, d]));
    for (const doc of j.collections?.[coll] || []){ if (!doc || typeof doc.id !== "string" || !doc.id || doc.id.includes("/")) continue;
      const cur = have.get(doc.id);
      if (!cur){ plan.add.push([coll, doc]); continue; }
      if (JSON.stringify(cur) === JSON.stringify(doc)){ plan.same++; continue; }
      const gone = x => !!(x.voided || x.deleted);
      if (gone(cur) && !gone(doc)) { plan.keep++; continue; }        // never bring back something cancelled here
      if (recStamp(doc) > recStamp(cur)) plan.replace.push([coll, doc]); else plan.keep++; } }
  return plan;
}
async function restoreFile(file){
  let j; try { j = JSON.parse(await file.text()); if (!j || typeof j.collections !== "object") throw 0; } catch(e){ toast("That file couldn't be restored. Choose a Raihana ERP backup file."); return; }
  const plan = S.restore = restorePlan(j), byColl = list => Object.entries(list.reduce((m, [c]) => (m[c] = (m[c] || 0) + 1, m), {})).map(([c, n]) => `${c} ${n}`).join(", ") || "none";
  openSheet("Restore backup", `<div class="sum"><div class="r"><span>Backup made</span><span class="num">${esc(String(j.exportedAt || "").slice(0,16).replace("T", " ") || "unknown")}</span></div>
    <div class="r"><span>Missing here, will be added</span><span class="num">${plan.add.length}</span></div><p class="note">${esc(byColl(plan.add))}</p>
    <div class="r"><span>Newer in the file, will replace</span><span class="num">${plan.replace.length}</span></div><p class="note">${esc(byColl(plan.replace))}</p>
    <div class="r"><span>Changed or cancelled here after the backup, kept</span><span class="num">${plan.keep}</span></div>
    <div class="r"><span>Already the same</span><span class="num">${plan.same}</span></div></div>
    <p class="note">Nothing is deleted. Records you changed or cancelled after this backup stay as they are.</p><p class="err" id="rsErr"></p>
    <button type="button" class="primary" data-xrestore="1" ${plan.add.length + plan.replace.length ? "" : "disabled"}>Restore ${plan.add.length + plan.replace.length} records</button>`);
}
async function restoreRun(btn){
  const plan = S.restore; if (!plan) return; if (!isOwner()){ toast("Only the owner can do this."); return; }
  btn.disabled = true; let n = 0;
  try { for (const [coll, doc] of [...plan.add, ...plan.replace]){ await write(coll + "/" + doc.id, doc); n++; } S.restore = null; closeSheet(); toast(`Restored ${n} records.`); }
  catch(e){ $("#rsErr").textContent = `${e.message} ${n} records were restored before the stop; restoring the same file again finishes the rest.`; btn.disabled = false; }
}
async function camScan(){
  if (!window.BarcodeDetector) return;
  openSheet("Scan barcode", `<video id="camV" playsinline muted style="width:100%;border-radius:10px;background:#000"></video><p class="note">Point the camera at the barcode.</p>`);
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}}); } catch { $("#sheetBody").innerHTML = `<p>Camera not allowed. Allow camera access for this app, or type the barcode.</p>`; return; }
  const v = $("#camV"); v.srcObject = stream; await v.play().catch(() => {});
  const det = new BarcodeDetector(); let on = true;
  const stop = () => { on = false; stream.getTracks().forEach(t => t.stop()); };
  const obs = new MutationObserver(() => { if ($("#sheet").hidden){ stop(); obs.disconnect(); } }); obs.observe($("#sheet"), {attributes:true});
  const loop = async () => { if (!on) return; try { const r = await det.detect(v); if (r[0]){ stop(); closeSheet(); handleCode(r[0].rawValue); return; } } catch {} requestAnimationFrame(loop); };
  loop();
}
function handleCode(code){
  const p = catalog().find(x => x.barcode && x.barcode === code.trim());
  if (p) addToCart(p.id); else { S.sellQ = code; render(); toast("No item has this barcode yet. Add it to the item under Stock."); }
}

document.addEventListener("click", ev => {
  const t = ev.target.closest("button"); if (!t) return; const d = t.dataset;
  if (d.xadd){ addToCart(d.xadd); return; }
  if (d.xtab !== undefined){ S.tabAt = +d.xtab; saveCart(); render(); return; }
  if (d.xnewtab){ newTab(); render(); setTimeout(() => $("#sellQ")?.focus(), 0); return; }
  if (d.xclosetab){ if (S.cart.length && t.dataset.sure !== "1"){ t.dataset.sure = "1"; t.textContent = "Tap again to close"; return; } closeTab(S.tabAt); render(); return; }
  if (d.xstep !== undefined){ const c = S.cart[+d.xstep]; c.qty = Math.max(1, n0(c.qty) + +d.d); saveCart(); render(); return; }
  if (d.xprf){ S.pr.f = d.xprf; prSave(); S.tab = "pricing"; render(); return; }
  if (d.xprsel){ S.pr.sel = d.xprsel === "none" ? [] : [...document.querySelectorAll("[data-xprck]")].map(x => x.dataset.xprck); prSave(); render(); return; }
  if (d.xprmode){ S.pr.mode = d.xprmode; prSave(); render(); return; }
  if (d.xprapply){ const pct = parseNum(S.pr.pct); if (!isNum(pct)){ toast("Type the % first."); return; }
    if (S.pr.mode === "margin" && !(pct < 100)){ toast("A profit margin must be under 100%."); return; }
    if (S.pr.mode === "markup" && !(pct > -100)){ toast("A markup must be above −100%."); return; }
    const ids = d.xprapply === "sel" ? S.pr.sel : [...document.querySelectorAll("[data-xprck]")].map(x => x.dataset.xprck); let n = 0, skip = 0;
    const cat = catalog(); for (const id of ids){ const p = cat.find(x => x.id === id), c = p && lastCostBox(p); if (!isNum(c)){ skip++; continue; } if (!(c > 0)){ skip++; continue; } const rr = +S.pr.round || 1, rs = Math.min(rr, 250), at = cost => PRICING.price(cost, pct, S.pr.mode);
      prSet(id, "box", roundTo(at(c), rr)); if (p.midName) prSet(id, "mid", Math.max(rs, roundTo(at(c / (p.sub / p.midN)), rs))); if (p.sub > 1) prSet(id, "sub", Math.max(rs, roundTo(at(c / p.sub), rs))); n++; }
    render(); toast(`${n} prices filled in. Check them, then tap Save.${skip ? ` ${skip} items have no cost.` : ""}`); return; }
  if (d.xprdrop){ S.pr.edits = {}; prSave(); render(); toast("Changes undone."); return; }
  if (d.xprsave){ prSaveAll(t, S.pr.edits, "Pricing").then(n => { S.pr.edits = {}; prSave(); render(); toast(`${n} prices saved.`); }).catch(e => toast(e.message)); return; }
  if (d.ximp){ pickSheet(readPriceFile); return; }
  if (d.ximsave){ const I = S.imp, use = I.out.filter(o => o.use && o.pid && o.price), bar = $("#imBar").checked, edits = {};
    if (!use.length){ $("#imErr").textContent = "Tick at least one row."; return; }
    for (const o of use){ const p = catalog().find(x => x.id === o.pid); edits[o.pid] = {box:o.price, ...(o.mid && p?.midName ? {mid:o.mid} : {}), ...(o.sub && p?.sub > 1 ? {sub:o.sub} : {}), ...(bar && o.bc ? {barcode:o.bc} : {})}; }
    prSaveAll(t, edits, "Import: " + I.file).then(n => { closeSheet(); S.imp = null; render(); toast(`${n} prices saved.`); }).catch(e => { $("#imErr").textContent = e.message; }); return; }
  if (d.xper){ S.sellPeriod = d.xper; lsSet("erp.sellPeriod", d.xper); render(); return; }
  if (d.xrm !== undefined){ S.cart.splice(+d.xrm, 1); if (!S.cart.length) S.cartMeta = {}; saveCart(); render(); return; }
  if (d.xclear){ S.cart = []; S.cartMeta = {}; saveCart(); render(); return; }
  if (d.xphotodel){ const f = t.closest("form"); S.prodPhoto = {id:f?.dataset.id, v:null}; const b = $("#pPhotoBox"); if (b) b.innerHTML = ""; t.remove(); return; }
  if (d.xpane){ S.posPane = d.xpane; render(); $("#view")?.scrollTo(0, 0); return; }
  if (d.xdisc){ if ((S.cartMeta.discMode || "iqd") !== d.xdisc){ S.cartMeta.discMode = d.xdisc; S.cartMeta.disc = null; S.cartMeta.discPct = null; saveCart(); render(); setTimeout(() => $("#xDisc")?.focus(), 0); } return; }
  if (d.xpay){ const v = VIA[d.xpay] ? d.xpay : null; S.cartMeta.method = v ? "card" : d.xpay; if (v) S.cartMeta.via = v; if (d.xpay !== "debt") S.cartMeta.card = null; saveCart(); render(); return; }
  if (d.xsale){ receiptSheet(d.xsale); return; }
  if (d.xsaleret){ returnSheet(d.xsaleret); return; }
  if (d.xprint){ const s = E.sales.find(x => x.id === d.xprint); if (!s) return; const pa = $("#printArea"); pa.dataset.paper = PAPER(); pa.innerHTML = receiptHtml(s); try { window.print(); } catch {} return; }
  if (d.xsalevoid){ if (t.dataset.sure !== "1"){ t.dataset.sure = "1"; t.textContent = "Confirm cancel"; t.insertAdjacentHTML("beforebegin", `<label style="flex-basis:100%">Reason for cancelling<input id="voidReason"></label>`); if (S.lang === "ar") translate(t.parentElement); $("#voidReason").focus(); return; }
    cancelSale(d.xsalevoid); return; }
  if (d.xprod){ if (!canUse("stock")){ toast("The owner has not given you this screen."); return; } prodSheet(d.xprod); return; }
  if (d.xsf){ S.stockF = d.xsf; render(); return; }
  if (d.xchr){ chrSheet(d.xchr); return; }
  if (d.xgive){ giveChronic(d.xgive); return; }
  if (d.xgivenoff || d.xungive){ const c = E.chronic.find(x => x.id === (d.xgivenoff || d.xungive)); const g = {...(c.given || {})}; if (d.xgivenoff) g[ym()] = "manual"; else delete g[ym()];
    write("chronic/" + c.id, {given:g}, true).then(() => { toast(d.xgivenoff ? "Marked given this month." : "Marked not given."); chrSheet(c.id); }).catch(e => toast(e.message)); return; }
  if (d.xcpick){ S.chrMeds.push({pid:d.xcpick, qty:1, mode:"box"}); $("#cAddQ").value = ""; $("#cErr").textContent = ""; drawChrMeds(); drawChrPick(); return; }
  if (d.xcrm !== undefined){ S.chrMeds.splice(+d.xcrm, 1); drawChrMeds(); drawChrPick(); return; }
  if (d.xchrdel){ if (t.dataset.sure !== "1"){ t.dataset.sure = "1"; t.textContent = "Tap again to delete"; return; }
    write("chronic/" + d.xchrdel, {deleted:true, deletedAt:nowIso()}, true).then(() => { closeSheet(); toast("Card deleted."); }).catch(e => toast(e.message)); return; }
  if (d.xcust){ custSheet(d.xcust); return; }
  if (d.xcpvoid){ if (t.dataset.sure !== "1"){ t.dataset.sure = "1"; t.textContent = "Tap again to cancel"; return; } const x = E.custpays.find(y => y.id === d.xcpvoid);
    cancelRecord("custpays", d.xcpvoid, `customer payment ${iqd(x?.amount)}`, () => { toast("Payment cancelled."); custSheet(x?.customerId); }); return; }
  if (d.xexp){ openSheet("Add expense", `<form id="expForm" style="display:grid;gap:12px"><div class="grid2"><label>Type<select id="eCat">${EXP_CATS.map(c => `<option>${c}</option>`).join("")}</select></label><label>Date<input id="eDate" type="date" value="${today()}"></label></div><label>Amount (IQD)<input id="eAmt" class="num" inputmode="numeric" required></label><label class="check"><input type="checkbox" id="eCash" checked> Paid from the cash box</label><label>Note<input id="eNote"></label><p class="err" id="eErr"></p><button type="submit" class="primary">Save expense</button></form>`); return; }
  if (d.xexpvoid){ if (t.dataset.sure !== "1"){ t.dataset.sure = "1"; t.textContent = "Tap again to cancel"; return; } const x = E.expenses.find(y => y.id === d.xexpvoid);
    cancelRecord("expenses", d.xexpvoid, `expense ${x?.category || ""} ${iqd(x?.amount)}`, () => toast("Expense cancelled.")); return; }
  if (d.xbackup){ backupAll(t); return; }
  if (d.xrestore){ restoreRun(t); return; }
  if (d.xsync){ window.ERP_SYNC?.run(); toast("Syncing…"); return; }
  if (d.xclearconf){ window.ERP_SYNC?.clearConflicts(); render(); return; }
  if (d.xlogout){ window.ERP_SYNC?.logout(); render(); return; }
  if (d.xcam){ camScan(); return; }
});
document.addEventListener("input", ev => {
  const t = ev.target, d = t.dataset;
  const keep = id => { const el = document.getElementById(id); if (el){ el.focus(); el.setSelectionRange(el.value.length, el.value.length); } };
  if (t.id === "sellQ"){ S.sellQ = t.value; render(); keep("sellQ"); return; }
  if (t.id === "stockQ"){ S.stockQ = t.value; render(); keep("stockQ"); return; }
  if (t.id === "chrQ"){ S.chrQ = t.value; render(); keep("chrQ"); return; }
  if (d.xq !== undefined){ S.cart[+d.xq].qty = n0(parseNum(t.value)); saveCart(); return; }
  if (d.xp !== undefined){ const v = parseNum(t.value); S.cart[+d.xp].price = isNum(v) ? wIQD(v) : null; saveCart(); return; }
  if (t.id === "xDisc"){ const v = parseNum(t.value); if (S.cartMeta.discMode === "pct") S.cartMeta.discPct = isNum(v) ? Math.min(100, Math.max(0, v)) : null; else S.cartMeta.disc = wIQD(v); saveCart(); return; }
  if (t.id === "xGiven"){ const v = parseNum(t.value); S.cartMeta.given = isNum(v) ? v : null; saveCart(); payLive(); return; }
  if (t.id === "xCard"){ const v = parseNum(t.value); S.cartMeta.card = isNum(v) ? wIQD(v) : null; if (S.cartMeta.method === "card") S.cartMeta.method = "cash"; saveCart(); payLive(); return; }
  if (t.id === "xCName"){ S.cartMeta.newName = t.value; return; } if (t.id === "xCPhone"){ S.cartMeta.newPhone = t.value; return; }
  if (d.xcq !== undefined){ S.chrMeds[+d.xcq].qty = n0(parseNum(t.value)); return; }
  if (t.id === "cAddQ"){ drawChrPick(); return; }
  if (t.id === "prQ"){ S.pr.q = t.value; prSave(); render(); keep("prQ"); return; }
  if (t.id === "prPct"){ S.pr.pct = t.value; prSave(); return; }
  if (t.id === "pSellBox"){ const el = $("#pProfit"), p = catalog().find(x => x.id === t.form?.dataset.id), c = p && lastCostBox(p), v = parseNum(t.value); if (el && isNum(c)){ el.textContent = `Cost per box ${f0(c)}${isNum(v) ? ` · Markup ${PRICING.pctTxt(PRICING.markupPct(wIQD(v), c))} · Margin ${PRICING.pctTxt(PRICING.marginPct(wIQD(v), c))}` : ""}`; if (S.lang === "ar") translate(el); } return; }
  if (d.xprb || d.xprs || d.xprmid){ const pid = d.xprb || d.xprs || d.xprmid, v = parseNum(t.value); prSet(pid, d.xprb ? "box" : d.xprmid ? "mid" : "sub", isNum(v) ? wIQD(v) : null);
    const p = catalog().find(x => x.id === pid), m = document.querySelector(`[data-xprm="${pid}"]`); if (m && d.xprb){ const c = lastCostBox(p); m.innerHTML = marginTxt(isNum(v) ? wIQD(v) : null, c); m.style.color = `var(--${isNum(v) && isNum(c) && v < c ? "bad" : "good"})`; }
    const n = Object.keys(S.pr.edits).length, bar = document.querySelector(".sticky-save"); if (bar){ bar.hidden = !n; bar.querySelector("b").textContent = n; bar.querySelector("[data-xprsave]").textContent = `Save ${n} prices`; } t.closest("tr")?.classList.toggle("chg", !!S.pr.edits[pid]); return; }
});
document.addEventListener("change", ev => {
  const t = ev.target, d = t.dataset;
  if (t.id === "yShow"){ $("#yPass").type = t.checked ? "text" : "password"; return; }
  if (t.id === "zShow"){ $("#zPass").type = t.checked ? "text" : "password"; return; }
  if (d.xq !== undefined || d.xp !== undefined || t.id === "xDisc"){ render(); return; }
  if (d.xmode !== undefined){ const c = S.cart[+d.xmode], p = catalog().find(x => x.id === c.pid); c.mode = t.value; c.price = p ? lvlPrice(p, c.mode) ?? null : null; saveCart(); render(); return; }
  if (t.id === "xCust"){ S.cartMeta.customerId = t.value; saveCart(); render(); return; }
  if (t.id === "xVia"){ S.cartMeta.via = t.value; saveCart(); render(); return; }
  if (d.xcm !== undefined){ S.chrMeds[+d.xcm].mode = t.value; drawChrMeds(); return; }
  if (t.id === "prRound"){ S.pr.round = +t.value; prSave(); return; }
  if (d.xprck){ const set = new Set(S.pr.sel); t.checked ? set.add(d.xprck) : set.delete(d.xprck); S.pr.sel = [...set]; prSave(); const b = document.querySelector('[data-xprapply="sel"]'); if (b) b.textContent = `Apply to ticked (${set.size})`; return; }
  if (d.ximap){ S.imp.map[d.ximap] = +t.value; impMatch(); impSheet(); return; }
  if (d.ximuse !== undefined){ S.imp.out[+d.ximuse].use = t.checked; const b = document.querySelector("[data-ximsave]"); if (b) b.textContent = `Save ${S.imp.out.filter(o => o.use).length} prices from the file`; return; }
  if (d.ximpid !== undefined){ const o = S.imp.out[+d.ximpid]; o.pid = t.value; o.how = t.value ? "name" : ""; o.use = !!t.value && !!o.price; impSheet(); return; }
  if (t.id === "sellFrom"){ S.sellFrom = t.value; render(); return; }
  if (t.id === "sellTo"){ S.sellTo = t.value; render(); return; }
  if (t.id === "sellStaff"){ S.sellStaff = t.value; render(); return; }
  if (t.id === "moneyM" && t.value){ S.moneyM = t.value; render(); return; }
  if (t.id === "pPhoto" && t.files?.[0]){ const pid = t.form?.dataset.id; photoSmall(t.files[0]).then(v => { S.prodPhoto = {id:pid, v}; const b = $("#pPhotoBox"); if (b) b.innerHTML = `<img src="${v}" alt="">`; }).catch(() => toast("This photo could not be read.")); return; }
  if (t.id === "restoreIn" && t.files?.[0]){ if (!isOwner()){ toast("Only the owner can do this."); t.value = ""; return; } restoreFile(t.files[0]); t.value = ""; return; }
});
/* keys on Sell (audit P-08, P-09). Only keys the browser leaves free: F1, F3, F5, F6, F7 and F11 stay with the browser.
   A scanner types like a keyboard, so a code typed while nothing is focused, or while the last receipt is still open, goes
   into the search box and starts the next sale. */
const typing = el => !!el && (el.matches?.("input,select,textarea") || el.isContentEditable);
function sellKeys(ev){
  if (S.tab !== "sell" || $("#lockScreen") || $("#ownerPin") || ev.ctrlKey || ev.metaKey || ev.altKey) return false;
  const open = !$("#sheet").hidden, rcpt = open && $("#sheet #receipt");
  if (ev.key === "F10"){ $("#sheet [data-xprint]")?.click(); return !!rcpt; }
  if (open && !rcpt) return false;
  if (ev.key.length === 1 && ev.key !== " " && !"+-".includes(ev.key) && !typing(ev.target)){
    if (open) closeSheet(); const q = $("#sellQ"); if (!q) return false;
    q.focus(); q.value += ev.key; q.dispatchEvent(new Event("input", {bubbles:true})); return true; }
  if (open) return false;
  const c = S.cart[S.cart.length - 1];
  switch (ev.key){
    case "F2": { const q = $("#sellQ"); q?.focus(); q?.select(); return true; }
    case "F4": { if (!c) return true; const p = catalog().find(x => x.id === c.pid), ms = p ? unitModes(p) : ["box"]; c.mode = ms[(ms.indexOf(c.mode) + 1) % ms.length]; c.price = p ? lvlPrice(p, c.mode) ?? null : null; saveCart(); render(); return true; }
    case "F8": if (!debtOn()) return true; S.cartMeta.method = S.cartMeta.method === "debt" ? "cash" : "debt"; saveCart(); render(); return true;
    case "F9": $("#sellForm")?.requestSubmit(); return true;
    case "+": case "-": if (!c || typing(ev.target)) return false; c.qty = Math.max(1, n0(c.qty) + (ev.key === "+" ? 1 : -1)); saveCart(); render(); return true;
    case "ArrowDown": case "ArrowUp": { const rows = [...document.querySelectorAll(".list [data-xadd]")], i = rows.indexOf(ev.target); if (!rows.length) return false;
      if (ev.target.id === "sellQ"){ if (ev.key !== "ArrowDown") return false; rows[0].focus(); return true; }
      if (i < 0) return false; (ev.key === "ArrowDown" ? rows[Math.min(i + 1, rows.length - 1)] : i ? rows[i - 1] : $("#sellQ")).focus(); return true; }
  }
  return false;
}
document.addEventListener("keydown", ev => {
  if (sellKeys(ev)){ ev.preventDefault(); return; }
  if (ev.target.id === "sellQ" && ev.key === "Enter"){ ev.preventDefault(); const v = ev.target.value.trim(); if (!v) return;
    const cat = catalog(), p = cat.find(x => x.barcode && x.barcode === v); if (p){ addToCart(p.id); return; }
    const hits = cat.filter(x => [x.name, x.strength, x.form, x.sci, x.desc].join(" ").toLowerCase().includes(v.toLowerCase())); if (hits.length === 1) addToCart(hits[0].id); else if (hits.length > 1) document.querySelector(".list [data-xadd]")?.focus(); }
  if (ev.target.id === "pBar" && ev.key === "Enter") ev.preventDefault();
});
document.addEventListener("submit", async ev => {
  const f = ev.target, id = f.id;
  if (!["sellForm","prodForm","adjForm","chrForm","custForm","cpForm","expForm","closeForm","cfgForm","syncForm","reloginForm","retForm"].includes(id)) return;
  ev.preventDefault();
  const num = sel => { const v = parseNum($(sel)?.value); return isNum(v) ? v : null; };
  const fail = (sel, x) => { const e = $(sel); if (e) e.textContent = x.message || x; };
  try {
    if (id === "sellForm") return saveSale(ev);
    if (id === "retForm") return saveReturn(f);
    if (id === "prodForm"){
      if (!canUse("stock")) return fail("#pErr", "The owner has not given you this screen.");
      const pid = f.dataset.id === "__new" ? newId("PX") : f.dataset.id, name = $("#pName").value.trim(); if (!name) return fail("#pErr", "Enter the name.");
      let midName = $("#pMidName").value, subName = $("#pSubName").value; const midCount = num("#pMidCount"), subCount = num("#pSubCount");
      if (midName && !(midCount > 1 && Number.isInteger(midCount))) return fail("#pErr", "Enter how many middle units are in one box (a whole number above 1).");
      if (subName && !(subCount > 1 && Number.isInteger(subCount))) return fail("#pErr", `Enter how many smallest units are in one ${midName ? "middle unit" : "box"} (a whole number above 1).`);
      let sub = 1, midN = null;
      if (midName && subName){ sub = midCount * subCount; midN = subCount; }
      else if (midName){ sub = midCount; subName = midName; midName = ""; }
      else if (subName){ sub = subCount; }
      else subName = "box";
      const bc = $("#pBar").value.trim(); const clash = bc && catalog().find(x => x.barcode === bc && x.id !== pid); if (clash) return fail("#pErr", `This barcode is already on ${pname(clash)}.`);
      const om = catalog().find(x => x.id === pid)?.m || {}, wq = v => isNum(v) ? wIQD(v) : v, nb = wq(num("#pSellBox")), ns = wq(num("#pSellSub")), nmid = wq(num("#pSellMid"));
      const priceChanged = (om.sellBox ?? null) !== nb || (om.sellSub ?? null) !== ns || (om.sellMid ?? null) !== nmid;
      const okBy = priceChanged && !canUse("pricing") ? await ownerOK([`Change the sell price of ${name}`]) : S.staff?.id || null; if (priceChanged && !canUse("pricing") && !okBy) return fail("#pErr", NEED_OWNER);
      const priceHistory = priceChanged ? [...(om.priceHistory || []), {at:nowIso(), by:S.meId, staffBy:S.staff?.id || null, approvedBy:okBy, box:nb, mid:nmid, sub:ns, oldBox:om.sellBox ?? null, oldMid:om.sellMid ?? null, oldSub:om.sellSub ?? null, source:"Item card"}].slice(-30) : (om.priceHistory || []);
      await write("products/" + pid, {...om, priceHistory, id:pid, name, strength:$("#pStr").value.trim(), form:$("#pForm").value.trim(), sci:$("#pSci").value.trim(), barcode:bc, shelf:$("#pShelf").value.trim(), sub, subName, midName, midN, sellBox:nb, sellMid:midName ? nmid : null, sellSub:ns, min:num("#pMin"), fridge:$("#pCold").checked, quick:$("#pQuick").checked, photo: S.prodPhoto?.id === f.dataset.id ? S.prodPhoto.v : om.photo || null});
      S.prodPhoto = null; toast("Item saved."); prodSheet(pid); return;
    }
    if (id === "adjForm"){
      const pid = f.dataset.id, p = catalog().find(x => x.id === pid), q = num("#aQty"); if (!(q > 0)) return fail("#aErr", "Enter a quantity above 0.");
      const units = r6(q * unitPer(p, $("#aUnit").value)), reason = $("#aReason").value, more = reason === "Count correction (more found)", key = $("#aKey").value;
      const st = stockOf(p, usedMap(true)), b = st.bs.find(x => x.key === key), mid = newId("MV");
      if (!more){ const lim = Math.max(0, key.startsWith("adj:") ? st.good : n0(b?.left)); if (units > lim + 1e-9) return fail("#aErr", `Only ${qtyText(p, lim)} left ${key.startsWith("adj:") ? "in stock" : "in this batch"}. Stock can't go below zero.`); }
      const by = await ownerOK([`${reason}: ${qtyText(p, units)} of ${pname(p)}`]); if (!by) return fail("#aErr", NEED_OWNER);
      await write("moves/" + mid, {id:mid, pid, key, q: more ? -units : units, per:p.sub, reason, note:$("#aNote").value.trim(), date:today(), at:nowIso(), cost: b && isNum(b.cost) ? b.cost : subCostNow(p), approvedBy:by});
      toast("Stock updated."); prodSheet(pid); return;
    }
    if (id === "chrForm"){
      const cid = f.dataset.id === "__new" ? newId("CH") : f.dataset.id, name = $("#cName").value.trim(), day = num("#cDay");
      if (!name) return fail("#cErr", "Enter the patient's name."); if (!(day >= 1 && day <= 31)) return fail("#cErr", "Pickup day must be 1 to 31.");
      if (!S.chrMeds.length) return fail("#cErr", "Add at least one medicine.");
      const old = E.chronic.find(x => x.id === cid) || {};
      let customerId = old.customerId || E.customers.find(c => !c.deleted && c.name.trim() === name)?.id || null;
      if (!customerId){ customerId = newId("CU"); await write("customers/" + customerId, {id:customerId, name, phone:$("#cPhone").value.trim(), createdAt:nowIso(), notes:"Chronic patient"}); }
      await write("chronic/" + cid, {...old, id:cid, name, phone:$("#cPhone").value.trim(), day, active:$("#cActive").checked, notes:$("#chrNotes").value.trim(), meds:S.chrMeds.filter(m => n0(m.qty) > 0), customerId, given:old.given || {}, createdAt:old.createdAt || nowIso()});
      toast("Card saved."); chrSheet(cid); return;
    }
    if (id === "custForm"){
      const cid = f.dataset.id === "__new" ? newId("CU") : f.dataset.id, name = $("#kName").value.trim(); if (!name) return;
      const old = E.customers.find(x => x.id === cid) || {};
      await write("customers/" + cid, {...old, id:cid, name, phone:$("#kPhone").value.trim(), notes:$("#kNotes").value.trim(), createdAt:old.createdAt || nowIso()}); toast("Customer saved."); custSheet(cid); return;
    }
    if (id === "cpForm"){
      const amt = num("#cpAmt"); if (!(amt > 0)) return fail("#cpErr", "Enter the amount."); const pid = newId("CP"), pd = $("#cpDate").value || today();
      if (pd !== today() && closeOf(pd)) return fail("#cpErr", "That day is already closed. Use today's date.");
      const owes = custBalance(f.dataset.id).bal; if (amt > owes && f.dataset.over !== String(amt)){ f.dataset.over = String(amt); return fail("#cpErr", `This is more than the customer owes (${iqd(Math.max(0, owes))}). Tap Save payment again to keep the extra as the customer's credit.`); }
      await write("custpays/" + pid, {id:pid, customerId:f.dataset.id, amount:wIQD(amt), date:$("#cpDate").value || today(), note:$("#cpNote").value.trim(), at:nowIso()}); toast("Payment saved."); custSheet(f.dataset.id); return;
    }
    if (id === "expForm"){
      const amt = num("#eAmt"); if (!(amt > 0)) return fail("#eErr", "Enter the amount."); const xid = newId("EX"), ed = $("#eDate").value || today();
      if (ed !== today() && closeOf(ed)) return fail("#eErr", "That day is already closed. Use today's date.");
      await write("expenses/" + xid, {id:xid, category:$("#eCat").value, amount:wIQD(amt), date:$("#eDate").value || today(), fromCash:$("#eCash").checked, note:$("#eNote").value.trim(), at:nowIso()}); closeSheet(); toast("Expense saved."); return;
    }
    if (id === "closeForm"){
      const amt = num("#clAmt"); if (!isNum(amt)) return;
      if (closeOf(today())){ const by = await ownerOK(["Change today's day close"]); if (!by){ toast(NEED_OWNER); return; } }
      const d = today(), dc = cashParts(d, x => !x.voided && !x.atClose), carry = carryInto(d), expected = carry + dc.expected, counted = wIQD(amt);
      const take = wIQD(n0(parseNum($("#clTake")?.value))), to = $("#clTo")?.value === "bank" ? "bank" : "owner";
      if (take < 0 || (take > 0 && take > counted)) return fail("#clErr", "Cash taken out can't be more than the cash counted.");
      const at = nowIso();
      await write("closes/" + d, {id:d, v:2, counted, carry, flow:dc.expected, expected, diff:counted - expected, takeOut:take, takeTo:to, note:$("#clNote").value.trim(), at});
      const mid = "JE-CL-" + d, had = E.journal.find(j => j.id === mid);
      if (take > 0) await write("journal/" + mid, {id:mid, kind:"move", type:to === "bank" ? "bank" : "draw", atClose:true, date:d, amount:take, desc:to === "bank" ? "Day close: cash to the bank" : "Day close: owner took the cash",
        lines:[{acct:to === "bank" ? "1020" : "3100", dr:take}, {acct:"1000", cr:take}], by:S.staff?.id || null, at, voided:false});
      else if (had && !had.voided) await write("journal/" + mid, {voided:true, voidedAt:at}, true);
      toast("Day closed."); return;
    }
    if (id === "cfgForm"){
      if (!isOwner()){ toast("Only the owner can do this."); return; }
      await write("meta/erp", {...E.cfg, name:$("#cfgName").value.trim(), phone:$("#cfgPhone").value.trim(), paper:$("#sPaper").value, alertDays: Math.max(1, Math.min(31, num("#sDays") || 7)), alertsOff: [...document.querySelectorAll("[data-xalert]")].filter(x => !x.checked).map(x => x.dataset.xalert), staffDiscPct: Math.max(0, Math.min(100, num("#sDisc") || 0)), debtOn: $("#sDebt").checked, pinOff: !$("#sPinOn").checked, quickN: +$("#sQuickN").value, quickEvery: $("#sQuickEvery").value, searchSort: $("#sSearchSort").value, ...fcSaved(), botbar: [0, 1, 2].map(i => $("#sBot" + i).value)}); toast("Settings saved."); botBar(); return;
    }
    if (id === "reloginForm"){
      $("#zErr").textContent = "Connecting…";
      await window.ERP_SYNC.relogin($("#zPass").value); toast("Signed in. Uploading your changes…"); render(); return;
    }
    if (id === "syncForm"){
      $("#yErr").textContent = "Connecting…";
      await window.ERP_SYNC.login($("#yUrl").value.trim(), $("#yKey").value.trim(), $("#yEmail").value.trim(), $("#yPass").value); render(); return;
    }
  } catch(x){ const e = f.querySelector(".err"); if (e) e.textContent = x.message; else toast(x.message); }
});

/* ---------- hook into the app: tabs, home screen, Excel, Arabic ---------- */
window.ERP_VIEWS = {none:() => `<div class="empty">The owner has not given you any screens yet. Ask the owner to tick your screens under Staff.</div>`, staff:staffView, pricing:pricingView, sell:sellView, stock:stockView, chronic:chronicView, customers:customersView, money:moneyView, settings:settingsView};
const baseHomeExtras = homeExtras;
homeExtras = window.homeExtras = function(){
  const used = usedMap(), cat = catalog(), low = lowStock(cat, used).length, soon = chronicNeeds(ALERT_DAYS()).filter(n => n.short > 0);
  const dueCards = E.chronic.filter(c => !c.deleted && c.active !== false && chrStatus(c).dl <= ALERT_DAYS() && !chrStatus(c).givenThis).length;
  const td = E.sales.filter(s => !s.voided && s.date === today());
  const owed = E.customers.reduce((a,c) => a + Math.max(0, custBalance(c.id).bal), 0); // debt selling is off unless switched on in Settings: the tile shows only when it matters
  // quick buttons for the day's most common jobs; each only for people who may open that screen. They call the same actions as the screens do
  const quick = [canUse("sell") && `<button type="button" class="primary" data-tab="sell">POS</button>`, `<button type="button" data-xfind="1">Find</button>`,
    canUse("newinv") && `<button type="button" data-act="newInv">+ Invoice</button>`, canUse("stock") && `<button type="button" data-xcount="1">Stocktaking</button>`,
    canUse("stock") && `<button type="button" data-xreorder="1">Reorder list</button>`, canUse("stock") && `<button type="button" data-xrepgo="stock-low">Low stock</button>`].filter(Boolean);
  return `<div class="quickacts" role="group" aria-label="Quick actions">${quick.join("")}</div>
  <section class="kpis" aria-label="Today">
    <button type="button" class="kpi tap" data-tab="sell"><span class="l">Sales today</span><span class="v num">${iqd(td.reduce((a,s) => a + n0(s.total), 0))}</span><span class="l">${td.length} receipts · tap to sell</span></button>
    <button type="button" class="kpi tap" data-tab="chronic"><span class="l">Chronic pickups in ${ALERT_DAYS()} days</span><span class="v num">${dueCards}</span><span class="l" ${soon.length ? 'style="color:var(--bad)"' : ""}>${soon.length ? `${soon.length} medicines short` : "stock is enough"}</span></button>
    <button type="button" class="kpi tap" data-tab="stock"><span class="l">Low or out of stock</span><span class="v num" ${low ? 'style="color:var(--bad)"' : ""}>${low}</span><span class="l">tap to see</span></button>
    ${owed || E.cfg.debtOn ? `<button type="button" class="kpi tap" data-tab="customers"><span class="l">Customers owe you</span><span class="v num">${iqd(owed)}</span><span class="l">tap to see</span></button>` : ""}
  </section>
  ${alertsHome()}
  ${canUse("sell") ? sellDash() : ""}
  ${soon.length ? `<section class="sec"><div class="sechead"><h2>Chronic patients: order now</h2></div><div class="list">${soon.slice(0,5).map(n => `<button type="button" class="alert row" data-xprod="${esc(n.p.id)}"><span class="dot ${n.missing ? "bad" : ""}"></span><span><b>${esc(pname(n.p))}</b> ${n.missing ? "is missing" : "is short"}: need ${esc(qtyText(n.p, n.q))}, have ${esc(qtyText(n.p, n.have))}.</span></button>`).join("")}</div></section>` : ""}
  ${baseHomeExtras()}`;
};
const baseExtraSheets = window.extraSheets;
window.extraSheets = function(add){
  baseExtraSheets?.(add);
  const cat = catalog(), used = usedMap();
  add("Stock", cat.map(p => { const s = stockOf(p, used), u = usageOf(p, s); return {"Item":p.name, "Dose":p.strength || "", "Form":p.form || "", "Barcode":p.barcode, "Packaging":levelText(p), "Sell price middle unit (IQD)":p.m?.sellMid ?? "", "Sell price smallest unit (IQD)":p.m?.sellSub ?? "", "In stock":qtyText(p, s.good), "In stock (small units)":s.good, "Expired":s.exp, "Next expiry":s.next?.expiry || "", "Sold per day (small units)":Math.round(u.day * 100) / 100, "Sold in 30 days (small units)":r6(u.sold30), "Safe level (small units)":u.safe ?? "", "Fast-moving":u.fast ? "yes" : "", "Stagnant":u.stagnant ? "yes" : "", "Sell price box (IQD)":p.sellBox ?? "", "Cost per box (IQD)":(c => isNum(c) ? Math.round(c) : "")(lastCostBox(p)), "Markup %":(c => { const v = PRICING.markupPct(p.sellBox, c); return isNum(v) ? Math.round(v * 10) / 10 : ""; })(lastCostBox(p)), "Margin %":(c => { const v = PRICING.marginPct(p.sellBox, c); return isNum(v) ? Math.round(v * 10) / 10 : ""; })(lastCostBox(p)), "Value at cost (IQD)":Math.round(s.value), "Refrigerated":p.fridge ? "Yes" : "No"}; }));
  add("Sales", E.sales.flatMap(s => (s.lines || []).map(l => ({"Receipt":s.no, "Date":s.date, "Time":hm(s.at), "Pharmacist":s.staffName || "", "Item":l.name, "Qty":l.qty, "Unit":l.unit, "Price (IQD)":l.price, "Line total (IQD)":l.total, "Cost (IQD)":Math.round((l.alloc || []).reduce((a,x) => a + n0(x.q) * n0(x.cost), 0)), "Batches":(l.alloc || []).map(a => `${a.batch || "-"} × ${a.q}`).join("; "), "Receipt discount (IQD)":s.discount, "Receipt total (IQD)":s.total, "Payment":s.method === "debt" ? "Debt" : s.method === "card" ? viaName(s) : s.method === "split" ? "Cash and " + (viaOf(s) === "card" ? "card" : viaName(s)) : "Cash", "Paid by card (IQD)":payOf(s).card, "Paid in cash (IQD)":payOf(s).cash, "Customer":E.customers.find(c => c.id === s.customerId)?.name || "", "Cancelled":s.voided ? "Yes" : ""}))));
  add("Customers", E.customers.filter(c => !c.deleted).map(c => { const b = custBalance(c.id); return {"Name":c.name, "Phone":c.phone || "", "Bought on debt (IQD)":b.debt, "Paid (IQD)":b.paid, "Owes (IQD)":b.bal}; }));
  add("Chronic cards", E.chronic.filter(c => !c.deleted).flatMap(c => (c.meds || []).map(m => { const p = cat.find(x => x.id === m.pid); return {"Patient":c.name, "Phone":c.phone || "", "Day each month":c.day, "Next pickup":chrDate(c), "Active":c.active !== false ? "Yes" : "No", "Medicine":p ? pname(p) : m.pid, "Qty per month":m.qty, "Unit":p ? unitName(p, m.mode || "box") : "box", "In stock":p ? qtyText(p, stockOf(p, used).good) : ""}; })));
  add("Expenses", E.expenses.map(x => ({"Date":x.date, "Type":x.category, "Amount (IQD)":x.amount, "From cash box":x.fromCash === false ? "No" : "Yes", "Note":x.note || "", "Cancelled":x.voided ? "Yes" : ""})));
  add("Stock changes", E.moves.map(x => { const p = cat.find(y => y.id === x.pid); return {"Date":x.date, "Item":p ? pname(p) : x.pid, "Reason":x.reason, "Small units":x.q, "Note":x.note || ""}; }));
  const st = cat.map(p => ({p, s:stockOf(p, used)}));
  add("Out of stock", st.filter(x => x.s.good <= 0).map(({p, s}) => ({"Item":pname(p), "Form":p.form || "", "Barcode":p.barcode, "In stock (small units)":s.good, "Last bought":p.lastDate || "", "Sell price per box (IQD)":p.sellBox ?? ""})));
  add("Low stock", st.filter(({p, s}) => p.min !== null && s.good > 0 && s.good < p.min * p.sub).map(({p, s}) => ({"Item":pname(p), "In stock":qtyText(p, s.good), "Alert below (boxes)":p.min})));
  add("Batches and expiry", st.flatMap(({p, s}) => s.bs.map(b => ({"Item":pname(p), "Batch":b.batch, "Expiry":b.expiry, "Supplier":supName(b.inv.supplierId), "Invoice":b.inv.invoiceNo, "Came in (small units)":b.in, "Left (small units)":b.left, "Expired":b.expired ? "Yes" : ""}))));
  add("Stock movements", st.flatMap(({p, s}) => stockHistory(p, s).map(h => ({"When":String(h.at || h.date || "").slice(0, 16).replace("T", " "), "Item":pname(p), "Movement":h.what, "Details":h.ref, "Small units":h.q, "By":h.who}))));
  add("Stock discrepancies", E.counts.flatMap(c => (c.lines || []).filter(y => y.diff).map(y => ({"Stocktake date":c.date, "Item":y.name, "System (small units)":y.system, "Counted (small units)":y.counted, "Difference":y.diff}))));
  add("Stock alerts", stockAlerts().map(a => ({"Type":a.what, "Item":a.name, "Quantity":a.qty, "When":a.when, "What to do":a.act})));
};
Object.assign(AR, {
"Sell":"بيع","Stock":"المخزون","Chronic":"المزمنين","Customers":"الزبائن","Money":"الحسابات","Settings":"الإعدادات",
"Stock, sales, chronic patients, suppliers and money · IQD":"المخزون والمبيعات والمرضى المزمنين والموردين والحسابات · دينار",
"Scan barcode or type a name":"امسح الباركود أو اكتب الاسم","This sale":"هذه البيعة","Clear":"مسح","Qty":"الكمية","Sell by":"البيع بـ","Box":"علبة","Price each (IQD)":"سعر الواحدة (دينار)","Line total":"مجموع السطر",
"Subtotal":"المجموع الفرعي","Discount (IQD)":"الخصم (دينار)","On debt (دين)":"دين","Customer":"الزبون","Choose customer":"اختر الزبون","+ New customer":"+ زبون جديد","Customer name":"اسم الزبون","Phone":"الهاتف",
"Sell even if stock shows less (fix stock later)":"بع حتى لو المخزون أقل (صحح المخزون لاحقاً)","Today's sales":"مبيعات اليوم","No sales yet today.":"لا مبيعات اليوم بعد.","Scan or search an item to start a sale.":"امسح أو ابحث عن مادة لبدء البيع.",
"Sales today":"مبيعات اليوم","Low or out of stock":"قليل أو نافد","Customers owe you":"ديون الزبائن","Customers owe you (دين)":"ديون الزبائن","stock is enough":"المخزون كافٍ","Chronic patients: order now":"المرضى المزمنين: اطلب الآن",
"Stock value at cost (after discounts and bonus)":"قيمة المخزون بالكلفة (بعد الخصم والبونص)","+ Item":"+ مادة","Low":"قليل","Expiring 3 months":"تنتهي خلال 3 أشهر","No sell price":"بدون سعر بيع","Out":"نافد","Photo on the quick button (optional)":"صورة على الزر السريع (اختياري)","Remove photo":"حذف الصورة","This photo could not be read.":"تعذّرت قراءة هذه الصورة.","Till parts":"أقسام البيع","Discount (%)":"الخصم (%)","Discount as":"الخصم بـ","Search results on Sell":"ترتيب نتائج البحث في البيع","A to Z":"من أ إلى ي","Fastest selling first (last 30 days)":"الأسرع بيعاً أولاً (آخر 30 يوماً)","No price":"بدون سعر",
"Add item":"إضافة مادة","In stock":"في المخزون","Value at cost":"القيمة بالكلفة","Scientific name":"الاسم العلمي","Barcode":"الباركود","Shelf / place":"الرف / المكان","Sell smaller units?":"بيع وحدات أصغر؟","How many in one box":"كم واحدة في العلبة",
"Sell price per box (IQD)":"سعر بيع العلبة (دينار)","Sell price per small unit (IQD)":"سعر بيع الوحدة الصغيرة (دينار)","Alert when below (boxes)":"نبه عندما يقل عن (علب)","Refrigerated (براد)":"براد","Save item":"حفظ المادة",
"Batches (nearest expiry sold first)":"الوجبات (الأقرب انتهاءً تباع أولاً)","Came in":"الوارد","Left":"المتبقي","Cost each":"كلفة الواحدة","Write off or correct stock":"شطب أو تصحيح المخزون","Quantity":"الكمية","Unit":"الوحدة","Note":"ملاحظة","Save stock change":"حفظ تغيير المخزون","Stock changes":"تغييرات المخزون",
"Chronic patients":"المرضى المزمنين","Medicines short for them":"أدوية ناقصة لهم","Order before the pickup date":"اطلب قبل موعد الاستلام","Patient cards":"بطاقات المرضى","+ Card":"+ بطاقة","Patient name or phone":"اسم المريض أو الهاتف",
"Given this month":"تم الصرف هذا الشهر","Stopped":"متوقف","One full month for all patients":"شهر كامل لكل المرضى","Medicine":"الدواء","Patients":"المرضى","Needed per month":"المطلوب شهرياً","To order":"للطلب",
"New chronic card":"بطاقة مزمن جديدة","Next pickup":"الاستلام القادم","This month":"هذا الشهر","Not given yet":"لم يصرف بعد","Short in stock":"ناقص في المخزون","Give this month's medicines":"اصرف أدوية هذا الشهر","Mark given (no sale)":"سجل كمصروف (بدون بيع)","Mark not given this month":"إلغاء الصرف لهذا الشهر",
"Patient name":"اسم المريض","Pickup day each month (1 to 31)":"يوم الاستلام كل شهر (1 إلى 31)","Active":"فعال","Monthly medicines":"الأدوية الشهرية","Search medicine to add":"ابحث عن دواء لإضافته","Add":"إضافة","Each month":"كل شهر","Notes (doctor, diagnosis, allergies)":"ملاحظات (الطبيب، التشخيص، الحساسية)","Save card":"حفظ البطاقة","Delete card":"حذف البطاقة",
"+ Customer":"+ زبون","Add customer":"إضافة زبون","Bought on debt":"المشتريات بالدين","Still owes":"المتبقي عليه","Customer paid":"الزبون دفع","Save customer":"حفظ الزبون","Purchases":"المشتريات","Cancel":"إلغاء",
"Cash sales":"المبيعات النقدية","Customers paid debt":"تسديد ديون الزبائن","Paid to suppliers in cash":"المدفوع للموردين نقداً","Expenses from the box":"المصاريف من الصندوق","Cash that should be in the box":"النقد المفروض في الصندوق","Sold on debt today (not in the box)":"مبيعات الدين اليوم (ليست في الصندوق)",
"Close the day":"إغلاق اليوم","Cash counted in the box (IQD)":"النقد المعدود في الصندوق (دينار)","Save day close":"حفظ إغلاق اليوم","Update day close":"تحديث إغلاق اليوم","Profit by month":"الأرباح حسب الشهر","Cost of what was sold":"كلفة المباع","Gross profit":"الربح الإجمالي","Expenses":"المصاريف",
"Expired, damaged or lost stock":"مخزون منتهي أو تالف أو مفقود","Net profit":"صافي الربح","Bought from suppliers this month":"المشتريات من الموردين هذا الشهر","+ Expense":"+ مصروف","Add expense":"إضافة مصروف","Paid from the cash box":"مدفوع من الصندوق","Save expense":"حفظ المصروف","No expenses this month.":"لا مصاريف هذا الشهر.",
"Rent":"إيجار","Salaries":"رواتب","Electricity":"كهرباء","Generator":"مولدة","Internet and phone":"إنترنت وهاتف","Transport":"نقل","Cleaning":"تنظيف",
"Pharmacy name on receipts":"اسم الصيدلية على الوصل","Phone on receipts":"الهاتف على الوصل","Warn about chronic pickups this many days ahead":"التنبيه عن استلام المزمنين قبل كم يوم","Save settings":"حفظ الإعدادات","Where your data is":"أين بياناتك","Cloud sync":"المزامنة السحابية","Not connected":"غير متصل",
"Changes waiting to upload":"تغييرات بانتظار الرفع","Sync now":"زامن الآن","Sign out of sync":"خروج من المزامنة","Project URL":"رابط المشروع","Public (anon) key":"المفتاح العام","Email":"البريد","Password":"كلمة المرور","Connect":"اتصال","Backup":"نسخة احتياطية",
"Download full backup":"تنزيل نسخة كاملة","Download Excel":"تنزيل إكسل","Restore from a backup file":"استرجاع من ملف نسخة","Install on phone or computer":"التثبيت على الهاتف أو الحاسوب","Print receipt":"طباعة الوصل","Cancel sale (stock goes back)":"إلغاء البيعة (يرجع المخزون)","Batches used":"الوجبات المستخدمة",
"Cancelled":"ملغاة","Sale saved.":"تم حفظ البيعة.","Item saved.":"تم حفظ المادة.","Stock updated.":"تم تحديث المخزون.","Card saved.":"تم حفظ البطاقة.","Customer saved.":"تم حفظ الزبون.","Expense saved.":"تم حفظ المصروف.","Day closed.":"تم إغلاق اليوم.","Settings saved.":"تم حفظ الإعدادات.","Backup saved.":"تم حفظ النسخة.",
"Screens this person can use":"الشاشات المسموحة لهذا الشخص","Add yourself as the owner first, so you keep every screen. Choose Role: Owner.":"أضف نفسك كمالك أولاً حتى تبقى كل الشاشات لك. اختر الدور: مالك.","There is no owner yet, so everyone sees every screen. Add yourself as the owner (Role: Owner) to protect the owner screens.":"لا يوجد مالك بعد، لذلك يرى الجميع كل الشاشات. أضف نفسك كمالك (الدور: مالك) لحماية شاشات المالك.","New purchase invoice":"فاتورة شراء جديدة","Staff is for the owner only.":"شاشة الموظفين للمالك فقط.","The owner has not given you this screen.":"المالك لم يسمح لك بهذه الشاشة.","The owner has not given you any screens yet. Ask the owner to tick your screens under Staff.":"المالك لم يعطك أي شاشة بعد. اطلب منه تحديد شاشاتك في الموظفين.","A markup must be above −100%.":"النسبة يجب أن تكون أكبر من −100%.","No invoice cost yet":"لا توجد كلفة من فاتورة بعد","Markup % = (Selling price − Cost) ÷ Cost × 100":"نسبة الإضافة % = (سعر البيع − الكلفة) ÷ الكلفة × 100","Selling price = Cost × (1 + Markup)":"سعر البيع = الكلفة × (1 + النسبة)","Margin % = (Selling price − Cost) ÷ Selling price × 100":"هامش الربح % = (سعر البيع − الكلفة) ÷ سعر البيع × 100","Selling price = Cost ÷ (1 − Margin)":"سعر البيع = الكلفة ÷ (1 − الهامش)","Approved":"معتمدة","No opening balance":"لا يوجد رصيد افتتاحي","Data source: this app only. MyPharma is not connected; an invoice shows “In MyPharma” only after you record its MyPharma number.":"مصدر البيانات: هذا التطبيق فقط. MyPharma غير مربوط؛ تظهر الفاتورة «في MyPharma» فقط بعد تسجيل رقمها في MyPharma.",
"Sales ·":"المبيعات ·","sold":"مباعة","prices changed":"أسعار تغيّرت","chronic card":"بطاقة مزمن","not from cash box":"ليس من الصندوق",
"Stock comes from your purchase invoices (paid + bonus, or what you counted in Receiving), minus returns to suppliers, sales and write-offs. Expired batches are not sold.":"المخزون يأتي من فواتير الشراء (المدفوع + البونص، أو ما عددته عند الاستلام)، ناقص المرتجعات للموردين والمبيعات والإتلاف. الوجبات المنتهية لا تُباع.",
"Hours run from login to \"End shift\". Salary: per hour = rate × hours; per day = rate × days worked; monthly = fixed, or shared by hours worked if you tick that option.":"الساعات تُحسب من الدخول حتى «إنهاء الدوام». الراتب: بالساعة = الأجر × الساعات؛ باليوم = الأجر × أيام العمل؛ شهري = ثابت، أو حسب الساعات إذا اخترت ذلك.",
"You are using the claude.ai version. Data is saved online in your Claude account and shared on every device where you open this link. It needs internet. Photo scan works here.":"أنت تستخدم نسخة claude.ai. البيانات محفوظة على الإنترنت في حسابك وتظهر على كل جهاز تفتح فيه هذا الرابط. تحتاج إنترنت. مسح صورة الفاتورة يعمل هنا.",
"Full backup of everything (invoices, payments, stock changes, sales, customers, chronic cards, expenses) as one file. Keep it on another device or in Google Drive.":"نسخة احتياطية كاملة لكل شيء (الفواتير، المدفوعات، تغييرات المخزون، المبيعات، الزبائن، بطاقات المزمنين، المصاريف) في ملف واحد. احفظه على جهاز آخر أو في Google Drive.",
"iPhone:":"آيفون:","Android:":"أندرويد:","Computer:":"الحاسوب:","open the app link in Safari, tap Share, then Add to Home Screen.":"افتح رابط التطبيق في Safari، اضغط مشاركة، ثم إضافة إلى الشاشة الرئيسية.","open the link in Chrome, tap the menu, then Install app.":"افتح الرابط في Chrome، اضغط القائمة، ثم تثبيت التطبيق.","open the link in Chrome or Edge and click the install icon in the address bar.":"افتح الرابط في Chrome أو Edge واضغط أيقونة التثبيت في شريط العنوان.",
"Receipt":"وصل","Markup on cost":"نسبة على الكلفة","Margin: profit as a % of the sell price. Sell = cost ÷ (1 − margin). Example: cost 10,000 with 20% margin sells at 12,500.":"الهامش: الربح كنسبة من سعر البيع. البيع = الكلفة ÷ (1 − الهامش). مثال: كلفة 10,000 بهامش 20% تباع بـ 12,500.","Markup: profit as a % of the cost. Sell = cost × (1 + markup). Example: cost 10,000 with 20% markup sells at 12,000.":"النسبة على الكلفة: الربح كنسبة من الكلفة. البيع = الكلفة × (1 + النسبة). مثال: كلفة 10,000 بنسبة 20% تباع بـ 12,000.","This only fills in the prices below so you can check them. Nothing is saved until you tap Save. Cost is the newest invoice's cost per box after every discount and the bonus.":"هذا يملأ الأسعار أدناه فقط لتراجعها. لا يُحفظ شيء حتى تضغط حفظ. الكلفة هي كلفة العلبة من أحدث فاتورة بعد كل الخصومات والبونص.","Profit margin on sell price":"هامش ربح من سعر البيع","Markup (%)":"النسبة على الكلفة (%)","Profit margin (%)":"هامش الربح (%)","Profit per box":"الربح للعلبة","Markup under 10%":"نسبة أقل من 10%","Margin under 10%":"هامش أقل من 10%","Type the % first.":"اكتب النسبة أولاً.","A profit margin must be under 100%.":"هامش الربح يجب أن يكون أقل من 100%.","Extra stock found at counts":"مخزون زائد وجد بالجرد","Expired, damaged or lost stock (less any found)":"مخزون منتهي أو تالف أو مفقود (ناقص الزائد)","Some sales or stock changes have no cost because the item has no purchase invoice yet, so profit may be a little off.":"بعض المبيعات أو تغييرات المخزون بلا كلفة لأن المادة ليس لها فاتورة شراء بعد، لذلك قد يكون الربح غير دقيق قليلاً.",
"Items":"الأصناف","Expired":"منتهي","Damaged":"تالف","Lost or missing":"مفقود","Count correction (less found)":"تصحيح جرد (وجد أقل)","Count correction (more found)":"تصحيح جرد (وجد أكثر)","Used in pharmacy":"استخدام داخلي","No batch":"بدون وجبة","Scan barcode":"مسح الباركود","Stocktaking":"الجرد","Boxes counted":"العلب المعدودة","Difference":"الفرق","Items counted":"المواد المعدودة","Save count and fix stock":"حفظ الجرد وتصحيح المخزون","Throw away this count":"إلغاء هذا الجرد","Past stocktakes":"الجرود السابقة","Matches ✓":"مطابق ✓","+ Customer":"+ زبون","empty":"فارغة","This week":"هذا الأسبوع","Today":"اليوم","Sold today":"مبيعات اليوم","Sold this week":"مبيعات الأسبوع","Sold this month":"مبيعات الشهر","On debt":"دين","Profit (after cost)":"الربح (بعد الكلفة)","Discounts given":"الخصومات الممنوحة","Top items":"الأكثر مبيعاً","Busy hours":"أوقات الذروة","By day":"حسب اليوم","Receipts":"الوصولات","No receipts yet.":"لا وصولات بعد.","Cash received (IQD)":"المبلغ المستلم (دينار)","Change to give back":"الباقي للزبون","Quick button on Sell":"زر سريع في البيع","Tap a quick button, scan, or search an item to start this sale.":"اضغط زر سريع أو امسح أو ابحث لبدء البيع.","Tap again to close":"اضغط مرة أخرى للإغلاق","Sales":"المبيعات","Menu":"القائمة","Screens":"الشاشات","Scan invoice":"مسح فاتورة","Packaging and prices":"التعبئة والأسعار","Box price (IQD)":"سعر العلبة (دينار)","Middle unit":"الوحدة الوسطى","Price per middle unit (IQD)":"سعر الوحدة الوسطى (دينار)","Smallest unit":"أصغر وحدة","Price per smallest unit (IQD)":"سعر أصغر وحدة (دينار)","None":"لا يوجد","How many in one box":"كم في العلبة","How many in one middle unit":"كم في الوحدة الوسطى","Sell per middle unit":"بيع الوحدة الوسطى","Sell per smallest unit":"بيع أصغر وحدة","Box only":"علبة فقط","Set by you.":"من إعدادك.","Middle unit (strip) price column":"عمود سعر الشريط","Smallest unit price column":"عمود سعر أصغر وحدة","tablet":"حبة","capsule":"كبسولة","strip":"شريط","blister":"شريط","bottle":"قنينة","tube":"أنبوب","ampoule":"أمبولة","vial":"فيال","pen":"قلم","syringe":"سرنجة","suppository":"تحميلة","pessary":"تحميلة مهبلية","sachet":"كيس","needle":"إبرة","piece":"قطعة","Staff":"الموظفين","Live":"مباشر","Pick dates and times":"اختر التاريخ والوقت","From":"من","To":"إلى","Pharmacist":"الصيدلاني","Everyone":"الجميع","Sold in this time":"المبيعات في هذه الفترة","By pharmacist":"حسب الصيدلاني","No login":"بدون تسجيل دخول","Who is working now?":"من يعمل الآن؟","Choose another name":"اختر اسماً آخر","OK":"موافق","Owner":"المالك","Cashier":"كاشير","Lock":"قفل","End shift":"إنهاء الدوام","Tap again to end shift":"اضغط مرة أخرى لإنهاء الدوام","+ Staff":"+ موظف","Add staff":"إضافة موظف","On shift now":"في الدوام الآن","Hours worked":"ساعات العمل","Days worked":"أيام العمل","Sales made":"المبيعات","Salary":"الراتب","Role":"الدور","Owner (sees everything)":"المالك (يرى كل شيء)","PIN (4 to 6 digits)":"الرمز (4 إلى 6 أرقام)","New PIN (leave empty to keep)":"رمز جديد (اتركه فارغاً للإبقاء)","Paid":"الدفع","Per hour":"بالساعة","Per day worked":"باليوم","Monthly salary":"راتب شهري","Rate (IQD)":"المبلغ (دينار)","Expected hours per month (monthly only)":"الساعات المتوقعة شهرياً (للشهري فقط)","Pay monthly salary by hours worked":"احسب الراتب الشهري حسب الساعات","Can log in":"يستطيع الدخول","No shifts this month.":"لا دوام هذا الشهر.","End":"النهاية","+ Add the owner (you)":"+ أضف المالك (أنت)","Staff and shifts":"الموظفين والدوام","Screen locked.":"تم قفل الشاشة.","Wrong PIN. Try again.":"رمز خاطئ. حاول مرة أخرى.","per hour":"بالساعة","per day":"باليوم","monthly":"شهري","Shift end saved.":"تم حفظ نهاية الدوام.","Pricing":"التسعير","Items with a sell price":"مواد لها سعر بيع","Selling below cost":"بيع أقل من الكلفة","Import price file":"استيراد ملف أسعار","Below cost":"أقل من الكلفة","Profit under 10%":"ربح أقل من 10%","Changed, not saved":"معدلة، غير محفوظة","Change many at once":"تعديل عدة مواد معاً","Profit on cost (%)":"الربح على الكلفة (%)","Round to":"التقريب إلى","No rounding":"بدون تقريب","Tick all shown":"تحديد الكل","Untick all":"إلغاء التحديد","Item":"المادة","Cost per box":"كلفة العلبة","Sell per box":"بيع العلبة","Profit":"الربح","Sell per small unit":"بيع الوحدة الصغيرة","box only":"علبة فقط","Undo changes":"تراجع","Import prices":"استيراد الأسعار","Item name column":"عمود اسم المادة","Barcode column":"عمود الباركود","Sell price per box column":"عمود سعر بيع العلبة","Small unit price column":"عمود سعر الوحدة الصغيرة","Not in file":"غير موجود","Matched by barcode":"مطابق بالباركود","Matched by name":"مطابق بالاسم","Close match, please check":"تطابق تقريبي، راجعه","Not in your stock":"غير موجود في مخزونك","Save":"حفظ","In the file":"في الملف","Your item":"مادتك","Now":"الحالي","From file":"من الملف","Not in stock · skip":"غير موجود · تخطي","Check":"راجع","Also save the barcode from the file when the item has none":"احفظ الباركود من الملف إذا لم يكن للمادة باركود","Price history":"سجل الأسعار","Type to search your stock, then tap a medicine":"اكتب للبحث في المخزون ثم اضغط على الدواء","No medicine in stock matches. Add new items under Stock first.":"لا يوجد دواء مطابق. أضف المادة في المخزون أولاً."
});
// these run before the first app's own patterns, which leave part of these lines in English
const arUnit = (n, w) => unitW(w.replace(/s$/, "") + (+n === 1 ? "" : "s"));
Object.assign(AR, {"Saving…":"جارٍ الحفظ…", "Saved":"تم الحفظ", "Saved on this device":"محفوظ على هذا الجهاز", "Not saved · tap to see why":"لم يُحفظ · اضغط لمعرفة السبب", "This sale was already saved.":"هذه البيعة محفوظة من قبل.",
  "The cloud did not answer in time. It will try again by itself.":"السحابة لم تردّ في الوقت المناسب. سيحاول مرة أخرى تلقائياً."});
AR_RX.push([/^(\d+) not uploaded yet$/, "$1 لم تُرفع بعد"]);
AR_RX.unshift([/^Last backup: today by (.+)\.$/, "آخر نسخة احتياطية: اليوم بواسطة $1."], [/^Last backup: (\S+) by (.+)\.$/, "آخر نسخة احتياطية: $1 بواسطة $2."]);
AR_RX.push([/^(.+): receiving not confirmed\.$/, "$1: الاستلام غير مؤكد."], [/^includes (.+) not approved yet$/, "يشمل $1 غير معتمدة بعد"],
  [/^1 box = (\d+) (\w+) × (\d+) (\w+)$/, (m, a, w1, b, w2) => `علبة = ${a} ${arUnit(a, w1)} × ${b} ${arUnit(b, w2)}`], [/^1 box = (\d+) (\w+)$/, (m, a, w) => `علبة = ${a} ${arUnit(a, w)}`],
  [/^Closed by (.+): difference$/, "أُغلق بواسطة $1: الفرق"], [/^Sales \((\d+)\)$/, "المبيعات ($1)"], [/^([A-Z][A-Za-z ]+):$/, (m, k) => AR[k] ? AR[k] + ":" : m],
  [/^(\d+)h (\d+)m$/, "$1 س $2 د"], [/^(\d+) days?$/, "$1 يوم"], [/^(\d+) sales (.+)$/, "$1 مبيعات $2"]);
AR_RX.push([/^Markup (-?[\d.]+%)$/, "نسبة $1"], [/^Margin (-?[\d.]+%|—)$/, "هامش $1"], [/^Example: cost ([\d,]+) and markup (.+): (.+)$/, "مثال: كلفة $1 ونسبة $2: $3"], [/^Example: cost ([\d,]+) and margin (.+): (.+)$/, "مثال: كلفة $1 وهامش $2: $3"], [/^Cost per box ([\d,]+)$/, "كلفة العلبة $1"], [/^(\d+) sales today · (.+)$/, "$1 بيعة اليوم · $2"], [/^Due in (\d+) days$/, "مستحق خلال $1 أيام"], [/^In (\d+) days$/, "بعد $1 أيام"], [/^(\d+) days late$/, "متأخر $1 أيام"], [/^(\d+) short$/, "$1 ناقص"], [/^(\d+) receipts · tap to sell$/, "$1 وصل · اضغط للبيع"],
  [/^Chronic pickups in (\d+) days$/, "استلام المزمنين خلال $1 أيام"], [/^(\d+) medicines short$/, "$1 أدوية ناقصة"], [/^Save sale · (.+)$/, "حفظ البيعة · $1"], [/^Every month on day (\d+) · (\d+) medicines(.*)$/, "كل شهر يوم $1 · $2 أدوية$3"], [/^Cash box today · (.+)$/, "الصندوق اليوم · $1"], [/^Receipt (.+)$/, "وصل $1"], [/^Stocktaking saved\. (\d+) items corrected\.$/, "تم حفظ الجرد. تم تصحيح $1 مادة."], [/^Loose (.+)s$/, "$1 مفردة"], [/^System: (.*)$/, "النظام: $1"], [/^Customer (\d+)$/, "زبون $1"], [/^On shift since$/, "في الدوام منذ"], [/^Hello (.+)\. Enter your PIN to start your shift\.$/, "مرحباً $1. أدخل رمزك لبدء الدوام."], [/^Salaries for (.+)$/, "الرواتب لشهر $1"], [/^(.+) worked$/, "$1 عمل"], [/^Shifts in (.+)$/, "الدوام في $1"], [/^Shift started at (\S+)\. Welcome (.+)\.$/, "بدأ الدوام الساعة $1. أهلاً $2."], [/^Shift ended for (.+)\.$/, "انتهى دوام $1."], [/^(.*) · on shift since (\S+)$/, "$1 · في الدوام منذ $2"], [/^Apply to ticked \((\d+)\)$/, "تطبيق على المحدد ($1)"], [/^Apply to all shown \((\d+)\)$/, "تطبيق على الكل ($1)"], [/^Save (\d+) prices$/, "حفظ $1 سعر"], [/^Save (\d+) prices from the file$/, "حفظ $1 سعر من الملف"], [/^(\d+) prices changed$/, "$1 أسعار معدلة"], [/^No price · (\d+)$/, "بدون سعر · $1"], [/^Below cost · (\d+)$/, "أقل من الكلفة · $1"], [/^Profit under 10% · (\d+)$/, "ربح أقل من 10% · $1"], [/^Changed, not saved · (\d+)$/, "معدلة · $1"], [/^(\d+) prices saved\.$/, "تم حفظ $1 سعر."], [/^(\d+) receipts · average (.+)$/, "$1 وصل · المعدل $2"], [/^(\d+) sold$/, "$1 مباع"], [/^(\d+)% of sales$/, "$1% من المبيعات"], [/^(\d+) cancelled$/, "$1 ملغاة"], [/^No sales (today|this week|this month) yet\.$/, "لا مبيعات بعد."], [/^(\S+) to (\S+)$/, "$1 إلى $2"],
  [/^(\S+) (\S*) · (\d+) items · (Cash|On debt)$/, (m, d, t, n, w) => `${d} ${t} · ${n} مواد · ${w === "Cash" ? "نقد" : "دين"}`], [/^Expiring 3 months · (\d+)$/, "تنتهي خلال 3 أشهر · $1"], [/^Low · (\d+)$/, "قليل · $1"], [/^Refrigerated · (\d+)$/, "براد · $1"], [/^No sell price · (\d+)$/, "بدون سعر · $1"],
  [/^· next expiry (.+)$/, "· أقرب انتهاء $1"], [/^(.*) · next expiry (\S+)(.*)$/, "$1 · أقرب انتهاء $2$3"], [/^(.*) in stock · exp (\S+)$/, "$1 في المخزون · ينتهي $2"], [/^(.*) in stock$/, "$1 في المخزون"]);
AR_RX.push([/^This line can't be removed because it has (sales|stock changes|a return to the supplier)\. Cancel those first, or correct the line instead\.$/, (m, w) => `لا يمكن حذف هذا السطر لأن عليه ${w === "sales" ? "مبيعات" : w === "stock changes" ? "تغييرات مخزون" : "إرجاع للمورد"}. ألغها أولاً أو صحح السطر بدلاً من ذلك.`]);
Object.assign(AR, {"Owner approval needed":"تحتاج موافقة المالك","Not saved: this needs the owner's approval.":"لم يُحفظ: يحتاج موافقة المالك.","Confirm cancel":"تأكيد الإلغاء","Reason for cancelling":"سبب الإلغاء","Write the reason for cancelling.":"اكتب سبب الإلغاء.","Tap again to cancel":"اضغط مرة أخرى للإلغاء","Only the owner can do this.":"هذا للمالك فقط.","PIN is 4 to 6 digits.":"الرمز من 4 إلى 6 أرقام.","Discount staff may give without your PIN (% of the receipt)":"الخصم المسموح للموظف بدون رمزك (% من الوصل)","Staff also need your PIN to sell below the set price, sell more than the stock shows, cancel a sale or payment or expense, write off or add stock, and save a stocktake.":"يحتاج الموظف رمزك أيضاً للبيع بأقل من السعر المحدد، والبيع أكثر من المخزون، وإلغاء بيعة أو دفعة أو مصروف، وشطب أو إضافة مخزون، وحفظ الجرد."});
AR_RX.push([/^(.+), enter your PIN to allow this\.$/, "$1، أدخل رمزك للسماح بهذا."], [/^Cancelled: (.+)$/, "ملغاة: $1"]);
Object.assign(AR, {"Restore backup":"استرجاع نسخة","Backup made":"تاريخ النسخة","Missing here, will be added":"غير موجودة هنا، ستُضاف","Newer in the file, will replace":"أحدث في الملف، ستُستبدل","Changed or cancelled here after the backup, kept":"تغيرت أو أُلغيت هنا بعد النسخة، تبقى كما هي","Already the same":"متطابقة","Nothing is deleted. Records you changed or cancelled after this backup stay as they are.":"لا يُحذف شيء. السجلات التي غيرتها أو ألغيتها بعد هذه النسخة تبقى كما هي.","You see what will change before anything is saved. Nothing is deleted, and nothing you changed or cancelled after the backup is undone.":"ترى ما سيتغير قبل الحفظ. لا يُحذف شيء، ولا يُلغى ما غيرته أو ألغيته بعد النسخة."});
AR_RX.push([/^Restore (\d+) records$/, "استرجاع $1 سجل"], [/^Restored (\d+) records\.$/, "تم استرجاع $1 سجل."]);
Object.assign(AR, {"Changes after closing (new sales, payments, cancels)":"تغييرات بعد الإغلاق (مبيعات ودفعات وإلغاءات جديدة)","Change today's day close":"تعديل إغلاق اليوم","That day is already closed. Use today's date.":"هذا اليوم مغلق. استخدم تاريخ اليوم.","Only the owner can approve invoices.":"اعتماد الفواتير للمالك فقط."});
AR_RX.push([/^This is more than the customer owes \((.+)\)\. Tap Save payment again to keep the extra as the customer's credit\.$/, "هذا أكثر مما على الزبون ($1). اضغط حفظ الدفعة مرة أخرى لإبقاء الزيادة رصيداً للزبون."], [/^This invoice can't be put on hold because a line it has (sales|stock changes|a return to the supplier)\.$/, (m, w) => `لا يمكن إيقاف هذه الفاتورة لأن أحد سطورها عليه ${w === "sales" ? "مبيعات" : w === "stock changes" ? "تغييرات مخزون" : "إرجاع للمورد"}.`]);
Object.assign(AR, {"Name, dose, barcode":"الاسم، الجرعة، الباركود","Scan into this box":"امسح الباركود هنا","Enter price":"أدخل السعر","Customers":"الزبائن","Prefilled syringe":"سرنجة جاهزة","Pen":"قلم","Tablet":"حبوب","Ampoule":"أمبولة","Vial":"فيال","Suppository":"تحاميل","Pessary":"تحاميل مهبلية","Eye drops":"قطرة عين","Eye gel":"جل عين","Needle":"إبر","Vaginal capsule":"كبسول مهبلي"});
Object.assign(AR, {"Fill lines from Excel or CSV":"تعبئة الأسطر من ملف إكسل أو CSV","Fill from Excel or CSV":"تعبئة من ملف إكسل أو CSV","Check invoice from file":"راجع الفاتورة من الملف","Please check":"يرجى المراجعة","Flagged when filled from the file":"ملاحظات عند التعبئة من الملف",
  "Fill invoice from a file":"تعبئة الفاتورة من ملف","Fill count from a file":"تعبئة الجرد من ملف","Bonus qty column":"عمود كمية البونص","Discount % column":"عمود نسبة الخصم","Discount (IQD) column":"عمود الخصم (دينار)","Expiry column":"عمود الانتهاء","Batch column":"عمود الوجبة","Refrigerated column":"عمود البراد",
  "Line value column":"عمود قيمة السطر","Unit price column":"عمود سعر الوحدة","Paid qty column":"عمود الكمية المدفوعة","Product column":"عمود المادة","Count column":"عمود العدد","Loose small units column":"عمود الوحدات الصغيرة المفردة","Invoice lines":"أسطر الفاتورة",
  "Bonus rows joined to the line above":"أسطر بونص أضيفت للسطر الذي فوقها","Empty or total rows left out":"أسطر فارغة أو مجاميع تُركت","Lines with no price":"أسطر بدون سعر","Lines with no batch":"أسطر بدون وجبة","Lines with no expiry":"أسطر بدون تاريخ انتهاء","Qty":"الكمية","Value":"القيمة",
  "Back to the invoice":"رجوع إلى الفاتورة","Back to the count":"رجوع إلى الجرد","The count column is in":"عمود العدد بوحدة","Boxes":"علب","Smallest units (tablets, pieces)":"أصغر وحدة (حبة، قطعة)","Use":"استخدام","System":"النظام","Counted":"المعدود","No count in the row":"لا يوجد عدد في السطر",
  "No lines found. Check the Product and Paid qty columns.":"لم توجد أسطر. راجع عمود المادة وعمود الكمية.","Showing the first 60 lines. All of them go into the invoice.":"تظهر أول 60 سطراً. كلها تدخل في الفاتورة.",
  "Showing the first 400 rows. All ticked rows are still used.":"تظهر أول 400 سطر. كل الأسطر المحددة تُستخدم.","No value in the file; no matching priced line above":"لا قيمة في الملف؛ ولا يوجد سطر مسعّر مطابق فوقه"});
const arRow = t => t.replace(/^Row (\d+): qty ([\d.]+) with no value = bonus$/, "السطر $1: كمية $2 بدون قيمة = بونص").replace(/^Row (\d+): no product name\.$/, "السطر $1: لا يوجد اسم مادة.").replace(/^Row (\d+): expiry "(.*)" not understood, left blank\.$/, "السطر $1: تاريخ الانتهاء «$2» غير مفهوم، تُرك فارغاً.");
// a "• " list item is translated like the same text without the dot
AR_RX.unshift([/^• (.+)$/, (m, t) => { const x = trOne(t); return x === null ? m : "• " + x; }], [/^Row \d+: .+$/, t => { const x = t.split(" · ").map(arRow).join(" · "); return x === t ? t : x; }],
  [/^(.+) · (\d+) rows\. Check which column is which\. Nothing is saved now: the lines go into the invoice form, where you check them against the paper and tap Save\.$/, "$1 · $2 سطر. تأكد من كل عمود. لا يُحفظ شيء الآن: الأسطر تدخل في نموذج الفاتورة، حيث تراجعها مع الورقة ثم تضغط حفظ."],
  [/^(.+) · (\d+) rows\. Check which column is which, then check the matches\. Ticked rows go into the count; you still check them and the owner saves the count\.$/, "$1 · $2 سطر. تأكد من كل عمود ثم راجع المطابقات. الأسطر المحددة تدخل في الجرد؛ تراجعها ثم يحفظ المالك الجرد."],
  [/^Filled from the file (.*)\. Check every line against the paper invoice before saving\. Blank prices, batches and expiry dates stay blank until you type them\. Nothing is saved until you tap Save\.$/, "عُبئت من الملف $1. راجع كل سطر مع الفاتورة الورقية قبل الحفظ. الأسعار والوجبات وتواريخ الانتهاء الفارغة تبقى فارغة حتى تكتبها. لا يُحفظ شيء حتى تضغط حفظ."],
  [/^Put (\d+) lines into the invoice$/, "إدخال $1 سطر في الفاتورة"], [/^Put (\d+) items into the count$/, "إدخال $1 مادة في الجرد"],
  [/^(\d+) lines filled in from the file\. Check them, then tap Save invoice\.$/, "عُبئ $1 سطر من الملف. راجعها ثم اضغط حفظ الفاتورة."], [/^(\d+) items filled in from the file\. Check them, then save the count\.$/, "عُبئت $1 مادة من الملف. راجعها ثم احفظ الجرد."]);
Object.assign(AR, {"Phone storage almost full":"ذاكرة الهاتف شبه ممتلئة","Space used on this device":"المساحة المستخدمة على هذا الجهاز","Download a full backup in Settings, then free space on the phone (old photos, videos, apps). Don't delete this app or its website data.":"نزّل نسخة احتياطية كاملة من الإعدادات، ثم وفّر مساحة في الهاتف (صور وفيديوهات وتطبيقات قديمة). لا تحذف هذا التطبيق ولا بيانات موقعه.",
  "The phone may clear this app's data if it runs out of space. Keep cloud sync on and download a backup now and then.":"قد يمسح الهاتف بيانات هذا التطبيق إذا نفدت المساحة. أبقِ المزامنة السحابية مفعّلة ونزّل نسخة احتياطية بين حين وآخر.",
  "This device's storage is full, so nothing was saved. Free space on the phone (old photos, videos, apps), then try again. Don't delete this app or its website data.":"ذاكرة هذا الجهاز ممتلئة فلم يُحفظ شيء. وفّر مساحة في الهاتف (صور وفيديوهات وتطبيقات قديمة) ثم حاول مرة أخرى. لا تحذف هذا التطبيق ولا بيانات موقعه.",
  "Couldn't save on this device. Close the app fully (swipe it away) and open it again, then try again. Your saved data is safe.":"تعذّر الحفظ على هذا الجهاز. أغلق التطبيق تماماً (اسحبه للأعلى) وافتحه من جديد ثم حاول مرة أخرى. بياناتك المحفوظة سليمة."});
Object.assign(AR, {"Allow selling on debt (دين)":"السماح بالبيع بالدين","Return items":"إرجاع مواد","Returns":"المرتجعات","Save return":"حفظ الإرجاع","What happens to the items":"ماذا يحصل للمواد","Back on the shelf (stock goes back)":"تعود للرف (يرجع المخزون)","Damaged or opened (stock stays out)":"تالفة أو مفتوحة (لا يرجع المخزون)","Reason":"السبب","Customer return":"إرجاع من زبون","Customer return (damaged)":"إرجاع من زبون (تالف)","The refund comes off the customer's debt.":"المبلغ المرجع يُخصم من دين الزبون.","The refund is paid from the cash box.":"المبلغ المرجع يُدفع من الصندوق.","Needs the owner's PIN.":"يحتاج رمز المالك.","Enter how many come back.":"أدخل الكمية المرجعة.","Write the reason for the return.":"اكتب سبب الإرجاع.","Items from this receipt were already returned. Return the rest instead of cancelling.":"أُرجعت مواد من هذا الوصل. أرجع الباقي بدلاً من الإلغاء.","Customer (optional)":"الزبون (اختياري)","No customer":"بدون زبون","Cash":"نقد","Change":"الباقي","No expiry date":"بدون تاريخ انتهاء","Keys: F2 search · ↑ ↓ results · F4 unit · + − quantity · F9 save · F10 print":"المفاتيح: F2 بحث · ↑ ↓ النتائج · F4 الوحدة · + − الكمية · F9 حفظ · F10 طباعة","Today's cash box is already closed. Sales saved now show under \"Changes after closing\" in Money.":"صندوق اليوم مغلق. المبيعات التي تُحفظ الآن تظهر تحت \"تغييرات بعد الإغلاق\" في الحسابات."});
AR_RX.push([/^(.+): the quantity must be a whole number\. To sell part of a box, choose the strip or tablet unit\.$/, "$1: الكمية يجب أن تكون عدداً صحيحاً. لبيع جزء من العلبة اختر الشريط أو الحبة."], [/^Cash received \(([\d,]+) IQD\) is less than the total \(([\d,]+) IQD\)\. Take the rest, or choose "On debt"\.$/, "النقد المستلم ($1 دينار) أقل من المجموع ($2 دينار). استلم الباقي أو اختر \"دين\"."], [/^Return saved\. Refund (.+)\.$/, "حُفظ الإرجاع. المبلغ المرجع $1."], [/^Returns −(.+)$/, "مرتجعات −$1"], [/^(.+) has no set price \(sold at ([\d,]+) IQD\)$/, "$1 بدون سعر محدد (بيع بـ $2 دينار)"], [/^sold$/, "مباع"], [/^can still come back$/, "يمكن إرجاعها"]);
Object.assign(AR, {"Owner: sell anyway (owner PIN)":"المالك: بِع على أي حال (رمز المالك)","Out of stock":"نافد","Stock history":"حركة المخزون","Came in":"وارد","Sold":"مباع","Sold, then cancelled":"مباع ثم أُلغي","Returned to supplier":"مرتجع للمورد","Stocktake":"جرد",
  "Stock alerts":"تنبيهات المخزون","Stock below zero":"مخزون تحت الصفر","Low stock":"مخزون قليل","Expired stock":"مخزون منتهي","Expiring in 3 months":"ينتهي خلال 3 أشهر","Sales blocked":"مبيعات مُنعت","Sold past the stock":"بيع أكثر من المخزون","Stocktake differences":"فروقات الجرد",
  "Possible duplicate items":"مواد قد تكون مكررة","Stock changes without approval":"تغييرات مخزون بدون موافقة","Cloud sync failed":"فشلت المزامنة السحابية","Sale blocked":"بيع مُنع","Stocktake difference":"فرق جرد","Stock change without approval":"تغيير مخزون بدون موافقة",
  "Do a stocktake for this item.":"اعمل جرداً لهذه المادة.","Restock it, or remove it from open sales.":"أعد تزويدها، أو احذفها من المبيعات المفتوحة.","Order more.":"اطلب كمية أكثر.","Write it off or return it to the supplier.":"أتلفها أو أرجعها للمورد.","Sell it first or return it to the supplier.":"بِعها أولاً أو أرجعها للمورد.","Restock it.":"أعد تزويدها.",
  "Check why: a sale not entered, a loss, or a counting mistake.":"تحقق من السبب: بيع لم يُسجل، أو فقدان، أو خطأ في العد.","Open each item and check the pack size; if they are the same, use one name on new invoices.":"افتح كل مادة وتحقق من حجم العبوة؛ إذا كانت نفسها فاستخدم اسماً واحداً في الفواتير الجديدة.",
  "Check this change with the person who made it.":"راجع هذا التغيير مع الشخص الذي قام به.","Open Settings and tap Sync now.":"افتح الإعدادات واضغط مزامنة الآن.","Stock alerts on Home":"تنبيهات المخزون في الرئيسية","Low stock uses \"Alert when below\" on each item.":"المخزون القليل يعتمد على «نبّه عندما يقل عن» في كل مادة.",
  "No alerts.":"لا توجد تنبيهات.","Showing the first 300.":"تظهر أول 300.","Showing the newest 60. The Excel download has all of them.":"تظهر أحدث 60. ملف الإكسل فيه الكل.","Is this an item you already have?":"هل هذه مادة موجودة عندك؟","Choose…":"اختر…","A new item":"مادة جديدة",
  "Choose for each line, then tap Save again.":"اختر لكل سطر ثم اضغط حفظ مرة أخرى.","past the stock, owner approved":"أكثر من المخزون، بموافقة المالك","not confirmed yet":"غير مؤكد بعد","approved":"بموافقة",
  "Staff also need your PIN to sell below the set price, cancel a sale or payment or expense, write off or add stock, and save a stocktake. Nobody can sell more than the stock shows; only the owner can, with the owner PIN.":"يحتاج الموظفون رمزك للبيع بأقل من السعر المحدد، وإلغاء بيعة أو دفعة أو مصروف، وإتلاف أو إضافة مخزون، وحفظ الجرد. لا أحد يستطيع البيع أكثر من المخزون؛ المالك فقط برمز المالك."});
const arShort = (n, a, tail) => `${n}: ${a}. لا يمكن إكمال هذا البيع. ${tail}`;
AR_RX.unshift([/^(.+): OUT OF STOCK — Available quantity: 0\. This sale cannot be completed\. Restock the item or remove it from the invoice\.$/, (m, n) => arShort(n, "نفد من المخزون — الكمية المتوفرة: 0", "أعد تزويد المادة أو احذفها من الفاتورة.")],
  [/^(.+): NOT ENOUGH STOCK — Available quantity: (.+)\. This sale cannot be completed\. Lower the quantity or remove the item from the invoice\.$/, (m, n, q) => arShort(n, `المخزون غير كافٍ — الكمية المتوفرة: ${q}`, "قلّل الكمية أو احذف المادة من الفاتورة.")],
  [/^Only (.+) left in this batch\. Stock can't go below zero\.$/, "بقي $1 فقط في هذه الوجبة. لا يمكن أن ينزل المخزون تحت الصفر."], [/^Only (.+) left in stock\. Stock can't go below zero\.$/, "بقي $1 فقط في المخزون. لا يمكن أن ينزل المخزون تحت الصفر."],
  [/^Line (\d+) \((.*)\): (.+) already sold, written off or returned\. Paid \+ bonus can't be less than that\. Cancel those first\.$/, "السطر $1 ($2): تم بيع أو إتلاف أو إرجاع $3. لا يمكن أن يكون المدفوع + البونص أقل من ذلك. ألغها أولاً."],
  [/^(.+): (.+) already sold or written off\. The usable received quantity can't be less than that\.$/, "$1: تم بيع أو إتلاف $2. لا يمكن أن تكون الكمية المستلمة الصالحة أقل من ذلك."],
  [/^(.+): only (\d+) left from this invoice line \(the rest was sold or written off\)\. Stock can't go below zero\.$/, "$1: بقي $2 فقط من هذا السطر (الباقي بيع أو أُتلف). لا يمكن أن ينزل المخزون تحت الصفر."],
  [/^Same item as (.+)$/, "نفس المادة: $1"], [/^Line (\d+): (.+)$/, "السطر $1: $2"], [/^See all (\d+)$/, "عرض الكل $1"], [/^last bought (.+)$/, "آخر شراء $1"], [/^alert below (\d+) boxes$/, "تنبيه تحت $1 علب"], [/^batch (.+)$/, "وجبة $1"],
  [/^· (You have never downloaded a backup\.|Last backup (\d+) days ago\.) Download the Excel file weekly( \(today is Friday\))?\.$/, (m, a, d, f) => `· ${d ? `آخر نسخة احتياطية قبل ${d} يوم.` : "لم تحفظ نسخة احتياطية بعد."} حمّل ملف الإكسل كل أسبوع${f ? " (اليوم الجمعة)" : ""}.`],
  [/^receipt (.+)$/, "وصل $1"], [/^approved by (.+)$/, "بموافقة $1"], [/^([^·]+) wanted$/, "المطلوب $1"], [/^([^·]+) available$/, "المتوفر $1"], [/^(\d+) items$/, "$1 مواد"], [/^counted (.+), system (.+)$/, "المعدود $1، النظام $2"]);
window.addEventListener("online", () => $("#netDot")?.classList.remove("off")); window.addEventListener("offline", () => $("#netDot")?.classList.add("off"));
// every record written while someone is signed in carries their name and the time
const baseWrite = write;
const staffStamp = data => data && typeof data === "object" && S.staff ? {...data, staffBy:S.staff.id, staffByName:S.staff.name, staffAt:nowIso()} : data;
write = async function(path, data, merge){ clearMemo(); try { return await baseWrite(path, staffStamp(data), merge); } finally { clearMemo(); } };
const baseWriteMany = writeMany;
writeMany = async function(ops){ clearMemo(); try { return await baseWriteMany(ops.map(o => ({...o, data:staffStamp(o.data)}))); } finally { clearMemo(); } };
// pages scroll inside the middle area now, so "go to top" scrolls that area
window.scrollTo = function(){ const v = document.getElementById("view"); if (v) v.scrollTop = 0; };
/* ---- grouped menu: group headings with an alert count, a "Screen > group" crumb in the top bar and a screen finder (Ctrl+K, or the search button) ---- */
const GROUP_OF = {sell:"Sales/POS", customers:"Patients", chronic:"Patients", stock:"Inventory", items:"Purchasing", invoices:"Purchasing", suppliers:"Purchasing", payments:"Finance", money:"Finance", books:"Finance", staff:"Administration", settings:"Administration"};
let navCount = {at:0, v:{}};
function navAlerts(){
  if (Date.now() - navCount.at < 4000) return navCount.v; navCount.at = Date.now();
  let low = 0, due = 0, stale = 0, late = 0;
  try { low = lowStock(catalog(), usedMap()).length; due = E.chronic.filter(c => !c.deleted && c.active !== false && chrStatus(c).dl <= ALERT_DAYS() && !chrStatus(c).givenThis).length; stale = staleList().length; late = isOwner() ? lateShifts().length : 0; } catch(e){}
  return navCount.v = {inventory:low, patients:due, purchasing:stale, admin:late};
}
/* a group with a heading starts closed; tapping the heading shows or hides its screens. At most two groups stay open:
   opening a third closes the one opened longest ago. The screen in use always shows, even in a closed group */
let navOpen = [];
function navToggle(g){ navOpen = navOpen.includes(g) ? navOpen.filter(x => x !== g) : [...navOpen, g].slice(-2); navGroups(); }
function navGroups(){
  const tl = document.querySelector("nav.tabs .tl"); if (!tl) return; const al = navAlerts();
  const heads = {}, seen = {};
  for (const el of tl.querySelectorAll(".ng")) heads[el.dataset.grp] = el;
  for (const el of tl.querySelectorAll("[data-tab]")){ const g = el.dataset.g, h = heads[g]; if (!el.hidden) seen[g] = true;
    el.classList.toggle("gshut", !!h && !navOpen.includes(g) && el.dataset.tab !== S.tab); }
  for (const [g, el] of Object.entries(heads)){ el.hidden = !seen[g]; const n = al[g] || 0, nb = el.querySelector(".nb"); if (nb){ nb.hidden = !n; nb.textContent = n > 99 ? "99+" : n; }
    el.setAttribute("aria-expanded", String(navOpen.includes(g))); el.setAttribute("role", "button"); el.tabIndex = 0; }
  let c = $("#crumb"), scr = document.querySelector("header.top .scr");
  if (!c && scr){ c = document.createElement("span"); c.id = "crumb"; c.className = "crumb"; scr.insertBefore(c, $("#scrTitle")); const b = document.createElement("button"); b.type = "button"; b.id = "finderBtn"; b.setAttribute("aria-label", "Find a screen"); b.dataset.xfind = "1"; b.textContent = "⌕"; b.style.cssText = "min-height:28px;height:28px;padding:0 8px;margin-inline-start:8px"; scr.appendChild(b); }
  if (c){ const g = GROUP_OF[S.tab] || ""; const t = g ? g + " ›" : ""; if (c.dataset.k !== t + S.lang){ c.dataset.k = t + S.lang; c.textContent = t ? t + " " : ""; if (S.lang === "ar") translate(c); } }
}
/* the finder also finds records: medicines (name or barcode), customers, suppliers, invoices and receipt numbers,
   each only when the person may open that screen. Record names are shown as typed (never translated) */
function finderHits(q){
  const out = [], raw = q.trim(), n = normName(raw); if (raw.length < 2) return out;
  const has = (...v) => normName(v.join(" ")).includes(n), take = (list, max = 6) => list.slice(0, max);
  if (canUse("stock") || canUse("sell")) out.push(...take(catalog().filter(p => (p.barcode && String(p.barcode) === raw) || has(p.name, p.strength, p.form, p.sci))).map(p =>
    ({kind:"Medicine", t:pname(p), s:[p.strength, p.form, p.barcode].filter(Boolean).join(" · "), attr: canUse("stock") ? `data-xprod="${esc(p.id)}"` : `data-xfindsell="${esc(p.name)}"`})));
  if (canUse("customers")) out.push(...take(E.customers.filter(c => !c.deleted && (has(c.name) || (c.phone && String(c.phone).replace(/\D/g, "").includes(raw.replace(/\D/g, "") || "-"))))).map(c => ({kind:"Customer", t:c.name, s:c.phone || "", attr:`data-xcust="${esc(c.id)}"`})));
  if (canUse("chronic")) out.push(...take(E.chronic.filter(c => !c.deleted && has(c.name))).map(c => ({kind:"Chronic card", t:c.name, s:c.phone || "", attr:`data-xfindgo="chronic"`})));
  if (canUse("suppliers")) out.push(...take(S.suppliers.filter(x => has(x.name, x.nameAr || ""))).map(x => ({kind:"Supplier", t:x.name, s:x.nameAr || "", attr:`data-open="sup:${esc(x.id)}"`})));
  if (canUse("invoices")) out.push(...take(S.invoices.filter(i => String(i.invoiceNo || "").toLowerCase().includes(raw.toLowerCase()))).map(i => ({kind:"Invoice", t:`${supName(i.supplierId)} · ${i.invoiceNo}`, s:i.date || "", attr:`data-open="${esc(i.id)}"`})));
  if (canUse("sell")) out.push(...take(E.sales.filter(x => String(x.no || "").toLowerCase().includes(raw.toLowerCase())).sort((a, b) => String(b.at).localeCompare(String(a.at)))).map(x => ({kind:"Receipt", t:x.no, s:`${x.date} · ${iqd(x.total)}${x.voided ? " · Cancelled" : ""}`, attr:`data-xsale="${esc(x.id)}"`})));
  return out;
}
function finderSheet(){
  const items = [...document.querySelectorAll("nav.tabs [data-tab]")].filter(b => !b.hidden).map(b => ({tab:b.dataset.tab, name:b.textContent, grp:GROUP_OF[b.dataset.tab] || ""}));
  openSheet("Find", `<div style="display:grid;gap:8px"><input id="finderQ" type="search" autocomplete="off" placeholder="Screen, medicine, barcode, customer, invoice or receipt"><div class="list" id="finderList"></div><p class="note">Shortcut: Ctrl+K</p></div>`);
  const draw = () => { const raw = $("#finderQ").value || "", q = raw.trim().toLowerCase(), l = $("#finderList");
    const hits = items.filter(x => !q || x.name.toLowerCase().includes(q) || x.grp.toLowerCase().includes(q) || (S.lang === "ar" && (AR[x.name] || AR[x.grp] || "").includes(q)));
    const recs = finderHits(raw);
    l.innerHTML = hits.map(x => `<button type="button" class="row" data-xfindgo="${x.tab}"><span class="main"><span class="t">${esc(x.name)}</span>${x.grp ? `<span class="s">${esc(x.grp)}</span>` : ""}</span></button>`).join("")
      + recs.map(r => `<button type="button" class="row" ${r.attr}><span class="main"><span class="t" data-keep="1">${esc(r.t)}</span><span class="s"><span>${esc(r.kind)}</span>${r.s ? ` · <span data-keep="1">${esc(r.s)}</span>` : ""}</span></span></button>`).join("")
      || `<div class="empty">Nothing matches.</div>`;
    if (S.lang === "ar") translate(l); };
  $("#finderQ").addEventListener("input", draw); $("#finderQ").addEventListener("keydown", ev => { if (ev.key === "Enter") $("#finderList .row")?.click(); });
  draw(); if (S.lang === "ar") translate($("#sheet")); setTimeout(() => $("#finderQ")?.focus(), 60);
}
document.addEventListener("click", ev => { const t = ev.target.closest("button"); if (!t) return;
  if (t.dataset.xfind){ finderSheet(); return; }
  if (t.dataset.xfindgo){ closeSheet(); document.querySelector(`nav.tabs [data-tab="${t.dataset.xfindgo}"]`)?.click(); }
  if (t.dataset.xfindsell){ closeSheet(); S.sellQ = t.dataset.xfindsell; document.querySelector('nav.tabs [data-tab="sell"]')?.click(); } });
document.addEventListener("keydown", ev => { if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k" && !$("#lockScreen")){ ev.preventDefault(); finderSheet(); } });
/* ---- phone (up to 760px wide): bottom bar with three screens and Menu at the right. Menu opens the grouped screen list upward.
   Owner's choice (24 Oct 2026): the bar slides away while the page scrolls down and comes back on a small scroll up.
   It always shows at the top of a page and on a page too short to scroll, so it can never get lost.
   A slot is a screen ("stock") or a group ("grp:purchasing", which opens the group's last used screen) ---- */
const BOT_DEFAULT = ["home", "sell", "grp:purchasing"], BOT_SPARE = ["home", "sell", "grp:purchasing", "stock", "customers", "reports", "grp:finance", "settings"];
const botLast = {};
const navBtn = k => document.querySelector(`nav.tabs [data-tab="${k}"]`);
function botTarget(v){
  if (!v.startsWith("grp:")) return navBtn(v) && canUse(v) ? v : null;
  const ks = [...document.querySelectorAll(`nav.tabs [data-g="${v.slice(4)}"]`)].map(b => b.dataset.tab).filter(canUse);
  return ks.includes(botLast[v]) ? botLast[v] : ks[0] || null;
}
function botSlots(){
  const want = Array.isArray(E.cfg.botbar) && E.cfg.botbar.length === 3 ? E.cfg.botbar : BOT_DEFAULT, out = [];
  for (const v of [...want, ...BOT_SPARE]){ if (out.length === 3) break; const k = botTarget(v); if (k && !out.some(o => o.k === k)) out.push({v, k}); }
  return out;
}
function botLabel(v){
  const el = v.startsWith("grp:") ? document.querySelector(`nav.tabs .ng[data-grp="${v.slice(4)}"]`) || navBtn(botTarget(v)) : navBtn(v);
  return {svg: el?.querySelector("svg.ic")?.outerHTML || "", name: (el?.querySelector(".gl,.tx")?.textContent || "").trim()};
}
let botSig = "", botTab = "";
function botBar(){
  const bar = $("#botbar"); if (!bar) return;
  if (S.tab !== botTab){ botTab = S.tab; if (document.body.classList.contains("botmenu")) botMenu(false); } // any way of changing screen closes the menu
  const g = navBtn(S.tab)?.dataset.g, slots = botSlots();
  for (const o of slots) if (o.v.startsWith("grp:") && o.v.slice(4) === g) botLast[o.v] = S.tab;
  const sig = JSON.stringify([slots, S.tab, S.lang]); if (sig === botSig) return; botSig = sig;
  const menuOpen = document.body.classList.contains("botmenu");
  bar.innerHTML = slots.map(o => { const l = botLabel(o.v), on = o.v.startsWith("grp:") ? o.v.slice(4) === g : o.k === S.tab;
    return `<button type="button" data-xbot="${esc(o.v)}"${on ? ' aria-current="page"' : ""}>${l.svg}<span>${esc(l.name)}</span></button>`; }).join("")
    + `<button type="button" class="botmenu" data-xbotmenu="1" aria-expanded="${menuOpen}" aria-label="Menu">${botLabel("menu").svg || `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>`}<span>Menu</span></button>`;
  if (S.lang === "ar") translate(bar);
}
function botMenu(on){ document.body.classList.toggle("botmenu", on); $("#botdim").hidden = !on; $("#botbar [data-xbotmenu]")?.setAttribute("aria-expanded", String(on)); if (on) document.querySelector("nav.tabs")?.scrollTo?.(0, 0); }
let botY = 0;
function botShow(on){ document.body.classList.toggle("bothide", !on); }
$("#view")?.addEventListener("scroll", ev => { const v = ev.currentTarget, y = v.scrollTop, d = y - botY;
  if (y <= 4 || v.scrollHeight - v.clientHeight < 40) botShow(true); else if (d > 6) botShow(false); else if (d < -6) botShow(true);
  if (Math.abs(d) > 6 || y <= 4) botY = y; }, {passive:true});
document.addEventListener("click", ev => {
  const b = ev.target.closest("#botbar button, #botdim, nav.tabs [data-tab]"); if (!b) return;
  if (b.id === "botdim"){ botMenu(false); return; }
  if (b.dataset.xbotmenu){ botMenu(!document.body.classList.contains("botmenu")); return; }
  if (b.dataset.xbot){ botMenu(false); const k = botTarget(b.dataset.xbot); if (k) navBtn(k)?.click(); return; }
  if (b.dataset.tab && document.body.classList.contains("botmenu")) botMenu(false);
});
document.addEventListener("keydown", ev => { if (ev.key === "Escape" && document.body.classList.contains("botmenu")) botMenu(false); });
AR_RX.push([/^(.+) \(group\)$/, "$1 (مجموعة)"]);
function botSettings(){
  const opts = [...document.querySelectorAll("nav.tabs .ng")].map(h => ["grp:" + h.dataset.grp, h.querySelector(".gl").textContent.trim() + " (group)"])
    .concat([...document.querySelectorAll("nav.tabs [data-tab]")].map(b => [b.dataset.tab, b.querySelector(".tx").textContent.trim()]));
  const cur = Array.isArray(E.cfg.botbar) && E.cfg.botbar.length === 3 ? E.cfg.botbar : BOT_DEFAULT;
  return `<div class="sum" style="gap:10px"><b>Phone bottom bar</b><p class="note">On a phone, the bar at the bottom has these three buttons, from the left, and Menu at the right. A group button opens the screen last used in that group. Staff who may not open a screen get another one instead.</p>
    <div class="grid2">${[0, 1, 2].map(i => `<label>Button ${i + 1}<select id="sBot${i}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${cur[i] === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`).join("")}</div></div>`;
}
document.addEventListener("click", ev => { const h = ev.target.closest("nav.tabs .ng"); if (h) navToggle(h.dataset.grp); });
document.addEventListener("keydown", ev => { const h = ev.target.closest?.("nav.tabs .ng"); if (h && (ev.key === "Enter" || ev.key === " ")){ ev.preventDefault(); navToggle(h.dataset.grp); } });
Object.assign(AR, {"POS":"نقطة البيع","Sales/POS":"المبيعات / نقطة البيع","Sales/POS ›":"المبيعات / نقطة البيع ›","Phone bottom bar":"الشريط السفلي في الهاتف","Button 1":"الزر 1","Button 2":"الزر 2","Button 3":"الزر 3","On a phone, the bar at the bottom has these three buttons, from the left, and Menu at the right. A group button opens the screen last used in that group. Staff who may not open a screen get another one instead.":"في الهاتف، يحمل الشريط السفلي هذه الأزرار الثلاثة من اليسار، والقائمة في اليمين. زر المجموعة يفتح آخر شاشة استُخدمت فيها. الموظف الذي لا يملك صلاحية شاشة يظهر له زر آخر بدلها.","Admin":"الإدارة","Quick buttons appear here for the items you sell most. You can also pin an item: open it under Stock and tick \"Quick button on Sell\".":"تظهر هنا أزرار سريعة للمواد الأكثر بيعاً. يمكنك أيضاً تثبيت مادة: افتحها من المخزون وضع علامة على \"زر سريع في البيع\".","Dispensing and sales":"الصرف والمبيعات","Patients":"المرضى","Inventory":"المخزون","Purchasing":"المشتريات","Finance":"المالية","Administration":"الإدارة","Find a screen":"ابحث عن شاشة","Type a screen name":"اكتب اسم الشاشة","Find":"بحث","Screen, medicine, barcode, customer, invoice or receipt":"شاشة، دواء، باركود، زبون، فاتورة أو وصل","Nothing matches.":"لا توجد نتيجة.","Chronic card":"بطاقة مزمن","Invoice":"فاتورة","Shortcut: Ctrl+K":"اختصار: Ctrl+K","No screen matches.":"لا توجد شاشة مطابقة.","Dispensing and sales ›":"الصرف والمبيعات ›","Patients ›":"المرضى ›","Inventory ›":"المخزون ›","Purchasing ›":"المشتريات ›","Finance ›":"المالية ›","Administration ›":"الإدارة ›"});
let lastTabERP = null;
const baseRenderERP = render;
render = window.render = function(){
  clearMemo();
  const navBtns = [...document.querySelectorAll("nav.tabs [data-tab]")];
  navBtns.forEach(b => { b.hidden = !canUse(b.dataset.tab); });
  if (!canUse(S.tab)){ S.tab = navBtns.find(b => !b.hidden)?.dataset.tab || "none"; }
  document.body.classList.toggle("no-newinv", !canUse("newinv"));
  document.body.classList.toggle("on-sell", S.tab === "sell"); // the till uses the full width (see .pos in build.py)
  navGroups(); botBar();
  const tb = document.querySelector(`nav.tabs [data-tab="${S.tab}"] .tx`), st = $("#scrTitle"); if (st && tb && st.textContent !== tb.textContent) st.textContent = tb.textContent;
  $("#netDot")?.classList.toggle("off", !navigator.onLine);
  let bar = $("#staffBar"); if (!bar){ bar = document.createElement("div"); bar.id = "staffBar"; $("header.top").appendChild(bar); }
  const sh = S.session && E.shifts.find(x => x.id === S.session.shiftId);
  bar.innerHTML = S.staff ? `<div class="in2"><span class="who"><span class="av" aria-hidden="true">${esc(S.staff.name.trim().split(/\s+/).map(w => w[0]).join("").slice(0,2).toUpperCase())}</span><b>${esc(S.staff.name)}</b><span class="t">On shift since <span class="num">${esc(hm(sh?.start))}</span></span></span><span class="clock num" id="topClock">${esc(localDT(nowIso()).replace("T", " "))}</span><span class="actions">${sh && !isNum(sh.openCount) ? `<button type="button" class="primary" data-xcountopen="1">Count cash</button>` : ""}<button type="button" data-xmypin="1">Change PIN</button><button type="button" data-xlock="1">Lock</button><button type="button" class="danger" data-xendshift="1">End shift</button></span></div>` : "";
  if (S.lang === "ar") translate(bar);
  const r = baseRenderERP.apply(this, arguments); drawLock();
  if (S.tab !== lastTabERP){ lastTabERP = S.tab; window.scrollTo(0, 0); document.querySelector(`nav.tabs [data-tab="${S.tab}"]`)?.scrollIntoView({block:"nearest", inline:"nearest"}); }
  return r;
};

/* ---------- live data for the new modules ---------- */
/* pop-up windows stay still: when one is already open and its content changes (a choice, a save, a list update),
   only the inside is replaced, at the same scroll place, with no slide or fade again */
const rawOpenSheet = openSheet;
const stillSheets = () => { const animatedOpen = openSheet;
  window.openSheet = openSheet = function(title, html){ const sh = $("#sheet"), panel = sh?.querySelector(".panel");
    if (!sh || sh.hidden) { sh?.classList.remove("stay"); return animatedOpen.apply(this, arguments); }
    const top = panel ? panel.scrollTop : 0; sh.classList.add("stay"); const r = rawOpenSheet.apply(this, arguments); if (panel) panel.scrollTop = top; return r; };
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", stillSheets); else setTimeout(stillSheets, 0); // after the motion script has wrapped openSheet
// changes that arrive together are drawn once, on the next frame, so the screen does not flicker
let renderQueued = false;
const queueRender = () => { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; render(); }); };
(function start(){
  const map = {staff:"staff", shifts:"shifts", counts:"counts", products:"prods", sales:"sales", moves:"moves", customers:"customers", custpays:"custpays", chronic:"chronic", expenses:"expenses", closes:"closes", events:"events", journal:"journal"};
  const total = Object.keys(map).length, got = new Set();
  const progress = () => { const B = window.BOOT; if (!B || B.done) return; B.set(15 + (S.ready ? 35 : 0) + 50 * got.size / total);
    if (S.ready && (got.size === total || !S.db)){ staffAfterData(); render(); B.finish(); } };
  if (!S.db){ if (S.ready && window.BOOT && !BOOT.done && BOOT.ms() > 1500) progress(); else window.BOOT?.set(15 + (S.ready ? 35 : 0)); if ((window.ERP_WAIT = (window.ERP_WAIT || 0) + 1) < 400) setTimeout(start, 25); return; }
  for (const [coll, key] of Object.entries(map)) S.db.collection(coll).onSnapshot(s => { E[key] = s.docs.map(d => ({id:d.id, ...d.data()})); clearMemo(); if (coll === "staff" || coll === "shifts") staffAfterData();
    if (!got.has(coll)){ got.add(coll); progress(); } else queueRender(); }, () => { got.add(coll); progress(); });
  const waitBase = () => { if (!window.BOOT || BOOT.done) return; progress(); if (!S.ready) setTimeout(waitBase, 50); }; waitBase();
  S.db.collection("meta").onSnapshot(s => { const d = s.docs.find(x => x.id === "erp"); E.cfg = d ? d.data() : {}; }, () => {});
})();
Object.assign(AR, {"Count the cash: start of shift":"عدّ النقد: بداية الدوام","Count the cash: end of shift":"عدّ النقد: نهاية الدوام","Counted at the start":"المعدود في البداية","Not counted":"لم يُعدّ","Cash sales":"مبيعات نقدية","Customer payments":"دفعات الزبائن","Cash given back for returns":"نقد مُرجع للزبائن","Expenses paid from the drawer":"مصاريف من الصندوق","Supplier payments in cash":"دفعات نقدية للموردين","Should be in the drawer":"المفروض في الصندوق","Not known yet":"غير معروف بعد","Cash you counted (IQD)":"النقد الذي عددته (دينار)","Count every note in the drawer. The owner sees any difference.":"عدّ كل الأوراق في الصندوق. المالك يرى أي فرق.","Count the drawer before you sell. The owner sees any difference.":"عدّ الصندوق قبل البيع. المالك يرى أي فرق.","Save count and end shift":"حفظ العد وإنهاء الدوام","Save count":"حفظ العد","Count cash":"عدّ النقد","Type the cash you counted.":"اكتب النقد الذي عددته.","Cash count saved.":"تم حفظ عد النقد."});
AR_RX.push([/^Short by (.+)$/, "ناقص $1"], [/^Extra (.+)$/, "زيادة $1"], [/^Cash count saved\. Short by (.+)\.$/, "تم حفظ العد. ناقص $1."], [/^Cash count saved\. Extra (.+)\.$/, "تم حفظ العد. زيادة $1."], [/^Cash at start: (.+?)( · .+)?$/, (m, a, b) => "النقد في البداية: " + a + (b ? " · " + (trOne(b.slice(3)) ?? b.slice(3)) : "")], [/^Cash at end: (.+?)( · .+)?$/, (m, a, b) => "النقد في النهاية: " + a + (b ? " · " + (trOne(b.slice(3)) ?? b.slice(3)) : "")], [/^(\d+) cash counts? did not match this month\. Open the person below to see each shift\.$/, "$1 عدّ نقد غير مطابق هذا الشهر. افتح اسم الموظف أدناه لرؤية كل دوام."]);
Object.assign(AR, {"Connect your pharmacy's cloud so every device shows the same data. You need the four things from Supabase. Type the password yourself; it is never saved in a file.":"اربط سحابة الصيدلية حتى تظهر نفس البيانات على كل الأجهزة. تحتاج أربعة أشياء من Supabase. اكتب كلمة المرور بنفسك، لا تُحفظ في أي ملف.","Public key (Publishable key)":"المفتاح العام (Publishable key)","Show the password":"إظهار كلمة المرور","Wrong email or password. Check them and try again.":"البريد أو كلمة المرور غير صحيحة. تأكد وحاول مرة أخرى.","Can't reach the cloud. Check the internet, and that the Project URL looks like https://xxxx.supabase.co":"لا يمكن الوصول للسحابة. تأكد من الإنترنت ومن أن رابط المشروع بالشكل https://xxxx.supabase.co","The public key is not right. Copy the Publishable key again from Supabase.":"المفتاح العام غير صحيح. انسخ Publishable key من Supabase مرة أخرى.","This account is not on the pharmacy list. Ask the owner to add it.":"هذا الحساب ليس في قائمة الصيدلية. اطلب من المالك إضافته."});
AR_RX.push([/^Sale saved\. Give back ([\d,]+) IQD\.$/, "تم حفظ البيع. أرجع $1 دينار."]);
// on a computer with a keyboard, closing the receipt puts the cursor back in the search box, ready for the next scan
const closeSheetBase = closeSheet;
closeSheet = window.closeSheet = function(){ closeSheetBase(); if (S.tab === "sell" && window.matchMedia("(min-width:761px) and (pointer:fine)").matches) setTimeout(() => { const q = $("#sellQ"); if (q && $("#sheet").hidden) q.focus(); }, 60); };

/* ---- guided start: a short first-use tour, one small tip per screen, and the day's steps for the person on shift ---- */
const TIPS = {
  sell: "Tap a medicine to add it, check the quantity, then tap Pay. Made a mistake? Remove the line before you pay.",
  stock: "This is what is on the shelf now. Use Stocktaking to count a shelf and fix any difference.",
  pricing: "Set the selling price from the cost. The app shows the exact formula it used.",
  customers: "Keep your regular customers here. Open a name to see what they bought.",
  money: "Today's cash in and out. Check it at the end of the day.",
  staff: "Add each person with their own PIN, and choose which screens they can use.",
  settings: "Language, backup and cloud sync are here. Take a backup now and then."
};
const TOUR = [
  ["Welcome to Raihana", "A quick look in four steps. You can skip it any time."],
  ["Sell is your main screen", "Tap a medicine to add it. Check the quantity, then tap Pay. The app tells you how much change to give back."],
  ["Your day", "At the start, count the cash in the drawer. At the end, count it again and tap End shift. The owner sees any difference."],
  ["Help is always near", "Every screen has a small tip at the top. You can show the tour and the tips again from Settings."]
];
function dayCard(){
  const sh = S.staff && curShift(); if (!sh || (S.tab !== "sell" && S.tab !== "home")) return "";
  const counted = isNum(sh.openCount), nc = S.nearN && Date.now() - S.nearN.at < 6e4 ? S.nearN : (S.nearN = {at:Date.now(), n:nearExpiry().length}), ne = nc.n; // counted at most once a minute, not on every key typed in Sell
  const first = ne ? `<div class="r" style="align-items:center"><span>${ne} batch${ne === 1 ? "" : "es"} expire within ${NEAR_MONTHS} months: sell them first</span><button type="button" data-xstartlist="1">See the list</button></div>` : "";
  const started = `<span>✓ Shift started</span> <span class="num">${esc(hm(sh.start))}</span>`, endBtn = `<button type="button" data-xgd="end">Count cash and end shift</button>`;
  return counted ? `<section class="sum" id="dayCard"><div class="r" style="flex-wrap:wrap;align-items:center">${started}<span>✓ Cash counted at the start</span>${endBtn}</div>${first}</section>`
    : `<section class="sum" id="dayCard"><div class="r">${started}</div>
    <div class="r" style="align-items:center"><span>○ Count the cash before you sell</span><button type="button" class="primary" data-xgd="open">Count the cash</button></div>
    <div class="r" style="align-items:center"><span>○ End of the day</span>${endBtn}</div>${first}</section>`;
}
function tipCard(){
  const k = S.tab, seen = lsGet("erp.hints", {}); if (!TIPS[k] || seen[k]) return "";
  return `<div class="banner" id="tipCard" style="display:flex;gap:10px;align-items:center;justify-content:space-between"><span><span aria-hidden="true">💡 </span>${esc(TIPS[k])}</span><button type="button" data-xhint="${k}">Got it</button></div>`;
}
function tourSheet(i){
  const [h, p] = TOUR[i], last = i === TOUR.length - 1;
  openSheet(h, `<p>${esc(p)}</p><p class="note num" style="text-align:center">${i + 1} / ${TOUR.length}</p>
    <div class="actions">${i ? `<button type="button" data-xtour="${i - 1}">Back</button>` : `<button type="button" data-xtour="done">Skip</button>`}
    <button type="button" class="primary" data-xtour="${last ? "done" : i + 1}">${last ? "Start working" : "Next"}</button></div>`);
  if (S.lang === "ar") translate($("#sheet"));
}
// on every screen (also Sell): a device that stopped syncing says so, so changes don't sit unsent for days and the cloud
// project (free plan) isn't paused for no traffic. Signed out: always. Other errors: only after 6 hours without a good sync.
function syncCard(){
  const sy = window.ERP_SYNC; if (window.ERP_MODE === "claude" || !sy?.cfg?.() || S.tab === "settings") return "";
  const out = sy.signedOut(), ok = sy.lastOk?.(), stale = !ok || Date.now() - Date.parse(ok) > 6 * 3600e3;
  if (!out && !(sy.status.state === "error" && stale)) return "";
  const msg = out ? "Cloud sync stopped: this device was signed out." : "Cloud sync is not working.";
  return `<div class="banner bad" id="syncCard" style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span><b>${msg}</b> <span>${sy.pending()} change(s) waiting to upload.</span>${ok ? ` <span>Last good sync: <span class="num">${esc(localDT(ok).replace("T", " "))}</span>.</span>` : ""}</span>${canUse("settings") ? `<button type="button" class="primary" data-tab="settings">${out ? "Sign in again" : "Open Settings"}</button>` : `<span>Ask the owner to open Settings.</span>`}</div>`;
}
const baseRenderGuide = render;
render = window.render = function(){
  const r = baseRenderGuide.apply(this, arguments), v = $("#view");
  if (v && !$("#lockScreen:not([hidden])") && S.ready){
    const html = syncCard() + dayCard() + tipCard();
    if (html){ v.insertAdjacentHTML("afterbegin", html); if (S.lang === "ar") [$("#syncCard"), $("#dayCard"), $("#tipCard")].forEach(e => e && translate(e)); }
    if (!lsGet("erp.tourDone", false) && (S.staff || !E.staff.length) && $("#sheet").hidden){ lsSet("erp.tourDone", true); setTimeout(() => { if ($("#sheet").hidden) tourSheet(0); }, 400); }
    else startCheck();
  }
  SAVE.show();
  return r;
};
document.addEventListener("click", ev => { const t = ev.target.closest("button"); if (!t) return; const d = t.dataset;
  if (d.xgd){ cashSheet(d.xgd); return; }
  if (d.xhint){ const s = lsGet("erp.hints", {}); s[d.xhint] = true; lsSet("erp.hints", s); $("#tipCard")?.remove(); return; }
  if (d.xtour){ if (d.xtour === "done") closeSheet(); else tourSheet(+d.xtour); return; }
  if (d.xguide){ lsSet("erp.hints", {}); lsSet("erp.tourDone", false); closeSheet(); render(); return; }
});
Object.assign(AR, {"Tap a medicine to add it, check the quantity, then tap Pay. Made a mistake? Remove the line before you pay.":"اضغط على الدواء لإضافته، راجع الكمية، ثم اضغط دفع. أخطأت؟ احذف السطر قبل الدفع.","This is what is on the shelf now. Use Stocktaking to count a shelf and fix any difference.":"هذا ما هو موجود على الرف الآن. استعمل الجرد لعد رف وتصحيح أي فرق.","Set the selling price from the cost. The app shows the exact formula it used.":"حدد سعر البيع من الكلفة. التطبيق يعرض المعادلة التي استعملها.","Keep your regular customers here. Open a name to see what they bought.":"احفظ زبائنك الدائمين هنا. افتح الاسم لترى ما اشتراه.","Today's cash in and out. Check it at the end of the day.":"النقد الداخل والخارج اليوم. راجعه في نهاية اليوم.","Add each person with their own PIN, and choose which screens they can use.":"أضف كل شخص برقمه السري، واختر الشاشات التي يستطيع استعمالها.","Language, backup and cloud sync are here. Take a backup now and then.":"اللغة والنسخ الاحتياطي ومزامنة السحابة هنا. خذ نسخة احتياطية من حين لآخر.","Got it":"فهمت","Skip":"تخطي","Next":"التالي","Back":"رجوع","Start working":"ابدأ العمل","Welcome to Raihana":"أهلاً بك في ريحانة","A quick look in four steps. You can skip it any time.":"نظرة سريعة في أربع خطوات. يمكنك تخطيها في أي وقت.","Sell is your main screen":"البيع هو شاشتك الرئيسية","Tap a medicine to add it. Check the quantity, then tap Pay. The app tells you how much change to give back.":"اضغط على الدواء لإضافته. راجع الكمية ثم اضغط دفع. التطبيق يخبرك كم ترجع للزبون.","Your day":"يومك","At the start, count the cash in the drawer. At the end, count it again and tap End shift. The owner sees any difference.":"في البداية عدّ النقد في الصندوق. في النهاية عدّه مرة أخرى واضغط إنهاء الدوام. المالك يرى أي فرق.","Help is always near":"المساعدة دائماً قريبة","Every screen has a small tip at the top. You can show the tour and the tips again from Settings.":"في أعلى كل شاشة نصيحة صغيرة. يمكنك إظهار الجولة والنصائح مرة أخرى من الإعدادات.","✓ Shift started":"✓ بدأ الدوام","✓ Cash counted at the start":"✓ تم عدّ النقد في البداية","○ Count the cash before you sell":"○ عدّ النقد قبل البيع","Count the cash":"عدّ النقد","○ End of the day":"○ نهاية اليوم","Count cash and end shift":"عدّ النقد وإنهاء الدوام","Show the tour and tips again":"إظهار الجولة والنصائح مرة أخرى","Help":"مساعدة"});

/* ---- Sell as a till (23 Oct 2026): split payment and quick button settings, in Arabic ---- */
Object.assign(AR, {"All cash":"نقد بالكامل","All card":"بطاقة بالكامل","Card amount (IQD)":"مبلغ البطاقة (دينار)","Cash part":"الجزء النقدي","Quick buttons":"أزرار سريعة","Quick buttons on Sell":"الأزرار السريعة في البيع","How many buttons":"عدد الأزرار","Change the best sellers":"تغيير الأكثر مبيعاً","Every week (Saturday)":"كل أسبوع (السبت)","Every day":"كل يوم","Every month":"كل شهر","Never: only my pinned items":"أبداً: المواد المثبتة فقط","Pinned items always come first and stay in the same place every day. To pin or unpin an item, open it under Stock and tick \"Quick button on Sell\". The other buttons go to the items on the most receipts, and stay put until the next change.":"المواد المثبتة تظهر أولاً وتبقى في نفس المكان كل يوم. لتثبيت مادة أو إلغاء تثبيتها افتحها من المخزون وضع علامة على \"زر سريع في البيع\". باقي الأزرار للمواد الموجودة في أكثر الوصولات، وتبقى ثابتة حتى التغيير القادم.","Pinned now:":"المثبتة الآن:","No pinned items yet.":"لا توجد مواد مثبتة بعد.","Give the refund back by":"إرجاع المبلغ عن طريق","Cash, from the cash box":"نقداً من الصندوق","Paid by cash and card":"مدفوع نقداً وبالبطاقة","Cash and card":"نقد وبطاقة","Sale paid by cash and card":"بيع مدفوع نقداً وبالبطاقة"});
AR_RX.push([/^Cash ([\d,]+) \+ card ([\d,]+)$/, "نقد $1 + بطاقة $2"], [/^This receipt was paid Cash ([\d,]+) \+ card ([\d,]+) IQD\.$/, "دُفع هذا الوصل: نقد $1 + بطاقة $2 دينار."],
  [/^The card amount is more than the total \(([\d,]+) IQD\)\.$/, "مبلغ البطاقة أكثر من المجموع ($1 دينار)."], [/^Cash received \(([\d,]+) IQD\) is less than the cash part \(([\d,]+) IQD\)\.$/, "المبلغ المستلم ($1 دينار) أقل من الجزء النقدي ($2 دينار)."],
  [/^Cash received \(([\d,]+) IQD\) is less than the total \(([\d,]+) IQD\)\. Take the rest, or put part on the card\.$/, "المبلغ المستلم ($1 دينار) أقل من المجموع ($2 دينار). خذ الباقي أو ادفع جزءاً بالبطاقة."]);

/* ---- forgotten shifts: the owner closes them in one place and the hours are recounted ---- */
const lateShifts = () => E.shifts.filter(x => !x.end && !x.voided && Date.now() - Date.parse(x.start) > LATE_H * 36e5).sort((a, b) => a.start.localeCompare(b.start));
function fixLateSheet(){
  const list = lateShifts(); if (!list.length){ closeSheet(); render(); return; }
  openSheet("Close forgotten shifts", `<p class="note">Set the real end time of each shift. The box starts at 8 hours after the start; change it to the real time. Hours are recounted when you close a shift, and a person never gets more than 24 hours in a day.</p>
    ${list.map(x => { const def = Math.min(Date.now(), Date.parse(x.start) + 8 * 36e5); return `<div class="lineedit"><div class="lh"><b>${esc(x.staffName || (E.staff.find(y => y.id === x.staffId) || {}).name || "")}</b><span class="num">${esc(localDT(x.start).replace("T", " "))}</span></div>
      <label>End<input type="datetime-local" data-xfixend="${esc(x.id)}" value="${esc(localDT(new Date(def).toISOString()))}"></label><button type="button" data-xfixone="${esc(x.id)}">Close this shift</button></div>`; }).join("")}
    <p class="err" id="flErr"></p><button type="button" class="primary" data-xfixall="1">Close all with these end times</button>`);
  if (S.lang === "ar") translate($("#sheet"));
}
async function closeLate(ids){
  const err = $("#flErr"); let n = 0;
  for (const id of ids){ const sh = E.shifts.find(x => x.id === id), inp = document.querySelector(`[data-xfixend="${id}"]`); if (!sh || !inp || !inp.value) continue;
    const end = new Date(inp.value).toISOString(); if (end <= sh.start || Date.parse(end) > Date.now() + 6e4){ err.textContent = "Each end time must be after the start and not in the future."; return; }
    try { await write("shifts/" + id, {end, fixedBy:S.staff?.id || null}, true); n++; } catch(e){ err.textContent = e.message; return; } }
  toast(n ? `${n} shift${n === 1 ? "" : "s"} closed. Hours recounted.` : "Nothing to close."); fixLateSheet(); render(); syncNow();
}
document.addEventListener("click", ev => { const t = ev.target.closest("button"); if (!t) return; const d = t.dataset;
  if (d.xfixlate || d.xfixone || d.xfixall){ if (!isOwner()){ toast("Only the owner can do this."); return; }
    if (d.xfixlate) fixLateSheet(); else closeLate(d.xfixone ? [d.xfixone] : lateShifts().map(x => x.id)); }
});
Object.assign(AR, {"Close them now":"أغلقها الآن","Close forgotten shifts":"إغلاق الدوامات المنسية","Set the real end time of each shift. The box starts at 8 hours after the start; change it to the real time. Hours are recounted when you close a shift, and a person never gets more than 24 hours in a day.":"حدد وقت النهاية الحقيقي لكل دوام. الخانة تبدأ بعد 8 ساعات من البداية؛ غيّرها للوقت الحقيقي. تُعاد الساعات عند الإغلاق، ولا يحصل أي شخص على أكثر من 24 ساعة في اليوم.","Close this shift":"أغلق هذا الدوام","Close all with these end times":"أغلق الكل بهذه الأوقات","Each end time must be after the start and not in the future.":"يجب أن يكون وقت النهاية بعد البداية وليس في المستقبل.","Someone may have forgotten to end their shift. Until you set the real end, each counts only 14 hours.":"ربما نسي أحدهم إنهاء دوامه. حتى تحدد النهاية الحقيقية، يُحسب كل دوام 14 ساعة فقط."});
AR_RX.push([/^(\d+) shifts? closed\. Hours recounted\.$/, "تم إغلاق $1 دوام. أُعيد حساب الساعات."]);
AR_RX.push([/^(\d+) shifts? open for more than 14 hours\. Someone may have forgotten to end their shift\. Until you set the real end, each counts only 14 hours\.\s*$/, "$1 دوام مفتوح أكثر من 14 ساعة. ربما نسي أحدهم إنهاء دوامه. حتى تحدد النهاية الحقيقية، يُحسب كل دوام 14 ساعة فقط."]);
Object.assign(AR, {"Card":"بطاقة","Paid by card":"مدفوع بالبطاقة","The refund goes back to the customer's card, not from the cash box.":"يُرد المبلغ إلى بطاقة الزبون وليس من صندوق النقد.","Paid by card today (not in the box)":"مدفوع بالبطاقة اليوم (ليس في الصندوق)"});


/* ---- accounts (double entry). Nothing is typed twice: every journal entry is worked out from the sales, returns, invoices,
   supplier payments, customer payments, expenses and stock write-offs already in the app. Only opening balances and
   corrections are typed by the owner, as manual entries with a PIN. Every entry has equal debit and credit by construction ---- */
const CHART = [["1000", "Cash box", "A"], ["1010", "Card", "A"], ["1011", "Zain Cash", "A"], ["1012", "Qi card", "A"], ["1020", "Bank", "A"], ["1100", "Customer debts", "A"], ["1200", "Stock at cost", "A"],
  ["2000", "Supplier balances", "L"], ["3000", "Owner capital and opening balances", "E"], ["3100", "Owner drawings", "E"],
  ["4000", "Sales", "I"], ["4090", "Sales returns", "I"], ["4200", "Discounts received from suppliers", "I"],
  ["5000", "Cost of goods sold", "X"], ["5100", "Expenses", "X"], ["5110", "Card and wallet fees", "X"], ["5300", "Stock losses and count differences", "X"], ["5310", "Cash over and short", "X"]];
// where non-cash money sits: card and Qi card wait for the bank (owner, 28 Nov 2026), Zain Cash stays in its wallet
const VIA_ACCT = {card:"1010", zain:"1011", qi:"1012"}, MONEY_ACCTS = ["1000", "1010", "1011", "1012", "1020"];
// supplier payments: cash from the box, a wallet from Zain Cash, anything else (transfer, cheque) from the bank
const payAcct = m => /cash/i.test(m || "") ? "1000" : /wallet/i.test(m || "") ? "1011" : "1020";
const ACCT = Object.fromEntries(CHART.map(([c, n, t]) => [c, {name:n, type:t}])), debitSide = c => "AX".includes(ACCT[c].type);
S.bk = {view:"tb", from:today().slice(0, 8) + "01", to:today()};
const inBooks = inv => inv.status !== "On Hold";
function bkEntries(){
  const out = [], unpriced = {n:0};
  const add = (date, src, ref, desc, lines, tag) => { const ls = [];
    for (const l of lines){ let dr = n0(l.dr), cr = n0(l.cr); if (dr < 0){ cr -= dr; dr = 0; } if (cr < 0){ dr -= cr; cr = 0; } if (dr || cr) ls.push({acct:l.acct, dr, cr, tag:l.tag || ""}); }
    if (ls.length) out.push({date:date || "", src, ref, desc, lines:ls, id:src + ref + out.length}); };
  for (const s of E.sales) if (!s.voided){ const p = payOf(s), c = saleCost(s);
    add(s.date, "Sale", "#" + (s.no || s.id), s.method === "debt" ? "Sale on debt" : s.method === "card" || s.method === "split" ? "Sale p" + viaPaid(s, s.method === "split").slice(1) : "Sale paid in cash", [{acct:"1000", dr:p.cash}, {acct:VIA_ACCT[viaOf(s)], dr:p.card}, {acct:"1100", dr:p.debt}, {acct:"4000", cr:s.total}, {acct:"5000", dr:c}, {acct:"1200", cr:c}]); }
  for (const m of refundsWhere(() => true)){ const a = m.refundBy === "card" ? VIA_ACCT[viaOf(E.sales.find(x => x.id === m.saleId))] : m.refundBy === "debt" ? "1100" : "1000", v = -n0(m.q) * n0(m.cost);
    add(m.date, "Return", "#" + (m.saleNo || m.saleId), "Customer return", [{acct:"4090", dr:m.refund}, {acct:a, cr:m.refund}, {acct:"1200", dr:v}, {acct:"5000", cr:v}]); }
  // owner's rule (2026-11-28): an invoice counts in the books as soon as it is saved, the same moment its stock can be sold.
  // On Hold takes it out of stock and the books together; approval is a check, not a money event
  for (const inv of S.invoices) if (inBooks(inv)){ const t = calc(inv).total, sp = supplier(inv.supplierId);
    add(inv.date, "Purchase", inv.invoiceNo || inv.id, "Invoice from " + (sp?.name || "supplier"), [{acct:"1200", dr:t}, {acct:"2000", cr:t}]); }
  for (const p of S.payments) if (p.verified){ const a = n0(p.amount), d = n0(p.discount);
    add(p.date, "Supplier payment", p.invoiceId || p.id, "Payment to " + (supplier(p.supplierId)?.name || "supplier"), [{acct:"2000", dr:a + d}, {acct:payAcct(p.method), cr:a}, {acct:"4200", cr:d}]); }
  for (const c of S.credits) if (c.verified) add(c.date, "Purchase return", c.invoiceId || c.id, "Goods returned to supplier", [{acct:"2000", dr:c.amount}, {acct:"1200", cr:c.amount}]);
  for (const x of E.custpays) if (!x.voided) add(x.date, "Customer payment", x.id, "Debt paid by customer", [{acct:"1000", dr:x.amount}, {acct:"1100", cr:x.amount}]);
  for (const x of E.expenses) if (!x.voided) add(x.date, "Expense", x.id, x.category || "Expense", [{acct:"5100", dr:x.amount, tag:x.category || "Other"}, {acct:x.fromCash !== false ? "1000" : "1020", cr:x.amount}]);
  for (const m of E.moves) if (!m.saleId && !m.voided){ if (m.cost == null) unpriced.n++; const v = n0(m.q) * n0(m.cost);
    add(m.date, "Stock", m.id, m.reason || "Stock change", [{acct:"5300", dr:v, tag:m.reason || "Other"}, {acct:"1200", cr:v}]); }
  // day close: money missing from the drawer (or extra in it) is a cost (or a gain), so the books' cash follows the count
  for (const c of E.closes) if (!c.voided && isNum(c.diff) && Math.round(c.diff)) add(c.id, "Cash count", c.id, "Day close difference", [{acct:"1000", dr:c.diff}, {acct:"5310", cr:c.diff}]);
  for (const j of E.journal) if (!j.voided) add(j.date, j.kind === "move" ? "Money moved" : "Manual", j.ref || j.id, j.desc || "Manual entry", (j.lines || []).map(l => ({acct:l.acct, dr:l.dr, cr:l.cr})));
  out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0); out.unpriced = unpriced.n; return out;
}
function bkBal(entries, from, to){ const b = {};
  for (const e of entries) if ((!from || e.date >= from) && (!to || e.date <= to)) for (const l of e.lines){ const r = b[l.acct] || (b[l.acct] = {dr:0, cr:0}); r.dr += l.dr; r.cr += l.cr; }
  return b; }
const bkNet = (b, a) => { const r = b[a] || {dr:0, cr:0}; return debitSide(a) ? r.dr - r.cr : r.cr - r.dr; };
const bkN = v => `<span class="num">${Math.round(v).toLocaleString("en-US")}</span>`;
function bkLockDiff(entries){ const lk = E.cfg.lockTo; if (!lk || !E.cfg.lockSnap) return [];
  const b = bkBal(entries, null, lk), out = [];
  for (const [c] of CHART){ const was = n0(E.cfg.lockSnap[c]), now = bkNet(b, c); if (Math.round(was) !== Math.round(now)) out.push({c, was, now}); }
  return out; }
function bkTable(rows, head){ return `<div style="overflow-x:auto"><table class="bk"><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`; }
function bkTB(en){ const b = bkBal(en, null, S.bk.to); let dt = 0, ct = 0;
  const rows = CHART.filter(([c]) => b[c]).map(([c, n]) => { const net = (b[c].dr - b[c].cr), dr = net > 0 ? net : 0, cr = net < 0 ? -net : 0; dt += dr; ct += cr;
    return `<tr><td class="num">${c}</td><td>${n}</td><td>${dr ? bkN(dr) : ""}</td><td>${cr ? bkN(cr) : ""}</td></tr>`; });
  return `<p class="note">Balances of every account up to the date.</p>${bkTable(rows.concat(`<tr class="tot"><td></td><td>Total</td><td>${bkN(dt)}</td><td>${bkN(ct)}</td></tr>`), ["Code", "Account", "Debit", "Credit"])}
    <p class="note">${Math.round(dt) === Math.round(ct) ? "Debit and credit are equal." : "Debit and credit differ. Tell the developer."}</p>`; }
function bkPL(en){ const b = bkBal(en, S.bk.from, S.bk.to), net = a => bkNet(b, a), sales = net("4000"), ret = net("4090"), cogs = net("5000"), disc = net("4200"), loss = net("5300");
  const tags = {}; for (const e of en) if (e.date >= S.bk.from && e.date <= S.bk.to) for (const l of e.lines) if (l.acct === "5100") tags[l.tag] = (tags[l.tag] || 0) + l.dr - l.cr;
  const lossTags = {}; for (const e of en) if (e.date >= S.bk.from && e.date <= S.bk.to) for (const l of e.lines) if (l.acct === "5300") lossTags[l.tag] = (lossTags[l.tag] || 0) + l.dr - l.cr;
  const exp = net("5100"), fees = net("5110"), short = net("5310"), gross = sales - ret - cogs, profit = gross + disc - exp - fees - loss - short, r = (l, v, cls = "") => `<tr class="${cls}"><td>${l}</td><td>${bkN(v)}</td></tr>`;
  return bkTable([r("Sales", sales), r("Sales returns", -ret), r("Cost of goods sold", -cogs), r("Gross profit", gross, "tot"), r("Discounts received from suppliers", disc),
    ...Object.entries(tags).sort().map(([k, v]) => r("Expense: " + esc(k), -v)), ...Object.entries(lossTags).sort().map(([k, v]) => r("Stock: " + esc(k), -v)), ...(fees ? [r("Card and wallet fees", -fees)] : []), ...(short ? [r("Cash over and short", -short)] : []), r("Net profit", profit, "tot")], ["Profit and loss", "IQD"]) + plChart(sales - ret, cogs, exp + fees, loss + short, profit); }
function bkBS(en){ const b = bkBal(en, null, S.bk.to), a = c => bkNet(b, c), r = (l, v, cls = "") => `<tr class="${cls}"><td>${l}</td><td>${bkN(v)}</td></tr>`;
  const sumT = t => CHART.filter(c => c[2] === t).reduce((v, [c]) => v + a(c), 0), wallets = ["1010", "1011", "1012", "1020"].reduce((v, c) => v + a(c), 0);
  const assets = sumT("A"), liab = sumT("L"), profit = sumT("I") - sumT("X"), eq = sumT("E") + profit; // drawings are a debit on the owner's share, so they come out negative here
  return bkTable([r("Cash box", a("1000")), ...["1010", "1011", "1012", "1020"].filter(c => a(c)).map(c => r(ACCT[c].name, a(c))), r("Customer debts", a("1100")), r("Stock at cost", a("1200")), r("Total assets", assets, "tot"),
    r("Supplier balances", liab), r("Owner capital and opening balances", a("3000")), ...(a("3100") ? [r("Owner drawings", a("3100"))] : []), r("Profit to date", profit), r("Total liabilities and capital", liab + eq, "tot")], ["Balance sheet", "IQD"])
    + bsChart(a("1000"), wallets, a("1100"), a("1200"), liab)
    + `<p class="note">${Math.round(assets) === Math.round(liab + eq) ? "Assets equal liabilities plus capital." : "Assets and liabilities plus capital differ. Tell the developer."}</p>`
    + (a("1200") < 0 ? `<p class="banner">Stock at cost is below zero. You have sold stock that was never entered through an approved invoice. Add your opening stock value as a manual entry.</p>` : ""); }
function bkJournal(en){ const list = en.filter(e => e.date >= S.bk.from && e.date <= S.bk.to).slice(-200).reverse();
  return `<p class="note">${list.length} entries shown (newest 200). The export has all of them.</p>` + (list.length ? list.map(e => `<div class="list" style="margin-bottom:8px"><div class="row" style="cursor:default"><span class="main"><span class="t">${esc(e.date)} · ${esc(e.src)} ${esc(String(e.ref))}</span><span class="s">${esc(e.desc)}</span></span></div>
    ${e.lines.map(l => `<div class="row" style="cursor:default;padding-block:4px"><span class="main"><span class="s">${esc(l.acct)} ${esc(ACCT[l.acct]?.name || "")}</span></span><span class="num">${l.dr ? Math.round(l.dr).toLocaleString("en-US") : ""}</span><span class="num" style="min-width:90px;text-align:end">${l.cr ? Math.round(l.cr).toLocaleString("en-US") : ""}</span></div>`).join("")}</div>`).join("") : `<div class="empty">No entries in these dates.</div>`); }
function bkManual(){ const mine = E.journal.filter(j => !j.voided && j.kind !== "move").sort((a, b) => b.date < a.date ? -1 : 1);
  return `<p class="note">Use a manual entry only for opening balances (cash in the box, stock value, owner capital) and corrections. Everything else is worked out from your records.</p>
    <button type="button" class="primary" data-xbkadd="1">+ Manual entry</button>
    <div class="list" style="margin-top:10px">${mine.length ? mine.map(j => `<div class="row" style="cursor:default"><span class="main"><span class="t">${esc(j.date)} · ${esc(j.desc || "")}</span><span class="s">${(j.lines || []).map(l => esc(l.acct) + (l.dr ? " Dr " : " Cr ") + Math.round(l.dr || l.cr).toLocaleString("en-US")).join(" · ")}</span></span><button type="button" data-xbkvoid="${esc(j.id)}">Cancel</button></div>`).join("") : `<div class="empty">No manual entries yet.</div>`}</div>`; }
/* ---- month close (owner, 29 Nov 2026: close every month). Closing saves a frozen copy of the month (every account's
   balance and a check number over every entry) and blocks any new, changed or cancelled record dated inside it, for
   everyone. Mistakes found later are corrected with today's date. Reopening needs the owner PIN and a reason ---- */
const monthEnd = m => { const [y, mo] = m.split("-").map(Number); return m + "-" + pad2(new Date(Date.UTC(y, mo, 0)).getUTCDate()); };
const MONTHS_AR = ["كانون الثاني","شباط","آذار","نيسان","أيار","حزيران","تموز","آب","أيلول","تشرين الأول","تشرين الثاني","كانون الأول"];
const monthName = m => { const [y, mo] = m.split("-").map(Number); return (S.lang === "ar" ? MONTHS_AR[mo - 1] : new Date(Date.UTC(y, mo - 1, 1)).toLocaleString("en-GB", {month:"long", timeZone:"UTC"})) + " " + y; };
async function bkSeal(entries, to){ // check number: SHA-256 over every entry up to the date, in a fixed order
  const txt = entries.filter(e => e.date <= to).map(e => [e.date, e.src, e.ref, e.lines.map(l => l.acct + ":" + Math.round(l.dr) + ":" + Math.round(l.cr)).join(",")].join("|")).sort().join("\n");
  try { const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt)); return [...new Uint8Array(h)].slice(0, 8).map(x => x.toString(16).padStart(2, "0")).join(""); }
  catch(e){ let h = 5381; for (let i = 0; i < txt.length; i++) h = (h * 33 + txt.charCodeAt(i)) >>> 0; return "d" + h.toString(16); } }
const closedList = () => (E.cfg.closed || []).filter(c => !c.reopenedAt);
function closableMonths(){ const lk = E.cfg.lockTo || "", first = [...E.sales, ...S.invoices, ...E.expenses].map(x => x.date || "").filter(Boolean).sort()[0] || today(), out = [];
  for (let m = first.slice(0, 7); m < today().slice(0, 7); ){ if (monthEnd(m) > lk) out.push(m); const [y, mo] = m.split("-").map(Number); m = mo === 12 ? (y + 1) + "-01" : y + "-" + pad2(mo + 1); }
  return out; }
function bkLock(en){ const lk = E.cfg.lockTo, diff = bkLockDiff(en), list = closedList(), can = closableMonths(), last = list[list.length - 1];
  return `<p class="note">Close each month when it ends. A closed month is frozen: nobody can add, change or cancel anything dated inside it. A mistake found later is corrected with today's date.</p>
    <div class="sum" style="gap:10px"><div class="r"><span>Closed up to</span><span class="num">${lk ? esc(lk) : "nothing closed yet"}</span></div>
    ${diff.length ? `<div class="banner bad" style="border:0"><b>Records in a closed month changed:</b> ${diff.map(d => esc(ACCT[d.c].name) + " " + Math.round(d.was).toLocaleString("en-US") + " to " + Math.round(d.now).toLocaleString("en-US")).join(" · ")}</div>` : lk ? `<p class="note">Nothing in the closed months has changed.</p>` : ""}
    ${can.length ? `<ol class="note" style="margin:0;padding-inline-start:1.2em"><li>Do the last day close of the month.</li><li>Type the card, Qi, Zain Cash and bank statement balances on Checks.</li><li>Open Checks and fix anything red, or write below why it is red.</li></ol>
    <div class="grid2"><label>Month<select id="bkCloseM">${can.map(m => `<option value="${m}">${esc(monthName(m))}</option>`).join("")}</select></label><label>Note (why anything is red)<input id="bkCloseNote"></label></div>
    <div class="actions"><button type="button" class="primary" data-xbkclose="1">Close month (owner PIN)</button></div>` : `<p class="note">No finished month to close yet.</p>`}
    <p class="err" id="bkErr"></p></div>
    ${list.length ? `<div class="list" style="margin-top:10px">${[...list].reverse().map(c => `<div class="row" style="cursor:default"><span class="main"><span class="t">${esc(monthName(c.m))}</span><span class="s">${esc((c.at || "").slice(0, 10))}${c.by ? " · " + esc(whoName(c.by)) : ""} · check number <span class="num">${esc(c.seal || "")}</span>${c.note ? " · " + esc(c.note) : ""}</span></span>${c === last ? `<button type="button" data-xbkreopen="${esc(c.m)}">Reopen</button>` : ""}</div>`).join("")}</div>` : ""}
    ${(E.cfg.closed || []).some(c => c.reopenedAt) ? `<details style="margin-top:8px"><summary class="note">Reopened months</summary><div class="list">${(E.cfg.closed || []).filter(c => c.reopenedAt).map(c => `<div class="row" style="cursor:default"><span class="main"><span class="t">${esc(monthName(c.m))}</span><span class="s">${esc(c.reopenedAt.slice(0, 10))}${c.reopenedBy ? " · " + esc(whoName(c.reopenedBy)) : ""} · ${esc(c.reason || "")}</span></span></div>`).join("")}</div></details>` : ""}`; }
document.addEventListener("submit", async ev => { if (ev.target.id !== "bkReopenForm") return; ev.preventDefault(); if (!isOwner()) return;
  const m = ev.target.dataset.m, reason = $("#bkReason").value.trim(); if (!reason) return; const c = closedList().find(x => x.m === m); if (!c) return;
  const by = await ownerOK([`Reopen ${monthName(m)}: ${reason}`], {always:true}); if (!by) return;
  const at = nowIso(), closed = (E.cfg.closed || []).map(x => x === c ? {...x, reopenedAt:at, reopenedBy:by, reason} : x), prev = closed.filter(x => !x.reopenedAt).pop();
  let snap = null, seal = null; if (prev){ const en = bkEntries(), b = bkBal(en, null, prev.to); snap = Object.fromEntries(CHART.map(([k]) => [k, Math.round(bkNet(b, k))])); seal = await bkSeal(en, prev.to); }
  try { await write("meta/erp", {...E.cfg, closed, lockTo:prev ? prev.to : null, lockSnap:snap, lockSeal:seal}); closeSheet(); toast("Month reopened."); render(); } catch(x){ $("#bkRErr").textContent = x.message; } });
/* the block: every save of a money record dated inside a closed month is refused, whoever makes it. The record's date
   is checked both before and after the change, so a record can't be moved out of (or into) a closed month either */
const LOCK_DATE = {sales:"date", moves:"date", expenses:"date", custpays:"date", journal:"date", closes:"id", invoices:"date", payments:"date", credits:"date"};
const INV_SAFE = ["status", "updatedAt", "approvedBy", "approvedAt", "note", "notes", "lastBy", "lastAt", "staffBy", "staffByName", "staffAt"]; // approving an old invoice moves no money
function lockedRecord(coll, id){ const src = {sales:E.sales, moves:E.moves, expenses:E.expenses, custpays:E.custpays, journal:E.journal, closes:E.closes, invoices:S.invoices, payments:S.allPayments || S.payments, credits:S.allCredits || S.credits}[coll] || []; return src.find(x => x.id === id) || null; }
function lockGuard(path, data, merge){ const lk = E.cfg.lockTo; if (!lk || typeof path !== "string") return;
  const [coll, id] = path.split("/"), key = LOCK_DATE[coll]; if (!key || !id) return;
  const old = lockedRecord(coll, id), was = key === "id" ? id : old?.date, will = key === "id" ? id : (data && data.date !== undefined ? data.date : was);
  if (!((was && was <= lk) || (will && will <= lk))) return;
  if (coll === "invoices" && merge && data && Object.keys(data).every(k => INV_SAFE.includes(k)) && data.status !== "On Hold" && old?.status !== "On Hold") return;
  throw new Error(`Accounts are closed up to ${lk}. Nothing dated in a closed month can be added, changed or cancelled. Make the correction with today's date.`); }
{ const w0 = write, m0 = writeMany;
  write = async (path, data, merge) => { lockGuard(path, data, merge); return w0(path, data, merge); };
  writeMany = async ops => { for (const o of ops) lockGuard(o.path, o.data, o.merge); return m0(ops); }; }
function bkCheckReds(en){ const box = document.createElement("div"); box.innerHTML = bkChecks(en); return box.querySelectorAll(".chk.bad").length; }
/* ---- Checks: the books against the real world. Each line is green when they agree, red with the gap when not ---- */
function bkChecks(en){
  const b = bkBal(en, null, null), a = c => bkNet(b, c), rows = [];
  const row = (name, books, real, why, tol = 1) => { const gap = Math.round(books - real), ok = Math.abs(gap) < tol;
    rows.push(`<div class="chk ${ok ? "ok" : "bad"}"><div class="r"><b>${name}</b><span class="pill ${ok ? "good" : "bad"}">${ok ? "Matches" : "Differs"}</span></div>
      <div class="r"><span>In the books</span>${bkN(books)}</div><div class="r"><span>Real</span>${bkN(real)}</div>${ok ? "" : `<div class="r"><span>Difference</span>${bkN(gap)}</div><p class="note">${why}</p>`}</div>`); };
  let dt = 0, ct = 0; for (const r of Object.values(b)){ const n = r.dr - r.cr; if (n > 0) dt += n; else ct -= n; }
  row("Books balance", dt, ct, "Debit and credit differ. Tell the developer.");
  const used = usedMap(), stock = catalog().reduce((t, p) => t + stockOf(p, used).value, 0);
  row("Stock at cost", a("1200"), stock, "The Stock screen value differs from the books. This happens when stock was sold past zero, when a stock change has no cost, or when a return to a supplier was not at cost. Opening stock that was never entered as a manual entry also shows here.", 1000);
  const sup = S.suppliers.reduce((t, x) => t + balance(x.id).bal, 0), held = S.invoices.filter(i => !inBooks(i)).reduce((t, i) => t + calc(i).dueAmt, 0);
  const open = S.suppliers.reduce((t, x) => t + balance(x.id).open, 0), gaps = [];
  if (held) gaps.push("Invoices On Hold count in supplier debt but not in the books: " + Math.round(held).toLocaleString("en-US") + " IQD.");
  if (open) gaps.push("Supplier opening balances are not in the books until you add them as a manual entry (Cr 2000): " + Math.round(open).toLocaleString("en-US") + " IQD.");
  row("Supplier debt", a("2000"), sup, gaps.join(" ") || "A supplier payment or return may not be linked to an invoice of that supplier.");
  if (E.cfg.lockTo && E.cfg.lockSeal){ const key = E.cfg.lockTo + "|" + en.length + "|" + Math.round(dt), sc = S.bk.sealChk;
    if (sc && sc.key === key) rows.push(`<div class="chk ${sc.val === E.cfg.lockSeal ? "ok" : "bad"}"><div class="r"><b>Closed months unchanged (up to ${esc(E.cfg.lockTo)})</b><span class="pill ${sc.val === E.cfg.lockSeal ? "good" : "bad"}">${sc.val === E.cfg.lockSeal ? "Matches" : "Differs"}</span></div>${sc.val === E.cfg.lockSeal ? "" : `<p class="note">An entry inside a closed month is not the same as when the month was closed. This can come from another device that saved offline before the close. Open Close month to see which accounts changed.</p>`}</div>`);
    else bkSeal(en, E.cfg.lockTo).then(val => { S.bk.sealChk = {key, val}; if (S.tab === "books" && S.bk.view === "chk") render(); }); }
  const last = E.closes.filter(c => !c.voided && isNum(c.counted)).sort((x, y) => x.id < y.id ? 1 : -1)[0];
  if (last){ const bc = bkNet(bkBal(en, null, last.id), "1000"), left = n0(last.counted) + E.journal.filter(j => j.kind === "move" && !j.voided && j.date === last.id && (j.atClose || (j.at || "") > (last.at || ""))).reduce((t, j) => t + cashOfMove(j), 0);
    row("Cash box (last day close, " + esc(last.id) + ")", bc, left, "If cash was taken out of the drawer before Move money existed, the books still count it. Add one manual entry for it: debit 3100 Owner drawings, credit 1000 Cash box."); }
  else rows.push(`<div class="chk"><b>Cash box</b><p class="note">No day close yet. Close the day on Cash box to compare.</p></div>`);
  // card, Qi, Zain and bank: the owner types the balance from the statement; the books up to that date must agree
  const st = E.cfg.stmt || {};
  for (const c of ["1010", "1011", "1012", "1020"]){ const x = st[c], used = b[c] || x;
    if (!used) continue;
    if (x && isNum(x.amt)) row(esc(ACCT[c].name) + " (statement " + esc(x.date) + ")", bkNet(bkBal(en, null, x.date), c), x.amt, "Money arrived, a fee, or a refund that is not recorded yet. Use Move money on Cash box for money that arrived in the bank and for fees.");
    rows.push(`<form class="chk stmt" data-acct="${c}"><b>${esc(ACCT[c].name)}: balance on the statement</b><div class="grid2"><label>Balance (IQD)<input id="st${c}" class="num" inputmode="numeric" value="${x ? esc(x.amt) : ""}"></label><label>On date<input id="sd${c}" type="date" max="${today()}" value="${esc(x?.date || today())}"></label></div><button type="submit">Save statement balance</button></form>`); }
  return `<p class="note">Each line compares the books with what the app shows elsewhere. Green means they agree.</p><div class="chks">${rows.join("")}</div>`;
}
function booksView(){
  if (!isOwner()) return `<div class="empty">Only the owner can see the accounts.</div>`;
  const en = bkEntries(), v = S.bk.view, tabs = [["tb", "Trial balance"], ["pl", "Profit and loss"], ["bs", "Balance sheet"], ["jr", "Journal"], ["man", "Manual entries"], ["lock", "Close month"], ["chk", "Checks"]];
  const needFrom = v === "pl" || v === "jr", body = v === "tb" ? bkTB(en) : v === "pl" ? bkPL(en) : v === "bs" ? bkBS(en) : v === "jr" ? bkJournal(en) : v === "man" ? bkManual() : v === "chk" ? bkChecks(en) : bkLock(en);
  const diff = v === "lock" ? [] : bkLockDiff(en);
  return `<section class="sec"><h2>Accounts</h2>
    ${diff.length ? `<div class="banner bad" style="border:0">Records inside the locked period changed. Open Lock period to see what.</div>` : ""}
    ${en.unpriced ? `<div class="banner" style="margin-bottom:8px">${en.unpriced} stock changes have no cost and count as zero.</div>` : ""}
    <div class="chips" style="margin-bottom:8px">${tabs.map(([k, l]) => `<button type="button" class="chip${v === k ? " on" : ""}" data-xbkview="${k}" ${v === k ? 'aria-pressed="true"' : ""}>${l}</button>`).join("")}</div>
    ${v === "man" || v === "lock" || v === "chk" ? "" : `<div class="grid2 stack">${needFrom ? `<label>From<input id="bkFrom" type="date" value="${esc(S.bk.from)}"></label>` : ""}<label>${needFrom ? "To" : "Up to"}<input id="bkTo" type="date" value="${esc(S.bk.to)}"></label></div>`}
    <div class="sum" style="gap:10px;margin-top:8px">${body}</div>
    <div class="actions" style="margin-top:10px"><button type="button" data-xbkcsv="jr">Export journal (CSV)</button><button type="button" data-xbkcsv="tb">Export trial balance (CSV)</button></div></section>`;
}
function bkSheet(){
  openSheet("Manual entry", `<form id="bkForm" style="display:grid;gap:10px"><div class="grid2 stack"><label>Date<input id="bkDate" type="date" value="${today()}" max="${today()}" required></label><label>Description<input id="bkDesc" required placeholder="Opening cash in the box"></label></div>
    ${[0, 1, 2, 3].map(i => `<div class="grid2 stack"><label>${i < 2 ? "Account" : "Account (optional)"}<select id="bkA${i}"><option value=""></option>${CHART.map(([c, n]) => `<option value="${c}">${c} ${n}</option>`).join("")}</select></label><div class="grid2 stack"><label>Debit<input id="bkD${i}" class="num" inputmode="decimal"></label><label>Credit<input id="bkC${i}" class="num" inputmode="decimal"></label></div></div>`).join("")}
    <p class="err" id="bkFErr"></p><button type="submit" class="primary">Save entry (owner PIN)</button></form>`);
  if (S.lang === "ar") translate($("#sheet"));
}
document.addEventListener("submit", async ev => { if (ev.target.id !== "bkForm") return; ev.preventDefault();
  const err = m => { $("#bkFErr").textContent = m; }, date = $("#bkDate").value, desc = $("#bkDesc").value.trim(); if (!isOwner()) return;
  const lines = [0, 1, 2, 3].map(i => ({acct:$("#bkA" + i).value, dr:wIQD(parseNum($("#bkD" + i).value)), cr:wIQD(parseNum($("#bkC" + i).value))})).filter(l => l.acct || l.dr || l.cr);
  if (lines.some(l => !l.acct || (l.dr && l.cr) || (!l.dr && !l.cr) || l.dr < 0 || l.cr < 0)) return err("Each line needs an account and either a debit or a credit.");
  const dt = lines.reduce((a, l) => a + l.dr, 0), ct = lines.reduce((a, l) => a + l.cr, 0);
  if (lines.length < 2 || !dt) return err("Add at least two lines.");
  if (dt !== ct) return err(`Debit ${dt.toLocaleString("en-US")} and credit ${ct.toLocaleString("en-US")} must be equal.`);
  if (!date || date > today()) return err("Choose a date that is not in the future."); if (E.cfg.lockTo && date <= E.cfg.lockTo) return err("That period is locked (up to " + E.cfg.lockTo + ").");
  if (!desc) return err("Type what this entry is for.");
  const by = await ownerOK([`Manual accounting entry: ${desc} (${dt.toLocaleString("en-US")} IQD)`], {always:true}); if (!by) return;
  const id = newId("JE"); try { await write("journal/" + id, {id, date, desc, lines, by, at:nowIso(), voided:false}); closeSheet(); toast("Entry saved."); render(); } catch(x){ err(x.message); } });
document.addEventListener("click", async ev => { const t = ev.target.closest("button"); if (!t) return; const d = t.dataset;
  if (d.xbkview){ S.bk.view = d.xbkview; render(); return; }
  if (d.xbkadd){ bkSheet(); return; }
  if (d.xbkvoid){ if (!isOwner()) return; const j = E.journal.find(x => x.id === d.xbkvoid); if (!j) return;
    if (E.cfg.lockTo && j.date <= E.cfg.lockTo){ toast("That period is locked."); return; }
    const by = await ownerOK([`Cancel manual entry: ${j.desc}`], {always:true}); if (!by) return;
    try { await write("journal/" + j.id, {voided:true, voidedBy:by, voidedAt:nowIso()}, true); toast("Entry cancelled."); render(); } catch(x){ toast(x.message); } return; }
  if (d.xbkclose){ if (!isOwner()) return; const m = $("#bkCloseM").value, note = $("#bkCloseNote").value.trim(), err = x => { $("#bkErr").textContent = x; }; if (!m) return;
    const to = monthEnd(m), en = bkEntries(); if (to >= today()) return err("That month has not ended yet.");
    const reds = bkCheckReds(en); if (reds && !note) return err(reds + " checks are red on the Checks page. Fix them, or write why in the note.");
    const by = await ownerOK([`Close ${monthName(m)}: nothing dated in it can be changed afterwards`], {always:true}); if (!by) return;
    const b = bkBal(en, null, to), snap = Object.fromEntries(CHART.map(([c]) => [c, Math.round(bkNet(b, c))])), seal = await bkSeal(en, to);
    // closing a later month closes every earlier open month too
    const done = new Set(closedList().map(c => c.m)), add = closableMonths().filter(x => x <= m && !done.has(x)).map(x => ({m:x, to:monthEnd(x), at:nowIso(), by, note: x === m ? note : "Closed with " + m, seal: x === m ? seal : null, n:en.filter(e => e.date <= monthEnd(x)).length}));
    try { await write("meta/erp", {...E.cfg, lockTo:to, lockSnap:snap, lockBy:by, lockAt:nowIso(), lockSeal:seal, closed:[...(E.cfg.closed || []), ...add]}); toast("Month closed."); render(); } catch(x){ err(x.message); } return; }
  if (d.xbkreopen){ if (!isOwner()) return; const m = d.xbkreopen, c = closedList().find(x => x.m === m); if (!c) return;
    openSheet("Reopen " + monthName(m), `<form id="bkReopenForm" data-m="${esc(m)}" style="display:grid;gap:10px"><p class="note">Reopening lets records dated in this month be changed again. It is logged. Close the month again when you are done.</p><label>Reason<input id="bkReason" required></label><p class="err" id="bkRErr"></p><button type="submit" class="primary">Reopen (owner PIN)</button></form>`);
    if (S.lang === "ar") translate($("#sheet")); return; }
  if (d.xbkcsv){ if (!S.dl){ toast("Download isn't available here."); return; } const en = bkEntries(), q = v => '"' + String(v ?? "").replace(/"/g, '""') + '"', rows = [];
    if (d.xbkcsv === "jr"){ rows.push(["Date", "Entry", "Source", "Description", "Account code", "Account", "Debit", "Credit"]); for (const e of en) for (const l of e.lines) rows.push([e.date, e.ref, e.src, e.desc, l.acct, ACCT[l.acct]?.name, l.dr || "", l.cr || ""]); }
    else { const b = bkBal(en, null, S.bk.to); rows.push(["Code", "Account", "Debit", "Credit"]); for (const [c, n] of CHART) if (b[c]){ const net = b[c].dr - b[c].cr; rows.push([c, n, net > 0 ? net : "", net < 0 ? -net : ""]); } }
    try { await S.dl.save({filename:`Raihana_${d.xbkcsv === "jr" ? "Journal" : "TrialBalance"}_${today()}.csv`, data:new Blob(["﻿" + rows.map(r => r.map(q).join(",")).join("\r\n")], {type:"text/csv"})}); toast("File saved."); } catch(e){ toast(e?.code === "declined" ? "Download cancelled." : "Export failed. Try again."); } } });
document.addEventListener("change", ev => { const i = ev.target.id; if (i === "bkFrom" || i === "bkTo"){ S.bk[i === "bkFrom" ? "from" : "to"] = ev.target.value || S.bk[i === "bkFrom" ? "from" : "to"]; render(); } });
Object.assign(AR, {"Checks":"التدقيق","Matches":"متطابق","Differs":"مختلف","In the books":"في الدفاتر","Real":"الفعلي","Difference":"الفرق","Books balance":"توازن الدفاتر","Supplier debt":"ديون الموردين","Each line compares the books with what the app shows elsewhere. Green means they agree.":"كل سطر يقارن الدفاتر بما يظهره التطبيق في مكان آخر. الأخضر يعني أنهما متفقان.","No day close yet. Close the day on Cash box to compare.":"لا يوجد إغلاق يومي بعد. أغلق اليوم من صندوق النقد للمقارنة.","Debit and credit differ. Tell the developer.":"المدين والدائن مختلفان. أخبر المطور.","The Stock screen value differs from the books. This happens when stock was sold past zero, when a stock change has no cost, or when a return to a supplier was not at cost. Opening stock that was never entered as a manual entry also shows here.":"قيمة شاشة المخزون تختلف عن الدفاتر. يحدث هذا عند البيع بعد نفاد المخزون، أو عند تغيير مخزون بلا كلفة، أو عند إرجاع للمورد بغير سعر الكلفة. ويظهر هنا أيضاً المخزون الافتتاحي الذي لم يُدخل كقيد يدوي.","The books count every sale, expense and payment in cash. Cash taken out of the drawer (to the bank, or by the owner) and day close differences cannot be recorded yet. That comes in the next step.":"الدفاتر تحسب كل بيع ومصروف ودفعة نقدية. سحب النقد من الدرج (إلى المصرف أو من قبل المالك) وفروقات الإغلاق اليومي لا يمكن تسجيلها بعد. سيأتي ذلك في الخطوة التالية.","A supplier payment or return may not be linked to an invoice of that supplier.":"قد تكون دفعة أو مرتجع لمورد غير مرتبطة بفاتورة لذلك المورد."});
AR_RX.push([/^Cash box \(last day close, (\d{4}-\d\d-\d\d)\)$/, "صندوق النقد (آخر إغلاق يومي، $1)"]);

/* ---- Move money (owner): cash to the bank, owner took or put in cash, card / Qi / Zain money arriving in the bank.
   Each move is a journal record (kind "move") with its own debit and credit lines, so it syncs, shows in the books and
   in the cash box like any other record ---- */
const MOVE_TYPES = {bank:"Cash box to the bank", draw:"Owner took cash", add:"Owner put cash in", land:"Card, Qi or Zain money arrived in the bank"};
function moveLines(type, amt, from, fee){
  if (type === "bank") return [{acct:"1020", dr:amt}, {acct:"1000", cr:amt}];
  if (type === "draw") return [{acct:"3100", dr:amt}, {acct:"1000", cr:amt}];
  if (type === "add") return [{acct:"1000", dr:amt}, {acct:"3000", cr:amt}];
  return [{acct:"1020", dr:amt}, ...(fee ? [{acct:"5110", dr:fee}] : []), {acct:from, cr:amt + fee}];
}
function movesSection(m){
  const list = E.journal.filter(j => j.kind === "move" && !j.voided && ym(j.date) === m).sort((a, b) => (b.at || "").localeCompare(a.at || ""));
  if (!list.length) return "";
  return `<section class="sec"><div class="sechead"><h2>Money moved</h2></div><div class="list">${list.map(j => `<div class="row" style="cursor:default"><span class="main"><span class="t">${esc(j.desc || "")}</span><span class="s">${esc(j.date)}${j.note ? " · " + esc(j.note) : ""}${j.fee ? " · fee " + iqd(j.fee) : ""}</span></span><span class="end"><span class="num">${iqd(j.amount)}</span>${isOwner() && !j.atClose ? `<button type="button" data-xmvvoid="${esc(j.id)}">Cancel</button>` : ""}</span></div>`).join("")}</div></section>`;
}
function moveSheet(){
  openSheet("Move money", `<form id="mvForm" style="display:grid;gap:10px"><label>What happened<select id="mvType">${Object.entries(MOVE_TYPES).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>
    <div class="grid2" id="mvLand" hidden><label>From<select id="mvFrom"><option value="1010">Card</option><option value="1012">Qi card</option><option value="1011">Zain Cash</option></select></label><label>Fee kept by them (IQD)<input id="mvFee" class="num" inputmode="numeric" placeholder="0"></label></div>
    <div class="grid2"><label><span id="mvAmtL">Amount (IQD)</span><input id="mvAmt" class="num" inputmode="numeric" required></label><label>Date<input id="mvDate" type="date" value="${today()}" max="${today()}"></label></div>
    <label>Note<input id="mvNote" placeholder="Receipt or statement number"></label><p class="err" id="mvErr"></p><button type="submit" class="primary">Save (owner PIN)</button></form>`);
  if (S.lang === "ar") translate($("#sheet"));
}
document.addEventListener("change", ev => { if (ev.target.id !== "mvType") return; const land = ev.target.value === "land";
  $("#mvLand").hidden = !land; $("#mvAmtL").textContent = land ? "Amount that arrived in the bank (IQD)" : "Amount (IQD)"; });
document.addEventListener("submit", async ev => { if (ev.target.id !== "mvForm") return; ev.preventDefault(); if (!isOwner()) return;
  const err = m => { $("#mvErr").textContent = m; }, type = $("#mvType").value, amt = wIQD(n0(parseNum($("#mvAmt").value))), date = $("#mvDate").value || today();
  const land = type === "land", fee = land ? wIQD(n0(parseNum($("#mvFee").value))) : 0, from = $("#mvFrom").value;
  if (!(amt > 0) || fee < 0) return err("Enter the amount.");
  if (date > today()) return err("Choose a date that is not in the future.");
  if (E.cfg.lockTo && date <= E.cfg.lockTo) return err("That period is locked (up to " + E.cfg.lockTo + ").");
  if (!land && date !== today() && closeOf(date)) return err("That day is already closed. Use today's date.");
  const desc = land ? ACCT[from].name + " money arrived in the bank" : MOVE_TYPES[type];
  const by = await ownerOK([`${desc}: ${amt.toLocaleString("en-US")} IQD`], {always:true}); if (!by) return;
  const id = newId("JE"); try { await write("journal/" + id, {id, kind:"move", type, date, amount:amt, fee, from:land ? from : "1000", desc, note:$("#mvNote").value.trim(), lines:moveLines(type, amt, from, fee), by, at:nowIso(), voided:false});
    closeSheet(); toast("Saved."); render(); } catch(x){ err(x.message); } });
document.addEventListener("click", async ev => { const t = ev.target.closest("button"); if (!t) return; const d = t.dataset;
  if (d.xmove){ if (isOwner()) moveSheet(); return; }
  if (d.xmvvoid){ if (!isOwner()) return; const j = E.journal.find(x => x.id === d.xmvvoid); if (!j) return;
    if (E.cfg.lockTo && j.date <= E.cfg.lockTo){ toast("That period is locked."); return; }
    const by = await ownerOK([`Cancel: ${j.desc} (${n0(j.amount).toLocaleString("en-US")} IQD)`], {always:true}); if (!by) return;
    try { await write("journal/" + j.id, {voided:true, voidedBy:by, voidedAt:nowIso()}, true); toast("Cancelled."); render(); } catch(x){ toast(x.message); } } });
Object.assign(AR, {"Move money":"نقل المال","Money moved":"المال المنقول","What happened":"ماذا حدث","Cash box to the bank":"من صندوق النقد إلى المصرف","Owner took cash":"المالك أخذ نقداً","Owner put cash in":"المالك أضاف نقداً","Card, Qi or Zain money arrived in the bank":"وصل مال البطاقة أو كي أو زين إلى المصرف","From":"من","Fee kept by them (IQD)":"العمولة المقتطعة (دينار)","Amount (IQD)":"المبلغ (دينار)","Amount that arrived in the bank (IQD)":"المبلغ الذي وصل إلى المصرف (دينار)","Receipt or statement number":"رقم الوصل أو الكشف","Save (owner PIN)":"حفظ (رمز المالك)","Enter the amount.":"أدخل المبلغ.","Saved.":"تم الحفظ.","Cancelled.":"تم الإلغاء.","Card":"بطاقة","Zain Cash":"زين كاش","Qi card":"كي كارد","Bank":"المصرف","Owner drawings":"مسحوبات المالك","Card and wallet fees":"عمولات البطاقة والمحافظ","Cash over and short":"زيادة ونقص النقد","Card, wallets and bank":"البطاقة والمحافظ والمصرف","In the box at the start of the day":"في الصندوق عند بداية اليوم","Money moved by hand (bank, owner)":"مال نُقل يدوياً (المصرف، المالك)","Cash taken out after counting (IQD)":"النقد المسحوب بعد العد (دينار)","Taken by":"أخذه","Owner":"المالك","To the bank":"إلى المصرف","What you leave in the box is tomorrow's starting cash.":"ما تتركه في الصندوق هو نقد بداية الغد.","Cash taken out can't be more than the cash counted.":"لا يمكن أن يكون النقد المسحوب أكثر من النقد المعدود.","Day close: cash to the bank":"إغلاق اليوم: النقد إلى المصرف","Day close: owner took the cash":"إغلاق اليوم: المالك أخذ النقد","Card money arrived in the bank":"وصل مال البطاقة إلى المصرف","Qi card money arrived in the bank":"وصل مال كي كارد إلى المصرف","Zain Cash money arrived in the bank":"وصل مال زين كاش إلى المصرف","Day close difference":"فرق إغلاق اليوم"});
document.addEventListener("submit", async ev => { const f = ev.target; if (!f.classList?.contains("stmt")) return; ev.preventDefault(); if (!isOwner()) return;
  const c = f.dataset.acct, amt = parseNum($("#st" + c).value), date = $("#sd" + c).value || today(); if (!isNum(amt) || date > today()) return;
  try { await write("meta/erp", {...E.cfg, stmt:{...(E.cfg.stmt || {}), [c]:{amt:wIQD(amt), date, at:nowIso()}}}); toast("Saved."); render(); } catch(x){ toast(x.message); } });
Object.assign(AR, {"Save statement balance":"حفظ رصيد الكشف","Balance (IQD)":"الرصيد (دينار)","On date":"بتاريخ","If cash was taken out of the drawer before Move money existed, the books still count it. Add one manual entry for it: debit 3100 Owner drawings, credit 1000 Cash box.":"إذا سُحب نقد من الدرج قبل وجود نقل المال، فالدفاتر ما زالت تحسبه. أضف قيداً يدوياً واحداً: مدين 3100 مسحوبات المالك، دائن 1000 صندوق النقد.","Money arrived, a fee, or a refund that is not recorded yet. Use Move money on Cash box for money that arrived in the bank and for fees.":"مال وصل أو عمولة أو استرجاع لم يُسجل بعد. استخدم نقل المال في صندوق النقد للمال الواصل إلى المصرف وللعمولات."});
AR_RX.push([/^(Card|Zain Cash|Qi card|Bank): balance on the statement$/, (m, a) => ({Card:"بطاقة", "Zain Cash":"زين كاش", "Qi card":"كي كارد", Bank:"المصرف"})[a] + ": الرصيد في الكشف"]);
AR_RX.push([/^(Card|Zain Cash|Qi card|Bank) \(statement (\d{4}-\d\d-\d\d)\)$/, (m, a, d) => ({Card:"بطاقة", "Zain Cash":"زين كاش", "Qi card":"كي كارد", Bank:"المصرف"})[a] + " (كشف " + d + ")"]);
Object.assign(AR, {"Close month":"إغلاق الشهر","Closed up to":"مغلق حتى","nothing closed yet":"لم يُغلق شيء بعد","Close each month when it ends. A closed month is frozen: nobody can add, change or cancel anything dated inside it. A mistake found later is corrected with today's date.":"أغلق كل شهر عند انتهائه. الشهر المغلق مجمّد: لا أحد يستطيع إضافة أو تعديل أو إلغاء أي شيء بتاريخه. الخطأ الذي يُكتشف لاحقاً يُصحح بتاريخ اليوم.","Records in a closed month changed:":"تغيرت سجلات في شهر مغلق:","Nothing in the closed months has changed.":"لم يتغير شيء في الأشهر المغلقة.","Do the last day close of the month.":"قم بآخر إغلاق يومي للشهر.","Type the card, Qi, Zain Cash and bank statement balances on Checks.":"اكتب أرصدة كشوف البطاقة وكي وزين كاش والمصرف في صفحة التدقيق.","Open Checks and fix anything red, or write below why it is red.":"افتح التدقيق وأصلح كل ما هو أحمر، أو اكتب في الأسفل سبب ذلك.","Month":"الشهر","Note (why anything is red)":"ملاحظة (سبب أي أحمر)","Close month (owner PIN)":"إغلاق الشهر (رمز المالك)","No finished month to close yet.":"لا يوجد شهر منتهٍ للإغلاق بعد.","Reopen":"إعادة فتح","Reopened months":"الأشهر المعاد فتحها","Reason":"السبب","Reopen (owner PIN)":"إعادة فتح (رمز المالك)","Reopening lets records dated in this month be changed again. It is logged. Close the month again when you are done.":"إعادة الفتح تسمح بتعديل سجلات هذا الشهر مرة أخرى. يُسجل ذلك. أغلق الشهر مرة أخرى عند الانتهاء.","Month closed.":"تم إغلاق الشهر.","Month reopened.":"تمت إعادة فتح الشهر.","That month has not ended yet.":"ذلك الشهر لم ينتهِ بعد.","An entry inside a closed month is not the same as when the month was closed. This can come from another device that saved offline before the close. Open Close month to see which accounts changed.":"قيد داخل شهر مغلق ليس كما كان عند الإغلاق. قد يأتي ذلك من جهاز آخر حفظ دون اتصال قبل الإغلاق. افتح إغلاق الشهر لمعرفة الحسابات التي تغيرت."});
AR_RX.push([/^Accounts are closed up to (\S+)\. Nothing dated in a closed month can be added, changed or cancelled\. Make the correction with today's date\.$/, "الحسابات مغلقة حتى $1. لا يمكن إضافة أو تعديل أو إلغاء أي شيء بتاريخ شهر مغلق. صحّح بتاريخ اليوم."]);
AR_RX.push([/^Closed months unchanged \(up to (\S+)\)$/, "الأشهر المغلقة لم تتغير (حتى $1)"]);
AR_RX.push([/^(\d+) checks are red on the Checks page\. Fix them, or write why in the note\.$/, "$1 من التدقيقات حمراء. أصلحها أو اكتب السبب في الملاحظة."]);
AR_RX.push([/^check number (\S+)$/, "رقم التحقق $1"]);
window.ERP_VIEWS.books = booksView;
TIPS.books = "Accounts are worked out from your sales, invoices, payments and expenses. Type only opening balances and corrections.";
document.head.insertAdjacentHTML("beforeend", `<style>table.bk{border-collapse:collapse;width:100%;font-size:13.5px}table.bk th,table.bk td{padding:7px 8px;text-align:start;border-bottom:1px solid var(--line)}table.bk td.num,table.bk td:last-child:not(:first-child){text-align:end}table.bk tr.tot td{font-weight:600;background:var(--sunk)}.chip.on{background:var(--accent);color:var(--accent-ink)}.chks{display:grid;gap:10px}.chk{display:grid;gap:4px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--card,transparent)}.chk.bad{border-color:var(--bad,#b3261e)}.chk .r{display:flex;justify-content:space-between;gap:10px;align-items:center}</style>`);
Object.assign(AR, {"Accounts":"الحسابات","Cash box":"صندوق النقد","Card and bank":"البطاقة والمصرف","Customer debts":"ديون الزبائن","Stock at cost":"المخزون بسعر الكلفة","Supplier balances":"أرصدة الموردين","Owner capital and opening balances":"رأس المال والأرصدة الافتتاحية","Sales returns":"مرتجعات المبيعات","Discounts received from suppliers":"خصومات من الموردين","Cost of goods sold":"كلفة البضاعة المباعة","Expenses":"المصاريف","Stock losses and count differences":"خسائر المخزون وفروقات الجرد",
  "Trial balance":"ميزان المراجعة","Profit and loss":"الأرباح والخسائر","Balance sheet":"الميزانية","Journal":"قيد اليومية","Manual entries":"قيود يدوية","Lock period":"إغلاق الفترة","Code":"الرمز","Account":"الحساب","Debit":"مدين","Credit":"دائن","Total":"المجموع","Gross profit":"إجمالي الربح","Net profit":"صافي الربح","Total assets":"مجموع الأصول","Total liabilities and capital":"مجموع الخصوم ورأس المال","Profit to date":"الربح حتى الآن","Up to":"حتى","Balances of every account up to the date.":"أرصدة كل حساب حتى التاريخ.","Debit and credit are equal.":"المدين يساوي الدائن.","Assets equal liabilities plus capital.":"الأصول تساوي الخصوم زائد رأس المال.","+ Manual entry":"+ قيد يدوي","Manual entry":"قيد يدوي","Account (optional)":"الحساب (اختياري)","Save entry (owner PIN)":"حفظ القيد (رمز المالك)","Entry saved.":"تم حفظ القيد.","Entry cancelled.":"تم إلغاء القيد.","Cancel":"إلغاء","No manual entries yet.":"لا قيود يدوية بعد.","Export journal (CSV)":"تصدير اليومية (CSV)","Export trial balance (CSV)":"تصدير ميزان المراجعة (CSV)","Locked up to":"مغلق حتى","not locked":"غير مغلق","Lock everything up to":"أغلق كل شيء حتى","Lock this period":"أغلق هذه الفترة","Remove the lock":"إزالة الإغلاق","Period locked.":"تم إغلاق الفترة.","Lock removed.":"تمت إزالة الإغلاق.","Nothing in the locked period has changed.":"لم يتغير شيء في الفترة المغلقة.","Only the owner can see the accounts.":"المالك فقط يرى الحسابات.","Choose a date that is not in the future.":"اختر تاريخاً ليس في المستقبل.","Add at least two lines.":"أضف سطرين على الأقل.","Each line needs an account and either a debit or a credit.":"كل سطر يحتاج حساباً ومدين أو دائن.","Type what this entry is for.":"اكتب سبب هذا القيد.","No entries in these dates.":"لا قيود في هذه التواريخ.","Records inside the locked period changed. Open Lock period to see what.":"تغيرت سجلات داخل الفترة المغلقة. افتح إغلاق الفترة لمعرفة ما تغير.",
  "Sale":"بيع","Return":"إرجاع","Purchase":"شراء","Supplier payment":"دفعة لمورد","Purchase return":"إرجاع للمورد","Customer payment":"دفعة زبون","Expense":"مصروف","Stock":"المخزون","Manual":"يدوي","Sale paid in cash":"بيع نقدي","Sale paid by card":"بيع بالبطاقة","Sale on debt":"بيع بالدين","Customer return":"إرجاع زبون","Debt paid by customer":"سداد دين من زبون","Goods returned to supplier":"بضاعة مرجعة للمورد"});
AR_RX.push([/^Expense: (.+)$/, "مصروف: $1"], [/^(\d+) entries shown \(newest 200\)\. The export has all of them\.$/, "$1 قيد معروض (أحدث 200). الملف المصدّر فيه الكل."], [/^(\d+) stock changes have no cost and count as zero\.$/, "$1 تغيير في المخزون بلا كلفة ويُحسب صفراً."]);

/* ---- charts on the finance screens (Cash box, Accounts): plain HTML bars, no chart library, nothing online.
   Blue = sales and what you own, turquoise = profit and what you owe; both colours checked for colour-blind reading
   in light and dark. Hover or tap a column for its numbers; on Cash box a tap on a month opens that month ---- */
const CH_MONTHS = {en:["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"], ar:["كانون الثاني","شباط","آذار","نيسان","أيار","حزيران","تموز","آب","أيلول","تشرين الأول","تشرين الثاني","كانون الأول"]};
const chMonth = (m, full) => S.lang === "ar" ? CH_MONTHS.ar[+m.slice(5, 7) - 1] + (full ? " " + m.slice(0, 4) : "") : CH_MONTHS.en[+m.slice(5, 7) - 1] + " " + m.slice(2, 4); // Arabic names are long: no year under the column
const chK = v => { const a = Math.abs(v), ar = S.lang === "ar", s = v < 0 ? "−" : "";
  return a >= 1e6 ? s + +(a / 1e6).toFixed(1) + (ar ? " م" : "M") : a >= 1e3 ? s + Math.round(a / 1e3) + (ar ? " ألف" : "K") : s + Math.round(a); };
const chUp = v => { if (v <= 0) return 0; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 5, 10].map(m => m * p).find(x => x >= v); };
const chSigned = v => (v < 0 ? "−" : "") + iqd(Math.abs(v));
const chLegend = series => series.length < 2 ? "" : `<div class="chleg">${series.map(s => `<span><i class="chb ${s.cls}"></i>${esc(s.name)}</span>`).join("")}</div>`;
// columns from a zero line: cats [{label, tip (html), attr}], series [{name, cls, vals}]; values below zero hang under the line
function chCols({title, cats, series, sel = -1, h = 150, step = 1, wrap = false}){
  const all = series.flatMap(s => s.vals), hi = chUp(Math.max(0, ...all)), lo = -chUp(Math.max(0, ...all.map(v => -v)));
  if (!hi && !lo) return "";
  const span = hi - lo, top = t => (hi - t) / span * 100, zero = top(0), ticks = [...new Set([hi, hi / 2, 0, lo].filter(t => t || t === 0))];
  const bar = (v, room) => room ? `${Math.max(v / room * 100, v ? 1.5 : 0)}%` : "0";
  return `<figure class="ch" aria-label="${esc(title)}"><figcaption>${esc(title)}</figcaption>${chLegend(series)}
    <div class="chplot" style="height:${h}px">${ticks.map(t => `<div class="chgrid${t === 0 ? " zero" : ""}" style="top:${top(t)}%"><span class="num">${chK(t)}</span></div>`).join("")}
      <div class="chcols">${cats.map((c, i) => `<button type="button" class="chcol${i === sel ? " on" : ""}" data-chtip="${esc(c.tip)}" ${c.attr || ""} aria-label="${esc(c.aria || c.label)}">
        <span class="chup" style="height:${zero}%">${series.map(s => `<i class="chb ${s.cls}" style="height:${bar(Math.max(0, s.vals[i]), hi)}"></i>`).join("")}</span>
        <span class="chdn" style="height:${100 - zero}%">${series.map(s => `<i class="chb ${s.cls}" style="height:${bar(Math.max(0, -s.vals[i]), -lo)}"></i>`).join("")}</span></button>`).join("")}</div></div>
    <div class="chx${wrap ? " wrap" : ""}" data-keep>${cats.map((c, i) => `<span>${i % step ? "" : esc(c.label)}</span>`).join("")}</div><div class="chtip" hidden></div></figure>`;
}
// one bar per row, length by size; rows [{label, v, cls}]. The amount is written at the end of every row
function chBars(title, rows){
  rows = rows.filter(r => Math.round(r.v)); const max = Math.max(0, ...rows.map(r => Math.abs(r.v))); if (!max) return "";
  return `<figure class="ch"><figcaption>${esc(title)}</figcaption><div class="chrows">${rows.map(r => `<div class="chrow"><span class="chl">${esc(r.label)}</span>
    <span class="cht"><i class="chb ${r.cls || "c1"}" style="width:${Math.max(Math.abs(r.v) / max * 100, 1.5)}%"></i></span><span class="num">${chSigned(r.v)}</span></div>`).join("")}</div></figure>`;
}
// Cash box: the six months up to the chosen one, and each day of the chosen month
function moneyCharts(m){
  const months = Array.from({length:6}, (_, i) => { const d = new Date(+m.slice(0, 4), +m.slice(5, 7) - 6 + i, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); });
  const mms = months.map(monthMoney), tipRow = (l, v) => `<div><span>${l}</span> <b class="num">${chSigned(v)}</b></div>`;
  const six = chCols({title:"Last 6 months", sel:5, wrap:true, series:[{name:"Sales", cls:"c1", vals:mms.map(x => x.sales)}, {name:"Net profit", cls:"c2", vals:mms.map(x => x.net)}],
    cats:months.map((k, i) => ({label:chMonth(k), aria:k, attr:`data-xchm="${k}"`, tip:`<b data-keep>${esc(chMonth(k, true))}</b>${tipRow("Sales", mms[i].sales)}${tipRow(mms[i].net < 0 ? "Net loss" : "Net profit", mms[i].net)}`}))});
  const days = new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate(), byDay = Array(days).fill(0), nDay = Array(days).fill(0);
  for (const s of E.sales) if (!s.voided && ym(s.date) === m){ byDay[+s.date.slice(8, 10) - 1] += n0(s.total); nDay[+s.date.slice(8, 10) - 1]++; }
  for (const x of refundsWhere(x => ym(x.date) === m)) byDay[+x.date.slice(8, 10) - 1] -= n0(x.refund);
  const daily = chCols({title:"Sales each day", h:110, step:7, series:[{name:"Sales", cls:"c1", vals:byDay}],
    cats:byDay.map((v, i) => { const d = m + "-" + String(i + 1).padStart(2, "0"); return {label:String(i + 1), aria:d, tip:`<b class="num">${d}</b>${tipRow("Sales", v)}<div><span>Receipts</span> <b class="num">${nDay[i]}</b></div>`}; })});
  return six || daily ? `<div class="chset">${six}${daily}</div>${six ? `<p class="note">Tap a month to see it below.</p>` : ""}` : "";
}
const expenseChart = byCat => chBars("Expenses by type", Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({label:k, v, cls:"c1"})));
// Accounts: where the sales money went, and what the pharmacy owns against what it owes
function plChart(sales, cogs, exp, loss, profit){
  return chBars("Where the sales money went", [{label:"Sales", v:sales, cls:"c1"}, {label:"Cost of goods sold", v:cogs, cls:"cm"}, {label:"Expenses", v:exp, cls:"cm"},
    {label:"Stock losses and count differences", v:loss, cls:"cm"}, {label:profit < 0 ? "Net loss" : "Net profit", v:profit, cls:profit < 0 ? "cbad" : "c2"}]);
}
const bsChart = (cash, bank, debts, stock, liab) => chBars("What you own and what you owe", [{label:"Cash box", v:cash}, {label:"Card, wallets and bank", v:bank}, {label:"Customer debts", v:debts},
  {label:"Stock at cost", v:stock}, {label:"Supplier balances", v:liab, cls:"c2"}]);
{ const tipFor = col => { const ch = col.closest(".ch"), tip = ch?.querySelector(".chtip"); if (!tip) return;
    tip.innerHTML = col.dataset.chtip; tip.hidden = false; if (S.lang === "ar") translate(tip);
    tip.style.left = "0"; const cr = col.getBoundingClientRect(), fr = ch.getBoundingClientRect(), w = tip.offsetWidth; // measured at the left edge, so it never wraps
    tip.style.left = Math.max(0, Math.min(cr.left - fr.left + cr.width / 2 - w / 2, ch.clientWidth - w)) + "px"; tip.style.top = Math.max(0, cr.top - fr.top - tip.offsetHeight + 24) + "px"; };
  const hide = ch => { const t = ch?.querySelector(".chtip"); if (t) t.hidden = true; };
  document.addEventListener("pointerover", ev => { const c = ev.target.closest?.(".chcol"); if (c) tipFor(c); });
  document.addEventListener("pointerout", ev => { const ch = ev.target.closest?.(".ch"); if (ch && !ch.contains(ev.relatedTarget)) hide(ch); });
  document.addEventListener("focusin", ev => { const c = ev.target.closest?.(".chcol"); if (c) tipFor(c); });
  document.addEventListener("click", ev => { const c = ev.target.closest(".chcol"); if (!c) return;
    if (c.dataset.xchm){ S.moneyM = c.dataset.xchm; render(); } else tipFor(c); }); }
document.head.insertAdjacentHTML("beforeend", `<style>
:root{--ch1:#1557b0;--ch2:#0e9aa3}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--ch1:#4a86ea;--ch2:#1aa9ab}}
:root[data-theme="dark"]{--ch1:#4a86ea;--ch2:#1aa9ab}
.chset{display:grid;gap:12px;margin-bottom:10px;align-items:start}@media (min-width:900px){.chset{grid-template-columns:3fr 2fr}}
.ch{position:relative;margin:0;background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:12px 14px;min-width:0}
.ch figcaption{font-size:13px;font-weight:600;margin-bottom:6px}
.chleg{display:flex;gap:14px;font-size:12.5px;color:var(--muted);margin-bottom:6px}.chleg span{display:inline-flex;align-items:center;gap:6px}.chleg .chb{width:10px;height:10px;border-radius:3px;display:inline-block}
.chb{display:block;background:var(--ch1)}.chb.c2{background:var(--ch2)}.chb.cm{background:var(--muted);opacity:.55}.chb.cbad{background:var(--bad)}
.chplot,.chx{direction:ltr}.chplot{position:relative;padding-left:44px} /* time runs left to right in both languages, amounts on the left */
.chgrid{position:absolute;inset-inline:0;border-top:1px dashed var(--line);height:0}.chgrid.zero{border-top:1px solid var(--muted)}
.chgrid span{position:absolute;left:0;top:-8px;font-size:10.5px;color:var(--muted);background:var(--surface);padding-right:4px;line-height:1;white-space:nowrap}
.chcols{position:relative;display:flex;height:100%;gap:2px}
.chcol{flex:1;min-width:0;display:flex;flex-direction:column;padding:0;border:0;border-radius:4px;background:none;cursor:pointer}
.chcol:hover,.chcol.on{background:color-mix(in srgb,var(--ch1) 9%,transparent)}
.chup,.chdn{display:flex;justify-content:center;gap:2px;padding-inline:12%}.chup{align-items:flex-end}.chdn{align-items:flex-start}
.chup .chb,.chdn .chb{flex:1;max-width:22px;min-width:2px}.chup .chb{border-radius:4px 4px 0 0}.chdn .chb{border-radius:0 0 4px 4px}
.chx{display:flex;gap:2px;padding-left:44px;margin-top:4px}.chx span{flex:1;min-width:0;text-align:center;font-size:11px;color:var(--muted);line-height:1.2;white-space:nowrap;overflow:visible}html[dir="rtl"] .chx.wrap span{white-space:normal;overflow-wrap:anywhere}
.chtip{position:absolute;z-index:3;background:var(--fg);color:var(--surface);border-radius:8px;padding:6px 10px;font-size:12.5px;line-height:1.4;white-space:nowrap;pointer-events:none;box-shadow:0 4px 14px rgb(0 0 0 / .18)}
.chtip b{font-weight:600}.chtip .num{color:inherit}
.chrows{display:grid;gap:8px}.chrow{display:grid;grid-template-columns:minmax(80px,32%) 1fr auto;gap:10px;align-items:center;font-size:13px}
.chl{overflow:hidden;text-overflow:ellipsis}.cht{background:var(--sunk);border-radius:4px;height:12px;overflow:hidden}.cht .chb{height:100%;border-radius:4px}
.chrow .num{font-size:12.5px;white-space:nowrap}
</style>`);
Object.assign(AR, {"Last 6 months":"آخر 6 أشهر","Sales each day":"المبيعات كل يوم","Tap a month to see it below.":"اضغط على شهر لترى تفاصيله في الأسفل.","Net loss":"صافي الخسارة","Receipts":"الوصولات",
  "Expenses by type":"المصاريف حسب النوع","Where the sales money went":"أين ذهبت أموال المبيعات","What you own and what you owe":"ما تملكه وما عليك"});
/* ---- stage 3: reorder list, all-keys sheet, activity log. All worked out from records already in the app ---- */
// the shortage list: every item out or below its safe level, grouped by the supplier it last came from. An item drops off
// by itself once enough stock comes in, and comes back when it runs low again
function reorderRows(){
  const cat = catalog(), used = usedMap();
  return lowStock(cat, used).map(p => { const st = stockOf(p, used), u = usageOf(p, st), good = Math.max(0, st.good), boxes = Math.max(1, Math.ceil((u.upTo - good) / p.sub - 1e-9));
    const last = p.lines.slice().sort((a, b) => (b.inv.date || "").localeCompare(a.inv.date || ""))[0], sup = last ? supplier(last.inv.supplierId)?.name || "Unknown supplier" : "No supplier yet";
    return {p, u, good, sd:u.sold30, boxes, sup, out: good <= 0}; }).sort((a, b) => a.sup.localeCompare(b.sup) || b.out - a.out || b.u.fast - a.u.fast || pname(a.p).localeCompare(pname(b.p)));
}
const reorderNote = () => `Items that are out or below their safe level. The suggested boxes fill ${fcCfg("fcOrder")} days of sales (or your minimum), minus what you have, rounded up. You decide what to order. An item leaves this list by itself once its stock comes in.`;
function reorderListHtml(rows){
  const by = {}; rows.forEach(r => (by[r.sup] = by[r.sup] || []).push(r));
  return rows.length ? Object.entries(by).map(([sup, list]) => `<div class="list"><div class="row" style="cursor:default"><span class="main"><span class="t">${esc(sup)}</span></span></div>${list.map(r => `<button type="button" class="row" data-xprod="${esc(r.p.id)}"><span class="main"><span class="t">${esc(pname(r.p))}${r.out ? ` <span class="pill bad">Out</span>` : ""}${r.u.fast ? ` <span class="pill good">Fast</span>` : ""}</span><span class="s">Have ${esc(qtyText(r.p, r.good))} · sold in 30 days ${esc(rateTxt(r.p, r.sd))}</span></span><span class="num">${r.boxes} ${unitW(r.boxes === 1 ? "box" : "boxes")}</span></button>`).join("")}</div>`).join("") : `<div class="empty">Nothing needs ordering.</div>`;
}
function reorderSheet(){
  const rows = reorderRows();
  openSheet("Reorder list", `<div style="display:grid;gap:10px"><p class="note">${esc(reorderNote())}</p>${reorderListHtml(rows)}
    ${rows.length ? `<button type="button" class="primary" data-xreorderCopy="1">Copy the list</button>` : ""}</div>`);
  if (S.lang === "ar") translate($("#sheet"));
}
/* ---- start of every shift (or, with no staff set up, the first opening of each day): the batches to sell first because
   they expire soonest, and, for the owner and anyone given the Stock screen, today's shortage list. Shown once per shift on
   this device; the same lists stay on Home, in Stock and in the Reorder list. The installed app also sends it to the phone ---- */
const NEAR_MONTHS = 3;
function nearExpiry(){ const used = usedMap(), out = [];
  for (const p of catalog()) for (const b of stockOf(p, used).bs) if (b.left > 1e-6 && !b.expired && b.ml !== null && b.ml <= NEAR_MONTHS) out.push({p, b});
  return out.sort((a, b) => a.b.expiry.localeCompare(b.b.expiry) || pname(a.p).localeCompare(pname(b.p))); }
const seesShortage = () => isOwner() || canUse("stock");
const startKey = () => { const sh = S.staff && curShift(); return sh ? sh.id : E.staff.some(x => !x.deleted) ? "" : today(); };
function startLists(){ return {ne: canUse("sell") || isOwner() ? nearExpiry() : [], rows: seesShortage() ? reorderRows() : []}; }
function startSheet(){
  const {ne, rows} = startLists(); if (!ne.length && !rows.length) return false;
  openSheet("Start of shift", `<div style="display:grid;gap:14px">
    ${ne.length ? `<div style="display:grid;gap:8px" id="stNear"><h3 style="margin:0">Sell these first</h3><p class="note">These batches expire within ${NEAR_MONTHS} months. The till always takes the nearest expiry of an item first. When a customer asks by scientific name, give these.</p>
      <div class="list">${ne.slice(0, 40).map(({p, b}) => `<button type="button" class="row" data-xprod="${esc(p.id)}"><span class="main"><span class="t">${esc(pname(p))}</span><span class="s"><span>batch</span> <span class="num">${esc(b.batch || "—")}</span> · <span class="num">${esc(qtyText(p, b.left))}</span> <span>left</span></span></span><span class="end"><span class="num">${esc(b.expiry)}</span><span class="pill warn">${b.ml <= 0 ? "This month" : b.ml === 1 ? "Next month" : `In ${b.ml} months`}</span></span></button>`).join("")}</div>
      ${ne.length > 40 ? `<p class="note">Showing the nearest 40. Stock, "Expiring 3 months", has all of them.</p>` : ""}</div>` : ""}
    ${rows.length ? `<div style="display:grid;gap:8px" id="stShort"><h3 style="margin:0">Today's shortage list</h3><p class="note">${esc(reorderNote())}</p>${reorderListHtml(rows)}<button type="button" data-xreorderCopy="1">Copy the list</button></div>` : ""}
    ${notifyAsk()}<button type="button" class="primary" data-xstartok="1">OK</button></div>`);
  if (S.lang === "ar") translate($("#sheet"));
  return true;
}
function startCheck(){
  if (lsGet("erp.startAuto", true) === false || S.readOnly) return; // the tests switch it off; they open it themselves
  const k = startKey(); if (!k || lsGet("erp.startSeen", "") === k || !$("#sheet").hidden || $("#lockScreen:not([hidden])")) return;
  clearTimeout(startCheck.h); startCheck.h = setTimeout(() => { // the data is still arriving right after the app opens
    if (startKey() !== k || !$("#sheet").hidden || $("#lockScreen:not([hidden])")) return;
    lsSet("erp.startSeen", k); startSheet(); dailyPhoneNote(); }, 1200);
}
/* phone notifications, free and with nothing to set up: the installed app asks once for permission, then sends the day's
   lists as a notification the first time it opens each day. On Android (Chrome) the installed app also gets a daily
   notification while it is closed, from the lists it saved at its last use. Not in the claude.ai version */
const canNotify = () => window.ERP_MODE === "device" && "Notification" in window && "serviceWorker" in navigator;
const notifyAsk = () => canNotify() && Notification.permission === "default" ? `<div class="sum" style="gap:6px"><span>Get this list as a notification on this phone every day.</span><button type="button" data-xnotify="1">Turn on phone notifications</button></div>` : "";
// the day's list as notification text; whole: both parts whoever is signed in (for the cloud, which picks per phone)
function phoneParts(whole){
  const ne = whole || canUse("sell") || isOwner() ? nearExpiry() : [], rows = whole || seesShortage() ? reorderRows() : [], out = rows.filter(r => r.out).length;
  return {short: rows.length ? `${rows.length} to order${out ? ` (${out} out of stock)` : ""}: ${rows.slice(0, 6).map(r => `${pname(r.p)} x ${r.boxes}`).join(", ")}${rows.length > 6 ? "…" : ""}` : "",
    near: ne.length ? `${ne.length} batch${ne.length === 1 ? "" : "es"} to sell first: ${ne.slice(0, 4).map(x => `${pname(x.p)} ${x.b.expiry}`).join(", ")}${ne.length > 4 ? "…" : ""}` : ""};
}
function phoneSummary(){
  const {short, near} = phoneParts(false), body = [short, near].filter(Boolean).join("\n");
  return body ? {title:"Raihana: today's stock list", body, date:today()} : null;
}
async function dailyPhoneNote(){
  if (!canNotify()) return; const note = phoneSummary(); pushNoteSave();
  try { const c = await caches.open("raihana-notes"); await c.put("./daily-note.json", new Response(JSON.stringify(note || {}), {headers:{"content-type":"application/json"}})); } catch(e){}
  if (Notification.permission !== "granted") return;
  try { const r = await navigator.serviceWorker.ready;
    if (r.periodicSync){ const st = await navigator.permissions.query({name:"periodic-background-sync"}).catch(() => null); if (st?.state === "granted") await r.periodicSync.register("raihana-daily", {minInterval:864e5}); }
    if (note && lsGet("erp.noteDay", "") !== today()){ lsSet("erp.noteDay", today()); await r.showNotification(note.title, {body:note.body, tag:"raihana-daily", icon:"icon-192.png"}); }
  } catch(e){ /* a notification problem never stops the app */ }
}

/* ---- same medicine, other brand (owner's rule, 23 Oct 2026): when another item has the same scientific name, dose and
   form and its stock expires sooner (or this one is out), the till offers it first. The cashier keeps the brand picked
   when the customer asked for it by name. Within one item the till already sells the nearest expiry batch first ---- */
const sciKey = p => String(p.sci || "").toLowerCase().split(/\s*(?:[+\/,&،]|\band\b|\bwith\b)\s*/).map(x => x.replace(/[^\p{L}\p{N}]+/gu, "")).filter(Boolean).sort().join("+");
const doseKey = p => String(p.strength || "").toLowerCase().replace(/\s+/g, "").replace(/,/g, ".");
function soonerSame(p){
  const k = sciKey(p), dk = doseKey(p); if (!k || !dk) return null;
  const used = usedMap(), mine = stockOf(p, used).next, fk = String(p.form || "").toLowerCase().trim(); let best = null;
  for (const q of catalog()){ if (q.id === p.id || sciKey(q) !== k || doseKey(q) !== dk || String(q.form || "").toLowerCase().trim() !== fk) continue;
    const n = stockOf(q, used).next; if (!n || !n.expiry) continue;
    if (mine && n.expiry >= (mine.expiry || "9999")) continue;
    if (!best || n.expiry < best.n.expiry) best = {q, n}; }
  return best;
}
function soonerSheet(p, {q, n}){
  const mine = stockOf(p, usedMap()).next, line = (x, b) => `<div class="r"><span><b data-keep>${esc(pname(x))}</b></span><span>${b ? `<span>expires</span> <span class="num">${esc(b.expiry || "—")}</span>` : `<span>Out of stock</span>`}${x.sellBox ? ` · <span class="num">${iqd(x.sellBox)}</span>` : ""}</span></div>`;
  openSheet("Same medicine, sell first", `<div style="display:grid;gap:12px">
    <p><span>Same scientific name, dose and form:</span> <b data-keep>${esc(p.sci)} ${esc(p.strength || "")}</b>. <span>This one expires sooner, so sell it first unless the customer asked for the brand by name.</span></p>
    <div class="sum">${line(q, n)}${line(p, mine)}</div>
    <button type="button" class="primary" data-xsooner="${esc(q.id)}"><span>Sell</span> <span data-keep>${esc(pname(q))}</span></button>
    <button type="button" data-xsooner="${esc(p.id)}"><span>The customer asked for</span> <span data-keep>${esc(pname(p))}</span></button></div>`);
  if (S.lang === "ar") translate($("#sheet"));
}
document.addEventListener("click", ev => { const t = ev.target.closest("button"); if (!t) return; const d = t.dataset;
  if (d.xsooner){ closeSheet(); addToCart(d.xsooner, true); return; }
  if (d.xstartok){ closeSheet(); return; }
  if (d.xstartlist){ if (!startSheet()) toast("Nothing to sell first or to order."); return; }
  if (d.xnotify){ Notification.requestPermission().then(r => { toast(r === "granted" ? "Phone notifications are on." : "Phone notifications are off. You can allow them in the phone's settings."); t.closest(".sum")?.remove(); if (r === "granted"){ lsSet("erp.noteDay", ""); dailyPhoneNote(); pushJoin(true); } }).catch(() => {}); return; }
  if (d.xpushjoin){ pushJoin(false); return; }
  if (d.xpushtest){ pushTest(); return; } });
/* ---- morning notification from the cloud (Supabase), also when the app is closed and on iPhone. The phone registers
   with the pharmacy's own Supabase function "daily-stock-push"; the app keeps the day's list in meta/pushnote and every
   phone's registration in meta/pushsub-<device>, synced like any other record. At 8:00 the database calls the function,
   which sends each phone its part: what to order (owner and Stock staff) and what to sell first. Nothing to pay ---- */
const pushFn = () => { const c = window.ERP_SYNC?.cfg?.(); return c ? {url:c.url + "/functions/v1/daily-stock-push", h:{apikey:c.anon, Authorization:"Bearer " + c.anon, "Content-Type":"application/json"}} : null; };
const pushReady = () => canNotify() && "PushManager" in window && !!pushFn();
const b64key = s => { const p = "=".repeat((4 - s.length % 4) % 4), raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, ch => ch.charCodeAt(0)); };
async function pushJoin(quiet){
  if (!pushReady() || Notification.permission !== "granted"){ if (!quiet) toast("Turn on phone notifications first, and connect Cloud sync."); return; }
  try {
    const f = pushFn(), r = await fetch(f.url + "?do=key", {headers:f.h}), j = await r.json();
    if (!r.ok || !j.publicKey) throw new Error(j.error || "The notification function is not set up in Supabase yet.");
    const reg = await navigator.serviceWorker.ready, old = await reg.pushManager.getSubscription();
    const sub = old || await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:b64key(j.publicKey)});
    const x = sub.toJSON(); await write("meta/pushsub-" + DEVICE_ID, {endpoint:x.endpoint, keys:x.keys, stock:seesShortage(), who:S.staff?.name || "", device:DEVICE_ID, at:nowIso(), off:false});
    lsSet("erp.pushOn", true); pushNoteSave(true); if (!quiet) toast("This phone gets the stock list every morning at 8:00."); render();
  } catch(e){ if (!quiet) toast("Not done: " + (e.message || e)); }
}
async function pushTest(){
  try { const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription(), f = pushFn(); if (!sub || !f) return toast("This phone is not registered yet.");
    const r = await fetch(f.url, {method:"POST", headers:f.h, body:JSON.stringify({test:true, endpoint:sub.endpoint})}), j = await r.json().catch(() => ({}));
    toast(r.ok && j.sent ? "Test sent. It should arrive in a few seconds." : "Not sent: " + (j.error || (j.failed?.length ? "the phone's notification service refused it (" + j.failed[0] + "). Tap Register this phone again, then try again." : j.found === 0 || j.found === undefined ? "this phone's registration has not reached the cloud yet. Tap Sync now under Where your data is, then try again." : "unknown reason.")));
  } catch(e){ toast("Not sent: " + (e.message || e)); }
}
// keep the day's list in the cloud for the morning notification: at shift start and end, and when the app is put away
function pushNoteSave(now){
  if (!lsGet("erp.pushOn", false) || !pushFn() || S.readOnly) return;
  if (!now && Date.now() - lsGet("erp.pushNoteAt", 0) < 30 * 6e4) return;
  const {short, near} = phoneParts(true), note = {title:"Raihana: today's stock list", short, near, date:today()}, k = JSON.stringify(note);
  lsSet("erp.pushNoteAt", Date.now()); if (k === lsGet("erp.pushNoteLast", "")) return;
  write("meta/pushnote", note).then(() => lsSet("erp.pushNoteLast", k)).catch(() => {});
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") try { pushNoteSave(); } catch(e){} });
function pushSettings(){
  if (window.ERP_MODE !== "device") return "";
  const on = lsGet("erp.pushOn", false), perm = "Notification" in window ? Notification.permission : "none";
  return `<section class="sec"><h2>Phone notifications</h2><div class="sum" style="gap:8px">
    <p>Every morning at 8:00 this phone gets the shortage list and the batches to sell first, even when the app is closed. It uses your own Supabase, free.</p>
    ${!pushFn() ? `<p class="note">Connect Cloud sync above first.</p>` : perm === "denied" ? `<p class="note">Notifications are blocked for this app. Allow them in the phone's settings, then come back.</p>` :
      `<div class="actions">${perm !== "granted" ? `<button type="button" class="primary" data-xnotify="1">Turn on phone notifications</button>` : on ? `<button type="button" data-xpushtest="1">Send a test</button><button type="button" data-xpushjoin="1">Register this phone again</button>` : `<button type="button" class="primary" data-xpushjoin="1">Get the morning list on this phone</button>`}</div>`}
    ${on ? `<p class="note">✓ This phone is registered.</p>` : ""}<p class="note">On iPhone, add the app to the Home Screen first (Share, then Add to Home Screen) and open it from there.</p></div></section>`;
}
Object.assign(AR, {"Sales and safe stock":"المبيعات والمخزون الآمن","Sold per day (average)":"المباع يومياً (المعدل)","Per week":"أسبوعياً","Per month":"شهرياً","Sold in the last 30 days":"المباع خلال آخر 30 يوماً","Stock lasts about":"يكفي المخزون نحو","less than 1 day":"أقل من يوم","Last sold":"آخر بيع","never":"لم يُبع","No sales in the last 90 days yet, so there is no average.":"لا مبيعات خلال آخر 90 يوماً، فلا يوجد معدل بعد.",
  "Safe level (set by you)":"الحد الآمن (حددته أنت)","Safe level (worked out)":"الحد الآمن (محسوب)","Order up to":"اطلب حتى","Fast-moving":"سريع الحركة","fast-moving":"سريع الحركة","Fast":"سريع","Stagnant":"راكد","Stagnant stock":"مخزون راكد","Stagnant stock (not selling)":"مخزون راكد (لا يُباع)",
  "Put it in front, return it to the supplier, or stop ordering it.":"ضعه في الواجهة، أو أرجعه للمورد، أو توقف عن طلبه.","Low stock uses \"Alert when below\" on each item, or the safe level worked out from its sales when that is empty.":"المخزون القليل يعتمد على \"نبّه عندما يقل عن\" في كل مادة، أو على الحد الآمن المحسوب من مبيعاتها إذا كان فارغاً.",
  "Safe stock and shortage list":"المخزون الآمن وقائمة النواقص","Days the supplier takes to deliver":"أيام توصيل المورد","Extra safety days":"أيام أمان إضافية","Order enough for this many days":"اطلب ما يكفي لهذا العدد من الأيام","Stagnant after this many days without a sale":"يُعد راكداً بعد هذه الأيام بلا بيع",
  "Each item's safe level = what it sells per day (average of the last 90 days) × (delivery days + safety days). Below that it goes on the shortage list, and it leaves the list once enough stock comes in.":"الحد الآمن لكل مادة = ما يُباع منها يومياً (معدل آخر 90 يوماً) × (أيام التوصيل + أيام الأمان). إذا قل المخزون عنه تدخل قائمة النواقص، وتخرج منها عندما يصل مخزون كافٍ.",
  "Start of shift":"بداية الدوام","Sell these first":"بيع هذه أولاً","These batches expire within 3 months. The till always takes the nearest expiry of an item first. When a customer asks by scientific name, give these.":"هذه التشغيلات تنتهي خلال 3 أشهر. الكاشير يأخذ دائماً الأقرب انتهاءً من كل مادة أولاً. عندما يطلب الزبون بالاسم العلمي، أعطه هذه.",
  "batch":"تشغيلة","left":"متبقي","This month":"هذا الشهر","Next month":"الشهر القادم","Showing the nearest 40. Stock, \"Expiring 3 months\", has all of them.":"تظهر أقرب 40. في المخزون، \"تنتهي خلال 3 أشهر\" فيها الكل.","Today's shortage list":"قائمة النواقص اليوم",
  "Get this list as a notification on this phone every day.":"استلم هذه القائمة كإشعار على هذا الهاتف كل يوم.","Turn on phone notifications":"تشغيل إشعارات الهاتف","Phone notifications are on.":"إشعارات الهاتف مفعلة.","Phone notifications are off. You can allow them in the phone's settings.":"إشعارات الهاتف متوقفة. يمكنك السماح بها من إعدادات الهاتف.",
  "See the list":"اعرض القائمة","Nothing to sell first or to order.":"لا شيء للبيع أولاً أو للطلب.","Same medicine, sell first":"نفس الدواء، بِع هذا أولاً","Same scientific name, dose and form:":"نفس الاسم العلمي والجرعة والشكل:",
  "This one expires sooner, so sell it first unless the customer asked for the brand by name.":"هذا ينتهي أسرع، فبِعه أولاً إلا إذا طلب الزبون الماركة بالاسم.","expires":"ينتهي","The customer asked for":"الزبون طلب"});
AR_RX.push([/^Stagnant: not sold for (\d+) days$/, "راكد: لم يُبع منذ $1 يوماً"], [/^not sold for (\d+) days$/, "لم يُبع منذ $1 يوماً"], [/^never sold in (\d+) days$/, "لم يُبع أبداً خلال $1 يوماً"], [/^(\d+) days?$/, "$1 يوم"],
  [/^safe level (.+)$/, "الحد الآمن $1"], [/^about (\d+) days left$/, "يكفي نحو $1 يوم"], [/^sells (.+) a week$/, "يُباع $1 أسبوعياً"], [/^In (\d+) months$/, "خلال $1 أشهر"], [/^(\d+) batch(?:es)? expire within (\d+) months: sell them first$/, "$1 تشغيلة تنتهي خلال $2 أشهر: بِعها أولاً"],
  [/^Safe level = sold per day × (\d+) days \(delivery (\d+) \+ safety (\d+)\), rounded up to whole boxes\. "Alert when below" wins when you fill it in\. Change the days in Settings\.$/, "الحد الآمن = المباع يومياً × $1 يوم (توصيل $2 + أمان $3)، مقرباً لأعلى إلى علب كاملة. \"نبّه عندما يقل عن\" له الأولوية إذا ملأته. غيّر الأيام من الإعدادات."],
  [/^Items that are out or below their safe level\. The suggested boxes fill (\d+) days of sales \(or your minimum\), minus what you have, rounded up\. You decide what to order\. An item leaves this list by itself once its stock comes in\.$/, "المواد النافدة أو الأقل من حدها الآمن. العلب المقترحة تكفي مبيعات $1 يوماً (أو حدك الأدنى) ناقص ما عندك، مقربة لأعلى. أنت تقرر ماذا تطلب. تخرج المادة من القائمة وحدها عندما يصل مخزونها."]);
Object.assign(AR, {"Phone notifications":"إشعارات الهاتف","Every morning at 8:00 this phone gets the shortage list and the batches to sell first, even when the app is closed. It uses your own Supabase, free.":"كل صباح الساعة 8:00 يستلم هذا الهاتف قائمة النواقص والتشغيلات التي تُباع أولاً، حتى والتطبيق مغلق. يستعمل Supabase الخاص بك، مجاناً.",
  "Connect Cloud sync above first.":"اربط المزامنة السحابية في الأعلى أولاً.","Notifications are blocked for this app. Allow them in the phone's settings, then come back.":"الإشعارات محظورة لهذا التطبيق. اسمح بها من إعدادات الهاتف ثم ارجع.",
  "Send a test":"أرسل تجربة","Register this phone again":"سجّل هذا الهاتف مرة أخرى","Get the morning list on this phone":"استلم قائمة الصباح على هذا الهاتف","✓ This phone is registered.":"✓ هذا الهاتف مسجّل.",
  "On iPhone, add the app to the Home Screen first (Share, then Add to Home Screen) and open it from there.":"على الآيفون، أضف التطبيق إلى الشاشة الرئيسية أولاً (مشاركة ثم إضافة إلى الشاشة الرئيسية) وافتحه من هناك.",
  "Turn on phone notifications first, and connect Cloud sync.":"شغّل إشعارات الهاتف أولاً واربط المزامنة السحابية.","This phone gets the stock list every morning at 8:00.":"هذا الهاتف يستلم قائمة المخزون كل صباح الساعة 8:00.",
  "This phone is not registered yet.":"هذا الهاتف غير مسجّل بعد.","Test sent. It should arrive in a few seconds.":"أُرسلت التجربة. ستصل خلال ثوانٍ."});
AR_RX.push([/^Not done: (.+)$/, "لم يتم: $1"], [/^Not sent: (.+)$/, "لم يُرسل: $1"]);
function keysSheet(){
  const k = (a, b) => `<div class="r"><span class="num">${a}</span><span>${b}</span></div>`;
  openSheet("Keyboard keys", `<div class="sum">${k("F2", "Search or scan")}${k("↑ ↓", "Move through results")}${k("Enter", "Add the result")}${k("F4", "Change box, strip or tablet")}${k("+ −", "More or fewer of the last item")}${k("F8", "Switch to debt (if allowed)")}${k("F9", "Save the sale")}${k("F10", "Print the receipt")}${k("Ctrl+K", "Find any screen")}${k("Ctrl+/", "Show this list")}</div>`);
  if (S.lang === "ar") translate($("#sheet"));
}
function activityRows(){
  const out = [], T = x => `<span>${esc(x)}</span>`, N = x => `<span class="num">${esc(x)}</span>`, add = (at, who, ...what) => { if (at) out.push({at, who: who || "—", what: what.join(" ")}); };
  for (const s of E.sales) add(s.at, s.staffName || s.staffByName, T(s.voided ? "Cancelled sale" : "Sale"), N("#" + (s.no || s.id) + " · " + iqd(s.total)));
  for (const x of E.expenses) add(x.at, x.staffByName, T("Expense"), T(x.category || ""), N(iqd(x.amount)));
  for (const m of E.moves) add(m.at, m.staffByName, T(m.saleId ? "Return" : "Stock"), T(m.reason || m.note || ""));
  for (const x of E.custpays) add(x.at, x.staffByName, T("Customer payment"), N(iqd(x.amount)));
  for (const j of E.journal) add(j.at, j.by ? whoName(j.by) : "", T("Manual accounting entry"), T(j.desc || ""));
  for (const h of E.shifts){ add(h.start, h.staffName, T("Shift started")); if (h.end) add(h.end, h.staffName, T(h.fixedBy ? "Shift closed by the owner" : "Shift ended")); }
  for (const e of E.events) add(e.at, e.staffName, e.type === "blocked_sale" ? T("Sale blocked") + " " + T(e.name || "") : T(String(e.type)));
  return out.sort((a, b) => a.at < b.at ? 1 : -1).slice(0, 100);
}
function activitySection(){
  if (!isOwner()) return "";
  const rows = activityRows();
  return `<section class="sec"><h2>Activity log</h2><p class="note">The newest 100 actions, who did them and when.</p><div class="list">${rows.length ? rows.map(r => `<div class="row" style="cursor:default"><span class="main"><span class="t">${r.what}</span><span class="s">${esc(r.who)} · <span class="num">${esc(localDT(r.at).replace("T", " "))}</span></span></span></div>`).join("") : `<div class="empty">Nothing yet.</div>`}</div></section>`;
}
/* ---- reports index: one list at the top of Reports pointing to every report the app already makes. No new sums here:
   each link opens the screen that already works the figure out, with the right view or filter chosen ---- */
const REPORT_LINKS = [
  ["Sales", [["sales-today", "sell", "Sales today: total, profit, top items, busy hours"], ["sales-month", "sell", "Sales this month"], ["receipts", "sell", "Receipts: reprint, return or cancel"]]],
  ["Profit and accounts", [["money", "money", "Cash box, expenses and profit by month"], ["pl", "books", "Profit and loss"], ["tb", "books", "Trial balance"], ["bs", "books", "Balance sheet"], ["jr", "books", "Journal"]]],
  ["Stock", [["stock-low", "stock", "Low and out of stock"], ["stock-exp", "stock", "Expiring in 3 months"], ["stock-expired", "stock", "Expired stock"], ["reorder", "stock", "Reorder list"], ["alerts", "home", "Stock alerts"]]],
  ["Pricing", [["below-cost", "pricing", "Prices below cost"], ["no-price", "pricing", "Items with no sell price"]]],
  ["Staff", [["staff", "staff", "Hours, salary and activity log"]]]
];
function reportsIndex(){
  const groups = REPORT_LINKS.map(([g, ls]) => [g, ls.filter(([, tab]) => canUse(tab))]).filter(([, ls]) => ls.length);
  if (!groups.length) return "";
  return `<section class="sec"><div class="sechead"><h2>All reports</h2></div><div class="repidx">${groups.map(([g, ls]) => `<div><h3>${esc(g)}</h3><div class="list">${ls.map(([k, , l]) => `<button type="button" class="row" data-xrepgo="${k}"><span class="main"><span class="t">${esc(l)}</span></span><span class="end">›</span></button>`).join("")}</div></div>`).join("")}</div>
    <p class="note">Supplier reports (what to pay, expiry, prices, monthly, statement check) are below.</p></section>`;
}
function reportGo(k){
  const [, tab] = REPORT_LINKS.flatMap(([, ls]) => ls).find(x => x[0] === k) || []; if (!tab || !canUse(tab)) return;
  const sf = {"stock-low":"low", "stock-exp":"exp", "stock-expired":"expired"}[k], pf = {"below-cost":"below", "no-price":"noprice"}[k];
  if (sf) S.stockF = sf; if (pf) S.pr.f = pf;
  if (["pl", "tb", "bs", "jr"].includes(k)) S.bk.view = k;
  if (k === "sales-today" || k === "sales-month"){ S.sellPeriod = k === "sales-today" ? "today" : "month"; lsSet("erp.sellPeriod", S.sellPeriod); }
  document.querySelector(`nav.tabs [data-tab="${tab}"]`)?.click();
  if (k === "reorder") reorderSheet(); else if (k === "alerts") alertsSheet("1");
  else if (k === "receipts" || k.startsWith("sales")) setTimeout(() => document.querySelector(k === "receipts" ? "[data-xsale]" : "[data-xper]")?.closest(".sec")?.scrollIntoView({block:"start"}), 50);
}
/* ---- reports overview: charts and tables for one month and the 12 months up to it. Every figure comes from
   monthMoney() and the saved sales, the same sums the Cash box uses, so the numbers always agree ---- */
const monthsUpTo = (m, n) => Array.from({length:n}, (_, i) => { const d = new Date(+m.slice(0, 4), +m.slice(5, 7) - n + i, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); });
const pctOf = (a, b) => b ? Math.round(a / b * 1000) / 10 + "%" : "—";
function repTable(head, rows, foot){ // head [[label, numeric]], rows/foot are arrays of cell html
  const al = i => head[i][1] ? ' class="n num"' : ""; // headings stay words (translated), cells are numbers
  return `<div class="tablewrap"><table class="rep"><thead><tr>${head.map(([h], i) => `<th${head[i][1] ? ' class="n"' : ""}>${esc(h)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${al(i)}>${c}</td>`).join("")}</tr>`).join("")}</tbody>${foot ? `<tfoot><tr>${foot.map((c, i) => `<td${al(i)}><b>${c}</b></td>`).join("")}</tr></tfoot>` : ""}</table></div>`;
}
function reportsOverview(){
  if (!canUse("reports")) return "";
  const m = S.repM || (S.repM = today().slice(0, 7)), money = canUse("money"), f = v => esc(iqd(v));
  const ss = E.sales.filter(s => !s.voided && ym(s.date) === m), mm = monthMoney(m);
  const items = {}, staff = {}, pay = {cash:0, debt:0, ...viaTotals(ss)};
  for (const s of ss){ const p = payOf(s); pay.cash += p.cash; pay.debt += p.debt;
    const k = s.staffName || "No login"; staff[k] = (staff[k] || 0) + n0(s.total);
    for (const l of s.lines || []){ const x = items[l.pid] || (items[l.pid] = {name:l.name, qty:0, total:0, cost:0}); x.qty += n0(l.qty) * n0(l.per || 1); x.total += n0(l.total); x.cost += (l.alloc || []).reduce((b, a) => b + n0(a.q) * n0(a.cost), 0); } }
  const top = Object.values(items).sort((a, b) => b.total - a.total).slice(0, 10);
  const months = monthsUpTo(m, 12), mms = months.map(monthMoney), tipRow = (l, v) => `<div><span>${l}</span> <b class="num">${chSigned(v)}</b></div>`;
  const year = chCols({title:"Last 12 months", sel:11, wrap:true, step:2, series:[{name:"Sales", cls:"c1", vals:mms.map(x => x.sales)}, ...(money ? [{name:"Net profit", cls:"c2", vals:mms.map(x => x.net)}] : [])],
    cats:months.map((k, i) => ({label:chMonth(k), aria:k, attr:`data-xrepm="${k}"`, tip:`<b data-keep>${esc(chMonth(k, true))}</b>${tipRow("Sales", mms[i].sales)}${money ? tipRow(mms[i].net < 0 ? "Net loss" : "Net profit", mms[i].net) : ""}`}))});
  const charts = [year,
    chBars("Top 10 items by sales", top.map(x => ({label:x.name, v:x.total, cls:"c1"}))),
    chBars("Sales by payment", [{label:"Cash", v:pay.cash, cls:"c1"}, ...Object.keys(VIA).filter(v => v === "card" || pay[v]).map(v => ({label:VIA[v], v:pay[v], cls:"c1"})), {label:"On debt", v:pay.debt, cls:"c2"}]),
    chBars("Sales by staff", Object.entries(staff).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({label:k, v, cls:"c1"}))),
    money ? expenseChart(mm.byCat) : ""].filter(Boolean);
  const kpi = (l, v) => `<div class="kpi"><span class="l">${esc(l)}</span><span class="v num">${v}</span></div>`;
  const monthRows = months.map((k, i) => [k, mms[i]]).reverse().filter(([, x]) => x.count || x.expenses || x.sales);
  const sumOf = f2 => monthRows.reduce((a, [, x]) => a + f2(x), 0);
  const monthTable = repTable(money ? [["Month"], ["Receipts", 1], ["Sales", 1], ["Cost of goods", 1], ["Expenses", 1], ["Net profit", 1], ["Margin", 1]] : [["Month"], ["Receipts", 1], ["Sales", 1]],
    monthRows.map(([k, x]) => [`<button type="button" class="linkbtn" data-xrepm="${k}">${esc(chMonth(k, true))}</button>`, String(x.count), f(x.sales), ...(money ? [f(x.cost), f(x.expenses), `<span class="${x.net < 0 ? "bad" : ""}">${esc(chSigned(x.net))}</span>`, pctOf(x.net, x.sales)] : [])]),
    monthRows.length > 1 ? ["Total", String(sumOf(x => x.count)), f(sumOf(x => x.sales)), ...(money ? [f(sumOf(x => x.cost)), f(sumOf(x => x.expenses)), esc(chSigned(sumOf(x => x.net))), pctOf(sumOf(x => x.net), sumOf(x => x.sales))] : [])] : null);
  const itemTable = repTable(money ? [["Item"], ["Units sold", 1], ["Sales", 1], ["Profit", 1], ["Margin", 1]] : [["Item"], ["Units sold", 1], ["Sales", 1]],
    top.map(x => [esc(x.name), String(Math.round(x.qty * 100) / 100), f(x.total), ...(money ? [esc(chSigned(x.total - x.cost)), pctOf(x.total - x.cost, x.total)] : [])]));
  return `<section class="sec"><div class="sechead"><h2>Overview</h2><div class="actions"><input id="repM" type="month" value="${esc(m)}" style="width:auto"></div></div>
    <section class="kpis">${kpi("Sales", f(mm.sales))}${kpi("Receipts", String(mm.count))}${kpi("Average receipt", f(mm.count ? mm.sales / mm.count : 0))}${money ? kpi(mm.net < 0 ? "Net loss" : "Net profit", esc(chSigned(mm.net))) : ""}</section>
    ${charts.length ? `<div class="repch">${charts.join("")}</div><p class="note">Tap a month in the chart or the table to open it.</p>` : `<div class="empty">No sales in this month yet.</div>`}
    ${monthRows.length ? `<h3>Month by month</h3>${monthTable}` : ""}
    ${top.length ? `<h3>Top items in ${esc(chMonth(m, true))}</h3>${itemTable}` : ""}
    ${money && mm.noCost ? `<p class="note">Some sales have no cost saved, so profit for this month may be too high.</p>` : ""}</section>`;
}
document.addEventListener("click", ev => { const t = ev.target.closest("[data-xrepm]"); if (t){ S.repM = t.dataset.xrepm; render(); } });
document.addEventListener("change", ev => { if (ev.target.id === "repM" && ev.target.value){ S.repM = ev.target.value; render(); } });
document.head.insertAdjacentHTML("beforeend", `<style>
.repch{display:grid;gap:12px;margin-bottom:6px;align-items:start}@media (min-width:900px){.repch{grid-template-columns:1fr 1fr}.repch>.ch:first-child{grid-column:1/-1}}
table.rep{min-width:0}table.rep td.n,table.rep th.n{white-space:nowrap}@media (max-width:760px){table.rep{font-size:12.5px}table.rep th,table.rep td{padding:7px 8px}}table.rep tfoot td{border-top:2px solid var(--line)}table.rep .bad{color:var(--bad)}
.linkbtn{all:unset;cursor:pointer;color:var(--accent);font-weight:600;white-space:nowrap}.linkbtn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.sec h3{font-size:14px;margin:14px 0 6px}
</style>`);
/* Arabic for receipt paper and the Zain Cash / Qi card payment kinds */
for (const [k, v] of Object.entries({"Zain Cash":"زين كاش", "Qi card":"كي كارد", "All Zain Cash":"زين كاش بالكامل", "All Qi card":"كي كارد بالكامل", "Non-cash part paid by":"الجزء غير النقدي يُدفع بـ",
  "Zain Cash amount (IQD)":"مبلغ زين كاش (دينار)", "Qi card amount (IQD)":"مبلغ كي كارد (دينار)", "Paid by Zain Cash":"مدفوع بزين كاش", "Paid by Qi card":"مدفوع بكي كارد",
  "Paid by cash and Zain Cash":"مدفوع نقداً وزين كاش", "Paid by cash and Qi card":"مدفوع نقداً وكي كارد", "Paid by cash and card":"مدفوع نقداً وبالبطاقة",
  "Sale paid by Zain Cash":"بيع مدفوع بزين كاش", "Sale paid by Qi card":"بيع مدفوع بكي كارد", "Sale paid by cash and Zain Cash":"بيع مدفوع نقداً وزين كاش", "Sale paid by cash and Qi card":"بيع مدفوع نقداً وكي كارد",
  "Paid by Zain Cash today (not in the box)":"مدفوع بزين كاش اليوم (ليس في الصندوق)", "Paid by Qi card today (not in the box)":"مدفوع بكي كارد اليوم (ليس في الصندوق)",
  "The refund goes back to the customer's Zain Cash, not from the cash box.":"يُرد المبلغ إلى زين كاش الزبون وليس من الصندوق.", "The refund goes back to the customer's Qi card, not from the cash box.":"يُرد المبلغ إلى كي كارد الزبون وليس من الصندوق.",
  "Receipt printer paper":"ورق طابعة الوصل", "80 mm (wide)":"80 ملم (عريض)", "58 mm (small)":"58 ملم (صغير)"})) if (!AR[k]) AR[k] = v;
AR_RX.push([/^Cash ([\d,]+) \+ Zain Cash ([\d,]+)$/, "نقد $1 + زين كاش $2"], [/^Cash ([\d,]+) \+ Qi card ([\d,]+)$/, "نقد $1 + كي كارد $2"],
  [/^This receipt was paid Cash ([\d,]+) \+ Zain Cash ([\d,]+) IQD\.$/, "دُفع هذا الوصل: نقد $1 + زين كاش $2 دينار."], [/^This receipt was paid Cash ([\d,]+) \+ Qi card ([\d,]+) IQD\.$/, "دُفع هذا الوصل: نقد $1 + كي كارد $2 دينار."]);
{ const baseReports = window.reportsView || (() => ""); ERP_VIEWS.reports = () => reportsOverview() + reportsIndex() + baseReports(); }
for (const [k, v] of Object.entries({"Overview":"نظرة عامة","Last 12 months":"آخر 12 شهراً","Top 10 items by sales":"أعلى 10 مواد مبيعاً","Sales by payment":"المبيعات حسب طريقة الدفع","Sales by staff":"المبيعات حسب الموظف",
  "Sales":"المبيعات","Receipts":"الوصولات","Average receipt":"متوسط الوصل","Net profit":"صافي الربح","Net loss":"صافي الخسارة","Cash":"نقداً","Card":"بطاقة","On debt":"دين","No login":"بدون تسجيل دخول",
  "Month by month":"شهراً بشهر","Month":"الشهر","Cost of goods":"كلفة البضاعة","Expenses":"المصاريف","Margin":"الهامش","Total":"المجموع","Item":"المادة","Units sold":"الوحدات المباعة","Profit":"الربح",
  "Tap a month in the chart or the table to open it.":"اضغط على شهر في الرسم أو الجدول لفتحه.","No sales in this month yet.":"لا مبيعات في هذا الشهر بعد.",
  "Some sales have no cost saved, so profit for this month may be too high.":"بعض المبيعات بدون كلفة محفوظة، لذا قد يظهر ربح هذا الشهر أعلى من الحقيقي."})) if (!AR[k]) AR[k] = v;
AR_RX.push([/^Top items in (.+)$/, "أعلى المواد في $1"]);
document.addEventListener("click", ev => { const t = ev.target.closest("[data-xrepgo]"); if (t) reportGo(t.dataset.xrepgo); });
Object.assign(AR, {"Quick actions":"إجراءات سريعة","All reports":"كل التقارير","Profit and accounts":"الأرباح والحسابات","Sales today: total, profit, top items, busy hours":"مبيعات اليوم: المجموع، الربح، الأكثر بيعاً، أوقات الذروة","Sales this month":"مبيعات هذا الشهر","Receipts: reprint, return or cancel":"الوصولات: إعادة طباعة، إرجاع أو إلغاء","Cash box, expenses and profit by month":"صندوق النقد، المصاريف والربح الشهري","Low and out of stock":"المواد القليلة والنافدة","Reorder list":"قائمة إعادة الطلب","Prices below cost":"أسعار أقل من الكلفة","Items with no sell price":"مواد بدون سعر بيع","Hours, salary and activity log":"الساعات، الرواتب وسجل النشاط","Supplier reports (what to pay, expiry, prices, monthly, statement check) are below.":"تقارير الموردين (ما يجب دفعه، الصلاحية، الأسعار، الشهري، مطابقة كشف الحساب) في الأسفل."});
{ const baseStaff = ERP_VIEWS.staff; ERP_VIEWS.staff = () => baseStaff() + activitySection(); }
document.addEventListener("click", ev => { const t = ev.target.closest("button"); if (!t) return;
  if (t.dataset.xreorder){ reorderSheet(); return; }
  if (t.dataset.xkeys){ keysSheet(); return; }
  if (t.dataset.xreordercopy){ const txt = reorderRows().map(r => `${r.sup}: ${pname(r.p)} x ${r.boxes}`).join("\n");
    (navigator.clipboard?.writeText(txt) || Promise.reject()).then(() => toast("List copied."), () => toast("Could not copy. Select the text and copy it.")); } });
document.addEventListener("keydown", ev => { if ((ev.ctrlKey || ev.metaKey) && ev.key === "/" && !$("#lockScreen")){ ev.preventDefault(); keysSheet(); } });
document.head.insertAdjacentHTML("beforeend", `<style>.linkbtn{border:0;background:none;color:var(--accent);padding:0;min-height:0;text-decoration:underline;font:inherit}</style>`);
Object.assign(AR, {"All keys":"كل الاختصارات","Keyboard keys":"اختصارات لوحة المفاتيح","Activity log":"سجل النشاط","The newest 100 actions, who did them and when.":"أحدث 100 عملية، ومن قام بها ومتى.","Copy the list":"انسخ القائمة","List copied.":"تم نسخ القائمة.","Nothing needs ordering.":"لا شيء يحتاج إلى طلب.","Nothing yet.":"لا شيء بعد.","Search or scan":"بحث أو مسح","Move through results":"التنقل بين النتائج","Add the result":"إضافة النتيجة","Change box, strip or tablet":"تغيير علبة/شريط/حبة","More or fewer of the last item":"زيادة أو إنقاص آخر مادة","Switch to debt (if allowed)":"التحويل إلى دين (إن كان مسموحاً)","Save the sale":"حفظ البيع","Print the receipt":"طباعة الوصل","Find any screen":"ابحث عن أي شاشة","Show this list":"إظهار هذه القائمة","Shift started":"بدء دوام","Cancelled sale":"بيع ملغى","Customer payment":"دفعة زبون","Manual accounting entry":"قيد محاسبي يدوي","Sale blocked":"بيع محظور","Return":"إرجاع","Stock":"المخزون","Shift ended":"انتهاء دوام","Shift closed by the owner":"أغلقه المالك"});
AR_RX.push([/^Have (.+) · sold in 30 days (.+)$/, "المتوفر $1 · المباع خلال 30 يوماً $2"], [/^Stock: (.+)$/, "المخزون: $1"], [/^Sale #(.+) · (.+)$/, "بيع #$1 · $2"], [/^Expense (.*) · (.+)$/, "مصروف $1 · $2"]);
Object.assign(AR, {"Cloud sync stopped: this device was signed out.":"توقفت المزامنة السحابية: تم تسجيل خروج هذا الجهاز.","Cloud sync is not working.":"المزامنة السحابية لا تعمل.","Sign in again":"سجّل الدخول مرة أخرى","Open Settings":"افتح الإعدادات","Ask the owner to open Settings.":"اطلب من المالك فتح الإعدادات.","Cloud sync stopped: signed out":"توقفت المزامنة: تم تسجيل الخروج","Open Settings and type the cloud password again.":"افتح الإعدادات واكتب كلمة مرور السحابة مرة أخرى.","Signed out: type the password again below":"تم تسجيل الخروج: اكتب كلمة المرور مرة أخرى في الأسفل","Last good sync":"آخر مزامنة ناجحة","Cloud account":"حساب السحابة","Signed out of the cloud. Type the password again in Settings.":"تم تسجيل الخروج من السحابة. اكتب كلمة المرور مرة أخرى في الإعدادات.","Signed in. Uploading your changes…":"تم تسجيل الدخول. جارٍ رفع تغييراتك…","Type the password.":"اكتب كلمة المرور.","Can't reach the cloud. It will try again by itself.":"لا يمكن الوصول إلى السحابة. سيحاول مرة أخرى تلقائياً."});
AR_RX.push([/^(\d+) change\(s\) waiting to upload\.$/, "$1 تغيير بانتظار الرفع."], [/^(\d+) waiting$/, "$1 بانتظار الرفع"], [/^Last good sync: (.+)\.$/, "آخر مزامنة ناجحة: $1."], [/^The cloud is not answering \((\d+)\)\. It will try again by itself\.$/, "السحابة لا تستجيب ($1). سيحاول مرة أخرى تلقائياً."],
  [/^The cloud signed this device out, usually because the sync password was changed\. Nothing is lost: the (\d+) change\(s\) above stay on this device and upload as soon as you sign in again\.$/, "أخرجت السحابة هذا الجهاز، غالباً لأن كلمة مرور المزامنة تغيّرت. لم يضع شيء: الـ $1 تغيير في الأعلى باقية على هذا الجهاز وتُرفع حالما تسجل الدخول مرة أخرى."]);
// stock from a PDF or photo, and the check before saving (words already translated elsewhere keep their wording)
Object.assign(AR, {...{"Supplier's invoice":"فاتورة المذخر","Attach the PDF or take a photo of the paper, then type the lines while you look at it. Optional. The copy is kept on this device with the invoice.":"أرفق ملف PDF أو صوّر الفاتورة الورقية، ثم اكتب الأسطر وأنت تنظر إليها. اختياري. تُحفظ النسخة على هذا الجهاز مع الفاتورة.",
  "Attach PDF or photo":"إرفاق PDF أو صورة","Take photo":"التقاط صورة","Smaller":"تصغير","Bigger":"تكبير","Turn":"تدوير","Full size":"بالحجم الكامل","Show":"إظهار","Hide":"إخفاء",
  "Remove this PDF":"حذف ملف PDF هذا","Remove this photo":"حذف هذه الصورة",
  "Photo of the supplier's invoice":"صورة فاتورة المذخر","Invoice PDF":"فاتورة PDF","This copy is on another device.":"هذه النسخة على جهاز آخر.","Files can't be kept here.":"لا يمكن حفظ الملفات هنا.",
  "Choose a PDF or a photo.":"اختر ملف PDF أو صورة.","This PDF is too big (more than 15 MB).":"ملف PDF هذا كبير جداً (أكثر من 15 ميغابايت).","This device's storage is full, so the file was not kept.":"ذاكرة هذا الجهاز ممتلئة فلم يُحفظ الملف.",
  "This file could not be kept. Try again.":"تعذّر حفظ هذا الملف. حاول مرة أخرى.","Attached. Type the lines while you look at it.":"تم الإرفاق. اكتب الأسطر وأنت تنظر إليها.","Reading fills a new invoice only.":"القراءة تملأ فاتورة جديدة فقط.",
  "It could not be read. Type the lines by hand.":"تعذّرت القراءة. اكتب الأسطر بيدك.","+ Stock from PDF or photo":"+ مخزون من ملف أو صورة",
  "No quantity: this line adds nothing to stock.":"بدون كمية: هذا السطر لا يضيف شيئاً للمخزون.","No price and no value.":"بدون سعر وبدون قيمة.","Type the price, or remove the line.":"اكتب السعر أو احذف السطر.",
  "No unit price: this item's cost will be 0 and its profit will look too high.":"بدون سعر وحدة: ستكون كلفة هذه المادة 0 وسيظهر ربحها أعلى من الحقيقي.","Qty × price doesn't equal the printed value.":"الكمية × السعر لا تساوي القيمة المطبوعة.",
  "Batch not provided.":"الوجبة غير مذكورة.","Expiry not provided.":"الصلاحية غير مذكورة.","Already expired.":"منتهية الصلاحية.","Expires in less than 6 months.":"تنتهي خلال أقل من 6 أشهر.",
  "Says براد but Refrigerated is not ticked.":"مكتوب براد لكن خيار مبرّد غير محدّد.","Tick Refrigerated":"حدّد مبرّد","New item":"مادة جديدة","Paid":"مدفوع","Bonus":"بونص","Was":"كان","Batch":"الوجبة","Expiry":"الصلاحية","Not provided":"غير مذكور",
  "Cost per box after discount and bonus":"كلفة العلبة بعد الخصم والبونص","In stock now":"في المخزون الآن","Check the changes before saving":"راجع التغييرات قبل الحفظ","Check before adding to stock":"راجع قبل الإضافة إلى المخزون",
  "Nothing is saved yet. Stock changes only when you tap Confirm. Blank batches, expiry dates and prices stay blank: nothing is filled in for you.":"لم يُحفظ شيء بعد. لا يتغيّر المخزون إلا عند الضغط على تأكيد. الوجبات والصلاحيات والأسعار الفارغة تبقى فارغة: لا يُملأ شيء نيابةً عنك.",
  "Lines":"الأسطر","Boxes into stock (paid + bonus)":"علب تدخل المخزون (مدفوع + بونص)","New items":"مواد جديدة","Total after discount":"المجموع بعد الخصم","Printed total":"المجموع المطبوع",
  "The lines don't add up to the printed total. It will be saved as \"Validation Required\" until it is fixed.":"مجموع الأسطر لا يساوي المجموع المطبوع. ستُحفظ بحالة \"تحتاج تحقق\" حتى تُصحَّح.",
  "Things to check":"أشياء للمراجعة","No PDF or photo attached.":"لا يوجد PDF أو صورة مرفقة.","Confirm and save":"تأكيد وحفظ","Confirm and add to stock":"تأكيد وإضافة إلى المخزون","Back to edit":"رجوع للتعديل","New supplier":"مذخر جديد"}, ...AR});
AR_RX.push([/^(\d+) files attached\.$/, "تم إرفاق $1 ملفات."], [/^Page (\d+)$/, "صفحة $1"], [/^Supplier's invoice \((\d+)\)$/, "فاتورة المذخر ($1)"], [/^It is bonus for line (\d+)$/, "إنه بونص للسطر $1"]);
