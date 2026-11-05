import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

// Tylko serwer: czyta CHAT_PASSWORD i SESSION_SECRET, nigdy nie trafia do przeglądarki.

export const SESSION_COOKIE = "chat_session";
export const LOCKOUT_COOKIE = "chat_lockout";
export const SESSION_TTL_SECONDS = 60 * 60 * 8; // 8 godzin

const MAX_FREE_FAILURES = 5;
const LOCKOUT_WINDOW_SECONDS = 60 * 60;

function getConfig(): { password: string; secret: string } | null {
  const password = process.env.CHAT_PASSWORD;
  const secret = process.env.SESSION_SECRET;
  // Brak konfiguracji = brak dostępu (a nie wyłączona ochrona).
  if (!password || !secret || secret.length < 32) return null;
  return { password, secret };
}

export function isAuthConfigured(): boolean {
  return getConfig() !== null;
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

// Porównanie w stałym czasie: oba napisy są najpierw haszowane do 32 bajtów.
function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function checkPassword(input: string): boolean {
  const config = getConfig();
  if (!config || !input || input.length > 256) return false;
  return safeEqual(input, config.password);
}

// Token: base64url(JSON).podpis. Cel (purpose) jest częścią podpisu,
// więc token sesji nie może udawać ciasteczka blokady i odwrotnie.
function mac(purpose: string, body: string, secret: string): string {
  return createHmac("sha256", secret).update(`${purpose}.${body}`).digest("base64url");
}

function signToken(purpose: string, data: { exp: number }): string | null {
  const config = getConfig();
  if (!config) return null;
  const body = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${body}.${mac(purpose, body, config.secret)}`;
}

function verifyToken<T extends { exp: number }>(purpose: string, token: string | undefined): T | null {
  const config = getConfig();
  if (!config || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  if (!safeEqual(signature, mac(purpose, body, config.secret))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
    if (typeof data.exp !== "number" || data.exp <= nowSeconds()) return null;
    return data;
  } catch {
    return null;
  }
}

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

// --- Sesja ---

export async function createSession(): Promise<void> {
  const token = signToken("session", { exp: nowSeconds() + SESSION_TTL_SECONDS });
  if (!token) return;
  (await cookies()).set(SESSION_COOKIE, token, cookieOptions(SESSION_TTL_SECONDS));
}

export async function hasValidSession(): Promise<boolean> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifyToken("session", token) !== null;
}

export async function destroySession(): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, "", cookieOptions(0));
}

// --- Ograniczanie prób (per przeglądarka, w podpisanym cookie) ---
// To nie jest globalna ochrona: atakujący może nie odsyłać cookie.

type Lockout = { n: number; until: number; exp: number };

async function readLockout(): Promise<Lockout | null> {
  const token = (await cookies()).get(LOCKOUT_COOKIE)?.value;
  return verifyToken<Lockout>("lockout", token);
}

export async function getLockoutRemaining(): Promise<number> {
  const state = await readLockout();
  if (!state) return 0;
  return Math.max(0, state.until - nowSeconds());
}

export async function registerFailure(): Promise<void> {
  const state = await readLockout();
  const n = (state?.n ?? 0) + 1;
  const extra = n - MAX_FREE_FAILURES;
  // Po 5 błędach blokada rośnie: 30 s, 60 s, 120 s ... maks. 15 min.
  const lockSeconds = extra >= 0 ? Math.min(30 * 2 ** extra, 15 * 60) : 0;
  const token = signToken("lockout", {
    n,
    until: nowSeconds() + lockSeconds,
    exp: nowSeconds() + LOCKOUT_WINDOW_SECONDS,
  } as Lockout);
  if (!token) return;
  (await cookies()).set(LOCKOUT_COOKIE, token, cookieOptions(LOCKOUT_WINDOW_SECONDS));
}

export async function clearFailures(): Promise<void> {
  (await cookies()).set(LOCKOUT_COOKIE, "", cookieOptions(0));
}

// --- Pomocnicze dla route handlerów ---

// Odrzuca żądania z innej domeny (dodatkowo do SameSite=Lax).
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

export function textResponse(message: string, status: number, headers?: Record<string, string>): Response {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", ...headers },
  });
}
