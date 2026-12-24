/**
 * Cash flow engine: reads bank statements, classifies every line, learns categories from history and
 * computes the month's numbers (income, consumption, savings rate, investments, future installments,
 * recurring charges, alerts, net-worth bridge).
 *
 * Pure functions only (no React, no Supabase), so it runs in the browser and in node tests.
 */

export type Kind =
    | "income"
    | "expense"
    | "transfer_internal"
    | "invest_apply"
    | "invest_redeem"
    | "card_payment"
    | "coupon"
    | "yield";

export const KINDS: Kind[] = ["income", "expense", "transfer_internal", "invest_apply", "invest_redeem", "card_payment", "coupon", "yield"];

export type Source = "manual" | "nubank_conta" | "nubank_cartao";

export interface Flow {
    id?: string;
    txDate: string; // YYYY-MM-DD
    description: string;
    category: string;
    kind: Kind;
    value: number; // signed: money in > 0, money out < 0
    source: Source | string;
    externalId?: string | null;
    counterparty?: string | null;
    merchant?: string | null;
    installmentN?: number | null;
    installmentTotal?: number | null;
    statementMonth?: string | null;
    note?: string | null;
    /** Whose line it is, when the household tracks more than one person. */
    owner?: string | null;
}

/** A parsed statement line before saving, with the reason it needs a human (if any). */
export interface Draft extends Flow {
    review?: string | null;
    ruleSource?: "manual" | "history" | "default" | "builtin" | null;
}

export interface Rule {
    id?: string;
    pattern: string;
    kind?: Kind | null;
    category?: string | null;
    priority?: number;
    learned?: boolean;
}

// ─── Text helpers ──────────────────────────────────────────────────

