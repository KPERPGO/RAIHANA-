"""Builds the Raihana ERP from the first app's page (base.html) plus the ERP files.
Outputs: dist/erp-artifact.html (claude.ai preview) and dist/app/ (installable offline app).
With --site it also copies the app to the repository root, which GitHub Pages serves."""
import os, re, sys, json, shutil
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
base = open(os.path.join(HERE, "base.html"), encoding="utf-8").read()
shim = open(os.path.join(HERE, "shim.js"), encoding="utf-8").read()
erp = open(os.path.join(HERE, "erp.js"), encoding="utf-8").read()

def rep(old, new, count=1):
    global base
    if base.count(old) != count:
        sys.exit(f"patch failed ({base.count(old)} matches): {old[:80]}")
    base = base.replace(old, new)

# screens appear at once: no counting-up numbers and no slide-in (both looked like glitches on the phone)
rep("""  function countUp(root){
    if (calm()) return;""", """  function countUp(root){
    return; // ERP: totals show their real value straight away""")
rep("<title>Raihana Pharmacy Payables</title>", "<title>Raihana Pharmacy ERP</title>")
# audit F-01: every invoice line keeps a permanent id ("lid"), so sales, returns and stock changes stay on the right
# line when other lines are removed or moved. Old lines without an id use their position, which is what they were saved with.
rep("""  if (!i.lines || !i.lines.length) i.lines = [{}];
  S.draft = i;""", """  if (!i.lines || !i.lines.length) i.lines = [{}];
  if (id) i.lines.forEach((l, k) => { if (l.lid == null) l.lid = String(k); });
  S.draft = i;""")
rep("""  return `<div class="lineedit" data-line="${k}" data-no="${esc(l.no||"")}">""", """  return `<div class="lineedit" data-line="${k}" data-lid="${esc(l.lid ?? "")}" data-pid="${esc(l.pid ?? "")}" data-no="${esc(l.no||"")}">""")
rep("""    return {no: el.dataset.no || undefined, note:""", """    return {lid: el.dataset.lid || undefined, pid: el.dataset.pid || undefined, no: el.dataset.no || undefined, note:""")
# zero-stock protection: the ERP's one stock check (STOCK in erp.js) runs before an invoice edit, a receiving count or a
# return to the supplier is saved, so no batch goes below zero. A new line that looks like an item you have asks first.
rep("""  if (c.dup){ err.textContent = `${supName(inv.supplierId)} invoice ${inv.invoiceNo} is already in the app. Open that one instead of adding a duplicate.`; return; }
""", """  if (c.dup){ err.textContent = `${supName(inv.supplierId)} invoice ${inv.invoiceNo} is already in the app. Open that one instead of adding a duplicate.`; return; }
  { const stop = window.ERP_INV_GUARD?.(inv); if (stop){ err.innerHTML = stop; return; } }
  if (window.ERP_INV_REVIEW?.(inv)) return; // check before saving: stock changes only after Confirm
""")
rep("""  if (Object.values(rl).some(r => !isNum(r.qty) || r.qty < 0)){ $("#rcErr").textContent = "Use whole numbers for received quantities."; return; }
""", """  if (Object.values(rl).some(r => !isNum(r.qty) || r.qty < 0)){ $("#rcErr").textContent = "Use whole numbers for received quantities."; return; }
  { const stop = window.ERP_RECV_GUARD?.(i, rl); if (stop){ $("#rcErr").textContent = stop; return; } }
""")
rep("""max:Math.max(0, n0(l.qty) + n0(l.bonus) - returnedQty(inv.id, k))}))""", """max:(m => isNum(m) ? Math.min(m, Math.max(0, n0(l.qty) + n0(l.bonus) - returnedQty(inv.id, k))) : Math.max(0, n0(l.qty) + n0(l.bonus) - returnedQty(inv.id, k)))(window.ERP_RET_MAX?.(inv, k))}))""")
rep("""  if (!isNum(amt) || amt <= 0){ err.textContent = "Enter the amount in IQD."; return; }
""", """  if (!isNum(amt) || amt <= 0){ err.textContent = "Enter the amount in IQD."; return; }
  { const stop = window.ERP_RET_GUARD?.($("#cInv").value, S.crPick); if (stop){ err.textContent = stop; return; } }
""")
# Excel/CSV upload: a new invoice can be filled from a file; the form then says the lines came from the file, not a photo
rep("""  openSheet(id ? "Edit invoice" : pre ? "Check scanned invoice" : "Add invoice", `
    ${pre ? `<div class="banner">Read from the photo. Check every line against the paper before saving. Nothing is saved until you tap Save.</div>` : ""}
    ${ex && ex.uncertain && ex.uncertain.length ? `<div class="sum"><b>Couldn't read clearly</b>""", """  const fromFile = ex?.source === "file";
  openSheet(id ? "Edit invoice" : pre ? (fromFile ? "Check invoice from file" : "Check scanned invoice") : "Add invoice", `
    ${pre ? `<div class="banner">${fromFile ? `Filled from the file ${esc(ex.file || "")}. Check every line against the paper invoice before saving. Blank prices, batches and expiry dates stay blank until you type them.` : "Read from the photo. Check every line against the paper before saving."} Nothing is saved until you tap Save.</div>` : ""}
    ${id ? "" : `<div class="actions"><button type="button" data-xinvfile="1">Fill lines from Excel or CSV</button></div>`}
    ${ex && ex.uncertain && ex.uncertain.length ? `<div class="sum"><b>${fromFile ? "Please check" : "Couldn't read clearly"}</b>""")
# stock from a PDF or photo (erp.js INVDOC): the form shows the attached invoice; the invoice page lists every copy
rep("""    ${i.photo ? `<img class="photo" src="/_blob/${esc(i.photo)}" alt="Photo of the paper invoice">` : ""}
    <form id="invForm\"""", """    ${window.ERP_DOC_PANEL ? ERP_DOC_PANEL(i) : i.photo ? `<img class="photo" src="/_blob/${esc(i.photo)}" alt="Photo of the paper invoice">` : ""}
    <form id="invForm\"""")
