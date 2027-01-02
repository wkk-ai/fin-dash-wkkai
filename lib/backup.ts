import { supabase } from "./supabase";
import { BACKUP_TABLES, type Backup, type BackupTables, type Row } from "./backup-file";

const PAGE = 1000;

/** Reads everything from the database now, page by page. Any failed read stops the backup: a partial file would look complete. */
export async function readBackup(): Promise<Required<Pick<Backup, "tables">> & { app: string; version: number; exportedAt: string }> {
    const tables: BackupTables = {};
    for (const t of BACKUP_TABLES) {
        const rows: Row[] = [];
        const key = t === "plan_settings" || t === "reader_settings" ? "user_id" : "id";
        for (let from = 0; ; from += PAGE) {
            const { data, error } = await supabase.from(t).select("*").order(key).range(from, from + PAGE - 1);
            if (error && t === "reader_settings") break; // optional table: kept in this browser when it does not exist
            if (error) throw error;
            rows.push(...(data as Row[]).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "user_id"))));
            if (data.length < PAGE) break;
        }
        tables[t] = rows;
    }
    return { app: "fintrack", version: 2, exportedAt: new Date().toISOString(), tables };
}

/** Replaces what is in the app with the file, all or nothing (one database transaction). */
export async function restoreBackup(b: Backup): Promise<void> {
    const { error } = await supabase.rpc("restore_backup", { p: b.tables });
    if (error) throw error;
}

export function downloadJson(payload: unknown, filename: string) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
}
