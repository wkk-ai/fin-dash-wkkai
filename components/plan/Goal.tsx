"use client";

import { useMemo } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslation } from "@/lib/i18n";
import { PlanState, ProjectOptions, addMonthsKey, project } from "@/lib/plan";
import { Card, ChartTooltip, monthLabel, niceTicks, useFlowColors } from "@/components/flow/ui";
import { PlanData } from "./usePlanData";
import { DeltaBar, Field, Group, NumInput, SelectInput, useMoney } from "./ui";
import { useDuration } from "./Overview";

export default function Goal({ data }: { data: PlanData }) {
    const { t, formatCompactCurrency, locale } = useTranslation();
    const formatCurrency = useMoney();
    const c = useFlowColors();
    const duration = useDuration();
    const { plan, update, start } = data;
    const goal = c.categorical[3];

    const view = useMemo(() => {
        if (!start) return null;
        const pctText = (v: number) => `${v.toLocaleString(locale, { maximumFractionDigits: 1 })}%`;
        const mine = project(plan, start, { full: true });
        const other = project({ ...plan, buy: !plan.buy && plan.price > 0 }, start, { full: true });
        const showOther = plan.price > 0;
        const n = Math.max(mine.points.length, showOther ? other.points.length : 0);
        const chart = Array.from({ length: n }, (_, i) => ({ month: addMonthsKey(start.month, i), mine: mine.points[i] ?? null, other: showOther ? other.points[i] ?? null : null })).filter((_, i) => i % 3 === 0 || i === n - 1);
        const lever = (label: string, patch: Partial<PlanState>, o: ProjectOptions = {}) => {
            const hit = project({ ...plan, ...patch }, start, o).hit;
            return { label, hit, delta: hit != null && mine.hit != null ? hit - mine.hit : null };
        };
        const money = formatCurrency;
        const levers = [
            lever(t("plan.goal.levSpendMore", { v: money(5000) }), {}, { extraSpend: 5000 }),
            lever(t("plan.goal.levSpendLess", { v: money(2000) }), {}, { extraSpend: -2000 }),
            lever(t("plan.goal.levReturn", { v: pctText(plan.realReturnPct - 2) }), { realReturnPct: plan.realReturnPct - 2 }),
            lever(t("plan.goal.levReturn", { v: pctText(plan.realReturnPct + 2) }), { realReturnPct: plan.realReturnPct + 2 }),
            lever(t("plan.goal.levRaise"), { raisePct: 3 }),
            ...(plan.rent > 0 && plan.rentMine ? [lever(t("plan.goal.levNoRent"), { rentMine: false })] : []),
            ...(plan.buy ? [
                lever(t("plan.goal.levRate", { v: pctText(plan.ratePct + 1.5) }), { ratePct: plan.ratePct + 1.5 }),
                lever(t("plan.goal.levLater"), { buyMonth: addMonthsKey(plan.buyMonth || start.month, 12) }),
                lever(t("plan.goal.levNoBuy"), { buy: false }),
            ] : []),
        ];
        return { mine, chart, levers, showOther };
    }, [plan, start, t, formatCurrency, locale]);

    const inputs = (
        <Card className="lg:col-span-1" title={t("plan.goal.title")} subtitle={t("plan.goal.subtitle")}>
            <div className="flex flex-col gap-7">
                <Group title={t("plan.goal.gTarget")} cols={2}>
                    <Field label={t("plan.goal.target")} hint={t("plan.todayMoney")}><NumInput value={plan.target} onChange={(v) => update({ target: v })} /></Field>
                    <Field label={t("plan.goal.owned")} hint={t("plan.goal.ownedHint")}><NumInput value={plan.owned} onChange={(v) => update({ owned: v })} /></Field>
                    <Field label={t("plan.goal.countHome")}>
                        <SelectInput value={plan.countHome ? "yes" : "no"} onChange={(v) => update({ countHome: v === "yes" })} options={[{ value: "yes", label: t("plan.yes") }, { value: "no", label: t("plan.goal.countHomeNo") }]} />
                    </Field>
                </Group>
                <Group title={t("plan.goal.gAssume")} cols={2}>
                    <Field label={t("plan.goal.return")} hint={t("plan.goal.returnHint")}><NumInput value={plan.realReturnPct} onChange={(v) => update({ realReturnPct: v })} /></Field>
                    <Field label={t("plan.goal.inflation")}><NumInput value={plan.inflationPct} onChange={(v) => update({ inflationPct: v })} /></Field>
                    <Field label={t("plan.goal.raise")}><NumInput value={plan.raisePct} onChange={(v) => update({ raisePct: v })} /></Field>
                </Group>
            </div>
        </Card>
    );

    if (!start || !view) return <div className="grid grid-cols-1 gap-6">{inputs}</div>;
    const { mine, chart, levers, showOther } = view;
    // One label per year (or every 2, 3… years), always the same month, so the axis is evenly spaced.
    const yearly = chart.filter((_, i) => i % 4 === 0);
    const yearStep = Math.max(1, Math.ceil(yearly.length / 7));
    const yearTicks = yearly.filter((_, i) => i % yearStep === 0).map((d) => d.month);
    const ticks = niceTicks(0, Math.max(plan.target, ...chart.map((d) => Math.max(d.mine ?? 0, d.other ?? 0))), 4);

    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:items-start">
            {inputs}
            <Card className="lg:col-span-2" title={t("plan.goal.chartTitle")} subtitle={mine.hit != null ? t("plan.over.in", { time: duration(mine.hit) }) : t("plan.over.never")}>
                <div className="flex flex-wrap gap-4 mb-4 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.invest }} />{t("plan.goal.thisPlan")}</span>
                    {showOther && <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.muted }} />{t(plan.buy ? "plan.goal.withoutBuying" : "plan.goal.buying")}</span>}
                    <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: goal }} />{t("plan.goal.target")}</span>
                </div>
                <div className="h-[320px]">
                    <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={c.grid} />
                            <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: c.axis }} tickFormatter={(m) => String(m).slice(0, 4)} ticks={yearTicks} interval={0} />
                            <YAxis tickLine={false} axisLine={false} width={76} tick={{ fontSize: 11, fill: c.axis }} tickFormatter={(v) => formatCompactCurrency(v)} ticks={ticks} domain={[0, ticks[ticks.length - 1]]} />
                            <ReferenceLine y={plan.target} stroke={goal} strokeDasharray="5 4" />
                            <Tooltip
                                content={({ active, payload }) => {
                                    if (!active || !payload?.length) return null;
                                    const d = payload[0].payload as (typeof chart)[number];
                                    const rows = [{ label: t("plan.goal.thisPlan"), value: d.mine == null ? "—" : formatCurrency(d.mine), color: c.invest }];
                                    if (showOther && d.other != null) rows.push({ label: t(plan.buy ? "plan.goal.withoutBuying" : "plan.goal.buying"), value: formatCurrency(d.other), color: c.axis });
                                    return <ChartTooltip title={monthLabel(d.month, locale, "short")} rows={rows} />;
                                }}
                            />
                            {showOther && <Line type="monotone" dataKey="other" stroke={c.muted} strokeWidth={2} strokeDasharray="6 4" dot={false} isAnimationActive={false} />}
                            <Line type="monotone" dataKey="mine" stroke={c.invest} strokeWidth={2.5} dot={false} isAnimationActive={false} />
                        </LineChart>
                    </ResponsiveContainer>
                </div>
            </Card>

            <Card className="lg:col-span-3" title={t("plan.goal.leversTitle")} subtitle={t("plan.goal.leversSubtitle")}>
                <div className="overflow-x-auto">
                    <table className="w-full text-sm tabular-nums min-w-[560px]">
                        <thead>
                            <tr className="text-xs text-slate-500 dark:text-slate-400 border-b border-border">
                                <th className="text-left py-2 font-semibold">{t("plan.goal.colChange")}</th>
                                <th className="text-right py-2 font-semibold">{t("plan.home.colReach")}</th>
                                <th className="text-right py-2 font-semibold">{t("plan.goal.colDiff")}</th>
                                <th className="text-right py-2 font-semibold w-36">{t("plan.goal.colShift")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr className="border-b border-border font-bold">
                                <td className="py-2 text-left">{t("plan.goal.thisPlan")}</td>
                                <td className="py-2 text-right">{mine.hitMonth ? monthLabel(mine.hitMonth, locale, "short") : "—"}</td>
                                <td /><td />
                            </tr>
                            {levers.map((l) => (
                                <tr key={l.label} className="border-b border-border last:border-0">
                                    <td className="py-2 text-left">{l.label}</td>
                                    <td className="py-2 text-right">{l.hit != null ? monthLabel(addMonthsKey(start.month, l.hit), locale, "short") : "—"}</td>
                                    <td className={`py-2 text-right font-semibold ${l.delta == null || l.delta === 0 ? "" : l.delta < 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"}`}>
                                        {l.delta == null ? "" : l.delta === 0 ? t("plan.goal.same") : t(l.delta < 0 ? "plan.goal.earlier" : "plan.goal.later", { time: duration(l.delta) })}
                                    </td>
                                    <td className="py-2 text-right"><DeltaBar months={l.delta} /></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Card>
        </div>
    );
}
