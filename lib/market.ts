import { FxRates, IndexPoint, parseBcbRates, parseBcbSeries } from "./insights";

const KEY = "fintrack-indices-v2";
const BCB = "https://api.bcb.gov.br/dados/serie/bcdata.sgs";
/** From a date on: asking for "the last N" is refused above 20. */
const since = (code: number, year: number) => `${BCB}.${code}/dados?formato=json&dataInicial=01/01/${year}`;

export interface Indices { selic: IndexPoint[]; ipca: IndexPoint[] }

/**
 * Monthly Selic (central bank series 4390, % in the month) and monthly IPCA (series 433), last five years.
 * Kept for the browser session so every page does not ask the central bank again.
 */
export async function fetchIndices(): Promise<Indices> {
    try {
        const cached = sessionStorage.getItem(KEY);
        if (cached) return JSON.parse(cached) as Indices;
    } catch { /* no storage */ }
    try {
        const from = new Date().getFullYear() - 5;
        const [a, b] = await Promise.all([fetch(since(4390, from)), fetch(since(433, from))]);
        if (!a.ok || !b.ok) throw new Error("BCB");
        const thisMonth = new Date().toISOString().slice(0, 7);
        // The month still running comes with a partial Selic: it is not a monthly rate yet.
        const closed = (list: IndexPoint[]) => list.filter((p) => p.month < thisMonth);
        const out: Indices = { selic: closed(parseBcbSeries(await a.json())), ipca: closed(parseBcbSeries(await b.json())) };
        try { sessionStorage.setItem(KEY, JSON.stringify(out)); } catch { /* no storage */ }
        return out;
    } catch {
        return { selic: [], ipca: [] };
    }
}

export type Foreign = "USD" | "GBP";
export type Rates = Record<Foreign, FxRates | null>;

const day = (rows: unknown): string | null => {
    const last = Array.isArray(rows) ? String((rows[rows.length - 1] as { data?: string } | undefined)?.data ?? "") : "";
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(last);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

async function dollar(from: number): Promise<FxRates | null> {
    const [a, b] = await Promise.all([fetch(since(3696, from)), fetch(`${BCB}.1/dados/ultimos/1?formato=json`)]);
    if (!a.ok) return null;
    const monthly = parseBcbRates(await a.json());
    if (!Object.keys(monthly).length) return null;
    const rows = b.ok ? await b.json() : [];
    return { monthly, latest: Object.values(parseBcbRates(rows))[0] ?? null, date: day(rows) };
}

/** The pound has no month-end series: the daily one is read whole and the last day of each month is kept. */
async function pound(from: number): Promise<FxRates | null> {
    const a = await fetch(since(21623, from));
    if (!a.ok) return null;
    const rows = await a.json();
    const monthly = parseBcbRates(rows);
    const months = Object.keys(monthly).sort();
    if (!months.length) return null;
    return { monthly, latest: monthly[months[months.length - 1]], date: day(rows) };
}

const FX_KEY = "fintrack-fx-v1";

/**
 * Dollar and pound in reais from the central bank (sell rate): month-end values and the latest day.
 * A currency the central bank did not answer for is null, and is then not offered: never a guessed rate.
 */
export async function fetchRates(): Promise<Rates> {
    try {
        const cached = sessionStorage.getItem(FX_KEY);
        if (cached) return JSON.parse(cached) as Rates;
    } catch { /* no storage */ }
    const from = new Date().getFullYear() - 9;
    const [USD, GBP] = await Promise.all([dollar(from).catch(() => null), pound(from).catch(() => null)]);
    const out: Rates = { USD, GBP };
    if (USD && GBP) try { sessionStorage.setItem(FX_KEY, JSON.stringify(out)); } catch { /* no storage */ }
    return out;
}
