// Run: node --experimental-strip-types tests/cashflow.test.ts
// Synthetic data only (no real statements in this public repo).
import assert from "node:assert/strict";
import * as cf from "../lib/cashflow.ts";

const conta = [
    "Data,Valor,Identificador,Descrição",
    "03/11/2026,-500.00,id-1,Pagamento de fatura",
    "05/11/2026,10000.00,id-2,Transferência Recebida - ACME LTDA - 11.222.333/0001-44 - BANCO X (0001) Agência: 1 Conta: 123-4",
    "06/11/2026,-200.00,id-3,Transferência enviada pelo Pix - Fulano de Tal - •••.123.456-•• - BANCO Y (0341) Agência: 12 Conta: 99-1",
    "07/11/2026,-6000.00,id-4,Aplicação RDB",
    "08/11/2026,1000.00,id-5,Resgate RDB",
    "16/11/2026,300.00,id-6,Crédito em conta",
].join("\n");

const cartao = [
    "date,title,amount",
    '2026-11-10,Mp *Loteriasonlinei4x,"20,00"',
    '2026-11-10,Mp *Loteriasonlinei4x,"20,00"',
    '2026-11-12,Netflix.Com,"44,90"',
    '2026-11-03,Pagamento recebido,"- 500,00"',
    '2026-10-25,Loja Boa - Parcela 2/5,"100,00"',
].join("\n");

// Detection and parsing
assert.equal(cf.detectStatement(conta), "nubank_conta");
assert.equal(cf.detectStatement(cartao), "nubank_cartao");
const a = cf.parseStatement(conta).rows;
const b = cf.parseStatement(cartao, "Nubank_2026-12-01.csv").rows;
assert.equal(a.length, 6);
assert.equal(b.length, 5);

// Personal data never survives parsing
for (const r of a) assert.ok(!/•••|Agência|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/.test(r.description), r.description);
assert.equal(a[2].counterparty, "Fulano de Tal");

// Kinds decided by bank wording
assert.equal(a[0].kind, "card_payment");
assert.equal(a[3].kind, "invest_apply");
assert.equal(a[4].kind, "invest_redeem");
assert.equal(b[3].kind, "card_payment");
assert.equal(b[3].value, 500);
assert.equal(b[0].value, -20);

// Installments and dedup keys (two identical purchases on the same day get different ids)
assert.equal(b[4].installmentN, 2);
assert.equal(b[4].installmentTotal, 5);
assert.equal(b[4].statementMonth, "2026-12");
assert.notEqual(b[0].externalId, b[1].externalId);
assert.equal(new Set(cf.parseStatement(cartao, "x").rows.map((r) => r.externalId)).size, 5);

// Categories: manual > history > defaults
const history: cf.Flow[] = [{ txDate: "2026-09-06", description: "Transferência enviada pelo Pix - Fulano de Tal", category: "Serviços", kind: "expense", value: -200, source: "manual" }];
const out = cf.categorize([...a, ...b], [{ pattern: "acme", kind: "income", category: "Salario" }], cf.learnRules(history));
const by = (d: string) => out.find((r) => r.description.startsWith(d))!;
assert.equal(by("Transferência Recebida").category, "Salario");
assert.equal(by("Transferência enviada").category, "Serviços");
assert.equal(by("Mp *Loteria").category, "Lazer");
assert.equal(by("Netflix").category, "Assinaturas");
assert.equal(by("Crédito em conta").review, "unknown_credit");
assert.equal(cf.merchantOf("Mp *Loteriasonlinei4x"), "Loteriasonline");
assert.equal(cf.merchantOf("Zul 2 Cartoes 2ia9wg"), "Zul 2 Cartoes");

// Month numbers: card bill payment and investments are not spending
const s = cf.summarize(out, "2026-11");
assert.equal(s.income, 10000 + 300); // unknown credit stays income until reviewed
assert.equal(Math.round(s.consumption * 100) / 100, 200 + 40 + 44.9);
assert.equal(s.investNet, 5000);
assert.ok(Math.abs(s.savingsRate! - (10300 - 284.9) / 10300) < 1e-9);

// Future installments: 3 left of 100 after October
assert.deepEqual(cf.installmentSchedule(out, "2026-10").map((x) => x.value), [100, 100, 100]);

// Alerts: the repeated lottery charge is flagged
assert.ok(cf.alerts(out, "2026-11", []).some((x) => x.type === "duplicate"));

// Net worth bridge: delta = savings + rest
const br = cf.netWorthBridge(out, "2026-11", 20000);
assert.ok(Math.abs(br.savings + br.rest - 20000) < 1e-9);

console.log("cashflow: all checks passed");
