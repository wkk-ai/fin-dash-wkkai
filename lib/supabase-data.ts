import { supabase } from './supabase';
import { AssetEntry, CountryCode, HoldingCurrency, MovementEntry, BudgetEntry, Settings } from '@/types/database';
import { Flow, Kind, Rule, toIso, toLegacyDate } from './cashflow';
import { NetWorthPlan, WriteMode, planNetWorthWrite } from './networth-write';

const PAGE = 1000;

/** Reads every row (Supabase returns at most 1000 per request). */
async function selectAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<{ data: T[]; error: unknown }> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) return { data: out, error };
    out.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return { data: out, error: null };
}

function mapNetWorthRow(row: {
  id?: string;
  date: string;
  classification: string;
  institution?: string | null;
  product_type?: string | null;
  asset: string;
  value: number | string;
  value_curve?: number | string | null;
  currency?: string | null;
  country?: string | null;
  value_local?: number | string | null;
}): AssetEntry {
  const asset = row.asset || '';
  const productType = (row.product_type && String(row.product_type).trim()) || asset;
  return {
    Id: row.id,
    Date: row.date,
    Classification: row.classification,
    Institution: row.institution || '',
    ProductType: productType,
    Asset: asset,
    Value: Number(row.value),
    ValueCurve: row.value_curve == null || row.value_curve === '' ? null : Number(row.value_curve),
    Currency: (row.currency || 'BRL') as HoldingCurrency,
    Country: (row.country || 'BR') as CountryCode,
    ValueLocal: row.value_local == null ? null : Number(row.value_local),
  };
}

function toNetWorthInsert(entry: AssetEntry) {
  const asset = entry.Asset || '';
  const productType = (entry.ProductType || asset || '').trim() || asset;
  return {
    date: entry.Date,
    classification: entry.Classification,
    institution: entry.Institution || '',
    product_type: productType,
    asset,
    value: entry.Value,
    value_curve: entry.ValueCurve ?? null,
    currency: entry.Currency ?? 'BRL',
    country: entry.Country ?? 'BR',
    value_local: entry.Currency && entry.Currency !== 'BRL' ? entry.ValueLocal ?? null : null,
  };
}

// ─── Net Worth (replaces /api/database) ────────────────────────────

export async function fetchNetWorth(): Promise<AssetEntry[]> {
  const { data, error } = await selectAll((a, b) => supabase
    .from('net_worth')
    .select('id, date, classification, institution, product_type, asset, value, value_curve, currency, country, value_local')
    .order('date', { ascending: true })
    .order('id', { ascending: true })
    .range(a, b));
  if (error) throw error;
  return data.map(mapNetWorthRow);
}

/**
 * The only way the app writes net worth: add and change rows (by id) and remove rows, all in one database
 * transaction. If anything fails, nothing changed.
 */
export async function applyNetWorth(change: { upsert?: AssetEntry[]; remove?: string[] }): Promise<void> {
  const upsert = (change.upsert ?? []).map((e) => ({ id: e.Id || crypto.randomUUID(), ...toNetWorthInsert(e) }));
  const remove = change.remove ?? [];
  if (!upsert.length && !remove.length) return;
  const { error } = await supabase.rpc('apply_net_worth', { p_upsert: upsert, p_remove: remove });
  if (error) throw error;
}

/** Save rows into their months, compared with what is in the database now (never with an old copy on screen). */
export async function saveNetWorthRows(rows: AssetEntry[], mode: WriteMode): Promise<NetWorthPlan> {
  const plan = planNetWorthWrite(await fetchNetWorth(), rows, mode);
  await applyNetWorth({ upsert: plan.upsert, remove: plan.remove.map((r) => r.Id!).filter(Boolean) });
  return plan;
}

/** Rename (or merge) a class, bank, type or asset on every row that uses it, with one update. */
export async function renameNetWorthField(field: 'classification' | 'institution' | 'product_type' | 'asset', from: string, to: string): Promise<void> {
  const { error } = await supabase.from('net_worth').update({ [field]: to }).eq(field, from);
  if (error) throw error;
}

// ─── Movements ──────────────────────────────────────────────────────

