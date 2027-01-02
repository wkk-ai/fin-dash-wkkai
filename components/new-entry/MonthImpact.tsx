"use client";

import { useTranslation } from "@/lib/i18n";
import type { MonthChange, WriteMode } from "@/lib/networth-write";
import { formatMonthYear, parseCustomDate } from "@/lib/utils";
import { ReaisOnly } from "@/lib/currency-context";

const SHOWN = 4;

/** Merge or replace, and what each month will look like after saving: shown before anything is written. */
export default function MonthImpact({ months, mode, onModeChange }: { months: MonthChange[]; mode: WriteMode; onModeChange: (m: WriteMode) => void }) {
    return <ReaisOnly><Impact months={months} mode={mode} onModeChange={onModeChange} /></ReaisOnly>;
}

export const monthLabel = (month: string, locale: string) => formatMonthYear(parseCustomDate(`${month}-01`), locale);

function Impact({ months, mode, onModeChange }: { months: MonthChange[]; mode: WriteMode; onModeChange: (m: WriteMode) => void }) {
    const { t, locale, formatCurrency } = useTranslation();
    const leaving = months.flatMap((m) => m.leaving.map((r) => `${r.Asset} (${formatCurrency(r.Value)})`));
    const taken = months.some((m) => m.before.count > 0);
    return (
        <div className="flex flex-col gap-3">
            {taken && (
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("write.question")}>
                    {(["merge", "replace"] as const).map((m) => (
                        <button
                            key={m}
                            type="button"
                            role="radio"
                            aria-checked={mode === m}
                            onClick={() => onModeChange(m)}
                            className={`rounded-xl border-2 px-3 py-2.5 text-left transition-colors cursor-pointer ${
                                mode === m ? "border-primary bg-primary/5" : "border-transparent bg-slate-100 dark:bg-slate-900/60 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                            }`}
                        >
                            <span className="block text-xs font-bold text-foreground">{t(`write.${m}`)}</span>
                            <span className="block text-[11px] leading-snug text-slate-500 dark:text-slate-400 mt-0.5">{t(`write.${m}Hint`)}</span>
                        </button>
                    ))}
                </div>
            )}
            <ul className="flex flex-col gap-1.5 text-xs tabular-nums">
                {months.slice(-SHOWN).map((m) => (
                    <li key={m.month} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                        <span className="font-bold text-foreground">{monthLabel(m.month, locale)}</span>
                        <span className="text-slate-500 dark:text-slate-400">
                            {m.before.count > 0
                                ? t("write.change", { b: formatCurrency(m.before.total), bn: m.before.count, a: formatCurrency(m.after.total), an: m.after.count })
                                : t("write.newMonth", { a: formatCurrency(m.after.total), an: m.after.count })}
                        </span>
                    </li>
                ))}
                {months.length > SHOWN && <li className="text-slate-500 dark:text-slate-400">{t("write.moreMonths", { n: months.length - SHOWN })}</li>}
            </ul>
            {leaving.length > 0 && (
                <p className="text-xs font-medium text-amber-700 dark:text-amber-400 max-h-24 overflow-y-auto">
                    {t("write.leaving", { n: leaving.length, list: leaving.slice(0, 12).join(", ") + (leaving.length > 12 ? "…" : "") })}
                </p>
            )}
        </div>
    );
}
