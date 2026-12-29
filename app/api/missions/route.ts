import { generateText, isStepCount, Output } from "ai";
import { z } from "zod";
import { classifyAnalysisError, failureForFinishReason } from "@/lib/analysis";
import {
  clearSavedPriorityRules,
  extractSavedPriorityRules,
  savePriorityOverridesToProfile,
} from "@/lib/calendar-preferences";
import {
  isValidMissionId,
  listRecentMissionRuns,
  listRecentRunsForAllMissions,
  saveMissionRun,
} from "@/lib/mission-runs";
import {
  buildCalendarPlanInstructions,
  buildComparisonSearchInstructions,
  buildComparisonStructureInstructions,
  buildReportSearchInstructions,
  buildReportStructureInstructions,
  calendarPlanResultSchema,
  comparisonResultSchema,
  formatNumberedSources,
  MAX_AUDIENCE_LENGTH,
  MAX_CALENDAR_INPUT_LENGTH,
  MAX_COMPANY_NAME_LENGTH,
  MAX_COMPARISON_CRITERIA,
  MAX_REPORT_TOPIC_LENGTH,
  MAX_WEEK_FOCUS_LENGTH,
  MIN_COMPARISON_CRITERIA,
  parseCriteriaList,
  reportResultSchema,
  TASK_PRIORITIES,
  WEEKDAYS,
  type CalendarPlanMissionResponse,
  type CalendarPlanResultData,
  type ComparisonMissionResponse,
  type ComparisonResultData,
  type ConfirmedTaskPriority,
  type PriorityOverride,
  type ReportMissionResponse,
  type ReportResultData,
  type SavedPriorityRule,
  type TaskPriority,
} from "@/lib/missions";
import { createWebSearchTool, getChatModel } from "@/lib/model";
import { getProfile } from "@/lib/profile";
import { collectModelSources, type Source } from "@/lib/sources";
import {
  checkAndRecordApiUsage,
  extractTokenUsage,
  finalizeApiUsage,
} from "@/lib/security-store";
import { getAuthenticatedSupabaseContext } from "@/lib/supabase/server";

export const maxDuration = 60;

const reportRequestSchema = z.strictObject({
  missionId: z.literal("raport"),
  topic: z.string(),
});

const comparisonRequestSchema = z.strictObject({
  missionId: z.literal("porownanie"),
  company1: z.string(),
  company2: z.string(),
  company3: z.string(),
  criteria: z.string(),
  audience: z.string().optional(),
});

const priorityOverrideSchema = z.strictObject({
  dzien: z.enum(WEEKDAYS),
  tytul: z.string(),
  godzinaLubTermin: z.string().optional(),
  poprzedniPriorytet: z.enum(TASK_PRIORITIES),
  nowyPriorytet: z.enum(TASK_PRIORITIES),
});

const confirmedPrioritySchema = z.strictObject({
  dzien: z.enum(WEEKDAYS),
  tytul: z.string(),
  priorytet: z.enum(TASK_PRIORITIES),
});

const calendarPlanRequestSchema = z.strictObject({
  missionId: z.literal("plan-tygodnia"),
  calendarData: z.string(),
  weekFocus: z.string().optional(),
  priorityOverrides: z.array(priorityOverrideSchema).optional(),
  confirmedPriorities: z.array(confirmedPrioritySchema).optional(),
});

const missionRequestSchema = z.union([
  reportRequestSchema,
  comparisonRequestSchema,
  calendarPlanRequestSchema,
]);

const TASK_PRIORITY_RANK = { wysoki: 0, średni: 1, niski: 2 } as const;

function normalizeTaskLookupKey(day: string, title: string): string {
  return `${day.trim().toLowerCase()}::${title.trim().toLowerCase().replace(/\s+/g, " ")}`;
}

