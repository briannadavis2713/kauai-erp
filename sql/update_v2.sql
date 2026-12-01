-- =====================================================================
-- Kauai Energy mini-ERP  ·  update_v2.sql
-- For a database that was ALREADY set up with schema/functions/seed/users.
-- Run this file first, then re-run functions.sql. Safe to run more than once.
--   • renames Acai -> Açaí (drink, flavoring, label)
--   • adds the secret-menu drink "Choose the Wright" (+ its 2 components, BOM, launch stock)
--   • adds Dr. Wright's manager login (same password as manager@kauaienergy.test)
-- (A fresh install does not need this file: schema/functions/seed/users already include it.)
-- =====================================================================
set search_path = public, extensions;
set timezone = 'America/Denver';

alter table items add column if not exists is_secret boolean not null default false;

-- 1. Açaí spelling
update items set name = 'Açaí', description = 'Açaí berry energy drink, 12 oz' where barcode = '12345';
update items set name = 'Açaí Flavoring', description = 'Natural açaí flavor concentrate' where barcode = '20004';
update items set name = 'Label Sleeve - Açaí' where barcode = '20014';
update items set description = '3 Açaí, 3 Pineapple, 2 Banana, 2 Coconut, 2 Ocean Water' where barcode = '12350';

-- 2. Secret drink: Choose the Wright
insert into items (barcode, name, item_type, category, uom, price, std_cost, lead_time_days, supplier_id, is_secret, description)
values ('12351', 'Choose the Wright', 'finished', 'Secret menu', 'can', 4.99, 0, 2, null, true,
        'Secret menu: Lindt-inspired milk-chocolate truffle energy drink, 12 oz')
on conflict (barcode) do nothing;
insert into items (barcode, name, item_type, category, uom, price, std_cost, supplier_id, description)
select v.barcode, v.name, 'component', v.cat, v.uom, 0, v.cost, s.id, v.descr
from (values ('20022', 'Chocolate Truffle Flavoring', 'Flavor', 'L', 28.00, 'Tropic Flavor Labs', 'Milk-chocolate truffle flavor concentrate (secret menu)'),
             ('20023', 'Label Sleeve - Choose the Wright', 'Packaging', 'ea', 0.06, 'Island Pack Solutions', 'Shrink sleeve label (secret menu)')
     ) v(barcode, name, cat, uom, cost, sup, descr) join suppliers s on s.name = v.sup
on conflict (barcode) do nothing;

-- BOM = the standard can recipe + chocolate flavoring + its own label
insert into bom (parent_item_id, component_item_id, qty_per)
select (select id from items where barcode = '12351'), c.id, v.qty
from (values ('20001', 1.0), ('20002', 1.0), ('20003', 0.34), ('20009', 0.16), ('20010', 0.5), ('20011', 1.0), ('20012', 0.8),
             ('20013', 0.027), ('20021', 0.041667), ('20022', 0.008), ('20023', 1.0)) v(bc, qty)
join items c on c.barcode = v.bc
on conflict (parent_item_id, component_item_id) do nothing;

update items i set std_cost = x.c
from (select b.parent_item_id, sum(b.qty_per * c.std_cost) c from bom b join items c on c.id = b.component_item_id group by 1) x
where x.parent_item_id = i.id and i.barcode = '12351';

-- launch stock (only if this has never been stocked)
do $$
declare r record; v_drink int := (select id from items where barcode = '12351');
begin
  if not exists (select 1 from inventory_txns where item_id = v_drink) then
    for r in select id, code from locations loop
      perform _post_inv(v_drink, r.id, case when r.code = 'PHX' then 600 else 144 end, (select std_cost from items where id = v_drink),
                        'OPENING', null, 'OPEN', null, 'onhand', 'Secret menu launch stock');
    end loop;
    perform _post_inv((select id from items where barcode = '20022'), (select id from locations where code = 'PHX'), 24, 28.00, 'OPENING', null, 'OPEN', null, 'onhand', 'Secret menu launch stock');
    perform _post_inv((select id from items where barcode = '20023'), (select id from locations where code = 'PHX'), 3000, 0.06, 'OPENING', null, 'OPEN', null, 'onhand', 'Secret menu launch stock');
  end if;
end $$;

-- 3. Dr. Wright login (manager), same password hash as the existing manager account
insert into user_role_map (email, role, full_name, customer_id, default_location_id)
values ('drwright@kauaienergy.test', 'manager', 'Dr. Wright', null, (select id from locations where code = 'PHX'))
on conflict (email) do nothing;

do $$
declare v_id uuid := gen_random_uuid(); v_hash text;
begin
  if exists (select 1 from auth.users where lower(email) = 'drwright@kauaienergy.test') then return; end if;
  select encrypted_password into v_hash from auth.users where lower(email) = 'manager@kauaienergy.test';
  if v_hash is null then raise notice 'manager@kauaienergy.test not found — create drwright@kauaienergy.test in Authentication > Users instead.'; return; end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                          created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', 'drwright@kauaienergy.test', v_hash, now(),
          '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', 'drwright@kauaienergy.test', 'email_verified', true),
          'email', now(), now(), now());
end $$;

select sync_profiles() as profiles_linked;
select barcode, name, is_secret, price, round(std_cost, 4) as rolled_cost from items where barcode in ('12345', '12351', '20004', '20014', '20022', '20023') order by barcode;
