"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AssetEntry } from "@/types/database";
import { Flow, addMonths, monthOf, summarize } from "@/lib/cashflow";
import { fetchMovements, fetchNetWorth, movementToFlow } from "@/lib/supabase-data";
import { fetchPlan, savePlan } from "@/lib/plan-data";
import { DEFAULT_PLAN, PlanState, Start } from "@/lib/plan";
import { Snapshot, liquidOn, monthlySnapshots } from "@/lib/networth";
import { applyValuation, useValuation } from "@/lib/valuation-context";

/** What the cash-flow page really shows: averages of the last months that have the account statement. */
export interface RealFlow {
    months: number;
    lastMonth: string | null;
    income: number;
    consumption: number;
    savings: number;
    byCategory: Record<string, number>;
    history: { month: string; income: number; consumption: number; savings: number }[];
}

export function realFlow(flows: Flow[], n = 6): RealFlow {
    const dated = flows.filter((f) => f.txDate);
    const empty: RealFlow = { months: 0, lastMonth: null, income: 0, consumption: 0, savings: 0, byCategory: {}, history: [] };
    if (!dated.length) return empty;
    const last = dated.map((f) => monthOf(f.txDate)).sort().pop()!;
    // A month counts only with income: the card bill alone would look like a cheap month.
    const list = Array.from({ length: 12 }, (_, i) => summarize(dated, addMonths(last, -i))).filter((m) => m.income > 0).slice(0, n).reverse();
    if (!list.length) return empty;
    const avg = (pick: (m: (typeof list)[number]) => number) => list.reduce((a, m) => a + pick(m), 0) / list.length;
    const byCategory: Record<string, number> = {};
    list.forEach((m) => m.byCategory.forEach((c) => { byCategory[c.category] = (byCategory[c.category] || 0) + c.value / list.length; }));
    return {
        months: list.length, lastMonth: list[list.length - 1].month,
        income: avg((m) => m.income), consumption: avg((m) => m.consumption), savings: avg((m) => m.savings), byCategory,
        history: list.map((m) => ({ month: m.month, income: m.income, consumption: m.consumption, savings: m.savings })),
    };
}

export type SaveState = "idle" | "saving" | "saved" | "error";

export interface PlanData {
    loading: boolean;
    failed: boolean;
    plan: PlanState;
    update: (patch: Partial<PlanState>) => void;
    saveState: SaveState;
    snapshots: Snapshot[];
    /** Latest closing: where the projection starts. */
    start: Start | null;
    /** Closing of the month the plan was set. */
    baseline: Start | null;
    liquid: number | null;
    real: RealFlow;
    /** Every net worth line, in the chosen valuation (market or curve). */
    netWorth: AssetEntry[];
    flows: Flow[];
    /** Budgets typed in Settings before the plan existed. */
    oldBudgets: { category: string; budget: number }[];
}

export function usePlanData(): PlanData {
    const { mode } = useValuation();
    const [plan, setPlan] = useState<PlanState>(DEFAULT_PLAN);
    const [raw, setRaw] = useState<AssetEntry[]>([]);
    const [flows, setFlows] = useState<Flow[]>([]);
    const [oldBudgets, setOldBudgets] = useState<{ category: string; budget: number }[]>([]);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [saveState, setSaveState] = useState<SaveState>("idle");
    const loaded = useRef(false);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pending = useRef<PlanState | null>(null);

    useEffect(() => {
        let alive = true;
        const readData = () => Promise.all([fetchNetWorth().catch(() => []), fetchMovements().catch(() => ({ movements: [], budgets: [] }))])
            .then(([nw, mov]) => {
                if (!alive) return;
                setRaw(nw);
                setFlows(mov.movements.map(movementToFlow).filter((f) => f.txDate));
                setOldBudgets((mov.budgets || []).map((b) => ({ category: b.Category, budget: Number(b.Budget) || 0 })));
            });
        Promise.all([fetchPlan(), readData()])
            .then(([p]) => { if (!alive) return; setPlan(p.plan); loaded.current = true; })
            .catch((e) => { console.error("Error loading plan:", e); if (alive) setFailed(true); })
            .finally(() => { if (alive) setLoading(false); });
        const refresh = () => void readData();
        window.addEventListener("asset-added", refresh);
        window.addEventListener("movement-added", refresh);
        return () => {
            alive = false;
            window.removeEventListener("asset-added", refresh);
            window.removeEventListener("movement-added", refresh);
        };
    }, []);

    const netWorth = useMemo(() => applyValuation(raw, mode), [raw, mode]);
    const snapshots = useMemo(() => monthlySnapshots(netWorth), [netWorth]);
    const latest = snapshots.length ? snapshots[snapshots.length - 1] : null;
    const start = useMemo<Start | null>(() => (latest ? { month: latest.month, value: latest.value } : null), [latest]);
    const baseline = useMemo<Start | null>(() => {
        const found = plan.baselineMonth ? snapshots.find((s) => s.month === plan.baselineMonth) : null;
        return found ? { month: found.month, value: found.value } : start;
    }, [plan.baselineMonth, snapshots, start]);
    const liquid = useMemo(() => (latest ? liquidOn(netWorth, latest.month) : null), [netWorth, latest]);
    const real = useMemo(() => realFlow(flows), [flows]);

    const flush = useCallback(() => {
        const next = pending.current;
        if (!next) return;
        pending.current = null;
        setSaveState("saving");
        savePlan(next).then(() => setSaveState("saved")).catch((e) => { console.error("Error saving plan:", e); setSaveState("error"); });
    }, []);

    // Never write before the stored plan was read: an empty default must not replace it.
    const latestMonth = latest?.month ?? null;
    const update = useCallback((patch: Partial<PlanState>) => {
        if (!loaded.current) return;
        setPlan((prev) => {
            const next = { ...prev, ...patch, baselineMonth: prev.baselineMonth ?? latestMonth };
            pending.current = next;
            return next;
        });
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(flush, 900);
    }, [flush, latestMonth]);

    useEffect(() => () => { if (timer.current) clearTimeout(timer.current); flush(); }, [flush]);

    return { loading, failed, plan, update, saveState, snapshots, start, baseline, liquid, real, netWorth, flows, oldBudgets };
}
