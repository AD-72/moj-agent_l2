"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import AccountBar from "./account";
import type { AccountInfo } from "@/lib/account-types";
import Analyzer from "./analyzer";
import Chat from "./chat";
import ThemeToggle from "./theme-toggle";
import styles from "./page.module.css";

type Mode = "chat" | "analysis";

// isAdmin: tylko administrator (ADMIN_EMAILS) widzi link do dodawania dokumentów; serwer i tak sprawdza to w endpoincie i na stronie.
export default function Workspace({ conversationId, account, isAdmin }: { conversationId?: string; account: AccountInfo; isAdmin: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("chat");


  return (
    <>
      <header className={styles.header}>
        <div className={styles.brand}>
          <span className={styles.logo} aria-hidden />
          <div>
            <h1 className={styles.title}>Mój chatbot</h1>
            <p className={styles.subtitle}>
              Asystent Pracowni z Oknem na Świat: szkice odpowiedzi, pogoda, wyszukiwanie i obrazy.
            </p>
          </div>
        </div>
        <div className={styles.headerActions}>
          <Link href="/history" className={styles.headerLink}>
            Historia
          </Link>
          <Link href="/profile" className={styles.headerLink}>
            Profil
          </Link>
          {isAdmin && (
            <Link href="/upload" className={styles.headerLink}>
              Baza wiedzy
            </Link>
          )}
          {isAdmin && (
            <Link href="/admin/security" className={styles.headerLink}>
              Bezpieczeństwo
            </Link>
          )}
          <Link href="/dashboard" className={styles.headerLink}>
            Asystent podróży
          </Link>
          <Link href="/email-triage" className={styles.headerLink}>
            Triage
          </Link>
          <Link href="/misje" className={styles.headerLink}>
            Misje
          </Link>
          <Link href="/briefings" className={styles.headerLink}>
            Briefingi
          </Link>
          <ThemeToggle />
          <AccountBar account={account} />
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
        <Chat conversationId={conversationId} />
      </div>
      <div className={styles.panel} hidden={mode !== "analysis"}>
        <Analyzer />
      </div>
    </>
  );
}
