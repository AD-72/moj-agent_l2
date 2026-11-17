import {
  CARD_ORDER,
  CARD_TITLES,
  type TravelCard,
  type TravelCardId,
  type TravelEvent,
  type TravelPlace,
} from "@/lib/travel-types";

// Część panelu podróży działająca w przeglądarce (bez importów serwerowych): pobieranie kart jednego miasta
// ze strumienia /api/dashboard oraz drobne funkcje pomocnicze.

export const SOURCES: Record<TravelCardId, string> = {
  pogoda: "Open-Meteo",
  waluty: "NBP",
  swieta: "Nager.Date",
  wikipedia: "Wikipedia (pl)",
  czas: "timeapi.io",
};

// Karta jest albo w trakcie ładowania, albo gotowa (z danymi lub z informacją, że ich brak).
export type Slot = TravelCard | "loading";
export type Slots = Record<TravelCardId, Slot>;

export function allLoading(): Slots {
  return { pogoda: "loading", waluty: "loading", swieta: "loading", wikipedia: "loading", czas: "loading" };
}

// Karta, która nie dotarła (np. przerwane połączenie): „Brak danych”, bez żadnych danych zastępczych.
export function missingCard(id: TravelCardId, message: string): TravelCard {
  return {
    id,
    title: CARD_TITLES[id],
    status: "error",
    value: "",
    details: [],
    source: SOURCES[id],
    fetchedAt: "—",
    message,
  };
}

// Źródła, których zabrakło (nie odpowiedziały), np. „Czas (timeapi.io)”.
export function missingSourcesOf(slots: Slots | null): string[] {
  if (!slots) return [];
  return CARD_ORDER.flatMap((id) => {
    const slot = slots[id];
    return slot !== "loading" && slot.status === "error" ? [`${slot.title} (${slot.source})`] : [];
  });
}

export type StreamOutcome =
  | { status: "ok"; place: TravelPlace | null; cards: TravelCard[]; finished: boolean }
  | { status: "error"; error: string }
  | { status: "unauthorized" }
  | { status: "aborted" };

// Pobiera karty jednego miasta. Odpowiedź to linie JSON: miejsce, potem każda karta osobno, zaraz po pobraniu.
// Karta, która nie dotarła przed końcem strumienia, to „Brak danych” (nigdy dane zastępcze).
export async function streamCity(
  city: string,
  date: string,
  signal: AbortSignal,
  on: { place: (place: TravelPlace) => void; card: (card: TravelCard) => void },
): Promise<StreamOutcome> {
  const received: Partial<Record<TravelCardId, TravelCard>> = {};
  let place: TravelPlace | null = null;
  let finished = false;
  let failure: string | null = null;
  try {
    const res = await fetch("/api/dashboard", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ miasto: city, data: date }),
      signal,
    });
    if (res.status === 401) return { status: "unauthorized" };
    if (!res.ok || !res.body) return { status: "error", error: res.ok ? "Brak odpowiedzi z serwera." : await res.text() };

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const handle = (line: string) => {
      if (!line.trim()) return;
      const event = JSON.parse(line) as TravelEvent;
      if (event.type === "place") {
        place = event.place;
        on.place(event.place);
      } else if (event.type === "card") {
        received[event.card.id] = event.card;
        on.card(event.card);
      } else if (event.type === "error") failure = event.error;
      else if (event.type === "done") finished = true;
    };
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      lines.forEach(handle);
    }
    handle(buffer + decoder.decode());
  } catch (e) {
    if ((e as { name?: string }).name === "AbortError") return { status: "aborted" };
    if (!place) return { status: "error", error: "Brak połączenia z serwerem. Spróbuj ponownie." };
  }
  if (failure) return { status: "error", error: failure };

  const cards = CARD_ORDER.map(
    (id) => received[id] ?? missingCard(id, "Źródło nie odpowiedziało przed końcem połączenia."),
  );
  return { status: "ok", place, cards, finished };
}
