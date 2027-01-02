/**
 * Three-way merge of the plan, so two open devices never erase each other's changes:
 * `base` is what this device last read, `mine` is what is on this screen, `theirs` is what is saved now.
 * A field (or a row of a list, by id) changed here wins; everything else keeps what is saved.
 */
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const isRows = (v: unknown): v is { id: string }[] => Array.isArray(v) && v.every((x) => x && typeof x === "object" && "id" in x);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function mergeRows(base: { id: string }[], mine: { id: string }[], theirs: { id: string }[]) {
    const was = new Map(base.map((r) => [r.id, r]));
    const now = new Map(mine.map((r) => [r.id, r]));
    const kept = theirs
        .filter((r) => now.has(r.id) || !was.has(r.id)) // rows deleted here leave; rows added there stay
        .map((r) => { const m = now.get(r.id); return m && !same(m, was.get(r.id)) ? m : r; });
    const there = new Set(theirs.map((r) => r.id));
    // Rows added here, and rows edited here that the other device deleted: an edit is never lost.
    const extra = mine.filter((r) => !there.has(r.id) && !same(r, was.get(r.id)));
    return [...kept, ...extra];
}

export function mergeEdits<T extends object>(base: T, mine: T, theirs: T): T {
    const out = { ...theirs } as Record<string, unknown>;
    const b = base as Record<string, unknown>, m = mine as Record<string, unknown>, t = theirs as Record<string, unknown>;
    for (const k of Object.keys(m)) {
        if (same(m[k], b[k])) continue;
        if (isRows(m[k]) && isRows(b[k]) && isRows(t[k])) out[k] = mergeRows(b[k], m[k], t[k]);
        else if (isObject(m[k]) && isObject(b[k]) && isObject(t[k])) out[k] = mergeEdits(b[k], m[k], t[k]);
        else out[k] = m[k];
    }
    // Keys removed here from a nested object (a class taken out of the target mix).
    for (const k of Object.keys(b)) if (!(k in m) && same(t[k], b[k])) delete out[k];
    return out as T;
}
