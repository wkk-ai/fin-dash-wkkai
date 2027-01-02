"use client";

import { useTranslation } from "@/lib/i18n";
import { summarize } from "@/lib/cashflow";
import { Card, monthLabel, prettyName } from "@/components/flow/ui";
import { HBars, useMoney } from "@/components/plan/ui";
import { useDuration } from "@/components/plan/Overview";
import { usePct } from "./cards";
import type { Hub } from "./useHub";

/** The closed month on one page: net worth, where the change came from, cash flow, plan and what needs a look. */
export default function MonthReport({ h }: { h: Hub }) {
    const { t, locale } = useTranslation();
    const money = useMoney();
    const pct = usePct();
    const duration = useDuration();
    const last = h.snapshots[h.snapshots.length - 1];
    if (!last) return null;
    const s = summarize(h.flows, last.month);
    const ret = h.returns.find((r) => r.month === last.month) || null;
    const delta = h.prev ? last.value - h.prev.value : null;
    const budget = Object.fromEntries(h.budgets.map((b) => [b.category, b.budget]));
    const rows: { label: string; value: string; tone?: "good" | "bad" }[] = [
        { label: t("hub.report.worth"), value: money(last.value) },
        ...(delta != null ? [{ label: t("hub.report.change"), value: `${delta >= 0 ? "+" : "−"}${money(Math.abs(delta))}`, tone: delta >= 0 ? "good" as const : "bad" as const }] : []),
        ...(ret ? [{ label: t("hub.wealth.saved"), value: money(ret.newMoney) }, { label: t("hub.wealth.earned"), value: `${money(ret.gain)} (${pct(h.prev ? ret.gain / h.prev.value : null, 2, true)})` }, ...(ret.fx ? [{ label: t("hub.wealth.fx"), value: money(ret.fx) }] : [])] : []),
        ...(s.income > 0 ? [
            { label: t("flow.kpi.income"), value: money(s.income) },
            { label: t("flow.kpi.consumption"), value: money(s.consumption) },
            { label: t("hub.month.left"), value: `${money(s.savings)} (${pct(s.savingsRate, 0)})`, tone: s.savings >= 0 ? "good" as const : "bad" as const },
        ] : []),
        ...(h.versus ? [{ label: t("hub.plan.title"), value: t(h.versus.months >= 0 ? "hub.plan.ahead" : "hub.plan.behind", { time: duration(h.versus.months) }), tone: h.versus.months >= 0 ? "good" as const : "bad" as const }] : []),
        ...(h.proj?.hitMonth ? [{ label: t("hub.report.goal"), value: monthLabel(h.proj.hitMonth, locale) }] : []),
    ];
    const notes = [
        ...h.warn.filter(() => h.flowMonth === last.month).map((a) => `${t(`flow.alerts.${a.type}`, { name: prettyName(a.title) })}: ${t(`flow.alerts.${a.type}Detail`, { v: money(a.value) })}`),
        ...h.priceChanges.filter(() => h.flowMonth === last.month).map((p) => `${t(p.diff > 0 ? "hub.attention.priceUp" : "hub.attention.priceDown", { name: prettyName(p.merchant) })}: ${money(p.before)} → ${money(p.now)}`),
    ];
    return (
        <Card
            title={t("hub.report.title", { month: monthLabel(last.month, locale) })}
            action={<button type="button" onClick={() => window.print()} className="print:hidden flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-bold text-foreground hover:border-primary/50 cursor-pointer"><span className="material-symbols-outlined text-[16px]">print</span>{t("hub.report.print")}</button>}
        >
            <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
                <dl className="flex flex-col divide-y divide-border text-sm">
                    {rows.map((r) => (
                        <div key={r.label} className="flex justify-between gap-4 py-2 first:pt-0">
                            <dt className="text-slate-500 dark:text-slate-400">{r.label}</dt>
                            <dd className={`font-bold tabular-nums text-right ${r.tone === "good" ? "text-emerald-600 dark:text-emerald-400" : r.tone === "bad" ? "text-red-500" : "text-foreground"}`}>{r.value}</dd>
                        </div>
                    ))}
                </dl>
                <div className="flex flex-col gap-5 min-w-0">
                    {s.byCategory.length > 0 ? (
                        <div>
                            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-3">{t("hub.report.top")}</p>
                            <HBars items={s.byCategory.slice(0, 5).map((c) => ({ label: c.category, value: c.value, color: budget[c.category] > 0 && c.value > budget[c.category] ? "#ef4444" : "#2a78d6", sub: budget[c.category] > 0 ? t("hub.month.ofBudget", { v: money(budget[c.category]) }) : undefined }))} />
                        </div>
                    ) : (
                        <p className="text-sm text-slate-500 dark:text-slate-400">{t("hub.report.noFlow")}</p>
                    )}
                    {notes.length > 0 && (
                        <ul className="flex flex-col gap-1.5 text-sm text-foreground">
                            {notes.slice(0, 5).map((n) => <li key={n} className="flex gap-2"><span className="material-symbols-outlined text-[18px] text-amber-500">warning</span>{n}</li>)}
                        </ul>
                    )}
                </div>
            </div>
        </Card>
    );
}
