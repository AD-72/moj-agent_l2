"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ChatMessage } from "@/lib/chat-types";
import Analyzer from "./analyzer";
import Chat from "./chat";
import styles from "./page.module.css";
import ThemeToggle from "./theme-toggle";

type Mode = "chat" | "analysis";

interface WorkspaceProps {
  chatKey?: string;
  initialConversationId?: number | null;
  initialMessages?: ChatMessage[];
  initialProfileName?: string | null;
  dbWarning?: string | null;
}

export default function Workspace({
  chatKey = "empty",
  initialConversationId = null,
  initialMessages = [],
  initialProfileName = null,
  dbWarning = null,
}: WorkspaceProps) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("chat");
  const [leaving, setLeaving] = useState(false);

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
        <div className={styles.brand}>
          <h1 className={styles.title}>Pracownia z Oknem na Świat</h1>
          <p className={styles.subtitle}>
            Asystent biura · narzędzia, obrazy i analiza wiadomości
          </p>
        </div>
        <div className={styles.headerActions}>
          <Link href="/upload" className={styles.secondary}>
            Baza wiedzy
          </Link>
          <Link href="/history" className={styles.secondary}>
            Historia
          </Link>
          <Link href="/profile" className={styles.secondary}>
            Profil
          </Link>
          <Link href="/dashboard" className={styles.secondary}>
            Dashboard
          </Link>
          <ThemeToggle />
          <button
            className={styles.secondary}
            type="button"
            onClick={handleLogout}
            disabled={leaving}
          >
            Wyjdź
          </button>
        </div>
      </header>

      <div className={styles.tabs} role="tablist" aria-label="Tryb">
        <button
          role="tab"
          type="button"
          aria-selected={mode === "chat"}
          className={mode === "chat" ? styles.tabActive : styles.tab}
          onClick={() => setMode("chat")}
        >
          Czat
        </button>
        <button
          role="tab"
          type="button"
          aria-selected={mode === "analysis"}
          className={mode === "analysis" ? styles.tabActive : styles.tab}
          onClick={() => setMode("analysis")}
        >
          Analiza wiadomości
        </button>
      </div>

      {/* Oba tryby zostają zamontowane, żeby przełączanie nie kasowało rozmowy ani wyniku. */}
      <div className={styles.panel} hidden={mode !== "chat"}>
        <Chat
          key={chatKey}
          initialConversationId={initialConversationId}
          initialMessages={initialMessages}
          initialProfileName={initialProfileName}
          dbWarning={dbWarning}
        />
      </div>
      <div className={styles.panel} hidden={mode !== "analysis"}>
        <Analyzer />
      </div>
    </>
  );
}
