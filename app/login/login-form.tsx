"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/client";
import styles from "../page.module.css";
import ThemeToggle from "../theme-toggle";

type Tab = "login" | "signup";

const MIN_PASSWORD = 8;

// Komunikaty po powrocie z logowania przez Google (kody z /auth/callback i /auth/google).
const GOOGLE_ERRORS: Record<string, string> = {
  google_anulowano: "Logowanie przez Google zostało anulowane. Możesz spróbować ponownie albo zalogować się e-mailem.",
  google_konto_haslo:
    "Konto z tym adresem e-mail już istnieje i jest chronione hasłem, a konta nie są łączone z Google. Zaloguj się e-mailem i hasłem.",
  google_blad: "Nie udało się zalogować przez Google albo logowanie zostało przerwane. Spróbuj ponownie albo zaloguj się e-mailem.",
};

// Zamienia błąd Supabase Auth na zrozumiały komunikat po polsku.
function polishError(error: { code?: string; message?: string; status?: number }): string {
  switch (error.code) {
    case "invalid_credentials":
      return "Nieprawidłowy e-mail lub hasło.";
    case "user_already_exists":
    case "email_exists":
      return "Konto z tym adresem e-mail już istnieje. Przejdź do zakładki „Zaloguj się”.";
    case "weak_password":
      return `Hasło jest za słabe. Użyj co najmniej ${MIN_PASSWORD} znaków, najlepiej z literami i cyframi.`;
    case "email_address_invalid":
    case "validation_failed":
      return "Wpisz poprawny adres e-mail.";
    case "email_not_confirmed":
      return "Adres e-mail nie jest jeszcze potwierdzony. Kliknij link z wiadomości od nas.";
    case "over_request_rate_limit":
    case "over_email_send_rate_limit":
      return "Za dużo prób. Odczekaj chwilę i spróbuj ponownie.";
    case "signup_disabled":
      return "Zakładanie nowych kont jest teraz wyłączone. Napisz do administratora.";
    case "email_provider_disabled":
      return "Logowanie e-mailem jest teraz niedostępne. Napisz do administratora.";
    case "unexpected_failure":
      return "Nie udało się wysłać wiadomości z potwierdzeniem. Spróbuj ponownie później.";
  }
  if (/already registered/i.test(error.message ?? "")) {
    return "Konto z tym adresem e-mail już istnieje. Przejdź do zakładki „Zaloguj się”.";
  }
  // Nieznany błąd: szczegóły tylko w konsoli (do diagnozy), osoba widzi prosty komunikat.
  console.error("Błąd Supabase Auth:", error);
  return "Nie udało się. Spróbuj ponownie za chwilę.";
}

export default function LoginForm() {
  // Dokąd wrócić po zalogowaniu (tylko ścieżka wewnątrz aplikacji, reszta daje „/”).
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  // Błąd po powrocie z Google (/login?error=...): pokazujemy tylko znane komunikaty, nigdy surowej treści z adresu.
  const returnedError = GOOGLE_ERRORS[params.get("error") ?? ""] ?? null;
  // Przycisk „Zacznij za darmo” ze strony powitalnej prowadzi tu z ?tryb=rejestracja i otwiera zakładkę „Załóż konto”.
  const [tab, setTab] = useState<Tab>(params.get("tryb") === "rejestracja" ? "signup" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(returnedError);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );

  function switchTab(value: Tab) {
    if (pending) return;
    setTab(value);
    setError(null);
    setInfo(null);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    setInfo(null);

    const mail = email.trim();
    if (!mail) return setError("Wpisz adres e-mail.");
    if (!password) return setError("Wpisz hasło.");
    if (tab === "signup" && password.length < MIN_PASSWORD) {
      return setError(`Hasło jest za krótkie. Wpisz co najmniej ${MIN_PASSWORD} znaków.`);
    }

    // Przycisk jest zablokowany od kliknięcia do końca; po udanym logowaniu zostaje zablokowany
    // aż do przejścia na następną stronę.
    setPending(true);
    let navigating = false;
    try {
      const supabase = createClient();
      if (tab === "login") {
        const { error: err } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (err) return setError(polishError(err));
      } else {
        const { data, error: err } = await supabase.auth.signUp({ email: mail, password });
        if (err) return setError(polishError(err));
        // Supabase przy już istniejącym koncie (z włączonym potwierdzaniem e-maili) nie zwraca błędu,
        // tylko użytkownika bez tożsamości.
        if (data.user && data.user.identities?.length === 0) {
          return setError(polishError({ code: "user_already_exists" }));
        }
        if (!data.session) {
          setPassword("");
          return setInfo("Konto założone. Sprawdź skrzynkę e-mail i kliknij link potwierdzający, a potem zaloguj się.");
        }
      }
      setPassword("");
      navigating = true;
      // Pełne przejście (nie router.push), żeby serwer od razu zobaczył nowe ciasteczka sesji.
      window.location.assign(next);
    } catch (err) {
      console.error("Błąd logowania:", err);
      setError("Brak połączenia z serwerem.");
    } finally {
      if (!navigating) setPending(false);
    }
  }

  return (
    <div className={styles.loginWrap}>
      <div className={styles.loginTheme}>
        <ThemeToggle />
      </div>
      <div className={styles.loginCard}>
        <span className={styles.logo} aria-hidden>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <h1 className={styles.title}>{tab === "login" ? "Zaloguj się" : "Załóż konto"}</h1>
        <p className={styles.subtitle}>
          Pomocnik biura układa zadania według ważności. Każda osoba ma własne konto i widzi tylko swoje rozmowy.
        </p>

        <div className={styles.tabs} role="tablist" aria-label="Logowanie lub rejestracja">
          <button
            role="tab"
            type="button"
            aria-selected={tab === "login"}
            className={tab === "login" ? styles.tabActive : styles.tab}
            onClick={() => switchTab("login")}
          >
            Zaloguj się
          </button>
          <button
            role="tab"
            type="button"
            aria-selected={tab === "signup"}
            className={tab === "signup" ? styles.tabActive : styles.tab}
            onClick={() => switchTab("signup")}
          >
            Załóż konto
          </button>
        </div>

        {!configured && (
          <p className={styles.error} role="alert">
            Logowanie jest teraz niedostępne. Spróbuj ponownie później albo napisz do administratora.
          </p>
        )}

        {/* Logowanie przez Google: zwykły formularz POST do serwera, który zaczyna przepływ u dostawcy (PKCE). */}
        <form className={styles.form} method="post" action="/auth/google">
          <input type="hidden" name="next" value={next} />
          <button className={styles.googleButton} type="submit" disabled={pending || !configured}>
            Zaloguj przez Google
          </button>
        </form>
        <p className={styles.orDivider}>lub e-mailem</p>

        <form className={styles.form} onSubmit={handleSubmit} noValidate>
          <input
            className={styles.input}
            type="email"
            name="email"
            disabled={pending}
            placeholder="E-mail"
            aria-label="E-mail"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            className={styles.input}
            type="password"
            name="password"
            disabled={pending}
            placeholder={tab === "signup" ? `Hasło (min. ${MIN_PASSWORD} znaków)` : "Hasło"}
            aria-label="Hasło"
            autoComplete={tab === "signup" ? "new-password" : "current-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button className={styles.button} type="submit" disabled={pending || !configured}>
            {pending ? "Chwileczkę…" : tab === "login" ? "Zaloguj się" : "Załóż konto"}
          </button>
        </form>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {info && <p role="status">{info}</p>}
      </div>
    </div>
  );
}
