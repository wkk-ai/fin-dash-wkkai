/**
 * Long-term plan ("when do I reach my net worth goal?"): pure math, no DOM and no database.
 * Income (net of INSS and IR), spending, a home loan and a month-by-month projection in today's money.
 * No personal numbers live here: each person's plan is stored in Supabase (plan_settings).
 */

export type Src = "mine" | "data" | "estimate" | "covered" | "missing";

export interface PlanRow {
    id: string;
    group: string;
    name: string;
    value: number;
    src: Src;
    /** Where the number came from ("average of 4 months", a listing, "paid by the company"). */
    note?: string;
    url?: string;
    /** Cash-flow category this line stands for, to compare plan and real. */
    cat?: string;
    /** Yearly bills only: month it is due (1-12). */
    month?: number;
}

export interface PlanState {
    v: 1;
    // Income
    salary: number;
    bonus: number;
    vacation: "included" | "add";
    dependents: number;
    partnerName: string;
    partner: number;
    partnerMode: "gross" | "net";
    rent: number;
    rentMine: boolean;
    rentTaxPct: number;
    /** Rent only starts once the family moves to the new home. */
    rentAfterMove: boolean;
    fgtsPct: number;
    pensionPct: number;
    // Spending
    monthly: PlanRow[];
    yearly: PlanRow[];
    carValue: number;
    school: number;
    schoolFromYear: number;
    // New home
    buy: boolean;
    price: number;
    downPct: number;
    ratePct: number;
    extraRatePct: number;
    years: number;
    system: "sac" | "price";
    costsPct: number;
    setup: number;
    buyMonth: string;
    // Goal
    target: number;
    owned: number;
    countHome: boolean;
    realReturnPct: number;
    inflationPct: number;
    raisePct: number;
    /** Month the plan was set; later closings are compared with the path from here. */
    baselineMonth: string | null;
    // Portfolio and safety
    /** Target share per asset class, in % (rescaled to 100). */
    alloc: Record<string, number>;
    /** Months of spending to keep as liquid reserve. */
    reserveMonths: number;
    /** Extra money per month tested against the home loan. */
    extraPay: number;
    /** Other homes or choices to compare with the current plan. */
    scenarios: { id: string; name: string; buy: boolean; price: number; downPct: number; ratePct: number; years: number; buyMonth: string }[];
}

export const DEFAULT_PLAN: PlanState = {
    v: 1,
    salary: 0, bonus: 0, vacation: "included", dependents: 0,
    partnerName: "", partner: 0, partnerMode: "gross",
    rent: 0, rentMine: true, rentTaxPct: 27.5, rentAfterMove: false,
    fgtsPct: 8, pensionPct: 0,
    monthly: [], yearly: [], carValue: 0, school: 0, schoolFromYear: new Date().getFullYear() + 3,
    buy: false, price: 0, downPct: 20, ratePct: 12, extraRatePct: 2.8, years: 20, system: "sac", costsPct: 4, setup: 0, buyMonth: "",
    target: 1_000_000, owned: 0, countHome: true, realReturnPct: 5, inflationPct: 4, raisePct: 0,
    baselineMonth: null,
    alloc: {}, reserveMonths: 6, extraPay: 0, scenarios: [],
};

/** Stored plans may miss fields added later: defaults fill the gaps. */
export function normalizePlan(raw: unknown): PlanState {
    const r = (raw && typeof raw === "object" ? raw : {}) as Partial<PlanState>;
    const rows = (x: unknown): PlanRow[] => (Array.isArray(x) ? x.filter((y) => y && typeof y === "object").map((y) => ({ ...y, value: Number(y.value) || 0 })) : []);
    const alloc = r.alloc && typeof r.alloc === "object" && !Array.isArray(r.alloc) ? r.alloc : {};
    return { ...DEFAULT_PLAN, ...r, monthly: rows(r.monthly), yearly: rows(r.yearly), alloc, scenarios: Array.isArray(r.scenarios) ? r.scenarios : [], v: 1 };
}

