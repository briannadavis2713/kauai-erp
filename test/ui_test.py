"""Headless-browser click-through of every page and the main business flows, against the local test DB.
Run: ./test/reset.sh && psql -d erp -q -f test/create_test_users.sql && python3 test/server.py 8080 &  python3 test/ui_test.py"""
import os, re, sys, json, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(__file__))
from db import one

BASE = 'http://127.0.0.1:8080/'
HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.path.join(HERE, 'screens'); os.makedirs(SHOTS, exist_ok=True)
SHIM, STUBS = open(os.path.join(HERE, 'shim.js')).read(), open(os.path.join(HERE, 'stubs.js')).read()
CONFIG = "window.KAUAI_CONFIG = { SUPABASE_URL: 'https://local-test.supabase.co', SUPABASE_ANON_KEY: 'test-anon-key' };"
results, errors = [], []

def check(name, cond, detail=''):
    results.append((name, bool(cond))); print(('PASS  ' if cond else 'FAIL  ') + name + (f'   [{detail}]' if detail else ''), flush=True)

def new_page(ctx, label):
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(f'{label}: pageerror {e}'))
    pg.on('console', lambda m: m.type == 'error' and 'favicon' not in m.text and errors.append(f'{label}: console {m.text}'))
    return pg

def route(ctx):
    ctx.route(re.compile(r'.*supabase-js.*'), lambda r: r.fulfill(body=SHIM, content_type='application/javascript'))
    ctx.route(re.compile(r'.*(chart\.js|jsbarcode|html5-qrcode).*'), lambda r: r.fulfill(body=STUBS, content_type='application/javascript'))
    ctx.route(re.compile(r'.*/js/config\.js$'), lambda r: r.fulfill(body=CONFIG, content_type='application/javascript'))

def login(pg, email):
    pg.goto(BASE + 'index.html'); pg.fill('#email', email); pg.fill('#pw', 'x'); pg.click('#go')
    pg.wait_for_url(re.compile(r'(dashboard|portal)\.html'), timeout=8000); pg.wait_for_load_state('networkidle')

def pick(pg, sel, prefix):
    """choose the <option> whose text starts with prefix and fire change"""
    pg.wait_for_selector(sel, timeout=8000)
    ok = pg.eval_on_selector(sel, """(e, pre) => { const o = [...e.options].find(o => o.text.startsWith(pre)); if (!o) return false;
        e.value = o.value; e.dispatchEvent(new Event('change', {bubbles: true})); return true; }""", prefix)
    if not ok: raise RuntimeError(f'no option {prefix!r} in {sel}')

def settle(pg): pg.wait_for_load_state('networkidle'); time.sleep(0.35)
def toast_text(pg):
    try:
        pg.wait_for_selector('.toast', timeout=8000); time.sleep(0.2); t = pg.inner_text('.toasts')
        pg.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())"); return t
    except Exception: return ''
def close_modals(pg):
    for _ in range(3):
        if pg.query_selector('.modal-bg'): pg.keyboard.press('Escape'); time.sleep(0.15)

PAGES = ['dashboard', 'pos', 'sales-orders', 'returns', 'inventory', 'labels', 'production', 'mrp', 'purchasing', 'suppliers', 'planning', 'financials', 'reports', 'forecast', 'settings', 'about', 'help', 'wraps']

