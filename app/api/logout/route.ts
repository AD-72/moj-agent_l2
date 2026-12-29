import { NextResponse } from "next/server";
import { GOOGLE_CALENDAR_COOKIE, googleCalendarCookieOptions } from "@/lib/google-calendar";
import { createServerSupabaseClient, isPublicSupabaseConfigured } from "@/lib/supabase/server";

function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  const host =
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return new Response("Niedozwolone żądanie.", {
      status: 403,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  if (isPublicSupabaseConfigured()) {
    try {
      const supabase = await createServerSupabaseClient();
      await supabase.auth.signOut();
    } catch (error) {
      console.error("Błąd podczas wylogowania z Supabase:", error);
    }
  }

  const response = NextResponse.json(
    { ok: true },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
      },
    },
  );
  response.cookies.set(GOOGLE_CALENDAR_COOKIE, "", googleCalendarCookieOptions(0));
  return response;
}
