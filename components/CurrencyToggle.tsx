"use client";

import { cn } from "@/lib/utils";
import { latestRate } from "@/lib/insights";
import { useTranslation } from "@/lib/i18n";
import { Currency, FxHistory, useCurrency } from "@/lib/currency-context";

const group = "items-center rounded-lg border border-border bg-border/40 p-0.5 text-xs sm:text-sm font-bold shrink-0";
const item = (active: boolean) => cn(
    "rounded-md px-2 min-[1440px]:px-3 py-1.5 transition-colors cursor-pointer whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-40 disabled:cursor-not-allowed",
    active ? "bg-surface text-primary shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
);
export const barTip = "pointer-events-none absolute top-full right-0 mt-1.5 whitespace-nowrap rounded-md bg-slate-900 dark:bg-slate-700 px-2 py-1 text-xs font-semibold text-white shadow-lg opacity-0 transition-opacity duration-100 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100 z-50";

const OPTIONS: { value: Currency; label: string }[] = [{ value: "BRL", label: "R$" }, { value: "USD", label: "US$" }, { value: "GBP", label: "£" }];

/** Top bar: the whole dashboard in reais, dollars or pounds. Keeps its space (hidden) on screens that stay in reais. */
export default function CurrencyToggle() {
    const { t, locale } = useTranslation();
    const { currency, setCurrency, rates, applies, foreign } = useCurrency();
    // Without a rate the screen stays in reais, and the button says so.
    const active = foreign ? currency : "BRL";
    const hint = (c: Currency) => {
        if (c === "BRL") return t("currency.BRL");
        const table = rates?.[c], rate = table ? latestRate(table) : null;
        if (!rate) return t("currency.missing");
        const d = table?.date ? new Date(`${table.date}T12:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC" }) : "—";
        return t("currency.hint", { c: t(`currency.name.${c}`), d, v: new Intl.NumberFormat(locale, { style: "currency", currency: "BRL" }).format(rate) });
    };
    return (
        <>
        {/* Phone: one short list instead of three buttons. */}
        <select
            aria-label={t("currency.label")} aria-hidden={!applies} tabIndex={applies ? 0 : -1} value={active} onChange={(e) => setCurrency(e.target.value as Currency)}
            className={cn("sm:hidden h-9 shrink-0 rounded-lg border border-border bg-border/40 px-1.5 text-base font-bold text-primary cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/60", !applies && "invisible")}
        >
            {OPTIONS.map((o) => <option key={o.value} value={o.value} disabled={o.value !== "BRL" && !!rates && !rates[o.value]}>{o.label}</option>)}
        </select>
        <div role="radiogroup" aria-label={t("currency.label")} aria-hidden={!applies} className={cn(group, "hidden sm:flex", !applies && "invisible")}>
            {OPTIONS.map((o) => (
                <span key={o.value} className="group/tip relative flex">
                    <button type="button" role="radio" tabIndex={applies ? 0 : -1} aria-checked={active === o.value} aria-label={`${o.label}. ${hint(o.value)}`} disabled={o.value !== "BRL" && !!rates && !rates[o.value]} onClick={() => setCurrency(o.value)} className={item(active === o.value)}>
                        {o.label}
                    </button>
                    <span role="tooltip" className={cn(barTip, "hidden sm:block")}>{hint(o.value)}</span>
                </span>
            ))}
        </div>
        </>
    );
}

/** Top bar: covers every amount with dots, for when someone is looking at the screen. */
export function HideValuesButton() {
    const { t } = useTranslation();
    const { hidden, setHidden } = useCurrency();
    const label = t(hidden ? "currency.show" : "currency.hide");
    return (
        <span className="group/tip relative flex shrink-0">
            <button type="button" aria-label={label} aria-pressed={hidden} onClick={() => setHidden(!hidden)} className={cn("flex size-9 items-center justify-center rounded-lg transition-colors cursor-pointer hover:bg-border/60 outline-none focus-visible:ring-2 focus-visible:ring-primary/60", hidden ? "text-primary" : "text-slate-500 dark:text-slate-400")}>
                <span className="material-symbols-outlined text-[20px]">{hidden ? "visibility_off" : "visibility"}</span>
            </button>
            <span role="tooltip" className={cn(barTip, "hidden sm:block")}>{label}</span>
        </span>
    );
}

/**
 * Next to anything with a history, and only outside reais: every month at today's rate (same shape as
 * in reais) or each month at its own closing rate (what it was worth in that currency at the time).
 */
export function FxHistoryToggle({ className, reserve }: { className?: string; reserve?: boolean }) {
    const { t } = useTranslation();
    const { foreign, currency, history, setHistory, applies } = useCurrency();
    // `reserve`: keep its place (hidden) while in reais, so nothing jumps when the currency changes.
    if (!foreign && !(reserve && applies)) return null;
    const c = t(`currency.name.${foreign ? currency : "USD"}`);
    const options: { value: FxHistory; label: string; short: string; hint: string }[] = [
        { value: "today", label: t("currency.today", { c }), short: t("currency.todayShort", { c }), hint: t("currency.todayHint") },
        { value: "month", label: t("currency.month", { c }), short: t("currency.monthShort"), hint: t("currency.monthHint") },
    ];
    return (
        <div role="radiogroup" aria-label={t("currency.historyLabel")} aria-hidden={!foreign} className={cn(group, className ?? "flex", !foreign && "invisible")}>
            {options.map((o) => (
                <button key={o.value} type="button" role="radio" tabIndex={foreign ? 0 : -1} aria-checked={history === o.value} title={o.hint} onClick={() => setHistory(o.value)} className={item(history === o.value)}>
                    <span className="sm:hidden">{o.short}</span>
                    <span className="hidden sm:inline">{o.label}</span>
                </button>
            ))}
        </div>
    );
}
