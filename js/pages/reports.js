/* Manager reports — sales by day/week, top sellers, customers, low stock w/ suggested orders, inventory by location, supplier performance. */
(function () {
  const { fmt, esc, badge } = App;
  let days = 90, grain = 'week';

  const weekKey = (iso) => { const d = new Date(iso + 'T12:00:00'); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return d.toLocaleDateString('en-CA'); };

  async function draw(el) {
    const s = App.addDays(App.today(), -days + 1), e = App.today();
    const [daily, top, cust, plan, inv, sup] = await Promise.all([
      App.rpc('sales_summary', { p_start: s, p_end: e }), App.rpc('top_sellers', { p_start: s, p_end: e, p_limit: 10 }), App.rpc('sales_by_customer', { p_start: s, p_end: e }),
      App.select('v_item_planning', (q) => q.order('order_by_date')), App.select('v_inventory', (q) => q.limit(1000)), App.select('v_supplier_scorecard', (q) => q.order('score'))]);
    el.querySelectorAll('#rng button').forEach((b) => b.classList.toggle('on', Number(b.dataset.d) === days));
    el.querySelectorAll('#gr button').forEach((b) => b.classList.toggle('on', b.dataset.g === grain));

    let series = daily.map((r) => ({ k: r.day, v: Number(r.net_sales), u: Number(r.units), o: Number(r.orders) }));
    if (grain === 'week') { const m = {}; series.forEach((r) => { const k = weekKey(r.k); m[k] = m[k] || { k, v: 0, u: 0, o: 0 }; m[k].v += r.v; m[k].u += r.u; m[k].o += r.o; }); series = Object.values(m).sort((a, b) => (a.k < b.k ? -1 : 1)); }
    const totalSales = daily.reduce((a, r) => a + Number(r.net_sales), 0), totalUnits = daily.reduce((a, r) => a + Number(r.units), 0);
    el.querySelector('#salesHead').innerHTML = `${fmt.money(totalSales, 0)} net sales · ${fmt.num(totalUnits)} units · avg ${fmt.money(totalSales / days, 0)}/day`;
    App.chart(el.querySelector('#sChart'), { type: 'bar', data: { labels: series.map((r) => grain === 'week' ? 'Wk of ' + fmt.short(r.k) : fmt.short(r.k)),
      datasets: [{ label: 'Net sales', data: series.map((r) => r.v), backgroundColor: '#0f7b7c', borderRadius: 3, yAxisID: 'y' },
                 { type: 'line', label: 'Units', data: series.map((r) => r.u), borderColor: '#f26b55', pointRadius: grain === 'week' ? 3 : 0, yAxisID: 'y1', tension: .3 }] },
      options: { scales: { y: { ticks: { callback: (v) => '$' + v / 1000 + 'k' } }, y1: { position: 'right', grid: { display: false } }, x: { grid: { display: false } } } } });

    el.querySelector('#top').innerHTML = `<table class="t compact"><thead><tr><th>#</th><th>Item</th><th class="num">Units</th><th class="num">Net sales</th><th class="num">Margin</th></tr></thead><tbody>
      ${top.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.item_name)}</td><td class="num">${fmt.num(r.units)}</td><td class="num">${fmt.money(r.net_sales, 0)}</td><td class="num">${fmt.pct(r.margin_pct)}</td></tr>`).join('')}</tbody></table>`;
    const cmax = Math.max(...cust.map((c) => Number(c.net_sales)), 1);
    el.querySelector('#cust').innerHTML = `<table class="t compact"><thead><tr><th>Customer</th><th class="num">Orders</th><th class="num">Units</th><th>Net sales</th></tr></thead><tbody>
      ${cust.map((c) => `<tr><td>${esc(c.customer)}</td><td class="num">${c.orders}</td><td class="num">${fmt.num(c.units)}</td><td><div class="row" style="gap:8px;flex-wrap:nowrap"><div class="bar" style="width:110px"><i style="width:${100 * c.net_sales / cmax}%"></i></div>${fmt.money(c.net_sales, 0)}</div></td></tr>`).join('')}</tbody></table>`;

    const low = plan.filter((p) => p.avg_daily > 0 && (p.below_rop || p.order_by_date <= App.addDays(App.today(), 7)));
    el.querySelector('#low').innerHTML = low.length ? `<table class="t compact"><thead><tr><th>Item</th><th class="num">On hand</th><th class="num">Position</th><th class="num">Reorder pt</th><th class="num">Days supply</th><th class="num">Suggested qty</th><th>Order by</th><th>Source</th></tr></thead><tbody>
      ${low.map((p) => `<tr><td>${esc(p.name)} ${p.below_rop ? '<span class="badge b-red plain">below ROP</span>' : ''}</td><td class="num">${fmt.qty(p.on_hand, p.uom)}</td><td class="num">${fmt.num(p.inventory_position)}</td><td class="num">${fmt.num(p.reorder_point)}</td><td class="num">${p.days_of_supply}</td>
        <td class="num"><b>${fmt.num(p.suggested_qty || p.eoq)}</b></td><td class="${p.order_by_date <= App.today() ? 'late' : ''}">${fmt.date(p.order_by_date)}</td><td class="small">${esc(p.supplier_name || 'Production')}</td></tr>`).join('')}</tbody></table>
      <div class="card-b"><a class="btn sm" href="planning.html">Open reorder planning →</a></div>` : '<div class="empty"><b>Nothing low</b></div>';

    const locs = App.refs.locations;
    const byLoc = (l, fg) => inv.filter((r) => r.location_id === l.id && (fg ? r.item_type !== 'component' : r.item_type === 'component')).reduce((a, r) => a + Number(r.value), 0);
    App.chart(el.querySelector('#locChart'), { type: 'bar', data: { labels: locs.map((l) => l.name), datasets: [
      { label: 'Finished goods', data: locs.map((l) => byLoc(l, true)), backgroundColor: '#0f7b7c', borderRadius: 3 },
      { label: 'Components', data: locs.map((l) => byLoc(l, false)), backgroundColor: '#f26b55', borderRadius: 3 }] },
      options: { scales: { x: { stacked: true }, y: { stacked: true, ticks: { callback: (v) => '$' + v / 1000 + 'k' } } } } });
    el.querySelector('#locTable').innerHTML = `<table class="t compact"><thead><tr><th>Location</th><th class="num">FG units</th><th class="num">FG value</th><th class="num">Component value</th><th class="num">Stockouts</th></tr></thead><tbody>
      ${locs.map((l) => `<tr><td>${esc(l.name)}</td><td class="num">${fmt.num(inv.filter((r) => r.location_id === l.id && r.item_type !== 'component').reduce((a, r) => a + Number(r.on_hand), 0))}</td>
        <td class="num">${fmt.money(byLoc(l, true), 0)}</td><td class="num">${fmt.money(byLoc(l, false), 0)}</td><td class="num">${inv.filter((r) => r.location_id === l.id && r.item_type !== 'component' && r.on_hand <= 0).length}</td></tr>`).join('')}</tbody></table>`;

    el.querySelector('#sup').innerHTML = `<table class="t compact"><thead><tr><th>Supplier</th><th class="num">Quoted LT</th><th class="num">Avg actual LT</th><th class="num">Variance</th><th class="num">On-time</th><th class="num">Fill rate</th><th class="num">Owed</th><th>Rating</th></tr></thead><tbody>
      ${sup.map((r) => `<tr><td>${esc(r.name)}</td><td class="num">${r.quoted_lead_days} d</td><td class="num">${fmt.num(r.avg_actual_lead_days, 1)} d</td><td class="num ${r.avg_actual_lead_days - r.quoted_lead_days > 0.5 ? 'late' : ''}">${r.avg_actual_lead_days - r.quoted_lead_days > 0 ? '+' : ''}${fmt.num(r.avg_actual_lead_days - r.quoted_lead_days, 1)} d</td>
        <td class="num">${fmt.pct(r.on_time_pct, 0)}</td><td class="num">${fmt.pct(r.fill_rate_pct)}</td><td class="num">${fmt.money(r.amount_owed, 0)}</td><td>${badge(r.rating)}</td></tr>`).join('')}</tbody></table>`;
  }

  async function render(el) {
    el.innerHTML = `
      <div class="page-head"><div><h1>Manager Reports</h1><p>Sales trends, best sellers, low-stock with suggested order quantities and order-by dates, inventory by location and supplier performance.</p></div>
        <div class="row"><div class="seg" id="rng"><button data-d="30">30 days</button><button data-d="90">90 days</button><button data-d="214">7 months</button></div></div></div>
      <div class="card"><div class="card-h"><div><h3>Sales by ${'<span id="gl">period</span>'}</h3><div class="small muted" id="salesHead"></div></div><div class="seg" id="gr"><button data-g="day">Daily</button><button data-g="week">Weekly</button></div></div>
        <div class="card-b"><div style="height:300px"><canvas id="sChart"></canvas></div></div></div>
      <div class="grid g2" style="margin-top:16px"><div class="card"><div class="card-h"><h3>Top-selling items</h3></div><div class="card-b flush" id="top"></div></div>
        <div class="card"><div class="card-h"><h3>Sales by customer</h3></div><div class="card-b flush scroll-y" id="cust"></div></div></div>
      <div class="card" style="margin-top:16px"><div class="card-h"><h3>Low stock — suggested order quantity &amp; order-by date</h3><span class="muted small">below reorder point or due to order within 7 days</span></div><div class="card-b flush table-wrap" id="low"></div></div>
      <div class="grid g2" style="margin-top:16px"><div class="card"><div class="card-h"><h3>Inventory value by location</h3></div><div class="card-b"><div style="height:240px"><canvas id="locChart"></canvas></div></div><div class="card-b flush" id="locTable"></div></div>
        <div class="card"><div class="card-h"><h3>Supplier performance — actual vs quoted lead time</h3><a class="small" href="suppliers.html">Scorecard →</a></div><div class="card-b flush" id="sup"></div></div></div>`;
    el.querySelector('#rng').onclick = (e) => { const b = e.target.closest('button'); if (b) { days = Number(b.dataset.d); draw(el); } };
    el.querySelector('#gr').onclick = (e) => { const b = e.target.closest('button'); if (b) { grain = b.dataset.g; draw(el); } };
    await draw(el);
  }
  App.init({ page: 'reports', title: 'Manager Reports', group: 'Analytics', render, onChange: (el) => draw(el), realtime: ['sales_orders', 'inventory', 'purchase_orders'] });
})();
