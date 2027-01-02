import type { AssetEntry, CountryCode, HoldingCurrency } from "@/types/database";
import { monthRate, type FxRates } from "./insights";
import { monthKeyFromDbDate } from "./utils";

/** What a holding can be kept in, and the country it usually belongs to. */
export const COINS: { code: HoldingCurrency; symbol: string; home: CountryCode }[] = [
    { code: "BRL", symbol: "R$", home: "BR" }, { code: "GBP", symbol: "£", home: "GB" }, { code: "USD", symbol: "US$", home: "US" },
];
export const COUNTRIES: CountryCode[] = ["BR", "GB", "US"];
export const symbolOf = (c: HoldingCurrency) => COINS.find((x) => x.code === c)!.symbol;
export const homeOf = (c: HoldingCurrency) => COINS.find((x) => x.code === c)!.home;

type Table = Partial<Record<HoldingCurrency, FxRates | null>> | null;
const cents = (v: number) => Math.round(v * 100) / 100;

export const coinOf = (e: AssetEntry): HoldingCurrency => e.Currency ?? "BRL";
export const countryOf = (e: AssetEntry): CountryCode => e.Country ?? "BR";
/** The amount in the holding's own currency. */
export const ownAmount = (e: AssetEntry): number => (coinOf(e) === "BRL" ? e.Value : e.ValueLocal ?? 0);

/** Price in reais of a currency for a month: its closing rate, or the latest one for a month still open. */
export function priceOf(rates: Table, coin: HoldingCurrency, month: string): number | null {
    if (coin === "BRL") return 1;
    const t = rates?.[coin];
    return t ? monthRate(t, month) : null;
}

/** A new amount typed in the holding's own currency, kept at the rate the row was saved with. */
export function withOwnAmount(e: AssetEntry, amount: number): AssetEntry {
    if (coinOf(e) === "BRL") return { ...e, Value: amount };
    const rate = e.ValueLocal ? e.Value / e.ValueLocal : 0;
    return { ...e, ValueLocal: amount, Value: cents(amount * rate) };
}

/**
 * Rows whose Value is in their own currency become rows in reais that also keep the own amount.
 * `missing` lists the currencies with no rate: those rows must not be saved.
 */
export function priceRows(rows: AssetEntry[], rates: Table): { rows: AssetEntry[]; missing: HoldingCurrency[] } {
    const missing = new Set<HoldingCurrency>();
    const out = rows.map((r) => {
        const coin = r.Currency;
        if (!coin || coin === "BRL" || r.ValueLocal != null) return r;
        const rate = priceOf(rates, coin, monthKeyFromDbDate(r.Date));
        if (!rate) { missing.add(coin); return { ...r, ValueLocal: r.Value, Value: 0 }; }
        return { ...r, ValueLocal: r.Value, Value: cents(r.Value * rate) };
    });
    return { rows: out, missing: [...missing] };
}

/**
 * How much of a month's change came only from exchange rates: what was held before, times the change in the price
 * of its currency. In reais. A holding that left the month has no new price, so it does not count.
 */
export function fxEffect(before: AssetEntry[], after: AssetEntry[]): number {
    const key = (e: AssetEntry) => [coinOf(e), e.Institution, e.Asset].join("|");
    const sum = (list: AssetEntry[]) => {
        const m = new Map<string, { reais: number; own: number }>();
        for (const e of list) {
            if (coinOf(e) === "BRL" || !e.ValueLocal) continue;
            const x = m.get(key(e)) ?? { reais: 0, own: 0 };
            m.set(key(e), { reais: x.reais + e.Value, own: x.own + e.ValueLocal });
        }
        return m;
    };
    const was = sum(before), now = sum(after);
    let total = 0;
    was.forEach((b, k) => { const a = now.get(k); if (a?.own && b.own) total += b.own * (a.reais / a.own - b.reais / b.own); });
    return cents(total);
}
