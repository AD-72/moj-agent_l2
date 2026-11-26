import type { MissionOutput } from "./mission-types";

// Zapamiętany wynik misji w tej karcie przeglądarki (sessionStorage), bez serwera i bez bazy. Ten sam wynik dla tych samych
// danych wejściowych: wyszukiwanie w internecie i model za każdym razem mogą dać trochę inny wynik, więc kolejne uruchomienie
// z identycznymi danymi pokazuje poprzedni wynik, dopóki osoba nie kliknie „Uruchom od nowa”. Bez bezpiecznego dostępu do
// sessionStorage (np. tryb prywatny) każdy dostęp jest w try/catch, a misja po prostu zawsze liczy wynik od nowa.
// Tylko przeglądarka. Wyniki znikają po zamknięciu karty i przy wylogowaniu.

const PREFIX = "misje-wynik:";
// Zmiana tej wersji unieważnia wszystkie zapamiętane wyniki (np. po zmianie kształtu wyniku misji).
const VERSION = "v1";
const TTL_MS = 12 * 60 * 60 * 1000;

// Klucz z id misji i wartości pól w stałej kolejności (przycięte, bez podwójnych spacji, małymi literami).
export function cacheKey(missionId: string, fieldNames: string[], input: Record<string, string>): string {
  const values = fieldNames.map((name) => (input[name] ?? "").trim().replace(/\s+/g, " ").toLowerCase());
  return `${PREFIX}${VERSION}:${missionId}:${JSON.stringify(values)}`;
}

function looksLikeOutput(value: unknown): value is MissionOutput {
  const output = value as Partial<MissionOutput> | null;
  return typeof output === "object" && output !== null && typeof output.title === "string" && Array.isArray(output.sections);
}

export function readCachedResult(key: string): MissionOutput | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const stored = JSON.parse(raw) as { output?: unknown; savedAt?: unknown };
    if (typeof stored.savedAt !== "number" || Date.now() - stored.savedAt > TTL_MS) {
      sessionStorage.removeItem(key);
      return null;
    }
    return looksLikeOutput(stored.output) ? stored.output : null;
  } catch {
    return null;
  }
}

export function saveCachedResult(key: string, output: MissionOutput): void {
  try {
    sessionStorage.setItem(key, JSON.stringify({ output, savedAt: Date.now() }));
  } catch {
    // brak miejsca albo brak dostępu: wynik po prostu nie jest zapamiętany
  }
}

// Po wylogowaniu nie zostaje nic po poprzedniej osobie.
export function forgetMissionResults(): void {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
    }
  } catch {
    // ignorujemy
  }
}
