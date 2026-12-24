"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslation } from "@/lib/i18n";
import { BudgetEntry } from "@/types/database";
import { Flow, avgSavingsRate, monthOf, netWorthBridge, summarize, toIso } from "@/lib/cashflow";
import { fetchMovements, movementToFlow } from "@/lib/supabase-data";
import { Card, ChartTooltip, Kpi, monthLabel, niceTicks, pct, useFlowColors } from "./ui";

/**
 * Home: how the month's net worth change splits into "what you saved from income" and "the rest"
 * (market, yields, FGTS and pension deposits, date gaps between prints and statements).
 */
export default function FlowBridgeSection({ uniqueDates, dateValues }: { uniqueDates: string[]; dateValues: Record<string, number> }) {
    const { t, formatCurrency, formatCompactCurrency, locale } = useTranslation();
    const c = useFlowColors();
    const [flows, setFlows] = useState<Flow[] | null>(null);
    const [budgets, setBudgets] = useState<BudgetEntry[]>([]);

    useEffect(() => {
        const load = () => fetchMovements()
            .then(({ movements, budgets }) => { setFlows(movements.map(movementToFlow)); setBudgets(budgets); })
            .catch(() => setFlows([]));
        load();
        window.addEventListener("movement-added", load);
        return () => window.removeEventListener("movement-added", load);
    }, []);

    // Net worth snapshots by month (01/Nov/26 = close of November).
    const snapshots = useMemo(() => uniqueDates.map((d) => ({ date: d, month: monthOf(toIso(d) || ""), value: dateValues[d] || 0 })), [uniqueDates, dateValues]);

    const bridges = useMemo(() => {
        if (!flows) return [];
        return snapshots.slice(1).map((s, i) => {
            const b = netWorthBridge(flows, s.month, s.value - snapshots[i].value);
            // Only months with the account statement (income present); a card bill alone would mislead.
            const hasFlows = summarize(flows, s.month).income > 0;
            return { ...b, hasFlows };
        }).filter((b) => b.hasFlows).slice(-12);
    }, [flows, snapshots]);

    if (!flows || !bridges.length) return null;

    const last = bridges[bridges.length - 1];
    const s = summarize(flows, last.month);
    const avg = avgSavingsRate(flows, last.month, 6);
    const totalBudget = budgets.reduce((a, b) => a + (Number(b.Budget) || 0), 0);
    // Stacked by sign: the axis must cover the sum of the positive parts and the sum of the negative parts.
    const ticks = niceTicks(
        Math.min(0, ...bridges.map((b) => Math.min(b.savings, 0) + Math.min(b.rest, 0))),
        Math.max(0, ...bridges.map((b) => Math.max(b.savings, 0) + Math.max(b.rest, 0))),
    );
    const chart = bridges.map((b) => ({ month: monthLabel(b.month, locale, "short"), savings: b.savings, rest: b.rest, delta: b.delta }));

    return (
        <div className="flex flex-col gap-6">
            <div className="flex items-end justify-between gap-4">
                <div>
                    <h2 className="text-xl md:text-2xl font-bold text-foreground">{t("flow.bridge.title")}</h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{t("flow.bridge.subtitle", { month: monthLabel(last.month, locale) })}</p>
                </div>
                <Link href={`/movements?m=${last.month}`} className="text-sm font-semibold text-primary hover:underline shrink-0">{t("flow.bridge.open")}</Link>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-6">
                <Kpi label={t("flow.kpi.savingsRate")} value={pct(s.savingsRate)} hint={t("flow.kpi.avg6", { v: pct(avg) })} />
                <Kpi
                    label={t("flow.kpi.consumption")}
                    value={formatCurrency(s.consumption)}
                    hint={totalBudget > 0 ? t("flow.kpi.ofBudget", { v: pct(s.consumption / totalBudget) }) : undefined}
                    tone={totalBudget > 0 && s.consumption > totalBudget ? "bad" : "default"}
                />
                <Kpi label={t("flow.bridge.delta")} value={formatCurrency(last.delta)} hint={t("flow.bridge.deltaHint")} />
                <Kpi label={t("flow.kpi.invested")} value={formatCurrency(s.investNet)} hint={s.coupons > 0 ? t("flow.kpi.coupons", { v: formatCurrency(s.coupons) }) : undefined} />
            </div>

            <Card title={t("flow.bridge.chartTitle")} subtitle={t("flow.bridge.chartSubtitle")}>
                <div className="flex flex-wrap gap-4 mb-4 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.income }} />{t("flow.bridge.savings")}</span>
                    <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.rest }} />{t("flow.bridge.rest")}</span>
                </div>
                <div className="h-[260px]">
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chart} stackOffset="sign" margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={c.grid} />
                            <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: c.axis }} />
                            <YAxis tickLine={false} axisLine={false} width={72} tick={{ fontSize: 11, fill: c.axis }} tickFormatter={(v) => formatCompactCurrency(v)} ticks={ticks} domain={[ticks[0], ticks[ticks.length - 1]]} />
                            <ReferenceLine y={0} stroke={c.axis} />
                            <Tooltip
                                cursor={{ fill: c.dark ? "rgba(255,255,255,0.04)" : "rgba(15,23,42,0.04)" }}
                                content={({ active, payload }) => {
                                    if (!active || !payload?.length) return null;
                                    const p = payload[0].payload as (typeof chart)[number];
                                    return (
                                        <ChartTooltip
                                            title={p.month}
                                            rows={[
                                                { label: t("flow.bridge.savings"), value: formatCurrency(p.savings), color: c.income },
                                                { label: t("flow.bridge.rest"), value: formatCurrency(p.rest), color: c.rest },
                                                { label: t("flow.bridge.delta"), value: formatCurrency(p.delta) },
                                            ]}
                                        />
                                    );
                                }}
                            />
                            <Bar dataKey="savings" stackId="a" fill={c.income} maxBarSize={36} radius={[3, 3, 0, 0]}>
                                {chart.map((d, i) => <Cell key={i} fill={c.income} />)}
                            </Bar>
                            <Bar dataKey="rest" stackId="a" fill={c.rest} maxBarSize={36} radius={[3, 3, 0, 0]} />
                        </BarChart>
                    </ResponsiveContainer>
                </div>
                <p className="text-xs text-slate-500 mt-3">{t("flow.bridge.note")}</p>
            </Card>
        </div>
    );
}
