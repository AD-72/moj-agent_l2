import { z } from "zod";

export const maxDuration = 60;
import { isAdminEmail } from "@/lib/admin";
import {
  DuplicateDocumentError,
  importKnowledgeDocument,
  KnowledgeImportError,
  deleteDocument,
  findDocumentIdsByTitle,
  listDocuments,
} from "@/lib/knowledge";
import {
  MAX_KNOWLEDGE_CONTENT_LENGTH,
  MAX_KNOWLEDGE_TITLE_LENGTH,
} from "@/lib/knowledge-chunking";
import { getEmbeddingModelName, isEmbeddingModelConfigured } from "@/lib/model";
import { validateKnowledgeDocument } from "@/lib/security-rules";
import {
  checkAndRecordApiUsage,
  finalizeApiUsage,
  logSecurityEvent,
} from "@/lib/security-store";
import { getAuthenticatedSupabaseContext, isPublicSupabaseConfigured } from "@/lib/supabase/server";

const importRequestSchema = z.strictObject({
  title: z.string().trim().min(1).max(MAX_KNOWLEDGE_TITLE_LENGTH),
  content: z.string().trim().min(1).max(MAX_KNOWLEDGE_CONTENT_LENGTH),
  chunkingMode: z.enum(["paragraphs", "fixed"]).default("paragraphs"),
  replaceExisting: z.boolean().default(false),
});

