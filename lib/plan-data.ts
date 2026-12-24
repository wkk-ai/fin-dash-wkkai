import { supabase } from "./supabase";
import { PlanState, normalizePlan } from "./plan";

/** The signed-in person's plan; `exists` is false until they save one. */
export async function fetchPlan(): Promise<{ plan: PlanState; exists: boolean }> {
    const { data, error } = await supabase.from("plan_settings").select("data").maybeSingle();
    if (error) throw error;
    return { plan: normalizePlan(data?.data), exists: !!data };
}

/** One row per person: the whole plan is written in place (never delete-then-insert). */
export async function savePlan(plan: PlanState): Promise<void> {
    const { error } = await supabase.from("plan_settings").upsert({ data: plan, updated_at: new Date().toISOString() });
    if (error) throw error;
}
