// Limity agenta na jedno zadanie. W osobnym pliku bez importów serwerowych, żeby korzystał z niego też czat w przeglądarce.

// Jeden krok = jedno wywołanie modelu (np. wyszukanie, narzędzie albo odpowiedź).
export const MAX_AGENT_STEPS = 6;
// Wywołania narzędzi liczone osobno od kroków (model może wywołać kilka narzędzi w jednym kroku).
export const MAX_TOOL_CALLS = 16;
// Czas na całe zadanie, w milisekundach.
export const MAX_TASK_MS = 60_000;

// Powód zatrzymania agenta przez limit.
// "failure" = narzędzie zwróciło błąd, a model mimo to wywołał kolejne narzędzia (nie powtarzamy wywołań w kółko).
export type StopReason = "steps" | "tools" | "time" | "failure";

// Komunikaty pokazywane, gdy agent doszedł do limitu i nie zdążył odpowiedzieć.
export const STEP_LIMIT_MESSAGE = `Zatrzymałem się po ${MAX_AGENT_STEPS} krokach`;
export const STOP_MESSAGES: Record<StopReason, string> = {
  steps: STEP_LIMIT_MESSAGE,
  tools: `Zatrzymałem się po ${MAX_TOOL_CALLS} wywołaniach narzędzi`,
  time: `Zatrzymałem się po ${MAX_TASK_MS / 1000} sekundach`,
  failure: "Zatrzymałem się po błędzie narzędzia",
};
