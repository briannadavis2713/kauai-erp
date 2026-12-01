/* Forecast & What-If — moving-average + trend + day-of-week seasonality forecast with backtested accuracy,
   and a live what-if panel (lead time, demand, S, H, safety stock) showing EOQ, ROP, cost and MRP impact. */
(function () {
  const { fmt, esc } = App;
  let plan = [], itemId = null, mrpRows = [], sc = null;

  // ---------- forecasting ----------
  function weekly(daily) {
    // group the zero-filled daily series into Monday-start weeks; drop the partial current week
    const out = []; let cur = null;
    daily.forEach((r) => {
      const d = new Date(r.day + 'T12:00:00'), dow = (d.getDay() + 6) % 7;
      if (!cur || dow === 0) { cur = { start: r.day, units: 0, n: 0 }; out.push(cur); }
      cur.units += Number(r.units); cur.n++;
    });
    return out.filter((w) => w.n === 7);
  }
  function forecast(daily) {
    const wk = weekly(daily);
    const last12 = wk.slice(-12), n = last12.length;
    const ma4 = wk.slice(-4).reduce((s, w) => s + w.units, 0) / Math.min(4, wk.length);
    const xs = last12.map((_, i) => i), xb = (n - 1) / 2, yb = last12.reduce((s, w) => s + w.units, 0) / n;
    const slope = last12.reduce((s, w, i) => s + (i - xb) * (w.units - yb), 0) / Math.max(last12.reduce((s, _, i) => s + (i - xb) ** 2, 0), 1);
    // day-of-week index from the last 12 weeks
    const recent = daily.slice(-84), avg = recent.reduce((s, r) => s + Number(r.units), 0) / Math.max(recent.length, 1);
    const dowIdx = [0, 1, 2, 3, 4, 5, 6].map((k) => { const ds = recent.filter((r) => (new Date(r.day + 'T12:00:00').getDay() + 6) % 7 === k); return ds.reduce((s, r) => s + Number(r.units), 0) / Math.max(ds.length, 1) / (avg || 1); });
    // seasonal index by month (history)
    const months = {}; daily.forEach((r) => { const m = r.day.slice(0, 7); months[m] = months[m] || { s: 0, n: 0 }; months[m].s += Number(r.units); months[m].n++; });
    const all = daily.reduce((s, r) => s + Number(r.units), 0) / daily.length;
    const season = Object.entries(months).filter(([, v]) => v.n >= 20).map(([m, v]) => ({ m, idx: v.s / v.n / all }));
    // backtest: forecast each of the last 8 weeks with the 4-week MA of the weeks before it
    const bt = wk.slice(-12).map((w, i, arr) => i >= 4 ? { a: w.units, f: arr.slice(i - 4, i).reduce((s, x) => s + x.units, 0) / 4 } : null).filter(Boolean).slice(-8);
    const mape = bt.length ? 100 * bt.reduce((s, x) => s + Math.abs(x.a - x.f) / Math.max(x.a, 1), 0) / bt.length : null;
    const fut = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => ({ start: App.addDays(wk[wk.length - 1].start, 7 * k), units: Math.max(0, ma4 + slope * (k + 1.5)) }));
    return { wk, ma4, slope, dowIdx, season, mape, fut, fcDaily: fut.slice(0, 4).reduce((s, w) => s + w.units, 0) / 28 };
  }

  // ---------- what-if math ----------
  function calc(p, s) {
    const d = p.avg_daily * (1 + s.demand / 100), D = d * 365, H = p.unit_cost * s.hold / 100;
    const eoq = d > 0 && H > 0 ? Math.sqrt(2 * D * s.S / H) : 0, ss = d * s.ssd, rop = d * s.lt + ss;
    const orders = eoq ? D / eoq : 0;
    return { d, D, H, eoq, ss, rop, orders, cycle: orders ? 365 / orders : 0, avgInv: eoq / 2 + ss, ordCost: orders * s.S, holdCost: (eoq / 2 + ss) * H, total: orders * s.S + (eoq / 2 + ss) * H };
  }
  function mrpCalc(s, lt) {
    let proj = mrpRows.length ? Number(mrpRows[0].on_hand) : 0;
    return mrpRows.map((w) => {
      const g = Number(w.gross) * (1 + s.demand / 100); proj = proj + Number(w.scheduled_receipts) - g;
      let net = 0; if (proj < 0) { net = -proj; proj = 0; }
      return { week: w.week, start: w.week_start, g, sr: Number(w.scheduled_receipts), proj, net, ob: net > 0 ? App.addDays(w.week_start, -lt) : null };
    });
  }

  function drawWhatIf(el) {
    const p = plan.find((x) => x.item_id === itemId);
    const base = { lt: p.lead_time_days, demand: 0, S: Number(p.ordering_cost), hold: Number(p.holding_pct) * 100, ssd: Number(p.ss_days) };
    sc = sc || { ...base };
    const b = calc(p, base), n = calc(p, sc);
    const rowv = (l, a, c, f, better) => { const diff = c - a; const cls = Math.abs(diff) < 1e-9 ? '' : (better === 'lower' ? diff < 0 : diff > 0) ? 'delta-up' : 'delta-down';
      return `<tr><td>${l}</td><td class="num">${f(a)}</td><td class="num"><b>${f(c)}</b></td><td class="num ${cls}">${Math.abs(diff) < 1e-9 ? '—' : (diff > 0 ? '+' : '') + f(diff)}</td></tr>`; };
    const u = esc(p.uom);
    el.querySelector('#wiOut').innerHTML = `<table class="t compact"><thead><tr><th></th><th class="num">Today</th><th class="num">Scenario</th><th class="num">Change</th></tr></thead><tbody>
      ${rowv('Avg daily demand (' + u + ')', b.d, n.d, (v) => fmt.num(v, 1))}
      ${rowv('EOQ (' + u + ')', b.eoq, n.eoq, (v) => fmt.num(v, 0))}
      ${rowv('Safety stock (' + u + ')', b.ss, n.ss, (v) => fmt.num(v, 0))}
      ${rowv('<b>Reorder point</b> (' + u + ')', b.rop, n.rop, (v) => fmt.num(v, 0))}
      ${rowv('Orders per year', b.orders, n.orders, (v) => fmt.num(v, 1))}
      ${rowv('Average inventory (' + u + ')', b.avgInv, n.avgInv, (v) => fmt.num(v, 0), 'lower')}
      ${rowv('Annual ordering cost', b.ordCost, n.ordCost, (v) => fmt.money(v, 0), 'lower')}
      ${rowv('Annual holding cost', b.holdCost, n.holdCost, (v) => fmt.money(v, 0), 'lower')}
      ${rowv('<b>Total annual cost</b>', b.total, n.total, (v) => fmt.money(v, 0), 'lower')}</tbody></table>`;
    // sawtooth simulation: 120 days, order EOQ at ROP, arrives after lead time
    const sim = (r, s) => { const pts = []; let oh = r.rop + r.eoq * 0.6, pipe = []; for (let t = 0; t < 120; t++) {
      pipe = pipe.filter((o) => (o.at === t ? ((oh += o.q), false) : true)); oh = Math.max(oh - r.d, 0);
      const pos = oh + pipe.reduce((a, o) => a + o.q, 0); if (pos <= r.rop && r.eoq > 0) pipe.push({ at: t + Math.max(s.lt, 1), q: r.eoq }); pts.push(oh); } return pts; };
    App.chart(el.querySelector('#saw'), { type: 'line', data: { labels: [...Array(120).keys()].map((t) => 'Day ' + t),
      datasets: [{ label: 'On hand — today', data: sim(b, base), borderColor: '#a9b6b3', pointRadius: 0, borderWidth: 1.5 },
        { label: 'On hand — scenario', data: sim(n, sc), borderColor: '#0f7b7c', pointRadius: 0, borderWidth: 2.2 },
        { label: 'Scenario reorder point', data: Array(120).fill(n.rop), borderColor: '#f26b55', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.5 }] },
      options: { scales: { x: { ticks: { maxTicksLimit: 8 }, grid: { display: false } } }, plugins: { legend: { position: 'bottom' } } } });
    // MRP impact
    const m0 = mrpCalc(base, base.lt), m1 = mrpCalc(sc, sc.lt);
    el.querySelector('#wiMrp').innerHTML = mrpRows.length ? `<table class="t compact"><thead><tr><th></th>${m1.map((w) => `<th class="num">Wk ${w.week}<div class="small muted">${fmt.short(w.start)}</div></th>`).join('')}</tr></thead><tbody>
      <tr><td>Gross req. (scenario)</td>${m1.map((w) => `<td class="num">${fmt.num(w.g, w.g < 100 ? 1 : 0)}</td>`).join('')}</tr>
      <tr><td>Scheduled receipts</td>${m1.map((w) => `<td class="num">${fmt.num(w.sr, 0)}</td>`).join('')}</tr>
      <tr><td>Net req. — today</td>${m0.map((w) => `<td class="num muted">${w.net ? fmt.num(w.net, w.net < 100 ? 1 : 0) : '·'}</td>`).join('')}</tr>
      <tr style="background:var(--coral-50);font-weight:700"><td>Net req. — scenario</td>${m1.map((w) => `<td class="num">${w.net ? fmt.num(w.net, w.net < 100 ? 1 : 0) : '·'}</td>`).join('')}</tr>
      <tr><td>Order-by — scenario</td>${m1.map((w) => `<td class="num ${w.ob && w.ob < App.today() ? 'late' : ''}">${w.ob ? fmt.short(w.ob) : ''}</td>`).join('')}</tr></tbody></table>
      <p class="muted small" style="padding:0 12px">Lot-for-lot MRP for this item from open sales orders (rubric method). Order-by date = week start − scenario lead time.</p>` : '<p class="muted">No MRP activity for this item.</p>';
    el.querySelectorAll('[data-k]').forEach((inp) => { inp.value = sc[inp.dataset.k]; const o = el.querySelector(`#v_${inp.dataset.k}`); if (o) o.textContent = inp.dataset.k === 'S' ? fmt.money(sc.S, 0) : inp.dataset.k === 'demand' ? (sc.demand > 0 ? '+' : '') + sc.demand + '%' : inp.dataset.k === 'hold' ? sc.hold + '%' : sc[inp.dataset.k] + ' d'; });
  }

  async function drawItem(el) {
    const p = plan.find((x) => x.item_id === itemId);
    sc = null;
    const fgId = p.item_type !== 'component' ? p.item_id : null;
    const [daily, mrp] = await Promise.all([fgId || el.querySelector('#fcAll').checked ? App.rpc('daily_item_sales', { p_item: fgId, p_days: 210 }) : Promise.resolve(null),
      App.rpc('mrp_plan', { p_net_parents: false, p_lot: 'LFL' })]);
    mrpRows = mrp.filter((r) => r.item_id === itemId);
    const fbox = el.querySelector('#fc');
    if (daily) {
      const f = forecast(daily);
      const fRop = f.fcDaily * p.lead_time_days + f.fcDaily * p.ss_days;
      fbox.querySelector('#fcStats').innerHTML = `
        <div class="kpi"><div class="lbl">4-week moving avg</div><div class="val">${fmt.num(f.ma4)}</div><div class="sub">units / week</div></div>
        <div class="kpi ${f.slope >= 0 ? 'good' : 'warn'}"><div class="lbl">Trend (12 wks)</div><div class="val">${f.slope >= 0 ? '+' : ''}${fmt.num(f.slope, 0)}</div><div class="sub">units / week per week</div></div>
        <div class="kpi"><div class="lbl">Forecast accuracy</div><div class="val">${f.mape != null ? fmt.pct(100 - f.mape, 0) : '—'}</div><div class="sub">backtest MAPE ${fmt.pct(f.mape)} (last 8 wks)</div></div>
        <div class="kpi"><div class="lbl">Forecast-based ROP</div><div class="val">${fgId ? fmt.num(fRop) : '—'}</div><div class="sub">${fgId ? `vs ${fmt.num(p.reorder_point)} from history` : 'select a single product'}</div></div>`;
      App.chart(fbox.querySelector('#fcChart'), { type: 'line', data: { labels: f.wk.slice(-20).map((w) => fmt.short(w.start)).concat(f.fut.map((w) => fmt.short(w.start))),
        datasets: [{ label: 'Actual weekly units', data: f.wk.slice(-20).map((w) => w.units).concat(f.fut.map(() => null)), borderColor: '#0f7b7c', backgroundColor: '#0f7b7c22', fill: true, tension: .25 },
          { label: 'Forecast (MA + trend)', data: f.wk.slice(-20).map((w, i, a) => (i === a.length - 1 ? w.units : null)).concat(f.fut.map((w) => w.units)), borderColor: '#f26b55', borderDash: [6, 4], tension: .25 }] },
        options: { scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } } } } });
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      App.chart(fbox.querySelector('#dowChart'), { type: 'bar', data: { labels: days, datasets: [{ label: 'Day-of-week index', data: f.dowIdx, backgroundColor: f.dowIdx.map((v) => (v >= 1 ? '#0f7b7c' : '#a9b6b3')), borderRadius: 4 }] }, options: { plugins: { legend: { display: false } } } });
      App.chart(fbox.querySelector('#seaChart'), { type: 'bar', data: { labels: f.season.map((s) => new Date(s.m + '-15').toLocaleDateString('en-US', { month: 'short' })),
        datasets: [{ label: 'Seasonal index by month', data: f.season.map((s) => s.idx), backgroundColor: f.season.map((s) => (s.idx >= 1 ? '#f26b55' : '#a9b6b3')), borderRadius: 4 }] }, options: { plugins: { legend: { display: false } } } });
      fbox.querySelector('#fcTable').innerHTML = `<table class="t compact"><thead><tr><th>Week of</th>${f.fut.slice(0, 4).map((w) => `<th class="num">${fmt.short(w.start)}</th>`).join('')}</tr></thead>
        <tbody><tr><td>Forecast units</td>${f.fut.slice(0, 4).map((w) => `<td class="num"><b>${fmt.num(w.units)}</b></td>`).join('')}</tr>
        <tr><td class="small muted">Peak day (×${fmt.num(Math.max(...f.dowIdx), 2)})</td>${f.fut.slice(0, 4).map((w) => `<td class="num small muted">${fmt.num(w.units / 7 * Math.max(...f.dowIdx))}</td>`).join('')}</tr></tbody></table>`;
      fbox.classList.remove('hidden');
    } else fbox.classList.add('hidden');
    el.querySelector('#wiTitle').innerHTML = `${esc(p.name)} <span class="muted small">· ${esc(p.supplier_name || 'made in-house')} · unit cost ${fmt.money(p.unit_cost, 4)}/${esc(p.uom)}</span>`;
    el.querySelector('#applyLt').classList.toggle('hidden', !(p.supplier_id && ['manager', 'warehouse'].includes(App.profile.role)));
    drawWhatIf(el);
  }

  async function render(el) {
    plan = (await App.select('v_item_planning', (q) => q.order('item_type', { ascending: false }).order('name'))).filter((p) => p.avg_daily > 0);
    itemId = itemId || plan.find((p) => p.name === 'Pineapple')?.item_id || plan[0].item_id;
    const isMgr = App.profile.role === 'manager';
    el.innerHTML = `
      <div class="page-head"><div><h1>Forecast &amp; What-If</h1><p>Forecast demand from sales history (4-week moving average + trend, with weekday and summer seasonality) and test decisions before making them: change lead time, demand, ordering or holding cost and instantly see EOQ, reorder point, total cost and MRP order-by dates move.</p></div>
        <label class="f">Item<select id="it">${App.opts(plan, 'item_id', (p) => `${p.item_type === 'component' ? 'Component · ' : ''}${p.name}`, itemId)}</select></label></div>
      <div class="card" id="fc"><div class="card-h"><h3>Demand forecast</h3><label class="small row"><input type="checkbox" id="fcAll"> show total of all products for components</label></div>
        <div class="card-b"><div class="kpis" id="fcStats"></div>
          <div class="grid g-2-1"><div><div style="height:270px"><canvas id="fcChart"></canvas></div><div id="fcTable" style="margin-top:12px"></div></div>
          <div class="stack"><div><h4>Weekday pattern</h4><div style="height:120px"><canvas id="dowChart"></canvas></div></div><div><h4>Summer seasonality (history)</h4><div style="height:120px"><canvas id="seaChart"></canvas></div></div></div></div></div></div>
      <div class="card" style="margin-top:16px"><div class="card-h"><h3>What-if: <span id="wiTitle"></span></h3><div class="row"><button class="btn sm" id="reset">Reset</button>
          <button class="btn sm hidden" id="applyLt">Save lead time to supplier</button>${isMgr ? '<button class="btn sm primary" id="applyS">Save S, H &amp; safety stock to Settings</button>' : ''}</div></div>
        <div class="card-b"><div class="grid g3">
          <div class="stack">
            ${[['lt', 'Lead time', 0, 60, 1], ['demand', 'Demand change', -50, 100, 5], ['S', 'Ordering cost S ($/order)', 10, 500, 5], ['hold', 'Holding cost H (% of cost / yr)', 5, 60, 1], ['ssd', 'Safety stock (days of demand)', 0, 30, 1]].map(([k, l, a, b, st]) =>
              `<label class="f"><span class="row between"><span>${l}</span><b id="v_${k}"></b></span><input type="range" data-k="${k}" min="${a}" max="${b}" step="${st}" style="padding:0"></label>`).join('')}
            <div class="formula small">EOQ = √(2·D·S / H) · ROP = d·L + SS<br>Total cost = (D/Q)·S + (Q/2 + SS)·H</div></div>
          <div id="wiOut"></div>
          <div><div style="height:250px"><canvas id="saw"></canvas></div></div></div>
          <h4 style="margin:18px 0 8px">MRP impact (next 4 weeks)</h4><div id="wiMrp" class="table-wrap"></div></div></div>`;
    el.querySelector('#it').onchange = (e) => { itemId = Number(e.target.value); drawItem(el); };
    el.querySelector('#fcAll').onchange = () => drawItem(el);
    el.querySelectorAll('[data-k]').forEach((inp) => inp.addEventListener('input', () => { sc[inp.dataset.k] = Number(inp.value); drawWhatIf(el); }));
    el.querySelector('#reset').onclick = () => { sc = null; drawWhatIf(el); };
    el.querySelector('#applyLt').onclick = async () => {
      const p = plan.find((x) => x.item_id === itemId), s = App.refs.sup[p.supplier_id];
      if (!(await App.confirm(`Change <b>${esc(s.name)}</b>'s quoted lead time from ${s.lead_time_days} to <b>${sc.lt} days</b>? Reorder points, MRP and new PO dates update for all their items.`, 'Save lead time'))) return;
      await App.rpc('upsert_supplier', { p: { ...s, lead_time_days: sc.lt } }); await App.loadRefs(); App.toast('Supplier lead time updated — planning recalculated'); render(el);
    };
    const ap = el.querySelector('#applyS');
    if (ap) ap.onclick = async () => {
      if (!(await App.confirm(`Save ordering cost <b>${fmt.money(sc.S)}</b>, holding <b>${sc.hold}%</b> and safety stock <b>${sc.ssd} days</b> to Settings? EOQ and reorder points change for every item.`, 'Save settings'))) return;
      await App.rpc('update_setting', { p_key: 'ordering_cost', p_value: sc.S }); await App.rpc('update_setting', { p_key: 'holding_cost_pct', p_value: sc.hold });
      await App.rpc('update_setting', { p_key: 'safety_stock_days', p_value: sc.ssd }); await App.loadRefs(); App.toast('Settings saved'); render(el);
    };
    await drawItem(el);
  }
  App.init({ page: 'forecast', title: 'Forecast & What-If', group: 'Analytics', render, onChange: async () => {}, realtime: ['settings'] });
})();
