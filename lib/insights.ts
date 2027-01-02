/**
 * Numbers that tie the pages together: real return of the portfolio, target allocation, emergency reserve,
 * upcoming bills, plan tracking, loan choices and month status. Pure math, no DOM and no database.
 * No personal numbers live here.
 */
import type { AssetEntry } from "@/types/database";
import type { Draft, Flow } from "./cashflow";
import {
    addMonths, brNumber, builtinKind, hash, installmentSchedule, merchantKey, merchantOf, monthOf, parseInstallment, readCsv, stripAccents,
    stripPii, summarize, toIso,
} from "./cashflow";
import type { Snapshot } from "./networth";
import type { PlanState, Start } from "./plan";
import { fxEffect } from "./holding-currency";
import { addMonthsKey, ipva, monthsBetween, mortgage, project, spending } from "./plan";

// ─── Real return ───────────────────────────────────────────────────

export interface MonthReturn {
    month: string;
    /** Net worth change that came neither from new money nor from exchange rates. */
    gain: number;
    /** Change that came only from the price of other currencies in reais. */
    fx: number;
    /** Return of the month in reais: gain and exchange together, over the month before. */
    pct: number;
    delta: number;
    newMoney: number;
}

/**
 * Return of each month without new money: change in net worth − what was saved in the month − deposits that
 * never pass through the account (FGTS, pension). Only months that have the account statement count,
 * otherwise savings are unknown and the month would look like pure return.
 */
export function monthlyReturns(snapshots: Snapshot[], flows: Flow[], offAccountPerMonth = 0, netWorth: AssetEntry[] = []): MonthReturn[] {
    const out: MonthReturn[] = [];
    for (let i = 1; i < snapshots.length; i++) {
        const prev = snapshots[i - 1], cur = snapshots[i];
        if (monthsBetween(prev.month, cur.month) !== 1 || prev.value <= 0) continue;
        const s = summarize(flows, cur.month);
        if (s.income <= 0) continue;
        const newMoney = s.savings + offAccountPerMonth;
        const delta = cur.value - prev.value;
        const fx = fxEffect(netWorth.filter((e) => e.Date === prev.date), netWorth.filter((e) => e.Date === cur.date));
        out.push({ month: cur.month, gain: delta - newMoney - fx, fx, pct: (delta - newMoney) / prev.value, delta, newMoney });
    }
    return out;
}

/** Compound a list of monthly rates (0.01 = 1%). */
export function compound(rates: number[]): number {
    return rates.reduce((a, r) => a * (1 + r), 1) - 1;
}

export interface IndexPoint { month: string; pct: number }

/** Central bank series rows ({ data: "01/05/2026", valor: "0.58" }) → monthly rates. */
export function parseBcbSeries(rows: unknown): IndexPoint[] {
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => {
        const m = String((r as { data?: string }).data || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        const v = Number(String((r as { valor?: string }).valor ?? "").replace(",", "."));
        return m && Number.isFinite(v) ? { month: `${m[3]}-${m[2]}`, pct: v / 100 } : null;
    }).filter((x): x is IndexPoint => !!x);
}

/** Portfolio against an index over the months both have. */
export function versusIndex(returns: MonthReturn[], index: IndexPoint[]): { months: number; mine: number; index: number } | null {
    const map = Object.fromEntries(index.map((p) => [p.month, p.pct]));
    const both = returns.filter((r) => map[r.month] != null);
    if (!both.length) return null;
    return { months: both.length, mine: compound(both.map((r) => r.pct)), index: compound(both.map((r) => map[r.month])) };
}

// ─── Other currencies ──────────────────────────────────────────────

/** Month-end price of a currency in reais ("2026-11" → 5.55), plus the latest daily rate and its day ("2026-12-31"). */
export interface FxRates { monthly: Record<string, number>; latest: number | null; date?: string | null }

/** Rows of a central bank rate series ({ data: "01/11/2026", valor: "5.5501" }) as month → rate. */
export function parseBcbRates(rows: unknown): Record<string, number> {
    const out: Record<string, number> = {};
    if (!Array.isArray(rows)) return out;
    for (const r of rows) {
        const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String((r as { data?: string }).data ?? ""));
        const v = Number(String((r as { valor?: string }).valor ?? "").replace(",", "."));
        if (m && Number.isFinite(v) && v > 0) out[`${m[3]}-${m[2]}`] = v;
    }
    return out;
}

