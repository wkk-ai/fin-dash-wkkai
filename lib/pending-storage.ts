import { AssetEntry } from "@/types/database";

/** Table edits made in Settings and not saved yet: only the touched rows, by id, never a copy of the whole history. */
export interface PendingEdits {
    edited: Record<string, AssetEntry>;
    removed: string[];
}

const KEY = "fin-dash-pending-edits";
const OLD_KEY = "fin-dash-pending-db"; // whole-history copies written by older versions

export const isPending = (p: PendingEdits) => Object.keys(p.edited).length + p.removed.length > 0;

export function loadPendingData(): PendingEdits | null {
    if (typeof window === "undefined") return null;
    try {
        sessionStorage.removeItem(OLD_KEY);
        const parsed = JSON.parse(sessionStorage.getItem(KEY) || "null") as PendingEdits | null;
        return parsed?.edited && Array.isArray(parsed.removed) && isPending(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

export function savePendingData(p: PendingEdits) {
    try {
        if (isPending(p)) sessionStorage.setItem(KEY, JSON.stringify(p));
        else sessionStorage.removeItem(KEY);
    } catch {
        // storage unavailable: the edits live only on screen
    }
}

export function clearPendingData() {
    savePendingData({ edited: {}, removed: [] });
}
