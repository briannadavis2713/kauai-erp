/* Production orders — create, issue components per BOM, complete with good/rework/scrap + reason codes; production report; BOM viewer. */
(function () {
  const { fmt, esc, badge } = App;
  let tab = 'open', range = { s: App.addDays(App.today(), -30), e: App.today() }, bomItem = null;
  const parents = () => App.refs.items.filter((i) => i.item_type !== 'component');

  async function orders(el) {
    const rows = await App.select('v_production', (q) => { q = q.order('created_at', { ascending: false }).limit(tab === 'all' ? 200 : 300);
      return tab === 'open' ? q.in('status', ['planned', 'in_progress']) : tab === 'completed' ? q.eq('status', 'completed') : q; });
    return rows.length ? `<table class="t"><thead><tr><th>Order</th><th>Item</th><th>Location</th><th class="num">Qty started</th><th>Status</th><th>Due</th><th>Started</th><th>Finished</th>
      <th class="num">Good</th><th class="num">Rework</th><th class="num">Scrap</th><th class="num">Yield</th><th class="num">Cycle</th><th class="num">Unit cost</th><th></th></tr></thead><tbody>
      ${rows.map((w) => `<tr><td class="mono"><b>${esc(w.wo_number)}</b></td><td>${esc(w.item_name)}</td><td>${esc(w.location_name)}</td><td class="num">${fmt.num(w.qty_planned)}</td><td>${badge(w.status)}</td>
        <td class="nowrap">${fmt.dt(w.due_at)}</td><td class="nowrap">${fmt.dt(w.started_at)}</td><td class="nowrap">${fmt.dt(w.completed_at)} ${w.on_time === false ? '<span class="badge b-red">late</span>' : ''}</td>
        <td class="num">${w.status === 'completed' ? fmt.num(w.qty_good) : ''}</td><td class="num">${w.status === 'completed' ? fmt.num(w.qty_rework) : ''}</td>
        <td class="num">${w.status === 'completed' ? `${fmt.num(w.qty_scrap)}${w.scrap_reason ? `<div class="small muted">${esc(w.scrap_reason)}</div>` : ''}` : ''}</td>
        <td class="num">${w.yield_pct != null && w.status === 'completed' ? fmt.pct(w.yield_pct) : ''}</td><td class="num">${w.cycle_hours != null ? w.cycle_hours + ' h' : ''}</td>
        <td class="num">${Number(w.unit_cost) ? fmt.money(w.unit_cost, 4) : ''}</td>
        <td class="nowrap right">${w.status === 'planned' ? `<button class="btn sm primary" data-issue="${w.id}">Issue</button> <button class="btn sm ghost" data-cancel="${w.id}">Cancel</button>` : ''}
          ${w.status === 'in_progress' ? `<button class="btn sm coral" data-complete="${w.id}">Complete</button>` : ''}</td></tr>`).join('')}</tbody></table>`
      : `<div class="empty"><div class="ico">🏭</div><b>No ${tab === 'open' ? 'open ' : ''}production orders</b>Create one to build cans from components.</div>`;
  }

  async function report() {
    const [r, list] = await Promise.all([App.rpc('production_report', { p_start: range.s, p_end: range.e }),
      App.select('v_production', (q) => q.eq('status', 'completed').gte('completed_at', range.s).lte('completed_at', range.e + 'T23:59:59').order('completed_at', { ascending: false }))]);
    const k = (l, v, s, c = '') => `<div class="kpi ${c}"><div class="lbl">${l}</div><div class="val">${v}</div><div class="sub">${s}</div></div>`;
    return `<div class="card-b"><div class="row" style="margin-bottom:14px"><label class="f">From<input type="date" id="rs" value="${range.s}"></label><label class="f">To<input type="date" id="re" value="${range.e}"></label>
      <div class="seg" id="pre"><button data-d="7">7 days</button><button data-d="30">30 days</button><button data-d="90">90 days</button><button data-d="214">All history</button></div></div>
      <div class="kpis">${k('Orders completed', fmt.num(r.orders_completed), `${fmt.num(r.units_started)} units started`)}
        ${k('Yield', fmt.pct(r.yield_pct, 2), '(good + reworked) ÷ started', 'good')}
        ${k('First-pass yield', fmt.pct(r.first_pass_yield_pct, 2), 'good the first time ÷ started')}
        ${k('Scrap rate', fmt.pct(r.scrap_rate_pct, 2), `${fmt.num(r.units_scrap)} units · ${fmt.money(r.scrap_cost)} material`, r.scrap_rate_pct > 2 ? 'bad' : 'warn')}
        ${k('Avg cycle time', (r.avg_cycle_hours ?? '—') + ' h', 'start → finish per order')}
        ${k('On-time completion', fmt.pct(r.on_time_pct), 'finished by due time', r.on_time_pct < 85 ? 'warn' : 'good')}</div>
      <div class="grid g-2-1"><div class="table-wrap"><h3 style="margin-bottom:8px">By item</h3><table class="t"><thead><tr><th>Item</th><th class="num">Orders</th><th class="num">Started</th><th class="num">Good</th><th class="num">Rework</th><th class="num">Scrap</th><th class="num">Yield</th><th class="num">Scrap rate</th><th class="num">Cycle</th><th class="num">On time</th><th class="num">Unit cost</th></tr></thead><tbody>
        ${r.by_item.map((b) => `<tr><td>${esc(b.item)}</td><td class="num">${b.orders}</td><td class="num">${fmt.num(b.started)}</td><td class="num">${fmt.num(b.good)}</td><td class="num">${fmt.num(b.rework)}</td><td class="num">${fmt.num(b.scrap)}</td>
          <td class="num">${fmt.pct(b.yield_pct, 2)}</td><td class="num ${b.scrap_rate_pct > 2 ? 'late' : ''}">${fmt.pct(b.scrap_rate_pct, 2)}</td><td class="num">${b.avg_cycle_hours} h</td><td class="num">${fmt.pct(b.on_time_pct, 0)}</td><td class="num">${fmt.money(b.unit_cost, 4)}</td></tr>`).join('') || '<tr><td colspan="11" class="muted">No completed orders in range.</td></tr>'}</tbody></table></div>
        <div><h3 style="margin-bottom:8px">Scrap by reason code</h3><div style="height:260px"><canvas id="scrapChart"></canvas></div></div></div>
      <h3 style="margin:22px 0 8px">Orders completed ${fmt.date(range.s)} – ${fmt.date(range.e)} (${list.length})</h3>
      <div class="table-wrap scroll-y"><table class="t compact"><thead><tr><th>Order</th><th>Item</th><th class="num">Started</th><th class="num">Good</th><th class="num">Rework</th><th class="num">Scrap</th><th>Reason</th>
        <th class="num">Yield</th><th>Started at</th><th>Finished at</th><th class="num">Cycle</th><th>On time?</th><th class="num">Unit cost</th></tr></thead><tbody>
        ${list.map((w) => `<tr><td class="mono">${esc(w.wo_number)}</td><td>${esc(w.item_name)}</td><td class="num">${fmt.num(w.qty_planned)}</td><td class="num">${fmt.num(w.qty_good)}</td>
          <td class="num">${fmt.num(w.qty_rework)}</td><td class="num">${fmt.num(w.qty_scrap)}</td><td class="small">${esc(w.scrap_reason || '')}</td><td class="num">${fmt.pct(w.yield_pct)}</td>
          <td class="nowrap">${fmt.dt(w.started_at)}</td><td class="nowrap">${fmt.dt(w.completed_at)}</td><td class="num">${w.cycle_hours} h</td>
          <td>${w.on_time ? badge('completed', 'On time') : badge('cancelled', 'Late').replace('b-gray', 'b-red')}</td><td class="num">${fmt.money(w.unit_cost, 4)}</td></tr>`).join('') || '<tr><td colspan="13" class="muted">No completed orders in this range.</td></tr>'}</tbody></table></div></div>
      <script type="text/json" id="scrapData">${JSON.stringify(r.scrap_by_reason)}</script>`;
  }

  async function bom() {
    const p = parents(); bomItem = bomItem || p[0].id;
    const rows = await App.select('v_bom', (q) => q.eq('parent_item_id', bomItem).order('id'));
    const tot = rows.reduce((s, r) => s + Number(r.extended_cost), 0), parent = App.refs.item[bomItem];
    return `<div class="card-b"><div class="row" style="margin-bottom:12px"><label class="f">Parent item<select id="bp">${App.opts(p, 'id', 'name', bomItem)}</select></label>
      <div class="callout" style="flex:1">Single-level bill of material: what it takes to make <b>1 ${esc(parent.uom)}</b> of ${esc(parent.name)}. Issuing a production order consumes <i>qty per × qty started</i> of each line.</div></div>
      <table class="t"><thead><tr><th>Component</th><th>Barcode</th><th class="num">Qty per ${esc(parent.uom)}</th><th>UoM</th><th class="num">Std cost</th><th class="num">Extended</th><th class="num">Lead time</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(r.component_name)}</td><td class="mono muted">${esc(r.component_barcode)}</td><td class="num">${fmt.num(r.qty_per, r.qty_per < 1 ? 4 : 0)}</td><td>${esc(r.component_uom)}</td>
        <td class="num">${fmt.money(r.component_cost, 4)}</td><td class="num">${fmt.money(r.extended_cost, 4)}</td><td class="num">${r.component_lead_time} d</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="5">Rolled-up standard cost per ${esc(parent.uom)}</td><td class="num">${fmt.money(tot, 4)}</td><td></td></tr></tfoot></table></div>`;
  }

  async function draw(el) {
    const body = el.querySelector('#body');
    el.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
    body.innerHTML = tab === 'report' ? await report() : tab === 'bom' ? await bom() : await orders(el);
    if (tab === 'report') {
      const d = JSON.parse(body.querySelector('#scrapData').textContent);
      App.chart(body.querySelector('#scrapChart'), { type: 'bar', data: { labels: d.map((x) => x.reason), datasets: [{ label: 'Units scrapped', data: d.map((x) => x.units), backgroundColor: '#f26b55', borderRadius: 4 }] },
        options: { indexAxis: 'y', plugins: { legend: { display: false } } } });
      body.querySelector('#rs').onchange = (e) => { range.s = e.target.value; draw(el); };
      body.querySelector('#re').onchange = (e) => { range.e = e.target.value; draw(el); };
      body.querySelector('#pre').onclick = (e) => { const b = e.target.closest('button'); if (b) { range = { s: App.addDays(App.today(), -Number(b.dataset.d)), e: App.today() }; draw(el); } };
    }
    if (tab === 'bom') body.querySelector('#bp').onchange = (e) => { bomItem = Number(e.target.value); draw(el); };
  }

  async function newOrder(el) {
    const inv = await App.select('v_inventory', (q) => q.limit(1000));
    const m = App.modal({ title: 'New production order', wide: true, body: `<div class="form-grid">
      <label class="f">Item to make<select id="i">${App.opts(parents(), 'id', 'name')}</select></label>
      <label class="f">Location<select id="l">${App.opts(App.refs.locations, 'id', 'name', App.refs.locations.find((x) => x.loc_type === 'plant').id)}</select></label>
      <label class="f">Quantity to start<input id="q" type="number" min="1" value="2400"></label>
      <label class="f">Due<input id="d" type="datetime-local" value="${App.addDays(App.today(), 2)}T14:00"></label></div>
      <h4 style="margin:16px 0 8px">Component requirements (from the BOM)</h4><div id="req"></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Create order', cls: 'primary', onClick: async (c, b) => {
        const r = await App.rpc('create_production_order', { p_item: Number(b.querySelector('#i').value), p_location: Number(b.querySelector('#l').value), p_qty: Number(b.querySelector('#q').value), p_due: new Date(b.querySelector('#d').value).toISOString(), p_notes: null });
        c(); App.toast(`${r.wo_number} created — click Issue to consume components`); tab = 'open'; draw(el);
      } }] });
    const b = m.root;
    const req = async () => {
      const item = Number(b.querySelector('#i').value), loc = Number(b.querySelector('#l').value), q = Number(b.querySelector('#q').value) || 0;
      const rows = await App.select('v_bom', (x) => x.eq('parent_item_id', item));
      let cost = 0;
      b.querySelector('#req').innerHTML = `<table class="t compact"><thead><tr><th>Component</th><th class="num">Needed</th><th class="num">On hand here</th><th></th></tr></thead><tbody>${rows.map((r) => {
        const need = r.qty_per * q, have = Number((inv.find((v) => v.item_id === r.component_item_id && v.location_id === loc) || {}).on_hand || 0); cost += need * r.component_cost;
        return `<tr><td>${esc(r.component_name)}</td><td class="num">${fmt.qty(need, r.component_uom)}</td><td class="num">${fmt.num(have, 1)}</td><td>${have >= need ? badge('completed', 'OK') : badge('cancelled', 'Short ' + fmt.num(need - have, 1))}</td></tr>`; }).join('')}</tbody>
        <tfoot><tr><td colspan="3">Estimated material cost (standard)</td><td class="num">${fmt.money(cost)}</td></tr></tfoot></table>`;
    };
    b.addEventListener('change', req); b.querySelector('#q').addEventListener('input', req); req();
  }

  async function issue(id, el) {
    const [w] = await App.select('v_production', (q) => q.eq('id', id));
    if (!(await App.confirm(`Issue <b>${w.wo_number}</b>? This consumes every component for ${fmt.num(w.qty_planned)} × ${esc(w.item_name)} from ${esc(w.location_name)} and starts the clock.`, 'Issue components'))) return;
    const r = await App.rpc('issue_production_order', { p_wo: id });
    App.toast(`${r.wo_number} issued · ${fmt.money(r.material_cost)} of components moved to WIP`); draw(el);
  }
  async function complete(id, el) {
    const [w] = await App.select('v_production', (q) => q.eq('id', id));
    const m = App.modal({ title: `Complete ${w.wo_number} — ${esc(w.item_name)}`, body: `<p class="muted">Started ${fmt.num(w.qty_planned)} at ${fmt.dt(w.started_at)} · material issued ${fmt.money(w.material_cost)}</p>
      <div class="form-grid"><label class="f">Good (first pass)<input id="g" type="number" min="0" value="${w.qty_planned}"></label>
        <label class="f">Reworked → good<input id="rw" type="number" min="0" value="0"></label><label class="f">Scrapped<input id="s" type="number" min="0" value="0"></label></div>
      <div class="form-grid" style="margin-top:12px"><label class="f">Scrap reason<select id="sr">${App.reasonOpts('scrap')}</select></label>
        <label class="f">Rework reason<select id="rr">${App.reasonOpts('rework')}</select></label><label class="f">Finished at<input id="t" type="datetime-local"></label></div>
      <div class="callout" style="margin-top:12px" id="calc"></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Complete & receive', cls: 'coral', onClick: async (c, b) => {
        const r = await App.rpc('complete_production_order', { p_wo: id, p_good: Number(b.querySelector('#g').value), p_rework: Number(b.querySelector('#rw').value), p_scrap: Number(b.querySelector('#s').value),
          p_scrap_reason: b.querySelector('#sr').value, p_rework_reason: b.querySelector('#rr').value, p_completed_at: b.querySelector('#t').value ? new Date(b.querySelector('#t').value).toISOString() : new Date().toISOString() });
        c(); App.toast(`${r.wo_number} complete · ${fmt.num(r.received)} received at ${fmt.money(r.unit_cost, 4)}/unit · yield ${r.yield_pct}%`); draw(el);
      } }] });
    const b = m.root; const n = new Date(); n.setMinutes(n.getMinutes() - n.getTimezoneOffset()); b.querySelector('#t').value = n.toISOString().slice(0, 16);
    const calc = (e) => {
      const rw = Number(b.querySelector('#rw').value) || 0, s = Number(b.querySelector('#s').value) || 0;
      if (e && e.target.id !== 'g') b.querySelector('#g').value = Math.max(w.qty_planned - rw - s, 0);
      const g = Number(b.querySelector('#g').value) || 0, recv = g + rw;
      b.querySelector('#calc').innerHTML = `Receive <b>${fmt.num(recv)}</b> into ${esc(w.location_name)} at rolled-up cost <b>${recv ? fmt.money(w.material_cost / recv, 4) : '—'}</b>/unit (material ÷ good units — scrap cost is absorbed). Yield <b>${fmt.pct(100 * recv / w.qty_planned)}</b>.
        ${g + rw + s !== Number(w.qty_planned) ? `<div class="late">Good + rework + scrap must equal ${fmt.num(w.qty_planned)}.</div>` : ''}`;
    };
    b.addEventListener('input', calc); calc();
  }

  async function render(el) {
    el.innerHTML = `
      <div class="page-head"><div><h1>Production Orders</h1><p>Build drinks and variety packs at the Phoenix plant. <b>Issue</b> consumes components per the bill of material; <b>Complete</b> records good, reworked and scrapped units with reason codes and receives finished goods at the rolled-up component cost.</p></div>
        <button class="btn primary" id="new">${App.icon('plus')} New production order</button></div>
      <div class="tabs"><button data-t="open">Open orders</button><button data-t="completed">Completed</button><button data-t="all">All</button><button data-t="report">Production report</button><button data-t="bom">Bills of material</button></div>
      <div class="card"><div class="card-b flush table-wrap" id="body"></div></div>`;
    el.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { tab = b.dataset.t; draw(el); } };
    el.querySelector('#new').onclick = () => newOrder(el);
    el.querySelector('#body').addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.issue) issue(Number(b.dataset.issue), el);
      if (b.dataset.complete) complete(Number(b.dataset.complete), el);
      if (b.dataset.cancel && (await App.confirm('Cancel this planned order?', 'Cancel order', 'coral'))) { await App.rpc('cancel_production_order', { p_wo: Number(b.dataset.cancel) }); App.toast('Order cancelled'); draw(el); }
    });
    await draw(el);
  }
  App.init({ page: 'production', title: 'Production Orders', group: 'Operations', render, onChange: (el) => draw(el), realtime: ['production_orders'] });
})();
