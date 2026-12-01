/* MRP — explode open sales orders through the BOM, net against on-hand + open POs, 4 weekly buckets, order-by dates, PO from suggestion. */
(function () {
  const { fmt, esc, badge } = App;
  let netParents = false, lot = 'LFL', show = 'req';

  async function draw(el) {
    const rows = await App.rpc('mrp_plan', { p_net_parents: netParents, p_lot: lot });
    const by = {}; rows.forEach((r) => (by[r.item_id] = by[r.item_id] || { ...r, w: [] }).w.push(r));
    const items = Object.values(by);
    const weeks = items[0] ? items[0].w.map((w) => w.week_start) : [];
    const hasReq = (it) => it.w.some((w) => Number(w.net_req) > 0);
    const comps = items.filter((it) => it.item_type === 'component');
    const parents = items.filter((it) => it.item_type !== 'component');
    const list = show === 'req' ? items.filter((it) => hasReq(it) && (it.item_type === 'component' || netParents))
      : show === 'comp' ? comps : items;
    const reqItems = comps.filter(hasReq);
    const pastDue = reqItems.filter((it) => it.w.some((w) => Number(w.planned_qty) > 0 && w.order_by < App.today()));
    const firstOB = reqItems.flatMap((it) => it.w.filter((w) => Number(w.planned_qty) > 0).map((w) => w.order_by)).sort()[0];
    const head = `<th></th>${weeks.map((d, i) => `<th class="num">Week ${i + 1}<div class="small muted" style="text-transform:none">${fmt.short(d)}–${fmt.short(App.addDays(d, 6))}</div></th>`).join('')}<th class="num">Total</th>`;
    const cell = (v, u) => (Number(v) ? fmt.num(v, Math.abs(v) < 100 && v % 1 ? 1 : 0) : '<span class="muted">·</span>');
    const sum = (it, k) => it.w.reduce((s, w) => s + Number(w[k] || 0), 0);

    el.querySelector('#summary').innerHTML = `
      <div class="kpi ${reqItems.length ? 'warn' : 'good'}"><div class="lbl">Components needing orders</div><div class="val">${reqItems.length}</div><div class="sub">of ${comps.length} components in the next 4 weeks</div></div>
      <div class="kpi ${pastDue.length ? 'bad' : 'good'}"><div class="lbl">Order-by date already passed</div><div class="val">${pastDue.length}</div><div class="sub">expedite or accept a later date</div></div>
      <div class="kpi"><div class="lbl">Earliest order-by</div><div class="val" style="font-size:20px">${firstOB ? fmt.date(firstOB) : '—'}</div><div class="sub">requirement date − lead time</div></div>
      <div class="kpi"><div class="lbl">Parent units required</div><div class="val">${fmt.num(sumSO(parents))}</div><div class="sub">cans + packs over the next 4 weeks</div></div>`;

    el.querySelector('#demand').innerHTML = `<table class="t compact"><thead><tr><th>Parent item — units required</th>${weeks.map((d, i) => `<th class="num">Wk ${i + 1}</th>`).join('')}<th class="num">Total</th><th class="num">FG on hand</th></tr></thead><tbody>
      ${parents.map((p) => { const so = p.w.map((w) => Number(w.gross)); return `<tr><td>${esc(p.item_name)}${p.item_type === 'kit' ? ' <span class="badge b-coral plain">kit</span>' : ''}</td>${so.map((v) => `<td class="num">${cell(v)}</td>`).join('')}<td class="num"><b>${fmt.num(so.reduce((a, b) => a + b, 0))}</b></td><td class="num">${fmt.num(p.on_hand)}</td></tr>`; }).join('')}</tbody></table>
      <p class="muted small" style="padding:0 12px">${netParents ? 'Flavor rows include cans needed to build variety packs (dependent demand). Finished-goods stock and open production orders are netted before exploding to components.' : 'Each can on a sales order is multiplied through its BOM directly into component requirements (kits explode into flavors, then into components).'}</p>`;

    el.querySelector('#grid').innerHTML = list.length ? list.map((it) => {
      const plannedTotal = sum(it, 'planned_qty'), made = it.item_type !== 'component', grossOnly = made && !netParents;
      const late = it.w.some((w) => Number(w.planned_qty) > 0 && w.order_by < App.today());
      return `<div class="mrp-item"><div class="hd"><b>${esc(it.item_name)}</b><span class="mono small muted">${esc(it.barcode)}</span>
        <span class="small muted">· ${made ? 'made in-house' : esc(it.supplier_name)} · lead time <b>${it.lead_time_days} d</b> · on hand <b>${fmt.num(it.on_hand, 1)} ${esc(it.uom)}</b> · EOQ ${fmt.num(it.eoq)} · level ${it.llc}</span>
        <span class="spacer"></span>${late ? badge('cancelled', 'Order-by passed').replace('b-gray', 'b-red') : ''}
        ${plannedTotal > 0 && !grossOnly ? `<button class="btn sm ${made ? '' : 'primary'}" data-po="${it.item_id}" data-q="${plannedTotal}" data-made="${made ? 1 : 0}">${made ? 'Create production order' : 'Create PO'} · ${fmt.num(plannedTotal, plannedTotal < 100 ? 1 : 0)} ${esc(it.uom)}</button>` : ''}</div>
        <div class="table-wrap"><table class="t compact"><thead><tr>${head}</tr></thead><tbody>
          <tr><td>Gross requirements</td>${it.w.map((w) => `<td class="num">${cell(w.gross)}</td>`).join('')}<td class="num">${cell(sum(it, 'gross'))}</td></tr>
          <tr><td>Scheduled receipts <span class="small muted">(open ${made ? 'WOs' : 'POs'})</span></td>${it.w.map((w) => `<td class="num">${cell(w.scheduled_receipts)}</td>`).join('')}<td class="num">${cell(sum(it, 'scheduled_receipts'))}</td></tr>
          ${grossOnly ? '' : `<tr><td>Projected on hand <span class="small muted">(start ${fmt.num(it.on_hand, 1)})</span></td>${it.w.map((w) => `<td class="num">${fmt.num(w.projected, Math.abs(w.projected) < 100 ? 1 : 0)}</td>`).join('')}<td></td></tr>`}
          <tr class="net"><td>Net requirements</td>${it.w.map((w) => `<td class="num">${cell(w.net_req)}</td>`).join('')}<td class="num">${cell(sum(it, 'net_req'))}</td></tr>
          <tr class="plan"><td>Suggested order (${lot === 'EOQ' && !made ? 'EOQ lot' : 'lot-for-lot'})</td>${it.w.map((w) => `<td class="num">${cell(w.planned_qty)}</td>`).join('')}<td class="num">${cell(plannedTotal)}</td></tr>
          <tr><td>Order-by date</td>${it.w.map((w) => `<td class="num nowrap ${w.order_by && w.order_by < App.today() ? 'late' : ''}">${w.order_by ? fmt.short(w.order_by) : ''}</td>`).join('')}<td></td></tr>
        </tbody></table></div></div>`;
    }).join('') : `<div class="card"><div class="empty"><div class="ico">✅</div><b>No net requirements</b>On-hand stock plus open purchase orders cover every open sales order for the next 4 weeks.</div></div>`;
  }
  function sumSO(parents) { return parents.reduce((s, p) => s + p.w.reduce((a, w) => a + Number(w.gross), 0), 0); }

  async function render(el) {
    el.innerHTML = `
      <div class="page-head"><div><h1>Material Requirements Planning</h1><p>Takes every confirmed open sales order, multiplies the parent quantities through the bill of material, subtracts on-hand inventory and open purchase orders, and shows what is left to buy — with an order-by date backed off from the requirement week by the component's lead time.</p></div>
        <button class="btn" id="re">${App.icon('refresh')} Recalculate</button></div>
      <div class="card" style="margin-bottom:16px"><div class="card-b row">
        <span class="small"><b>Method</b></span><div class="seg" id="mode"><button data-v="0" class="on">Explode sales orders → components</button><button data-v="1">Full MRP (net finished goods first)</button></div>
        <span class="small"><b>Lot size</b></span><div class="seg" id="lot"><button data-v="LFL" class="on">Lot-for-lot</button><button data-v="EOQ">EOQ</button></div>
        <span class="small"><b>Show</b></span><div class="seg" id="show"><button data-v="req" class="on">Items to order</button><button data-v="comp">All components</button><button data-v="all">Everything</button></div></div></div>
      <div class="kpis" id="summary"></div>
      <div class="card" style="margin-bottom:16px"><div class="card-h"><h3>Step 1 · Demand from confirmed sales orders</h3><a class="small" href="sales-orders.html">Sales orders →</a></div><div class="card-b flush table-wrap" id="demand"></div></div>
      <div class="row between" style="margin-bottom:10px"><h3>Step 2 · Explode, net and time-phase by week</h3>
        <span class="small muted">Projected = previous + receipts − gross · Net = shortfall · Order-by = week start − lead time</span></div>
      <div id="grid"></div>`;
    const seg = (id, fn) => (el.querySelector(id).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; el.querySelectorAll(id + ' button').forEach((x) => x.classList.toggle('on', x === b)); fn(b.dataset.v); draw(el); });
    seg('#mode', (v) => (netParents = v === '1')); seg('#lot', (v) => (lot = v)); seg('#show', (v) => (show = v));
    el.querySelector('#re').onclick = () => draw(el);
    el.querySelector('#grid').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-po]'); if (!b) return;
      const item = App.refs.item[b.dataset.po], qty = Number(b.dataset.q);
      if (b.dataset.made === '1') {
        const r = await App.rpc('create_production_order', { p_item: item.id, p_location: App.refs.locations.find((l) => l.loc_type === 'plant').id, p_qty: Math.ceil(qty), p_due: null, p_notes: 'From MRP' });
        App.toast(`${r.wo_number} planned for ${fmt.num(qty)} ${esc(item.name)}`);
      } else {
        if (!(await App.confirm(`Send a PO to <b>${esc(App.refs.sup[item.supplier_id].name)}</b> for <b>${fmt.num(Math.ceil(qty))} ${esc(item.uom)}</b> of ${esc(item.name)}? Expected in ${App.refs.sup[item.supplier_id].lead_time_days} days.`, 'Create PO'))) return;
        const r = await App.rpc('create_po_from_suggestion', { p_item: item.id, p_qty: qty, p_location: null });
        App.toast(`<b>${r.po_number}</b> created · expected ${fmt.date(r.expected_date)} — it now shows as a scheduled receipt`);
      }
      draw(el);
    });
    await draw(el);
  }
  App.init({ page: 'mrp', title: 'MRP', group: 'Operations', render, onChange: (el) => draw(el), realtime: ['sales_orders', 'purchase_orders', 'inventory', 'production_orders', 'suppliers'] });
})();
