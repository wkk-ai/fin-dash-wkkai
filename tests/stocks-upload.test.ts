// Run: node --experimental-strip-types --import ./tests/resolve.mjs tests/stocks-upload.test.ts
import assert from "node:assert/strict";
import { isStockFile, isStocksJob } from "../supabase/functions/stocks-upload/rules.ts";

const ok = { repository_id: "1440333363", ref: "refs/heads/main", workflow_ref: "wkk-ai/fin-dash-wkkai/.github/workflows/stocks-daily.yml@refs/heads/main" };
assert.equal(isStocksJob(ok), true);
assert.equal(isStocksJob({ ...ok, repository_id: "1" }), false, "another repository");
assert.equal(isStocksJob({ ...ok, ref: "refs/pull/1/merge" }), false, "a pull request");
assert.equal(isStocksJob({ ...ok, workflow_ref: ok.workflow_ref.replace("stocks-daily", "other") }), false, "another workflow");
assert.equal(isStocksJob({}), false);

for (const f of ["stocks.json", "meta.json", "prices/PETR4.json", "prices/BRK-B.json", "prices/SHEL.L.json"]) assert.equal(isStockFile(f), true, f);
for (const f of ["other.json", "prices/../stocks.json", "prices/a/b.json", "../stocks.json", "prices/.json", "stocks.html", ""]) assert.equal(isStockFile(f), false, f);
console.log("ok: stocks-upload rules");
