-- MFGNOVA part 8: per-customer customization (which tabs each customer's modules show) + your private notes.
create or replace function admin_get_features(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin perform admin_check(); return coalesce((select features from organisations where id = p_org), '{}'::jsonb); end $$;

create or replace function admin_set_features(p_org uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin perform admin_check();
  update organisations set features = coalesce(p, '{}'::jsonb) where id = p_org;
  insert into audit_log(user_id, org_id, action, detail) values (auth.uid(), p_org, 'features', p);
end $$;
revoke all on function admin_get_features(uuid), admin_set_features(uuid, jsonb) from public, anon;
grant execute on function admin_get_features(uuid), admin_set_features(uuid, jsonb) to authenticated;

-- company details (name, address, UPI/bank) so a shop owner can pay and print their MFGNOVA bill
create or replace function my_company() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me members%rowtype; v jsonb;
begin
  select * into me from members where user_id = auth.uid() and active;
  if not found or me.role <> 'owner' then raise exception 'owner only'; end if;
  select value into v from app_settings where key = 'company';
  return coalesce(v, '{}'::jsonb) - 'admin_email';
end $$;
revoke all on function my_company() from public, anon;
grant execute on function my_company() to authenticated;