// ─── Brazilian payroll tables (2026; public figures) ───────────────

export const TAX = {
    year: 2026,
    inss: [[1621.0, 0.075], [2902.84, 0.09], [4354.27, 0.12], [8475.55, 0.14]] as [number, number][],
    ir: [[2428.8, 0, 0], [2826.65, 0.075, 182.16], [3751.05, 0.15, 394.16], [4664.68, 0.225, 675.49], [Infinity, 0.275, 908.73]] as [number, number, number][],
    dependent: 189.59,
    simplified: 607.2,
    topRate: 0.275,
    ipva: 0.04,
    ipvaCashDiscount: 0.03,
};

export function inss(gross: number): number {
    let total = 0, prev = 0;
    for (const [cap, rate] of TAX.inss) {
        if (gross > prev) { total += (Math.min(gross, cap) - prev) * rate; prev = cap; }
    }
    return total;
}

export function irrf(gross: number, deductions: number): number {
    const base = Math.max(0, gross - Math.max(deductions, TAX.simplified));
    const row = TAX.ir.find((r) => base <= r[0])!;
    let tax = Math.max(0, base * row[1] - row[2]);
    if (gross <= 5000) return 0;
    if (gross <= 7350) tax = Math.max(0, tax - (978.62 - 0.133145 * gross));
    return tax;
}

export interface Pay { gross: number; inss: number; ir: number; pension: number; net: number }

export function netPay(gross: number, dependents = 0, pension = 0): Pay {
    if (gross <= 0) return { gross: 0, inss: 0, ir: 0, pension: 0, net: 0 };
    const a = inss(gross), b = irrf(gross, a + dependents * TAX.dependent + pension);
    return { gross, inss: a, ir: b, pension, net: gross - a - b - pension };
}

// ─── Income and spending ───────────────────────────────────────────

export interface Income {
    pay: Pay;
    partnerPay: Pay;
    /** Net per year. */
    mineYear: number; partnerYear: number; rentYear: number; year: number;
    /** Net per month, 13th and bonus spread over the year. */
    avg: number;
    bonusNet: number;
    grossYear: number;
    /** FGTS and pension (own + employer): never reach the account, go straight to net worth. */
    offAccountYear: number;
}

export function income(s: PlanState): Income {
    const fgts = (s.fgtsPct || 0) / 100;
    const pension = s.salary * (s.pensionPct || 0) / 100;
    const pay = netPay(s.salary, s.dependents, pension);
    const vacation = s.vacation === "add" ? s.salary / 3 : 0;
    const gross = s.partnerMode === "gross";
    const partnerPay = gross ? netPay(s.partner) : { gross: s.partner, inss: 0, ir: 0, pension: 0, net: s.partner };
    const bonusNet = (s.bonus + vacation) * (1 - TAX.topRate);
    const mineYear = pay.net * 13 + bonusNet;
    const partnerYear = gross ? partnerPay.net * 13 : s.partner * 12;
    const rentYear = s.rentMine ? s.rent * (1 - s.rentTaxPct / 100) * 12 : 0;
    const offAccountYear = (s.salary * 13 + vacation + (gross ? s.partner * 13 : 0)) * fgts + pension * 2 * 13;
    const year = mineYear + partnerYear + rentYear;
    return {
        pay, partnerPay, mineYear, partnerYear, rentYear, year, avg: year / 12, bonusNet, offAccountYear,
        grossYear: s.salary * 13 + s.bonus + vacation + (gross ? s.partner * 13 : s.partner * 12) + (s.rentMine ? s.rent * 12 : 0),
    };
}

export function ipva(s: PlanState): number {
    return s.carValue * TAX.ipva * (1 - TAX.ipvaCashDiscount);
}

export interface Spending { month: number; year: number; avg: number }

