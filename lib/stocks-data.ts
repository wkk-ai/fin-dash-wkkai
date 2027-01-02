import { supabase } from "./supabase";

/**
 * One file of the daily stock data ("stocks.json", "prices/PETR4.json"), or null when it cannot be read.
 * The files sit in a private bucket: only someone signed in can read them (see supabase/migrations/20270102_private_stocks_bucket.sql).
 */
export async function fetchStockFile<T>(name: string): Promise<T | null> {
    try {
        const { data, error } = await supabase.storage.from("stocks").download(name);
        return error || !data ? null : (JSON.parse(await data.text()) as T);
    } catch {
        return null;
    }
}
