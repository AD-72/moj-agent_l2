"use client";

import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AdminDashboardData } from "@/lib/admin-analytics";
import type { UserDisplayInfo } from "@/lib/user-display";
import AppShell from "../../app-shell";
import styles from "../../page.module.css";
import AdminTabs from "../admin-tabs";

interface AdminDashboardClientProps {
  userEmail?: string | null;
  userDisplay?: UserDisplayInfo | null;
  initialData: AdminDashboardData | null;
  initialError: string | null;
}

function formatUsd(amount: number): string {
  if (amount > 0 && amount < 0.0001) return "< $0.0001";
  return `$${amount.toFixed(4)}`;
}

function formatCompactNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

export default function AdminDashboardClient({
  userEmail = null,
  userDisplay = null,
  initialData,
  initialError,
}: AdminDashboardClientProps) {
  const [data, setData] = useState<AdminDashboardData | null>(initialData);
  const [days, setDays] = useState<7 | 30>(initialData?.days ?? 7);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);

  async function loadPeriod(nextDays: 7 | 30) {
    if (loading) return;
    setLoading(true);
    setError(null);
    setDays(nextDays);
    try {
      const res = await fetch(`/api/admin/dashboard?days=${nextDays}`, { cache: "no-store" });
      if (res.status === 401) {
        window.location.replace("/login?next=%2Fadmin%2Fdashboard");
        return;
      }
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: AdminDashboardData;
        error?: { message?: string };
      } | null;

      if (!res.ok || !body?.ok || !body.data) {
        setError(
          body?.error?.message ?? "Nie udało się pobrać statystyk. Odśwież stronę i spróbuj ponownie.",
        );
        return;
      }
      setData(body.data);
    } catch {
      setError("Brak połączenia z serwerem podczas odświeżania statystyk.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell userEmail={userEmail} userDisplay={userDisplay}>
      <div className={styles.securityWrap}>
        <AdminTabs />

        <header className={styles.pageHeader}>
          <div className={styles.brand}>
            <h1 className={styles.title}>Statystyki produktu</h1>
            <p className={styles.subtitle}>
              Asystent Pracowni z Oknem na Świat · aktywność, tokeny i szacunkowy koszt (czas polski)
            </p>
          </div>
          <div className={styles.adminToolbar}>
            <div className={styles.adminPeriodToggle} role="group" aria-label="Zakres dni">
              <button
                type="button"
                className={days === 7 ? styles.adminPeriodBtnActive : styles.adminPeriodBtn}
                disabled={loading}
                onClick={() => void loadPeriod(7)}
              >
                7 dni
              </button>
              <button
                type="button"
                className={days === 30 ? styles.adminPeriodBtnActive : styles.adminPeriodBtn}
                disabled={loading}
                onClick={() => void loadPeriod(30)}
              >
                30 dni
              </button>
            </div>
            <button
              type="button"
              className={styles.secondary}
              disabled={loading}
              onClick={() => void loadPeriod(days)}
            >
              {loading ? "Ładuję…" : "Odśwież"}
            </button>
          </div>
        </header>

        {loading && (
          <p className={styles.waiting} role="status" aria-live="polite">
            Odświeżam statystyki dla zakresu {days} dni…
          </p>
        )}

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {data && (
          <>
            <section className={styles.adminKpiGrid} aria-label="Główne metryki">
              <article className={styles.adminKpiCard}>
                <span className={styles.securityStatLabel}>Użytkownicy</span>
                <strong className={styles.adminKpiValue}>
                  {data.activeUsersInPeriod.toLocaleString("pl-PL")} aktywnych
                </strong>
                <span className={styles.adminKpiSub}>
                  wszystkich kont: {data.totalUsers.toLocaleString("pl-PL")} · nowych:{" "}
                  {data.newUsersInPeriod.toLocaleString("pl-PL")}
                </span>
                <small className={styles.adminKpiSource}>
                  Źródło: auth.users, api_usage, conversations · ostatnie {data.days} dni (od{" "}
                  {data.sinceDayIso})
                </small>
              </article>

              <article className={styles.adminKpiCard}>
                <span className={styles.securityStatLabel}>Rozmowy</span>
                <strong className={styles.adminKpiValue}>
                  {data.conversationsInPeriod.toLocaleString("pl-PL")}
                </strong>
                <span className={styles.adminKpiSub}>
                  wywołań modelu: {data.callsCount.toLocaleString("pl-PL")}
                </span>
                <small className={styles.adminKpiSource}>
                  Źródło: public.conversations · ostatnie {data.days} dni (od {data.sinceDayIso})
                </small>
              </article>

              <article className={styles.adminKpiCard}>
                <span className={styles.securityStatLabel}>Tokeny</span>
                <strong className={styles.adminKpiValue}>
                  {data.totalTokens.toLocaleString("pl-PL")}
                </strong>
                <span className={styles.adminKpiSub}>
                  wejście: {data.inputTokens.toLocaleString("pl-PL")} · wyjście:{" "}
                  {data.outputTokens.toLocaleString("pl-PL")}
                </span>
                <small className={styles.adminKpiSource}>
                  Źródło: public.api_usage · ostatnie {data.days} dni (od {data.sinceDayIso})
                </small>
              </article>

              <article className={styles.adminKpiCard}>
                <span className={styles.securityStatLabel}>Koszty (szacunek)</span>
                <strong className={styles.adminKpiValue}>
                  {data.estimatedCostUsd !== null
                    ? `${formatUsd(data.estimatedCostUsd)} szacunek`
                    : "brak danych"}
                </strong>
                <span className={styles.adminKpiSub}>
                  {data.callsCount === 0
                    ? "brak zarejestrowanych wywołań"
                    : data.unpricedCallsCount > 0
                      ? `brak cennika dla ${data.unpricedCallsCount} z ${data.callsCount} wywołań`
                      : `wyceniono wszystkie ${data.pricedCallsCount} wywołania`}
                </span>
                <small className={styles.adminKpiSource}>
                  Źródło: public.api_usage + lib/model-pricing.ts · ostatnie {data.days} dni
                  {data.unpricedModels.length > 0
                    ? ` (bez ceny: ${data.unpricedModels.slice(0, 2).join(", ")})`
                    : ""}
                </small>
              </article>
            </section>

            <section className={styles.securityCard} aria-label="Piąta metryka: zapytania o zajęcia">
              <div className={styles.adminInquiryHeader}>
                <div>
                  <span className={styles.securityStatLabel}>
                    Dodatkowa metryka produktu (ostatnie {data.days} dni)
                  </span>
                  <h2 className={styles.securitySectionTitle}>Zapytania o zajęcia</h2>
                </div>
                <strong className={styles.adminInquiryTotal}>
                  {data.classInquiries.total.toLocaleString("pl-PL")}
                </strong>
              </div>

              <div className={styles.adminInquiryGrid}>
                <div className={styles.adminInquiryGroup}>
                  <span className={styles.adminInquiryGroupTitle}>Według kanału</span>
                  <ul className={styles.adminInquiryList}>
                    <li>
                      <span>Webhook (formularz)</span>
                      <strong>{data.classInquiries.byChannel.webhook}</strong>
                    </li>
                    <li>
                      <span>Czat (wycena zajęć)</span>
                      <strong>{data.classInquiries.byChannel.chat}</strong>
                    </li>
                    <li>
                      <span>Triage (oferta i ceny)</span>
                      <strong>{data.classInquiries.byChannel.triage}</strong>
                    </li>
                    <li>
                      <span>Analiza (sales)</span>
                      <strong>{data.classInquiries.byChannel.analyze}</strong>
                    </li>
                  </ul>
                </div>
                <div className={styles.adminInquiryGroup}>
                  <span className={styles.adminInquiryGroupTitle}>Według rodzaju zajęć</span>
                  <ul className={styles.adminInquiryList}>
                    <li>
                      <span>Korepetycyjne</span>
                      <strong>{data.classInquiries.byType.korepetycyjne}</strong>
                    </li>
                    <li>
                      <span>Egzaminacyjne</span>
                      <strong>{data.classInquiries.byType.egzaminacyjne}</strong>
                    </li>
                    <li>
                      <span>Konkursy i olimpiady</span>
                      <strong>{data.classInquiries.byType.konkursowe}</strong>
                    </li>
                    <li>
                      <span>Pozostałe / nieokreślone</span>
                      <strong>{data.classInquiries.byType.inne}</strong>
                    </li>
                  </ul>
                </div>
              </div>

              <small className={styles.adminKpiSource}>
                Źródło: public.briefings (webhook zapytanie_o_zajecia) + public.api_usage
                (zanonimizowany znacznik bez treści rozmów) · ostatnie {data.days} dni (od{" "}
                {data.sinceDayIso}). Kanały czat, Triage i Analiza zliczają się od momentu
                wdrożenia.
              </small>
            </section>

            <section className={styles.securityCard} aria-label="Wykres tokenów dzień po dniu">
              <h2 className={styles.securitySectionTitle}>
                Tokeny dzień po dniu (wejściowe i wyjściowe)
              </h2>
              <div className={styles.adminChartBox}>
                <ResponsiveContainer width="100%" height={270}>
                  <BarChart data={data.daily} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 12 }} />
                    <YAxis
                      tickFormatter={formatCompactNumber}
                      tick={{ fill: "var(--muted)", fontSize: 12 }}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "var(--surface)",
                        borderColor: "var(--border-strong)",
                        borderRadius: 10,
                        color: "var(--foreground)",
                      }}
                    />
                    <Legend />
                    <Bar
                      dataKey="inputTokens"
                      name="Tokeny wejściowe"
                      stackId="tokens"
                      fill="var(--primary)"
                      radius={[0, 0, 0, 0]}
                    />
                    <Bar
                      dataKey="outputTokens"
                      name="Tokeny wyjściowe"
                      stackId="tokens"
                      fill="var(--accent)"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className={styles.adminChartsTwoCol}>
              <article className={styles.securityCard} aria-label="Rozmowy i aktywni użytkownicy">
                <h2 className={styles.securitySectionTitle}>
                  Rozmowy i aktywni użytkownicy
                </h2>
                <div className={styles.adminChartBox}>
                  <ResponsiveContainer width="100%" height={240}>
                    <ComposedChart
                      data={data.daily}
                      margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 12 }} />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: "var(--muted)", fontSize: 12 }}
                      />
                      <Tooltip
                        contentStyle={{
                          background: "var(--surface)",
                          borderColor: "var(--border-strong)",
                          borderRadius: 10,
                          color: "var(--foreground)",
                        }}
                      />
                      <Legend />
                      <Bar
                        dataKey="conversations"
                        name="Rozmowy"
                        fill="var(--primary)"
                        radius={[4, 4, 0, 0]}
                      />
                      <Line
                        type="monotone"
                        dataKey="activeUsers"
                        name="Aktywni użytkownicy"
                        stroke="var(--accent)"
                        strokeWidth={2.5}
                        dot={{ r: 3 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </article>

              <article className={styles.securityCard} aria-label="Szacowany koszt dzienny">
                <h2 className={styles.securitySectionTitle}>
                  Szacowany koszt dzienny (USD)
                </h2>
                <div className={styles.adminChartBox}>
                  <ResponsiveContainer width="100%" height={240}>
                    <AreaChart
                      data={data.daily}
                      margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 12 }} />
                      <YAxis
                        tickFormatter={(v) => `$${Number(v).toFixed(3)}`}
                        tick={{ fill: "var(--muted)", fontSize: 12 }}
                      />
                      <Tooltip
                        formatter={(value) => [formatUsd(Number(value)), "Koszt (szacunek)"]}
                        contentStyle={{
                          background: "var(--surface)",
                          borderColor: "var(--border-strong)",
                          borderRadius: 10,
                          color: "var(--foreground)",
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="estimatedCostUsd"
                        name="Koszt (szacunek)"
                        stroke="var(--accent)"
                        fill="var(--accent)"
                        fillOpacity={0.2}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </article>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
