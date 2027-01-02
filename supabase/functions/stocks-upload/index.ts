// Saves the daily stock files in the private "stocks" bucket.
// The caller is the GitHub Actions job, which proves who it is with the short-lived token GitHub signs for each
// run. So no Supabase admin key has to be stored in the (public) repository's secrets.
// Deployed with verify_jwt off, because that token comes from GitHub, not from Supabase; it is checked here.
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";
import { createClient } from "npm:@supabase/supabase-js@2.99.3";
import { AUDIENCE, ISSUER, isStockFile, isStocksJob } from "./rules.ts";

const keys = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks`));
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply(405, { error: "POST only" });
  try {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
    const { payload } = await jwtVerify(token, keys, { issuer: ISSUER, audience: AUDIENCE, algorithms: ["RS256"] });
    if (!isStocksJob(payload)) return reply(403, { error: "not the stock job" });
  } catch {
    return reply(401, { error: "invalid token" });
  }

  let files: [string, string][];
  try {
    files = Object.entries((await req.json()).files);
  } catch {
    return reply(400, { error: "expected {files: {name: text}}" });
  }
  const bad = files.find(([name, text]) => !isStockFile(name) || typeof text !== "string");
  if (bad) return reply(400, { error: `refused file: ${bad[0]}` });

  const bucket = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!).storage.from("stocks");
  const failed: string[] = [];
  const queue = [...files];
  await Promise.all(Array.from({ length: 10 }, async () => {
    for (let next = queue.pop(); next; next = queue.pop()) {
      const [name, text] = next;
      const { error } = await bucket.upload(name, new Blob([text], { type: "application/json" }), { upsert: true, contentType: "application/json", cacheControl: "300" });
      if (error) failed.push(`${name}: ${error.message}`);
    }
  }));
  return failed.length ? reply(500, { error: "some files were not saved", failed }) : reply(200, { saved: files.length });
});
