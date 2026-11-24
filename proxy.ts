import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

// W Next.js 16 plik pośredniczący nazywa się proxy.ts (dawniej middleware.ts).
export async function proxy(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    // Pomijamy pliki statyczne i obrazy.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
