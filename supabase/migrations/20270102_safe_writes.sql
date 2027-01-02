-- Safe writes. Each function runs in one transaction: it does everything or nothing, so a dropped
-- connection can never leave a month half written or the history deleted. Both run with the rights of the
-- signed-in person, so the row-level security policies still decide which rows they can touch.

-- 1. Net worth: add, change (by id) and remove rows at once. Returns the touched rows as they were before.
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

  insert into public.net_worth as t (id, date, classification, institution, product_type, asset, value, value_curve)
  select r.id, r.date, r.classification, coalesce(r.institution, ''), coalesce(r.product_type, ''), r.asset, r.value, r.value_curve
  from jsonb_to_recordset(p_upsert) as r (
    id uuid, date text, classification text, institution text, product_type text, asset text, value numeric, value_curve numeric)
  on conflict (id) do update set
    date = excluded.date, classification = excluded.classification, institution = excluded.institution,
    product_type = excluded.product_type, asset = excluded.asset, value = excluded.value, value_curve = excluded.value_curve;

  delete from public.net_worth where id = any (p_remove) and user_id = auth.uid();
  return before;
end
$$;

-- 2. Restore a backup file. Only the tables present in the file are replaced.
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
    insert into public.net_worth (date, classification, institution, product_type, asset, value, value_curve)
    select r.date, r.classification, coalesce(r.institution, ''), coalesce(r.product_type, ''), r.asset, r.value, r.value_curve
    from jsonb_to_recordset(p -> 'net_worth') as r (
      date text, classification text, institution text, product_type text, asset text, value numeric, value_curve numeric);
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
grant execute on function public.apply_net_worth(jsonb, uuid[]) to authenticated;
grant execute on function public.restore_backup(jsonb) to authenticated;

-- 3. Tags of product types were refused by the old check, so saving any tag list with one of them failed.
alter table public.custom_tags drop constraint if exists custom_tags_tag_type_check;
alter table public.custom_tags add constraint custom_tags_tag_type_check
  check (tag_type = any (array['classification', 'institution', 'product_type', 'asset', 'income_category', 'expense_category']));
