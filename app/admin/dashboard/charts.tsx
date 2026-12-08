"use client";

import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import styles from "../admin.module.css";

// Wykresy dzień po dniu (Recharts działa w przeglądarce, stąd komponent kliencki). Dostaje wyłącznie policzone liczby:
// żadnych kluczy, adresów e-mail ani surowych wierszy z bazy. Dzień bez danych ma wartość 0 (nie brakuje go na osi).
// Wyjątek: koszt dnia z tokenami bez ceny modelu to null (przerwa w linii), a nie zero.

export type ChartDay = {
  label: string;
  users: number;
  conversations: number | null;
  inputTokens: number;
  outputTokens: number;
  cost: number | null;
};

const GRID = "var(--border)";
const TICK = { fill: "var(--muted)", fontSize: 12 };
const TOOLTIP = {
  contentStyle: { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, color: "var(--text)" },
  labelStyle: { color: "var(--accent-strong)" },
  cursor: { fill: "rgba(128, 140, 170, 0.14)" },
};
const nf = new Intl.NumberFormat("pl-PL");

function Card({ title, note, summary, children }: { title: string; note: string; summary: string; children: React.ReactNode }) {
  return (
    <figure className={styles.chartCard} style={{ margin: 0 }}>
      <figcaption>
        <h3 className={styles.chartTitle}>{title}</h3>
        <p className={styles.chartNote}>{note}</p>
      </figcaption>
      <div className={styles.chartBox} role="img" aria-label={summary}>
        {children}
      </div>
    </figure>
  );
}

function xAxis(days: number) {
  // Przy 30 dniach nie pokazujemy każdej etykiety, żeby się nie zlewały.
  return <XAxis dataKey="label" tick={TICK} stroke={GRID} interval={days > 10 ? "preserveStartEnd" : 0} minTickGap={days > 10 ? 18 : 0} />;
}

function bars(data: ChartDay[], key: "users" | "conversations", name: string) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        {xAxis(data.length)}
        <YAxis tick={TICK} stroke={GRID} allowDecimals={false} width={36} tickFormatter={(v: number) => nf.format(v)} />
        <Tooltip {...TOOLTIP} formatter={(v) => [nf.format(Number(v)), name]} />
        <Bar dataKey={key} name={name} fill="var(--accent)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

const sentence = (data: ChartDay[], value: (d: ChartDay) => number | null, unit: string) =>
  data.map((d) => `${d.label}: ${value(d) === null ? "brak danych" : nf.format(Number(value(d)))} ${unit}`).join("; ");

export default function DashboardCharts({ data, costAvailable }: { data: ChartDay[]; costAvailable: boolean }) {
  return (
    <div className={styles.charts}>
      <Card title="Aktywni użytkownicy" note="Osoby z co najmniej jednym wywołaniem agenta danego dnia (api_usage)." summary={`Aktywni użytkownicy dzień po dniu. ${sentence(data, (d) => d.users, "osób")}`}>
        {bars(data, "users", "Użytkownicy")}
      </Card>
      <Card title="Nowe rozmowy" note="Rozmowy założone danego dnia (conversations)." summary={`Nowe rozmowy dzień po dniu. ${sentence(data, (d) => d.conversations, "rozmów")}`}>
        {data.every((d) => d.conversations === null) ? <p className={styles.note}>Brak danych: nie udało się odczytać tabeli rozmów.</p> : bars(data, "conversations", "Rozmowy")}
      </Card>
      <Card
        title="Tokeny: wejściowe i wyjściowe"
        note="Tokeny wejściowe (pytania i instrukcje) oraz wyjściowe (odpowiedzi), razem na słupku (api_usage)."
        summary={`Tokeny dzień po dniu, wejściowe plus wyjściowe. ${sentence(data, (d) => d.inputTokens + d.outputTokens, "tokenów")}`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            {xAxis(data.length)}
            <YAxis tick={TICK} stroke={GRID} width={56} tickFormatter={(v: number) => nf.format(v)} />
            <Tooltip {...TOOLTIP} formatter={(v, name) => [nf.format(Number(v)), String(name)]} />
            <Legend wrapperStyle={{ color: "var(--muted)", fontSize: 12 }} />
            <Bar dataKey="inputTokens" name="Wejściowe" stackId="t" fill="var(--accent)" isAnimationActive={false} />
            <Bar dataKey="outputTokens" name="Wyjściowe" stackId="t" fill="var(--accent-strong)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </Card>
      <Card title="Koszt (szacunek, USD)" note="Tokeny razy cena modelu z lib/model-pricing.ts. To szacunek, nie faktura." summary={`Szacunkowy koszt dzień po dniu. ${sentence(data, (d) => d.cost, "USD")}`}>
        {costAvailable ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              {xAxis(data.length)}
              <YAxis tick={TICK} stroke={GRID} width={48} tickFormatter={(v: number) => `$${v}`} />
              <Tooltip {...TOOLTIP} formatter={(v) => [`$${Number(v).toFixed(4)} (szacunek)`, "Koszt"]} />
              <Line type="monotone" dataKey="cost" name="Koszt" stroke="var(--accent-strong)" strokeWidth={3} dot={{ r: 3, fill: "var(--accent-strong)" }} connectNulls={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <p className={styles.note}>Brak danych: żaden użyty model nie ma ceny w lib/model-pricing.ts, więc kosztu nie da się policzyć.</p>
        )}
      </Card>
    </div>
  );
}
