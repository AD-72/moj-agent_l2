import "server-only";
import {
  isNameKey,
  keyFromName,
  mergePreferences,
  prepareEditValue,
  prepareFacts,
  prepareName,
  MAX_PREFERENCES,
  type FactInput,
  type Profile,
  type ProfilePreferences,
} from "@/lib/profile-content";
import type { SupabaseClient } from "@supabase/supabase-js";

// Pamięć o użytkowniku w tabeli user_profiles (name: text, preferences: jsonb). Tylko serwer.
// Każda osoba ma własny profil: JEDEN wiersz na użytkownika (baza pilnuje tego unikalnym user_id).
// Funkcje dostają klienta zalogowanej osoby (klucz publishable + sesja), więc RLS pokazuje tylko jej wiersz.
// Kolumnę user_id wypełnia baza (domyślnie auth.uid()); kod nigdy jej nie przyjmuje ani nie wysyła.

type Row = { id: number | string; name: string | null; preferences: unknown };

function asPreferences(value: unknown): ProfilePreferences {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as ProfilePreferences) : {};
}

async function loadRow(db: SupabaseClient): Promise<Row | null> {
  // Gdyby wierszy było więcej (nie powinno), bierzemy najstarszy.
  const found = await db
    .from("user_profiles")
    .select("id, name, preferences")
    .order("created_at", { ascending: true })
    .limit(1);
  if (found.error) throw found.error;
  return (found.data?.[0] as Row | undefined) ?? null;
}

// Profil do dołączenia do instrukcji agenta. Rzuca błąd przy awarii bazy.
export async function loadProfile(db: SupabaseClient): Promise<Profile | null> {
  const row = await loadRow(db);
  return row ? { name: row.name, preferences: asPreferences(row.preferences) } : null;
}

// Zapisuje imię (np. z konta Google) TYLKO wtedy, gdy profil nie ma jeszcze imienia. Istniejącego imienia nie nadpisuje.
// Zwraca true, gdy imię zostało zapisane. Rzuca błąd przy awarii bazy.
export async function ensureProfileName(db: SupabaseClient, rawName: string): Promise<boolean> {
  const prepared = prepareName(rawName);
  if (prepared.name === undefined) return false;
  const existing = await loadRow(db);
  if (existing?.name && existing.name.trim() !== "") return false;
  if (existing) {
    const updated = await db.from("user_profiles").update({ name: prepared.name }).eq("id", existing.id);
    if (updated.error) throw updated.error;
  } else {
    const inserted = await db.from("user_profiles").insert({ name: prepared.name, preferences: {} });
    if (inserted.error) throw inserted.error;
  }
  return true;
}

export type RememberResult =
  | {
      ok: true;
      saved: { imie?: string; fakty: Record<string, string> };
      dodane: string[];
      zmienione: string[];
      odrzucone: string[];
      lacznieFaktow: number;
    }
  | { ok: false; blad: string };

// Zapamiętuje imię i fakty o użytkowniku. Imię trafia do kolumny name, fakty do preferences (pary nazwa–wartość).
// Nowy fakt NIE kasuje starych: preferences są scalane z tym, co już zapisano. Rzuca błąd przy awarii bazy.
export async function rememberAboutUser(
  db: SupabaseClient,
  input: { name?: string; facts?: FactInput[] },
): Promise<RememberResult> {
  // Imię ma jedno miejsce (kolumna name): fakt o nazwie „imie”, „name” itp. trafia tam, a nie do preferences,
  // żeby nie powstała druga, potencjalnie sprzeczna wersja imienia.
  const allFacts = input.facts ?? [];
  const nameFact = allFacts.find((fact) => isNameKey(keyFromName(fact.nazwa)));
  const name = prepareName(input.name ?? nameFact?.wartosc);
  const prepared = prepareFacts(allFacts.filter((fact) => !isNameKey(keyFromName(fact.nazwa))));
  const rejected = [...(name.rejected ? [name.rejected] : []), ...prepared.rejected];

  if (name.name === undefined && Object.keys(prepared.accepted).length === 0) {
    return {
      ok: false,
      blad:
        rejected.length > 0
          ? `Niczego nie zapisano: ${rejected.join("; ")}.`
          : "Nie ma czego zapisać: podaj imię albo przynajmniej jeden fakt.",
    };
  }

  const existing = await loadRow(db);
  const merge = mergePreferences(asPreferences(existing?.preferences), prepared.accepted);
  rejected.push(...merge.rejected);

  const values: { name?: string; preferences: ProfilePreferences } = { preferences: merge.merged };
  if (name.name !== undefined) values.name = name.name;

  if (existing) {
    const updated = await db.from("user_profiles").update(values).eq("id", existing.id);
    if (updated.error) throw updated.error;
  } else {
    const inserted = await db.from("user_profiles").insert(values);
    if (inserted.error) {
      // Wyścig (ktoś zdążył dodać wiersz): dopisujemy do istniejącego zamiast tworzyć drugi.
      const retry = await loadRow(db);
      if (!retry) throw inserted.error;
      const merged = mergePreferences(asPreferences(retry.preferences), prepared.accepted).merged;
      const updated = await db
        .from("user_profiles")
        .update({ ...values, preferences: merged })
        .eq("id", retry.id);
      if (updated.error) throw updated.error;
    }
  }

  return {
    ok: true,
    saved: { ...(name.name !== undefined ? { imie: name.name } : {}), fakty: prepared.accepted },
    dodane: merge.added,
    zmienione: merge.updated,
    odrzucone: rejected,
    lacznieFaktow: Object.keys(merge.merged).length,
  };
}

