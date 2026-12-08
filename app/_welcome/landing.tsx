import type { CSSProperties } from "react";
import Link from "next/link";
import { LOGIN_HREF, PRODUCT_NAME, SIGNUP_HREF } from "@/lib/landing-content";
import { AUDIENCE, DEMO, FAQ, FEATURES, FINAL, HERO, PROBLEM, STEPS } from "./content";
import styles from "./landing.module.css";
import RevealController from "./reveal-controller";
import ThemeToggle from "../theme-toggle";

// Strona powitalna pod adresem „/” dla osób niezalogowanych (app/page.tsx). Zwykły komponent serwerowy: nie wywołuje modelu
// i nie czyta danych z bazy. Ruch to czysty CSS (landing.module.css), a jedyny kod w przeglądarce to RevealController.

const WORD_STEP_MS = 55;

// Opóźnienie wejścia danego elementu przy przewijaniu (zmienna CSS --rd).
const delay = (ms: number) => ({ "--rd": `${ms}ms` }) as CSSProperties;

// Tekst „pisany” słowo po słowie: każde słowo pojawia się z kolejnym opóźnieniem (przezroczystość i niewielkie przesunięcie).
function Typed({ text, startMs }: { text: string; startMs: number }) {
  const words = text.split(" ");
  return (
    <>
      {words.map((word, i) => (
        <span key={i}>
          <span className={styles.word} style={{ animationDelay: `${startMs + i * WORD_STEP_MS}ms` }}>
            {word}
          </span>
          {i < words.length - 1 ? " " : ""}
        </span>
      ))}
    </>
  );
}

// Czas (ms): pytanie zaczyna się pisać po 0,7 s, odpowiedź po 2,9 s (po krótkim „agent pisze”).
const QUESTION_START = 700;
const ANSWER_START = 2900;

