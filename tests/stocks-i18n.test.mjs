// Every text the stock screener shows must exist in English and Spanish.
// Run: node tests/stocks-i18n.test.mjs
import fs from "node:fs";
import vm from "node:vm";

const read = (f) => fs.readFileSync(new URL(`../stocks/src/${f}.js`, import.meta.url), "utf8");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(read("i18n-dict").replace('"use strict";', "") + "\nthis.out = { I18N, I18N_SAME, SECTORS, DETAILS };", ctx);
const { I18N, I18N_SAME, SECTORS, DETAILS } = ctx.out;

const keys = new Set();
for (const f of ["core", "charts", "views"]) {
  for (const m of read(f).matchAll(/\b(?:T|LZ)\(\s*("(?:[^"\\]|\\.)*")/g)) keys.add(JSON.parse(m[1]));
}
let failed = 0;
const fail = (msg) => { failed++; console.error("FAIL " + msg); };
const holes = (s) => (s.match(/\{\d\}/g) || []).sort().join("");
for (const k of keys) {
  if (I18N_SAME.includes(k)) continue;
  for (const lang of ["en", "es"]) {
    const v = I18N[lang][k];
    if (typeof v !== "string" || !v) fail(`${lang}: no translation for "${k}"`);
    else if (holes(v) !== holes(k)) fail(`${lang}: "${k}" lost a {n} slot`);
  }
}
for (const [name, v] of Object.entries(SECTORS)) if (!v.es || !(v.en || v.pt)) fail(`sector "${name}" is incomplete`);
if (DETAILS.en.length !== DETAILS.es.length) fail("signal sentences: English and Spanish lists differ in size");
console.log(failed ? `${failed} failed` : `ok: ${keys.size} texts, ${Object.keys(SECTORS).length} sectors, ${DETAILS.en.length} signal sentences`);
process.exit(failed ? 1 : 0);