const deleteRequestSchema = z.strictObject({
  id: z.number().int().positive(),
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

function forbiddenResponse() {
  return Response.json(
    {
      ok: false,
      error: {
        code: "forbidden",
        message: "Brak dostępu. Zarządzanie bazą wiedzy jest dostępne wyłącznie dla administratora.",
      },
    },
    { status: 403 },
  );
}

export async function GET() {
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) return unauthorizedResponse();
  if (!isAdminEmail(auth.user.email)) {
    await logSecurityEvent({
      userId: auth.user.id,
      userEmail: auth.user.email ?? null,
      kind: "brak dostępu",
      reason: "Próba wywołania GET /api/knowledge bez uprawnień administratora",
    });
    return forbiddenResponse();
  }

  if (!isPublicSupabaseConfigured()) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "config",
          message:
            "Brak konfiguracji Supabase: ustaw NEXT_PUBLIC_SUPABASE_URL i NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY w .env.local.",
        },
      },
      { status: 500 },
    );
  }

  try {
    const documents = await listDocuments(auth.supabase);
    return Response.json({ ok: true, documents });
  } catch (error) {
    console.error("Błąd odczytu bazy wiedzy (/api/knowledge):", error);
    return Response.json(
      {
        ok: false,
        error: { code: "db_error", message: "Nie udało się pobrać listy dokumentów z Supabase." },
      },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request) {
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) return unauthorizedResponse();
  if (!isAdminEmail(auth.user.email)) {
    await logSecurityEvent({
      userId: auth.user.id,
      userEmail: auth.user.email ?? null,
      kind: "brak dostępu",
      reason: "Próba wywołania DELETE /api/knowledge bez uprawnień administratora",
    });
    return forbiddenResponse();
  }

  if (!isPublicSupabaseConfigured()) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "config",
          message:
            "Brak konfiguracji Supabase: ustaw NEXT_PUBLIC_SUPABASE_URL i NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY w .env.local.",
        },
      },
      { status: 500 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(
      { ok: false, error: { code: "bad_request", message: "Nieprawidłowy JSON w żądaniu." } },
      { status: 400 },
    );
  }

  const parsed = deleteRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: { code: "bad_request", message: "Podaj poprawne id dokumentu." } },
      { status: 400 },
    );
  }

  try {
    const deleted = await deleteDocument(parsed.data.id, auth.supabase);
    if (!deleted) {
      return Response.json(
        { ok: false, error: { code: "not_found", message: "Nie znaleziono dokumentu do usunięcia." } },
        { status: 404 },
      );
    }
    return Response.json({ ok: true, id: parsed.data.id });
  } catch (error) {
    console.error("Błąd usuwania dokumentu (/api/knowledge):", error);
    return Response.json(
      {
        ok: false,
        error: { code: "db_error", message: "Nie udało się usunąć dokumentu z bazy." },
      },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) return unauthorizedResponse();
  if (!isAdminEmail(auth.user.email)) {
    await logSecurityEvent({
      userId: auth.user.id,
      userEmail: auth.user.email ?? null,
      kind: "brak dostępu",
      reason: "Próba wywołania POST /api/knowledge bez uprawnień administratora",
    });
    return forbiddenResponse();
  }
  const { supabase } = auth;

  const modelName = isEmbeddingModelConfigured() ? getEmbeddingModelName() : null;
  const limitCheck = await checkAndRecordApiUsage({
    userId: auth.user.id,
    userEmail: auth.user.email ?? null,
    endpoint: "/api/knowledge",
    model: modelName,
  });
  if (!limitCheck.allowed) {
    return Response.json(
      { ok: false, error: { code: limitCheck.code, message: limitCheck.message } },
      { status: limitCheck.status },
    );
  }

  if (!isPublicSupabaseConfigured() || !isEmbeddingModelConfigured()) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "config",
          message:
            "Brak konfiguracji: sprawdź NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, OPENROUTER_API_KEY oraz OPENROUTER_EMBEDDING_MODEL w .env.local i uruchom serwer ponownie.",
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

  const parsed = importRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "bad_request",
          message: `Uzupełnij tytuł (1–${MAX_KNOWLEDGE_TITLE_LENGTH} znaków) oraz treść (1–${MAX_KNOWLEDGE_CONTENT_LENGTH} znaków).`,
        },
      },
      { status: 400 },
    );
  }

  const { title, content, chunkingMode, replaceExisting } = parsed.data;

  const docValidation = validateKnowledgeDocument(title, content);
  if (!docValidation.ok) {
    await logSecurityEvent({
      userId: auth.user.id,
      userEmail: auth.user.email ?? null,
      kind: "odrzucony dokument",
      reason: docValidation.reason,
    });
    return Response.json(
      {
        ok: false,
        error: {
          code: "blocked_document",
          message: docValidation.userMessage,
        },
      },
      { status: 400 },
    );
  }

  try {
    const duplicateIds = await findDocumentIdsByTitle(title, supabase);
    if (duplicateIds.length > 0 && !replaceExisting) {
      return Response.json(
        {
          ok: false,
          code: "duplicate_title",
          error: {
            message: `Dokument „${title}” już jest w bazie wiedzy. Potwierdź, aby zastąpić poprzednią wersję.`,
          },
        },
        { status: 409 },
      );
    }
  } catch (error) {
    console.error("Błąd sprawdzania duplikatów (/api/knowledge):", error);
    return Response.json(
      {
        ok: false,
        error: { code: "db_error", message: "Nie udało się sprawdzić istniejących dokumentów w bazie." },
      },
      { status: 500 },
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
      };

      try {
        const result = await importKnowledgeDocument(
          {
            title,
            content,
            chunkingMode,
            replaceExisting,
            onStage: (stage) => send({ type: "stage", stage }),
          },
          supabase,
        );
        await finalizeApiUsage(limitCheck.usageId, {
          model: modelName,
          inputTokens: result.embeddingTokens,
          outputTokens: 0,
        });
        const documents = await listDocuments(supabase);
        send({ type: "done", result, documents });
      } catch (error) {
        if (error instanceof KnowledgeImportError) {
          send({
            type: "error",
            failedStage: error.stage,
            message: error.message,
            hint: error.hint,
          });
        } else if (error instanceof DuplicateDocumentError) {
          send({
            type: "error",
            failedStage: "dzielenie",
            message: error.message,
            hint: "Potwierdź zastąpienie dokumentu lub zmień tytuł.",
          });
        } else {
          send({
            type: "error",
            failedStage: "zapis",
            message: error instanceof Error ? error.message : "Nie udało się zapisać dokumentu.",
            hint: "Sprawdź logi terminala i połączenie z Supabase.",
          });
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
