"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useTranslation } from "@/lib/i18n";
import {
    Draft, Flow, Kind, KINDS, KIND_CATEGORY, Rule, categorize, learnRules, merchantKey, merchantOf, monthOf, parseStatement, reviewReason,
    StatementType,
} from "@/lib/cashflow";
import { fetchMovements, fetchRules, insertFlows, linkMovement, movementToFlow, saveRule } from "@/lib/supabase-data";
import { BANKS, bankFromFile, bankOfSource, findRepeats } from "@/lib/statement-match";
import { CustomCombobox } from "@/components/CustomCombobox";
import { ColumnMap, guessColumns, parseGenericCsv, readTable } from "@/lib/insights";
import { Card, prettyName } from "./ui";

type FileResult = {
    name: string; type: StatementType | null; rows: Draft[];
    /** Whose statement it is ("" = the account holder). */
    owner: string;
    /** Files of other banks: the raw text, its header and which columns hold what. */
    text?: string; header?: string[]; map?: ColumnMap; bank?: string;
};

const selectClass = "w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-xs text-foreground";

/**
 * Month close, bank statements: drop the account CSV and the card bill CSV together. Each line gets a kind
 * and a category (your rules first, then your history, then common merchants). Only the lines nobody knows
 * are shown for review. Lines already saved are skipped, so importing the same file twice is harmless.
 */
