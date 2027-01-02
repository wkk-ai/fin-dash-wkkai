// Saving never loses or doubles data. All numbers and names are made up.
// node --experimental-strip-types --import ./tests/resolve.mjs tests/data-safety.test.ts
import assert from "node:assert/strict";
import type { AssetEntry } from "../types/database";
import { latestMonth, planNetWorthWrite } from "../lib/networth-write";
import { mergeEdits } from "../lib/plan-merge";
import { editableNumber, parseFormattedNumber } from "../lib/utils";
import { bankFromFile, bankOfSource, BANKS, findRepeats } from "../lib/statement-match";
import { parseBackup } from "../lib/backup-file";

let id = 0;
const row = (Date: string, Asset: string, Value: number, x: Partial<AssetEntry> = {}): AssetEntry => ({
    Id: `i${++id}`, Date, Classification: "Renda Fixa", Institution: "Banco A", ProductType: "CDB", Asset, Value, ValueCurve: null, ...x });
const bare = (r: AssetEntry, x: Partial<AssetEntry> = {}): AssetEntry => { const { Id, ...rest } = r; void Id; return { ...rest, ...x }; };

// ── numbers typed in each language: open and leave without changing gives the same number back
for (const l of ["pt-BR", "es-ES", "en-US"] as const) for (const n of [81048.53, 1234.5, 0.1, 1000000, 7])
    assert.equal(parseFormattedNumber(editableNumber(n, l), l), n, `${l} ${n}`);
assert.equal(parseFormattedNumber("81048.53", "pt-BR"), 81048.53);
assert.equal(parseFormattedNumber("81.048,53", "pt-BR"), 81048.53);
assert.equal(parseFormattedNumber("81.048", "pt-BR"), 81048);
assert.equal(parseFormattedNumber("1.234.567", "pt-BR"), 1234567);
assert.equal(parseFormattedNumber("81,048.53", "en-US"), 81048.53);
assert.equal(parseFormattedNumber("81048,53", "en-US"), 81048.53);
assert.equal(parseFormattedNumber("81,048", "en-US"), 81048);

// ── net worth
const h = [
    row("01/Oct/26", "CDB 1", 100), row("01/Oct/26", "Tesouro X", 200, { Classification: "Título Público", ProductType: "Tesouro IPCA", ValueCurve: 220 }),
    row("01/Nov/26", "CDB 1", 110), row("01/Nov/26", "Tesouro X", 210, { Classification: "Título Público", ProductType: "Tesouro IPCA", ValueCurve: 231 }),
    row("01/Nov/26", "Conta", 50, { ProductType: "Saldo" })];
const nov = h.filter((r) => r.Date === "01/Nov/26");
assert.equal(latestMonth(h), "2026-11");

// sending the same month again changes nothing, with or without the product type in the file
let p = planNetWorthWrite(h, nov.map((r) => bare(r, { ProductType: "", ValueCurve: null })), "replace");
assert.deepEqual([p.upsert.length, p.remove.length], [0, 0]);

// reader sends the month again with new values: same rows, real types and curve kept, the missing one leaves, October untouched
p = planNetWorthWrite(h, [bare(nov[0], { Value: 115, ProductType: "" }), bare(nov[1], { Value: 212, ProductType: "", ValueCurve: 233 })], "replace");
assert.deepEqual(p.upsert.map((r) => [r.Id, r.ProductType, r.Value, r.ValueCurve]), [[nov[0].Id, "CDB", 115, null], [nov[1].Id, "Tesouro IPCA", 212, 233]]);
assert.deepEqual(p.remove.map((r) => r.Id), [nov[2].Id]);
assert.deepEqual(p.months, [{ month: "2026-11", before: { count: 3, total: 370 }, after: { count: 2, total: 327 }, leaving: [nov[2]] }]);

// the same file in "update" removes nothing and doubles nothing
p = planNetWorthWrite(h, [bare(nov[0], { Value: 115 }), bare(nov[0], { Asset: "Novo", Value: 9, ProductType: "LCI" })], "merge");
assert.deepEqual([p.added, p.changed, p.remove.length, p.months[0].after.total], [1, 1, 0, 384]);

