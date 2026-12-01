/* Purchase orders — create & send (expected date = order date + lead time), receive (partial OK), close; actual vs expected. */
(function () {
  const { fmt, esc, badge } = App;
  let tab = 'open';
  const TABS = [['open', 'Open', (r) => ['sent', 'partial'].includes(r.status)], ['late', 'Late', (r) => r.is_late_open], ['received', 'Received', (r) => r.status === 'received'],
    ['closed', 'Closed', (r) => ['closed', 'cancelled'].includes(r.status)], ['all', 'All', () => true]];

  const timing = (r) => {
    if (r.is_late_open) return `<span class="badge b-red">${App.daysBetween(r.expected_date, App.today())} d late</span>`;
    if (r.days_late == null) return `<span class="muted small">due in ${App.daysBetween(App.today(), r.expected_date)} d</span>`;
    return r.days_late > 0 ? `<span class="badge b-red">${r.days_late} d late</span>` : `<span class="badge b-green">${r.days_late < 0 ? -r.days_late + ' d early' : 'on time'}</span>`;
  };

  async function render(el) {
    const rows = await App.select('v_po_summary', (q) => q.order('order_date', { ascending: false }).order('id', { ascending: false }).limit(400));
    const def = TABS.find((t) => t[0] === tab), list = rows.filter(def[2]);
    el.innerHTML = `
      <div class="page-head"><div><h1>Purchase Orders</h1><p>Status flow <b>Order Sent → Received → Closed</b>. Expected receipt = order date + the supplier's quoted lead time; every receipt is compared to it and feeds the supplier scorecard. Receiving creates the supplier invoice (due = receipt date + payment terms).</p></div>
        <div class="row"><button class="btn" id="scan">${App.icon('barcode')} Scan to receive</button><button class="btn primary" id="new">${App.icon('plus')} New purchase order</button></div></div>
      <div class="tabs">${TABS.map(([k, l, f]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${l}<span class="count">${rows.filter(f).length}</span></button>`).join('')}</div>
      <div class="card"><div class="card-b flush table-wrap">${list.length ? `<table class="t"><thead><tr><th>PO</th><th>Supplier</th><th>Ship to</th><th>Ordered</th><th>Expected</th><th>Received</th><th>Timing</th><th class="num">Qty rcvd / ordered</th><th class="num">Value</th><th>Status</th><th></th></tr></thead><tbody>
        ${list.map((r) => `<tr class="clickable" data-id="${r.id}"><td class="mono"><b>${esc(r.po_number)}</b>${r.source !== 'manual' && r.source !== 'history' ? `<div class="small muted">${esc(r.source)}</div>` : ''}</td><td>${esc(r.supplier_name)}</td><td>${esc(r.location_name)}</td>
          <td class="nowrap">${fmt.short(r.order_date)}</td><td class="nowrap">${fmt.short(r.expected_date)}</td><td class="nowrap">${fmt.short(r.last_receipt)}</td><td>${timing(r)}</td>
          <td class="num">${fmt.num(r.qty_received)} / ${fmt.num(r.qty_ordered)}${r.status === 'closed' && r.qty_received < r.qty_ordered ? ' <span class="badge b-amber plain">short</span>' : ''}</td>
          <td class="num">${fmt.money(r.value_ordered)}</td><td>${badge(r.status)}</td>
          <td class="nowrap right">${['sent', 'partial'].includes(r.status) ? `<button class="btn sm primary" data-rcv="${r.id}">Receive</button>` : ''}
            ${['partial', 'received'].includes(r.status) ? ` <button class="btn sm" data-close="${r.id}">Close</button>` : ''}</td></tr>`).join('')}</tbody></table>`
        : '<div class="empty"><div class="ico">🚚</div><b>No purchase orders here</b></div>'}</div></div>`;
    el.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { tab = b.dataset.t; render(el); } };
    el.querySelector('#new').onclick = () => newPO(el);
    el.querySelector('#scan').onclick = () => App.Scanner.camera((c) => scanReceive(c, el), 'Scan item to receive');
    el.querySelectorAll('tr[data-id]').forEach((tr) => tr.onclick = (e) => { if (!e.target.closest('button')) view(Number(tr.dataset.id), el); });
    el.querySelectorAll('[data-rcv]').forEach((b) => b.onclick = () => receive(Number(b.dataset.rcv), el));
    el.querySelectorAll('[data-close]').forEach((b) => b.onclick = async () => {
      if (!(await App.confirm('Close this PO? Any unreceived balance is cancelled (counts against the supplier fill rate).', 'Close PO'))) return;
      await App.rpc('close_po', { p_po: Number(b.dataset.close) }); App.toast('PO closed'); render(el);
    });
  }

  async function newPO(el, preset) {
    const plan = await App.select('v_item_planning', (q) => q.eq('item_type', 'component'));
    const sups = App.refs.suppliers.filter((s) => s.active);
    const m = App.modal({ title: 'New purchase order', wide: true, body: `<div class="form-grid">
      <label class="f">Supplier<select id="s">${App.opts(sups, 'id', (s) => `${s.name} — ${s.lead_time_days} d lead · Net ${s.payment_terms_days}`, preset?.supplier || '')}</select></label>
      <label class="f">Ship to<select id="l">${App.opts(App.refs.locations, 'id', 'name', App.refs.locations.find((x) => x.loc_type === 'plant').id)}</select></label>
      <label class="f">Order date<input id="d" type="date" value="${App.today()}"></label>
      <label class="f">Expected receipt<input id="e" disabled></label></div>
      <table class="t" style="margin-top:14px"><thead><tr><th>Item</th><th class="num">On hand</th><th class="num">Reorder pt</th><th class="num">EOQ</th><th>Order qty</th><th class="num">Unit cost</th><th class="num">Line total</th></tr></thead><tbody id="lines"></tbody>
      <tfoot><tr><td colspan="6">PO total</td><td class="num" id="tot"></td></tr></tfoot></table>
      <p class="muted small">Quantities default to the suggested order when an item is below its reorder point, otherwise to its EOQ. Set 0 to skip a line.</p>`,
      actions: [{ label: 'Cancel' }, { label: 'Create & send PO', cls: 'primary', onClick: async (c, b) => {
        const lines = [...b.querySelectorAll('#lines tr')].map((tr) => ({ item_id: Number(tr.dataset.i), qty: Number(tr.querySelector('.q').value) || 0, unit_cost: Number(tr.dataset.c) })).filter((x) => x.qty > 0);
        const r = await App.rpc('create_purchase_order', { p_supplier: Number(b.querySelector('#s').value), p_location: Number(b.querySelector('#l').value), p_lines: lines, p_order_date: b.querySelector('#d').value, p_source: 'manual', p_notes: null });
        c(); App.toast(`<b>${r.po_number}</b> sent · ${fmt.money(r.total)} · expected ${fmt.date(r.expected_date)}`); tab = 'open'; render(el);
      } }] });
    const b = m.root;
    const lines = () => {
      const s = App.refs.sup[b.querySelector('#s').value];
      b.querySelector('#e').value = s ? fmt.date(App.addDays(b.querySelector('#d').value, s.lead_time_days)) + ` (+${s.lead_time_days} d)` : '';
      const its = plan.filter((p) => p.supplier_id === Number(b.querySelector('#s').value));
      b.querySelector('#lines').innerHTML = its.map((p) => {
        const item = App.refs.item[p.item_id], q = preset && preset.item === p.item_id ? preset.qty : p.suggested_qty || Math.ceil(p.eoq) || 0;
        return `<tr data-i="${p.item_id}" data-c="${item.std_cost}"><td>${esc(p.name)} ${p.below_rop ? '<span class="badge b-red">below ROP</span>' : ''}</td><td class="num">${fmt.qty(p.on_hand, p.uom)}</td>
          <td class="num">${fmt.num(p.reorder_point)}</td><td class="num">${fmt.num(p.eoq)}</td><td><input class="q qty" type="number" min="0" value="${Math.ceil(q)}"></td>
          <td class="num">${fmt.money(item.std_cost, 4)}</td><td class="num lt"></td></tr>`; }).join('') || '<tr><td colspan="7" class="muted">Choose a supplier.</td></tr>';
      tot();
    };
    const tot = () => { let t = 0; b.querySelectorAll('#lines tr[data-i]').forEach((tr) => { const v = (Number(tr.querySelector('.q').value) || 0) * Number(tr.dataset.c); t += v; tr.querySelector('.lt').textContent = fmt.money(v); }); b.querySelector('#tot').textContent = fmt.money(t); };
    b.querySelector('#s').onchange = lines; b.querySelector('#d').onchange = lines; b.querySelector('#lines').oninput = tot;
    if (!preset) b.querySelector('#s').insertAdjacentHTML('afterbegin', '<option value="" selected>Choose supplier…</option>');
    lines();
  }

  async function receive(id, el, focusLine) {
    const [[p], lines] = await Promise.all([App.select('v_po_summary', (q) => q.eq('id', id)), App.select('v_po_lines', (q) => q.eq('po_id', id).order('id'))]);
    const open = lines.filter((l) => l.remaining > 0);
    App.modal({ title: `Receive ${p.po_number} · ${esc(p.supplier_name)}`, wide: true, body: `
      <p class="muted">Ordered ${fmt.date(p.order_date)} · expected <b>${fmt.date(p.expected_date)}</b> (${p.quoted_lead_days}-day quoted lead time). Partial receipts are fine — enter what actually arrived.</p>
      <table class="t"><thead><tr><th>Item</th><th class="num">Ordered</th><th class="num">Received so far</th><th class="num">Remaining</th><th>Receive now</th></tr></thead><tbody>
      ${open.map((l) => `<tr data-l="${l.id}"><td>${esc(l.item_name)}</td><td class="num">${fmt.qty(l.qty_ordered, l.uom)}</td><td class="num">${fmt.num(l.qty_received)}</td><td class="num">${fmt.num(l.remaining)}</td>
        <td><input class="q qty" type="number" min="0" step="any" value="${focusLine && focusLine !== l.id ? 0 : l.remaining}"></td></tr>`).join('')}</tbody></table>
      <div class="form-grid" style="margin-top:12px"><label class="f">Into location<select id="l">${App.opts(App.refs.locations, 'id', 'name', p.location_id)}</select></label>
      <label class="f">Receipt date<input id="d" type="date" value="${App.today()}"></label></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Post receipt', cls: 'primary', onClick: async (c, b) => {
        const ls = [...b.querySelectorAll('tr[data-l]')].map((tr) => ({ po_line_id: Number(tr.dataset.l), qty: Number(tr.querySelector('.q').value) || 0 })).filter((x) => x.qty > 0);
        const r = await App.rpc('receive_po', { p_po: id, p_location: Number(b.querySelector('#l').value), p_lines: ls, p_date: b.querySelector('#d').value });
        c(); App.toast(`${r.po_number}: ${fmt.num(r.units)} units received (${fmt.money(r.value)}) · ${r.days_late > 0 ? `<b>${r.days_late} days late</b>` : r.days_late < 0 ? `${-r.days_late} days early` : 'on time'} · ${r.status === 'partial' ? 'partially received' : 'fully received'}`, 'ok', 6000);
        render(el);
      } }] });
  }

  async function scanReceive(code, el) {
    const item = App.refs.byBarcode[code];
    if (!item) { App.toast(`Unknown barcode ${esc(code)}`, 'err'); return; }
    const lines = (await App.select('v_po_lines', (q) => q.eq('item_id', item.id).in('po_status', ['sent', 'partial']).order('expected_date'))).filter((l) => l.remaining > 0);
    if (!lines.length) { App.toast(`No open PO for ${esc(item.name)}`, 'err'); return; }
    receive(lines[0].po_id, el, lines[0].id);
  }

  async function view(id, el) {
    const [[p], lines, rcpts, inv] = await Promise.all([App.select('v_po_summary', (q) => q.eq('id', id)), App.select('v_po_lines', (q) => q.eq('po_id', id).order('id')),
      App.select('po_receipts', (q) => q.eq('po_id', id).order('received_date')), App.select('v_invoices', (q) => q.eq('po_id', id))]);
    App.modal({ title: `${p.po_number} · ${esc(p.supplier_name)}`, wide: true, body: `
      <div class="row" style="margin-bottom:12px">${badge(p.status)} ${timing(p)} <span class="muted">Ordered ${fmt.date(p.order_date)} · expected ${fmt.date(p.expected_date)} · quoted lead ${p.quoted_lead_days} d${p.actual_lead_days != null ? ` · <b>actual ${p.actual_lead_days} d</b>` : ''}</span></div>
      <table class="t"><thead><tr><th>Item</th><th class="num">Ordered</th><th class="num">Received</th><th class="num">Fill</th><th class="num">Unit cost</th><th class="num">Value</th></tr></thead><tbody>
      ${lines.map((l) => `<tr><td>${esc(l.item_name)}</td><td class="num">${fmt.qty(l.qty_ordered, l.uom)}</td><td class="num">${fmt.num(l.qty_received)}</td><td class="num">${fmt.pct(100 * l.qty_received / l.qty_ordered)}</td><td class="num">${fmt.money(l.unit_cost, 4)}</td><td class="num">${fmt.money(l.qty_ordered * l.unit_cost)}</td></tr>`).join('')}</tbody></table>
      <div class="grid g2" style="margin-top:14px"><div><h4 style="margin-bottom:6px">Receipts</h4>${rcpts.length ? `<table class="t compact"><tbody>${rcpts.map((r) => `<tr><td>${fmt.date(r.received_date)}</td><td>${esc(App.refs.item[r.item_id].name)}</td><td class="num">${fmt.num(r.qty)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nothing received yet.</p>'}</div>
      <div><h4 style="margin-bottom:6px">Supplier invoices</h4>${inv.length ? `<table class="t compact"><tbody>${inv.map((v) => `<tr><td class="mono">${esc(v.invoice_number)}</td><td>${fmt.money(v.amount)}</td><td>due ${fmt.date(v.due_date)}</td><td>${badge(v.status)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Invoices are created on receipt.</p>'}</div></div>`,
      actions: [{ label: 'Close' }].concat(['sent', 'partial'].includes(p.status) ? [{ label: 'Receive', cls: 'primary', onClick: (c) => { c(); receive(id, el); } }] : []) });
  }

  async function init(el) {
    await render(el);
    App.Scanner.listen((c) => scanReceive(c, el));
    const q = new URLSearchParams(location.search);
    if (q.get('new')) newPO(el, { supplier: Number(q.get('supplier')), item: Number(q.get('item')), qty: Number(q.get('qty')) });
  }
  App.init({ page: 'purchasing', title: 'Purchase Orders', group: 'Purchasing', render: init, onChange: (el) => render(el), realtime: ['purchase_orders', 'inventory'] });
})();
