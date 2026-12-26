"use client";

import Link from "next/link";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslation } from "@/lib/i18n";
import { PlanRow, ipva, rowSrc, spending } from "@/lib/plan";
import { Card, ChartTooltip, monthLabel, niceTicks, useFlowColors } from "@/components/flow/ui";
import { PlanData } from "./usePlanData";
import { Field, Group, HBars, NumInput, SelectInput, SrcChip, inputClass, useMoney } from "./ui";

const newId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export default function Spending({ data }: { data: PlanData }) {
    const { t, formatCompactCurrency, locale } = useTranslation();
    const formatCurrency = useMoney();
    const c = useFlowColors();
    const { plan, update, real } = data;
    const [newGroup, setNewGroup] = useState("");
    const G = spending(plan);
    const money = (v: number) => formatCurrency(v);

    const groups = Array.from(new Set(plan.monthly.map((r) => r.group)));
    const setRow = (list: "monthly" | "yearly", id: string, patch: Partial<PlanRow>) =>
        update({ [list]: plan[list].map((r) => (r.id === id ? { ...r, ...patch } : r)) });
    const setValue = (list: "monthly" | "yearly", r: PlanRow, value: number) =>
        setRow(list, r.id, { value, src: value > 0 ? (r.src === "missing" || r.src === "covered" || r.src === "estimate" || r.src === "data" ? "mine" : r.src) : r.src === "covered" ? "covered" : "missing" });
    const remove = (list: "monthly" | "yearly", id: string) => update({ [list]: plan[list].filter((r) => r.id !== id) });
    const add = (group: string) => update({ monthly: [...plan.monthly, { id: newId(), group, name: "", value: 0, src: "missing" }] });

    // Categories that exist in the cash flow but not in the plan yet.
    const used = new Set(plan.monthly.map((r) => r.cat).filter(Boolean));
    const fromFlow = Object.entries(real.byCategory).filter(([cat, v]) => !used.has(cat) && v > 0).sort((a, b) => b[1] - a[1]);
    const importFlow = () => update({
        monthly: [...plan.monthly, ...fromFlow.map(([cat, v]) => ({ id: newId(), group: t("plan.spend.flowGroup"), name: cat, value: Math.round(v * 100) / 100, src: "data" as const, cat, note: t("plan.spend.flowNote", { n: real.months }) }))],
    });

    const byGroup = groups.map((g, i) => ({ label: g || t("plan.spend.noGroup"), value: plan.monthly.filter((r) => r.group === g).reduce((a, r) => a + r.value, 0), color: c.categorical[i % c.categorical.length] }));
    const bars = [
        ...byGroup,
        { label: t("plan.spend.yearlyShort"), value: G.year / 12, color: c.muted },
        ...(plan.school ? [{ label: t("plan.spend.schoolFrom", { year: plan.schoolFromYear }), value: plan.school, color: c.rest }] : []),
    ];
    const history = real.history.map((h) => ({ month: h.month, real: h.consumption }));
    const ticks = niceTicks(0, Math.max(G.avg, ...history.map((h) => h.real)), 4);
    const months = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: new Date(Date.UTC(2020, i, 15)).toLocaleDateString(locale, { month: "short", timeZone: "UTC" }).replace(".", "") }));

    const rowLine = (list: "monthly" | "yearly", r: PlanRow) => {
        const realValue = r.cat ? real.byCategory[r.cat] : undefined;
        return (
            <div key={r.id} className="grid grid-cols-[1fr_7rem_2.25rem] sm:grid-cols-[1fr_8.5rem_auto_6.5rem_2.25rem] items-start gap-2">
                <div className="min-w-0">
                    <input aria-label={t("plan.spend.name")} placeholder={t("plan.spend.name")} className={inputClass} value={r.name} onChange={(e) => setRow(list, r.id, { name: e.target.value })} />
                    {realValue != null && <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 pl-1">{t("plan.spend.realCat", { v: money(realValue) })}</p>}
                </div>
                <NumInput ariaLabel={r.name || t("plan.spend.value")} value={r.value} onChange={(v) => setValue(list, r, v)} warn={rowSrc(r) === "missing"} />
                {list === "yearly"
                    ? <div className="hidden sm:block w-24"><SelectInput ariaLabel={t("plan.month")} value={String(r.month || 1)} onChange={(v) => setRow(list, r.id, { month: Number(v) })} options={months} /></div>
                    : <span className="hidden sm:block" />}
                <span className="hidden sm:flex h-10 items-center justify-end"><SrcChip row={r} /></span>
                <button type="button" onClick={() => remove(list, r.id)} aria-label={t("plan.spend.remove", { name: r.name })} className="group relative size-9 mt-0.5 rounded-lg border border-border text-slate-500 hover:text-red-500 hover:border-red-300 cursor-pointer flex items-center justify-center">
                    <span className="material-symbols-outlined text-[18px]">close</span>
                    <span role="tooltip" className="pointer-events-none absolute right-0 bottom-full mb-1 whitespace-nowrap rounded-md bg-slate-900 dark:bg-slate-700 px-2 py-1 text-xs font-semibold text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 z-10">{t("plan.spend.removeTip")}</span>
                </button>
            </div>
        );
    };

    const addButton = (label: string, onClick: () => void) => (
        <button type="button" onClick={onClick} className="tap self-start flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline cursor-pointer">
            <span className="material-symbols-outlined text-[18px]">add</span>{label}
        </button>
    );

    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:items-start">
            <div className="lg:col-span-2 flex flex-col gap-6 min-w-0">
                <Card
                    title={t("plan.spend.monthlyTitle")}
                    subtitle={t("plan.spend.monthlySubtitle")}
                    action={fromFlow.length > 0 ? (
                        <button type="button" onClick={importFlow} className="shrink-0 flex items-center gap-1.5 rounded-lg border border-primary/50 bg-primary/10 px-3 py-2 text-xs font-bold text-primary hover:bg-primary/20 cursor-pointer">
                            <span className="material-symbols-outlined text-[18px]">swap_horiz</span>
                            <span className="hidden sm:inline">{t("plan.spend.importFlow", { n: fromFlow.length })}</span>
                        </button>
                    ) : undefined}
                >
                    <div className="flex flex-col gap-7">
                        {groups.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">{t("plan.spend.empty")}</p>}
                        {groups.map((g) => (
                            <div key={g} className="flex flex-col gap-2 min-w-0">
                                <div className="flex items-baseline justify-between gap-3 border-b border-border pb-2">
                                    <h4 className="text-sm font-bold text-foreground">{g || t("plan.spend.noGroup")}</h4>
                                    <span className="text-sm font-semibold tabular-nums text-slate-500 dark:text-slate-400">{money(plan.monthly.filter((r) => r.group === g).reduce((a, r) => a + r.value, 0))}</span>
                                </div>
                                {plan.monthly.filter((r) => r.group === g).map((r) => rowLine("monthly", r))}
                                {addButton(t("plan.spend.addRow"), () => add(g))}
                            </div>
                        ))}
                        <div className="flex flex-wrap items-center gap-2">
                            <input aria-label={t("plan.spend.newGroup")} placeholder={t("plan.spend.newGroup")} className={`${inputClass} max-w-[240px]`} value={newGroup} onChange={(e) => setNewGroup(e.target.value)} />
                            <button type="button" disabled={!newGroup.trim() || groups.includes(newGroup.trim())} onClick={() => { add(newGroup.trim()); setNewGroup(""); }} className="h-10 px-4 rounded-lg bg-primary text-white text-sm font-bold disabled:opacity-40 cursor-pointer">
                                {t("plan.spend.createGroup")}
                            </button>
                        </div>
                    </div>
                </Card>

                <Card title={t("plan.spend.yearlyTitle")} subtitle={t("plan.spend.yearlySubtitle")}>
                    <div className="flex flex-col gap-7">
                        <Group title={t("plan.spend.car")} total={plan.carValue ? t("plan.spend.ipva", { v: money(ipva(plan)) }) : undefined} cols={2}>
                            <Field label={t("plan.spend.carValue")} hint={t("plan.spend.carHint")}><NumInput value={plan.carValue} onChange={(v) => update({ carValue: v })} warn={!plan.carValue} /></Field>
                        </Group>
                        <div className="flex flex-col gap-2 min-w-0">
                            <div className="flex items-baseline justify-between gap-3 border-b border-border pb-2">
                                <h4 className="text-sm font-bold text-foreground">{t("plan.spend.bills")}</h4>
                                <span className="text-sm font-semibold tabular-nums text-slate-500 dark:text-slate-400">{t("plan.perYear", { v: money(plan.yearly.reduce((a, r) => a + r.value, 0)) })}</span>
                            </div>
                            {plan.yearly.map((r) => rowLine("yearly", r))}
                            {addButton(t("plan.spend.addBill"), () => update({ yearly: [...plan.yearly, { id: newId(), group: "", name: "", value: 0, src: "missing", month: 1 }] }))}
                        </div>
                        <Group title={t("plan.spend.school")} total={plan.school ? t("plan.perMonth", { v: money(plan.school) }) : undefined} cols={2}>
                            <Field label={t("plan.spend.schoolValue")} hint={t("plan.todayMoney")}><NumInput value={plan.school} onChange={(v) => update({ school: v })} /></Field>
                            <Field label={t("plan.spend.schoolYear")}>
                                <input type="number" className={inputClass} value={plan.schoolFromYear} onChange={(e) => update({ schoolFromYear: Number(e.target.value) || plan.schoolFromYear })} />
                            </Field>
                        </Group>
                    </div>
                </Card>
            </div>

            <div className="flex flex-col gap-6 lg:sticky lg:top-24 min-w-0">
                <Card title={t("plan.spend.byGroup")} subtitle={t("plan.perMonth", { v: money(G.avg) })}>
                    <HBars items={bars} />
                </Card>

                <Card
                    title={t("plan.spend.vsReal")}
                    subtitle={real.months ? t("plan.spend.vsRealSub", { v: money(real.consumption), n: real.months }) : t("plan.spend.vsRealEmpty")}
                    action={real.lastMonth ? <Link href={`/movements?m=${real.lastMonth}`} className="tap text-xs font-semibold text-primary hover:underline shrink-0">{t("plan.openFlow")}</Link> : undefined}
                >
                    {history.length > 0 && (
                        <div className="h-[210px]">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={history} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={c.grid} />
                                    <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: c.axis }} tickFormatter={(m) => monthLabel(m, locale, "short")} />
                                    <YAxis tickLine={false} axisLine={false} width={64} tick={{ fontSize: 11, fill: c.axis }} tickFormatter={(v) => formatCompactCurrency(v)} ticks={ticks} domain={[0, ticks[ticks.length - 1]]} />
                                    <ReferenceLine y={G.avg} stroke={c.categorical[3]} strokeDasharray="5 4" />
                                    <Tooltip
                                        cursor={{ fill: c.dark ? "rgba(255,255,255,0.04)" : "rgba(15,23,42,0.04)" }}
                                        content={({ active, payload }) => (active && payload?.length
                                            ? <ChartTooltip title={monthLabel(payload[0].payload.month, locale, "short")} rows={[{ label: t("plan.over.real"), value: money(payload[0].payload.real), color: c.spend }, { label: t("plan.over.planned"), value: money(G.avg), color: c.categorical[3] }]} />
                                            : null)}
                                    />
                                    <Bar dataKey="real" fill={c.spend} maxBarSize={34} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}
                </Card>
            </div>
        </div>
    );
}