rep("""    ${i.photo ? `<details><summary>Original invoice photo</summary><img class="photo" src="/_blob/${esc(i.photo)}" alt="Photo of the paper invoice"></details>` : ""}""",
    """    ${window.ERP_DOCS_VIEW ? ERP_DOCS_VIEW(i) : i.photo ? `<details><summary>Original invoice photo</summary><img class="photo" src="/_blob/${esc(i.photo)}" alt="Photo of the paper invoice"></details>` : ""}""")
rep("""<b>Flagged when read from the photo</b>""", """<b>${i.extraction.source === "file" ? "Flagged when filled from the file" : "Flagged when read from the photo"}</b>""")
rep("""  if (!inv.id){ inv.pid = nextPid(); inv.id = inv.pid; inv.createdAt = new Date().toISOString(); inv.createdBy = S.meId; inv.receiving = "pending"; }
""", """  if (!inv.id){ inv.pid = nextPid(); inv.id = inv.pid; inv.createdAt = new Date().toISOString(); inv.createdBy = S.meId; inv.receiving = "pending"; }
  { // new lines get the next id, never one used before on this invoice; receiving checks follow their line
    const lidOf = (l, j) => String(l.lid ?? j), nums = [...(old?.lines || []).map(lidOf), ...inv.lines.filter(l => l.lid != null).map(l => l.lid)].map(Number).filter(Number.isFinite);
    let seq = Math.max(n0(old?.lidSeq), nums.length ? Math.max(...nums) + 1 : 0);
    inv.lines.forEach(l => { if (l.lid == null) l.lid = String(seq++); }); inv.lidSeq = seq;
    window.ERP_KEEP_PRODUCT?.(old, inv);
    if (old?.receivedLines){ const pos = {}; (old.lines || []).forEach((l, j) => pos[lidOf(l, j)] = j); const rl = {};
      inv.lines.forEach((l, k) => { const r = old.receivedLines[pos[l.lid]]; if (r) rl[k] = r; }); inv.receivedLines = rl; }
  }
""")
rep("""function returnedQty(invId, k){ return S.credits.filter(x => x.invoiceId === invId && x.lines).reduce((a,x) => a + n0(x.lines.find(y => y.k === k)?.qty), 0); }""",
    """function returnedQty(invId, k){ const l = S.invoices.find(i => i.id === invId)?.lines?.[k], lid = String(l?.lid ?? k);
  return S.credits.filter(x => x.invoiceId === invId && x.lines).reduce((a,x) => a + n0(x.lines.find(y => String(y.lid ?? y.k) === lid)?.qty), 0); }""")
rep("""return {k:+k, desc:l?.desc || "",""", """return {k:+k, lid:String(l?.lid ?? +k), desc:l?.desc || "",""")
NAV_OLD = re.search(r'<nav class="tabs".*?</nav>', base, re.S).group(0)
TABS = [("home","Home"),("sell","POS"),("stock","Stock"),("pricing","Pricing"),("chronic","Chronic"),("invoices","Invoices"),("items","Items"),("payments","Payments"),("suppliers","Suppliers"),("customers","Customers"),("money","Cash box"),("books","Accounts"),("reports","Reports"),("staff","Staff"),("settings","Settings")]
# the menu is grouped by the work being done; every screen keeps its own route and permission
# Items lists the lines of purchase invoices (supplier, batch, unit cost), so it sits under Purchasing; the medicine catalogue is in Stock.
# A short name is shown on phones, where each heading takes one cell of the screen grid.
GROUP_SHORT = {"admin":"Admin"}
GROUPS = [("home","Home",["home"]),("sales","Sales/POS",["sell"]),("patients","Patients",["customers","chronic"]),("inventory","Inventory",["stock"]),("purchasing","Purchasing",["invoices","items","suppliers"]),("pricing","Pricing",["pricing"]),("finance","Finance",["payments","money","books"]),("reports","Reports",["reports"]),("admin","Administration",["staff","settings"])]
assert sorted(k for _,_,ks in GROUPS for k in ks) == sorted(k for k,_ in TABS)
# one small line icon per screen and per group heading (24x24, drawn with the text colour)
ICON_PATHS = {
  "home":"M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  "sell":"M4 10h16v10H4zM7 10V4h10v6M9 7h6M8 14h2M12 14h2M16 14h0M8 17h8",
  "stock":"M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  "pricing":"M3 12V4h8l10 10-8 8zM7.5 7.5h.01",
  "chronic":"M10.5 20.5a5 5 0 0 1-7-7l6-6a5 5 0 0 1 7 7zM8.5 8.5l7 7",
  "invoices":"M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7",
  "items":"M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  "payments":"M3 6h18v12H3zM3 10h18M7 15h3",
  "suppliers":"M2 6h11v10H2zM13 9h4l4 4v3h-8M5 18.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M15 18.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0",
  "customers":"M9 11a4 4 0 1 0 0-8a4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6",
  "money":"M3 8h18v12H3zM3 8l3-4h12l3 4M15 14h3",
  "books":"M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2zM4 19a2 2 0 0 1 2-2h13M9 7h6",
  "reports":"M4 20h16M7 16v-5M12 16V6M17 16v-8",
  "staff":"M12 12a4 4 0 1 0 0-8a4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  "settings":"M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4",
  "patients":"M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10zM12 10v5M9.5 12.5h5",
  "inventory":"M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  "purchasing":"M3 4h2l2.5 11h11L21 7H6.2M9 19.5a1 1 0 1 0 0 .01M18 19.5a1 1 0 1 0 0 .01",
  "finance":"M12 3v18M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6",
  "admin":"M12 3l8 3v6c0 5-3.5 8-8 9c-4.5-1-8-4-8-9V6z",
  "menu":"M4 6h16M4 12h16M4 18h16"}
