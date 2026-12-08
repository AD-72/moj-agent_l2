"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { AccountInfo } from "@/lib/account-types";
import { formatRetrieved } from "@/lib/sources";
import type { MissionOutput, MissionResponse, MissionRunSummary, PublicMission } from "@/lib/mission-types";
import { cacheKey, readCachedResult, saveCachedResult } from "@/lib/mission-cache";
import { missionOutputToText } from "@/lib/mission-text";
import AccountBar from "../account";
import pageStyles from "../page.module.css";
import ThemeToggle from "../theme-toggle";
import styles from "./missions.module.css";

// Link tylko do stron http/https (adresy pochodzą z wyszukiwania, więc przepuszczamy nic innego, np. javascript:).
function safeHref(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

// Ogólny widok wyniku misji: sekcje w podanej kolejności (akapity, punkty, linki).
function MissionResult({
  output,
  fromCache,
  historyLabel,
  saveWarning,
  busy,
  onRerun,
}: {
  output: MissionOutput;
  fromCache: boolean;
  historyLabel: string | null;
  saveWarning: boolean;
  busy: boolean;
  onRerun: () => void;
}) {
  const [copied, setCopied] = useState(false);

  // „Kopiuj jako tekst”: cały wynik (tytuł, sekcje, tabela, źródła z adresami, data) jako zwykły tekst w schowku.
  // Bez dostępu do schowka (np. strona bez https) zaznaczamy tekst w ukrytym polu.
  async function copyAsText() {
    const text = missionOutputToText(output, formatRetrieved(output.generatedAt));
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
      } finally {
        document.body.removeChild(area);
      }
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <section className={styles.result} aria-label="Wynik misji">
      <h2 className={styles.resultTitle}>{output.title}</h2>
      <div className={styles.resultActions}>
        <button className={pageStyles.secondary} type="button" onClick={() => void copyAsText()}>
          {copied ? "Skopiowano" : "Kopiuj jako tekst"}
        </button>
        <button className={pageStyles.secondary} type="button" onClick={onRerun} disabled={busy}>
          Uruchom od nowa
        </button>
      </div>
      {historyLabel && (
        <p className={styles.cacheNote} role="status">
          To zapisany wynik z {historyLabel}. Kliknij „Uruchom od nowa”, żeby wykonać misję jeszcze raz na tych samych danych z formularza.
        </p>
      )}
      {saveWarning && (
        <p className={styles.notice} role="status">
          Wynik nie został zapisany w historii wykonań (zapis się nie udał). Skopiuj go, jeśli jest potrzebny.
        </p>
      )}
      {fromCache && (
        <p className={styles.cacheNote} role="status">
          To ten sam wynik co poprzednio dla tych samych danych (zapisany tylko w tej karcie przeglądarki), więc rekomendacja i
          źródła się nie zmieniają. Kliknij „Uruchom od nowa”, żeby agent przeszukał internet jeszcze raz. Wynik może się wtedy
          zmienić, bo strony w internecie i wyniki wyszukiwania się zmieniają.
        </p>
      )}
      {output.notice && (
        <p className={styles.notice} role="status">
          {output.notice}
        </p>
      )}
      {output.sections.map((section) => (
        <div key={section.title} className={styles.section}>
          <h3 className={styles.sectionTitle}>{section.title}</h3>
          {section.paragraphs?.map((paragraph, i) => (
            <p key={i} className={styles.paragraph}>
              {paragraph}
            </p>
          ))}
          {section.table && (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    {section.table.columns.map((column, i) => (
                      <th key={i} scope="col">
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {section.table.rows.map((row, i) => (
                    <tr key={i}>
                      <th scope="row">{row.label}</th>
                      {row.cells.map((cell, j) => (
                        <td key={j} className={cell === "brak danych" ? styles.noData : undefined}>
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {section.bullets && section.bullets.length > 0 && (
            <ul className={styles.list}>
              {section.bullets.map((bullet, i) => (
                <li key={i}>{bullet}</li>
              ))}
            </ul>
          )}
          {section.links && section.links.length > 0 && (
            <ol className={styles.list} {...(section.ordered ? {} : { style: { listStyle: "disc" } })}>
              {section.links.map((link) => {
                const href = safeHref(link.url);
                return (
                  <li key={link.url}>
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer">
                        {link.title}
                      </a>
                    ) : (
                      link.title
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {!section.paragraphs?.length && !section.bullets?.length && !section.links?.length && !section.table && section.empty && (
            <p className={styles.empty}>{section.empty}</p>
          )}
        </div>
      ))}
      {formatRetrieved(output.generatedAt) && (
        <p className={styles.timestamp}>Misja wykonana: {formatRetrieved(output.generatedAt)}</p>
      )}
      <p className={styles.note}>To tylko tekst do przeczytania. Aplikacja niczego nie zapisuje ani nie wysyła.</p>
    </section>
  );
}

// Pięć ostatnich zapisanych wykonań misji (najnowsze pierwsze) z datą. Kliknięcie otwiera zapisany wynik w widoku wyniku.
function RecentRuns({
  missionId,
  version,
  disabled,
  onOpen,
}: {
  missionId: string;
  // Zmiana tej liczby odświeża listę (po zapisaniu nowego wykonania).
  version: number;
  disabled: boolean;
  onOpen: (run: MissionRunSummary) => void;
}) {
  const [runs, setRuns] = useState<MissionRunSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/missions/runs?mission=${encodeURIComponent(missionId)}`, { signal: controller.signal })
      .then(async (res) => {
        if (res.status === 401) {
          window.location.assign("/login?next=%2Fmisje"); // sesja wygasła
          return;
        }
        if (!res.ok) throw new Error((await res.text()) || String(res.status));
        const data = (await res.json()) as { runs?: MissionRunSummary[] };
        setRuns(Array.isArray(data.runs) ? data.runs : []);
        setError(null);
      })
      .catch((e) => {
        if ((e as { name?: string }).name === "AbortError") return;
        setError("Nie udało się wczytać zapisanych wykonań.");
      });
    return () => controller.abort();
  }, [missionId, version]);

  return (
    <section className={styles.runs} aria-label="Ostatnie wykonania">
      <h3 className={styles.runsTitle}>Ostatnie wykonania</h3>
      {error && (
        <p className={pageStyles.error} role="alert">
          {error}
        </p>
      )}
      {!error && runs === null && <p className={styles.empty}>Wczytuję…</p>}
      {!error && runs !== null && runs.length === 0 && <p className={styles.empty}>Brak zapisanych wykonań. Pierwszy wynik zapisze się po uruchomieniu misji.</p>}
      {runs !== null && runs.length > 0 && (
        <ol className={styles.runsList}>
          {runs.map((run) => (
            <li key={run.id}>
              <button type="button" className={styles.runItem} onClick={() => onOpen(run)} disabled={disabled}>
                <span className={styles.runDate}>{formatRetrieved(run.date ?? undefined) ?? "bez daty"}</span>
                {run.preview && <span className={styles.runPreview}>{run.preview}</span>}
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default function Missions({ account, missions }: { account: AccountInfo; missions: PublicMission[] }) {
  const [selectedId, setSelectedId] = useState(missions[0]?.id ?? "");
  const mission = missions.find((m) => m.id === selectedId) ?? missions[0];
  // Wartości pól wszystkich misji (klucz: id misji, potem nazwa pola), żeby przełączanie misji nie kasowało wpisanego tekstu.
  const [values, setValues] = useState<Record<string, Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [output, setOutput] = useState<MissionOutput | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Czy pokazany wynik pochodzi z zapisu dla tych samych danych (a nie z nowego uruchomienia).
  const [fromCache, setFromCache] = useState(false);
  // Wynik otwarty z listy „Ostatnie wykonania” (data wykonania do pokazania) i odświeżanie tej listy po nowym zapisie.
  const [historyLabel, setHistoryLabel] = useState<string | null>(null);
  const [runsVersion, setRunsVersion] = useState(0);
  // Wykonanie się udało, ale nie zapisało się w historii.
  const [saveWarning, setSaveWarning] = useState(false);

  if (!mission) {
    return <p className={pageStyles.error}>Brak dostępnych misji.</p>;
  }

  const input = values[mission.id] ?? {};
  const filled = mission.fields.every((field) => (input[field.name] ?? "").trim().length > 0);
  const canRun = filled && !busy;

  // Otwiera zapisany wynik z listy „Ostatnie wykonania” w tym samym widoku wyniku.
  function openSavedRun(run: MissionRunSummary) {
    if (busy) return;
    setError(null);
    setOutput(run.output);
    setFromCache(false);
    setSaveWarning(false);
    setHistoryLabel(formatRetrieved(run.date ?? undefined) ?? "bez daty");
  }

  function selectMission(id: string) {
    if (busy) return;
    setSelectedId(id);
    setOutput(null);
    setError(null);
    setFromCache(false);
    setHistoryLabel(null);
    setSaveWarning(false);
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void runMission(false);
  }

  // `fresh`: true = uruchom misję od nowa (przycisk „Uruchom od nowa”), false = jeśli te same dane były już użyte w tej karcie,
  // pokaż zapisany wynik bez ponownego szukania, dzięki czemu kolejne uruchomienia dają ten sam wynik.
  async function runMission(fresh: boolean) {
    if (!mission || !canRun) return;
    const key = cacheKey(mission.id, mission.fields.map((field) => field.name), input);
    if (!fresh) {
      const cached = readCachedResult(key);
      if (cached) {
        setError(null);
        setOutput(cached);
        setFromCache(true);
        setHistoryLabel(null);
        setSaveWarning(false);
        return;
      }
    }
    setBusy(true);
    setError(null);
    setOutput(null);
    setFromCache(false);
    setHistoryLabel(null);
    setSaveWarning(false);
    try {
      const res = await fetch("/api/missions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mission: mission.id, input }),
      });
      if (res.status === 401) {
        window.location.assign("/login?next=%2Fmisje"); // sesja wygasła
        return;
      }
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        // Błędy walidacji i konfiguracji wracają jako zwykły tekst po polsku.
        setError((await res.text()) || "Nie udało się uruchomić misji. Spróbuj ponownie za chwilę.");
        return;
      }
      const data = (await res.json()) as MissionResponse;
      if (!data.ok) {
        setError(data.error?.message || "Nie udało się uruchomić misji. Spróbuj ponownie za chwilę.");
        return;
      }
      setOutput(data.output);
      saveCachedResult(key, data.output);
      // Wynik zapisany w historii: odświeżamy listę. Gdy zapis się nie udał, mówimy o tym pod wynikiem.
      if (data.saved === true) setRunsVersion((version) => version + 1);
      setSaveWarning(data.saved === false);
    } catch {
      setError("Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.");
    } finally {
      // Przycisk odblokowuje się zawsze: po wyniku i po każdym błędzie.
      setBusy(false);
    }
  }

  return (
    <>
      <header className={pageStyles.header}>
        <div className={pageStyles.brand}>
          <span className={pageStyles.logo} aria-hidden />
          <div>
            <h1 className={pageStyles.title}>Misje</h1>
            <p className={pageStyles.subtitle}>
              Zadania, które agent wykonuje od danych wejściowych do gotowego wyniku. Wynik to tekst do przeczytania.
            </p>
          </div>
        </div>
        <div className={pageStyles.headerActions}>
          <Link href="/" className={pageStyles.headerLink}>
            ← Wróć do czatu
          </Link>
          <ThemeToggle />
          <AccountBar account={account} />
        </div>
      </header>

      <div className={styles.layout}>
        <nav className={styles.missionList} aria-label="Lista misji">
          {missions.map((m) => (
            <button
              key={m.id}
              type="button"
              className={m.id === mission.id ? styles.missionActive : styles.missionItem}
              aria-pressed={m.id === mission.id}
              onClick={() => selectMission(m.id)}
              disabled={busy}
            >
              <span className={styles.missionName}>{m.name}</span>
            </button>
          ))}
        </nav>

        <div className={styles.panel}>
          <h2 className={styles.missionTitle}>{mission.name}</h2>
          <p className={styles.description}>{mission.description}</p>
          {mission.details && (
            <details className={styles.details}>
              <summary>Opis misji: cel, narzędzia, wynik i co sprawdzić</summary>
              <dl className={styles.detailsList}>
                <dt>Cel</dt>
                <dd>{mission.details.goal}</dd>
                <dt>Dostępne narzędzia</dt>
                <dd>{mission.details.tools}</dd>
                <dt>Format wyniku</dt>
                <dd>{mission.details.resultFormat}</dd>
                <dt>Co sprawdzić przed użyciem wyniku</dt>
                <dd>
                  <ul className={styles.list}>
                    {mission.details.checkBeforeUse.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </dd>
              </dl>
            </details>
          )}

          <form className={styles.form} onSubmit={handleSubmit}>
            {mission.fields.map((field) => {
              const value = input[field.name] ?? "";
              return (
                <label key={field.name} className={styles.field}>
                  <span>{field.label}</span>
                  {field.multiline ? (
                    <textarea
                      className={`${pageStyles.textarea} ${styles.bigText}`}
                      rows={12}
                      value={value}
                      maxLength={field.maxLength}
                      placeholder={field.placeholder}
                      disabled={busy}
                      onChange={(e) =>
                        setValues((current) => ({
                          ...current,
                          [mission.id]: { ...(current[mission.id] ?? {}), [field.name]: e.target.value },
                        }))
                      }
                    />
                  ) : (
                    <input
                      className={pageStyles.input}
                      value={value}
                      maxLength={field.maxLength}
                      placeholder={field.placeholder}
                      autoComplete="off"
                      disabled={busy}
                      onChange={(e) =>
                        setValues((current) => ({
                          ...current,
                          [mission.id]: { ...(current[mission.id] ?? {}), [field.name]: e.target.value },
                        }))
                      }
                    />
                  )}
                  {value.trim() === "" && field.emptyMessage && <span className={styles.emptyHint}>{field.emptyMessage}</span>}
                  <span className={styles.counter}>
                    {value.length}/{field.maxLength}
                  </span>
                </label>
              );
            })}
            <div className={styles.formRow}>
              <button className={pageStyles.button} type="submit" disabled={!canRun}>
                Uruchom misję
              </button>
              {busy && (
                <span className={styles.working} role="status">
                  Agent pracuje…
                </span>
              )}
            </div>
          </form>

          {error && (
            <p className={pageStyles.error} role="alert">
              {error}
            </p>
          )}

          {output && (
            <MissionResult
              output={output}
              fromCache={fromCache}
              historyLabel={historyLabel}
              saveWarning={saveWarning}
              busy={busy}
              onRerun={() => void runMission(true)}
            />
          )}

          {mission.savesRuns && (
            <RecentRuns missionId={mission.id} version={runsVersion} disabled={busy} onOpen={openSavedRun} />
          )}
        </div>
      </div>
    </>
  );
}
