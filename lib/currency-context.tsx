"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { AssetEntry } from "@/types/database";
import { latestRate, monthRate } from "@/lib/insights";
import { Foreign, Rates, fetchRates } from "@/lib/market";
import { monthKeyFromDbDate } from "@/lib/utils";
import { useLanguage } from "@/lib/language-context";
import { axis } from "@/lib/axis-rate";

/**
 * The whole dashboard in reais, dollars or pounds. Totals are stored in reais; another currency is a way of looking at them.
 *
 * - Any amount without a date (today's numbers, the plan, budgets) uses today's rate. The shared money
 *   formatters (useTranslation().formatCurrency, useMoney) do this by themselves.
 * - Amounts that belong to a month (net worth over time) can use today's rate for every month, or each
 *   month's own closing rate. Screens that support the choice convert the numbers themselves with convert()
 *   and print them with format(): never pass an already converted number to the shared formatters.
 * - Screens where money is typed in (closing, settings, import windows) always stay in reais.
 * - Hidden values: every formatter prints dots in place of the digits.
 */
export type Currency = "BRL" | Foreign;
export type FxHistory = "today" | "month";

const KEY = "fin-track-currency", HISTORY_KEY = "fin-track-usd-history", HIDE_KEY = "fin-track-hide";
/** Screens that can be read in another currency. */
const VIEW_PAGES = ["/", "/index", "/portfolio", "/movements", "/plan"];

type Ctx = {
    currency: Currency; setCurrency: (c: Currency) => void; history: FxHistory; setHistory: (h: FxHistory) => void;
    /** Null while loading. */
    rates: Rates | null; applies: boolean; hidden: boolean; setHidden: (h: boolean) => void;
};
export const CurrencyContext = createContext<Ctx>({ currency: "BRL", setCurrency: () => {}, history: "today", setHistory: () => {}, rates: null, applies: false, hidden: false, setHidden: () => {} });

const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* storage unavailable */ } };
/** Fields with money blur through CSS (globals.css), everything printed goes through the formatters. */
const markHidden = (h: boolean) => document.documentElement.classList.toggle("hide-values", h);

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
    const [currency, setCurrencyState] = useState<Currency>("BRL");
    const [history, setHistoryState] = useState<FxHistory>("today");
    const [hidden, setHiddenState] = useState(false);
    const [rates, setRates] = useState<Rates | null>(null);
    const path = ((usePathname() || "/").replace(/^\/fin-dash-wkkai/, "").replace(/\.html$/, "").replace(/\/+$/, "")) || "/";
    const applies = VIEW_PAGES.includes(path);

    useEffect(() => {
        let alive = true;
        try {
            // Read once after mount (localStorage is not available during static render).
            const saved = localStorage.getItem(KEY);
            /* eslint-disable react-hooks/set-state-in-effect */
            if (saved === "USD" || saved === "GBP") setCurrencyState(saved);
            if (localStorage.getItem(HISTORY_KEY) === "month") setHistoryState("month");
            if (localStorage.getItem(HIDE_KEY) === "1") { setHiddenState(true); markHidden(true); }
            /* eslint-enable react-hooks/set-state-in-effect */
        } catch { /* storage unavailable: keep reais */ }
        void fetchRates().then((r) => { if (alive) setRates(r); });
        return () => { alive = false; };
    }, []);

    const setCurrency = useCallback((c: Currency) => { setCurrencyState(c); keep(KEY, c); }, []);
    const setHistory = useCallback((h: FxHistory) => { setHistoryState(h); keep(HISTORY_KEY, h); }, []);
    const setHidden = useCallback((h: boolean) => { setHiddenState(h); markHidden(h); keep(HIDE_KEY, h ? "1" : "0"); }, []);

    const value = useMemo(() => ({ currency, setCurrency, history, setHistory, rates, applies, hidden, setHidden }), [currency, setCurrency, history, setHistory, rates, applies, hidden, setHidden]);
    return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

/** Everything inside stays in reais whatever the switch says: windows and panels where money is typed in. */
export function ReaisOnly({ children }: { children: React.ReactNode }) {
    const ctx = useContext(CurrencyContext);
    const value = useMemo(() => ({ ...ctx, applies: false }), [ctx]);
    return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

/** Money as text. Hidden values keep the symbol and lose the digits, so nothing on the page moves much. */
export function moneyText(locale: string, currency: Currency, value: number, hidden: boolean, options: Intl.NumberFormatOptions = {}): string {
    const f = new Intl.NumberFormat(locale, { style: "currency", currency, ...options });
    if (!hidden) return f.format(value);
    const symbol = f.formatToParts(0).find((p) => p.type === "currency")?.value ?? "";
    return `${symbol} ••••`;
}

/** What this part of the screen is shown in: the currency, its price in reais (1 for reais) and whether values are hidden. */
export function useMoneyView(): { code: Currency; rate: number; hidden: boolean } {
    const { currency, rates, applies, hidden } = useContext(CurrencyContext);
    const table = applies && currency !== "BRL" ? rates?.[currency] : null;
    const rate = table ? latestRate(table) : null;
    // Chart axes of the component being drawn follow the same currency (see lib/axis-rate.ts).
    // A write outside React on purpose: it is read back by niceTicks later in this same component render.
    // eslint-disable-next-line react-hooks/immutability
    axis.rate = rate || 0;
    return rate ? { code: currency, rate, hidden } : { code: "BRL", rate: 1, hidden };
}

/** For screens that convert amounts themselves (anything with a history). `foreign` is false without rates: no guessed numbers. */
export function useCurrency() {
    const { currency, setCurrency, history, setHistory, rates, applies, hidden, setHidden } = useContext(CurrencyContext);
    const { locale } = useLanguage();
    const table = currency !== "BRL" ? rates?.[currency] ?? null : null;
    const today = table ? latestRate(table) : null;
    const foreign = applies && !!today;

    return useMemo(() => {
        /** Rate used for an amount of that month ("2026-11"): today's, or that month's closing one. */
        const rate = (month: string) => (!table ? null : history === "month" ? monthRate(table, month) : today);
        /** An amount in reais of that month, in the chosen currency. Null when the month has no rate. */
        const convert = (value: number, month: string) => { const r = rate(month); return r ? value / r : null; };
        /** Holdings with every value in the chosen currency. Only for display: never save the result. */
        const convertEntries = (entries: AssetEntry[]): AssetEntry[] => {
            if (!foreign) return entries;
            const out: AssetEntry[] = [];
            for (const e of entries) {
                const r = rate(monthKeyFromDbDate(e.Date));
                if (r) out.push({ ...e, Value: e.Value / r, ValueCurve: e.ValueCurve != null ? e.ValueCurve / r : e.ValueCurve });
            }
            return out;
        };
        /** Prints a number that is ALREADY in the chosen currency. */
        const format = (value: number, digits = 2) => moneyText(locale, currency, value, hidden, { minimumFractionDigits: digits, maximumFractionDigits: digits });
        const formatCompact = (value: number) => moneyText(locale, currency, value, hidden, { notation: "compact", maximumFractionDigits: Math.abs(value) >= 1_000_000 ? 1 : 0 });
        return { currency, setCurrency, history, setHistory, foreign, rates, applies, today, rate, convert, convertEntries, format, formatCompact, hidden, setHidden };
    }, [currency, setCurrency, history, setHistory, rates, table, foreign, applies, today, locale, hidden, setHidden]);
}
