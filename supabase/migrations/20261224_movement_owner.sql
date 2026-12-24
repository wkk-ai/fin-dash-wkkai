-- Whose line it is (the account holder or the partner), so the cash-flow page can split the month per person.
-- Empty for everything saved before; nothing else changes.
alter table public.movements add column if not exists owner text;
