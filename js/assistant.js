/* "Ask Mr. Right" — ERP assistant. Answers questions from LIVE database data (stock, sales, reorder points, MRP,
   suppliers, production, finance), explains ERP/MRP terms, and gives step-by-step how-tos.
   Runs entirely in the browser on top of the same secure queries the pages use: no API key, no cost. */
(function () {
  'use strict';
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9%&.\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  const has = (t, ...words) => words.some((w) => new RegExp('\\b' + w + '\\b').test(t));
  let A, F, E; // App, fmt, esc (set on mount)

  // ---------- entity detection ----------
  function findItem(t) {
    const items = (A.refs.items || []).slice().sort((a, b) => b.name.length - a.name.length);
    const bc = t.match(/\b(1235\d|200\d\d)\b/); if (bc) { const i = A.refs.byBarcode[bc[1]]; if (i) return i; }
    for (const i of items) { const n = norm(i.name); if (t.includes(n)) return i; }
    for (const i of items) { const first = norm(i.name).split(' ')[0]; if (first.length > 3 && new RegExp('\\b' + first + '\\b').test(t) && i.item_type !== 'component') return i; }
    for (const i of items) { const first = norm(i.name).split(' ')[0]; if (first.length > 4 && new RegExp('\\b' + first + '\\b').test(t)) return i; }
    if (/\bwright\b/.test(t)) return items.find((i) => i.barcode === '12351');
    if (/\bvariety\b|\b12 ?pack\b/.test(t)) return items.find((i) => i.barcode === '12350');
    return null;
  }
  function findLoc(t) {
    return (A.refs.locations || []).find((l) => t.includes(norm(l.city)) || new RegExp('\\b' + l.code.toLowerCase() + '\\b').test(t)) || null;
  }
  function findSupplier(t) { return (A.refs.suppliers || []).find((s) => t.includes(norm(s.name).split(' ')[0])); }
  const today = () => A.today();

  // ---------- answers ----------
  const table = (head, rows) => `<table class="t compact" style="margin-top:6px"><thead><tr>${head.map((h, i) => `<th class="${i ? 'num' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i ? 'num' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const link = (href, label) => `<a href="${href}">${label} →</a>`;

  async function stock(item, loc) {
    if (A.profile.role === 'customer') {
      const rows = (await A.rpc('portal_catalog', {}, { quiet: true })).filter((r) => r.item_id === item.id && (!loc || r.location_id === loc.id));
      if (!rows.length) return `I couldn't find ${E(item.name)} in the catalog.`;
      return `<b>${E(item.name)}</b> available right now:` + table(['Location', 'Available'], rows.map((r) => [E(r.location_name), r.available > 0 ? F.num(r.available) : `out · back ${F.short(r.est_date)}`]));
    }
    const rows = await A.select('v_inventory', (q) => { q = q.eq('item_id', item.id); return loc ? q.eq('location_id', loc.id) : q; }, { quiet: true });
    const tot = rows.reduce((s, r) => s + Number(r.on_hand), 0);
    return `<b>${E(item.name)}</b>${loc ? ' at ' + E(loc.name) : ''}: <b>${F.num(tot, tot % 1 ? 1 : 0)} ${E(item.uom)}</b> on hand.` +
      table(['Location', 'On hand', 'Available', 'On order'], rows.map((r) => [E(r.location_name), F.num(r.on_hand, 1), r.available > 0 ? F.num(r.available, 1) : `<span class="late">${F.num(r.available, 0)}</span>`, F.num(r.on_order)])) +
      (rows.some((r) => r.available <= 0) ? `<div class="small muted">Out at: ${rows.filter((r) => r.available <= 0).map((r) => `${E(r.location_code)} (back ${F.short(r.est_date)}, ${E(r.est_source)})`).join('; ')}</div>` : '') + `<div class="small">${link('inventory.html', 'Inventory')}</div>`;
  }
  async function planning(item) {
    const [p] = await A.select('v_item_planning', (q) => q.eq('item_id', item.id), { quiet: true });
    if (!p) return `No planning data for ${E(item.name)}.`;
    if (p.avg_daily <= 0) return `${E(item.name)} has no sales history yet, so EOQ and reorder point are 0. They'll appear once it sells.`;
    return `<b>${E(p.name)}</b> ordering rules:<div class="formula" style="margin-top:6px">d = ${F.num(p.avg_daily, 1)} ${E(p.uom)}/day · L = ${p.lead_time_days} d<br>
      ROP = d×L + SS = ${F.num(p.avg_daily, 1)}×${p.lead_time_days} + ${F.num(p.safety_stock)} = <b>${F.num(p.reorder_point)}</b><br>
      EOQ = √(2×${F.num(p.annual_demand)}×${p.ordering_cost} ÷ ${F.num(p.holding_cost_unit, 4)}) = <b>${F.num(p.eoq)}</b><br>
      Position ${F.num(p.inventory_position)} → ${p.below_rop ? `<b class="late">below ROP: order ${F.num(p.suggested_qty)} now</b>` : `order by <b>${F.date(p.order_by_date)}</b>`}</div><div class="small">${link('planning.html', 'Reorder Planning')}</div>`;
  }
  async function lowStock() {
    const rows = await A.select('v_item_planning', (q) => q.eq('below_rop', true).order('order_by_date'), { quiet: true });
    if (!rows.length) return 'Nothing is below its reorder point right now. 🌴';
    return `<b>${rows.length} items</b> are at or below their reorder point:` + table(['Item', 'Order qty', 'Order by'], rows.map((p) => [E(p.name), F.num(p.suggested_qty), F.short(p.order_by_date)])) + `<div class="small">${link('planning.html', 'Create the POs on Reorder Planning')}</div>`;
  }
  function range(t) {
    const d = today();
    if (has(t, 'yesterday')) return [A.addDays(d, -1), A.addDays(d, -1), 'yesterday'];
    if (has(t, 'week') || /7 days/.test(t)) return [A.addDays(d, -6), d, 'the last 7 days'];
    if (has(t, 'month') || /30 days/.test(t)) return [A.addDays(d, -29), d, 'the last 30 days'];
    if (has(t, 'year', 'ytd')) return [d.slice(0, 4) + '-01-01', d, 'year to date'];
    if (has(t, 'quarter') || /90 days/.test(t)) return [A.addDays(d, -89), d, 'the last 90 days'];
    return [d, d, 'today'];
  }
  async function sales(t) {
    const [s, e, label] = range(t);
    const rows = await A.rpc('sales_summary', { p_start: s, p_end: e, p_location: (findLoc(t) || {}).id || null }, { quiet: true });
    const ns = rows.reduce((a, r) => a + Number(r.net_sales), 0), u = rows.reduce((a, r) => a + Number(r.units), 0), o = rows.reduce((a, r) => a + Number(r.orders), 0);
    const loc = findLoc(t);
    return `Net sales ${label}${loc ? ' at ' + E(loc.name) : ''}: <b>${F.money(ns)}</b> from ${F.num(o)} orders (${F.num(u)} units).<div class="small">${link('reports.html', 'Manager Reports')}</div>`;
  }
  async function topSellers(t) {
    const [s, e, label] = range(has(t, 'today') ? t : t + ' month');
    const rows = await A.rpc('top_sellers', { p_start: s, p_end: e, p_limit: 5 }, { quiet: true });
    return `Top sellers, ${label}:` + table(['Item', 'Units', 'Net sales'], rows.map((r) => [E(r.item_name), F.num(r.units), F.money(r.net_sales, 0)]));
  }
  async function pnl(t) {
    const [s, e, label] = range(has(t, 'today', 'yesterday', 'week', 'year', 'quarter') ? t : t + ' month');
    try {
      const p = await A.rpc('pnl', { p_start: s, p_end: e }, { quiet: true });
      return `P&L for ${label}:` + table(['', 'Amount'], [['Gross sales', F.money(p.gross_sales)], ['− Discounts', F.money(p.discounts)], ['− Returns', F.money(p.returns)], ['<b>Net sales</b>', `<b>${F.money(p.net_sales)}</b>`], ['− COGS', F.money(p.cogs)], ['<b>Gross margin</b>', `<b>${F.money(p.gross_margin)} (${F.pct(p.gross_margin_pct)})</b>`]]) + `<div class="small">${link('financials.html', 'Financials')}</div>`;
    } catch (e) { return 'Financial statements are for managers only. Sign in as a manager to see the P&L.'; }
  }
  async function latePOs() {
    const rows = await A.select('v_po_summary', (q) => q.in('status', ['sent', 'partial']).order('expected_date'), { quiet: true });
    const late = rows.filter((r) => r.is_late_open);
    return `${rows.length} open purchase orders; <b>${late.length} late</b>.` + (late.length ? table(['PO', 'Supplier', 'Days late'], late.map((r) => [E(r.po_number), E(r.supplier_name), A.daysBetween(r.expected_date, today())])) : '') + `<div class="small">${link('purchasing.html', 'Purchase Orders')}</div>`;
  }
  async function suppliers(t) {
    const rows = await A.select('v_supplier_scorecard', (q) => q.order('score'), { quiet: true });
    const s = findSupplier(t);
    const list = s ? rows.filter((r) => r.supplier_id === s.id) : rows;
    return (s ? '' : `Supplier ratings (worst first). <b>${E(rows[0].name)}</b> is the weakest.`) + table(['Supplier', 'On-time', 'Fill', 'Lead act/quoted', 'Rating'],
      list.map((r) => [E(r.name), F.pct(r.on_time_pct, 0), F.pct(r.fill_rate_pct), `${F.num(r.avg_actual_lead_days, 1)}/${r.quoted_lead_days} d`, A.badge(r.rating)])) + `<div class="small">${link('suppliers.html', 'Scorecard')}</div>`;
  }
  async function mrp() {
    const rows = await A.rpc('mrp_plan', { p_net_parents: false, p_lot: 'LFL' }, { quiet: true });
    const by = {}; rows.filter((r) => r.item_type === 'component' && Number(r.planned_qty) > 0).forEach((r) => { (by[r.item_name] = by[r.item_name] || { q: 0, ob: r.order_by, u: r.uom }); by[r.item_name].q += Number(r.planned_qty); if (r.order_by < by[r.item_name].ob) by[r.item_name].ob = r.order_by; });
    const list = Object.entries(by);
    if (!list.length) return 'MRP shows no net requirements: stock plus open POs cover all open sales orders for the next 4 weeks.';
    return `MRP says buy <b>${list.length} components</b> in the next 4 weeks:` + table(['Component', 'Qty', 'Order by'], list.map(([n, v]) => [E(n), `${F.num(v.q, v.q < 100 ? 1 : 0)} ${E(v.u)}`, `<span class="${v.ob < today() ? 'late' : ''}">${F.short(v.ob)}</span>`])) + `<div class="small">${link('mrp.html', 'Open MRP to create the POs')}</div>`;
  }
  async function orders() {
    const rows = await A.select('v_sales_orders', (q) => q.in('status', ['placed', 'backordered']).order('requested_date'), { quiet: true });
    const bo = rows.filter((r) => r.status === 'backordered');
    return `<b>${rows.length}</b> open sales orders worth ${F.money(rows.reduce((s, r) => s + Number(r.total), 0), 0)}; <b>${bo.length}</b> backordered.` + table(['Order', 'Customer', 'Due'], rows.slice(0, 6).map((r) => [E(r.so_number), E(r.customer_name || ''), F.short(r.requested_date)])) + `<div class="small">${link('sales-orders.html', 'Sales Orders')}</div>`;
  }
  async function turnover() {
    const v = await A.rpc('inventory_turnover', { p_start: A.addDays(today(), -89), p_end: today() }, { quiet: true });
    return `Inventory value <b>${F.money(v.inventory_value, 0)}</b> (finished goods ${F.money(v.fg_value, 0)}, components ${F.money(v.component_value, 0)}). Turnover <b>${v.turnover}×</b> a year ≈ ${v.days_on_hand} days of inventory.`;
  }
  async function production() {
    const r = await A.rpc('production_report', { p_start: A.addDays(today(), -30), p_end: today() }, { quiet: true });
    return `Production, last 30 days: ${r.orders_completed} orders, yield <b>${F.pct(r.yield_pct, 2)}</b>, first-pass ${F.pct(r.first_pass_yield_pct, 2)}, scrap rate <b>${F.pct(r.scrap_rate_pct, 2)}</b>, avg cycle ${r.avg_cycle_hours} h, on-time ${F.pct(r.on_time_pct)}.<div class="small">${link('production.html', 'Production report')}</div>`;
  }
  async function dashboard() {
    const k = await A.rpc('dashboard_kpis', {}, { quiet: true });
    return `Today: <b>${F.money(k.today_sales)}</b> sales (${k.today_orders} orders) · 30-day margin ${F.pct(k.margin_30d_pct)} · ${k.stockouts} stockouts · ${k.below_rop} below reorder point · ${k.late_pos} late POs · ${k.open_sos} open orders.` +
      (k.alerts.length ? `<div style="margin-top:6px"><b>Top alerts</b><ul style="margin:4px 0;padding-left:18px">${k.alerts.slice(0, 4).map((a) => `<li>${E(a.msg)}</li>`).join('')}</ul></div>` : '');
  }
  function howTo(t) {
    let best = null, score = 0;
    (window.HELP_TOPICS || []).forEach((h) => {
      const hay = norm(h.title + ' ' + h.keys); let s = 0;
      t.split(' ').filter((w) => w.length > 2 && !['how', 'the', 'can', 'and', 'for', 'what', 'where', 'you', 'does', 'into'].includes(w)).forEach((w) => { if (hay.includes(w)) s += w.length > 4 ? 2 : 1; });
      if (s > score) { score = s; best = h; }
    });
    if (!best || score < 2) return null;
    return `<b>${E(best.title)}</b><ol style="margin:6px 0;padding-left:18px">${best.steps.map((s) => `<li>${E(s)}</li>`).join('')}</ol><div class="small">${link(best.page, 'Go there')} · ${link('help.html#h-' + best.id, 'How-To Guide')}</div>`;
  }
  function glossary(t) {
    const keys = Object.keys(window.GLOSSARY || {}).sort((a, b) => b.length - a.length);
    const k = keys.find((k) => new RegExp('\\b' + k.replace(/ /g, '\\s?') + '\\b').test(t));
    if (!k) return null;
    const [title, def] = GLOSSARY[k]; return `<b>${E(title)}</b><br>${E(def)}`;
  }

  // ---------- router ----------
  async function answer(raw) {
    const t = norm(raw);
    if (!t) return 'Ask me anything about the ERP.';
    if (/^(hi|hello|hey|aloha|yo)\b/.test(t) || has(t, 'help') && t.split(' ').length <= 2) return intro();
    if (has(t, 'secret', 'hidden') || /wright/.test(t) && has(t, 'menu', 'drink')) return A.profile.role === 'customer'
      ? 'Shh… 🤫 Some menus aren\'t on the menu. Look closely at your pickup order box. The <i>Wright</i> choice is usually hiding in plain sight.'
      : 'The secret drink <b>Choose the Wright</b> (barcode 12351) is real. Customers unlock it from a hidden button in the portal\'s pickup-order box. Staff can sell it from POS like any product.';
    const dataCue = /\b(below|low|say|says|buy|need|should|today|yesterday|how many|which|our|we|current|right now|left)\b/.test(t);
    if (/\b(what is|what s|whats|what are|define|meaning of|explain|what does)\b/.test(t) && !dataCue) { const g = glossary(t); if (g) return g; }
    if (A.profile.role === 'customer') {
      const item = findItem(t);
      if (item) return stock(item, findLoc(t));
      if (has(t, 'available', 'stock', 'have', 'in stock')) {
        const rows = await A.rpc('portal_catalog', {}, { quiet: true }); const loc = findLoc(t);
        const by = {}; rows.filter((r) => !loc || r.location_id === loc.id).forEach((r) => (by[r.name] = (by[r.name] || 0) + Number(r.available)));
        return `Available ${loc ? 'at ' + E(loc.name) : 'across all locations'}:` + table(['Product', 'Available'], Object.entries(by).map(([n, q]) => [E(n), F.num(q)]));
      }
      return howTo(t) || 'I can tell you what\'s in stock ("Is Pineapple available in Chicago?") or how to place a pickup order ("How do I order?").';
    }
    const item = findItem(t), loc = findLoc(t);
    if (item && has(t, 'eoq', 'rop', 'reorder', 'safety', 'order quantity', 'when should')) return planning(item);
    if (item && (has(t, 'how many', 'many', 'stock', 'on hand', 'inventory', 'available', 'have', 'left', 'where') || t === norm(item.name) || t.split(' ').length <= 3)) return stock(item, loc);
    if (has(t, 'below', 'low', 'reorder', 'run out', 'running out', 'should i order', 'need to order', 'restock')) return lowStock();
    if (has(t, 'mrp', 'requirements', 'need to buy', 'what to buy', 'shortage')) return mrp();
    if (has(t, 'top', 'best', 'best selling', 'most popular', 'top sellers')) return topSellers(t);
    if (has(t, 'profit', 'margin', 'p&l', 'pnl', 'cogs', 'loss', 'income')) return pnl(t);
    if (has(t, 'sales', 'sold', 'revenue', 'sell')) return sales(t);
    if (has(t, 'late', 'overdue') && has(t, 'po', 'pos', 'purchase', 'orders', 'deliveries', 'supplier')) return latePOs();
    if (has(t, 'supplier', 'suppliers', 'vendor', 'scorecard', 'replace', 'keep', 'watch') || findSupplier(t)) return suppliers(t);
    if (has(t, 'backorder', 'backorders', 'backordered', 'open orders', 'open sales')) return orders();
    if (has(t, 'turnover', 'inventory value', 'worth', 'valuation')) return turnover();
    if (has(t, 'yield', 'scrap', 'production', 'cycle time')) return production();
    if (has(t, 'dashboard', 'summary', 'overview', 'alerts', 'how are we', 'status')) return dashboard();
    const h = howTo(t); if (h) return h;
    const g = glossary(t); if (g) return g;
    if (item) return stock(item, loc);
    return `I'm not sure about that one. Try one of these:<br>${chips(SUGGEST.staff)}`;
  }

  const SUGGEST = {
    staff: ['How many Açaí in Chicago?', 'What is below reorder point?', 'Sales today', 'What does MRP say to buy?', 'Which supplier should we replace?', 'How do I process a return?', 'What is EOQ?', 'EOQ for caffeine'],
    customer: ['Is Pineapple available in Chicago?', 'What is in stock in Austin?', 'How do I place a pickup order?']
  };
  const chips = (list) => `<div class="kai-chips">${list.map((s) => `<button class="kai-chip">${E(s)}</button>`).join('')}</div>`;
  const intro = () => `Aloha${A.profile.full_name ? ', ' + E(A.profile.full_name.split(' ')[0]) : ''}! I'm <b>Mr. Right</b>, your ERP assistant. I always have the right answer. I answer from live data and can explain any ERP term or show you how to do something.${chips(A.profile.role === 'customer' ? SUGGEST.customer : SUGGEST.staff)}`;

  // ---------- UI ----------
  function mount() {
    if (document.getElementById('kai')) return;
    A = window.App; F = A.fmt; E = A.esc;
    const css = document.createElement('style');
    css.textContent = `
      #kai-btn{position:fixed;right:20px;bottom:20px;z-index:950;border:0;border-radius:999px;background:linear-gradient(135deg,#f26b55,#e2553f);color:#fff;font:600 14px var(--font);padding:12px 18px 12px 14px;box-shadow:0 8px 24px rgba(226,85,63,.35);cursor:pointer;display:flex;gap:8px;align-items:center}
      #kai-btn:hover{transform:translateY(-1px)} .face{width:30px;height:30px;border-radius:50%;object-fit:cover;object-position:top;border:2px solid #fff;flex:none;background:#fff} #kai-btn .dot{width:26px;height:26px;border-radius:50%;background:#fff;color:#e2553f;display:grid;place-items:center;font-weight:800}
      #kai{position:fixed;right:20px;bottom:84px;z-index:960;width:min(400px,calc(100vw - 24px));height:min(580px,calc(100vh - 110px));background:#fff;border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.25);display:none;flex-direction:column;overflow:hidden;border:1px solid var(--line)}
      #kai.open{display:flex} #kai .kh{background:linear-gradient(120deg,var(--teal-900),var(--teal-600));color:#fff;padding:12px 16px;display:flex;align-items:center;gap:10px}
      #kai .kh b{font-size:15px} #kai .kh span{font-size:11.5px;opacity:.8;display:block} #kai .kh button{margin-left:auto;background:none;border:0;color:#fff;font-size:22px;cursor:pointer}
      #kai .km{flex:1;overflow-y:auto;padding:14px;background:var(--sand-50)} #kai .msg{max-width:92%;margin-bottom:10px;padding:9px 12px;border-radius:12px;font-size:13px;line-height:1.5}
      #kai .bot{position:relative;margin-left:30px;background:#fff;border:1px solid var(--line);border-top-left-radius:4px} #kai .bot::before{content:"";position:absolute;left:-30px;top:0;width:24px;height:24px;border-radius:50%;background:url(img/dr-wright.png) center top/cover;border:1.5px solid var(--line)} #kai .me{background:var(--teal-600);color:#fff;margin-left:auto;border-top-right-radius:4px}
      #kai .msg table.t td,#kai .msg table.t th{padding:4px 6px;font-size:12px} #kai .msg .formula{font-size:11.5px;padding:8px}
      #kai form{display:flex;gap:6px;padding:10px;border-top:1px solid var(--line)} #kai form input{flex:1}
      .kai-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px} .kai-chip{border:1px solid var(--teal-100);background:var(--teal-50);color:var(--teal-700);border-radius:999px;padding:4px 10px;font:500 12px var(--font);cursor:pointer}
      .toasts{bottom:84px!important} @media print{#kai,#kai-btn{display:none!important}}`;
    document.head.appendChild(css);
    const btn = document.createElement('button'); btn.id = 'kai-btn'; btn.className = 'no-print'; btn.innerHTML = '<img class="face" src="img/dr-wright.png" alt="">Ask Mr. Right';
    const box = document.createElement('div'); box.id = 'kai'; box.className = 'no-print';
    box.innerHTML = `<div class="kh"><img class="face" src="img/dr-wright.png" alt="Mr. Right" style="width:38px;height:38px"><div><b>Mr. Right · ERP assistant</b><span>Answers from live Kauai Energy data</span></div><button aria-label="Close">×</button></div>
      <div class="km"></div><form><input placeholder="Ask about stock, sales, MRP, how-tos…" autocomplete="off"><button class="btn primary">Send</button></form>`;
    document.body.append(btn, box);
    const msgs = box.querySelector('.km'), input = box.querySelector('input');
    const add = (html, who) => { const d = document.createElement('div'); d.className = 'msg ' + who; d.innerHTML = html; msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight; return d; };
    const ask = async (q) => {
      if (!q.trim()) return; add(E(q), 'me'); input.value = '';
      const wait = add('<span class="muted">Mr. Right is checking…</span>', 'bot');
      try { wait.innerHTML = await answer(q); } catch (e) { console.error(e); wait.innerHTML = 'Sorry, I couldn\'t get that data (' + E(e.message || e) + ').'; }
      msgs.scrollTop = msgs.scrollHeight;
    };
    btn.onclick = () => { box.classList.toggle('open'); if (box.classList.contains('open')) { if (!msgs.children.length) add(intro(), 'bot'); input.focus(); } };
    box.querySelector('.kh button').onclick = () => box.classList.remove('open');
    box.querySelector('form').onsubmit = (e) => { e.preventDefault(); ask(input.value); };
    msgs.addEventListener('click', (e) => { const c = e.target.closest('.kai-chip'); if (c) ask(c.textContent); });
  }
  window.Assistant = { mount, answer };
})();
