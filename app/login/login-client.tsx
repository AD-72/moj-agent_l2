"use client";

import Link from "next/link";
import { useState } from "react";
import { sanitizeNextPath, translateAuthError } from "@/lib/auth-redirect";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import AppearanceSettings from "../appearance-settings";
import styles from "../page.module.css";
import ThemeToggle from "../theme-toggle";

type AuthMode = "login" | "register";

interface LoginClientProps {
  nextPath: string;
  initialMode?: AuthMode;
  configured: boolean;
  initialError?: string | null;
}

export default function LoginClient({
  nextPath,
  initialMode = "login",
  configured,
  initialError = null,
}: LoginClientProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [oauthPending, setOauthPending] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);

  const busy = pending || oauthPending;
  const targetPath = sanitizeNextPath(nextPath);

  function switchMode(nextMode: AuthMode) {
    if (busy) return;
    setMode(nextMode);
    setError(null);
    setNotice(null);
  }

  async function handleGoogleLogin() {
    if (busy || !configured) return;
    setOauthPending(true);
    setError(null);
    setNotice(null);

    try {
      const supabase = createBrowserSupabaseClient();
      const callbackUrl = new URL("/auth/callback", window.location.origin);
      if (targetPath !== "/") {
        callbackUrl.searchParams.set("next", targetPath);
      }

      const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl.toString(),
        },
      });

      if (oauthError) {
        setError(translateAuthError(oauthError.message));
        setOauthPending(false);
        return;
      }

      if (!data?.url) {
        setError("Nie udało się rozpocząć logowania przez Google. Spróbuj ponownie.");
        setOauthPending(false);
      }
    } catch {
      setError("Brak połączenia z serwerem podczas logowania przez Google.");
      setOauthPending(false);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !configured) return;

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Podaj poprawny adres e-mail.");
      return;
    }
    if (password.length < 8) {
      setError("Hasło musi mieć co najmniej 8 znaków.");
      return;
    }

    setPending(true);
    setError(null);
    setNotice(null);

    try {
      const supabase = createBrowserSupabaseClient();

      if (mode === "login") {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (signInError) {
          setError(translateAuthError(signInError.message));
          return;
        }

        window.location.replace(targetPath);
        return;
      }

      const { data, error: signUpError } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
      });

      if (signUpError) {
        setError(translateAuthError(signUpError.message));
        return;
      }

      // Gdy w Supabase włączone jest potwierdzanie e-maila, istniejące konto zwraca pustą listę identities.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setError("Konto z tym adresem e-mail już istnieje.");
        return;
      }

      if (data.session) {
        window.location.replace(targetPath);
        return;
      }

      setNotice(
        "Konto utworzone. Sprawdź swoją skrzynkę i kliknij link aktywacyjny, a następnie zaloguj się.",
      );
      setMode("login");
      setPassword("");
    } catch {
      setError("Brak połączenia z serwerem logowania. Spróbuj ponownie.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className={styles.loginCard} aria-label="Logowanie do asystenta biura">
      <Link href="/" className={styles.backHomeLink}>
        ← Strona powitalna
      </Link>
      <div className={styles.header}>
        <div className={styles.sidebarBrandRow}>
          <img
            src="/logo-pracownia.png"
            alt="Logo Pracowni z Oknem na Świat"
            width={42}
            height={42}
            className={styles.brandLogo}
          />
          <div className={styles.brand}>
            <h1 className={styles.title}>Pracownia z Oknem na Świat</h1>
            <p className={styles.subtitle}>
              {mode === "login"
                ? "Zaloguj się na swoje konto"
                : "Załóż własne konto użytkownika"}
            </p>
          </div>
        </div>
        <div className={styles.headerActions}>
          <ThemeToggle />
          <AppearanceSettings />
        </div>
      </div>

      {!configured && (
        <p className={styles.error} role="alert">
          Logowanie zablokowane: ustaw NEXT_PUBLIC_SUPABASE_URL i
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY w pliku .env.local i uruchom serwer ponownie.
        </p>
      )}

      <div className={styles.tabs} role="tablist" aria-label="Tryb uwierzytelniania">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "login"}
          className={mode === "login" ? styles.tabActive : styles.tab}
          onClick={() => switchMode("login")}
          disabled={busy}
        >
          Zaloguj się
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "register"}
          className={mode === "register" ? styles.tabActive : styles.tab}
          onClick={() => switchMode("register")}
          disabled={busy}
        >
          Załóż konto
        </button>
      </div>

      <form className={styles.authForm} onSubmit={handleSubmit} noValidate>
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel} htmlFor="auth-email">
            Adres e-mail
          </label>
          <input
            id="auth-email"
            className={styles.input}
            type="email"
            name="email"
            placeholder="np. jan@example.com"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy || !configured}
            required
          />
        </div>

        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel} htmlFor="auth-password">
            Hasło
          </label>
          <input
            id="auth-password"
            className={styles.input}
            type="password"
            name="password"
            placeholder="Minimum 8 znaków"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy || !configured}
            required
          />
          {mode === "register" && (
            <span className={styles.fieldHint}>Hasło musi mieć co najmniej 8 znaków.</span>
          )}
        </div>

        <button
          className={styles.button}
          type="submit"
          disabled={busy || !configured || !email.trim() || !password}
        >
          {pending ? "Chwileczkę…" : mode === "login" ? "Zaloguj się" : "Załóż konto"}
        </button>
      </form>

      <div className={styles.authDivider} role="separator">
        <span>lub</span>
      </div>

      <button
        type="button"
        className={styles.googleButton}
        onClick={handleGoogleLogin}
        disabled={busy || !configured}
      >
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
          <path
            fill="#EA4335"
            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
          />
          <path
            fill="#4285F4"
            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
          />
          <path
            fill="#FBBC05"
            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
          />
          <path
            fill="#34A853"
            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
          />
        </svg>
        <span>{oauthPending ? "Przekierowuję do Google…" : "Zaloguj przez Google"}</span>
      </button>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {notice && (
        <p className={styles.successBanner} role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