function normalizeCalendarPlanData(
  raw: CalendarPlanResultData,
  lockedPriorities?: Map<string, TaskPriority>,
): CalendarPlanResultData {
  if (raw.wymagaUzupelnienia) {
    return {
      wymagaUzupelnienia: true,
      komunikatBrakuDanych:
        raw.komunikatBrakuDanych?.trim() ||
        "Brakuje danych z kalendarza. Wklej wydarzenia z Kalendarza Google (dzień tygodnia, nazwa i opcjonalnie godzina) lub wczytaj plik .ics.",
      podsumowanieTygodnia: "",
      dniRobocze: [],
      doSprawdzeniaPrzezCzlowieka: [],
    };
  }

  const dniRobocze = WEEKDAYS.map((dzien) => {
    const matched = raw.dniRobocze.find(
      (entry) => entry.dzien.trim().toLowerCase() === dzien.toLowerCase(),
    );
    const zadania = (matched?.zadania ?? [])
      .map((task, idx) => {
        const cleanTitle = task.tytul.trim();
        const locked = lockedPriorities?.get(normalizeTaskLookupKey(dzien, cleanTitle));
        return {
          idx,
          tytul: cleanTitle,
          priorytet: locked ?? task.priorytet,
          godzinaLubTermin: normalizeCell(task.godzinaLubTermin),
          uzasadnieniePriorytetu: task.uzasadnieniePriorytetu.trim() || "brak danych",
          notatka: normalizeCell(task.notatka),
        };
      })
      .filter((task) => task.tytul.length > 0)
      .sort((a, b) => {
        const diff = TASK_PRIORITY_RANK[a.priorytet] - TASK_PRIORITY_RANK[b.priorytet];
        return diff !== 0 ? diff : a.idx - b.idx;
      })
      .map(({ tytul, priorytet, godzinaLubTermin, uzasadnieniePriorytetu, notatka }) => ({
        tytul,
        priorytet,
        godzinaLubTermin,
        uzasadnieniePriorytetu,
        notatka,
      }));

    return { dzien, zadania };
  });

  return {
    wymagaUzupelnienia: false,
    komunikatBrakuDanych: null,
    podsumowanieTygodnia: raw.podsumowanieTygodnia.trim(),
    dniRobocze,
    doSprawdzeniaPrzezCzlowieka: raw.doSprawdzeniaPrzezCzlowieka
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6),
  };
}

function unauthorizedResponse() {
  return Response.json(
    {
      ok: false,
      error: {
        code: "unauthorized",
        message: "Brak dostępu lub sesja wygasła. Zaloguj się ponownie.",
      },
    },
    { status: 401 },
  );
}

function badRequest(message: string) {
  return Response.json({ ok: false, error: { code: "bad_request", message } }, { status: 400 });
}

function extractAllSources(searchResult: {
  sources: ReadonlyArray<{ sourceType?: unknown; url?: unknown; title?: unknown }>;
  steps: ReadonlyArray<{
    sources: ReadonlyArray<{ sourceType?: unknown; url?: unknown; title?: unknown }>;
  }>;
}): Source[] {
  const combined = [
    ...searchResult.sources,
    ...searchResult.steps.flatMap((step) => step.sources),
  ];
  return collectModelSources(combined);
}

function normalizeCell(raw: string | undefined): string {
  const cleaned = (raw ?? "").trim();
  return cleaned.length > 0 ? cleaned : "brak danych";
}

function isMissingValue(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return (
    !lower ||
    lower === "brak danych" ||
    lower === "brak informacji" ||
    lower === "nie znaleziono" ||
    lower === "nie podano" ||
    lower === "b/d" ||
    lower === "n/a" ||
    lower === "-" ||
    lower === "—"
  );
}

function normalizeReportData(raw: ReportResultData, sourceCount: number): ReportResultData {
  const fakty = raw.fakty
    .map((item) => {
      const cleanedText = item.tresc.replace(/\s*\[\d+\]\s*$/g, "").trim();
      const validNum =
        sourceCount > 0 && item.numerZrodla >= 1 && item.numerZrodla <= sourceCount
          ? item.numerZrodla
          : sourceCount > 0
            ? 1
            : 0;
      return {
        tresc: cleanedText,
        numerZrodla: validNum,
      };
    })
    .filter((item) => item.tresc.length > 0 && item.numerZrodla >= 1)
    .slice(0, 6);

  return {
    podsumowanie: raw.podsumowanie.trim(),
    fakty,
    czegoNieUdaloSieUstalic: raw.czegoNieUdaloSieUstalic
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6),
    wnioski: raw.wnioski
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4),
  };
}

