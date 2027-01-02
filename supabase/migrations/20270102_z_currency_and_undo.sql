-- 1. Each holding has its own currency and country. `value` stays in reais (every screen adds it up);
--    a holding in another currency also keeps its own amount in `value_local`, so the rate used is value / value_local.
alter table public.net_worth
  add column if not exists currency text not null default 'BRL',
  add column if not exists country text not null default 'BR',
  add column if not exists value_local numeric;
alter table public.net_worth drop constraint if exists net_worth_currency_check;
alter table public.net_worth add constraint net_worth_currency_check
  check (currency in ('BRL', 'USD', 'GBP') and country in ('BR', 'US', 'GB') and ((currency = 'BRL') = (value_local is null)));

-- 2. Change log: one line per write, with the rows before and after. Filled by triggers, so no screen can forget it.
--    Lines of the same request share change_id. Kept for 90 days.
create table if not exists public.change_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  change_id uuid not null,
  at timestamptz not null default now(),
  table_name text not null,
  op text not null check (op in ('INSERT', 'UPDATE', 'DELETE')),
  before jsonb not null default '[]'::jsonb,
  after jsonb not null default '[]'::jsonb,
  rows int generated always as (greatest(jsonb_array_length(before), jsonb_array_length(after))) stored,
  undo_of uuid,
  undone_at timestamptz
);
create index if not exists change_log_user_at on public.change_log (user_id, at desc);
create index if not exists change_log_change on public.change_log (change_id);
alter table public.change_log enable row level security;
drop policy if exists "change_log own read" on public.change_log;
create policy "change_log own read" on public.change_log for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "change_log own mark" on public.change_log;
create policy "change_log own mark" on public.change_log for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.change_log from anon, authenticated;
grant select on public.change_log to authenticated;
grant update (undone_at) on public.change_log to authenticated;

create or replace function public.log_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  b jsonb := '[]'::jsonb;
  a jsonb := '[]'::jsonb;
begin
  if me is null then return null; end if; -- maintenance by the database owner
  if tg_op = 'INSERT' then
    select coalesce(jsonb_agg(to_jsonb(n)), '[]'::jsonb) into a from new_rows n;
  elsif tg_op = 'DELETE' then
    select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb) into b from old_rows o;
  else
    select coalesce(jsonb_agg(to_jsonb(o) order by o.id), '[]'::jsonb), coalesce(jsonb_agg(to_jsonb(n) order by o.id), '[]'::jsonb)
      into b, a from old_rows o join new_rows n on n.id = o.id where to_jsonb(o) is distinct from to_jsonb(n);
  end if;
  if jsonb_array_length(a) = 0 and jsonb_array_length(b) = 0 then return null; end if;
  insert into public.change_log (user_id, change_id, table_name, op, before, after, undo_of)
  values (me, md5(pg_current_xact_id()::text || now()::text)::uuid, tg_table_name, tg_op, b, a, nullif(current_setting('app.undo_of', true), '')::uuid);
  delete from public.change_log where user_id = me and at < now() - interval '90 days';
  return null;
end
$$;
revoke all on function public.log_change() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['net_worth', 'movements', 'budgets'] loop
    execute format('drop trigger if exists log_insert on public.%I', t);
    execute format('drop trigger if exists log_update on public.%I', t);
    execute format('drop trigger if exists log_delete on public.%I', t);
    execute format('create trigger log_insert after insert on public.%I referencing new table as new_rows for each statement execute function public.log_change()', t);
    execute format('create trigger log_update after update on public.%I referencing old table as old_rows new table as new_rows for each statement execute function public.log_change()', t);
    execute format('create trigger log_delete after delete on public.%I referencing old table as old_rows for each statement execute function public.log_change()', t);
  end loop;
end
$$;

