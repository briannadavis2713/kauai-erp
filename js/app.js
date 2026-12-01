/* Kauai Energy ERP — shared app shell: auth, layout, data helpers, realtime, toasts, modals, scanning. */
(function () {
  'use strict';
  const cfg = window.KAUAI_CONFIG || {};
  const configured = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && !/YOUR-/.test(cfg.SUPABASE_URL + cfg.SUPABASE_ANON_KEY));
  const sb = configured && window.supabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;

  // ---------------- icons (24x24 stroke) ----------------
  const P = {
    dashboard: 'M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z',
    pos: 'M3 4h18v12H3zM7 20h10M12 16v4M7 8h4M7 11h2',
    orders: 'M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2 2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2zM9 12h6M9 16h4',
    returns: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
    inventory: 'M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
    barcode: 'M4 5v14M7 5v14M11 5v14M14 5v14M18 5v14M20 5v14',
    production: 'M2 20h20M4 20V9l5 3V9l5 3V9l5 3v8M17 6V3h3v9',
    mrp: 'M4 4h6v6H4zM14 14h6v6h-6zM10 7h4a3 3 0 0 1 3 3v4M7 10v4a3 3 0 0 0 3 3h4',
    purchase: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0',
    supplier: 'M1 3h15v13H1zM16 8h4l3 3v5h-7zM5.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
    planning: 'M3 3v18h18M7 14l4-4 4 4 5-6',
    finance: 'M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
    reports: 'M18 20V10M12 20V4M6 20v-6',
    forecast: 'M3 17l6-6 4 4 8-8M14 7h7v7',
    settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z',
    about: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
    camera: 'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    plus: 'M12 5v14M5 12h14', print: 'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z',
    logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9', menu: 'M3 6h18M3 12h18M3 18h18',
    truck: 'M1 3h15v13H1zM16 8h4l3 3v5h-7z', check: 'M20 6 9 17l-5-5', trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6', refresh: 'M23 4v6h-6M1 20v-6h6M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15'
  };
  const icon = (n, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${P[n] || ''}"/></svg>`;

  const STAFF = ['manager', 'cashier', 'warehouse', 'production'];
  const NAV = [
    { group: 'Overview' },
    { page: 'dashboard', href: 'dashboard.html', label: 'Executive Dashboard', icon: 'dashboard', roles: STAFF },
    { group: 'Sales' },
    { page: 'pos', href: 'pos.html', label: 'Point of Sale', icon: 'pos', roles: ['cashier'] },
    { page: 'sales-orders', href: 'sales-orders.html', label: 'Sales Orders', icon: 'orders', roles: ['cashier', 'warehouse'] },
    { page: 'returns', href: 'returns.html', label: 'Returns & Exchanges', icon: 'returns', roles: ['cashier', 'warehouse'] },
    { group: 'Operations' },
    { page: 'inventory', href: 'inventory.html', label: 'Inventory', icon: 'inventory', roles: STAFF },
    { page: 'labels', href: 'labels.html', label: 'Barcode Labels', icon: 'barcode', roles: STAFF },
    { page: 'wraps', href: 'wraps.html', label: 'Can Wraps', icon: 'print', roles: STAFF },
    { page: 'production', href: 'production.html', label: 'Production Orders', icon: 'production', roles: ['production', 'warehouse'] },
    { page: 'mrp', href: 'mrp.html', label: 'MRP', icon: 'mrp', roles: ['production', 'warehouse'] },
    { group: 'Purchasing' },
    { page: 'purchasing', href: 'purchasing.html', label: 'Purchase Orders', icon: 'purchase', roles: ['warehouse', 'production'] },
    { page: 'suppliers', href: 'suppliers.html', label: 'Suppliers & Scorecard', icon: 'supplier', roles: ['warehouse', 'production'] },
    { page: 'planning', href: 'planning.html', label: 'Reorder Planning', icon: 'planning', roles: ['warehouse', 'production'] },
    { group: 'Analytics' },
    { page: 'financials', href: 'financials.html', label: 'Financials', icon: 'finance', roles: [] },
    { page: 'reports', href: 'reports.html', label: 'Manager Reports', icon: 'reports', roles: [] },
    { page: 'forecast', href: 'forecast.html', label: 'Forecast & What-If', icon: 'forecast', roles: ['warehouse', 'production'] },
    { group: 'System' },
    { page: 'settings', href: 'settings.html', label: 'Settings', icon: 'settings', roles: [] },
    { page: 'help', href: 'help.html', label: 'How-To Guide', icon: 'orders', roles: STAFF },
    { page: 'about', href: 'about.html', label: 'About this System', icon: 'about', roles: STAFF }
  ];
  const canSee = (item, role) => role === 'manager' || item.roles.includes(role);

  // ---------------- formatting ----------------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (d) => new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const fmt = {
    money: (n, d = 2) => (n == null || isNaN(n) ? '—' : (Number(n) < 0 ? '-$' : '$') + nf(d).format(Math.abs(Number(n)))),
    num: (n, d = 0) => (n == null || isNaN(n) ? '—' : nf(d).format(Number(n))),
    qty: (n, uom) => {
      if (n == null || isNaN(n)) return '—';
      const v = Number(n), d = Math.abs(v) < 10 && v % 1 !== 0 ? 2 : (v % 1 !== 0 ? 1 : 0);
      return nf(d).format(v) + (uom ? ` <span class="muted small">${esc(uom)}</span>` : '');
    },
    pct: (n, d = 1) => (n == null || isNaN(n) ? '—' : nf(d).format(Number(n)) + '%'),
    date: (s) => {
      if (!s) return '—';
      const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T12:00:00') : new Date(s);
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    },
    short: (s) => {
      if (!s) return '—';
      const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T12:00:00') : new Date(s);
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    },
    dt: (s) => (s ? new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—')
  };
  const today = () => new Date().toLocaleDateString('en-CA');
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
  const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);

  const STATUS = {
    placed: ['Order Placed', 'b-blue'], backordered: ['Backordered', 'b-amber'], fulfilled: ['Fulfilled', 'b-teal'], closed: ['Closed', 'b-green'],
    cancelled: ['Cancelled', 'b-gray'], sent: ['Order Sent', 'b-blue'], partial: ['Partially Received', 'b-amber'], received: ['Received', 'b-teal'],
    planned: ['Planned', 'b-blue'], in_progress: ['In Progress', 'b-amber'], completed: ['Completed', 'b-green'], open: ['Open', 'b-amber'], paid: ['Paid', 'b-green'],
    Keep: ['Keep', 'b-green'], Watch: ['Watch', 'b-amber'], Replace: ['Replace', 'b-red'], New: ['New', 'b-gray'],
    return: ['Return', 'b-coral'], exchange: ['Exchange', 'b-blue'], restock: ['Restocked', 'b-green'], quarantine: ['Quarantine', 'b-red'], issued: ['Issued', 'b-blue'],
    POS: ['POS', 'b-coral'], SO: ['Sales order', 'b-teal'], PORTAL: ['Portal', 'b-blue'], HISTORY: ['History', 'b-gray']
  };
  const badge = (s, label) => { const [l, c] = STATUS[s] || [s, 'b-gray']; return `<span class="badge ${c}">${esc(label || l)}</span>`; };
  const FLAVOR = { 'Açaí': '#6d2a6b', 'Choose the Wright': '#5a3825', 'Banana': '#d9a400', 'Coconut': '#8b6a4f', 'Ocean Water': '#2f86c9', 'Pineapple': '#ef9a2a', 'Island Variety 12-Pack': '#f26b55' };
  const swatch = (name) => FLAVOR[name] || '#0f7b7c';

  // ---------------- toasts & modals ----------------
  function toast(msg, type = 'ok', ms = 3800) {
    let box = document.querySelector('.toasts');
    if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
    const t = document.createElement('div'); t.className = `toast ${type}`; t.innerHTML = `<div>${msg}</div>`;
    box.appendChild(t); setTimeout(() => t.remove(), ms);
  }
  function modal({ title, body = '', actions = [], wide = false, narrow = false, onOpen } = {}) {
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''} ${narrow ? 'narrow' : ''}" role="dialog" aria-modal="true">
      <div class="modal-h"><h2>${title}</h2><button class="x" aria-label="Close">&times;</button></div>
      <div class="modal-b"></div><div class="modal-f"></div></div>`;
    const b = bg.querySelector('.modal-b'), f = bg.querySelector('.modal-f');
    if (typeof body === 'string') b.innerHTML = body; else b.appendChild(body);
    const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    bg.querySelector('.x').onclick = close;
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
    if (!actions.length) f.remove();
    actions.forEach((a) => {
      const btn = document.createElement('button'); btn.className = `btn ${a.cls || ''}`; btn.innerHTML = a.label;
      btn.onclick = async () => {
        if (!a.onClick) return close();
        btn.disabled = true;
        try { const keep = await a.onClick(close, b); if (keep !== false) {} } catch (e) { /* toast already shown */ } finally { btn.disabled = false; }
      };
      f.appendChild(btn);
    });
    document.body.appendChild(bg);
    const first = b.querySelector('input:not([type=hidden]),select,textarea'); if (first) setTimeout(() => first.focus(), 30);
    if (onOpen) onOpen(b, close);
    return { root: b, close };
  }
  function confirmBox(message, okLabel = 'Confirm', cls = 'primary') {
    return new Promise((res) => {
      modal({ title: 'Please confirm', narrow: true, body: `<p style="margin:0">${message}</p>`,
        actions: [{ label: 'Cancel', onClick: (c) => { c(); res(false); } }, { label: okLabel, cls, onClick: (c) => { c(); res(true); } }] });
    });
  }
  function printHTML(html, title = 'Print', css = '') {
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    const href = new URL('css/styles.css', location.href).href;
    f.contentDocument.open();
    f.contentDocument.write(`<!doctype html><html><head><title>${esc(title)}</title><link rel="stylesheet" href="${href}"><style>body{background:#fff;padding:12px}${css}</style></head><body>${html}</body></html>`);
    f.contentDocument.close();
    const go = () => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 1500); };
    setTimeout(() => { const fs = f.contentDocument.fonts; (fs && fs.ready ? Promise.race([fs.ready, new Promise((r) => setTimeout(r, 2500))]) : Promise.resolve()).then(go); }, 500);
  }
  const loaded = {};
  function loadScript(src) {
    if (!loaded[src]) loaded[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s); });
    return loaded[src];
  }

  // ---------------- data ----------------
  let lastLocal = 0;
  const cleanErr = (e) => (e && (e.message || e.error_description || e.hint)) || String(e);
  async function rpc(name, args = {}, { quiet = false } = {}) {
    lastLocal = Date.now();
    const { data, error } = await sb.rpc(name, args);
    if (error) { if (!quiet) toast(esc(cleanErr(error)), 'err', 6000); throw error; }
    return data;
  }
  async function select(table, build, { quiet = false } = {}) {
    let q = sb.from(table).select('*');
    if (build) q = build(q);
    const { data, error } = await q;
    if (error) { if (!quiet) toast(esc(cleanErr(error)), 'err', 6000); throw error; }
    return data;
  }
  async function loadRefs() {
    const [items, locations, customers, suppliers, settings, reasons] = await Promise.all([
      select('items', (q) => q.order('id')), select('locations', (q) => q.order('id')), select('customers', (q) => q.order('name')),
      select('suppliers', (q) => q.order('name')), select('settings', (q) => q.order('sort')), select('reason_codes', (q) => q.order('label'))
    ]);
    const s = {}; settings.forEach((r) => (s[r.key] = Number(r.value)));
    App.refs = { items, locations, customers, suppliers, settings: s, settingsRows: settings, reasons,
      item: Object.fromEntries(items.map((i) => [i.id, i])), byBarcode: Object.fromEntries(items.map((i) => [String(i.barcode), i])),
      loc: Object.fromEntries(locations.map((l) => [l.id, l])), cust: Object.fromEntries(customers.map((c) => [c.id, c])),
      sup: Object.fromEntries(suppliers.map((c) => [c.id, c])) };
    return App.refs;
  }
  const opts = (rows, val, label, selected, placeholder) =>
    (placeholder ? `<option value="">${esc(placeholder)}</option>` : '') +
    rows.map((r) => `<option value="${esc(r[val])}" ${String(r[val]) === String(selected) ? 'selected' : ''}>${esc(typeof label === 'function' ? label(r) : r[label])}</option>`).join('');
  const reasonOpts = (cat, sel) => opts(App.refs.reasons.filter((r) => r.category === cat), 'code', 'label', sel);
  const sellable = () => App.refs.items.filter((i) => i.item_type !== 'component' && i.is_active);

  // ---------------- scanning (USB keyboard-wedge + phone camera) ----------------
  const Scanner = {
    handlers: [],
    // A USB scanner "types" the barcode very fast and presses Enter. When focus is not in a text field,
    // we capture those keystrokes globally; inputs marked .scan-input handle Enter themselves.
    listen(cb) { this.handlers.push(cb); },
    emit(code) { code = String(code).trim(); if (code) this.handlers.forEach((h) => h(code)); },
    async camera(onCode, title = 'Scan a barcode') {
      try { await loadScript('https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js'); }
      catch (e) { toast('Camera scanner library could not load (check internet).', 'err'); return; }
      let scanner;
      const m = modal({ title, narrow: true,
        body: `<div id="qr-reader" style="width:100%"></div><p class="muted small" style="margin:10px 0 0">Point the camera at the barcode label. Works on phones over HTTPS (GitHub Pages).</p>`,
        actions: [{ label: 'Close', onClick: async (c) => { try { await scanner.stop(); } catch (e) {} c(); } }] });
      const F = window.Html5QrcodeSupportedFormats;
      scanner = new window.Html5Qrcode('qr-reader', { formatsToSupport: [F.CODE_128, F.EAN_13, F.UPC_A, F.CODE_39, F.EAN_8, F.QR_CODE], verbose: false });
      try {
        await scanner.start({ facingMode: 'environment' }, { fps: 12, qrbox: { width: 280, height: 140 } }, async (text) => {
          try { await scanner.stop(); } catch (e) {}
          m.close(); if (navigator.vibrate) navigator.vibrate(60); onCode(text.trim());
        });
      } catch (e) { m.root.innerHTML = `<div class="callout bad">Camera unavailable: ${esc(e.message || e)}. Allow camera access, or use a USB scanner / type the code.</div>`; }
    }
  };
  (function wedge() {
    let buf = '', last = 0;
    document.addEventListener('keydown', (e) => {
      const t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (typing || e.ctrlKey || e.metaKey || e.altKey) { buf = ''; return; }
      const now = Date.now();
      if (now - last > 80) buf = '';
      last = now;
      if (e.key === 'Enter') { if (buf.length >= 4) { e.preventDefault(); Scanner.emit(buf); } buf = ''; return; }
      if (e.key.length === 1) buf += e.key;
    });
  })();

  // ---------------- shell ----------------
  function renderShell(o) {
    const role = App.profile.role;
    const nav = NAV.filter((n, i) => {
      if (n.group) { const next = NAV.slice(i + 1); const end = next.findIndex((x) => x.group); return next.slice(0, end < 0 ? undefined : end).some((x) => canSee(x, role)); }
      return canSee(n, role);
    }).map((n) => n.group ? `<div class="nav-group">${n.group}</div>`
      : `<a href="${n.href}" class="${n.page === o.page ? 'active' : ''}">${icon(n.icon)}<span>${n.label}</span></a>`).join('');
    const name = App.profile.full_name || App.profile.email;
    document.body.innerHTML = `
    <div class="shell">
      <aside class="sidebar" id="sidebar">
        <div class="brand"><img src="img/logo.svg" alt=""><div><b>Kauai Energy</b><span>Mini-ERP</span></div></div>
        <nav class="nav">${nav}</nav>
        <div class="sidebar-foot">Phoenix Plant · 4 DCs<br>Data: Supabase · Live sync on</div>
      </aside>
      <div class="main">
        <header class="topbar">
          <button class="btn ghost menu-btn" id="menuBtn" aria-label="Menu">${icon('menu')}</button>
          <h1><span class="crumb">${esc(o.group || '')}</span>${esc(o.title)}</h1>
          <span class="live" id="live" title="Realtime connection"><i></i><span>Connecting…</span></span>
          <div class="user-chip"><div class="avatar">${esc(name.split(' ').map((x) => x[0]).join('').slice(0, 2).toUpperCase())}</div>
            <div class="who"><b>${esc(name)}</b><span>${esc(role)}</span></div>
            <button class="btn ghost sm" id="signout" title="Sign out">${icon('logout')}</button></div>
        </header>
        <main class="page" id="page"></main>
      </div>
    </div>`;
    document.getElementById('signout').onclick = signOut;
    document.getElementById('menuBtn').onclick = () => document.getElementById('sidebar').classList.toggle('open');
    document.title = `${o.title} · Kauai Energy ERP`;
  }
  function setLive(on, text) {
    const el = document.getElementById('live'); if (!el) return;
    el.classList.toggle('on', on); el.querySelector('span').textContent = text || (on ? 'Live' : 'Offline');
  }
  function fatal(html) {
    document.body.innerHTML = `<div style="min-height:100vh;display:grid;place-items:center;padding:24px"><div class="card" style="max-width:560px;padding:28px">${html}</div></div>`;
  }
  async function signOut() { try { await sb.auth.signOut(); } catch (e) {} location.href = 'index.html'; }

  // ---------------- realtime ----------------
  let rtTimer = null, rtToastAt = 0;
  const RT_LABEL = { inventory: 'Inventory', sales_orders: 'Sales orders', purchase_orders: 'Purchase orders', production_orders: 'Production',
    returns: 'Returns', supplier_invoices: 'Payables', settings: 'Settings', suppliers: 'Suppliers' };
  function subscribe(tables, onChange) {
    if (!tables || !tables.length) { setLive(true, 'Live'); return; }
    const ch = sb.channel('erp-live-' + Math.random().toString(36).slice(2));
    tables.forEach((t) => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, (p) => {
      const el = document.getElementById('live'); if (el) { el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
      const remote = Date.now() - lastLocal > 2500;
      if (remote && Date.now() - rtToastAt > 4000) { rtToastAt = Date.now(); toast(`<b>Live update</b> · ${RT_LABEL[p.table] || p.table} changed by another user — refreshed.`, 'info'); }
      clearTimeout(rtTimer); rtTimer = setTimeout(() => onChange && onChange(p), 450);
    }));
    ch.subscribe((status) => setLive(status === 'SUBSCRIBED', status === 'SUBSCRIBED' ? 'Live' : 'Reconnecting…'));
  }

  // ---------------- page bootstrap ----------------
  async function init(o) {
    if (!configured) {
      return fatal(`<h2>Connect your Supabase project</h2><p class="muted">Edit <code>js/config.js</code> and paste your project URL and <b>anon public</b> key
        (Supabase → Project Settings → API). Then reload.</p>`);
    }
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { location.href = 'index.html'; return; }
    let prof;
    try { prof = await rpc('my_profile', {}, { quiet: true }); } catch (e) { prof = null; }
    if (!prof) {
      return fatal(`<h2>Account not set up</h2><p class="muted">You're signed in as <b>${esc(session.user.email)}</b>, but this email has no ERP role.
        Add it to <code>user_role_map</code> and run <code>select sync_profiles();</code> in the Supabase SQL Editor.</p><button class="btn" onclick="App.signOut()">Sign out</button>`);
    }
    App.profile = prof;
    if (prof.role === 'customer' && o.page !== 'portal') { location.href = 'portal.html'; return; }
    if (prof.role !== 'customer' && o.page === 'portal') { location.href = 'dashboard.html'; return; }
    if (o.page === 'portal') document.body.innerHTML = '<div id="page"></div>';
    else {
      const navItem = NAV.find((n) => n.page === o.page);
      renderShell(o);
      if (navItem && !canSee(navItem, prof.role)) {
        document.getElementById('page').innerHTML = `<div class="card"><div class="empty"><div class="ico">🔒</div><b>Not available for the ${esc(prof.role)} role</b>
          Ask a manager if you need access. <div style="margin-top:12px"><a class="btn" href="dashboard.html">Back to dashboard</a></div></div></div>`;
        setLive(false, '—'); return;
      }
    }
    try {
      await loadRefs();
      const pageEl = document.getElementById('page');
      await o.render(pageEl);
      if (window.Assistant) try { window.Assistant.mount(); } catch (e) { console.error(e); }
      subscribe(o.realtime, async (p) => { try { if (p.table === 'settings' || p.table === 'suppliers') await loadRefs(); await (o.onChange || o.render)(pageEl, p); } catch (e) { console.error(e); } });
    } catch (e) {
      console.error(e);
      const pageEl = document.getElementById('page');
      if (pageEl) pageEl.innerHTML = `<div class="callout bad">Something went wrong loading this page: ${esc(cleanErr(e))}</div>`;
    }
  }

  // Chart.js wrapper: re-renders cleanly on live refresh; consistent palette
  const PALETTE = ['#0f7b7c', '#f26b55', '#2f86c9', '#d9a400', '#6d2a6b', '#8b6a4f', '#1f9d55', '#a9b6b3'];
  function chart(canvas, config) {
    if (!window.Chart || !canvas) return null;
    if (canvas._chart) canvas._chart.destroy();
    window.Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    window.Chart.defaults.color = '#5f706d';
    config.options = Object.assign({ responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
      plugins: { legend: { labels: { boxWidth: 12, usePointStyle: true } } } }, config.options || {});
    canvas._chart = new window.Chart(canvas, config);
    return canvas._chart;
  }

  const App = { sb, configured, init, chart, PALETTE, rpc, select, loadRefs, toast, modal, confirm: confirmBox, printHTML, loadScript, Scanner, icon, esc, fmt, badge,
    today, addDays, daysBetween, opts, reasonOpts, sellable, swatch, signOut, refs: {}, profile: null, NAV, setLive };
  window.App = App;
})();
