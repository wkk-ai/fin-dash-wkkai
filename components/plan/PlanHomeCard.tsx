"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "@/lib/i18n";
import { useMoney } from "./ui";
import { monthOf, toIso } from "@/lib/cashflow";
import { fetchPlan } from "@/lib/plan-data";
import { PlanState, Start, project, versusBaseline } from "@/lib/plan";
import { monthLabelTitle, useFlowColors } from "@/components/flow/ui";
import { useDuration } from "./Overview";

/** Dashboard: where the latest closing stands on the way to the goal. */
export default function PlanHomeCard({ uniqueDates, dateValues }: { uniqueDates: string[]; dateValues: Record<string, number> }) {
    const { t, formatCompactCurrency, locale } = useTranslation();
    const formatCurrency = useMoney();
    const c = useFlowColors();
    const duration = useDuration();
    const [plan, setPlan] = useState<PlanState | null>(null);
    const [exists, setExists] = useState(false);

    useEffect(() => {
        fetchPlan().then((p) => { setPlan(p.plan); setExists(p.exists); }).catch(() => setPlan(null));
    }, []);

    const view = useMemo(() => {
        if (!plan || !exists || !uniqueDates.length) return null;
        const points: Start[] = uniqueDates.map((d) => ({ month: monthOf(toIso(d) || ""), value: dateValues[d] || 0 }));
        const start = points[points.length - 1];
        const baseline = points.find((p) => p.month === plan.baselineMonth) || start;
        return { start, p: project(plan, start), versus: versusBaseline(plan, baseline, start) };
    }, [plan, exists, uniqueDates, dateValues]);

    if (!plan) return null;
    const goal = c.categorical[3];

    if (!view) {
        return (
            <Link href="/plan" className="rounded-xl border border-border bg-surface px-5 py-4 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-sm shadow-sm hover:border-primary/50 transition-colors">
                <span className="material-symbols-outlined text-primary">flag</span>
                <span className="font-semibold text-foreground">{t("plan.card.empty")}</span>
                <span className="ml-auto text-primary font-semibold flex items-center gap-1">{t("plan.card.create")}<span className="material-symbols-outlined text-[18px]">arrow_forward</span></span>
            </Link>
        );
    }

    const { start, p, versus } = view;
    const progress = Math.max(0.015, Math.min(1, start.value / (plan.target || 1)));
    return (
        <Link href="/plan" className="rounded-xl border border-border bg-surface p-5 md:p-6 shadow-sm hover:border-primary/50 transition-colors flex flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
                <div>
                    <p className="text-sm font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[18px] text-primary">flag</span>
                        {t("plan.title", { target: formatCompactCurrency(plan.target) })}
                    </p>
                    <p className="text-2xl md:text-3xl font-bold tracking-tight mt-1" style={{ color: goal }}>
                        {p.hitMonth ? monthLabelTitle(p.hitMonth, locale) : t("plan.over.never")}
                    </p>
                </div>
                <div className="text-sm text-right">
                    {versus && (
                        <p className={versus.months >= 0 ? "font-bold text-emerald-600 dark:text-emerald-400" : "font-bold text-red-500"}>
                            {t(versus.months >= 0 ? "plan.over.ahead" : "plan.over.behind", { time: duration(versus.months), v: formatCurrency(Math.abs(versus.diff)) })}
                        </p>
                    )}
                    <p className="text-slate-500 dark:text-slate-400">{t("plan.card.surplus", { v: formatCurrency(p.surplus) })}</p>
                </div>
            </div>
            <div className="flex items-center gap-3">
                <div className="relative flex-1 h-3 rounded-full bg-border/70 overflow-hidden">
                    <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${progress * 100}%` }} />
                </div>
                <span className="text-sm font-bold tabular-nums text-foreground whitespace-nowrap">{(progress * 100).toLocaleString(locale, { maximumFractionDigits: 1 })}%</span>
                <span className="text-primary font-semibold text-sm flex items-center gap-1 whitespace-nowrap">{t("plan.card.open")}<span className="material-symbols-outlined text-[18px]">arrow_forward</span></span>
            </div>
        </Link>
    );
}
