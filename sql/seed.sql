-- =====================================================================
-- Kauai Energy mini-ERP  ·  seed.sql   (run after schema.sql + functions.sql)
-- Deterministic: every generated number comes from _rand(<date|customer|item key>),
-- a hash of the inputs, so the data has the same shape every time it is run.
-- =====================================================================
set search_path = public, extensions;
set timezone = 'America/Denver';

-- ---------- Settings ----------
insert into settings (key, value, label, unit, help, sort) values
 ('sales_tax_rate',      8.25, 'Sales tax rate (POS)',          '%',      'Applied to walk-in POS sales. B2B orders to retailers are tax-exempt resale.', 1),
 ('ordering_cost',      75,    'Ordering cost per PO (S)',      '$ / order','Cost to place and receive one purchase or production order. Used in EOQ.', 2),
 ('holding_cost_pct',   25,    'Annual holding cost (H)',       '% of unit cost / yr', 'Capital, storage, insurance, obsolescence. H = this % x unit cost.', 3),
 ('review_period_days', 14,    'Periodic review interval',      'days',   'How often the buyer reviews items on the periodic-review screen.', 4),
 ('safety_stock_days',   7,    'Safety stock',                  'days of usage', 'Buffer added to lead-time demand in the reorder point.', 5),
 ('service_level',      95,    'Target service level',          '%',      'Used for the statistical safety stock (z x sigma x sqrt(L)).', 6),
 ('usage_lookback_days',90,    'Usage look-back window',        'days',   'Sales history window used to compute average daily usage.', 7),
 ('transfer_days',       2,    'Inter-location transfer time',  'days',   'Used for backorder promise dates when stock sits at another location.', 8);

insert into reason_codes (code, category, label) values
 ('CYCLE_COUNT','adjustment','Cycle count correction'), ('DAMAGE','adjustment','Damaged in warehouse'),
 ('QUALITY','adjustment','Quality issue / expired'), ('SHRINKAGE','adjustment','Shrinkage / unexplained loss'),
 ('FOUND','adjustment','Found stock'),
 ('QUALITY_FAILURE','return','Quality failure (quarantine)'), ('DAMAGED_IN_TRANSIT','return','Damaged in transit (quarantine)'),
 ('WRONG_ITEM','return','Wrong item shipped'), ('CUSTOMER_CHANGED_MIND','return','Customer changed mind'),
 ('OVERSTOCK','return','Retailer overstock'),
 ('SEAL_FAILURE','scrap','Seam / seal failure'), ('UNDERFILL','scrap','Under-filled can'), ('DENTED_CAN','scrap','Dented can'),
 ('LABEL_DEFECT','scrap','Label sleeve defect'), ('CONTAMINATION','scrap','Contamination / off-taste'),
 ('CARTON_DAMAGE','scrap','Carton damaged'),
 ('RELABEL','rework','Re-sleeved label'), ('REPACK','rework','Re-packed carton'), ('REFILL','rework','Re-checked fill level');

-- ---------- Locations ----------
insert into locations (code, name, city, state, loc_type) values
 ('PHX','Phoenix Plant','Phoenix','AZ','plant'),
 ('CHI','Chicago DC','Chicago','IL','warehouse'),
 ('AUS','Austin DC','Austin','TX','warehouse'),
 ('MIA','Miami DC','Miami','FL','warehouse'),
 ('SEA','Seattle DC','Seattle','WA','warehouse');

-- ---------- Suppliers ----------
insert into suppliers (name, category, contact_name, email, phone, address, lead_time_days, payment_terms_days) values
 ('Pacific Can Co.',        'Cans & lids',           'Marcus Lee',    'orders@pacificcan.example',    '(503) 555-0142', '1200 Harbor Way, Portland, OR', 14, 30),
 ('Aloha Pure Water',       'Purified water',        'Kalani Akana',  'supply@alohapure.example',     '(602) 555-0188', '45 Canal St, Tempe, AZ',         7, 15),
 ('Tropic Flavor Labs',     'Flavorings & ingredients','Sofia Ramirez','sales@tropicflavor.example',  '(305) 555-0117', '880 Biscayne Blvd, Miami, FL',   7, 30),
 ('Summit Caffeine Supply', 'Caffeine',              'Derek Olsen',   'cs@summitcaffeine.example',    '(801) 555-0193', '17 Industrial Pkwy, Ogden, UT', 21, 45),
 ('VitaBlend Nutrition',    'Vitamins & amino acids','Priya Shah',    'orders@vitablend.example',     '(512) 555-0164', '300 Research Dr, Austin, TX',   14, 30),
 ('Island Pack Solutions',  'Labels, cartons, cases','Grace Tanaka',  'service@islandpack.example',   '(206) 555-0131', '9 Pier Rd, Tacoma, WA',         14, 45);