// editing a bond by hand keeps its curve value and says so; a new month by hand has none and says so
p = planNetWorthWrite(h, [{ ...nov[1], Value: 205, ValueCurve: undefined }], "merge");
assert.deepEqual([p.upsert[0].ValueCurve, p.keptCurve.length, p.noCurve.length], [231, 1, 0]);
p = planNetWorthWrite(h, [bare(nov[1], { Date: "01/Dec/26", ValueCurve: null })], "merge");
assert.deepEqual([p.added, p.noCurve.length, p.upsert[0].Id], [1, 1, undefined]);

// two rows with the same name stay two
const twins = [row("01/Nov/26", "LCA", 10), row("01/Nov/26", "LCA", 20)];
p = planNetWorthWrite(twins, [bare(twins[0], { Value: 11 }), bare(twins[1], { Value: 21 })], "replace");
assert.deepEqual([p.changed, p.added, p.remove.length], [2, 0, 0]);

// a month saved on another day keeps being read from that day
const mid = [row("15/Nov/26", "CDB 1", 10), row("15/Nov/26", "Conta", 5)];
p = planNetWorthWrite(mid, [bare(mid[0], { Date: "01/Nov/26", Value: 12 }), bare(mid[0], { Date: "01/Nov/26", Asset: "Novo", Value: 1 })], "merge");
assert.ok(p.upsert.every((r) => r.Date === "15/Nov/26"));

// no bank in the file: taken from the history; several banks with that asset: not guessed
p = planNetWorthWrite(h, [bare(nov[0], { Institution: "", ProductType: "", Classification: "", Value: 1 })], "merge");
assert.deepEqual([p.upsert[0].Id, p.upsert[0].Institution, p.upsert[0].Classification], [nov[0].Id, "Banco A", "Renda Fixa"]);

// ── plan on two devices
const base = { salary: 10, price: 5, monthly: [{ id: "a", v: 1 }, { id: "b", v: 2 }], alloc: { X: 1, Y: 2 } as Record<string, number> };
const mine = { ...base, salary: 11, monthly: [{ id: "a", v: 9 }, { id: "c", v: 3 }], alloc: { X: 5, Y: 2 } };
const theirs = { ...base, price: 6, monthly: [{ id: "a", v: 1 }, { id: "b", v: 2 }, { id: "d", v: 4 }], alloc: { X: 1, Y: 7 } };
assert.deepEqual(mergeEdits(base, mine, theirs), { salary: 11, price: 6, monthly: [{ id: "a", v: 9 }, { id: "d", v: 4 }, { id: "c", v: 3 }], alloc: { X: 5, Y: 7 } });
assert.deepEqual(mergeEdits(base, base, theirs), theirs);

// ── statements of other banks
assert.equal(bankFromFile("itau (1).csv", BANKS), "Itaú");
assert.equal(bankFromFile("Extrato_Banco-do-Brasil_202611.csv", BANKS), "Banco do Brasil");
assert.equal(bankFromFile("extrato.csv", BANKS), "");
assert.equal(bankFromFile("interessante.csv", BANKS), "");
assert.equal(bankOfSource("outro_banco_do_brasil_cartao"), "Banco do Brasil");
assert.equal(bankOfSource("nubank_conta"), null);
const flow = (txDate: string, description: string, value: number, source: string, x = {}) => ({ txDate, description, value, source, category: "", kind: "expense" as const, ...x });
const saved = [flow("2026-11-01", "Mercado", -50, "manual"), flow("2026-11-03", "Padaria", -8, "outro_extrato_itau", { externalId: "z" })];
const fresh = [flow("2026-11-12", "SUPERMERCADO", -50, "outro_itau"), flow("2026-11-13", "SUPERMERCADO", -50, "outro_itau"), flow("2026-11-03", "PADARIA", -8, "outro_itau"), flow("2026-10-12", "X", -50, "outro_itau")];
assert.deepEqual(findRepeats(fresh.map((d, i) => ({ d, i })), saved).map((r) => [r.i, r.why]), [[0, "manual"], [2, "other_file"]]);

// ── backups
assert.equal(parseBackup([{ a: 1 }]), null);
assert.equal(parseBackup({ version: 2, tables: {} }), null);
assert.deepEqual(Object.keys(parseBackup({ version: 2, exportedAt: "x", tables: { net_worth: [{ a: 1 }], budgets: [], other: [1] } })!.tables), ["net_worth", "budgets"]);
assert.equal(parseBackup({ netWorth: [{ Date: "01/Nov/26", Asset: "A", Value: 1 }] })!.tables.net_worth![0].product_type, "A");
console.log("data-safety: ok");
