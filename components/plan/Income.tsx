"use client";

import Link from "next/link";
import { useTranslation } from "@/lib/i18n";
import { income } from "@/lib/plan";
import { Card, useFlowColors } from "@/components/flow/ui";
import { PlanData } from "./usePlanData";
import { Field, Group, HBars, NumInput, SelectInput, SplitBar, inputClass, useMoney } from "./ui";

export default function Income({ data }: { data: PlanData }) {
    const { t } = useTranslation();
    const formatCurrency = useMoney();
    const c = useFlowColors();
    const { plan, update, real } = data;
    const R = income(plan);
    const money = (v: number) => formatCurrency(v);
    const perMonth = (v: number) => t("plan.perMonthNet", { v: money(v) });
    const partner = plan.partnerName || t("plan.income.partner");
    const rentNet = plan.rentMine ? plan.rent * (1 - plan.rentTaxPct / 100) : 0;

    const rows = [
        { who: t("plan.income.you"), pay: R.pay },
        { who: partner, pay: R.partnerPay },
    ];

    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:items-start">
            <Card className="lg:col-span-2" title={t("plan.income.title")} subtitle={t("plan.income.subtitle")}>
                <div className="flex flex-col gap-7">
                    <Group title={t("plan.income.you")} total={perMonth(R.mineYear / 12)}>
                        <Field label={t("plan.income.salary")} hint={t("plan.income.salaryHint", { v: money(plan.salary * 13 + plan.bonus) })}>
                            <NumInput value={plan.salary} onChange={(v) => update({ salary: v })} />
                        </Field>
                        <Field label={t("plan.income.bonus")}><NumInput value={plan.bonus} onChange={(v) => update({ bonus: v })} /></Field>
                        <Field label={t("plan.income.vacation")}>
                            <SelectInput value={plan.vacation} onChange={(v) => update({ vacation: v })} options={[{ value: "included", label: t("plan.income.vacationIncluded") }, { value: "add", label: t("plan.income.vacationAdd") }]} />
                        </Field>
                        <Field label={t("plan.income.dependents")}><NumInput value={plan.dependents} onChange={(v) => update({ dependents: Math.round(v) })} /></Field>
                    </Group>

                    <Group title={partner} total={perMonth(R.partnerYear / 12)}>
                        <Field label={t("plan.income.partnerName")}>
                            <input className={inputClass} value={plan.partnerName} onChange={(e) => update({ partnerName: e.target.value })} />
                        </Field>
                        <Field label={t("plan.income.partnerPay")}><NumInput value={plan.partner} onChange={(v) => update({ partner: v })} /></Field>
                        <Field label={t("plan.income.partnerMode")}>
                            <SelectInput value={plan.partnerMode} onChange={(v) => update({ partnerMode: v })} options={[{ value: "gross", label: t("plan.income.gross") }, { value: "net", label: t("plan.income.net") }]} />
                        </Field>
                    </Group>

                    <Group title={t("plan.income.rent")} total={perMonth(R.rentYear / 12)}>
                        <Field label={t("plan.income.rentValue")}><NumInput value={plan.rent} onChange={(v) => update({ rent: v })} /></Field>
                        <Field label={t("plan.income.rentMine")}>
                            <SelectInput value={plan.rentMine ? "yes" : "no"} onChange={(v) => update({ rentMine: v === "yes" })} options={[{ value: "yes", label: t("plan.yes") }, { value: "no", label: t("plan.no") }]} />
                        </Field>
                        <Field label={t("plan.income.rentTax")} hint={t("plan.income.rentTaxHint")}><NumInput value={plan.rentTaxPct} onChange={(v) => update({ rentTaxPct: v })} /></Field>
                        <Field label={t("plan.income.rentWhen")}>
                            <SelectInput value={plan.rentAfterMove ? "move" : "now"} onChange={(v) => update({ rentAfterMove: v === "move" })} options={[{ value: "now", label: t("plan.income.rentNow") }, { value: "move", label: t("plan.income.rentAfterMove") }]} />
                        </Field>
                    </Group>

                    <Group title={t("plan.income.offAccount")} total={t("plan.perMonth", { v: money(R.offAccountYear / 12) })}>
                        <Field label={t("plan.income.fgts")} hint={t("plan.income.fgtsHint")}><NumInput value={plan.fgtsPct} onChange={(v) => update({ fgtsPct: v })} /></Field>
                        <Field label={t("plan.income.pension")} hint={t("plan.income.pensionHint")}><NumInput value={plan.pensionPct} onChange={(v) => update({ pensionPct: v })} /></Field>
                    </Group>
                </div>
            </Card>

            <div className="flex flex-col gap-6 lg:sticky lg:top-24">
                <Card title={t("plan.income.whereFrom")} subtitle={t("plan.income.whereFromSub")}>
                    <HBars
                        items={[
                            { label: t("plan.income.you"), value: R.mineYear / 12, color: c.income },
                            { label: partner, value: R.partnerYear / 12, color: c.categorical[3] },
                            { label: t("plan.income.rent"), value: R.rentYear / 12, color: c.rest },
                            { label: t("plan.offAccount"), value: R.offAccountYear / 12, color: c.muted },
                        ]}
                    />
                    <div className="mt-5 pt-4 border-t border-border flex items-baseline justify-between gap-3 text-sm">
                        <span className="text-slate-500 dark:text-slate-400">{t("plan.income.total")}</span>
                        <span className="text-xl font-bold tabular-nums text-foreground">{money(R.avg)}</span>
                    </div>
                    {real.months > 0 && (
                        <Link href={`/movements?m=${real.lastMonth}`} className="mt-2 flex items-baseline justify-between gap-3 text-sm hover:text-primary">
                            <span className="text-slate-500 dark:text-slate-400">{t("plan.income.realIncome", { n: real.months })}</span>
                            <span className="font-semibold tabular-nums">{money(real.income)}</span>
                        </Link>
                    )}
                </Card>

                <Card title={t("plan.income.grossTitle")}>
                    <SplitBar
                        items={[
                            { label: t("plan.income.netLabel"), value: R.pay.net, color: c.income },
                            { label: "IR", value: R.pay.ir, color: c.spend },
                            { label: "INSS", value: R.pay.inss, color: c.muted },
                            { label: t("plan.income.pensionShort"), value: R.pay.pension, color: c.rest },
                        ]}
                    />
                </Card>
            </div>

            <Card className="lg:col-span-3" title={t("plan.income.tableTitle")}>
                <div className="overflow-x-auto">
                    <table className="w-full text-sm tabular-nums min-w-[520px]">
                        <thead>
                            <tr className="text-xs font-semibold text-slate-500 dark:text-slate-400 border-b border-border">
                                <th className="text-left py-2 font-semibold">{t("plan.income.colWho")}</th>
                                <th className="text-right py-2 font-semibold">{t("plan.income.colGross")}</th>
                                <th className="text-right py-2 font-semibold">INSS</th>
                                <th className="text-right py-2 font-semibold">IR</th>
                                <th className="text-right py-2 font-semibold">{t("plan.income.netLabel")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((r) => (
                                <tr key={r.who} className="border-b border-border">
                                    <td className="py-2 text-left">{r.who}</td>
                                    <td className="py-2 text-right">{money(r.pay.gross)}</td>
                                    <td className="py-2 text-right">{money(r.pay.inss)}</td>
                                    <td className="py-2 text-right">{money(r.pay.ir)}</td>
                                    <td className="py-2 text-right font-semibold">{money(r.pay.net)}</td>
                                </tr>
                            ))}
                            <tr className="border-b border-border">
                                <td className="py-2 text-left">{t("plan.income.rent")}</td>
                                <td className="py-2 text-right">{money(plan.rentMine ? plan.rent : 0)}</td>
                                <td />
                                <td className="py-2 text-right">{money(plan.rentMine ? plan.rent - rentNet : 0)}</td>
                                <td className="py-2 text-right font-semibold">{money(rentNet)}</td>
                            </tr>
                            <tr className="font-bold">
                                <td className="py-2 text-left">{t("plan.income.rowYear")}</td>
                                <td className="py-2 text-right">{money(R.grossYear)}</td>
                                <td /><td />
                                <td className="py-2 text-right">{money(R.year)}</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-3">{t("plan.income.tableNote", { year: 2026 })}</p>
            </Card>
        </div>
    );
}
