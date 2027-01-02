"use client";

import { useDollarToday } from "@/lib/currency-context";
import { ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "@/lib/i18n";
import { cn, parseFormattedNumber, type Locale } from "@/lib/utils";
import { PlanRow, rowSrc } from "@/lib/plan";

/** Money without cents: plan numbers are round by nature. */
export function useMoney() {
    const { locale } = useTranslation();
    // Stored in reais; with the dollar view on, shown at today's dollar.
    const dollar = useDollarToday();
    return (v: number) => new Intl.NumberFormat(locale, { style: "currency", currency: dollar ? "USD" : "BRL", maximumFractionDigits: 0 }).format(Math.round(dollar ? v / dollar : v) || 0);
}

export const inputClass = "w-full h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground tabular-nums focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";

export type PlanTab = "overview" | "income" | "spending" | "home" | "goal" | "sources";

export const PLAN_TABS: { id: PlanTab; icon: string }[] = [
    { id: "overview", icon: "flag" },
    { id: "income", icon: "payments" },
    { id: "spending", icon: "shopping_cart" },
    { id: "home", icon: "home_work" },
    { id: "goal", icon: "tune" },
    { id: "sources", icon: "menu_book" },
];

/** Same tab bar as Settings. */
export function PlanTabs({ active, onChange }: { active: PlanTab; onChange: (t: PlanTab) => void }) {
    const { t } = useTranslation();
    return (
        <div className="overflow-x-auto -mx-1 px-1">
            <div className="flex gap-1 min-w-max border-b border-border">
                {PLAN_TABS.map((tab) => {
                    const on = active === tab.id;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => onChange(tab.id)}
                            aria-current={on ? "page" : undefined}
                            className={cn(
                                "flex items-center gap-2 px-4 py-3 text-sm font-semibold whitespace-nowrap transition-colors border-b-2 -mb-px cursor-pointer",
                                on ? "border-primary text-primary" : "border-transparent text-slate-500 dark:text-slate-400 hover:text-foreground hover:border-border",
                            )}
                        >
                            <span className={cn("material-symbols-outlined text-[20px]", on && "font-bold")}>{tab.icon}</span>
                            {t(`plan.tab.${tab.id}`)}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

/** A named block of fields with its subtotal: fields never float loose on the page. */
export function Group({ title, total, children, cols = 4 }: { title: string; total?: ReactNode; children: ReactNode; cols?: 2 | 3 | 4 }) {
    return (
        <div className="flex flex-col gap-3 min-w-0">
            <div className="flex items-baseline justify-between gap-3 border-b border-border pb-2">
                <h4 className="text-sm font-bold text-foreground">{title}</h4>
                {total != null && <span className="text-sm font-semibold tabular-nums text-slate-500 dark:text-slate-400 text-right">{total}</span>}
            </div>
            <div className={cn("grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3", cols === 4 && "xl:grid-cols-4", cols === 3 && "xl:grid-cols-3")}>{children}</div>
        </div>
    );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
    return (
        <label className="flex flex-col gap-1 min-w-0">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{label}</span>
            {children}
            {hint && <span className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">{hint}</span>}
        </label>
    );
}

/** Number box that recalculates on every keystroke (charts follow while typing). */
export function NumInput({ value, onChange, ariaLabel, className, warn }: { value: number; onChange: (n: number) => void; ariaLabel?: string; className?: string; warn?: boolean }) {
    const { locale } = useTranslation();
    const [text, setText] = useState<string | null>(null);
    const shown = text ?? (value ? value.toLocaleString(locale, { maximumFractionDigits: 2 }) : "");
    const input = useRef<HTMLInputElement>(null);
    const typed = useRef(false);
    const editing = text !== null;
    // Select the old number so typing replaces it instead of gluing digits to it: at once, and again after a click placed the cursor.
    useLayoutEffect(() => {
        if (!editing) return;
        input.current?.select();
        const frame = requestAnimationFrame(() => { if (!typed.current) input.current?.select(); });
        return () => cancelAnimationFrame(frame);
    }, [editing]);
    return (
        <input
            ref={input}
            type="text"
            inputMode="decimal"
            aria-label={ariaLabel}
            placeholder="0"
            value={shown}
            onFocus={() => {
                typed.current = false;
                setText(value ? value.toLocaleString(locale, { maximumFractionDigits: 2, useGrouping: false }) : "");
            }}
            onChange={(e) => {
                typed.current = true;
                setText(e.target.value);
                const n = parseFormattedNumber(e.target.value, locale as Locale);
                onChange(Number.isFinite(n) ? Math.max(0, n) : 0);
            }}
            onBlur={() => setText(null)}
            className={cn(inputClass, warn && "border-amber-400 bg-amber-50 dark:bg-amber-500/10", className)}
        />
    );
}

export function SelectInput<T extends string>({ value, onChange, options, ariaLabel }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; ariaLabel?: string }) {
    return (
        <select aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value as T)} className={cn(inputClass, "cursor-pointer pr-8")}>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
    );
}

/** Month and year as two lists (a month picker is missing in some browsers). */
export function MonthInput({ value, onChange, from }: { value: string; onChange: (v: string) => void; from: string }) {
    const { locale, t } = useTranslation();
    const [fy] = from.split("-").map(Number);
    const [y, m] = (value || from).split("-").map(Number);
    const months = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: new Date(Date.UTC(2020, i, 15)).toLocaleDateString(locale, { month: "short", timeZone: "UTC" }).replace(".", "") }));
    const years = Array.from({ length: 16 }, (_, i) => String(fy + i));
    const set = (yy: number, mm: number) => onChange(`${yy}-${String(mm).padStart(2, "0")}`);
    return (
        <div className="grid grid-cols-2 gap-2">
            <SelectInput ariaLabel={t("plan.month")} value={String(m)} onChange={(v) => set(y, Number(v))} options={months} />
            <SelectInput ariaLabel={t("plan.year")} value={String(y)} onChange={(v) => set(Number(v), m)} options={years.map((v) => ({ value: v, label: v }))} />
        </div>
    );
}