ICON_PATHS["sales"] = ICON_PATHS["sell"]
def icon(k): return f'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="{ICON_PATHS[k]}"/></svg>'
assert all(k in ICON_PATHS for k,_ in TABS) and all(g in ICON_PATHS for g,_,_ in GROUPS)
MENU_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
# The screen bar sits right under the top bar: Menu first, then one small button per screen
# .shell holds the screen bar and the page; on wide screens it turns into a side list (see CSS)
nav = ('<div class="shell"><nav class="tabs" aria-label="Sections"><div class="in">\n'
       f'  <button type="button" class="navmenu" data-xmenu="1" aria-label="Show or hide screens" aria-expanded="true">{MENU_SVG}<span>Menu</span></button>\n'
       '  <div class="tl">\n' + "\n".join(
           (f'  <span class="ng" data-grp="{g}">{icon(g)}<span class="gl">{gn}</span><span class="gs">{GROUP_SHORT.get(g, gn)}</span><i class="nb" hidden></i></span>\n' if gn != dict(TABS)[ks[0]] else "") +
           "\n".join(f'  <button type="button" data-tab="{k}" data-g="{g}"{" class=\"gsep\"" if j == 0 and g != "home" and gn == dict(TABS)[ks[0]] else ""}{" aria-current=\"page\"" if k=="home" else ""}>{icon(k)}<span class="tx">{dict(TABS)[k]}</span></button>' for j, k in enumerate(ks))
           for g,gn,ks in GROUPS) + '\n  </div>\n</div></nav>'
       # phone only: bottom bar (filled by botBar() in erp.js) and the dim layer behind the menu when it opens above the bar
       '<nav id="botbar" aria-label="Quick screens"></nav><div id="botdim" hidden></div>')
# the Invoices menu button keeps its icon and name when the base app adds the "unpaid past their limit" badge
rep('tb.innerHTML = `Invoices${st.length ? ` <span class="tabbadge"',
    'tb.innerHTML = (tb.querySelector("svg.ic")?.outerHTML || "") + `<span class="tx">Invoices</span>${st.length ? ` <span class="tabbadge"')
rep(NAV_OLD, "")
rep('<div id="banner" class="wrap" hidden style="padding-block:8px 0"><div class="banner" id="bannerText"></div></div>\n<main class="wrap" id="view"></main>',
    '<div class="mcol"><div id="banner" class="wrap" hidden style="padding-block:8px 0"><div class="banner" id="bannerText"></div></div>\n<main class="wrap" id="view"></main></div></div>')
rep("nav.tabs .in{max-width:760px;margin:0 auto;display:grid;grid-template-columns:repeat(6,minmax(0,1fr))}",
    "nav.tabs .in{max-width:1000px;margin:0 auto;display:flex;align-items:center;gap:6px;padding:6px max(12px,env(safe-area-inset-left,0px))}")
rep("payments:paymentsView, suppliers:suppliersView, reports:window.reportsView || (() => \"\")})[S.tab]()",
    "payments:paymentsView, suppliers:suppliersView, reports:window.reportsView || (() => \"\"), ...(window.ERP_VIEWS || {})})[S.tab]()")
