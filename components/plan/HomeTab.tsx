"use client";

import { useMemo } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslation } from "@/lib/i18n";
import { addMonthsKey, income, mortgage, project } from "@/lib/plan";
import { Card, ChartTooltip, monthLabel, niceTicks, useFlowColors } from "@/components/flow/ui";
import { PlanData } from "./usePlanData";
import { DeltaBar, Field, Group, HBars, MonthInput, NumInput, SelectInput, SplitBar, useMoney } from "./ui";

export default function HomeTab({ data }: { data: PlanData }) {
    const { t, formatCompactCurrency, locale } = useTranslation();
    const formatCurrency = useMoney();
    const c = useFlowColors();
    const { plan, update, start, liquid } = data;
    const money = (v: number) => formatCurrency(v);
    const loan = mortgage(plan);
    const R = income(plan);
    const from = start?.month || new Date().toISOString().slice(0, 7);
    const buyMonth = plan.buyMonth || from;

    const options = useMemo(() => {
        if (!start) return [];
        const buying = { ...plan, buy: true };
        const mine = project(buying, start).hit;
        const rows = Array.from(new Set([20, 35, 50, plan.downPct])).sort((a, b) => a - b).map((d) => {
            const m = mortgage(buying, d), hit = project(buying, start, { downPct: d }).hit;
            return { key: `${d}`, label: `${d}%`, mine: d === plan.downPct, upfront: m.down + m.costs + (plan.setup || 0), first: m.first, interest: m.interest, hit, delta: hit != null && mine != null ? hit - mine : null };
        });
        const none = project({ ...plan, buy: false }, start).hit;
        return [...rows, { key: "none", label: t("plan.home.noBuy"), mine: false, upfront: 0, first: 0, interest: 0, hit: none, delta: none != null && mine != null ? none - mine : null }];
    }, [plan, start, t]);

    const yearly = loan.schedule.filter((_, i) => i % 12 === 0).map((s, i) => ({ month: addMonthsKey(buyMonth, i * 12), balance: i === 0 ? loan.financed : loan.schedule[i * 12 - 1].balance, payment: s.payment }));
    yearly.push({ month: addMonthsKey(buyMonth, loan.n), balance: 0, payment: loan.last });
    const balTicks = niceTicks(0, loan.financed, 4), payTicks = niceTicks(0, loan.first, 4);
    const investYield = ((1 + plan.realReturnPct / 100) * (1 + plan.inflationPct / 100) - 1) * 100;
    const debtCost = plan.ratePct + (plan.extraRatePct || 0);
    const pctText = (v: number) => `${v.toLocaleString(locale, { maximumFractionDigits: 1 })}%`;
    const upfront = loan.down + loan.costs + (plan.setup || 0);

    const chart = (key: "balance" | "payment", ticks: number[], color: string) => (
        <div className="h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={yearly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={c.grid} />
                    <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: c.axis }} tickFormatter={(m) => String(m).slice(0, 4)} interval={Math.max(0, Math.ceil(yearly.length / 7) - 1)} />
                    <YAxis tickLine={false} axisLine={false} width={72} tick={{ fontSize: 11, fill: c.axis }} tickFormatter={(v) => formatCompactCurrency(v)} ticks={ticks} domain={[0, ticks[ticks.length - 1]]} />
                    <Tooltip content={({ active, payload }) => (active && payload?.length ? <ChartTooltip title={monthLabel(payload[0].payload.month, locale, "short")} rows={[{ label: t(`plan.home.${key}`), value: money(payload[0].payload[key]), color }]} /> : null)} />
                    <Area type="monotone" dataKey={key} stroke={color} strokeWidth={2.5} fill={color} fillOpacity={0.12} isAnimationActive={false} />
                </AreaChart>
            </ResponsiveContainer>
        </div>
    );

    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:items-start">
            <Card className="lg:col-span-2" title={t("plan.home.title")} subtitle={t("plan.home.subtitle")}>
                <div className="flex flex-col gap-7">
                    <Group title={t("plan.home.gProperty")} total={plan.buy ? money(plan.price) : t("plan.noPurchase")} cols={3}>
                        <Field label={t("plan.home.buy")}>
                            <SelectInput value={plan.buy ? "yes" : "no"} onChange={(v) => update({ buy: v === "yes" })} options={[{ value: "yes", label: t("plan.home.buyYes") }, { value: "no", label: t("plan.home.buyNo") }]} />
                        </Field>
                        <Field label={t("plan.home.price")}><NumInput value={plan.price} onChange={(v) => update({ price: v })} /></Field>
                        <Field label={t("plan.home.down")} hint={t("plan.home.downHint", { down: money(loan.down), financed: money(loan.financed) })}><NumInput value={plan.downPct} onChange={(v) => update({ downPct: Math.min(100, v) })} /></Field>
                    </Group>
                    <Group title={t("plan.home.gLoan")} total={t("plan.home.costPerYear", { v: pctText(debtCost) })}>
                        <Field label={t("plan.home.rate")} hint={t("plan.home.rateHint")}><NumInput value={plan.ratePct} onChange={(v) => update({ ratePct: v })} /></Field>
                        <Field label={t("plan.home.extraRate")} hint={t("plan.home.extraRateHint")}><NumInput value={plan.extraRatePct} onChange={(v) => update({ extraRatePct: v })} /></Field>
                        <Field label={t("plan.home.years")}><NumInput value={plan.years} onChange={(v) => update({ years: Math.max(1, Math.round(v)) })} /></Field>
                        <Field label={t("plan.home.system")}>
                            <SelectInput value={plan.system} onChange={(v) => update({ system: v })} options={[{ value: "sac", label: t("plan.home.sac") }, { value: "price", label: t("plan.home.priceSys") }]} />
                        </Field>
                    </Group>
                    <Group title={t("plan.home.gOnce")} total={money(upfront)} cols={3}>
                        <Field label={t("plan.home.costs")} hint={t("plan.home.costsHint", { v: money(loan.costs) })}><NumInput value={plan.costsPct} onChange={(v) => update({ costsPct: v })} /></Field>
                        <Field label={t("plan.home.setup")} hint={t("plan.home.setupHint")}><NumInput value={plan.setup} onChange={(v) => update({ setup: v })} /></Field>
                        <Field label={t("plan.home.when")} hint={t("plan.home.whenHint")}><MonthInput value={buyMonth} from={from} onChange={(v) => update({ buyMonth: v })} /></Field>
                    </Group>
                </div>
            </Card>

            <div className="flex flex-col gap-6 lg:sticky lg:top-24 min-w-0">
                <Card title={t("plan.home.totalCost")} subtitle={money(plan.price + loan.costs + (plan.setup || 0) + loan.interest)}>
                    <SplitBar
                        items={[
                            { label: t("plan.home.downShort"), value: loan.down, color: c.invest, text: formatCompactCurrency(loan.down) },
                            { label: t("plan.home.onceShort"), value: loan.costs + (plan.setup || 0), color: c.muted, text: formatCompactCurrency(loan.costs + (plan.setup || 0)) },
                            { label: t("plan.home.financed"), value: loan.financed, color: c.categorical[3], text: formatCompactCurrency(loan.financed) },
                            { label: t("plan.home.interest"), value: loan.interest, color: c.spend, text: formatCompactCurrency(loan.interest) },
                        ]}
                    />
                    <div className="mt-5">
                        <HBars
                            max={Math.max(R.avg, loan.first, 1)}
                            items={[
                                { label: t("plan.netIncome"), value: R.avg, color: c.income },
                                { label: t("plan.firstPayment"), value: loan.first, color: c.rest, sub: R.avg ? t("plan.home.share", { v: pctText(loan.first / R.avg * 100) }) : undefined },
                                { label: t("plan.home.lastPayment"), value: loan.last, color: c.rest },
                            ]}
                        />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-4 border-l-2 pl-3" style={{ borderColor: c.categorical[3] }}>
                        {t(investYield < debtCost ? "plan.home.debtDearer" : "plan.home.debtCheaper", { invest: pctText(investYield), debt: pctText(debtCost) })}
                    </p>
                    {liquid != null && upfront > liquid && <p className="text-xs text-red-500 mt-2">{t("plan.over.liquidity", { need: money(upfront), have: money(liquid) })}</p>}
                </Card>
            </div>

            <Card className="lg:col-span-3" title={t("plan.home.optionsTitle")} subtitle={t("plan.home.optionsSubtitle")}>
                <div className="overflow-x-auto">
                    <table className="w-full text-sm tabular-nums min-w-[640px]">
                        <thead>
                            <tr className="text-xs text-slate-500 dark:text-slate-400 border-b border-border">
                                <th className="text-left py-2 font-semibold">{t("plan.home.down")}</th>
                                <th className="text-right py-2 font-semibold">{t("plan.home.colUpfront")}</th>
                                <th className="text-right py-2 font-semibold">{t("plan.firstPayment")}</th>
                                <th className="text-right py-2 font-semibold">{t("plan.home.interest")}</th>
                                <th className="text-right py-2 font-semibold">{t("plan.home.colReach")}</th>
                                <th className="text-right py-2 font-semibold w-36">{t("plan.goal.colShift")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {options.map((o) => (
                                <tr key={o.key} className={`border-b border-border last:border-0 ${o.mine ? "font-bold" : ""}`}>
                                    <td className="py-2 text-left">{o.label}{o.mine && <span className="ml-2 rounded-full bg-primary/10 text-primary px-2 py-0.5 text-[11px]">{t("plan.home.yours")}</span>}</td>
                                    <td className={`py-2 text-right ${liquid != null && o.upfront > liquid ? "text-red-500" : ""}`}>{money(o.upfront)}</td>
                                    <td className="py-2 text-right">{money(o.first)}</td>
                                    <td className="py-2 text-right">{formatCompactCurrency(o.interest)}</td>
                                    <td className="py-2 text-right">{o.hit != null && start ? monthLabel(addMonthsKey(start.month, o.hit), locale, "short") : "—"}</td>
                                    <td className="py-2 text-right"><DeltaBar months={o.delta} /></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                {liquid != null && <p className="text-xs text-slate-500 dark:text-slate-400 mt-3">{t("plan.home.liquidNote", { v: money(liquid) })}</p>}
            </Card>

            <div className="lg:col-span-3 grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card title={t("plan.home.balance")}>{chart("balance", balTicks, c.invest)}</Card>
                <Card title={t("plan.home.payment")}>{chart("payment", payTicks, c.rest)}</Card>
            </div>
        </div>
    );
}
