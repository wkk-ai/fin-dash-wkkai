"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslation } from "@/lib/i18n";
import { AssetEntry, BudgetEntry } from "@/types/database";
import {
    Flow, addMonths, alerts, avgSavingsRate, installmentPlans, installmentSchedule, lotteryTotals, merchantOf, monthOf,
    monthsWithData, recurringCharges, reserveMonths, summarize,
} from "@/lib/cashflow";
import { fetchMovements, fetchNetWorth, movementToFlow } from "@/lib/supabase-data";
import { liquidOn } from "@/lib/networth";
import { Card, ChartTooltip, Kpi, monthLabel, pct, useFlowColors } from "@/components/flow/ui";
import FlowTable from "@/components/flow/FlowTable";
import { fetchPlan } from "@/lib/plan-data";
import { ownerSplit, planBudgets, recurringChanges } from "@/lib/insights";
import { HBars } from "@/components/plan/ui";
import PlanFlowStrip from "@/components/plan/PlanFlowStrip";
import { monthLabelTitle, niceTicks, prettyName } from "@/components/flow/ui";

export default function FlowPage() {
    const { t, formatCurrency, formatCompactCurrency, locale } = useTranslation();
    const c = useFlowColors();
    const [flows, setFlows] = useState<Flow[]>([]);
    const [budgets, setBudgets] = useState<BudgetEntry[]>([]);
    const [netWorth, setNetWorth] = useState<AssetEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [month, setMonth] = useState<string>("");
    const [openCat, setOpenCat] = useState<string | null>(null);
    const [showTable, setShowTable] = useState(false);

    const load = useCallback(async () => {
        try {
            const [{ movements, budgets }, nw, plan] = await Promise.all([fetchMovements(), fetchNetWorth().catch(() => []), fetchPlan().catch(() => null)]);
            setFlows(movements.map(movementToFlow).filter((f) => f.txDate));
            // One budget: the plan's spending lines. The old budgets from Settings only count while the plan has none.
            const fromPlan = plan ? planBudgets(plan.plan) : [];
            setBudgets(fromPlan.length ? fromPlan.map((b) => ({ Category: b.category, Budget: b.budget })) : budgets);
            setNetWorth(nw);
        } catch (e) {
            console.error("Error loading cash flow:", e);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
        const onAdd = () => void load();
        window.addEventListener("movement-added", onAdd);
        return () => window.removeEventListener("movement-added", onAdd);
    }, [load]);

    const months = useMemo(() => monthsWithData(flows), [flows]);

    // Month from the link (?m=2026-11), else the latest month with data.
    useEffect(() => {
        if (!months.length) return;
        const fromUrl = new URLSearchParams(window.location.search).get("m");
        setMonth((cur) => (cur && months.includes(cur) ? cur : fromUrl && months.includes(fromUrl) ? fromUrl : months[months.length - 1]));
    }, [months]);

    const go = (m: string) => {
        setMonth(m);
        setOpenCat(null);
        window.history.replaceState(null, "", `?m=${m}`);
    };

    const view = useMemo(() => {
        if (!month) return null;
        const s = summarize(flows, month);
        const prev = summarize(flows, addMonths(month, -1));
        const totalBudget = budgets.reduce((a, b) => a + (Number(b.Budget) || 0), 0);
        const budgetMap = Object.fromEntries(budgets.map((b) => [b.Category, Number(b.Budget) || 0]));
        const monthFlows = flows.filter((f) => monthOf(f.txDate) === month);
        const schedule = installmentSchedule(flows, month);
        const plans = installmentPlans(flows, month);
        const liquid = liquidOn(netWorth, month);
        const avgIncome3 = [0, 1, 2].map((i) => summarize(flows, addMonths(month, -i)).income).filter((v) => v > 0);
        const incomeRef = avgIncome3.length ? avgIncome3.reduce((a, b) => a + b, 0) / avgIncome3.length : 0;
        const trend = Array.from({ length: 12 }, (_, i) => addMonths(month, i - 11))
            .map((m) => ({ m, s: summarize(flows, m) }))
            .filter((x) => x.s.count > 0)
            .map((x) => ({ month: monthLabel(x.m, locale, "short"), income: x.s.income, consumption: x.s.consumption, rate: x.s.savingsRate == null ? null : x.s.savingsRate * 100 }));
        return {
            s, prev, totalBudget, budgetMap, monthFlows, schedule, plans,
            avg6: avgSavingsRate(flows, month, 6),
            alerts: alerts(flows, month, budgets.map((b) => ({ category: b.Category, budget: Number(b.Budget) || 0 }))),
            recurring: recurringCharges(flows, month),
            lottery: lotteryTotals(flows, month),
            owners: ownerSplit(flows, month),
            priceChanges: recurringChanges(flows, month),
            reserve: liquid != null ? reserveMonths(flows, month, liquid) : null,
            commitment: schedule.length && incomeRef > 0 ? schedule[0].value / incomeRef : null,
            trend,
        };
    }, [flows, budgets, netWorth, month, locale]);

    const categories = useMemo(() => Array.from(new Set([...flows.map((f) => f.category), ...budgets.map((b) => b.Category)].filter(Boolean))), [flows, budgets]);

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-[400px]">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            </div>
        );
    }

    if (!view) {
        return (
            <div className="flex flex-col items-center justify-center gap-4 py-20 px-6 text-center">
                <span className="material-symbols-outlined text-[40px] text-slate-400">receipt_long</span>
                <p className="text-base font-bold text-foreground">{t("flow.emptyTitle")}</p>
                <p className="text-sm text-slate-500 max-w-sm">{t("flow.emptyDesc")}</p>
                <Link href="/import#extratos" className="px-5 py-2.5 rounded-lg text-sm font-bold text-white bg-primary hover:bg-primary/90">{t("flow.importCta")}</Link>
            </div>
        );
    }

    const { s, prev } = view;
    const idx = months.indexOf(month);

    // Where the income went: spending, investments and what stayed in the account (one bar, shares of income).
    const totalIn = s.income + s.coupons;
    const left = totalIn - s.consumption - s.investNet;
    const split = [
        { key: "spend", label: t("flow.split.spent"), value: s.consumption, color: c.spend },
        { key: "invest", label: t("flow.split.invested"), value: Math.max(0, s.investNet), color: c.invest },
        { key: "left", label: left >= 0 ? t("flow.split.left") : t("flow.split.fromBalance"), value: Math.abs(left), color: left >= 0 ? c.rest : c.over },
    ].filter((x) => x.value > 0.005);
    const splitBase = Math.max(totalIn, split.reduce((a, x) => a + x.value, 0)) || 1;

    const instTicks = niceTicks(0, Math.max(1, ...view.schedule.map((x) => x.value)));
    const trendTicks = niceTicks(0, Math.max(1, ...view.trend.map((x) => Math.max(x.income, x.consumption))));
    const delta = (cur: number, before: number) => (before > 0 ? (cur - before) / before : null);
    const consDelta = prev.count >= 20 && prev.income > 0 ? delta(s.consumption, prev.consumption) : null;
    const maxCat = Math.max(1, ...s.byCategory.map((x) => Math.max(x.value, view.budgetMap[x.category] || 0)));

    return (
        <div className="flex flex-col gap-6 md:gap-8 min-w-0">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold text-foreground">{t("flow.title")}</h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{t("flow.subtitle")}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center rounded-xl border border-border bg-surface shadow-sm">
                        <button type="button" disabled={idx <= 0} onClick={() => go(months[idx - 1])} className="p-2 text-slate-500 disabled:opacity-30" aria-label={t("flow.prevMonth")}>
                            <span className="material-symbols-outlined">chevron_left</span>
                        </button>
                        <select value={month} onChange={(e) => go(e.target.value)} className="appearance-none bg-transparent px-1 py-2 text-sm font-semibold text-foreground text-center focus:outline-none cursor-pointer">
                            {months.map((m) => <option key={m} value={m}>{monthLabelTitle(m, locale)}</option>)}
                        </select>
                        <button type="button" disabled={idx >= months.length - 1} onClick={() => go(months[idx + 1])} className="p-2 text-slate-500 disabled:opacity-30" aria-label={t("flow.nextMonth")}>
                            <span className="material-symbols-outlined">chevron_right</span>
                        </button>
                    </div>
                    <Link href="/import#extratos" className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm font-bold text-white bg-primary hover:bg-primary/90 shadow-sm">
                        <span className="material-symbols-outlined text-[18px]">upload_file</span>
                        <span className="hidden sm:inline">{t("flow.importCta")}</span>
                    </Link>
                </div>
            </div>

            {/* KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-6">
                <Kpi label={t("flow.kpi.income")} value={formatCurrency(s.income)} hint={s.coupons > 0 ? t("flow.kpi.coupons", { v: formatCurrency(s.coupons) }) : t("flow.kpi.incomeHint")} />
                <Kpi
                    label={t("flow.kpi.consumption")}
                    value={formatCurrency(s.consumption)}
                    hint={consDelta != null ? t("flow.kpi.vsPrev", { v: `${consDelta >= 0 ? "+" : ""}${pct(consDelta)}` }) : view.totalBudget > 0 ? t("flow.kpi.ofBudget", { v: pct(s.consumption / view.totalBudget) }) : undefined}
                    tone={consDelta != null && consDelta > 0.15 ? "bad" : "default"}
                />
                <Kpi label={t("flow.kpi.savingsRate")} value={pct(s.savingsRate)} hint={t("flow.kpi.avg6", { v: pct(view.avg6) })} tone={s.savingsRate != null && view.avg6 != null && s.savingsRate >= view.avg6 ? "good" : "default"} />
                <Kpi label={t("flow.kpi.invested")} value={formatCurrency(s.investNet)} hint={t("flow.kpi.investedHint")} />
            </div>

            {/* Only with the account statement: a card bill alone would look like a cheap month. */}
            {s.income > 0 && <PlanFlowStrip consumption={s.consumption} savings={s.savings} />}

            {/* Waterfall + alerts */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <Card className="lg:col-span-2" title={t("flow.split.title")} subtitle={t("flow.split.subtitle", { v: formatCurrency(totalIn) })}>
                    <div className="flex h-10 w-full gap-[3px] overflow-hidden rounded-lg" role="img" aria-label={t("flow.split.title")}>
                        {split.map((x) => (
                            <div key={x.key} className="h-full first:rounded-l-lg last:rounded-r-lg" style={{ width: `${(x.value / splitBase) * 100}%`, minWidth: 4, background: x.color }} title={`${x.label}: ${formatCurrency(x.value)}`} />
                        ))}
                    </div>
                    <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-5">
                        {split.map((x) => (
                            <div key={x.key} className="min-w-0">
                                <p className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                                    <span className="size-2.5 rounded-sm shrink-0" style={{ background: x.color }} />{x.label}
                                </p>
                                <p className="text-xl font-bold text-foreground tabular-nums mt-1">{formatCurrency(x.value)}</p>
                                <p className="text-xs text-slate-500 tabular-nums">{totalIn > 0 ? t("flow.split.ofIncome", { v: pct(x.value / totalIn, 1) }) : ""}</p>
                            </div>
                        ))}
                    </div>
                    <p className="text-xs text-slate-500 mt-6">{t("flow.split.note")}</p>
                </Card>

                <Card title={t("flow.alerts.title")} subtitle={t("flow.alerts.subtitle")}>
                    {view.alerts.length === 0 ? (
                        <p className="text-sm text-slate-500">{t("flow.alerts.none")}</p>
                    ) : (
                        <ul className="flex flex-col gap-3">
                            {view.alerts.map((a, i) => (
                                <li key={i} className="flex items-start gap-3">
                                    <span className={`material-symbols-outlined text-[20px] ${a.type === "over_budget" ? "text-red-500" : "text-amber-500"}`}>
                                        {a.type === "over_budget" ? "warning" : a.type === "duplicate" ? "content_copy" : a.type === "spike" ? "trending_up" : "shopping_bag"}
                                    </span>
                                    <div className="min-w-0">
                                        <p className="text-sm font-semibold text-foreground">{t(`flow.alerts.${a.type}`, { name: a.title })}</p>
                                        <p className="text-xs text-slate-500 tabular-nums">{t(`flow.alerts.${a.type}Detail`, { v: formatCurrency(a.value) })}</p>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>
            </div>

            {/* Where the money went */}
            <Card title={t("flow.where.title")} subtitle={t("flow.where.subtitle")}>
                <div className="flex flex-col gap-4">
                    {s.byCategory.map((x, i) => {
                        const budget = view.budgetMap[x.category] || 0;
                        const over = budget > 0 && x.value > budget;
                        const merchants = Object.entries(
                            view.monthFlows.filter((f) => f.kind === "expense" && (f.category || "Sem categoria") === x.category)
                                .reduce<Record<string, number>>((acc, f) => { const k = merchantOf(f.counterparty || f.description); acc[k] = (acc[k] || 0) - f.value; return acc; }, {}),
                        ).sort((a, b) => b[1] - a[1]);
                        return (
                            <div key={x.category}>
                                <button type="button" onClick={() => setOpenCat(openCat === x.category ? null : x.category)} className="w-full text-left group">
                                    <div className="flex items-center justify-between text-sm mb-1.5 gap-3">
                                        <span className="font-medium text-foreground flex items-center gap-1.5 min-w-0 flex-1">
                                            <span className="size-2 rounded-full shrink-0" style={{ background: c.categorical[i % c.categorical.length] }} />
                                            <span className="truncate">{x.category}</span>
                                            <span className="material-symbols-outlined text-[16px] text-slate-400 opacity-0 group-hover:opacity-100">{openCat === x.category ? "expand_less" : "expand_more"}</span>
                                        </span>
                                        <span className={`tabular-nums font-bold shrink-0 ${over ? "text-red-500" : "text-foreground"}`}>
                                            {formatCurrency(x.value)}
                                            {budget > 0 && <span className="hidden sm:inline font-normal text-slate-500"> / {formatCurrency(budget)}</span>}
                                        </span>
                                    </div>
                                    <div className="relative h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-visible">
                                        <div className="h-full rounded-full" style={{ width: `${(x.value / maxCat) * 100}%`, background: over ? c.over : c.categorical[i % c.categorical.length] }} />
                                        {budget > 0 && <div className="absolute -top-1 h-[18px] w-0.5 bg-foreground/60" style={{ left: `${(budget / maxCat) * 100}%` }} title={t("flow.where.budget")} />}
                                    </div>
                                </button>
                                {openCat === x.category && (
                                    <ul className="mt-3 ml-4 flex flex-col gap-1.5">
                                        {merchants.map(([name, v]) => (
                                            <li key={name} className="flex justify-between text-xs text-slate-600 dark:text-slate-300">
                                                <span className="truncate">{prettyName(name)}</span>
                                                <span className="tabular-nums">{formatCurrency(v)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        );
                    })}
                    {s.byCategory.length === 0 && <p className="text-sm text-slate-500">{t("flow.where.none")}</p>}
                </div>
            </Card>

            {/* Commitments + recurring + indicators */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:items-start">
                <div className="lg:col-span-2 flex flex-col gap-6 min-w-0">
                <Card title={t("flow.installments.title")} subtitle={t("flow.installments.subtitle", { total: formatCurrency(view.plans.reduce((a, p) => a + p.remainingValue, 0)) })}>
                    {view.schedule.length === 0 ? (
                        <p className="text-sm text-slate-500">{t("flow.installments.none")}</p>
                    ) : (
                        <>
                            <div className="h-[200px]">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={view.schedule.map((x) => ({ month: monthLabel(x.month, locale, "short"), value: x.value }))} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={c.grid} />
                                        <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: c.axis }} />
                                        <YAxis tickLine={false} axisLine={false} width={64} tick={{ fontSize: 11, fill: c.axis }} tickFormatter={(v) => formatCompactCurrency(v)} ticks={instTicks} domain={[0, instTicks[instTicks.length - 1]]} />
                                        <Tooltip
                                            cursor={{ fill: c.dark ? "rgba(255,255,255,0.04)" : "rgba(15,23,42,0.04)" }}
                                            content={({ active, payload }) => active && payload?.length ? <ChartTooltip title={String(payload[0].payload.month)} rows={[{ label: t("flow.value"), value: formatCurrency(Number(payload[0].value)), color: c.spend }]} /> : null}
                                        />
                                        <Bar dataKey="value" fill={c.spend} radius={[3, 3, 0, 0]} maxBarSize={32} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                            <ul className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2">
                                {view.plans.slice(0, 6).map((p) => (
                                    <li key={`${p.merchant}${p.total}${p.perMonth}`} className="flex justify-between gap-3 text-xs">
                                        <span className="truncate text-slate-600 dark:text-slate-300">{p.merchant} <span className="text-slate-400">· {t("flow.installments.left", { n: p.remaining, total: p.total })}</span></span>
                                        <span className="tabular-nums font-semibold text-foreground">{formatCurrency(p.remainingValue)}</span>
                                    </li>
                                ))}
                            </ul>
                        </>
                    )}
                </Card>

                    {view.priceChanges.length > 0 && (
                        <Card title={t("flow.price.title")} subtitle={t("flow.price.subtitle")}>
                            <ul className="flex flex-col divide-y divide-border">
                                {view.priceChanges.map((p) => (
                                    <li key={p.merchant} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0 text-sm">
                                        <span className={`material-symbols-outlined text-[20px] ${p.diff > 0 ? "text-amber-500" : "text-emerald-500"}`}>{p.diff > 0 ? "arrow_upward" : "arrow_downward"}</span>
                                        <span className="flex-1 min-w-0 truncate text-foreground">{prettyName(p.merchant)}</span>
                                        <span className="text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">{formatCurrency(p.before)} → <span className="font-bold text-foreground">{formatCurrency(p.now)}</span></span>
                                    </li>
                                ))}
                            </ul>
                        </Card>
                    )}

                    {view.owners.filter((o) => o.owner).length > 0 && (
                        <Card title={t("flow.owners.title")} subtitle={t("flow.owners.subtitle")}>
                            <HBars items={view.owners.map((o, i) => ({ label: o.owner || t("flow.import.ownerMe"), value: o.consumption, color: c.categorical[i % c.categorical.length], sub: o.income > 0 ? t("flow.owners.income", { v: formatCurrency(o.income) }) : undefined }))} />
                        </Card>
                    )}
                </div>

                <div className="flex flex-col gap-6">
                    <Card title={t("flow.indicators.title")}>
                        <dl className="grid grid-cols-2 gap-4">
                            <div>
                                <dt className="text-xs text-slate-500">{t("flow.indicators.reserve")}</dt>
                                <dd className="text-lg font-bold text-foreground tabular-nums">{view.reserve != null ? t("flow.indicators.months", { n: view.reserve.toLocaleString(locale, { maximumFractionDigits: 1 }) }) : "—"}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-slate-500">{t("flow.indicators.commitment")}</dt>
                                <dd className="text-lg font-bold text-foreground tabular-nums">{pct(view.commitment)}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-slate-500">{t("flow.indicators.lottery")}</dt>
                                <dd className="text-lg font-bold text-foreground tabular-nums">{formatCurrency(view.lottery.month || 0)}</dd>
                                <dd className="text-[11px] text-slate-500">{t("flow.indicators.inYear", { v: formatCurrency(view.lottery.year || 0) })}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-slate-500">{t("flow.indicators.coupons")}</dt>
                                <dd className="text-lg font-bold text-foreground tabular-nums">{formatCurrency(s.coupons)}</dd>
                            </div>
                        </dl>
                    </Card>
                    <Card title={t("flow.recurring.title")} subtitle={t("flow.recurring.subtitle")}>
                        {view.recurring.length === 0 ? (
                            <p className="text-sm text-slate-500">{t("flow.recurring.none")}</p>
                        ) : (
                            <ul className="flex flex-col gap-2">
                                {view.recurring.slice(0, 8).map((r) => (
                                    <li key={r.merchant} className="flex justify-between gap-3 text-sm">
                                        <span className="truncate text-foreground">{prettyName(r.merchant)}{r.perMonthCount >= 3 ? <span className="text-xs text-slate-400"> · {t("flow.recurring.weekly")}</span> : null}</span>
                                        <span className="tabular-nums font-semibold text-foreground">{formatCurrency(r.monthly)}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>
                </div>
            </div>

            {/* 12-month trend */}
            {view.trend.length > 1 && (
                <Card title={t("flow.trend.title")} subtitle={t("flow.trend.subtitle")}>
                    <div className="h-[260px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart data={view.trend} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={c.grid} />
                                <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: c.axis }} />
                                <YAxis yAxisId="v" tickLine={false} axisLine={false} width={72} tick={{ fontSize: 11, fill: c.axis }} tickFormatter={(v) => formatCompactCurrency(v)} ticks={trendTicks} domain={[0, trendTicks[trendTicks.length - 1]]} />
                                <YAxis yAxisId="r" orientation="right" tickLine={false} axisLine={false} width={40} domain={[0, 100]} tick={{ fontSize: 11, fill: c.axis }} tickFormatter={(v) => `${v}%`} />
                                <Tooltip
                                    content={({ active, payload }) => {
                                        if (!active || !payload?.length) return null;
                                        const p = payload[0].payload as (typeof view.trend)[number];
                                        return (
                                            <ChartTooltip title={p.month} rows={[
                                                { label: t("flow.kpi.income"), value: formatCurrency(p.income), color: c.income },
                                                { label: t("flow.kpi.consumption"), value: formatCurrency(p.consumption), color: c.spend },
                                                { label: t("flow.kpi.savingsRate"), value: p.rate == null ? "—" : `${p.rate.toFixed(0)}%`, color: c.invest },
                                            ]} />
                                        );
                                    }}
                                />
                                <Bar yAxisId="v" dataKey="income" fill={c.income} radius={[3, 3, 0, 0]} maxBarSize={22} />
                                <Bar yAxisId="v" dataKey="consumption" fill={c.spend} radius={[3, 3, 0, 0]} maxBarSize={22} />
                                <Line yAxisId="r" dataKey="rate" stroke={c.invest} strokeWidth={2} dot={{ r: 3 }} connectNulls />
                            </ComposedChart>
                        </ResponsiveContainer>
                    </div>
                </Card>
            )}

            {/* Lines */}
            <Card
                title={t("flow.table.title")}
                subtitle={t("flow.table.subtitle", { n: view.monthFlows.length })}
                action={
                    <button type="button" onClick={() => setShowTable((v) => !v)} className="text-sm font-semibold text-primary hover:underline">
                        {showTable ? t("flow.table.hide") : t("flow.table.show")}
                    </button>
                }
            >
                {showTable ? <FlowTable flows={view.monthFlows} categories={categories} onChanged={() => void load()} /> : null}
            </Card>
        </div>
    );
}
