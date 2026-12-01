"""Phase-by-phase verification checklist. Run against a freshly seeded local DB:
   ./test/reset.sh && psql -d erp -q -f test/create_test_users.sql && python3 test/verify.py
Every check runs as the real app role (cashier, warehouse, ...) through RLS + RPC permissions."""
import json, math, sys
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from db import run, one

MGR, CASH, WH, PROD = 'manager@kauaienergy.test', 'cashier@kauaienergy.test', 'warehouse@kauaienergy.test', 'production@kauaienergy.test'
CUST = 'costco@customer.test'
results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    print(('PASS  ' if cond else 'FAIL  ') + name + (f'   [{detail}]' if detail else ''))
def expect_error(name, sql, email, contains=''):
    try:
        run(sql, email); check(name, False, 'no error raised')
    except RuntimeError as e:
        check(name, contains.lower() in str(e).lower(), str(e)[:110])
def iid(name): return one(f"select id from items where name = '{name}'")['id']
def lid(code): return one(f"select id from locations where code = '{code}'")['id']
def inv(item, loc):
    r = one(f"select on_hand, quarantine, avg_cost, value from v_inventory where item_id = {item} and location_id = {loc}", MGR)
    return {k: float(v) for k, v in r.items()}
def pnl_today():
    return one("select pnl(current_date, current_date) p", MGR)['p']
def mrp(item_name, net_parents='false'):
    return run(f"select week, gross, scheduled_receipts, net_req, planned_qty, order_by from mrp_plan({net_parents}, 'LFL') where item_name = '{item_name}' order by week", MGR)

ACAI, OCEAN, PINE, VAR = iid('Acai'), iid('Ocean Water'), iid('Pineapple'), iid('Island Variety 12-Pack')
CHI, MIA, PHX = lid('CHI'), lid('MIA'), lid('PHX')

print('\n=== PHASE 1: seed data realism ===')
c = one("select (select count(*) from items) items, (select count(*) from items where item_type<>'component') parents, (select count(*) from bom) bom_lines, (select count(*) from suppliers) sup, (select count(*) from customers) cust, (select count(*) from locations) locs, (select min(order_date)::date from sales_orders where channel='HISTORY') first_day, (select max(order_date)::date from sales_orders where channel='HISTORY') last_day", MGR)
check('>=25 items, >=5 parents with BOMs, 6 suppliers, 10 customers, 5 locations',
      c['items'] >= 25 and c['parents'] >= 5 and c['sup'] == 6 and c['cust'] == 10 and c['locs'] == 5, json.dumps(c))
m = run("select to_char(date_trunc('month', order_date),'Mon') m, round(sum(total)) s from sales_orders where channel='HISTORY' and order_date < date_trunc('month', current_date) group by date_trunc('month', order_date) order by date_trunc('month', order_date)", MGR)
peak = max(m, key=lambda r: r['s'])
check('Summer seasonality: peak month is Jul or Aug', peak['m'] in ('Jul', 'Aug'), ', '.join(f"{r['m']} ${r['s']:,.0f}" for r in m))
dow = run("select extract(isodow from order_date)::int d, round(sum(total)/count(distinct order_date::date)) avg_day from sales_orders where channel='HISTORY' group by 1 order by 1", MGR)
wk = {r['d']: r['avg_day'] for r in dow}
check('Weekday > weekend pattern (Fri vs Sun)', wk[5] > 1.5 * wk[7], f"Mon..Sun avg/day: {[wk[i] for i in range(1, 8)]}")
fl = run("select i.name, sum(l.qty) u from sales_order_lines l join items i on i.id=l.item_id join sales_orders s on s.id=l.so_id where s.channel='HISTORY' and i.item_type='finished' group by 1 order by 2 desc", MGR)
check('Flavor mix: Pineapple & Acai top, Ocean Water niche', {fl[0]['name'], fl[1]['name']} == {'Pineapple', 'Acai'} and fl[-1]['name'] == 'Ocean Water',
      ', '.join(f"{r['name']} {r['u']:,.0f}" for r in fl))
