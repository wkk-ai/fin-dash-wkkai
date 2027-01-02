const BASE = (process.env.NODE_ENV === "production" ? "/fin-dash-wkkai" : "") + "/stocks/data/";

/** One file of the daily stock data ("stocks.json", "meta.json"), or null when it cannot be read. */
export async function fetchStockFile<T>(name: string): Promise<T | null> {
    try {
        const r = await fetch(BASE + name);
        return r.ok ? ((await r.json()) as T) : null;
    } catch {
        return null;
    }
}
