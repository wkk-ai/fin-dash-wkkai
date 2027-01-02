"use client";

import { useEffect, useMemo, useState } from "react";
import { alerts, summarize } from "@/lib/cashflow";
import {
    allocation, closingStatus, goodsTotal, latestEntries, monthlyReturns, monthlySpendOf, nextContribution, planBudgets, planTrack,
    recurringChanges, reserveStatus, upcomingBills, versusIndex,
} from "@/lib/insights";
import { Indices, fetchIndices } from "@/lib/market";
import { income, project, versusBaseline } from "@/lib/plan";
import { usePlanData } from "@/components/plan/usePlanData";

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/**
 * One reading of everything (net worth, cash flow, plan, market indices) and the numbers that tie them together.
 * Every page that shows a summary uses this, so the same question always gets the same answer.
 */
export function useHub() {
    const d = usePlanData();
    const [indices, setIndices] = useState<Indices>({ selic: [], ipca: [] });
    useEffect(() => { void fetchIndices().then(setIndices); }, []);

    const derived = useMemo(() => {
        const { plan, snapshots, flows, netWorth, start, baseline, liquid, real, oldBudgets } = d;
        const hasPlan = plan.salary > 0 || plan.monthly.length > 0 || plan.yearly.length > 0;
        const R = income(plan);
        const returns = monthlyReturns(snapshots, flows, hasPlan ? R.offAccountYear / 12 : 0, netWorth);
        const entries = latestEntries(netWorth, snapshots);
        const alloc = allocation(entries);
        const proj = start && hasPlan ? project(plan, start) : null;
        const versus = start && baseline && hasPlan ? versusBaseline(plan, baseline, start) : null;
        const track = baseline && hasPlan ? planTrack(plan, baseline, snapshots) : [];
        const spend = monthlySpendOf(plan, real.consumption);
        const reserve = liquid != null && spend > 0 ? reserveStatus(liquid, spend, plan.reserveMonths) : null;
        const today = new Date();
        const prevMonth = monthKey(new Date(today.getFullYear(), today.getMonth() - 1, 1));
        const bills = upcomingBills(plan, flows, prevMonth, 12);
        const fromPlan = planBudgets(plan);
        const budgets = fromPlan.length ? fromPlan : oldBudgets;
        const flowMonth = real.lastMonth;
        const month = flowMonth ? summarize(flows, flowMonth) : null;
        const warn = flowMonth ? alerts(flows, flowMonth, budgets) : [];
        const priceChanges = flowMonth ? recurringChanges(flows, flowMonth) : [];
        const status = closingStatus(snapshots, flows, today);
        const contribution = proj && proj.surplus > 0 ? proj.surplus : Math.max(0, real.savings);
        const targets = nextContribution(alloc, plan.alloc || {}, contribution);
        const prev = snapshots.length > 1 ? snapshots[snapshots.length - 2] : null;
        const last12 = returns.slice(-12);
        return {
            hasPlan, income: R, returns, last12, entries, alloc, proj, versus, track, spend, reserve, bills, budgets, budgetsFromPlan: fromPlan.length > 0,
            flowMonth, month, warn, priceChanges, status, contribution, targets, prev,
            hasTargets: Object.values(plan.alloc || {}).some((v) => v > 0),
            goods: goodsTotal(plan),
            vsSelic: versusIndex(last12, indices.selic), vsIpca: versusIndex(last12, indices.ipca),
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [d.plan, d.snapshots, d.flows, d.netWorth, d.start, d.baseline, d.liquid, d.real, d.oldBudgets, indices]);

    return { ...d, ...derived, indices };
}

export type Hub = ReturnType<typeof useHub>;