export default function StatementImport({ partner = "" }: { partner?: string }) {
    const { t, formatCurrency, locale } = useTranslation();
    const inputRef = useRef<HTMLInputElement>(null);
    const [files, setFiles] = useState<FileResult[]>([]);
    const [drafts, setDrafts] = useState<Draft[]>([]);
    const [saved, setSaved] = useState<Flow[]>([]);
    const existing = useMemo(() => new Set(saved.filter((f) => f.externalId).map((f) => `${f.source}|${f.externalId}`)), [saved]);
    /** Lines shown for review stay on the list until saved, even once they have a category. */
    const [listed, setListed] = useState<Set<number>>(new Set());
    /** Answer for a line that looks like one typed by hand: the same one, or two different ones. */
    const [answers, setAnswers] = useState<Record<number, "same" | "two">>({});
    const [skipOther, setSkipOther] = useState(true);
    const [ready, setReady] = useState(false);
    const [categories, setCategories] = useState<string[]>([]);
    const [manual, setManual] = useState<Rule[]>([]);
    const [learned, setLearned] = useState<Rule[]>([]);
    const [remember, setRemember] = useState<Record<number, boolean>>({});
    const [saving, setSaving] = useState(false);
    const [result, setResult] = useState<{ inserted: number; skipped: number; month: string } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [showAll, setShowAll] = useState(false);
    const [openBal, setOpenBal] = useState("");
    const [closeBal, setCloseBal] = useState("");
    const [dragging, setDragging] = useState(false);

    // History and rules: what the app already knows about you. Nothing can be compared without it.
    const load = useCallback(async () => {
        const [{ movements }, rules] = await Promise.all([fetchMovements(), fetchRules()]);
        const flows = movements.map(movementToFlow);
        const known = { manual: rules.filter((r) => !r.learned), learned: learnRules(flows) };
        setSaved(flows);
        setCategories(Array.from(new Set(flows.map((f) => f.category).filter(Boolean))).sort((a, b) => a.localeCompare(b)));
        setManual(known.manual);
        setLearned(known.learned);
        setReady(true);
        return known;
    }, []);
    useEffect(() => { load().catch(console.error); }, [load]);
    const banks = useMemo(() => Array.from(new Set([...saved.map((f) => bankOfSource(String(f.source))).filter((b): b is string => !!b), ...BANKS])), [saved]);

    const readFiles = async (list: FileList | File[]) => {
        setError(null);
        setResult(null);
        let known = { manual, learned };
        if (!ready) {
            try { known = await load(); } catch { setError(t("flow.import.historyError")); return; }
        }
        const out: FileResult[] = [];
        for (const f of Array.from(list)) {
            if (!/\.csv$/i.test(f.name)) continue;
            const text = await f.text();
            const parsed = parseStatement(text, f.name);
            if (parsed.type) out.push({ name: f.name, type: parsed.type, rows: parsed.rows, owner: "" });
            else {
                // Not a Nubank file: guess the columns and let the person fix them.
                const header = readTable(text)[0] || [];
                const map = guessColumns(header);
                const bank = bankFromFile(f.name, banks);
                out.push({ name: f.name, type: null, rows: parseGenericCsv(text, map, bank || "Banco"), owner: "", text, header, map, bank });
            }
        }
        if (!out.length) {
            setError(t("flow.import.onlyCsv"));
            return;
        }
        apply([...files.filter((x) => !out.some((o) => o.name === x.name)), ...out], known);
    };

    const apply = (list: FileResult[], known = { manual, learned }) => {
        setFiles(list);
        // Lines already corrected by hand keep the correction when another file or a bank name changes the list.
        const mine = new Map(drafts.map((d, i) => [d.externalId, { d, keep: remember[i] }] as const).filter(([, m]) => m.d.ruleSource === "manual"));
        const keep: Record<number, boolean> = {};
        const open = new Set<number>();
        const next = categorize(list.flatMap((x) => x.rows.map((r) => ({ ...r, owner: x.owner || null }))), known.manual, known.learned).map((d, i) => {
            const m = mine.get(d.externalId);
            if (d.review || m) open.add(i);
            if (!m) return d;
            if (m.keep) keep[i] = true;
            return { ...d, kind: m.d.kind, category: m.d.category, ruleSource: m.d.ruleSource, review: m.d.review };
        });
        setDrafts(next);
        setListed(open);
        setRemember(keep);
        setAnswers({});
    };

    const patchFile = (name: string, patch: Partial<FileResult>) => {
        apply(files.map((f) => {
            if (f.name !== name) return f;
            const next = { ...f, ...patch };
            if (next.text && next.map) next.rows = parseGenericCsv(next.text, next.map, next.bank || "Banco");
            return next;
        }));
    };

    const fresh = useMemo(() => drafts.map((d, i) => ({ d, i, dup: existing.has(`${d.source}|${d.externalId}`) })), [drafts, existing]);
    const repeats = useMemo(() => findRepeats(fresh.filter((x) => !x.dup), saved), [fresh, saved]);
    const byHand = repeats.filter((r) => r.why === "manual");
    const fromOther = repeats.filter((r) => r.why === "other_file");
    const openAnswers = byHand.filter((r) => !answers[r.i]).length;
    const noBank = files.some((f) => f.map && !f.bank?.trim());
    const skip = new Set(skipOther ? fromOther.map((r) => r.i) : []);
    const toSave = fresh.filter((x) => !x.dup && !skip.has(x.i));
    const needYou = toSave.filter((x) => x.d.review);
    const month = useMemo(() => {
        const c: Record<string, number> = {};
        toSave.forEach((x) => { const m = monthOf(x.d.txDate); c[m] = (c[m] || 0) + 1; });
        return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
    }, [toSave]);

    const setDraft = (i: number, patch: Partial<Draft>) => {
        setDrafts((prev) => prev.map((d, j) => {
            if (j !== i) return d;
            const next: Draft = { ...d, ...patch, ruleSource: "manual" };
            if (patch.kind && patch.kind !== "expense" && patch.kind !== "income" && !patch.category) next.category = KIND_CATEGORY[patch.kind] || next.category;
            next.review = reviewReason(next);
            return next;
        }));
        setRemember((r) => ({ ...r, [i]: r[i] ?? true }));
    };

    const save = async () => {
        setSaving(true);
        setError(null);
        try {
            const rows = toSave.map((x) => x.d).map(({ review, ruleSource, ...f }) => { void review; void ruleSource; return f; });
            // The same line typed by hand before becomes the bank's line, so it is never counted twice.
            const joined = new Map(byHand.filter((r) => answers[r.i] === "same").map((r) => [drafts[r.i].externalId, r.saved.id]));
            for (const row of rows) {
                const id = joined.get(row.externalId);
                if (id) await linkMovement(id, row);
            }
            const res = await insertFlows(rows.filter((r) => !joined.has(r.externalId)));
            // Remember the corrections for next month.
            for (const x of toSave) {
                if (!remember[x.i]) continue;
                const key = merchantKey(x.d.counterparty || x.d.description);
                if (key.length >= 4 && !/^creditoemconta/.test(key)) await saveRule({ pattern: key, kind: x.d.kind, category: x.d.category }).catch(() => undefined);
            }
            setResult({ ...res, month });
            await load();
            window.dispatchEvent(new CustomEvent("movement-added"));
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setSaving(false);
        }
    };

    // Account check: opening balance + lines = closing balance (both typed from the bank app, optional).
    const contaAll = drafts.filter((d) => d.source === "nubank_conta");
    const contaIn = contaAll.filter((d) => d.value > 0).reduce((a, d) => a + d.value, 0);
    const contaOut = contaAll.filter((d) => d.value < 0).reduce((a, d) => a + d.value, 0);
    const parseBal = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
    const balanceOk = openBal && closeBal ? Math.abs(parseBal(openBal) + contaIn + contaOut - parseBal(closeBal)) < 0.01 : null;
    const card = drafts.filter((d) => /cartao$/.test(String(d.source)));
    const cardPurchases = -card.filter((d) => d.kind === "expense").reduce((a, d) => a + d.value, 0);

    const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, { day: "2-digit", month: "short", timeZone: "UTC" }).replace(".", "");
    const reviewRows = showAll ? toSave : toSave.filter((x) => listed.has(x.i));

    return (
        <Card
            title={t("flow.import.title")}
            subtitle={t("flow.import.subtitle")}
        >
            <div
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); void readFiles(e.dataTransfer.files); }}
                onClick={() => inputRef.current?.click()}
                className={`rounded-xl border-2 border-dashed px-4 py-8 text-center cursor-pointer transition-colors ${dragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"}`}
            >
                <span className="material-symbols-outlined text-[32px] text-slate-400">upload_file</span>
                <p className="text-sm font-semibold text-foreground mt-2">{t("flow.import.drop")}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t("flow.import.dropHint")}</p>
                <input ref={inputRef} type="file" accept=".csv,text/csv" multiple hidden onChange={(e) => e.target.files && void readFiles(e.target.files)} />
            </div>

            {error && <p className="mt-4 text-sm text-red-500">{error}</p>}

            {files.length > 0 && (
                <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-3">
                    {files.map((f) => {
                        const dates = f.rows.map((r) => r.txDate).sort();
                        return (
                            <div key={f.name} className="rounded-lg border border-border p-4">
                                <p className="text-sm font-bold text-foreground">{f.type ? t(`flow.import.type.${f.type}`) : t("flow.import.other")}</p>
                                <p className="text-xs text-slate-500 truncate">{f.name}</p>
                                {f.rows.length > 0 ? (
                                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-2">
                                        {t("flow.import.lines", { n: f.rows.length })} · {day(dates[0])} – {day(dates[dates.length - 1])}
                                    </p>
                                ) : (
                                    <p className="text-xs text-red-500 mt-2">{t("flow.import.noLines")}</p>
                                )}
                                {f.map && f.header && (
                                    <div className="mt-3 grid grid-cols-2 gap-2">
                                        <label className="col-span-2 text-[11px] font-semibold text-slate-500">
                                            {t("flow.import.bank")}
                                            <CustomCombobox options={banks} value={f.bank || ""} onChange={(bank) => patchFile(f.name, { bank })} placeholder={t("flow.import.bankPick")} className={`${selectClass} ${f.bank ? "" : "border-amber-400"}`} />
                                        </label>
                                        {(["date", "description", "value"] as const).map((k) => (
                                            <label key={k} className={`text-[11px] font-semibold text-slate-500 ${k === "description" ? "col-span-2" : ""}`}>
                                                {t(`flow.import.col.${k}`)}
                                                <select value={f.map![k]} onChange={(e) => patchFile(f.name, { map: { ...f.map!, [k]: Number(e.target.value) } })} className={selectClass}>
                                                    {f.header!.map((hname, hi) => <option key={hi} value={hi}>{hname || `#${hi + 1}`}</option>)}
                                                </select>
                                            </label>
                                        ))}
                                        <label className="col-span-2 flex items-center gap-2 text-xs text-foreground">
                                            <input type="checkbox" checked={f.map.spendPositive} onChange={(e) => patchFile(f.name, { map: { ...f.map!, spendPositive: e.target.checked } })} />
                                            {t("flow.import.isCard")}
                                        </label>
                                    </div>
                                )}
                                {partner && (
                                    <label className="mt-3 block text-[11px] font-semibold text-slate-500">
                                        {t("flow.import.owner")}
                                        <select value={f.owner} onChange={(e) => patchFile(f.name, { owner: e.target.value })} className={selectClass}>
                                            <option value="">{t("flow.import.ownerMe")}</option>
                                            <option value={partner}>{partner}</option>
                                        </select>
                                    </label>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {drafts.length > 0 && (
                <>
                    {/* Checks */}
                    <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {contaAll.length > 0 && (
                            <div className="rounded-lg bg-background border border-border p-4">
                                <p className="text-sm font-bold text-foreground">{t("flow.import.checkAccount")}</p>
                                <p className="text-xs text-slate-500 mt-1 tabular-nums">
                                    {t("flow.import.inOut", { in: formatCurrency(contaIn), out: formatCurrency(-contaOut), net: formatCurrency(contaIn + contaOut) })}
                                </p>
                                <div className="flex gap-2 mt-3">
                                    <input value={openBal} onChange={(e) => setOpenBal(e.target.value)} placeholder={t("flow.import.openBal")} className="w-1/2 rounded-lg border border-border bg-surface px-2 py-1.5 text-xs" inputMode="decimal" />
                                    <input value={closeBal} onChange={(e) => setCloseBal(e.target.value)} placeholder={t("flow.import.closeBal")} className="w-1/2 rounded-lg border border-border bg-surface px-2 py-1.5 text-xs" inputMode="decimal" />
                                </div>
                                {balanceOk != null && (
                                    <p className={`text-xs font-semibold mt-2 ${balanceOk ? "text-emerald-600" : "text-red-500"}`}>
                                        {balanceOk ? t("flow.import.balanceOk") : t("flow.import.balanceOff")}
                                    </p>
                                )}
                            </div>
                        )}
                        {card.length > 0 && (
                            <div className="rounded-lg bg-background border border-border p-4">
                                <p className="text-sm font-bold text-foreground">{t("flow.import.checkCard")}</p>
                                <p className="text-xs text-slate-500 mt-1 tabular-nums">{t("flow.import.cardTotal", { total: formatCurrency(cardPurchases) })}</p>
                                <p className="text-xs text-slate-500 mt-1">{t("flow.import.cardHint")}</p>
                            </div>
                        )}
                    </div>

                    {/* Possible repeats: asked here, never added twice in silence */}
                    {byHand.length > 0 && (
                        <div className="mt-6 rounded-xl bg-amber-500/10 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-sm font-bold text-foreground">{t("flow.import.repeatTitle", { n: byHand.length })}</p>
                                {byHand.length > 1 && (
                                    <button type="button" onClick={() => setAnswers(Object.fromEntries(byHand.map((r) => [r.i, "same"])))} className="tap text-xs font-semibold text-primary hover:underline">{t("flow.import.repeatAll")}</button>
                                )}
                            </div>
                            <div className="mt-2 divide-y divide-border/60">
                                {byHand.map((r) => (
                                    <div key={r.i} className="py-2.5 flex flex-col md:flex-row md:items-center gap-2 md:gap-4">
                                        <p className="min-w-0 flex-1 text-xs text-slate-600 dark:text-slate-300">
                                            <span className="font-semibold text-foreground">{drafts[r.i].description}</span> · {day(drafts[r.i].txDate)} · <span className="tabular-nums">{formatCurrency(drafts[r.i].value)}</span>
                                            <span className="block mt-0.5">{t("flow.import.repeatTyped", { name: r.saved.description })}</span>
                                        </p>
                                        <div className="flex gap-2 shrink-0" role="radiogroup" aria-label={r.saved.description}>
                                            {(["same", "two"] as const).map((a) => (
                                                <button key={a} type="button" role="radio" aria-checked={answers[r.i] === a} onClick={() => setAnswers((p) => ({ ...p, [r.i]: a }))}
                                                    className={`rounded-lg px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${answers[r.i] === a ? "bg-primary text-white" : "bg-surface text-foreground hover:bg-border"}`}>
                                                    {t(`flow.import.repeat.${a}`)}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                    {fromOther.length > 0 && (
                        <label className="mt-4 flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                            <input type="checkbox" checked={skipOther} onChange={(e) => setSkipOther(e.target.checked)} className="accent-primary" />
                            {t("flow.import.skipOther", { n: fromOther.length })}
                        </label>
                    )}

                    {/* Review */}
                    <div className="mt-6 flex items-center justify-between gap-3">
                        <div>
                            <p className="text-sm font-bold text-foreground">
                                {needYou.length ? t("flow.import.needYou", { n: needYou.length }) : t("flow.import.allKnown")}
                            </p>
                            <p className="text-xs text-slate-500">
                                {t("flow.import.summary", { total: toSave.length, dup: fresh.length - toSave.length })}
                            </p>
                        </div>
                        <button type="button" onClick={() => setShowAll((v) => !v)} className="text-xs font-semibold text-primary hover:underline shrink-0">
                            {showAll ? t("flow.import.showNeed") : t("flow.import.showAll")}
                        </button>
                    </div>

                    <div className="mt-3 divide-y divide-border/60">
                        {reviewRows.map(({ d, i }) => (
                            <div key={i} className="py-3 flex flex-col md:flex-row md:items-center gap-2 md:gap-4">
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold text-foreground truncate">{prettyName(merchantOf(d.counterparty || d.description) || d.description)}</p>
                                    <p className="text-xs text-slate-500 truncate">
                                        {day(d.txDate)} · {d.description}
                                        {d.review === "unknown_credit" ? ` · ${t("flow.import.unknownCredit")}` : ""}
                                    </p>
                                </div>
                                <div className="flex items-center gap-2 md:w-[380px] shrink-0">
                                    <select value={d.kind} onChange={(e) => setDraft(i, { kind: e.target.value as Kind })} className="w-[44%] rounded-lg border border-border bg-background px-2 py-1.5 text-xs">
                                        {KINDS.map((k) => <option key={k} value={k}>{t(`flow.kind.${k}`)}</option>)}
                                    </select>
                                    <input
                                        list="flow-categories"
                                        value={d.category}
                                        onChange={(e) => setDraft(i, { category: e.target.value })}
                                        placeholder={t("flow.noCategory")}
                                        className={`w-[56%] rounded-lg border bg-background px-2 py-1.5 text-xs ${d.review === "no_category" ? "border-amber-400" : "border-border"}`}
                                    />
                                </div>
                                <span className={`md:w-[120px] text-right text-sm font-bold tabular-nums ${d.value >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"}`}>
                                    {d.value >= 0 ? "+" : ""}{formatCurrency(d.value)}
                                </span>
                            </div>
                        ))}
                    </div>
                    <datalist id="flow-categories">
                        {categories.map((c) => <option key={c} value={c} />)}
                    </datalist>

                    <div className="mt-6 flex flex-col md:flex-row md:items-center justify-between gap-3">
                        {noBank || openAnswers > 0
                            ? <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">{noBank ? t("flow.import.needBank") : t("flow.import.needAnswer", { n: openAnswers })}</p>
                            : <p className="text-xs text-slate-500">{t("flow.import.privacy")}</p>}
                        <button
                            type="button"
                            onClick={save}
                            disabled={saving || toSave.length === 0 || openAnswers > 0 || noBank}
                            className="px-5 py-2.5 rounded-lg text-sm font-bold text-white bg-primary hover:bg-primary/90 disabled:opacity-50 shrink-0"
                        >
                            {saving ? t("flow.import.saving") : t("flow.import.save", { n: toSave.length })}
                        </button>
                    </div>
                    {result && (
                        <p className="mt-3 text-sm text-emerald-600 dark:text-emerald-400 font-semibold">
                            {t("flow.import.saved", { n: result.inserted, dup: result.skipped })}{" "}
                            <Link href={`/movements?m=${result.month}`} className="underline">{t("flow.import.seeFlow")}</Link>
                        </p>
                    )}
                    {contaAll.length === 0 && card.length > 0 && (
                        <p className="mt-3 text-xs text-slate-500">{t("flow.import.addAccountToo")}</p>
                    )}
                </>
            )}
        </Card>
    );
}
