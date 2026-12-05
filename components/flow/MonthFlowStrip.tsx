"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslation } from "@/lib/i18n";
import { Flow, monthOf, summarize, toIso } from "@/lib/cashflow";
import { fetchMovements, movementToFlow } from "@/lib/supabase-data";
import { monthLabel } from "./ui";

/** Net Worth: one line linking the snapshot month to its cash flow (money put in, coupons, savings). */
export default function MonthFlowStrip({ snapshotDate }: { snapshotDate: string }) {
    const { t, formatCurrency, locale } = useTranslation();
    const [flows, setFlows] = useState<Flow[] | null>(null);

    useEffect(() => {
        fetchMovements().then(({ movements }) => setFlows(movements.map(movementToFlow))).catch(() => setFlows([]));
    }, []);

    const iso = toIso(snapshotDate);
    if (!flows || !iso) return null;
    const month = monthOf(iso);
    const s = summarize(flows, month);
    if (s.income <= 0) return null; // no account statement for this month yet

    const item = (label: string, value: number) => (
        <span className="whitespace-nowrap">
            <span className="text-slate-500 dark:text-slate-400">{label}</span>{" "}
            <span className="font-bold text-foreground tabular-nums">{formatCurrency(value)}</span>
        </span>
    );

    return (
        <Link
            href={`/movements?m=${month}`}
            className="rounded-xl border border-border bg-surface px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-sm shadow-sm hover:border-primary/50 transition-colors"
        >
            <span className="font-semibold text-foreground">{t("flow.strip.title", { month: monthLabel(month, locale) })}</span>
            {item(t("flow.strip.invested"), s.investNet)}
            {s.coupons > 0 && item(t("flow.strip.coupons"), s.coupons)}
            {item(t("flow.strip.saved"), s.savings)}
            <span className="ml-auto text-primary font-semibold flex items-center gap-1">
                {t("flow.strip.open")}
                <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </span>
        </Link>
    );
}