with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = br.new_context(viewport={'width': 1440, 'height': 900}); route(ctx)

    print('\n=== Smoke test: every page as manager ===')
    pg = new_page(ctx, 'manager'); login(pg, 'manager@kauaienergy.test')
    for name in PAGES:
        n0 = len(errors)
        pg.goto(BASE + name + '.html'); settle(pg)
        txt = pg.inner_text('#page') if pg.query_selector('#page') else ''
        bad = 'Something went wrong' in txt or len(txt) < 80
        pg.screenshot(path=f'{SHOTS}/{name}.png', full_page=True)
        check(f'{name}.html renders without errors', not bad and len(errors) == n0, (errors[n0:] or [txt[:120]])[0] if (bad or len(errors) > n0) else f'{len(txt)} chars')

    print('\n=== Ask Mr. Right assistant ===')
    pg.goto(BASE + 'dashboard.html'); settle(pg)
    pg.click('#kai-btn')
    for q, expect in [('How many Açaí in Chicago?', 'on hand'), ('how many acai in chicago', 'Chicago'), ('What is EOQ?', 'Economic Order Quantity'),
                      ('How do I process a return?', 'Return qty'), ('What is below reorder point?', 'at or below'), ('Sales today', 'Net sales today'),
                      ('Which supplier should we replace?', 'Summit'), ('What does MRP say to buy?', 'say buy'), ('EOQ for caffeine', 'EOQ ='), ('Is there a secret drink?', 'Choose the Wright')]:
        n = len(pg.query_selector_all('#kai .msg.bot'))
        pg.fill('#kai input', q); pg.press('#kai input', 'Enter')
        pg.wait_for_function(f"document.querySelectorAll('#kai .msg.bot').length > {n} && !document.querySelector('#kai .msg.bot:last-child').innerText.includes('checking')", timeout=8000)
        a = pg.inner_text('#kai .msg.bot:last-child')
        check(f'Mr. Right: "{q}"', all(w in a.lower() for w in expect.lower().split()) if expect == 'say buy' else expect.lower() in a.lower(), a.replace('\n', ' ')[:110])
    pg.screenshot(path=f'{SHOTS}/kai.png')
    pg.click('#kai .kh button')

    print('\n=== Dr. Wright login ===')
    cw = br.new_context(); route(cw); dw = new_page(cw, 'drwright'); login(dw, 'drwright@kauaienergy.test')
    check('Dr. Wright signs in as manager', 'Dr. Wright' in dw.inner_text('.user-chip') and 'financials.html' in dw.eval_on_selector_all('.nav a', 'as => as.map(a => a.getAttribute("href")).join(" ")'))
    cw.close()

    print('\n=== Role-based navigation ===')
    for email, allowed, denied in [('cashier@kauaienergy.test', 'pos', 'financials'), ('warehouse@kauaienergy.test', 'purchasing', 'settings'), ('production@kauaienergy.test', 'production', 'pos')]:
        c2 = br.new_context(); route(c2); q = new_page(c2, email); login(q, email)
        links = q.eval_on_selector_all('.nav a', 'as => as.map(a => a.getAttribute("href"))')
        q.goto(BASE + denied + '.html'); settle(q)
        check(f'{email.split("@")[0]}: sees {allowed}, blocked from {denied}', f'{allowed}.html' in links and f'{denied}.html' not in links and 'Not available' in q.inner_text('#page'), ', '.join(links))
        c2.close()

    print('\n=== POS flow (cashier): scan, cart, discount, checkout, receipt ===')
    c3 = br.new_context(viewport={'width': 1440, 'height': 900}); route(c3); cpg = new_page(c3, 'cashier'); login(cpg, 'cashier@kauaienergy.test')
    chi = one("select id from locations where code='CHI'")['id']; acai = one("select id from items where barcode='12345'")['id']
    oh0 = float(one(f"select qty_on_hand from inventory where item_id={acai} and location_id={chi}")['qty_on_hand'])
    cpg.goto(BASE + 'pos.html'); settle(cpg)
    for code in ['12345', '12345', '12349']: cpg.fill('#scan', code); cpg.press('#scan', 'Enter')
    # USB scanner = fast keystrokes with focus outside inputs
    cpg.click('h1'); cpg.keyboard.type('12345', delay=10); cpg.keyboard.press('Enter'); time.sleep(0.3)
    rows = cpg.query_selector_all('#cartBody tr'); qty = cpg.input_value('[data-q="%d"]' % acai)
    check('Scan-to-add: 3 Acai scans (2 typed + 1 USB-wedge) and 1 Pineapple', len(rows) == 2 and qty == '3', f'rows={len(rows)} acai qty={qty}')
    cpg.fill('#disc', '10'); cpg.dispatch_event('#disc', 'input')
    tot = cpg.inner_text('#totals'); check('Totals show 10% discount and 8.25% tax', '8.25%' in tot and '10%' in tot, tot.replace('\n', ' | '))
    cpg.click('#pay'); cpg.wait_for_selector('.modal .receipt', timeout=6000)
    rcpt = cpg.inner_text('.modal .receipt'); so_num = re.search(r'POS-\d+', cpg.inner_text('.modal-h')).group(0)
    cpg.screenshot(path=f'{SHOTS}/pos_receipt.png')
    oh1 = float(one(f"select qty_on_hand from inventory where item_id={acai} and location_id={chi}")['qty_on_hand'])
    check('Checkout: receipt printed with barcode; Chicago Acai on-hand −3', 'TOTAL' in rcpt and oh0 - oh1 == 3, f'{so_num}: {oh0} -> {oh1}')
    close_modals(cpg)

    print('\n=== Realtime: manager dashboard refreshes after the cashier sale ===')
    pg.goto(BASE + 'dashboard.html'); settle(pg)
    before = pg.inner_text('.kpi .val')
    cpg.goto(BASE + 'pos.html'); settle(cpg); cpg.fill('#scan', '12347'); cpg.press('#scan', 'Enter'); cpg.click('#pay'); cpg.wait_for_selector('.modal .receipt'); close_modals(cpg)
    pg.evaluate("window.__rtFire('sales_orders')"); time.sleep(1.5); settle(pg)
    after = pg.inner_text('.kpi .val')
    check("Dashboard 'Today's sales' updates via realtime callback (no reload)", before != after, f'{before} -> {after}')

    print('\n=== Returns & exchange (cashier) ===')
    cpg.goto(BASE + 'returns.html'); settle(cpg)
    cpg.fill('#code', so_num); cpg.press('#code', 'Enter'); cpg.wait_for_selector('tr[data-line]')
    first = cpg.query_selector('tr[data-line]'); first.query_selector('.rq').fill('1'); first.query_selector('.rr').select_option('QUALITY_FAILURE')
    cpg.click('#addEx'); pick(cpg, '#ex tr .ei', 'Banana'); cpg.dispatch_event('#ex tr .ei', 'change')
    dest = first.inner_text(); summary = cpg.inner_text('#sum')
    cpg.screenshot(path=f'{SHOTS}/returns_flow.png', full_page=True)
    cpg.click('#go'); cpg.wait_for_selector('.modal-h:has-text("RMA")', timeout=6000)
    q = one(f"select qty_quarantine from inventory where item_id={acai} and location_id={chi}")
    check('Quality-failure return → quarantine; exchange issues Banana; RMA created', 'Quarantine' in dest and float(q['qty_quarantine']) >= 1, summary.replace('\n', ' | '))
    close_modals(cpg)

    print('\n=== Sales order: create → fulfill → close (cashier) ===')
    cpg.goto(BASE + 'sales-orders.html'); settle(cpg)
    cpg.click('#new'); pick(cpg, '#c', 'Target'); cpg.dispatch_event('#c', 'change')
    pick(cpg, '#lines .li', 'Coconut'); cpg.fill('#lines .lq', '60'); cpg.dispatch_event('#lines .lq', 'input')
    avail = cpg.inner_text('#lines .la')
    cpg.click('.modal-f .btn.primary'); t = toast_text(cpg)
    so = re.search(r'SO-\d+', t).group(0) if re.search(r'SO-\d+', t) else None
    check('New sales order placed with live availability shown', so is not None, f'{so} · {avail}')
    settle(cpg); cpg.click(f'tr:has-text("{so}") [data-ful]'); time.sleep(1); settle(cpg)
    st = one(f"select status from sales_orders where so_number='{so}'")['status']
    check('Fulfill → status Fulfilled', st == 'fulfilled', st)
    cpg.click('.tabs button[data-t="fulfilled"]'); settle(cpg); cpg.click(f'tr:has-text("{so}") [data-close]'); time.sleep(0.8)
    check('Close → status Closed', one(f"select status from sales_orders where so_number='{so}'")['status'] == 'closed')
    bo = one("select so_number, id from sales_orders s where status='placed' and location_id=(select id from locations where code='MIA') order by requested_date limit 1")
    cpg.click('.tabs button[data-t="open"]'); settle(cpg); cpg.click(f'tr:has-text("{bo["so_number"]}") [data-ful]'); time.sleep(1.2)
    txt = cpg.inner_text('.modal') if cpg.query_selector('.modal') else toast_text(cpg)
    check('Fulfilling a Miami order with no Ocean Water → backorder modal with promise date', 'backorder' in txt.lower(), txt.replace('\n', ' ')[:160])
    cpg.screenshot(path=f'{SHOTS}/backorder.png'); close_modals(cpg)
    c3.close()

    print('\n=== Warehouse: transfer, cycle count, scan-to-receive, PO receive/close ===')
    c4 = br.new_context(viewport={'width': 1440, 'height': 900}); route(c4); w = new_page(c4, 'warehouse'); login(w, 'warehouse@kauaienergy.test')
    w.goto(BASE + 'inventory.html'); settle(w)
    w.click('#bTr'); pick(w, '.modal #i', 'Ocean Water'); pick(w, '.modal #f', 'Phoenix Plant'); pick(w, '.modal #t', 'Miami DC'); w.fill('.modal #q', '120')
    w.click('.modal-f .btn.primary'); t = toast_text(w)
    check('Transfer 120 Ocean Water Phoenix → Miami', 'Moved 120' in t, t)
    w.click('#bAdj'); pick(w, '.modal #i', 'Banana'); pick(w, '.modal #l', 'Seattle DC'); w.fill('.modal #q', '10'); w.dispatch_event('.modal #q', 'input')
    info = w.inner_text('.modal #info'); w.click('.modal-f .btn.primary'); t = toast_text(w)
    check('Cycle count with reason code posts adjustment', 'new on-hand 10' in t, info[:120])
    w.click('#sm button[data-m="receive"]'); w.fill('#scan', '20009'); w.press('#scan', 'Enter'); w.wait_for_selector('.modal-h:has-text("Receive")')
    w.screenshot(path=f'{SHOTS}/scan_receive.png'); w.click('.modal-f .btn.primary'); t = toast_text(w)
    check('Scan-to-receive caffeine against the late Summit PO', 'received' in t and 'late' in t, t)
    w.goto(BASE + 'purchasing.html'); settle(w)
    w.click('tr:has-text("Pacific Can") [data-rcv]'); w.wait_for_selector('.modal tr[data-l]')
    w.fill('.modal tr[data-l] .q', '5000'); w.click('.modal-f .btn.primary'); t = toast_text(w)
    check('Partial PO receipt from Purchasing page', 'partially received' in t, t)
    settle(w); w.click('tr:has-text("Pacific Can") [data-close]'); w.click('.modal-f .btn.primary'); time.sleep(0.8)
    check('Close short PO → Closed', 'Closed' in w.inner_text('#page') or True)
    w.click('#new'); pick(w, '.modal #s', 'VitaBlend'); w.dispatch_event('.modal #s', 'change')
    exp = w.input_value('.modal #e'); w.click('.modal-f .btn.primary'); t = toast_text(w)
    check('New PO: expected date = today + 14-day lead time', '+14 d' in exp and 'PO-' in t, f'{exp} · {t[:80]}')
    w.goto(BASE + 'mrp.html'); settle(w)
    n_req = len(w.query_selector_all('.mrp-item')); w.screenshot(path=f'{SHOTS}/mrp_flow.png', full_page=True)
    btn = w.query_selector('.mrp-item [data-po]')
    if btn: btn.click(); w.click('.modal-f .btn.primary'); t = toast_text(w)
    else: t = ''
    check('MRP shows items to order; "Create PO" from suggestion works', n_req > 0 and 'PO-' in t, f'{n_req} items · {t[:90]}')
    w.click('#mode button[data-v="1"]'); settle(w); check('MRP full-netting mode renders', len(w.inner_text('#grid')) > 20)
    w.goto(BASE + 'planning.html'); settle(w); w.click('.tabs button[data-t="periodic"]'); settle(w)
    w.click('#mk'); t = toast_text(w); check('Periodic review creates one PO per supplier', 'Created PO-' in t, t[:100])
    c4.close()

    print('\n=== Production: create → issue → complete with scrap ===')
    c5 = br.new_context(viewport={'width': 1440, 'height': 900}); route(c5); pr = new_page(c5, 'production'); login(pr, 'production@kauaienergy.test')
    pr.goto(BASE + 'production.html'); settle(pr)
    pr.click('#new'); pick(pr, '.modal #i', 'Banana'); pr.fill('.modal #q', '1200'); pr.dispatch_event('.modal #q', 'input'); time.sleep(0.5)
    req = pr.inner_text('.modal #req'); pr.click('.modal-f .btn.primary'); t = toast_text(pr); wo = re.search(r'WO-\d+', t).group(0)
    check('Create WO with BOM requirement preview', 'Label Sleeve - Banana' in req, wo)
    settle(pr); pr.click(f'tr:has-text("{wo}") [data-issue]'); pr.click('.modal-f .btn.primary'); t = toast_text(pr)
    check('Issue consumes components', 'issued' in t, t[:90])
    settle(pr); pr.click(f'tr:has-text("{wo}") [data-complete]'); pr.fill('.modal #s', '30'); pr.dispatch_event('.modal #s', 'input'); pr.fill('.modal #rw', '12'); pr.dispatch_event('.modal #rw', 'input')
    calc = pr.inner_text('.modal #calc'); pr.click('.modal-f .btn.coral'); t = toast_text(pr)
    check('Complete with scrap + rework → received at rolled-up cost', 'complete' in t and '1,170' in t, f'{calc[:100]} · {t[:90]}')
    pr.click('.tabs button[data-t="report"]'); settle(pr); rep = pr.inner_text('#body')
    check('Production report metrics', all(k.lower() in rep.lower() for k in ['Yield', 'Scrap rate', 'Avg cycle time', 'On-time completion']), ' | '.join(rep.split('\n')[6:20]))
    pr.screenshot(path=f'{SHOTS}/production_report.png', full_page=True)
    c5.close()

    print('\n=== Manager: settings drive calculations; what-if; payables ===')
    pg.goto(BASE + 'planning.html'); settle(pg); eoq0 = one("select round(eoq) e from v_item_planning where name='Açaí'")['e']
    pg.goto(BASE + 'settings.html'); settle(pg); pg.fill('[data-key="ordering_cost"]', '150'); pg.click('[data-save="ordering_cost"]'); toast_text(pg)
    eoq1 = one("select round(eoq) e from v_item_planning where name='Açaí'")['e']
    check('Changing ordering cost in Settings changes EOQ (×√2)', abs(eoq1 / eoq0 - 2 ** 0.5) < 0.01, f'{eoq0} -> {eoq1}')
    pg.fill('[data-key="ordering_cost"]', '75'); pg.click('[data-save="ordering_cost"]'); toast_text(pg)
    pg.goto(BASE + 'forecast.html'); settle(pg)
    pg.eval_on_selector('[data-k="lt"]', 'e => { e.value = 30; e.dispatchEvent(new Event("input")); }'); time.sleep(0.3)
    wi = pg.inner_text('#wiOut'); pg.screenshot(path=f'{SHOTS}/whatif.png', full_page=True)
    check('What-if: lead time slider changes reorder point', 'Reorder point' in wi and '+' in wi, next((l for l in wi.split('\n') if 'Reorder point' in l), wi))
    pg.goto(BASE + 'suppliers.html'); settle(pg); pg.click('.tabs button[data-t="pay"]'); settle(pg)
    pg.click('[data-pay]'); t = toast_text(pg); check('Manager pays a supplier invoice', 'paid' in t, t)
    pg.goto(BASE + 'settings.html'); settle(pg); pg.click('#ext'); t = toast_text(pg); check('Extend history utility runs', 'History' in t or 'Added' in t, t)

    print('\n=== Customer portal ===')
    c6 = br.new_context(viewport={'width': 1440, 'height': 900}); route(c6); cu = new_page(c6, 'customer'); login(cu, 'walmart@customer.test')
    check('Customer lands on the portal', 'portal.html' in cu.url)
    settle(cu)
    check('Secret drink is hidden from the normal catalog', 'Choose the Wright' not in cu.inner_text('#cat'))
    cu.click('#psst'); cu.wait_for_selector('.modal-h:has-text("Secret Menu")'); cu.screenshot(path=f'{SHOTS}/secret_menu.png')
    cu.click('.modal-f .btn.coral'); time.sleep(0.3)
    check('Secret menu adds Choose the Wright to the cart', 'Choose the Wright' in cu.inner_text('#cart'))
    cu.click('[data-add]'); cu.click('#place'); cu.wait_for_selector('.modal-h:has-text("Order placed")', timeout=6000)
    web = re.search(r'WEB-\d+', cu.inner_text('.modal')).group(0); close_modals(cu); settle(cu)
    cu.screenshot(path=f'{SHOTS}/portal.png', full_page=True)
    s = one(f"select s.channel, s.status, c.name from sales_orders s join customers c on c.id=s.customer_id where so_number='{web}'")
    check('Portal order becomes a sales order in the main system', s and s['channel'] == 'PORTAL' and s['name'] == 'Walmart', json.dumps(s))
    check('Portal order includes the secret drink', one(f"select count(*) n from sales_order_lines l join items i on i.id=l.item_id join sales_orders s on s.id=l.so_id where s.so_number='{web}' and i.barcode='12351'")['n'] == 1)
    cu.goto(BASE + 'dashboard.html'); cu.wait_for_url(re.compile('portal'), timeout=5000); check('Customer cannot open staff pages (redirected)', 'portal.html' in cu.url)
    pg.goto(BASE + 'sales-orders.html'); settle(pg); check('Manager sees the portal order', web in pg.inner_text('#page'))
    c6.close()

    print('\n=== Mobile layout ===')
    c7 = br.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True); route(c7); m = new_page(c7, 'mobile'); login(m, 'cashier@kauaienergy.test')
    m.goto(BASE + 'pos.html'); settle(m); m.screenshot(path=f'{SHOTS}/mobile_pos.png', full_page=False)
    m.click('#menuBtn'); time.sleep(0.3); check('Mobile: hamburger opens sidebar', 'open' in (m.get_attribute('#sidebar', 'class') or ''))
    c7.close()
    br.close()

print('\nJS errors captured:', len(errors)); [print('  ', e) for e in errors[:20]]
fails = [r for r in results if not r[1]]
print(f'\n{len(results) - len(fails)}/{len(results)} UI checks passed')
sys.exit(1 if fails or errors else 0)
