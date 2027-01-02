"use client";

import { useCallback } from "react";
import { useLanguage } from "./language-context";
import { moneyText, useMoneyView } from "./currency-context";

export type Locale = "pt-BR" | "en-US" | "es-ES";

function getNested(obj: Record<string, unknown>, path: string): string | undefined {
    const parts = path.split(".");
    let current: unknown = obj;
    for (const p of parts) {
        if (current == null || typeof current !== "object") return undefined;
        current = (current as Record<string, unknown>)[p];
    }
    return typeof current === "string" ? current : undefined;
}

function interpolate(str: string, vars: Record<string, string | number>): string {
    return str.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`));
}

export function useTranslation() {
    const { locale, messages } = useLanguage();

    const t = useCallback(
        (key: string, vars?: Record<string, string | number>): string => {
            const msg = getNested(messages as Record<string, unknown>, key);
            const s = msg ?? key;
            return vars ? interpolate(s, vars) : s;
        },
        [messages]
    );

    // All totals are stored in reais. In another currency, amounts are shown at today's rate.
    const { code, rate, hidden } = useMoneyView();

    const formatCurrency = useCallback((value: number) => moneyText(locale, code, value / rate, hidden), [locale, code, rate, hidden]);

    /** Short money label for chart axes and donut centres, e.g. "R$ 750 mil", "R$ 1,2 mi". */
    const formatCompactCurrency = useCallback(
        (value: number) => moneyText(locale, code, value / rate, hidden, { notation: "compact", maximumFractionDigits: Math.abs(value / rate) >= 1_000_000 ? 1 : 0 }),
        [locale, code, rate, hidden]
    );

    return { t, locale, formatCurrency, formatCompactCurrency };
}
