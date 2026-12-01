/* Customer portal — customer login, available inventory by location, place a pickup order (becomes a sales order). */
(function () {
  const { fmt, esc, badge } = App;
  let catalog = [], secret = [], cart = new Map(), pickLoc = null, cust = null;
  const allRows = () => catalog.concat(secret);

  const avail = (item, loc) => { const r = allRows().find((c) => c.item_id === item && c.location_id === Number(loc)); return r ? Number(r.available) : 0; };
  const est = (item, loc) => (allRows().find((c) => c.item_id === item && c.location_id === Number(loc)) || {}).est_date;
  const disc = () => Number(cust?.default_discount_pct || 0);

  function drawCatalog(el) {
    const items = [...new Map(catalog.map((c) => [c.item_id, c])).values()];
    el.querySelector('#cat').innerHTML = items.map((i) => {
      const rows = catalog.filter((c) => c.item_id === i.item_id);
      return `<div class="product-card"><div class="hero" style="background:linear-gradient(135deg, ${App.swatch(i.name)}, ${App.swatch(i.name)}bb)">${esc(i.name.toUpperCase())}</div>
        <div class="body"><div class="row between"><b>${esc(i.name)}</b><span><b>${fmt.money(i.price * (1 - disc() / 100))}</b>${disc() ? ` <s class="muted small">${fmt.money(i.price)}</s>` : ''}<span class="muted small"> / ${i.item_type === 'kit' ? 'pack' : 'can'}</span></span></div>
          <div class="small muted" style="margin:4px 0 8px">${esc(i.description || '')}</div>
          ${rows.map((r) => `<div class="avail-row"><span>${esc(r.location_name)}</span>${r.available > 0 ? `<b style="color:var(--green)">${fmt.num(r.available)} available</b>` : `<span class="muted">out · back ${fmt.short(r.est_date)}</span>`}</div>`).join('')}
          <div class="row" style="margin-top:10px"><input type="number" min="1" step="${i.item_type === 'kit' ? 1 : 6}" value="${i.item_type === 'kit' ? 10 : 48}" class="qty" id="q${i.item_id}"><button class="btn primary sm" data-add="${i.item_id}">Add to order</button></div></div></div>`;
    }).join('');
  }
  function drawCart(el) {
    const rows = [...cart.entries()];
    let sub = 0;
    el.querySelector('#cart').innerHTML = rows.length ? `<table class="t compact"><tbody>${rows.map(([id, q]) => {
      const i = allRows().find((c) => c.item_id === id), a = avail(id, pickLoc), line = q * i.price * (1 - disc() / 100); sub += line;
      return `<tr><td>${esc(i.name)}<div class="small ${a >= q ? 'muted' : 'late'}">${a >= q ? `${fmt.num(a)} available here` : `only ${fmt.num(Math.max(a, 0))} here — rest est. ${fmt.short(est(id, pickLoc) === App.today() ? App.addDays(App.today(), 2) : est(id, pickLoc))}`}</div></td>
        <td class="num">${fmt.num(q)}</td><td class="num">${fmt.money(line)}</td><td><button class="btn ghost sm" data-rm="${id}">×</button></td></tr>`; }).join('')}</tbody>
      <tfoot><tr><td colspan="2">Order total${disc() ? ` (incl. ${disc()}% contract discount)` : ''}</td><td class="num">${fmt.money(sub)}</td><td></td></tr></tfoot></table>`
      : '<div class="empty" style="padding:24px"><div class="ico">🧺</div><b>Your order is empty</b>Add products from the catalog.</div>';
    el.querySelector('#place').disabled = !rows.length;
  }
  async function loadOrders(el) {
    const os = await App.rpc('portal_my_orders');
    el.querySelector('#orders').innerHTML = os.length ? `<table class="t"><thead><tr><th>Order</th><th>Placed</th><th>Pickup</th><th>Location</th><th>Items</th><th class="num">Total</th><th>Status</th><th></th></tr></thead><tbody>
      ${os.map((o) => `<tr><td class="mono"><b>${esc(o.so_number)}</b></td><td class="nowrap">${fmt.dt(o.order_date)}</td><td>${fmt.date(o.requested_date)}</td><td>${esc(o.location_name)}</td>
        <td class="small">${(o.lines || []).map((l) => `${esc(l.item)} × ${fmt.num(l.qty)}${Number(l.fulfilled) && Number(l.fulfilled) < Number(l.qty) ? ` (${fmt.num(l.fulfilled)} ready)` : ''}`).join('<br>')}</td>
        <td class="num">${fmt.money(o.total)}</td><td>${badge(o.status, o.status === 'fulfilled' ? 'Ready for pickup' : o.status === 'closed' ? 'Picked up' : null)}</td>
        <td>${o.status === 'placed' && o.so_number.startsWith('WEB-') ? `<button class="btn sm ghost" data-cancel="${o.so_id}">Cancel</button>` : ''}</td></tr>`).join('')}</tbody></table>`
      : '<div class="empty"><b>No orders yet</b>Your pickup orders will appear here with live status.</div>';
  }
  async function openSecret(el) {
    secret = await App.rpc('portal_catalog', { p_secret: true });
    if (!secret.length) { App.toast('Nothing secret here… yet.', 'info'); return; }
    const d = secret[0], photo = 'img/dr-wright.png';
    const m = App.modal({ title: '🤫 The Secret Menu', body: `
      <div style="background:linear-gradient(135deg,#6b442c,#1c0f08);color:#f3d68a;border-radius:12px;padding:22px;display:flex;gap:20px;align-items:center;flex-wrap:wrap">
        <img src="${photo}" alt="Dr. Wright" style="width:130px;height:130px;border-radius:50%;object-fit:cover;object-position:top;border:5px solid #f3d68a">
        <div style="flex:1;min-width:200px"><div style="letter-spacing:4px;font-size:11px;font-weight:700">YOU FOUND IT</div>
          <div style="font-size:30px;font-weight:900;line-height:1.05;margin:4px 0">CHOOSE THE WRIGHT</div>
          <div style="font-style:italic">Always the Wright choice.</div>
          <div style="font-size:13px;margin-top:8px;color:#f7e7bd">${esc(d.description || '')}</div>
          <div style="font-size:22px;font-weight:800;margin-top:8px">${fmt.money(d.price * (1 - disc() / 100))} <span style="font-size:12px;font-weight:400">/ can</span></div></div></div>
      <h4 style="margin:16px 0 6px">Available now</h4>
      ${secret.map((r) => `<div class="avail-row"><span>${esc(r.location_name)}</span>${r.available > 0 ? `<b style="color:var(--green)">${fmt.num(r.available)} available</b>` : `<span class="muted">out · back ${fmt.short(r.est_date)}</span>`}</div>`).join('')}
      <div class="row" style="margin-top:14px"><label class="f">Quantity<input id="sq" type="number" min="1" step="6" value="24" class="qty"></label></div>`,
      actions: [{ label: 'Close' }, { label: 'Add to my order', cls: 'coral', onClick: (c, b) => {
        const q = Number(b.querySelector('#sq').value) || 0; if (q <= 0) return;
        cart.set(d.item_id, (cart.get(d.item_id) || 0) + q); c(); drawCart(el); App.toast('🍫 Choose the Wright added to your order', 'ok');
      } }] });
  }
  async function loadCatalog(el) { catalog = await App.rpc('portal_catalog', { p_secret: false }); if (secret.length) secret = await App.rpc('portal_catalog', { p_secret: true }); drawCatalog(el); drawCart(el); }

  async function render(el) {
    const { data: c } = await App.sb.from('customers').select('*').eq('id', App.profile.customer_id).maybeSingle();
    cust = c; pickLoc = pickLoc || App.profile.default_location_id || (c && c.home_location_id);
    document.title = 'Customer Portal · Kauai Energy';
    el.innerHTML = `
      <div class="portal-top"><img src="img/logo.svg" alt=""><div><b>Kauai Energy</b><div class="small" style="opacity:.8">Customer portal</div></div><span class="spacer"></span>
        <span class="live on" id="live" style="color:#cdeeea"><i></i><span>Live</span></span>
        <span class="small">${esc(App.profile.customer_name || '')} · ${esc(App.profile.email)}</span><button class="btn sm" id="out">Sign out</button></div>
      <div class="page" style="margin:0 auto">
        <div class="page-head"><div><h1>Order for pickup, ${esc(App.profile.customer_name || 'customer')}</h1><p>See what's available right now at each Kauai Energy location and place a pickup order. It goes straight into our order system — you'll see the status change here when it's ready.</p></div></div>
        <div class="grid g-2-1" style="align-items:start">
          <div><div class="grid g3" id="cat"></div></div>
          <div class="card" style="position:sticky;top:16px"><div class="card-h"><h3>Your pickup order</h3></div>
            <div class="card-b"><div class="form-grid"><label class="f">Pickup location<select id="loc">${App.opts(App.refs.locations, 'id', 'name', pickLoc)}</select></label>
              <label class="f">Pickup date<input id="date" type="date" min="${App.today()}" value="${App.addDays(App.today(), 1)}"></label></div></div>
            <div class="card-b flush" id="cart"></div>
            <div class="card-b"><label class="f">Note (optional)<input id="note" placeholder="dock door, contact, etc."></label>
              <button class="btn coral lg" id="place" style="width:100%;margin-top:12px">Place pickup order</button>
              <div style="text-align:right;margin-top:6px"><button id="psst" title="psst…" aria-label="Secret menu" style="border:0;background:none;color:#cdd6d4;font-size:13px;cursor:pointer;padding:2px 4px">✦</button></div></div></div>
        </div>
        <div class="card" style="margin-top:20px"><div class="card-h"><h3>My orders</h3><span class="muted small">updates live</span></div><div class="card-b flush table-wrap" id="orders"></div></div>
      </div>`;
    el.querySelector('#out').onclick = App.signOut;
    el.querySelector('#psst').onclick = () => openSecret(el);
    el.querySelector('#loc').onchange = (e) => { pickLoc = Number(e.target.value); drawCart(el); };
    el.querySelector('#cat').onclick = (e) => { const b = e.target.closest('[data-add]'); if (!b) return; const id = Number(b.dataset.add), q = Number(el.querySelector('#q' + id).value) || 0; if (q > 0) { cart.set(id, (cart.get(id) || 0) + q); drawCart(el); App.toast('Added to order', 'ok', 1200); } };
    el.querySelector('#cart').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { cart.delete(Number(b.dataset.rm)); drawCart(el); } };
    el.querySelector('#orders').onclick = async (e) => { const b = e.target.closest('[data-cancel]'); if (!b) return; if (!(await App.confirm('Cancel this pickup order?', 'Cancel order', 'coral'))) return; await App.rpc('cancel_sales_order', { p_so: Number(b.dataset.cancel) }); App.toast('Order cancelled'); loadOrders(el); };
    el.querySelector('#place').onclick = async (e) => {
      e.target.disabled = true;
      try {
        const r = await App.rpc('portal_place_order', { p_location: pickLoc, p_pickup: el.querySelector('#date').value, p_lines: [...cart.entries()].map(([item_id, qty]) => ({ item_id, qty })), p_notes: el.querySelector('#note').value || null });
        cart.clear(); App.modal({ title: 'Order placed — mahalo!', narrow: true, body: `<p>Your pickup order <b class="mono">${esc(r.so_number)}</b> for <b>${fmt.money(r.total)}</b> is in our system.</p><p class="muted">We'll prepare it at ${esc(App.refs.loc[pickLoc].name)} for ${fmt.date(el.querySelector('#date').value)}. Watch the status under <b>My orders</b>.</p>`, actions: [{ label: 'Done', cls: 'primary' }] });
        await loadCatalog(el); await loadOrders(el);
      } catch (x) { e.target.disabled = false; }
    };
    await loadCatalog(el); await loadOrders(el);
    setInterval(() => loadCatalog(el).catch(() => {}), 20000);
  }
  App.init({ page: 'portal', title: 'Customer Portal', render, onChange: async (el) => { await loadOrders(el); await loadCatalog(el); }, realtime: ['sales_orders'] });
})();
