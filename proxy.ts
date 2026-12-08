import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

// W Next.js 16 plik pośredniczący nazywa się proxy.ts (dawniej middleware.ts).
export async function proxy(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    // Pomijamy pliki statyczne i obrazy oraz publiczne zasoby marki (obraz podglądu linku, ikona, manifest): bez danych, a boty
    // udostępniania linków nie logują się. Dokładne nazwy, zakończone znakiem $.
    "/((?!_next/static|_next/image|favicon.ico|(?:opengraph-image|apple-icon|manifest\\.webmanifest)$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
