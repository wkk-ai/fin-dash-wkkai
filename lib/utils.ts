import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}

export function parseCustomDate(dateStr: string): Date {
    if (!dateStr) return new Date();

    // Standardize separators
    const cleanStr = dateStr.trim().replace(/[-.]/g, '/');

    // Try format: YYYY/MM/DD
    const ymdMatch = cleanStr.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
    if (ymdMatch) {
        const [, y, m, d] = ymdMatch;
        return new Date(Date.UTC(parseInt(y, 10), parseInt(m, 10) - 1, parseInt(d, 10), 12, 0, 0));
    }

    // Try format: DD/MM/YYYY or MM/DD/YYYY or DD/MM/YY or MM/DD/YY
    const dmyMatch = cleanStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (dmyMatch) {
        let [, first, second, yearStr] = dmyMatch;
        let day = parseInt(first, 10);
        let month = parseInt(second, 10);
        let year = parseInt(yearStr, 10);
        if (year < 100) year += 2000;

        // Heuristic: if first > 12, it must be day (DD/MM)
        // If second > 12, it must be day (MM/DD)
        if (day > 12) {
            // Must be DD/MM
            return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
        } else if (month > 12) {
            // Must be MM/DD
            return new Date(Date.UTC(year, day - 1, month, 12, 0, 0));
        }

        // Default to DD/MM if ambiguous (or user preference)
        // Brazilian users (kazuo) typically use DD/MM
        return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    }

    // Try format: "01/jan/22" or "01/Feb/23" or "01/março/2025"
    const alphaMatch = cleanStr.match(/^(\d{1,2})\/([^/]+)\/(\d{2,4})$/);
    if (alphaMatch) {
        const [, dayStr, monthStr, yearStr] = alphaMatch;
        const day = parseInt(dayStr, 10);
        let year = parseInt(yearStr, 10);
        if (year < 100) year += 2000;

        const months: Record<string, number> = {
            jan: 0, jane: 0,
            feb: 1, fev: 1, feve: 1,
            mar: 2, marc: 2, març: 2,
            apr: 3, abr: 3, abri: 3,
            may: 4, mai: 4, maio: 4,
            jun: 5, junh: 5,
            jul: 6, julh: 6,
            aug: 7, ago: 7, agos: 7,
            sep: 8, set: 8, sete: 8,
            oct: 9, out: 9, outu: 9,
            nov: 10, nove: 10,
            dec: 11, dez: 11, deze: 11
        };

        const cleanMonth = monthStr.toLowerCase().replace(".", "");
        const month = months[cleanMonth.slice(0, 4)] ?? months[cleanMonth.slice(0, 3)] ?? 0;

        // Noon UTC so Brazil (UTC-3) still shows the same calendar month.
        return new Date(Date.UTC(year, month, day, 12, 0, 0));
    }

    const fallback = new Date(dateStr);
    return isNaN(fallback.getTime()) ? new Date() : fallback;
}

export function formatCustomDate(date: Date): string {
    if (isNaN(date.getTime())) return "";
    const day = String(date.getUTCDate()).padStart(2, "0");
    const month = date.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
    const year = String(date.getUTCFullYear()).slice(-2);
    return `${day}/${month}/${year}`;
}

/** Chart / tooltip label from a DB snapshot date. Always UTC so day-1 is not the previous month in Brazil. */
/** Short month for chart axes, the same everywhere and in the app language: "nov/26". */
export function formatMonthYear(date: Date, locale: string = "en-US"): string {
    if (isNaN(date.getTime())) return "";
    const m = date.toLocaleString(locale, { month: "short", timeZone: "UTC" }).replace(".", "");
    return `${m}/${String(date.getUTCFullYear()).slice(2)}`;
}

/** Calendar month key YYYY-MM (UTC). */
export function monthKeyFromDate(date: Date): string {
    if (isNaN(date.getTime())) return "";
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
}

export function monthKeyFromDbDate(dateStr: string): string {
    return monthKeyFromDate(parseCustomDate(dateStr));
}

/** Always day 1 of month — dashboard is month-based. */
export function firstOfMonthDbDate(year: number, monthIndex: number): string {
    return formatCustomDate(new Date(Date.UTC(year, monthIndex, 1, 12, 0, 0)));
}

export function firstOfMonthInputDate(year: number, monthIndex: number): string {
    const m = String(monthIndex + 1).padStart(2, "0");
    return `${year}-${m}-01`;
}

/** Force any DB date to the 1st of its month. */
export function normalizeDbDateToMonthStart(dateStr: string): string {
    const d = parseCustomDate(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return firstOfMonthDbDate(d.getUTCFullYear(), d.getUTCMonth());
}

/**
 * One snapshot date per calendar month.
 * Prefers day-1 rows; otherwise the latest date in that month.
 * Fixes MoM when multiple mid-month uploads exist.
 */
export function pickMonthlySnapshotDates(dates: string[]): string[] {
    const byMonth = new Map<string, string[]>();
    for (const d of dates) {
        const key = monthKeyFromDbDate(d);
        if (!key) continue;
        if (!byMonth.has(key)) byMonth.set(key, []);
        byMonth.get(key)!.push(d);
    }
    const keys = Array.from(byMonth.keys()).sort();
    return keys.map((key) => {
        const group = byMonth.get(key)!;
        const day1 = group.find((d) => parseCustomDate(d).getUTCDate() === 1);
        if (day1) return day1;
        return [...group].sort(
            (a, b) => parseCustomDate(a).getTime() - parseCustomDate(b).getTime()
        )[group.length - 1];
    });
}

export function formatCurrency(value: number) {
    return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
    }).format(value);
}

export type Locale = "pt-BR" | "en-US" | "es-ES";

export function formatNumber(value: number, locale: Locale): string {
    const opts: Intl.NumberFormatOptions = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    return new Intl.NumberFormat(locale === "pt-BR" || locale === "es-ES" ? "pt-BR" : "en-US", opts).format(value);
}

/**
 * Reads a typed amount. The language decides what "." and "," mean, except when the number can only be read
 * one way: a single separator followed by one or two digits is the decimal mark ("81048.53" typed in Portuguese).
 */
export function parseFormattedNumber(str: string, locale: Locale): number {
    const s = str.trim().replace(/\s/g, "");
    if (!s) return NaN;
    const decimal = locale === "pt-BR" || locale === "es-ES" ? "," : ".";
    const other = decimal === "," ? "." : ",";
    const loose = !s.includes(decimal) && s.split(other).length === 2 && /[.,]\d{1,2}$/.test(s);
    const cleaned = loose ? s.replace(other, ".") : s.split(other).join("").replace(decimal, ".");
    return parseFloat(cleaned) || NaN;
}

/** The number as it is typed: the language's decimal mark and no thousands separators. */
export function editableNumber(value: number, locale: Locale): string {
    if (!value || Number.isNaN(value)) return "";
    return locale === "pt-BR" || locale === "es-ES" ? String(value).replace(".", ",") : String(value);
}

/** Human label for a DB snapshot date ("01/Oct/26") in the reader's language, e.g. "01 out. 2026". */
export function formatSnapshotDate(dateStr: string, locale: string = "pt-BR"): string {
    const d = parseCustomDate(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

/** B3 regular session: weekdays 10:00–17:00 São Paulo time (holidays not counted). */
export function isB3Open(now: Date = new Date()): boolean {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Sao_Paulo", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const day = get("weekday");
    const minutes = Number(get("hour")) * 60 + Number(get("minute"));
    return !["Sat", "Sun"].includes(day) && minutes >= 600 && minutes < 1020;
}
