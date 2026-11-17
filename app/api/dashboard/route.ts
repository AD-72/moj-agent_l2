import { runTravelPanel } from "@/lib/travel";
import type { TravelEvent } from "@/lib/travel-types";
import { travelRequestSchema } from "@/lib/travel-summary";
import { hasValidSession } from "@/lib/session";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Panel podróży: pięć kart z danymi z publicznych API (bez modelu i bez klucza).
export async function POST(req: Request) {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed odczytem treści i pobraniem danych.
  if (!(await hasValidSession())) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return text("Nieprawidłowe żądanie: treść nie jest poprawnym JSON-em.", 400);
  }
  const parsed = travelRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return text("Nieprawidłowe żądanie: podaj miasto (do 80 znaków) i datę w formacie RRRR-MM-DD.", 400);
  }

  // Odpowiedź to strumień linii JSON (NDJSON): miejsce, potem każda karta osobno, zaraz po pobraniu.
  // Dzięki temu jedno wolne lub zepsute źródło nie wstrzymuje pozostałych czterech kart.
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: TravelEvent) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          // przeglądarka zamknęła połączenie: nikt nie czeka na dane
        }
      };
      try {
        await runTravelPanel(parsed.data.miasto, parsed.data.data, send);
      } catch (error) {
        console.error("Panel podróży:", error);
        send({ type: "error", error: "Nie udało się pobrać danych. Spróbuj ponownie za chwilę." });
      } finally {
        try {
          controller.close();
        } catch {
          // już zamknięty
        }
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