-- ---------- Items ----------
insert into items (barcode, name, item_type, category, uom, price, std_cost, lead_time_days, supplier_id, description) values
 ('12345','Açaí',        'finished','Energy drink','can', 3.99, 0, 2, null, 'Açaí berry energy drink, 12 oz'),
 ('12346','Banana',      'finished','Energy drink','can', 3.99, 0, 2, null, 'Banana energy drink, 12 oz'),
 ('12347','Coconut',     'finished','Energy drink','can', 3.99, 0, 2, null, 'Coconut energy drink, 12 oz'),
 ('12348','Ocean Water', 'finished','Energy drink','can', 3.99, 0, 2, null, 'Mineral sea-salt electrolyte energy drink, 12 oz'),
 ('12349','Pineapple',   'finished','Energy drink','can', 3.99, 0, 2, null, 'Pineapple energy drink, 12 oz'),
 ('12350','Island Variety 12-Pack','kit','Variety pack','pack', 44.99, 0, 1, null, '3 Açaí, 3 Pineapple, 2 Banana, 2 Coconut, 2 Ocean Water');
-- Secret menu drink (hidden from the normal customer catalog)
insert into items (barcode, name, item_type, category, uom, price, std_cost, lead_time_days, supplier_id, is_secret, description) values
 ('12351','Choose the Wright','finished','Secret menu','can', 4.99, 0, 2, null, true, 'Secret menu: Lindt-inspired milk-chocolate truffle energy drink, 12 oz');

insert into items (barcode, name, item_type, category, uom, price, std_cost, supplier_id, description)
select v.barcode, v.name, 'component', v.cat, v.uom, 0, v.cost, s.id, v.descr
from (values
 ('20001','12 oz Aluminum Can',          'Packaging','ea', 0.14,   'Pacific Can Co.',        'Printed-blank 12 oz aluminum can'),
 ('20002','Can Lid (202 end)',           'Packaging','ea', 0.05,   'Pacific Can Co.',        'Stay-on-tab aluminum lid'),
 ('20003','Purified Water',              'Ingredient','L', 0.02,   'Aloha Pure Water',       'RO purified water, bulk tote'),
 ('20004','Açaí Flavoring',              'Flavor',   'L',  25.00,  'Tropic Flavor Labs',     'Natural açaí flavor concentrate'),
 ('20005','Banana Flavoring',            'Flavor',   'L',  22.00,  'Tropic Flavor Labs',     'Natural banana flavor concentrate'),
 ('20006','Coconut Flavoring',           'Flavor',   'L',  24.00,  'Tropic Flavor Labs',     'Natural coconut flavor concentrate'),
 ('20007','Ocean Mineral & Sea Salt Blend','Flavor', 'g',  0.05,   'Tropic Flavor Labs',     'Deep-ocean mineral and sea salt electrolyte blend'),
 ('20008','Pineapple Flavoring',         'Flavor',   'L',  23.00,  'Tropic Flavor Labs',     'Natural pineapple flavor concentrate'),
 ('20009','Caffeine (Anhydrous)',        'Active',   'g',  0.12,   'Summit Caffeine Supply', 'Food-grade anhydrous caffeine powder'),
 ('20010','B-Vitamin Premix',            'Active',   'g',  0.09,   'VitaBlend Nutrition',    'B3/B6/B12 premix'),
 ('20011','Amino Acid Blend (Taurine/L-Theanine)','Active','g',0.06,'VitaBlend Nutrition',   'Taurine + L-theanine blend'),
 ('20012','Citric Acid',                 'Ingredient','g', 0.004,  'Tropic Flavor Labs',     'Food-grade citric acid'),
 ('20013','Cane Sugar',                  'Ingredient','kg',0.95,   'Tropic Flavor Labs',     'Granulated cane sugar'),
 ('20014','Label Sleeve - Açaí',         'Packaging','ea', 0.06,   'Island Pack Solutions',  'Shrink sleeve label'),
 ('20015','Label Sleeve - Banana',       'Packaging','ea', 0.06,   'Island Pack Solutions',  'Shrink sleeve label'),
 ('20016','Label Sleeve - Coconut',      'Packaging','ea', 0.06,   'Island Pack Solutions',  'Shrink sleeve label'),
 ('20017','Label Sleeve - Ocean Water',  'Packaging','ea', 0.06,   'Island Pack Solutions',  'Shrink sleeve label'),
 ('20018','Label Sleeve - Pineapple',    'Packaging','ea', 0.06,   'Island Pack Solutions',  'Shrink sleeve label'),
 ('20019','4-Pack Carton',               'Packaging','ea', 0.22,   'Island Pack Solutions',  'Retail 4-pack carton (promo packs)'),
 ('20020','12-Pack Carton',              'Packaging','ea', 0.55,   'Island Pack Solutions',  'Variety 12-pack carton'),
 ('20021','24-Count Shipping Case',      'Packaging','ea', 0.48,   'Island Pack Solutions',  'Corrugated shipping case, 24 cans'),
 ('20022','Chocolate Truffle Flavoring', 'Flavor',   'L',  28.00,  'Tropic Flavor Labs',     'Milk-chocolate truffle flavor concentrate (secret menu)'),
 ('20023','Label Sleeve - Choose the Wright','Packaging','ea', 0.06,'Island Pack Solutions', 'Shrink sleeve label (secret menu)')
) v(barcode, name, cat, uom, cost, sup, descr) join suppliers s on s.name = v.sup;

