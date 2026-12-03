import "server-only";
import { generateText, isStepCount, Output } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { addUsage } from "@/lib/usage-context";
import type { z } from "zod";
import { MAX_AGENT_STEPS, MAX_TOOL_CALLS } from "@/lib/agent-limits";
import { classifyAnalysisError } from "@/lib/analysis";
import { createWebSearchTool } from "@/lib/model";
import type { Source } from "@/lib/mission-report-rules";
import type { MissionRunContext, MissionRunResult } from "@/lib/mission-types";
import { collectSources } from "@/lib/sources";

// Wspólne kroki misji, które szukają w internecie i układają wynik w ustalone pola (Raport, Porównanie…). Tylko serwer.
// Dwa kroki, bo wyszukiwanie (narzędzie serwerowe OpenRouter) i wynik w polach (structured output) nie muszą działać
// w jednym wywołaniu modelu:
// 1. researchWeb: agent szuka w internecie (limity kroków jak w czacie) i zapisuje notatki. Adresy stron zbiera SERWER
//    z wyników wyszukiwania (źródła zwrócone przez dostawcę).
// 2. writeStructured: osobne wywołanie modelu z wynikiem w polach, sprawdzanym na serwerze (schemat plus reguły misji),
//    z jedną poprawką przy błędzie.
// Całą misję ogranicza wspólny sygnał z endpointu (do minuty), a poniżej są limity etapów w jego obrębie.

const RESEARCH_MS = 40_000;
const WRITE_MS = 25_000;
// Tyle źródeł pokazujemy modelowi do wskazania (numerowana lista).
export const MAX_SOURCES_FOR_MODEL = 12;

// Powtarzalność: w AI SDK 5+ temperatura nie jest już domyślnie 0, więc bez jawnego ustawienia ten sam temat dawał za każdym
// razem inne sformułowania, wybory i rekomendacje. Ustawiamy temperaturę 0 i stałe ziarno. Część modeli (np. z rozumowaniem)
// nie przyjmuje tych ustawień, więc przy odmowie dostawcy powtarzamy wywołanie bez nich.
const DETERMINISTIC = { temperature: 0, seed: 1 } as const;

export type Failure = Extract<MissionRunResult, { ok: false }>;

export function failure(code: string, status: number, message: string): Failure {
  return { ok: false, status, error: { code, message } };
}

// Zamienia błąd SDK / dostawcy na komunikat po polsku (szczegóły idą tylko do logu serwera).
export function describeFailure(error: unknown, phase: "search" | "write"): Failure {
  const classified = classifyAnalysisError(error);
  if (phase === "search" && classified.code === "unsupported") {
    return failure(
      "unsupported",
      422,
      "Wyszukiwanie w internecie nie działa z ustawionym modelem. Silnik „native” działa tylko z modelami, które mają własną wyszukiwarkę (np. Gemini). Zmień OPENROUTER_MODEL w .env.local (i na Vercel).",
    );
  }
  if (classified.code === "timeout") {
    return failure(
      "timeout",
      504,
      phase === "search"
        ? "Wyszukiwanie trwało za długo (misja ma limit czasu). Spróbuj ponownie albo zawęź temat."
        : "Układanie wyniku trwało za długo (misja ma limit czasu). Spróbuj ponownie.",
    );
  }
  return failure(classified.code, classified.status, classified.message);
}

// Numerowana lista źródeł dla modelu: tytuł i domena (pełne adresy model nie jest potrzebny, bo linki buduje serwer).
export function numberedSources(sources: Source[]): string {
  return sources.map((source, i) => `${i + 1}. ${source.title} (${new URL(source.url).hostname})`).join("\n");
}

