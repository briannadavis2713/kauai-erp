/* Suppliers — one-screen scorecard computed from PO history (Keep / Watch / Replace), supplier CRUD, payables. */
(function () {
  const { fmt, esc, badge } = App;
  let tab = 'score';

  async function scorecard() {
    const rows = await App.select('v_supplier_scorecard', (q) => q.order('score', { ascending: true }));
    const barCls = (v, w, b) => (v >= w ? '' : v >= b ? 'amber' : 'red');
    return `<div class="card-b"><div class="formula">Score = 45% × on-time rate + 35% × fill rate + 20% × (quoted ÷ actual lead time, max 1) &nbsp;→&nbsp; <b>Keep ≥ 90</b> · <b>Watch 75–90</b> · <b>Replace &lt; 75</b><br>
      On-time = final receipt on/before expected date · Fill = qty received ÷ qty ordered on completed POs · All from purchase-order and invoice history.</div></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Supplier</th><th class="num">POs</th><th>On-time</th><th class="num">Lead time actual vs quoted</th><th>Fill rate</th>
        <th class="num">Owed</th><th class="num">Overdue</th><th>Next due</th><th class="num">Open</th><th class="num">Score</th><th>Rating</th><th></th></tr></thead><tbody>
      ${rows.map((s) => `<tr><td style="min-width:190px"><b class="nowrap">${esc(s.name)}</b><div class="small muted">${esc(s.category)} · Net ${s.payment_terms_days}</div></td><td class="num">${s.pos_received}</td>
        <td><div class="row" style="gap:8px;flex-wrap:nowrap"><div class="bar ${barCls(s.on_time_pct, 90, 75)}" style="width:60px"><i style="width:${s.on_time_pct}%"></i></div><b>${fmt.pct(s.on_time_pct, 0)}</b></div></td>
        <td class="num"><b class="${s.avg_actual_lead_days > s.quoted_lead_days + 0.5 ? 'late' : ''}">${fmt.num(s.avg_actual_lead_days, 1)} d</b> <span class="muted">vs ${s.quoted_lead_days} d</span></td>
        <td><div class="row" style="gap:8px;flex-wrap:nowrap"><div class="bar ${barCls(s.fill_rate_pct, 98, 95)}" style="width:60px"><i style="width:${s.fill_rate_pct}%"></i></div><b>${fmt.pct(s.fill_rate_pct, 1)}</b></div></td>
        <td class="num">${fmt.money(s.amount_owed)}</td><td class="num ${s.amount_overdue > 0 ? 'late' : ''}">${fmt.money(s.amount_overdue)}</td><td class="nowrap">${fmt.short(s.next_due)}</td>
        <td class="num">${s.open_pos}${s.late_open_pos ? ` <span class="badge b-red plain">${s.late_open_pos} late</span>` : ''}</td>
        <td class="num"><b>${fmt.num(s.score, 1)}</b></td><td>${badge(s.rating)}</td><td><button class="btn sm ghost" data-edit="${s.supplier_id}">Edit</button></td></tr>`).join('')}</tbody></table></div>
      <div class="card-b"><h3 style="margin-bottom:8px">Average actual vs quoted lead time</h3><div style="height:240px"><canvas id="ltChart"></canvas></div></div>
      <script type="text/json" id="scData">${JSON.stringify(rows)}</script>`;
  }

  async function payables() {
    const rows = await App.select('v_invoices', (q) => q.eq('status', 'open').order('due_date'));
    const isMgr = App.profile.role === 'manager';
    return rows.length ? `<table class="t"><thead><tr><th>Invoice</th><th>Supplier</th><th>PO</th><th>Invoice date</th><th>Due date</th><th>When</th><th class="num">Balance</th><th></th></tr></thead><tbody>
      ${rows.map((v) => `<tr><td class="mono">${esc(v.invoice_number)}</td><td>${esc(v.supplier_name)}</td><td class="mono">${esc(v.po_number || '')}</td><td>${fmt.date(v.invoice_date)}</td><td>${fmt.date(v.due_date)}</td>
        <td>${v.days_until_due < 0 ? `<span class="badge b-red">${-v.days_until_due} d overdue</span>` : v.days_until_due <= 7 ? `<span class="badge b-amber">due in ${v.days_until_due} d</span>` : `<span class="muted">in ${v.days_until_due} d</span>`}</td>
        <td class="num">${fmt.money(v.balance)}</td><td>${isMgr ? `<button class="btn sm" data-pay="${v.id}">Mark paid</button>` : ''}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="6">Total owed</td><td class="num">${fmt.money(rows.reduce((s, v) => s + Number(v.balance), 0))}</td><td></td></tr></tfoot></table>`
      : '<div class="empty"><b>No unpaid invoices</b></div>';
  }

  function edit(id, el) {
    const s = id ? App.refs.sup[id] : { lead_time_days: 14, payment_terms_days: 30 };
    App.modal({ title: id ? `Edit ${esc(s.name)}` : 'Add supplier', body: `<div class="form-grid">
      <label class="f">Company name<input id="name" value="${esc(s.name || '')}"></label><label class="f">Category<input id="category" value="${esc(s.category || '')}"></label>
      <label class="f">Contact<input id="contact_name" value="${esc(s.contact_name || '')}"></label><label class="f">Email<input id="email" type="email" value="${esc(s.email || '')}"></label>
      <label class="f">Phone<input id="phone" value="${esc(s.phone || '')}"></label><label class="f">Address<input id="address" value="${esc(s.address || '')}"></label>
      <label class="f">Quoted lead time (days)<input id="lead_time_days" type="number" min="0" value="${s.lead_time_days}"></label>
      <label class="f">Payment terms<select id="payment_terms_days">${[0, 10, 15, 30, 45, 60].map((d) => `<option value="${d}" ${d === s.payment_terms_days ? 'selected' : ''}>${d ? 'Net ' + d : 'Due on receipt'}</option>`).join('')}</select></label></div>
      ${id ? `<p class="muted small">Changing the lead time immediately changes reorder points, MRP order-by dates and new PO expected dates for this supplier's ${App.refs.items.filter((i) => i.supplier_id === id).length} items.</p>` : ''}`,
      actions: [{ label: 'Cancel' }, { label: 'Save supplier', cls: 'primary', onClick: async (c, b) => {
        const p = { id: id || null }; ['name', 'category', 'contact_name', 'email', 'phone', 'address', 'lead_time_days', 'payment_terms_days'].forEach((k) => (p[k] = b.querySelector('#' + k).value));
        await App.rpc('upsert_supplier', { p }); await App.loadRefs(); c(); App.toast('Supplier saved'); draw(el);
      } }] });
  }

  async function draw(el) {
    el.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
    const body = el.querySelector('#body');
    body.innerHTML = tab === 'score' ? await scorecard() : await payables();
    if (tab === 'score') {
      const rows = JSON.parse(body.querySelector('#scData').textContent);
      App.chart(body.querySelector('#ltChart'), { type: 'bar', data: { labels: rows.map((r) => r.name),
        datasets: [{ label: 'Quoted lead time (days)', data: rows.map((r) => r.quoted_lead_days), backgroundColor: '#a9b6b3', borderRadius: 4 },
                   { label: 'Average actual (days)', data: rows.map((r) => r.avg_actual_lead_days), backgroundColor: rows.map((r) => r.rating === 'Replace' ? '#f26b55' : r.rating === 'Watch' ? '#d9a400' : '#0f7b7c'), borderRadius: 4 }] } });
    }
  }

  async function render(el) {
    el.innerHTML = `
      <div class="page-head"><div><h1>Suppliers &amp; Scorecard</h1><p>Every measure is computed from purchase-order history — receipts vs expected dates, quantities received vs ordered, and unpaid invoices — so a manager can decide whom to keep, watch or replace.</p></div>
        <button class="btn primary" id="add">${App.icon('plus')} Add supplier</button></div>
      <div class="tabs"><button data-t="score" class="on">Scorecard</button><button data-t="pay">Payables (amounts owed)</button></div>
      <div class="card"><div class="card-b flush" id="body"></div></div>`;
    el.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { tab = b.dataset.t; draw(el); } };
    el.querySelector('#add').onclick = () => edit(null, el);
    el.querySelector('#body').addEventListener('click', async (e) => {
      const ed = e.target.closest('[data-edit]'); if (ed) edit(Number(ed.dataset.edit), el);
      const p = e.target.closest('[data-pay]'); if (p) { await App.rpc('pay_invoice', { p_invoice: Number(p.dataset.pay) }); App.toast('Invoice marked paid'); draw(el); }
    });
    await draw(el);
  }
  App.init({ page: 'suppliers', title: 'Suppliers & Scorecard', group: 'Purchasing', render, onChange: (el) => draw(el), realtime: ['purchase_orders', 'supplier_invoices', 'suppliers'] });
})();
