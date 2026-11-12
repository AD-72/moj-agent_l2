"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import styles from "./page.module.css";
import ThemeToggle from "./theme-toggle";

export default function LoginForm({ configured }: { configured: boolean }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!password || pending) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        setPassword("");
        router.refresh();
        return;
      }
      setError(await res.text());
    } catch {
      setError("Brak połączenia z serwerem.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.loginWrap}>
      <div className={styles.loginTheme}>
        <ThemeToggle />
      </div>
      <div className={styles.loginCard}>
      <span className={styles.logo} aria-hidden />
      <h1 className={styles.title}>Wpisz hasło</h1>
      <p className={styles.subtitle}>
        Zaloguj się hasłem warsztatowym, aby rozmawiać z asystentem Pracowni z Oknem na Świat.
      </p>

      {!configured && (
        <p className={styles.error} role="alert">
          Logowanie zablokowane: ustaw CHAT_PASSWORD i SESSION_SECRET w pliku
          .env.local i uruchom serwer ponownie.
        </p>
      )}

      <form className={styles.form} onSubmit={handleSubmit}>
        <input
          className={styles.input}
          type="password"
          name="password"
          placeholder="Hasło"
          aria-label="Hasło"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button
          className={styles.button}
          type="submit"
          disabled={!password || pending}
        >
          {pending ? "Sprawdzam…" : "Wejdź"}
        </button>
      </form>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      </div>
    </div>
  );
}
