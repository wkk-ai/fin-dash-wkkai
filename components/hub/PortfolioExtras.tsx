"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslation } from "@/lib/i18n";
import { StockInfo, tickerOf } from "@/lib/insights";
import { fetchStockFile } from "@/lib/stocks-data";
import { Card, ChartTooltip, monthLabel, niceTicks, useFlowColors } from "@/components/flow/ui";
import { Field, NumInput, useMoney } from "@/components/plan/ui";
import { AllocationCard, ReturnCard, usePct } from "./cards";
import { useHub } from "./useHub";

const VERDICT_COLOR: Record<string, string> = { oportunidade: "#1baf7a", barata_risco: "#eb6834", boa_cara: "#2a78d6", neutra: "#94a3b8", evitar: "#64748b" };

/** Portfolio page: what the money earned, target allocation, the stocks held as the screener sees them, and things outside brokers. */
/** The Net Worth cards that are not the holdings tables. `view` picks the tab they belong to. */
export default function PortfolioExtras({ view }: { view: "evolution" | "allocation" }) {
    const { t, formatCompactCurrency, locale } = useTranslation();
    const money = useMoney();
    const pct = usePct();
    const c = useFlowColors();
    const h = useHub();
    const [editing, setEditing] = useState(false);
    const [stocks, setStocks] = useState<Record<string, StockInfo> | null>(null);

    const mayHoldStocks = useMemo(() => h.entries.some((a) => /\b[A-Z]{4}\d{1,2}\b/.test((a.Asset || "").toUpperCase())), [h.entries]);
    useEffect(() => {
        if (!mayHoldStocks || stocks) return;
        fetchStockFile<StockInfo[]>("stocks.json").then((list) => {
            setStocks(Object.fromEntries((Array.isArray(list) ? list : []).map((s) => [s.ticker, { ticker: s.ticker, name: s.name, verdict: s.verdict, final_score: s.final_score }])));
        });
    }, [mayHoldStocks, stocks]);

    if (h.loading || !h.snapshots.length) return null;

    const held = stocks ? h.entries.map((a) => ({ a, tk: tickerOf(a.Asset, stocks) })).filter((x) => x.tk).map((x) => ({ ...stocks[x.tk as string], value: x.a.Value })) : [];
    const bars = h.last12.map((r) => ({ month: r.month, saved: r.newMoney, gain: r.gain, fx: r.fx }));
    const hasFx = bars.some((b) => b.fx !== 0);
    const down = (b: (typeof bars)[number]) => Math.min(0, b.saved) + Math.min(0, b.gain) + Math.min(0, b.fx), up = (b: (typeof bars)[number]) => Math.max(0, b.saved) + Math.max(0, b.gain) + Math.max(0, b.fx);
    const ticks = bars.length ? niceTicks(Math.min(...bars.map(down)), Math.max(...bars.map(up)), 4) : [0];
    const sumTargets = Object.values(h.plan.alloc || {}).reduce((a, v) => a + (v || 0), 0);
    const classes = Array.from(new Set([...h.alloc.map((a) => a.name), ...Object.keys(h.plan.alloc || {})]));
    const setTarget = (name: string, v: number) => h.update({ alloc: { ...(h.plan.alloc || {}), [name]: v } });

    return (
        <div className="flex flex-col gap-4 md:gap-6">
            {view === "evolution" && (
            <div className="grid gap-4 md:gap-6 lg:grid-cols-3">
                <Card className="lg:col-span-2" title={t("hub.return.chartTitle")} subtitle={t("hub.return.chartSubtitle")}>
                    {!bars.length ? <p className="text-sm text-slate-500 dark:text-slate-400">{t("hub.return.empty")}</p> : (
                        <>
                            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs font-medium text-slate-600 dark:text-slate-300 mb-3">
                                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.income }} />{t("hub.wealth.saved")}</span>
                                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.rest }} />{t("hub.wealth.earned")}</span>
                                {hasFx && <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.categorical[3] }} />{t("hub.wealth.fx")}</span>}
                            </div>
                            <div className="h-56 -ml-2">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={bars} stackOffset="sign" margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                                        <CartesianGrid stroke={c.grid} strokeDasharray="3 3" vertical={false} />
                                        <XAxis dataKey="month" tick={{ fill: c.axis, fontSize: 11 }} tickLine={false} axisLine={false} interval="equidistantPreserveStart" minTickGap={24} tickFormatter={(m) => monthLabel(m, locale, "short")} />
                                        <YAxis ticks={ticks} domain={[ticks[0], ticks[ticks.length - 1]]} tick={{ fill: c.axis, fontSize: 11 }} tickLine={false} axisLine={false} width={62} tickFormatter={(v) => formatCompactCurrency(v)} />
                                        <ReferenceLine y={0} stroke={c.axis} />
                                        <Tooltip cursor={{ fill: c.grid, opacity: 0.4 }} content={({ active, payload, label }) => active && payload?.length ? (
                                            <ChartTooltip title={monthLabel(String(label), locale)} rows={payload.map((p) => ({ label: t(p.dataKey === "saved" ? "hub.wealth.saved" : p.dataKey === "fx" ? "hub.wealth.fx" : "hub.wealth.earned"), value: money(Number(p.value)), color: String(p.color) }))} />
                                        ) : null} />
                                        <Bar dataKey="saved" stackId="a" fill={c.income} maxBarSize={36} isAnimationActive={false} />
                                        <Bar dataKey="gain" stackId="a" fill={c.rest} maxBarSize={36} isAnimationActive={false} />
                                        {hasFx && <Bar dataKey="fx" stackId="a" fill={c.categorical[3]} maxBarSize={36} isAnimationActive={false} />}
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </>
                    )}
                </Card>
                <ReturnCard h={h} />
            </div>
            )}

            {view === "allocation" && (<>
            <div id="alvo" className="grid gap-4 md:gap-6 lg:grid-cols-3 scroll-mt-24">
                <AllocationCard
                    h={h}
                    className="lg:col-span-2"
                    action={
                        <button type="button" onClick={() => setEditing((v) => !v)} className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-bold text-foreground hover:border-primary/50 cursor-pointer shrink-0">
                            <span className="material-symbols-outlined text-[16px]">{editing ? "check" : "tune"}</span>{editing ? t("hub.alloc.done") : t(h.hasTargets ? "hub.alloc.edit" : "hub.alloc.set")}
                        </button>
                    }
                />
                <Card title={t("hub.goods.title")} subtitle={t("hub.goods.subtitle")}>
                    <div className="flex flex-col gap-4">
                        <Field label={t("hub.goods.property")}><NumInput value={h.plan.owned} onChange={(v) => h.update({ owned: v })} ariaLabel={t("hub.goods.property")} /></Field>
                        <Field label={t("hub.goods.car")}><NumInput value={h.plan.carValue} onChange={(v) => h.update({ carValue: v })} ariaLabel={t("hub.goods.car")} /></Field>
                        <p className="text-sm text-slate-600 dark:text-slate-300">{t("hub.goods.total")} <span className="font-bold text-foreground tabular-nums">{money((h.start?.value || 0) + h.goods)}</span></p>
                    </div>
                </Card>
            </div>

            {editing && (
                <Card title={t("hub.alloc.editTitle")} subtitle={t("hub.alloc.editHint", { v: sumTargets.toLocaleString(locale, { maximumFractionDigits: 1 }) })}>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {classes.map((name) => (
                            <Field key={name} label={name} hint={t("hub.alloc.now", { v: pct(h.alloc.find((a) => a.name === name)?.pct || 0, 0) })}>
                                <NumInput value={h.plan.alloc?.[name] || 0} onChange={(v) => setTarget(name, v)} ariaLabel={name} />
                            </Field>
                        ))}
                    </div>
                </Card>
            )}

            {held.length > 0 && (
                <Card title={t("hub.stocks.title")} subtitle={t("hub.stocks.subtitle")} action={<Link href="/stocks" className="tap text-sm font-semibold text-primary hover:underline whitespace-nowrap">{t("hub.stocks.open")}</Link>}>
                    <ul className="flex flex-col divide-y divide-border">
                        {held.map((s) => (
                            <li key={s.ticker} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0 text-sm">
                                <span className="font-bold text-foreground w-16">{s.ticker}</span>
                                <span className="flex items-center gap-1.5 flex-1 min-w-[150px] font-semibold" style={{ color: VERDICT_COLOR[s.verdict || "neutra"] }}>
                                    <span className="size-2.5 rounded-full" style={{ background: VERDICT_COLOR[s.verdict || "neutra"] }} />{t(`hub.stocks.verdict.${s.verdict || "neutra"}`)}
                                </span>
                                <span className="text-slate-500 dark:text-slate-400 tabular-nums">{t("hub.stocks.score", { v: s.final_score == null ? "—" : Math.round(s.final_score) })}</span>
                                <span className="font-semibold tabular-nums w-28 text-right">{money(s.value)}</span>
                            </li>
                        ))}
                    </ul>
                </Card>
            )}
            </>)}
        </div>
    );
}
