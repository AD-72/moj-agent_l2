import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

export type SecurityEventKind =
  | "odrzucone wejście"
  | "odrzucony dokument"
  | "zatrzymana odpowiedź"
  | "limit godzinowy"
  | "limit dzienny"
  | "brak dostępu"
  | "blokada konta"
  | "odblokowanie konta";

const DEFAULT_HOURLY_RATE_LIMIT = 50;
const DEFAULT_DAILY_TOKEN_LIMIT = 10_000;
const HOUR_MS = 60 * 60 * 1000;
const LIMIT_EVENT_DEDUPE_MS = 10 * 60 * 1000;
const WARSAW_TZ = "Europe/Warsaw";

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) return fallback;
  return parsed;
}

export function getHourlyRateLimit(): number {
  return parsePositiveIntEnv("RATE_LIMIT_PER_HOUR", DEFAULT_HOURLY_RATE_LIMIT);
}

export function getDailyTokenLimit(): number {
  return parsePositiveIntEnv("DAILY_TOKEN_LIMIT", DEFAULT_DAILY_TOKEN_LIMIT);
}

export interface WarsawDayWindow {
  dayIso: string;
  dayStartUtcIso: string;
  nextResetUtcIso: string;
  dayStartWarsawLabel: string;
  nextResetWarsawLabel: string;
  minutesUntilReset: number;
}

function getDatePartsInTz(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = fmt.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");
  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: pick("hour"),
    minute: pick("minute"),
    second: pick("second"),
  };
}

// Wyznacza dokładny timestamp UTC dla 00:00:00 wskazanej daty w strefie Europe/Warsaw (uwzględnia CET/CEST).
function warsawMidnightToUtc(year: number, month: number, day: number): Date {
  const roughUtc = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const atRough = getDatePartsInTz(new Date(roughUtc), WARSAW_TZ);
  const observedAsUtc = Date.UTC(
    atRough.year,
    atRough.month - 1,
    atRough.day,
    atRough.hour,
    atRough.minute,
    atRough.second,
    0,
  );
  const offsetMs = observedAsUtc - roughUtc;
  const candidate = new Date(roughUtc - offsetMs);

  // Jedna iteracja korekcyjna na wypadek granicy zmiany czasu.
  const verify = getDatePartsInTz(candidate, WARSAW_TZ);
  const verifyAsUtc = Date.UTC(
    verify.year,
    verify.month - 1,
    verify.day,
    verify.hour,
    verify.minute,
    verify.second,
    0,
  );
  const desiredAsUtc = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  return new Date(candidate.getTime() + (desiredAsUtc - verifyAsUtc));
}

