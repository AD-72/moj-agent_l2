"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import styles from "./landing.module.css";
import ThemeToggle from "./theme-toggle";

export const PRODUCT_EXAMPLE_QUESTION =
  "Sprawdź termin ferii zimowych 2026 w województwie mazowieckim, wyceń pakiet 5 zajęć egzaminacyjnych po 90 minut i zapisz w notatkach gotowy szkic oferty.";

const DEMO_ANSWER_LINES = [
  "Ferie zimowe 2026 (mazowieckie): 19 stycznia – 1 lutego 2026",
  "Wycena: 5 × 240 zł = 1 200 zł (zajęcia egzaminacyjne, 90 min)",
  "Zapisano prywatną notatkę z gotowym szkicem oferty dla rodzica",
];

const FAQ_ITEMS = [
  {
    q: "Co dzieje się z moimi danymi i notatkami?",
    a: "Rozmowy, zapisane preferencje i notatki są przypisane wyłącznie do Twojego konta w bazie Supabase i chronione regułami dostępu wiersz po wierszu (RLS). Inna zalogowana osoba ich nie zobaczy.",
  },
  {
    q: "Czy asystent sam wysyła maile albo zmienia mój kalendarz?",
    a: "Nie. Każda odpowiedź, wynik sortowania maili i szkic oferty wymagają Twojego zatwierdzenia. Kalendarz Google jest łączony wyłącznie w trybie odczytu.",
  },
  {
    q: "Jakie są limity korzystania?",
    a: "Każde konto ma własny licznik: do 50 wywołań na godzinę oraz dzienny limit zużycia, który odnawia się o północy czasu polskiego.",
  },
  {
    q: "Czy muszę coś instalować?",
    a: "Nie. Wszystko działa w przeglądarce na komputerze i telefonie — wystarczy założyć konto e-mailem albo przez Google.",
  },
];

interface LandingPageProps {
  isLoggedIn?: boolean;
}

