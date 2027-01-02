"use client";

import { useCallback, useEffect, useState } from "react";
import { Card } from "@/components/flow/ui";
import { ConfirmModal } from "@/components/ConfirmModal";
import { Change, ChangedRow, fetchChangedRows, fetchChanges, undoChange } from "@/lib/change-log";
import { moneyText, useCurrency } from "@/lib/currency-context";
import { useTranslation } from "@/lib/i18n";
import { formatMonthYear, parseCustomDate } from "@/lib/utils";
import type { HoldingCurrency } from "@/types/database";

const ICON = { net_worth: "account_balance_wallet", movements: "swap_horiz", budgets: "target" } as const;
const SHOWN = 40;
const toast = (message: string) => window.dispatchEvent(new CustomEvent("show-success-toast", { detail: { message } }));

/** What was saved lately, with the old values one click away and a button to put it back. */
export function ChangeHistory() {
    const { t, locale } = useTranslation();
    const { hidden } = useCurrency();
    const [list, setList] = useState<Change[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [open, setOpen] = useState<string | null>(null);
    const [rows, setRows] = useState<ChangedRow[] | null>(null);
    const [asking, setAsking] = useState<Change | null>(null);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);

    const load = useCallback(() => {
        fetchChanges().then((c) => { setList(c); setFailed(false); }).catch((e) => { console.error(e); setFailed(true); });
    }, []);
    useEffect(() => {
        load();
        window.addEventListener("asset-added", load);
        window.addEventListener("movement-added", load);
        return () => { window.removeEventListener("asset-added", load); window.removeEventListener("movement-added", load); };
    }, [load]);

    const toggle = (id: string) => {
        setRows(null);
        setOpen(open === id ? null : id);
        if (open !== id) fetchChangedRows(id).then(setRows).catch(() => setFailed(true));
    };
    const undo = async (c: Change) => {
        setAsking(null);
        setBusy(true);
        setProblem(null);
        try {
            if (await undoChange(c.id) === "changed-since") return setProblem(t("history.changedSince"));
            toast(t("history.done"));
            window.dispatchEvent(new CustomEvent("asset-added"));
        } catch (e) {
            console.error(e);
            setProblem(t("history.failed"));
        } finally {
            setBusy(false);
        }
    };

    const when = (iso: string) => new Date(iso).toLocaleString(locale, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    const month = (d: string | null) => (d ? formatMonthYear(parseCustomDate(d), locale) : "");
    const name = (r: ChangedRow) => { const x = (r.after ?? r.before)!; return String(x.asset ?? x.description ?? x.category ?? ""); };
    const amount = (x: Record<string, unknown> | null) => {
        if (!x) return "—";
        const coin = (x.currency ?? "BRL") as HoldingCurrency;
        return moneyText(locale, coin, Number(coin === "BRL" ? x.value ?? x.budget : x.value_local), hidden);
    };

    return (
        <Card title={t("history.title")} subtitle={t("history.hint")}>
            {problem && <p role="alert" className="mb-4 rounded-lg bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-700 dark:text-amber-400">{problem}</p>}
            {failed ? (
                <div className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="text-slate-500 dark:text-slate-400">{t("history.error")}</span>
                    <button type="button" onClick={load} className="font-bold text-primary hover:underline cursor-pointer">{t("closing.retry")}</button>
                </div>
            ) : list && !list.length ? <p className="text-sm text-slate-500 dark:text-slate-400">{t("history.empty")}</p> : (
                <ul className="max-h-[384px] overflow-y-auto divide-y divide-border">
                    {(list ?? []).map((c) => {
                        const first = c.lines[c.lines.length - 1];
                        const isOpen = open === c.id;
                        return (
                            <li key={c.id}>
                                <div className="flex min-h-16 items-center gap-3 py-2 pr-2">
                                    <button type="button" aria-expanded={isOpen} aria-label={t("history.details")} onClick={() => toggle(c.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
                                        <span className="material-symbols-outlined text-[20px] text-slate-500 dark:text-slate-400">{c.isUndo ? "undo" : ICON[first.table]}</span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm font-semibold text-foreground">{[t(`history.${first.table}`), month(first.month)].filter(Boolean).join(", ")}</span>
                                            <span className="block truncate text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                                {when(c.at)}. {c.isUndo ? t("history.isUndo") : [...c.lines].reverse().map((l) => t(`history.${l.op}`, { n: l.rows })).join(", ")}
                                            </span>
                                        </span>
                                        <span className="material-symbols-outlined text-[20px] text-slate-400">{isOpen ? "expand_less" : "expand_more"}</span>
                                    </button>
                                    {c.undone ? <span className="w-24 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">{t("history.undone")}</span> : (
                                        <button type="button" disabled={busy} onClick={() => setAsking(c)} className="w-24 h-10 rounded-lg bg-border/50 text-xs font-bold text-foreground hover:bg-border transition-colors cursor-pointer disabled:opacity-50">{t("history.undo")}</button>
                                    )}
                                </div>
                                {isOpen && (
                                    <ul className="mb-3 ml-8 mr-2 flex flex-col gap-1.5 text-xs tabular-nums">
                                        {!rows && <li className="text-slate-500">{t("health.loading")}</li>}
                                        {rows?.slice(0, SHOWN).map((r, i) => (
                                            <li key={i} className="flex flex-wrap justify-between gap-x-3">
                                                <span className="min-w-0 truncate text-foreground">{name(r)}</span>
                                                <span className="text-slate-500 dark:text-slate-400">{amount(r.before)} <span aria-hidden>→</span> <span className="font-semibold text-foreground">{amount(r.after)}</span></span>
                                            </li>
                                        ))}
                                        {rows && rows.length > SHOWN && <li className="text-slate-500">{t("history.more", { n: rows.length - SHOWN })}</li>}
                                    </ul>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {asking && <ConfirmModal isOpen title={t("history.undo")} message={t("history.confirm")} confirmLabel={t("history.undo")} onConfirm={() => void undo(asking)} onCancel={() => setAsking(null)} />}
        </Card>
    );
}
