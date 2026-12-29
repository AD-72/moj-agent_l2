"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import {
  fallbackUserDisplayFromEmail,
  type UserDisplayInfo,
} from "@/lib/user-display";
import AppearanceSettings from "./appearance-settings";
import {
  IconAnalysis,
  IconBriefing,
  IconChat,
  IconClose,
  IconCompass,
  IconDashboard,
  IconHistory,
  IconKnowledge,
  IconLogout,
  IconMail,
  IconMenu,
  IconMission,
  IconPalette,
  IconPlus,
  IconProfile,
  IconShield,
  IconZap,
} from "./icons";
import styles from "./page.module.css";
import ThemeToggle from "./theme-toggle";

export const REACT_SCENARIO_PROMPT =
  "Sprawdź termin ferii zimowych 2026 w województwie mazowieckim, następnie sprawdź czy w tym miesiącu wypadają w Polsce święta ustawowe, potem wyceń pakiet 5 zajęć egzaminacyjnych po 90 minut i na końcu zapisz w notatkach biura gotowy szkic oferty z terminem, statusem świąt i ceną.";

export const IMAGE_SUGGESTIONS = [
  "Minimalistyczny plakat na korepetycje z matematyki i informatyki, styl zeszytu, ciepłe kolory",
  "Nowoczesna grafika zapraszająca na kurs przygotowujący do egzaminu ósmoklasisty i matury",
  "Ilustracja na post o olimpiadzie informatycznej: otwarte okno z kodem i geometrią, styl flat",
] as const;

interface AppShellProps {
  children: ReactNode;
  userEmail?: string | null;
  userDisplay?: UserDisplayInfo | null;
  activeHomeMode?: "chat" | "analysis";
  onSelectHomeMode?: (mode: "chat" | "analysis") => void;
  onNewConversation?: () => void;
  newConversationDisabled?: boolean;
  onPickPrompt?: (prompt: string) => void;
  quickPromptsDisabled?: boolean;
}

