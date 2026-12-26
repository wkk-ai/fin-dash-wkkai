"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslation } from "@/lib/i18n";
import { addMonthsKey, calendar, missingRows, project, versusBaseline } from "@/lib/plan";
import { Card, ChartTooltip, monthLabel, monthLabelTitle, niceTicks, useFlowColors } from "@/components/flow/ui";
import { PlanData } from "./usePlanData";
import { HBars, PlanTab, SplitBar, useMoney } from "./ui";

export function useDuration() {
    const { t } = useTranslation();
    return (months: number) => {
        const y = Math.floor(Math.abs(months) / 12), m = Math.abs(months) % 12;
        const parts = [y ? t(y === 1 ? "plan.dur.year" : "plan.dur.years", { n: y }) : "", m ? t(m === 1 ? "plan.dur.month" : "plan.dur.months", { n: m }) : ""].filter(Boolean);
        return parts.join(t("plan.dur.and")) || t("plan.dur.months", { n: 0 });
    };
}

export default function Overview({ data, go }: { data: PlanData; go: (tab: PlanTab) => void }) {
    const { t, formatCompactCurrency, locale } = useTranslation();
    const formatCurrency = useMoney();
    const c = useFlowColors();
    const duration = useDuration();
    const { plan, start, baseline, snapshots, liquid, real } = data;
    const goal = c.categorical[3];

    const view = useMemo(() => {
        if (!start) return null;
        const p = project(plan, start, { full: true });
        const history = snapshots.slice(-36);
        const last = p.hit === null ? Math.min(p.points.length - 1, 240) : p.hit + 6;
        const chart = [
            ...history.slice(0, -1).map((s) => ({ month: s.month, real: s.value as number | null, plan: null as number | null })),
            { month: start.month, real: start.value, plan: p.points[0] },
            ...p.points.slice(1, last + 1).map((v, i) => ({ month: addMonthsKey(start.month, i + 1), real: null, plan: v })),
        ];
        return { p, chart, cal: calendar(plan, start), versus: baseline ? versusBaseline(plan, baseline, start) : null };
    }, [plan, start, baseline, snapshots]);

    if (!start || !view) {
        return (
            <Card>
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                    <span className="material-symbols-outlined text-[40px] text-slate-400">account_balance_wallet</span>
                    <p className="text-base font-bold text-foreground">{t("plan.noNetWorth")}</p>
                    <Link href="/import" className="px-5 py-2.5 rounded-lg text-sm font-bold text-white bg-primary hover:bg-primary/90">{t("plan.noNetWorthCta")}</Link>
                </div>
            </Card>
        );
    }

    const { p, chart, cal, versus } = view;
    const R = p.income, G = p.spending, payment = p.loan ? p.loan.first : 0, surplus = p.surplus;
    const progress = Math.max(0.015, Math.min(1, start.value / (plan.target || 1)));
    const milestones = p.hit === null ? [] : [0.25, 0.5, 0.75]
        .map((f) => ({ f, at: p.points.findIndex((v) => v >= plan.target * f) }))
        .filter((m) => m.at > 0 && m.f > progress + 0.04);
    const missing = missingRows(plan).map((r) => r.name);
    if (!plan.carValue) missing.push(t("plan.spend.carValue"));
    if (!plan.salary) missing.unshift(t("plan.income.salary"));
    const upfront = p.loan ? p.loan.down + p.loan.costs + (plan.setup || 0) : 0;
    const yTicks = niceTicks(0, Math.max(plan.target, ...chart.map((d) => d.plan ?? d.real ?? 0)), 4);
    const calTicks = niceTicks(Math.min(0, ...cal.map((m) => m.net)), Math.max(0, ...cal.map((m) => m.net)), 3);

    return (
        <div className="flex flex-col gap-6">
            {/* Goal track */}
            <Card>
                <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
                    <div>
                        <p className="text-sm text-slate-500 dark:text-slate-400">{t("plan.over.reach", { target: formatCompactCurrency(plan.target) })}</p>
                        <p className="text-3xl md:text-4xl font-bold tracking-tight mt-1" style={{ color: goal }}>
                            {p.hitMonth ? monthLabelTitle(p.hitMonth, locale) : t("plan.over.never")}
                        </p>
                        {p.hit !== null && <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{t("plan.over.in", { time: duration(p.hit) })}</p>}
                    </div>
                    <div className="text-sm text-right">
                        {versus ? (
                            <p className={versus.months >= 0 ? "font-bold text-emerald-600 dark:text-emerald-400" : "font-bold text-red-500"}>
                                {t(versus.months >= 0 ? "plan.over.ahead" : "plan.over.behind", { time: duration(versus.months), v: formatCurrency(Math.abs(versus.diff)) })}
                            </p>
                        ) : (
                            <p className="font-semibold text-foreground">{t("plan.over.started", { month: monthLabel(baseline?.month || start.month, locale, "short") })}</p>
                        )}
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t("plan.over.basis", { month: monthLabel(start.month, locale, "short") })}</p>
                    </div>
                </div>
                <div className="relative h-3.5 rounded-full bg-border/70 mt-12 mb-9" aria-hidden>
                    <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${progress * 100}%` }} />
                    <span className="absolute bottom-5 text-xs font-semibold text-foreground whitespace-nowrap" style={{ left: `${Math.min(progress * 100, 70)}%`, transform: progress > 0.12 ? "translateX(-50%)" : undefined }}>
                        {t("plan.over.today", { v: formatCompactCurrency(start.value) })}
                    </span>
                    {milestones.map((m) => (
                        <span key={m.f} className="absolute top-1/2 -translate-y-1/2" style={{ left: `${m.f * 100}%` }}>
                            <span className="block size-2.5 -ml-[5px] rounded-full bg-surface border-2 border-primary" />
                            <span className="absolute top-4 -translate-x-1/2 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">{formatCompactCurrency(plan.target * m.f)} · {addMonthsKey(start.month, m.at).slice(0, 4)}</span>
                        </span>
                    ))}
                    <span className="absolute -right-1 -top-1.5 size-6.5 rounded-full border-4 border-surface" style={{ background: goal, width: 26, height: 26 }} />
                </div>
            </Card>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Real history + plan */}
                <Card className="lg:col-span-2" title={t("plan.over.chartTitle")} subtitle={t("plan.over.chartSubtitle")}>
                    <div className="flex flex-wrap gap-4 mb-4 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.invest }} />{t("plan.over.real")}</span>
                        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: goal }} />{t("plan.over.planned")}</span>
                    </div>
                    <div className="h-[300px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={c.grid} />
                                <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: c.axis }} interval="equidistantPreserveStart" minTickGap={28} tickFormatter={(m) => monthLabel(m, locale, "short")} />
                                <YAxis tickLine={false} axisLine={false} width={76} tick={{ fontSize: 11, fill: c.axis }} tickFormatter={(v) => formatCompactCurrency(v)} ticks={yTicks} domain={[0, yTicks[yTicks.length - 1]]} />
                                <ReferenceLine y={plan.target} stroke={goal} strokeDasharray="5 4" />
                                <Tooltip
                                    content={({ active, payload }) => {
                                        if (!active || !payload?.length) return null;
                                        const d = payload[0].payload as (typeof chart)[number];
                                        const rows = [];
                                        if (d.real != null) rows.push({ label: t("plan.over.real"), value: formatCurrency(d.real), color: c.invest });
                                        if (d.plan != null && d.month !== start.month) rows.push({ label: t("plan.over.planned"), value: formatCurrency(d.plan), color: goal });
                                        return <ChartTooltip title={monthLabel(d.month, locale, "short")} rows={rows} />;
                                    }}
                                />
                                <Area type="monotone" dataKey="real" stroke={c.invest} strokeWidth={2.5} fill={c.invest} fillOpacity={0.12} connectNulls={false} isAnimationActive={false} />
                                <Line type="monotone" dataKey="plan" stroke={goal} strokeWidth={2.5} dot={false} strokeDasharray="6 4" isAnimationActive={false} />
                            </ComposedChart>
                        </ResponsiveContainer>
                    </div>
                </Card>

                {/* What is missing */}
                <div className="rounded-xl p-5 md:p-6 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 flex flex-col gap-2 min-w-0">
                    <h3 className="text-base md:text-lg font-bold text-amber-800 dark:text-amber-300">
                        {missing.length ? t(missing.length === 1 ? "plan.over.missingOne" : "plan.over.missingMany", { n: missing.length }) : t("plan.over.complete")}
                    </h3>
                    {missing.length > 0 && (
                        <>
                            <p className="text-xs text-slate-600 dark:text-slate-300">{t("plan.over.missingHint")}</p>
                            <ul className="text-sm text-foreground list-disc pl-5 space-y-0.5">
                                {missing.slice(0, 7).map((m) => <li key={m}>{m}</li>)}
                                {missing.length > 7 && <li>{t("plan.over.more", { n: missing.length - 7 })}</li>}
                            </ul>
                            <button type="button" onClick={() => go("spending")} className="tap self-start text-sm font-semibold text-primary hover:underline cursor-pointer">{t("plan.over.fill")}</button>
                        </>
                    )}
                    {liquid != null && upfront > liquid && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-2">{t("plan.over.liquidity", { need: formatCurrency(upfront), have: formatCurrency(liquid) })}</p>
                    )}
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Month in bars */}
                <Card title={t("plan.over.monthTitle")} subtitle={t("plan.over.monthSubtitle")}>
                    <HBars
                        max={Math.max(R.avg, G.avg + payment, 1)}
                        items={[
                            { label: t("plan.netIncome"), value: R.avg, color: c.income, sub: real.months ? t("plan.realAvg", { v: formatCurrency(real.income) }) : undefined },
                            { label: t("plan.spendingLabel"), value: G.avg, color: c.spend, sub: real.months ? t("plan.realAvg", { v: formatCurrency(real.consumption) }) : undefined },
                            { label: t("plan.firstPayment"), value: payment, color: c.rest, text: p.loan ? undefined : t("plan.noPurchase") },
                            { label: t("plan.surplus"), value: surplus, color: surplus < 0 ? c.over : c.invest, sub: real.months ? t("plan.realAvg", { v: formatCurrency(real.savings) }) : undefined },
                            { label: t("plan.offAccount"), value: R.offAccountYear / 12, color: c.muted },
                        ]}
                    />
                    <div className="mt-5">
                        <SplitBar
                            items={[
                                { label: t("plan.spendingLabel"), value: G.avg, color: c.spend },
                                { label: t("plan.firstPayment"), value: payment, color: c.rest },
                                { label: t("plan.surplus"), value: Math.max(0, surplus), color: c.invest },
                            ]}
                        />
                    </div>
                    {real.months > 0 && (
                        <Link href={`/movements?m=${real.lastMonth}`} className="tap mt-4 text-xs font-semibold text-primary hover:underline self-start">
                            {t("plan.realLink", { n: real.months })}
                        </Link>
                    )}
                </Card>

                {/* Next 12 months */}
                <Card title={t("plan.over.calTitle")} subtitle={t("plan.over.calSubtitle")}>
                    <div className="h-[250px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={cal} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={c.grid} />
                                <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: c.axis }} interval={0} tickFormatter={(m) => monthLabel(m, locale, "short").split("/")[0]} />
                                <YAxis tickLine={false} axisLine={false} width={68} tick={{ fontSize: 11, fill: c.axis }} tickFormatter={(v) => formatCompactCurrency(v)} ticks={calTicks} domain={[calTicks[0], calTicks[calTicks.length - 1]]} />
                                <ReferenceLine y={0} stroke={c.axis} />
                                <Tooltip
                                    cursor={{ fill: c.dark ? "rgba(255,255,255,0.04)" : "rgba(15,23,42,0.04)" }}
                                    content={({ active, payload }) => {
                                        if (!active || !payload?.length) return null;
                                        const d = payload[0].payload as (typeof cal)[number];
                                        const rows = [{ label: t("plan.over.calLeft"), value: formatCurrency(d.net) }];
                                        if (d.bills > 0) rows.push({ label: t("plan.over.calBills"), value: formatCurrency(d.bills) });
                                        if (d.extra) rows.push({ label: t(`plan.over.${d.extra === "13th" ? "cal13" : "calBonus"}`), value: "✓" });
                                        return <ChartTooltip title={monthLabel(d.month, locale, "short")} rows={rows} />;
                                    }}
                                />
                                <Bar dataKey="net" maxBarSize={34} radius={[3, 3, 0, 0]} isAnimationActive={false}>
                                    {cal.map((m) => <Cell key={m.month} fill={m.net < 0 ? c.over : m.bills > 0 ? c.spend : m.extra ? c.income : c.invest} />)}
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="flex flex-wrap gap-4 mt-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.invest }} />{t("plan.over.calNormal")}</span>
                        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.spend }} />{t("plan.over.calBills")}</span>
                        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.income }} />{t("plan.over.calExtra")}</span>
                    </div>
                </Card>
            </div>
        </div>
    );
}
