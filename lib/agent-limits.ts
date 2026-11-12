// Limit kroków agenta (jeden krok = jedno wywołanie modelu, np. wyszukanie, narzędzie albo odpowiedź).
// W osobnym pliku bez importów serwerowych, żeby korzystał z niego też czat w przeglądarce.
export const MAX_AGENT_STEPS = 6;

// Komunikat pokazywany, gdy agent doszedł do limitu i nie zdążył odpowiedzieć.
export const STEP_LIMIT_MESSAGE = `Zatrzymałem się po ${MAX_AGENT_STEPS} krokach`;
