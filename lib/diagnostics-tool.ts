import { tool } from "ai";
import { z } from "zod";

// Narzędzie „diagnostyka”: zwraca nazwę modelu, listę narzędzi, limit kroków
// oraz stan zmiennych środowiskowych (WYŁĄCZNIE tak/nie — nigdy wartości sekretów).
const REQUIRED_ENV_VARS = [
  "OPENROUTER_API_KEY",
  "OPENROUTER_MODEL",
  "OPENROUTER_EMBEDDING_MODEL",
  "CHAT_PASSWORD",
  "SESSION_SECRET",
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
] as const;

function formatRetrieved(date: Date): string {
  return (
    date.toLocaleString("pl-PL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Warsaw",
    }) + " (czas polski)"
  );
}

export function runDiagnostics({
  model,
  toolNames,
  maxSteps,
}: {
  model: string;
  toolNames: ReadonlyArray<string>;
  maxSteps: number;
}) {
  const zmienneSrodowiskowe: Record<string, "tak" | "nie"> = {};
  let allConfigured = true;

  for (const key of REQUIRED_ENV_VARS) {
    const isSet = Boolean(process.env[key]?.trim());
    zmienneSrodowiskowe[key] = isSet ? "tak" : "nie";
    if (!isSet) allConfigured = false;
  }

  return {
    ok: true as const,
    model,
    dostepneNarzedzia: [...toolNames],
    liczbaNarzedzi: toolNames.length,
    limitKrokow: maxSteps,
    zmienneSrodowiskowe,
    gotowyDoPracy: allConfigured,
    pobrano: formatRetrieved(new Date()),
  };
}

export function createDiagnosticsTool(options: {
  model: string;
  toolNames: ReadonlyArray<string>;
  maxSteps: number;
}) {
  return tool({
    description:
      "Uruchamia diagnostykę agenta: zwraca nazwę modelu, listę dostępnych narzędzi, limit kroków " +
      "oraz informację tak/nie o wymaganych zmiennych środowiskowych (nigdy ich wartości). " +
      "Użyj, gdy użytkownik prosi o diagnostykę, stan konfiguracji lub sprawdzenie gotowości agenta.",
    inputSchema: z.object({}),
    execute: async () => runDiagnostics(options),
  });
}
