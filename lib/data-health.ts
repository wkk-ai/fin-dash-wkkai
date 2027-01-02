import { addMonths } from "./cashflow";

export type HealthState = "ok" | "late" | "failed" | "empty";

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/** A source read by day ("2026-12-31"): late after `maxDays` (weekends and holidays fit in it). */
export function dayState(last: string | null, today: string, maxDays: number): HealthState {
    if (!last) return "failed";
    return dayDiff(last, today) > maxDays ? "late" : "ok";
}

/**
 * A source that closes by month ("2026-11"). The previous month is expected from day `due` of the current one;
 * until then the month before it is still up to date.
 */
export function monthState(last: string | null, today: string, due: number, missing: HealthState = "failed"): HealthState {
    if (!last) return missing;
    const expected = addMonths(today.slice(0, 7), Number(today.slice(8, 10)) >= due ? -1 : -2);
    return last >= expected ? "ok" : "late";
}
