-- MFGNOVA part 6: activity log, platform settings, customer bills. Run after 01-05.

-- ================= activity log =================
create table if not exists activity_log (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  org_id  uuid not null references organisations(id) on delete cascade,
  user_id uuid,
  email   text,
  app     text,            -- shell / tracker / quote
  action  text not null,   -- login, po_created, order_done, ...
  ref     text,            -- human label: PO number, invoice number...
  detail  jsonb
);
create index if not exists activity_log_org_at on activity_log(org_id, at desc);
alter table activity_log enable row level security;
-- no policies: only the security-definer functions below can read or write

create or replace function log_activity(p_app text, p_action text, p_ref text default null, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare m members%rowtype;
begin
  select * into m from members where user_id = auth.uid() and active;
  if not found then return; end if;           -- head admin has no organisation: nothing to log
  insert into activity_log(org_id, user_id, email, app, action, ref, detail)
  values (m.org_id, m.user_id, m.email, left(p_app, 20), left(p_action, 40), left(p_ref, 120), p_detail);
end $$;

create or replace function admin_activity(p_org uuid, p_limit int default 200, p_email text default null, p_action text default null)
returns table (id bigint, at timestamptz, email text, app text, action text, ref text, detail jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return query select a.id, a.at, a.email, a.app, a.action, a.ref, a.detail from activity_log a
   where a.org_id = p_org and (p_email is null or a.email = p_email) and (p_action is null or a.action = p_action)
   order by a.at desc limit least(greatest(p_limit,1), 1000);
end $$;

create or replace function my_activity(p_limit int default 200, p_email text default null, p_action text default null)
returns table (id bigint, at timestamptz, email text, app text, action text, ref text, detail jsonb)
language plpgsql stable security definer set search_path = public as $$
declare me members%rowtype;
begin
  select * into me from members where user_id = auth.uid() and active;
  if not found or me.role <> 'owner' then raise exception 'owner only'; end if;
  return query select a.id, a.at, a.email, a.app, a.action, a.ref, a.detail from activity_log a
   where a.org_id = me.org_id and (p_email is null or a.email = p_email) and (p_action is null or a.action = p_action)
   order by a.at desc limit least(greatest(p_limit,1), 1000);
end $$;

-- last sign-in per person (head admin, or the shop owner for their own people)
create or replace function member_last_seen(p_org uuid) returns table (user_id uuid, last_sign_in timestamptz)
language plpgsql stable security definer set search_path = public, auth as $$
declare me members%rowtype;
begin
  if not is_super() then
    select * into me from members where members.user_id = auth.uid() and active;
    if not found or me.role <> 'owner' or me.org_id <> p_org then raise exception 'not allowed'; end if;
  end if;
  return query select m.user_id, u.last_sign_in_at from members m join auth.users u on u.id = m.user_id where m.org_id = p_org;
end $$;

-- ================= platform settings (your company details, reminder email) =================
create table if not exists app_settings (key text primary key, value jsonb not null default '{}'::jsonb);
alter table app_settings enable row level security;

create or replace function admin_get_settings() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin perform admin_check(); return coalesce((select value from app_settings where key='company'), '{}'::jsonb); end $$;

create or replace function admin_set_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin perform admin_check();
  insert into app_settings(key, value) values ('company', p) on conflict (key) do update set value = excluded.value; end $$;

-- ================= bills =================
create table if not exists bills (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organisations(id) on delete cascade,
  bill_no     text not null unique,
  issue_date  date not null default current_date,
  due_date    date not null,
  period_from date not null,
  period_to   date not null,
  months      int  not null default 1,
  lines       jsonb not null,                 -- [{name, price_month, months, amount}]
  subtotal    numeric(12,2) not null,
  gst_pct     numeric(5,2) not null default 0,
  gst         numeric(12,2) not null default 0,
  total       numeric(12,2) not null,
  status      text not null default 'unpaid' check (status in ('unpaid','paid','void')),
  paid_on     date,
  pay_ref     text,
  reminded_at timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists bills_org on bills(org_id, due_date desc);
alter table bills enable row level security;

create or replace function make_bill(p_org uuid, p_months int, p_gst numeric) returns uuid
language plpgsql security definer set search_path = public as $$
declare o organisations%rowtype; v_id uuid; v_lines jsonb; v_sub numeric; v_gst numeric; v_no text; v_fy text; v_n int; v_from date; v_months int := greatest(coalesce(p_months,1),1);
begin
  select * into o from organisations where id = p_org;
  if not found then raise exception 'unknown organisation'; end if;
  v_from := greatest(o.paid_until, current_date - 0);
  if o.paid_until >= current_date then v_from := o.paid_until; else v_from := current_date; end if;
  select jsonb_agg(jsonb_build_object('name', mo.name, 'price_month', om.price_month, 'months', v_months, 'amount', om.price_month * v_months) order by mo.sort),
         coalesce(sum(om.price_month * v_months), 0)
    into v_lines, v_sub
  from org_modules om join modules mo on mo.key = om.module_key where om.org_id = p_org and om.enabled;
  if v_lines is null or v_sub <= 0 then raise exception 'no priced modules enabled for this customer'; end if;
  v_gst := round(v_sub * coalesce(p_gst,0) / 100, 2);
  v_fy := fy_label(current_date);
  select count(*) + 1 into v_n from bills where bill_no like 'MFG/' || v_fy || '/%';
  v_no := 'MFG/' || v_fy || '/' || lpad(v_n::text, 4, '0');
  insert into bills(org_id, bill_no, due_date, period_from, period_to, months, lines, subtotal, gst_pct, gst, total)
  values (p_org, v_no, v_from, v_from, (v_from + (v_months || ' month')::interval)::date - 1, v_months, v_lines, v_sub, coalesce(p_gst,0), v_gst, v_sub + v_gst)
  returning id into v_id;
  return v_id;
end $$;

create or replace function admin_generate_bill(p_org uuid, p_months int default 1, p_gst numeric default 0) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin perform admin_check(); v := make_bill(p_org, p_months, p_gst);
  insert into audit_log(user_id, org_id, action, detail) values (auth.uid(), p_org, 'bill', jsonb_build_object('bill', v)); return v; end $$;

create or replace function admin_bills(p_org uuid) returns setof bills
language plpgsql stable security definer set search_path = public as $$
begin perform admin_check(); return query select * from bills where org_id = p_org order by created_at desc; end $$;

create or replace function admin_mark_bill_paid(p_bill uuid, p_ref text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b bills%rowtype;
begin
  perform admin_check();
  select * into b from bills where id = p_bill;
  if not found then raise exception 'unknown bill'; end if;
  if b.status = 'paid' then return; end if;
  perform admin_record_payment(b.org_id, b.total, b.months, coalesce(p_ref, b.bill_no));
  update bills set status = 'paid', paid_on = current_date, pay_ref = p_ref where id = p_bill;
end $$;

create or replace function admin_void_bill(p_bill uuid) returns void
language plpgsql security definer set search_path = public as $$
begin perform admin_check(); update bills set status = 'void' where id = p_bill and status = 'unpaid'; end $$;

-- the shop owner sees their own bills
create or replace function my_bills() returns setof bills
language plpgsql stable security definer set search_path = public as $$
declare me members%rowtype;
begin
  select * into me from members where user_id = auth.uid() and active;
  if not found or me.role <> 'owner' then raise exception 'owner only'; end if;
  return query select * from bills where org_id = me.org_id and status <> 'void' order by created_at desc;
end $$;

-- used by the billing-reminders edge function (service role only)
create or replace function service_due_orgs(p_days int default 3) returns table (org_id uuid, org_name text, paid_until date)
language sql stable security definer set search_path = public as $$
  select o.id, o.name, o.paid_until from organisations o
  where not o.suspended and o.paid_until = current_date + p_days
    and not exists (select 1 from bills b where b.org_id = o.id and b.reminded_at is not null and b.due_date = o.paid_until and b.status = 'unpaid');
$$;
create or replace function service_mark_reminded(p_bill uuid) returns void
language sql security definer set search_path = public as $$ update bills set reminded_at = now() where id = p_bill; $$;
create or replace function service_get_settings() returns jsonb
language sql stable security definer set search_path = public as $$ select coalesce((select value from app_settings where key='company'), '{}'::jsonb); $$;
create or replace function service_unpaid_bill(p_org uuid, p_due date) returns uuid
language sql stable security definer set search_path = public as $$ select id from bills where org_id = p_org and due_date = p_due and status = 'unpaid' order by created_at desc limit 1; $$;

-- ================= permissions =================
revoke all on function log_activity(text,text,text,jsonb), admin_activity(uuid,int,text,text), my_activity(int,text,text), member_last_seen(uuid),
  admin_get_settings(), admin_set_settings(jsonb), make_bill(uuid,int,numeric), admin_generate_bill(uuid,int,numeric), admin_bills(uuid),
  admin_mark_bill_paid(uuid,text), admin_void_bill(uuid), my_bills(),
  service_due_orgs(int), service_mark_reminded(uuid), service_get_settings(), service_unpaid_bill(uuid,date) from public, anon, authenticated;
grant execute on function log_activity(text,text,text,jsonb), admin_activity(uuid,int,text,text), my_activity(int,text,text), member_last_seen(uuid),
  admin_get_settings(), admin_set_settings(jsonb), admin_generate_bill(uuid,int,numeric), admin_bills(uuid),
  admin_mark_bill_paid(uuid,text), admin_void_bill(uuid), my_bills() to authenticated;
grant execute on function make_bill(uuid,int,numeric), service_due_orgs(int), service_mark_reminded(uuid), service_get_settings(), service_unpaid_bill(uuid,date) to service_role;
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
