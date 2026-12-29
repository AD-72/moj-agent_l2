import { generateText } from "ai";

export const maxDuration = 60;
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { z } from "zod";
import {
  checkAndRecordApiUsage,
  extractTokenUsage,
  finalizeApiUsage,
} from "@/lib/security-store";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { fetchCityDashboard, type CityDashboardData } from "@/lib/travel-dashboard";

const SUMMARY_TIMEOUT_MS = 30_000;

const dashboardRequestSchema = z.strictObject({
  city: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  compareCity: z.string().optional(),
});

function formatCityForPrompt(data: CityDashboardData): string {
  const lines = data.cards.map((card) => {
    if (card.status === "ok") {
      return `- ${card.title}: OK | ${card.value ?? ""} (${card.details ?? ""})`;
    }
    return `- ${card.title}: BRAK DANYCH`;
  });
  return `Miasto: ${data.resolvedPlace}\n${lines.join("\n")}`;
}

export async function POST(req: Request) {
  // Sesja sprawdzana po stronie serwera PRZED jakimkolwiek wywołaniem zewnętrznego API lub modelu.
  const user = await getAuthenticatedUser();
  if (!user) {
    return Response.json(
      { ok: false, error: { message: "Brak dostępu lub sesja wygasła. Zaloguj się ponownie." } },
      { status: 401 },
    );
  }

  const limitCheck = await checkAndRecordApiUsage({
    userId: user.id,
    userEmail: user.email ?? null,
    endpoint: "/api/dashboard",
    model: process.env.OPENROUTER_MODEL ?? null,
  });
  if (!limitCheck.allowed) {
    return Response.json(
      { ok: false, error: { code: limitCheck.code, message: limitCheck.message } },
      { status: limitCheck.status },
    );
  }

  let parsedBody: z.infer<typeof dashboardRequestSchema>;
  try {
    parsedBody = dashboardRequestSchema.parse(await req.json());
  } catch {
    return Response.json(
      { ok: false, error: { message: "Podaj nazwę miasta i poprawną datę (RRRR-MM-DD)." } },
      { status: 400 },
    );
  }

  const city = parsedBody.city.trim();
  const compareCity = parsedBody.compareCity?.trim() || undefined;
  if (!city || city.length > 80) {
    return Response.json(
      { ok: false, error: { message: "Podaj nazwę miasta docelowego (do 80 znaków)." } },
      { status: 400 },
    );
  }
  if (compareCity && compareCity.length > 80) {
    return Response.json(
      { ok: false, error: { message: "Nazwa drugiego miasta jest za długa (maks. 80 znaków)." } },
      { status: 400 },
    );
  }

  const [primary, comparison] = await Promise.all([
    fetchCityDashboard(city, parsedBody.date),
    compareCity ? fetchCityDashboard(compareCity, parsedBody.date) : Promise.resolve(null),
  ]);

  const apiKey = process.env.OPENROUTER_API_KEY;
  const model = process.env.OPENROUTER_MODEL;
  let summary: string | null = null;
  let summaryError: string | null = null;

  if (!apiKey || !model) {
    summaryError = "Brak konfiguracji modelu (OPENROUTER_API_KEY / OPENROUTER_MODEL).";
  } else {
    try {
      const openrouter = createOpenRouter({ apiKey });
      const instructions = comparison
        ? "Jesteś asystentem podróży. Napisz po polsku krótkie porównanie (3–4 zdania) na podstawie wyłącznie poniższych danych z kart. " +
          "Poleć jedno z dwóch miast na wskazany termin i uzasadnij to konkretnymi danymi z kart. " +
          "Jeśli w którejś karcie jest BRAK DANYCH, wymień wprost, którego źródła zabrakło — nigdy nie zmyślaj brakujących danych."
        : "Jesteś asystentem podróży. Napisz po polsku krótkie podsumowanie (2–3 zdania): co spakować i na co uważać w podróży, " +
          "opierając się wyłącznie na poniższych danych z kart. " +
          "Jeśli w którejś karcie jest BRAK DANYCH, powiedz wprost, którego źródła zabrakło — nigdy nie zmyślaj brakujących danych.";

      const prompt = comparison
        ? `Termin podróży: ${parsedBody.date}\n\n${formatCityForPrompt(primary)}\n\n${formatCityForPrompt(comparison)}`
        : `Termin podróży: ${parsedBody.date}\n\n${formatCityForPrompt(primary)}`;

      const aiResult = await generateText({
        model: openrouter(model),
        instructions,
        messages: [{ role: "user", content: prompt }],
        abortSignal: AbortSignal.timeout(SUMMARY_TIMEOUT_MS),
      });
      await finalizeApiUsage(limitCheck.usageId, {
        model: aiResult.finalStep?.response?.modelId ?? model,
        ...extractTokenUsage(aiResult.totalUsage),
      });
      summary = aiResult.text.trim() || null;
    } catch (error) {
      console.error("Błąd podsumowania /api/dashboard:", error);
      summaryError = "Nie udało się wygenerować podsumowania agenta.";
    }
  }

  return Response.json({
    ok: true,
    date: parsedBody.date,
    primary,
    comparison,
    summary,
    summaryError,
  });
}
