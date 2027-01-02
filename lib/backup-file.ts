/** Every table with the person's finance data. The stock app and the travel app keep their own data elsewhere. */
export const BACKUP_TABLES = ["net_worth", "movements", "budgets", "custom_tags", "category_rules", "bond_purchases", "plan_settings", "reader_settings"] as const;
type Table = (typeof BACKUP_TABLES)[number];
export type Row = Record<string, unknown>;
export type BackupTables = Partial<Record<Table, Row[]>>;
export interface Backup { exportedAt: string | null; tables: BackupTables }

/** Understands today's files and the older ones (net worth, movements, goals and tags only). Null = not a backup. */
export function parseBackup(json: unknown): Backup | null {
    const o = json as Record<string, unknown> | null;
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    const exportedAt = typeof o.exportedAt === "string" ? o.exportedAt : null;
    if (o.version === 2 && o.tables && typeof o.tables === "object") {
        const src = o.tables as Record<string, unknown>;
        const tables: BackupTables = {};
        BACKUP_TABLES.forEach((t) => { if (Array.isArray(src[t])) tables[t] = src[t] as Row[]; });
        return tables.net_worth?.length || tables.movements?.length || tables.plan_settings?.length ? { exportedAt, tables } : null;
    }
    if (!Array.isArray(o.netWorth) || !o.netWorth.length) return null;
    const tables: BackupTables = {
        net_worth: (o.netWorth as Row[]).map((r) => ({
            date: r.Date, classification: r.Classification ?? "", institution: r.Institution ?? "", product_type: r.ProductType || r.Asset, asset: r.Asset, value: r.Value, value_curve: r.ValueCurve ?? null,
        })),
    };
    if (Array.isArray(o.movements) && o.movements.length) {
        tables.movements = (o.movements as Row[]).map((m) => ({
            date: m.Date, tx_date: m.TxDate ?? null, description: m.Description, category: m.Category, type: m.Type, value: m.Value, kind: m.Kind ?? null, source: m.Source ?? "manual",
            external_id: m.ExternalId ?? null, counterparty: m.Counterparty ?? null, merchant: m.Merchant ?? null, installment_n: m.InstallmentN ?? null, installment_total: m.InstallmentTotal ?? null,
            statement_month: m.StatementMonth ?? null, note: m.Note ?? null, owner: m.Owner ?? null,
        }));
    }
    if (Array.isArray(o.budgets) && o.budgets.length) tables.budgets = (o.budgets as Row[]).map((b) => ({ category: b.Category, budget: b.Budget }));
    return { exportedAt, tables };
}