-- ---------- Bills of material (single level per parent) ----------
insert into bom (parent_item_id, component_item_id, qty_per)
select p.id, c.id, v.qty
from (values
  ('12 oz Aluminum Can', 1.0), ('Can Lid (202 end)', 1.0), ('Purified Water', 0.34), ('Caffeine (Anhydrous)', 0.16),
  ('B-Vitamin Premix', 0.5), ('Amino Acid Blend (Taurine/L-Theanine)', 1.0), ('Citric Acid', 0.8), ('Cane Sugar', 0.027),
  ('24-Count Shipping Case', 0.041667)) v(comp, qty)
cross join items p join items c on c.name = v.comp
where p.item_type = 'finished';

insert into bom (parent_item_id, component_item_id, qty_per)
select p.id, c.id, v.qty
from (values
  ('Açaí','Açaí Flavoring',0.008), ('Açaí','Label Sleeve - Açaí',1),
  ('Banana','Banana Flavoring',0.008), ('Banana','Label Sleeve - Banana',1),
  ('Coconut','Coconut Flavoring',0.008), ('Coconut','Label Sleeve - Coconut',1),
  ('Ocean Water','Ocean Mineral & Sea Salt Blend',2.0), ('Ocean Water','Label Sleeve - Ocean Water',1),
  ('Pineapple','Pineapple Flavoring',0.008), ('Pineapple','Label Sleeve - Pineapple',1),
  ('Choose the Wright','Chocolate Truffle Flavoring',0.008), ('Choose the Wright','Label Sleeve - Choose the Wright',1),
  ('Island Variety 12-Pack','Açaí',3), ('Island Variety 12-Pack','Pineapple',3), ('Island Variety 12-Pack','Banana',2),
  ('Island Variety 12-Pack','Coconut',2), ('Island Variety 12-Pack','Ocean Water',2), ('Island Variety 12-Pack','12-Pack Carton',1)
) v(parent, comp, qty) join items p on p.name = v.parent join items c on c.name = v.comp;

-- Roll standard cost up the BOM (cans first, then the kit)
update items i set std_cost = x.c from (select b.parent_item_id, sum(b.qty_per * c.std_cost) c from bom b join items c on c.id = b.component_item_id
  group by 1) x where x.parent_item_id = i.id and i.item_type = 'finished';
update items i set std_cost = x.c from (select b.parent_item_id, sum(b.qty_per * c.std_cost) c from bom b join items c on c.id = b.component_item_id
  group by 1) x where x.parent_item_id = i.id and i.item_type = 'kit';

-- ---------- Customers ----------
insert into customers (name, segment, contact_name, email, phone, home_location_id, default_discount_pct)
select v.name, v.seg, v.contact, v.email, v.phone, l.id, v.disc from (values
 ('Walmart','Mass retail','Jordan Ellis','buyer@walmart.example','(479) 555-0110','AUS',3),
 ('Amazon','E-commerce','Taylor Brooks','vendor@amazon.example','(206) 555-0120','SEA',2),
 ('Costco','Club','Morgan Price','buyer@costco.example','(425) 555-0130','CHI',5),
 ('Target','Mass retail','Casey Nguyen','buyer@target.example','(612) 555-0140','CHI',0),
 ('Kroger','Grocery','Riley Adams','buyer@kroger.example','(513) 555-0150','CHI',1),
 ('Whole Foods','Natural grocery','Avery Patel','buyer@wholefoods.example','(512) 555-0160','AUS',0),
 ('7-Eleven','Convenience','Drew Martinez','buyer@7eleven.example','(972) 555-0170','MIA',0),
 ('Circle K','Convenience','Jamie Fox','buyer@circlek.example','(602) 555-0180','MIA',0),
 ('Smith''s','Grocery','Quinn Larsen','buyer@smiths.example','(801) 555-0190','PHX',0),
 ('Maverik','Convenience','Hayden Clark','buyer@maverik.example','(801) 555-0199','PHX',0)
) v(name, seg, contact, email, phone, loc, disc) join locations l on l.code = v.loc;