export default function LandingPage({ isLoggedIn = false }: LandingPageProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [motionReady, setMotionReady] = useState(false);
  const [typedLength, setTypedLength] = useState(PRODUCT_EXAMPLE_QUESTION.length);
  const [showAnswer, setShowAnswer] = useState(true);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) {
      return;
    }

    // 1. Płynne „pisanie” przykładu w Hero (bez migotania i bez pustego SSR).
    setTypedLength(0);
    setShowAnswer(false);

    let charIndex = 0;
    const stepMs = 18;
    const timer = window.setInterval(() => {
      charIndex += 2;
      if (charIndex >= PRODUCT_EXAMPLE_QUESTION.length) {
        setTypedLength(PRODUCT_EXAMPLE_QUESTION.length);
        window.clearInterval(timer);
        window.setTimeout(() => setShowAnswer(true), 260);
      } else {
        setTypedLength(charIndex);
      }
    }, stepMs);

    // 2. Animacje wejścia kolejnych sekcji przy przewijaniu.
    const root = rootRef.current;
    if (!root) {
      return () => window.clearInterval(timer);
    }

    setMotionReady(true);
    const targets = root.querySelectorAll<HTMLElement>("[data-reveal]");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add(styles.isVisible);
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.06, rootMargin: "0px 0px 40px 0px" },
    );

    for (const el of targets) {
      observer.observe(el);
    }

    return () => {
      window.clearInterval(timer);
      observer.disconnect();
    };
  }, []);

  const displayedQuestion = PRODUCT_EXAMPLE_QUESTION.slice(0, typedLength);
  const isTyping = typedLength < PRODUCT_EXAMPLE_QUESTION.length;

  return (
    <div
      ref={rootRef}
      className={`${styles.landingRoot} ${motionReady ? styles.motionReady : ""}`}
    >
      <div className={styles.bgCanvas} aria-hidden="true">
        <svg className={styles.bgFloatOne} viewBox="0 0 200 200" fill="none">
          <rect
            x="24"
            y="24"
            width="152"
            height="152"
            rx="28"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <line x1="24" y1="100" x2="176" y2="100" stroke="currentColor" strokeWidth="1.2" />
          <line x1="100" y1="24" x2="100" y2="176" stroke="currentColor" strokeWidth="1.2" />
        </svg>
        <svg className={styles.bgFloatTwo} viewBox="0 0 200 200" fill="none">
          <circle cx="100" cy="100" r="76" stroke="currentColor" strokeWidth="1.5" />
          <circle
            cx="100"
            cy="100"
            r="46"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeDasharray="6 6"
          />
        </svg>
      </div>

      <header className={styles.header}>
        <div className={`${styles.container} ${styles.navInner}`}>
          <Link href="/" className={styles.brand}>
            <img
              src="/logo-pracownia.png"
              alt="Logo Pracowni z Oknem na Świat"
              width={34}
              height={34}
              className={styles.brandLogo}
            />
            <span className={styles.brandNameFull}>Asystent Pracowni z&nbsp;Oknem na&nbsp;Świat</span>
            <span className={styles.brandNameShort}>Pracownia</span>
          </Link>
          <div className={styles.navActions}>
            <Link href={isLoggedIn ? "/" : "/login"} className={styles.navLoginLink}>
              {isLoggedIn ? "Wróć do czatu" : "Zaloguj się"}
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main>
        {/* 1. Góra strony */}
        <section className={styles.hero} aria-label="Wprowadzenie">
          <div className={`${styles.container} ${styles.heroGrid}`}>
            <div className={styles.heroCopy}>
              <span className={styles.heroEyebrow}>
                <span className={styles.heroEyebrowDot} aria-hidden="true" />
                Pracownia z Oknem na Świat
              </span>
              <h1 className={styles.heroTitle}>
                Spokojne biuro edukacyjne. Odpowiedzi, plan i&nbsp;briefing w&nbsp;jednym miejscu.
              </h1>
              <p className={styles.heroLead}>
                Dla biura, nauczycieli i&nbsp;koordynatorów zajęć. Gotowe szkice ze źródłami,
                uporządkowany tydzień z&nbsp;kalendarza i&nbsp;poranne informacje o&nbsp;edukacji.
              </p>
              <div className={styles.heroActions}>
                <Link
                  href={isLoggedIn ? "/" : "/login?mode=register"}
                  className={styles.primaryCta}
                >
                  {isLoggedIn ? "Przejdź do czatu" : "Zacznij za darmo"}
                  <span aria-hidden="true">→</span>
                </Link>
                {!isLoggedIn && (
                  <Link href="/login" className={styles.secondaryLink}>
                    Mam już konto
                  </Link>
                )}
              </div>
            </div>

            <aside className={styles.demoCard} aria-label="Animowany przykład rozmowy">
              <div className={styles.demoHeader}>
                <span className={styles.demoLabel}>Przykład</span>
                <span className={styles.demoMeta}>widok rozmowy</span>
              </div>
              <div className={styles.demoMessages}>
                <div className={styles.demoUserBubble}>
                  {displayedQuestion}
                  {isTyping && <span className={styles.demoCursor} aria-hidden="true" />}
                </div>
                {!showAnswer && !isTyping && (
                  <div className={styles.demoPreparing} aria-hidden="true">
                    Przygotowuję odpowiedź…
                  </div>
                )}
                <div
                  className={`${styles.demoAssistantBubble} ${
                    showAnswer ? styles.demoAssistantVisible : styles.demoAssistantHidden
                  }`}
                >
                  {DEMO_ANSWER_LINES.map((line) => (
                    <div key={line} className={styles.demoAnswerRow}>
                      <span className={styles.demoBullet} aria-hidden="true" />
                      <span>{line}</span>
                    </div>
                  ))}
                  <div className={styles.demoSource}>📎 Źródło: Cennik Pracowni z Oknem na Świat</div>
                </div>
              </div>
            </aside>
          </div>
        </section>

        {/* 2. Problem i rezultat */}
        <section className={styles.section} aria-labelledby="section-contrast">
          <div className={styles.container}>
            <div className={styles.sectionHeader} data-reveal="">
              <span className={styles.sectionKicker}>Dlaczego to powstało</span>
              <h2 id="section-contrast" className={styles.sectionTitle}>
                Mniej przełączania kart, więcej spokoju w codziennej pracy
              </h2>
            </div>
            <div className={styles.contrastGrid}>
              <article className={`${styles.contrastBefore} ${styles.revealLeft}`} data-reveal="">
                <span className={styles.contrastTag}>Dziś jest tak</span>
                <p className={styles.contrastText}>
                  Rano czekają wiadomości od rodziców o&nbsp;ceny, ferie i&nbsp;wolne terminy.
                  Informacje są rozrzucone między pocztą, dokumentami i&nbsp;kalendarzem, więc
                  łatwo przeoczyć pilną sprawę albo zmianę w&nbsp;terminach egzaminów.
                </p>
              </article>
              <article className={`${styles.contrastAfter} ${styles.revealRight}`} data-reveal="">
                <span className={styles.contrastTag}>Z asystentem jest tak</span>
                <p className={styles.contrastText}>
                  W&nbsp;jednym miejscu dostajesz szkice odpowiedzi ze źródłem z&nbsp;bazy wiedzy,
                  plan tygodnia ułożony priorytetami z&nbsp;Kalendarza Google i&nbsp;krótki poranny
                  briefing edukacyjny.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* 3. Trzy rzeczy, które agent potrafi (układ asymetryczny) */}
        <section className={styles.section} aria-labelledby="section-capabilities">
          <div className={styles.container}>
            <div className={`${styles.sectionHeader} ${styles.revealUp}`} data-reveal="">
              <span className={styles.sectionKicker}>Co dostajesz w środku</span>
              <h2 id="section-capabilities" className={styles.sectionTitle}>
                Trzy rzeczy, które zdejmują z głowy codzienną rutynę
              </h2>
            </div>

            <div className={styles.bentoGrid}>
              <article className={`${styles.bentoFeatureWide} ${styles.revealUp}`} data-reveal="">
                <div>
                  <span className={styles.featureNumber}>01 · KORESPONDENCJA I WYCENY</span>
                  <h3 className={styles.featureTitle}>
                    Szkice odpowiedzi ze źródłem i porządek w skrzynce mailowej
                  </h3>
                  <p className={styles.featureDesc}>
                    Przygotowuje szkice odpowiedzi oraz wyceny zajęć 60 i 90 minut na podstawie
                    firmowej bazy wiedzy (zawsze z przypisem do dokumentu) i sortuje wklejone maile
                    według kategorii i priorytetu w widoku Triage.
                  </p>
                </div>
                <div className={styles.miniMock} aria-hidden="true">
                  <div className={styles.miniRow}>
                    <span>Problem z logowaniem na zajęcia</span>
                    <span className={styles.miniBadgeHigh}>Pilne</span>
                  </div>
                  <div className={styles.miniRow}>
                    <span>Zapytanie o koszt 5 lekcji egzaminacyjnych</span>
                    <span className={styles.miniBadgeMid}>Oferta</span>
                  </div>
                  <span className={styles.miniBadgeSrc}>📎 Źródło: Cennik i FAQ pracowni</span>
                </div>
              </article>

              <article className={`${styles.bentoCardPrimary} ${styles.revealLeft}`} data-reveal="">
                <div>
                  <span className={styles.featureNumber}>02 · KALENDARZ</span>
                  <h3 className={styles.featureTitle}>Plan tygodnia z Kalendarza Google</h3>
                  <p className={styles.featureDesc}>
                    Odczytuje Twoje prawdziwe wydarzenia z Kalendarza Google, układa je
                    priorytetami na każdy dzień roboczy i zapamiętuje poprawki, które wprowadzasz.
                  </p>
                </div>
                <span className={styles.miniBadgeSrc}>Tylko odczyt · bez zmian w kalendarzu</span>
              </article>

              <article className={`${styles.bentoCardWarm} ${styles.revealRight}`} data-reveal="">
                <div>
                  <span className={styles.featureNumber}>03 · PORANNY BRIEFING</span>
                  <h3 className={styles.featureTitle}>
                    Codzienne podsumowanie zmian w edukacji
                  </h3>
                  <p className={styles.featureDesc}>
                    Co rano zbiera informacje o zmianach w podstawie programowej, najbliższych
                    feriach i przerwach świątecznych oraz liczy dni do egzaminu ósmoklasisty i
                    matury.
                  </p>
                </div>
                <span className={styles.miniBadgeSrc}>Historia briefingów i podsumowanie tygodnia</span>
              </article>
            </div>
          </div>
        </section>

        {/* 4. Jak to działa w trzech krokach */}
        <section className={styles.section} aria-labelledby="section-steps">
          <div className={styles.container}>
            <div className={`${styles.sectionHeader} ${styles.revealUp}`} data-reveal="">
              <span className={styles.sectionKicker}>Start w minutę</span>
              <h2 id="section-steps" className={styles.sectionTitle}>
                Jak zacząć w trzech prostych krokach
              </h2>
            </div>
            <div className={`${styles.stepsStrip} ${styles.revealUp}`} data-reveal="">
              <div className={styles.stepItem}>
                <span className={styles.stepIndex}>01</span>
                <h3 className={styles.stepTitle}>Załóż konto</h3>
                <p className={styles.stepDesc}>
                  Zarejestruj się adresem e-mail albo kontem Google. Każde konto ma prywatną
                  historię rozmów i własne notatki.
                </p>
              </div>
              <div className={styles.stepItem}>
                <span className={styles.stepIndex}>02</span>
                <h3 className={styles.stepTitle}>Kliknij przykład</h3>
                <p className={styles.stepDesc}>
                  Po zalogowaniu w oknie rozmowy czeka gotowe pytanie. Jednym kliknięciem sprawdzisz
                  ferie, wycenę i zapis notatki.
                </p>
              </div>
              <div className={styles.stepItem}>
                <span className={styles.stepIndex}>03</span>
                <h3 className={styles.stepTitle}>Zadaj własne pytanie</h3>
                <p className={styles.stepDesc}>
                  Wklej wiadomości do posortowania w Triage, ułóż plan z kalendarza albo sprawdź
                  najnowszy poranny briefing.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 5. Dla kogo to jest */}
        <section className={styles.section} aria-labelledby="section-audience">
          <div className={styles.container}>
            <div className={`${styles.sectionHeader} ${styles.revealUp}`} data-reveal="">
              <span className={styles.sectionKicker}>Dla kogo to jest</span>
              <h2 id="section-audience" className={styles.sectionTitle}>
                Trzy codzienne sytuacje, w których pomaga od pierwszego dnia
              </h2>
            </div>
            <div className={`${styles.audienceList} ${styles.revealUp}`} data-reveal="">
              <div className={styles.audienceRow}>
                <span className={styles.audienceRole}>Zespół biura i sekretariat</span>
                <p className={styles.audienceSituation}>
                  Rano wpada kilka wiadomości o cenę zajęć dla grupy, fakturę i problem z
                  logowaniem. Wklejasz je do Triage i dostajesz kolejność spraw oraz uprzejme
                  szkice odpowiedzi gotowe do sprawdzenia.
                </p>
              </div>
              <div className={styles.audienceRow}>
                <span className={styles.audienceRole}>Nauczyciele i korepetytorzy</span>
                <p className={styles.audienceSituation}>
                  Masz lekcje i spotkania rozsiane po całym tygodniu. Łączysz Kalendarz Google i
                  dostajesz przejrzystą listę zadań z priorytetami na każdy dzień roboczy oraz
                  miejsce na prywatne notatki.
                </p>
              </div>
              <div className={styles.audienceRow}>
                <span className={styles.audienceRole}>Koordynatorzy zajęć</span>
                <p className={styles.audienceSituation}>
                  Chcesz być na bieżąco z rozporządzeniami, zmianami w podstawie programowej i
                  kalendarzem roku szkolnego. Otwierasz poranny briefing i masz wszystko w jednym
                  miejscu bez przeszukiwania portali.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 6. Pytania i odpowiedzi */}
        <section className={styles.section} aria-labelledby="section-faq">
          <div className={`${styles.container} ${styles.faqLayout}`}>
            <div className={`${styles.faqIntro} ${styles.revealLeft}`} data-reveal="">
              <span className={styles.sectionKicker}>Pytania i odpowiedzi</span>
              <h2 id="section-faq" className={styles.sectionTitle}>
                Najczęstsze pytania przed założeniem konta
              </h2>
              <p className={styles.faqLead}>
                Krótkie, konkretne zasady działania — bez obietnic bez pokrycia.
              </p>
            </div>
            <div className={`${styles.faqList} ${styles.revealRight}`} data-reveal="">
              {FAQ_ITEMS.map((item) => (
                <details key={item.q} className={styles.faqItem}>
                  <summary className={styles.faqQuestion}>
                    <span>{item.q}</span>
                    <span className={styles.faqPlus} aria-hidden="true">
                      +
                    </span>
                  </summary>
                  <p className={styles.faqAnswer}>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* 7. Dół strony i stopka */}
        <section className={styles.section} aria-label="Rozpocznij pracę">
          <div className={styles.container}>
            <div className={`${styles.finalCtaWrap} ${styles.revealUp}`} data-reveal="">
              <div className={styles.finalCtaText}>
                <h2 className={styles.finalCtaTitle}>
                  Sprawdź, jak wygląda spokojniejszy tydzień w pracowni
                </h2>
                <p className={styles.finalCtaSub}>
                  Załóż bezpłatne konto i wypróbuj gotowy przykład w oknie rozmowy.
                </p>
              </div>
              <Link
                href={isLoggedIn ? "/" : "/login?mode=register"}
                className={styles.primaryCta}
              >
                {isLoggedIn ? "Przejdź do czatu" : "Zacznij za darmo"}
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.container} ${styles.footerInner}`}>
          <span>Asystent Pracowni z Oknem na Świat</span>
          <span>Szkice odpowiedzi, plan tygodnia i poranny briefing edukacyjny</span>
        </div>
      </footer>
    </div>
  );
}
