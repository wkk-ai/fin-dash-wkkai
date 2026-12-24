// Run: node --experimental-strip-types tests/plan.test.ts
// Synthetic numbers only (no real plan in this public repo).
import assert from "node:assert/strict";
import * as p from "../lib/plan.ts";

const near = (a: number, b: number, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

// Payroll: INSS is capped; IR uses the top bracket above it.
near(p.inss(20000), 988.09);
near(p.inss(3000), 1621 * 0.075 + (2902.84 - 1621) * 0.09 + (3000 - 2902.84) * 0.12);
assert.equal(p.irrf(4000, 0), 0); // exempt up to 5,000 gross
const pay = p.netPay(20000, 1);
near(pay.ir, (20000 - 988.09 - 189.59) * 0.275 - 908.73, 0.02);
near(pay.net, 20000 - pay.inss - pay.ir);
// A pension contribution lowers the tax base and the net pay.
const withPension = p.netPay(20000, 1, 1000);
near(pay.net - withPension.net, 1000 * (1 - 0.275), 0.02);

const base: p.PlanState = {
    ...p.DEFAULT_PLAN,
    salary: 20000, dependents: 1, partner: 5000, partnerMode: "net", fgtsPct: 8, pensionPct: 0,
    monthly: [{ id: "a", group: "Casa", name: "Contas", value: 6000, src: "mine" }, { id: "b", group: "Casa", name: "Vazio", value: 0, src: "missing" }],
    yearly: [{ id: "c", group: "", name: "Seguro", value: 1200, src: "estimate", month: 1 }],
    target: 2_000_000, realReturnPct: 5, inflationPct: 4,
};
const start = { month: "2026-11", value: 500_000 };

// Income and spending
const inc = p.income(base);
near(inc.mineYear, pay.net * 13);
near(inc.partnerYear, 60000);
near(inc.offAccountYear, 20000 * 13 * 0.08);
near(p.spending(base).avg, 6100);
assert.equal(p.missingRows(base).length, 1);

// Projection reaches the target, and more spending delays it.
const a = p.project(base, start);
assert.ok(a.hit !== null && a.hit > 0);
assert.equal(a.hitMonth, p.addMonthsKey(start.month, a.hit!));
near(a.points[0], 500_000);
const slower = p.project(base, start, { extraSpend: 3000 });
assert.ok(slower.hit! > a.hit!);
assert.ok(p.project({ ...base, realReturnPct: 8 }, start).hit! < a.hit!);

// Home loan: SAC payments fall, Price payments stay flat, the balance ends at zero.
const home: p.PlanState = { ...base, buy: true, price: 600_000, downPct: 20, ratePct: 10, extraRatePct: 0, years: 20, system: "sac", buyMonth: "2027-05" };
const sac = p.mortgage(home);
near(sac.financed, 480_000);
assert.ok(sac.first > sac.last);
near(sac.schedule[sac.n - 1].balance, 0, 0.5);
const price = p.mortgage({ ...home, system: "price" });
near(price.first, price.last, 0.01);
assert.ok(p.mortgage({ ...home, extraRatePct: 2 }).interest > sac.interest);

// The purchase happens in its month: cash drops then, and the home counts as net worth.
const bought = p.project(home, start, { full: true });
assert.equal(bought.moveIn, 6);
const drop = bought.points[5] - bought.points[6];
assert.ok(drop > 0 && drop < 60_000, "only the one-off costs leave net worth");
const notCounted = p.project({ ...home, countHome: false }, start, { full: true });
assert.ok(notCounted.points[6] < bought.points[6] - 100_000, "equity (the down payment) only counts when asked");

// Rent that only starts after the move is missing before it.
const rentLater = { ...home, rent: 3000, rentTaxPct: 0, rentAfterMove: true };
const rentNow = { ...rentLater, rentAfterMove: false };
assert.ok(p.project(rentNow, start, { full: true }).points[6] > p.project(rentLater, start, { full: true }).points[6]);

// School starts in its year.
assert.ok(p.project({ ...base, school: 3000, schoolFromYear: 2028 }, start).hit! > a.hit!);

// Calendar: 12 months, December carries the 13th salary, January the yearly bill.
const cal = p.calendar(base, start);
assert.equal(cal.length, 12);
assert.equal(cal[0].month, "2026-12");
assert.equal(cal[0].extra, "13th");
assert.equal(cal[1].bills, 1200);
assert.ok(cal[0].net > cal[2].net);

// Baseline: a closing above the path is ahead of the plan.
assert.equal(p.versusBaseline(base, start, start), null);
const path = p.project(base, start, { full: true }).points;
const im = Math.pow(1.04, 1 / 12) - 1;
const onPlan = path[6] * Math.pow(1 + im, 6);
const same = p.versusBaseline(base, start, { month: "2027-05", value: onPlan })!;
near(same.diff, 0, 1);
assert.ok(p.versusBaseline(base, start, { month: "2027-05", value: onPlan + 60_000 })!.months > 0);
assert.ok(p.versusBaseline(base, start, { month: "2027-05", value: onPlan - 60_000 })!.months < 0);

// Stored plans from older versions are completed with defaults.
const old = p.normalizePlan({ salary: 9000, monthly: [{ id: "x", group: "g", name: "n", value: "12.5", src: "mine" }] });
assert.equal(old.fgtsPct, 8);
assert.equal(old.monthly[0].value, 12.5);
assert.deepEqual(p.normalizePlan(null).monthly, []);

console.log("plan: all checks passed");