export function spending(s: PlanState): Spending {
    const month = s.monthly.reduce((a, r) => a + r.value, 0);
    const year = s.yearly.reduce((a, r) => a + r.value, 0) + ipva(s);
    return { month, year, avg: month + year / 12 };
}

/** The label a line shows: a zero without a reason is still missing, a typed number is the person's own. */
export function rowSrc(r: PlanRow): Src {
    if (r.value > 0) return r.src === "missing" || r.src === "covered" ? "mine" : r.src;
    return r.src === "covered" ? "covered" : "missing";
}

/** Lines still waiting for a number. */
export function missingRows(s: PlanState): PlanRow[] {
    return [...s.monthly, ...s.yearly].filter((r) => rowSrc(r) === "missing");
}

// ─── Home loan ─────────────────────────────────────────────────────

export interface Mortgage {
    financed: number; down: number; costs: number; n: number;
    schedule: { payment: number; balance: number }[];
    interest: number; first: number; last: number;
}

export function mortgage(s: PlanState, downPct: number = s.downPct): Mortgage {
    const d = downPct / 100, financed = s.price * (1 - d), n = Math.max(1, Math.round(s.years * 12));
    const i = Math.pow(1 + (s.ratePct + (s.extraRatePct || 0)) / 100, 1 / 12) - 1;
    const fixed = i > 0 ? financed * i / (1 - Math.pow(1 + i, -n)) : financed / n;
    const schedule: Mortgage["schedule"] = [];
    let balance = financed, interest = 0;
    for (let k = 0; k < n; k++) {
        const j = balance * i, amort = s.system === "sac" ? financed / n : fixed - j;
        balance = Math.max(0, balance - amort);
        interest += j;
        schedule.push({ payment: amort + j, balance });
    }
    return { financed, down: s.price * d, costs: s.price * s.costsPct / 100, n, schedule, interest, first: schedule[0].payment, last: schedule[n - 1].payment };
}

// ─── Calendar helpers (months as "YYYY-MM") ────────────────────────

export function monthsBetween(from: string, to: string): number {
    const [fy, fm] = from.split("-").map(Number), [ty, tm] = to.split("-").map(Number);
    if (!fy || !ty) return 0;
    return (ty - fy) * 12 + (tm - fm);
}

