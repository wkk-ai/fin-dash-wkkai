"use client";

import Link from "next/link";
import { ReactNode } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { compound } from "@/lib/insights";
import { useChartBrush } from "@/lib/useChartBrush";
import { useCurrency } from "@/lib/currency-context";
import { FxHistoryToggle } from "@/components/CurrencyToggle";
import { Card, ChartTooltip, monthLabel, monthLabelTitle, niceTicks, prettyName, useFlowColors } from "@/components/flow/ui";
import { useMoney } from "@/components/plan/ui";
import { useDuration } from "@/components/plan/Overview";
import type { Hub } from "./useHub";

/** Percent in the reader's language: "1,2%" in Portuguese, "1.2%" in English. */
export function usePct() {
    const { locale } = useTranslation();
    return (v: number | null | undefined, digits = 1, sign = false) => {
        if (v == null || !Number.isFinite(v)) return "—";
        const s = (Math.abs(v) * 100).toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
        return `${v < 0 ? "−" : sign && v > 0 ? "+" : ""}${s}%`;
    };
}

export function OpenLink({ href, children }: { href: string; children: ReactNode }) {
    return (
        <Link href={href} className="tap text-sm font-semibold text-primary hover:underline flex items-center gap-1 whitespace-nowrap shrink-0">
            {children}<span className="material-symbols-outlined text-[18px]">arrow_forward</span>
        </Link>
    );
}

