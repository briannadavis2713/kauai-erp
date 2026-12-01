/* Executive dashboard — KPI tiles, alerts, 30-day sales trend, live activity feed. */
(function () {
  const { fmt, esc, badge } = App;
  async function render(el) {
    const start = App.addDays(App.today(), -29);
    const [k, days, top, feed] = await Promise.all([
      App.rpc('dashboard_kpis'),
      App.rpc('sales_summary', { p_start: start, p_end: App.today() }),
      App.rpc('top_sellers', { p_start: start, p_end: App.today(), p_limit: 6 }),
      App.select('v_txns', (q) => q.neq('txn_type', 'OPENING').order('created_at', { ascending: false }).limit(12))
    ]);
    const d = k.same_day_last_week ? (k.today_sales - k.same_day_last_week) / k.same_day_last_week * 100 : null;
    const tile = (lbl, val, sub, cls = '', href) => `<div class="kpi ${cls}">${href ? `<a href="${href}">` : ''}<div class="lbl">${lbl}</div><div class="val">${val}</div><div class="sub">${sub}</div>${href ? '</a>' : ''}</div>`;
    el.innerHTML = `
      <div class="page-head"><div><h1>Good ${new Date().getHours() < 12 ? 'morning' : 'afternoon'}, ${esc((App.profile.full_name || '').split(' ')[0])}</h1>
        <p>Live snapshot of sales, inventory, supply and payables. Every number is calculated from transactions in the database and refreshes when anyone changes data.</p></div>
        <div class="row"><a class="btn" href="reports.html">${App.icon('reports')} Reports</a><a class="btn primary" href="pos.html">${App.icon('pos')} New sale</a></div></div>
      <div class="kpis">
        ${tile("Today's sales", fmt.money(k.today_sales), d == null ? `${k.today_orders} orders today` : `<span class="${d >= 0 ? 'delta-up' : 'delta-down'}">${d >= 0 ? '▲' : '▼'} ${fmt.pct(Math.abs(d), 0)}</span> vs same day last week · ${k.today_orders} orders`, 'good', 'reports.html')}
        ${tile('Gross margin (30 days)', fmt.pct(k.margin_30d_pct), `on ${fmt.money(k.sales_30d, 0)} net sales`, '', 'financials.html')}
        ${tile('Stockouts at DCs', k.stockouts, `${k.below_rop} items below reorder point`, k.stockouts ? 'bad' : 'good', 'inventory.html')}
        ${tile('Late purchase orders', k.late_pos, `past expected receipt date`, k.late_pos ? 'bad' : 'good', 'purchasing.html')}
        ${tile('Open sales orders', k.open_sos, `${k.backorders} backordered`, k.backorders ? 'warn' : '', 'sales-orders.html')}
        ${tile('Inventory value', fmt.money(k.inventory_value, 0), `${fmt.money(k.quarantine_value, 0)} on quality hold`, '', 'financials.html')}
        ${tile('Payables overdue', fmt.money(k.ap_overdue, 0), `${fmt.money(k.ap_due_7d, 0)} due in next 7 days`, k.ap_overdue ? 'warn' : '', 'suppliers.html')}
        ${tile('Production WIP', k.wip_orders, 'orders in progress', '', 'production.html')}
      </div>
      <div class="grid g-2-1">
        <div class="card"><div class="card-h"><h3>Net sales — last 30 days</h3><span class="muted small">bars = daily · line = 7-day average</span></div>
          <div class="card-b"><div style="height:280px"><canvas id="c1"></canvas></div></div></div>
        <div class="card"><div class="card-h"><h3>Alerts</h3><span class="badge b-coral plain">${k.alerts.length}</span></div>
          <div class="card-b flush scroll-y" style="max-height:330px">${k.alerts.length ? `<ul class="alert-list">${k.alerts.map((a) =>
            `<li><span class="dot sev${a.sev}"></span><div><b class="small">${esc(a.type)}</b><div>${esc(a.msg)}</div></div><a class="btn sm ghost" href="${a.link}" style="margin-left:auto">Open</a></li>`).join('')}</ul>`
            : '<div class="empty"><div class="ico">🌴</div><b>All clear</b>No stockouts, late POs or overdue bills.</div>'}</div></div>
      </div>
      <div class="grid g2" style="margin-top:16px">
        <div class="card"><div class="card-h"><h3>Top sellers — 30 days</h3><a class="small" href="reports.html">All reports →</a></div>
          <div class="card-b flush"><table class="t"><thead><tr><th>Item</th><th class="num">Units</th><th class="num">Net sales</th><th class="num">Margin</th></tr></thead>
          <tbody>${top.map((t) => `<tr><td><span class="badge plain" style="background:${App.swatch(t.item_name)}22;color:${App.swatch(t.item_name)}">●</span> ${esc(t.item_name)}</td><td class="num">${fmt.num(t.units)}</td><td class="num">${fmt.money(t.net_sales, 0)}</td><td class="num">${fmt.pct(t.margin_pct)}</td></tr>`).join('')}</tbody></table></div></div>
        <div class="card"><div class="card-h"><h3>Live activity</h3><span class="muted small">latest inventory movements</span></div>
          <div class="card-b flush">${feed.length ? `<table class="t compact"><tbody>${feed.map((t) => `<tr><td class="nowrap small muted">${fmt.dt(t.created_at)}</td>
            <td>${badge(t.txn_type, t.txn_type.replace('_', ' ').toLowerCase())}</td><td>${esc(t.item_name)}<div class="small muted">${esc(t.location_name)}${t.reason_code ? ' · ' + esc(t.reason_code) : ''}</div></td>
            <td class="num ${t.qty < 0 ? 'delta-down' : 'delta-up'}">${t.qty > 0 ? '+' : ''}${fmt.qty(t.qty)}</td></tr>`).join('')}</tbody></table>`
            : '<div class="empty"><b>No activity yet today</b>Ring a sale or receive a PO and it will appear here instantly.</div>'}</div></div>
      </div>`;
    const ma = days.map((_, i) => { const w = days.slice(Math.max(0, i - 6), i + 1); return w.reduce((s, r) => s + Number(r.net_sales), 0) / w.length; });
    App.chart(document.getElementById('c1'), {
      data: { labels: days.map((r) => fmt.short(r.day)),
        datasets: [{ type: 'bar', label: 'Net sales', data: days.map((r) => r.net_sales), backgroundColor: '#14a3a155', borderRadius: 4 },
                   { type: 'line', label: '7-day avg', data: ma, borderColor: '#f26b55', pointRadius: 0, tension: .3, borderWidth: 2 }] },
      options: { scales: { y: { ticks: { callback: (v) => '$' + (v / 1000) + 'k' } }, x: { grid: { display: false } } } }
    });
  }
  App.init({ page: 'dashboard', title: 'Executive Dashboard', group: 'Overview', render,
    realtime: ['inventory', 'sales_orders', 'purchase_orders', 'production_orders', 'returns', 'supplier_invoices'] });
})();
