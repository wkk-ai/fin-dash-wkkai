"use client";

import { ReactNode } from "react";
import { useTheme } from "next-themes";
import { Kind } from "@/lib/cashflow";
import { formatMonthYear } from "@/lib/utils";
import { axis } from "@/lib/axis-dollar";

/** Shared look for the cash-flow screens (same card style as the rest of the dashboard). */
export function Card({ title, subtitle, action, children, className = "" }: {
    title?: ReactNode;
    subtitle?: ReactNode;
    action?: ReactNode;
    children: ReactNode;
    className?: string;
}) {
    return (
        <section className={`rounded-xl bg-surface border border-border shadow-sm p-5 md:p-6 flex flex-col min-w-0 ${className}`}>
            {(title || action) && (
                <div className={`flex items-start justify-between gap-3 ${children ? "mb-5" : ""}`}>
                    <div className="min-w-0">
                        {title && <h3 className="text-base md:text-lg font-bold text-foreground">{title}</h3>}
                        {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
                    </div>
                    {action}
                </div>
            )}
            {children}
        </section>
    );
}

export function Kpi({ label, value, hint, tone = "default" }: {
    label: string;
    value: ReactNode;
    hint?: ReactNode;
    tone?: "default" | "good" | "bad";
}) {
    const toneClass = tone === "good" ? "text-emerald-600 dark:text-emerald-400" : tone === "bad" ? "text-red-500" : "text-slate-500 dark:text-slate-400";
    return (
        <div className="rounded-xl bg-surface border border-border shadow-sm p-4 md:p-5 min-w-0">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{label}</p>
            <p className="text-lg md:text-2xl font-bold text-foreground tabular-nums truncate mt-1">{value}</p>
            {hint && <p className={`text-[11px] md:text-xs font-medium mt-1.5 leading-snug ${toneClass}`}>{hint}</p>}
        </div>
    );
}

/** Colours validated for colour-blind separation; red is kept for overspending only. */
export function useFlowColors() {
    const { resolvedTheme } = useTheme();
    const dark = resolvedTheme === "dark";
    return {
        dark,
        income: dark ? "#199e70" : "#1baf7a",
        spend: dark ? "#d95926" : "#eb6834",
        invest: dark ? "#3987e5" : "#2a78d6",
        rest: dark ? "#9085e9" : "#6250d6",
        muted: dark ? "#475569" : "#cbd5e1",
        grid: dark ? "#283039" : "#e2e8f0",
        axis: "#64748b",
        over: "#ef4444",
        tooltipBg: dark ? "var(--surface)" : "#ffffff",
        tooltipBorder: dark ? "var(--border)" : "#e2e8f0",
        text: dark ? "var(--foreground)" : "#0f172a",
        categorical: dark
            ? ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#9085e9"]
            : ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#6250d6"],
    };
}

export function monthLabel(month: string, locale: string, style: "long" | "short" = "long"): string {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1, 15));
    if (style === "short") return formatMonthYear(d, locale);
    return d.toLocaleDateString(locale, { month: "long", year: "numeric", timeZone: "UTC" });
}

/** Round axis steps (1, 2, 2.5, 5 × 10ⁿ) so labels never read "R$ 650" between "1 mil" and "0". */
export function niceTicks(min: number, max: number, target = 4, alreadyConverted = false): number[] {
    // Dollar view: amounts stay in reais and are converted when printed, so steps that are round in reais would
    // print as "US$ 88 mil". Find round steps in dollars and hand them back in reais.
    // Charts that convert their own numbers pass alreadyConverted = true.
    const axisDollar = axis.dollar;
    if (axisDollar && !alreadyConverted) return niceTicks(min / axisDollar, max / axisDollar, target, true).map((v) => v * axisDollar);
    const lo = Math.min(0, min), hi = Math.max(0, max);
    const span = hi - lo || 1;
    const raw = span / target;
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((v) => v >= raw) || raw;
    const out: number[] = [];
    for (let v = Math.floor(lo / step) * step; v <= Math.ceil(hi / step) * step + step / 1e6; v += step) out.push(Math.round(v * 100) / 100);
    return out;
}

/** "PADARIA CENTRAL" → "Padaria Central" (bank exports shout); mixed-case names stay as they are. */
export function prettyName(s: string): string {
    if (!s || s !== s.toUpperCase() || !/[A-Z]/.test(s)) return s;
    return s.toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/\b(De|Da|Do|Dos|Das|E|S A|Ltda)\b/g, (w) => (w === "Ltda" ? "Ltda" : w.toLowerCase()));
}

export function monthLabelTitle(month: string, locale: string): string {
    const l = monthLabel(month, locale);
    return l.charAt(0).toUpperCase() + l.slice(1);
}

export function pct(v: number | null | undefined, digits = 0): string {
    if (v == null || !Number.isFinite(v)) return "—";
    // Decimal mark follows the chosen language ("58,0%" in Portuguese).
    const lang = typeof document !== "undefined" ? document.documentElement.lang || "pt-BR" : "pt-BR";
    return `${(v * 100).toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}

export const KIND_ICON: Record<Kind, string> = {
    income: "south_west",
    expense: "north_east",
    transfer_internal: "sync_alt",
    invest_apply: "savings",
    invest_redeem: "account_balance_wallet",
    card_payment: "credit_card",
    coupon: "payments",
    yield: "payments",
};

export function ChartTooltip({ title, rows }: { title?: string; rows: { label: string; value: string; color?: string }[] }) {
    const c = useFlowColors();
    return (
        <div className="rounded-lg px-3 py-2 border shadow-lg text-xs" style={{ backgroundColor: c.tooltipBg, borderColor: c.tooltipBorder, color: c.text }}>
            {title && <p className="font-bold mb-1 text-slate-500">{title}</p>}
            {rows.map((r) => (
                <p key={r.label} className="font-medium tabular-nums">
                    <span style={{ color: r.color }}>{r.label}</span>: {r.value}
                </p>
            ))}
        </div>
    );
}
