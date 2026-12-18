// Pomocniki ścieżek powrotu i komunikatów błędów logowania (bezpieczne dla klienta i serwera).

export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (!trimmed) return "/";

  // Akceptujemy wyłącznie ścieżki względne wewnątrz aplikacji zaczynające się od pojedynczego "/".
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return "/";
  if (trimmed.includes("\\")) return "/";
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return "/";

  // Dodatkowe sprawdzenie przez parser URL, czy podany ciąg nie zmienia originu.
  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") return "/";
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (!normalized.startsWith("/") || normalized.startsWith("//")) return "/";
    if (
      parsed.pathname === "/login" ||
      parsed.pathname.startsWith("/login/") ||
      parsed.pathname === "/auth/callback" ||
      parsed.pathname.startsWith("/auth/callback/")
    ) {
      return "/";
    }
    return normalized;
  } catch {
    return "/";
  }
}

export function translateAuthError(message: string | null | undefined): string {
  const raw = (message ?? "").trim();
  const lower = raw.toLowerCase();

  if (!lower) {
    return "Nie udało się wykonać operacji logowania. Spróbuj ponownie.";
  }

  if (
    lower.includes("invalid login credentials") ||
    lower.includes("invalid_credentials")
  ) {
    return "Nieprawidłowy adres e-mail lub hasło.";
  }

  if (
    lower.includes("user already registered") ||
    lower.includes("already been registered") ||
    lower.includes("user_already_exists")
  ) {
    return "Konto z tym adresem e-mail już istnieje.";
  }

  if (
    lower.includes("password should be at least") ||
    lower.includes("weak_password") ||
    lower.includes("at least 8 characters")
  ) {
    return "Hasło musi mieć co najmniej 8 znaków.";
  }

  if (
    lower.includes("unable to validate email address") ||
    lower.includes("invalid email") ||
    lower.includes("email_address_invalid")
  ) {
    return "Podaj poprawny adres e-mail.";
  }

  if (lower.includes("email not confirmed") || lower.includes("email_not_confirmed")) {
    return "Potwierdź adres e-mail, klikając link w wiadomości, a następnie zaloguj się.";
  }

  if (
    lower.includes("email rate limit exceeded") ||
    lower.includes("over_email_send_rate_limit") ||
    lower.includes("too many requests") ||
    lower.includes("rate limit")
  ) {
    return "Zbyt wiele prób. Odczekaj chwilę i spróbuj ponownie.";
  }

  if (lower.includes("signup is disabled") || lower.includes("signup_disabled")) {
    return "Rejestracja nowych kont jest chwilowo wyłączona.";
  }

  if (
    lower.includes("provider is not enabled") ||
    lower.includes("unsupported provider")
  ) {
    return "Logowanie przez Google nie jest jeszcze włączone w panelu Supabase.";
  }

  return "Nie udało się wykonać operacji logowania. Spróbuj ponownie.";
}

export function translateOAuthCallbackError(code: string | null | undefined): string | null {
  const raw = (code ?? "").trim().toLowerCase();
  if (!raw) return null;

  if (raw === "cancelled" || raw === "access_denied") {
    return "Logowanie przez Google zostało anulowane.";
  }
  if (raw === "missing_code") {
    return "Nie udało się dokończyć logowania przez Google (brak kodu autoryzacji). Spróbuj ponownie.";
  }
  if (raw === "exchange_failed") {
    return "Nie udało się potwierdzić sesji z Google. Spróbuj ponownie.";
  }
  if (raw === "provider_disabled") {
    return "Logowanie przez Google nie jest jeszcze włączone w panelu Supabase.";
  }
  return "Logowanie przez Google nie powiodło się. Spróbuj ponownie.";
}
