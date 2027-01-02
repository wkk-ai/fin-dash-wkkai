"use client";

import { useState } from "react";
import { useTranslation } from "@/lib/i18n";
import { useCurrency } from "@/lib/currency-context";
import { useHub } from "@/components/hub/useHub";
import { ExtraPayCard, SafetyRow, ScenariosCard, TrackCard } from "@/components/plan/Extras";
import { PLAN_TABS, PlanTab, PlanTabs } from "@/components/plan/ui";
import Overview from "@/components/plan/Overview";
import Income from "@/components/plan/Income";
import Spending from "@/components/plan/Spending";
import HomeTab from "@/components/plan/HomeTab";
import Goal from "@/components/plan/Goal";
import Sources from "@/components/plan/Sources";

export default function PlanPage() {
    const { t, formatCompactCurrency } = useTranslation();
    const fx = useCurrency();
    const data = useHub();
    // Tab from the link (?tab=spending), kept in the address without adding history entries.
    // The first paint is the loading spinner on server and browser alike, so reading the address here is safe.
    const [tab, setTab] = useState<PlanTab>(() => {
        if (typeof window === "undefined") return "overview";
        const fromUrl = new URLSearchParams(window.location.search).get("tab") as PlanTab | null;
        return fromUrl && PLAN_TABS.some((x) => x.id === fromUrl) ? fromUrl : "overview";
    });
    const go = (next: PlanTab) => {
        setTab(next);
        window.history.replaceState(window.history.state, "", next === "overview" ? window.location.pathname : `?tab=${next}`);
        window.scrollTo({ top: 0 });
    };

    if (data.loading) {
        return (
            <div className="flex items-center justify-center min-h-[400px]">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            </div>
        );
    }

    if (data.failed) {
        return (
            <div className="flex flex-col items-center justify-center gap-2 py-20 px-6 text-center">
                <span className="material-symbols-outlined text-[40px] text-slate-400">cloud_off</span>
                <p className="text-base font-bold text-foreground">{t("plan.loadError")}</p>
                <p className="text-sm text-slate-500 dark:text-slate-400">{t("plan.loadErrorHint")}</p>
            </div>
        );
    }

    const save = data.saveState;
    return (
        <div className="flex flex-col gap-6 pb-20">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold text-foreground">{t("plan.title", { target: formatCompactCurrency(data.plan.target) })}</h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{fx.foreign ? t("plan.fxNote", { c: t(`currency.name.${fx.currency}`).toLowerCase() }) : t("plan.subtitle")}</p>
                </div>
                <p className={`flex items-center gap-1.5 text-xs font-semibold min-h-5 ${save === "error" ? "text-red-500" : "text-slate-500 dark:text-slate-400"}`} aria-live="polite">
                    {save !== "idle" && <span className="material-symbols-outlined text-[16px]">{save === "saving" ? "sync" : save === "saved" ? "cloud_done" : "error"}</span>}
                    {save !== "idle" && t(`plan.save.${save}`)}
                </p>
            </div>

            {save === "error" && (
                <div role="alert" className="fixed bottom-24 md:bottom-6 left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 items-center gap-3 rounded-xl bg-red-600 px-4 py-3 text-white shadow-lg">
                    <span className="material-symbols-outlined text-[20px] shrink-0">cloud_off</span>
                    <p className="min-w-0 flex-1 text-sm font-semibold">{t("plan.save.kept")}</p>
                    <button type="button" onClick={data.retrySave} className="shrink-0 rounded-lg bg-white px-3 py-2 text-sm font-bold text-red-700 hover:bg-red-50 cursor-pointer">{t("closing.retry")}</button>
                </div>
            )}

            <PlanTabs active={tab} onChange={go} />

            {tab === "overview" && <><Overview data={data} go={go} /><TrackCard h={data} /><SafetyRow h={data} /></>}
            {tab === "income" && <Income data={data} />}
            {tab === "spending" && <Spending data={data} />}
            {tab === "home" && <><HomeTab data={data} /><ExtraPayCard h={data} /><ScenariosCard h={data} /></>}
            {tab === "goal" && <Goal data={data} />}
            {tab === "sources" && <Sources data={data} />}
        </div>
    );
}