function normalizeComparisonData(
  raw: ComparisonResultData,
  companies: [string, string, string],
  criteria: string[],
): ComparisonResultData {
  const normalizedRows = criteria.map((criterion, idx) => {
    const matched =
      raw.wiersze.find(
        (r) => r.kryterium.trim().toLowerCase() === criterion.toLowerCase(),
      ) ?? raw.wiersze[idx];

    return {
      kryterium: criterion,
      wartosc1: normalizeCell(matched?.wartosc1),
      wartosc2: normalizeCell(matched?.wartosc2),
      wartosc3: normalizeCell(matched?.wartosc3),
    };
  });

  const totalCells = normalizedRows.length * 3;
  let missingCount = 0;
  for (const row of normalizedRows) {
    if (isMissingValue(row.wartosc1)) missingCount += 1;
    if (isMissingValue(row.wartosc2)) missingCount += 1;
    if (isMissingValue(row.wartosc3)) missingCount += 1;
  }

  const tooManyMissing = totalCells > 0 && missingCount / totalCells > 0.5;
  if (tooManyMissing || raw.brakPodstawDoRekomendacji) {
    return {
      wiersze: normalizedRows,
      brakPodstawDoRekomendacji: true,
      rekomendowanaFirma: null,
      uzasadnienieRekomendacji: tooManyMissing
        ? `Nie ma podstaw do rzetelnej rekomendacji: w tabeli brakuje danych w ${missingCount} z ${totalCells} komórek. Uzupełnij źródła lub zmień kryteria.`
        : raw.uzasadnienieRekomendacji.trim() ||
          "Nie ma wystarczających danych w źródłach, aby wskazać jedną firmę.",
    };
  }

  const validCompanies = new Map(companies.map((c) => [c.toLowerCase(), c]));
  const matchedCompany = raw.rekomendowanaFirma
    ? (validCompanies.get(raw.rekomendowanaFirma.trim().toLowerCase()) ??
      companies.find((c) =>
        raw.rekomendowanaFirma!.trim().toLowerCase().includes(c.toLowerCase()),
      ) ??
      null)
    : null;

  return {
    wiersze: normalizedRows,
    brakPodstawDoRekomendacji: matchedCompany === null,
    rekomendowanaFirma: matchedCompany,
    uzasadnienieRekomendacji: raw.uzasadnienieRekomendacji.trim(),
  };
}

