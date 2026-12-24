"use client";

import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslation } from "@/lib/i18n";
import { Scenario, currentScenario, extraChoice, runScenario } from "@/lib/insights";
import { addMonthsKey } from "@/lib/plan";
import { Card, ChartTooltip, monthLabel, niceTicks, useFlowColors } from "@/components/flow/ui";
import { BillsCard, ReserveCard } from "@/components/hub/cards";
import type { Hub } from "@/components/hub/useHub";
import { DeltaBar, Field, HBars, MonthInput, NumInput, inputClass, useMoney } from "./ui";
import { useDuration } from "./Overview";

/** Each closing since the plan was set: above or below the path drawn that day. */
export function TrackCard({ h }: { h: Hub }) {
    const { t, formatCompactCurrency, locale } = useTranslation();
    const money = useMoney();
    const c = useFlowColors();
    const data = h.track.slice(-24);
    if (!h.hasPlan) return null;
    const vals = data.map((d) => d.diff);
    const ticks = data.length ? niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), 4) : [0];
    return (
        <Card title={t("plan.track.title")} subtitle={t("plan.track.subtitle")}>
            {data.length < 2 ? <p className="text-sm text-slate-500 dark:text-slate-400">{t("plan.track.empty")}</p> : (
                <div className="h-52 -ml-2">
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                            <CartesianGrid stroke={c.grid} strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="month" tick={{ fill: c.axis, fontSize: 11 }} tickLine={false} axisLine={false} interval="equidistantPreserveStart" minTickGap={24} tickFormatter={(m) => monthLabel(m, locale, "short")} />
                            <YAxis ticks={ticks} domain={[ticks[0], ticks[ticks.length - 1]]} tick={{ fill: c.axis, fontSize: 11 }} tickLine={false} axisLine={false} width={66} tickFormatter={(v) => formatCompactCurrency(v)} />
                            <ReferenceLine y={0} stroke={c.axis} />
                            <Tooltip cursor={{ fill: c.grid, opacity: 0.4 }} content={({ active, payload }) => {
                                if (!active || !payload?.length) return null;
                                const d = payload[0].payload as (typeof data)[number];
                                return <ChartTooltip title={monthLabel(d.month, locale)} rows={[
                                    { label: t("hub.wealth.real"), value: money(d.actual), color: c.invest },
                                    { label: t("hub.wealth.plan"), value: money(d.expected), color: c.categorical[3] },
                                    { label: t("plan.track.diff"), value: `${d.diff >= 0 ? "+" : "−"}${money(Math.abs(d.diff))}`, color: d.diff >= 0 ? c.income : c.over },
                                ]} />;
                            }} />
                            <Bar dataKey="diff" maxBarSize={36} isAnimationActive={false}>
                                {data.map((d) => <Cell key={d.month} fill={d.diff >= 0 ? c.income : c.over} />)}
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            )}
        </Card>
    );
}

/** Extra money each month: into the loan or into investments? */
export function ExtraPayCard({ h }: { h: Hub }) {
    const { t } = useTranslation();
    const money = useMoney();
    const duration = useDuration();
    const c = useFlowColors();
    const { plan, update } = h;
    const res = useMemo(() => extraChoice(plan, plan.extraPay || 0), [plan]);
    if (!(plan.price > 0)) return null;
    const better = res ? (res.amortize >= res.invest ? "amortize" : "invest") : null;
    return (
        <Card className="lg:col-span-3" title={t("plan.extra.title")} subtitle={t("plan.extra.subtitle")}>
            <div className="grid gap-6 lg:grid-cols-[220px_1fr] lg:items-start">
                <Field label={t("plan.extra.amount")}><NumInput value={plan.extraPay || 0} onChange={(v) => update({ extraPay: v })} ariaLabel={t("plan.extra.amount")} /></Field>
                {!res ? <p className="text-sm text-slate-500 dark:text-slate-400 lg:pt-7">{t("plan.extra.empty")}</p> : (
                    <div className="flex flex-col gap-4 min-w-0">
                        <HBars items={[
                            { label: t("plan.extra.amortize"), sub: t("plan.extra.paidIn", { time: duration(res.payoffMonths) }), value: res.amortize, color: better === "amortize" ? c.income : c.muted },
                            { label: t("plan.extra.invest"), sub: t("plan.extra.paidIn", { time: duration(res.months) }), value: res.invest, color: better === "invest" ? c.income : c.muted },
                        ]} />
                        <p className="text-sm font-semibold text-foreground">
                            {t(better === "amortize" ? "plan.extra.winAmortize" : "plan.extra.winInvest", { v: money(Math.abs(res.amortize - res.invest)), years: Math.round(res.months / 12) })}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{t("plan.extra.note", { a: money(res.interestAmortize), b: money(res.interestInvest) })}</p>
                    </div>
                )}
            </div>
        </Card>
    );
}