export function formatWarsawDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("pl-PL", {
    timeZone: WARSAW_TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

export function getWarsawDayIso(date: Date = new Date()): string {
  const p = getDatePartsInTz(date, WARSAW_TZ);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function getWarsawDayStartUtcIso(daysAgo = 0, now: Date = new Date()): string {
  const p = getDatePartsInTz(now, WARSAW_TZ);
  const targetCalendar = new Date(Date.UTC(p.year, p.month - 1, p.day - daysAgo));
  return warsawMidnightToUtc(
    targetCalendar.getUTCFullYear(),
    targetCalendar.getUTCMonth() + 1,
    targetCalendar.getUTCDate(),
  ).toISOString();
}

export function getWarsawDayWindow(now: Date = new Date()): WarsawDayWindow {
  const p = getDatePartsInTz(now, WARSAW_TZ);
  const dayStartUtc = warsawMidnightToUtc(p.year, p.month, p.day);

  const nextCalendarDay = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
  const nextResetUtc = warsawMidnightToUtc(
    nextCalendarDay.getUTCFullYear(),
    nextCalendarDay.getUTCMonth() + 1,
    nextCalendarDay.getUTCDate(),
  );

  const pad = (n: number) => String(n).padStart(2, "0");
  const dayIso = `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  const minutesUntilReset = Math.max(1, Math.ceil((nextResetUtc.getTime() - now.getTime()) / 60_000));

  return {
    dayIso,
    dayStartUtcIso: dayStartUtc.toISOString(),
    nextResetUtcIso: nextResetUtc.toISOString(),
    dayStartWarsawLabel: `${pad(p.day)}.${pad(p.month)}.${p.year}, 00:00`,
    nextResetWarsawLabel: `${pad(nextCalendarDay.getUTCDate())}.${pad(nextCalendarDay.getUTCMonth() + 1)}.${nextCalendarDay.getUTCFullYear()}, 00:00`,
    minutesUntilReset,
  };
}

export interface HourlyLimitEvaluation {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  retryAfterMinutes: number;
}

// Czysta funkcja oceny limitu godzinowego (wykorzystywana na serwerze oraz w testach jednostkowych).
export function evaluateHourlyLimit(
  timestampsMs: ReadonlyArray<number>,
  nowMs: number,
  limit: number,
): HourlyLimitEvaluation {
  const windowStart = nowMs - HOUR_MS;
  const recent = timestampsMs.filter((ts) => ts > windowStart && ts <= nowMs);
  const used = recent.length;
  const allowed = used < limit;

  let retryAfterMinutes = 0;
  if (!allowed && recent.length > 0) {
    const oldestInWindow = Math.min(...recent);
    retryAfterMinutes = Math.max(1, Math.ceil((oldestInWindow + HOUR_MS - nowMs) / 60_000));
  }

  return {
    allowed,
    used,
    limit,
    remaining: Math.max(0, limit - used),
    retryAfterMinutes,
  };
}

export interface DailyTokenUsageRow {
  createdAtIso: string;
  inputTokens: number;
  outputTokens: number;
}

export interface DailyTokenLimitEvaluation {
  allowed: boolean;
  usedTokens: number;
  limit: number;
  remainingTokens: number;
  percentUsed: number;
  dayWindow: WarsawDayWindow;
}

// Czysta funkcja oceny dziennego limitu tokenów od północy czasu Europe/Warsaw.
export function evaluateDailyTokenLimit(
  rows: ReadonlyArray<DailyTokenUsageRow>,
  now: Date,
  limit: number,
): DailyTokenLimitEvaluation {
  const dayWindow = getWarsawDayWindow(now);
  const dayStartMs = Date.parse(dayWindow.dayStartUtcIso);

  let usedTokens = 0;
  for (const row of rows) {
    const rowMs = Date.parse(row.createdAtIso);
    if (!Number.isNaN(rowMs) && rowMs >= dayStartMs) {
      usedTokens += Math.max(0, row.inputTokens) + Math.max(0, row.outputTokens);
    }
  }

  const percentUsed = limit > 0 ? Math.round((usedTokens / limit) * 100) : 0;

  return {
    allowed: usedTokens < limit,
    usedTokens,
    limit,
    remainingTokens: Math.max(0, limit - usedTokens),
    percentUsed,
    dayWindow,
  };
}

export function extractTokenUsage(
  usage: { inputTokens?: number; outputTokens?: number } | undefined,
): { inputTokens: number; outputTokens: number } {
  return {
    inputTokens: Math.max(0, Math.round(usage?.inputTokens ?? 0)),
    outputTokens: Math.max(0, Math.round(usage?.outputTokens ?? 0)),
  };
}

export async function logSecurityEvent(params: {
  userId?: string | null;
  userEmail?: string | null;
  kind: SecurityEventKind;
  reason: string;
}): Promise<void> {
  if (!isSupabaseConfigured()) return;

  try {
    const supabase = getSupabaseClient();
    const userId = params.userId ?? null;
    const isLimitEvent = params.kind === "limit godzinowy" || params.kind === "limit dzienny";

    // Deduplikacja zdarzeń limitów: maksymalnie jeden wpis tego samego typu na 10 minut dla użytkownika.
    if (isLimitEvent && userId) {
      const dedupeSinceIso = new Date(Date.now() - LIMIT_EVENT_DEDUPE_MS).toISOString();
      const { data: existing, error: dedupeErr } = await supabase
        .from("security_events")
        .select("id")
        .eq("user_id", userId)
        .eq("kind", params.kind)
        .gte("created_at", dedupeSinceIso)
        .limit(1);

      if (!dedupeErr && Array.isArray(existing) && existing.length > 0) {
        return;
      }
    }

    const { error } = await supabase.from("security_events").insert({
      user_id: userId,
      user_email: params.userEmail ?? null,
      kind: params.kind,
      reason: params.reason.slice(0, 300),
    });

    if (error) {
      console.error("Nie udało się zapisać zdarzenia bezpieczeństwa:", error.message);
    }
  } catch (err) {
    console.error(
      "Błąd zapisu zdarzenia bezpieczeństwa:",
      err instanceof Error ? err.message : "nieznany błąd",
    );
  }
}

export type ApiUsageCheckResult =
  | { allowed: true; usageId: number }
  | {
      allowed: false;
      status: 403 | 429 | 503;
      code: "account_banned" | "rate_limit" | "daily_token_limit" | "limit_unavailable";
      message: string;
    };

// Sprawdza oba limity (godzinowy i dzienny) w trybie fail-closed, a następnie zapisuje
// jedno wywołanie w public.api_usage (przed walidacją wejścia i wywołaniem modelu).
export async function checkAndRecordApiUsage(params: {
  userId: string;
  userEmail: string | null;
  endpoint: string;
  model?: string | null;
}): Promise<ApiUsageCheckResult> {
  if (!isSupabaseConfigured()) {
    return {
      allowed: false,
      status: 503,
      code: "limit_unavailable",
      message:
        "Nie udało się zweryfikować limitów użycia (brak konfiguracji serwerowej Supabase). Ze względów bezpieczeństwa wywołanie zostało wstrzymane.",
    };
  }

  const now = new Date();
  const nowMs = now.getTime();
  const hourlyLimit = getHourlyRateLimit();
  const dailyTokenLimit = getDailyTokenLimit();
  const sixtyMinAgoIso = new Date(nowMs - HOUR_MS).toISOString();
  const dayWindow = getWarsawDayWindow(now);

  try {
    const supabase = getSupabaseClient();

    // 0. Natychmiastowe sprawdzenie blokady konta (działa od razu, nawet przy ważnym ciasteczku sesji).
    const { data: userLookup, error: userErr } = await supabase.auth.admin.getUserById(params.userId);
    if (!userErr && userLookup?.user) {
      const bannedUntil = (userLookup.user as { banned_until?: string | null }).banned_until;
      if (bannedUntil && Date.parse(bannedUntil) > nowMs) {
        return {
          allowed: false,
          status: 403,
          code: "account_banned",
          message: "Twoje konto zostało zablokowane przez administratora.",
        };
      }
    }

    // 1. Limit godzinowy
    const { data: recentRows, error: hourlyErr } = await supabase
      .from("api_usage")
      .select("created_at")
      .eq("user_id", params.userId)
      .gte("created_at", sixtyMinAgoIso);

    if (hourlyErr) {
      console.error("Błąd sprawdzania limitu godzinowego:", hourlyErr.message);
      return {
        allowed: false,
        status: 503,
        code: "limit_unavailable",
        message:
          "Nie udało się sprawdzić godzinowego limitu wywołań w bazie danych. Wywołanie zostało wstrzymane dla bezpieczeństwa.",
      };
    }

    const timestamps = ((recentRows ?? []) as Array<{ created_at: string }>)
      .map((r) => Date.parse(r.created_at))
      .filter((ts) => !Number.isNaN(ts));

    const hourlyEval = evaluateHourlyLimit(timestamps, nowMs, hourlyLimit);
    if (!hourlyEval.allowed) {
      await logSecurityEvent({
        userId: params.userId,
        userEmail: params.userEmail,
        kind: "limit godzinowy",
        reason: `Przekroczono limit ${hourlyLimit} wywołań/godz. na ${params.endpoint}`,
      });
      return {
        allowed: false,
        status: 429,
        code: "rate_limit",
        message: `Przekroczono godzinowy limit wywołań (${hourlyLimit}/godz.). Spróbuj ponownie za ${hourlyEval.retryAfterMinutes} min.`,
      };
    }

    // 2. Limit dzienny tokenów (czas polski Europe/Warsaw)
    const { data: dailyRows, error: dailyErr } = await supabase
      .from("api_usage")
      .select("created_at, input_tokens, output_tokens")
      .eq("user_id", params.userId)
      .gte("created_at", dayWindow.dayStartUtcIso);

    if (dailyErr) {
      console.error("Błąd sprawdzania dziennego limitu tokenów:", dailyErr.message);
      return {
        allowed: false,
        status: 503,
        code: "limit_unavailable",
        message:
          "Nie udało się sprawdzić dziennego limitu tokenów w bazie danych. Wywołanie zostało wstrzymane dla bezpieczeństwa.",
      };
    }

    const normalizedDailyRows: DailyTokenUsageRow[] = (
      (dailyRows ?? []) as Array<{
        created_at: string;
        input_tokens: number | null;
        output_tokens: number | null;
      }>
    ).map((r) => ({
      createdAtIso: r.created_at,
      inputTokens: Number(r.input_tokens ?? 0),
      outputTokens: Number(r.output_tokens ?? 0),
    }));

    const dailyEval = evaluateDailyTokenLimit(normalizedDailyRows, now, dailyTokenLimit);
    if (!dailyEval.allowed) {
      await logSecurityEvent({
        userId: params.userId,
        userEmail: params.userEmail,
        kind: "limit dzienny",
        reason: `Wykorzystano ${dailyEval.usedTokens}/${dailyTokenLimit} tokenów dzisiaj na ${params.endpoint}`,
      });
      return {
        allowed: false,
        status: 429,
        code: "daily_token_limit",
        message: `Wykorzystano dzienny limit tokenów (${dailyEval.usedTokens.toLocaleString("pl-PL")} / ${dailyTokenLimit.toLocaleString("pl-PL")}). Limit odnowi się o północy czasu polskiego (${dayWindow.nextResetWarsawLabel}, za ok. ${dayWindow.minutesUntilReset} min).`,
      };
    }

    // 3. Rejestracja przyjętego żądania (input_tokens/output_tokens uzupełniane po odpowiedzi modelu).
    const { data: inserted, error: insertErr } = await supabase
      .from("api_usage")
      .insert({
        user_id: params.userId,
        user_email: params.userEmail,
        endpoint: params.endpoint,
        model: params.model ?? null,
        input_tokens: 0,
        output_tokens: 0,
      })
      .select("id")
      .single<{ id: number | string }>();

    if (insertErr || !inserted) {
      console.error("Błąd zapisu api_usage:", insertErr?.message ?? "brak danych");
      return {
        allowed: false,
        status: 503,
        code: "limit_unavailable",
        message:
          "Nie udało się zapisać licznika użycia w bazie danych. Wywołanie zostało wstrzymane dla bezpieczeństwa.",
      };
    }

    return { allowed: true, usageId: Number(inserted.id) };
  } catch (err) {
    console.error(
      "Nieoczekiwany błąd sprawdzania limitów:",
      err instanceof Error ? err.message : "nieznany błąd",
    );
    return {
      allowed: false,
      status: 503,
      code: "limit_unavailable",
      message:
        "Wystąpił błąd podczas weryfikacji limitów użycia. Ze względów bezpieczeństwa wywołanie zostało wstrzymane.",
    };
  }
}

export async function finalizeApiUsage(
  usageId: number,
  usage: {
    endpoint?: string;
    model?: string | null;
    inputTokens?: number;
    outputTokens?: number;
  },
): Promise<void> {
  if (!isSupabaseConfigured() || !Number.isFinite(usageId) || usageId <= 0) return;

  try {
    const supabase = getSupabaseClient();
    const updatePayload: Record<string, unknown> = {
      input_tokens: Math.max(0, Math.round(usage.inputTokens ?? 0)),
      output_tokens: Math.max(0, Math.round(usage.outputTokens ?? 0)),
    };
    if (usage.endpoint) {
      updatePayload.endpoint = usage.endpoint;
    }
    if (usage.model) {
      updatePayload.model = usage.model;
    }

    const { error } = await supabase.from("api_usage").update(updatePayload).eq("id", usageId);
    if (error) {
      console.error("Nie udało się zaktualizować tokenów w api_usage:", error.message);
    }
  } catch (err) {
    console.error(
      "Błąd aktualizacji tokenów w api_usage:",
      err instanceof Error ? err.message : "nieznany błąd",
    );
  }
}

export interface SecurityEventLogItem {
  id: number;
  createdAt: string;
  createdAtWarsaw: string;
  userEmail: string;
  kind: string;
  reason: string;
}

export interface SecurityUserUsageSummary {
  userId: string;
  userEmail: string;
  callsToday: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  percentOfDailyLimit: number;
}

export interface SecurityAlertItem {
  id: string;
  severity: "danger" | "warning";
  userEmail: string;
  title: string;
  details: string;
}

export interface SecurityDashboardData {
  dayWindow: WarsawDayWindow;
  hourlyLimit: number;
  dailyTokenLimit: number;
  logs: SecurityEventLogItem[];
  topUsers: SecurityUserUsageSummary[];
  alerts: SecurityAlertItem[];
}

export async function getSecurityDashboardData(): Promise<SecurityDashboardData> {
  const now = new Date();
  const dayWindow = getWarsawDayWindow(now);
  const hourlyLimit = getHourlyRateLimit();
  const dailyTokenLimit = getDailyTokenLimit();

  if (!isSupabaseConfigured()) {
    throw new Error("Brak konfiguracji serwerowej Supabase (SUPABASE_URL / SUPABASE_SECRET_KEY).");
  }

  const supabase = getSupabaseClient();

  const [eventsRes, usageRes] = await Promise.all([
    supabase
      .from("security_events")
      .select("id, created_at, user_id, user_email, kind, reason")
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("api_usage")
      .select("user_id, user_email, input_tokens, output_tokens, created_at")
      .gte("created_at", dayWindow.dayStartUtcIso),
  ]);

  if (eventsRes.error) {
    throw new Error(`Nie udało się pobrać logów bezpieczeństwa: ${eventsRes.error.message}`);
  }
  if (usageRes.error) {
    throw new Error(`Nie udało się pobrać statystyk użycia: ${usageRes.error.message}`);
  }

  const rawEvents = (eventsRes.data ?? []) as Array<{
    id: number | string;
    created_at: string;
    user_id: string | null;
    user_email: string | null;
    kind: string;
    reason: string;
  }>;

  const logs: SecurityEventLogItem[] = rawEvents.map((row) => ({
    id: Number(row.id),
    createdAt: row.created_at,
    createdAtWarsaw: formatWarsawDateTime(row.created_at),
    userEmail: row.user_email ?? "nieznany użytkownik",
    kind: row.kind,
    reason: row.reason,
  }));

  const usageByUser = new Map<
    string,
    { userEmail: string; callsToday: number; inputTokens: number; outputTokens: number }
  >();

  for (const row of (usageRes.data ?? []) as Array<{
    user_id: string;
    user_email: string | null;
    input_tokens: number | null;
    output_tokens: number | null;
  }>) {
    const key = row.user_id;
    const prev = usageByUser.get(key) ?? {
      userEmail: row.user_email ?? "nieznany użytkownik",
      callsToday: 0,
      inputTokens: 0,
      outputTokens: 0,
    };
    prev.callsToday += 1;
    prev.inputTokens += Math.max(0, Number(row.input_tokens ?? 0));
    prev.outputTokens += Math.max(0, Number(row.output_tokens ?? 0));
    if (row.user_email && prev.userEmail === "nieznany użytkownik") {
      prev.userEmail = row.user_email;
    }
    usageByUser.set(key, prev);
  }

  const topUsers: SecurityUserUsageSummary[] = Array.from(usageByUser.entries())
    .map(([userId, stats]) => {
      const totalTokens = stats.inputTokens + stats.outputTokens;
      return {
        userId,
        userEmail: stats.userEmail,
        callsToday: stats.callsToday,
        inputTokens: stats.inputTokens,
        outputTokens: stats.outputTokens,
        totalTokens,
        percentOfDailyLimit:
          dailyTokenLimit > 0 ? Math.round((totalTokens / dailyTokenLimit) * 100) : 0,
      };
    })
    .sort((a, b) => b.totalTokens - a.totalTokens);

  const alerts: SecurityAlertItem[] = [];

  for (const u of topUsers) {
    if (u.totalTokens >= dailyTokenLimit) {
      alerts.push({
        id: `daily-exceeded-${u.userId}`,
        severity: "danger",
        userEmail: u.userEmail,
        title: `Przekroczono dzienny limit tokenów (${u.percentOfDailyLimit}%)`,
        details: `${u.totalTokens.toLocaleString("pl-PL")} / ${dailyTokenLimit.toLocaleString("pl-PL")} tokenów dzisiaj (${u.callsToday} wywołań).`,
      });
    } else if (u.percentOfDailyLimit >= 80) {
      alerts.push({
        id: `daily-warn-${u.userId}`,
        severity: "warning",
        userEmail: u.userEmail,
        title: `Zbliżenie do dziennego limitu tokenów (${u.percentOfDailyLimit}%)`,
        details: `${u.totalTokens.toLocaleString("pl-PL")} / ${dailyTokenLimit.toLocaleString("pl-PL")} tokenów dzisiaj (${u.callsToday} wywołań).`,
      });
    }
  }

  const dayStartMs = Date.parse(dayWindow.dayStartUtcIso);
  const seenLimitAlerts = new Set<string>();
  for (const ev of rawEvents) {
    if (ev.kind !== "limit godzinowy" && ev.kind !== "limit dzienny") continue;
    const evMs = Date.parse(ev.created_at);
    if (Number.isNaN(evMs) || evMs < dayStartMs) continue;
    const dedupeKey = `${ev.user_id ?? ev.user_email ?? "anon"}::${ev.kind}`;
    if (seenLimitAlerts.has(dedupeKey)) continue;
    seenLimitAlerts.add(dedupeKey);

    alerts.push({
      id: `limit-event-${ev.id}`,
      severity: "danger",
      userEmail: ev.user_email ?? "nieznany użytkownik",
      title: `Zablokowano przez ${ev.kind}`,
      details: `Ostatnie zdarzenie: ${formatWarsawDateTime(ev.created_at)} — ${ev.reason}`,
    });
  }

  return {
    dayWindow,
    hourlyLimit,
    dailyTokenLimit,
    logs,
    topUsers,
    alerts,
  };
}
