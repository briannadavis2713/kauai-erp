/* Point of Sale — scan-to-add (USB or camera), multi-line cart, discount, tax from settings, printable receipt. */
(function () {
  const { fmt, esc } = App;
  const cart = new Map(); // item_id -> { item, qty }
  let stock = {}, loc = null, payment = 'Card';

  function renderCart() {
    const rows = [...cart.values()];
    const tbody = document.getElementById('cartBody');
    tbody.innerHTML = rows.length ? rows.map(({ item, qty }) => {
      const oh = stock[item.id] ?? 0, warn = qty > oh;
      return `<tr><td><b>${esc(item.name)}</b><div class="small muted mono">${esc(item.barcode)}${warn ? ` · <span class="late">only ${fmt.num(oh)} on hand</span>` : ''}</div></td>
        <td><div class="qtybox"><button data-dec="${item.id}">−</button><input data-q="${item.id}" value="${qty}" inputmode="numeric"><button data-inc="${item.id}">+</button></div></td>
        <td class="num">${fmt.money(item.price * qty)}</td><td><button class="btn ghost sm" data-rm="${item.id}" title="Remove">${App.icon('trash')}</button></td></tr>`;
    }).join('') : `<tr><td colspan="4"><div class="empty"><div class="ico">🛒</div><b>Cart is empty</b>Scan a barcode or tap a product.</div></td></tr>`;
    const sub = rows.reduce((s, r) => s + r.item.price * r.qty, 0);
    const pct = Math.min(Math.max(Number(document.getElementById('disc').value) || 0, 0), 100);
    const disc = Math.round(sub * pct) / 100;
    const rate = App.refs.settings.sales_tax_rate || 0;
    const tax = Math.round((sub - disc) * rate) / 100;
    document.getElementById('totals').innerHTML = `
      <tr><td>Subtotal (${rows.reduce((s, r) => s + r.qty, 0)} items)</td><td>${fmt.money(sub)}</td></tr>
      <tr><td>Discount (${fmt.num(pct, pct % 1 ? 1 : 0)}%)</td><td>−${fmt.money(disc)}</td></tr>
      <tr><td>Sales tax (${rate}% · from Settings)</td><td>${fmt.money(tax)}</td></tr>
      <tr class="grand"><td>Total</td><td>${fmt.money(sub - disc + tax)}</td></tr>`;
    document.getElementById('pay').disabled = !rows.length;
  }
  function add(item, n = 1) {
    if (!item) return;
    if (item.item_type === 'component') { App.toast(`${esc(item.name)} is a component, not a retail product.`, 'err'); return; }
    const cur = cart.get(item.id) || { item, qty: 0 }; cur.qty += n;
    if (cur.qty <= 0) cart.delete(item.id); else cart.set(item.id, cur);
    renderCart();
  }
  function addByCode(code) {
    const item = App.refs.byBarcode[code];
    if (!item) { App.toast(`No item with barcode <b>${esc(code)}</b>`, 'err'); return; }
    add(item); App.toast(`Added ${esc(item.name)}`, 'ok', 1400);
  }
  async function loadStock() {
    const rows = await App.select('v_inventory', (q) => q.eq('location_id', loc).in('item_type', ['finished', 'kit']));
    stock = Object.fromEntries(rows.map((r) => [r.item_id, Number(r.on_hand)]));
    document.getElementById('tiles').innerHTML = App.sellable().map((i) => `
      <button class="tile ${stock[i.id] > 0 ? '' : 'out'}" data-add="${i.id}">
        <div class="swatch" style="background:${App.swatch(i.name)}">${esc(i.name.split(' ')[0].toUpperCase())}</div>
        <b>${esc(i.name)}</b><span>${fmt.money(i.price)} · ${fmt.num(stock[i.id] || 0)} on hand</span></button>`).join('');
    renderCart();
  }
  async function checkout() {
    const lines = [...cart.values()].map((r) => ({ item_id: r.item.id, qty: r.qty }));
    const res = await App.rpc('pos_checkout', { p_location: loc, p_lines: lines, p_discount_pct: Number(document.getElementById('disc').value) || 0,
      p_customer: Number(document.getElementById('cust').value) || null, p_payment: payment });
    const items = [...cart.values()];
    cart.clear(); document.getElementById('disc').value = 0; await loadStock();
    App.toast(`Sale <b>${res.so_number}</b> complete · ${fmt.money(res.total)} · inventory and P&L updated`, 'ok');
    showReceipt(res, items);
  }
  function receiptHTML(res, items) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    try { window.JsBarcode(svg, res.so_number, { format: 'CODE128', height: 40, fontSize: 12, margin: 0 }); } catch (e) {}
    const L = App.refs.loc[loc];
    return `<div class="receipt"><h3>Kauai Energy</h3><div class="center">${esc(L.name)} · ${esc(L.city)}, ${esc(L.state)}</div>
      <div class="center">${new Date().toLocaleString()}</div><hr>
      ${items.map((r) => `<div class="line"><span>${esc(r.item.name)} x${r.qty}</span><span>${fmt.money(r.item.price * r.qty)}</span></div><div class="small">  @ ${fmt.money(r.item.price)} · ${esc(r.item.barcode)}</div>`).join('')}
      <hr><div class="line"><span>Subtotal</span><span>${fmt.money(res.subtotal)}</span></div>
      <div class="line"><span>Discount</span><span>-${fmt.money(res.discount)}</span></div>
      <div class="line"><span>Tax ${res.tax_rate}%</span><span>${fmt.money(res.tax)}</span></div>
      <div class="line"><b>TOTAL</b><b>${fmt.money(res.total)}</b></div><div class="line"><span>Paid by</span><span>${esc(payment)}</span></div><hr>
      <div class="center">${svg.outerHTML}</div><div class="center small">Keep this receipt — scan it for returns &amp; exchanges.</div>
      <div class="center small">Cashier: ${esc(App.profile.full_name || App.profile.email)}</div></div>`;
  }
  function showReceipt(res, items) {
    const html = receiptHTML(res, items);
    App.modal({ title: `Receipt ${res.so_number}`, narrow: true, body: html,
      actions: [{ label: 'Close' }, { label: App.icon('print') + ' Print receipt', cls: 'primary', onClick: () => App.printHTML(html, res.so_number) }] });
  }

  async function render(el) {
    loc = loc || App.profile.default_location_id || App.refs.locations.find((l) => l.loc_type === 'warehouse').id;
    el.innerHTML = `
      <div class="page-head"><div><h1>Point of Sale</h1><p>Scan with a USB scanner (just scan — no need to click), use the phone camera, or tap a product. Completing a sale reduces on-hand at this location and posts revenue and COGS at weighted-average cost.</p></div>
        <div class="row"><label class="f">Selling location<select id="loc">${App.opts(App.refs.locations, 'id', 'name', loc)}</select></label></div></div>
      <div class="pos">
        <div class="stack">
          <div class="card"><div class="card-b"><div class="scanbar">
            <input id="scan" class="scan-input" placeholder="Scan or type a barcode, then Enter (e.g. 12345)" autocomplete="off">
            <button class="btn" id="cam">${App.icon('camera')} Camera</button></div></div></div>
          <div class="card"><div class="card-h"><h3>Products</h3><span class="muted small">on-hand shown for the selected location</span></div><div class="card-b"><div class="tiles" id="tiles"></div></div></div>
        </div>
        <div class="card"><div class="card-h"><h3>Current sale</h3><button class="btn ghost sm" id="clear">Clear</button></div>
          <div class="card-b flush"><table class="t"><tbody id="cartBody"></tbody></table></div>
          <div class="card-b" style="border-top:1px solid var(--line)">
            <div class="form-grid" style="margin-bottom:12px">
              <label class="f">Customer<select id="cust"><option value="">Walk-in customer</option>${App.opts(App.refs.customers, 'id', 'name')}</select></label>
              <label class="f">Discount %<input id="disc" type="number" min="0" max="100" step="0.5" value="0"></label>
            </div>
            <div class="row" style="margin-bottom:12px"><span class="small muted">Payment</span><div class="seg" id="paySeg">${['Card', 'Cash', 'Account'].map((p) => `<button data-p="${p}" class="${p === payment ? 'on' : ''}">${p}</button>`).join('')}</div></div>
            <table class="totals" id="totals"></table>
            <button class="btn coral lg" id="pay" style="width:100%;margin-top:14px">Complete sale</button>
          </div></div>
      </div>`;
    const scan = document.getElementById('scan');
    scan.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addByCode(scan.value.trim()); scan.value = ''; } });
    setTimeout(() => scan.focus(), 50);
    document.getElementById('cam').onclick = () => App.Scanner.camera(addByCode, 'Scan product');
    document.getElementById('loc').onchange = (e) => { loc = Number(e.target.value); loadStock(); };
    document.getElementById('disc').oninput = renderCart;
    document.getElementById('clear').onclick = () => { cart.clear(); renderCart(); };
    document.getElementById('paySeg').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; payment = b.dataset.p; document.querySelectorAll('#paySeg button').forEach((x) => x.classList.toggle('on', x === b)); };
    document.getElementById('tiles').onclick = (e) => { const b = e.target.closest('[data-add]'); if (b) add(App.refs.item[b.dataset.add]); };
    document.getElementById('cartBody').addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.inc) add(App.refs.item[t.dataset.inc], 1);
      if (t.dataset.dec) add(App.refs.item[t.dataset.dec], -1);
      if (t.dataset.rm) { cart.delete(Number(t.dataset.rm)); renderCart(); }
    });
    document.getElementById('cartBody').addEventListener('change', (e) => {
      const id = e.target.dataset.q; if (!id) return;
      const v = Math.max(0, Math.floor(Number(e.target.value) || 0)); const r = cart.get(Number(id));
      if (!v) cart.delete(Number(id)); else r.qty = v; renderCart();
    });
    document.getElementById('pay').onclick = async (e) => { e.target.disabled = true; try { await checkout(); } catch (x) { renderCart(); } };
    App.Scanner.listen(addByCode);
    await loadStock();
  }
  App.init({ page: 'pos', title: 'Point of Sale', group: 'Sales', render, onChange: () => loadStock(), realtime: ['inventory', 'settings'] });
})();