/** Today's rate: the latest daily rate, or the last closed month when the daily one did not come. */
export function latestRate(r: FxRates): number | null {
    if (r.latest) return r.latest;
    const months = Object.keys(r.monthly).sort();
    return months.length ? r.monthly[months[months.length - 1]] : null;
}

/**
 * The rate to use for a month. Each month is converted by its own closing rate, so the line shows what the
 * money was worth in that currency at the time. A month after the last closed one uses today's rate; a gap uses the
 * closest month before it. Null when there is nothing to go by: never guess a rate.
 */
export function monthRate(r: FxRates, month: string): number | null {
    if (r.monthly[month]) return r.monthly[month];
    const months = Object.keys(r.monthly).sort();
    if (!months.length) return r.latest;
    if (month > months[months.length - 1]) return r.latest ?? r.monthly[months[months.length - 1]];
    const before = months.filter((m) => m < month).pop();
    return before ? r.monthly[before] : null;
}

// ─── Allocation ────────────────────────────────────────────────────

export interface Slice { name: string; value: number; pct: number }

export function latestEntries(netWorth: AssetEntry[], snapshots: Snapshot[]): AssetEntry[] {
    const last = snapshots[snapshots.length - 1];
    return last ? netWorth.filter((a) => a.Date === last.date) : [];
}

export function allocation(entries: AssetEntry[]): Slice[] {
    const by: Record<string, number> = {};
    entries.forEach((a) => { by[a.Classification || "—"] = (by[a.Classification || "—"] || 0) + a.Value; });
    const total = Object.values(by).reduce((a, b) => a + b, 0);
    return Object.entries(by).map(([name, value]) => ({ name, value, pct: total > 0 ? value / total : 0 })).sort((a, b) => b.value - a.value);
}

export interface TargetRow extends Slice { target: number; gap: number; buy: number }

/**
 * Where the next contribution goes: only into classes below target, in proportion to how far each is.
 * Nothing is sold. Targets are percentages (they are rescaled to sum 100).
 */
export function nextContribution(current: Slice[], targets: Record<string, number>, amount: number): TargetRow[] {
    const names = Array.from(new Set([...current.map((c) => c.name), ...Object.keys(targets).filter((k) => targets[k] > 0)]));
    const sumT = names.reduce((a, n) => a + Math.max(0, targets[n] || 0), 0);
    const total = current.reduce((a, c) => a + c.value, 0);
    const rows = names.map((name) => {
        const cur = current.find((c) => c.name === name);
        const value = cur?.value || 0, target = sumT > 0 ? Math.max(0, targets[name] || 0) / sumT : 0;
        return { name, value, pct: total > 0 ? value / total : 0, target, gap: Math.max(0, (total + Math.max(0, amount)) * target - value), buy: 0 };
    });
    const gaps = rows.reduce((a, r) => a + r.gap, 0);
    if (sumT > 0 && amount > 0 && gaps > 0) rows.forEach((r) => { r.buy = amount * r.gap / gaps; });
    return rows.sort((a, b) => b.target - a.target || b.value - a.value);
}

// ─── Stocks held ───────────────────────────────────────────────────

export interface StockInfo { ticker: string; name?: string; verdict?: string; final_score?: number | null }

/** Ticker inside an asset name ("PETR4", "Ações WEGE3"), if the screener knows it. */
export function tickerOf(asset: string, known: Record<string, StockInfo>): string | null {
    const tokens = (asset || "").toUpperCase().split(/[^A-Z0-9.]+/).filter(Boolean);
    return tokens.find((t) => known[t] && (t.length >= 4 || tokens.length === 1)) || null;
}

// ─── Emergency reserve ─────────────────────────────────────────────

export interface Reserve { need: number; have: number; excess: number; covered: number | null }

export function reserveStatus(liquid: number, monthlySpend: number, months: number): Reserve {
    const need = Math.max(0, monthlySpend) * Math.max(0, months);
    return { need, have: liquid, excess: liquid - need, covered: monthlySpend > 0 ? liquid / monthlySpend : null };
}

