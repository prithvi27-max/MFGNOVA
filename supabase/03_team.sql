-- Lets a shop owner see their own team (people + module access). Run after 02.
create or replace function my_team() returns table (user_id uuid, email text, full_name text, role text, active boolean, access jsonb)
language plpgsql stable security definer set search_path = public as $$
declare me members%rowtype;
begin
  select * into me from members where members.user_id = auth.uid() and members.active;
  if not found or me.role <> 'owner' then raise exception 'owner only'; end if;
  return query
  select m.user_id, m.email, m.full_name, m.role, m.active,
         coalesce((select jsonb_object_agg(mm.module_key, mm.level) from member_modules mm where mm.user_id = m.user_id), '{}'::jsonb)
  from members m where m.org_id = me.org_id order by m.created_at;
end $$;
revoke all on function my_team() from public, anon;
grant execute on function my_team() to authenticated;
