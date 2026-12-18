"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  labelForPreferenceKey,
  PRACOWNIA_PREFERENCE_DEFS,
  type UserProfile,
} from "@/lib/profile-shared";
import type { UserDisplayInfo } from "@/lib/user-display";
import AppShell from "../app-shell";
import styles from "../page.module.css";

interface ProfileClientProps {
  userEmail?: string | null;
  userDisplay?: UserDisplayInfo | null;
  initialProfile: UserProfile;
  initialError: string | null;
}

interface CustomFactRow {
  rowId: string;
  key: string;
  value: string;
}

const DOMAIN_KEYS = new Set<string>([
  "preferowany_typ_zajec",
  "preferowany_czas_min",
  "wojewodztwo",
]);

function extractCustomRows(preferences: Record<string, string>): CustomFactRow[] {
  return Object.entries(preferences)
    .filter(([key]) => !DOMAIN_KEYS.has(key))
    .map(([key, value], index) => ({
      rowId: `row-${index}-${key}`,
      key,
      value,
    }));
}

export default function ProfileClient({
  userEmail = null,
  userDisplay = null,
  initialProfile,
  initialError,
}: ProfileClientProps) {
  const router = useRouter();

  const [name, setName] = useState(initialProfile.name ?? "");
  const [typZajec, setTypZajec] = useState(
    initialProfile.preferences.preferowany_typ_zajec ?? "",
  );
  const [czasMin, setCzasMin] = useState(initialProfile.preferences.preferowany_czas_min ?? "");
  const [wojewodztwo, setWojewodztwo] = useState(
    initialProfile.preferences.wojewodztwo ?? "",
  );
  const [customRows, setCustomRows] = useState<CustomFactRow[]>(() =>
    extractCustomRows(initialProfile.preferences),
  );

  const [newFactKey, setNewFactKey] = useState("");
  const [newFactValue, setNewFactValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  function syncFromProfile(profile: UserProfile) {
    setName(profile.name ?? "");
    setTypZajec(profile.preferences.preferowany_typ_zajec ?? "");
    setCzasMin(profile.preferences.preferowany_czas_min ?? "");
    setWojewodztwo(profile.preferences.wojewodztwo ?? "");
    setCustomRows(extractCustomRows(profile.preferences));
  }

  function buildPayload(overrides?: {
    nextName?: string;
    nextTypZajec?: string;
    nextCzasMin?: string;
    nextWojewodztwo?: string;
    nextCustomRows?: CustomFactRow[];
  }) {
    const activeName = (overrides?.nextName ?? name).trim();
    const activeTyp = (overrides?.nextTypZajec ?? typZajec).trim();
    const activeCzas = (overrides?.nextCzasMin ?? czasMin).trim();
    const activeWoj = (overrides?.nextWojewodztwo ?? wojewodztwo).trim();
    const activeRows = overrides?.nextCustomRows ?? customRows;

    const preferences: Record<string, string> = {};
    if (activeTyp) preferences.preferowany_typ_zajec = activeTyp;
    if (activeCzas) preferences.preferowany_czas_min = activeCzas;
    if (activeWoj) preferences.wojewodztwo = activeWoj;

    for (const row of activeRows) {
      const k = row.key.trim();
      const v = row.value.trim();
      if (k && v && !DOMAIN_KEYS.has(k)) {
        preferences[k] = v;
      }
    }

    return {
      name: activeName || null,
      preferences,
    };
  }

  async function persistProfile(
    payload: { name: string | null; preferences: Record<string, string> },
    successText: string,
  ) {
    setSaving(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.status === 401) {
        window.location.replace("/login?next=%2Fprofile");
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        profile?: UserProfile;
        blockedKeys?: string[];
        error?: { message?: string };
      } | null;

      if (!res.ok || !data?.ok || !data.profile) {
        setError(data?.error?.message ?? `Nie udało się zapisać profilu (HTTP ${res.status}).`);
        return;
      }

      syncFromProfile(data.profile);
      const blockedNotice =
        data.blockedKeys && data.blockedKeys.length > 0
          ? ` Pominięto wrażliwe pola: ${data.blockedKeys.join(", ")}.`
          : "";
      setStatusMessage(`${successText}${blockedNotice}`);
      router.refresh();
    } catch {
      setError("Brak połączenia z serwerem podczas zapisywania profilu.");
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;
    void persistProfile(buildPayload(), "Zapisano zmiany w profilu.");
  }

  function handleAddFact() {
    if (saving) return;
    const key = newFactKey.trim();
    const value = newFactValue.trim();
    if (!key || !value) {
      setError("Wpisz nazwę i wartość nowego faktu, aby go dodać.");
      return;
    }

    const updatedRows = [
      ...customRows.filter((r) => r.key.trim() !== key),
      { rowId: `row-${Date.now()}`, key, value },
    ];
    setCustomRows(updatedRows);
    setNewFactKey("");
    setNewFactValue("");
    void persistProfile(buildPayload({ nextCustomRows: updatedRows }), `Dodano „${key}”.`);
  }

  function handleDeleteCustomRow(rowId: string, label: string) {
    if (saving) return;
    const updatedRows = customRows.filter((r) => r.rowId !== rowId);
    setCustomRows(updatedRows);
    void persistProfile(buildPayload({ nextCustomRows: updatedRows }), `Usunięto „${label}”.`);
  }

  function handleClearDomainKey(key: "preferowany_typ_zajec" | "preferowany_czas_min" | "wojewodztwo") {
    if (saving) return;
    if (key === "preferowany_typ_zajec") {
      setTypZajec("");
      void persistProfile(
        buildPayload({ nextTypZajec: "" }),
        "Usunięto preferowany typ zajęć.",
      );
    } else if (key === "preferowany_czas_min") {
      setCzasMin("");
      void persistProfile(
        buildPayload({ nextCzasMin: "" }),
        "Usunięto preferowaną długość zajęć.",
      );
    } else {
      setWojewodztwo("");
      void persistProfile(buildPayload({ nextWojewodztwo: "" }), "Usunięto województwo.");
    }
  }

  async function handleClearAll() {
    if (saving) return;
    const confirmed = window.confirm(
      "Czy na pewno chcesz wyczyścić cały profil (imię i wszystkie zapamiętane preferencje)?",
    );
    if (!confirmed) return;

    setSaving(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/profile", { method: "DELETE" });
      if (res.status === 401) {
        window.location.replace("/login?next=%2Fprofile");
        return;
      }
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        profile?: UserProfile;
        error?: { message?: string };
      } | null;

      if (!res.ok || !data?.ok || !data.profile) {
        setError(data?.error?.message ?? `Nie udało się wyczyścić profilu (HTTP ${res.status}).`);
        return;
      }

      syncFromProfile(data.profile);
      setStatusMessage("Wyczyszczono cały profil.");
      router.refresh();
    } catch {
      setError("Brak połączenia z serwerem podczas czyszczenia profilu.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell userEmail={userEmail} userDisplay={userDisplay}>
      <div className={styles.profileWrap}>
        <header className={styles.pageHeader}>
          <div className={styles.brand}>
            <h1 className={styles.title}>Profil użytkownika</h1>
            <p className={styles.subtitle}>
              Pracownia z Oknem na Świat · imię i zapamiętane preferencje
            </p>
          </div>
        </header>

      {error && <p className={styles.error}>{error}</p>}
      {statusMessage && <p className={styles.successBanner}>{statusMessage}</p>}

      <form onSubmit={handleSubmit} className={styles.profileForm}>
        <section className={styles.profileCard}>
          <h2 className={styles.profileSectionTitle}>Dane podstawowe</h2>
          <label className={styles.profileLabel}>
            <span>Imię (używane w powitaniu nowych rozmów)</span>
            <div className={styles.profileInlineRow}>
              <input
                type="text"
                className={styles.input}
                value={name}
                maxLength={100}
                placeholder="np. Ada"
                onChange={(e) => setName(e.target.value)}
                disabled={saving}
              />
              {name.trim() && (
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={saving}
                  onClick={() => {
                    setName("");
                    void persistProfile(buildPayload({ nextName: "" }), "Usunięto imię z profilu.");
                  }}
                >
                  Usuń imię
                </button>
              )}
            </div>
          </label>
        </section>

        <section className={styles.profileCard}>
          <h2 className={styles.profileSectionTitle}>
            Preferencje Pracowni z Oknem na Świat
          </h2>
          <p className={styles.profileHint}>
            Gdy te pola są ustawione, agent automatycznie używa ich przy wycenie zajęć oraz
            sprawdzaniu terminów ferii zimowych — bez ponownego dopytywania.
          </p>

          <div className={styles.profileGrid}>
            <div className={styles.profileField}>
              <label className={styles.profileLabel}>
                <span>{PRACOWNIA_PREFERENCE_DEFS.preferowany_typ_zajec.label}</span>
                <div className={styles.profileInlineRow}>
                  <select
                    className={styles.input}
                    value={typZajec}
                    onChange={(e) => setTypZajec(e.target.value)}
                    disabled={saving}
                  >
                    <option value="">Nie ustawiono</option>
                    {PRACOWNIA_PREFERENCE_DEFS.preferowany_typ_zajec.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  {typZajec && (
                    <button
                      type="button"
                      className={styles.secondary}
                      onClick={() => handleClearDomainKey("preferowany_typ_zajec")}
                      disabled={saving}
                    >
                      Usuń
                    </button>
                  )}
                </div>
              </label>
            </div>

            <div className={styles.profileField}>
              <label className={styles.profileLabel}>
                <span>{PRACOWNIA_PREFERENCE_DEFS.preferowany_czas_min.label}</span>
                <div className={styles.profileInlineRow}>
                  <select
                    className={styles.input}
                    value={czasMin}
                    onChange={(e) => setCzasMin(e.target.value)}
                    disabled={saving}
                  >
                    <option value="">Nie ustawiono</option>
                    {PRACOWNIA_PREFERENCE_DEFS.preferowany_czas_min.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  {czasMin && (
                    <button
                      type="button"
                      className={styles.secondary}
                      onClick={() => handleClearDomainKey("preferowany_czas_min")}
                      disabled={saving}
                    >
                      Usuń
                    </button>
                  )}
                </div>
              </label>
            </div>

            <div className={styles.profileField}>
              <label className={styles.profileLabel}>
                <span>{PRACOWNIA_PREFERENCE_DEFS.wojewodztwo.label}</span>
                <div className={styles.profileInlineRow}>
                  <input
                    type="text"
                    className={styles.input}
                    value={wojewodztwo}
                    maxLength={60}
                    placeholder={PRACOWNIA_PREFERENCE_DEFS.wojewodztwo.placeholder}
                    onChange={(e) => setWojewodztwo(e.target.value)}
                    disabled={saving}
                  />
                  {wojewodztwo.trim() && (
                    <button
                      type="button"
                      className={styles.secondary}
                      onClick={() => handleClearDomainKey("wojewodztwo")}
                      disabled={saving}
                    >
                      Usuń
                    </button>
                  )}
                </div>
              </label>
            </div>
          </div>
        </section>

        <section className={styles.profileCard}>
          <h2 className={styles.profileSectionTitle}>Pozostałe zapamiętane fakty</h2>
          {customRows.length === 0 ? (
            <p className={styles.profileHint}>
              Brak dodatkowych faktów (np. miasto, ulubione jedzenie, styl odpowiedzi). Możesz
              powiedzieć o nich agentowi w czacie albo dodać pozycję poniżej.
            </p>
          ) : (
            <div className={styles.prefList}>
              {customRows.map((row) => (
                <div key={row.rowId} className={styles.prefRow}>
                  <input
                    type="text"
                    className={styles.input}
                    aria-label="Nazwa faktu"
                    value={row.key}
                    maxLength={60}
                    placeholder="Nazwa (np. miasto)"
                    onChange={(e) =>
                      setCustomRows((prev) =>
                        prev.map((item) =>
                          item.rowId === row.rowId ? { ...item, key: e.target.value } : item,
                        ),
                      )
                    }
                    disabled={saving}
                  />
                  <input
                    type="text"
                    className={styles.input}
                    aria-label={`Wartość dla ${labelForPreferenceKey(row.key)}`}
                    value={row.value}
                    maxLength={200}
                    placeholder="Wartość"
                    onChange={(e) =>
                      setCustomRows((prev) =>
                        prev.map((item) =>
                          item.rowId === row.rowId ? { ...item, value: e.target.value } : item,
                        ),
                      )
                    }
                    disabled={saving}
                  />
                  <button
                    type="button"
                    className={styles.dangerButton}
                    onClick={() =>
                      handleDeleteCustomRow(row.rowId, labelForPreferenceKey(row.key))
                    }
                    disabled={saving}
                  >
                    Usuń
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className={styles.prefAddRow}>
            <input
              type="text"
              className={styles.input}
              placeholder="Nowa nazwa (np. miasto)"
              aria-label="Nazwa nowego faktu"
              value={newFactKey}
              maxLength={60}
              onChange={(e) => setNewFactKey(e.target.value)}
              disabled={saving}
            />
            <input
              type="text"
              className={styles.input}
              placeholder="Wartość (np. Toruń)"
              aria-label="Wartość nowego faktu"
              value={newFactValue}
              maxLength={200}
              onChange={(e) => setNewFactValue(e.target.value)}
              disabled={saving}
            />
            <button
              type="button"
              className={styles.secondary}
              onClick={handleAddFact}
              disabled={saving}
            >
              Dodaj pozycję
            </button>
          </div>
        </section>

        <div className={styles.profileActions}>
          <button type="submit" className={styles.button} disabled={saving}>
            {saving ? "Zapisywanie…" : "Zapisz zmiany"}
          </button>
          <button
            type="button"
            className={styles.dangerButton}
            onClick={handleClearAll}
            disabled={saving}
          >
            Wyczyść cały profil
          </button>
        </div>
      </form>
      </div>
    </AppShell>
  );
}
