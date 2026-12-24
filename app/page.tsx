"use client";

import Link from "next/link";
import { useTranslation } from "@/lib/i18n";
import { Kpi, monthLabel } from "@/components/flow/ui";
import { useMoney } from "@/components/plan/ui";
import { useHub } from "@/components/hub/useHub";
import { AllocationCard, AttentionCard, BillsCard, PlanCard, ReserveCard, ReturnCard, SectionTitle, WealthCard, usePct } from "@/components/hub/cards";

/** Home: one screen that sums up every area and sends you to the page that owns each number. */
export default function Home() {
    const { t, locale } = useTranslation();
    const money = useMoney();
    const pct = usePct();
    const h = useHub();

    if (h.loading) {
        return (
            <div className="flex items-center justify-center min-h-[50vh]">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            </div>
        );
    }

    if (!h.snapshots.length) {
        return (
            <div className="flex flex-col items-center justify-center gap-4 py-20 px-6 text-center">
                <span className="material-symbols-outlined text-[40px] text-slate-400">account_balance_wallet</span>
                <div className="space-y-1 max-w-sm">
                    <p className="text-base font-bold text-foreground">{t("home.noDataTitle")}</p>
                    <p className="text-sm text-slate-500 dark:text-slate-400">{t("home.noDataDesc")}</p>
                </div>
                <Link href="/import" className="mt-1 px-5 py-2.5 rounded-lg text-sm font-bold text-white bg-primary hover:bg-primary/90 shadow-sm transition-colors">
                    {t("home.addFirst")}
                </Link>
            </div>
        );
    }

    const m = h.month;
    const budget = h.budgets.reduce((a, b) => a + b.budget, 0);
    const pending = h.status.filter((s) => !s.done).pop();

    return (
        <div className="flex flex-col gap-5 md:gap-6 pb-20">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <h1 className="text-2xl md:text-3xl font-bold text-foreground">{t("hub.title")}</h1>
                <Link href="/import" className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${pending ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"}`}>
                    <span className="material-symbols-outlined text-[16px]">{pending ? "pending" : "check_circle"}</span>
                    {pending ? t("hub.status.closeMonth", { month: monthLabel(pending.month, locale) }) : t("hub.status.allDone")}
                </Link>
            </div>

            <div className="grid gap-4 md:gap-6 lg:grid-cols-3">
                <WealthCard h={h} className="lg:col-span-2" />
                <PlanCard h={h} />
            </div>

            <SectionTitle icon="swap_horiz" title={m ? t("hub.month.title", { month: monthLabel(m.month, locale) }) : t("nav.movements")} href="/movements" link={t("hub.open")} />
            {m ? (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
                    <Kpi label={t("flow.kpi.income")} value={money(m.income)} />
                    <Kpi label={t("flow.kpi.consumption")} value={money(m.consumption)} tone={budget > 0 && m.consumption > budget ? "bad" : "default"} hint={budget > 0 ? t("hub.month.ofBudget", { v: money(budget) }) : undefined} />
                    <Kpi label={t("hub.month.left")} value={money(m.savings)} tone={m.savings >= 0 ? "good" : "bad"} hint={h.proj ? t("hub.month.planLeft", { v: money(h.proj.surplus) }) : undefined} />
                    <Kpi label={t("flow.kpi.savingsRate")} value={pct(m.savingsRate, 0)} hint={h.real.months > 1 && h.real.income > 0 ? t("hub.month.avg", { n: h.real.months, v: pct(h.real.savings / h.real.income, 0) }) : undefined} />
                </div>
            ) : (
                <p className="text-sm text-slate-500 dark:text-slate-400">{t("hub.month.empty")}</p>
            )}

            <SectionTitle icon="account_balance_wallet" title={t("nav.portfolio")} href="/portfolio" link={t("hub.open")} />
            <div className="grid gap-4 md:gap-6 lg:grid-cols-3">
                <AllocationCard h={h} className="lg:col-span-2" />
                <ReturnCard h={h} />
            </div>

            <SectionTitle icon="upcoming" title={t("hub.ahead")} />
            <div className="grid gap-4 md:gap-6 md:grid-cols-2 lg:grid-cols-3">
                <BillsCard h={h} />
                <ReserveCard h={h} />
                <AttentionCard h={h} className="md:col-span-2 lg:col-span-1" />
            </div>
        </div>
    );
}
