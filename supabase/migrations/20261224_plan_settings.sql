-- Plano (long-term plan): each person's inputs (income, spending lines, home loan, goal).
-- One row per user, private to the owner. No plan numbers live in the code.
create table if not exists public.plan_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.plan_settings enable row level security;
drop policy if exists "Users manage own plan" on public.plan_settings;
create policy "Users manage own plan" on public.plan_settings
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.plan_settings from anon;
