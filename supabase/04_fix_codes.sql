-- Fix: gen_random_bytes is not on the search path in Supabase. Use gen_random_uuid instead.
create or replace function admin_new_org(p_name text, p_trial_days int default 14) returns text
language plpgsql security definer set search_path = public as $$
declare oid uuid; c text;
begin
  perform admin_check();
  insert into organisations(name, paid_until) values (trim(p_name), current_date + greatest(p_trial_days, 0)) returning id into oid;
  c := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into invites(code, org_id, role) values (c, oid, 'owner');
  insert into audit_log(user_id, org_id, action) values (auth.uid(), oid, 'new_org');
  return c;
end $$;

create or replace function admin_new_invite(p_org uuid, p_role text default 'operator') returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  perform admin_check();
  c := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into invites(code, org_id, role) values (c, p_org, p_role);
  insert into audit_log(user_id, org_id, action, detail) values (auth.uid(), p_org, 'new_invite', jsonb_build_object('role', p_role));
  return c;
end $$;
grant execute on function service_attach_member(uuid,uuid,text,text,text,jsonb) to service_role;
