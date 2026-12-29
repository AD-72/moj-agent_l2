import type { SupabaseClient } from "@supabase/supabase-js";
import type { PriorityOverride, SavedPriorityRule } from "@/lib/missions";
import { getProfile, mergeProfile, replaceProfile } from "@/lib/profile";

export const CALENDAR_PRIORITY_PREF_PREFIX = "priorytet_kalendarza_";
const MAX_SAVED_PRIORITY_RULES = 25;

export function buildPriorityPrefKey(title: string): string {
  const slug = title
    .replace(/ł/g, "l")
    .replace(/Ł/g, "l")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  const maxSlugLen = 60 - CALENDAR_PRIORITY_PREF_PREFIX.length;
  const trimmedSlug = (slug || "zadanie").slice(0, maxSlugLen).replace(/_+$/g, "");
  return `${CALENDAR_PRIORITY_PREF_PREFIX}${trimmedSlug || "zadanie"}`;
}

export function extractSavedPriorityRules(
  preferences: Record<string, string>,
): SavedPriorityRule[] {
  return Object.entries(preferences)
    .filter(([key, value]) => key.startsWith(CALENDAR_PRIORITY_PREF_PREFIX) && value.trim().length > 0)
    .map(([key, value]) => ({
      key,
      label: value.trim(),
    }));
}

export async function savePriorityOverridesToProfile(
  supabase: SupabaseClient,
  overrides: ReadonlyArray<PriorityOverride>,
): Promise<SavedPriorityRule[]> {
  if (overrides.length === 0) {
    const current = await getProfile(supabase);
    return extractSavedPriorityRules(current.preferences);
  }

  const patch: Record<string, string> = {};
  for (const override of overrides) {
    const cleanTitle = override.tytul.trim().replace(/\s+/g, " ").slice(0, 120);
    if (!cleanTitle) continue;
    const key = buildPriorityPrefKey(cleanTitle);
    const label = `${cleanTitle} → priorytet ${override.nowyPriorytet} (korekta z: ${override.poprzedniPriorytet})`;
    patch[key] = label.slice(0, 200);
  }

  if (Object.keys(patch).length === 0) {
    const current = await getProfile(supabase);
    return extractSavedPriorityRules(current.preferences);
  }

  const { profile } = await mergeProfile({ preferences: patch }, supabase);
  const rules = extractSavedPriorityRules(profile.preferences);

  if (rules.length > MAX_SAVED_PRIORITY_RULES) {
    const keptRules = rules.slice(rules.length - MAX_SAVED_PRIORITY_RULES);
    const keptKeys = new Set(keptRules.map((r) => r.key));
    const nextPreferences: Record<string, string> = {};
    for (const [k, v] of Object.entries(profile.preferences)) {
      if (!k.startsWith(CALENDAR_PRIORITY_PREF_PREFIX) || keptKeys.has(k)) {
        nextPreferences[k] = v;
      }
    }
    const { profile: trimmedProfile } = await replaceProfile(
      { name: profile.name, preferences: nextPreferences },
      supabase,
    );
    return extractSavedPriorityRules(trimmedProfile.preferences);
  }

  return rules;
}

export async function clearSavedPriorityRules(supabase: SupabaseClient): Promise<void> {
  const profile = await getProfile(supabase);
  const remaining: Record<string, string> = {};
  for (const [k, v] of Object.entries(profile.preferences)) {
    if (!k.startsWith(CALENDAR_PRIORITY_PREF_PREFIX)) {
      remaining[k] = v;
    }
  }
  await replaceProfile({ name: profile.name, preferences: remaining }, supabase);
}
