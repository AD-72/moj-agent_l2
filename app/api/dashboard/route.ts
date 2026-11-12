import { buildTravelPanel } from "@/lib/travel";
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

  return Response.json(await buildTravelPanel(parsed.data.miasto, parsed.data.data));
}
