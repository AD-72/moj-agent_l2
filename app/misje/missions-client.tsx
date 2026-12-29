"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { translateAuthError } from "@/lib/auth-redirect";
import { parseGoogleCalendarIcs } from "@/lib/ics-parser";
import {
  createEmptyRunsByMission,
  MAX_SAVED_RUNS_PER_MISSION,
  type SavedMissionRun,
} from "@/lib/mission-runs";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import {
  CALENDAR_SAMPLE_TEXT,
  COMPARISON_SAMPLE,
  formatMissionResultAsText,
  MAX_AUDIENCE_LENGTH,
  MAX_CALENDAR_INPUT_LENGTH,
  MAX_COMPANY_NAME_LENGTH,
  MAX_COMPARISON_CRITERIA,
  MAX_REPORT_TOPIC_LENGTH,
  MAX_WEEK_FOCUS_LENGTH,
  MIN_COMPARISON_CRITERIA,
  MISSIONS,
  parseCriteriaList,
  REPORT_SAMPLE_TOPIC,
  serializeCalendarPlanToInput,
  type CalendarPlanResultData,
  type CalendarTaskData,
  type ConfirmedTaskPriority,
  type MissionExecutionResult,
  type MissionId,
  type PriorityOverride,
  type SavedPriorityRule,
  type TaskPriority,
  type Weekday,
} from "@/lib/missions";
import { formatRetrieved } from "@/lib/sources";
import type { UserDisplayInfo } from "@/lib/user-display";
import AppShell from "../app-shell";
import styles from "../page.module.css";

interface MissionsClientProps {
  userDisplay?: UserDisplayInfo | null;
  initialMission?: MissionId;
  initialCalendarConnected?: boolean;
  autoFetchCalendar?: boolean;
  initialCalendarError?: string | null;
  initialRunsByMission?: Record<MissionId, SavedMissionRun[]>;
  initialPriorityRules?: SavedPriorityRule[];
}

interface EditableTask extends CalendarTaskData {
  _uid: string;
  originalPriority: TaskPriority;
}

interface EditableDay {
  dzien: Weekday;
  zadania: EditableTask[];
}

const PRIORITY_RANK: Record<TaskPriority, number> = {
  wysoki: 0,
  średni: 1,
  niski: 2,
};

function shiftPriority(current: TaskPriority, direction: "up" | "down"): TaskPriority {
  if (direction === "up") {
    if (current === "niski") return "średni";
    if (current === "średni") return "wysoki";
    return "wysoki";
  }
  if (current === "wysoki") return "średni";
  if (current === "średni") return "niski";
  return "niski";
}

function buildEditableDays(data: CalendarPlanResultData): EditableDay[] {
  return data.dniRobocze.map((day, dIdx) => ({
    dzien: day.dzien,
    zadania: day.zadania.map((task, tIdx) => ({
      ...task,
      _uid: `${dIdx}-${tIdx}-${task.tytul}`,
      originalPriority: task.priorytet,
    })),
  }));
}

const GOOGLE_CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";

interface CalendarEventsApiResponse {
  ok?: boolean;
  code?: string;
  week?: "current" | "next";
  rangeLabel?: string;
  count?: number;
  text?: string;
  error?: { message?: string };
}

function isMissingCellText(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return lower === "brak danych" || lower === "brak informacji" || lower === "nie znaleziono";
}

function priorityBadgeClass(priority: "wysoki" | "średni" | "niski"): string {
  if (priority === "wysoki") return styles.priorityHigh;
  if (priority === "średni") return styles.priorityMedium;
  return styles.priorityLow;
}