// Etap 1: wyszukiwanie w internecie i notatki. `content` to wiadomość użytkownika (dane misji, już opisane jako dane).
export async function researchWeb(options: {
  label: string;
  instructions: string;
  content: string;
  ctx: MissionRunContext;
}): Promise<{ ok: true; notes: string; sources: Source[] } | Failure> {
  const startedAt = Date.now();
  const openrouter = createOpenRouter({ apiKey: options.ctx.apiKey });
  try {
    const research = await generateText({
      model: openrouter(options.ctx.model),
      instructions: options.instructions,
      messages: [{ role: "user", content: options.content }],
      tools: { webSearch: createWebSearchTool(openrouter, 5) },
      // Te same limity co w czacie: kroki modelu i wywołania narzędzi (czas ogranicza wspólny sygnał).
      stopWhen: [
        isStepCount(MAX_AGENT_STEPS),
        ({ steps }) => steps.reduce((sum, step) => sum + step.toolCalls.length, 0) >= MAX_TOOL_CALLS,
      ],
      abortSignal: AbortSignal.any([options.ctx.signal, AbortSignal.timeout(RESEARCH_MS)]),
      ...DETERMINISTIC,
    });
    // Użycie tokenów z AI SDK (usage) trafia do wiersza api_usage tego wywołania (lib/usage-context.ts).
    addUsage(research.usage);
    const notes = research.text.trim();
    // Źródła, które dostawca faktycznie zwrócił z wyszukiwania (ze wszystkich kroków). Tylko http/https, bez duplikatów.
    const returned = [...research.steps.flatMap((step) => step.sources), ...research.sources];
    // Stały porządek (po adresie), żeby te same strony dostawały te same numery niezależnie od kolejności zwrotu.
    const sources = collectSources(
      returned.filter((source) => source.sourceType === "url").map((source) => ({ type: "source-url", url: source.url, title: source.title })),
    ).sort((a, b) => a.url.localeCompare(b.url));
    // Do logu serwera (bez treści): ile stron zwróciło wyszukiwanie i jak długie są notatki. Przydaje się, gdy wynik
    // mówi, że wyszukiwanie nic nie zwróciło, a model faktycznie szukał.
    console.log(`Misja ${options.label}: wyszukiwanie: źródeł ${sources.length}, notatki ${notes.length} znaków, ${Date.now() - startedAt} ms`);
    return { ok: true, notes, sources };
  } catch (error) {
    console.error(`Misja ${options.label}: błąd wyszukiwania:`, error);
    return describeFailure(error, "search");
  }
}

// Etap 2: wynik w ustalonych polach. `check` zwraca listę problemów (pusta = wynik poprawny). Przy problemach model
// dostaje je jako uwagi i pisze wynik jeszcze raz (najwyżej dwie próby).
export async function writeStructured<T>(options: {
  label: string;
  instructions: string;
  schema: z.ZodType<T>;
  schemaName: string;
  schemaDescription: string;
  buildContent: (feedback?: string[]) => string;
  check: (data: T) => string[];
  ctx: MissionRunContext;
}): Promise<{ ok: true; data: T } | Failure> {
  const openrouter = createOpenRouter({ apiKey: options.ctx.apiKey });
  let feedback: string[] | undefined;
  let lastProblems: string[] = [];
  let deterministic = true;
  let attempt = 0;
  while (attempt < 2) {
    if (options.ctx.signal.aborted) return describeFailure(new DOMException("limit czasu", "TimeoutError"), "write");
    try {
      const written = await generateText({
        model: openrouter(options.ctx.model),
        instructions: options.instructions,
        messages: [{ role: "user", content: options.buildContent(feedback) }],
        output: Output.object({ schema: options.schema, name: options.schemaName, description: options.schemaDescription }),
        // Tylko dostawcy, którzy faktycznie obsługują response_format/json_schema (inaczej schemat mógłby zostać pominięty).
        providerOptions: { openrouter: { provider: { require_parameters: true } } },
        abortSignal: AbortSignal.any([options.ctx.signal, AbortSignal.timeout(WRITE_MS)]),
        ...(deterministic ? DETERMINISTIC : {}),
      });
      // Użycie tokenów z AI SDK (usage) trafia do wiersza api_usage tego wywołania (lib/usage-context.ts).
      addUsage(written.usage);
      if (written.finishReason === "length") {
        return failure("truncated", 502, "Odpowiedź modelu została ucięta, więc wynik jest niekompletny i nie został pokazany.");
      }
      const parsed = options.schema.safeParse(written.output);
      if (!parsed.success) {
        lastProblems = ["wynik niezgodny ze schematem pól"];
      } else {
        lastProblems = options.check(parsed.data);
        if (lastProblems.length === 0) return { ok: true, data: parsed.data };
      }
      feedback = lastProblems;
    } catch (error) {
      const failed = describeFailure(error, "write");
      // Dostawca nie przyjął temperatury albo ziarna (z wymaganym schematem nie znalazł żadnego pasującego): ponawiamy bez
      // nich, a ta próba nie liczy się do limitu dwóch.
      if (deterministic && failed.error.code === "unsupported") {
        console.log(`Misja ${options.label}: model nie przyjmuje temperatury i ziarna, powtarzam bez nich`);
        deterministic = false;
        continue;
      }
      console.error(`Misja ${options.label}: błąd układania wyniku:`, error);
      return failed;
    }
    attempt += 1;
  }
  console.error(`Misja ${options.label}: wynik nie przeszedł walidacji:`, lastProblems);
  return failure(
    "invalid_output",
    502,
    `Agent ułożył wynik niezgodny z wymaganiami (${lastProblems.slice(0, 2).join("; ")}). Wynik nie został pokazany. Spróbuj ponownie.`,
  );
}