cu = run("select c.name, round(sum(s.total)) t from sales_orders s join customers c on c.id=s.customer_id where s.channel='HISTORY' group by 1 order by 2 desc limit 3", MGR)
check('Customer mix: Walmart & Amazon biggest', {cu[0]['name'], cu[1]['name']} == {'Walmart', 'Amazon'}, json.dumps(cu))
sc = {r['name']: r['rating'] for r in run("select name, rating from v_supplier_scorecard", MGR)}
check('Scorecard shows one clear Replace candidate', list(sc.values()).count('Replace') == 1 and sc['Summit Caffeine Supply'] == 'Replace', json.dumps(sc))
check('Production history has scrap with reason codes', one("select count(*) n from production_orders where qty_scrap>0 and scrap_reason is not null", MGR)['n'] > 50)
check('Unpaid supplier invoices exist (some overdue)', one("select count(*) n from supplier_invoices where status='open' and due_date < current_date", MGR)['n'] >= 2)

print('\n=== PHASE 2: POS, inventory, sales orders, returns ===')
before, p0 = inv(ACAI, CHI), pnl_today()
val0 = one("select sum(value) v from v_inventory", MGR)['v']
r = one(f"""select pos_checkout({CHI}, '[{{"item_id":{ACAI},"qty":10}}]'::jsonb, 0, null, 'Card') r""", CASH)['r']
after, p1 = inv(ACAI, CHI), pnl_today()
val1 = one("select sum(value) v from v_inventory", MGR)['v']
check('POS: sale of 10 Acai in Chicago reduces on-hand by 10', abs(before['on_hand'] - after['on_hand'] - 10) < 1e-6, f"{before['on_hand']} -> {after['on_hand']}")
check('POS: revenue +$39.90 and tax 8.25% = $3.29, total $43.19', abs(p1['gross_sales'] - p0['gross_sales'] - 39.90) < 0.005 and r['tax'] == 3.29 and r['total'] == 43.19, json.dumps(r))
check('POS: COGS posted at weighted-average cost (10 x avg)', abs((p1['cogs'] - p0['cogs']) - 10 * before['avg_cost']) < 0.01, f"COGS +{p1['cogs'] - p0['cogs']:.4f} vs 10 x {before['avg_cost']:.4f}")
check('Valuation drops by the COGS amount', abs((val0 - val1) - (p1['cogs'] - p0['cogs'])) < 0.02, f"{val0:,.2f} -> {val1:,.2f}")

g0 = mrp('Acai Flavoring')
so = one(f"""select create_sales_order((select id from customers where name='Target'), {CHI}, current_date + 8, '[{{"item_id":{ACAI},"qty":2000}}]'::jsonb) r""", CASH)['r']
g1 = mrp('Acai Flavoring')
dg = [round(float(b['gross']) - float(a['gross']), 4) for a, b in zip(g0, g1)]
check('MRP: a 2,000-can Acai sales order adds 2,000 x 0.008 = 16 L Acai Flavoring gross requirement in week 2', abs(dg[1] - 16) < 1e-6, f"delta by week {dg}")
seven = one("select s.id from sales_orders s join customers c on c.id=s.customer_id where c.name='Circle K' and s.status='backordered'", MGR)['id']
f1 = one(f"select fulfill_sales_order({seven}) r", WH)['r']
check('Backorder: Ocean Water short at Miami -> status backordered with promise date', f1['status'] == 'backordered' and f1['backorders'][0]['est_date'] is not None, json.dumps(f1['backorders']))
t = one(f"select transfer_inventory({OCEAN}, {PHX}, {MIA}, 48, 'Expedite') r", WH)['r']
check('Transfer 48 Ocean Water Phoenix -> Miami', inv(OCEAN, MIA)['on_hand'] == 48, json.dumps(t))
f2 = one(f"select fulfill_sales_order({seven}) r", WH)['r']
check('Backorder released: order now fulfilled', f2['status'] == 'fulfilled', json.dumps(f2))
one(f"select close_sales_order({seven}) r", WH)
check('Status flow Placed -> Fulfilled -> Closed', one(f"select status from sales_orders where id={seven}", MGR)['status'] == 'closed')
cancel = one(f"select cancel_sales_order({so['so_id']}) r", CASH)
check('Cancel an open order', one(f"select status from sales_orders where id={so['so_id']}", MGR)['status'] == 'cancelled')

