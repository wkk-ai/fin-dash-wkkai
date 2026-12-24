"use client";

import { ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "@/lib/i18n";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/lib/supabase";
import { fetchNetWorth } from "@/lib/supabase-data";
import StatementImport from "@/components/flow/StatementImport";
import MonthReport from "@/components/hub/MonthReport";
import { ClosingChips } from "@/components/hub/cards";
import { useHub } from "@/components/hub/useHub";
import "./reader.css";

const BASE = (process.env.NODE_ENV === "production" ? "/fin-dash-wkkai" : "") + "/reader/";
const LOCAL_SETTINGS = "fintrack-reader-settings";

type ReaderOptions = {
    uid: string;
    history: unknown[];
    settings: Record<string, unknown>;
    saveSettings: (s: Record<string, unknown>) => Promise<void>;
    loadBonds: () => Promise<unknown[]>;
    send: (csv: string) => void;
};
type ReaderWindow = Window & { __READER_BASE?: string; ReaderApp?: { start: (el: HTMLElement, o: ReaderOptions) => void } };

async function loadSettings(): Promise<Record<string, unknown>> {
    const { data, error } = await supabase.from("reader_settings").select("data").maybeSingle();
    if (!error && data?.data) return data.data as Record<string, unknown>;
    try {
        return JSON.parse(localStorage.getItem(LOCAL_SETTINGS) || "{}");
    } catch {
        return {};
    }
}

async function saveSettings(s: Record<string, unknown>): Promise<void> {
    try {
        localStorage.setItem(LOCAL_SETTINGS, JSON.stringify(s));
    } catch {
        /* storage unavailable */
    }
    await supabase.from("reader_settings").upsert({ data: s, updated_at: new Date().toISOString() });
}

function Step({ n, title, hint, done, children }: { n: number; title: string; hint: string; done?: boolean; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-4 print:hidden">
            <div className="flex items-center gap-3">
                <span className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${done ? "bg-emerald-500 text-white" : "bg-primary/15 text-primary"}`}>
                    {done ? <span className="material-symbols-outlined text-[18px]">check</span> : n}
                </span>
                <div className="min-w-0">
                    <h2 className="text-lg md:text-xl font-bold text-foreground">{title}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>
                </div>
            </div>
            {children}
        </section>
    );
}

/**
 * Close the month in three steps: net worth (bank screenshots read in this browser, by hand or from a file),
 * statements (account and card), and the month on one page. The screenshots never leave the device.
 */
export default function ImportPage() {
    const { t } = useTranslation();
    const { user } = useAuth();
    const h = useHub();
    const ref = useRef<HTMLDivElement>(null);
    const uid = user?.id ?? "anon";
    const [readerState, setReaderState] = useState<"loading" | "ready" | "failed">("loading");
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const w = window as ReaderWindow;
        w.__READER_BASE = BASE;
        let cancelled = false;
        const start = async () => {
            const [history, settings] = await Promise.all([fetchNetWorth().catch(() => []), loadSettings()]);
            if (cancelled || !ref.current || !w.ReaderApp) return;
            w.ReaderApp.start(ref.current, {
                uid,
                history,
                settings,
                saveSettings,
                loadBonds: async () => {
                    const { data } = await supabase.from("bond_purchases").select("*");
                    return data ?? [];
                },
                send: (csv) => window.dispatchEvent(new CustomEvent("open-new-entry", { detail: { startAt: "csv-portfolio", csv } })),
            });
            setReaderState("ready");
        };
        if (w.ReaderApp) void start().catch(() => setReaderState("failed"));
        else {
            const s = document.createElement("script");
            s.src = `${BASE}app.js?v=${process.env.NEXT_PUBLIC_BUILD ?? ""}${attempt ? `&r=${attempt}` : ""}`;
            s.onload = () => void start().catch(() => setReaderState("failed"));
            s.onerror = () => { if (!cancelled) setReaderState("failed"); };
            document.body.appendChild(s);
        }
        return () => {
            cancelled = true;
        };
    }, [uid, attempt]);

    const last = h.status[h.status.length - 1];
    const open = (startAt: "update" | "ai") => window.dispatchEvent(new CustomEvent("open-new-entry", { detail: { startAt } }));
    const altClass = "flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-semibold text-foreground hover:border-primary/50 transition-colors cursor-pointer";

    return (
        <div className="flex flex-col gap-10 pb-20">
            <div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold text-foreground">{t("closing.title")}</h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{t("closing.subtitle")}</p>
                </div>
                {!h.loading && <ClosingChips h={h} />}
            </div>

            <Step n={1} title={t("closing.step1")} hint={t("closing.step1Hint")} done={last?.netWorth}>
                <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => open("update")} className={altClass}><span className="material-symbols-outlined text-[18px] text-primary">edit</span>{t("closing.byHand")}</button>
                    <button type="button" onClick={() => open("ai")} className={altClass}><span className="material-symbols-outlined text-[18px] text-primary">upload_file</span>{t("closing.byFile")}</button>
                </div>
                {readerState === "loading" && <p className="text-sm text-slate-500 dark:text-slate-400">{t("closing.loading")}</p>}
                {readerState === "failed" && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
                        <p className="text-sm font-semibold text-foreground">{t("closing.failed")}</p>
                        <button type="button" onClick={() => { setReaderState("loading"); setAttempt((a) => a + 1); }} className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white cursor-pointer">{t("closing.retry")}</button>
                    </div>
                )}
                <div ref={ref} className="reader" />
            </Step>

            <Step n={2} title={t("closing.step2")} hint={t("closing.step2Hint")} done={last?.account}>
                <div id="extratos" className="scroll-mt-24">
                    <StatementImport partner={h.plan.partnerName} />
                </div>
            </Step>

            <section className="flex flex-col gap-4">
                <div className="flex items-center gap-3 print:hidden">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary text-sm font-bold">3</span>
                    <div>
                        <h2 className="text-lg md:text-xl font-bold text-foreground">{t("closing.step3")}</h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{t("closing.step3Hint")}</p>
                    </div>
                </div>
                {!h.loading && <MonthReport h={h} />}
            </section>
        </div>
    );
}