-- ---------- Login -> role map (accounts are created by users.sql or in Auth > Users) ----------
insert into user_role_map (email, role, full_name, customer_id, default_location_id)
select v.email, v.role, v.full_name, c.id, l.id from (values
 ('manager@kauaienergy.test',   'manager',    'Leilani Kahale',  null, 'PHX'),
 ('cashier@kauaienergy.test',   'cashier',    'Noah Keawe',      null, 'CHI'),
 ('warehouse@kauaienergy.test', 'warehouse',  'Mele Kapule',     null, 'PHX'),
 ('production@kauaienergy.test','production', 'Ikaika Palakiko', null, 'PHX'),
 ('drwright@kauaienergy.test',  'manager',    'Dr. Wright',      null, 'PHX'),
 ('walmart@customer.test',    'customer', 'Walmart buyer',     'Walmart',     'AUS'),
 ('amazon@customer.test',     'customer', 'Amazon buyer',      'Amazon',      'SEA'),
 ('costco@customer.test',     'customer', 'Costco buyer',      'Costco',      'CHI'),
 ('target@customer.test',     'customer', 'Target buyer',      'Target',      'CHI'),
 ('kroger@customer.test',     'customer', 'Kroger buyer',      'Kroger',      'CHI'),
 ('wholefoods@customer.test', 'customer', 'Whole Foods buyer', 'Whole Foods', 'AUS'),
 ('7eleven@customer.test',    'customer', '7-Eleven buyer',    '7-Eleven',    'MIA'),
 ('circlek@customer.test',    'customer', 'Circle K buyer',    'Circle K',    'MIA'),
 ('smiths@customer.test',     'customer', 'Smith''s buyer',    'Smith''s',    'PHX'),
 ('maverik@customer.test',    'customer', 'Maverik buyer',     'Maverik',     'PHX')
) v(email, role, full_name, cust, loc)
left join customers c on c.name = v.cust left join locations l on l.code = v.loc;

-- ---------- 7 months of daily sales history through today ----------
select gen_sales_history((current_date - interval '7 months')::date, current_date) as history_orders;

-- ---------- Historical production orders (weekly per flavor, bi-weekly variety packs) ----------
do $$
declare f record; d date; k int := 0; v_qty numeric; v_scrap numeric; v_rew numeric; v_start timestamptz; v_hours numeric;
        v_due timestamptz; v_late numeric; v_base numeric; v_sr text; v_rr text; v_key text; v_cost numeric;
begin
  for f in select i.*, row_number() over (order by i.id) rn from items i where i.item_type in ('finished','kit') and not i.is_secret loop
    for d in select generate_series((current_date - interval '7 months')::date + f.rn::int, current_date - 4,
                                    case when f.item_type = 'kit' then interval '14 days' else interval '7 days' end)::date loop
      v_key := f.name || d::text;
      v_base := case f.name when 'Açaí' then 0.010 when 'Banana' then 0.022 when 'Coconut' then 0.012 when 'Ocean Water' then 0.028
                            when 'Pineapple' then 0.009 else 0.004 end;
      v_qty := case when f.item_type = 'kit' then 200 + 50 * floor(_rand(v_key || 'q') * 6)
                    else 100 * round((case f.name when 'Pineapple' then 30 when 'Açaí' then 28 when 'Coconut' then 19 when 'Banana' then 18 else 10 end)
                                      * (1 + 0.32 * cos(2 * pi() * (extract(doy from d) - 196) / 365.0)) * (1 + 0.0016 * (d - date '2026-05-01'))
                                      * (0.85 + 0.3 * _rand(v_key || 'q'))) end;
      v_scrap := round(v_qty * v_base * (0.4 + 1.2 * _rand(v_key || 's')));
      v_rew := case when _rand(v_key || 'r') < 0.45 then round(v_qty * 0.006 * _rand(v_key || 'r2')) else 0 end;
      v_sr := case when f.item_type = 'kit' then 'CARTON_DAMAGE'
                   when f.name = 'Banana' and _rand(v_key || 'sr') < 0.6 then 'LABEL_DEFECT'
                   when f.name = 'Ocean Water' and _rand(v_key || 'sr') < 0.6 then 'CONTAMINATION'
                   else (array['SEAL_FAILURE','UNDERFILL','DENTED_CAN','LABEL_DEFECT'])[1 + floor(_rand(v_key || 'sr2') * 4)::int] end;
      v_rr := case when f.item_type = 'kit' then 'REPACK' when _rand(v_key || 'rr') < 0.5 then 'RELABEL' else 'REFILL' end;
      v_start := d + interval '6 hours' + _rand(v_key || 't') * interval '3 hours';
      v_hours := case when f.item_type = 'kit' then 3 + 2 * _rand(v_key || 'h') else v_qty / 450.0 + 2 + 4 * _rand(v_key || 'h') end;
      v_due := d + interval '1 day' + interval '2 hours';
      v_late := case when _rand(v_key || 'late') < 0.12 then 10 + 20 * _rand(v_key || 'l2') else 0 end;
      v_cost := v_qty * f.std_cost;
      insert into production_orders (wo_number, item_id, location_id, qty_planned, status, created_at, due_at, started_at, completed_at,
        qty_good, qty_rework, qty_scrap, scrap_reason, rework_reason, material_cost, unit_cost, notes)
      values ('WO-' || nextval('seq_wo'), f.id, (select id from locations where code = 'PHX'), v_qty, 'completed', d - 2 + interval '9 hours',
        v_due, v_start, v_start + make_interval(secs => ((v_hours + v_late) * 3600)::int),
        v_qty - v_scrap - v_rew, v_rew, v_scrap, case when v_scrap > 0 then v_sr end, case when v_rew > 0 then v_rr end,
        round(v_cost, 4), round(v_cost / (v_qty - v_scrap), 6), 'History');
      k := k + 1;
    end loop;
  end loop;
  raise notice 'production orders: %', k;