export interface BarItem { label: string; value: number; color: string; text?: string; sub?: string }

/** Horizontal bars with the number at the end: replaces a row of number tiles. */
export function HBars({ items, max }: { items: BarItem[]; max?: number }) {
    const formatCurrency = useMoney();
    const top = max ?? Math.max(1, ...items.map((b) => Math.abs(b.value)));
    return (
        <div className="flex flex-col gap-3">
            {items.map((b) => (
                <div key={b.label} className="grid grid-cols-[1fr_auto] sm:grid-cols-[minmax(110px,180px)_1fr_auto] items-center gap-x-3 gap-y-1 text-sm">
                    <span className="text-foreground min-w-0 truncate">{b.label}{b.sub && <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">{b.sub}</span>}</span>
                    <span className="h-3 rounded-full bg-border/70 overflow-hidden col-span-2 sm:col-span-1 row-start-2 sm:row-start-auto">
                        <span className="block h-full rounded-full" style={{ width: `${Math.min(100, Math.abs(b.value) / top * 100)}%`, minWidth: b.value ? 3 : 0, background: b.color }} />
                    </span>
                    <span className="font-semibold tabular-nums text-right whitespace-nowrap sm:min-w-[6.5rem]">{b.text ?? formatCurrency(b.value)}</span>
                </div>
            ))}
        </div>
    );
}

/** One bar split into parts, with a legend. */
export function SplitBar({ items }: { items: BarItem[] }) {
    const formatCurrency = useMoney();
    const total = items.reduce((a, b) => a + Math.max(0, b.value), 0) || 1;
    return (
        <div className="flex flex-col gap-3">
            <div className="flex h-8 rounded-lg overflow-hidden bg-border/70">
                {items.map((b) => <span key={b.label} style={{ width: `${Math.max(0, b.value) / total * 100}%`, background: b.color }} />)}
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                {items.map((b) => (
                    <span key={b.label} className="flex items-center gap-1.5 whitespace-nowrap">
                        <span className="size-2.5 rounded-sm shrink-0" style={{ background: b.color }} />
                        {b.label} <span className="font-bold tabular-nums text-foreground">{b.text ?? formatCurrency(b.value)}</span>
                    </span>
                ))}
            </div>
        </div>
    );
}

/** Where a number came from. */
export function SrcChip({ row }: { row: PlanRow }) {
    const { t } = useTranslation();
    const src = rowSrc(row);
    const tone = src === "missing" || src === "estimate"
        ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
        : src === "data" ? "bg-primary/10 text-primary" : "bg-border/70 text-slate-600 dark:text-slate-300";
    return <span title={row.note} className={cn("inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap", tone)}>{t(`plan.src.${src}`)}</span>;
}

/** Centered bar: left = earlier (good), right = later. */
export function DeltaBar({ months, scale = 24 }: { months: number | null; scale?: number }) {
    if (!months) return <span className="inline-block w-28" />;
    const w = Math.min(50, Math.abs(months) / scale * 50);
    return (
        <span className="relative inline-block w-28 h-2.5 rounded-full bg-border/70 align-middle">
            <span className="absolute left-1/2 -top-1 -bottom-1 w-px bg-slate-400" />
            <span className={cn("absolute top-0 bottom-0 rounded-full", months < 0 ? "bg-emerald-500" : "bg-red-500")} style={{ width: `${w}%`, minWidth: 3, ...(months < 0 ? { right: "50%" } : { left: "50%" }) }} />
        </span>
    );
}
