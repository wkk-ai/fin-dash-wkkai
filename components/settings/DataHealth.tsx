"use client";

import { useEffect, useMemo, useState } from "react";
import { AssetEntry, MovementEntry } from "@/types/database";
import { Card, monthLabel } from "@/components/flow/ui";
import { useCurrency } from "@/lib/currency-context";
import { HealthState, dayState, monthState } from "@/lib/data-health";
import { useTranslation } from "@/lib/i18n";
import { Indices, fetchIndices } from "@/lib/market";
import { latestMonth } from "@/lib/networth-write";
import { bankOfSource } from "@/lib/statement-match";
import { fetchStockFile } from "@/lib/stocks-data";
import { cn } from "@/lib/utils";

const LOOK: Record<HealthState, { icon: string; tone: string }> = {
    ok: { icon: "check_circle", tone: "text-emerald-600 dark:text-emerald-400" },
    late: { icon: "schedule", tone: "text-amber-700 dark:text-amber-400" },
    failed: { icon: "error", tone: "text-red-600 dark:text-red-400" },
    empty: { icon: "remove", tone: "text-slate-500 dark:text-slate-400" },
};

/** Every source that feeds the dashboard, when it was last updated and what did not answer. */
export function DataHealth({ netWorth, movements }: { netWorth: AssetEntry[]; movements: MovementEntry[] }) {
    const { t, locale } = useTranslation();
    const { rates } = useCurrency();
    const [indices, setIndices] = useState<Indices | null>(null);
    const [stocks, setStocks] = useState<string | null | undefined>(undefined);
    useEffect(() => {
        let alive = true;
        void fetchIndices().then((x) => { if (alive) setIndices(x); });
        void fetchStockFile<{ generated_at?: string }>("meta.json").then((m) => { if (alive) setStocks(m?.generated_at?.slice(0, 10) ?? null); });
        return () => { alive = false; };
    }, []);

    const today = new Date().toLocaleDateString("sv-SE");
    const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC" });
    const statements = useMemo(() => {
        const last: Record<string, string> = {};
        movements.forEach((m) => { const s = m.Source || "manual"; if (s !== "manual" && m.TxDate && m.TxDate > (last[s] || "")) last[s] = m.TxDate; });
        return Object.entries(last).sort(([a], [b]) => (a < b ? -1 : 1));
    }, [movements]);
    const sourceName = (s: string) => {
        const card = /cartao|card/.test(s);
        return `${/^nubank/.test(s) ? "Nubank" : bankOfSource(s) ?? s} (${t(card ? "health.card" : "health.account")})`;
    };

    const closing = latestMonth(netWorth);
    const index = (list?: { month: string }[]) => list?.length ? list[list.length - 1].month : null;
    // `due`: Selic closes with the month, IPCA comes out around day 12 of the next one.
    const rows: { icon: string; name: string; when: string | null; state: HealthState | null }[] = [
        { icon: "account_balance_wallet", name: t("health.closing"), when: closing && monthLabel(closing, locale), state: monthState(closing, today, 11, "empty") },
        ...(statements.length ? statements.map(([s, d]) => ({ icon: "receipt_long", name: sourceName(s), when: day(d), state: monthState(d.slice(0, 7), today, 11) }))
            : [{ icon: "receipt_long", name: t("health.statements"), when: null, state: "empty" as const }]),
        ...(["USD", "GBP"] as const).map((c) => ({ icon: c === "USD" ? "attach_money" : "currency_pound", name: t(`currency.name.${c}`), when: rates?.[c]?.date ? day(rates[c]!.date!) : null, state: rates && dayState(rates[c]?.date ?? null, today, 6) })),
        { icon: "percent", name: "Selic", when: indices && index(indices.selic) ? monthLabel(index(indices.selic)!, locale) : null, state: indices && monthState(index(indices.selic), today, 5) },
        { icon: "shopping_cart", name: "IPCA", when: indices && index(indices.ipca) ? monthLabel(index(indices.ipca)!, locale) : null, state: indices && monthState(index(indices.ipca), today, 13) },
        { icon: "candlestick_chart", name: t("health.stocks"), when: stocks ? day(stocks) : null, state: stocks === undefined ? null : dayState(stocks, today, 5) },
    ];

    return (
        <Card title={t("health.title")}>
            <ul className="grid gap-x-10 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
                {rows.map((r) => {
                    const look = r.state && LOOK[r.state];
                    return (
                        <li key={r.name} className="flex items-center gap-3 min-w-0">
                            <span className="material-symbols-outlined text-[20px] text-slate-500 dark:text-slate-400">{r.icon}</span>
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-semibold text-foreground">{r.name}</span>
                                <span className="block text-xs text-slate-500 dark:text-slate-400 tabular-nums">{r.when ?? (r.state ? "—" : t("health.loading"))}</span>
                            </span>
                            {look && (
                                <span className={cn("flex items-center gap-1 text-xs font-bold whitespace-nowrap", look.tone)}>
                                    <span className="material-symbols-outlined text-[16px]">{look.icon}</span>{t(`health.${r.state}`)}
                                </span>
                            )}
                        </li>
                    );
                })}
            </ul>
        </Card>
    );
}
