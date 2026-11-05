"use client";

import { useChat } from "@ai-sdk/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import styles from "./page.module.css";

export default function Chat() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [leaving, setLeaving] = useState(false);
  // Domyślnie wysyła całą historię rozmowy do /api/chat.
  const { messages, sendMessage, status, error, clearError } = useChat({
    onError: (e) => {
      // Sesja wygasła: odśwież stronę, serwer pokaże ekran hasła.
      if ((e as { statusCode?: number }).statusCode === 401) router.refresh();
    },
  });

  const busy = status === "submitted" || status === "streaming";
  // Podczas wywołania narzędzia (np. czasu) asystent nie ma jeszcze tekstu.
  const last = messages[messages.length - 1];
  const noTextYet =
    last?.role === "assistant" &&
    !last.parts.some((part) => part.type === "text" && part.text.length > 0);
  const thinking = status === "submitted" || (status === "streaming" && noTextYet);
  const canSend = input.trim().length > 0 && !busy;

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    clearError();
    sendMessage({ text });
    setInput("");
  }

  async function handleLogout() {
    setLeaving(true);
    try {
      await fetch("/api/logout", { method: "POST" });
    } finally {
      router.refresh();
    }
  }

  return (
    <>
      <header className={styles.header}>
        <h1 className={styles.title}>Mój chatbot</h1>
        <button
          className={styles.secondary}
          type="button"
          onClick={handleLogout}
          disabled={leaving}
        >
          Wyjdź
        </button>
      </header>

      <section className={styles.chat} aria-label="Rozmowa" aria-live="polite">
        {messages.map((message) => (
          <div
            key={message.id}
            className={message.role === "user" ? styles.user : styles.assistant}
          >
            {message.parts.map((part, i) =>
              part.type === "text" ? <span key={i}>{part.text}</span> : null,
            )}
          </div>
        ))}

        {thinking && <p className={styles.waiting}>Chatbot myśli…</p>}

        {error && (
          <p className={styles.error} role="alert">
            {error.message}
          </p>
        )}
      </section>

      <form className={styles.form} onSubmit={handleSubmit}>
        <input
          className={styles.input}
          type="text"
          name="message"
          placeholder="Napisz wiadomość..."
          aria-label="Wiadomość"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button className={styles.button} type="submit" disabled={!canSend}>
          {busy ? "Czekaj…" : "Wyślij"}
        </button>
      </form>
    </>
  );
}