-- 3. Undo one change: all of it or nothing. Refused when any of its rows changed again afterwards.
create or replace function public.undo_change(p_change uuid)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r record;
  n int;
  done int := 0;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  perform set_config('app.undo_of', p_change::text, true);
  for r in select * from public.change_log where change_id = p_change and user_id = auth.uid() and undone_at is null order by id desc loop
    if r.table_name not in ('net_worth', 'movements', 'budgets') then raise exception 'unknown table'; end if;
    if r.op <> 'DELETE' then
      execute format('select count(*) from public.%I t join jsonb_array_elements($1) x on t.id = (x ->> ''id'')::uuid where to_jsonb(t) @> x', r.table_name)
        into n using r.after;
      if n <> jsonb_array_length(r.after) then raise exception 'CHANGED_SINCE'; end if;
      execute format('delete from public.%I where id in (select (x ->> ''id'')::uuid from jsonb_array_elements($1) x)', r.table_name) using r.after;
    end if;
    if r.op <> 'INSERT' then
      execute format('insert into public.%1$I select (jsonb_populate_record(null::public.%1$I, x)).* from jsonb_array_elements($1) x', r.table_name) using r.before;
    end if;
    update public.change_log set undone_at = now() where id = r.id;
    done := done + 1;
  end loop;
  if done = 0 then raise exception 'NOTHING_TO_UNDO'; end if;
  return done;
end
$$;

-- 4. The two writers learn the new columns. An older page that does not send them keeps what is saved.
create or replace function public.apply_net_worth(p_upsert jsonb default '[]'::jsonb, p_remove uuid[] default '{}'::uuid[])
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  before jsonb;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;

  select coalesce(jsonb_agg(to_jsonb(n)), '[]'::jsonb) into before
  from public.net_worth n
  where n.user_id = auth.uid()
    and (n.id = any (p_remove) or n.id in (select (x ->> 'id')::uuid from jsonb_array_elements(p_upsert) x));

  insert into public.net_worth as t (id, date, classification, institution, product_type, asset, value, value_curve, currency, country, value_local)
  select r.id, r.date, r.classification, coalesce(r.institution, ''), coalesce(r.product_type, ''), r.asset, r.value, r.value_curve,
    coalesce(r.currency, was.currency, 'BRL'), coalesce(r.country, was.country, 'BR'),
    case when r.currency is null and was.value_local is not null and was.value <> 0 then r.value * was.value_local / was.value
         when r.currency is null then was.value_local else r.value_local end
  from jsonb_to_recordset(p_upsert) as r (
    id uuid, date text, classification text, institution text, product_type text, asset text, value numeric, value_curve numeric,
    currency text, country text, value_local numeric)
  left join public.net_worth was on was.id = r.id
  on conflict (id) do update set
    date = excluded.date, classification = excluded.classification, institution = excluded.institution,
    product_type = excluded.product_type, asset = excluded.asset, value = excluded.value, value_curve = excluded.value_curve,
    currency = excluded.currency, country = excluded.country, value_local = excluded.value_local;

  delete from public.net_worth where id = any (p_remove) and user_id = auth.uid();
  return before;
end
$$;

