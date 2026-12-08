import { priceFor, type ModelPrice } from "@/lib/model-pricing";
import { tokenCount } from "@/lib/usage-rules";
import { warsawDay, warsawDayStartUtc } from "@/lib/warsaw-time";

// Reguły panelu administratora (/admin/dashboard i /admin/users) bez dostępu do sieci i bazy, żeby dało się je testować:
// dni, sumy, szacunek kosztu, wiersze tabeli kont, sortowanie, wyszukiwanie i decyzja, czy konto wolno zablokować.

export const DASHBOARD_DAYS = 7;

// Dozwolone okresy panelu (w dniach). Wartość z adresu (?okres=…) przechodzi tylko przez tę listę.
export const PERIODS = [7, 30] as const;
export type Period = (typeof PERIODS)[number];

export function parsePeriod(raw: string | string[] | undefined): Period {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === "30" ? 30 : 7;
}

// Ostatnie n dni kalendarzowych w Polsce (RRRR-MM-DD), od najstarszego do dzisiejszego.
export function lastDays(now: Date, n: number = DASHBOARD_DAYS): string[] {
  const base = Date.parse(`${warsawDay(now)}T12:00:00Z`);
  const days: string[] = [];
  for (let i = n - 1; i >= 0; i--) days.push(new Date(base - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  return days;
}

// Początek okna (północ czasu polskiego pierwszego z dni) jako chwila w UTC.
export function windowStart(now: Date, n: number = DASHBOARD_DAYS): Date {
  return warsawDayStartUtc(lastDays(now, n)[0]);
}

export function dayLabel(day: string): string {
  return `${day.slice(8, 10)}.${day.slice(5, 7)}`;
}

export type UsageRecord = {
  user_id: string;
  created_at: string;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
};
export type ConversationRecord = { user_id: string | null; created_at: string };

export type CostEstimate = {
  // Szacunek w USD. null = nie da się policzyć (są tokeny, ale żaden użyty model nie ma ceny w lib/model-pricing.ts).
  value: number | null;
  // Tokeny, których nie wliczono, bo model nie ma ceny (koszt jest wtedy niepełny).
  unpricedTokens: number;
  // Ile wywołań (z tokenami) nie ma kosztu, bo model nie ma ceny w lib/model-pricing.ts (albo wiersz nie ma nazwy modelu).
  unpricedCalls: number;
};

// Koszt = tokeny wejściowe i wyjściowe razy cena modelu za milion tokenów.
export function estimateCost(rows: ReadonlyArray<UsageRecord>, lookup: (model: string | null) => ModelPrice | null = priceFor): CostEstimate {
  let value = 0;
  let pricedTokens = 0;
  let unpricedTokens = 0;
  let unpricedCalls = 0;
  for (const row of rows) {
    const input = tokenCount(row.input_tokens);
    const output = tokenCount(row.output_tokens);
    if (input + output === 0) continue;
    const price = lookup(row.model);
    if (!price) {
      unpricedTokens += input + output;
      unpricedCalls += 1;
      continue;
    }
    value += (input * price.inputPerMillion + output * price.outputPerMillion) / 1_000_000;
    pricedTokens += input + output;
  }
  // Bez żadnych tokenów koszt to naprawdę zero; z tokenami bez ceny nie wiemy, więc null.
  if (pricedTokens === 0 && unpricedTokens > 0) return { value: null, unpricedTokens, unpricedCalls };
  return { value, unpricedTokens, unpricedCalls };
}

export type DayPoint = {
  day: string;
  label: string;
  users: number;
  // null: nie udało się odczytać tabeli rozmów.
  conversations: number | null;
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  cost: number | null;
};

export type DashboardData = {
  // Długość okresu w dniach (7 albo 30).
  period: number;
  days: DayPoint[];
  totals: {
    users: number;
    conversations: number | null;
    tokens: number;
    inputTokens: number;
    outputTokens: number;
    cost: CostEstimate;
    calls: number;
    // Wywołań z tokenami, dla których nie znamy kosztu (patrz CostEstimate.unpricedCalls).
    unpricedCalls: number;
  };
  // Od kiedy liczymy (północ czasu polskiego pierwszego dnia okna), ISO w UTC.
  since: string;
};

// Cztery metryki z ostatnich 7 dni. Każdy dzień okna jest na wykresie (dzień bez danych to zero, nie brak punktu).
export function buildDashboard(
  usage: ReadonlyArray<UsageRecord>,
  conversations: ReadonlyArray<ConversationRecord> | null,
  now: Date,
  lookup: (model: string | null) => ModelPrice | null = priceFor,
  period: number = DASHBOARD_DAYS,
): DashboardData {
  const days = lastDays(now, period);
  const start = windowStart(now, period);
  const usageByDay = new Map<string, UsageRecord[]>(days.map((d) => [d, []]));
  for (const row of usage) {
    const at = new Date(row.created_at);
    if (Number.isNaN(at.getTime()) || at < start) continue;
    usageByDay.get(warsawDay(at))?.push(row);
  }
  const convByDay = new Map<string, number>(days.map((d) => [d, 0]));
  let convTotal = 0;
  for (const row of conversations ?? []) {
    const at = new Date(row.created_at);
    if (Number.isNaN(at.getTime()) || at < start) continue;
    const day = warsawDay(at);
    if (!convByDay.has(day)) continue;
    convByDay.set(day, (convByDay.get(day) ?? 0) + 1);
    convTotal += 1;
  }

  const points: DayPoint[] = days.map((day) => {
    const rows = usageByDay.get(day) ?? [];
    return {
      day,
      label: dayLabel(day),
      users: new Set(rows.map((r) => r.user_id)).size,
      conversations: conversations === null ? null : (convByDay.get(day) ?? 0),
      inputTokens: rows.reduce((sum, r) => sum + tokenCount(r.input_tokens), 0),
      outputTokens: rows.reduce((sum, r) => sum + tokenCount(r.output_tokens), 0),
      tokens: rows.reduce((sum, r) => sum + tokenCount(r.input_tokens) + tokenCount(r.output_tokens), 0),
      cost: estimateCost(rows, lookup).value,
    };
  });

  const inWindow = days.flatMap((d) => usageByDay.get(d) ?? []);
  const inputTokens = inWindow.reduce((sum, r) => sum + tokenCount(r.input_tokens), 0);
  const outputTokens = inWindow.reduce((sum, r) => sum + tokenCount(r.output_tokens), 0);
  const cost = estimateCost(inWindow, lookup);
  return {
    period,
    days: points,
    totals: {
      users: new Set(inWindow.map((r) => r.user_id)).size,
      conversations: conversations === null ? null : convTotal,
      tokens: inputTokens + outputTokens,
      inputTokens,
      outputTokens,
      cost,
      calls: inWindow.length,
      unpricedCalls: cost.unpricedCalls,
    },
    since: start.toISOString(),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Konta

// Konto z Supabase Auth (tylko pola, których używamy).
export type AuthAccount = {
  id: string;
  email: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  banned_until: string | null;
};

export type AccountRow = {
  id: string;
  email: string;
  createdAt: string;
  lastSignInAt: string | null;
  conversations: number | null;
  tokens7d: number;
  tokensToday: number;
  blockedAttempts: number | null;
  blocked: boolean;
  // Konto z ADMIN_EMAILS: nie można go zablokować.
  isAdminAccount: boolean;
  // Konto osoby, która ogląda panel: nie można zablokować samego siebie.
  isSelf: boolean;
};

// Zablokowane, gdy data „banned_until” jest w przyszłości (blokada w Supabase Auth ma datę końca).
export function isBanned(bannedUntil: string | null | undefined, now: Date): boolean {
  if (!bannedUntil) return false;
  const until = Date.parse(bannedUntil);
  return Number.isFinite(until) && until > now.getTime();
}

export function buildAccountRows(input: {
  accounts: ReadonlyArray<AuthAccount>;
  usage7d: ReadonlyArray<{ user_id: string; input_tokens: number | null; output_tokens: number | null; created_at: string }>;
  todayStart: Date;
  conversationCounts: ReadonlyMap<string, number> | null;
  blockedCounts: ReadonlyMap<string, number> | null;
  adminEmails: ReadonlyArray<string>;
  selfId: string;
  now: Date;
}): AccountRow[] {
  const week = new Map<string, number>();
  const today = new Map<string, number>();
  for (const row of input.usage7d) {
    const tokens = tokenCount(row.input_tokens) + tokenCount(row.output_tokens);
    week.set(row.user_id, (week.get(row.user_id) ?? 0) + tokens);
    if (new Date(row.created_at) >= input.todayStart) today.set(row.user_id, (today.get(row.user_id) ?? 0) + tokens);
  }
  return input.accounts.map((account) => {
    const email = account.email ?? "";
    return {
      id: account.id,
      email: email || "(brak adresu)",
      createdAt: account.created_at,
      lastSignInAt: account.last_sign_in_at,
      conversations: input.conversationCounts === null ? null : (input.conversationCounts.get(account.id) ?? 0),
      tokens7d: week.get(account.id) ?? 0,
      tokensToday: today.get(account.id) ?? 0,
      blockedAttempts: input.blockedCounts === null ? null : (input.blockedCounts.get(account.id) ?? 0),
      blocked: isBanned(account.banned_until, input.now),
      isAdminAccount: email !== "" && input.adminEmails.includes(email.trim().toLowerCase()),
      isSelf: account.id === input.selfId,
    };
  });
}

export const SORT_KEYS = ["tokens7d", "tokensToday", "conversations", "blockedAttempts", "createdAt", "email"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export const SORT_LABELS: Record<SortKey, string> = {
  tokens7d: "Tokeny z 7 dni (malejąco)",
  tokensToday: "Tokeny z dziś (malejąco)",
  conversations: "Liczba rozmów (malejąco)",
  blockedAttempts: "Zablokowane próby (malejąco)",
  createdAt: "Data założenia (od najnowszych)",
  email: "Adres e-mail (A–Z)",
};

export function parseSort(raw: string | string[] | undefined): SortKey {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (SORT_KEYS as readonly string[]).includes(value ?? "") ? (value as SortKey) : "tokens7d";
}

export function parseQuery(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (value ?? "").trim().slice(0, 100);
}

export function filterAccounts(rows: ReadonlyArray<AccountRow>, query: string): AccountRow[] {
  const needle = query.trim().toLowerCase();
  return needle === "" ? [...rows] : rows.filter((row) => row.email.toLowerCase().includes(needle));
}

export function sortAccounts(rows: ReadonlyArray<AccountRow>, key: SortKey): AccountRow[] {
  const num = (value: number | null) => value ?? -1;
  const byEmail = (a: AccountRow, b: AccountRow) => a.email.localeCompare(b.email, "pl");
  const list = [...rows];
  switch (key) {
    case "email":
      return list.sort(byEmail);
    case "createdAt":
      return list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : byEmail(a, b)));
    case "conversations":
    case "blockedAttempts":
    case "tokens7d":
    case "tokensToday":
      return list.sort((a, b) => num(b[key]) - num(a[key]) || byEmail(a, b));
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Blokowanie

// Identyfikator konta w Supabase Auth to UUID. Wszystko inne odrzucamy, zanim zapytamy bazę.
export function isUserId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export type BlockDecision = { ok: true } | { ok: false; reason: string };

// Czy administrator `actor` może zablokować konto `target`. Nie wolno: siebie ani żadnego adresu z ADMIN_EMAILS
// (adres porównujemy bez względu na wielkość liter). Odblokować wolno każde konto.
export function canBlock(
  actor: { id: string },
  target: { id: string; email: string | null },
  adminEmails: ReadonlyArray<string>,
): BlockDecision {
  if (target.id === actor.id) return { ok: false, reason: "Nie możesz zablokować własnego konta." };
  const email = (target.email ?? "").trim().toLowerCase();
  if (email !== "" && adminEmails.includes(email)) return { ok: false, reason: "Nie można zablokować konta administratora (adres z ADMIN_EMAILS)." };
  return { ok: true };
}

// Blokada w Supabase Auth to „ban_duration”: 100 lat (876000 godzin). Odblokowanie to wartość „none”.
export const BAN_DURATION = "876000h";
export const UNBAN_DURATION = "none";

export const BLOCKED_ACCOUNT_TEXT = "To konto zostało zablokowane przez administratora. Skontaktuj się z administratorem.";