ERP_CSS = """<style>
/* ERP: app shell. The page itself never grows: only the middle part scrolls, so the top bar and the tab bar stay on screen everywhere */
html,body{height:100%}
body{padding-bottom:0!important;display:flex;flex-direction:column;overflow:hidden;overscroll-behavior:none}
header.top{position:relative!important;top:auto!important;flex:none}
#banner{flex:none}
/* the page area is taller than short pages: keep sections and their rows at their own height instead of stretching to fill it */
main#view,main#view .sec{align-content:start}
main#view{flex:1 1 auto;min-height:0;width:100%;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding-bottom:24px}
nav.tabs{position:relative!important;flex:none;bottom:auto!important;border-top:0!important;border-bottom:1px solid var(--line);padding-bottom:0!important;z-index:5}
body::before{display:none}
.sticky-save{bottom:0!important}
.toast{bottom:calc(20px + env(safe-area-inset-bottom,0px))}
@media print{html,body{height:auto;overflow:visible;display:block}}
/* ERP: touch-friendly sizes, wider screens, receipt printing */
/* every screen button is always on view: small buttons that wrap onto a second row when the screen is narrow */
nav.tabs .in{align-items:flex-start}
nav.tabs .tl{flex:1;min-width:0;display:flex;flex-wrap:wrap;gap:4px}
nav.tabs .tl button{flex:0 0 auto;min-width:0;min-height:34px!important;height:34px;padding:0 11px;border-radius:999px;font-size:13px;color:var(--muted);box-shadow:none!important}
nav.tabs .tl button:hover{background:var(--sunk);color:var(--fg)}
nav.tabs .tl button[aria-current="page"]{background:color-mix(in srgb,var(--accent) 12%,transparent);color:var(--accent);font-weight:600}
nav.tabs .navmenu{flex:none;min-width:0;min-height:34px!important;height:34px;padding:0 12px;border-radius:999px;display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:var(--accent-ink)!important;background:var(--accent)!important;box-shadow:none!important}
@media (min-width:1000px){nav.tabs .in{max-width:1160px}nav.tabs .tl{gap:2px}nav.tabs .tl button{padding:0 10px}}
/* phone: Menu and all screens in one even grid of 5 columns (3 short rows), so no screen is ever hidden off the edge */
/* Menu hides or shows the screen list. Tablet and wider (iPad both ways): the list stands on the left, one screen per line */
.shell,.mcol{flex:1 1 auto;min-height:0;min-width:0;display:flex;flex-direction:column}
body.navshut nav.tabs .tl{display:none}
nav.tabs .ng,.nb[hidden]{display:none}
/* group headings open and close their screens (see navGroups); a closed group hides its screens except the one in use */
nav.tabs .tl button.gshut{display:none!important}
nav.tabs .ng{cursor:pointer;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;border-radius:8px}
nav.tabs .ng:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
nav.tabs .ng[aria-expanded=true]{background:color-mix(in srgb,var(--accent) 10%,transparent)}
nav.tabs .ng .gl::after,nav.tabs .ng .gs::after{content:" ▸"}html[dir=rtl] nav.tabs .ng .gl::after,html[dir=rtl] nav.tabs .ng .gs::after{content:" ◂"}
nav.tabs .ng[aria-expanded=true] .gl::after,nav.tabs .ng[aria-expanded=true] .gs::after,html[dir=rtl] nav.tabs .ng[aria-expanded=true] .gl::after,html[dir=rtl] nav.tabs .ng[aria-expanded=true] .gs::after{content:" ▾"}
.crumb{color:var(--muted);font-weight:400}.crumb:empty{display:none}
.nb{display:inline-block;min-width:16px;height:16px;line-height:16px;border-radius:8px;background:var(--bad);color:#fff;font:600 10px/16px var(--mono);text-align:center;margin-inline-start:6px;font-style:normal}
body.navshut nav.tabs .in{display:flex}
@media (min-width:761px){.shell{flex-direction:row}
nav.tabs{width:200px;flex:none;border-bottom:0!important;border-inline-end:1px solid var(--line);overflow-y:auto}
nav.tabs .in{max-width:none;margin:0;flex-direction:column;align-items:stretch;gap:6px;padding:8px}
nav.tabs .tl{flex-direction:column;flex-wrap:nowrap;gap:0}
nav.tabs .ng{display:flex;align-items:center;min-height:28px;margin:3px 0 0;padding:0 8px;line-height:14px;font-size:12px;font-weight:700;letter-spacing:.03em;text-transform:uppercase;color:var(--accent)}nav.tabs .ng[hidden]{display:none}nav.tabs .ng .gs{display:none}
nav.tabs .tl button{width:100%;height:26px;min-height:26px!important;padding:0 12px;border-radius:8px;font-size:14px;text-align:start;justify-content:flex-start;display:flex;align-items:center;gap:8px}nav.tabs .tl .ic{width:16px;height:16px}nav.tabs .ng{gap:6px}nav.tabs .ng .ic{width:14px;height:14px}
nav.tabs .navmenu{justify-content:flex-start;height:34px;min-height:34px!important;border-radius:8px}
/* a group with no heading (Pricing, Reports) starts with a thin line, so it does not read as part of the group above */
nav.tabs .tl button.gsep{margin-top:5px;overflow:visible}nav.tabs .tl button.gsep::before{content:"";position:absolute;inset-inline:4px;top:-3px;border-top:1px solid var(--line)}nav.tabs .tl button{position:relative}
body.navshut nav.tabs{width:auto}}
/* phone: no screen list at the top. A bar at the bottom holds three screens (owner picks them in Settings) and Menu at the right;
   Menu opens the full grouped list upward from the button. The bar slides away when the page scrolls down and back on a small scroll up */
#botbar,#botdim{display:none}
@media (max-width:760px){
body{--botP:calc(60px + env(safe-area-inset-bottom,0px));--botH:var(--botP)}body.bothide:not(.botmenu){--botH:0px}
main#view{padding-bottom:calc(8px + var(--botP))}
.sticky-save,.posswitch{bottom:var(--botH)!important;transition:bottom .28s ease}
.toast{bottom:calc(16px + var(--botH))!important}
#botbar{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:18;direction:ltr;gap:4px;height:var(--botP);padding:5px max(8px,env(safe-area-inset-left,0px)) env(safe-area-inset-bottom,0px) max(8px,env(safe-area-inset-right,0px));background:var(--surface);border-top:1px solid var(--line);box-shadow:0 -4px 16px rgba(0,0,0,.06);transition:transform .28s ease,opacity .28s ease}
body.bothide:not(.botmenu) #botbar{transform:translateY(105%);opacity:0;pointer-events:none}
#botbar button{flex:1 1 0;min-width:0;min-height:50px!important;height:50px;padding:2px 4px;border:0;border-radius:12px;background:none;box-shadow:none!important;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;font-size:11px;font-weight:600;color:var(--muted)}
#botbar button .ic{width:22px;height:22px}
#botbar button span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#botbar button[aria-current=page]{color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,transparent)}
#botbar button.botmenu{color:var(--accent-ink)!important;background:var(--accent)!important}
#botdim{display:block;position:fixed;inset:0;z-index:16;background:rgba(10,20,30,.3);animation:botfade .18s ease}#botdim[hidden]{display:none}
nav.tabs{display:none!important}
body.botmenu nav.tabs{display:block!important;position:fixed!important;z-index:17;inset:auto max(8px,env(safe-area-inset-right,0px)) calc(var(--botP) + 8px) auto;width:min(290px,calc(100vw - 16px));max-height:calc(100dvh - var(--botP) - 90px);overflow-y:auto;overscroll-behavior:contain;border:1px solid var(--line)!important;border-radius:16px;background:var(--surface);box-shadow:0 12px 40px rgba(0,0,0,.25);transform-origin:bottom right;animation:botpop .2s ease}
nav.tabs .in{display:block;padding:6px}nav.tabs .navmenu{display:none}
nav.tabs .tl{display:flex;flex-direction:column;gap:2px}
nav.tabs .tl button{width:100%;height:42px;min-height:42px!important;padding:0 12px;border-radius:10px;font-size:15px;display:flex;align-items:center;justify-content:flex-start;gap:10px;text-align:start}
nav.tabs .ng{display:flex;align-items:center;gap:10px;min-height:40px;padding:0 12px;font-size:12.5px;font-weight:700;letter-spacing:.03em;text-transform:uppercase;color:var(--accent)}nav.tabs .ng[hidden]{display:none}
nav.tabs .ng .gs{display:none}nav.tabs .ng .nb{margin-inline-start:auto}
nav.tabs .tl button.gsep{margin-top:5px;position:relative;overflow:visible}nav.tabs .tl button.gsep::before{content:"";position:absolute;inset-inline:6px;top:-3px;border-top:1px solid var(--line)}}
@keyframes botpop{from{opacity:0;transform:translateY(8px) scale(.96)}to{opacity:1;transform:none}}
@keyframes botfade{from{opacity:0}to{opacity:1}}
@media (prefers-reduced-motion:reduce){#botbar,.sticky-save,.posswitch{transition:none}body.botmenu nav.tabs,#botdim{animation:none}}
/* icons beside every screen and group name */
.ic{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
button,.btn{min-height:44px}
.row{min-height:52px}
.lineedit .lh button,.list .end button{min-height:36px}
input,select{min-height:44px}
.chips button{min-height:40px}
/* Home: quick buttons for the most common jobs */
.quickacts{display:flex;flex-wrap:wrap;gap:8px;order:-1}.quickacts button{min-height:44px;padding:0 16px;border-radius:999px;font-weight:600}
.repidx{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:12px}.repidx h3{margin:4px 2px 6px;font-size:13px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.03em}.repidx .row{min-height:44px}html[dir=rtl] .repidx .end{transform:scaleX(-1)}
/* wide screens: pages use the whole width beside the screen list (very wide screens stop at 1600px so lines stay readable); the top bar spans edge to edge */
@media (min-width:1000px){.wrap{max-width:1600px}header.top .in,#staffBar .in2{max-width:none}.sheet .panel{max-width:900px}}
#printArea{display:none}
.tabsale{display:flex;gap:8px;overflow-x:auto;padding-bottom:2px;scrollbar-width:none}.tabsale::-webkit-scrollbar{display:none}
.tabsale button{flex:0 0 auto;display:grid;gap:2px;text-align:start;min-width:120px;padding:8px 14px;border-radius:12px;background:var(--surface)}
.tabsale button span:last-child{font-size:12px;font-weight:500;color:var(--muted)}
.tabsale button[aria-selected="true"]{background:linear-gradient(120deg,var(--accent),var(--accent2));border-color:var(--accent);color:var(--accent-ink)}
.tabsale button[aria-selected="true"] span:last-child{color:inherit;opacity:.85}
.tabsale button.add{min-width:auto;align-content:center;border-style:dashed;color:var(--accent)}
.kbdhint{margin:0;font-size:12px}@media (hover:none),(max-width:700px){.kbdhint{display:none}}
/* Sell is the till (POS). Phone: inputs (open sales, search, quick buttons, payment) on top, the invoice under them.
   Tablet and computer: the invoice on the left, the inputs on the right, in both languages (the owner's layout). */
:root{--inv:#d6e2ee;--inv-line:#b9cadb}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--inv:#1f3048;--inv-line:#33496a}}
:root[data-theme="dark"]{--inv:#1f3048;--inv-line:#33496a}
.pos{display:grid;gap:14px;align-items:start}
.posin,.posbill{min-width:0}
.posbill{background:var(--inv);border:1px solid var(--inv-line);border-radius:16px;padding:12px}
.posbill .list,.posbill .sum{background:transparent;border-color:var(--inv-line)}
.posbill .lineedit{background:transparent;border:0;border-top:1px solid var(--inv-line);border-radius:0}.posbill .list > .lineedit:first-child{border-top:0}
.posbill .billsum .r.big{font-size:20px}
.paybox .err:empty{display:none}.discrow{display:flex;gap:8px;align-items:end}.discrow label{flex:1;min-width:0}.discrow .chips{flex-wrap:nowrap;gap:4px}.discrow .chips button{min-height:44px;min-width:52px}#xDiscIqd{margin:-4px 0 0}.paybox .paykind button{flex:1 1 0;min-width:0}.paybox .paykind button[aria-pressed="true"]{background:linear-gradient(120deg,var(--accent),var(--accent2));border-color:var(--accent);color:var(--accent-ink)}
/* phone: only one part shows; the switch at the bottom changes it */
.posswitch{position:sticky;bottom:0;z-index:4;display:grid;direction:ltr;grid-template-columns:1fr 1fr;gap:6px;padding:6px;margin-top:-4px;background:var(--surface);border:1px solid var(--line);border-radius:14px;box-shadow:0 -4px 16px rgba(16,36,61,.10)}
html[dir=rtl] .posswitch button{direction:rtl}
.posswitch button{min-height:48px;border-radius:10px;font-weight:600;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:4px;border:0;background:transparent;color:var(--muted)}
.posswitch button .num{font-size:12.5px;font-weight:600}
.posswitch button[aria-selected="true"]{background:linear-gradient(120deg,var(--accent),var(--accent2));color:var(--accent-ink)}
@media (max-width:760px){.pos[data-pane="in"] .posbill,.pos[data-pane="bill"] .posin{display:none}}
@media (min-width:761px){body.on-sell .wrap{max-width:none}
  .posswitch{display:none}
  .pos{grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);grid-template-areas:"bill in"}
  html[dir=rtl] .pos{grid-template-areas:"in bill"}
  .posin{grid-area:in}.posbill{grid-area:bill;position:sticky;top:0}}
/* quick buttons: square, in rows that always fit the inputs side (4 across; 3 on a very narrow side, 6 on a wide one so they stay small) */
.posin{container-type:inline-size}
.scanbox{position:relative;flex:1;min-width:0;display:block}.scanbox input{width:100%;padding-inline-start:62px}.scanbox .scanico{position:absolute;inset-inline-start:10px;top:50%;transform:translateY(-50%);color:var(--fg);pointer-events:none}
.quick{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
@container (max-width:300px){.quick{grid-template-columns:repeat(3,minmax(0,1fr))}}
@container (min-width:520px){.quick{grid-template-columns:repeat(6,minmax(0,1fr))}.quick button b{font-size:clamp(11px,2.5cqi,15px)}}
.quick button{aspect-ratio:1;min-height:0;display:flex;flex-direction:column;justify-content:space-between;gap:2px;text-align:start;padding:8px;border-radius:12px;font-weight:500;background:var(--surface);border:1px solid var(--line);box-shadow:inset 0 -3px 0 var(--accent2);overflow:hidden}
.quick button b{font-size:clamp(11px,3.6cqi,15px);line-height:1.2;overflow-wrap:break-word;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.quick button .qs{font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.quick button .num{font-size:clamp(12px,3.2cqi,14px);color:var(--fg);font-weight:600}
.quick button.pin{box-shadow:inset 0 -3px 0 var(--accent)}.quick button.out{opacity:.55;box-shadow:inset 0 -3px 0 var(--bad)}
.quick button .pill{align-self:flex-start}
/* ⚡ fast-moving item (sold on 10+ of the last 30 days) */
.quick button{position:relative}.quick button.fast{box-shadow:inset 0 -3px 0 var(--accent2),inset 0 0 0 1px color-mix(in srgb,var(--accent2) 45%,transparent)}.quick button.pin.fast{box-shadow:inset 0 -3px 0 var(--accent),inset 0 0 0 1px color-mix(in srgb,var(--accent2) 45%,transparent)}.quick button.out.fast{box-shadow:inset 0 -3px 0 var(--bad)}.quick button .qf{position:absolute;top:3px;inset-inline-end:4px;font-style:normal;font-size:11px;line-height:1}.quick button.fast b{padding-inline-end:11px}
/* phones hide the small line, except when it names the unit one tap sells (strip, tablet) */
@media (max-width:760px){.quick button .qs.qu{display:block;font-size:9.5px;line-height:1.1}}
.quick button.ph{position:relative;padding:0;justify-content:flex-end}.quick button .qph{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.quick button.ph b,.quick button.ph .num,.quick button.ph .pill{position:relative;margin:0 6px;padding:0 4px;border-radius:4px;background:color-mix(in srgb,var(--surface) 85%,transparent);align-self:flex-start}.quick button.ph .num{margin-bottom:6px}.quick button.ph .qs{display:none}
/* phone: smaller squares, 5 across, name and price only */
@media (max-width:760px){.quick{grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}.quick button{padding:5px;border-radius:10px}.quick button b{font-size:10.5px;line-height:1.15}.quick button .qs{display:none}.quick button .num{font-size:11px}
  .quick button.ph b{display:none}.quick button.ph .num{margin:0 3px 3px;font-size:10.5px}}
.photorow{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.photorow label{flex:1;min-width:180px}.phbox{flex:none;width:56px;height:56px;border-radius:10px;background:var(--sunk);overflow:hidden}.phbox img{width:100%;height:100%;object-fit:cover}.phbox:empty{display:none}
.stepper{display:flex;gap:6px;align-items:stretch}.stepper button{min-width:52px;font-size:22px;line-height:1;padding:0}.stepper input{flex:1;text-align:center;font-size:18px;min-width:0}.stepper select{width:auto;flex:none}
table.prt tr.chg td{background:color-mix(in srgb,var(--accent2) 10%,transparent)}table.prt input{min-height:40px}
@media (max-width:640px){table.prt{min-width:0}table.prt thead{display:none}table.prt tr{display:grid;grid-template-columns:36px repeat(2,minmax(0,1fr));gap:4px 10px;padding:10px 12px;border-top:1px solid var(--line)}table.prt td{border:0;padding:0;text-align:start}table.prt td.ck{grid-row:span 3;padding-top:2px}table.prt td.nm{grid-column:2/-1}table.prt td[data-l]::before{content:attr(data-l);display:block;font-size:11.5px;color:var(--muted);font-family:var(--sans)}table.prt td input{width:100%!important;text-align:start!important}}
.sticky-save{position:sticky;bottom:calc(64px + env(safe-area-inset-bottom,0px));z-index:4;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;background:var(--surface);border:1px solid var(--accent);border-radius:12px;padding:10px 14px;box-shadow:0 6px 20px rgba(0,0,0,.12)}
#ownerPin,#pinReset{position:fixed;inset:0;z-index:60;background:rgba(10,20,30,.55);display:flex;align-items:center;justify-content:center;padding:max(16px,env(safe-area-inset-top,0px)) 16px max(16px,env(safe-area-inset-bottom,0px));overflow:auto}
#lockScreen{position:fixed;inset:0;z-index:50;background:linear-gradient(160deg,var(--accent),var(--accent2));display:flex;align-items:center;justify-content:center;padding:max(16px,env(safe-area-inset-top,0px)) 16px max(16px,env(safe-area-inset-bottom,0px));overflow:auto}
.lockin{background:var(--surface);color:var(--fg);border-radius:18px;padding:20px;width:100%;max-width:380px;display:grid;gap:14px;box-shadow:0 20px 60px rgba(0,0,0,.25)}
.lockhead{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:baseline}.lockhead .ar{color:var(--accent2)}.lockhead .num{width:100%;color:var(--muted);font-size:13px}
.lockstaff{display:grid;gap:8px}.lockstaff button{display:grid;gap:2px;text-align:start;padding:14px 16px;min-height:64px;font-size:16px}.lockstaff span{font-size:12.5px;color:var(--muted);font-weight:500}
.pindots{display:flex;gap:10px;justify-content:center}.pindots span{width:14px;height:14px;border-radius:50%;border:2px solid var(--accent)}.pindots span.on{background:var(--accent)}
.pinpad{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.pinpad button{min-height:64px;font-size:24px;border-radius:14px}
#boot{position:fixed;inset:0;z-index:100;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:var(--bg);transition:opacity .3s ease}
#boot.out{opacity:0;pointer-events:none}
#boot .ring{position:relative;width:132px;height:132px;display:grid;place-items:center}#boot .ring svg{position:absolute;inset:0}
#boot b{font-size:28px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--fg)}#boot .bn{font-size:14px;color:var(--muted)}#boot .ar{color:var(--accent2)}
.formula{display:grid;gap:2px;font-family:var(--mono);font-size:12.5px;background:var(--sunk);border-radius:8px;padding:8px 10px}
#view.enter > *,#view.enter .kpi,#view.enter .list > *{animation:none!important}
/* pop-up windows: always in the middle of the screen, inside scrolls, nothing moves when you choose something */
.sheet{align-items:center!important;padding:max(12px,env(safe-area-inset-top,0px)) 12px max(12px,env(safe-area-inset-bottom,0px))}
.sheet .panel{border-radius:16px!important;max-height:min(88vh,88dvh)!important;width:100%;overscroll-behavior:contain;padding-bottom:16px!important;box-shadow:0 20px 60px rgba(0,0,0,.25)}
.sheet .panel{animation:popin .2s cubic-bezier(.2,.8,.2,1)!important}@keyframes popin{from{transform:scale(.97);opacity:0}to{transform:none;opacity:1}}
.sheet.stay,.sheet.stay .panel,.sheet.stay .pb > *{animation:none!important}
.permgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:4px 12px}body.no-newinv #addBtn,body.no-newinv #scanBtn{display:none!important}

/* top bar */
header.top{background:var(--surface);box-shadow:0 1px 0 var(--line),0 4px 14px rgba(16,36,61,.06)}
header.top .in{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-block:10px}
.brand{display:flex;align-items:center;gap:10px;min-width:0}
.logo{flex:none;width:30px;height:30px;border-radius:9px;display:grid;place-items:center;color:var(--accent);border:1.5px solid var(--accent2);background:none}
.bt{display:grid;gap:1px;min-width:0}
.bn{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bn .ar{color:var(--accent2)}
.scr{display:flex;align-items:center;gap:7px;font-size:18px;font-weight:600;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#saveDot{position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top,0px) + 56px);z-index:40;font-size:12.5px;font-weight:600;padding:4px 12px;border-radius:999px;background:var(--surface);color:var(--muted);border:1px solid var(--line);box-shadow:0 4px 14px rgba(16,36,61,.14);white-space:nowrap;max-width:calc(100vw - 32px);overflow:hidden;text-overflow:ellipsis;pointer-events:none}#saveDot.good{background:var(--good-bg);color:var(--good)}#saveDot.bad{background:var(--bad-bg);color:var(--bad);cursor:pointer;pointer-events:auto}#saveDot.wait{background:var(--warn-bg);color:var(--warn)}
.netdot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--good);box-shadow:0 0 0 3px var(--good-bg)}.netdot.off{background:var(--muted);box-shadow:0 0 0 3px var(--sunk)}
header.top .actions{display:flex;gap:6px;flex-wrap:nowrap;flex:none}
#fsBtn{width:40px;padding:0;justify-content:center}#fsBtn svg{width:18px;height:18px}
/* phones: no room in the top bar, so full screen is in Settings > Screen (and turns on by itself in the installed app) */
@media (max-width:560px){#fsBtn{display:none!important}}
.hbtn{min-height:40px!important;height:40px;padding:0 12px;border-radius:10px;font-size:14px;font-weight:600;white-space:nowrap;display:inline-flex;align-items:center;gap:6px;background:var(--surface);border:1px solid var(--line)}
.hbtn.primary{background:var(--accent2);border-color:var(--accent2);color:#fff}
.row .s.bad{color:var(--bad)}
#staffBar:empty{display:none}
#staffBar{background:var(--sunk);border-top:1px solid var(--line)}
#staffBar .in2{max-width:1000px;margin:0 auto;display:flex;align-items:center;gap:10px;padding:6px max(16px,env(safe-area-inset-left,0px));font-size:13px}
#staffBar .who{display:flex;align-items:center;gap:8px;min-width:0;flex:1}
#staffBar .av{flex:none;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:700;color:#fff;background:linear-gradient(135deg,var(--accent),var(--accent2))}
#staffBar .who span.t{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--muted)}
#staffBar .who b{color:var(--fg)}
#staffBar .clock{color:var(--muted);white-space:nowrap}
#staffBar .actions{display:flex;gap:6px}#staffBar button{min-height:32px!important;height:32px;padding:0 10px;font-size:13px;border-radius:8px}
@media (max-width:560px){header.top .in{gap:8px;padding-block:8px}.logo{width:28px;height:28px}.scr{font-size:16px}.hbtn{padding:0 10px}#addBtn{font-size:0;width:40px;padding:0;justify-content:center}#addBtn::before{content:"+";font-size:22px;font-weight:500}#staffBar .clock{display:none}}
@media (max-width:360px){.bn{display:none}}
.paybtn{padding:16px!important;font-size:17px}
/* stock from a PDF or photo: the supplier's invoice stays in view while the lines are typed (top on a phone, left on a wide screen) */
.invdoc{position:sticky;z-index:1;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:8px 10px;display:grid;gap:8px;box-shadow:0 6px 16px rgba(0,0,0,.08)}
.invdoc.none{position:static;box-shadow:none}.invdoc .dh{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px}.invdoc .dh .note{flex-basis:100%}
.invdoc .pages,.invdoc .tools{display:flex;gap:4px;flex-wrap:wrap}.invdoc .tools{margin-inline-start:auto}
.invdoc .dh button{min-height:32px!important;height:32px;padding:0 10px;font-size:13px;border-radius:8px}.invdoc .pages button.on{background:var(--accent);color:#fff;border-color:var(--accent)}
.invdoc .dv{max-height:34vh;overflow:auto;background:#fff;border-radius:8px;border:1px solid var(--line);overscroll-behavior:contain}
.invdoc .dv img{display:block;width:calc(var(--z,1) * 100%);max-width:none}.invdoc .dv iframe,.invdocs iframe{display:block;width:100%;height:34vh;border:0;background:#fff}
.invdoc .actions.small button{min-height:32px!important;height:32px;padding:0 10px;font-size:13px;border-radius:8px}
.invdoc.min .dv,.invdoc.min > .actions{display:none}.pb:has(#invReview) > .invdoc{position:static;box-shadow:none}
@media (max-width:999px){.invdoc .dv{max-height:24vh}.invdoc .dv iframe{height:24vh}}.invdocs .dv{margin-top:8px}.invdocs img.photo{max-width:100%}
.rvhide{display:none!important}.rvlist{display:grid;gap:8px}.rvline{border:1px solid var(--line);border-radius:10px;padding:8px 10px;display:grid;gap:4px;background:var(--surface)}
.rvline .r{display:flex;justify-content:space-between;gap:10px;align-items:baseline}.rvline.flag{border-color:var(--warn)}.rvflag{font-size:13px;color:var(--warn);display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.rvflag button{min-height:30px!important;height:30px;padding:0 10px;font-size:13px}
@media (min-width:1000px){.sheet .panel.withdoc{max-width:1400px!important}.panel.withdoc .pb{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start}.panel.withdoc .pb > *{grid-column:2}
  .panel.withdoc .pb > .invdoc{grid-column:1;grid-row:1 / span var(--rows,1)}.panel.withdoc .invdoc .dv{max-height:calc(min(88vh,88dvh) - 190px)}.panel.withdoc .invdoc .dv iframe{height:calc(min(88vh,88dvh) - 200px)}}
@media print{body{padding:0!important;background:#fff}body > *:not(#printArea){display:none!important}#printArea{display:block!important}#printArea #receipt{width:72mm;max-width:72mm!important;margin:0!important;padding:0!important}#printArea[data-paper="58"] #receipt{width:48mm;max-width:48mm!important;font-size:11px!important}@page{margin:0}}
</style>"""
HEAD_OLD = re.search(r'<header class="top">.*?</header>', base, re.S).group(0)
HEAD_NEW = """<div id="boot" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
  <div class="ring"><svg viewBox="0 0 120 120" width="132" height="132" aria-hidden="true"><defs><linearGradient id="bootG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:var(--accent2)"/></linearGradient></defs>
    <circle cx="60" cy="60" r="52" fill="none" stroke="var(--line)" stroke-width="8"/><circle id="bootArc" cx="60" cy="60" r="52" fill="none" stroke="url(#bootG)" stroke-width="8" stroke-linecap="round" stroke-dasharray="326.73" stroke-dashoffset="326.73" transform="rotate(-90 60 60)"/></svg>
    <b id="bootPct">0%</b></div>
  <span class="bn">Raihana Pharmacy <span class="ar">صيدلية ريحانة</span></span>
</div>
<script>
/* loading screen: the ring moves smoothly toward how much has loaded, then fades out once everything is ready */
window.BOOT = (function(){
  let shown = 0, target = 8, done = false, raf = 0; const C = 326.73, t0 = Date.now();
  const arc = document.getElementById("bootArc"), pct = document.getElementById("bootPct"), el = document.getElementById("boot");
  function draw(){ shown += (target - shown) * 0.18 + (shown < target ? 0.4 : 0); if (shown > target) shown = target;
    arc.setAttribute("stroke-dashoffset", (C * (1 - shown / 100)).toFixed(2)); const n = Math.round(shown); pct.textContent = n + "%"; el.setAttribute("aria-valuenow", n);
    if (shown < target) raf = requestAnimationFrame(draw); else if (done){ el.classList.add("out"); setTimeout(() => el.remove(), 320); } else raf = 0; }
  const go = () => { if (!raf) raf = requestAnimationFrame(draw); };
  setTimeout(() => { if (!done) api.finish(); }, 12000); // never block the app if something is slow
  const api = { set(p){ if (done) return; target = Math.max(target, Math.min(99, p)); go(); }, finish(){ if (done) return; done = true; target = 100; go(); }, get done(){ return done; }, ms: () => Date.now() - t0 };
  const creep = setInterval(() => { if (done) return clearInterval(creep); if (target < 45) api.set(target + 1); }, 90); // keeps moving while the first files download
  go(); return api;
})();
</script>
<header class="top"><div class="in">
  <div class="brand">
    <span class="logo" aria-hidden="true"><svg viewBox="0 0 24 24" width="17" height="17"><path d="M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg></span>
    <div class="bt"><span class="bn">Raihana Pharmacy <span class="ar">صيدلية ريحانة</span></span><span class="scr"><span id="netDot" class="netdot" aria-hidden="true"></span><span id="scrTitle">Home</span></span><small id="sub" hidden></small></div>
  </div>
  <div class="actions">
    <button id="scanBtn" class="hbtn primary" type="button" hidden>Scan invoice</button>
    <button id="addBtn" class="hbtn" type="button">+ Invoice</button>
    <button id="fsBtn" class="hbtn" type="button" hidden aria-label="Full screen" title="Full screen" data-xfs="1"></button>
    <button id="langBtn" class="hbtn" type="button" aria-label="Switch language">عربي</button>
  </div>
  <input type="file" id="photoIn" accept="image/jpeg,image/png,image/webp" hidden>
</div></header>
<div id="saveDot" role="status" aria-live="polite" hidden></div>"""
for _id in ('scanBtn','addBtn','langBtn','photoIn','sub'):
    if f'id="{_id}"' not in HEAD_OLD: sys.exit("header id missing in base: " + _id)