// ─── Upcoming bills ────────────────────────────────────────────────

export interface Bill { month: string; name: string; value: number; kind: "yearly" | "ipva" | "card" | "home" }

/** Named bills of the next months: yearly lines of the plan, IPVA, card installments and the first home costs. */
export function upcomingBills(s: PlanState, flows: Flow[], from: string, horizon = 12): Bill[] {
    const out: Bill[] = [];
    const lastFlow = flows.map((f) => monthOf(f.txDate)).filter(Boolean).sort().pop();
    const cards = lastFlow ? installmentSchedule(flows, lastFlow, horizon + Math.max(0, monthsBetween(lastFlow, from))) : [];
    for (let t = 1; t <= horizon; t++) {
        const month = addMonthsKey(from, t), cal = Number(month.slice(5));
        s.yearly.filter((r) => r.value > 0 && (r.month || 1) === cal).forEach((r) => out.push({ month, name: r.name, value: r.value, kind: "yearly" }));
        if (cal === 1 && ipva(s) > 0) out.push({ month, name: "IPVA", value: ipva(s), kind: "ipva" });
        const card = cards.find((c) => c.month === month);
        if (card && card.value > 0) out.push({ month, name: "card", value: card.value, kind: "card" });
        if (s.buy && s.price > 0 && s.buyMonth === month) {
            const loan = mortgage(s);
            out.push({ month, name: "home", value: loan.down + loan.costs + (s.setup || 0), kind: "home" });
        }
    }
    return out;
}

// ─── Recurring charges that changed price ──────────────────────────

export interface PriceChange { merchant: string; before: number; now: number; diff: number; pct: number }

/** Same merchant, one charge a month, and this month's price moved more than 5% (and R$ 2) from the previous months. */
export function recurringChanges(flows: Flow[], month: string): PriceChange[] {
    const window = [addMonths(month, -3), addMonths(month, -2), addMonths(month, -1), month];
    const g: Record<string, { name: string; by: Record<string, number[]> }> = {};
    flows.filter((f) => f.kind === "expense" && f.value < 0 && !f.installmentTotal && window.includes(monthOf(f.txDate))).forEach((f) => {
        const key = merchantKey(f.counterparty || f.description);
        if (key.length < 4) return;
        g[key] = g[key] || { name: merchantOf(f.counterparty || f.description), by: {} };
        (g[key].by[monthOf(f.txDate)] = g[key].by[monthOf(f.txDate)] || []).push(-f.value);
    });
    const out: PriceChange[] = [];
    Object.values(g).forEach((x) => {
        const cur = x.by[month];
        const prev = window.slice(0, 3).map((m) => x.by[m]).filter((v): v is number[] => !!v);
        if (!cur || cur.length !== 1 || prev.length < 2 || prev.some((v) => v.length !== 1)) return;
        const before = prev.reduce((a, v) => a + v[0], 0) / prev.length;
        // A subscription has a steady price; shops and restaurants do not.
        if (prev.some((v) => Math.abs(v[0] - before) > before * 0.05)) return;
        const diff = cur[0] - before;
        if (Math.abs(diff) > Math.max(2, before * 0.05)) out.push({ merchant: x.name, before, now: cur[0], diff, pct: diff / before });
    });
    return out.sort((a, b) => b.diff - a.diff);
}

// ─── Per person ────────────────────────────────────────────────────

export interface OwnerRow { owner: string; income: number; consumption: number }

/** Income and spending of the month per person ("" = lines with nobody marked). */
export function ownerSplit(flows: Flow[], month: string): OwnerRow[] {
    const by: Record<string, OwnerRow> = {};
    flows.filter((f) => monthOf(f.txDate) === month && (f.kind === "income" || f.kind === "expense")).forEach((f) => {
        const o = (f.owner || "").trim();
        by[o] = by[o] || { owner: o, income: 0, consumption: 0 };
        if (f.kind === "income") by[o].income += f.value; else by[o].consumption += -f.value;
    });
    return Object.values(by).sort((a, b) => b.consumption + b.income - (a.consumption + a.income));
}

// ─── Plan against reality ──────────────────────────────────────────

export interface TrackPoint { month: string; actual: number; expected: number; diff: number }