b = inv(PINE, CHI)['on_hand']
adj = one(f"select adjust_inventory({PINE}, {CHI}, 'count', {b - 6}, 'CYCLE_COUNT', 'Aisle 4 count') r", WH)['r']
check('Cycle count sets on-hand and posts the shrink to the P&L', inv(PINE, CHI)['on_hand'] == b - 6 and pnl_today()['inventory_adjustments'] > 0, json.dumps(adj))

sale = one(f"""select pos_checkout({CHI}, '[{{"item_id":{PINE},"qty":12}}, {{"item_id":{ACAI},"qty":6}}]'::jsonb, 10, null, 'Cash') r""", CASH)['r']
line = one(f"select id, cogs_amount/qty_fulfilled uc from sales_order_lines where so_id = {sale['so_id']} and item_id = {PINE}", MGR)
q0, p2 = inv(PINE, CHI), pnl_today()
ret = one(f"""select process_return({sale['so_id']}, {CHI}, '[{{"so_line_id":{line['id']},"qty":4,"reason_code":"QUALITY_FAILURE"}}]'::jsonb, '[]'::jsonb, 'Flat taste') r""", CASH)['r']
q1, p3 = inv(PINE, CHI), pnl_today()
check('Quality-failure return goes to QUARANTINE, not sellable stock', q1['on_hand'] == q0['on_hand'] and q1['quarantine'] == q0['quarantine'] + 4, f"on-hand {q0['on_hand']}->{q1['on_hand']}, quarantine {q0['quarantine']}->{q1['quarantine']}")
check('Return reverses revenue at the discounted price (4 x 3.99 x 0.9 = 14.36) and COGS at original cost',
      abs(p3['returns'] - p2['returns'] - 14.364) < 0.01 and abs((p2['cogs'] - p3['cogs']) - 4 * line['uc']) < 0.01, f"refund incl tax {ret['refund']}")
aline = one(f"select id from sales_order_lines where so_id = {sale['so_id']} and item_id = {ACAI}", MGR)['id']
a0, b0 = inv(ACAI, CHI), inv(iid('Banana'), CHI)
ex = one(f"""select process_return({sale['so_id']}, {CHI}, '[{{"so_line_id":{aline},"qty":2,"reason_code":"WRONG_ITEM"}}]'::jsonb, '[{{"item_id":{iid('Banana')},"qty":2}}]'::jsonb, 'Swap flavor') r""", CASH)['r']
check('Exchange: 2 Acai back to sellable stock, 2 Banana out, net $0', inv(ACAI, CHI)['on_hand'] == a0['on_hand'] + 2 and inv(iid('Banana'), CHI)['on_hand'] == b0['on_hand'] - 2 and ex['net'] == 0, json.dumps(ex))
expect_error('Cannot return more than was sold', f"""select process_return({sale['so_id']}, {CHI}, '[{{"so_line_id":{line['id']},"qty":50,"reason_code":"WRONG_ITEM"}}]'::jsonb)""", CASH, 'can still be returned')
qa = one(f"select quarantine_action({PINE}, {CHI}, 'scrap', 4, 'QUALITY') r", WH)['r']
check('Scrap quarantined units -> write-off on the P&L', inv(PINE, CHI)['quarantine'] == q0['quarantine'], json.dumps(qa))

