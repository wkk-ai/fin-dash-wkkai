import { supabase } from "./supabase";

export type ChangeTable = "net_worth" | "movements" | "budgets";
export type ChangeOp = "INSERT" | "UPDATE" | "DELETE";
type Row = Record<string, unknown>;
interface Line { id: number; change_id: string; at: string; table_name: ChangeTable; op: ChangeOp; rows: number; undo_of: string | null; undone_at: string | null; month: string | null }
/** One save, import, rename or removal: everything written by the same request. */
export interface Change { id: string; at: string; isUndo: boolean; undone: boolean; lines: { table: ChangeTable; op: ChangeOp; rows: number; month: string | null }[] }
export interface ChangedRow { table: ChangeTable; before: Row | null; after: Row | null }

/** Latest changes, newest first, without the rows themselves (they are read when one is opened). */
export async function fetchChanges(): Promise<Change[]> {
    const { data, error } = await supabase
        .from("change_log")
        .select("id, change_id, at, table_name, op, rows, undo_of, undone_at, a:after->0->>date, b:before->0->>date")
        .order("id", { ascending: false })
        .limit(200);
    if (error) throw error;
    const out = new Map<string, Change>();
    for (const r of (data ?? []) as unknown as (Line & { a: string | null; b: string | null })[]) {
        const c = out.get(r.change_id) ?? { id: r.change_id, at: r.at, isUndo: !!r.undo_of, undone: !!r.undone_at, lines: [] };
        c.lines.push({ table: r.table_name, op: r.op, rows: r.rows, month: r.a ?? r.b });
        out.set(r.change_id, c);
    }
    return [...out.values()];
}

/** The rows of one change, each with what it was and what it became. */
export async function fetchChangedRows(id: string): Promise<ChangedRow[]> {
    const { data, error } = await supabase.from("change_log").select("table_name, before, after").eq("change_id", id).order("id");
    if (error) throw error;
    return (data ?? []).flatMap((l) => {
        const before = l.before as Row[], after = l.after as Row[];
        const n = Math.max(before.length, after.length);
        // For an update both lists come in the same order (by id).
        return Array.from({ length: n }, (_, i) => ({ table: l.table_name as ChangeTable, before: before[i] ?? null, after: after[i] ?? null }));
    });
}

/** Puts everything back as it was before the change, all or nothing. */
export async function undoChange(id: string): Promise<"ok" | "changed-since"> {
    const { error } = await supabase.rpc("undo_change", { p_change: id });
    if (!error) return "ok";
    if (/CHANGED_SINCE/.test(error.message)) return "changed-since";
    throw error;
}
