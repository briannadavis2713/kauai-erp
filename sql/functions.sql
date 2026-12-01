-- =====================================================================
-- Kauai Energy mini-ERP  ·  functions.sql
-- Helpers, RLS policies, views, and every business transaction (RPC).
-- Safe to re-run. Run AFTER schema.sql and BEFORE seed.sql.
-- =====================================================================
set search_path = public, extensions;
set timezone = 'America/Denver';
alter table items add column if not exists is_secret boolean not null default false;

-- ---------------------------------------------------------------------
-- 1. Identity / role helpers
-- ---------------------------------------------------------------------
create or replace function app_role() returns text
language sql stable security definer set search_path = public as
$$ select role from profiles where user_id = auth.uid() $$;

create or replace function is_staff() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select role <> 'customer' from profiles where user_id = auth.uid()), false) $$;

create or replace function my_customer_id() returns int
language sql stable security definer set search_path = public as
$$ select customer_id from profiles where user_id = auth.uid() $$;

-- Raises unless the signed-in user has one of the roles (manager can always act).
-- Calls with no signed-in user are allowed only from the SQL editor / seed scripts, never through the API.
create or replace function _require(p_roles text[]) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_role text;
begin
  if auth.uid() is null then
    if session_user = 'authenticator' then raise exception 'You must be signed in.'; end if;
    return;
  end if;
  v_role := app_role();
  if v_role is null then raise exception 'Your account has no ERP role yet. Ask a manager to add your email to user_role_map.'; end if;
  if v_role = 'manager' or v_role = any(p_roles) then return; end if;
  raise exception 'Your role (%) is not allowed to do this.', v_role;
end $$;

create or replace function get_setting(p_key text) returns numeric
language sql stable security definer set search_path = public as
$$ select value from settings where key = p_key $$;

create or replace function _item_name(p_item int) returns text
language sql stable security definer set search_path = public as
$$ select name from items where id = p_item $$;

create or replace function _loc_name(p_loc int) returns text
language sql stable security definer set search_path = public as
$$ select name from locations where id = p_loc $$;

-- Deterministic pseudo-random number in [0,1) from any text key (used by the seed generator).
create or replace function _rand(p text) returns numeric
language sql immutable as
$$ select round((('x' || substr(md5(p), 1, 8))::bit(32)::bigint)::numeric / 4294967296.0, 8) $$;

-- Inverse standard normal (z for a service level given in percent, e.g. 95 -> 1.645).
create or replace function _z(p_service_level numeric) returns numeric
language plpgsql immutable as $$
declare p double precision := least(greatest(p_service_level / 100.0, 0.5), 0.9999); t double precision;
begin
  if p = 0.5 then return 0; end if;
  t := sqrt(-2 * ln(1 - p));
  return round((t - (2.515517 + 0.802853 * t + 0.010328 * t * t) /
                   (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t))::numeric, 4);
end $$;

-- Effective lead time: made items use their production lead time; purchased items use the supplier's quoted lead time.
create or replace function lead_time_of(p_item int) returns int
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from bom b where b.parent_item_id = i.id) then i.lead_time_days
              else coalesce(s.lead_time_days, i.lead_time_days) end
  from items i left join suppliers s on s.id = i.supplier_id where i.id = p_item
$$;

-- ---------------------------------------------------------------------
-- 2. Profiles: email -> role mapping applied when an auth user is created
-- ---------------------------------------------------------------------
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (user_id, email, full_name, role, customer_id, default_location_id)
  select new.id, new.email, m.full_name, m.role, m.customer_id, m.default_location_id
  from user_role_map m where lower(m.email) = lower(new.email)
  on conflict (user_id) do update set role = excluded.role, full_name = excluded.full_name,
    customer_id = excluded.customer_id, default_location_id = excluded.default_location_id;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- Backfill / refresh profiles for users that already exist.
create or replace function sync_profiles() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into profiles (user_id, email, full_name, role, customer_id, default_location_id)
  select u.id, u.email, m.full_name, m.role, m.customer_id, m.default_location_id
  from auth.users u join user_role_map m on lower(m.email) = lower(u.email)
  on conflict (user_id) do update set role = excluded.role, full_name = excluded.full_name,
    customer_id = excluded.customer_id, default_location_id = excluded.default_location_id, email = excluded.email;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function my_profile() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('user_id', p.user_id, 'email', p.email, 'full_name', p.full_name, 'role', p.role,
    'customer_id', p.customer_id, 'customer_name', c.name, 'default_location_id', p.default_location_id)
  from profiles p left join customers c on c.id = p.customer_id where p.user_id = auth.uid()
$$;

-- ---------------------------------------------------------------------
-- 3. Row Level Security policies
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy if exists %I on %I', r.policyname, r.tablename);
  end loop;
end $$;

do $$
declare t text;
begin
  -- staff (manager, cashier, warehouse, production) can read every table
  foreach t in array array['reason_codes','suppliers','items','bom','customers','user_role_map','profiles',
    'inventory','inventory_txns','sales_orders','sales_order_lines','returns','return_lines','purchase_orders',
    'po_lines','po_receipts','supplier_invoices','production_orders','fin_entries']
  loop
    execute format('create policy staff_read on %I for select to authenticated using (is_staff())', t);
  end loop;
end $$;

create policy all_read on settings  for select to authenticated using (true);
create policy all_read on locations for select to authenticated using (true);
create policy customer_read_self on customers for select to authenticated using (id = my_customer_id());
create policy customer_read_own on sales_orders for select to authenticated using (customer_id = my_customer_id());
create policy customer_read_own on sales_order_lines for select to authenticated
  using (exists (select 1 from sales_orders s where s.id = so_id and s.customer_id = my_customer_id()));
create policy read_own_profile on profiles for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- 4. Low-level posting helpers (internal; not callable from the API)
-- ---------------------------------------------------------------------
-- Posts one inventory movement and maintains weighted-average cost. Returns the unit cost used.
create or replace function _post_inv(p_item int, p_loc int, p_qty numeric, p_cost numeric, p_type text,
  p_reason text default null, p_ref_type text default null, p_ref_id bigint default null,
  p_bucket text default 'onhand', p_note text default null, p_at timestamptz default now())
returns numeric
language plpgsql security definer set search_path = public as $$
declare r inventory%rowtype; v_cost numeric;
begin
  if p_qty = 0 then return coalesce(p_cost, 0); end if;
  insert into inventory (item_id, location_id) values (p_item, p_loc) on conflict do nothing;
  select * into r from inventory where item_id = p_item and location_id = p_loc for update;

  if p_bucket = 'onhand' then
    if p_qty > 0 then
      v_cost := coalesce(p_cost, nullif(r.avg_cost, 0), (select std_cost from items where id = p_item));
      update inventory set
        avg_cost = case when r.qty_on_hand <= 0 then v_cost
                        else (r.qty_on_hand * r.avg_cost + p_qty * v_cost) / (r.qty_on_hand + p_qty) end,
        qty_on_hand = qty_on_hand + p_qty, updated_at = now()
      where item_id = p_item and location_id = p_loc;
    else
      if r.qty_on_hand + p_qty < -0.00005 then
        raise exception 'Not enough % at % (on hand %, need %).', _item_name(p_item), _loc_name(p_loc),
          round(r.qty_on_hand, 2), round(-p_qty, 2);
      end if;
      v_cost := coalesce(nullif(r.avg_cost, 0), (select std_cost from items where id = p_item));
      update inventory set qty_on_hand = greatest(qty_on_hand + p_qty, 0), updated_at = now()
      where item_id = p_item and location_id = p_loc;
    end if;
  else -- quarantine bucket (not sellable)
    if p_qty < 0 and r.qty_quarantine + p_qty < -0.00005 then
      raise exception 'Only % of % in quarantine at %.', round(r.qty_quarantine, 2), _item_name(p_item), _loc_name(p_loc);
    end if;
    v_cost := coalesce(p_cost, nullif(r.avg_cost, 0), (select std_cost from items where id = p_item));
    update inventory set qty_quarantine = greatest(qty_quarantine + p_qty, 0), updated_at = now()
    where item_id = p_item and location_id = p_loc;
  end if;

  insert into inventory_txns (created_at, item_id, location_id, txn_type, bucket, qty, unit_cost, reason_code, ref_type, ref_id, note, user_id)
  values (p_at, p_item, p_loc, p_type, p_bucket, p_qty, v_cost, p_reason, p_ref_type, p_ref_id, p_note, auth.uid());
  return v_cost;
end $$;

create or replace function _fin(p_account text, p_amount numeric, p_ref_type text, p_ref_id bigint,
  p_item int default null, p_loc int default null, p_memo text default null, p_at timestamptz default now())
returns void language sql security definer set search_path = public as $$
  insert into fin_entries (entry_date, account, amount, ref_type, ref_id, item_id, location_id, memo)
  select p_at, p_account, round(p_amount, 4), p_ref_type, p_ref_id, p_item, p_loc, p_memo where p_amount <> 0
$$;

-- ---------------------------------------------------------------------
-- 5. Views (security_invoker = RLS of the caller applies)
-- ---------------------------------------------------------------------
drop view if exists v_item_planning, v_item_usage, v_inventory, v_supplier_scorecard, v_po_summary cascade;

-- Average daily usage over the look-back window, derived from SALES HISTORY and exploded through the BOM
-- (component usage = parent sales x qty per; kit sales also drive flavor usage).
create view v_item_usage with (security_invoker = true) as
with recursive
params as (select coalesce((select value from settings where key = 'usage_lookback_days'), 90)::int lb),
days as (select generate_series(current_date - (select lb from params), current_date - 1, interval '1 day')::date d),
direct as (
  select l.item_id, s.order_date::date d, sum(l.qty_fulfilled - l.qty_returned) q
  from sales_order_lines l join sales_orders s on s.id = l.so_id
  where s.status <> 'cancelled' and s.order_date >= current_date - (select lb from params) and s.order_date < current_date
  group by 1, 2),
expl (item_id, d, q, lvl) as (
  select item_id, d, q, 0 from direct
  union all
  select b.component_item_id, e.d, e.q * b.qty_per, e.lvl + 1 from expl e join bom b on b.parent_item_id = e.item_id where e.lvl < 5),
daily as (select item_id, d, sum(q) q from expl group by 1, 2),
grid as (select i.id item_id, dd.d, coalesce(dl.q, 0) q from items i cross join days dd left join daily dl on dl.item_id = i.id and dl.d = dd.d)
select item_id, avg(q)::numeric avg_daily, coalesce(stddev_samp(q), 0)::numeric sd_daily, sum(q)::numeric total_qty, count(*)::int n_days
from grid group by item_id;

-- Ordering rules per item: reorder point, EOQ, safety stock, periodic review, suggested order, order-by date.
create view v_item_planning with (security_invoker = true) as
with s as (
  select max(value) filter (where key = 'ordering_cost')       as ordering_cost,
         max(value) filter (where key = 'holding_cost_pct')/100 as holding_pct,
         max(value) filter (where key = 'safety_stock_days')   as ss_days,
         max(value) filter (where key = 'review_period_days')  as review_days,
         max(value) filter (where key = 'service_level')       as service_level
  from settings),