rep(HEAD_OLD, ERP_CSS + "\n" + HEAD_NEW + "\n" + nav)
rep('<div class="toast" id="toast" hidden></div>', '<div class="toast" id="toast" hidden></div>\n<div id="printArea"></div>')
rep('<script src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"></script>',
    '<script>\n' + shim + '\n</script>\n<script defer src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"></script>')  # Excel library loads in the background so the app opens fast
rep("<script>\n// motion:", "<script>\n" + erp + "\n</script>\n<script>\n// motion:")

dist = os.path.join(HERE, "..", "dist"); os.makedirs(os.path.join(dist, "app"), exist_ok=True)
open(os.path.join(dist, "erp-artifact.html"), "w", encoding="utf-8").write(base)

head = """<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#1557b0"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon-192.png"><link rel="apple-touch-icon" href="icon-192.png">
<style>:root{color-scheme:light;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);background:linear-gradient(#1557b0 0 50%,#fff 50% 100%)}@media (prefers-color-scheme:dark){:root{background:linear-gradient(#1557b0 0 50%,#121e2d 50% 100%)}}body{margin:0;font:14px -apple-system,BlinkMacSystemFont,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style>
</head><body>
"""
open(os.path.join(dist, "app", "index.html"), "w", encoding="utf-8").write(head + base + "\n</body></html>")
json.dump({"name":"Raihana Pharmacy ERP","short_name":"Raihana","start_url":"./","scope":"./","display":"standalone","background_color":"#edf3f8","theme_color":"#1557b0",
           "icons":[{"src":"icon-192.png","sizes":"192x192","type":"image/png"},{"src":"icon-512.png","sizes":"512x512","type":"image/png","purpose":"any maskable"}]},
          open(os.path.join(dist, "app", "manifest.webmanifest"), "w"), ensure_ascii=False)