create or replace function public.restore_backup(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  counts jsonb := '{}'::jsonb;
  n int;
begin
  if me is null then raise exception 'not signed in'; end if;

  if jsonb_typeof(p -> 'net_worth') = 'array' then
    delete from public.net_worth where user_id = me;
    insert into public.net_worth (date, classification, institution, product_type, asset, value, value_curve, currency, country, value_local)
    select r.date, r.classification, coalesce(r.institution, ''), coalesce(r.product_type, ''), r.asset, r.value, r.value_curve,
      coalesce(r.currency, 'BRL'), coalesce(r.country, 'BR'), r.value_local
    from jsonb_to_recordset(p -> 'net_worth') as r (
      date text, classification text, institution text, product_type text, asset text, value numeric, value_curve numeric,
      currency text, country text, value_local numeric);
    get diagnostics n = row_count; counts := counts || jsonb_build_object('net_worth', n);
  end if;

  if jsonb_typeof(p -> 'movements') = 'array' then
    delete from public.movements where user_id = me;
    insert into public.movements (date, tx_date, description, category, type, value, kind, source, external_id, counterparty,
      merchant, installment_n, installment_total, statement_month, note, owner)
    select r.date, r.tx_date, r.description, coalesce(r.category, ''), r.type, r.value, r.kind, coalesce(r.source, 'manual'), r.external_id,
      r.counterparty, r.merchant, r.installment_n, r.installment_total, r.statement_month, r.note, r.owner
    from jsonb_to_recordset(p -> 'movements') as r (
      date text, tx_date date, description text, category text, type text, value numeric, kind text, source text, external_id text,
      counterparty text, merchant text, installment_n int, installment_total int, statement_month text, note text, owner text);
    get diagnostics n = row_count; counts := counts || jsonb_build_object('movements', n);
  end if;

  if jsonb_typeof(p -> 'budgets') = 'array' then
    delete from public.budgets where user_id = me;
    insert into public.budgets (category, budget)
    select r.category, r.budget from jsonb_to_recordset(p -> 'budgets') as r (category text, budget numeric);
    get diagnostics n = row_count; counts := counts || jsonb_build_object('budgets', n);
  end if;

  if jsonb_typeof(p -> 'custom_tags') = 'array' then
    delete from public.custom_tags where user_id = me;
    insert into public.custom_tags (tag_type, value)
    select distinct r.tag_type, r.value from jsonb_to_recordset(p -> 'custom_tags') as r (tag_type text, value text);
    get diagnostics n = row_count; counts := counts || jsonb_build_object('custom_tags', n);
  end if;

  if jsonb_typeof(p -> 'category_rules') = 'array' then
    delete from public.category_rules where user_id = me;
    insert into public.category_rules (pattern, kind, category, priority, learned)
    select r.pattern, r.kind, r.category, coalesce(r.priority, 100), coalesce(r.learned, false)
    from jsonb_to_recordset(p -> 'category_rules') as r (pattern text, kind text, category text, priority int, learned boolean);
    get diagnostics n = row_count; counts := counts || jsonb_build_object('category_rules', n);
  end if;

  if jsonb_typeof(p -> 'bond_purchases') = 'array' then
    delete from public.bond_purchases where user_id = me;
    insert into public.bond_purchases (institution, bond_code, bond_name, kind, maturity, purchase_date, quantity, unit_price, rate, estimated, note)
    select r.institution, r.bond_code, r.bond_name, r.kind, r.maturity, r.purchase_date, r.quantity, r.unit_price, r.rate, coalesce(r.estimated, false), r.note
    from jsonb_to_recordset(p -> 'bond_purchases') as r (
      institution text, bond_code text, bond_name text, kind text, maturity date, purchase_date date, quantity numeric, unit_price numeric,
      rate numeric, estimated boolean, note text);
    get diagnostics n = row_count; counts := counts || jsonb_build_object('bond_purchases', n);
  end if;

  if jsonb_typeof(p -> 'plan_settings') = 'array' and jsonb_array_length(p -> 'plan_settings') > 0 then
    insert into public.plan_settings (data, updated_at) values (p -> 'plan_settings' -> 0 -> 'data', now())
    on conflict (user_id) do update set data = excluded.data, updated_at = excluded.updated_at;
    counts := counts || jsonb_build_object('plan_settings', 1);
  end if;

  if jsonb_typeof(p -> 'reader_settings') = 'array' and jsonb_array_length(p -> 'reader_settings') > 0 then
    insert into public.reader_settings (data, updated_at) values (p -> 'reader_settings' -> 0 -> 'data', now())
    on conflict (user_id) do update set data = excluded.data, updated_at = excluded.updated_at;
    counts := counts || jsonb_build_object('reader_settings', 1);
  end if;

  return counts;
end
$$;


revoke all on function public.apply_net_worth(jsonb, uuid[]) from public, anon;
revoke all on function public.restore_backup(jsonb) from public, anon;
revoke all on function public.undo_change(uuid) from public, anon;
grant execute on function public.apply_net_worth(jsonb, uuid[]) to authenticated;
grant execute on function public.restore_backup(jsonb) to authenticated;
grant execute on function public.undo_change(uuid) to authenticated;
