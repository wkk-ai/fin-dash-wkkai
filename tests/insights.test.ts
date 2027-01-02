// Run: node --experimental-strip-types --import ./tests/resolve.mjs tests/insights.test.ts   (made-up numbers only)
import assert from "node:assert/strict";
import { DEFAULT_PLAN } from "../lib/plan.ts";
import type { PlanState } from "../lib/plan.ts";
import { latestRate, parseBcbRates, monthRate } from "../lib/insights.ts";
import {
    allocation, closingStatus, compound, extraChoice, guessColumns, monthlyReturns, nextContribution, ownerSplit, parseBcbSeries, parseGenericCsv,
    planBudgets, planTrack, recurringChanges, reserveStatus, runScenario, tickerOf, upcomingBills, versusIndex,
} from "../lib/insights.ts";
import { dayState, monthState } from "../lib/data-health.ts";
import type { Flow } from "../lib/cashflow.ts";

const near = (a: number, b: number, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const f = (txDate: string, value: number, kind: Flow["kind"], description = "x", extra: Partial<Flow> = {}): Flow => ({ txDate, value, kind, description, category: "", source: "manual", ...extra });

// Return without new money: 100k → 103k, saved 2k, 500 off-account → gain 500 = 0.5%.
const snaps = [{ date: "a", month: "2030-01", value: 100000 }, { date: "b", month: "2030-02", value: 103000 }, { date: "c", month: "2030-03", value: 104000 }];
const flows = [f("2030-02-05", 5000, "income"), f("2030-02-10", -3000, "expense")];
const rets = monthlyReturns(snaps, flows, 500);
assert.equal(rets.length, 1, "month without the account statement is skipped");
near(rets[0].gain, 500); near(rets[0].pct, 0.005, 1e-9);
near(compound([0.01, 0.01]), 0.0201, 1e-9);
const idx = parseBcbSeries([{ data: "01/02/2030", valor: "1.00" }, { data: "bad", valor: "x" }]);
assert.deepEqual(idx, [{ month: "2030-02", pct: 0.01 }]);
const vs = versusIndex(rets, idx)!;
near(vs.mine, 0.005, 1e-9); near(vs.index, 0.01, 1e-9);

// Allocation and next contribution: all new money goes to the class below target, nothing sold.
const entries = [
    { Date: "d", Classification: "A", Institution: "", ProductType: "", Asset: "x", Value: 80 },
    { Date: "d", Classification: "B", Institution: "", ProductType: "", Asset: "y", Value: 20 },
];
const alloc = allocation(entries);
near(alloc[0].pct, 0.8);
const next = nextContribution(alloc, { A: 50, B: 50 }, 10);
near(next.find((r) => r.name === "B")!.buy, 10); near(next.find((r) => r.name === "A")!.buy, 0);
near(next.reduce((a, r) => a + r.buy, 0), 10);
assert.equal(nextContribution(alloc, {}, 10).reduce((a, r) => a + r.buy, 0), 0, "no targets, no advice");

assert.equal(tickerOf("Ações ABCD3", { ABCD3: { ticker: "ABCD3" } }), "ABCD3");
assert.equal(tickerOf("Tesouro IPCA", { ABCD3: { ticker: "ABCD3" } }), null);

const res = reserveStatus(50000, 5000, 6);
near(res.need, 30000); near(res.excess, 20000); near(res.covered!, 10);

// Bills: yearly line in its month, IPVA in January, card installments.
const plan: PlanState = { ...DEFAULT_PLAN, carValue: 100000, yearly: [{ id: "1", group: "", name: "Seguro", value: 1200, src: "mine", month: 3 }], monthly: [{ id: "2", group: "", name: "Comida", value: 900, src: "mine", cat: "Comida" }, { id: "3", group: "", name: "Outro", value: 100, src: "mine", cat: "Comida" }] };
const card = [f("2029-12-10", -100, "expense", "Loja 2/4", { installmentN: 2, installmentTotal: 4 }), f("2029-12-01", 1, "income")];
const bills = upcomingBills(plan, card, "2029-12", 6);
assert.ok(bills.some((b) => b.kind === "ipva" && b.month === "2030-01" && b.value > 0));
assert.ok(bills.some((b) => b.name === "Seguro" && b.month === "2030-03"));
assert.equal(bills.filter((b) => b.kind === "card").length, 2, "two installments left");
assert.deepEqual(planBudgets(plan), [{ category: "Comida", budget: 1000 }]);

// A subscription that went up is flagged; a shop with changing totals is not.
const sub = [f("2030-01-05", -20, "expense", "Streamflix"), f("2030-02-05", -20, "expense", "Streamflix"), f("2030-03-05", -25, "expense", "Streamflix"),
    f("2030-01-07", -50, "expense", "Mercado Bom"), f("2030-02-07", -90, "expense", "Mercado Bom"), f("2030-03-07", -70, "expense", "Mercado Bom")];
const ch = recurringChanges(sub, "2030-03");
assert.equal(ch.length, 1); near(ch[0].diff, 5); near(ch[0].pct, 0.25);

const split = ownerSplit([f("2030-03-01", 100, "income", "s", { owner: "Ana" }), f("2030-03-02", -30, "expense", "m", { owner: "Ana" }), f("2030-03-02", -10, "expense", "m")], "2030-03");
assert.deepEqual(split.find((r) => r.owner === "Ana"), { owner: "Ana", income: 100, consumption: 30 });
near(split.find((r) => r.owner === "")!.consumption, 10);

// Plan tracking: the first point is the baseline itself.
const p2: PlanState = { ...DEFAULT_PLAN, salary: 10000, target: 5_000_000 };
const track = planTrack(p2, { month: "2030-01", value: 100000 }, snaps);
near(track[0].diff, 0); assert.equal(track.length, 3); assert.ok(track[1].expected > 100000);

// Extra on the loan: with a loan dearer than the investment, paying early ends richer, and the loan ends sooner.
const loanPlan: PlanState = { ...DEFAULT_PLAN, buy: true, price: 500000, downPct: 20, ratePct: 12, extraRatePct: 0, years: 20, realReturnPct: 2, inflationPct: 4 };
const ec = extraChoice(loanPlan, 2000)!;
assert.ok(ec.payoffMonths < ec.months); assert.ok(ec.amortize > ec.invest); assert.ok(ec.interestAmortize < ec.interestInvest);
const cheap = extraChoice({ ...loanPlan, ratePct: 3, realReturnPct: 8 }, 2000)!;
assert.ok(cheap.invest > cheap.amortize, "cheap loan: investing wins");
assert.equal(extraChoice(loanPlan, 0), null);

const sc = runScenario({ ...loanPlan, salary: 30000, target: 2_000_000 }, { month: "2030-01", value: 300000 }, { id: "a", name: "Sem comprar", buy: false, price: 0, downPct: 20, ratePct: 12, years: 20, buyMonth: "" });
assert.equal(sc.first, 0); assert.ok(sc.hit !== null);

const st = closingStatus(snaps, [f("2030-02-05", 1, "income"), f("2030-02-06", -1, "expense", "c", { source: "nubank_cartao" })], new Date(2030, 3, 10));
assert.deepEqual(st.map((s) => s.month), ["2030-01", "2030-02", "2030-03"]);
assert.deepEqual(st[1], { month: "2030-02", netWorth: true, account: true, card: true, done: true });
assert.equal(st[2].done, false);

// Any bank: columns guessed from the header; card files have purchases as positive numbers.
const csv = "Data;Histórico;Valor\n05/03/2030;Padaria Sol;-12,50\n06/03/2030;Salario;3.000,00\n";
const map = guessColumns(["Data", "Histórico", "Valor"]);
assert.deepEqual([map.date, map.description, map.value], [0, 1, 2]);
const g = parseGenericCsv(csv, map, "Meu Banco");
assert.equal(g.length, 2); near(g[0].value, -12.5); near(g[1].value, 3000); assert.equal(g[0].source, "outro_meu_banco"); assert.equal(g[1].kind, "income");
const g2 = parseGenericCsv("date,title,amount\n2030-03-05,Loja 1/3,40.00\n", { date: 0, description: 1, value: 2, spendPositive: true }, "X");
near(g2[0].value, -40); assert.equal(g2[0].installmentTotal, 3); assert.equal(g2[0].source, "outro_x_cartao");

// Dollar view (made-up rates): each month by its own closing dollar; an open month uses today's rate;
// a gap uses the month before; nothing to go by gives null (never a guessed rate).
const rates = { monthly: parseBcbRates([{ data: "01/01/2030", valor: "5.0000" }, { data: "01/03/2030", valor: "4,0000" }, { data: "x", valor: "9" }]), latest: 6 };
assert.deepEqual(rates.monthly, { "2030-01": 5, "2030-03": 4 });
assert.equal(monthRate(rates, "2030-01"), 5);
assert.equal(monthRate(rates, "2030-02"), 5);
assert.equal(monthRate(rates, "2030-04"), 6);
assert.equal(monthRate({ ...rates, latest: null }, "2030-04"), 4);
assert.equal(monthRate(rates, "2029-12"), null);
assert.equal(monthRate({ monthly: {}, latest: null }, "2030-01"), null);
// Today's dollar: the daily rate, else the last closed month, else nothing.
assert.equal(latestRate(rates), 6);
assert.equal(latestRate({ ...rates, latest: null }), 4);
assert.equal(latestRate({ monthly: {}, latest: null }), null);

// Data health: late only after the month it should already have.
assert.equal(monthState("2030-04", "2030-05-10", 11), "ok"); // April is in, before it is due
assert.equal(monthState("2030-03", "2030-05-10", 11), "ok");
assert.equal(monthState("2030-03", "2030-05-11", 11), "late");
assert.equal(monthState("2029-11", "2030-01-02", 11), "ok");
assert.equal(monthState(null, "2030-01-02", 11), "failed");
assert.equal(dayState("2029-12-31", "2030-01-02", 6), "ok");
assert.equal(dayState("2029-12-20", "2030-01-02", 6), "late");

console.log("insights: all checks passed");