shutil.copy(os.path.join(HERE, "sw.js"), os.path.join(dist, "app", "sw.js"))
shutil.copy(os.path.join(HERE, "supabase-setup.sql"), os.path.join(dist, "supabase-setup.sql"))
for size in (192, 512):
    im = Image.new("RGB", (size, size)); d = ImageDraw.Draw(im)
    for y in range(size):
        t = y / size; d.line([(0, y), (size, y)], fill=(int(21 + (11-21)*t), int(87 + (130-87)*t), int(176 + (144-176)*t)))
    w = size * 0.12; c = size / 2; L = size * 0.30
    d.rounded_rectangle([c - w, c - L, c + w, c + L], radius=int(w*0.4), fill="white")
    d.rounded_rectangle([c - L, c - w, c + L, c + w], radius=int(w*0.4), fill="white")
    im.save(os.path.join(dist, "app", f"icon-{size}.png"))
if "--site" in sys.argv:  # the icons stay as they are once the site has them, so their bytes don't change on every build
    root = os.path.join(HERE, "..")
    for f in ("index.html", "sw.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"):
        if f.startswith("icon") and os.path.exists(os.path.join(root, f)): continue
        shutil.copy(os.path.join(dist, "app", f), os.path.join(root, f))
print("built", len(base), "bytes")