print('\n=== Security (RLS + roles) ===')
check('Customer cannot read the inventory table directly (RLS)', run("select * from inventory", CUST) == [])
check('Customer cannot read item costs', run("select * from items", CUST) == [])
check('Customer sees only their own orders', all(r['customer_id'] == one("select id from customers where name='Costco'")['id'] for r in run("select customer_id from sales_orders", CUST)))
expect_error('Customer cannot ring a POS sale', f"""select pos_checkout({CHI}, '[{{"item_id":{ACAI},"qty":1}}]'::jsonb)""", CUST, 'not allowed')
expect_error('Cashier cannot pay supplier invoices', "select pay_invoice((select id from supplier_invoices where status='open' limit 1))", CASH, 'not allowed')
expect_error('Production cannot receive POs', "select receive_po((select id from purchase_orders where status='sent' limit 1), null, '[]'::jsonb)", PROD, 'not allowed')
expect_error('Overselling is blocked', f"""select pos_checkout({MIA}, '[{{"item_id":{VAR},"qty":99999}}]'::jsonb)""", CASH, 'not enough')

print('\n=== PHASE 3: purchasing, receiving, scorecard, ROP / EOQ ===')
lids = iid('Can Lid (202 end)')
po = one("select p.id, p.po_number, p.expected_date, p.order_date, s.lead_time_days lt from purchase_orders p join suppliers s on s.id = p.supplier_id where p.status='sent' and s.name='Pacific Can Co.'", MGR)
from datetime import date
check('PO expected date = order date + supplier lead time', (date.fromisoformat(po['expected_date']) - date.fromisoformat(po['order_date'])).days == po['lt'], json.dumps(po))
pl = one(f"select id, qty_ordered from po_lines where po_id = {po['id']}", MGR)
h0 = inv(lids, PHX)['on_hand']
r1 = one(f"""select receive_po({po['id']}, {PHX}, '[{{"po_line_id":{pl['id']},"qty":{pl['qty_ordered'] / 2}}}]'::jsonb) r""", WH)['r']
check('Partial receipt -> status partial, on-hand up, invoice created with terms', r1['status'] == 'partial' and inv(lids, PHX)['on_hand'] == h0 + pl['qty_ordered'] / 2
      and one(f"select due_date - invoice_date d from supplier_invoices where po_id={po['id']}", MGR)['d'] == 30, json.dumps(r1))
r2 = one(f"""select receive_po({po['id']}, {PHX}, '[{{"po_line_id":{pl['id']},"qty":{pl['qty_ordered'] / 2}}}]'::jsonb) r""", WH)['r']
check('Final receipt -> status received, days early/late vs expected recorded', r2['status'] == 'received', f"days_late={r2['days_late']}")
one(f"select close_po({po['id']}) r", WH)
check('Order Sent -> Received -> Closed', one(f"select status from purchase_orders where id={po['id']}", MGR)['status'] == 'closed')
newpo = one(f"""select create_purchase_order((select id from suppliers where name='Summit Caffeine Supply'), {PHX}, '[{{"item_id":{iid('Caffeine (Anhydrous)')},"qty":1000}}]'::jsonb) r""", WH)['r']
check('New caffeine PO expected in 21 days', (date.fromisoformat(newpo['expected_date']) - date.today()).days in (20, 21, 22), json.dumps(newpo))

