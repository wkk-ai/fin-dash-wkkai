"use client";

import { useTranslation } from "@/lib/i18n";
import { TAX } from "@/lib/plan";
import { Card } from "@/components/flow/ui";
import { PlanData } from "./usePlanData";
import { SrcChip, useMoney } from "./ui";

/** Public rules the math uses. The person's own estimates carry their source in each line. */
const RULES: { key: string; links: [string, string][] }[] = [
    { key: "inss", links: [["Debit", "https://www.debit.com.br/blog/tabela-inss-2026-teto-aliquotas"], ["InvestNews", "https://investnews.com.br/financas/nova-tabela-inss-salario-2026/"]] },
    { key: "irrf", links: [["Ideal Softwares", "https://idealsoftwares.com.br/tabelas/tabela.php?id=1557"], ["ValorFinal", "https://valorfinal.com.br/tabela-irrf-2026"]] },
    { key: "fgts", links: [["Caixa", "https://www.caixa.gov.br/beneficios-trabalhador/fgts/perguntas-frequentes/paginas/default.aspx"]] },
    { key: "ipva", links: [["InvestNews", "https://investnews.com.br/financas/ipva-sp-2027-calendario-desconto-de-3-parcelamento-e-como-pagar/"]] },
    { key: "itbi", links: [["Prefeitura de SP", "https://prefeitura.sp.gov.br/fazenda/w/servicos/itbi/2513"]] },
    { key: "loan", links: [["BP Money", "https://bpmoney.com.br/economia/bradesco-itau-elevam-juros-credito-imobiliario-apos-eleicao/"], ["InvestNews", "https://investnews.com.br/geral/credito-imobiliario-quais-sao-as-taxas-e-os-custos-entre-os-principais-bancos/"]] },
    { key: "minTax", links: [["Migalhas", "https://www.migalhas.com.br/depeso/445501/reforma-do-irpf-o-que-muda-em-cada-faixa-de-renda-com-a-lei-15-270-25"]] },
    { key: "pgbl", links: [["CNN Brasil", "https://www.cnnbrasil.com.br/economia/negocios/ir-2026-como-declarar-aportes-em-pgbl-para-abater-ate-12-da-renda-bruta/"]] },
    { key: "return", links: [] },
];

export default function Sources({ data }: { data: PlanData }) {
    const { t } = useTranslation();
    const formatCurrency = useMoney();
    const lines = [...data.plan.monthly, ...data.plan.yearly].filter((r) => r.note || r.url);

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:items-start">
            <Card title={t("plan.sources.rulesTitle")} subtitle={t("plan.sources.rulesSubtitle", { year: TAX.year })}>
                <dl className="flex flex-col divide-y divide-border">
                    {RULES.map((r) => (
                        <div key={r.key} className="py-3 first:pt-0 last:pb-0">
                            <dt className="text-sm font-bold text-foreground">{t(`plan.sources.${r.key}.title`)}</dt>
                            <dd className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">{t(`plan.sources.${r.key}.text`)}</dd>
                            {r.links.length > 0 && (
                                <dd className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-xs font-semibold">
                                    {r.links.map(([name, href]) => <a key={href} href={href} target="_blank" rel="noreferrer" className="text-primary hover:underline">{name}</a>)}
                                </dd>
                            )}
                        </div>
                    ))}
                </dl>
            </Card>

            <div className="flex flex-col gap-6">
                <Card title={t("plan.sources.linesTitle")} subtitle={t("plan.sources.linesSubtitle")}>
                    {lines.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">{t("plan.sources.linesEmpty")}</p> : (
                        <ul className="flex flex-col divide-y divide-border">
                            {lines.map((r) => (
                                <li key={r.id} className="py-3 first:pt-0 last:pb-0 flex flex-col gap-1">
                                    <div className="flex items-center justify-between gap-3">
                                        <span className="text-sm font-bold text-foreground truncate">{r.name}</span>
                                        <span className="flex items-center gap-2 shrink-0"><SrcChip row={r} /><span className="text-sm font-semibold tabular-nums">{formatCurrency(r.value)}</span></span>
                                    </div>
                                    {r.note && <p className="text-sm text-slate-600 dark:text-slate-300">{r.note}</p>}
                                    {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primary hover:underline self-start">{t("plan.sources.open")}</a>}
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>
                <Card title={t("plan.sources.limitsTitle")}>
                    <p className="text-sm text-slate-600 dark:text-slate-300">{t("plan.sources.limits")}</p>
                </Card>
            </div>
        </div>
    );
}