end $$;

-- ---------- Historical purchase orders, receipts and invoices ----------
do $$
declare s record; d date; it record; v_po bigint; v_num text; v_exp date; v_act date; v_delay int; v_short boolean;
        v_qty numeric; v_rcv numeric; v_val numeric; v_key text; v_cadence int; v_line bigint; v_phx int; v_n int := 0; v_paid boolean;
        v_rank int;
begin
  select id into v_phx from locations where code = 'PHX';
  for s in select su.*, pr.cad, pr.p_late, pr.max_delay, pr.p_short, pr.short_min from suppliers su join (values
      ('Pacific Can Co.', 14, 0.08, 2, 0.05, 0.97), ('Aloha Pure Water', 10, 0.05, 1, 0.02, 0.98),
      ('Tropic Flavor Labs', 14, 0.10, 2, 0.06, 0.95), ('Summit Caffeine Supply', 28, 0.62, 12, 0.40, 0.72),
      ('VitaBlend Nutrition', 21, 0.12, 3, 0.08, 0.95), ('Island Pack Solutions', 21, 0.32, 5, 0.18, 0.88)
    ) pr(nm, cad, p_late, max_delay, p_short, short_min) on pr.nm = su.name loop
    for d in select generate_series((current_date - interval '7 months')::date + 3, current_date - s.lead_time_days - s.max_delay - 2,
                                    make_interval(days => s.cad))::date loop
      v_key := s.name || d::text;
      v_num := 'PO-' || nextval('seq_po');
      v_exp := d + s.lead_time_days;
      v_delay := case when _rand(v_key || 'late') < s.p_late then 1 + floor(_rand(v_key || 'd') * s.max_delay)::int
                      when _rand(v_key || 'early') < 0.3 then -1 else 0 end;
      v_act := v_exp + v_delay;
      v_short := _rand(v_key || 'short') < s.p_short;
      insert into purchase_orders (po_number, supplier_id, location_id, status, order_date, expected_date, received_date, closed_at, source, notes)
      values (v_num, s.id, v_phx, case when v_short or v_act < current_date - 30 then 'closed' else 'received' end, d, v_exp, v_act,
              case when v_short or v_act < current_date - 30 then v_act + 1 end, 'history',
              case when v_short then 'Supplier short-shipped; balance cancelled' end)
      returning id into v_po;
      v_val := 0;
      for it in select i.*, coalesce(u.avg_daily, 0) ad from items i left join v_item_usage u on u.item_id = i.id
                where i.supplier_id = s.id and (coalesce(u.avg_daily, 0) > 0 or i.name = '4-Pack Carton') order by i.id loop
        v_qty := case when it.name = '4-Pack Carton' then 1500
                      else greatest(ceil(it.ad * s.cad * (0.9 + 0.2 * _rand(v_key || it.name)) / 10) * 10, 10) end;
        v_rcv := case when v_short and _rand(v_key || it.name || 's') < 0.7 then round(v_qty * (s.short_min + (1 - s.short_min) * _rand(v_key || it.name || 'f'))) else v_qty end;
        insert into po_lines (po_id, item_id, qty_ordered, qty_received, unit_cost)
        values (v_po, it.id, v_qty, v_rcv, round(it.std_cost * (0.97 + 0.06 * _rand(v_key || it.name || 'c')), 6)) returning id into v_line;
        insert into po_receipts (po_id, po_line_id, item_id, location_id, qty, received_date, created_at)
        values (v_po, v_line, it.id, v_phx, v_rcv, v_act, v_act + interval '10 hours');
        v_val := v_val + v_rcv * it.std_cost;
      end loop;
      insert into supplier_invoices (invoice_number, supplier_id, po_id, invoice_date, due_date, amount, amount_paid, paid_date, status)
      values ('INV-' || nextval('seq_inv'), s.id, v_po, v_act, v_act + s.payment_terms_days, round(v_val, 2), 0, null, 'open');
      v_n := v_n + 1;
    end loop;
  end loop;
  -- pay invoices that came due (a few days before/after due date), except a few deliberately unpaid ones
  update supplier_invoices set amount_paid = amount, status = 'paid',
         paid_date = due_date - floor(_rand(invoice_number || 'p') * 4)::int
  where due_date < current_date - 2;
  -- leave Summit's two most recent past-due invoices unpaid (they are disputing short shipments) and one Island Pack invoice
  update supplier_invoices set amount_paid = 0, status = 'open', paid_date = null where id in (
    (select id from supplier_invoices where supplier_id = (select id from suppliers where name = 'Summit Caffeine Supply') and due_date < current_date order by due_date desc limit 1),
    (select id from supplier_invoices where supplier_id = (select id from suppliers where name = 'Island Pack Solutions') and due_date < current_date order by due_date desc limit 1));
  raise notice 'history POs: %', v_n;