const MOV_COLS = 'id, date, tx_date, description, category, type, value, kind, source, external_id, counterparty, merchant, installment_n, installment_total, statement_month, note, owner';

type MovRow = {
  id: string; date: string; tx_date: string | null; description: string; category: string; type: string; value: number | string;
  kind: string | null; source: string | null; external_id: string | null; counterparty: string | null; merchant: string | null;
  installment_n: number | null; installment_total: number | null; statement_month: string | null; note: string | null; owner?: string | null;
};

function mapMovement(row: MovRow): MovementEntry {
  return {
    Id: row.id,
    Date: row.date,
    TxDate: row.tx_date || toIso(row.date) || undefined,
    Description: row.description,
    Category: row.category,
    Type: row.type as 'Income' | 'Expense',
    Value: Number(row.value),
    Kind: (row.kind || (row.type === 'Income' ? 'income' : 'expense')) as Kind,
    Source: row.source || 'manual',
    ExternalId: row.external_id,
    Counterparty: row.counterparty,
    Merchant: row.merchant,
    InstallmentN: row.installment_n,
    InstallmentTotal: row.installment_total,
    StatementMonth: row.statement_month,
    Note: row.note,
    Owner: row.owner ?? null,
  };
}

/** Movement → engine record. */
export function movementToFlow(m: MovementEntry): Flow {
  return {
    id: m.Id,
    txDate: m.TxDate || toIso(m.Date) || '',
    description: m.Description,
    category: m.Category,
    kind: m.Kind || (m.Type === 'Income' ? 'income' : 'expense'),
    value: m.Value,
    source: m.Source || 'manual',
    externalId: m.ExternalId,
    counterparty: m.Counterparty,
    merchant: m.Merchant,
    installmentN: m.InstallmentN,
    installmentTotal: m.InstallmentTotal,
    statementMonth: m.StatementMonth,
    note: m.Note,
    owner: m.Owner,
  };
}

function flowToRow(f: Flow) {
  return {
    date: toLegacyDate(f.txDate),
    tx_date: f.txDate,
    description: f.description,
    category: f.category || '',
    type: f.value >= 0 ? 'Income' : 'Expense',
    value: f.value,
    kind: f.kind,
    source: f.source || 'manual',
    external_id: f.externalId ?? null,
    counterparty: f.counterparty ?? null,
    merchant: f.merchant ?? null,
    installment_n: f.installmentN ?? null,
    installment_total: f.installmentTotal ?? null,
    statement_month: f.statementMonth ?? null,
    note: f.note ?? null,
    owner: f.owner || null,
  };
}

export async function fetchMovements(): Promise<{ movements: MovementEntry[]; budgets: BudgetEntry[] }> {
  const [movRes, budRes] = await Promise.all([
    selectAll<MovRow>((a, b) => supabase.from('movements').select(MOV_COLS)
      .order('tx_date', { ascending: true }).order('id', { ascending: true }).range(a, b)),
    supabase.from('budgets').select('category, budget'),
  ]);

  if (movRes.error) throw movRes.error;
  if (budRes.error) throw budRes.error;

  const movements: MovementEntry[] = movRes.data.map(mapMovement);
  const budgets: BudgetEntry[] = (budRes.data || []).map(row => ({
    Category: row.category,
    Budget: Number(row.budget),
  }));

  return { movements, budgets };
}

/** Lines typed by hand, all in one write. Money out is always stored negative and money in positive, whatever was typed. */
export async function appendMovements(entries: MovementEntry[]): Promise<void> {
  const rows = entries.map((entry) => {
    const iso = entry.TxDate || toIso(entry.Date);
    return {
      date: iso ? toLegacyDate(iso) : entry.Date,
      tx_date: iso,
      description: entry.Description,
      category: entry.Category,
      type: entry.Type,
      value: entry.Type === 'Income' ? Math.abs(entry.Value) : -Math.abs(entry.Value),
      kind: entry.Kind || (entry.Type === 'Income' ? 'income' : 'expense'),
    };
  });
  const { error } = await supabase.from('movements').insert(rows);
  if (error) throw error;
}

