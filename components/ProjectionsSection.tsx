"use client";

import { formatMonthYear } from "@/lib/utils";
import { useState } from "react";
import { useTheme } from "next-themes";
import { useTranslation } from "@/lib/i18n";
import { FormattedNumberInput } from "@/components/FormattedNumberInput";
import { AssetEntry } from "@/types/database";
import { AreaChart, Area, XAxis, YAxis, Tooltip as RechartsTooltip, ResponsiveContainer, CartesianGrid, ReferenceArea } from "recharts";
import { useChartBrush } from "@/lib/useChartBrush";

interface ProjectionsSectionProps {
    currentWealth: number;
    params: {
        monthlyAddition: string;
        annualRate: string;
        yearsToProject: string;
    };
    setParams: {
        setMonthlyAddition: (val: string) => void;
        setAnnualRate: (val: string) => void;
        setYearsToProject: (val: string) => void;
    };
    suggestedAddition?: number;
}

export default function ProjectionsSection({ currentWealth, params, setParams, suggestedAddition }: ProjectionsSectionProps) {
    const { t, formatCurrency, formatCompactCurrency, locale } = useTranslation();
    const { resolvedTheme } = useTheme();
    const isDark = resolvedTheme === "dark";

    const { monthlyAddition, annualRate, yearsToProject } = params;
    const { setMonthlyAddition, setAnnualRate, setYearsToProject } = setParams;

    // Theme-aware chart colors
    const chartGridColor = isDark ? "var(--border)" : "#e2e8f0";
    const chartTickColor = isDark ? "#64748b" : "#94a3b8";
    const tooltipBg = isDark ? "var(--surface)" : "#ffffff";
    const tooltipBorder = isDark ? "var(--border)" : "#e2e8f0";
    const tooltipLabelColor = isDark ? "#94a3b8" : "#64748b";
    const tooltipTextColor = isDark ? "var(--foreground)" : "#0f172a";
    const months = Number(yearsToProject) * 12;
    const monthlyRate = Math.pow(1 + Number(annualRate) / 100, 1 / 12) - 1;
    const monthlyPct = annualRate ? ((monthlyRate * 100).toFixed(1)) : "—";
    const addition = Number(monthlyAddition);

    const projectionData = [];
    let simulatedWealth = currentWealth;
    let totalInvested = currentWealth;

    const today = new Date();

    projectionData.push({
        month: 0,
        name: formatMonthYear(new Date(Date.UTC(today.getFullYear(), today.getMonth(), 15)), locale),
        value: simulatedWealth,
        invested: totalInvested,
    });

    for (let i = 1; i <= months; i++) {
        simulatedWealth = simulatedWealth * (1 + monthlyRate) + addition;
        totalInvested += addition;
        // Evenly spaced points so the curve shape is honest: monthly up to 2 years, yearly beyond.
        if (months <= 24 || i % 12 === 0) {
            const futureDate = new Date(today.getFullYear(), today.getMonth() + i, 1);
            projectionData.push({
                month: i,
                name: formatMonthYear(new Date(Date.UTC(futureDate.getFullYear(), futureDate.getMonth(), 15)), locale),
                value: simulatedWealth,
                invested: totalInvested,
            });
        }
    }

    const projectionBrush = useChartBrush(projectionData, "value");

    return (
        <div className="flex flex-col gap-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-foreground">{t("projections.title")}</h1>
                    <p className="text-sm font-medium text-slate-500 dark:text-slate-400 mt-1">
                        {t("projections.subtitle", { amount: formatCurrency(currentWealth) })}
                    </p>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-1 rounded-xl bg-surface border border-border shadow-sm p-6 flex flex-col gap-4">
                    <h3 className="text-lg font-bold text-foreground">{t("projections.parameters")}</h3>
                    <div>
                        <div className="flex items-center gap-1.5 mb-1">
                            <label className="text-sm font-medium text-foreground">{t("projections.monthlyAddition")}</label>
                            <div className="group relative pt-0.5" tabIndex={0}>
                                <span className="material-symbols-outlined text-slate-400 cursor-help" style={{ fontSize: 16 }}>info</span>
                                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 p-3 bg-slate-900 dark:bg-slate-800 text-[11px] text-white dark:text-slate-200 rounded-xl shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible group-focus:opacity-100 group-focus:visible transition-all duration-200 z-[100] w-[220px] leading-relaxed border border-white/10 backdrop-blur-sm">
                                    {t("projections.monthlyAdditionTooltip")}
                                    <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-1 border-4 border-transparent border-t-slate-900 dark:border-t-slate-800" />
                                </div>
                            </div>
                        </div>
                        <FormattedNumberInput
                            value={Number(monthlyAddition) || 0}
                            onChange={n => setMonthlyAddition(String(Math.round(n)))}
                            placeholder={formatCurrency(suggestedAddition || 1000).replace("R$", "")}
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary h-10"
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-foreground mb-1">
                            {t("projections.annualRate")}
                            <span className="ml-2 font-normal text-slate-500 dark:text-slate-400">
                                ({monthlyPct}% {t("projections.perMonth")})
                            </span>
                        </label>
                        <input
                            type="number"
                            step="0.1"
                            value={annualRate}
                            onChange={e => setAnnualRate(e.target.value)}
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-foreground mb-1">{t("projections.yearsToProject")}</label>
                        <input
                            type="number"
                            value={yearsToProject}
                            onChange={e => setYearsToProject(e.target.value)}
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                    </div>
                    <div className="mt-4 pt-4 border-t border-border">
                        <p className="text-sm text-slate-500 dark:text-slate-400">{t("projections.finalResult", { years: yearsToProject })}</p>
                        <h3 className="text-3xl font-bold text-primary mt-1 tracking-tight">
                            {formatCurrency(simulatedWealth)}
                        </h3>
                        <p className="text-sm font-medium text-slate-500 dark:text-slate-400 mt-2">
                            {t("projections.totalInvested", { amount: formatCurrency(totalInvested) })}
                        </p>
                        <p className="text-sm font-medium text-green-600 dark:text-green-400">
                            {t("projections.interestEarned", { amount: formatCurrency(simulatedWealth - totalInvested) })}
                        </p>
                    </div>
                </div>

                <div className="lg:col-span-2 rounded-xl bg-surface border border-border shadow-sm p-6 flex flex-col">
                    <div className="flex items-center justify-between mb-6">
                        <div>
                            <h3 className="text-lg font-bold text-foreground">{t("projections.projectedGrowth")}</h3>
                            <p className="text-sm text-slate-500 dark:text-slate-400">{t("projections.compoundInterest")}</p>
                        </div>
                    </div>
                    <div
                        className="flex-1 min-h-[350px] w-full relative cursor-crosshair select-none"
                        {...projectionBrush.containerHandlers}
                    >
                        {projectionBrush.variation && (
                            <div
                                className="absolute top-3 left-1/2 -translate-x-1/2 z-10 rounded-lg px-3 py-2 border shadow text-sm font-medium pointer-events-none"
                                style={{
                                    borderRadius: "8px",
                                    border: `1px solid ${tooltipBorder}`,
                                    boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.2)",
                                    backgroundColor: tooltipBg,
                                }}
                            >
                                <span style={{ color: tooltipLabelColor }}>{t("dashboard.periodVariation")}: </span>
                                <span style={{ color: projectionBrush.variation.absolute >= 0 ? "#22c55e" : "#ef4444" }}>
                                    {formatCurrency(projectionBrush.variation.absolute)} ({projectionBrush.variation.percent >= 0 ? "+" : ""}{projectionBrush.variation.percent.toFixed(1)}%)
                                </span>
                            </div>
                        )}
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart
                                data={projectionData}
                                margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                                {...projectionBrush.chartHandlers}
                            >
                                <defs>
                                    <linearGradient id="colorValueProj" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#137fec" stopOpacity={0.3} />
                                        <stop offset="95%" stopColor="#137fec" stopOpacity={0} />
                                    </linearGradient>
                                    <linearGradient id="colorInvested" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#94a3b8" stopOpacity={0.1} />
                                        <stop offset="95%" stopColor="#94a3b8" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartGridColor} />
                                <XAxis dataKey="name" fontSize={12} tickLine={false} axisLine={false} tickMargin={10} stroke={chartTickColor} />
                                <YAxis
                                    fontSize={12}
                                    tickLine={false}
                                    axisLine={false}
                                    tickFormatter={(value) => formatCompactCurrency(value)}
                                    width={80}
                                    stroke={chartTickColor}
                                />
                                <RechartsTooltip
                                    cursor={false}
                                    content={({ active, payload }) => (projectionBrush.isDragging ? null : active && payload?.length ? (
                                        <div className="rounded-lg px-3 py-2 border shadow" style={{ backgroundColor: tooltipBg, borderColor: tooltipBorder, boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.2)", color: tooltipTextColor }}>
                                            <p style={{ color: tooltipLabelColor }}>{payload[0].payload?.name}</p>
                                            {payload.map((p: { dataKey?: string; value?: number }) => (
                                                <p key={p.dataKey}>{p.dataKey === "value" ? t("dashboard.wealth") : t("projections.invested")}: {formatCurrency(p.value ?? 0)}</p>
                                            ))}
                                        </div>
                                    ) : null)}
                                    wrapperStyle={{ zIndex: 9999 }}
                                />
                                {projectionBrush.selectionBounds && projectionData[projectionBrush.selectionBounds[0]] && projectionData[projectionBrush.selectionBounds[1]] && (
                                    <ReferenceArea
                                        x1={projectionData[projectionBrush.selectionBounds[0]].name}
                                        x2={projectionData[projectionBrush.selectionBounds[1]].name}
                                        fill="#137fec"
                                        fillOpacity={0.15}
                                        strokeOpacity={0}
                                    />
                                )}
                                <Area type="monotone" dataKey="invested" stroke="#94a3b8" strokeWidth={2} fillOpacity={1} fill="url(#colorInvested)" />
                                <Area type="monotone" dataKey="value" stroke="#137fec" strokeWidth={3} fillOpacity={1} fill="url(#colorValueProj)" />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            </div>
        </div>
    );
}
