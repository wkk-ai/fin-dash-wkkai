"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AssetEntry } from "@/types/database";
import { UsdRates, usdRate } from "@/lib/insights";
import { fetchUsd } from "@/lib/market";
import { monthKeyFromDbDate } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";

/** Which currency net worth is shown in. Everything is stored in reais; dollars are only a way of looking at it. */
export type Currency = "BRL" | "USD";

const STORAGE_KEY = "fin-track-currency";

type Ctx = { currency: Currency; setCurrency: (c: Currency) => void; rates: UsdRates | null };
const CurrencyContext = createContext<Ctx>({ currency: "BRL", setCurrency: () => {}, rates: null });

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
    const [currency, setCurrencyState] = useState<Currency>("BRL");
    const [rates, setRates] = useState<UsdRates | null>(null);

    useEffect(() => {
        let alive = true;
        try {
            // Read once after mount (localStorage is not available during static render).
            // eslint-disable-next-line react-hooks/set-state-in-effect
            if (localStorage.getItem(STORAGE_KEY) === "USD") setCurrencyState("USD");
        } catch { /* storage unavailable: keep reais */ }
        fetchUsd().then((r) => { if (alive) setRates(r); });
        return () => { alive = false; };
    }, []);

    const setCurrency = useCallback((c: Currency) => {
        setCurrencyState(c);
        try { localStorage.setItem(STORAGE_KEY, c); } catch { /* ignore */ }
    }, []);

    return <CurrencyContext.Provider value={{ currency, setCurrency, rates }}>{children}</CurrencyContext.Provider>;
}

/**
 * The dollar view of net worth. `usd` is true only when the user chose dollars AND the central bank rates
 * arrived: without rates the screen stays in reais instead of showing a guessed number.
 */
export function useCurrency() {
    const { currency, setCurrency, rates } = useContext(CurrencyContext);
    const { locale } = useTranslation();
    const usd = currency === "USD" && !!rates;

    return useMemo(() => {
        /** Dollar of a month ("2026-11"), or null. */
        const rate = (month: string) => (rates ? usdRate(rates, month) : null);
        /** A value in reais as dollars of that month. Null when the month has no rate. */
        const toUsd = (value: number, month: string) => { const r = rate(month); return r ? value / r : null; };
        /** Holdings with every value in dollars of its own month. Only for display: never save the result. */
        const convertEntries = (entries: AssetEntry[]): AssetEntry[] => {
            if (!usd) return entries;
            const out: AssetEntry[] = [];
            for (const e of entries) {
                const r = rate(monthKeyFromDbDate(e.Date));
                if (r) out.push({ ...e, Value: e.Value / r, ValueCurve: e.ValueCurve != null ? e.ValueCurve / r : e.ValueCurve });
            }
            return out;
        };
        const formatUsd = (value: number, digits = 2) => new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
        const formatUsdCompact = (value: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: Math.abs(value) >= 1_000_000 ? 1 : 0 }).format(value);
        return { currency, setCurrency, usd, available: !!rates, rate, toUsd, convertEntries, formatUsd, formatUsdCompact };
    }, [currency, setCurrency, rates, usd, locale]);
}
