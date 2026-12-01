-- =====================================================================
-- Kauai Energy mini-ERP  ·  schema.sql
-- Run order in the Supabase SQL Editor:  schema.sql -> functions.sql -> seed.sql -> users.sql
-- Re-running this file DROPS and recreates every app table (all data is reset).
-- =====================================================================
create extension if not exists pgcrypto;

-- Business day = Mountain Time (so "today" in reports matches the clock in class, not UTC)
do $$ begin execute format('alter database %I set timezone to %L', current_database(), 'America/Denver'); end $$;
set timezone = 'America/Denver';

drop table if exists fin_entries, return_lines, returns, supplier_invoices, po_receipts, po_lines,
  purchase_orders, production_orders, sales_order_lines, sales_orders, inventory_txns, inventory,
  bom, items, profiles, user_role_map, customers, suppliers, locations, settings, reason_codes cascade;
drop sequence if exists seq_pos, seq_so, seq_po, seq_wo, seq_rma, seq_inv cascade;

create sequence seq_pos start 100001;
create sequence seq_so  start 50001;
create sequence seq_po  start 7001;
create sequence seq_wo  start 3001;
create sequence seq_rma start 901;
create sequence seq_inv start 40001;

-- ---------- Master data ----------
create table settings (
  key   text primary key,
  value numeric not null,
  label text not null,
  unit  text,
  help  text,
  sort  int default 0
);

create table reason_codes (
  code     text primary key,
  category text not null check (category in ('adjustment','return','scrap','rework')),
  label    text not null
);

create table locations (
  id       serial primary key,
  code     text unique not null,
  name     text not null,
  city     text,
  state    text,
  loc_type text not null check (loc_type in ('plant','warehouse'))
);

create table suppliers (
  id                 serial primary key,
  name               text unique not null,
  category           text,
  contact_name       text,
  email              text,
  phone              text,
  address            text,
  lead_time_days     int  not null check (lead_time_days >= 0),
  payment_terms_days int  not null default 30 check (payment_terms_days >= 0),
  active             boolean not null default true,
  created_at         timestamptz not null default now()
);

create table items (
  id             serial primary key,
  barcode        text unique not null,
  name           text not null,
  item_type      text not null check (item_type in ('finished','kit','component')),
  category       text,
  uom            text not null default 'ea',
  price          numeric(12,2) not null default 0,
  std_cost       numeric(14,6) not null default 0,   -- standard / last purchase cost
  lead_time_days int not null default 0,              -- production lead time (made items); purchased items use supplier lead time
  supplier_id    int references suppliers,
  is_active      boolean not null default true,
  is_secret      boolean not null default false,   -- secret-menu items (hidden from the normal customer catalog)
  description    text
);

create table bom (
  id                serial primary key,
  parent_item_id    int not null references items on delete cascade,
  component_item_id int not null references items,
  qty_per           numeric(14,6) not null check (qty_per > 0),
  unique (parent_item_id, component_item_id),
  check (parent_item_id <> component_item_id)
);

create table customers (
  id                   serial primary key,
  name                 text unique not null,
  segment              text,
  contact_name         text,
  email                text,
  phone                text,
  home_location_id     int references locations,
  default_discount_pct numeric(5,2) not null default 0
);

-- ---------- Users / roles ----------
create table user_role_map (               -- email -> role, applied automatically when the auth user is created
  email               text primary key,
  role                text not null check (role in ('manager','cashier','warehouse','production','customer')),
  full_name           text,
  customer_id         int references customers,
  default_location_id int references locations
);

create table profiles (
  user_id             uuid primary key references auth.users on delete cascade,
  email               text,
  full_name           text,
  role                text not null check (role in ('manager','cashier','warehouse','production','customer')),
  customer_id         int references customers,
  default_location_id int references locations
);

-- ---------- Inventory ----------
create table inventory (
  item_id        int references items on delete cascade,
  location_id    int references locations,
  qty_on_hand    numeric(14,4) not null default 0 check (qty_on_hand >= 0),
  qty_quarantine numeric(14,4) not null default 0 check (qty_quarantine >= 0),
  avg_cost       numeric(14,6) not null default 0,      -- weighted average cost
  updated_at     timestamptz not null default now(),
  primary key (item_id, location_id)
);

create table inventory_txns (
  id          bigserial primary key,
  created_at  timestamptz not null default now(),
  item_id     int not null references items,
  location_id int not null references locations,
  txn_type    text not null,     -- OPENING, SALE, RETURN, EXCHANGE_OUT, PO_RECEIPT, TRANSFER_IN/OUT, ADJUST, PROD_ISSUE, PROD_RECEIPT, QUARANTINE_IN/OUT, SCRAP
  bucket      text not null default 'onhand' check (bucket in ('onhand','quarantine')),
  qty         numeric(14,4) not null,
  unit_cost   numeric(14,6) not null default 0,
  reason_code text,
  ref_type    text,
  ref_id      bigint,
  note        text,
  user_id     uuid
);
create index on inventory_txns (item_id, location_id, created_at);
create index on inventory_txns (created_at);

