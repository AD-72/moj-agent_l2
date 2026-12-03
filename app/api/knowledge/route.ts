import { z } from "zod";
import { MAX_CONTENT_LENGTH, MAX_TITLE_LENGTH, validateDocument } from "@/lib/knowledge-content";
import { addDocument, listDocuments } from "@/lib/knowledge-store";
import type { ImportEvent } from "@/lib/knowledge-types";
import { ADMIN_ONLY_TEXT, isAdmin } from "@/lib/admin";
import { getAuthContext } from "@/lib/auth";
import { withUsage } from "@/lib/usage-context";
import { checkAndRecordUsage } from "@/lib/usage-limit";
import { checkDocumentText } from "@/lib/input-guard";
import { logSecurityEvent } from "@/lib/security-log";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Import liczy embeddingi (zapytanie do OpenRouter), więc może trwać dłużej niż zwykły zapis.
export const maxDuration = 60;

// Najwyżej 20 000 znaków treści (do 4 bajtów na znak w UTF-8) i tytuł: większe żądania odrzucamy bez czytania.
const MAX_BODY_BYTES = (MAX_CONTENT_LENGTH + MAX_TITLE_LENGTH) * 4 + 1000;

// Strict: żadnych dodatkowych pól (np. „embedding”, „document_id”). zastap = użytkownik potwierdził zastąpienie
// poprzedniej wersji dokumentu o tym samym tytule.
// podzial: sposób dzielenia tekstu („akapity” domyślnie albo „kawalki”: stałe kawałki 300 znaków z zakładką 50).
const requestSchema = z.strictObject({
  tytul: z.string(),
  tresc: z.string(),
  zastap: z.boolean().optional(),
  podzial: z.enum(["akapity", "kawalki"]).optional(),
});

const noStore = { "Cache-Control": "no-store" };

// Lista dokumentów w bazie wiedzy: tytuł (nazwa źródła), data dodania (wersja) i liczba fragmentów.
export async function GET() {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed dotknięciem bazy.
  const auth = await getAuthContext();
  if (!auth) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }
  // Dokumenty zarządza tylko administrator (ADMIN_EMAILS): sprawdza to serwer na podstawie zweryfikowanej sesji.
  if (!isAdmin(auth.user)) {
    await logSecurityEvent(auth.user, "brak dostępu", "GET /api/knowledge bez uprawnień administratora");
    return text(ADMIN_ONLY_TEXT, 403);
  }
  try {
    return Response.json({ enabled: true, documents: await listDocuments(auth.db) }, { headers: noStore });
  } catch (error) {
    console.error("Błąd odczytu listy dokumentów:", error);
    return text("Nie udało się wczytać listy dokumentów. Spróbuj ponownie za chwilę.", 502);
  }
}

// Dodanie dokumentu do bazy wiedzy (strona /upload): podział na fragmenty, embeddingi (embedMany) i zapis w bazie.
// Odpowiedź to strumień linii JSON (NDJSON): kolejne etapy, a na końcu wynik (done), pytanie o zastąpienie (exists)
// albo błąd z etapem i podpowiedzią (error). Przy każdym imporcie uzupełniane są też embeddingi starszych fragmentów.
export async function POST(req: Request) {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed odczytem treści i dotknięciem bazy.
  const auth = await getAuthContext();
  if (!auth) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }
  // Dokumenty zarządza tylko administrator (ADMIN_EMAILS): sprawdza to serwer na podstawie zweryfikowanej sesji.
  if (!isAdmin(auth.user)) {
    await logSecurityEvent(auth.user, "brak dostępu", "POST /api/knowledge bez uprawnień administratora");
    return text(ADMIN_ONLY_TEXT, 403);
  }

  // Limit wywołań na osobę (lib/usage-limit.ts): zaraz po sprawdzeniu logowania, przed walidacją. Odrzucona potem prośba też zużywa limit.
  const usage = await checkAndRecordUsage(auth.user, "/api/knowledge", process.env.OPENROUTER_EMBEDDING_MODEL);
  if (!usage.ok) return text(usage.message, usage.status);

  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return text("Żądanie jest za duże.", 413);

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return text("Nieprawidłowe żądanie: treść nie jest poprawnym JSON-em.", 400);
  }
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) return text("Nieprawidłowe żądanie: podaj tytuł i treść dokumentu (oraz ewentualnie zastap).", 400);

  const problem = validateDocument(parsed.data.tytul, parsed.data.tresc);
  if (problem) return text(problem, 400);

  // Dokument ze zwrotem manipulacji albo z poleceniem do asystenta AI nie jest zapisywany (lib/input-guard-phrases.ts).
  const guard = checkDocumentText(parsed.data.tytul, parsed.data.tresc);
  if (!guard.ok) {
    // Zdarzenie bezpieczeństwa: tylko powód (kategoria), bez treści dokumentu.
    await logSecurityEvent(auth.user, "odrzucony dokument", guard.reason);
    return text(guard.message, 400);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ImportEvent) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          // przeglądarka zamknęła połączenie: nikt nie czeka na odpowiedź
        }
      };
      try {
        // Tokeny embeddingów (AI SDK) uzupełniają wiersz api_usage tego wywołania, zanim odpowiedź zostanie zamknięta.
        const result = await withUsage(usage, process.env.OPENROUTER_EMBEDDING_MODEL, () =>
          addDocument(
          auth.db,
          {
            title: parsed.data.tytul,
            content: parsed.data.tresc,
            replace: parsed.data.zastap === true,
            split: parsed.data.podzial === "kawalki" ? "fixed" : "paragraphs",
          },
          (info) => send({ type: "stage", stage: info.stage, fragmenty: info.chunks }),
        ));
        if (result.ok) {
          send({ type: "done", tytul: result.title, fragmenty: result.chunks, uzupelnione: result.backfilled, zastapiono: result.replaced });
        } else if (result.exists) {
          send({
            type: "exists",
            tytul: result.title,
            wersje: result.existing.map((version) => ({ dodano: version.createdAt, fragmenty: version.chunkCount })),
          });
        } else {
          send({ type: "error", etap: result.stage, blad: result.error, wskazowka: result.hint });
        }
      } catch (error) {
        console.error("Nieoczekiwany błąd importu dokumentu:", error);
        send({
          type: "error",
          etap: "Nieoczekiwany błąd",
          blad: "Import zatrzymał się z nieoczekiwanego powodu. Dokument nie został zapisany.",
          wskazowka: "Spróbuj ponownie za chwilę. Jeśli się powtarza, sprawdź logi serwera.",
        });
      } finally {
        try {
          controller.close();
        } catch {
          // już zamknięty
        }
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
