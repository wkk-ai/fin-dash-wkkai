"use client";

import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import { Currency, UsdHistory, useCurrency } from "@/lib/currency-context";

const group = "flex items-center rounded-lg border border-border bg-border/40 p-0.5 text-xs sm:text-sm font-bold shrink-0";
const item = (active: boolean) => cn(
    "rounded-md px-2 sm:px-3 py-1.5 transition-colors cursor-pointer whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
    active ? "bg-surface text-primary shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
);

/** Top bar: the whole dashboard in reais or in dollars. Keeps its space (hidden) on screens that stay in reais. */
export default function CurrencyToggle() {
    const { t } = useTranslation();
    const { currency, setCurrency, available, applies } = useCurrency();
    const shown = available && applies;
    const options: { value: Currency; label: string; hint: string }[] = [
        { value: "BRL", label: "R$", hint: t("currency.brlHint") },
        { value: "USD", label: "US$", hint: t("currency.usdHint") },
    ];
    return (
        <div role="radiogroup" aria-label={t("currency.label")} aria-hidden={!shown} className={cn(group, !shown && "invisible")}>
            {options.map((o) => (
                <button key={o.value} type="button" role="radio" tabIndex={shown ? 0 : -1} aria-checked={currency === o.value} title={o.hint} onClick={() => setCurrency(o.value)} className={item(currency === o.value)}>
                    {o.label}
                </button>
            ))}
        </div>
    );
}

/**
 * Next to anything with a history, and only in the dollar view: every month at today's dollar (same shape as
 * in reais) or each month at its own closing dollar (what it was worth in dollars at the time).
 */
export function UsdHistoryToggle({ className, reserve }: { className?: string; reserve?: boolean }) {
    const { t } = useTranslation();
    const { usd, history, setHistory, available, applies } = useCurrency();
    // `reserve`: keep its place (hidden) while in reais, so nothing jumps when dollars are switched on.
    if (!usd && !(reserve && available && applies)) return null;
    const options: { value: UsdHistory; label: string; short: string; hint: string }[] = [
        { value: "today", label: t("currency.today"), short: t("currency.todayShort"), hint: t("currency.todayHint") },
        { value: "month", label: t("currency.month"), short: t("currency.monthShort"), hint: t("currency.monthHint") },
    ];
    return (
        <div role="radiogroup" aria-label={t("currency.historyLabel")} aria-hidden={!usd} className={cn(group, className, !usd && "invisible")}>
            {options.map((o) => (
                <button key={o.value} type="button" role="radio" tabIndex={usd ? 0 : -1} aria-checked={history === o.value} title={o.hint} onClick={() => setHistory(o.value)} className={item(history === o.value)}>
                    <span className="sm:hidden">{o.short}</span>
                    <span className="hidden sm:inline">{o.label}</span>
                </button>
            ))}
        </div>
    );
}
