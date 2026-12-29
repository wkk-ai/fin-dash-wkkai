"use client";

import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import { Currency, useCurrency } from "@/lib/currency-context";

/** Shows net worth in reais or in dollars (each month by that month's closing dollar). Hidden when there are no rates. */
export default function CurrencyToggle({ className }: { className?: string }) {
    const { t } = useTranslation();
    const { currency, setCurrency, available } = useCurrency();
    if (!available) return null;
    const options: { value: Currency; label: string; hint: string }[] = [
        { value: "BRL", label: "R$", hint: t("currency.brlHint") },
        { value: "USD", label: "US$", hint: t("currency.usdHint") },
    ];
    return (
        <div role="radiogroup" aria-label={t("currency.label")} className={cn("flex items-center rounded-lg border border-border bg-border/40 p-0.5 text-xs sm:text-sm font-bold shrink-0", className)}>
            {options.map((o) => {
                const active = currency === o.value;
                return (
                    <button
                        key={o.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        title={o.hint}
                        onClick={() => setCurrency(o.value)}
                        className={cn(
                            "rounded-md px-3 py-1.5 min-w-11 transition-colors cursor-pointer whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                            active ? "bg-surface text-primary shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                        )}
                    >
                        {o.label}
                    </button>
                );
            })}
        </div>
    );
}