/** Each closing since the plan was set against the path drawn that day (both in money of each month). */
export function planTrack(s: PlanState, baseline: Start, snapshots: Snapshot[]): TrackPoint[] {
    const later = snapshots.filter((x) => x.month >= baseline.month);
    if (later.length < 1) return [];
    const path = project(s, baseline, { full: true }).points;
    const im = Math.pow(1 + s.inflationPct / 100, 1 / 12) - 1;
    return later.map((x) => {
        const k = monthsBetween(baseline.month, x.month);
        const expected = (path[Math.min(k, path.length - 1)] ?? baseline.value) * Math.pow(1 + im, k);
        return { month: x.month, actual: x.value, expected, diff: x.value - expected };
    });
}

/** Budget per cash-flow category taken from the plan's monthly lines. */
export function planBudgets(s: PlanState): { category: string; budget: number }[] {
    const by: Record<string, number> = {};
    s.monthly.filter((r) => r.cat && r.value > 0).forEach((r) => { by[r.cat as string] = (by[r.cat as string] || 0) + r.value; });
    return Object.entries(by).map(([category, budget]) => ({ category, budget }));
}

// ─── Pay the loan early or invest ──────────────────────────────────

export interface ExtraChoice {
    /** Money invested at the end of the loan term. */
    amortize: number;
    invest: number;
    /** Months until the loan is gone when the extra goes to the loan. */
    payoffMonths: number;
    interestAmortize: number;
    interestInvest: number;
    months: number;
}

/**
 * Same money leaves the pocket each month in both paths (payment + extra). Path A puts the extra into the loan and,
 * once it is gone, invests everything. Path B keeps paying as scheduled and invests the extra from day one.
 * Result: what is invested when the original term ends. Returns are nominal (real return + inflation), after tax.
 */
export function extraChoice(s: PlanState, extra: number): ExtraChoice | null {
    if (!(s.price > 0) || extra <= 0) return null;
    const loan = mortgage(s);
    const i = Math.pow(1 + (s.ratePct + (s.extraRatePct || 0)) / 100, 1 / 12) - 1;
    const r = Math.pow((1 + s.realReturnPct / 100) * (1 + s.inflationPct / 100), 1 / 12) - 1;
    let balA = loan.financed, invA = 0, invB = 0, intA = 0, payoff = loan.n;
    for (let k = 0; k < loan.n; k++) {
        const scheduled = loan.schedule[k].payment, budget = scheduled + extra;
        // B: as scheduled.
        invB = invB * (1 + r) + extra;
        // A: interest on what is still owed, the rest of the budget kills principal.
        invA *= 1 + r;
        if (balA > 0) {
            const j = balA * i;
            const pay = Math.min(balA + j, budget);
            intA += j;
            balA = Math.max(0, balA + j - pay);
            invA += budget - pay;
            if (balA === 0) payoff = k + 1;
        } else invA += budget;
    }
    return { amortize: invA, invest: invB, payoffMonths: payoff, interestAmortize: intA, interestInvest: loan.interest, months: loan.n };
}

// ─── Scenarios ─────────────────────────────────────────────────────

export interface Scenario {
    id: string;
    name: string;
    buy: boolean;
    price: number;
    downPct: number;
    ratePct: number;
    years: number;
    buyMonth: string;
}

export interface ScenarioResult { id: string; name: string; hitMonth: string | null; hit: number | null; first: number; surplus: number; lowestCash: number; interest: number }

export function runScenario(s: PlanState, start: Start, sc: Scenario): ScenarioResult {
    const p = project({ ...s, buy: sc.buy, price: sc.price, downPct: sc.downPct, ratePct: sc.ratePct, years: sc.years, buyMonth: sc.buyMonth }, start);
    return { id: sc.id, name: sc.name, hitMonth: p.hitMonth, hit: p.hit, first: p.loan?.first || 0, surplus: p.surplus, lowestCash: p.lowestCash, interest: p.loan?.interest || 0 };
}

export function currentScenario(s: PlanState): Scenario {
    return { id: "current", name: "", buy: s.buy, price: s.price, downPct: s.downPct, ratePct: s.ratePct, years: s.years, buyMonth: s.buyMonth };
}

// ─── Month status ──────────────────────────────────────────────────

export interface MonthStatus { month: string; netWorth: boolean; account: boolean; card: boolean; done: boolean }

