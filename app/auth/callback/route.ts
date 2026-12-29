import { createServerClient } from "@supabase/ssr";
import type { SerializeOptions } from "cookie";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { sanitizeNextPath } from "@/lib/auth-redirect";
import {
  encodeGoogleCalendarCookie,
  GOOGLE_CALENDAR_COOKIE,
  googleCalendarCookieOptions,
  peekGoogleCalendarCookieUid,
} from "@/lib/google-calendar";
import { getProfile, mergeProfile } from "@/lib/profile";
import { isPublicSupabaseConfigured } from "@/lib/supabase/server";
import { extractUserDisplayInfo } from "@/lib/user-display";

function withNoStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Expires", "0");
  return response;
}

function resolveBaseOrigin(request: Request, requestUrl: URL): string {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") ?? "https";
  const isLocalEnv = process.env.NODE_ENV === "development";
  if (!isLocalEnv && forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return requestUrl.origin;
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const baseOrigin = resolveBaseOrigin(request, requestUrl);
  const searchParams = requestUrl.searchParams;

  const code = searchParams.get("code");
  const flowId = searchParams.get("sb_flow_id");
  const nextPath = sanitizeNextPath(searchParams.get("next"));
  const oauthError = searchParams.get("error");
  const nextUrlParsed = new URL(nextPath, "http://localhost");
  const isCalendarConnectFlow =
    nextUrlParsed.pathname === "/misje" && nextUrlParsed.searchParams.get("gcal") === "1";

  function redirectToLogin(authError: string): NextResponse {
    const loginUrl = new URL("/login", baseOrigin);
    loginUrl.searchParams.set("authError", authError);
    if (nextPath !== "/") {
      loginUrl.searchParams.set("next", nextPath);
    }
    return withNoStore(NextResponse.redirect(loginUrl));
  }

  function redirectToCalendarMission(gcalError: string): NextResponse {
    const missionUrl = new URL("/misje", baseOrigin);
    missionUrl.searchParams.set("mission", "plan-tygodnia");
    missionUrl.searchParams.set("gcalError", gcalError);
    return withNoStore(NextResponse.redirect(missionUrl));
  }

  if (oauthError) {
    const errorCode = oauthError === "access_denied" ? "cancelled" : "oauth_failed";
    if (isCalendarConnectFlow) {
      return redirectToCalendarMission(errorCode);
    }
    return redirectToLogin(errorCode);
  }

  if (!code || !isPublicSupabaseConfigured()) {
    if (isCalendarConnectFlow) {
      return redirectToCalendarMission("oauth_failed");
    }
    return redirectToLogin("missing_code");
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!.trim();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!.trim();
  const cookieStore = await cookies();
  const pendingCookies: Array<{ name: string; value: string; options: Partial<SerializeOptions> }> =
    [];

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        for (const cookie of cookiesToSet) {
          pendingCookies.push(cookie);
          try {
            cookieStore.set(cookie.name, cookie.value, cookie.options);
          } catch {
            // Ciasteczka zostaną dopisane bezpośrednio do odpowiedzi przekierowania poniżej.
          }
        }
      },
    },
  });

  const { data, error } = await supabase.auth.exchangeCodeForSession(
    code,
    flowId ? { flowId } : undefined,
  );

  if (error) {
    if (isCalendarConnectFlow) {
      return redirectToCalendarMission("oauth_failed");
    }
    return redirectToLogin("exchange_failed");
  }

  let sessionUserId = data.user?.id ?? data.session?.user?.id ?? null;

  // Jeśli profil użytkownika nie ma jeszcze imienia, zapisujemy imię pobrane z konta Google.
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      sessionUserId = user.id;
      const info = extractUserDisplayInfo(user);
      if (info.firstName) {
        const existing = await getProfile(supabase);
        if (!existing.name) {
          await mergeProfile({ name: info.firstName }, supabase);
        }
      }
    }
  } catch (profileErr) {
    console.error("Nie udało się uzupełnić imienia w profilu po logowaniu Google:", profileErr);
  }

  const targetUrl = new URL(nextPath, baseOrigin);
  const providerToken = data.session?.provider_token ?? null;

  if (isCalendarConnectFlow && !providerToken) {
    targetUrl.searchParams.delete("gcal");
    targetUrl.searchParams.set("gcalError", "no_token");
  }

  const redirectResponse = NextResponse.redirect(targetUrl);
  for (const { name, value, options } of pendingCookies) {
    redirectResponse.cookies.set(name, value, options);
  }

  if (isCalendarConnectFlow && providerToken && sessionUserId) {
    redirectResponse.cookies.set(
      GOOGLE_CALENDAR_COOKIE,
      encodeGoogleCalendarCookie(sessionUserId, providerToken),
      googleCalendarCookieOptions(),
    );
  } else if (!isCalendarConnectFlow) {
    const existingCalendarCookie = cookieStore.get(GOOGLE_CALENDAR_COOKIE)?.value;
    const cookieUid = peekGoogleCalendarCookieUid(existingCalendarCookie);
    if (existingCalendarCookie && (!sessionUserId || cookieUid !== sessionUserId)) {
      redirectResponse.cookies.set(GOOGLE_CALENDAR_COOKIE, "", googleCalendarCookieOptions(0));
    }
  }

  return withNoStore(redirectResponse);
}