end $$;

-- ---------- Opening inventory (snapshot at go-live, sized from real usage) ----------
do $$
declare r record; v_phx int; v_cover numeric; v_qty numeric; v_loc record; v_locdaily numeric;
begin
  select id into v_phx from locations where code = 'PHX';
  -- components: all at the Phoenix plant, days of cover deliberately varied (some below reorder point)
  for r in select i.*, coalesce(u.avg_daily, 0) ad from items i left join v_item_usage u on u.item_id = i.id where i.item_type = 'component' loop
    v_cover := case r.name
      when '12 oz Aluminum Can' then 34 when 'Can Lid (202 end)' then 9 when 'Purified Water' then 26
      when 'Açaí Flavoring' then 19 when 'Banana Flavoring' then 23 when 'Coconut Flavoring' then 27
      when 'Ocean Mineral & Sea Salt Blend' then 32 when 'Pineapple Flavoring' then 13 when 'Caffeine (Anhydrous)' then 7
      when 'B-Vitamin Premix' then 31 when 'Amino Acid Blend (Taurine/L-Theanine)' then 28 when 'Citric Acid' then 48
      when 'Cane Sugar' then 33 when 'Label Sleeve - Açaí' then 9 when 'Label Sleeve - Banana' then 30
      when 'Label Sleeve - Coconut' then 34 when 'Label Sleeve - Ocean Water' then 38 when 'Label Sleeve - Pineapple' then 26
      when '12-Pack Carton' then 30 when '24-Count Shipping Case' then 36 else 0 end;
    v_qty := case when r.name = '4-Pack Carton' then 1800 when r.name = 'Chocolate Truffle Flavoring' then 24 when r.name = 'Label Sleeve - Choose the Wright' then 3000
                  when r.uom in ('ea','g') then round(r.ad * v_cover) else round(r.ad * v_cover, 1) end;
    perform _post_inv(r.id, v_phx, v_qty, round(r.std_cost * (0.97 + 0.06 * _rand(r.name || 'oc')), 6), 'OPENING', null, 'OPEN', null, 'onhand', 'Go-live opening balance');
  end loop;

  -- finished goods: each DC holds ~10-20 days of its own demand, with a stockout and some low spots for the demo
  for r in select * from items where item_type in ('finished','kit') loop
    for v_loc in select * from locations loop
      select coalesce(sum(l.qty_fulfilled), 0) / 90.0 into v_locdaily
      from sales_order_lines l join sales_orders s on s.id = l.so_id
      where l.item_id = r.id and s.location_id = v_loc.id and s.order_date >= current_date - 90;
      v_cover := case
        when r.name = 'Ocean Water' and v_loc.code = 'MIA' then 0
        when r.name = 'Banana' and v_loc.code = 'SEA' then 3
        when r.name = 'Pineapple' and v_loc.code = 'CHI' then 6
        else 20 + round(15 * _rand(r.name || v_loc.code || 'cov')) end;
      v_qty := case when r.item_type = 'kit' then round(v_locdaily * v_cover) else round(v_locdaily * v_cover / 6) * 6 end;
      if r.is_secret then v_qty := case when v_loc.code = 'PHX' then 600 else 144 end; end if;   -- launch stock for the secret drink
      if v_loc.code = 'PHX' and not r.is_secret then   -- plant also holds fresh production for the network
        v_qty := v_qty + case when r.item_type = 'kit' then 60 else 1200 end;
      end if;
      if v_qty > 0 then
        perform _post_inv(r.id, v_loc.id, v_qty, r.std_cost, 'OPENING', null, 'OPEN', null, 'onhand', 'Go-live opening balance');
      end if;
    end loop;
  end loop;