export function stripAccents(s: string): string {
    return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Letters only, lowercase, no accents: the key used to match rules ("Mp *Loteriasonlinel00" → "mploteriasonlinel"). */
export function letters(s: string): string {
    return stripAccents(s || "").toLowerCase().replace(/[^a-z]/g, "");
}

const INSTALLMENT_RE = /\s*-\s*Parcela\s+(\d+)\s*\/\s*(\d+)\s*$/i;

export function parseInstallment(title: string): { base: string; n: number | null; total: number | null } {
    const m = title.match(INSTALLMENT_RE);
    if (!m) return { base: title.trim(), n: null, total: null };
    return { base: title.replace(INSTALLMENT_RE, "").trim(), n: Number(m[1]), total: Number(m[2]) };
}

/** Same scrubber as the database trigger: masked CPF, CNPJ, bank code + branch + account. */
export function stripPii(s: string): string {
    return (s || "")
        .replace(/\s*-?\s*•••\.\d{3}\.\d{3}-••/g, "")
        .replace(/\s*-?\s*\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g, "")
        .replace(/\s*\(\d{3,4}\)\s*Agência:\s*\S+\s*Conta:\s*\S+/g, "")
        .replace(/\s{2,}/g, " ")
        .trim();
}

/** Who the money went to / came from, from a bank description ("Transferência enviada pelo Pix - NAME - BANK"). */
export function counterpartyOf(description: string): string {
    const clean = stripPii(description);
    // Bank-account wording ("Transferência ... - NAME - BANK", "Pagamento de boleto efetuado - PAYEE"):
    // the name is the second part. Card titles ("Amazon - Cooktop - Parcela 8/10") keep their first part.
    if (!ACCOUNT_WORDING.test(stripAccents(clean))) return merchantOf(clean);
    const parts = clean.split(" - ").map((p) => p.trim()).filter(Boolean);
    let who = parts.length >= 2 ? parts[1] : parts[0] || "";
    who = who.replace(/\s*\(.*$/, "").trim();
    return parseInstallment(who).base;
}

const ACCOUNT_WORDING = /^(transfer|pagamento de boleto|debito automatico|compra no debito|pix |deposito|ted |doc )/i;

/** Short display name for a merchant: installment suffix and payment-gateway prefixes removed. */
export function merchantOf(text: string): string {
    const raw = parseInstallment(text).base;
    const gateway = /^(mp|ec|hna|ebn|dl|pg|pag|pp|brs)\s*\*/i.test(raw);
    let base = raw
        .replace(/^((mp|ec|hna|ebn|dl|pg|pag|pp|brs)\s*\*\s*)+/i, "")
        .replace(/\*/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim();
    // Card codes: standalone tokens mixing letters and digits ("2ia9wg", "#223179") go away.
    const tokens = base.split(" ").filter((tk, i) => i === 0 || !(/\d/.test(tk) && tk.length >= 4 && /[a-z#]/i.test(tk)));
    let last = tokens[tokens.length - 1] || "";
    // Codes glued to the name: "Raia268" → "Raia", "Loteriasonlinei4x" → "Loteriasonline".
    // Payment gateways append a 3-character code to the name ("Mp *Loteriasonlinei4x").
    if (gateway && tokens.length === 1 && last.length > 10) last = last.slice(0, -3);
    else if (/^[A-Za-z]{4,}\d+$/.test(last)) last = last.replace(/\d+$/, "");
    tokens[tokens.length - 1] = last;
    base = tokens.join(" ").trim();
    return base;
}

/** Key used to group the same merchant across months (letters only, first 14). */
export function merchantKey(text: string): string {
    return letters(merchantOf(text)).slice(0, 14);
}

// ─── Dates ─────────────────────────────────────────────────────────

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** YYYY-MM-DD → legacy "DD/Mon/YY" column. */
export function toLegacyDate(iso: string): string {
    const [y, m, d] = iso.split("-");
    return `${d}/${MON[Number(m) - 1]}/${y.slice(2)}`;
}

export function monthOf(iso: string): string {
    return iso.slice(0, 7);
}

export function addMonths(month: string, k: number): string {
    const [y, m] = month.split("-").map(Number);
    const t = y * 12 + (m - 1) + k;
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** "DD/Mon/YY" or "DD/MM/YYYY" or "YYYY-MM-DD" → YYYY-MM-DD (null if unreadable). */
export function toIso(s: string): string | null {
    const t = (s || "").trim();
    let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    m = t.match(/^(\d{1,2})\/([A-Za-z]{3})\/(\d{2})$/);
    if (m) {
        const mi = MON.findIndex((x) => x.toLowerCase() === m![2].toLowerCase());
        if (mi < 0) return null;
        return `20${m[3]}-${String(mi + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    }
    return null;
}

// ─── CSV ───────────────────────────────────────────────────────────

/** Small RFC-4180 reader (quotes, commas and newlines inside quotes). */
export function readCsv(text: string, delimiter = ","): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = "";
    let q = false;
    const s = text.replace(/^﻿/, "");
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (q) {
            if (c === '"') {
                if (s[i + 1] === '"') { cell += '"'; i++; } else q = false;
            } else cell += c;
        } else if (c === '"') q = true;
        else if (c === delimiter) { row.push(cell); cell = ""; }
        else if (c === "\n" || c === "\r") {
            if (c === "\r" && s[i + 1] === "\n") i++;
            row.push(cell); cell = "";
            if (row.some((x) => x.trim() !== "")) rows.push(row);
            row = [];
        } else cell += c;
    }
    row.push(cell);
    if (row.some((x) => x.trim() !== "")) rows.push(row);
    return rows;
}

/** "1.435,25" / "- 5.981,10" → number. */
export function brNumber(s: string): number {
    const t = (s || "").replace(/\s/g, "").replace(/R\$/g, "");
    if (/,\d{1,2}$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
    return Number(t);
}

/** Short stable hash (FNV-1a, base36) for dedup keys. */
export function hash(s: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
}

export type StatementType = "nubank_conta" | "nubank_cartao";

export function detectStatement(text: string): StatementType | null {
    const head = readCsv(text.slice(0, 400))[0]?.map((h) => stripAccents(h).trim().toLowerCase()) || [];
    if (head.includes("data") && head.includes("valor") && head.includes("identificador")) return "nubank_conta";
    if (head.includes("date") && head.includes("title") && head.includes("amount")) return "nubank_cartao";
    return null;
}

/** Kind that the description alone decides (bank wording, not personal). */
export function builtinKind(description: string, value: number, source: string): Kind | null {
    const d = stripAccents(description).toLowerCase();
    if (/^aplicacao\b|^aplicacao rdb|^aplicacao em/.test(d)) return "invest_apply";
    if (/^resgate\b/.test(d)) return "invest_redeem";
    if (/^pagamento de fatura/.test(d)) return "card_payment";
    if (source === "nubank_cartao" && /^pagamento recebido/.test(d)) return "card_payment";
    if (/rendimento|juros sobre capital|dividendo/.test(d) && value > 0) return "yield";
    return null;
}

export function parseNubankConta(text: string): Draft[] {
    const rows = readCsv(text);
    const head = rows[0].map((h) => stripAccents(h).trim().toLowerCase());
    const iD = head.indexOf("data"), iV = head.indexOf("valor"), iId = head.indexOf("identificador");
    const iDesc = head.findIndex((h) => h.startsWith("descri"));
    return rows.slice(1).map((r) => {
        const value = Number(r[iV]);
        const description = stripPii(r[iDesc] || "");
        const txDate = toIso(r[iD]) || "";
        const kind = builtinKind(description, value, "nubank_conta") || (value >= 0 ? "income" : "expense");
        const counterparty = counterpartyOf(r[iDesc] || "");
        return {
            txDate, description, value, kind, category: "",
            source: "nubank_conta", externalId: (r[iId] || "").trim() || hash(`${txDate}|${description}|${value}`),
            counterparty, merchant: counterparty,
        };
    }).filter((d) => d.txDate && Number.isFinite(d.value));
}

/**
 * Card bill: purchases are positive in the file (they cost money) and are stored negative.
 * statementMonth = month the bill is due (from the file name "Nubank_2026-12-01.csv" when known).
 */
export function parseNubankCartao(text: string, fileName = ""): Draft[] {
    const rows = readCsv(text);
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const iD = head.indexOf("date"), iT = head.indexOf("title"), iA = head.indexOf("amount");
    const fm = fileName.match(/(\d{4})-(\d{2})-\d{2}/);
    const statementMonth = fm ? `${fm[1]}-${fm[2]}` : null;
    const seen: Record<string, number> = {};
    return rows.slice(1).map((r) => {
        const title = (r[iT] || "").trim();
        const amount = brNumber(r[iA]);
        const txDate = toIso(r[iD]) || "";
        const value = -amount;
        const { n, total } = parseInstallment(title);
        const base = `${txDate}|${title}|${amount}`;
        seen[base] = (seen[base] || 0) + 1;
        const merchant = merchantOf(title);
        const kind = builtinKind(title, value, "nubank_cartao") || "expense";
        return {
            txDate, description: title, value, kind, category: "",
            source: "nubank_cartao", externalId: hash(`${base}|${seen[base]}`),
            counterparty: merchant, merchant, installmentN: n, installmentTotal: total, statementMonth,
        };
    }).filter((d) => d.txDate && Number.isFinite(d.value));
}

export function parseStatement(text: string, fileName = ""): { type: StatementType | null; rows: Draft[] } {
    const type = detectStatement(text);
    if (type === "nubank_conta") return { type, rows: parseNubankConta(text) };
    if (type === "nubank_cartao") return { type, rows: parseNubankCartao(text, fileName) };
    return { type: null, rows: [] };
}

// ─── Categories ────────────────────────────────────────────────────

/** Generic merchant → category defaults (used only when neither a manual rule nor history knows it). */
export const DEFAULT_RULES: Rule[] = [
    { pattern: "loteria", category: "Lazer" },
    { pattern: "netflix", category: "Assinaturas" },
    { pattern: "spotify", category: "Assinaturas" },
    { pattern: "youtube", category: "Assinaturas" },
    { pattern: "icloud", category: "Assinaturas" },
    { pattern: "totalpass", category: "Saúde" },
    { pattern: "gympass", category: "Saúde" },
    { pattern: "drogaria", category: "Saúde" },
    { pattern: "drogasil", category: "Saúde" },
    { pattern: "raia", category: "Saúde" },
    { pattern: "zulcart", category: "Transporte" },
    { pattern: "uber", category: "Transporte" },
    { pattern: "posto", category: "Transporte" },
    { pattern: "ifood", category: "Comida" },
    { pattern: "pizzaria", category: "Comida" },
    { pattern: "restaurante", category: "Comida" },
    { pattern: "gelateria", category: "Comida" },
    { pattern: "mercadinho", category: "Comida" },
    { pattern: "seara", category: "Comida" },
    { pattern: "latam", category: "Viagem" },
    { pattern: "livelo", category: "Viagem" },
    { pattern: "smiles", category: "Viagem" },
    { pattern: "hoteis", category: "Viagem" },
    { pattern: "booking", category: "Viagem" },
    { pattern: "airbnb", category: "Viagem" },
    { pattern: "amazon", category: "Marketplace" },
    { pattern: "mercadolivre", category: "Marketplace" },
    { pattern: "shopee", category: "Marketplace" },
    { pattern: "enel", category: "Contas da casa" },
    { pattern: "sabesp", category: "Contas da casa" },
    { pattern: "comgas", category: "Contas da casa" },
    { pattern: "portoseguro", category: "Seguro" },
    { pattern: "senac", category: "Educação" },
    { pattern: "iof", category: "Tarifas" },
];

/** Learn merchant → category (and kind) from categorized history: most frequent category per merchant key. */
export function learnRules(history: Flow[]): Rule[] {
    const tally: Record<string, Record<string, number>> = {};
    for (const f of history) {
        if (!f.category) continue;
        const key = merchantKey(f.counterparty || counterpartyOf(f.description) || f.description);
        if (key.length < 4) continue;
        const k = `${f.kind}\u0000${f.category}`;
        tally[key] = tally[key] || {};
        tally[key][k] = (tally[key][k] || 0) + 1;
    }
    return Object.entries(tally).map(([pattern, t]) => {
        const [best] = Object.entries(t).sort((a, b) => b[1] - a[1]);
        const [kind, category] = best[0].split("\u0000");
        return { pattern, kind: kind as Kind, category, learned: true, priority: 50 };
    });
}

function ruleMatches(rule: Rule, text: string): boolean {
    const p = letters(rule.pattern);
    return p.length >= 3 && letters(text).includes(p);
}

/**
 * Fill kind and category for each draft. Order: manual rules > history > defaults.
 * Bank wording that decides the kind (RDB, card bill) is never overridden by a category rule.
 */
export function categorize(drafts: Draft[], manual: Rule[], learned: Rule[]): Draft[] {
    const byPriority = [...manual].sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
    return drafts.map((d) => {
        const text = `${d.description} ${d.counterparty || ""}`;
        const fixedKind = builtinKind(d.description, d.value, String(d.source));
        const out: Draft = { ...d };
        const m = byPriority.find((r) => ruleMatches(r, text));
        const key = merchantKey(d.counterparty || d.description);
        const h = learned.find((r) => r.pattern === key)
            || learned.find((r) => r.pattern.length >= 6 && (key.startsWith(r.pattern.slice(0, 10)) || key.includes(r.pattern) || r.pattern.includes(key)));
        const def = DEFAULT_RULES.find((r) => ruleMatches(r, text));
        if (m) {
            if (m.kind && !fixedKind) out.kind = m.kind;
            if (m.category) out.category = m.category;
            out.ruleSource = "manual";
        } else if (h && (fixedKind == null) && sameDirection(h.kind as Kind, d.value)) {
            out.kind = h.kind as Kind;
            out.category = h.category || "";
            out.ruleSource = "history";
        } else if (def) {
            out.category = def.category || "";
            out.ruleSource = "default";
        }
        if (fixedKind) {
            out.kind = fixedKind;
            if (!out.category) out.category = KIND_CATEGORY[fixedKind] || "";
            out.ruleSource = out.ruleSource || "builtin";
        }
        out.review = reviewReason(out);
        return out;
    });
}

function sameDirection(kind: Kind, value: number): boolean {
    if (kind === "income" || kind === "coupon" || kind === "yield" || kind === "invest_redeem") return value >= 0;
    if (kind === "expense") return true; // refunds are positive expenses
    if (kind === "invest_apply") return value < 0;
    return true;
}

/** Category shown for kinds that are not spending. */
export const KIND_CATEGORY: Partial<Record<Kind, string>> = {
    invest_apply: "Investimento",
    invest_redeem: "Investimento",
    card_payment: "Fatura do cartão",
    transfer_internal: "Transferência própria",
    coupon: "Cupom/proventos",
    yield: "Cupom/proventos",
};

/** Why a line needs the person (null = it can go in alone). */
export function reviewReason(d: Draft): string | null {
    if (/^credito em conta$/.test(stripAccents(d.description).toLowerCase()) && !d.category) return "unknown_credit";
    if ((d.kind === "expense" || d.kind === "income") && !d.category) return "no_category";
    return null;
}

// ─── Monthly numbers ───────────────────────────────────────────────

export interface MonthSummary {
    month: string;
    income: number; // salary and other real income (no own transfers, no redemptions, no coupons)
    coupons: number; // coupons, dividends, yields paid in cash
    consumption: number; // spending net of refunds (positive number)
    savings: number; // income - consumption
    savingsRate: number | null; // savings / income
    investNet: number; // applied - redeemed (positive = money put into investments)
    byCategory: { category: string; value: number }[];
    count: number;
}

export function summarize(flows: Flow[], month: string): MonthSummary {
    const list = flows.filter((f) => monthOf(f.txDate) === month);
    const sum = (k: Kind) => list.filter((f) => f.kind === k).reduce((a, f) => a + f.value, 0);
    const income = sum("income");
    const coupons = sum("coupon") + sum("yield");
    const consumption = -sum("expense");
    const investNet = -(sum("invest_apply") + sum("invest_redeem"));
    const cat: Record<string, number> = {};
    list.filter((f) => f.kind === "expense").forEach((f) => {
        const c = f.category || "Sem categoria";
        cat[c] = (cat[c] || 0) - f.value;
    });
    const byCategory = Object.entries(cat).map(([category, value]) => ({ category, value })).filter((x) => Math.abs(x.value) > 0.005).sort((a, b) => b.value - a.value);
    const savings = income - consumption;
    return { month, income, coupons, consumption, savings, savingsRate: income > 0 ? savings / income : null, investNet, byCategory, count: list.length };
}

export function monthsWithData(flows: Flow[]): string[] {
    return Array.from(new Set(flows.map((f) => monthOf(f.txDate)))).sort();
}

/** Average savings rate of the n months up to `month` that have income. */
export function avgSavingsRate(flows: Flow[], month: string, n = 6): number | null {
    const rates: number[] = [];
    for (let i = 0; i < n; i++) {
        const s = summarize(flows, addMonths(month, -i));
        if (s.savingsRate != null) rates.push(s.savingsRate);
    }
    return rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null;
}

// ─── Installments ──────────────────────────────────────────────────

export interface InstallmentPlan {
    merchant: string;
    perMonth: number;
    paid: number; // installments already charged (n of the latest seen)
    total: number;
    remaining: number;
    remainingValue: number;
    lastMonth: string; // month of the last installment
}

/** Purchases in installments still running after `month` (based on the latest installment seen per purchase). */
export function installmentPlans(flows: Flow[], month: string): InstallmentPlan[] {
    const latest: Record<string, Flow> = {};
    flows.filter((f) => f.installmentTotal && f.installmentN && f.kind === "expense" && monthOf(f.txDate) <= month).forEach((f) => {
        const key = `${merchantKey(f.description)}|${f.installmentTotal}|${Math.round(Math.abs(f.value) * 100)}`;
        const cur = latest[key];
        if (!cur || (f.installmentN || 0) > (cur.installmentN || 0)) latest[key] = f;
    });
    return Object.values(latest).map((f) => {
        const n = f.installmentN || 0, total = f.installmentTotal || 0;
        const remaining = Math.max(0, total - n);
        return {
            merchant: merchantOf(f.description),
            perMonth: Math.abs(f.value),
            paid: n,
            total,
            remaining,
            remainingValue: remaining * Math.abs(f.value),
            lastMonth: addMonths(monthOf(f.txDate), remaining),
        };
    }).filter((p) => p.remaining > 0).sort((a, b) => b.remainingValue - a.remainingValue);
}

/** Future installments per month after `month`: [{ month, value }]. */
export function installmentSchedule(flows: Flow[], month: string, horizon = 12): { month: string; value: number }[] {
    const plans = installmentPlans(flows, month);
    const out: { month: string; value: number }[] = [];
    for (let i = 1; i <= horizon; i++) {
        const m = addMonths(month, i);
        const value = plans.reduce((a, p) => a + (i <= p.remaining ? p.perMonth : 0), 0);
        out.push({ month: m, value });
    }
    while (out.length && out[out.length - 1].value === 0) out.pop();
    return out;
}

// ─── Recurring charges ─────────────────────────────────────────────

export interface Recurring {
    merchant: string;
    monthly: number; // average cost per month
    months: number; // months seen in the window
    perMonthCount: number; // charges per month (weekly ≈ 4)
    category: string;
}

/** Same merchant charged in ≥2 of the last 3 months, or ≥3 times in one month (weekly). Installments excluded. */
export function recurringCharges(flows: Flow[], month: string): Recurring[] {
    const window = [addMonths(month, -2), addMonths(month, -1), month];
    const g: Record<string, { name: string; cat: string; byMonth: Record<string, { v: number; n: number }> }> = {};
    flows.filter((f) => f.kind === "expense" && f.value < 0 && !f.installmentTotal && window.includes(monthOf(f.txDate))).forEach((f) => {
        const key = merchantKey(f.counterparty || f.description);
        if (key.length < 4) return;
        g[key] = g[key] || { name: merchantOf(f.counterparty || f.description), cat: f.category, byMonth: {} };
        const m = monthOf(f.txDate);
        g[key].byMonth[m] = g[key].byMonth[m] || { v: 0, n: 0 };
        g[key].byMonth[m].v += -f.value;
        g[key].byMonth[m].n += 1;
    });
    return Object.values(g).map((x) => {
        const ms = Object.values(x.byMonth);
        const months = ms.length;
        const maxN = Math.max(...ms.map((m) => m.n));
        return { merchant: x.name, monthly: ms.reduce((a, m) => a + m.v, 0) / months, months, perMonthCount: maxN, category: x.cat };
    }).filter((r) => r.months >= 2 || r.perMonthCount >= 3).sort((a, b) => b.monthly - a.monthly);
}

// ─── Alerts ────────────────────────────────────────────────────────

export interface Alert {
    type: "over_budget" | "duplicate" | "spike" | "big_purchase";
    title: string;
    value: number;
    detail?: string;
}

export function alerts(flows: Flow[], month: string, budgets: { category: string; budget: number }[]): Alert[] {
    const out: Alert[] = [];
    const s = summarize(flows, month);
    const bmap = Object.fromEntries(budgets.map((b) => [b.category, b.budget]));
    s.byCategory.forEach((c) => {
        const b = bmap[c.category];
        if (b > 0 && c.value > b) out.push({ type: "over_budget", title: c.category, value: c.value - b, detail: `${c.value.toFixed(2)}/${b.toFixed(2)}` });
    });
    // Category spike vs the previous 3 months' average (only if there is history).
    const prev = [1, 2, 3].map((i) => summarize(flows, addMonths(month, -i))).filter((p) => p.count >= 20);
    if (prev.length) {
        s.byCategory.forEach((c) => {
            const avg = prev.reduce((a, p) => a + (p.byCategory.find((x) => x.category === c.category)?.value || 0), 0) / prev.length;
            if (avg > 50 && c.value > avg * 1.5 && c.value - avg > 200) out.push({ type: "spike", title: c.category, value: c.value - avg, detail: avg.toFixed(2) });
        });
    }
    // Possible duplicate charge: same merchant, same amount, same day (installments excluded).
    const list = flows.filter((f) => monthOf(f.txDate) === month && f.kind === "expense" && f.value < 0 && !f.installmentTotal);
    const seen: Record<string, number> = {};
    list.forEach((f) => {
        const k = `${f.txDate}|${merchantKey(f.description)}|${f.value}`;
        seen[k] = (seen[k] || 0) + 1;
        if (seen[k] === 2) out.push({ type: "duplicate", title: merchantOf(f.description), value: -f.value, detail: f.txDate });
    });
    // Big one-off purchase: a merchant never seen before, above R$ 500 and 3x the month's median expense.
    const before = new Set(flows.filter((f) => monthOf(f.txDate) < month).map((f) => merchantKey(f.counterparty || f.description)));
    const vals = list.map((f) => -f.value).sort((a, b) => a - b);
    const med = vals.length ? vals[Math.floor(vals.length / 2)] : 0;
    list.filter((f) => -f.value > Math.max(500, med * 3) && !before.has(merchantKey(f.counterparty || f.description)))
        .forEach((f) => out.push({ type: "big_purchase", title: merchantOf(f.counterparty || f.description), value: -f.value, detail: f.txDate }));
    return out;
}

// ─── Net-worth bridge ──────────────────────────────────────────────

export interface Bridge {
    month: string;
    delta: number; // net worth change vs previous snapshot
    savings: number; // income - consumption (new money that stayed)
    rest: number; // market, yields, FGTS/pension deposits and date gaps
    investNet: number;
    coupons: number;
}

/** Net worth change split into "what you saved" and "the rest" (market, yields, deposits outside the account). */
export function netWorthBridge(flows: Flow[], month: string, delta: number): Bridge {
    const s = summarize(flows, month);
    return { month, delta, savings: s.savings, rest: delta - s.savings, investNet: s.investNet, coupons: s.coupons };
}

/** Months of consumption that liquid money covers (average of the last 3 months with spending). */
export function reserveMonths(flows: Flow[], month: string, liquid: number): number | null {
    const cons = [0, 1, 2].map((i) => summarize(flows, addMonths(month, -i)).consumption).filter((c) => c > 0);
    if (!cons.length) return null;
    return liquid / (cons.reduce((a, b) => a + b, 0) / cons.length);
}

export function lotteryTotals(flows: Flow[], month: string): { month: number; year: number } {
    const isLot = (f: Flow) => f.kind === "expense" && letters(f.description).includes("loteria");
    const y = month.slice(0, 4);
    return {
        month: -flows.filter((f) => isLot(f) && monthOf(f.txDate) === month).reduce((a, f) => a + f.value, 0),
        year: -flows.filter((f) => isLot(f) && f.txDate.startsWith(y) && monthOf(f.txDate) <= month).reduce((a, f) => a + f.value, 0),
    };
}
