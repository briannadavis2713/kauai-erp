-- =====================================================================
-- Kauai Energy mini-ERP  ·  users.sql  (OPTIONAL shortcut, run last)
-- Creates the 14 demo logins directly in Supabase Auth with one shared password,
-- already email-confirmed. Roles are applied from user_role_map by the trigger.
--
-- >>> CHANGE THE PASSWORD BELOW before running (the repo is public). <<<
--
-- If this script errors on your Supabase version, create the users by hand instead:
-- Authentication > Users > Add user > Create new user (tick "Auto Confirm User"),
-- using the emails in user_role_map, then run:  select sync_profiles();
-- =====================================================================
set search_path = public, extensions, auth;

do $$
declare
  v_password text := 'ChangeMe-Kauai2026!';   -- <<< change me
  r record; v_id uuid;
begin
  for r in select email from public.user_role_map loop
    if exists (select 1 from auth.users where lower(email) = lower(r.email)) then continue; end if;
    v_id := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', r.email,
            crypt(v_password, gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_id, v_id::text,
            jsonb_build_object('sub', v_id::text, 'email', r.email, 'email_verified', true),
            'email', now(), now(), now());
  end loop;
end $$;

select public.sync_profiles() as profiles_linked;
select p.email, p.role, c.name as customer from public.profiles p left join public.customers c on c.id = p.customer_id order by p.role, p.email;