/** A line typed by hand turns out to be this bank line: keep one, with the bank's date, amount and id and your category. */
export async function linkMovement(id: string, flow: Flow): Promise<void> {
  const { category, note, kind, ...bank } = flowToRow(flow);
  void category; void note; void kind;
  const { error } = await supabase.from('movements').update(bank).eq('id', id);
  if (error) throw error;
}

/**
 * Save statement lines. Lines already saved (same bank id) are skipped, so importing the same file twice
 * changes nothing. Returns how many were new.
 */
export async function insertFlows(flows: Flow[]): Promise<{ inserted: number; skipped: number }> {
  let inserted = 0;
  for (let i = 0; i < flows.length; i += 500) {
    const chunk = flows.slice(i, i + 500).map(flowToRow);
    const { data, error } = await supabase
      .from('movements')
      .upsert(chunk, { onConflict: 'user_id,source,external_id', ignoreDuplicates: true })
      .select('id');
    if (error) throw error;
    inserted += (data || []).length;
  }
  return { inserted, skipped: flows.length - inserted };
}

export type MovementPatch = Partial<Pick<Flow, 'description' | 'category' | 'kind' | 'value' | 'txDate' | 'note'>>;

/** Change one line (by id). Never rewrites the rest of the history. */
export async function updateMovement(id: string, patch: MovementPatch): Promise<void> {
  const row: Record<string, unknown> = {};
  if (patch.description !== undefined) row.description = patch.description;
  if (patch.category !== undefined) row.category = patch.category;
  if (patch.kind !== undefined) row.kind = patch.kind;
  if (patch.note !== undefined) row.note = patch.note;
  if (patch.value !== undefined) { row.value = patch.value; row.type = patch.value >= 0 ? 'Income' : 'Expense'; }
  if (patch.txDate !== undefined) { row.tx_date = patch.txDate; row.date = toLegacyDate(patch.txDate); }
  const { error } = await supabase.from('movements').update(row).eq('id', id);
  if (error) throw error;
}

export async function deleteMovement(id: string): Promise<void> {
  const { error } = await supabase.from('movements').delete().eq('id', id);
  if (error) throw error;
}

/** Rename (or merge) a category on every line that uses it, with one update. */
export async function renameMovementCategory(type: 'Income' | 'Expense', from: string, to: string): Promise<void> {
  const { error } = await supabase.from('movements').update({ category: to }).eq('category', from).eq('type', type);
  if (error) throw error;
}

// ─── Category rules ────────────────────────────────────────────────

export async function fetchRules(): Promise<Rule[]> {
  const { data, error } = await supabase.from('category_rules').select('id, pattern, kind, category, priority, learned');
  if (error) return []; // table missing on an old database: run without manual rules
  return (data || []).map(r => ({ id: r.id, pattern: r.pattern, kind: r.kind as Kind | null, category: r.category, priority: r.priority, learned: r.learned }));
}

/** Remember a correction: next time this merchant gets this category (and kind). */
export async function saveRule(rule: Rule): Promise<void> {
  const { error } = await supabase.from('category_rules').upsert(
    { pattern: rule.pattern, kind: rule.kind ?? null, category: rule.category ?? null, priority: rule.priority ?? 100, learned: false },
    { onConflict: 'user_id,pattern' },
  );
  if (error) throw error;
}

/** Save the budget list: write the lines first, and only then remove the categories that left. */
export async function replaceBudgets(entries: BudgetEntry[]): Promise<void> {
  const rows = [...new Map(entries.map((e) => [e.Category, { category: e.Category, budget: e.Budget }])).values()];
  if (rows.length > 0) {
    const { error } = await supabase.from('budgets').upsert(rows, { onConflict: 'user_id,category' });
    if (error) throw error;
  }
  const { data, error } = await supabase.from('budgets').select('id, category');
  if (error) throw error;
  const gone = (data || []).filter((r) => !rows.some((x) => x.category === r.category)).map((r) => r.id);
  if (gone.length > 0) {
    const { error: delError } = await supabase.from('budgets').delete().in('id', gone);
    if (delError) throw delError;
  }
}

// ─── Settings / Tags (replaces /api/settings) ───────────────────────

