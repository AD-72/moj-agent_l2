import {
  checkPassword,
  clearFailures,
  createSession,
  getLockoutRemaining,
  isAuthConfigured,
  isSameOrigin,
  registerFailure,
  textResponse,
} from "@/lib/session";
import { clientIp, ipRetryAfterSeconds, recordIpFailure } from "@/lib/ip-limit";

const FAILURE_DELAY_MS = 800;

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return textResponse("Niedozwolone żądanie.", 403);

  if (!isAuthConfigured()) {
    return textResponse(
      "Logowanie zablokowane: ustaw CHAT_PASSWORD i SESSION_SECRET (min. 32 znaki) w .env.local i uruchom serwer ponownie.",
      503,
    );
  }

  const ip = clientIp(req);
  const wait = Math.max(await getLockoutRemaining(), ipRetryAfterSeconds(ip));
  if (wait > 0) {
    return textResponse(`Za dużo prób. Spróbuj za ${wait} s.`, 429, {
      "Retry-After": String(wait),
    });
  }

  let password = "";
  try {
    const body = await req.json();
    if (typeof body?.password === "string") password = body.password;
  } catch {
    // pusty lub nieprawidłowy JSON traktujemy jak złe hasło
  }

  if (!checkPassword(password)) {
    recordIpFailure(ip);
    await registerFailure();
    await new Promise((resolve) => setTimeout(resolve, FAILURE_DELAY_MS));
    return textResponse("Nieprawidłowe hasło.", 401);
  }

  await clearFailures();
  await createSession();
  return Response.json({ ok: true });
}