-- ---------- Sales ----------
create table sales_orders (
  id             bigserial primary key,
  so_number      text unique not null,
  channel        text not null check (channel in ('POS','SO','PORTAL','HISTORY')),
  customer_id    int references customers,
  location_id    int not null references locations,
  status         text not null check (status in ('placed','backordered','fulfilled','closed','cancelled')),
  order_date     timestamptz not null default now(),
  requested_date date,
  fulfilled_at   timestamptz,
  closed_at      timestamptz,
  discount_pct   numeric(5,2) not null default 0,
  tax_rate       numeric(7,4) not null default 0,     -- percent, e.g. 8.25
  subtotal       numeric(14,2) not null default 0,
  discount_amt   numeric(14,2) not null default 0,
  tax_amt        numeric(14,2) not null default 0,
  total          numeric(14,2) not null default 0,
  payment_method text,
  notes          text,
  created_by     uuid
);
create index on sales_orders (order_date);
create index on sales_orders (status);
create index on sales_orders (customer_id);

create table sales_order_lines (
  id            bigserial primary key,
  so_id         bigint not null references sales_orders on delete cascade,
  item_id       int not null references items,
  qty           numeric(14,4) not null check (qty > 0),
  unit_price    numeric(12,2) not null,
  qty_fulfilled numeric(14,4) not null default 0,
  qty_returned  numeric(14,4) not null default 0,
  cogs_amount   numeric(14,4) not null default 0    -- weighted-average cost of the units shipped
);
create index on sales_order_lines (so_id);
create index on sales_order_lines (item_id);

create table returns (
  id              bigserial primary key,
  rma_number      text unique not null,
  so_id           bigint references sales_orders,
  customer_id     int references customers,
  location_id     int not null references locations,
  return_type     text not null check (return_type in ('return','exchange')),
  created_at      timestamptz not null default now(),
  refund_amount   numeric(14,2) not null default 0,
  exchange_amount numeric(14,2) not null default 0,
  net_amount      numeric(14,2) not null default 0,   -- + customer pays, - refund to customer
  notes           text,
  created_by      uuid
);

create table return_lines (
  id          bigserial primary key,
  return_id   bigint not null references returns on delete cascade,
  so_line_id  bigint references sales_order_lines,
  direction   text not null check (direction in ('in','out')),
  item_id     int not null references items,
  qty         numeric(14,4) not null check (qty > 0),
  unit_price  numeric(12,2) not null default 0,
  unit_cost   numeric(14,6) not null default 0,
  reason_code text,
  disposition text not null check (disposition in ('restock','quarantine','issued'))
);

-- ---------- Purchasing ----------
create table purchase_orders (
  id            bigserial primary key,
  po_number     text unique not null,
  supplier_id   int not null references suppliers,
  location_id   int not null references locations,
  status        text not null check (status in ('sent','partial','received','closed','cancelled')),
  order_date    date not null default current_date,
  expected_date date not null,
  received_date date,
  closed_at     timestamptz,
  source        text not null default 'manual',
  notes         text,
  created_by    uuid
);
create index on purchase_orders (supplier_id);
create index on purchase_orders (status);

create table po_lines (
  id           bigserial primary key,
  po_id        bigint not null references purchase_orders on delete cascade,
  item_id      int not null references items,
  qty_ordered  numeric(14,4) not null check (qty_ordered > 0),
  qty_received numeric(14,4) not null default 0,
  unit_cost    numeric(14,6) not null
);
create index on po_lines (po_id);

create table po_receipts (
  id            bigserial primary key,
  po_id         bigint not null references purchase_orders on delete cascade,
  po_line_id    bigint not null references po_lines on delete cascade,
  item_id       int not null references items,
  location_id   int not null references locations,
  qty           numeric(14,4) not null check (qty > 0),
  received_date date not null default current_date,
  created_at    timestamptz not null default now(),
  user_id       uuid
);

create table supplier_invoices (
  id             bigserial primary key,
  invoice_number text unique not null,
  supplier_id    int not null references suppliers,
  po_id          bigint references purchase_orders,
  invoice_date   date not null,
  due_date       date not null,
  amount         numeric(14,2) not null,
  amount_paid    numeric(14,2) not null default 0,
  paid_date      date,
  status         text not null check (status in ('open','paid'))
);

-- ---------- Production ----------
create table production_orders (
  id            bigserial primary key,
  wo_number     text unique not null,
  item_id       int not null references items,
  location_id   int not null references locations,
  qty_planned   numeric(14,4) not null check (qty_planned > 0),
  status        text not null check (status in ('planned','in_progress','completed','cancelled')),
  created_at    timestamptz not null default now(),
  due_at        timestamptz,
  started_at    timestamptz,
  completed_at  timestamptz,
  qty_good      numeric(14,4) not null default 0,
  qty_rework    numeric(14,4) not null default 0,
  qty_scrap     numeric(14,4) not null default 0,
  scrap_reason  text,
  rework_reason text,
  material_cost numeric(14,4) not null default 0,
  unit_cost     numeric(14,6) not null default 0,
  notes         text,
  created_by    uuid
);

-- ---------- Finance ----------
create table fin_entries (
  id          bigserial primary key,
  entry_date  timestamptz not null default now(),
  account     text not null check (account in ('revenue','discounts','returns','cogs','sales_tax','inventory_adjustment')),
  amount      numeric(14,4) not null,
  ref_type    text,
  ref_id      bigint,
  item_id     int references items,
  location_id int references locations,
  memo        text
);
create index on fin_entries (entry_date);
create index on fin_entries (account, entry_date);

-- =====================================================================
-- Row Level Security: enabled everywhere. Reads are granted by policy;
-- writes happen ONLY through SECURITY DEFINER functions in functions.sql.
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['settings','reason_codes','locations','suppliers','items','bom','customers',
    'user_role_map','profiles','inventory','inventory_txns','sales_orders','sales_order_lines','returns',
    'return_lines','purchase_orders','po_lines','po_receipts','supplier_invoices','production_orders','fin_entries']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
