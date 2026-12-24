"use client";

import Link from "next/link";
import { ReactNode, useEffect, useState } from "react";
import { useTranslation } from "@/lib/i18n";
import { fetchPlan } from "@/lib/plan-data";
import { planBudgets } from "@/lib/insights";

/** One budget only: once the plan has spending lines tied to categories, they are the budget and the old form steps aside. */
export function BudgetSource({ children }: { children: ReactNode }) {
    const { t, formatCurrency } = useTranslation();
    const [rows, setRows] = useState<{ category: string; budget: number }[] | null>(null);
    useEffect(() => { fetchPlan().then((p) => setRows(planBudgets(p.plan))).catch(() => setRows([])); }, []);
    if (rows === null) return null;
    if (!rows.length) return <>{children}</>;
    return (
        <div className="rounded-xl bg-surface border border-border shadow-sm p-6 flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-xl font-bold text-foreground">{t("settings.budgetFromPlan")}</h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{t("settings.budgetFromPlanHint")}</p>
                </div>
                <Link href="/plan?tab=spending" className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white">{t("settings.budgetOpenPlan")}</Link>
            </div>
            <ul className="grid gap-x-10 gap-y-2 sm:grid-cols-2 text-sm">
                {rows.sort((a, b) => b.budget - a.budget).map((r) => (
                    <li key={r.category} className="flex justify-between gap-3 border-b border-border py-1.5">
                        <span className="text-foreground truncate">{r.category}</span>
                        <span className="font-semibold tabular-nums">{formatCurrency(r.budget)}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}
