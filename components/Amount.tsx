"use client";

import { AssetEntry } from "@/types/database";
import { moneyText, useCurrency } from "@/lib/currency-context";
import { coinOf, ownAmount } from "@/lib/holding-currency";
import { useTranslation } from "@/lib/i18n";

/**
 * Value of a holding, or of a group held in one other currency: its own amount first and, smaller, what it is worth
 * in the currency the screen is in (`converted` when the screen already worked it out).
 */
export function Amount({ rows, converted }: { rows: AssetEntry[]; converted?: string }) {
    const { formatCurrency, locale } = useTranslation();
    const { hidden, foreign, currency } = useCurrency();
    const shown = converted ?? formatCurrency(rows.reduce((s, r) => s + r.Value, 0));
    const coin = rows.length ? coinOf(rows[0]) : "BRL";
    if (coin === "BRL" || rows.some((r) => coinOf(r) !== coin)) return <>{shown}</>;
    const same = (foreign ? currency : "BRL") === coin;
    return (
        <span className="inline-flex flex-col items-end">
            <span>{moneyText(locale, coin, rows.reduce((s, r) => s + ownAmount(r), 0), hidden)}</span>
            {!same && <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{shown}</span>}
        </span>
    );
}
