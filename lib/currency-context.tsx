"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { AssetEntry } from "@/types/database";
import { UsdRates, latestUsd, usdRate } from "@/lib/insights";
import { fetchUsd } from "@/lib/market";
import { monthKeyFromDbDate } from "@/lib/utils";
import { useLanguage } from "@/lib/language-context";
import { axis } from "@/lib/axis-dollar";

/**
 * Dollar view of the whole dashboard. Everything is stored in reais; dollars are only a way of looking at it.
 *
 * - Any amount without a date (today's numbers, the plan, budgets) uses today's dollar. The shared money
 *   formatters (useTranslation().formatCurrency, useMoney) do this by themselves.
 * - Amounts that belong to a month (net worth over time) can use today's dollar for every month, or each
 *   month's own closing dollar. Screens that support the choice convert the numbers themselves with toUsd()
 *   and print them with formatUsd(): never pass an already converted number to the shared formatters.
 * - Screens where money is typed in (closing, settings, import windows) always stay in reais.
 */
export type Currency = "BRL" | "USD";
export type UsdHistory = "today" | "month";

const KEY = "fin-track-currency", HISTORY_KEY = "fin-track-usd-history";
/** Screens that can be read in dollars. */
const VIEW_PAGES = ["/", "/index", "/portfolio", "/movements", "/plan"];

type Ctx = { currency: Currency; setCurrency: (c: Currency) => void; history: UsdHistory; setHistory: (h: UsdHistory) => void; rates: UsdRates | null; applies: boolean };
export const CurrencyContext = createContext<Ctx>({ currency: "BRL", setCurrency: () => {}, history: "today", setHistory: () => {}, rates: null, applies: false });

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
    const [currency, setCurrencyState] = useState<Currency>("BRL");
    const [history, setHistoryState] = useState<UsdHistory>("today");
    const [rates, setRates] = useState<UsdRates | null>(null);
    const path = ((usePathname() || "/").replace(/^\/fin-dash-wkkai/, "").replace(/\.html$/, "").replace(/\/+$/, "")) || "/";
    const applies = VIEW_PAGES.includes(path);

    useEffect(() => {
        let alive = true;
        try {
            // Read once after mount (localStorage is not available during static render).
            /* eslint-disable react-hooks/set-state-in-effect */
            if (localStorage.getItem(KEY) === "USD") setCurrencyState("USD");
            if (localStorage.getItem(HISTORY_KEY) === "month") setHistoryState("month");
            /* eslint-enable react-hooks/set-state-in-effect */
        } catch { /* storage unavailable: keep reais */ }
        fetchUsd().then((r) => { if (alive) setRates(r); });
        return () => { alive = false; };
    }, []);

    const setCurrency = useCallback((c: Currency) => { setCurrencyState(c); try { localStorage.setItem(KEY, c); } catch { /* ignore */ } }, []);
    const setHistory = useCallback((h: UsdHistory) => { setHistoryState(h); try { localStorage.setItem(HISTORY_KEY, h); } catch { /* ignore */ } }, []);

    const value = useMemo(() => ({ currency, setCurrency, history, setHistory, rates, applies }), [currency, setCurrency, history, setHistory, rates, applies]);
    return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

/** Everything inside stays in reais whatever the switch says: windows and panels where money is typed in. */
export function ReaisOnly({ children }: { children: React.ReactNode }) {
    const ctx = useContext(CurrencyContext);
    const value = useMemo(() => ({ ...ctx, applies: false }), [ctx]);
    return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

/** Today's dollar when this part of the screen is in dollars, otherwise null. For the shared money formatters. */
export function useDollarToday(): number | null {
    const { currency, rates, applies } = useContext(CurrencyContext);
    const dollar = applies && currency === "USD" && rates ? latestUsd(rates) : null;
    // Chart axes of the component being drawn follow the same currency (see lib/axis-dollar.ts).
    // A write outside React on purpose: it is read back by niceTicks later in this same component render.
    // eslint-disable-next-line react-hooks/immutability
    axis.dollar = dollar || 0;
    return dollar;
}

/** For screens that convert amounts themselves (anything with a history). `usd` is false without rates: no guessed numbers. */
export function useCurrency() {
    const { currency, setCurrency, history, setHistory, rates, applies } = useContext(CurrencyContext);
    const { locale } = useLanguage();
    const today = rates ? latestUsd(rates) : null;
    const usd = applies && currency === "USD" && !!today;

    return useMemo(() => {
        /** Dollar used for an amount of that month ("2026-11"): today's, or that month's closing one. */
        const rate = (month: string) => (!rates ? null : history === "month" ? usdRate(rates, month) : today);
        /** An amount in reais of that month, in dollars. Null when the month has no rate. */
        const toUsd = (value: number, month: string) => { const r = rate(month); return r ? value / r : null; };
        /** Holdings with every value in dollars. Only for display: never save the result. */
        const convertEntries = (entries: AssetEntry[]): AssetEntry[] => {
            if (!usd) return entries;
            const out: AssetEntry[] = [];
            for (const e of entries) {
                const r = rate(monthKeyFromDbDate(e.Date));
                if (r) out.push({ ...e, Value: e.Value / r, ValueCurve: e.ValueCurve != null ? e.ValueCurve / r : e.ValueCurve });
            }
            return out;
        };
        /** Prints a number that is ALREADY in dollars. */
        const formatUsd = (value: number, digits = 2) => new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
        const formatUsdCompact = (value: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: Math.abs(value) >= 1_000_000 ? 1 : 0 }).format(value);
        return { currency, setCurrency, history, setHistory, usd, available: !!today, applies, today, rate, toUsd, convertEntries, formatUsd, formatUsdCompact };
    }, [currency, setCurrency, history, setHistory, rates, usd, applies, today, locale]);
}
