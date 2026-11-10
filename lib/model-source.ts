// Skąd pochodzi pokazywany identyfikator modelu (bez importów serwerowych, używane też w przeglądarce).
// - "api": pole "model" z odpowiedzi API,
// - "generation": potwierdzone zapytaniem do OpenRouter o daną generację (po X-Generation-Id),
// - "requested": API nie podało modelu, pokazujemy model, o który poprosiliśmy.
export type ModelSource = "api" | "generation" | "requested";

export function isModelSource(value: unknown): value is ModelSource {
  return value === "api" || value === "generation" || value === "requested";
}

// Dopisek pod identyfikatorem modelu. Przy "requested" mówi wprost, że to nie jest potwierdzenie z API.
export function modelSourceLabel(source: ModelSource | undefined): string {
  if (source === "api") return " (z odpowiedzi API)";
  if (source === "generation") return " (potwierdzone przez API OpenRouter)";
  if (source === "requested") return " (zażądany; API nie potwierdziło użytego modelu)";
  return "";
}
