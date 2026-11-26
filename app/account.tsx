"use client";

import { useEffect, useState } from "react";
import type { AccountInfo } from "@/lib/account-types";
import { forgetMissionResults } from "@/lib/mission-cache";
import { forgetNewConversations } from "@/lib/new-conversations";
import { createClient } from "@/lib/supabase/client";
import styles from "./page.module.css";

// Chowa treść strony (reguła w globals.css), żeby przy cofnięciu nie mignęły dane poprzedniej osoby.
function hidePage() {
  document.documentElement.setAttribute("data-signed-out", "");
}

// E-mail zalogowanej osoby i przycisk „Wyloguj”, wspólne dla nagłówków wszystkich stron.
export default function AccountBar({ account }: { account: AccountInfo }) {
  const [leaving, setLeaving] = useState(false);
  // Zdjęcie, które się nie wczytało (np. odmowa serwera zdjęć), zastępujemy kółkiem z literą zamiast pustego obrazka.
  const [avatarBroken, setAvatarBroken] = useState(false);
  const label = account.name || account.email;
  const initial = Array.from(label.trim())[0]?.toLocaleUpperCase("pl") ?? "";
  const showPhoto = account.avatarUrl !== "" && !avatarBroken;

  useEffect(() => {
    // „Wstecz” może przywrócić stronę z pamięci przeglądarki (bfcache): wtedy ładujemy ją od nowa,
    // a serwer przekieruje niezalogowaną osobę na /login.
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", onPageShow);

    // Wylogowanie w innej karcie albo wygaśnięcie sesji: też wychodzimy z tej strony.
    const { data } = createClient().auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        forgetNewConversations();
        forgetMissionResults();
        hidePage();
        window.location.replace("/login");
      }
    });
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      data.subscription.unsubscribe();
    };
  }, []);

  async function handleLogout() {
    setLeaving(true);
    forgetNewConversations();
    forgetMissionResults();
    hidePage();
    try {
      await createClient().auth.signOut({ scope: "local" }); // kończy tylko tę sesję, nie logowania na innych urządzeniach
    } finally {
      // Pełne przeładowanie czyści z pamięci rozmowę, historię i profil poprzedniej osoby.
      window.location.replace("/login");
    }
  }

  return (
    <>
      {showPhoto ? (
        // Zwykły znacznik img (avatar z konta Google); referrerPolicy chroni przed odmową ładowania zdjęć Google.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={styles.accountAvatar}
          src={account.avatarUrl}
          alt=""
          width={28}
          height={28}
          referrerPolicy="no-referrer"
          onError={() => setAvatarBroken(true)}
        />
      ) : (
        initial && (
          <span className={styles.accountInitial} aria-hidden>
            {initial}
          </span>
        )
      )}
      {label && (
        <span className={styles.accountEmail} title={account.email}>
          {label}
        </span>
      )}
      <button className={styles.secondary} type="button" onClick={handleLogout} disabled={leaving}>
        {leaving ? "Wylogowuję…" : "Wyloguj"}
      </button>
    </>
  );
}