/** Which of the last months are closed: net worth launched, account statement in, card bill in. */
export function closingStatus(snapshots: Snapshot[], flows: Flow[], today: Date, n = 3): MonthStatus[] {
    const cur = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
    const out: MonthStatus[] = [];
    for (let i = n; i >= 1; i--) {
        const month = addMonths(cur, -i);
        const list = flows.filter((f) => monthOf(f.txDate) === month);
        const netWorth = snapshots.some((s) => s.month === month);
        const account = list.some((f) => f.kind === "income");
        const card = list.some((f) => /cartao|card/i.test(String(f.source)));
        out.push({ month, netWorth, account, card, done: netWorth && account });
    }
    return out;
}

/** Things outside brokers and banks that still count: property and car. */
export function goodsTotal(s: PlanState): number {
    return (s.owned || 0) + (s.carValue || 0);
}

export function monthlySpendOf(s: PlanState, realConsumption: number): number {
    const planned = spending(s).avg;
    return planned > 0 ? planned : realConsumption;
}

// ─── Statements of other banks ─────────────────────────────────────

export interface ColumnMap { date: number; description: number; value: number; /** Card bill: purchases come positive in the file. */ spendPositive: boolean }

const norm = (h: string) => stripAccents(h).trim().toLowerCase();

/** Bank files use commas, semicolons or tabs: the one that appears most in the header wins. */
export function readTable(text: string): string[][] {
    const first = text.replace(/^\uFEFF/, "").split(/\r?\n/)[0] || "";
    const count = (d: string) => first.split(d).length - 1;
    const delimiter = [";", "\t", ","].sort((a, b) => count(b) - count(a))[0];
    return readCsv(text, delimiter);
}

/** Best guess of the date, description and amount columns from the header names. */
export function guessColumns(header: string[]): ColumnMap {
    const h = header.map(norm);
    const find = (re: RegExp) => h.findIndex((x) => re.test(x));
    return {
        date: Math.max(0, find(/^(data|date|dt)/)),
        description: Math.max(0, find(/(descri|histor|lancamento|title|memo|estabelecimento|detalhe)/)),
        value: Math.max(0, find(/(valor|amount|quantia|montante)/)),
        spendPositive: false,
    };
}

/** Any bank's CSV once the three columns are known. `bank` names the source so the same file is never saved twice. */
export function parseGenericCsv(text: string, map: ColumnMap, bank: string): Draft[] {
    const rows = readTable(text);
    const source = `outro_${norm(bank).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "banco"}${map.spendPositive ? "_cartao" : ""}`;
    const seen: Record<string, number> = {};
    return rows.slice(1).map((r) => {
        const txDate = toIso((r[map.date] || "").trim()) || "";
        const raw = (r[map.value] || "").trim();
        const n = /,\d{1,2}$/.test(raw) ? brNumber(raw.replace(/[^\d,.-]/g, "")) : Number(raw.replace(/[^\d.-]/g, ""));
        const value = map.spendPositive ? -n : n;
        const description = stripPii((r[map.description] || "").trim());
        const base = `${txDate}|${description}|${value}`;
        seen[base] = (seen[base] || 0) + 1;
        const merchant = merchantOf(description);
        // Other banks write "Loja 2/10" or "LOJA PARC 02/10" instead of Nubank's "- Parcela 2/10".
        const loose = description.match(/(?:parc(?:ela)?\.?\s*)?(\d{1,2})\s*\/\s*(\d{1,2})\s*$/i);
        const strict = parseInstallment(description);
        const inst = strict.total ? strict : loose && Number(loose[2]) >= 2 && Number(loose[1]) >= 1 && Number(loose[1]) <= Number(loose[2])
            ? { n: Number(loose[1]), total: Number(loose[2]) } : { n: null, total: null };
        return {
            txDate, description, value, kind: builtinKind(description, value, source) || (value >= 0 ? "income" : "expense"), category: "",
            source, externalId: hash(`${base}|${seen[base]}`), counterparty: merchant, merchant,
            installmentN: inst.n, installmentTotal: inst.total,
        } as Draft;
    }).filter((d) => d.txDate && Number.isFinite(d.value) && d.value !== 0 && d.description);
}
