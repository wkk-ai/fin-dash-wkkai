import { IndexPoint, parseBcbSeries } from "./insights";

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
