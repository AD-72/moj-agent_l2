import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  decodeGoogleCalendarCookie,
  fetchGoogleCalendarEvents,
  GOOGLE_CALENDAR_COOKIE,
  googleCalendarCookieOptions,
  type CalendarWeekChoice,
} from "@/lib/google-calendar";
import { getAuthenticatedUser } from "@/lib/supabase/server";

export const maxDuration = 30;

function jsonNoStore(payload: unknown, status: number): NextResponse {
  return NextResponse.json(payload, {
    status,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      Pragma: "no-cache",
    },
  });
}

function clearCalendarCookie(response: NextResponse): NextResponse {
  response.cookies.set(GOOGLE_CALENDAR_COOKIE, "", googleCalendarCookieOptions(0));
  return response;
}

export async function GET(req: Request) {
  // 1. Zawsze najpierw weryfikujemy sesję użytkownika na serwerze.
  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonNoStore({ ok: false, error: { message: "Wymagane logowanie." } }, 401);
  }

  const weekParam = new URL(req.url).searchParams.get("week");
  const week: CalendarWeekChoice = weekParam === "next" ? "next" : "current";

  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(GOOGLE_CALENDAR_COOKIE)?.value;
  const accessToken = decodeGoogleCalendarCookie(rawCookie, user.id);

  if (!accessToken) {
    const response = jsonNoStore(
      {
        ok: false,
        code: "not_connected",
        error: {
          message:
            "Kalendarz Google nie jest jeszcze połączony. Kliknij „Połącz Kalendarz Google (tylko odczyt)”.",
        },
      },
      403,
    );
    if (rawCookie) {
      clearCalendarCookie(response);
    }
    return response;
  }

  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(15_000)]);
  const result = await fetchGoogleCalendarEvents(accessToken, week, signal);

  if (!result.ok) {
    if (result.code === "reconnect_required") {
      return clearCalendarCookie(
        jsonNoStore(
          {
            ok: false,
            code: "reconnect_required",
            error: { message: result.message },
          },
          403,
        ),
      );
    }

    if (result.code === "api_disabled") {
      return jsonNoStore(
        {
          ok: false,
          code: "api_disabled",
          error: { message: result.message },
        },
        403,
      );
    }

    return jsonNoStore(
      {
        ok: false,
        code: "upstream_error",
        error: { message: result.message },
      },
      502,
    );
  }

  return jsonNoStore(result, 200);
}

export async function DELETE() {
  // 1. Zawsze najpierw weryfikujemy sesję użytkownika na serwerze.
  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonNoStore({ ok: false, error: { message: "Wymagane logowanie." } }, 401);
  }

  return clearCalendarCookie(jsonNoStore({ ok: true }, 200));
}