end $$;

-- ---------- Historical returns (pre-go-live, P&L only) ----------
do $$
declare r record; v_ret bigint; v_qty numeric; v_reason text; v_at timestamptz; v_net numeric; v_unit numeric; v_n int := 0;
begin
  for r in select l.*, s.so_number, s.customer_id, s.location_id, s.order_date, s.discount_pct
           from sales_order_lines l join sales_orders s on s.id = l.so_id
           where s.channel = 'HISTORY' and _rand(s.so_number || l.item_id || 'ret') < 0.006 and l.qty >= 12
           order by s.order_date loop
    v_qty := least(r.qty, 6 * (1 + floor(_rand(r.so_number || 'rq') * 4)));
    v_reason := case when _rand(r.so_number || 'rr') < 0.30 then 'QUALITY_FAILURE' when _rand(r.so_number || 'rr') < 0.55 then 'DAMAGED_IN_TRANSIT'
                     when _rand(r.so_number || 'rr') < 0.70 then 'WRONG_ITEM' else 'OVERSTOCK' end;
    v_at := r.order_date + make_interval(days => 3 + floor(_rand(r.so_number || 'rd') * 8)::int);
    continue when v_at > now();
    v_net := round(r.unit_price * (1 - r.discount_pct / 100), 4);
    v_unit := r.cogs_amount / r.qty_fulfilled;
    insert into returns (rma_number, so_id, customer_id, location_id, return_type, created_at, refund_amount, net_amount, notes)
    values ('RMA-' || nextval('seq_rma'), r.so_id, r.customer_id, r.location_id, 'return', v_at, round(v_qty * v_net, 2), -round(v_qty * v_net, 2), 'History')
    returning id into v_ret;
    insert into return_lines (return_id, so_line_id, direction, item_id, qty, unit_price, unit_cost, reason_code, disposition)
    values (v_ret, r.id, 'in', r.item_id, v_qty, v_net, v_unit, v_reason,
            case when v_reason in ('QUALITY_FAILURE','DAMAGED_IN_TRANSIT') then 'quarantine' else 'restock' end);
    update sales_order_lines set qty_returned = qty_returned + v_qty where id = r.id;
    perform _fin('returns', v_qty * v_net, 'RMA', v_ret, r.item_id, r.location_id, v_reason, v_at);
    perform _fin('cogs', -(v_qty * v_unit), 'RMA', v_ret, r.item_id, r.location_id, 'Return reversal', v_at);
    v_n := v_n + 1;
  end loop;
  raise notice 'history returns: %', v_n;
end $$;

-- ---------- Open purchase orders (feed MRP scheduled receipts + backorder dates) ----------
do $$
declare v jsonb; v_phx int := (select id from locations where code = 'PHX');
        u_lid numeric; u_caf numeric; u_pf numeric; u_water numeric; u_lab numeric; u_acai_lab numeric;
begin
  select avg_daily into u_lid from v_item_usage where item_id = (select id from items where name = 'Can Lid (202 end)');
  select avg_daily into u_caf from v_item_usage where item_id = (select id from items where name = 'Caffeine (Anhydrous)');
  select avg_daily into u_pf from v_item_usage where item_id = (select id from items where name = 'Pineapple Flavoring');
  select avg_daily into u_water from v_item_usage where item_id = (select id from items where name = 'Purified Water');
  select avg_daily into u_lab from v_item_usage where item_id = (select id from items where name = 'Label Sleeve - Coconut');
  select avg_daily into u_acai_lab from v_item_usage where item_id = (select id from items where name = 'Label Sleeve - Açaí');

  -- lids: ordered 5 days ago, due in 9 days
  perform create_purchase_order((select id from suppliers where name = 'Pacific Can Co.'), v_phx,
    jsonb_build_array(jsonb_build_object('item_id', (select id from items where name = 'Can Lid (202 end)'), 'qty', ceil(u_lid * 14 / 100) * 100)),
    current_date - 5, 'manual', 'Replenishment');
  -- caffeine: ordered 25 days ago, 21-day lead time -> 4 days LATE and still open
  perform create_purchase_order((select id from suppliers where name = 'Summit Caffeine Supply'), v_phx,
    jsonb_build_array(jsonb_build_object('item_id', (select id from items where name = 'Caffeine (Anhydrous)'), 'qty', ceil(u_caf * 21 / 100) * 100)),
    current_date - 25, 'manual', 'Supplier says shipment delayed at origin');
  -- pineapple flavoring: small top-up due in 5 days
  perform create_purchase_order((select id from suppliers where name = 'Tropic Flavor Labs'), v_phx,
    jsonb_build_array(jsonb_build_object('item_id', (select id from items where name = 'Pineapple Flavoring'), 'qty', ceil(u_pf * 5))),
    current_date - 2, 'manual', null);
  -- water: due in 6 days
  perform create_purchase_order((select id from suppliers where name = 'Aloha Pure Water'), v_phx,
    jsonb_build_array(jsonb_build_object('item_id', (select id from items where name = 'Purified Water'), 'qty', ceil(u_water * 10 / 100) * 100)),
    current_date - 1, 'manual', null);
  -- labels: partially received (status partial)
  v := create_purchase_order((select id from suppliers where name = 'Island Pack Solutions'), v_phx,
    jsonb_build_array(jsonb_build_object('item_id', (select id from items where name = 'Label Sleeve - Coconut'), 'qty', ceil(u_lab * 21 / 100) * 100),
                      jsonb_build_object('item_id', (select id from items where name = 'Label Sleeve - Açaí'), 'qty', ceil(u_acai_lab * 21 / 100) * 100)),
    current_date - 16, 'manual', null);
  perform receive_po((v->>'po_id')::bigint, v_phx,
    jsonb_build_array(jsonb_build_object('po_line_id', (select id from po_lines where po_id = (v->>'po_id')::bigint order by id limit 1),
                                         'qty', ceil(u_lab * 21 / 100) * 100)), current_date - 1);
