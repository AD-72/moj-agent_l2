// Typy panelu podróży współdzielone przez serwer i przeglądarkę (bez importów serwerowych).

export type TravelCardId = "pogoda" | "waluty" | "swieta" | "wikipedia" | "czas";

// Kolejność kart i ich podstawowe tytuły (karta w trakcie ładowania nie zna jeszcze dokładnego tytułu).
export const CARD_ORDER: TravelCardId[] = ["pogoda", "waluty", "swieta", "wikipedia", "czas"];
export const CARD_TITLES: Record<TravelCardId, string> = {
  pogoda: "Pogoda",
  waluty: "Waluty",
  swieta: "Święta",
  wikipedia: "Wikipedia",
  czas: "Czas",
};

// status: "ok" = dane pobrane, "error" = źródło zwróciło błąd, "info" = brak danych z oczywistego powodu
// (np. cel podróży to Polska, więc nie ma kursu waluty).
export type TravelCardStatus = "ok" | "error" | "info";

export type TravelCard = {
  id: TravelCardId;
  title: string;
  status: TravelCardStatus;
  // Główna wartość z jednostką, np. „max 21 °C, min 12 °C” albo „1 EUR = 4,4018 zł”.
  value: string;
  details: string[];
  // Nazwa źródła danych i godzina pobrania (czas polski), np. „12.11.2026, 20:13 (czas polski)”.
  source: string;
  fetchedAt: string;
  link?: { url: string; label: string };
  // Komunikat po polsku, gdy status to „error” albo „info”.
  message?: string;
};

export type TravelPlace = {
  name: string;
  country?: string;
  countryCode?: string;
  timezone?: string;
};

export type TravelResponse =
  | { ok: true; place: TravelPlace; date: string; cards: TravelCard[] }
  | { ok: false; error: string };

// Zdarzenia strumienia /api/dashboard (jedna linia JSON na zdarzenie). Każda karta przychodzi osobno,
// zaraz po pobraniu, więc wolne źródło nie wstrzymuje pozostałych.
export type TravelEvent =
  | { type: "place"; place: TravelPlace; date: string }
  | { type: "card"; card: TravelCard }
  | { type: "error"; error: string }
  | { type: "done" };

// Rekomendacja w trybie „Porównaj”: choice to A (pierwsze miasto) albo B (drugie), reason to uzasadnienie z danych.
export type TravelCompareResponse =
  | { ok: true; choice: "A" | "B"; reason: string }
  | { ok: false; error: string };

export type TravelSummaryResponse = { ok: true; summary: string } | { ok: false; error: string };