export function SectionTitle({ icon, title, href, link }: { icon: string; title: string; href?: string; link?: string }) {
    return (
        <div className="flex items-center justify-between gap-3 mt-2">
            <h2 className="flex items-center gap-2 text-lg md:text-xl font-bold text-foreground">
                <span className="material-symbols-outlined text-[22px] text-primary">{icon}</span>{title}
            </h2>
            {href && link && <OpenLink href={href}>{link}</OpenLink>}
        </div>
    );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="text-sm text-slate-500 dark:text-slate-400">{children}</p>;

// ─── Net worth ─────────────────────────────────────────────────────

export function WealthCard({ h, className }: { h: Hub; className?: string }) {
    const { t, formatCompactCurrency, locale } = useTranslation();
    const reais = useMoney();
    const pct = usePct();
    const c = useFlowColors();
    // Another currency: this card converts its own numbers, because its history can use today's rate for every
    // month or each month's own closing rate. With each month's rate the plan line does
    // not apply: the future rate is unknown.
    const fx = useCurrency();
    const coin = t(`currency.name.${fx.currency}`);
    const byMonth = fx.history === "month";
    const converted = fx.foreign ? h.snapshots.flatMap((s) => { const v = fx.convert(s.value, s.month); return v == null ? [] : [{ ...s, value: v }]; }) : [];
    const foreign = converted.length > 0;
    const snapshots = foreign ? converted : h.snapshots;
    const money = foreign ? (v: number) => fx.format(Math.round(v) || 0, 0) : reais;
    const signed = (v: number) => (Math.round(v) === 0 ? money(0) : `${v > 0 ? "+" : "−"}${money(Math.abs(v))}`);
    const compact = foreign ? fx.formatCompact : formatCompactCurrency;
    const last = snapshots[snapshots.length - 1];
    const prev = snapshots.length > 1 ? snapshots[snapshots.length - 2] : null;
    const delta = prev ? last.value - prev.value : null;
    const found = h.returns.find((r) => r.month === last.month) || null;
    // New money and gain at the month's rate; whatever is left of the change is exchange. With each month's own rate
    // that includes what the holdings in reais gained or lost against the chosen currency.
    const inView = (v: number) => (foreign ? fx.convert(v, last.month) ?? 0 : v);
    const parts = found && delta != null ? { saved: inView(found.newMoney), gain: inView(found.gain), fx: delta - inView(found.newMoney) - inView(found.gain) } : null;
    const showFx = foreign || !!h.returns.some((r) => r.fx !== 0);
    const rate = foreign ? fx.rate(last.month) : null;
    const rateBefore = foreign && byMonth && prev ? fx.rate(prev.month) : null;
    const goods = foreign ? fx.convert(h.goods, last.month) ?? 0 : h.goods;
    const expected = Object.fromEntries(h.track.map((p) => [p.month, p.expected]));
    const data = snapshots.slice(-36).map((s) => ({ month: s.month, value: s.value, plan: h.track.length > 1 && expected[s.month] != null && !(foreign && byMonth) ? (foreign ? fx.convert(expected[s.month], s.month) : expected[s.month]) : null }));
    const values = data.flatMap((p) => [p.value, p.plan ?? p.value]);
    const ticks = niceTicks(Math.min(...values) * 0.98, Math.max(...values), 4, foreign);
    // Click and drag (or slide a finger) between two months to read the change between them.
    const brush = useChartBrush(data, "value", "month");
    const span = brush.selectionBounds;
    return (
        <Card className={className}>
            {/* Own row, with its place kept on wide screens, so the numbers below do not move when the currency changes. */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{t("hub.wealth.title", { month: monthLabel(last.month, locale) })}</p>
                <FxHistoryToggle className="hidden sm:flex" reserve />
                <FxHistoryToggle className="flex sm:hidden" />
                {rate && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {t(byMonth ? "currency.month" : "currency.today", { c: coin })}{" "}
                        <span className="font-bold text-foreground">{new Intl.NumberFormat(locale, { style: "currency", currency: "BRL" }).format(rate)}</span>
                        {rateBefore ? ` (${pct(rate / rateBefore - 1, 1, true)})` : null}
                    </p>
                )}
            </div>
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 mb-4">
                <div>
                    <p className="text-3xl md:text-4xl font-bold tracking-tight text-foreground tabular-nums mt-1">{money(last.value)}</p>
                    {goods > 0 && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t("hub.wealth.withGoods", { v: money(last.value + goods), goods: money(goods) })}</p>}
                </div>
                {delta != null && (
                    <dl className="grid grid-cols-2 sm:flex gap-x-6 gap-y-2 text-sm">
                        <div>
                            <dt className="text-xs text-slate-500 dark:text-slate-400">{t("hub.wealth.month")}</dt>
                            <dd className={cn("font-bold tabular-nums", delta >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500")}>{delta >= 0 ? "+" : "−"}{money(Math.abs(delta))}</dd>
                        </div>
                        {parts && (
                            <>
                                <div>
                                    <dt className="text-xs text-slate-500 dark:text-slate-400">{t("hub.wealth.saved")}</dt>
                                    <dd className="font-bold tabular-nums text-foreground">{signed(parts.saved)}</dd>
                                </div>
                                <div>
                                    <dt className="text-xs text-slate-500 dark:text-slate-400">{t("hub.wealth.earned")}</dt>
                                    <dd className="font-bold tabular-nums text-foreground">{signed(parts.gain)}{prev && <span className="ml-1 text-xs font-semibold text-slate-500 dark:text-slate-400">{pct(parts.gain / prev.value, 2, true)}</span>}</dd>
                                </div>
                                {showFx && (
                                    <div title={t("hub.wealth.fxHint")}>
                                        <dt className="text-xs text-slate-500 dark:text-slate-400">{t("hub.wealth.fx")}</dt>
                                        <dd className="font-bold tabular-nums text-foreground">{signed(parts.fx)}</dd>
                                    </div>
                                )}
                            </>
                        )}
                    </dl>
                )}
            </div>
            <div className="relative h-48 md:h-56 -ml-2 cursor-crosshair select-none" style={{ touchAction: "pan-y" }} {...brush.containerHandlers}>
                {brush.variation ? (
                    <div className="absolute top-0 left-1/2 -translate-x-1/2 z-10 rounded-lg border border-border bg-surface px-3 py-1.5 shadow text-xs sm:text-sm font-semibold whitespace-nowrap pointer-events-none">
                        <span className="text-slate-500 dark:text-slate-400">{monthLabel(brush.variation.fromLabel, locale, "short")} → {monthLabel(brush.variation.toLabel, locale, "short")}: </span>
                        <span className={brush.variation.absolute >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"}>
                            {brush.variation.absolute >= 0 ? "+" : "−"}{money(Math.abs(brush.variation.absolute))} ({pct(brush.variation.percent / 100, 1, true)})
                        </span>
                    </div>
                ) : (
                    <p className="absolute top-0 right-2 z-10 text-[11px] text-slate-400 pointer-events-none">{t("hub.wealth.dragHint")}</p>
                )}
                <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }} {...brush.chartHandlers}>
                        <defs>
                            <linearGradient id="hubWealth" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor={c.invest} stopOpacity={0.3} />
                                <stop offset="100%" stopColor={c.invest} stopOpacity={0.02} />
                            </linearGradient>
                        </defs>
                        <CartesianGrid stroke={c.grid} strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="month" tick={{ fill: c.axis, fontSize: 11 }} tickLine={false} axisLine={false} interval="equidistantPreserveStart" minTickGap={28} tickFormatter={(m) => monthLabel(m, locale, "short")} />
                        <YAxis ticks={ticks} domain={[ticks[0], ticks[ticks.length - 1]]} tick={{ fill: c.axis, fontSize: 11 }} tickLine={false} axisLine={false} width={foreign ? 78 : 62} tickFormatter={(v) => compact(v)} />
                        <Tooltip content={({ active, payload, label }) => !brush.isDragging && active && payload?.length ? (
                            <ChartTooltip title={monthLabel(String(label), locale)} rows={payload.filter((p) => p.value != null).map((p) => ({ label: p.dataKey === "plan" ? t("hub.wealth.plan") : t("hub.wealth.real"), value: money(Number(p.value)), color: p.dataKey === "plan" ? c.categorical[3] : c.invest }))} />
                        ) : null} />
                        {span && data[span[0]] && data[span[1]] && <ReferenceArea x1={data[span[0]].month} x2={data[span[1]].month} fill={c.invest} fillOpacity={0.15} strokeOpacity={0} />}
                        <Area type="monotone" dataKey="value" stroke={c.invest} strokeWidth={2} fill="url(#hubWealth)" isAnimationActive={false} />
                        <Line type="monotone" dataKey="plan" stroke={c.categorical[3]} strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls isAnimationActive={false} />
                    </ComposedChart>
                </ResponsiveContainer>
            </div>
        </Card>
    );
}

// ─── Plan ──────────────────────────────────────────────────────────

export function PlanCard({ h, className }: { h: Hub; className?: string }) {
    const { t, formatCompactCurrency, locale } = useTranslation();
    const money = useMoney();
    const duration = useDuration();
    const c = useFlowColors();
    if (!h.proj || !h.start) {
        return (
            <Card className={className} title={t("hub.plan.title")}>
                <Empty>{t("plan.card.empty")}</Empty>
                <div className="mt-4"><OpenLink href="/plan">{t("plan.card.create")}</OpenLink></div>
            </Card>
        );
    }
    const progress = Math.max(0.015, Math.min(1, h.start.value / (h.plan.target || 1)));
    return (
        <Card className={className}>
            <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{t("plan.title", { target: formatCompactCurrency(h.plan.target) })}</p>
            <p className="text-2xl md:text-3xl font-bold tracking-tight mt-1" style={{ color: c.categorical[3] }}>
                {h.proj.hitMonth ? monthLabelTitle(h.proj.hitMonth, locale) : t("plan.over.never")}
            </p>
            <div className="flex items-center gap-3 mt-4">
                <div className="relative flex-1 h-3 rounded-full bg-border/70 overflow-hidden">
                    <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${progress * 100}%` }} />
                </div>
                <span className="text-sm font-bold tabular-nums text-foreground">{(progress * 100).toLocaleString(locale, { maximumFractionDigits: 1 })}%</span>
            </div>
            <dl className="mt-5 flex flex-col gap-2.5 text-sm">
                {h.versus && (
                    <div className="flex justify-between gap-3">
                        <dt className="text-slate-500 dark:text-slate-400">{t("hub.plan.pace")}</dt>
                        <dd className={cn("font-bold text-right", h.versus.months >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500")}>
                            {t(h.versus.months >= 0 ? "hub.plan.ahead" : "hub.plan.behind", { time: duration(h.versus.months) })}
                        </dd>
                    </div>
                )}
                <div className="flex justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">{t("hub.plan.missing")}</dt>
                    <dd className="font-bold tabular-nums text-foreground">{money(Math.max(0, h.plan.target - h.start.value))}</dd>
                </div>
                <div className="flex justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">{t("hub.plan.income")}</dt>
                    <dd className="font-bold tabular-nums text-foreground">{money(h.income.avg)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">{t("hub.plan.spend")}</dt>
                    <dd className="font-bold tabular-nums text-foreground">{money(h.spend)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">{t("hub.plan.surplus")}</dt>
                    <dd className="font-bold tabular-nums text-foreground">{money(h.proj.surplus)}</dd>
                </div>
            </dl>
            <div className="mt-auto pt-5"><OpenLink href="/plan">{t("plan.card.open")}</OpenLink></div>
        </Card>
    );
}

// ─── Allocation ────────────────────────────────────────────────────

export function AllocationCard({ h, className, action }: { h: Hub; className?: string; action?: ReactNode }) {
    const { t } = useTranslation();
    const money = useMoney();
    const pct = usePct();
    const c = useFlowColors();
    const rows = h.targets.filter((r) => r.value > 0 || r.target > 0);
    const buys = rows.filter((r) => r.buy > 0).sort((a, b) => b.buy - a.buy);
    return (
        <Card className={className} title={t("hub.alloc.title")} subtitle={h.hasTargets ? t("hub.alloc.subtitle") : undefined} action={action}>
            <div className="flex flex-col gap-3.5">
                {rows.map((r, i) => (
                    <div key={r.name} className="grid grid-cols-[1fr_auto] sm:grid-cols-[minmax(110px,170px)_1fr_auto] items-center gap-x-3 gap-y-1 text-sm">
                        <span className="text-foreground truncate">{r.name}</span>
                        <span className="relative h-3 rounded-full bg-border/70 col-span-2 sm:col-span-1 row-start-2 sm:row-start-auto">
                            <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, r.pct * 100)}%`, background: c.categorical[i % c.categorical.length] }} />
                            {h.hasTargets && r.target > 0 && <span className="absolute -top-1 -bottom-1 w-0.5 rounded bg-foreground" style={{ left: `${Math.min(100, r.target * 100)}%` }} title={t("hub.alloc.target")} />}
                        </span>
                        <span className="font-semibold tabular-nums text-right whitespace-nowrap">
                            {pct(r.pct, 0)}{h.hasTargets && <span className="font-medium text-slate-500 dark:text-slate-400"> / {pct(r.target, 0)}</span>}
                        </span>
                    </div>
                ))}
            </div>
            {h.hasTargets && buys.length > 0 && (
                <p className="mt-5 text-sm text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-foreground">{t("hub.alloc.next", { v: money(h.contribution) })}</span>{" "}
                    {buys.slice(0, 3).map((b) => `${b.name} ${money(b.buy)}`).join(" · ")}
                </p>
            )}
        </Card>
    );
}

