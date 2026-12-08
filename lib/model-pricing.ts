// Ceny modeli do SZACUNKU kosztów w panelu administratora (/admin/dashboard). JEDNO miejsce do wpisania cen.
// Aplikacja nie zapisuje rzeczywistego kosztu wywołań (tabela api_usage ma tylko model i tokeny), więc koszt to szacunek:
// tokeny wejściowe i wyjściowe z api_usage razy cena modelu z tego pliku.
//
// Jak uzupełnić: dopisz model pod nazwą dokładnie taką, jaka jest w kolumnie api_usage.model (to nazwa z OPENROUTER_MODEL),
// a ceny za MILION tokenów w dolarach (USD) weź ze strony modelu w OpenRouter (openrouter.ai/models).
// Przykład (liczby tylko pokazują format, to NIE jest cennik):
//   "dostawca/nazwa-modelu": { inputPerMillion: 1.25, outputPerMillion: 10 },
// Modele bez ceny w tym pliku nie są wliczane do kosztu. Gdy nie ma ceny żadnego użytego modelu, panel pokazuje „brak danych”,
// a nie zero.

export type ModelPrice = { inputPerMillion: number; outputPerMillion: number };

export const PRICE_CURRENCY = "USD";

export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {};

export function priceFor(model: string | null | undefined, prices: Readonly<Record<string, ModelPrice>> = MODEL_PRICES): ModelPrice | null {
  if (!model) return null;
  const found = Object.prototype.hasOwnProperty.call(prices, model) ? prices[model] : undefined;
  if (!found) return null;
  return Number.isFinite(found.inputPerMillion) && Number.isFinite(found.outputPerMillion) && found.inputPerMillion >= 0 && found.outputPerMillion >= 0
    ? found
    : null;
}
