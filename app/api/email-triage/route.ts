import { generateText, Output } from "ai";
import { z } from "zod";
import { classifyAnalysisError, failureForFinishReason } from "@/lib/analysis";
import {
  buildTriageInstructions,
  buildTriageSummary,
  createTriageItemSchema,
  MAX_TRIAGE_EMAILS,
  MAX_TRIAGE_INPUT_LENGTH,
  sortTriageCards,
  splitEmails,
  TRIAGE_MODES,
  type TriageCard,
  type TriageMode,
} from "@/lib/email-triage";
import { searchKnowledgeBase } from "@/lib/knowledge";
import { getChatModel, isEmbeddingModelConfigured } from "@/lib/model";
import { getAuthenticatedSupabaseContext } from "@/lib/supabase/server";

export const maxDuration = 60;

const requestSchema = z.strictObject({
  text: z.string(),
  mode: z.enum(TRIAGE_MODES).default("general"),
});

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

function makePreview(rawEmail: string): string {
  const firstLines = rawEmail
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(" · ");
  if (!firstLines) return "Wiadomość bez treści";
  return firstLines.length > 140 ? `${firstLines.slice(0, 140)}…` : firstLines;
}

async function processSingleEmail(params: {
  emailText: string;
  originalIndex: number;
  mode: TriageMode;
  signal: AbortSignal;
  supabase: NonNullable<Awaited<ReturnType<typeof getAuthenticatedSupabaseContext>>>["supabase"];
}): Promise<TriageCard> {
  const { emailText, originalIndex, mode, signal, supabase } = params;

  try {
    let knowledgeBlock = "";
    const allowedTitles = new Set<string>();

    if (isEmbeddingModelConfigured()) {
      try {
        const rag = await searchKnowledgeBase(emailText.slice(0, 600), 3, supabase);
        if (rag.matches.length > 0) {
          knowledgeBlock = rag.matches
            .map(
              (chunk, idx) =>
                `[Fragment ${idx + 1} | Tytuł dokumentu: "${chunk.title}" | Podobieństwo: ${chunk.similarityPercent}%]\n${chunk.content}`,
            )
            .join("\n\n");
          for (const chunk of rag.matches) {
            allowedTitles.add(chunk.title);
          }
        }
      } catch (ragErr) {
        console.warn(`Triage: błąd RAG dla maila #${originalIndex + 1}:`, ragErr);
      }
    }

    const schema = createTriageItemSchema(mode);
    const result = await generateText({
      model: getChatModel(),
      instructions: buildTriageInstructions(mode, knowledgeBlock),
      messages: [
        {
          role: "user",
          content: `Przeanalizuj poniższą wiadomość e-mail i zwróć wynik w ustalonych polach:\n\n${emailText}`,
        },
      ],
      output: Output.object({
        schema,
        name: "email_triage_item",
        description:
          "Klasyfikacja wiadomości e-mail: nadawca, temat, kategoria, priorytet, uzasadnienie, szkic odpowiedzi i użyte źródła z bazy wiedzy.",
      }),
      providerOptions: { openrouter: { provider: { require_parameters: true } } },
      abortSignal: AbortSignal.any([signal, AbortSignal.timeout(35_000)]),
    });

    const byFinish = failureForFinishReason(result.finishReason);
    if (byFinish) {
      return {
        ok: false,
        originalIndex,
        preview: makePreview(emailText),
        error: byFinish.message,
      };
    }

    const parsed = schema.safeParse(result.output);
    if (!parsed.success) {
      return {
        ok: false,
        originalIndex,
        preview: makePreview(emailText),
        error: "Model zwrócił wynik niezgodny ze schematem pól. Spróbuj ponownie.",
      };
    }

    // Zostawiamy wyłącznie rzeczywiste tytuły dokumentów, które przyszły z bazy wiedzy dla tego maila.
    const verifiedSources: string[] = [];
    const seenSources = new Set<string>();
    for (const rawTitle of parsed.data.uzyteZrodla) {
      const cleaned = rawTitle.trim();
      if (cleaned && allowedTitles.has(cleaned) && !seenSources.has(cleaned)) {
        seenSources.add(cleaned);
        verifiedSources.push(cleaned);
      }
    }

    return {
      ok: true,
      originalIndex,
      data: {
        nadawca: parsed.data.nadawca.trim(),
        temat: parsed.data.temat.trim(),
        kategoria: parsed.data.kategoria,
        priorytet: parsed.data.priorytet,
        uzasadnieniePriorytetu: parsed.data.uzasadnieniePriorytetu.trim(),
        szkicOdpowiedzi: parsed.data.szkicOdpowiedzi.trim(),
        uzyteZrodla: verifiedSources,
      },
    };
  } catch (error) {
    console.error(`Triage: błąd dla maila #${originalIndex + 1}:`, error);
    return {
      ok: false,
      originalIndex,
      preview: makePreview(emailText),
      error: classifyAnalysisError(error).message,
    };
  }
}

export async function POST(req: Request) {
  // Sesja jest sprawdzana po stronie serwera PRZED dotknięciem bazy lub OpenRouter.
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) return unauthorizedResponse();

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
    return Response.json(
      { ok: false, error: { code: "bad_request", message: "Nieprawidłowy JSON w żądaniu." } },
      { status: 400 },
    );
  }

  const parsedBody = requestSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "bad_request",
          message: "Nieprawidłowe żądanie: podaj tekst maili i opcjonalnie tryb (general / pracownia).",
        },
      },
      { status: 400 },
    );
  }

  const { text, mode } = parsedBody.data;
  if (text.length > MAX_TRIAGE_INPUT_LENGTH) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "bad_request",
          message: `Wklejony tekst jest za długi (maksymalnie ${MAX_TRIAGE_INPUT_LENGTH} znaków).`,
        },
      },
      { status: 400 },
    );
  }

  const emails = splitEmails(text);
  if (emails.length === 0) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "bad_request",
          message: "Wklej przynajmniej jedną wiadomość e-mail do posortowania.",
        },
      },
      { status: 400 },
    );
  }

  if (emails.length > MAX_TRIAGE_EMAILS) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "bad_request",
          message: `Wykryto ${emails.length} wiadomości. Możesz posortować najwyżej ${MAX_TRIAGE_EMAILS} maili naraz.`,
        },
      },
      { status: 400 },
    );
  }

  const results = await Promise.all(
    emails.map((emailText, index) =>
      processSingleEmail({
        emailText,
        originalIndex: index,
        mode,
        signal: req.signal,
        supabase: auth.supabase,
      }),
    ),
  );

  const sorted = sortTriageCards(results, "priority");
  const summary = buildTriageSummary(sorted);

  return Response.json({
    ok: true,
    mode,
    summary,
    items: sorted,
  });
}