export default function AppShell({
  children,
  userEmail = null,
  userDisplay = null,
  activeHomeMode = "chat",
  onSelectHomeMode,
  onNewConversation,
  newConversationDisabled = false,
  onPickPrompt,
  quickPromptsDisabled = false,
}: AppShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const resolvedUser = userDisplay ?? fallbackUserDisplayFromEmail(userEmail);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const showAvatarImg = Boolean(
    resolvedUser?.avatarUrl && failedAvatarUrl !== resolvedUser.avatarUrl,
  );

  // Przy powrocie przyciskiem „Wstecz” z cache przeglądarki wymuszamy przeładowanie ze sprawdzeniem sesji.
  useEffect(() => {
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) {
        window.location.reload();
      }
    }
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  async function handleLogout() {
    if (leaving) return;
    setLeaving(true);
    try {
      try {
        const supabase = createBrowserSupabaseClient();
        await supabase.auth.signOut();
      } catch {
        // Gdy brak konfiguracji klienta, czyszczeniem sesji zajmuje się /api/logout.
      }
      await fetch("/api/logout", { method: "POST" });
    } finally {
      window.location.replace("/login");
    }
  }

  function closeMobile() {
    setMobileOpen(false);
  }

  const isHome = pathname === "/";
  const isAdmin = Boolean(resolvedUser?.isAdmin);

  return (
    <div className={styles.appShell}>
      <header className={styles.mobileBar}>
        <button
          type="button"
          className={styles.secondary}
          aria-expanded={mobileOpen}
          aria-controls="pracownia-sidebar"
          onClick={() => setMobileOpen((prev) => !prev)}
        >
          <IconMenu size={17} className={styles.navIcon} />
          <span>Menu</span>
        </button>
        <div className={styles.mobileBrand}>
          <img
            src="/logo-pracownia.png"
            alt=""
            width={28}
            height={28}
            className={styles.mobileLogo}
          />
          <span className={styles.mobileTitle}>Pracownia z Oknem na Świat</span>
        </div>
        <div className={styles.mobileRightControls}>
          <ThemeToggle />
          <AppearanceSettings />
        </div>
      </header>

      {mobileOpen && (
        <button
          type="button"
          className={styles.mobileBackdrop}
          aria-label="Zamknij panel boczny"
          onClick={closeMobile}
        />
      )}

      <aside
        id="pracownia-sidebar"
        aria-label="Panel funkcji czatbota"
        className={`${styles.sidebar} ${mobileOpen ? styles.sidebarOpen : ""}`}
      >
        <div className={styles.sidebarHeader}>
          <div className={styles.sidebarBrandRow}>
            <img
              src="/logo-pracownia.png"
              alt="Logo Pracowni z Oknem na Świat"
              width={40}
              height={40}
              className={styles.brandLogo}
            />
            <div className={styles.sidebarBrand}>
              <span className={styles.sidebarTitle}>Pracownia z Oknem na Świat</span>
              <span className={styles.sidebarSubtitle}>Asystent biura</span>
            </div>
          </div>
          <button
            type="button"
            className={styles.sidebarCloseBtn}
            aria-label="Zamknij menu"
            onClick={closeMobile}
          >
            <IconClose size={16} />
          </button>
        </div>

        {onNewConversation ? (
          <button
            type="button"
            className={styles.sidebarNewBtn}
            disabled={newConversationDisabled}
            onClick={() => {
              closeMobile();
              onNewConversation();
            }}
          >
            <IconPlus size={17} className={styles.navIcon} />
            <span>Nowa rozmowa</span>
          </button>
        ) : (
          <Link href="/?c=new" className={styles.sidebarNewBtn} onClick={closeMobile}>
            <IconPlus size={17} className={styles.navIcon} />
            <span>Nowa rozmowa</span>
          </Link>
        )}

        <div className={styles.sidebarSection}>
          <span className={styles.sidebarSectionLabel}>Tryb pracy</span>
          <nav className={styles.sidebarNav}>
            {onSelectHomeMode ? (
              <>
                <button
                  type="button"
                  className={
                    isHome && activeHomeMode === "chat"
                      ? styles.sidebarItemActive
                      : styles.sidebarItem
                  }
                  onClick={() => {
                    onSelectHomeMode("chat");
                    closeMobile();
                  }}
                >
                  <IconChat size={17} className={styles.navIcon} />
                  <span>Czat z agentem</span>
                </button>
                {onPickPrompt && (
                  <details className={styles.sidebarSubDetails}>
                    <summary className={styles.sidebarDetailsSummary}>
                      <span className={styles.sidebarSummaryLabel}>
                        <IconZap size={15} className={styles.navIcon} />
                        <span>Szybkie akcje czatu</span>
                      </span>
                    </summary>
                    <div className={styles.sidebarDetailsList}>
                      <button
                        type="button"
                        className={styles.sidebarPromptBtn}
                        disabled={quickPromptsDisabled}
                        onClick={() => {
                          onPickPrompt(REACT_SCENARIO_PROMPT);
                          closeMobile();
                        }}
                      >
                        <IconCompass size={15} className={styles.navIcon} />
                        <span>Scenariusz: Kurs feryjny (4 kroki)</span>
                      </button>
                      <span className={styles.sidebarSubLabel}>
                        <IconPalette size={14} className={styles.navIcon} />
                        <span>Podpowiedzi grafik</span>
                      </span>
                      {IMAGE_SUGGESTIONS.map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          className={styles.sidebarPromptBtn}
                          disabled={quickPromptsDisabled}
                          onClick={() => {
                            onPickPrompt(suggestion);
                            closeMobile();
                          }}
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </details>
                )}
                <button
                  type="button"
                  className={
                    isHome && activeHomeMode === "analysis"
                      ? styles.sidebarItemActive
                      : styles.sidebarItem
                  }
                  onClick={() => {
                    onSelectHomeMode("analysis");
                    closeMobile();
                  }}
                >
                  <IconAnalysis size={17} className={styles.navIcon} />
                  <span>Analiza wiadomości</span>
                </button>
              </>
            ) : (
              <>
                <Link href="/" className={styles.sidebarItem} onClick={closeMobile}>
                  <IconChat size={17} className={styles.navIcon} />
                  <span>Czat z agentem</span>
                </Link>
                <Link href="/?tab=analysis" className={styles.sidebarItem} onClick={closeMobile}>
                  <IconAnalysis size={17} className={styles.navIcon} />
                  <span>Analiza wiadomości</span>
                </Link>
              </>
            )}
          </nav>
        </div>

        <div className={styles.sidebarSection}>
          <span className={styles.sidebarSectionLabel}>Funkcje i pamięć</span>
          <nav className={styles.sidebarNav}>
            {isAdmin && (
              <Link
                href="/upload"
                aria-current={pathname === "/upload" ? "page" : undefined}
                className={pathname === "/upload" ? styles.sidebarItemActive : styles.sidebarItem}
                onClick={closeMobile}
              >
                <IconKnowledge size={17} className={styles.navIcon} />
                <span>Baza wiedzy</span>
              </Link>
            )}
            <Link
              href="/history"
              aria-current={pathname === "/history" ? "page" : undefined}
              className={pathname === "/history" ? styles.sidebarItemActive : styles.sidebarItem}
              onClick={closeMobile}
            >
              <IconHistory size={17} className={styles.navIcon} />
              <span>Historia rozmów</span>
            </Link>
            <Link
              href="/profile"
              aria-current={pathname === "/profile" ? "page" : undefined}
              className={pathname === "/profile" ? styles.sidebarItemActive : styles.sidebarItem}
              onClick={closeMobile}
            >
              <IconProfile size={17} className={styles.navIcon} />
              <span>Profil i preferencje</span>
            </Link>
            <Link
              href="/dashboard"
              aria-current={pathname === "/dashboard" ? "page" : undefined}
              className={pathname === "/dashboard" ? styles.sidebarItemActive : styles.sidebarItem}
              onClick={closeMobile}
            >
              <IconDashboard size={17} className={styles.navIcon} />
              <span>Dashboard</span>
            </Link>
            <Link
              href="/email-triage"
              aria-current={pathname === "/email-triage" ? "page" : undefined}
              className={
                pathname === "/email-triage" ? styles.sidebarItemActive : styles.sidebarItem
              }
              onClick={closeMobile}
            >
              <IconMail size={17} className={styles.navIcon} />
              <span>Triage</span>
            </Link>
            <Link
              href="/misje"
              aria-current={pathname === "/misje" ? "page" : undefined}
              className={pathname === "/misje" ? styles.sidebarItemActive : styles.sidebarItem}
              onClick={closeMobile}
            >
              <IconMission size={17} className={styles.navIcon} />
              <span>Misje</span>
            </Link>
            <Link
              href="/briefings"
              aria-current={pathname === "/briefings" ? "page" : undefined}
              className={pathname === "/briefings" ? styles.sidebarItemActive : styles.sidebarItem}
              onClick={closeMobile}
            >
              <IconBriefing size={17} className={styles.navIcon} />
              <span>Briefingi</span>
            </Link>
            <Link
              href="/start"
              aria-current={pathname === "/start" ? "page" : undefined}
              className={pathname === "/start" ? styles.sidebarItemActive : styles.sidebarItem}
              onClick={closeMobile}
            >
              <IconCompass size={17} className={styles.navIcon} />
              <span>Strona powitalna</span>
            </Link>
            {isAdmin && (
              <Link
                href="/admin/dashboard"
                aria-current={pathname.startsWith("/admin") ? "page" : undefined}
                className={
                  pathname.startsWith("/admin") ? styles.sidebarItemActive : styles.sidebarItem
                }
                onClick={closeMobile}
              >
                <IconShield size={17} className={styles.navIcon} />
                <span>Panel</span>
              </Link>
            )}
          </nav>
        </div>

        <div className={styles.sidebarFooter}>
          {resolvedUser && (
            <div
              className={styles.sidebarUserEmail}
              title={resolvedUser.email ?? resolvedUser.displayName}
            >
              {showAvatarImg ? (
                <img
                  src={resolvedUser.avatarUrl!}
                  alt={resolvedUser.displayName}
                  referrerPolicy="no-referrer"
                  width={24}
                  height={24}
                  className={styles.userAvatar}
                  onError={() => setFailedAvatarUrl(resolvedUser.avatarUrl)}
                />
              ) : (
                <span className={styles.userAvatarFallback} aria-hidden="true">
                  {resolvedUser.initial}
                </span>
              )}
              <span className={styles.userEmailText}>{resolvedUser.displayName}</span>
            </div>
          )}
          <button
            className={styles.secondary}
            type="button"
            onClick={handleLogout}
            disabled={leaving}
          >
            <IconLogout size={17} className={styles.navIcon} />
            <span>{leaving ? "Wylogowywanie…" : "Wyloguj"}</span>
          </button>
        </div>
      </aside>

      <div className={styles.contentArea}>
        <div className={styles.topRightBar}>
          {resolvedUser && (
            <div
              className={styles.userBadge}
              title={resolvedUser.email ?? resolvedUser.displayName}
            >
              {showAvatarImg ? (
                <img
                  src={resolvedUser.avatarUrl!}
                  alt={resolvedUser.displayName}
                  referrerPolicy="no-referrer"
                  width={24}
                  height={24}
                  className={styles.userAvatar}
                  onError={() => setFailedAvatarUrl(resolvedUser.avatarUrl)}
                />
              ) : (
                <span className={styles.userAvatarFallback} aria-hidden="true">
                  {resolvedUser.initial}
                </span>
              )}
              <span className={styles.userEmailText}>{resolvedUser.displayName}</span>
            </div>
          )}
          <ThemeToggle />
          <AppearanceSettings />
        </div>
        <main className={styles.contentInner}>{children}</main>
      </div>
    </div>
  );
}