// ─── Real return ───────────────────────────────────────────────────

export function ReturnCard({ h, className }: { h: Hub; className?: string }) {
    const { t } = useTranslation();
    const pct = usePct();
    const c = useFlowColors();
    const n = h.last12.length;
    const mine = n ? compound(h.last12.map((r) => r.pct)) : null;
    const bars = [
        { label: t("hub.return.mine"), value: mine, color: c.invest },
        { label: "Selic", value: h.vsSelic?.index ?? null, color: c.muted },
        { label: "IPCA", value: h.vsIpca?.index ?? null, color: c.muted },
    ].filter((b) => b.value != null) as { label: string; value: number; color: string }[];
    const top = Math.max(0.0001, ...bars.map((b) => Math.abs(b.value)));
    return (
        <Card className={className} title={t("hub.return.title")} subtitle={n ? t("hub.return.subtitle", { n }) : undefined}>
            {!n ? <Empty>{t("hub.return.empty")}</Empty> : (
                <>
                    <p className={cn("text-3xl font-bold tabular-nums", mine! >= 0 ? "text-foreground" : "text-red-500")}>{pct(mine, 1, true)}</p>
                    <div className="mt-4 flex flex-col gap-2.5">
                        {bars.map((b) => (
                            <div key={b.label} className="grid grid-cols-[64px_1fr_auto] items-center gap-3 text-sm">
                                <span className="text-slate-600 dark:text-slate-300">{b.label}</span>
                                <span className="h-2.5 rounded-full bg-border/70 overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${Math.abs(b.value) / top * 100}%`, background: b.value < 0 ? c.over : b.color }} /></span>
                                <span className="font-semibold tabular-nums text-right w-16">{pct(b.value, 1, true)}</span>
                            </div>
                        ))}
                    </div>
                    <p className="mt-4 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{t("hub.return.note")}</p>
                </>
            )}
        </Card>
    );
}