export default function Landing() {
  return (
    <div className={styles.page}>
      <a className={styles.skip} href="#tresc">
        Przejdź do treści
      </a>
      <RevealController />

      {/* 1. Góra strony: nagłówek, jedno zdanie wyjaśnienia, przycisk i przykład rozmowy */}
      <header className={styles.hero}>
        <div className={styles.heroBg} aria-hidden="true">
          <div className={styles.gridWrap}>
            <div className={styles.grid} />
          </div>
          <div className={`${styles.glow} ${styles.glowA}`} />
          <div className={`${styles.glow} ${styles.glowB}`} />
          <svg className={`${styles.shape} ${styles.shapeA}`} viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="12" y="12" width="76" height="76" rx="22" />
          </svg>
          <svg className={`${styles.shape} ${styles.shapeB}`} viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="2.4">
            <circle cx="50" cy="50" r="38" />
          </svg>
        </div>

        <div className={`${styles.inner} ${styles.header}`}>
          <Link href="/" className={styles.brand}>
            <span className={styles.brandMark} aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </span>
            {PRODUCT_NAME}
          </Link>
          <div className={styles.headerTools}>
            <ThemeToggle />
            <Link href={LOGIN_HREF} className={styles.headerLink}>
              {FINAL.login}
            </Link>
          </div>
        </div>

        <div className={`${styles.inner} ${styles.heroGrid}`} id="tresc">
          <div>
            <p className={`${styles.eyebrow} ${styles.enter}`}>{HERO.eyebrow}</p>
            <h1 className={`${styles.h1} ${styles.enter}`} style={{ animationDelay: "90ms" }}>
              <span className={styles.h1Line}>{HERO.line1}</span>
              <span className={styles.h1Accent}>{HERO.line2}</span>
            </h1>
            <p className={`${styles.lead} ${styles.enter}`} style={{ animationDelay: "180ms" }}>
              {HERO.lead}
            </p>
            <div className={`${styles.ctaRow} ${styles.enter}`} style={{ animationDelay: "270ms" }}>
              <Link href={SIGNUP_HREF} className={styles.btn}>
                {HERO.cta}
              </Link>
              <Link href={LOGIN_HREF} className={styles.textLink}>
                {HERO.login}
              </Link>
            </div>
            <p className={`${styles.note} ${styles.enter}`} style={{ animationDelay: "340ms" }}>
              {HERO.note}
            </p>
          </div>

          <figure className={styles.demo} aria-label={DEMO.title}>
            <figcaption className={styles.demoHead}>
              <span className={styles.pill}>{DEMO.label}</span>
              <span>{DEMO.title}</span>
            </figcaption>
            <p className={`${styles.bubble} ${styles.userBubble}`}>
              <Typed text={DEMO.question} startMs={QUESTION_START} />
            </p>
            <p className={`${styles.bubble} ${styles.agentBubble}`}>
              <span className={styles.dots} aria-hidden="true">
                <span className={styles.dot} />
                <span className={styles.dot} />
                <span className={styles.dot} />
              </span>
              <Typed text={DEMO.answer} startMs={ANSWER_START} />
            </p>
          </figure>
        </div>
      </header>

      <main>
        {/* 2. Problem i rezultat */}
        <section className={`${styles.section} ${styles.problem}`} aria-labelledby="problem-title">
          <div className={styles.inner}>
            <div data-reveal="up">
              <h2 id="problem-title" className={styles.h2}>
                {PROBLEM.title}
              </h2>
            </div>
            <div className={styles.problemGrid}>
              <div data-reveal="left">
                <span className={styles.labelSmall}>{PROBLEM.todayLabel}</span>
                <p className={styles.today}>{PROBLEM.today}</p>
              </div>
              <div data-reveal="right" style={delay(160)}>
                <span className={`${styles.labelSmall} ${styles.labelYellow}`}>{PROBLEM.withLabel}</span>
                <p className={styles.with}>
                  {PROBLEM.withParts[0]}
                  <strong>{PROBLEM.withParts[1]}</strong>
                  {PROBLEM.withParts[2]}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Trzy rzeczy, które agent potrafi */}
        <section className={`${styles.section} ${styles.features}`} aria-labelledby="features-title">
          <div className={styles.inner}>
            <div data-reveal="up">
              <h2 id="features-title" className={styles.h2}>
                {FEATURES.title}
              </h2>
            </div>
            <div className={styles.rows}>
              {FEATURES.items.map((item, i) => (
                <div
                  key={item.number}
                  className={`${styles.row} ${i % 2 === 1 ? styles.rowFlip : ""}`}
                  data-reveal={i % 2 === 1 ? "right" : "left"}
                >
                  <div className={styles.rule} aria-hidden="true">
                    <div className={styles.ruleBar} />
                  </div>
                  <p className={styles.num} aria-hidden="true">
                    {item.number}
                  </p>
                  <div className={styles.rowBody}>
                    <h3 className={styles.rowTitle}>{item.title}</h3>
                    <p className={styles.rowText}>{item.text}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className={styles.ribbon} data-reveal="up">
              <span className={styles.ribbonLabel}>{FEATURES.extraLabel}</span>
              <p className={styles.ribbonText}>{FEATURES.extra}</p>
            </div>
          </div>
        </section>

        {/* 4. Jak zacząć: trzy kroki (jasna sekcja dla rytmu strony) */}
        <section className={`${styles.section} ${styles.steps}`} aria-labelledby="steps-title">
          <div className={styles.inner}>
            <div data-reveal="down">
              <h2 id="steps-title" className={styles.h2}>
                {STEPS.title}
              </h2>
            </div>
            <div className={styles.stepWrap} data-reveal="fade">
              <div className={styles.stepLine} aria-hidden="true">
                <div className={styles.stepLineBar} />
              </div>
              <ol className={styles.stepList}>
                {STEPS.items.map((step, i) => (
                  <li key={step.number} className={styles.step} data-reveal="up" style={delay(i * 160)}>
                    <span className={styles.disc} aria-hidden="true">
                      {step.number}
                    </span>
                    <h3 className={styles.stepTitle}>{step.title}</h3>
                    <p className={styles.stepText}>{step.text}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* 5. Dla kogo */}
        <section className={`${styles.section} ${styles.audience}`} aria-labelledby="audience-title">
          <div className={styles.inner}>
            <div data-reveal="up">
              <h2 id="audience-title" className={styles.h2}>
                {AUDIENCE.title}
              </h2>
            </div>
            <div className={styles.situations}>
              {AUDIENCE.items.map((item, i) => (
                <div key={item.label} className={styles.situation} data-reveal={i === 0 ? "left" : i === 1 ? "up" : "right"}>
                  <span className={styles.situationLabel}>{item.label}</span>
                  <p className={styles.situationText}>{item.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. Pytania i odpowiedzi */}
        <section className={`${styles.section} ${styles.faq}`} aria-labelledby="faq-title">
          <div className={`${styles.inner} ${styles.faqGrid}`}>
            <div data-reveal="left">
              <h2 id="faq-title" className={styles.h2}>
                {FAQ.title}
              </h2>
            </div>
            <div className={styles.faqList} data-reveal="up" style={delay(120)}>
              {FAQ.items.map((item) => (
                <details key={item.q} className={styles.qa}>
                  <summary>{item.q}</summary>
                  <p className={styles.qaAnswer}>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* 7. Powtórzony przycisk */}
        <section className={styles.cta} aria-labelledby="cta-title">
          <span className={`${styles.ctaShape} ${styles.ctaShapeA}`} aria-hidden="true" />
          <span className={`${styles.ctaShape} ${styles.ctaShapeB}`} aria-hidden="true" />
          <div className={styles.inner} data-reveal="up">
            <h2 id="cta-title" className={styles.ctaTitle}>
              {FINAL.title}
            </h2>
            <Link href={SIGNUP_HREF} className={`${styles.btn} ${styles.btnDark}`}>
              {FINAL.cta}
            </Link>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.inner} ${styles.footerInner}`}>
          <Link href="/" className={styles.brand}>
            <span className={styles.brandMark} aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </span>
            {PRODUCT_NAME}
          </Link>
          <p className={styles.footerText}>{FINAL.footer}</p>
          <Link href={LOGIN_HREF} className={styles.textLink}>
            {FINAL.login}
          </Link>
        </div>
      </footer>
    </div>
  );
}