/** Other homes (or not buying) next to the current plan. */
export function ScenariosCard({ h }: { h: Hub }) {
    const { t, locale } = useTranslation();
    const money = useMoney();
    const { plan, update, start } = h;
    const list = plan.scenarios || [];
    const rows = useMemo(() => {
        if (!start) return [];
        const cur = { ...currentScenario(plan), name: t("plan.goal.thisPlan") };
        const none: Scenario = { ...cur, id: "none", name: t("plan.home.noBuy"), buy: false };
        const all = [cur, ...(plan.buy ? [none] : []), ...list];
        const base = runScenario(plan, start, cur);
        return all.map((sc) => {
            const r = runScenario(plan, start, sc);
            return { sc, r, delta: r.hit != null && base.hit != null ? r.hit - base.hit : null };
        });
    }, [plan, start, list, t]);
    if (!start) return null;
    const from = start.month;
    const add = () => update({ scenarios: [...list, { ...currentScenario(plan), id: `s${Date.now()}`, name: t("plan.scen.newName", { n: list.length + 1 }), buy: true, buyMonth: plan.buyMonth || addMonthsKey(from, 6) }] });
    const patch = (id: string, p: Partial<Scenario>) => update({ scenarios: list.map((s) => (s.id === id ? { ...s, ...p } : s)) });
    const remove = (id: string) => update({ scenarios: list.filter((s) => s.id !== id) });
    return (
        <Card className="lg:col-span-3" title={t("plan.scen.title")} subtitle={t("plan.scen.subtitle")}
            action={<button type="button" onClick={add} className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white cursor-pointer shrink-0"><span className="material-symbols-outlined text-[16px]">add</span>{t("plan.scen.add")}</button>}>
            {list.length > 0 && (
                <div className="flex flex-col gap-4 mb-6">
                    {list.map((s) => (
                        <div key={s.id} className="grid grid-cols-2 md:grid-cols-[1.4fr_1fr_0.7fr_0.7fr_0.7fr_1fr_auto] gap-3 items-end rounded-lg border border-border p-3">
                            <Field label={t("plan.scen.name")}><input value={s.name} onChange={(e) => patch(s.id, { name: e.target.value })} className={inputClass} aria-label={t("plan.scen.name")} /></Field>
                            <Field label={t("plan.home.price")}><NumInput value={s.price} onChange={(v) => patch(s.id, { price: v })} ariaLabel={t("plan.home.price")} /></Field>
                            <Field label={t("plan.scen.down")}><NumInput value={s.downPct} onChange={(v) => patch(s.id, { downPct: v })} ariaLabel={t("plan.scen.down")} /></Field>
                            <Field label={t("plan.scen.rate")}><NumInput value={s.ratePct} onChange={(v) => patch(s.id, { ratePct: v })} ariaLabel={t("plan.scen.rate")} /></Field>
                            <Field label={t("plan.scen.years")}><NumInput value={s.years} onChange={(v) => patch(s.id, { years: v })} ariaLabel={t("plan.scen.years")} /></Field>
                            <Field label={t("plan.scen.when")}><MonthInput value={s.buyMonth || from} onChange={(v) => patch(s.id, { buyMonth: v })} from={from} /></Field>
                            <button type="button" onClick={() => remove(s.id)} aria-label={t("common.delete")} className="group relative size-10 rounded-lg border border-border text-slate-500 hover:text-red-500 hover:border-red-300 flex items-center justify-center cursor-pointer">
                                <span className="material-symbols-outlined text-[18px]">delete</span>
                                <span role="tooltip" className="pointer-events-none absolute bottom-full right-0 mb-1 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs font-semibold text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">{t("common.delete")}</span>
                            </button>
                        </div>
                    ))}
                </div>
            )}
            <div className="overflow-x-auto">
                <table className="w-full text-sm tabular-nums min-w-[620px]">
                    <thead>
                        <tr className="text-xs text-slate-500 dark:text-slate-400 border-b border-border">
                            <th className="text-left py-2 font-semibold">{t("plan.scen.col")}</th>
                            <th className="text-right py-2 font-semibold">{t("plan.firstPayment")}</th>
                            <th className="text-right py-2 font-semibold">{t("plan.scen.left")}</th>
                            <th className="text-right py-2 font-semibold">{t("plan.scen.lowest")}</th>
                            <th className="text-right py-2 font-semibold">{t("plan.home.colReach")}</th>
                            <th className="text-right py-2 font-semibold w-36">{t("plan.goal.colShift")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(({ sc, r, delta }, i) => (
                            <tr key={sc.id} className={`border-b border-border last:border-0 ${i === 0 ? "font-bold" : ""}`}>
                                <td className="py-2 text-left">{sc.name}</td>
                                <td className="py-2 text-right">{r.first ? money(r.first) : "—"}</td>
                                <td className={`py-2 text-right ${r.surplus < 0 ? "text-red-500" : ""}`}>{money(r.surplus)}</td>
                                <td className={`py-2 text-right ${r.lowestCash < 0 ? "text-red-500" : ""}`}>{money(r.lowestCash)}</td>
                                <td className="py-2 text-right">{r.hitMonth ? monthLabel(r.hitMonth, locale, "short") : "—"}</td>
                                <td className="py-2 text-right"><DeltaBar months={delta} /></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Card>
    );
}

/** Bills ahead and the emergency reserve, with its goal in months. */
export function SafetyRow({ h }: { h: Hub }) {
    const { t } = useTranslation();
    return (
        <div className="grid gap-6 lg:grid-cols-2">
            <BillsCard h={h} limit={10} />
            <ReserveCard h={h}>
                <div className="mt-5 max-w-[200px]">
                    <Field label={t("hub.reserve.goal")}><NumInput value={h.plan.reserveMonths} onChange={(v) => h.update({ reserveMonths: v })} ariaLabel={t("hub.reserve.goal")} /></Field>
                </div>
            </ReserveCard>
        </div>
    );
}
