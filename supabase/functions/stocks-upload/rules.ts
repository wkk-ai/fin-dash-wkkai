// Who may write the stock files, and which files. Kept apart from index.ts so it can be tested with Node.
export const ISSUER = "https://token.actions.githubusercontent.com";
export const AUDIENCE = "fin-dash-stocks-upload";
const REPOSITORY_ID = "1440333363"; // wkk-ai/fin-dash-wkkai; the number survives a rename, the name could be taken over
const WORKFLOW = "wkk-ai/fin-dash-wkkai/.github/workflows/stocks-daily.yml@refs/heads/main";

/** Only the daily stock job, running on the main branch of this repository. */
export function isStocksJob(claims: Record<string, unknown>): boolean {
  return claims.repository_id === REPOSITORY_ID && claims.ref === "refs/heads/main" && claims.workflow_ref === WORKFLOW;
}

/** stocks.json, meta.json, history.json, series.json and prices/<TICKER>.json. Nothing else. */
export function isStockFile(name: string): boolean {
  return /^(?:(?:stocks|meta|history|series)|prices\/[A-Za-z0-9][A-Za-z0-9.\-]{0,19})\.json$/.test(name) && !name.includes("..");
}
