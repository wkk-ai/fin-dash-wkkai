-- Movements v2: real dates, a "kind" for every line (so investments, card-bill payments and own transfers
-- stop counting as spending), dedup keys for bank statements, learned category rules, and a server-side
-- scrubber that keeps document numbers and bank account details out of the table.

-- 1. Safety copy (RLS on, no policies: not reachable from the API).
create table if not exists public.movements_bkp_20261205 as select * from public.movements;
alter table public.movements_bkp_20261205 enable row level security;

-- 2. New columns (additive only).
alter table public.movements
  add column if not exists tx_date date,
  add column if not exists source text not null default 'manual',
  add column if not exists external_id text,
  add column if not exists kind text,
  add column if not exists counterparty text,
  add column if not exists merchant text,
  add column if not exists installment_n int,
  add column if not exists installment_total int,
  add column if not exists statement_month text,
  add column if not exists note text;

update public.movements set tx_date = to_date(date, 'DD/Mon/YY') where tx_date is null;
update public.movements set kind = case when type = 'Income' then 'income' else 'expense' end where kind is null;

alter table public.movements drop constraint if exists movements_kind_chk;
alter table public.movements add constraint movements_kind_chk check (kind in (
  'income', 'expense', 'transfer_internal', 'invest_apply', 'invest_redeem', 'card_payment', 'coupon', 'yield'
));
alter table public.movements drop constraint if exists movements_source_ext_uniq;
alter table public.movements add constraint movements_source_ext_uniq unique (user_id, source, external_id);
create index if not exists movements_user_txdate on public.movements (user_id, tx_date);

-- 3. Scrubber: masked CPF, CNPJ, bank code + branch + account never get stored.
create or replace function public.strip_pii(s text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(s, ''),
    '\s*-?\s*•••\.\d{3}\.\d{3}-••', '', 'g'),
    '\s*-?\s*\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}', '', 'g'),
    '\s*\(\d{3,4}\)\s*Agência:\s*\S+\s*Conta:\s*\S+', '', 'g'),
    '\s{2,}', ' ', 'g'))
$$;

create or replace function public.movements_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.description := public.strip_pii(new.description);
  if new.counterparty is not null then new.counterparty := public.strip_pii(new.counterparty); end if;
  if new.tx_date is null and new.date is not null then new.tx_date := to_date(new.date, 'DD/Mon/YY'); end if;
  if new.kind is null then new.kind := case when new.type = 'Income' then 'income' else 'expense' end; end if;
  return new;
end
$$;

drop trigger if exists movements_before_write on public.movements;
create trigger movements_before_write before insert or update on public.movements
  for each row execute function public.movements_before_write();

update public.movements set description = public.strip_pii(description)
  where description ~ '•••|Agência|\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}';

-- 4. Category rules (learned from history or set by hand), one set per user.
create table if not exists public.category_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  pattern text not null,
  kind text,
  category text,
  priority int not null default 100,
  learned boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, pattern)
);
alter table public.category_rules enable row level security;
drop policy if exists "Users manage own category rules" on public.category_rules;
create policy "Users manage own category rules" on public.category_rules
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke all on public.category_rules from anon;
grant select, insert, update, delete on public.category_rules to authenticated;