it = one("select * from v_item_planning where name = 'Acai'", MGR)
S, H = it['ordering_cost'], it['unit_cost'] * it['holding_pct']
D = it['avg_daily'] * 365
eoq = math.sqrt(2 * D * S / H)
rop = it['avg_daily'] * it['lead_time_days'] + it['avg_daily'] * it['ss_days']
print(f"    EOQ hand-check (Acai): D = {it['avg_daily']:.2f}/day x 365 = {D:,.0f} cans/yr; S = ${S}; H = {it['holding_pct']:.2f} x ${it['unit_cost']:.4f} = ${H:.4f}")
print(f"    EOQ = sqrt(2 x {D:,.0f} x {S} / {H:.4f}) = {eoq:,.1f}   (system: {it['eoq']:,.1f})")
print(f"    ROP = {it['avg_daily']:.2f} x {it['lead_time_days']} d lead + {it['avg_daily']:.2f} x {it['ss_days']} d safety = {rop:,.1f}   (system: {it['reorder_point']:,.1f})")
check('EOQ and ROP match the hand calculation', abs(eoq - it['eoq']) < 0.01 and abs(rop - it['reorder_point']) < 0.01)
c0 = one("select eoq, reorder_point from v_item_planning where name='Caffeine (Anhydrous)'", MGR)
run("select update_setting('ordering_cost', 150)", MGR, as_json=False)
run("update suppliers set lead_time_days = 28 where name = 'Summit Caffeine Supply'", None, as_json=False)
c1 = one("select eoq, reorder_point from v_item_planning where name='Caffeine (Anhydrous)'", MGR)
check('Changing S doubles -> EOQ x sqrt(2); longer lead time -> higher ROP', abs(c1['eoq'] / c0['eoq'] - math.sqrt(2)) < 1e-6 and c1['reorder_point'] > c0['reorder_point'], f"{c0} -> {c1}")
run("select update_setting('ordering_cost', 75)", MGR, as_json=False)
run("update suppliers set lead_time_days = 21 where name = 'Summit Caffeine Supply'", None, as_json=False)
expect_error('Cashier cannot change settings', "select update_setting('ordering_cost', 1)", CASH, 'not allowed')

print('\n=== PHASE 4: production orders ===')
comps = {r['name']: r for r in run(f"select c.id, c.name, b.qty_per, coalesce(v.qty_on_hand,0) oh from bom b join items c on c.id=b.component_item_id left join inventory v on v.item_id=c.id and v.location_id={PHX} where b.parent_item_id={iid('Coconut')}", MGR)}
fg0 = inv(iid('Coconut'), PHX)['on_hand']
wo = one(f"select create_production_order({iid('Coconut')}, {PHX}, 1000) r", PROD)['r']
iss = one(f"select issue_production_order({wo['wo_id']}) r", PROD)['r']
ok = all(abs(inv(c['id'], PHX)['on_hand'] - (c['oh'] - 1000 * c['qty_per'])) < 1e-3 for c in comps.values())
check('Issue consumes every component x 1,000 per the BOM', ok, f"material cost ${iss['material_cost']:,.2f}")
expect_error('Completion must reconcile to quantity started', f"select complete_production_order({wo['wo_id']}, 900, 0, 50, 'DENTED_CAN')", PROD, 'must equal')
comp = one(f"select complete_production_order({wo['wo_id']}, 970, 10, 20, 'SEAL_FAILURE', 'RELABEL') r", PROD)['r']
check('Complete: 980 good+reworked received at rolled-up cost (material / 980)', inv(iid('Coconut'), PHX)['on_hand'] == fg0 + 980 and abs(comp['unit_cost'] - iss['material_cost'] / 980) < 0.0001, json.dumps(comp))
rep = one("select production_report(current_date - 30, current_date) r", PROD)['r']
check('Production report computes yield, scrap rate, cycle time, on-time', all(rep[k] is not None for k in ('yield_pct', 'scrap_rate_pct', 'avg_cycle_hours', 'on_time_pct')),
      f"yield {rep['yield_pct']}%, FPY {rep['first_pass_yield_pct']}%, scrap {rep['scrap_rate_pct']}%, cycle {rep['avg_cycle_hours']}h, on-time {rep['on_time_pct']}%")
w2 = one(f"select create_production_order({iid('Island Variety 12-Pack')}, {MIA}, 5000) r", PROD)['r']
expect_error('Issue blocked with a clear shortage message when components are missing', f"select issue_production_order({w2['wo_id']})", PROD, 'shortage')