export async function fetchSettings(): Promise<Settings> {
  const [nwRes, movRes, tagsRes] = await Promise.all([
    selectAll((a, b) => supabase.from('net_worth').select('classification, institution, product_type, asset').order('id').range(a, b)),
    selectAll((a, b) => supabase.from('movements').select('category, type').order('id').range(a, b)),
    supabase.from('custom_tags').select('tag_type, value'),
  ]);
  // A failed read must not look like empty lists.
  const failed = nwRes.error || movRes.error || tagsRes.error;
  if (failed) throw failed;

  const dbClassifications = new Set<string>();
  const dbInstitutions = new Set<string>();
  const dbProductTypes = new Set<string>();
  const dbAssets = new Set<string>();
  const dbIncomeCategories = new Set<string>();
  const dbExpenseCategories = new Set<string>();

  (nwRes.data || []).forEach(row => {
    if (row.classification) dbClassifications.add(row.classification);
    if (row.institution) dbInstitutions.add(row.institution);
    const pt = (row.product_type && String(row.product_type).trim()) || row.asset;
    if (pt) dbProductTypes.add(pt);
    if (row.asset) dbAssets.add(row.asset);
  });

  (movRes.data || []).forEach(row => {
    if (row.category) {
      if (row.type === 'Income') dbIncomeCategories.add(row.category);
      else dbExpenseCategories.add(row.category);
    }
  });

  // Merge with custom tags
  (tagsRes.data || []).forEach(tag => {
    switch (tag.tag_type) {
      case 'classification': dbClassifications.add(tag.value); break;
      case 'institution': dbInstitutions.add(tag.value); break;
      case 'product_type': dbProductTypes.add(tag.value); break;
      case 'asset': dbAssets.add(tag.value); break;
      case 'income_category': dbIncomeCategories.add(tag.value); break;
      case 'expense_category': dbExpenseCategories.add(tag.value); break;
    }
  });

  return {
    classifications: Array.from(dbClassifications).sort(),
    institutions: Array.from(dbInstitutions).sort(),
    productTypes: Array.from(dbProductTypes).sort(),
    assets: Array.from(dbAssets).sort(),
    incomeCategories: Array.from(dbIncomeCategories).sort(),
    expenseCategories: Array.from(dbExpenseCategories).sort(),
  };
}

/** Save one tag list: new tags go in first, then the ones taken off the list leave. Names in use come from the data itself and are not stored. */
export async function saveCustomTags(tagType: string, values: string[], inUse: string[]): Promise<void> {
  const list = Array.from(new Set(values.map((v) => v.trim()).filter((v) => v && !inUse.includes(v))));
  if (list.length > 0) {
    const { error } = await supabase.from('custom_tags').upsert(
      list.map((value) => ({ tag_type: tagType, value })), { onConflict: 'user_id,tag_type,value', ignoreDuplicates: true });
    if (error) throw error;
  }
  const { data, error } = await supabase.from('custom_tags').select('id, value').eq('tag_type', tagType);
  if (error) throw error;
  const gone = (data || []).filter((r) => !list.includes(r.value)).map((r) => r.id);
  if (gone.length > 0) {
    const { error: delError } = await supabase.from('custom_tags').delete().in('id', gone);
    if (delError) throw delError;
  }
}

// ─── Market Data (replaces /api/market) ─────────────────────────────

export async function fetchMarketData(): Promise<{ selic: string | null; ipca: string | null; updatedAt: string }> {
  try {
    const urls = [
      "https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json",
      "https://api.bcb.gov.br/dados/serie/bcdata.sgs.13522/dados/ultimos/1?formato=json"
    ];
    const [selicRes, ipcaRes] = await Promise.all(urls.map(url => fetch(url)));
    if (!selicRes.ok || !ipcaRes.ok) throw new Error("BCB API error");
    const [selicData, ipcaData] = await Promise.all([selicRes.json(), ipcaRes.json()]);
    return {
      selic: selicData[0]?.valor || null,
      ipca: ipcaData[0]?.valor || null,
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return { selic: null, ipca: null, updatedAt: new Date().toISOString() };
  }
}