inv as (select item_id, sum(qty_on_hand) oh, sum(qty_quarantine) qq,
               case when sum(qty_on_hand) > 0 then sum(qty_on_hand * avg_cost) / sum(qty_on_hand) end wac
        from inventory group by item_id),
alloc as (select l.item_id, sum(l.qty - l.qty_fulfilled) q from sales_order_lines l join sales_orders o on o.id = l.so_id
          where o.status in ('placed','backordered') group by 1),
onpo as (select pl.item_id, sum(pl.qty_ordered - pl.qty_received) q from po_lines pl join purchase_orders p on p.id = pl.po_id
         where p.status in ('sent','partial') group by 1),
onwo as (select item_id, sum(qty_planned) q from production_orders where status in ('planned','in_progress') group by 1),
base as (
  select i.id item_id, i.barcode, i.name, i.item_type, i.category, i.uom, i.price, i.supplier_id, sp.name supplier_name,
         exists (select 1 from bom b where b.parent_item_id = i.id) is_made,
         lead_time_of(i.id) lead_time_days,
         coalesce(inv.wac, i.std_cost) unit_cost,
         coalesce(u.avg_daily, 0) avg_daily, coalesce(u.sd_daily, 0) sd_daily,
         coalesce(inv.oh, 0) on_hand, coalesce(inv.qq, 0) quarantine, coalesce(alloc.q, 0) allocated,
         coalesce(onpo.q, 0) + coalesce(onwo.q, 0) on_order
  from items i
  left join suppliers sp on sp.id = i.supplier_id
  left join v_item_usage u on u.item_id = i.id
  left join inv on inv.item_id = i.id
  left join alloc on alloc.item_id = i.id
  left join onpo on onpo.item_id = i.id
  left join onwo on onwo.item_id = i.id
  where i.is_active),
calc as (
  select b.*, s.ordering_cost, s.holding_pct, s.review_days, s.ss_days, s.service_level,
         b.avg_daily * 365 annual_demand,
         b.unit_cost * s.holding_pct holding_cost_unit,
         b.avg_daily * s.ss_days safety_stock,
         _z(s.service_level) * b.sd_daily * sqrt(b.lead_time_days) safety_stock_stat,
         b.avg_daily * b.lead_time_days + b.avg_daily * s.ss_days reorder_point,
         case when b.avg_daily > 0 and b.unit_cost * s.holding_pct > 0
              then sqrt(2 * b.avg_daily * 365 * s.ordering_cost / (b.unit_cost * s.holding_pct)) else 0 end eoq,
         b.on_hand + b.on_order - b.allocated inventory_position,
         b.avg_daily * (s.review_days + b.lead_time_days) + b.avg_daily * s.ss_days order_up_to
  from base b cross join s)
select c.*,
       (c.avg_daily > 0 and c.inventory_position <= c.reorder_point) below_rop,
       case when c.avg_daily > 0 and c.inventory_position <= c.reorder_point
            then ceil(greatest(c.eoq, c.reorder_point - c.inventory_position)) else 0 end suggested_qty,
       case when c.avg_daily <= 0 then null
            when c.inventory_position <= c.reorder_point then current_date
            else current_date + floor((c.inventory_position - c.reorder_point) / c.avg_daily)::int end order_by_date,
       case when c.avg_daily > 0 then round(c.on_hand / c.avg_daily, 1) end days_of_supply,
       ceil(greatest(c.order_up_to - c.inventory_position, 0)) periodic_order_qty
from calc c;


-- Convenience read views for the UI (names joined in, RLS of the caller applies)
drop view if exists v_sales_orders, v_so_lines, v_txns, v_production, v_returns, v_invoices, v_po_lines, v_bom cascade;
create view v_sales_orders with (security_invoker = true) as
select s.*, c.name customer_name, l.name location_name, l.code location_code,
       t.n_lines, t.units, t.units_fulfilled, t.units_returned
from sales_orders s left join customers c on c.id = s.customer_id join locations l on l.id = s.location_id
left join (select so_id, count(*) n_lines, sum(qty) units, sum(qty_fulfilled) units_fulfilled, sum(qty_returned) units_returned
           from sales_order_lines group by so_id) t on t.so_id = s.id;

create view v_so_lines with (security_invoker = true) as
select l.*, i.name item_name, i.barcode, i.uom, i.item_type, l.qty_fulfilled - l.qty_returned returnable,
       l.qty - l.qty_fulfilled open_qty, round(l.qty * l.unit_price, 2) line_total
from sales_order_lines l join items i on i.id = l.item_id;

create view v_txns with (security_invoker = true) as
select t.*, i.name item_name, i.uom, i.barcode, l.name location_name, l.code location_code, round(t.qty * t.unit_cost, 2) value
from inventory_txns t join items i on i.id = t.item_id join locations l on l.id = t.location_id;

create view v_production with (security_invoker = true) as
select w.*, i.name item_name, i.uom, i.barcode, l.name location_name,
       round((extract(epoch from w.completed_at - w.started_at) / 3600)::numeric, 1) cycle_hours,
       round(100 * (w.qty_good + w.qty_rework) / nullif(w.qty_planned, 0), 1) yield_pct,
       case when w.status = 'completed' then w.completed_at <= w.due_at end on_time
from production_orders w join items i on i.id = w.item_id join locations l on l.id = w.location_id;

create view v_returns with (security_invoker = true) as
select r.*, s.so_number, c.name customer_name, l.name location_name,
       (select string_agg(distinct rc.label, ', ') from return_lines rl join reason_codes rc on rc.code = rl.reason_code where rl.return_id = r.id) reasons,
       (select string_agg(i.name || ' x' || round(rl.qty) || case when rl.direction = 'out' then ' (out)' else '' end, ', ' order by rl.id)
          from return_lines rl join items i on i.id = rl.item_id where rl.return_id = r.id) items
from returns r left join sales_orders s on s.id = r.so_id left join customers c on c.id = r.customer_id join locations l on l.id = r.location_id;

create view v_invoices with (security_invoker = true) as
select v.*, s.name supplier_name, p.po_number, v.amount - v.amount_paid balance, v.due_date - current_date days_until_due
from supplier_invoices v join suppliers s on s.id = v.supplier_id left join purchase_orders p on p.id = v.po_id;

create view v_po_lines with (security_invoker = true) as
select pl.*, i.name item_name, i.uom, i.barcode, pl.qty_ordered - pl.qty_received remaining,
       p.po_number, p.status po_status, p.supplier_id, p.location_id, p.expected_date, s.name supplier_name
from po_lines pl join items i on i.id = pl.item_id join purchase_orders p on p.id = pl.po_id join suppliers s on s.id = p.supplier_id;

create view v_bom with (security_invoker = true) as
select b.*, p.name parent_name, p.uom parent_uom, c.name component_name, c.uom component_uom, c.barcode component_barcode,
       c.std_cost component_cost, round(b.qty_per * c.std_cost, 6) extended_cost, lead_time_of(c.id) component_lead_time
from bom b join items p on p.id = b.parent_item_id join items c on c.id = b.component_item_id;

-- Earliest date an item can be available at a location (backorder promise date).
create or replace function est_available(p_item int, p_loc int, out est_date date, out source text)
language plpgsql stable security definer set search_path = public as $$
declare v_avail numeric; v_lt int := coalesce(lead_time_of(p_item), 0); v_td int := coalesce(get_setting('transfer_days'), 2)::int;
begin
  select coalesce((select qty_on_hand from inventory where item_id = p_item and location_id = p_loc), 0)
       - coalesce((select sum(l.qty - l.qty_fulfilled) from sales_order_lines l join sales_orders s on s.id = l.so_id
                   where s.status in ('placed','backordered') and s.location_id = p_loc and l.item_id = p_item), 0)
  into v_avail;
  if v_avail > 0 then est_date := current_date; source := 'In stock'; return; end if;

  select d, src into est_date, source from (
    select greatest(p.expected_date, current_date) + case when p.location_id = p_loc then 0 else v_td end d,
           'Open ' || p.po_number || case when p.location_id <> p_loc then ' + transfer' else '' end src
      from po_lines pl join purchase_orders p on p.id = pl.po_id
     where pl.item_id = p_item and p.status in ('sent','partial') and pl.qty_received < pl.qty_ordered
    union all
    select greatest(coalesce(w.due_at::date, current_date + v_lt), current_date) + case when w.location_id = p_loc then 0 else v_td end,
           'Production ' || w.wo_number
      from production_orders w where w.item_id = p_item and w.status in ('planned','in_progress')
    union all
    select current_date + v_td, 'Transfer from ' || l.name
      from inventory i join locations l on l.id = i.location_id
     where i.item_id = p_item and i.location_id <> p_loc and i.qty_on_hand > 0
    union all
    select current_date + v_lt, case when exists (select 1 from bom where parent_item_id = p_item)
                                     then 'Production lead time (' || v_lt || 'd)' else 'Supplier lead time (' || v_lt || 'd)' end
  ) x order by d limit 1;
end $$;

-- On-hand by item x location with allocations, open supply, valuation and promise date.
create view v_inventory with (security_invoker = true) as
select i.id item_id, i.barcode, i.name item_name, i.item_type, i.category, i.uom, i.price,
       l.id location_id, l.code location_code, l.name location_name, l.loc_type,
       coalesce(v.qty_on_hand, 0) on_hand, coalesce(v.qty_quarantine, 0) quarantine,
       coalesce(a.q, 0) allocated, coalesce(v.qty_on_hand, 0) - coalesce(a.q, 0) available,
       coalesce(po.q, 0) + coalesce(wo.q, 0) on_order,
       coalesce(nullif(v.avg_cost, 0), i.std_cost) avg_cost,
       round(coalesce(v.qty_on_hand, 0) * coalesce(nullif(v.avg_cost, 0), i.std_cost), 2) value,
       round(coalesce(v.qty_quarantine, 0) * coalesce(nullif(v.avg_cost, 0), i.std_cost), 2) quarantine_value,
       case when coalesce(v.qty_on_hand, 0) - coalesce(a.q, 0) > 0 then current_date else (est_available(i.id, l.id)).est_date end est_date,
       case when coalesce(v.qty_on_hand, 0) - coalesce(a.q, 0) > 0 then 'In stock' else (est_available(i.id, l.id)).source end est_source
from items i cross join locations l
left join inventory v on v.item_id = i.id and v.location_id = l.id
left join (select s.location_id, ln.item_id, sum(ln.qty - ln.qty_fulfilled) q from sales_order_lines ln join sales_orders s on s.id = ln.so_id
           where s.status in ('placed','backordered') group by 1, 2) a on a.item_id = i.id and a.location_id = l.id
left join (select p.location_id, pl.item_id, sum(pl.qty_ordered - pl.qty_received) q from po_lines pl join purchase_orders p on p.id = pl.po_id
           where p.status in ('sent','partial') group by 1, 2) po on po.item_id = i.id and po.location_id = l.id
left join (select location_id, item_id, sum(qty_planned) q from production_orders where status in ('planned','in_progress') group by 1, 2) wo
       on wo.item_id = i.id and wo.location_id = l.id
where i.is_active;

