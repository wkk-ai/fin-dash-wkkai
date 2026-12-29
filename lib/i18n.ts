"use client";

import { useCallback } from "react";
import { useLanguage } from "./language-context";
import { useDollarToday } from "./currency-context";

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

    // All values are stored in reais. With the dollar view on, amounts are shown at today's dollar.
    const dollar = useDollarToday();

    const formatCurrency = useCallback(
        (value: number) => dollar
            ? new Intl.NumberFormat(locale, { style: "currency", currency: "USD" }).format(value / dollar)
            : new Intl.NumberFormat(locale, { style: "currency", currency: "BRL" }).format(value),
        [locale, dollar]
    );

    /** Short money label for chart axes and donut centres, e.g. "R$ 750 mil", "R$ 1,2 mi". */
    const formatCompactCurrency = useCallback(
        (value: number) =>
            new Intl.NumberFormat(locale, {
                style: "currency",
                currency: dollar ? "USD" : "BRL",
                notation: "compact",
                maximumFractionDigits: Math.abs(dollar ? value / dollar : value) >= 1_000_000 ? 1 : 0,
            }).format(dollar ? value / dollar : value),
        [locale, dollar]
    );

    return { t, locale, formatCurrency, formatCompactCurrency };
}
