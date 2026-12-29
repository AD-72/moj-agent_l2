import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { sanitizeNextPath } from "@/lib/auth-redirect";

function withNoStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Expires", "0");
  return response;
}

function copyCookies(source: NextResponse, target: NextResponse): NextResponse {
  for (const cookie of source.cookies.getAll()) {
    target.cookies.set(cookie);
  }
  return target;
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isApiRoute = pathname.startsWith("/api/");
  const isLoginPage = pathname === "/login";
  const isAuthCallback = pathname === "/auth/callback";
  const isPublicPage = pathname === "/" || pathname === "/rolka" || pathname === "/start";
  const isPublicMetadataRoute =
    pathname === "/icon" ||
    pathname === "/apple-icon" ||
    pathname === "/opengraph-image" ||
    pathname === "/twitter-image" ||
    pathname === "/manifest.webmanifest";

  if (isPublicMetadataRoute) {
    return NextResponse.next({ request });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  let response = NextResponse.next({ request });

  if (isAuthCallback) {
    return withNoStore(response);
  }

  if (!url || !publishableKey) {
    if (isApiRoute) return response;
    if (isLoginPage || isPublicPage) return withNoStore(response);
    return withNoStore(NextResponse.redirect(new URL("/login", request.url)));
  }

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // Odświeżenie i weryfikacja sesji po stronie serwera Supabase Auth.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Endpointy API same sprawdzają sesję i zwracają 401 — nie przekierowujemy ich na /login.
  if (isApiRoute) {
    return response;
  }

  if (isLoginPage) {
    if (user) {
      const target = sanitizeNextPath(request.nextUrl.searchParams.get("next"));
      const redirectResponse = NextResponse.redirect(new URL(target, request.url));
      return withNoStore(copyCookies(response, redirectResponse));
    }
    return withNoStore(response);
  }

  if (!user) {
    if (isPublicPage) {
      return withNoStore(response);
    }
    const safeNext = sanitizeNextPath(`${pathname}${search}`);
    const loginUrl = new URL("/login", request.url);
    if (safeNext !== "/") {
      loginUrl.searchParams.set("next", safeNext);
    }
    const redirectResponse = NextResponse.redirect(loginUrl);
    return withNoStore(copyCookies(response, redirectResponse));
  }

  return withNoStore(response);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|opengraph-image|twitter-image|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