// Nazwy, które zepsułyby zwykły obiekt (prototyp), nie mogą być kluczami faktów.
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export type ProfileEdit = {
  // string = nowe imię, null = usuń imię
  name?: string | null;
  // klucz -> nowa wartość (tekst, liczba, wartość logiczna albo prosty JSON); null = usuń pozycję
  facts?: Record<string, unknown>;
};

export type EditResult = { ok: true; profile: Profile } | { ok: false; error: string };

// Ręczna zmiana profilu ze strony /profile: poprawianie i usuwanie pojedynczych pozycji (także imienia).
// Zmiany trafiają do TEGO SAMEGO wiersza. Żadna zmiana nie jest stosowana, jeśli którakolwiek jest niepoprawna.
// Rzuca błąd przy awarii bazy.
export async function editProfile(db: SupabaseClient, edit: ProfileEdit): Promise<EditResult> {
  const existing = await loadRow(db);
  const preferences: ProfilePreferences = { ...asPreferences(existing?.preferences) };
  let name: string | null = existing?.name ?? null;
  const problems: string[] = [];

  if (edit.name !== undefined) {
    if (edit.name === null) {
      name = null;
    } else {
      const prepared = prepareName(edit.name);
      if (prepared.rejected) problems.push(`imię: ${prepared.rejected}`);
      else if (prepared.name === undefined) problems.push("imię nie może być puste (aby je usunąć, użyj przycisku Usuń)");
      else name = prepared.name;
    }
  }

  for (const [key, value] of Object.entries(edit.facts ?? {})) {
    if (RESERVED_KEYS.has(key)) {
      problems.push(`„${key}”: ta nazwa jest zarezerwowana`);
      continue;
    }
    if (value === null) {
      delete preferences[key];
      continue;
    }
    if (isNameKey(key)) {
      problems.push(`„${key}”: imię zmieniasz w polu imienia, a nie jako zwykły fakt`);
      continue;
    }
    const isNew = !Object.hasOwn(preferences, key);
    if (isNew && keyFromName(key) !== key) {
      problems.push(`„${key.slice(0, 40)}”: nazwa może zawierać tylko małe litery, cyfry i znak „_”`);
      continue;
    }
    if (isNew && Object.keys(preferences).length >= MAX_PREFERENCES) {
      problems.push(`osiągnięto limit ${MAX_PREFERENCES} zapamiętanych faktów`);
      continue;
    }
    const prepared = prepareEditValue(value);
    if ("error" in prepared) problems.push(`„${key.slice(0, 40)}”: ${prepared.error}`);
    else preferences[key] = prepared.value;
  }

  if (problems.length > 0) return { ok: false, error: `Nie zapisano zmian: ${problems.join("; ")}.` };

  if (existing) {
    const updated = await db.from("user_profiles").update({ name, preferences }).eq("id", existing.id);
    if (updated.error) throw updated.error;
  } else if (name !== null || Object.keys(preferences).length > 0) {
    const inserted = await db.from("user_profiles").insert({ name, preferences });
    if (inserted.error) throw inserted.error;
  }
  return { ok: true, profile: { name, preferences } };
}

// Czyści cały profil zalogowanej osoby: usuwa jej jedyny wiersz (kolejny zapis utworzy go na nowo). Rzuca błąd przy awarii bazy.
export async function clearProfile(db: SupabaseClient): Promise<boolean> {
  const existing = await loadRow(db);
  if (!existing) return true;
  const removed = await db.from("user_profiles").delete().eq("id", existing.id);
  if (removed.error) throw removed.error;
  return true;
}
