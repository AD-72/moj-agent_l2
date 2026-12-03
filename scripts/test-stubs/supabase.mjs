// Atrapa lib/supabase.ts na potrzeby testów: zamiast prawdziwej bazy zwraca atrapę ustawioną przez test.
export function getSupabase() {
  return globalThis.__fakeDb ?? null;
}
