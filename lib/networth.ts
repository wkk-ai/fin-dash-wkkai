import { AssetEntry } from "@/types/database";
import { monthOf, toIso } from "./cashflow";
import { pickMonthlySnapshotDates } from "./utils";

export interface Snapshot { date: string; month: string; value: number }

/** One net worth total per calendar month, oldest first ("01/Nov/26" is the close of November). */
export function monthlySnapshots(netWorth: AssetEntry[]): Snapshot[] {
    const totals: Record<string, number> = {};
    netWorth.forEach((a) => { totals[a.Date] = (totals[a.Date] || 0) + a.Value; });
    return pickMonthlySnapshotDates(Object.keys(totals))
        .map((date) => ({ date, month: monthOf(toIso(date) || ""), value: totals[date] }))
        .filter((s) => s.month);
}

/** Liquid money in the latest snapshot up to `month`: cash, caixinhas and cofrinhos. */
export function liquidOn(netWorth: AssetEntry[], month: string): number | null {
    const byMonth: Record<string, AssetEntry[]> = {};
    netWorth.forEach((a) => {
        const iso = toIso(a.Date);
        if (!iso) return;
        (byMonth[monthOf(iso)] = byMonth[monthOf(iso)] || []).push(a);
    });
    const months = Object.keys(byMonth).filter((m) => m <= month).sort();
    const last = months[months.length - 1];
    if (!last) return null;
    return byMonth[last].filter((a) => /caixinha|cofrinho|livre|conta corrente|saldo/i.test(`${a.Asset} ${a.ProductType}`)).reduce((s, a) => s + a.Value, 0);
}
