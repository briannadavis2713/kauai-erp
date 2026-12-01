/* Reorder planning — reorder point (continuous review), EOQ, periodic review, all from sales-history usage + editable settings. */
(function () {
  const { fmt, esc, badge } = App;
  let tab = 'rop', type = 'component', rows = [];

  function mathModal(p) {
    const S = p.ordering_cost, h = p.holding_pct, H = p.unit_cost * h, D = p.annual_demand;
    App.modal({ title: `How the numbers are calculated — ${esc(p.name)}`, body: `<div class="formula">
      Average daily usage (last ${App.refs.settings.usage_lookback_days} days of sales${p.item_type === 'component' ? ', exploded through the BOM' : ''}) d = <b>${fmt.num(p.avg_daily, 2)} ${esc(p.uom)}/day</b><br>
      Lead time L = <b>${p.lead_time_days} days</b> (${p.is_made ? 'production lead time' : 'quoted by ' + esc(p.supplier_name)})<br>
      Safety stock = d × ${p.ss_days} days = ${fmt.num(p.avg_daily, 2)} × ${p.ss_days} = <b>${fmt.num(p.safety_stock, 1)}</b>
        <span class="muted">(statistical at ${p.service_level}% service: z·σ·√L = ${fmt.num(p.safety_stock_stat, 1)})</span><br>
      <b>Reorder point</b> = d × L + SS = ${fmt.num(p.avg_daily, 2)} × ${p.lead_time_days} + ${fmt.num(p.safety_stock, 1)} = <b>${fmt.num(p.reorder_point, 1)} ${esc(p.uom)}</b><br><br>
      Annual demand D = d × 365 = <b>${fmt.num(D, 0)}</b> · Ordering cost S = <b>${fmt.money(S)}</b>/order · Holding cost H = ${fmt.pct(h * 100, 0)} × ${fmt.money(p.unit_cost, 4)} = <b>${fmt.money(H, 4)}</b>/unit/yr<br>
      <b>EOQ</b> = √(2DS / H) = √(2 × ${fmt.num(D, 0)} × ${S} / ${fmt.num(H, 4)}) = <b>${fmt.num(p.eoq, 1)} ${esc(p.uom)}</b>
        → about ${p.eoq > 0 ? fmt.num(D / p.eoq, 1) : '—'} orders a year, every ${p.eoq > 0 ? fmt.num(365 * p.eoq / D, 0) : '—'} days<br><br>
      Inventory position = on hand ${fmt.num(p.on_hand, 1)} + on order ${fmt.num(p.on_order, 1)} − allocated ${fmt.num(p.allocated, 1)} = <b>${fmt.num(p.inventory_position, 1)}</b><br>
      ${p.below_rop ? `Position ≤ ROP → <b class="late">order ${fmt.num(p.suggested_qty)} now</b> (max of EOQ and the gap to ROP)` : `Position hits ROP in (${fmt.num(p.inventory_position, 1)} − ${fmt.num(p.reorder_point, 1)}) ÷ ${fmt.num(p.avg_daily, 2)} days → <b>order by ${fmt.date(p.order_by_date)}</b>`}<br><br>
      Periodic review (every R = ${p.review_days} days): order-up-to = d × (R + L) + SS = <b>${fmt.num(p.order_up_to, 1)}</b> → order <b>${fmt.num(p.periodic_order_qty)}</b> at this review
      </div><p class="muted small">Change S, H, safety-stock days or review period in Settings, or a supplier's lead time, and these numbers update instantly.</p>`, actions: [{ label: 'Close', cls: 'primary' }] });
  }

  async function makePO(p, qty) {
    if (p.is_made) {
      const r = await App.rpc('create_production_order', { p_item: p.item_id, p_location: App.refs.locations.find((l) => l.loc_type === 'plant').id, p_qty: qty, p_due: null, p_notes: 'From reorder planning' });
      App.toast(`${r.wo_number} planned for ${fmt.num(qty)} ${esc(p.name)}`);
    } else {
      const r = await App.rpc('create_po_from_suggestion', { p_item: p.item_id, p_qty: qty, p_location: null });
      App.toast(`<b>${r.po_number}</b> sent to ${esc(p.supplier_name)} for ${fmt.num(qty)} ${esc(p.uom)} · expected ${fmt.date(r.expected_date)}`);
    }
  }

  function ropTable() {
    const list = rows.filter((r) => type === 'all' || (type === 'component' ? r.item_type === 'component' : r.item_type !== 'component'));
    return `<table class="t"><thead><tr><th>Item</th><th class="num">Lead time</th><th class="num">Avg daily use</th><th class="num">Safety stock</th><th class="num">Reorder point</th><th class="num">EOQ</th>
      <th class="num">On hand</th><th class="num">On order</th><th class="num">Allocated</th><th class="num">Position</th><th class="num">Days supply</th><th>Status</th><th class="num">Suggested</th><th>Order by</th><th></th></tr></thead><tbody>
      ${list.map((p) => `<tr class="clickable" data-m="${p.item_id}"><td><b>${esc(p.name)}</b><div class="small muted">${esc(p.supplier_name || 'Made in-house')}</div></td><td class="num">${p.lead_time_days} d</td>
        <td class="num">${fmt.num(p.avg_daily, p.avg_daily < 10 ? 2 : 0)}</td><td class="num">${fmt.num(p.safety_stock)}</td><td class="num"><b>${fmt.num(p.reorder_point)}</b></td><td class="num"><b>${fmt.num(p.eoq)}</b></td>
        <td class="num">${fmt.qty(p.on_hand, p.uom)}</td><td class="num">${fmt.num(p.on_order)}</td><td class="num">${fmt.num(p.allocated)}</td><td class="num">${fmt.num(p.inventory_position)}</td>
        <td class="num">${p.days_of_supply ?? '—'}</td><td>${p.avg_daily <= 0 ? badge('cancelled', 'No demand') : p.below_rop ? badge('cancelled', 'Below ROP').replace('b-gray', 'b-red') : p.order_by_date <= App.addDays(App.today(), 7) ? badge('backordered', 'Order soon') : badge('completed', 'OK')}</td>
        <td class="num">${p.suggested_qty ? `<b>${fmt.num(p.suggested_qty)}</b>` : '—'}</td><td class="nowrap ${p.order_by_date && p.order_by_date <= App.today() ? 'late' : ''}">${p.order_by_date ? fmt.short(p.order_by_date) : '—'}</td>
        <td>${p.suggested_qty ? `<button class="btn sm primary" data-po="${p.item_id}">${p.is_made ? 'Plan build' : 'Create PO'}</button>` : `<button class="btn sm ghost" data-math="${p.item_id}">Math</button>`}</td></tr>`).join('')}</tbody></table>`;
  }

  function periodicTable() {
    const list = rows.filter((r) => r.item_type === 'component' && r.avg_daily > 0);
    return `<div class="card-b"><div class="formula">Periodic review every <b>R = ${App.refs.settings.review_period_days} days</b>: order-up-to level T = d × (R + L) + safety stock · order quantity = T − inventory position. Tick the lines to buy and create one PO per supplier.</div></div>
      <table class="t"><thead><tr><th><input type="checkbox" id="all"></th><th>Item</th><th>Supplier</th><th class="num">d / day</th><th class="num">R + L</th><th class="num">Order-up-to T</th><th class="num">Position</th><th>Order qty</th><th class="num">Value</th></tr></thead><tbody>
      ${list.map((p) => `<tr><td><input type="checkbox" class="pick" data-i="${p.item_id}" ${p.periodic_order_qty > 0 ? 'checked' : ''}></td><td>${esc(p.name)}</td><td>${esc(p.supplier_name)}</td><td class="num">${fmt.num(p.avg_daily, 1)}</td>
        <td class="num">${p.review_days + p.lead_time_days} d</td><td class="num">${fmt.num(p.order_up_to)}</td><td class="num">${fmt.num(p.inventory_position)}</td>
        <td><input class="pq qty" type="number" min="0" value="${p.periodic_order_qty}"></td><td class="num">${fmt.money(p.periodic_order_qty * p.unit_cost)}</td></tr>`).join('')}</tbody></table>
      <div class="card-b row" style="justify-content:flex-end"><button class="btn primary" id="mk">Create POs for ticked lines</button></div>`;
  }

  async function draw(el) {
    rows = await App.select('v_item_planning', (q) => q.order('item_type', { ascending: false }).order('name'));
    const s = App.refs.settings;
    el.querySelector('#settingsLine').innerHTML = `Ordering cost S <b>${fmt.money(s.ordering_cost)}</b> · Holding <b>${s.holding_cost_pct}%</b>/yr · Safety stock <b>${s.safety_stock_days} days</b> · Review every <b>${s.review_period_days} days</b> · Usage window <b>${s.usage_lookback_days} days</b> ${App.profile.role === 'manager' ? '· <a href="settings.html">edit</a>' : ''}`;
    el.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
    el.querySelector('#ty').classList.toggle('hidden', tab !== 'rop');
    el.querySelector('#body').innerHTML = tab === 'rop' ? ropTable() : periodicTable();
    const below = rows.filter((r) => r.below_rop).length;
    el.querySelector('#belowCount').textContent = below;
  }

  async function render(el) {
    el.innerHTML = `
      <div class="page-head"><div><h1>Reorder Planning</h1><p>Ordering rules computed from 6+ months of sales history. <b>Continuous review:</b> order the EOQ when inventory position falls to the reorder point. <b>Periodic review:</b> every R days, order up to a target level. Click any row to see the math.</p></div></div>
      <div class="callout" style="margin-bottom:14px" id="settingsLine"></div>
      <div class="tabs"><button data-t="rop" class="on">Reorder point &amp; EOQ <span class="count" id="belowCount">0</span></button><button data-t="periodic">Periodic review</button></div>
      <div class="row" style="margin-bottom:12px" id="ty"><div class="seg"><button data-v="component" class="on">Purchased components</button><button data-v="finished">Finished goods (production)</button><button data-v="all">All</button></div></div>
      <div class="card"><div class="card-b flush table-wrap" id="body"></div></div>`;
    el.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { tab = b.dataset.t; draw(el); } };
    el.querySelector('#ty').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; type = b.dataset.v; el.querySelectorAll('#ty button').forEach((x) => x.classList.toggle('on', x === b)); draw(el); };
    el.querySelector('#body').addEventListener('click', async (e) => {
      const po = e.target.closest('[data-po]');
      if (po) { const p = rows.find((r) => r.item_id === Number(po.dataset.po)); await makePO(p, p.suggested_qty); draw(el); return; }
      if (e.target.id === 'all') { el.querySelectorAll('.pick').forEach((c) => (c.checked = e.target.checked)); return; }
      if (e.target.id === 'mk') {
        const picks = [...el.querySelectorAll('.pick:checked')].map((c) => ({ p: rows.find((r) => r.item_id === Number(c.dataset.i)), qty: Number(c.closest('tr').querySelector('.pq').value) || 0 })).filter((x) => x.qty > 0);
        if (!picks.length) { App.toast('Tick at least one line with a quantity.', 'err'); return; }
        const bySup = {}; picks.forEach((x) => (bySup[x.p.supplier_id] = bySup[x.p.supplier_id] || []).push({ item_id: x.p.item_id, qty: x.qty }));
        const plant = App.refs.locations.find((l) => l.loc_type === 'plant').id, made = [];
        for (const [sid, lines] of Object.entries(bySup)) made.push((await App.rpc('create_purchase_order', { p_supplier: Number(sid), p_location: plant, p_lines: lines, p_order_date: App.today(), p_source: 'periodic review', p_notes: null })).po_number);
        App.toast(`Created ${made.join(', ')}`); draw(el); return;
      }
      const tr = e.target.closest('tr[data-m]'); if (tr && !e.target.closest('button')) mathModal(rows.find((r) => r.item_id === Number(tr.dataset.m)));
      const mb = e.target.closest('[data-math]'); if (mb) mathModal(rows.find((r) => r.item_id === Number(mb.dataset.math)));
    });
    await draw(el);
  }
  App.init({ page: 'planning', title: 'Reorder Planning', group: 'Purchasing', render, onChange: (el) => draw(el), realtime: ['inventory', 'purchase_orders', 'settings', 'suppliers', 'sales_orders'] });
})();
