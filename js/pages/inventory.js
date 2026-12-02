/* Inventory — on-hand by item x location, availability & backorder dates, transfers, adjustments, scan-to-receive/adjust, quality hold. */
(function () {
  const { fmt, esc, badge } = App;
  let tab = 'matrix', type = 'finished', search = '', scanMode = 'lookup', locFilter = '', data = [];
  const locs = () => App.refs.locations;
  const row = (item, loc) => data.find((r) => r.item_id === Number(item) && r.location_id === Number(loc));

  async function load() { data = await App.select('v_inventory', (q) => q.order('item_id').order('location_id')); }

  function filtered() {
    const s = search.toLowerCase();
    return App.refs.items.filter((i) => (type === 'all' || (type === 'finished' ? i.item_type !== 'component' : i.item_type === 'component'))
      && (!s || i.name.toLowerCase().includes(s) || String(i.barcode).includes(s)));
  }

  function matrix() {
    const items = filtered();
    const tot = { oh: 0, val: 0 };
    const shown = locFilter ? locs().filter((l) => l.id === Number(locFilter)) : locs(); // location filter narrows the columns and totals
    return `<table class="t"><thead><tr><th>Item</th><th>Barcode</th>${shown.map((l) => `<th class="num">${esc(l.code)}</th>`).join('')}<th class="num">${locFilter ? 'On hand' : 'Total on hand'}</th><th class="num">Allocated</th><th class="num">On order</th><th class="num">Value (WAC)</th></tr></thead><tbody>
      ${items.map((i) => {
        const rs = data.filter((r) => r.item_id === i.id && (!locFilter || r.location_id === Number(locFilter)));
        const oh = rs.reduce((s, r) => s + Number(r.on_hand), 0), al = rs.reduce((s, r) => s + Number(r.allocated), 0),
          oo = rs.reduce((s, r) => s + Number(r.on_order), 0), val = rs.reduce((s, r) => s + Number(r.value), 0);
        tot.oh += oh; tot.val += val;
        return `<tr><td><b>${esc(i.name)}</b></td><td class="mono muted">${esc(i.barcode)}</td>
          ${shown.map((l) => { const r = row(i.id, l.id) || { on_hand: 0, available: 0 };
            const cls = Number(r.on_hand) <= 0 ? (i.item_type !== 'component' && l.loc_type === 'warehouse' ? 'late' : 'muted') : Number(r.available) < 0 ? 'delta-down' : '';
            return `<td class="num clickable"><a href="#" data-cell="${i.id}:${l.id}" class="${cls}" title="Available ${fmt.num(r.available)}${Number(r.quarantine) ? ' · ' + fmt.num(r.quarantine) + ' on hold' : ''}">${fmt.num(r.on_hand, i.uom === 'L' || i.uom === 'kg' ? 1 : 0)}</a>${Number(r.quarantine) > 0 ? ' <span class="badge b-red plain" title="quality hold">QA</span>' : ''}</td>`; }).join('')}
          <td class="num"><b>${fmt.qty(oh, i.uom)}</b></td><td class="num">${al ? fmt.num(al) : '—'}</td><td class="num">${oo ? fmt.num(oo) : '—'}</td><td class="num">${fmt.money(val)}</td></tr>`;
      }).join('')}</tbody><tfoot><tr><td colspan="${shown.length + 2}">Total (${items.length} items${locFilter ? ' · ' + esc(shown[0].name) : ''})</td><td></td><td></td><td></td><td class="num">${fmt.money(tot.val)}</td></tr></tfoot></table>
      <p class="muted small" style="padding:0 12px">Click any quantity for details. <span class="late">Red</span> = stockout at a DC · numbers in red = more allocated to open orders than on hand.</p>`;
  }

  function detail() {
    const items = new Set(filtered().map((i) => i.id));
    const rs = data.filter((r) => items.has(r.item_id) && (!locFilter || r.location_id === Number(locFilter)));
    return `<table class="t"><thead><tr><th>Item</th><th>Location</th><th class="num">On hand</th><th class="num">Allocated</th><th class="num">Available</th><th class="num">Quality hold</th><th class="num">On order</th><th class="num">Avg cost</th><th class="num">Value</th><th>Available date</th><th></th></tr></thead><tbody>
      ${rs.map((r) => `<tr><td>${esc(r.item_name)}</td><td>${esc(r.location_name)}</td><td class="num">${fmt.qty(r.on_hand, r.uom)}</td><td class="num">${fmt.num(r.allocated)}</td>
        <td class="num ${r.available <= 0 ? 'late' : ''}">${fmt.num(r.available, r.uom === 'L' ? 1 : 0)}</td><td class="num">${Number(r.quarantine) ? fmt.num(r.quarantine) : '—'}</td>
        <td class="num">${Number(r.on_order) ? fmt.num(r.on_order) : '—'}</td><td class="num">${fmt.money(r.avg_cost, 4)}</td><td class="num">${fmt.money(r.value)}</td>
        <td class="small">${r.available > 0 ? badge('fulfilled', 'In stock') : `<b>${fmt.date(r.est_date)}</b><div class="muted">${esc(r.est_source)}</div>`}</td>
        <td class="nowrap"><button class="btn sm" data-tr="${r.item_id}:${r.location_id}">Transfer</button> <button class="btn sm" data-adj="${r.item_id}:${r.location_id}">Adjust</button></td></tr>`).join('')}</tbody></table>`;
  }

  async function movements() {
    const rows = await App.select('v_txns', (q) => { q = q.order('created_at', { ascending: false }).limit(250); return locFilter ? q.eq('location_id', Number(locFilter)) : q; });
    return rows.length ? `<table class="t"><thead><tr><th>When</th><th>Type</th><th>Item</th><th>Location</th><th class="num">Qty</th><th class="num">Unit cost</th><th class="num">Value</th><th>Reason</th><th>Reference</th></tr></thead><tbody>
      ${rows.map((t) => `<tr><td class="nowrap">${fmt.dt(t.created_at)}</td><td>${badge(t.txn_type, t.txn_type.replace(/_/g, ' ').toLowerCase())}${t.bucket === 'quarantine' ? ' ' + badge('quarantine', 'QA hold') : ''}</td>
        <td>${esc(t.item_name)}</td><td>${esc(t.location_name)}</td><td class="num ${t.qty < 0 ? 'delta-down' : 'delta-up'}">${t.qty > 0 ? '+' : ''}${fmt.qty(t.qty, t.uom)}</td>
        <td class="num">${fmt.money(t.unit_cost, 4)}</td><td class="num">${fmt.money(t.value)}</td><td class="small">${esc(t.reason_code || '')}</td><td class="small muted">${esc(t.note || t.ref_type || '')}</td></tr>`).join('')}</tbody></table>`
      : '<div class="empty"><b>No movements</b></div>';
  }

  function quality() {
    const rs = data.filter((r) => Number(r.quarantine) > 0);
    return `<div class="card-b"><div class="callout">Units returned for <b>quality failure</b> or <b>damage</b> land here — they are counted in inventory value but cannot be sold. Release them back to stock after inspection, or scrap them (write-off to the P&amp;L).</div></div>
      ${rs.length ? `<table class="t"><thead><tr><th>Item</th><th>Location</th><th class="num">On hold</th><th class="num">Value</th><th></th></tr></thead><tbody>
      ${rs.map((r) => `<tr><td>${esc(r.item_name)}</td><td>${esc(r.location_name)}</td><td class="num">${fmt.num(r.quarantine)}</td><td class="num">${fmt.money(r.quarantine_value)}</td>
        <td class="right"><button class="btn sm" data-qa="release:${r.item_id}:${r.location_id}:${r.quarantine}">Release to stock</button> <button class="btn sm danger" data-qa="scrap:${r.item_id}:${r.location_id}:${r.quarantine}">Scrap</button></td></tr>`).join('')}</tbody></table>`
      : '<div class="empty"><div class="ico">✅</div><b>Nothing on quality hold</b>Process a return with reason “Quality failure” to see it here.</div>'}`;
  }

  async function draw(el) {
    const body = el.querySelector('#body');
    if (tab === 'matrix') body.innerHTML = matrix();
    else if (tab === 'detail') body.innerHTML = detail();
    else if (tab === 'moves') body.innerHTML = await movements();
    else body.innerHTML = quality();
    el.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
    el.querySelector('#filters').classList.toggle('hidden', tab === 'quality');
    el.querySelector('#qaCount').textContent = data.filter((r) => Number(r.quarantine) > 0).length;
  }

  // ----- actions -----
  function transfer(item, from, el) {
    const m = App.modal({ title: 'Transfer between locations', body: `<div class="form-grid">
      <label class="f">Item<select id="i">${App.opts(App.refs.items, 'id', (i) => `${i.name} (${i.barcode})`, item)}</select></label>
      <label class="f">From<select id="f">${App.opts(locs(), 'id', 'name', from || App.profile.default_location_id)}</select></label>
      <label class="f">To<select id="t">${App.opts(locs(), 'id', 'name', locs().find((l) => l.id !== Number(from || App.profile.default_location_id)).id)}</select></label>
      <label class="f">Quantity<input id="q" type="number" min="0" step="any" value="24"></label></div>
      <label class="f" style="margin-top:12px">Note<input id="n" placeholder="e.g. rebalance for Costco order"></label><p class="muted small" id="info"></p>`,
      actions: [{ label: 'Cancel' }, { label: 'Transfer', cls: 'primary', onClick: async (c, b) => {
        const r = await App.rpc('transfer_inventory', { p_item: Number(b.querySelector('#i').value), p_from: Number(b.querySelector('#f').value), p_to: Number(b.querySelector('#t').value), p_qty: Number(b.querySelector('#q').value), p_note: b.querySelector('#n').value || null });
        c(); App.toast(`Moved ${fmt.num(r.moved)} at ${fmt.money(r.unit_cost, 4)}/unit — both locations updated`); await refresh(el);
      } }] });
    const info = () => { const r = row(m.root.querySelector('#i').value, m.root.querySelector('#f').value); m.root.querySelector('#info').textContent = `On hand at source: ${r ? fmt.num(r.on_hand, 1) : 0}. Units move at the source's weighted-average cost.`; };
    m.root.addEventListener('change', info); info();
  }
  function adjust(item, loc, el) {
    const m = App.modal({ title: 'Inventory adjustment / cycle count', body: `<div class="form-grid">
      <label class="f">Item<select id="i">${App.opts(App.refs.items, 'id', (i) => `${i.name} (${i.barcode})`, item)}</select></label>
      <label class="f">Location<select id="l">${App.opts(locs(), 'id', 'name', loc || App.profile.default_location_id)}</select></label></div>
      <div class="row" style="margin:14px 0"><div class="seg" id="mode"><button data-m="count" class="on">Cycle count (enter counted qty)</button><button data-m="delta">Add / remove (+/−)</button></div></div>
      <div class="form-grid"><label class="f"><span id="ql">Counted quantity</span><input id="q" type="number" step="any"></label>
      <label class="f">Reason code<select id="r">${App.reasonOpts('adjustment', 'CYCLE_COUNT')}</select></label></div>
      <label class="f" style="margin-top:12px">Note<input id="n" placeholder="optional"></label><div class="callout" style="margin-top:12px" id="info"></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Post adjustment', cls: 'primary', onClick: async (c, b) => {
        const r = await App.rpc('adjust_inventory', { p_item: Number(b.querySelector('#i').value), p_loc: Number(b.querySelector('#l').value), p_mode: mode, p_qty: Number(b.querySelector('#q').value), p_reason: b.querySelector('#r').value, p_note: b.querySelector('#n').value || null });
        c(); App.toast(r.delta === 0 ? r.message : `Adjusted ${r.delta > 0 ? '+' : ''}${fmt.num(r.delta, 2)} (${fmt.money(r.value)}) · new on-hand ${fmt.num(r.new_on_hand, 2)}`); await refresh(el);
      } }] });
    let mode = 'count';
    const b = m.root;
    const info = () => {
      const r = row(b.querySelector('#i').value, b.querySelector('#l').value), oh = r ? Number(r.on_hand) : 0, q = Number(b.querySelector('#q').value);
      const delta = mode === 'count' ? q - oh : q;
      b.querySelector('#info').innerHTML = `System on hand: <b>${fmt.num(oh, 2)}</b> · change: <b>${isNaN(delta) ? '—' : (delta > 0 ? '+' : '') + fmt.num(delta, 2)}</b> · value impact: <b>${isNaN(delta) || !r ? '—' : fmt.money(delta * r.avg_cost)}</b> (posted to the P&amp;L as an inventory adjustment)`;
      if (mode === 'count' && b.querySelector('#q').value === '' && r) b.querySelector('#q').placeholder = String(oh);
    };
    b.querySelector('#mode').onclick = (e) => { const x = e.target.closest('button'); if (!x) return; mode = x.dataset.m; b.querySelectorAll('#mode button').forEach((y) => y.classList.toggle('on', y === x)); b.querySelector('#ql').textContent = mode === 'count' ? 'Counted quantity' : 'Quantity (+ add / − remove)'; b.querySelector('#r').value = mode === 'count' ? 'CYCLE_COUNT' : 'DAMAGE'; info(); };
    b.addEventListener('input', info); b.addEventListener('change', info); info();
  }
  async function receiveScan(code, el) {
    const item = App.refs.byBarcode[code];
    if (!item) { App.toast(`Unknown barcode ${esc(code)}`, 'err'); return; }
    const lines = (await App.select('v_po_lines', (q) => q.eq('item_id', item.id).in('po_status', ['sent', 'partial']).order('expected_date'))).filter((l) => l.remaining > 0);
    if (!lines.length) { App.toast(`No open purchase order for <b>${esc(item.name)}</b>. Create a PO first, or use Adjust for found stock.`, 'err', 5500); return; }
    App.modal({ title: `Receive ${esc(item.name)}`, body: `<p class="muted">Open PO lines for this item — choose one, confirm quantity and location.</p>
      <table class="t"><thead><tr><th></th><th>PO</th><th>Supplier</th><th>Expected</th><th class="num">Remaining</th></tr></thead><tbody>
      ${lines.map((l, i) => `<tr><td><input type="radio" name="pl" value="${l.id}" ${i ? '' : 'checked'}></td><td class="mono">${esc(l.po_number)}</td><td>${esc(l.supplier_name)}</td>
        <td>${fmt.date(l.expected_date)} ${l.expected_date < App.today() ? '<span class="badge b-red">late</span>' : ''}</td><td class="num">${fmt.qty(l.remaining, l.uom)}</td></tr>`).join('')}</tbody></table>
      <div class="form-grid" style="margin-top:12px"><label class="f">Quantity received<input id="q" type="number" step="any" value="${lines[0].remaining}"></label>
      <label class="f">Into location<select id="l">${App.opts(locs(), 'id', 'name', lines[0].location_id)}</select></label>
      <label class="f">Receipt date<input id="d" type="date" value="${App.today()}"></label></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Receive', cls: 'primary', onClick: async (c, b) => {
        const lid = Number(b.querySelector('input[name=pl]:checked').value), l = lines.find((x) => x.id === lid);
        const r = await App.rpc('receive_po', { p_po: l.po_id, p_location: Number(b.querySelector('#l').value), p_lines: [{ po_line_id: lid, qty: Number(b.querySelector('#q').value) }], p_date: b.querySelector('#d').value });
        c(); App.toast(`${r.po_number}: received ${fmt.num(r.units)} · ${r.days_late > 0 ? r.days_late + ' days late' : 'on time'} · status ${r.status}`); await refresh(el);
      } }] });
  }
  function lookupScan(code) {
    const item = App.refs.byBarcode[code];
    if (!item) { App.toast(`Unknown barcode ${esc(code)}`, 'err'); return; }
    const rs = data.filter((r) => r.item_id === item.id);
    App.modal({ title: `${esc(item.name)} · ${esc(item.barcode)}`, body: `<table class="t"><thead><tr><th>Location</th><th class="num">On hand</th><th class="num">Available</th><th class="num">Hold</th><th class="num">On order</th><th>Available date</th></tr></thead><tbody>
      ${rs.map((r) => `<tr><td>${esc(r.location_name)}</td><td class="num">${fmt.qty(r.on_hand, r.uom)}</td><td class="num">${fmt.num(r.available, 1)}</td><td class="num">${fmt.num(r.quarantine)}</td><td class="num">${fmt.num(r.on_order)}</td><td>${r.available > 0 ? 'In stock' : fmt.date(r.est_date) + ' · ' + esc(r.est_source)}</td></tr>`).join('')}</tbody></table>`,
      actions: [{ label: 'Close' }] });
  }
  function onScan(code, el) {
    if (scanMode === 'receive') receiveScan(code, el);
    else if (scanMode === 'adjust') { const i = App.refs.byBarcode[code]; if (i) adjust(i.id, Number(locFilter) || App.profile.default_location_id, el); else App.toast('Unknown barcode', 'err'); }
    else lookupScan(code);
  }
  async function refresh(el) { await load(); await draw(el); }

  async function render(el) {
    await load();
    el.innerHTML = `
      <div class="page-head"><div><h1>Inventory</h1><p>On-hand by item and location at weighted-average cost. <b>Available</b> = on hand − allocated to open orders. When something runs out, the system promises a date from open POs, production orders, transfers or supplier lead time.</p></div>
        <div class="row"><button class="btn" id="bTr">${App.icon('truck')} Transfer</button><button class="btn" id="bAdj">Adjust / count</button><button class="btn primary" id="bRcv">${App.icon('barcode')} Scan to receive</button></div></div>
      <div class="card" style="margin-bottom:16px"><div class="card-b row">
        <span class="small"><b>Scanner action</b> (USB scan anywhere, or camera):</span>
        <div class="seg" id="sm"><button data-m="lookup" class="on">Look up</button><button data-m="receive">Receive against PO</button><button data-m="adjust">Adjust / count</button></div>
        <input id="scan" class="scan-input" placeholder="…or type a barcode + Enter" style="width:230px"><button class="btn" id="cam">${App.icon('camera')} Camera</button></div></div>
      <div class="tabs"><button data-t="matrix" class="on">Stock by location</button><button data-t="detail">Availability detail</button><button data-t="moves">Movement history</button><button data-t="quality">Quality hold <span class="count" id="qaCount">0</span></button></div>
      <div class="row" id="filters" style="margin-bottom:12px"><div class="seg" id="ty"><button data-v="finished" class="on">Finished goods</button><button data-v="component">Components</button><button data-v="all">All items</button></div>
        <input id="q" placeholder="Search name or barcode" style="width:220px"><select id="lf"><option value="">All locations</option>${App.opts(locs(), 'id', 'name')}</select></div>
      <div class="card"><div class="card-b flush table-wrap" id="body"></div></div>`;
    el.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { tab = b.dataset.t; draw(el); } };
    el.querySelector('#ty').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; type = b.dataset.v; el.querySelectorAll('#ty button').forEach((x) => x.classList.toggle('on', x === b)); draw(el); };
    el.querySelector('#sm').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; scanMode = b.dataset.m; el.querySelectorAll('#sm button').forEach((x) => x.classList.toggle('on', x === b)); };
    el.querySelector('#q').oninput = (e) => { search = e.target.value; draw(el); };
    el.querySelector('#lf').onchange = (e) => { locFilter = e.target.value; draw(el); };
    el.querySelector('#bTr').onclick = () => transfer(null, null, el);
    el.querySelector('#bAdj').onclick = () => adjust(null, null, el);
    el.querySelector('#bRcv').onclick = () => { scanMode = 'receive'; el.querySelectorAll('#sm button').forEach((x) => x.classList.toggle('on', x.dataset.m === 'receive')); App.Scanner.camera((c) => receiveScan(c, el), 'Scan item to receive'); };
    el.querySelector('#cam').onclick = () => App.Scanner.camera((c) => onScan(c, el));
    const scan = el.querySelector('#scan');
    scan.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); onScan(scan.value.trim(), el); scan.value = ''; } });
    el.querySelector('#body').addEventListener('click', async (e) => {
      const a = e.target.closest('[data-cell]'); if (a) { e.preventDefault(); const [i, l] = a.dataset.cell.split(':'); lookupScan(App.refs.item[i].barcode); return; }
      const t = e.target.closest('[data-tr]'); if (t) { const [i, l] = t.dataset.tr.split(':'); transfer(Number(i), Number(l), el); return; }
      const d = e.target.closest('[data-adj]'); if (d) { const [i, l] = d.dataset.adj.split(':'); adjust(Number(i), Number(l), el); return; }
      const q = e.target.closest('[data-qa]'); if (q) {
        const [act, i, l, max] = q.dataset.qa.split(':');
        if (act === 'scrap' && !(await App.confirm(`Scrap ${fmt.num(max)} units? This writes their value off to the P&L.`, 'Scrap', 'coral'))) return;
        await App.rpc('quarantine_action', { p_item: Number(i), p_loc: Number(l), p_action: act, p_qty: Number(max), p_reason: 'QUALITY' });
        App.toast(act === 'scrap' ? 'Scrapped and written off' : 'Released back to sellable stock'); refresh(el);
      }
    });
    App.Scanner.listen((c) => onScan(c, el));
    await draw(el);
  }
  App.init({ page: 'inventory', title: 'Inventory', group: 'Operations', render, onChange: (el) => refresh(el), realtime: ['inventory', 'purchase_orders', 'sales_orders'] });
})();
