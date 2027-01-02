import type { AssetEntry } from "@/types/database";
import { homeOf } from "./holding-currency";
import { monthKeyFromDbDate, normalizeDbDateToMonthStart, pickMonthlySnapshotDates } from "./utils";

/**
 * What saving some net worth rows will do, worked out before anything is written.
 * - merge: a row that is already in that month changes in place, the others are added. Nothing is removed.
 * - replace: the same, and the rows of those months that are not in the list leave. Other months never change.
 */
export type WriteMode = "merge" | "replace";

export interface MonthChange {
    month: string;
    before: { count: number; total: number };
    after: { count: number; total: number };
    leaving: AssetEntry[];
}

export interface NetWorthPlan {
    upsert: AssetEntry[];
    remove: AssetEntry[];
    added: number;
    changed: number;
    months: MonthChange[];
    /** Bonds that had a curve value before and are being saved without one. */
    noCurve: AssetEntry[];
    /** Bonds whose market value changed while the curve value stayed as it was. */
    keptCurve: AssetEntry[];
}

const fold = (s?: string | null) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
const typeOf = (r: AssetEntry) => r.ProductType || r.Asset;
const total = (rows: AssetEntry[]) => Math.round(rows.reduce((a, r) => a + r.Value, 0) * 100) / 100;

const KEYS: ((r: AssetEntry) => string)[] = [
    (r) => [r.Institution, r.Asset, typeOf(r), r.Classification].map(fold).join("|"),
    (r) => [r.Institution, r.Asset, typeOf(r)].map(fold).join("|"),
    (r) => [r.Institution, r.Asset].map(fold).join("|"),
];

/** The rows a month is read from (the same snapshot date the screens use). */
export function monthRows(history: AssetEntry[], month: string): AssetEntry[] {
    const all = history.filter((h) => monthKeyFromDbDate(h.Date) === month);
    if (!all.length) return [];
    const [date] = pickMonthlySnapshotDates(Array.from(new Set(all.map((h) => h.Date))));
    return all.filter((h) => h.Date === date);
}

/** Newest month that has rows, as "YYYY-MM". */
export function latestMonth(history: AssetEntry[]): string | null {
    return history.map((h) => monthKeyFromDbDate(h.Date)).sort().pop() ?? null;
}

/**
 * Currency, country and own amount of a row. A source that does not say the currency (prints, older files) gives
 * reais: a holding kept in another currency stays in it, at the rate it had.
 */
function moneyOf(r: AssetEntry, known: AssetEntry | null): Required<Pick<AssetEntry, "Currency" | "Country" | "ValueLocal">> {
    const Currency = r.Currency ?? known?.Currency ?? "BRL";
    const Country = r.Country ?? (r.Currency && r.Currency !== known?.Currency ? homeOf(r.Currency) : known?.Country ?? homeOf(Currency));
    if (Currency === "BRL") return { Currency, Country, ValueLocal: null };
    if (r.Currency) return { Currency, Country, ValueLocal: r.ValueLocal ?? null };
    const rate = known?.ValueLocal ? known.Value / known.ValueLocal : 0;
    return rate ? { Currency, Country, ValueLocal: Math.round((r.Value / rate) * 100) / 100 } : { Currency: "BRL", Country, ValueLocal: null };
}

/** Pairs each incoming row with the saved row it stands for: by id, then by the most exact name match. */
function pair(rows: AssetEntry[], saved: AssetEntry[]): (AssetEntry | null)[] {
    const free = new Set(saved);
    const out: (AssetEntry | null)[] = rows.map((r) => {
        const hit = r.Id ? saved.find((s) => s.Id === r.Id) : undefined;
        if (hit) free.delete(hit);
        return hit ?? null;
    });
    for (const key of KEYS) {
        rows.forEach((r, i) => {
            if (out[i]) return;
            const k = key(r);
            const hit = [...free].find((s) => key(s) === k);
            if (hit) { free.delete(hit); out[i] = hit; }
        });
    }
    // A file that does not say the bank: accept the asset name alone when only one saved row has it.
    rows.forEach((r, i) => {
        if (out[i] || r.Institution) return;
        const hits = [...free].filter((s) => fold(s.Asset) === fold(r.Asset));
        if (hits.length === 1) { free.delete(hits[0]); out[i] = hits[0]; }
    });
    return out;
}

export function planNetWorthWrite(history: AssetEntry[], rows: AssetEntry[], mode: WriteMode): NetWorthPlan {
    const plan: NetWorthPlan = { upsert: [], remove: [], added: 0, changed: 0, months: [], noCurve: [], keptCurve: [] };
    const newestFirst = [...history].sort((a, b) => (monthKeyFromDbDate(a.Date) < monthKeyFromDbDate(b.Date) ? 1 : -1));
    const hadCurve = new Set(history.filter((h) => h.ValueCurve != null).map(KEYS[2]));

    const byMonth = new Map<string, AssetEntry[]>();
    rows.forEach((r) => {
        const m = monthKeyFromDbDate(r.Date);
        byMonth.set(m, [...(byMonth.get(m) || []), r]);
    });

    for (const [month, incoming] of [...byMonth].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const all = history.filter((h) => monthKeyFromDbDate(h.Date) === month);
        const saved = monthRows(history, month);
        const date = saved[0]?.Date ?? normalizeDbDateToMonthStart(incoming[0].Date);
        const pairs = pair(incoming, saved);
        const after: AssetEntry[] = [];

        incoming.forEach((r, i) => {
            const was = pairs[i];
            // What the file does not say comes from the same row, or from the last time this asset appeared.
            const known = was ?? newestFirst.find((h) => fold(h.Asset) === fold(r.Asset) && (!r.Institution || fold(h.Institution) === fold(r.Institution))) ?? null;
            const next: AssetEntry = {
                Date: date,
                Classification: r.Classification || known?.Classification || "",
                Institution: r.Institution || known?.Institution || r.Asset,
                ProductType: r.ProductType || (known ? typeOf(known) : r.Asset),
                Asset: r.Asset,
                Value: r.Value,
                ValueCurve: r.ValueCurve ?? was?.ValueCurve ?? null,
                ...moneyOf(r, known),
                ...(was?.Id ? { Id: was.Id } : {}),
            };
            after.push(next);
            const same = was && was.Value === next.Value && (was.ValueCurve ?? null) === next.ValueCurve && was.Classification === next.Classification
                && was.Institution === next.Institution && typeOf(was) === next.ProductType && was.Asset === next.Asset
                && (was.Currency ?? "BRL") === next.Currency && (was.Country ?? "BR") === next.Country && (was.ValueLocal ?? null) === next.ValueLocal;
            if (same) return;
            plan.upsert.push(next);
            if (was) plan.changed++; else plan.added++;
            if (next.ValueCurve == null && hadCurve.has(KEYS[2](next))) plan.noCurve.push(next);
            if (was && was.Value !== next.Value && was.ValueCurve != null && r.ValueCurve == null) plan.keptCurve.push(next);
        });

        const matched = new Set(pairs.filter(Boolean));
        const rest = saved.filter((s) => !matched.has(s));
        if (mode === "replace") plan.remove.push(...all.filter((s) => !matched.has(s)));
        const final = mode === "replace" ? after : [...after, ...rest];
        plan.months.push({
            month, leaving: mode === "replace" ? rest : [],
            before: { count: saved.length, total: total(saved) }, after: { count: final.length, total: total(final) },
        });
    }
    return plan;
}