// ─── Bills ─────────────────────────────────────────────────────────

export function BillsCard({ h, className, limit = 5 }: { h: Hub; className?: string; limit?: number }) {
    const { t, locale } = useTranslation();
    const money = useMoney();
    const name = (b: Hub["bills"][number]) => b.kind === "card" ? t("hub.bills.card") : b.kind === "home" ? t("hub.bills.home") : b.name;
    const list = h.bills.slice(0, limit);
    return (
        <Card className={className} title={t("hub.bills.title")} subtitle={t("hub.bills.subtitle")}>
            {!list.length ? <Empty>{t("hub.bills.empty")}</Empty> : (
                <ul className="flex flex-col divide-y divide-border">
                    {list.map((b, i) => (
                        <li key={i} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0 text-sm">
                            <span className="w-14 shrink-0 text-xs font-bold text-slate-500 dark:text-slate-400">{monthLabel(b.month, locale, "short")}</span>
                            <span className="flex-1 min-w-0 truncate text-foreground">{name(b)}</span>
                            <span className="font-semibold tabular-nums">{money(b.value)}</span>
                        </li>
                    ))}
                </ul>
            )}
        </Card>
    );
}

// ─── Reserve ───────────────────────────────────────────────────────

export function ReserveCard({ h, className, children }: { h: Hub; className?: string; children?: ReactNode }) {
    const { t, locale } = useTranslation();
    const money = useMoney();
    const r = h.reserve;
    const months = (v: number) => v.toLocaleString(locale, { maximumFractionDigits: 1 });
    return (
        <Card className={className} title={t("hub.reserve.title")} subtitle={r ? t("hub.reserve.subtitle", { n: h.plan.reserveMonths, v: money(r.need) }) : undefined}>
            {!r ? <Empty>{t("hub.reserve.empty")}</Empty> : (
                <>
                    <p className="text-3xl font-bold tabular-nums text-foreground">{r.covered == null ? "—" : t("hub.reserve.months", { n: months(r.covered) })}</p>
                    <div className="relative mt-4 h-3 rounded-full bg-border/70">
                        <span className={cn("absolute inset-y-0 left-0 rounded-full", r.excess >= 0 ? "bg-emerald-500" : "bg-amber-500")} style={{ width: `${Math.min(100, r.have / Math.max(r.need, r.have, 1) * 100)}%` }} />
                        <span className="absolute -top-1 -bottom-1 w-0.5 rounded bg-foreground" style={{ left: `${Math.min(100, r.need / Math.max(r.need, r.have, 1) * 100)}%` }} />
                    </div>
                    <p className={cn("mt-4 text-sm font-semibold", r.excess >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400")}>
                        {t(r.excess >= 0 ? "hub.reserve.free" : "hub.reserve.short", { v: money(Math.abs(r.excess)) })}
                    </p>
                </>
            )}
            {children}
        </Card>
    );
}

// ─── Attention ─────────────────────────────────────────────────────

export function AttentionCard({ h, className }: { h: Hub; className?: string }) {
    const { t, locale } = useTranslation();
    const money = useMoney();
    const pct = usePct();
    const pending = h.status.filter((s) => !s.done);
    const items: { icon: string; tone: string; title: string; detail: string; href?: string }[] = [
        ...pending.slice(-1).map((s) => ({
            icon: "event_busy", tone: "text-amber-500", href: "/import",
            title: t("hub.attention.pending", { month: monthLabel(s.month, locale) }),
            detail: t(!s.netWorth && !s.account ? "hub.attention.needBoth" : !s.netWorth ? "hub.attention.needWorth" : "hub.attention.needStatement"),
        })),
        ...h.priceChanges.map((p) => ({
            icon: p.diff > 0 ? "arrow_upward" : "arrow_downward", tone: p.diff > 0 ? "text-amber-500" : "text-emerald-500", href: "/movements",
            title: t(p.diff > 0 ? "hub.attention.priceUp" : "hub.attention.priceDown", { name: prettyName(p.merchant) }),
            detail: t("hub.attention.priceDetail", { a: money(p.before), b: money(p.now), p: pct(p.pct, 0, true) }),
        })),
        ...[...h.warn].sort((a, b) => (a.type === "over_budget" ? 1 : 0) - (b.type === "over_budget" ? 1 : 0) || b.value - a.value).map((a) => ({
            icon: a.type === "over_budget" ? "warning" : a.type === "duplicate" ? "content_copy" : a.type === "spike" ? "trending_up" : "shopping_bag",
            tone: a.type === "over_budget" ? "text-red-500" : "text-amber-500", href: "/movements",
            title: t(`flow.alerts.${a.type}`, { name: prettyName(a.title) }), detail: t(`flow.alerts.${a.type}Detail`, { v: money(a.value) }),
        })),
    ];
    return (
        <Card className={className} title={t("flow.alerts.title")}>
            {!items.length ? (
                <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><span className="material-symbols-outlined text-emerald-500">check_circle</span>{t("hub.attention.none")}</p>
            ) : (
                <ul className="flex flex-col gap-3">
                    {items.slice(0, 5).map((a, i) => {
                        const body = (
                            <>
                                <span className={cn("material-symbols-outlined text-[20px]", a.tone)}>{a.icon}</span>
                                <span className="min-w-0">
                                    <span className="block text-sm font-semibold text-foreground">{a.title}</span>
                                    <span className="block text-xs text-slate-500 dark:text-slate-400 tabular-nums">{a.detail}</span>
                                </span>
                            </>
                        );
                        return <li key={i}>{a.href ? <Link href={a.href} className="flex items-start gap-3 hover:opacity-80">{body}</Link> : <div className="flex items-start gap-3">{body}</div>}</li>;
                    })}
                </ul>
            )}
        </Card>
    );
}

// ─── Month status ──────────────────────────────────────────────────

export function ClosingChips({ h }: { h: Hub }) {
    const { t, locale } = useTranslation();
    return (
        <ul className="flex flex-wrap gap-2">
            {h.status.map((s) => (
                <li key={s.month} className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold", s.done ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300")}>
                    <span className="material-symbols-outlined text-[16px]">{s.done ? "check_circle" : "pending"}</span>
                    {monthLabel(s.month, locale, "short")}
                    <span className="font-medium">{t(s.done ? "hub.status.done" : !s.netWorth && !s.account ? "hub.status.open" : !s.netWorth ? "hub.status.noWorth" : "hub.status.noStatement")}</span>
                </li>
            ))}
        </ul>
    );
}