export function addMonthsKey(month: string, k: number): string {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + k, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

// ─── Projection ────────────────────────────────────────────────────

export interface Start { month: string; value: number }

export interface Projection {
    /** Net worth per month from the start month, in the start month's money. */
    points: number[];
    /** Months until the target; null when it is not reached in 50 years. */
    hit: number | null;
    hitMonth: string | null;
    income: Income;
    spending: Spending;
    loan: Mortgage | null;
    /** Months from the start until the purchase. */
    moveIn: number;
    /** Left to invest each month once the plan is running (after spending and the first payment). */
    surplus: number;
    lowestCash: number;
}

export interface ProjectOptions { downPct?: number; extraSpend?: number; full?: boolean }

const MAX_MONTHS = 600;

export function project(s: PlanState, start: Start, o: ProjectOptions = {}): Projection {
    const R = income(s), G = spending(s);
    const loan = s.buy && s.price > 0 ? mortgage(s, o.downPct) : null;
    const moveIn = loan ? Math.max(0, monthsBetween(start.month, s.buyMonth || start.month)) : 0;
    const inf = s.inflationPct / 100, im = Math.pow(1 + inf, 1 / 12) - 1;
    const rm = Math.pow((1 + s.realReturnPct / 100) * (1 + inf), 1 / 12) - 1;
    const gm = Math.pow(1 + s.raisePct / 100, 1 / 12) - 1;
    const schoolFrom = monthsBetween(start.month, `${s.schoolFromYear}-01`);
    let cash = start.value, home = 0, lowestCash = cash, hit: number | null = null;
    let salary = R.mineYear / 12;
    const partner = R.partnerYear / 12, rent = R.rentYear / 12, base = G.avg + (o.extraSpend || 0);
    const points: number[] = [];
    for (let t = 0; t <= MAX_MONTHS; t++) {
        const d = Math.pow(1 + im, t), k = t - moveIn, on = !!loan && k >= 0;
        if (loan && k === 0) { cash -= loan.down + loan.costs + (s.setup || 0); home = s.price; }
        const balance = on ? (k === 0 ? loan!.financed : k <= loan!.n ? loan!.schedule[k - 1].balance : 0) : 0;
        const worth = (cash + (s.owned || 0) * d + (s.countHome ? home - balance : 0)) / d;
        points.push(worth);
        if (hit === null && worth >= s.target) { hit = t; if (!o.full) break; }
        if (o.full && t >= (hit === null ? MAX_MONTHS : hit) + 12) break;
        const payment = on && k < loan!.n ? loan!.schedule[k].payment : 0;
        const spend = base + (s.school && t >= schoolFrom ? s.school : 0);
        const rentNow = !s.rentAfterMove || on ? rent : 0;
        cash = cash * (1 + rm) + (salary + partner + rentNow - spend + R.offAccountYear / 12) * d - payment;
        salary *= 1 + gm; home *= 1 + im;
        if (cash < lowestCash) lowestCash = cash;
    }
    return {
        points, hit, hitMonth: hit === null ? null : addMonthsKey(start.month, hit), income: R, spending: G, loan, moveIn,
        surplus: R.avg - G.avg - (loan ? loan.first : 0), lowestCash,
    };
}

/** What each of the next 12 months leaves after spending, yearly bills and the home payment. */
export function calendar(s: PlanState, start: Start): { month: string; net: number; bills: number; extra: "13th" | "bonus" | null }[] {
    const R = income(s), G = spending(s), loan = s.buy && s.price > 0 ? mortgage(s) : null;
    const moveIn = loan ? Math.max(0, monthsBetween(start.month, s.buyMonth || start.month)) : 0;
    const out = [];
    for (let t = 1; t <= 12; t++) {
        const month = addMonthsKey(start.month, t), cal = Number(month.slice(5)), k = t - moveIn, on = !!loan && k >= 0;
        let inc = R.pay.net + (s.partnerMode === "gross" ? R.partnerPay.net : s.partner) + (!s.rentAfterMove || on ? R.rentYear / 12 : 0);
        let extra: "13th" | "bonus" | null = null;
        if (cal === 12) { inc += R.pay.net + (s.partnerMode === "gross" ? R.partnerPay.net : 0); extra = "13th"; }
        if (cal === 3 && R.bonusNet > 0) { inc += R.bonusNet; extra = "bonus"; }
        const bills = s.yearly.filter((r) => (r.month || 1) === cal).reduce((a, r) => a + r.value, 0) + (cal === 1 ? ipva(s) : 0);
        const school = s.school && Number(month.slice(0, 4)) >= s.schoolFromYear ? s.school : 0;
        const payment = on && k < loan!.n ? loan!.schedule[k].payment : 0;
        out.push({ month, net: inc - G.month - school - bills - payment, bills, extra });
    }
    return out;
}

/**
 * How the latest closing compares with the path drawn when the plan was set.
 * Positive months = ahead of the plan.
 */
export function versusBaseline(s: PlanState, baseline: Start, latest: Start): { expected: number; diff: number; months: number } | null {
    const elapsed = monthsBetween(baseline.month, latest.month);
    if (elapsed <= 0) return null;
    const path = project(s, baseline, { full: true }).points;
    if (elapsed >= path.length) return null;
    const im = Math.pow(1 + s.inflationPct / 100, 1 / 12) - 1, deflate = Math.pow(1 + im, elapsed);
    const real = latest.value / deflate;
    const at = path.findIndex((v) => v >= real);
    return { expected: path[elapsed] * deflate, diff: latest.value - path[elapsed] * deflate, months: (at < 0 ? path.length - 1 : at) - elapsed };
}