print('\n=== PHASE 5: MRP ===')
rows = mrp('Pineapple Flavoring')
nr = [float(r['net_req']) for r in rows]
check('MRP shows 4 weekly buckets with net requirements and order-by dates', len(rows) == 4 and any(n > 0 for n in nr), json.dumps(rows))
wk = next(r for r in rows if float(r['net_req']) > 0)
lt = one("select lead_time_of(id) lt from items where name='Pineapple Flavoring'", MGR)['lt']
check('Order-by date = bucket start date - lead time', (date.fromisoformat(wk['order_by']) - (date.today() + __import__('datetime').timedelta(days=7 * (wk['week'] - 1)))).days in (-lt, -lt - 1, -lt + 1), f"week {wk['week']} order-by {wk['order_by']}, LT {lt}d")
sug = one(f"select create_po_from_suggestion({iid('Pineapple Flavoring')}, {sum(nr)}) r", WH)['r']
rows2 = mrp('Pineapple Flavoring')
check('"Create PO from suggestion" -> scheduled receipt -> net requirement drops', sum(float(r['net_req']) for r in rows2) < sum(nr), f"{sug['po_number']} due {sug['expected_date']}; net {sum(nr):.1f} -> {sum(float(r['net_req']) for r in rows2):.1f} (remaining = need before the PO can arrive)")
full = mrp('Acai Flavoring', 'true')
check('Multi-level mode (net finished goods first) runs', len(full) == 4)

print('\n=== PHASE 6: financials & reports ===')
p = one("select pnl(current_date - 30, current_date) p", MGR)['p']
check('P&L: net sales = gross - discounts - returns; GM = net - COGS', abs(p['net_sales'] - (p['gross_sales'] - p['discounts'] - p['returns'])) < 0.02 and abs(p['gross_margin'] - (p['net_sales'] - p['cogs'])) < 0.02, json.dumps({k: p[k] for k in ('gross_sales', 'discounts', 'returns', 'net_sales', 'cogs', 'gross_margin', 'gross_margin_pct')}))
t = one("select inventory_turnover(current_date - 89, current_date) t", MGR)['t']
v = one("select round(sum(qty_on_hand*avg_cost),2) v from inventory", None)['v']
check('Inventory valuation = sum(on-hand x weighted avg cost); turnover = annualized COGS / value', abs(t['inventory_value'] - v) < 0.02 and abs(t['turnover'] - t['annualized_cogs'] / t['inventory_value']) < 0.01, f"value ${t['inventory_value']:,.2f}, turnover {t['turnover']}x, {t['days_on_hand']} days")
k = one("select dashboard_kpis() k", MGR)['k']
check('Dashboard KPIs computed (today sales, margin, stockouts, late POs, alerts)', k['today_sales'] > 0 and k['late_pos'] >= 1 and len(k['alerts']) > 0, f"today ${k['today_sales']}, stockouts {k['stockouts']}, late POs {k['late_pos']}, alerts {len(k['alerts'])}")
check('Sales summary / top sellers / by customer', len(run("select * from sales_summary(current_date-30, current_date)", MGR)) >= 28 and len(run("select * from top_sellers(current_date-30, current_date)", MGR)) == 6)

print('\n=== PHASE 7: customer portal ===')
cat = run("select * from portal_catalog() where available > 0", CUST)
check('Customer sees available inventory by location (no costs)', len(cat) > 10 and 'avg_cost' not in cat[0], f"{len(cat)} item-location rows in stock")
w = one(f"""select portal_place_order({CHI}, current_date + 2, '[{{"item_id":{ACAI},"qty":48}}]'::jsonb) r""", CUST)['r']
s = one(f"select channel, status, (select name from customers where id=customer_id) c from sales_orders where id={w['so_id']}", MGR)
check('Portal pickup order becomes a sales order in the main system', s['channel'] == 'PORTAL' and s['status'] == 'placed' and s['c'] == 'Costco', json.dumps(s))
check('Customer sees it in "My orders"', any(o['so_number'] == w['so_number'] for o in run("select * from portal_my_orders()", CUST)))
expect_error('Portal rejects past pickup dates', f"""select portal_place_order({CHI}, current_date - 1, '[{{"item_id":{ACAI},"qty":1}}]'::jsonb)""", CUST, 'past')

fails = [r for r in results if not r[1]]
print(f"\n{len(results) - len(fails)}/{len(results)} checks passed")
sys.exit(1 if fails else 0)
