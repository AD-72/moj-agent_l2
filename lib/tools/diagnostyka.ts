import { tool } from "ai";
import { z } from "zod";
import { MAX_AGENT_STEPS } from "@/lib/agent-limits";
import { retrievedAt } from "@/lib/tools/common";

// Narzędzie „diagnostyka”: stan agenta. Zwraca nazwę modelu, listę dostępnych narzędzi, limit kroków
// i informację, czy wymagane zmienne środowiskowe są ustawione. O zmiennych mówi WYŁĄCZNIE „tak” lub „nie”:
// ich wartości (klucze API) nigdy nie opuszczają serwera.

const REQUIRED_ENV = ["OPENROUTER_API_KEY", "OPENROUTER_MODEL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"] as const;

export function checkEnv(env: Record<string, string | undefined> = process.env) {
  const result: Record<string, "tak" | "nie"> = {};
  for (const name of REQUIRED_ENV) {
    const value = env[name];
    result[name] = typeof value === "string" && value.trim().length > 0 ? "tak" : "nie";
  }
  return result;
}

export function createDiagnostykaTool(options: { model: string; toolNames: () => string[] }) {
  return tool({
    description:
      "Diagnostyka agenta: zwraca nazwę używanego modelu, listę dostępnych narzędzi, limit kroków oraz informację " +
      "(tylko tak lub nie), czy wymagane zmienne środowiskowe są ustawione. Użyj, gdy użytkownik pyta, jakiego modelu " +
      "używasz, jakie masz narzędzia, jaki jest limit kroków albo czy konfiguracja jest kompletna. " +
      "Nigdy nie ujawniasz wartości zmiennych środowiskowych, tylko to, czy są ustawione.",
    inputSchema: z.object({}),
    execute: async () => {
      const env = checkEnv();
      return {
        ok: true as const,
        model: options.model,
        narzedzia: options.toolNames(),
        limitKrokow: MAX_AGENT_STEPS,
        zmienneSrodowiskowe: env,
        konfiguracjaKompletna: Object.values(env).every((v) => v === "tak"),
        pobrano: retrievedAt(),
      };
    },
  });
}
