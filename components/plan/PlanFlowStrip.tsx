"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslation } from "@/lib/i18n";
import { useMoney } from "./ui";
import { fetchPlan } from "@/lib/plan-data";
import { PlanState, income, mortgage, spending } from "@/lib/plan";

/** Cash flow: the month's spending and savings next to what the plan counts on. */
export default function PlanFlowStrip({ consumption, savings }: { consumption: number; savings: number }) {
    const { t } = useTranslation();
    const formatCurrency = useMoney();
    const [plan, setPlan] = useState<PlanState | null>(null);

    useEffect(() => {
        fetchPlan().then((p) => setPlan(p.exists ? p.plan : null)).catch(() => setPlan(null));
    }, []);

    if (!plan) return null;
    const planned = spending(plan).avg;
    if (planned <= 0) return null;
    // Before the purchase the plan's surplus has no home payment in it yet.
    const surplus = income(plan).avg - planned - (plan.buy && plan.price > 0 ? mortgage(plan).first : 0);
    const money = (v: number) => formatCurrency(v);
    const over = consumption > planned;

    return (
        <Link href="/plan?tab=spending" className="rounded-xl border border-border bg-surface px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-sm shadow-sm hover:border-primary/50 transition-colors">
            <span className="font-semibold text-foreground flex items-center gap-1.5"><span className="material-symbols-outlined text-[18px] text-primary">flag</span>{t("plan.strip.title")}</span>
            <span className="whitespace-nowrap">
                <span className="text-slate-500 dark:text-slate-400">{t("plan.strip.spent")}</span>{" "}
                <span className={`font-bold tabular-nums ${over ? "text-red-500" : "text-foreground"}`}>{money(consumption)}</span>{" "}
                <span className="text-slate-500 dark:text-slate-400">{t("plan.strip.of", { v: money(planned) })}</span>
            </span>
            <span className="whitespace-nowrap">
                <span className="text-slate-500 dark:text-slate-400">{t("plan.strip.saved")}</span>{" "}
                <span className="font-bold tabular-nums text-foreground">{money(savings)}</span>{" "}
                <span className="text-slate-500 dark:text-slate-400">{t("plan.strip.of", { v: money(surplus) })}</span>
            </span>
            <span className="ml-auto text-primary font-semibold flex items-center gap-1">{t("plan.card.open")}<span className="material-symbols-outlined text-[18px]">arrow_forward</span></span>
        </Link>
    );
}
