import { createServerClient } from "@supabase/ssr";
import type { SerializeOptions } from "cookie";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { sanitizeNextPath } from "@/lib/auth-redirect";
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

  function redirectToLogin(authError: string): NextResponse {
    const loginUrl = new URL("/login", baseOrigin);
    loginUrl.searchParams.set("authError", authError);
    if (nextPath !== "/") {
      loginUrl.searchParams.set("next", nextPath);
    }
    return withNoStore(NextResponse.redirect(loginUrl));
  }

  if (oauthError) {
    return redirectToLogin(oauthError === "access_denied" ? "cancelled" : "oauth_failed");
  }

  if (!code || !isPublicSupabaseConfigured()) {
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

  const { error } = await supabase.auth.exchangeCodeForSession(
    code,
    flowId ? { flowId } : undefined,
  );

  if (error) {
    return redirectToLogin("exchange_failed");
  }

  // Jeśli profil użytkownika nie ma jeszcze imienia, zapisujemy imię pobrane z konta Google.
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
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
  const redirectResponse = NextResponse.redirect(targetUrl);
  for (const { name, value, options } of pendingCookies) {
    redirectResponse.cookies.set(name, value, options);
  }
  return withNoStore(redirectResponse);
}
