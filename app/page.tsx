"use client";

import { useEffect, useMemo, useState } from "react";
import { AssetEntry } from "@/types/database";
import { useTranslation } from "@/lib/i18n";
import { parseCustomDate, pickMonthlySnapshotDates } from "@/lib/utils";
import DashboardSection from "@/components/DashboardSection";
import ProjectionsSection from "@/components/ProjectionsSection";
import FlowBridgeSection from "@/components/flow/FlowBridgeSection";
import PlanHomeCard from "@/components/plan/PlanHomeCard";
import { fetchMovements, fetchNetWorth, movementToFlow } from "@/lib/supabase-data";
import { addMonths, monthOf, summarize } from "@/lib/cashflow";
import { applyValuation, useValuation } from "@/lib/valuation-context";

export default function Home() {
  const { t } = useTranslation();
  const { mode } = useValuation();
  const [rawData, setRawData] = useState<AssetEntry[]>([]);
  const data = useMemo(() => applyValuation(rawData, mode), [rawData, mode]);
  const [loading, setLoading] = useState(true);
  const [monthlyAdditionInput, setMonthlyAdditionInput] = useState<string | null>(null);
  const [annualRate, setAnnualRate] = useState<string>("10");
  const [yearsToProject, setYearsToProject] = useState<string>("10");
  // Average monthly savings (income − spending) of the last 6 months that have the account statement.
  const [avgSavings, setAvgSavings] = useState<number | null>(null);

  useEffect(() => {
    fetchMovements().then(({ movements }) => {
      const flows = movements.map(movementToFlow).filter((f) => f.txDate);
      if (!flows.length) return;
      const last = flows.map((f) => monthOf(f.txDate)).sort().pop()!;
      const months = Array.from({ length: 6 }, (_, i) => summarize(flows, addMonths(last, -i))).filter((m) => m.income > 0);
      if (months.length) setAvgSavings(Math.round(months.reduce((a, m) => a + m.savings, 0) / months.length));
    }).catch(() => undefined);
  }, []);

  const fetchData = async () => {
    try {
      const dbData = await fetchNetWorth();
      setRawData(dbData);
      setLoading(false);
    } catch (err) {
      console.error("Failed to load data", err);
      setLoading(false);
    }
  };

  // Default contribution = monthly wealth variation (same as dashboard MoM), in the chosen view
  const suggestedAddition = useMemo(() => {
    // Market gains are already in the yearly rate; the contribution is new money saved each month.
    if (avgSavings != null) return avgSavings;
    if (!data.length) return 1000;
    const uniqueDates = pickMonthlySnapshotDates(Array.from(new Set(data.map((d) => d.Date))));
    const dateValues: Record<string, number> = {};
    data.forEach((d) => { dateValues[d.Date] = (dateValues[d.Date] || 0) + d.Value; });
    const latestDateStr = uniqueDates[uniqueDates.length - 1];
    const prevDateStr = uniqueDates.length > 1 ? uniqueDates[uniqueDates.length - 2] : null;
    const currentWealth = dateValues[latestDateStr] || 0;
    const prevWealth = prevDateStr ? dateValues[prevDateStr] : 0;
    return uniqueDates.length > 1 ? Math.round(currentWealth - prevWealth) : 1000;
  }, [data, avgSavings]);
  // Until the user types a contribution, follow the suggestion (it changes with the view).
  const monthlyAddition = monthlyAdditionInput ?? String(suggestedAddition);
  const setMonthlyAddition = (v: string) => setMonthlyAdditionInput(v);

  useEffect(() => {
    fetchData();
    const handleAdd = () => fetchData();
    window.addEventListener("asset-added", handleAdd);
    return () => window.removeEventListener("asset-added", handleAdd);
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!data?.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-20 px-6 text-center">
        <span className="material-symbols-outlined text-[40px] text-slate-400">account_balance_wallet</span>
        <div className="space-y-1 max-w-sm">
          <p className="text-base font-bold text-foreground">{t("home.noDataTitle")}</p>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t("home.noDataDesc")}</p>
        </div>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent("open-new-entry", { detail: { startAt: "intent" } }))}
          className="mt-1 px-5 py-2.5 rounded-lg text-sm font-bold text-white bg-primary hover:bg-primary/90 shadow-sm transition-colors"
        >
          {t("home.addFirst")}
        </button>
      </div>
    );
  }

  // Build date aggregates — one point per calendar month (fixes mid-month MoM)
  const uniqueDates = pickMonthlySnapshotDates(Array.from(new Set(data.map((d) => d.Date))));

  const dateValues: Record<string, number> = {};
  data.forEach((d) => {
    dateValues[d.Date] = (dateValues[d.Date] || 0) + d.Value;
  });

  const dateObjects: Record<string, Date> = {};
  uniqueDates.forEach((dateStr) => {
    dateObjects[dateStr] = parseCustomDate(dateStr);
  });

  const latestDateStr = uniqueDates[uniqueDates.length - 1];
  const currentWealth = dateValues[latestDateStr] || 0;

  const months = Number(yearsToProject) * 12;
  const monthlyRate = Math.pow(1 + Number(annualRate) / 100, 1 / 12) - 1;
  const addition = Number(monthlyAddition);

  let simulatedWealth = currentWealth;
  for (let i = 1; i <= months; i++) {
    simulatedWealth = simulatedWealth * (1 + monthlyRate) + addition;
  }

  return (
    <div className="space-y-16 pb-20">
      {/* Dashboard Section */}
      <section id="dashboard" className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <DashboardSection
          data={data}
          uniqueDates={uniqueDates}
          dateValues={dateValues}
          dateObjects={dateObjects}
          projectionResult={simulatedWealth}
          projectionParams={{
            monthlyAddition: addition,
            annualRate: Number(annualRate),
            years: Number(yearsToProject)
          }}
        />
      </section>

      {/* Long-term plan: where this closing stands on the way to the goal */}
      <section id="plan">
        <PlanHomeCard uniqueDates={uniqueDates} dateValues={dateValues} />
      </section>

      {/* Cash flow → net worth bridge */}
      <section id="flow-bridge">
        <FlowBridgeSection uniqueDates={uniqueDates} dateValues={dateValues} />
      </section>

      {/* Divider */}
      <div className="h-px bg-border" />

      {/* Projections Section */}
      <section id="projections" className="animate-in fade-in slide-in-from-bottom-8 duration-1000">
        <ProjectionsSection
          currentWealth={currentWealth}
          params={{ monthlyAddition, annualRate, yearsToProject }}
          setParams={{ setMonthlyAddition, setAnnualRate, setYearsToProject }}
          suggestedAddition={suggestedAddition}
        />
      </section>
    </div>
  );
}