end $$;

-- ---------- Open sales orders (next 4 weeks) — what MRP nets ----------
do $$
declare o record; v jsonb; v_lines jsonb; it record; v_qty numeric;
begin
  for o in select * from (values ('Walmart',3,10), ('Amazon',2,8), ('Costco',6,14), ('Target',9,10), ('Kroger',5,10), ('Whole Foods',4,12),
                                 ('7-Eleven',1,8), ('Circle K',8,10), ('Maverik',10,14), ('Smith''s',12,14),
                                 ('Walmart',17,10), ('Amazon',16,10), ('Costco',24,12), ('Target',23,10), ('Kroger',19,10), ('Whole Foods',25,12),
                                 ('7-Eleven',15,8), ('Circle K',22,10), ('Maverik',26,14))
           x(cust, req, days) loop
    v_lines := '[]'::jsonb;
    for it in select i.id, i.item_type, coalesce(sum(l.qty_fulfilled), 0) / 90.0 ad
              from items i left join sales_order_lines l on l.item_id = i.id
              left join sales_orders s on s.id = l.so_id and s.order_date >= current_date - 90 and s.customer_id = (select id from customers where name = o.cust)
              where i.item_type in ('finished','kit') and (l.id is null or s.id is not null)
              group by i.id, i.item_type order by i.id loop
      v_qty := case when it.item_type = 'kit' then round(it.ad * o.days) else round(it.ad * o.days / 6) * 6 end;
      if v_qty > 0 then v_lines := v_lines || jsonb_build_object('item_id', it.id, 'qty', v_qty); end if;
    end loop;
    v := create_sales_order((select id from customers where name = o.cust), (select home_location_id from customers where name = o.cust),
                            current_date + o.req, v_lines, 'Forward order');
    update sales_orders set order_date = now() - make_interval(days => 1 + (o.req % 4), hours => 3) where id = (v->>'so_id')::bigint;
  end loop;
end $$;

-- One Miami order already shipped partially -> Ocean Water on backorder (MIA has none)
do $$
declare v jsonb;
begin
  v := create_sales_order((select id from customers where name = 'Circle K'), (select id from locations where code = 'MIA'), current_date - 1,
        jsonb_build_array(jsonb_build_object('item_id', (select id from items where name = 'Pineapple'), 'qty', 96),
                          jsonb_build_object('item_id', (select id from items where name = 'Ocean Water'), 'qty', 48)), 'Rush order');
  perform fulfill_sales_order((v->>'so_id')::bigint);
  update sales_orders set order_date = now() - interval '2 days' where id = (v->>'so_id')::bigint;
end $$;

-- ---------- Open production orders ----------
do $$
declare v jsonb; v_phx int := (select id from locations where code = 'PHX');
begin
  v := create_production_order((select id from items where name = 'Pineapple'), v_phx, 3000, now() + interval '20 hours', 'Weekly Pineapple run');
  perform issue_production_order((v->>'wo_id')::bigint);
  update production_orders set started_at = now() - interval '3 hours', created_at = now() - interval '1 day' where id = (v->>'wo_id')::bigint;
  perform create_production_order((select id from items where name = 'Açaí'), v_phx, 3600, now() + interval '2 days', 'Weekly Açaí run');
  perform create_production_order((select id from items where name = 'Island Variety 12-Pack'), v_phx, 300, now() + interval '3 days', 'Costco variety build');
end $$;

select sync_profiles() as profiles_linked;