-- One row per PO with totals, receipt dates and on-time flag.
create view v_po_summary with (security_invoker = true) as
select p.*, s.name supplier_name, s.lead_time_days quoted_lead_days, l.name location_name,
       t.qty_ordered, t.qty_received, t.value_ordered, t.value_received, t.n_lines,
       r.first_receipt, r.last_receipt,
       (r.last_receipt - p.order_date) actual_lead_days,
       case when r.last_receipt is null then null else (r.last_receipt - p.expected_date) end days_late,
       case when r.last_receipt is null then null else r.last_receipt <= p.expected_date end on_time,
       (p.status in ('sent','partial') and p.expected_date < current_date) is_late_open
from purchase_orders p
join suppliers s on s.id = p.supplier_id
join locations l on l.id = p.location_id
left join (select po_id, sum(qty_ordered) qty_ordered, sum(qty_received) qty_received,
                  round(sum(qty_ordered * unit_cost), 2) value_ordered, round(sum(qty_received * unit_cost), 2) value_received, count(*) n_lines
           from po_lines group by po_id) t on t.po_id = p.id
left join (select po_id, min(received_date) first_receipt, max(received_date) last_receipt from po_receipts group by po_id) r on r.po_id = p.id;

-- Supplier scorecard computed only from PO, receipt and invoice history.
create view v_supplier_scorecard with (security_invoker = true) as
with done as (select * from v_po_summary where last_receipt is not null and status in ('received','closed','partial')),
m as (
  select s.id supplier_id,
         count(d.id) pos_received,
         avg(case when d.on_time then 1.0 else 0.0 end) on_time_rate,
         avg(d.actual_lead_days)::numeric avg_actual_lead,
         sum(d.qty_received) filter (where d.status in ('received','closed')) / nullif(sum(d.qty_ordered) filter (where d.status in ('received','closed')), 0) fill_rate,
         avg(d.days_late) filter (where d.days_late > 0) avg_days_late
  from suppliers s left join done d on d.supplier_id = s.id group by s.id),
pay as (
  select supplier_id, sum(amount - amount_paid) owed,
         sum(amount - amount_paid) filter (where due_date < current_date) overdue,
         min(due_date) next_due, count(*) open_invoices
  from supplier_invoices where status = 'open' group by supplier_id),
openpo as (select supplier_id, count(*) open_pos, count(*) filter (where is_late_open) late_open_pos
           from v_po_summary where status in ('sent','partial') group by supplier_id)
select s.id supplier_id, s.name, s.category, s.contact_name, s.email, s.phone, s.lead_time_days quoted_lead_days,
       s.payment_terms_days, m.pos_received,
       round(coalesce(m.on_time_rate, 0) * 100, 1) on_time_pct,
       round(m.avg_actual_lead, 1) avg_actual_lead_days,
       round(m.avg_days_late, 1) avg_days_late_when_late,
       round(coalesce(m.fill_rate, 0) * 100, 1) fill_rate_pct,
       coalesce(pay.owed, 0) amount_owed, coalesce(pay.overdue, 0) amount_overdue, pay.next_due, coalesce(pay.open_invoices, 0) open_invoices,
       coalesce(o.open_pos, 0) open_pos, coalesce(o.late_open_pos, 0) late_open_pos,
       round(100 * (0.45 * coalesce(m.on_time_rate, 0) + 0.35 * coalesce(m.fill_rate, 0)
              + 0.20 * least(1, s.lead_time_days / nullif(m.avg_actual_lead, 0))), 1) score,
       case when m.pos_received is null or m.pos_received = 0 then 'New'
            when 100 * (0.45 * m.on_time_rate + 0.35 * coalesce(m.fill_rate, 0) + 0.20 * least(1, s.lead_time_days / nullif(m.avg_actual_lead, 0))) >= 90 then 'Keep'
            when 100 * (0.45 * m.on_time_rate + 0.35 * coalesce(m.fill_rate, 0) + 0.20 * least(1, s.lead_time_days / nullif(m.avg_actual_lead, 0))) >= 75 then 'Watch'
            else 'Replace' end rating
from suppliers s join m on m.supplier_id = s.id
left join pay on pay.supplier_id = s.id
left join openpo o on o.supplier_id = s.id;

-- ---------------------------------------------------------------------
-- 6. Point of Sale & Sales Orders
-- ---------------------------------------------------------------------
create or replace function pos_checkout(p_location int, p_lines jsonb, p_discount_pct numeric default 0,
  p_customer int default null, p_payment text default 'Card')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_so bigint; v_num text; ln jsonb; v_item items%rowtype; v_qty numeric; v_price numeric; v_cost numeric;
        v_sub numeric := 0; v_cogs numeric := 0; v_disc numeric; v_discsum numeric := 0; v_tax numeric; v_rate numeric := coalesce(get_setting('sales_tax_rate'), 0);
begin
  perform _require(array['cashier']);
  if p_lines is null or jsonb_array_length(p_lines) = 0 then raise exception 'The cart is empty.'; end if;
  if coalesce(p_discount_pct, 0) < 0 or p_discount_pct > 100 then raise exception 'Discount must be between 0 and 100%%.'; end if;
  v_num := 'POS-' || nextval('seq_pos');
  insert into sales_orders (so_number, channel, customer_id, location_id, status, discount_pct, tax_rate, payment_method,
                            fulfilled_at, closed_at, created_by)
  values (v_num, 'POS', p_customer, p_location, 'closed', coalesce(p_discount_pct, 0), v_rate, p_payment, now(), now(), auth.uid())
  returning id into v_so;

  for ln in select * from jsonb_array_elements(p_lines) loop
    select * into v_item from items where id = (ln->>'item_id')::int;
    if not found then raise exception 'Unknown item %', ln->>'item_id'; end if;
    v_qty := (ln->>'qty')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Quantity for % must be positive.', v_item.name; end if;
    v_price := coalesce((ln->>'unit_price')::numeric, v_item.price);
    v_cost := _post_inv(v_item.id, p_location, -v_qty, null, 'SALE', null, 'SO', v_so);
    insert into sales_order_lines (so_id, item_id, qty, unit_price, qty_fulfilled, cogs_amount)
    values (v_so, v_item.id, v_qty, v_price, v_qty, round(v_cost * v_qty, 4));
    perform _fin('revenue', v_qty * v_price, 'SO', v_so, v_item.id, p_location, v_num);
    perform _fin('cogs', v_cost * v_qty, 'SO', v_so, v_item.id, p_location, v_num);
    perform _fin('discounts', round(v_qty * v_price * coalesce(p_discount_pct, 0) / 100, 2), 'SO', v_so, v_item.id, p_location, v_num);
    v_sub := v_sub + v_qty * v_price; v_cogs := v_cogs + v_cost * v_qty;
    v_discsum := v_discsum + round(v_qty * v_price * coalesce(p_discount_pct, 0) / 100, 2);
  end loop;

  v_disc := v_discsum;
  v_tax  := round((v_sub - v_disc) * v_rate / 100, 2);
  perform _fin('sales_tax', v_tax, 'SO', v_so, null, p_location, v_num);
  update sales_orders set subtotal = round(v_sub, 2), discount_amt = v_disc, tax_amt = v_tax, total = round(v_sub, 2) - v_disc + v_tax
  where id = v_so;
  return jsonb_build_object('so_id', v_so, 'so_number', v_num, 'subtotal', round(v_sub, 2), 'discount', v_disc,
                            'tax', v_tax, 'tax_rate', v_rate, 'total', round(v_sub, 2) - v_disc + v_tax, 'cogs', round(v_cogs, 2));
end $$;

