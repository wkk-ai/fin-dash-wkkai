"use client";

import { useMemo, useState } from "react";
import { useTranslation } from "@/lib/i18n";
import { Flow, Kind, KINDS, KIND_CATEGORY, merchantKey, merchantOf } from "@/lib/cashflow";
import { deleteMovement, saveRule, updateMovement } from "@/lib/supabase-data";
import { KIND_ICON, prettyName } from "./ui";
import { ConfirmModal } from "@/components/ConfirmModal";

/**
 * The month's lines. Each change is saved on its own line (by id) — nothing else in the history is touched.
 * Changing a category can also be remembered for the merchant, so the next import gets it right.
 */
export default function FlowTable({ flows, categories, onChanged }: {
    flows: Flow[];
    categories: string[];
    onChanged: () => void;
}) {
    const { t, formatCurrency, locale } = useTranslation();
    const [query, setQuery] = useState("");
    const [kind, setKind] = useState<Kind | "all">("all");
    const [busy, setBusy] = useState<string | null>(null);
    const [remember, setRemember] = useState(true);

    const rows = useMemo(() => {
        const q = query.trim().toLowerCase();
        return flows
            .filter((f) => kind === "all" || f.kind === kind)
            .filter((f) => !q || `${f.description} ${f.category} ${f.counterparty || ""}`.toLowerCase().includes(q))
            .sort((a, b) => (a.txDate < b.txDate ? 1 : a.txDate > b.txDate ? -1 : a.value - b.value));
    }, [flows, query, kind]);

    const kindsPresent = useMemo(() => KINDS.filter((k) => flows.some((f) => f.kind === k)), [flows]);

    const change = async (f: Flow, patch: { category?: string; kind?: Kind }) => {
        if (!f.id) return;
        setBusy(f.id);
        try {
            const next = { ...patch };
            if (patch.kind && patch.kind !== "expense" && patch.kind !== "income" && !patch.category) next.category = KIND_CATEGORY[patch.kind] || f.category;
            await updateMovement(f.id, next);
            const key = merchantKey(f.counterparty || f.description);
            if (remember && key.length >= 4) {
                await saveRule({ pattern: key, kind: next.kind ?? f.kind, category: next.category ?? f.category }).catch(() => undefined);
            }
            onChanged();
        } finally {
            setBusy(null);
        }
    };

    const [asking, setAsking] = useState<Flow | null>(null);
    const remove = async (f: Flow) => {
        if (!f.id) return;
        setBusy(f.id);
        try {
            await deleteMovement(f.id);
            onChanged();
        } finally {
            setBusy(null);
        }
    };

    const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, { day: "2-digit", month: "short", timeZone: "UTC" }).replace(".", "");

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-col md:flex-row md:items-center gap-3">
                <div className="relative flex-1">
                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">search</span>
                    <input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={t("flow.table.search")}
                        className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 select-none">
                    <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="accent-blue-600" />
                    {t("flow.table.remember")}
                </label>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
                {(["all", ...kindsPresent] as const).map((k) => (
                    <button
                        key={k}
                        type="button"
                        onClick={() => setKind(k)}
                        className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${kind === k ? "bg-primary text-white border-primary" : "bg-surface text-slate-600 dark:text-slate-300 border-border hover:border-primary/40"}`}
                    >
                        {k === "all" ? t("flow.table.all") : t(`flow.kind.${k}`)}
                    </button>
                ))}
            </div>

            <div className="divide-y divide-border/60">
                {rows.map((f) => (
                    <div key={f.id || `${f.txDate}${f.description}${f.value}`} className={`py-3 flex flex-col md:flex-row md:items-center gap-2 md:gap-4 ${busy === f.id ? "opacity-50" : ""}`}>
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                            <span className="material-symbols-outlined text-[18px] text-slate-400 shrink-0" title={t(`flow.kind.${f.kind}`)}>{KIND_ICON[f.kind]}</span>
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-foreground truncate">{prettyName(merchantOf(f.counterparty || f.description) || f.description)}</p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                    {day(f.txDate)}
                                    {f.installmentTotal ? ` · ${f.installmentN}/${f.installmentTotal}` : ""}
                                    {f.note ? ` · ${f.note}` : ""}
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 md:w-[380px] shrink-0">
                            <select
                                value={f.kind}
                                disabled={!f.id || busy === f.id}
                                onChange={(e) => change(f, { kind: e.target.value as Kind })}
                                className="w-[44%] rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                                aria-label={t("flow.table.kind")}
                            >
                                {KINDS.map((k) => <option key={k} value={k}>{t(`flow.kind.${k}`)}</option>)}
                            </select>
                            <select
                                value={f.category}
                                disabled={!f.id || busy === f.id}
                                onChange={(e) => change(f, { category: e.target.value })}
                                className="w-[56%] rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                                aria-label={t("flow.table.category")}
                            >
                                {!f.category && <option value="">{t("flow.noCategory")}</option>}
                                {Array.from(new Set([f.category, ...categories].filter(Boolean))).sort((a, b) => a.localeCompare(b)).map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                        </div>
                        <div className="flex items-center justify-between md:justify-end gap-3 md:w-[150px] shrink-0">
                            <span className={`text-sm font-bold tabular-nums ${f.value >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"}`}>
                                {f.value >= 0 ? "+" : ""}{formatCurrency(f.value)}
                            </span>
                            <button type="button" onClick={() => setAsking(f)} disabled={!f.id || busy === f.id} className="p-1 rounded text-slate-400 hover:text-red-500" aria-label={t("flow.table.delete")}>
                                <span className="material-symbols-outlined text-[18px]">delete</span>
                            </button>
                        </div>
                    </div>
                ))}
                {rows.length === 0 && <p className="py-8 text-center text-sm text-slate-500">{t("flow.table.empty")}</p>}
            </div>
            <ConfirmModal
                isOpen={!!asking}
                title={t("flow.table.confirmDelete")}
                message={asking ? prettyName(merchantOf(asking.counterparty || asking.description) || asking.description) : ""}
                confirmLabel={t("common.delete")}
                variant="danger"
                onCancel={() => setAsking(null)}
                onConfirm={() => { const f = asking; setAsking(null); if (f) void remove(f); }}
            />
        </div>
    );
}
