/* Sales orders — create, fulfill (with backorders + promise dates), close, cancel. */
(function () {
  const { fmt, esc, badge } = App;
  let tab = 'open', invCache = [];
  const TABS = [['open', 'Open', (r) => ['placed', 'backordered'].includes(r.status)], ['backordered', 'Backordered', (r) => r.status === 'backordered'],
    ['fulfilled', 'Fulfilled', (r) => r.status === 'fulfilled'], ['closed', 'Closed', (r) => r.status === 'closed'],
    ['cancelled', 'Cancelled', (r) => r.status === 'cancelled'], ['all', 'All (live)', () => true]];

  const inv = (item, loc) => invCache.find((r) => r.item_id === Number(item) && r.location_id === Number(loc));

  async function render(el) {
    const [rows, hist] = await Promise.all([
      App.select('v_sales_orders', (q) => q.neq('channel', 'HISTORY').order('order_date', { ascending: false }).limit(300)),
      App.select('v_sales_orders', (q) => q.eq('channel', 'HISTORY').order('order_date', { ascending: false }).limit(60))
    ]);
    invCache = await App.select('v_inventory', (q) => q.in('item_type', ['finished', 'kit']));
    const def = TABS.find((t) => t[0] === tab);
    const list = tab === 'history' ? hist : rows.filter(def[2]);
    el.innerHTML = `
      <div class="page-head"><div><h1>Sales Orders</h1><p>B2B orders from retailers and portal pickup orders. <b>Order Placed → Fulfilled → Closed</b> (or Cancelled). Fulfilling ships what is on hand, posts revenue and COGS, and backorders the rest with a promise date from open POs, production or transfers.</p></div>
        <button class="btn primary" id="new">${App.icon('plus')} New sales order</button></div>
      <div class="tabs">${TABS.map(([k, l, f]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${l}<span class="count">${rows.filter(f).length}</span></button>`).join('')}
        <button data-t="history" class="${tab === 'history' ? 'on' : ''}">Sales history<span class="count">7 mo</span></button></div>
      <div class="card"><div class="card-b flush table-wrap">${list.length ? `<table class="t"><thead><tr><th>Order</th><th>Channel</th><th>Customer</th><th>Location</th><th>Ordered</th><th>Requested</th><th class="num">Units shipped</th><th class="num">Total</th><th>Status</th><th></th></tr></thead>
        <tbody>${list.map((r) => `<tr class="clickable" data-id="${r.id}"><td class="mono"><b>${esc(r.so_number)}</b></td><td>${badge(r.channel)}</td><td>${esc(r.customer_name || 'Walk-in')}</td>
          <td>${esc(r.location_name)}</td><td class="nowrap">${fmt.short(r.order_date)}</td><td class="nowrap">${fmt.short(r.requested_date)}</td>
          <td class="num">${fmt.num(r.units_fulfilled)} / ${fmt.num(r.units)}</td><td class="num">${fmt.money(r.total)}</td><td>${badge(r.status)}</td>
          <td class="nowrap right">${['placed', 'backordered'].includes(r.status) ? `<button class="btn sm primary" data-ful="${r.id}">Fulfill</button>` : ''}
            ${r.status === 'fulfilled' ? `<button class="btn sm" data-close="${r.id}">Close</button>` : ''}</td></tr>`).join('')}</tbody></table>`
        : `<div class="empty"><div class="ico">📦</div><b>No orders here</b>Create a sales order or wait for a customer portal order.</div>`}</div></div>`;
    el.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { tab = b.dataset.t; render(el); } };
    el.querySelector('#new').onclick = () => newOrder(el);
    el.querySelectorAll('tr[data-id]').forEach((tr) => tr.onclick = (e) => { if (!e.target.closest('button')) view(Number(tr.dataset.id), el); });
    el.querySelectorAll('[data-ful]').forEach((b) => b.onclick = () => fulfill(Number(b.dataset.ful), el));
    el.querySelectorAll('[data-close]').forEach((b) => b.onclick = async () => { await App.rpc('close_sales_order', { p_so: Number(b.dataset.close) }); App.toast('Order closed'); render(el); });
  }

  async function fulfill(id, el) {
    const r = await App.rpc('fulfill_sales_order', { p_so: id });
    if (r.status === 'fulfilled') App.toast(`<b>${r.so_number}</b> fulfilled · ${fmt.num(r.shipped_units)} units · ${fmt.money(r.shipped_value)} revenue posted`);
    else App.modal({ title: `${r.so_number}: partially shipped`, body: `<p>Shipped ${fmt.num(r.shipped_units)} units (${fmt.money(r.shipped_value)}). The rest is on <b>backorder</b>:</p>
      <table class="t"><thead><tr><th>Item</th><th class="num">Backordered</th><th>Estimated available</th><th>Based on</th></tr></thead><tbody>
      ${r.backorders.map((b) => `<tr><td>${esc(b.item)}</td><td class="num">${fmt.num(b.backordered)}</td><td><b>${fmt.date(b.est_date)}</b></td><td class="muted">${esc(b.source)}</td></tr>`).join('')}</tbody></table>
      <p class="muted small">Fulfill again once stock arrives (PO receipt, production, or a transfer).</p>`, actions: [{ label: 'OK', cls: 'primary' }] });
    render(el);
  }

  async function view(id, el) {
    const [[o], lines] = await Promise.all([App.select('v_sales_orders', (q) => q.eq('id', id)), App.select('v_so_lines', (q) => q.eq('so_id', id).order('id'))]);
    const open = ['placed', 'backordered'].includes(o.status);
    const body = `<div class="row" style="margin-bottom:12px">${badge(o.status)} ${badge(o.channel)} <span class="muted">${esc(o.customer_name || 'Walk-in')} · ${esc(o.location_name)} · ordered ${fmt.dt(o.order_date)}${o.requested_date ? ' · requested ' + fmt.date(o.requested_date) : ''}</span></div>
      <table class="t"><thead><tr><th>Item</th><th class="num">Ordered</th><th class="num">Shipped</th><th class="num">Returned</th><th class="num">Price</th><th class="num">Line total</th>${open ? '<th>Availability</th>' : ''}</tr></thead><tbody>
      ${lines.map((l) => { const v = inv(l.item_id, o.location_id); const short = l.open_qty > 0 && v && v.on_hand < l.open_qty;
        return `<tr><td>${esc(l.item_name)}</td><td class="num">${fmt.num(l.qty)}</td><td class="num">${fmt.num(l.qty_fulfilled)}</td><td class="num">${fmt.num(l.qty_returned)}</td>
        <td class="num">${fmt.money(l.unit_price)}</td><td class="num">${fmt.money(l.line_total)}</td>
        ${open ? `<td class="small">${l.open_qty <= 0 ? '<span class="badge b-green">Shipped</span>' : short ? `<span class="badge b-amber">Short ${fmt.num(l.open_qty - v.on_hand)}</span> est. ${fmt.short(v.est_date)} <span class="muted">(${esc(v.est_source)})</span>` : `<span class="badge b-green">${fmt.num(v ? v.on_hand : 0)} on hand</span>`}</td>` : ''}</tr>`; }).join('')}</tbody>
      <tfoot><tr><td colspan="5">Subtotal ${o.discount_pct > 0 ? `· less ${o.discount_pct}% contract discount` : ''}</td><td class="num">${fmt.money(o.total)}</td>${open ? '<td></td>' : ''}</tr></tfoot></table>
      ${o.notes ? `<p class="muted small">Note: ${esc(o.notes)}</p>` : ''}`;
    const actions = [{ label: 'Close' }];
    if (open) {
      actions.unshift({ label: 'Cancel order', cls: 'danger', onClick: async (c) => { if (!(await App.confirm(`Cancel ${o.so_number}? Unshipped quantities are released.`, 'Cancel order', 'coral'))) return; await App.rpc('cancel_sales_order', { p_so: id }); c(); App.toast('Order cancelled'); render(el); } });
      actions.push({ label: 'Fulfill now', cls: 'primary', onClick: async (c) => { c(); await fulfill(id, el); } });
    }
    if (o.status === 'fulfilled') actions.push({ label: 'Close order', cls: 'primary', onClick: async (c) => { await App.rpc('close_sales_order', { p_so: id }); c(); App.toast('Order closed'); render(el); } });
    if (o.status !== 'cancelled' && Number(o.units_fulfilled) > 0) actions.splice(actions.length - 1, 0, { label: 'Return / exchange', onClick: () => (location.href = `returns.html?so=${encodeURIComponent(o.so_number)}`) });
    App.modal({ title: `Sales order ${o.so_number}`, wide: true, body, actions });
  }

  function newOrder(el) {
    const items = App.sellable();
    const lineRow = () => `<tr><td><select class="li">${App.opts(items, 'id', (i) => `${i.name} — ${fmt.money(i.price)}`, '', 'Choose product…')}</select></td>
      <td><input class="lq qty" type="number" min="1" step="1" value="24"></td><td class="la small"></td><td><button class="btn ghost sm rm">${App.icon('trash')}</button></td></tr>`;
    const m = App.modal({ title: 'New sales order', wide: true, body: `
      <div class="form-grid">
        <label class="f">Customer<select id="c">${App.opts(App.refs.customers, 'id', 'name', '', 'Choose customer…')}</select></label>
        <label class="f">Ship-from location<select id="l">${App.opts(App.refs.locations, 'id', 'name')}</select></label>
        <label class="f">Requested date<input id="d" type="date" value="${App.addDays(App.today(), 7)}"></label>
        <label class="f">Discount %<input id="disc" type="number" min="0" max="100" step="0.5" value="0"></label>
      </div>
      <table class="t" style="margin-top:14px"><thead><tr><th>Product</th><th>Qty</th><th>Availability at location</th><th></th></tr></thead><tbody id="lines">${lineRow()}</tbody></table>
      <button class="btn sm" id="addl" style="margin-top:8px">${App.icon('plus')} Add line</button>
      <div class="row between" style="margin-top:12px"><span class="muted small">Wholesale orders are tax-exempt (resale). Prices default to list price.</span><b id="tot"></b></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Place order', cls: 'primary', onClick: async (close, b) => {
        const lines = [...b.querySelectorAll('#lines tr')].map((tr) => ({ item_id: Number(tr.querySelector('.li').value), qty: Number(tr.querySelector('.lq').value) })).filter((x) => x.item_id && x.qty > 0);
        const r = await App.rpc('create_sales_order', { p_customer: Number(b.querySelector('#c').value) || null, p_location: Number(b.querySelector('#l').value),
          p_requested: b.querySelector('#d').value, p_lines: lines, p_notes: null, p_discount_pct: Number(b.querySelector('#disc').value) || 0 });
        close(); App.toast(`Sales order <b>${r.so_number}</b> placed · ${fmt.money(r.total)}`); tab = 'open'; render(el);
      } }] });
    const b = m.root;
    const refresh = () => {
      let tot = 0; const loc = b.querySelector('#l').value;
      b.querySelectorAll('#lines tr').forEach((tr) => {
        const id = tr.querySelector('.li').value, q = Number(tr.querySelector('.lq').value) || 0, cell = tr.querySelector('.la');
        if (!id) { cell.innerHTML = ''; return; }
        const v = inv(id, loc); tot += q * App.refs.item[id].price;
        cell.innerHTML = !v ? '' : v.available >= q ? `<span class="badge b-green">${fmt.num(v.available)} available</span>`
          : `<span class="badge b-amber">${fmt.num(Math.max(v.available, 0))} available</span> backorder est. <b>${fmt.short(v.est_date === App.today() ? App.addDays(App.today(), App.refs.settings.transfer_days || 2) : v.est_date)}</b>`;
      });
      const disc = Number(b.querySelector('#disc').value) || 0;
      b.querySelector('#tot').textContent = 'Order total ' + fmt.money(tot * (1 - disc / 100));
    };
    b.querySelector('#c').onchange = (e) => { const c = App.refs.cust[e.target.value]; if (c) { b.querySelector('#l').value = c.home_location_id; b.querySelector('#disc').value = c.default_discount_pct; } refresh(); };
    b.addEventListener('input', refresh); b.addEventListener('change', refresh);
    b.querySelector('#addl').onclick = () => { b.querySelector('#lines').insertAdjacentHTML('beforeend', lineRow()); };
    b.querySelector('#lines').onclick = (e) => { const r = e.target.closest('.rm'); if (r && b.querySelectorAll('#lines tr').length > 1) { r.closest('tr').remove(); refresh(); } };
  }

  App.init({ page: 'sales-orders', title: 'Sales Orders', group: 'Sales', render, realtime: ['sales_orders', 'inventory'] });
})();
