import { z } from "zod";
import { getAuthContext } from "@/lib/auth";
import { withUsage } from "@/lib/usage-context";
import { checkAndRecordUsage } from "@/lib/usage-limit";
import { runTriage } from "@/lib/email-triage";
import { MAX_EMAILS, MAX_TOTAL_LENGTH, splitEmails } from "@/lib/email-triage-shared";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

// Do 10 maili, każdy osobnym wywołaniem modelu (po kilka naraz), więc zadanie może potrwać dłużej niż zwykłe zapytanie.
export const maxDuration = 90;

// Strict: dokładnie jedno pole „tekst”. Instrukcja, schemat i uprawnienia agenta są ustawiane na serwerze.
const requestSchema = z.strictObject({ tekst: z.string() });

// Sortowanie maili (strona /email-triage). Wynik to wyłącznie tekst do przeczytania: endpoint niczego nie wysyła.
export async function POST(req: Request) {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed odczytem treści i wywołaniem modelu.
  // Zwraca też klienta bazy zalogowanej osoby: z niego korzysta wyszukiwanie w jej bazie wiedzy (RLS).
  const auth = await getAuthContext();
  if (!auth) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }

  // Limit wywołań na osobę (lib/usage-limit.ts): zaraz po sprawdzeniu logowania, przed walidacją. Odrzucona potem prośba też zużywa limit.
  const usage = await checkAndRecordUsage(auth.user, "/api/email-triage", process.env.OPENROUTER_MODEL);
  if (!usage.ok) return text(usage.message, usage.status);

  // Większe żądania odrzucamy bez czytania (do 4 bajtów na znak w UTF-8).
  if (Number(req.headers.get("content-length") ?? 0) > MAX_TOTAL_LENGTH * 4 + 1000) {
    return text("Wklejony tekst jest za duży.", 413);
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return text("Nieprawidłowe żądanie: treść nie jest poprawnym JSON-em.", 400);
  }
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) return text("Nieprawidłowe żądanie: wymagane jest dokładnie jedno pole tekst.", 400);
  if (parsed.data.tekst.length > MAX_TOTAL_LENGTH) {
    return text(`Wklejony tekst jest za długi (maksymalnie ${MAX_TOTAL_LENGTH} znaków).`, 400);
  }

  const mails = splitEmails(parsed.data.tekst);
  if (mails.length === 0) return text("Wklej przynajmniej jeden mail.", 400);
  if (mails.length > MAX_EMAILS) {
    return text(`Najwyżej ${MAX_EMAILS} maili naraz (wklejono ${mails.length}). Podziel tekst na mniejsze części.`, 400);
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  const model = process.env.OPENROUTER_MODEL;
  if (!apiKey || !model) {
    return text(
      "Brak konfiguracji: uzupełnij OPENROUTER_API_KEY i OPENROUTER_MODEL w pliku .env.local, a potem uruchom serwer ponownie.",
      500,
    );
  }

  // Karty wracają ułożone od najwyższego priorytetu, z podsumowaniem liczby maili w każdym priorytecie.
  // Tokeny ze wszystkich maili (AI SDK) uzupełniają jeden wiersz api_usage tego wywołania.
  const { items, summary } = await withUsage(usage, model, () => runTriage({ mails, db: auth.db, apiKey, model, signal: req.signal }));
  return Response.json({ ok: true, items, summary }, { headers: { "Cache-Control": "no-store" } });
}
