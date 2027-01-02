import type { Flow } from "./cashflow";

/** Banks offered when a statement is not recognised: the name decides if a line was already saved, so it is picked, not guessed. */
export const BANKS = ["Itaú", "Bradesco", "Banco do Brasil", "Caixa", "Santander", "Inter", "C6 Bank", "BTG Pactual", "XP", "Mercado Pago", "PicPay", "Monzo", "HSBC", "Barclays", "Lloyds", "NatWest", "Revolut", "Starling", "Wise"];

const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** "outro_banco_do_brasil_cartao" → "Banco do Brasil" (null when it is not another bank's line). */
export function bankOfSource(source: string): string | null {
    const m = /^outro_(.+?)(?:_cartao)?$/.exec(source);
    if (!m) return null;
    return BANKS.find((b) => slug(b) === m[1]) ?? m[1].replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

/** The bank named in the file name, if there is one. Copies such as "itau (1).csv" give the same answer. */
export function bankFromFile(fileName: string, banks: string[]): string {
    const name = `_${slug(fileName.replace(/\.csv$/i, "").replace(/\(\d+\)/g, " "))}_`;
    return [...banks].sort((a, b) => b.length - a.length).find((b) => name.includes(`_${slug(b)}_`)) ?? "";
}

export interface Repeat { i: number; saved: Flow; why: "manual" | "other_file" }

/**
 * New statement lines that look like something already saved:
 * - a line typed by hand in the same month with the same amount (the person decides);
 * - the very same line (day, text, amount) that came from a file with another bank name.
 * Each saved line answers for one new line only.
 */
export function findRepeats(fresh: { d: Flow; i: number }[], saved: Flow[]): Repeat[] {
    const cents = (v: number) => Math.round(Math.abs(v) * 100);
    const isOut = (f: Flow) => f.value < 0 || f.kind === "expense";
    const manual = saved.filter((f) => (f.source || "manual") === "manual" && !f.externalId);
    const files = saved.filter((f) => /^outro_/.test(String(f.source)));
    const used = new Set<Flow>();
    const res: Repeat[] = [];
    for (const { d, i } of fresh) {
        const same = /^outro_/.test(String(d.source))
            ? files.find((f) => !used.has(f) && f.source !== d.source && f.txDate === d.txDate && cents(f.value) === cents(d.value) && isOut(f) === isOut(d) && slug(f.description) === slug(d.description))
            : undefined;
        const typed = same ? undefined : manual.find((f) => !used.has(f) && f.txDate.slice(0, 7) === d.txDate.slice(0, 7) && cents(f.value) === cents(d.value) && isOut(f) === isOut(d));
        const hit = same ?? typed;
        if (hit) { used.add(hit); res.push({ i, saved: hit, why: same ? "other_file" : "manual" }); }
    }
    return res;
}