export default function MissionsClient({
  userDisplay = null,
  initialMission = "raport",
  initialCalendarConnected = false,
  autoFetchCalendar = false,
  initialCalendarError = null,
  initialRunsByMission,
  initialPriorityRules = [],
}: MissionsClientProps) {
  const icsInputRef = useRef<HTMLInputElement>(null);
  const resultSectionRef = useRef<HTMLElement>(null);
  const autoFetchedRef = useRef(false);
  const [selectedMission, setSelectedMission] = useState<MissionId>(initialMission);

  // Pola misji „Raport”
  const [topic, setTopic] = useState("");

  // Pola misji „Porównanie trzech firm”
  const [company1, setCompany1] = useState("");
  const [company2, setCompany2] = useState("");
  const [company3, setCompany3] = useState("");
  const [criteria, setCriteria] = useState("");
  const [audience, setAudience] = useState("");

  // Pola misji „Plan tygodnia z kalendarza”
  const [calendarData, setCalendarData] = useState("");
  const [weekFocus, setWeekFocus] = useState("");
  const [icsNotice, setIcsNotice] = useState<string | null>(null);
  const [calendarConnected, setCalendarConnected] = useState(initialCalendarConnected);
  const [calendarBusy, setCalendarBusy] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialCalendarError);
  const [result, setResult] = useState<MissionExecutionResult | null>(null);
  const [rawFallbackResult, setRawFallbackResult] = useState<{
    createdAt: string;
    text: string;
  } | null>(null);
  const [runsByMission, setRunsByMission] = useState<Record<MissionId, SavedMissionRun[]>>(
    () => initialRunsByMission ?? createEmptyRunsByMission(),
  );
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [priorityRules, setPriorityRules] = useState<SavedPriorityRule[]>(initialPriorityRules);
  const [editableDays, setEditableDays] = useState<EditableDay[]>([]);
  const [activePlanSourceInput, setActivePlanSourceInput] = useState("");
  const [revisionNotice, setRevisionNotice] = useState<string | null>(null);
  const [clearingRules, setClearingRules] = useState(false);

  const activeMission = useMemo(
    () => MISSIONS.find((m) => m.id === selectedMission) ?? MISSIONS[0],
    [selectedMission],
  );
  const currentRuns = runsByMission[selectedMission] ?? [];
  const parsedCriteria = useMemo(() => parseCriteriaList(criteria), [criteria]);
  const anyBusy = busy || calendarBusy || clearingRules;

  const pendingOverrides = useMemo<PriorityOverride[]>(() => {
    const changes: PriorityOverride[] = [];
    for (const day of editableDays) {
      for (const task of day.zadania) {
        if (task.priorytet !== task.originalPriority) {
          changes.push({
            dzien: day.dzien,
            tytul: task.tytul,
            godzinaLubTermin: task.godzinaLubTermin,
            poprzedniPriorytet: task.originalPriority,
            nowyPriorytet: task.priorytet,
          });
        }
      }
    }
    return changes;
  }, [editableDays]);

  const fetchCalendarEvents = useCallback(async (week: "current" | "next") => {
    setCalendarBusy(true);
    setError(null);
    setIcsNotice(null);
    try {
      const res = await fetch(`/api/google-calendar/events?week=${week}`, {
        method: "GET",
        cache: "no-store",
      });

      if (res.status === 401) {
        window.location.replace("/login?next=%2Fmisje%3Fmission%3Dplan-tygodnia");
        return;
      }

      const body = (await res.json().catch(() => null)) as CalendarEventsApiResponse | null;
      if (!res.ok || !body?.ok) {
        if (body?.code === "not_connected" || body?.code === "reconnect_required") {
          setCalendarConnected(false);
        }
        setError(
          body?.error?.message ||
            `Nie udało się pobrać wydarzeń z Kalendarza Google (HTTP ${res.status}).`,
        );
        return;
      }

      const fetchedText = (body.text ?? "").slice(0, MAX_CALENDAR_INPUT_LENGTH);
      setCalendarData(fetchedText);
      const count = body.count ?? 0;
      const rangeLabel = body.rangeLabel ?? "";
      if (count > 0) {
        setIcsNotice(
          `Pobrano ${count} wydarzeń z Kalendarza Google (${rangeLabel}). Sprawdź listę i kliknij „Uruchom misję”.`,
        );
      } else {
        setIcsNotice(
          `Brak wydarzeń w Kalendarzu Google w zakresie ${rangeLabel}. Spróbuj pobrać przyszły tydzień albo dopisz zadania ręcznie.`,
        );
      }
    } catch {
      setError("Brak połączenia z serwerem podczas pobierania wydarzeń z Kalendarza Google.");
    } finally {
      setCalendarBusy(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const currentUrl = new URL(window.location.href);
    const hasGcalParam =
      currentUrl.searchParams.has("gcal") || currentUrl.searchParams.has("gcalError");
    if (hasGcalParam) {
      window.history.replaceState(null, "", "/misje?mission=plan-tygodnia");
    }
    if (autoFetchCalendar && !autoFetchedRef.current) {
      autoFetchedRef.current = true;
      void fetchCalendarEvents("current");
    }
  }, [autoFetchCalendar, fetchCalendarEvents]);

  async function handleConnectGoogleCalendar() {
    if (anyBusy) return;
    setCalendarBusy(true);
    setError(null);
    setIcsNotice(null);
    try {
      const supabase = createBrowserSupabaseClient();
      const callbackUrl = new URL("/auth/callback", window.location.origin);
      callbackUrl.searchParams.set("next", "/misje?mission=plan-tygodnia&gcal=1");

      const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl.toString(),
          scopes: GOOGLE_CALENDAR_SCOPE,
          queryParams: { prompt: "consent" },
        },
      });

      if (oauthError) {
        setError(translateAuthError(oauthError.message));
        setCalendarBusy(false);
        return;
      }

      if (!data?.url) {
        setError("Nie udało się rozpocząć łączenia z Kalendarzem Google. Spróbuj ponownie.");
        setCalendarBusy(false);
      }
    } catch {
      setError("Brak połączenia z serwerem podczas łączenia z Kalendarzem Google.");
      setCalendarBusy(false);
    }
  }

  async function handleDisconnectGoogleCalendar() {
    if (anyBusy) return;
    setCalendarBusy(true);
    setError(null);
    setIcsNotice(null);
    try {
      const res = await fetch("/api/google-calendar/events", { method: "DELETE" });
      if (res.status === 401) {
        window.location.replace("/login?next=%2Fmisje%3Fmission%3Dplan-tygodnia");
        return;
      }
      setCalendarConnected(false);
      setIcsNotice("Odłączono Kalendarz Google.");
    } catch {
      setError("Nie udało się odłączyć Kalendarza Google.");
    } finally {
      setCalendarBusy(false);
    }
  }

  function handleSelectMission(id: MissionId) {
    if (anyBusy) return;
    setSelectedMission(id);
    setActiveRunId(null);
    setRawFallbackResult(null);
    setRevisionNotice(null);
    setError(null);
    setCopied(false);
  }

  function handleOpenSavedRun(run: SavedMissionRun) {
    if (anyBusy) return;
    setError(null);
    setRevisionNotice(null);
    setCopied(false);
    setActiveRunId(run.id);
    if (run.result) {
      setResult(run.result);
      setRawFallbackResult(null);
      if (run.result.missionId === "plan-tygodnia" && !run.result.data.wymagaUzupelnienia) {
        setEditableDays(buildEditableDays(run.result.data));
        const strippedInput = run.input.replace(/^Priorytet:[^\n]*\n/, "").trim();
        setActivePlanSourceInput(strippedInput || serializeCalendarPlanToInput(run.result.data));
      } else {
        setEditableDays([]);
        setActivePlanSourceInput("");
      }
    } else if (run.rawResultText) {
      setResult(null);
      setEditableDays([]);
      setRawFallbackResult({ createdAt: run.createdAt, text: run.rawResultText });
    }
    requestAnimationFrame(() => {
      resultSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function handleShiftTaskPriority(dayName: Weekday, taskUid: string, direction: "up" | "down") {
    if (anyBusy) return;
    setRevisionNotice(null);
    setEditableDays((prev) =>
      prev.map((day) => {
        if (day.dzien !== dayName) return day;
        const updated = day.zadania
          .map((task, idx) =>
            task._uid === taskUid
              ? { ...task, priorytet: shiftPriority(task.priorytet, direction), _order: idx }
              : { ...task, _order: idx },
          )
          .sort((a, b) => {
            const diff = PRIORITY_RANK[a.priorytet] - PRIORITY_RANK[b.priorytet];
            return diff !== 0 ? diff : a._order - b._order;
          })
          .map(({ _order: _unused, ...task }) => {
            void _unused;
            return task;
          });
        return { ...day, zadania: updated };
      }),
    );
  }

  function handleResetPriorityChanges() {
    if (!result || result.missionId !== "plan-tygodnia" || result.data.wymagaUzupelnienia) return;
    setEditableDays(buildEditableDays(result.data));
    setRevisionNotice(null);
  }

  async function handleClearPriorityRules() {
    if (anyBusy) return;
    setClearingRules(true);
    setError(null);
    setRevisionNotice(null);
    try {
      const res = await fetch("/api/missions?scope=priority-rules", { method: "DELETE" });
      if (res.status === 401) {
        window.location.replace("/login?next=%2Fmisje%3Fmission%3Dplan-tygodnia");
        return;
      }
      if (!res.ok) {
        setError("Nie udało się wyczyścić zapamiętanych preferencji priorytetów.");
        return;
      }
      setPriorityRules([]);
      setRevisionNotice("Wyczyszczono zapamiętane preferencje priorytetów.");
    } catch {
      setError("Brak połączenia z serwerem podczas czyszczenia preferencji.");
    } finally {
      setClearingRules(false);
    }
  }

  async function handleCopyText() {
    if (!result) return;
    try {
      const resultToCopy: MissionExecutionResult =
        result.missionId === "plan-tygodnia" &&
        !result.data.wymagaUzupelnienia &&
        editableDays.length > 0
          ? {
              ...result,
              data: {
                ...result.data,
                dniRobocze: editableDays.map((d) => ({
                  dzien: d.dzien,
                  zadania: d.zadania.map(
                    ({ tytul, priorytet, godzinaLubTermin, uzasadnieniePriorytetu, notatka }) => ({
                      tytul,
                      priorytet,
                      godzinaLubTermin,
                      uzasadnieniePriorytetu,
                      notatka,
                    }),
                  ),
                })),
              },
            }
          : result;
      await navigator.clipboard.writeText(formatMissionResultAsText(resultToCopy));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Nie udało się skopiować wyniku do schowka. Zaznacz tekst ręcznie.");
    }
  }

  function handleIcsFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setError(null);
    setIcsNotice(null);

    if (!file.name.toLowerCase().endsWith(".ics")) {
      setError("Wybierz plik w formacie .ics (wyeksportowany z Kalendarza Google).");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("Plik .ics jest za duży (maksymalnie 2 MB).");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        setError("Nie udało się odczytać wybranego pliku .ics.");
        return;
      }
      const parsed = parseGoogleCalendarIcs(reader.result);
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      setCalendarData(parsed.text.slice(0, MAX_CALENDAR_INPUT_LENGTH));
      setIcsNotice(`Wczytano ${parsed.count} wydarzeń z pliku „${file.name}”.`);
    };
    reader.onerror = () => {
      setError("Nie udało się odczytać wybranego pliku .ics.");
    };
    reader.readAsText(file, "utf-8");
  }

  async function executeMissionRequest(
    payload: Record<string, unknown>,
    options?: { sourceCalendarInput?: string; isRevision?: boolean },
  ) {
    setBusy(true);
    setError(null);
    setCopied(false);
    setRevisionNotice(null);
    try {
      const res = await fetch("/api/missions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.status === 401) {
        window.location.replace("/login?next=%2Fmisje");
        return;
      }

      const body = (await res.json().catch(() => null)) as
        | (MissionExecutionResult & {
            savedRun?: SavedMissionRun | null;
            learnedPriorityRules?: SavedPriorityRule[];
            appliedOverridesCount?: number;
          })
        | { ok?: false; error?: { message?: string } }
        | null;

      if (!res.ok || !body || !("ok" in body) || !body.ok) {
        const message =
          body && "error" in body && body.error?.message
            ? body.error.message
            : `Nie udało się wykonać misji (HTTP ${res.status}).`;
        setError(message);
        return;
      }

      const { savedRun, learnedPriorityRules, appliedOverridesCount, ...missionResult } = body;
      const typedResult = missionResult as MissionExecutionResult;
      setResult(typedResult);
      setRawFallbackResult(null);

      if (Array.isArray(learnedPriorityRules)) {
        setPriorityRules(learnedPriorityRules);
      }

      if (typedResult.missionId === "plan-tygodnia" && !typedResult.data.wymagaUzupelnienia) {
        setEditableDays(buildEditableDays(typedResult.data));
        setActivePlanSourceInput(
          options?.sourceCalendarInput?.trim() || serializeCalendarPlanToInput(typedResult.data),
        );
        if (options?.isRevision) {
          const count = appliedOverridesCount ?? 0;
          setRevisionNotice(
            count > 0
              ? `Plan został wygenerowany ponownie z Twoimi korektami. Zapamiętałem ${count} ${count === 1 ? "zmianę" : count >= 2 && count <= 4 ? "zmiany" : "zmian"} priorytetów na kolejne misje.`
              : "Plan został wygenerowany ponownie z zatwierdzonymi priorytetami.",
          );
        }
      } else if (typedResult.missionId !== "plan-tygodnia") {
        setEditableDays([]);
        setActivePlanSourceInput("");
      }

      if (savedRun) {
        setRunsByMission((prev) => {
          const existing = prev[savedRun.mission] ?? [];
          const next = [savedRun, ...existing.filter((item) => item.id !== savedRun.id)].slice(
            0,
            MAX_SAVED_RUNS_PER_MISSION,
          );
          return { ...prev, [savedRun.mission]: next };
        });
        setActiveRunId(savedRun.id);
      } else {
        setActiveRunId(null);
      }
    } catch {
      setError("Brak połączenia z serwerem. Sprawdź, czy serwer działa, i spróbuj ponownie.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRegenerateWithPriorities() {
    if (
      anyBusy ||
      !result ||
      result.missionId !== "plan-tygodnia" ||
      result.data.wymagaUzupelnienia
    ) {
      return;
    }

    const sourceInput =
      calendarData.trim() || activePlanSourceInput.trim() || serializeCalendarPlanToInput(result.data);
    const confirmedPriorities: ConfirmedTaskPriority[] = editableDays.flatMap((day) =>
      day.zadania.map((task) => ({
        dzien: day.dzien,
        tytul: task.tytul,
        priorytet: task.priorytet,
      })),
    );

    await executeMissionRequest(
      {
        missionId: "plan-tygodnia",
        calendarData: sourceInput,
        ...((weekFocus.trim() || result.weekFocus) ? { weekFocus: weekFocus.trim() || result.weekFocus } : {}),
        priorityOverrides: pendingOverrides,
        confirmedPriorities,
      },
      { sourceCalendarInput: sourceInput, isRevision: true },
    );
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (anyBusy) return;
    setError(null);
    setCopied(false);

    let payload: Record<string, unknown>;
    let sourceCalendarInput: string | undefined;
    if (selectedMission === "raport") {
      const cleanTopic = topic.trim();
      if (!cleanTopic) {
        setError("Wpisz temat raportu.");
        return;
      }
      payload = { missionId: "raport", topic: cleanTopic };
    } else if (selectedMission === "porownanie") {
      const c1 = company1.trim();
      const c2 = company2.trim();
      const c3 = company3.trim();
      if (!c1 || !c2 || !c3) {
        setError("Wpisz nazwy wszystkich trzech firm lub produktów.");
        return;
      }
      if (
        parsedCriteria.length < MIN_COMPARISON_CRITERIA ||
        parsedCriteria.length > MAX_COMPARISON_CRITERIA
      ) {
        setError(
          `Podaj od ${MIN_COMPARISON_CRITERIA} do ${MAX_COMPARISON_CRITERIA} unikalnych kryteriów oddzielonych przecinkami.`,
        );
        return;
      }
      payload = {
        missionId: "porownanie",
        company1: c1,
        company2: c2,
        company3: c3,
        criteria: criteria.trim(),
        ...(audience.trim() ? { audience: audience.trim() } : {}),
      };
    } else {
      sourceCalendarInput = calendarData;
      payload = {
        missionId: "plan-tygodnia",
        calendarData,
        ...(weekFocus.trim() ? { weekFocus: weekFocus.trim() } : {}),
      };
    }

    await executeMissionRequest(payload, { sourceCalendarInput });
  }

  return (
    <AppShell userDisplay={userDisplay}>
      <div className={styles.missionsWrap}>
        <header className={styles.pageHeader}>
          <div className={styles.brand}>
            <h1 className={styles.title}>Misje agenta</h1>
            <p className={styles.subtitle}>
              Gotowe zadania od danych wejściowych do wyniku. Niczego nie zapisują i niczego nie
              wysyłają.
            </p>
          </div>
        </header>

        <div className={styles.missionSelectorGrid} role="tablist" aria-label="Wybór misji">
          {MISSIONS.map((mission) => {
            const active = selectedMission === mission.id;
            return (
              <button
                key={mission.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={anyBusy}
                className={active ? styles.missionOptionActive : styles.missionOption}
                onClick={() => handleSelectMission(mission.id)}
              >
                <span className={styles.missionOptionTitle}>{mission.name}</span>
                <span className={styles.missionOptionDesc}>{mission.description}</span>
              </button>
            );
          })}
        </div>

        <details className={styles.contractDetails}>
          <summary className={styles.contractSummary}>
            Kontrakt misji: {activeMission.name} (cel, narzędzia, format i kontrola)
          </summary>
          <dl className={styles.contractList}>
            <dt>Cel</dt>
            <dd>{activeMission.contract.cel}</dd>
            <dt>Wejście</dt>
            <dd>{activeMission.contract.wejscie}</dd>
            <dt>Dostępne narzędzia</dt>
            <dd>{activeMission.contract.narzedzia}</dd>
            <dt>Format wyniku</dt>
            <dd>{activeMission.contract.wynik}</dd>
            <dt>Co sprawdza człowiek</dt>
            <dd>{activeMission.contract.kontrola}</dd>
          </dl>
        </details>

        <form className={styles.analysisForm} onSubmit={handleSubmit}>
          {selectedMission === "raport" ? (
            <>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="mission-topic">
                  Temat raportu (maks. {MAX_REPORT_TOPIC_LENGTH} znaków)
                </label>
                <input
                  id="mission-topic"
                  className={styles.input}
                  type="text"
                  maxLength={MAX_REPORT_TOPIC_LENGTH}
                  placeholder="Np. Jak małe firmy w Polsce używają agentów AI do obsługi klienta"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  disabled={busy}
                />
              </div>
              <div className={styles.formActions}>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={busy}
                  onClick={() => {
                    setTopic(REPORT_SAMPLE_TOPIC);
                    setError(null);
                  }}
                >
                  Wklej temat z warsztatu
                </button>
              </div>
            </>
          ) : selectedMission === "porownanie" ? (
            <>
              <div className={styles.missionCompaniesGrid}>
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel} htmlFor="company-1">
                    Firma / produkt 1
                  </label>
                  <input
                    id="company-1"
                    className={styles.input}
                    type="text"
                    maxLength={MAX_COMPANY_NAME_LENGTH}
                    placeholder="Np. Duolingo"
                    value={company1}
                    onChange={(e) => setCompany1(e.target.value)}
                    disabled={busy}
                  />
                </div>
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel} htmlFor="company-2">
                    Firma / produkt 2
                  </label>
                  <input
                    id="company-2"
                    className={styles.input}
                    type="text"
                    maxLength={MAX_COMPANY_NAME_LENGTH}
                    placeholder="Np. Babbel"
                    value={company2}
                    onChange={(e) => setCompany2(e.target.value)}
                    disabled={busy}
                  />
                </div>
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel} htmlFor="company-3">
                    Firma / produkt 3
                  </label>
                  <input
                    id="company-3"
                    className={styles.input}
                    type="text"
                    maxLength={MAX_COMPANY_NAME_LENGTH}
                    placeholder="Np. Busuu"
                    value={company3}
                    onChange={(e) => setCompany3(e.target.value)}
                    disabled={busy}
                  />
                </div>
              </div>

              <div className={styles.fieldGroup}>
                <div className={styles.triageLabelRow}>
                  <label className={styles.fieldLabel} htmlFor="mission-criteria">
                    Kryteria (po przecinku, od {MIN_COMPARISON_CRITERIA} do{" "}
                    {MAX_COMPARISON_CRITERIA})
                  </label>
                  <span
                    className={
                      parsedCriteria.length > MAX_COMPARISON_CRITERIA
                        ? styles.triageCountError
                        : styles.triageCount
                    }
                  >
                    Wykryto: {parsedCriteria.length} / {MAX_COMPARISON_CRITERIA}
                  </span>
                </div>
                <input
                  id="mission-criteria"
                  className={styles.input}
                  type="text"
                  placeholder="cena miesięczna w Polsce, liczba języków, czy jest wersja darmowa"
                  value={criteria}
                  onChange={(e) => setCriteria(e.target.value)}
                  disabled={busy}
                />
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="mission-audience">
                  Dla kogo wybieramy (opcjonalnie)
                </label>
                <input
                  id="mission-audience"
                  className={styles.input}
                  type="text"
                  maxLength={MAX_AUDIENCE_LENGTH}
                  placeholder="Np. dla trzyosobowego biura z małym budżetem"
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                  disabled={busy}
                />
              </div>

              <div className={styles.formActions}>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={busy}
                  onClick={() => {
                    setCompany1(COMPARISON_SAMPLE.company1);
                    setCompany2(COMPARISON_SAMPLE.company2);
                    setCompany3(COMPARISON_SAMPLE.company3);
                    setCriteria(COMPARISON_SAMPLE.criteria);
                    setAudience(COMPARISON_SAMPLE.audience);
                    setError(null);
                  }}
                >
                  Wklej przykład (Duolingo / Babbel / Busuu)
                </button>
              </div>
            </>
          ) : (
            <>
              <div className={styles.gcalBox}>
                <div className={styles.gcalHeader}>
                  <div>
                    <p className={styles.fieldLabel}>Kalendarz Google (na żywo, tylko odczyt)</p>
                    <p className={styles.gcalHint}>
                      {calendarConnected
                        ? "Wydarzenia pobierane są bezpośrednio z Twojego głównego Kalendarza Google (Pon–Pt)."
                        : "Jednorazowa zgoda Google (tylko odczyt) — bez eksportowania plików. Agent niczego nie zapisuje w kalendarzu."}
                    </p>
                  </div>
                  {calendarConnected && (
                    <span className={styles.gcalStatusBadge}>Połączono (tylko odczyt)</span>
                  )}
                </div>

                <div className={styles.formActions}>
                  {calendarConnected ? (
                    <>
                      <button
                        type="button"
                        className={styles.secondary}
                        disabled={anyBusy}
                        onClick={() => void fetchCalendarEvents("current")}
                      >
                        {calendarBusy ? "Pobieram…" : "Pobierz ten tydzień (Pon–Pt)"}
                      </button>
                      <button
                        type="button"
                        className={styles.secondary}
                        disabled={anyBusy}
                        onClick={() => void fetchCalendarEvents("next")}
                      >
                        Pobierz przyszły tydzień (Pon–Pt)
                      </button>
                      <button
                        type="button"
                        className={styles.secondary}
                        disabled={anyBusy}
                        onClick={() => void handleConnectGoogleCalendar()}
                      >
                        Odśwież połączenie
                      </button>
                      <button
                        type="button"
                        className={styles.secondary}
                        disabled={anyBusy}
                        onClick={() => void handleDisconnectGoogleCalendar()}
                      >
                        Odłącz
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className={styles.secondary}
                      disabled={anyBusy}
                      onClick={() => void handleConnectGoogleCalendar()}
                    >
                      {calendarBusy
                        ? "Łączenie z Google…"
                        : "Połącz Kalendarz Google (tylko odczyt)"}
                    </button>
                  )}
                </div>
              </div>

              <div className={styles.triageLabelRow}>
                <label className={styles.fieldLabel} htmlFor="calendar-data-input">
                  Lista wydarzeń (możesz podejrzeć lub poprawić przed uruchomieniem misji)
                </label>
                <span className={styles.triageCount}>
                  {calendarData.length} / {MAX_CALENDAR_INPUT_LENGTH}
                </span>
              </div>

              <input
                ref={icsInputRef}
                type="file"
                accept=".ics,text/calendar"
                hidden
                onChange={handleIcsFileChange}
              />

              <div className={styles.formActions}>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={anyBusy}
                  onClick={() => icsInputRef.current?.click()}
                >
                  Wczytaj plik .ics (opcjonalnie)
                </button>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={anyBusy}
                  onClick={() => {
                    setCalendarData(CALENDAR_SAMPLE_TEXT);
                    setIcsNotice(null);
                    setError(null);
                  }}
                >
                  Wklej przykładowy tydzień
                </button>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={anyBusy || calendarData.length === 0}
                  onClick={() => {
                    setCalendarData("");
                    setIcsNotice(null);
                    setError(null);
                  }}
                >
                  Wyczyść
                </button>
              </div>

              {icsNotice && <p className={styles.successBanner}>{icsNotice}</p>}

              <textarea
                id="calendar-data-input"
                className={styles.textarea}
                rows={10}
                maxLength={MAX_CALENDAR_INPUT_LENGTH}
                placeholder={
                  "Kliknij „Połącz Kalendarz Google (tylko odczyt)” powyżej, aby wczytać prawdziwe wydarzenia, albo wpisz je ręcznie:\n- Poniedziałek 09:00–10:00 | Spotkanie zespołu\n- Wtorek (bez godziny) | Wysłać ofertę dla grupy"
                }
                value={calendarData}
                onChange={(e) => setCalendarData(e.target.value)}
                disabled={anyBusy}
              />

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="week-focus-input">
                  Priorytet tygodnia (opcjonalnie)
                </label>
                <input
                  id="week-focus-input"
                  className={styles.input}
                  type="text"
                  maxLength={MAX_WEEK_FOCUS_LENGTH}
                  placeholder="Np. dopięcie grafiku zajęć i rozliczenia za grudzień"
                  value={weekFocus}
                  onChange={(e) => setWeekFocus(e.target.value)}
                  disabled={anyBusy}
                />
              </div>

              <p className={styles.fieldHint}>
                Alternatywnie możesz wkleić wydarzenia ręcznie lub wczytać plik .ics (Ustawienia Google
                Calendar → Import i eksport → Eksportuj).
              </p>

              {priorityRules.length > 0 && (
                <details className={styles.learnedRulesDetails}>
                  <summary className={styles.contractSummary}>
                    Zapamiętane preferencje priorytetów ({priorityRules.length}) — uwzględniane w
                    kolejnych misjach
                  </summary>
                  <ul className={styles.learnedRulesList}>
                    {priorityRules.map((rule) => (
                      <li key={rule.key}>{rule.label}</li>
                    ))}
                  </ul>
                  <div className={styles.formActions}>
                    <button
                      type="button"
                      className={styles.secondary}
                      disabled={anyBusy}
                      onClick={() => void handleClearPriorityRules()}
                    >
                      {clearingRules ? "Czyszczę…" : "Wyczyść zapamiętane preferencje"}
                    </button>
                  </div>
                </details>
              )}
            </>
          )}

          <button className={styles.button} type="submit" disabled={anyBusy}>
            {busy ? "Agent pracuje…" : "Uruchom misję"}
          </button>
        </form>

        {busy && (
          <p className={styles.waiting}>
            {selectedMission === "plan-tygodnia"
              ? "Agent pracuje — układa zadania i priorytety na każdy dzień roboczy…"
              : "Agent pracuje — przeszukuje internet i układa wynik (może to potrwać do minuty)…"}
          </p>
        )}

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {result && (
          <section
            ref={resultSectionRef}
            className={styles.missionResultCard}
            aria-label="Wynik misji"
          >
            {result.missionId === "raport" ? (
              <>
                <header className={styles.missionResultHeader}>
                  <p className={styles.triageCardMeta}>Misja: Raport</p>
                  <h2 className={styles.title}>{result.topic}</h2>
                </header>

                <div className={styles.missionSection}>
                  <h3>Podsumowanie</h3>
                  <p>{result.data.podsumowanie}</p>
                </div>

                <div className={styles.missionSection}>
                  <h3>Fakty</h3>
                  {result.data.fakty.length > 0 ? (
                    <ul className={styles.missionList}>
                      {result.data.fakty.map((fact, idx) => (
                        <li key={idx}>
                          {fact.tresc}{" "}
                          <a
                            href={result.sources[fact.numerZrodla - 1]?.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={styles.missionFactRef}
                            title={result.sources[fact.numerZrodla - 1]?.title}
                          >
                            [{fact.numerZrodla}]
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className={styles.fieldHint}>
                      Brak potwierdzonych faktów — wyszukiwanie nie zwróciło źródeł.
                    </p>
                  )}
                </div>

                <div className={styles.missionSection}>
                  <h3>Czego nie udało się ustalić</h3>
                  {result.data.czegoNieUdaloSieUstalic.length > 0 ? (
                    <ul className={styles.missionList}>
                      {result.data.czegoNieUdaloSieUstalic.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className={styles.fieldHint}>Nie wskazano dodatkowych luk.</p>
                  )}
                </div>

                <div className={styles.missionSection}>
                  <h3>Wnioski</h3>
                  <ul className={styles.missionList}>
                    {result.data.wnioski.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>

                <div className={styles.missionSection}>
                  <h3>Źródła</h3>
                  {result.sources.length > 0 ? (
                    <ol className={styles.missionSourcesList}>
                      {result.sources.map((src, idx) => (
                        <li key={src.url}>
                          <a href={src.url} target="_blank" rel="noopener noreferrer">
                            {src.title}
                          </a>
                          <span className={styles.fieldHint}> ({idx + 1})</span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className={styles.fieldHint}>
                      Wyszukiwanie w internecie nie zwróciło żadnych stron źródłowych.
                    </p>
                  )}
                </div>
              </>
            ) : result.missionId === "porownanie" ? (
              <>
                <header className={styles.missionResultHeader}>
                  <p className={styles.triageCardMeta}>Misja: Porównanie trzech firm</p>
                  <h2 className={styles.title}>{result.companies.join(" · ")}</h2>
                  {result.audience && (
                    <p className={styles.subtitle}>Dla kogo wybieramy: {result.audience}</p>
                  )}
                </header>

                <div className={styles.comparisonTableWrap}>
                  <table className={styles.comparisonTable}>
                    <thead>
                      <tr>
                        <th scope="col">Kryterium</th>
                        <th scope="col">{result.companies[0]}</th>
                        <th scope="col">{result.companies[1]}</th>
                        <th scope="col">{result.companies[2]}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.data.wiersze.map((row) => (
                        <tr key={row.kryterium}>
                          <th scope="row">{row.kryterium}</th>
                          <td
                            className={
                              isMissingCellText(row.wartosc1) ? styles.missingCell : undefined
                            }
                          >
                            {row.wartosc1}
                          </td>
                          <td
                            className={
                              isMissingCellText(row.wartosc2) ? styles.missingCell : undefined
                            }
                          >
                            {row.wartosc2}
                          </td>
                          <td
                            className={
                              isMissingCellText(row.wartosc3) ? styles.missingCell : undefined
                            }
                          >
                            {row.wartosc3}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className={styles.recommendationBox}>
                  <h3>
                    {result.data.brakPodstawDoRekomendacji
                      ? "Brak podstaw do rekomendacji"
                      : `Rekomendacja: ${result.data.rekomendowanaFirma ?? ""}`}
                  </h3>
                  <p>{result.data.uzasadnienieRekomendacji}</p>
                </div>

                <div className={styles.missionSection}>
                  <h3>Źródła</h3>
                  {result.sources.length > 0 ? (
                    <ol className={styles.missionSourcesList}>
                      {result.sources.map((src, idx) => (
                        <li key={src.url}>
                          <a href={src.url} target="_blank" rel="noopener noreferrer">
                            {src.title}
                          </a>
                          <span className={styles.fieldHint}> ({idx + 1})</span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className={styles.fieldHint}>
                      Wyszukiwanie w internecie nie zwróciło żadnych stron źródłowych.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <>
                <header className={styles.missionResultHeader}>
                  <p className={styles.triageCardMeta}>Misja: Plan tygodnia z kalendarza</p>
                  <h2 className={styles.title}>
                    {result.data.wymagaUzupelnienia
                      ? "Potrzebuję pełniejszych danych z kalendarza"
                      : "Uporządkowany plan tygodnia (Pon–Pt)"}
                  </h2>
                  {result.weekFocus && (
                    <p className={styles.subtitle}>Priorytet tygodnia: {result.weekFocus}</p>
                  )}
                </header>

                {result.data.wymagaUzupelnienia ? (
                  <p className={styles.warningBanner}>{result.data.komunikatBrakuDanych}</p>
                ) : (
                  <>
                    <div className={styles.missionSection}>
                      <h3>Podsumowanie tygodnia</h3>
                      <p>{result.data.podsumowanieTygodnia}</p>
                    </div>

                    <div className={styles.weekdayGrid}>
                      {(editableDays.length > 0
                        ? editableDays
                        : buildEditableDays(result.data)
                      ).map((day) => (
                        <article key={day.dzien} className={styles.weekdayCard}>
                          <h3 className={styles.weekdayTitle}>{day.dzien}</h3>
                          {day.zadania.length === 0 ? (
                            <p className={styles.missingCell}>
                              brak danych — nie było wpisów dla tego dnia
                            </p>
                          ) : (
                            <ul className={styles.taskList}>
                              {day.zadania.map((task) => {
                                const changed = task.priorytet !== task.originalPriority;
                                return (
                                  <li key={task._uid} className={styles.taskRow}>
                                    <div className={styles.taskHeader}>
                                      <span className={styles.taskTitle}>{task.tytul}</span>
                                      <div className={styles.taskPriorityControls}>
                                        <span className={priorityBadgeClass(task.priorytet)}>
                                          {task.priorytet}
                                        </span>
                                        <button
                                          type="button"
                                          className={styles.priorityArrowBtn}
                                          aria-label={`Podwyższ priorytet: ${task.tytul}`}
                                          title="Podwyższ priorytet"
                                          disabled={anyBusy || task.priorytet === "wysoki"}
                                          onClick={() =>
                                            handleShiftTaskPriority(day.dzien, task._uid, "up")
                                          }
                                        >
                                          ↑
                                        </button>
                                        <button
                                          type="button"
                                          className={styles.priorityArrowBtn}
                                          aria-label={`Obniż priorytet: ${task.tytul}`}
                                          title="Obniż priorytet"
                                          disabled={anyBusy || task.priorytet === "niski"}
                                          onClick={() =>
                                            handleShiftTaskPriority(day.dzien, task._uid, "down")
                                          }
                                        >
                                          ↓
                                        </button>
                                      </div>
                                    </div>
                                    {changed && (
                                      <span className={styles.priorityChangedTag}>
                                        zmieniono: {task.originalPriority} → {task.priorytet}
                                      </span>
                                    )}
                                    <p className={styles.taskMeta}>
                                      Termin:{" "}
                                      <span
                                        className={
                                          isMissingCellText(task.godzinaLubTermin)
                                            ? styles.missingCell
                                            : undefined
                                        }
                                      >
                                        {task.godzinaLubTermin}
                                      </span>
                                    </p>
                                    <p className={styles.taskReason}>{task.uzasadnieniePriorytetu}</p>
                                    {!isMissingCellText(task.notatka) && (
                                      <p className={styles.fieldHint}>{task.notatka}</p>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </article>
                      ))}
                    </div>

                    <div className={styles.revisionBox}>
                      <div className={styles.revisionHeader}>
                        <h3>Rewizja priorytetów przez człowieka</h3>
                        <span className={styles.triageCount}>
                          {pendingOverrides.length > 0
                            ? `Zmienione zadania: ${pendingOverrides.length}`
                            : "Brak zmian"}
                        </span>
                      </div>
                      <p className={styles.fieldHint}>
                        {pendingOverrides.length > 0
                          ? "Kliknij przycisk poniżej, aby wygenerować plan ponownie z Twoimi korektami. Agent zapamięta te poprawki na kolejne misje."
                          : "Użyj strzałek ↑ / ↓ przy zadaniach, żeby podwyższyć lub obniżyć priorytet, a następnie wygeneruj plan ponownie."}
                      </p>
                      {pendingOverrides.length > 0 && (
                        <ul className={styles.revisionChangesList}>
                          {pendingOverrides.map((change, idx) => (
                            <li key={`${change.dzien}-${change.tytul}-${idx}`}>
                              <strong>{change.dzien}:</strong> {change.tytul} (
                              {change.poprzedniPriorytet} → {change.nowyPriorytet})
                            </li>
                          ))}
                        </ul>
                      )}
                      {revisionNotice && <p className={styles.successBanner}>{revisionNotice}</p>}
                      <div className={styles.formActions}>
                        <button
                          type="button"
                          className={styles.button}
                          disabled={anyBusy}
                          onClick={() => void handleRegenerateWithPriorities()}
                        >
                          {busy
                            ? "Generuję ponownie…"
                            : "Wygeneruj ponownie z moimi priorytetami"}
                        </button>
                        {pendingOverrides.length > 0 && (
                          <button
                            type="button"
                            className={styles.secondary}
                            disabled={anyBusy}
                            onClick={handleResetPriorityChanges}
                          >
                            Cofnij zmiany
                          </button>
                        )}
                      </div>
                    </div>

                    <div className={styles.recommendationBox}>
                      <h3>Do sprawdzenia przez człowieka (kontrola priorytetów)</h3>
                      {result.data.doSprawdzeniaPrzezCzlowieka.length > 0 ? (
                        <ul className={styles.missionList}>
                          {result.data.doSprawdzeniaPrzezCzlowieka.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className={styles.fieldHint}>Brak dodatkowych uwag do weryfikacji.</p>
                      )}
                    </div>
                  </>
                )}
              </>
            )}

            <footer className={styles.missionMetaFooter}>
              <span className={styles.fieldHint}>
                Wykonano: {formatRetrieved(result.executedAt) ?? result.executedAt}
              </span>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => void handleCopyText()}
              >
                {copied ? "Skopiowano ✓" : "Kopiuj jako tekst"}
              </button>
            </footer>
          </section>
        )}

        {!result && rawFallbackResult && (
          <section
            ref={resultSectionRef}
            className={styles.missionResultCard}
            aria-label="Zapisany wynik misji"
          >
            <header className={styles.missionResultHeader}>
              <p className={styles.triageCardMeta}>Zapisane wykonanie: {activeMission.name}</p>
            </header>
            <pre className={styles.jsonPre}>{rawFallbackResult.text}</pre>
            <footer className={styles.missionMetaFooter}>
              <span className={styles.fieldHint}>
                Wykonano: {formatRetrieved(rawFallbackResult.createdAt) ?? rawFallbackResult.createdAt}
              </span>
            </footer>
          </section>
        )}

        <section
          className={styles.missionHistorySection}
          aria-label="Ostatnie wykonania misji"
        >
          <div className={styles.missionHistoryHeader}>
            <h2 className={styles.missionHistoryTitle}>
              Ostatnie wykonania misji: {activeMission.name}
            </h2>
            <span className={styles.triageCount}>
              {currentRuns.length} / {MAX_SAVED_RUNS_PER_MISSION}
            </span>
          </div>

          {currentRuns.length === 0 ? (
            <p className={styles.fieldHint}>
              Brak zapisanych wykonań tej misji. Uruchom misję, a wynik pojawi się tutaj
              automatycznie.
            </p>
          ) : (
            <ul className={styles.missionHistoryList}>
              {currentRuns.map((run) => {
                const isActive = activeRunId === run.id;
                return (
                  <li key={run.id}>
                    <button
                      type="button"
                      disabled={anyBusy}
                      className={
                        isActive ? styles.missionHistoryItemActive : styles.missionHistoryItem
                      }
                      onClick={() => handleOpenSavedRun(run)}
                    >
                      <span className={styles.missionHistoryMain}>
                        <span className={styles.missionHistoryDate}>
                          {formatRetrieved(run.createdAt) ?? run.createdAt}
                        </span>
                        <span className={styles.missionHistoryPreview}>{run.inputPreview}</span>
                      </span>
                      <span className={styles.missionHistoryAction}>
                        {isActive ? "Otwarte" : "Otwórz"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </AppShell>
  );
}