export async function GET(req: Request) {
  // Sesja sprawdzana na serwerze PRZED odczytem z bazy.
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) return unauthorizedResponse();

  const missionParam = new URL(req.url).searchParams.get("mission");
  if (missionParam !== null) {
    if (!isValidMissionId(missionParam)) {
      return badRequest("Nieprawidłowy identyfikator misji.");
    }
    const runs = await listRecentMissionRuns(auth.supabase, missionParam);
    return Response.json(
      { ok: true, mission: missionParam, runs },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  }

  const runsByMission = await listRecentRunsForAllMissions(auth.supabase);
  return Response.json(
    { ok: true, runsByMission },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function DELETE(req: Request) {
  // Sesja sprawdzana na serwerze PRZED modyfikacją profilu.
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) return unauthorizedResponse();

  const scope = new URL(req.url).searchParams.get("scope");
  if (scope !== "priority-rules") {
    return badRequest("Nieprawidłowy zakres operacji usuwania.");
  }

  try {
    await clearSavedPriorityRules(auth.supabase);
    return Response.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  } catch (err) {
    console.error("Nie udało się wyczyścić zapamiętanych preferencji priorytetów:", err);
    return Response.json(
      {
        ok: false,
        error: {
          code: "db_error",
          message: "Nie udało się wyczyścić zapamiętanych preferencji priorytetów.",
        },
      },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  // Sesja sprawdzana na serwerze PRZED wywołaniem modelu lub wyszukiwarki.
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) return unauthorizedResponse();
  const { supabase } = auth;

  const limitCheck = await checkAndRecordApiUsage({
    userId: auth.user.id,
    userEmail: auth.user.email ?? null,
    endpoint: "/api/missions",
    model: process.env.OPENROUTER_MODEL ?? null,
  });
  if (!limitCheck.allowed) {
    return Response.json(
      { ok: false, error: { code: limitCheck.code, message: limitCheck.message } },
      { status: limitCheck.status },
    );
  }

  if (!process.env.OPENROUTER_API_KEY?.trim() || !process.env.OPENROUTER_MODEL?.trim()) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "config",
          message:
            "Brak konfiguracji: uzupełnij OPENROUTER_API_KEY i OPENROUTER_MODEL w pliku .env.local, a potem uruchom serwer ponownie.",
        },
      },
      { status: 500 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return badRequest("Nieprawidłowy JSON w żądaniu.");
  }

  const parsed = missionRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return badRequest("Nieprawidłowe dane formularza misji.");
  }

  const payload = parsed.data;
  const executedAt = new Date().toISOString();

  if (payload.missionId === "raport") {
    const topic = payload.topic.trim();
    if (!topic) return badRequest("Wpisz temat raportu.");
    if (topic.length > MAX_REPORT_TOPIC_LENGTH) {
      return badRequest(`Temat raportu jest za długi (maksymalnie ${MAX_REPORT_TOPIC_LENGTH} znaków).`);
    }

    const missionSignal = AbortSignal.any([req.signal, AbortSignal.timeout(55_000)]);
    const t0 = Date.now();
    try {
      // Krok 1: Wyszukiwanie w internecie
      const searchRes = await generateText({
        model: getChatModel(),
        instructions: buildReportSearchInstructions(),
        messages: [
          {
            role: "user",
            content: `Zbadaj w internecie temat: "${topic}". Zbierz konkretne fakty i liczby oraz wypisz, czego nie udało się ustalić.`,
          },
        ],
        tools: { webSearch: createWebSearchTool(3) },
        stopWhen: isStepCount(2),
        maxOutputTokens: 4096,
        abortSignal: missionSignal,
      });
      const step1Ms = Date.now() - t0;
      const step1Tokens = extractTokenUsage(searchRes.totalUsage);

      const sources = extractAllSources(searchRes);
      if (sources.length === 0) {
        await finalizeApiUsage(limitCheck.usageId, {
          model: process.env.OPENROUTER_MODEL ?? null,
          inputTokens: step1Tokens.inputTokens,
          outputTokens: step1Tokens.outputTokens,
        });
        console.info("Misja raport:", { step1Ms, step2Ms: 0, sources: 0 });
        return Response.json({
          ok: true,
          missionId: "raport",
          executedAt,
          topic,
          noSourcesFound: true,
          sources: [],
          data: {
            podsumowanie:
              "Wyszukiwanie w internecie nie zwróciło żadnych zweryfikowanych źródeł dla podanego tematu. Aby uniknąć wymyślania informacji, raport nie zawiera faktów ani linków. Spróbuj sformułować temat inaczej lub bardziej ogólnie.",
            fakty: [],
            czegoNieUdaloSieUstalic: [
              "Wyszukiwarka nie zwróciła stron źródłowych do weryfikacji faktów dla tego zapytania.",
            ],
            wnioski: [
              "Upewnij się, że temat jest precyzyjny i obejmuje publicznie dostępne informacje.",
            ],
          },
        });
      }

      // Krok 2: Ułożenie raportu w ustalonych polach z numerami źródeł
      const t1 = Date.now();
      const numberedSources = formatNumberedSources(sources);
      const structureRes = await generateText({
        model: getChatModel(),
        instructions: buildReportStructureInstructions(topic, numberedSources),
        messages: [
          {
            role: "user",
            content: `Notatki badawcze z wyszukiwania:\n\n${searchRes.text.slice(0, 5000)}`,
          },
        ],
        output: Output.object({
          schema: reportResultSchema,
          name: "mission_report",
          description:
            "Raport po polsku z sekcjami: podsumowanie, fakty (z numerem źródła), czegoNieUdaloSieUstalic, wnioski.",
        }),
        maxOutputTokens: 8192,
        providerOptions: { openrouter: { provider: { require_parameters: true } } },
        abortSignal: missionSignal,
      });
      const step2Ms = Date.now() - t1;
      const step2Tokens = extractTokenUsage(structureRes.totalUsage);
      await finalizeApiUsage(limitCheck.usageId, {
        model: structureRes.finalStep?.response?.modelId ?? process.env.OPENROUTER_MODEL ?? null,
        inputTokens: step1Tokens.inputTokens + step2Tokens.inputTokens,
        outputTokens: step1Tokens.outputTokens + step2Tokens.outputTokens,
      });
      console.info("Misja raport:", { step1Ms, step2Ms, sources: sources.length });

      const byFinish = failureForFinishReason(structureRes.finishReason);
      if (byFinish) {
        return Response.json(
          { ok: false, error: { code: byFinish.code, message: byFinish.message } },
          { status: byFinish.status },
        );
      }

      const checked = reportResultSchema.safeParse(structureRes.output);
      if (!checked.success) {
        return Response.json(
          {
            ok: false,
            error: {
              code: "invalid_output",
              message: "Model zwrócił raport niezgodny ze schematem pól. Spróbuj ponownie.",
            },
          },
          { status: 502 },
        );
      }

      const missionResponse: ReportMissionResponse = {
        ok: true,
        missionId: "raport",
        executedAt,
        topic,
        data: normalizeReportData(checked.data, sources.length),
        sources,
      };
      const savedRun = await saveMissionRun({
        supabase,
        mission: "raport",
        input: topic,
        result: missionResponse,
      });

      return Response.json({ ...missionResponse, savedRun });
    } catch (error) {
      console.error("Błąd misji raport (/api/missions):", error);
      const failure = classifyAnalysisError(error);
      return Response.json(
        { ok: false, error: { code: failure.code, message: failure.message } },
        { status: failure.status },
      );
    }
  }

  if (payload.missionId === "plan-tygodnia") {
    const calendarData = payload.calendarData.trim();
    if (calendarData.length > MAX_CALENDAR_INPUT_LENGTH) {
      return badRequest(
        `Wklejone dane z kalendarza są za długie (maksymalnie ${MAX_CALENDAR_INPUT_LENGTH} znaków).`,
      );
    }

    const weekFocus = payload.weekFocus?.trim() ? payload.weekFocus.trim() : null;
    if (weekFocus && weekFocus.length > MAX_WEEK_FOCUS_LENGTH) {
      return badRequest(
        `Opis priorytetu tygodnia jest za długi (maksymalnie ${MAX_WEEK_FOCUS_LENGTH} znaków).`,
      );
    }

    const rawOverrides = payload.priorityOverrides ?? [];
    const rawConfirmed = payload.confirmedPriorities ?? [];
    if (rawOverrides.length > 60 || rawConfirmed.length > 100) {
      return badRequest("Przekazano zbyt wiele ręcznych korekt priorytetów (maks. 60).");
    }

    const priorityOverrides: PriorityOverride[] = rawOverrides
      .map((item) => ({
        dzien: item.dzien,
        tytul: item.tytul.trim().slice(0, 160),
        godzinaLubTermin: item.godzinaLubTermin?.trim().slice(0, 80),
        poprzedniPriorytet: item.poprzedniPriorytet,
        nowyPriorytet: item.nowyPriorytet,
      }))
      .filter((item) => item.tytul.length > 0 && item.poprzedniPriorytet !== item.nowyPriorytet);

    const confirmedPriorities: ConfirmedTaskPriority[] = rawConfirmed
      .map((item) => ({
        dzien: item.dzien,
        tytul: item.tytul.trim().slice(0, 160),
        priorytet: item.priorytet,
      }))
      .filter((item) => item.tytul.length > 0);

    if (calendarData.length === 0) {
      return Response.json({
        ok: true,
        missionId: "plan-tygodnia",
        executedAt,
        weekFocus,
        data: {
          wymagaUzupelnienia: true,
          komunikatBrakuDanych:
            "Nie wkleiłeś jeszcze żadnych wydarzeń z kalendarza. Wklej listę wydarzeń z Kalendarza Google (dzień tygodnia, nazwa i opcjonalnie godzina) albo wczytaj plik .ics wyeksportowany z Google Calendar.",
          podsumowanieTygodnia: "",
          dniRobocze: [],
          doSprawdzeniaPrzezCzlowieka: [],
        },
      });
    }

    // Zapisujemy ewentualne korekty priorytetów do profilu użytkownika (RLS) i wczytujemy zapamiętane reguły.
    let savedPriorityRules: SavedPriorityRule[] = [];
    try {
      if (priorityOverrides.length > 0) {
        savedPriorityRules = await savePriorityOverridesToProfile(supabase, priorityOverrides);
      } else {
        const profile = await getProfile(supabase);
        savedPriorityRules = extractSavedPriorityRules(profile.preferences);
      }
    } catch (prefErr) {
      console.error("Nie udało się zapisać/odczytać preferencji priorytetów:", prefErr);
    }

    const lockedPriorities = new Map<string, TaskPriority>();
    for (const c of confirmedPriorities) {
      lockedPriorities.set(normalizeTaskLookupKey(c.dzien, c.tytul), c.priorytet);
    }
    for (const o of priorityOverrides) {
      lockedPriorities.set(normalizeTaskLookupKey(o.dzien, o.tytul), o.nowyPriorytet);
    }

    const t0 = Date.now();
    try {
      const planRes = await generateText({
        model: getChatModel(),
        instructions: buildCalendarPlanInstructions(weekFocus, {
          savedPriorityRules,
          priorityOverrides,
          confirmedPriorities,
        }),
        messages: [
          {
            role: "user",
            content: `Dane wejściowe z Kalendarza Google:\n\n${calendarData}`,
          },
        ],
        output: Output.object({
          schema: calendarPlanResultSchema,
          name: "mission_calendar_plan",
          description:
            "Uporządkowany priorytetami plan tygodnia (Poniedziałek–Piątek) z danych Kalendarza Google lub komunikat o braku danych.",
        }),
        maxOutputTokens: 16384,
        providerOptions: { openrouter: { provider: { require_parameters: true } } },
        abortSignal: AbortSignal.any([req.signal, AbortSignal.timeout(55_000)]),
      });
      console.info("Misja plan-tygodnia:", {
        durationMs: Date.now() - t0,
        inputChars: calendarData.length,
        finishReason: planRes.finishReason,
        learnedRules: savedPriorityRules.length,
        overridesApplied: priorityOverrides.length,
      });
      await finalizeApiUsage(limitCheck.usageId, {
        model: planRes.finalStep?.response?.modelId ?? process.env.OPENROUTER_MODEL ?? null,
        ...extractTokenUsage(planRes.totalUsage),
      });

      const byFinish = failureForFinishReason(planRes.finishReason);
      if (byFinish) {
        return Response.json(
          { ok: false, error: { code: byFinish.code, message: byFinish.message } },
          { status: byFinish.status },
        );
      }

      const checked = calendarPlanResultSchema.safeParse(planRes.output);
      if (!checked.success) {
        return Response.json(
          {
            ok: false,
            error: {
              code: "invalid_output",
              message: "Model zwrócił plan tygodnia niezgodny ze schematem pól. Spróbuj ponownie.",
            },
          },
          { status: 502 },
        );
      }

      const normalizedPlan = normalizeCalendarPlanData(
        checked.data,
        lockedPriorities.size > 0 ? lockedPriorities : undefined,
      );
      const missionResponse: CalendarPlanMissionResponse = {
        ok: true,
        missionId: "plan-tygodnia",
        executedAt,
        weekFocus,
        data: normalizedPlan,
      };
      const savedRun = normalizedPlan.wymagaUzupelnienia
        ? null
        : await saveMissionRun({
            supabase,
            mission: "plan-tygodnia",
            input: weekFocus ? `Priorytet: ${weekFocus}\n${calendarData}` : calendarData,
            result: missionResponse,
          });

      return Response.json({
        ...missionResponse,
        savedRun,
        learnedPriorityRules: savedPriorityRules,
        appliedOverridesCount: priorityOverrides.length,
      });
    } catch (error) {
      console.error("Błąd misji plan-tygodnia (/api/missions):", error);
      const failure = classifyAnalysisError(error);
      return Response.json(
        { ok: false, error: { code: failure.code, message: failure.message } },
        { status: failure.status },
      );
    }
  }

  // Misja: Porównanie trzech firm
  const companies: [string, string, string] = [
    payload.company1.trim(),
    payload.company2.trim(),
    payload.company3.trim(),
  ];
  if (companies.some((c) => !c)) {
    return badRequest("Wpisz nazwy wszystkich trzech firm lub produktów.");
  }
  if (companies.some((c) => c.length > MAX_COMPANY_NAME_LENGTH)) {
    return badRequest(`Nazwa firmy jest za długa (maksymalnie ${MAX_COMPANY_NAME_LENGTH} znaków).`);
  }

  const criteria = parseCriteriaList(payload.criteria);
  if (criteria.length < MIN_COMPARISON_CRITERIA || criteria.length > MAX_COMPARISON_CRITERIA) {
    return badRequest(
      `Podaj od ${MIN_COMPARISON_CRITERIA} do ${MAX_COMPARISON_CRITERIA} unikalnych kryteriów oddzielonych przecinkami.`,
    );
  }

  const audience = payload.audience?.trim() ? payload.audience.trim() : null;
  if (audience && audience.length > MAX_AUDIENCE_LENGTH) {
    return badRequest(
      `Opis „Dla kogo wybieramy” jest za długi (maksymalnie ${MAX_AUDIENCE_LENGTH} znaków).`,
    );
  }

  const missionSignal = AbortSignal.any([req.signal, AbortSignal.timeout(55_000)]);
  const t0 = Date.now();
  try {
    // Krok 1: Wyszukiwanie danych o trzech firmach według kryteriów
    const searchRes = await generateText({
      model: getChatModel(),
      instructions: buildComparisonSearchInstructions(companies, criteria, audience),
      messages: [
        {
          role: "user",
          content: `Porównaj w internecie: ${companies.join(", ")} według kryteriów: ${criteria.join(", ")}. Zapisz konkretne wartości albo „brak danych”.`,
        },
      ],
      tools: { webSearch: createWebSearchTool(3) },
      stopWhen: isStepCount(3),
      maxOutputTokens: 4096,
      abortSignal: missionSignal,
    });
    const step1Ms = Date.now() - t0;
    const step1Tokens = extractTokenUsage(searchRes.totalUsage);

    const sources = extractAllSources(searchRes);
    const numberedSources = formatNumberedSources(sources);

    // Krok 2: Ułożenie tabeli w ustalonych polach i warunkowej rekomendacji
    const t1 = Date.now();
    const structureRes = await generateText({
      model: getChatModel(),
      instructions: buildComparisonStructureInstructions(
        companies,
        criteria,
        audience,
        numberedSources,
      ),
      messages: [
        {
          role: "user",
          content: `Notatki badawcze z wyszukiwania:\n\n${searchRes.text.slice(0, 5000)}`,
        },
      ],
      output: Output.object({
        schema: comparisonResultSchema,
        name: "mission_comparison",
        description:
          "Porównanie trzech firm w tabeli (kryteria w wierszach, firmy w kolumnach) wraz z warunkową rekomendacją.",
      }),
      maxOutputTokens: 8192,
      providerOptions: { openrouter: { provider: { require_parameters: true } } },
      abortSignal: missionSignal,
    });
    const step2Ms = Date.now() - t1;
    const step2Tokens = extractTokenUsage(structureRes.totalUsage);
    await finalizeApiUsage(limitCheck.usageId, {
      model: structureRes.finalStep?.response?.modelId ?? process.env.OPENROUTER_MODEL ?? null,
      inputTokens: step1Tokens.inputTokens + step2Tokens.inputTokens,
      outputTokens: step1Tokens.outputTokens + step2Tokens.outputTokens,
    });
    console.info("Misja porownanie:", { step1Ms, step2Ms, sources: sources.length });

    const byFinish = failureForFinishReason(structureRes.finishReason);
    if (byFinish) {
      return Response.json(
        { ok: false, error: { code: byFinish.code, message: byFinish.message } },
        { status: byFinish.status },
      );
    }

    const checked = comparisonResultSchema.safeParse(structureRes.output);
    if (!checked.success) {
      return Response.json(
        {
          ok: false,
          error: {
            code: "invalid_output",
            message: "Model zwrócił porównanie niezgodne ze schematem tabeli. Spróbuj ponownie.",
          },
        },
        { status: 502 },
      );
    }

    const missionResponse: ComparisonMissionResponse = {
      ok: true,
      missionId: "porownanie",
      executedAt,
      companies,
      criteria,
      audience,
      data: normalizeComparisonData(checked.data, companies, criteria),
      sources,
    };
    const comparisonInput = `${companies.join(" / ")} | Kryteria: ${criteria.join(", ")}${
      audience ? ` | Dla kogo: ${audience}` : ""
    }`;
    const savedRun = await saveMissionRun({
      supabase,
      mission: "porownanie",
      input: comparisonInput,
      result: missionResponse,
    });

    return Response.json({ ...missionResponse, savedRun });
  } catch (error) {
    console.error("Błąd misji porownanie (/api/missions):", error);
    const failure = classifyAnalysisError(error);
    return Response.json(
      { ok: false, error: { code: failure.code, message: failure.message } },
      { status: failure.status },
    );
  }
}
