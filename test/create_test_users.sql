-- LOCAL ONLY: create stub auth users for every mapped email (trigger creates profiles)
insert into auth.users (email) select email from user_role_map on conflict (email) do nothing;
select sync_profiles();
