// Sends public/stocks/data to the private "stocks" bucket, through the stocks-upload function.
// Runs only inside the daily GitHub Actions job (it needs the identity token GitHub gives that job).
import fs from "node:fs";

const DIR = "public/stocks/data", BATCH_BYTES = 1_500_000;
const { SUPABASE_URL, SUPABASE_ANON_KEY, ACTIONS_ID_TOKEN_REQUEST_URL, ACTIONS_ID_TOKEN_REQUEST_TOKEN } = process.env;

async function identity() {
  const r = await fetch(`${ACTIONS_ID_TOKEN_REQUEST_URL}&audience=fin-dash-stocks-upload`, { headers: { Authorization: `Bearer ${ACTIONS_ID_TOKEN_REQUEST_TOKEN}` } });
  if (!r.ok) throw new Error(`GitHub identity token: HTTP ${r.status}`);
  return (await r.json()).value;
}

async function send(files) {
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/stocks-upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await identity()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ files }),
    });
    if (r.ok) return;
    const why = `HTTP ${r.status} ${(await r.text()).slice(0, 300)}`;
    if (attempt === 3) throw new Error(why);
    console.log(`retrying: ${why}`);
    await new Promise((ok) => setTimeout(ok, attempt * 5000));
  }
}

const top = ["history.json", "series.json", "stocks.json", "meta.json"];
const prices = fs.readdirSync(`${DIR}/prices`).filter((f) => f.endsWith(".json")).map((f) => `prices/${f}`);
if (!prices.length) throw new Error("no price files to send");

// Prices first, the list and its date last: a run that stops halfway never shows a new date over old prices.
let batch = {}, size = 0, sent = 0;
const flush = async () => {
  const n = Object.keys(batch).length;
  if (n) { await send(batch); sent += n; }
  batch = {}; size = 0;
};
for (const name of [...prices, ...top]) {
  const text = fs.readFileSync(`${DIR}/${name}`, "utf8");
  if (size && size + text.length > BATCH_BYTES) await flush();
  batch[name] = text; size += text.length;
}
await flush();
console.log(`saved ${sent} files in the private bucket`);

// The point of the private bucket: without signing in, nothing can be read. Fail loudly if that ever changes.
for (const path of ["object/public/stocks/stocks.json", "object/authenticated/stocks/stocks.json"]) {
  const r = await fetch(`${SUPABASE_URL}/storage/v1/${path}`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` } });
  if (r.ok) throw new Error(`${path} can be read without signing in`);
  console.log(`without signing in, ${path}: refused (HTTP ${r.status})`);
}
