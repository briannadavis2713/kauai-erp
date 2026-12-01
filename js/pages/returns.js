/* Returns & exchanges — scan the receipt, choose lines + reason codes, optional exchange items. */
(function () {
  const { fmt, esc, badge } = App;
  let current = null; // { order, lines }

  async function lookup(code, el) {
    code = String(code || '').trim().toUpperCase();
    if (!code) return;
    const rows = await App.select('v_sales_orders', (q) => q.eq('so_number', code));
    if (!rows.length) { App.toast(`No sale found for <b>${esc(code)}</b>`, 'err'); return; }
    const lines = await App.select('v_so_lines', (q) => q.eq('so_id', rows[0].id).order('id'));
    current = { order: rows[0], lines };
    drawOrder(el);
  }

  function drawOrder(el) {
    const box = el.querySelector('#orderBox');
    if (!current) { box.innerHTML = `<div class="empty"><div class="ico">🧾</div><b>Find the original sale</b>Scan the barcode on the receipt, or type the order number (POS-…, SO-…, WEB-… or a history order like H-…).</div>`; return; }
    const { order: o, lines } = current;
    const rate = Number(o.tax_rate);
    box.innerHTML = `
      <div class="row" style="margin-bottom:12px"><h3 class="mono">${esc(o.so_number)}</h3>${badge(o.channel)} ${badge(o.status)}
        <span class="muted">${esc(o.customer_name || 'Walk-in')} · ${esc(o.location_name)} · ${fmt.dt(o.order_date)} · ${o.discount_pct > 0 ? o.discount_pct + '% discount · ' : ''}tax ${rate}%</span></div>
      <h4 style="margin:6px 0 8px">Items coming back</h4>
      <table class="t"><thead><tr><th>Item</th><th class="num">Sold</th><th class="num">Already returned</th><th class="num">Net price</th><th>Return qty</th><th>Reason code</th><th>Goes to</th></tr></thead><tbody>
      ${lines.map((l) => `<tr data-line="${l.id}"><td>${esc(l.item_name)}</td><td class="num">${fmt.num(l.qty_fulfilled)}</td><td class="num">${fmt.num(l.qty_returned)}</td>
        <td class="num">${fmt.money(l.unit_price * (1 - o.discount_pct / 100))}</td>
        <td><input class="rq qty" type="number" min="0" max="${l.returnable}" step="1" value="0" ${l.returnable > 0 ? '' : 'disabled'}></td>
        <td><select class="rr">${App.reasonOpts('return', 'CUSTOMER_CHANGED_MIND')}</select></td><td class="dest small"></td></tr>`).join('')}</tbody></table>
      <h4 style="margin:18px 0 8px">Exchange — items going out (optional)</h4>
      <table class="t"><tbody id="ex"></tbody></table>
      <button class="btn sm" id="addEx" style="margin-top:8px">${App.icon('plus')} Add exchange item</button>
      <div class="grid g2" style="margin-top:16px">
        <div class="form-grid"><label class="f">Return to location<select id="rloc">${App.opts(App.refs.locations, 'id', 'name', o.location_id)}</select></label>
          <label class="f">Notes<input id="notes" placeholder="e.g. customer said flat taste"></label></div>
        <div class="card" style="box-shadow:none"><div class="card-b"><table class="totals" id="sum"></table></div></div>
      </div>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" id="reset">Start over</button><button class="btn coral lg" id="go">Process return / exchange</button></div>
      <div class="callout" style="margin-top:14px"><b>How it posts:</b> returned units reverse revenue (as <i>Returns &amp; allowances</i>), COGS and tax at the <i>original</i> price and cost.
        Reason <b>Quality failure</b> or <b>Damaged in transit</b> sends units to <b>quarantine</b> (not sellable); other reasons restock them. Exchange items ship out as a new sale.</div>`;
    const exRow = () => `<tr><td><select class="ei">${App.opts(App.sellable(), 'id', (i) => `${i.name} — ${fmt.money(i.price)}`, '', 'Choose product…')}</select></td><td><input class="eq qty" type="number" min="1" value="1"></td><td><button class="btn ghost sm rm">${App.icon('trash')}</button></td></tr>`;
    const recalc = () => {
      let refund = 0, exch = 0;
      box.querySelectorAll('tr[data-line]').forEach((tr) => {
        const l = lines.find((x) => x.id === Number(tr.dataset.line)), q = Number(tr.querySelector('.rq').value) || 0, r = tr.querySelector('.rr').value;
        refund += q * l.unit_price * (1 - o.discount_pct / 100) * (1 + rate / 100);
        tr.querySelector('.dest').innerHTML = q > 0 ? (['QUALITY_FAILURE', 'DAMAGED_IN_TRANSIT'].includes(r) ? badge('quarantine') : badge('restock')) : '';
      });
      box.querySelectorAll('#ex tr').forEach((tr) => { const i = App.refs.item[tr.querySelector('.ei').value]; if (i) exch += (Number(tr.querySelector('.eq').value) || 0) * i.price * (1 - o.discount_pct / 100) * (1 + rate / 100); });
      const net = exch - refund;
      box.querySelector('#sum').innerHTML = `<tr><td>Refund for returned items (incl. tax)</td><td>${fmt.money(refund)}</td></tr><tr><td>Exchange items (incl. tax)</td><td>${fmt.money(exch)}</td></tr>
        <tr class="grand"><td>${net > 0.005 ? 'Customer pays' : net < -0.005 ? 'Refund to customer' : 'Even exchange'}</td><td>${fmt.money(Math.abs(net))}</td></tr>`;
    };
    box.addEventListener('input', recalc); box.addEventListener('change', recalc);
    box.querySelector('#addEx').onclick = () => { box.querySelector('#ex').insertAdjacentHTML('beforeend', exRow()); recalc(); };
    box.querySelector('#ex').onclick = (e) => { const r = e.target.closest('.rm'); if (r) { r.closest('tr').remove(); recalc(); } };
    box.querySelector('#reset').onclick = () => { current = null; drawOrder(el); };
    box.querySelector('#go').onclick = async (e) => {
      const ret = [...box.querySelectorAll('tr[data-line]')].map((tr) => ({ so_line_id: Number(tr.dataset.line), qty: Number(tr.querySelector('.rq').value) || 0, reason_code: tr.querySelector('.rr').value })).filter((x) => x.qty > 0);
      const ex = [...box.querySelectorAll('#ex tr')].map((tr) => ({ item_id: Number(tr.querySelector('.ei').value), qty: Number(tr.querySelector('.eq').value) || 0 })).filter((x) => x.item_id && x.qty > 0);
      if (!ret.length && !ex.length) { App.toast('Enter a return quantity or an exchange item.', 'err'); return; }
      e.target.disabled = true;
      try {
        const r = await App.rpc('process_return', { p_so: o.id, p_location: Number(box.querySelector('#rloc').value), p_return_lines: ret, p_exchange_lines: ex, p_notes: box.querySelector('#notes').value || null });
        App.modal({ title: `${r.rma_number} processed`, narrow: true, body: `<p>${badge(r.type)} for ${esc(o.so_number)}</p><table class="totals">
          <tr><td>Refund (returned items)</td><td>${fmt.money(r.refund)}</td></tr><tr><td>Exchange items</td><td>${fmt.money(r.exchange)}</td></tr>
          <tr class="grand"><td>${r.net > 0 ? 'Collect from customer' : r.net < 0 ? 'Refund customer' : 'Even exchange'}</td><td>${fmt.money(Math.abs(r.net))}</td></tr></table>
          <p class="muted small">Inventory, quarantine, revenue, COGS and the P&amp;L have been updated.</p>`, actions: [{ label: 'Done', cls: 'primary' }] });
        await lookup(o.so_number, el); await loadRecent(el);
      } catch (x) { e.target.disabled = false; }
    };
    recalc();
  }

  async function loadRecent(el) {
    const rows = await App.select('v_returns', (q) => q.order('created_at', { ascending: false }).limit(40));
    el.querySelector('#recent').innerHTML = rows.length ? `<table class="t"><thead><tr><th>RMA</th><th>Type</th><th>Original sale</th><th>Customer</th><th>Items</th><th>Reasons</th><th class="num">Refund</th><th class="num">Exchange</th><th class="num">Net</th><th>Date</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td class="mono">${esc(r.rma_number)}</td><td>${badge(r.return_type)}</td><td class="mono">${esc(r.so_number || '')}</td><td>${esc(r.customer_name || 'Walk-in')}</td>
        <td class="small">${esc(r.items || '')}</td><td class="small">${esc(r.reasons || '—')}</td><td class="num">${fmt.money(r.refund_amount)}</td><td class="num">${fmt.money(r.exchange_amount)}</td>
        <td class="num">${fmt.money(r.net_amount)}</td><td class="nowrap">${fmt.short(r.created_at)}</td></tr>`).join('')}</tbody></table>`
      : '<div class="empty"><b>No returns yet</b></div>';
  }

  async function render(el) {
    el.innerHTML = `
      <div class="page-head"><div><h1>Returns &amp; Exchanges</h1><p>Process a customer return or swap items. Quality failures are quarantined with a reason code; revenue, COGS and tax are reversed automatically.</p></div></div>
      <div class="card"><div class="card-b"><div class="scanbar"><input id="code" class="scan-input" placeholder="Scan receipt barcode or type order # (e.g. POS-100001)" autocomplete="off">
        <button class="btn" id="cam">${App.icon('camera')} Camera</button><button class="btn primary" id="find">Find sale</button></div></div>
        <div class="card-b" id="orderBox" style="border-top:1px solid var(--line)"></div></div>
      <div class="card" style="margin-top:16px"><div class="card-h"><h3>Recent returns &amp; exchanges</h3></div><div class="card-b flush table-wrap" id="recent"></div></div>`;
    const code = el.querySelector('#code');
    code.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lookup(code.value, el); code.value = ''; } });
    el.querySelector('#find').onclick = () => { lookup(code.value, el); code.value = ''; };
    el.querySelector('#cam').onclick = () => App.Scanner.camera((c) => lookup(c, el), 'Scan receipt');
    App.Scanner.listen((c) => lookup(c, el));
    drawOrder(el);
    await loadRecent(el);
    const q = new URLSearchParams(location.search).get('so'); if (q) lookup(q, el);
  }
  App.init({ page: 'returns', title: 'Returns & Exchanges', group: 'Sales', render, onChange: (el) => loadRecent(el), realtime: ['returns'] });
})();
