/* Financials — P&L for any date range, inventory valuation at weighted average cost, inventory turnover. Live. */
(function () {
  const { fmt, esc } = App;
  const t = App.today();
  const PRESETS = { mtd: ['Month to date', t.slice(0, 8) + '01', t], d30: ['Last 30 days', App.addDays(t, -29), t], d90: ['Last 90 days', App.addDays(t, -89), t],
    ytd: ['Year to date', t.slice(0, 4) + '-01-01', t], all: ['Since go-live history', App.addDays(t, -214), t] };
  let range = { k: 'd30', s: PRESETS.d30[1], e: t };

  async function draw(el) {
    const [p, turn, inv] = await Promise.all([App.rpc('pnl', { p_start: range.s, p_end: range.e }), App.rpc('inventory_turnover', { p_start: range.s, p_end: range.e }), App.select('v_inventory', (q) => q.limit(1000))]);
    el.querySelectorAll('#pre button').forEach((b) => b.classList.toggle('on', b.dataset.k === range.k));
    el.querySelector('#rs').value = range.s; el.querySelector('#re').value = range.e;
    const line = (l, v, cls = '', note = '') => `<tr class="${cls}"><td>${l}${note ? `<div class="small muted">${note}</div>` : ''}</td><td class="num">${fmt.money(v)}</td><td class="num muted">${p.net_sales ? fmt.pct(100 * v / p.net_sales) : ''}</td></tr>`;
    el.querySelector('#pnl').innerHTML = `<table class="t"><thead><tr><th>${fmt.date(range.s)} – ${fmt.date(range.e)}</th><th class="num">Amount</th><th class="num">% of net sales</th></tr></thead><tbody>
      ${line('Gross sales', p.gross_sales)}${line('&nbsp;&nbsp;Less: discounts', -p.discounts, '', 'contract & POS discounts')}${line('&nbsp;&nbsp;Less: returns &amp; allowances', -p.returns, '', 'reversed at original net price')}
      <tr style="font-weight:700"><td>Net sales (revenue)</td><td class="num">${fmt.money(p.net_sales)}</td><td class="num">100%</td></tr>
      ${line('Cost of goods sold', -p.cogs, '', 'weighted-average cost of units shipped, net of returns')}
      <tr style="font-weight:800;background:var(--teal-50)"><td>Gross margin</td><td class="num">${fmt.money(p.gross_margin)}</td><td class="num">${fmt.pct(p.gross_margin_pct)}</td></tr>
      ${line('Inventory adjustments &amp; write-offs', -p.inventory_adjustments, '', 'cycle-count shrink, damage, scrapped quarantine')}
      <tr style="font-weight:700"><td>Margin after inventory losses</td><td class="num">${fmt.money(p.margin_after_adjustments)}</td><td class="num">${p.net_sales ? fmt.pct(100 * p.margin_after_adjustments / p.net_sales) : ''}</td></tr>
      </tbody><tfoot><tr><td class="muted" style="font-weight:500">Memo: sales tax collected (a liability, not revenue)</td><td class="num muted">${fmt.money(p.sales_tax_collected)}</td><td></td></tr></tfoot></table>`;
    el.querySelector('#byItem').innerHTML = `<table class="t compact"><thead><tr><th>Item</th><th class="num">Net sales</th><th class="num">COGS</th><th class="num">Margin</th><th class="num">GM %</th></tr></thead><tbody>
      ${p.by_item.map((r) => `<tr><td>${esc(r.item)}</td><td class="num">${fmt.money(r.net_sales, 0)}</td><td class="num">${fmt.money(r.cogs, 0)}</td><td class="num">${fmt.money(r.net_sales - r.cogs, 0)}</td><td class="num">${r.net_sales ? fmt.pct(100 * (r.net_sales - r.cogs) / r.net_sales) : '—'}</td></tr>`).join('')}</tbody></table>`;
    App.chart(el.querySelector('#mChart'), { data: { labels: p.by_month.map((m) => new Date(m.month + '-15').toLocaleDateString('en-US', { month: 'short', year: '2-digit' })),
      datasets: [{ type: 'bar', label: 'Net sales', data: p.by_month.map((m) => m.net_sales), backgroundColor: '#0f7b7c', borderRadius: 4, yAxisID: 'y' },
        { type: 'bar', label: 'COGS', data: p.by_month.map((m) => m.cogs), backgroundColor: '#f26b55', borderRadius: 4, yAxisID: 'y' },
        { type: 'line', label: 'Gross margin %', data: p.by_month.map((m) => m.net_sales ? 100 * (m.net_sales - m.cogs) / m.net_sales : null), borderColor: '#d9a400', yAxisID: 'y1', tension: .3 }] },
      options: { scales: { y: { ticks: { callback: (v) => '$' + v / 1000 + 'k' } }, y1: { position: 'right', min: 0, max: 100, grid: { display: false }, ticks: { callback: (v) => v + '%' } } } } });

    // valuation pivot
    const locs = App.refs.locations, items = App.refs.items;
    const val = (i, l) => inv.filter((r) => r.item_id === i && (l == null || r.location_id === l)).reduce((s, r) => s + Number(r.value), 0);
    const qv = inv.reduce((s, r) => s + Number(r.quarantine_value), 0);
    el.querySelector('#val').innerHTML = `<table class="t compact"><thead><tr><th>Item</th><th class="num">Avg cost</th>${locs.map((l) => `<th class="num">${esc(l.code)}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>
      ${items.map((i) => { const tot = val(i.id); if (!tot) return ''; const rs = inv.filter((r) => r.item_id === i.id && r.on_hand > 0);
        const wac = rs.reduce((s, r) => s + Number(r.value), 0) / Math.max(rs.reduce((s, r) => s + Number(r.on_hand), 0), 1e-9);
        return `<tr><td>${esc(i.name)}</td><td class="num">${fmt.money(wac, 4)}</td>${locs.map((l) => `<td class="num">${val(i.id, l.id) ? fmt.money(val(i.id, l.id), 0) : '<span class="muted">·</span>'}</td>`).join('')}<td class="num"><b>${fmt.money(tot, 0)}</b></td></tr>`; }).join('')}</tbody>
      <tfoot><tr><td colspan="2">Total sellable inventory</td>${locs.map((l) => `<td class="num">${fmt.money(inv.filter((r) => r.location_id === l.id).reduce((s, r) => s + Number(r.value), 0), 0)}</td>`).join('')}<td class="num">${fmt.money(turn.inventory_value, 0)}</td></tr>
      <tr><td colspan="${locs.length + 2}" class="muted" style="font-weight:500">Plus quality-hold (quarantine) inventory</td><td class="num">${fmt.money(qv, 0)}</td></tr></tfoot></table>`;
    el.querySelector('#turn').innerHTML = `
      <div class="kpis" style="grid-template-columns:repeat(2,1fr)"><div class="kpi good"><div class="lbl">Inventory turnover</div><div class="val">${turn.turnover ?? '—'}×</div><div class="sub">annualized COGS ÷ inventory value</div></div>
      <div class="kpi"><div class="lbl">Days of inventory</div><div class="val">${turn.days_on_hand ?? '—'}</div><div class="sub">365 ÷ turnover</div></div></div>
      <div class="formula">COGS in period ${fmt.money(turn.cogs, 0)} over ${turn.days} days → annualized ${fmt.money(turn.annualized_cogs, 0)}<br>÷ inventory at WAC ${fmt.money(turn.inventory_value, 0)} (finished goods ${fmt.money(turn.fg_value, 0)} + components ${fmt.money(turn.component_value, 0)}) = <b>${turn.turnover}×</b></div>
      <table class="t compact" style="margin-top:12px"><thead><tr><th>Finished good</th><th class="num">Inventory value</th><th class="num">COGS (period)</th><th class="num">Turns / yr</th></tr></thead><tbody>
      ${turn.by_item.map((r) => `<tr><td>${esc(r.item)}</td><td class="num">${fmt.money(r.value, 0)}</td><td class="num">${fmt.money(r.cogs, 0)}</td><td class="num"><b>${r.turnover ?? '—'}</b></td></tr>`).join('')}</tbody></table>`;
  }

  async function render(el) {
    el.innerHTML = `
      <div class="page-head"><div><h1>Financials</h1><p>Profit &amp; loss, inventory valuation and turnover, calculated from the transaction ledger every time this page loads — and refreshed live when anyone sells, returns, receives or adjusts.</p></div>
        <div class="row"><div class="seg" id="pre">${Object.entries(PRESETS).map(([k, v]) => `<button data-k="${k}">${v[0]}</button>`).join('')}</div>
        <input type="date" id="rs"><span class="muted">to</span><input type="date" id="re"></div></div>
      <div class="grid g2"><div class="card"><div class="card-h"><h3>Profit &amp; Loss</h3><span class="badge b-green">Live</span></div><div class="card-b flush" id="pnl"></div></div>
        <div class="card"><div class="card-h"><h3>Monthly trend</h3></div><div class="card-b"><div style="height:300px"><canvas id="mChart"></canvas></div></div></div></div>
      <div class="grid g-1-2" style="margin-top:16px"><div class="card"><div class="card-h"><h3>Margin by item</h3></div><div class="card-b flush scroll-y" id="byItem"></div></div>
        <div class="card"><div class="card-h"><h3>Inventory turnover</h3></div><div class="card-b" id="turn"></div></div></div>
      <div class="card" style="margin-top:16px"><div class="card-h"><h3>Inventory valuation — weighted average cost, by item × location</h3><span class="muted small">WAC is recalculated on every receipt: (old qty × old cost + new qty × new cost) ÷ total qty</span></div><div class="card-b flush table-wrap" id="val"></div></div>`;
    el.querySelector('#pre').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; range = { k: b.dataset.k, s: PRESETS[b.dataset.k][1], e: PRESETS[b.dataset.k][2] }; draw(el); };
    el.querySelector('#rs').onchange = (e) => { range = { ...range, k: '', s: e.target.value }; draw(el); };
    el.querySelector('#re').onchange = (e) => { range = { ...range, k: '', e: e.target.value }; draw(el); };
    await draw(el);
  }
  App.init({ page: 'financials', title: 'Financials', group: 'Analytics', render, onChange: (el) => draw(el), realtime: ['inventory', 'sales_orders', 'returns'] });
})();