create or replace function _create_so(p_channel text, p_customer int, p_location int, p_requested date, p_lines jsonb,
  p_notes text, p_discount_pct numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_so bigint; v_num text; ln jsonb; v_item items%rowtype; v_qty numeric; v_price numeric; v_sub numeric := 0; v_disc numeric;
begin
  if p_customer is null then raise exception 'Choose a customer.'; end if;
  if p_location is null then raise exception 'Choose a ship-from / pickup location.'; end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one line.'; end if;
  v_num := case when p_channel = 'PORTAL' then 'WEB-' else 'SO-' end || nextval('seq_so');
  insert into sales_orders (so_number, channel, customer_id, location_id, status, requested_date, discount_pct, tax_rate, notes, created_by)
  values (v_num, p_channel, p_customer, p_location, 'placed', coalesce(p_requested, current_date), coalesce(p_discount_pct, 0), 0, p_notes, auth.uid())
  returning id into v_so;
  for ln in select * from jsonb_array_elements(p_lines) loop
    select * into v_item from items where id = (ln->>'item_id')::int and item_type in ('finished','kit');
    if not found then raise exception 'Item % is not a sellable product.', ln->>'item_id'; end if;
    v_qty := (ln->>'qty')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Quantity for % must be positive.', v_item.name; end if;
    v_price := coalesce((ln->>'unit_price')::numeric, v_item.price);
    insert into sales_order_lines (so_id, item_id, qty, unit_price) values (v_so, v_item.id, v_qty, v_price);
    v_sub := v_sub + v_qty * v_price;
  end loop;
  v_disc := round(v_sub * coalesce(p_discount_pct, 0) / 100, 2);
  update sales_orders set subtotal = round(v_sub, 2), discount_amt = v_disc, total = round(v_sub, 2) - v_disc where id = v_so;
  return jsonb_build_object('so_id', v_so, 'so_number', v_num, 'total', round(v_sub, 2) - v_disc);
end $$;

-- B2B order entered by staff (wholesale to retailers: no sales tax, customer's contract discount by default).
create or replace function create_sales_order(p_customer int, p_location int, p_requested date, p_lines jsonb,
  p_notes text default null, p_discount_pct numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform _require(array['cashier','warehouse']);
  return _create_so('SO', p_customer, p_location, p_requested, p_lines, p_notes,
                    coalesce(p_discount_pct, (select default_discount_pct from customers where id = p_customer)));
end $$;

-- Ships whatever is available; anything short becomes a backorder with a promise date.
create or replace function fulfill_sales_order(p_so bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o sales_orders%rowtype; l record; v_avail numeric; v_ship numeric; v_cost numeric; v_val numeric := 0;
        v_short jsonb := '[]'::jsonb; v_remaining numeric; v_est record; v_shipped numeric := 0;
begin
  perform _require(array['cashier','warehouse']);
  select * into o from sales_orders where id = p_so for update;
  if not found then raise exception 'Sales order not found.'; end if;
  if o.status not in ('placed','backordered') then raise exception 'Order % is % and cannot be fulfilled.', o.so_number, o.status; end if;

  for l in select * from sales_order_lines where so_id = p_so and qty > qty_fulfilled order by id loop
    select coalesce(qty_on_hand, 0) into v_avail from inventory where item_id = l.item_id and location_id = o.location_id;
    v_ship := least(l.qty - l.qty_fulfilled, floor(coalesce(v_avail, 0)));
    if v_ship > 0 then
      v_cost := _post_inv(l.item_id, o.location_id, -v_ship, null, 'SALE', null, 'SO', p_so);
      update sales_order_lines set qty_fulfilled = qty_fulfilled + v_ship, cogs_amount = cogs_amount + round(v_cost * v_ship, 4) where id = l.id;
      perform _fin('revenue', v_ship * l.unit_price, 'SO', p_so, l.item_id, o.location_id, o.so_number);
      perform _fin('discounts', round(v_ship * l.unit_price * o.discount_pct / 100, 2), 'SO', p_so, l.item_id, o.location_id, o.so_number);
      perform _fin('cogs', v_cost * v_ship, 'SO', p_so, l.item_id, o.location_id, o.so_number);
      v_val := v_val + v_ship * l.unit_price; v_shipped := v_shipped + v_ship;
    end if;
    v_remaining := l.qty - l.qty_fulfilled - v_ship;
    if v_remaining > 0 then
      select * into v_est from est_available(l.item_id, o.location_id);
      v_short := v_short || jsonb_build_object('item', _item_name(l.item_id), 'backordered', v_remaining,
                                               'est_date', v_est.est_date, 'source', v_est.source);
    end if;
  end loop;

  if jsonb_array_length(v_short) = 0 then
    update sales_orders set status = 'fulfilled', fulfilled_at = now() where id = p_so;
  else
    update sales_orders set status = 'backordered' where id = p_so;
  end if;
  return jsonb_build_object('so_number', o.so_number, 'shipped_units', v_shipped, 'shipped_value', round(v_val, 2),
                            'status', case when jsonb_array_length(v_short) = 0 then 'fulfilled' else 'backordered' end,
                            'backorders', v_short);
end $$;

create or replace function close_sales_order(p_so bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require(array['cashier','warehouse']);
  update sales_orders set status = 'closed', closed_at = now() where id = p_so and status = 'fulfilled';
  if not found then raise exception 'Only fulfilled orders can be closed.'; end if;
end $$;

create or replace function cancel_sales_order(p_so bigint) returns void
language plpgsql security definer set search_path = public as $$
declare o sales_orders%rowtype;
begin
  select * into o from sales_orders where id = p_so for update;
  if not found then raise exception 'Order not found.'; end if;
  if app_role() = 'customer' then
    if o.customer_id is distinct from my_customer_id() then raise exception 'Not your order.'; end if;
  else
    perform _require(array['cashier','warehouse']);
  end if;
  if o.status not in ('placed','backordered') then raise exception 'Only open orders can be cancelled (order is %).', o.status; end if;
  -- Anything already shipped stays invoiced; the unshipped remainder is released.
  update sales_orders set status = case when exists (select 1 from sales_order_lines where so_id = p_so and qty_fulfilled > 0)
                                        then 'closed' else 'cancelled' end, closed_at = now() where id = p_so;
end $$;

-- ---------------------------------------------------------------------
-- 7. Returns & exchanges
-- ---------------------------------------------------------------------
-- p_return_lines: [{so_line_id, qty, reason_code}]   p_exchange_lines: [{item_id, qty}]
create or replace function process_return(p_so bigint, p_location int, p_return_lines jsonb,
  p_exchange_lines jsonb default '[]'::jsonb, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o sales_orders%rowtype; v_ret bigint; v_num text; ln jsonb; sl sales_order_lines%rowtype; v_qty numeric;
        v_net_price numeric; v_unit_cost numeric; v_reason text; v_disp text; v_refund numeric := 0; v_exch numeric := 0;
        v_item items%rowtype; v_cost numeric; v_tax_rate numeric; v_type text; v_loc int;
begin
  perform _require(array['cashier','warehouse']);
  select * into o from sales_orders where id = p_so;
  if not found then raise exception 'Original sale not found.'; end if;
  v_loc := coalesce(p_location, o.location_id);
  v_type := case when jsonb_array_length(coalesce(p_exchange_lines, '[]'::jsonb)) > 0 then 'exchange' else 'return' end;
  v_tax_rate := o.tax_rate;
  v_num := 'RMA-' || nextval('seq_rma');
  insert into returns (rma_number, so_id, customer_id, location_id, return_type, notes, created_by)
  values (v_num, p_so, o.customer_id, v_loc, v_type, p_notes, auth.uid()) returning id into v_ret;

  for ln in select * from jsonb_array_elements(coalesce(p_return_lines, '[]'::jsonb)) loop
    select * into sl from sales_order_lines where id = (ln->>'so_line_id')::bigint and so_id = p_so for update;
    if not found then raise exception 'Line % is not on order %.', ln->>'so_line_id', o.so_number; end if;
    v_qty := (ln->>'qty')::numeric;
    if v_qty is null or v_qty <= 0 then continue; end if;
    if v_qty > sl.qty_fulfilled - sl.qty_returned then
      raise exception 'Only % of % can still be returned.', sl.qty_fulfilled - sl.qty_returned, _item_name(sl.item_id);
    end if;
    v_reason := coalesce(ln->>'reason_code', 'CUSTOMER_CHANGED_MIND');
    if not exists (select 1 from reason_codes where code = v_reason and category = 'return') then raise exception 'Unknown return reason %', v_reason; end if;
    v_disp := case when v_reason in ('QUALITY_FAILURE','DAMAGED_IN_TRANSIT') then 'quarantine' else 'restock' end;
    v_net_price := round(sl.unit_price * (1 - o.discount_pct / 100), 4);
    v_unit_cost := case when sl.qty_fulfilled > 0 then sl.cogs_amount / sl.qty_fulfilled else 0 end;
    -- goods back in: sellable stock, or quarantine for quality failures
    perform _post_inv(sl.item_id, v_loc, v_qty, v_unit_cost, 'RETURN', v_reason, 'RMA', v_ret, v_disp_bucket(v_disp));
    -- reverse revenue (as Returns & allowances), COGS and sales tax at the ORIGINAL price/cost
    perform _fin('returns', v_qty * v_net_price, 'RMA', v_ret, sl.item_id, v_loc, v_num || ' ' || v_reason);
    perform _fin('cogs', -(v_qty * v_unit_cost), 'RMA', v_ret, sl.item_id, v_loc, v_num || ' reversal');
    perform _fin('sales_tax', -round(v_qty * v_net_price * v_tax_rate / 100, 2), 'RMA', v_ret, null, v_loc, v_num);
    update sales_order_lines set qty_returned = qty_returned + v_qty where id = sl.id;
    insert into return_lines (return_id, so_line_id, direction, item_id, qty, unit_price, unit_cost, reason_code, disposition)
    values (v_ret, sl.id, 'in', sl.item_id, v_qty, v_net_price, v_unit_cost, v_reason, v_disp);
    v_refund := v_refund + v_qty * v_net_price * (1 + v_tax_rate / 100);
  end loop;

  for ln in select * from jsonb_array_elements(coalesce(p_exchange_lines, '[]'::jsonb)) loop
    select * into v_item from items where id = (ln->>'item_id')::int;
    if not found then raise exception 'Unknown exchange item.'; end if;
    v_qty := (ln->>'qty')::numeric;
    if v_qty is null or v_qty <= 0 then continue; end if;
    v_cost := _post_inv(v_item.id, v_loc, -v_qty, null, 'EXCHANGE_OUT', null, 'RMA', v_ret);
    v_net_price := round(v_item.price * (1 - o.discount_pct / 100), 4);
    perform _fin('revenue', v_qty * v_item.price, 'RMA', v_ret, v_item.id, v_loc, v_num || ' exchange');
    perform _fin('discounts', round(v_qty * v_item.price * o.discount_pct / 100, 2), 'RMA', v_ret, v_item.id, v_loc, v_num);
    perform _fin('cogs', v_qty * v_cost, 'RMA', v_ret, v_item.id, v_loc, v_num || ' exchange');
    perform _fin('sales_tax', round(v_qty * v_net_price * v_tax_rate / 100, 2), 'RMA', v_ret, null, v_loc, v_num);
    insert into return_lines (return_id, direction, item_id, qty, unit_price, unit_cost, disposition)
    values (v_ret, 'out', v_item.id, v_qty, v_net_price, v_cost, 'issued');
    v_exch := v_exch + v_qty * v_net_price * (1 + v_tax_rate / 100);
  end loop;

  if v_refund = 0 and v_exch = 0 then raise exception 'Nothing to return or exchange.'; end if;
  update returns set refund_amount = round(v_refund, 2), exchange_amount = round(v_exch, 2), net_amount = round(v_exch - v_refund, 2)
  where id = v_ret;
  return jsonb_build_object('rma_number', v_num, 'type', v_type, 'refund', round(v_refund, 2), 'exchange', round(v_exch, 2),
                            'net', round(v_exch - v_refund, 2));
end $$;

create or replace function v_disp_bucket(p_disp text) returns text language sql immutable as
$$ select case when p_disp = 'quarantine' then 'quarantine' else 'onhand' end $$;

-- ---------------------------------------------------------------------
-- 8. Inventory movements
-- ---------------------------------------------------------------------
create or replace function transfer_inventory(p_item int, p_from int, p_to int, p_qty numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cost numeric;
begin
  perform _require(array['warehouse','production']);
  if p_from = p_to then raise exception 'Choose two different locations.'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be positive.'; end if;
  v_cost := _post_inv(p_item, p_from, -p_qty, null, 'TRANSFER_OUT', null, 'TRANSFER', null, 'onhand', 'To ' || _loc_name(p_to) || coalesce(' · ' || p_note, ''));
  perform _post_inv(p_item, p_to, p_qty, v_cost, 'TRANSFER_IN', null, 'TRANSFER', null, 'onhand', 'From ' || _loc_name(p_from) || coalesce(' · ' || p_note, ''));
  return jsonb_build_object('moved', p_qty, 'unit_cost', round(v_cost, 4));
end $$;

-- p_mode 'count' = set on-hand to p_qty (cycle count); 'delta' = add/subtract p_qty.
create or replace function adjust_inventory(p_item int, p_loc int, p_mode text, p_qty numeric, p_reason text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_oh numeric; v_delta numeric; v_cost numeric;
begin
  perform _require(array['warehouse','production']);
  if not exists (select 1 from reason_codes where code = p_reason and category = 'adjustment') then raise exception 'Choose a valid reason code.'; end if;
  select coalesce((select qty_on_hand from inventory where item_id = p_item and location_id = p_loc), 0) into v_oh;
  v_delta := case when p_mode = 'count' then p_qty - v_oh else p_qty end;
  if p_mode = 'count' and p_qty < 0 then raise exception 'Counted quantity cannot be negative.'; end if;
  if v_delta = 0 then return jsonb_build_object('delta', 0, 'message', 'Count matches system; no adjustment needed.'); end if;
  v_cost := _post_inv(p_item, p_loc, v_delta, null, 'ADJUST', p_reason, 'ADJ', null, 'onhand', p_note);
  -- shrink/damage is an expense; a found/count gain reduces it
  perform _fin('inventory_adjustment', -(v_delta * v_cost), 'ADJ', null, p_item, p_loc, p_reason || coalesce(' · ' || p_note, ''));
  return jsonb_build_object('delta', v_delta, 'value', round(v_delta * v_cost, 2), 'new_on_hand', v_oh + v_delta);
end $$;

-- Move sellable stock into quality hold, release it back, or scrap it from quarantine.
create or replace function quarantine_action(p_item int, p_loc int, p_action text, p_qty numeric, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cost numeric;
begin
  perform _require(array['warehouse','production']);
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be positive.'; end if;
  if p_action = 'hold' then
    v_cost := _post_inv(p_item, p_loc, -p_qty, null, 'QUARANTINE_IN', p_reason, 'QA');
    perform _post_inv(p_item, p_loc, p_qty, v_cost, 'QUARANTINE_IN', p_reason, 'QA', null, 'quarantine');
  elsif p_action = 'release' then
    v_cost := _post_inv(p_item, p_loc, -p_qty, null, 'QUARANTINE_OUT', p_reason, 'QA', null, 'quarantine');
    perform _post_inv(p_item, p_loc, p_qty, v_cost, 'QUARANTINE_OUT', p_reason, 'QA');
  elsif p_action = 'scrap' then
    v_cost := _post_inv(p_item, p_loc, -p_qty, null, 'SCRAP', coalesce(p_reason, 'QUALITY'), 'QA', null, 'quarantine');
    perform _fin('inventory_adjustment', p_qty * v_cost, 'QA', null, p_item, p_loc, 'Scrapped from quarantine');
  else
    raise exception 'Unknown action %', p_action;
  end if;
  return jsonb_build_object('action', p_action, 'qty', p_qty, 'value', round(p_qty * v_cost, 2));
end $$;

-- ---------------------------------------------------------------------
-- 9. Purchasing & suppliers
-- ---------------------------------------------------------------------
create or replace function upsert_supplier(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_id int;
begin
  perform _require(array['warehouse']);
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Supplier name is required.'; end if;
  if (p->>'lead_time_days')::int < 0 then raise exception 'Lead time cannot be negative.'; end if;
  if p ? 'id' and (p->>'id') is not null then
    update suppliers set name = p->>'name', category = p->>'category', contact_name = p->>'contact_name', email = p->>'email',
      phone = p->>'phone', address = p->>'address', lead_time_days = (p->>'lead_time_days')::int,
      payment_terms_days = (p->>'payment_terms_days')::int, active = coalesce((p->>'active')::boolean, true)
    where id = (p->>'id')::int returning id into v_id;
  else
    insert into suppliers (name, category, contact_name, email, phone, address, lead_time_days, payment_terms_days)
    values (p->>'name', p->>'category', p->>'contact_name', p->>'email', p->>'phone', p->>'address',
            (p->>'lead_time_days')::int, coalesce((p->>'payment_terms_days')::int, 30)) returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function create_purchase_order(p_supplier int, p_location int, p_lines jsonb,
  p_order_date date default current_date, p_source text default 'manual', p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_po bigint; v_num text; v_lt int; ln jsonb; v_item items%rowtype; v_qty numeric; v_total numeric := 0; v_cost numeric;
begin
  perform _require(array['warehouse','production']);
  select lead_time_days into v_lt from suppliers where id = p_supplier and active;
  if not found then raise exception 'Choose an active supplier.'; end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one line.'; end if;
  v_num := 'PO-' || nextval('seq_po');
  insert into purchase_orders (po_number, supplier_id, location_id, status, order_date, expected_date, source, notes, created_by)
  values (v_num, p_supplier, p_location, 'sent', coalesce(p_order_date, current_date), coalesce(p_order_date, current_date) + v_lt,
          coalesce(p_source, 'manual'), p_notes, auth.uid())
  returning id into v_po;
  for ln in select * from jsonb_array_elements(p_lines) loop
    select * into v_item from items where id = (ln->>'item_id')::int;
    if not found then raise exception 'Unknown item %', ln->>'item_id'; end if;
    if v_item.item_type <> 'component' then raise exception '% is made in-house — use a production order.', v_item.name; end if;
    v_qty := (ln->>'qty')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Quantity for % must be positive.', v_item.name; end if;
    v_cost := coalesce((ln->>'unit_cost')::numeric, v_item.std_cost);
    insert into po_lines (po_id, item_id, qty_ordered, unit_cost) values (v_po, v_item.id, v_qty, v_cost);
    v_total := v_total + v_qty * v_cost;
  end loop;
  return jsonb_build_object('po_id', v_po, 'po_number', v_num, 'expected_date', coalesce(p_order_date, current_date) + v_lt,
                            'total', round(v_total, 2));
end $$;

create or replace function create_po_from_suggestion(p_item int, p_qty numeric, p_location int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_sup int;
begin
  select supplier_id into v_sup from items where id = p_item;
  if v_sup is null then raise exception '% has no supplier (it is made in-house).', _item_name(p_item); end if;
  return create_purchase_order(v_sup, coalesce(p_location, (select id from locations where loc_type = 'plant' order by id limit 1)),
                               jsonb_build_array(jsonb_build_object('item_id', p_item, 'qty', ceil(p_qty))), current_date, 'MRP/ROP suggestion');
end $$;

-- p_lines: [{po_line_id, qty}] ; partial receipts allowed; creates the supplier invoice (due = receipt date + terms).
create or replace function receive_po(p_po bigint, p_location int, p_lines jsonb, p_date date default current_date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p purchase_orders%rowtype; ln jsonb; pl po_lines%rowtype; v_qty numeric; v_value numeric := 0; v_units numeric := 0;
        v_terms int; v_loc int; v_open numeric;
begin
  perform _require(array['warehouse']);
  select * into p from purchase_orders where id = p_po for update;
  if not found then raise exception 'PO not found.'; end if;
  if p.status not in ('sent','partial') then raise exception '% is % — nothing left to receive.', p.po_number, p.status; end if;
  v_loc := coalesce(p_location, p.location_id);
  for ln in select * from jsonb_array_elements(p_lines) loop
    v_qty := (ln->>'qty')::numeric;
    if v_qty is null or v_qty <= 0 then continue; end if;
    select * into pl from po_lines where id = (ln->>'po_line_id')::bigint and po_id = p_po for update;
    if not found then raise exception 'Line is not on this PO.'; end if;
    if v_qty > pl.qty_ordered - pl.qty_received + 0.00001 then
      raise exception 'Cannot receive % of % — only % still open.', v_qty, _item_name(pl.item_id), pl.qty_ordered - pl.qty_received;
    end if;
    update po_lines set qty_received = qty_received + v_qty where id = pl.id;
    insert into po_receipts (po_id, po_line_id, item_id, location_id, qty, received_date, user_id)
    values (p_po, pl.id, pl.item_id, v_loc, v_qty, coalesce(p_date, current_date), auth.uid());
    perform _post_inv(pl.item_id, v_loc, v_qty, pl.unit_cost, 'PO_RECEIPT', null, 'PO', p_po, 'onhand', p.po_number);
    v_value := v_value + v_qty * pl.unit_cost; v_units := v_units + v_qty;
  end loop;
  if v_units = 0 then raise exception 'Enter a quantity to receive.'; end if;

  select payment_terms_days into v_terms from suppliers where id = p.supplier_id;
  insert into supplier_invoices (invoice_number, supplier_id, po_id, invoice_date, due_date, amount, status)
  values ('INV-' || nextval('seq_inv'), p.supplier_id, p_po, coalesce(p_date, current_date), coalesce(p_date, current_date) + v_terms, round(v_value, 2), 'open');

  select sum(qty_ordered - qty_received) into v_open from po_lines where po_id = p_po;
  update purchase_orders set status = case when v_open <= 0.00001 then 'received' else 'partial' end,
         received_date = coalesce(p_date, current_date) where id = p_po;
  return jsonb_build_object('po_number', p.po_number, 'units', v_units, 'value', round(v_value, 2),
         'status', case when v_open <= 0.00001 then 'received' else 'partial' end,
         'expected_date', p.expected_date, 'days_late', coalesce(p_date, current_date) - p.expected_date);
end $$;

create or replace function close_po(p_po bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require(array['warehouse']);
  update purchase_orders set status = case when status = 'sent' then 'cancelled' else 'closed' end, closed_at = now()
  where id = p_po and status in ('sent','partial','received');
  if not found then raise exception 'PO is already closed.'; end if;
end $$;

create or replace function pay_invoice(p_invoice bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require(array[]::text[]);  -- manager only
  update supplier_invoices set amount_paid = amount, paid_date = current_date, status = 'paid' where id = p_invoice and status = 'open';
  if not found then raise exception 'Invoice already paid.'; end if;
end $$;

-- ---------------------------------------------------------------------
-- 10. Production orders
-- ---------------------------------------------------------------------
create or replace function create_production_order(p_item int, p_location int, p_qty numeric, p_due timestamptz default null, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_num text;
begin
  perform _require(array['production']);
  if not exists (select 1 from bom where parent_item_id = p_item) then raise exception '% has no bill of material.', _item_name(p_item); end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be positive.'; end if;
  v_num := 'WO-' || nextval('seq_wo');
  insert into production_orders (wo_number, item_id, location_id, qty_planned, status, due_at, notes, created_by)
  values (v_num, p_item, p_location, p_qty, 'planned', coalesce(p_due, now() + make_interval(days => greatest(lead_time_of(p_item), 1))), p_notes, auth.uid())
  returning id into v_id;
  return jsonb_build_object('wo_id', v_id, 'wo_number', v_num);
end $$;

-- Issue = consume every component per BOM x quantity started (all-or-nothing).
create or replace function issue_production_order(p_wo bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare w production_orders%rowtype; bl record; v_need numeric; v_cost numeric; v_total numeric := 0; v_short text;
begin
  perform _require(array['production']);
  select * into w from production_orders where id = p_wo for update;
  if not found then raise exception 'Production order not found.'; end if;
  if w.status <> 'planned' then raise exception '% is already %.', w.wo_number, w.status; end if;

  select string_agg(format('%s (need %s %s, have %s)', i.name, round(b.qty_per * w.qty_planned, 2), i.uom, round(coalesce(v.qty_on_hand, 0), 2)), '; ')
  into v_short
  from bom b join items i on i.id = b.component_item_id
  left join inventory v on v.item_id = b.component_item_id and v.location_id = w.location_id
  where b.parent_item_id = w.item_id and coalesce(v.qty_on_hand, 0) < b.qty_per * w.qty_planned - 0.00005;
  if v_short is not null then raise exception 'Component shortage at %: %', _loc_name(w.location_id), v_short; end if;

  for bl in select * from bom where parent_item_id = w.item_id loop
    v_need := bl.qty_per * w.qty_planned;
    v_cost := _post_inv(bl.component_item_id, w.location_id, -v_need, null, 'PROD_ISSUE', null, 'WO', p_wo, 'onhand', w.wo_number);
    v_total := v_total + v_need * v_cost;
  end loop;
  update production_orders set status = 'in_progress', started_at = now(), material_cost = round(v_total, 4) where id = p_wo;
  return jsonb_build_object('wo_number', w.wo_number, 'material_cost', round(v_total, 2));
end $$;

-- Complete = record good / rework / scrap with reason codes; receive good+reworked units at rolled-up cost.
create or replace function complete_production_order(p_wo bigint, p_good numeric, p_rework numeric default 0, p_scrap numeric default 0,
  p_scrap_reason text default null, p_rework_reason text default null, p_completed_at timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare w production_orders%rowtype; v_recv numeric; v_unit numeric;
begin
  perform _require(array['production']);
  select * into w from production_orders where id = p_wo for update;
  if not found then raise exception 'Production order not found.'; end if;
  if w.status <> 'in_progress' then raise exception 'Issue components first (% is %).', w.wo_number, w.status; end if;
  p_rework := coalesce(p_rework, 0); p_scrap := coalesce(p_scrap, 0);
  if p_good < 0 or p_rework < 0 or p_scrap < 0 then raise exception 'Quantities cannot be negative.'; end if;
  if abs(p_good + p_rework + p_scrap - w.qty_planned) > 0.0001 then
    raise exception 'Good + reworked + scrapped must equal the % started (you entered %).', w.qty_planned, p_good + p_rework + p_scrap;
  end if;
  if p_scrap > 0 and not exists (select 1 from reason_codes where code = p_scrap_reason and category = 'scrap') then
    raise exception 'Choose a scrap reason code.'; end if;
  if p_rework > 0 and not exists (select 1 from reason_codes where code = p_rework_reason and category = 'rework') then
    raise exception 'Choose a rework reason code.'; end if;
  v_recv := p_good + p_rework;
  v_unit := case when v_recv > 0 then w.material_cost / v_recv else 0 end;   -- scrap cost is absorbed by the good units
  if v_recv > 0 then
    perform _post_inv(w.item_id, w.location_id, v_recv, v_unit, 'PROD_RECEIPT', null, 'WO', p_wo, 'onhand', w.wo_number);
  else
    perform _fin('inventory_adjustment', w.material_cost, 'WO', p_wo, w.item_id, w.location_id, w.wo_number || ' fully scrapped');
  end if;
  update production_orders set status = 'completed', completed_at = coalesce(p_completed_at, now()), qty_good = p_good, qty_rework = p_rework,
         qty_scrap = p_scrap, scrap_reason = case when p_scrap > 0 then p_scrap_reason end,
         rework_reason = case when p_rework > 0 then p_rework_reason end, unit_cost = round(v_unit, 6)
  where id = p_wo;
  return jsonb_build_object('wo_number', w.wo_number, 'received', v_recv, 'unit_cost', round(v_unit, 4),
                            'yield_pct', round(100 * v_recv / w.qty_planned, 1));
end $$;

create or replace function cancel_production_order(p_wo bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require(array['production']);
  update production_orders set status = 'cancelled' where id = p_wo and status = 'planned';
  if not found then raise exception 'Only planned (not yet issued) orders can be cancelled.'; end if;
end $$;

create or replace function production_report(p_start date, p_end date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform _require(array['production','warehouse','cashier']);
  with c as (select w.*, i.name item_name from production_orders w join items i on i.id = w.item_id
             where w.status = 'completed' and w.completed_at >= p_start and w.completed_at < p_end + 1)
  select jsonb_build_object(
    'orders_completed', count(*),
    'units_started', coalesce(sum(qty_planned), 0),
    'units_good', coalesce(sum(qty_good), 0),
    'units_rework', coalesce(sum(qty_rework), 0),
    'units_scrap', coalesce(sum(qty_scrap), 0),
    'yield_pct', round(100 * sum(qty_good + qty_rework) / nullif(sum(qty_planned), 0), 2),
    'first_pass_yield_pct', round(100 * sum(qty_good) / nullif(sum(qty_planned), 0), 2),
    'scrap_rate_pct', round(100 * sum(qty_scrap) / nullif(sum(qty_planned), 0), 2),
    'avg_cycle_hours', round(avg(extract(epoch from completed_at - started_at) / 3600)::numeric, 1),
    'on_time_pct', round(100 * avg(case when completed_at <= due_at then 1.0 else 0.0 end), 1),
    'avg_unit_cost', round(sum(material_cost) / nullif(sum(qty_good + qty_rework), 0), 4),
    'scrap_cost', round(sum(material_cost * qty_scrap / nullif(qty_planned, 0)), 2),
    'by_item', (select coalesce(jsonb_agg(x order by x->>'item'), '[]') from (
        select jsonb_build_object('item', item_name, 'orders', count(*), 'started', sum(qty_planned), 'good', sum(qty_good),
          'rework', sum(qty_rework), 'scrap', sum(qty_scrap),
          'yield_pct', round(100 * sum(qty_good + qty_rework) / sum(qty_planned), 2),
          'scrap_rate_pct', round(100 * sum(qty_scrap) / sum(qty_planned), 2),
          'avg_cycle_hours', round(avg(extract(epoch from completed_at - started_at) / 3600)::numeric, 1),
          'on_time_pct', round(100 * avg(case when completed_at <= due_at then 1.0 else 0.0 end), 1),
          'unit_cost', round(sum(material_cost) / nullif(sum(qty_good + qty_rework), 0), 4)) x
        from c group by item_name) s),
    'scrap_by_reason', (select coalesce(jsonb_agg(jsonb_build_object('reason', coalesce(r.label, c2.scrap_reason), 'units', c2.u) order by c2.u desc), '[]')
        from (select scrap_reason, sum(qty_scrap) u from c where qty_scrap > 0 group by 1) c2 left join reason_codes r on r.code = c2.scrap_reason))
  into v from c;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 11. MRP: explode open sales orders through the BOM, net against on-hand + open supply, 4 weekly buckets
-- ---------------------------------------------------------------------
-- p_net_parents = false : rubric method — sales-order parent quantities are exploded straight into components
-- p_net_parents = true  : full multi-level MRP — finished-goods stock and open production orders are netted first
-- p_lot = 'LFL' (lot-for-lot) or 'EOQ' (planned orders rounded up to at least the EOQ)
create or replace function mrp_plan(p_net_parents boolean default false, p_lot text default 'LFL')
returns table (item_id int, barcode text, item_name text, item_type text, uom text, llc int, lead_time_days int,
  supplier_id int, supplier_name text, on_hand numeric, eoq numeric, week int, week_start date,
  gross numeric, scheduled_receipts numeric, projected numeric, net_req numeric, planned_qty numeric, order_by date)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_start date := current_date; r record; w int; v_proj numeric; v_net numeric; v_plan numeric; g numeric; s numeric;
        v_rel int; v_made boolean;
begin
  perform _require(array['production','warehouse','cashier']);
  drop table if exists _mrp;
  create temp table _mrp (item_id int, week int, gross numeric default 0, sr numeric default 0, proj numeric,
                          net numeric default 0, planned numeric default 0, order_by date, primary key (item_id, week)) on commit drop;
  drop table if exists _mrp_item;
  create temp table _mrp_item on commit drop as
  with recursive tree (item_id, lvl) as (
    select i.id, 0 from items i where i.is_active
    union all
    select b.component_item_id, t.lvl + 1 from bom b join tree t on b.parent_item_id = t.item_id where t.lvl < 6)
  select t.item_id, max(t.lvl) llc,
         coalesce((select sum(v.qty_on_hand) from inventory v where v.item_id = t.item_id), 0) oh,
         coalesce(lead_time_of(t.item_id), 0) lt,
         exists (select 1 from bom b where b.parent_item_id = t.item_id) made,
         coalesce((select ceil(p.eoq) from v_item_planning p where p.item_id = t.item_id), 0) eoq
  from tree t group by t.item_id;

  insert into _mrp (item_id, week) select m.item_id, gs from _mrp_item m cross join generate_series(1, 4) gs;

  -- independent demand: unshipped quantity on open sales orders, bucketed by requested date (past-due -> week 1)
  update _mrp m set gross = m.gross + d.q
  from (select l.item_id, least(4, greatest(1, ((coalesce(o.requested_date, v_start) - v_start) / 7) + 1)) wk, sum(l.qty - l.qty_fulfilled) q
        from sales_order_lines l join sales_orders o on o.id = l.so_id
        where o.status in ('placed','backordered') and coalesce(o.requested_date, v_start) < v_start + 28
        group by 1, 2) d
  where m.item_id = d.item_id and m.week = d.wk;

  -- scheduled receipts: open PO lines by expected date; open production orders by due date
  update _mrp m set sr = m.sr + d.q
  from (select pl.item_id, least(4, greatest(1, ((p.expected_date - v_start) / 7) + 1)) wk, sum(pl.qty_ordered - pl.qty_received) q
        from po_lines pl join purchase_orders p on p.id = pl.po_id
        where p.status in ('sent','partial') and p.expected_date < v_start + 28 group by 1, 2
        union all
        select wo.item_id, least(4, greatest(1, ((coalesce(wo.due_at::date, v_start) - v_start) / 7) + 1)), sum(wo.qty_planned)
        from production_orders wo where wo.status in ('planned','in_progress') and coalesce(wo.due_at::date, v_start) < v_start + 28 group by 1, 2) d
  where m.item_id = d.item_id and m.week = d.wk;

  for r in select mi.* from _mrp_item mi order by mi.llc, mi.item_id loop
    v_proj := r.oh;
    for w in 1..4 loop
      select x.gross, x.sr into g, s from _mrp x where x.item_id = r.item_id and x.week = w;
      if r.made and not p_net_parents then
        v_net := g; v_plan := g; v_proj := null;                        -- explode gross, no netting at parent level
      else
        v_proj := v_proj + s - g;
        if v_proj < 0 then
          v_net := -v_proj;
          v_plan := case when p_lot = 'EOQ' and not r.made then greatest(v_net, r.eoq) else v_net end;
          v_proj := v_proj + v_plan;
        else
          v_net := 0; v_plan := 0;
        end if;
      end if;
      update _mrp x set proj = v_proj, net = v_net, planned = v_plan,
             order_by = case when v_plan > 0 then (v_start + 7 * (w - 1)) - r.lt end
      where x.item_id = r.item_id and x.week = w;
      if v_plan > 0 and r.made then
        v_rel := greatest(1, w - floor(r.lt / 7.0)::int);   -- release in the bucket that contains (need date - lead time)
        update _mrp c set gross = c.gross + v_plan * b.qty_per
        from bom b where b.parent_item_id = r.item_id and c.item_id = b.component_item_id and c.week = v_rel;
      end if;
    end loop;
  end loop;

  return query
  select i.id, i.barcode, i.name, i.item_type, i.uom, mi.llc, mi.lt, i.supplier_id, sp.name, mi.oh, mi.eoq::numeric,
         m.week, v_start + 7 * (m.week - 1), round(m.gross, 4), round(m.sr, 4), round(m.proj, 4), round(m.net, 4),
         case when mi.made then round(m.planned, 4) else ceil(m.planned) end, m.order_by
  from _mrp m join _mrp_item mi on mi.item_id = m.item_id join items i on i.id = m.item_id left join suppliers sp on sp.id = i.supplier_id
  order by mi.llc, i.name, m.week;
end $$;

-- ---------------------------------------------------------------------
-- 12. Financials & reports
-- ---------------------------------------------------------------------
create or replace function pnl(p_start date, p_end date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb; rev numeric; disc numeric; ret numeric; cogs numeric; adj numeric; tax numeric;
begin
  perform _require(array[]::text[]);
  select coalesce(sum(amount) filter (where account = 'revenue'), 0), coalesce(sum(amount) filter (where account = 'discounts'), 0),
         coalesce(sum(amount) filter (where account = 'returns'), 0), coalesce(sum(amount) filter (where account = 'cogs'), 0),
         coalesce(sum(amount) filter (where account = 'inventory_adjustment'), 0), coalesce(sum(amount) filter (where account = 'sales_tax'), 0)
  into rev, disc, ret, cogs, adj, tax
  from fin_entries where entry_date >= p_start and entry_date < p_end + 1;
  v := jsonb_build_object('gross_sales', round(rev, 2), 'discounts', round(disc, 2), 'returns', round(ret, 2),
    'net_sales', round(rev - disc - ret, 2), 'cogs', round(cogs, 2), 'gross_margin', round(rev - disc - ret - cogs, 2),
    'gross_margin_pct', round(100 * (rev - disc - ret - cogs) / nullif(rev - disc - ret, 0), 2),
    'inventory_adjustments', round(adj, 2), 'margin_after_adjustments', round(rev - disc - ret - cogs - adj, 2),
    'sales_tax_collected', round(tax, 2),
    'by_month', (select coalesce(jsonb_agg(x order by x->>'month'), '[]') from (
        select jsonb_build_object('month', to_char(date_trunc('month', entry_date), 'YYYY-MM'),
          'net_sales', round(sum(case account when 'revenue' then amount when 'discounts' then -amount when 'returns' then -amount else 0 end), 2),
          'cogs', round(sum(amount) filter (where account = 'cogs'), 2)) x
        from fin_entries where entry_date >= p_start and entry_date < p_end + 1 group by date_trunc('month', entry_date)) m),
    'by_item', (select coalesce(jsonb_agg(x order by (x->>'net_sales')::numeric desc), '[]') from (
        select jsonb_build_object('item', i.name,
          'net_sales', round(sum(case f.account when 'revenue' then f.amount when 'discounts' then -f.amount when 'returns' then -f.amount else 0 end), 2),
          'cogs', round(coalesce(sum(f.amount) filter (where f.account = 'cogs'), 0), 2)) x
        from fin_entries f join items i on i.id = f.item_id
        where f.entry_date >= p_start and f.entry_date < p_end + 1 and f.account in ('revenue','discounts','returns','cogs')
        group by i.name) t));
  return v;
end $$;

create or replace function inventory_turnover(p_start date, p_end date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_cogs numeric; v_days int := greatest(p_end - p_start + 1, 1); v_inv numeric; v_fg numeric;
begin
  perform _require(array['warehouse','production','cashier']);
  select coalesce(sum(amount), 0) into v_cogs from fin_entries where account = 'cogs' and entry_date >= p_start and entry_date < p_end + 1;
  select coalesce(sum(qty_on_hand * avg_cost), 0) into v_inv from inventory;
  select coalesce(sum(v.qty_on_hand * v.avg_cost), 0) into v_fg from inventory v join items i on i.id = v.item_id where i.item_type <> 'component';
  return jsonb_build_object('cogs', round(v_cogs, 2), 'days', v_days, 'annualized_cogs', round(v_cogs * 365 / v_days, 2),
    'inventory_value', round(v_inv, 2), 'fg_value', round(v_fg, 2), 'component_value', round(v_inv - v_fg, 2),
    'turnover', round(v_cogs * 365 / v_days / nullif(v_inv, 0), 2),
    'days_on_hand', round(365 / nullif(v_cogs * 365 / v_days / nullif(v_inv, 0), 0), 1),
    'by_item', (select coalesce(jsonb_agg(x order by (x->>'turnover')::numeric desc nulls last), '[]') from (
       select jsonb_build_object('item', i.name, 'value', round(sum(v.qty_on_hand * v.avg_cost), 2),
         'cogs', round(coalesce(c.cogs, 0), 2),
         'turnover', round(coalesce(c.cogs, 0) * 365 / v_days / nullif(sum(v.qty_on_hand * v.avg_cost), 0), 2)) x
       from items i join inventory v on v.item_id = i.id
       left join (select item_id, sum(amount) cogs from fin_entries where account = 'cogs' and entry_date >= p_start and entry_date < p_end + 1 group by 1) c
         on c.item_id = i.id
       where i.item_type <> 'component' group by i.name, c.cogs) t));
end $$;

create or replace function sales_summary(p_start date, p_end date, p_location int default null)
returns table (day date, orders bigint, units numeric, net_sales numeric, cogs numeric)
language sql stable security definer set search_path = public as $$
  select s.order_date::date, count(distinct s.id), sum(l.qty_fulfilled),
         round(sum(l.qty_fulfilled * l.unit_price * (1 - s.discount_pct / 100)), 2), round(sum(l.cogs_amount), 2)
  from sales_orders s join sales_order_lines l on l.so_id = s.id
  where s.status <> 'cancelled' and s.order_date >= p_start and s.order_date < p_end + 1 and l.qty_fulfilled > 0
    and (p_location is null or s.location_id = p_location) and is_staff()
  group by 1 order by 1
$$;

create or replace function top_sellers(p_start date, p_end date, p_limit int default 10)
returns table (item_id int, item_name text, units numeric, net_sales numeric, cogs numeric, margin_pct numeric)
language sql stable security definer set search_path = public as $$
  select i.id, i.name, sum(l.qty_fulfilled - l.qty_returned),
         round(sum((l.qty_fulfilled - l.qty_returned) * l.unit_price * (1 - s.discount_pct / 100)), 2),
         round(sum(l.cogs_amount * (l.qty_fulfilled - l.qty_returned) / nullif(l.qty_fulfilled, 0)), 2),
         round(100 * (1 - sum(l.cogs_amount * (l.qty_fulfilled - l.qty_returned) / nullif(l.qty_fulfilled, 0))
                    / nullif(sum((l.qty_fulfilled - l.qty_returned) * l.unit_price * (1 - s.discount_pct / 100)), 0)), 1)
  from sales_orders s join sales_order_lines l on l.so_id = s.id join items i on i.id = l.item_id
  where s.status <> 'cancelled' and s.order_date >= p_start and s.order_date < p_end + 1 and l.qty_fulfilled > 0 and is_staff()
  group by i.id, i.name order by 4 desc limit p_limit
$$;

create or replace function sales_by_customer(p_start date, p_end date)
returns table (customer text, orders bigint, units numeric, net_sales numeric)
language sql stable security definer set search_path = public as $$
  select coalesce(c.name, 'Walk-in (POS)'), count(distinct s.id), sum(l.qty_fulfilled),
         round(sum(l.qty_fulfilled * l.unit_price * (1 - s.discount_pct / 100)), 2)
  from sales_orders s join sales_order_lines l on l.so_id = s.id left join customers c on c.id = s.customer_id
  where s.status <> 'cancelled' and s.order_date >= p_start and s.order_date < p_end + 1 and is_staff()
  group by 1 order by 4 desc
$$;

-- Zero-filled daily unit sales for one item (or all finished goods), for charts and forecasting.
create or replace function daily_item_sales(p_item int default null, p_days int default 210)
returns table (day date, units numeric)
language sql stable security definer set search_path = public as $$
  select d::date, coalesce(sum(l.qty_fulfilled), 0)
  from generate_series(current_date - p_days, current_date, interval '1 day') d
  left join sales_orders s on s.order_date::date = d::date and s.status <> 'cancelled'
  left join sales_order_lines l on l.so_id = s.id and (p_item is null or l.item_id = p_item)
  where is_staff()
  group by d order by d
$$;

create or replace function dashboard_kpis()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform _require(array['cashier','warehouse','production']);
  with t as (select coalesce(sum(case account when 'revenue' then amount when 'discounts' then -amount when 'returns' then -amount end), 0) ns,
                    coalesce(sum(amount) filter (where account = 'cogs'), 0) cg
             from fin_entries where entry_date >= current_date),
       y as (select coalesce(sum(case account when 'revenue' then amount when 'discounts' then -amount when 'returns' then -amount end), 0) ns
             from fin_entries where entry_date >= current_date - 7 and entry_date < current_date - 6),
       m30 as (select coalesce(sum(case account when 'revenue' then amount when 'discounts' then -amount when 'returns' then -amount end), 0) ns,
                      coalesce(sum(amount) filter (where account = 'cogs'), 0) cg
               from fin_entries where entry_date >= current_date - 30)
  select jsonb_build_object(
    'today_sales', round(t.ns, 2), 'same_day_last_week', round(y.ns, 2),
    'today_orders', (select count(*) from sales_orders where order_date >= current_date and status <> 'cancelled'),
    'today_margin_pct', round(100 * (t.ns - t.cg) / nullif(t.ns, 0), 1),
    'sales_30d', round(m30.ns, 2), 'margin_30d_pct', round(100 * (m30.ns - m30.cg) / nullif(m30.ns, 0), 1),
    'stockouts', (select count(*) from v_inventory where item_type <> 'component' and loc_type = 'warehouse' and on_hand <= 0),
    'below_rop', (select count(*) from v_item_planning where below_rop),
    'late_pos', (select count(*) from purchase_orders where status in ('sent','partial') and expected_date < current_date),
    'open_sos', (select count(*) from sales_orders where status in ('placed','backordered')),
    'backorders', (select count(*) from sales_orders where status = 'backordered'),
    'wip_orders', (select count(*) from production_orders where status = 'in_progress'),
    'inventory_value', (select round(sum(qty_on_hand * avg_cost), 2) from inventory),
    'quarantine_value', (select round(sum(qty_quarantine * avg_cost), 2) from inventory),
    'ap_overdue', (select coalesce(sum(amount - amount_paid), 0) from supplier_invoices where status = 'open' and due_date < current_date),
    'ap_due_7d', (select coalesce(sum(amount - amount_paid), 0) from supplier_invoices where status = 'open' and due_date between current_date and current_date + 7),
    'alerts', (select coalesce(jsonb_agg(a order by (a->>'sev')::int, a->>'msg'), '[]') from (
        select jsonb_build_object('sev', 1, 'type', 'Stockout', 'msg', item_name || ' is out of stock at ' || location_name ||
               coalesce(' · back ' || to_char(est_date, 'Mon DD') || ' (' || est_source || ')', ''), 'link', 'inventory.html') a
          from v_inventory where item_type <> 'component' and loc_type = 'warehouse' and on_hand <= 0
        union all
        select jsonb_build_object('sev', 1, 'type', 'Late PO', 'msg', po_number || ' from ' || supplier_name || ' was due ' || to_char(expected_date, 'Mon DD')
               || ' (' || (current_date - expected_date) || ' days late)', 'link', 'purchasing.html')
          from v_po_summary where is_late_open
        union all
        select jsonb_build_object('sev', 2, 'type', 'Reorder', 'msg', name || ' is below its reorder point — order ' || suggested_qty || ' ' || uom
               || ' by ' || to_char(order_by_date, 'Mon DD'), 'link', 'planning.html')
          from v_item_planning where below_rop
        union all
        select jsonb_build_object('sev', 2, 'type', 'Supplier', 'msg', name || ' is rated REPLACE (on-time ' || on_time_pct || '%, fill ' || fill_rate_pct || '%)', 'link', 'suppliers.html')
          from v_supplier_scorecard where rating = 'Replace'
        union all
        select jsonb_build_object('sev', 2, 'type', 'Payables', 'msg', s.name || ' invoice ' || i.invoice_number || ' for $' || to_char(i.amount - i.amount_paid, 'FM999,999,990.00')
               || ' was due ' || to_char(i.due_date, 'Mon DD'), 'link', 'suppliers.html')
          from supplier_invoices i join suppliers s on s.id = i.supplier_id where i.status = 'open' and i.due_date < current_date
        union all
        select jsonb_build_object('sev', 3, 'type', 'Quality', 'msg', i.name || ': ' || round(v.qty_quarantine) || ' ' || i.uom || ' on quality hold at ' || l.name, 'link', 'inventory.html')
          from inventory v join items i on i.id = v.item_id join locations l on l.id = v.location_id where v.qty_quarantine > 0
      ) q)
  ) into v from t, y, m30;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 13. Customer portal
-- ---------------------------------------------------------------------
drop function if exists portal_catalog();
create or replace function portal_catalog(p_secret boolean default false)
returns table (item_id int, barcode text, name text, item_type text, price numeric, description text,
               location_id int, location_name text, available numeric, est_date date)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null and session_user = 'authenticator' then raise exception 'Please sign in.'; end if;
  return query
  select v.item_id, v.barcode, v.item_name, v.item_type, v.price, i.description, v.location_id, v.location_name,
         greatest(floor(v.available), 0), v.est_date
  from v_inventory v join items i on i.id = v.item_id
  where v.item_type in ('finished','kit') and i.is_secret = coalesce(p_secret, false)
  order by v.item_name, v.location_name;
end $$;

create or replace function portal_place_order(p_location int, p_pickup date, p_lines jsonb, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cust int := my_customer_id();
begin
  if v_cust is null then raise exception 'Only customer accounts can place portal orders.'; end if;
  if p_pickup < current_date then raise exception 'Pickup date cannot be in the past.'; end if;
  return _create_so('PORTAL', v_cust, p_location, p_pickup, p_lines, coalesce(p_notes, 'Customer pickup order'),
                    (select default_discount_pct from customers where id = v_cust));
end $$;

create or replace function portal_my_orders()
returns table (so_id bigint, so_number text, status text, order_date timestamptz, requested_date date, location_name text,
               total numeric, lines jsonb)
language sql stable security definer set search_path = public as $$
  select s.id, s.so_number, s.status, s.order_date, s.requested_date, l.name, s.total,
         (select jsonb_agg(jsonb_build_object('item', i.name, 'qty', ln.qty, 'fulfilled', ln.qty_fulfilled, 'price', ln.unit_price) order by ln.id)
            from sales_order_lines ln join items i on i.id = ln.item_id where ln.so_id = s.id)
  from sales_orders s join locations l on l.id = s.location_id
  where s.customer_id = my_customer_id() and s.channel <> 'HISTORY'
  order by s.order_date desc limit 50
$$;

-- ---------------------------------------------------------------------
-- 14. Settings & item maintenance (manager)
-- ---------------------------------------------------------------------
create or replace function update_setting(p_key text, p_value numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _require(array[]::text[]);
  if p_value is null or p_value < 0 then raise exception 'Value must be zero or more.'; end if;
  update settings set value = p_value where key = p_key;
  if not found then raise exception 'Unknown setting %', p_key; end if;
end $$;

create or replace function update_item(p_id int, p_price numeric, p_std_cost numeric, p_lead_time int, p_supplier int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform _require(array[]::text[]);
  update items set price = coalesce(p_price, price), std_cost = coalesce(p_std_cost, std_cost),
         lead_time_days = coalesce(p_lead_time, lead_time_days), supplier_id = p_supplier where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- 15. Deterministic sales-history generator (used by seed.sql and the "extend history" button)
-- Every value is a pure function of the date + customer + item, so re-running gives identical data.
-- ---------------------------------------------------------------------
create or replace function gen_sales_history(p_from date, p_to date) returns int
language plpgsql security definer set search_path = public as $$
declare
  d date; c record; f record; v_so bigint; v_total numeric; v_qty numeric; v_n int := 0;
  v_season numeric; v_trend numeric; v_dow numeric; v_sub numeric; v_cogs numeric; v_num text; v_at timestamptz;
  v_dowf numeric[] := array[0.45, 1.20, 1.10, 1.00, 1.10, 1.25, 0.70];   -- Sun..Sat
begin
  perform _require(array[]::text[]);
  for d in select generate_series(p_from, p_to, interval '1 day')::date loop
    v_season := 1 + 0.32 * cos(2 * pi() * (extract(doy from d) - 196) / 365.0);    -- summer peak mid-July
    v_trend  := 1 + 0.0016 * (d - date '2026-05-01');                              -- ~+0.16%/day growth
    v_dow    := v_dowf[extract(dow from d)::int + 1];
    for c in
      select cu.*, pr.w, pr.p, pr.tilt from customers cu join (values
        ('Walmart', 0.22, 0.80, '{}'::jsonb), ('Amazon', 0.20, 0.90, '{}'), ('Costco', 0.14, 0.45, '{"12350":3}'),
        ('Target', 0.12, 0.60, '{}'), ('Kroger', 0.09, 0.50, '{}'),
        ('Whole Foods', 0.06, 0.40, '{"12347":1.8,"12348":2.0,"12349":0.8}'),
        ('7-Eleven', 0.06, 0.55, '{"12349":1.2,"12346":1.3,"12348":0.5}'),
        ('Circle K', 0.05, 0.50, '{"12349":1.2,"12346":1.3,"12348":0.5}'),
        ('Smith''s', 0.03, 0.30, '{}'), ('Maverik', 0.03, 0.35, '{"12345":1.2}')) pr(nm, w, p, tilt) on pr.nm = cu.name
      order by cu.id
    loop
      continue when _rand(d::text || c.name || 'order') >= c.p * least(v_dow, 1.15);
      if exists (select 1 from sales_orders where so_number = 'H-' || to_char(d, 'YYMMDD') || '-' || c.id) then continue; end if;
      v_total := 1400 * c.w * v_season * v_trend * v_dow / (c.p * least(v_dow, 1.15)) * (0.80 + 0.40 * _rand(d::text || c.name || 'size'));
      v_num := 'H-' || to_char(d, 'YYMMDD') || '-' || c.id;
      v_at := least(d + interval '7 hours' + (_rand(d::text || c.name || 'time') * interval '10 hours'), now() - interval '1 minute');
      insert into sales_orders (so_number, channel, customer_id, location_id, status, order_date, requested_date, fulfilled_at, closed_at, discount_pct, tax_rate)
      values (v_num, 'HISTORY', c.id, c.home_location_id, 'closed', v_at, d, v_at, v_at, c.default_discount_pct, 0)
      returning id into v_so;
      v_sub := 0; v_cogs := 0;
      for f in select i.id, i.name, i.barcode, i.price, i.std_cost, i.item_type,
                      case i.barcode when '12349' then 0.29 when '12345' then 0.27 when '12347' then 0.18 when '12346' then 0.17
                                  when '12348' then 0.09 else 0.04 end fw
               from items i where i.item_type in ('finished','kit') and not i.is_secret and i.barcode between '12345' and '12350' order by i.id loop
        v_qty := v_total * f.fw * coalesce((c.tilt ->> f.barcode)::numeric, 1) * (0.85 + 0.30 * _rand(d::text || c.name || f.name));
        if f.item_type = 'kit' then v_qty := round(v_qty / 12); else v_qty := round(v_qty / 6) * 6; end if;
        continue when v_qty <= 0;
        insert into sales_order_lines (so_id, item_id, qty, unit_price, qty_fulfilled, cogs_amount)
        values (v_so, f.id, v_qty, f.price, v_qty, round(v_qty * f.std_cost, 4));
        perform _fin('revenue', v_qty * f.price, 'SO', v_so, f.id, c.home_location_id, v_num, v_at);
        perform _fin('discounts', round(v_qty * f.price * c.default_discount_pct / 100, 2), 'SO', v_so, f.id, c.home_location_id, v_num, v_at);
        perform _fin('cogs', v_qty * f.std_cost, 'SO', v_so, f.id, c.home_location_id, v_num, v_at);
        v_sub := v_sub + v_qty * f.price; v_cogs := v_cogs + v_qty * f.std_cost;
      end loop;
      update sales_orders set subtotal = round(v_sub, 2), discount_amt = round(v_sub * discount_pct / 100, 2),
             total = round(v_sub, 2) - round(v_sub * discount_pct / 100, 2) where id = v_so;
      v_n := v_n + 1;
    end loop;
  end loop;
  return v_n;
end $$;

-- Tops the history up to yesterday (handy the night before the demo). Idempotent.
create or replace function extend_sales_history() returns int
language plpgsql security definer set search_path = public as $$
declare v_last date;
begin
  perform _require(array[]::text[]);
  select max(order_date)::date into v_last from sales_orders where channel = 'HISTORY';
  if v_last is null or v_last >= current_date then return 0; end if;
  return gen_sales_history(v_last + 1, current_date);
end $$;

-- ---------------------------------------------------------------------
-- 16. Grants: API users may call only the public RPCs below
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on function app_role(), is_staff(), my_customer_id(), my_profile(), get_setting(text), lead_time_of(int),
  est_available(int, int), _z(numeric), v_disp_bucket(text),
  pos_checkout(int, jsonb, numeric, int, text), create_sales_order(int, int, date, jsonb, text, numeric),
  fulfill_sales_order(bigint), close_sales_order(bigint), cancel_sales_order(bigint),
  process_return(bigint, int, jsonb, jsonb, text), transfer_inventory(int, int, int, numeric, text),
  adjust_inventory(int, int, text, numeric, text, text), quarantine_action(int, int, text, numeric, text),
  upsert_supplier(jsonb), create_purchase_order(int, int, jsonb, date, text, text), create_po_from_suggestion(int, numeric, int),
  receive_po(bigint, int, jsonb, date), close_po(bigint), pay_invoice(bigint),
  create_production_order(int, int, numeric, timestamptz, text), issue_production_order(bigint),
  complete_production_order(bigint, numeric, numeric, numeric, text, text, timestamptz), cancel_production_order(bigint),
  production_report(date, date), mrp_plan(boolean, text), pnl(date, date), inventory_turnover(date, date),
  sales_summary(date, date, int), top_sellers(date, date, int), sales_by_customer(date, date), daily_item_sales(int, int),
  dashboard_kpis(), portal_catalog(boolean), portal_place_order(int, date, jsonb, text), portal_my_orders(),
  update_setting(text, numeric), update_item(int, numeric, numeric, int, int), extend_sales_history()
to authenticated;
do $$
declare v text;
begin
  foreach v in array array['v_item_usage','v_item_planning','v_inventory','v_po_summary','v_supplier_scorecard','v_sales_orders',
    'v_so_lines','v_txns','v_production','v_returns','v_invoices','v_po_lines','v_bom']
  loop
    execute format('revoke all on %I from anon', v);
    execute format('grant select on %I to authenticated', v);
  end loop;
end $$;
-- internal helpers (_post_inv, _fin, _create_so, _require, gen_sales_history, sync_profiles, handle_new_user) stay private

-- ---------------------------------------------------------------------
-- 17. Realtime: broadcast changes so every open screen refreshes
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['inventory','sales_orders','purchase_orders','production_orders','returns','supplier_invoices','settings','suppliers']
    loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

select sync_profiles();
