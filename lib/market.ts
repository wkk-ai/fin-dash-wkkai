import { IndexPoint, UsdRates, parseBcbRates, parseBcbSeries } from "./insights";

const KEY = "fintrack-indices-v1";
const url = (code: number) => `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados/ultimos/60?formato=json`;

export interface Indices { selic: IndexPoint[]; ipca: IndexPoint[] }

/**
 * Monthly Selic (central bank series 4390, % in the month) and monthly IPCA (series 433), last 60 months.
 * Kept for the browser session so every page does not ask the central bank again.
 */
export async function fetchIndices(): Promise<Indices> {
    try {
        const cached = sessionStorage.getItem(KEY);
        if (cached) return JSON.parse(cached) as Indices;
    } catch { /* no storage */ }
    try {
        const [a, b] = await Promise.all([fetch(url(4390)), fetch(url(433))]);
        if (!a.ok || !b.ok) throw new Error("BCB");
        const out: Indices = { selic: parseBcbSeries(await a.json()), ipca: parseBcbSeries(await b.json()) };
        try { sessionStorage.setItem(KEY, JSON.stringify(out)); } catch { /* no storage */ }
        return out;
    } catch {
        return { selic: [], ipca: [] };
    }
}

const USD_KEY = "fintrack-usd-v1";

/**
 * Dollar in reais from the central bank (PTAX, sell): series 3696 is the last rate of each month, series 1 is
 * the latest daily rate (used for a month that has not closed yet). Null when the central bank does not answer:
 * the dollar view is then not offered.
 */
export async function fetchUsd(): Promise<UsdRates | null> {
    try {
        const cached = sessionStorage.getItem(USD_KEY);
        if (cached) return JSON.parse(cached) as UsdRates;
    } catch { /* no storage */ }
    try {
        const from = `01/01/${new Date().getFullYear() - 9}`;
        const [a, b] = await Promise.all([
            fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.3696/dados?formato=json&dataInicial=${from}`),
            fetch("https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados/ultimos/1?formato=json"),
        ]);
        if (!a.ok) throw new Error("BCB");
        const monthly = parseBcbRates(await a.json());
        if (!Object.keys(monthly).length) throw new Error("BCB");
        const last = b.ok ? Object.values(parseBcbRates(await b.json()))[0] ?? null : null;
        const out: UsdRates = { monthly, latest: last };
        try { sessionStorage.setItem(USD_KEY, JSON.stringify(out)); } catch { /* no storage */ }
        return out;
    } catch {
        return null;
    }
}
