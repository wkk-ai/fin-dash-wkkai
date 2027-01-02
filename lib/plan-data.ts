import { supabase } from "./supabase";
import { PlanState, normalizePlan } from "./plan";
import { mergeEdits } from "./plan-merge";

export interface StoredPlan { plan: PlanState; exists: boolean; stamp: string | null }

/** The signed-in person's plan; `exists` is false until they save one. `stamp` tells versions apart. */
export async function fetchPlan(): Promise<StoredPlan> {
    const { data, error } = await supabase.from("plan_settings").select("data, updated_at").maybeSingle();
    if (error) throw error;
    return { plan: normalizePlan(data?.data), exists: !!data, stamp: data?.updated_at ?? null };
}

/**
 * Saves only what changed here since `base` was read, on top of what is saved now. If another device saves in
 * between, the write is refused by the database and tried again over the newer plan.
 */
export async function savePlan(base: PlanState, mine: PlanState): Promise<StoredPlan> {
    for (let attempt = 0; attempt < 4; attempt++) {
        const now = await fetchPlan();
        const plan = mergeEdits(base, mine, now.exists ? now.plan : base);
        const row = { data: plan, updated_at: new Date().toISOString() };
        const { data, error } = now.exists
            ? await supabase.from("plan_settings").update(row).eq("updated_at", now.stamp!).select("updated_at")
            : await supabase.from("plan_settings").insert(row).select("updated_at");
        if (error && !(error.code === "23505" && !now.exists)) throw error;
        if (data?.length) return { plan, exists: true, stamp: data[0].updated_at };
    }
    throw new Error("plan changed on another device");
}

// ─── Changes that could not be saved yet, kept in this browser until they are ───

interface Unsaved { base: PlanState; mine: PlanState }
const key = (uid: string) => `fintrack-plan-unsaved-${uid}`;

export function readUnsaved(uid: string): Unsaved | null {
    try {
        const u = JSON.parse(localStorage.getItem(key(uid)) || "null") as Unsaved | null;
        return u?.base && u.mine ? { base: normalizePlan(u.base), mine: normalizePlan(u.mine) } : null;
    } catch {
        return null;
    }
}

export function keepUnsaved(uid: string, u: Unsaved | null) {
    try {
        if (u) localStorage.setItem(key(uid), JSON.stringify(u));
        else localStorage.removeItem(key(uid));
    } catch {
        // storage unavailable: the change lives only on this screen
    }
}
