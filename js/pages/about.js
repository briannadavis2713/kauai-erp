/* About this System — tools used, architecture, data model, formulas, verification. */
(function () {
  const { esc, fmt } = App;
  async function render(el) {
    const [hist, txns] = await Promise.all([App.select('v_sales_orders', (q) => q.eq('channel', 'HISTORY').order('order_date').limit(1)), App.select('v_txns', (q) => q.order('id', { ascending: false }).limit(1))]);
    const card = (t, b) => `<div class="card"><div class="card-h"><h3>${t}</h3></div><div class="card-b">${b}</div></div>`;
    const tool = (n, role, url) => `<tr><td><b>${n}</b></td><td>${role}</td><td><a href="${url}" target="_blank" rel="noopener">${url.replace('https://', '')}</a></td></tr>`;
    el.innerHTML = `
      <div class="page-head"><div><h1>About this System</h1><p>Kauai Energy mini-ERP — built by our GSCM 401 team to show how sales, purchasing, inventory, production, planning and finance share one database so that every department works from the same numbers.</p></div></div>
      <div class="card" style="margin-bottom:16px"><div class="card-h"><h3>Tools used</h3></div><div class="card-b flush"><table class="t">
        <thead><tr><th>Tool</th><th>What we used it for</th><th>Link</th></tr></thead><tbody>
        ${tool('Claude Code (Anthropic)', 'AI coding assistant. Generated the database schema, business-logic SQL functions, seed-data generator, every web page and the automated test checklist. The team reviewed, ran and verified every capability against the database.', 'https://www.anthropic.com/claude-code')}
        ${tool('Supabase', 'Hosted PostgreSQL database, user authentication (logins + roles), Row Level Security, and Realtime change broadcasts for multi-user live updates.', 'https://supabase.com')}
        ${tool('GitHub Pages', 'Free static hosting for the HTML/CSS/JavaScript front end, served over HTTPS (needed for the phone-camera scanner).', 'https://pages.github.com')}
        ${tool('supabase-js', 'JavaScript client: sign-in, queries, calling our SQL functions (RPCs) and Realtime subscriptions.', 'https://github.com/supabase/supabase-js')}
        ${tool('Chart.js', 'Charts on the dashboard, reports, financials, production and forecast pages.', 'https://www.chartjs.org')}
        ${tool('JsBarcode', 'Renders Code128 barcodes for the printable label sheet and POS receipts.', 'https://github.com/lindell/JsBarcode')}
        ${tool('Ask Mr. Right (built in)', 'The in-app ERP assistant: answers questions from live data, explains ERP/MRP terms and gives step-by-step how-tos. Runs in the browser on the same secure queries as the pages: no AI account or cost.', 'https://github.com/briannadavis2713/kauai-erp')}
        ${tool('html5-qrcode', 'Phone/laptop camera barcode scanning (USB scanners work as keyboard input with no library).', 'https://github.com/mebjas/html5-qrcode')}
        </tbody></table></div></div>
      <div class="grid g2">
        ${card('Architecture', `<div class="formula" style="line-height:1.9">Browser (GitHub Pages) ── supabase-js ──▶ Supabase<br>
          &nbsp;&nbsp;• <b>Auth</b>: email + password; role from <code>profiles</code><br>&nbsp;&nbsp;• <b>Reads</b>: tables &amp; views, filtered by Row Level Security<br>
          &nbsp;&nbsp;• <b>Writes</b>: only through SQL functions (RPCs) such as <code>pos_checkout</code>, <code>receive_po</code>, <code>issue_production_order</code> — each one is a single all-or-nothing transaction that moves inventory, cost and the ledger together<br>
          &nbsp;&nbsp;• <b>Realtime</b>: inventory/order changes are pushed to every open screen</div>
          <p class="muted small">Only the public <i>anon</i> key is in the website. Customers can't see costs or other customers' orders; cashiers can't change settings or pay bills.</p>`)}
        ${card('Company & data', `<ul style="margin:0;padding-left:18px;line-height:1.8">
          <li>Locations: Phoenix production plant + Chicago, Austin, Miami, Seattle distribution centers</li>
          <li>${App.refs.items.length} items: 5 drinks + Island Variety 12-Pack (parents with BOMs) and ${App.refs.items.filter((i) => i.item_type === 'component').length} purchased components</li>
          <li>${App.refs.suppliers.length} suppliers, ${App.refs.customers.length} retail customers, each with a portal login</li>
          <li>Sales history since ${hist[0] ? fmt.date(hist[0].order_date) : '—'} from a deterministic generator: summer seasonality, weekday pattern, growth trend, flavor and customer mix</li>
          <li>Historical POs (late and short shipments), production orders with scrap/rework reason codes, unpaid invoices, open orders for MRP</li>
          <li>Every movement is in the transaction log (${txns[0] ? fmt.num(txns[0].id) : 0} so far)</li></ul>`)}
      </div>
      <div class="card" style="margin-top:16px"><div class="card-h"><h3>Key formulas (all calculated from stored data)</h3></div><div class="card-b"><div class="grid g2">
        <div class="formula">Weighted avg cost = (on-hand × avg + received × cost) ÷ new on-hand<br>COGS = units shipped × weighted avg cost at that location<br>
          Gross margin = net sales − COGS · Net sales = gross − discounts − returns<br>Inventory turnover = annualized COGS ÷ inventory value</div>
        <div class="formula">Avg daily usage d = last ${App.refs.settings.usage_lookback_days} days of sales (exploded through BOM)<br>Reorder point = d × lead time + safety stock (d × ${App.refs.settings.safety_stock_days} days)<br>
          EOQ = √(2 × annual demand × S ÷ H), H = ${App.refs.settings.holding_cost_pct}% × unit cost<br>Periodic: order-up-to = d × (R + L) + SS</div>
        <div class="formula">MRP: gross req. = open sales-order qty × BOM qty per<br>projected = on hand + scheduled receipts − gross; net = shortfall<br>order-by date = requirement week − component lead time</div>
        <div class="formula">Production: yield = (good + reworked) ÷ started · scrap rate = scrap ÷ started<br>unit cost = material issued ÷ good units · cycle time = finish − start<br>
          Supplier score = 45% on-time + 35% fill rate + 20% lead-time ratio</div></div></div></div>
      <div class="card" style="margin-top:16px"><div class="card-h"><h3>How we verified it</h3></div><div class="card-b"><p style="margin-top:0">AI tools write plausible code that does not always work, so we tested the system end-to-end: an automated checklist runs every business function <i>as the real user roles</i> and checks the numbers — e.g. a POS sale of 10 Açaí in Chicago lowers on-hand by exactly 10, posts $39.90 revenue and 10 × weighted-average cost as COGS, lowers inventory value by the same amount; a 2,000-can sales order adds exactly 16 L of Açaí flavoring (2,000 × 0.008 L) to MRP; EOQ and reorder point match a hand calculation; security rules block customers from costs and cashiers from settings.</p>
        <p class="muted small" style="margin-bottom:0">Source: <code>sql/</code> (schema, functions, seed, users) and <code>test/verify.py</code> in our GitHub repository.</p></div></div>`;
  }
  App.init({ page: 'about', title: 'About this System', group: 'System', render });
})();
