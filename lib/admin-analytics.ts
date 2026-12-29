import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isAdminEmail } from "@/lib/admin";
import { estimateCallCostUsd } from "@/lib/model-pricing";
import {
  formatWarsawDateTime,
  getWarsawDayIso,
  getWarsawDayStartUtcIso,
  logSecurityEvent,
} from "@/lib/security-store";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

function assertServerOnly() {
  if (typeof window !== "undefined") {
    throw new Error("lib/admin-analytics.ts może być używany wyłącznie po stronie serwera.");
  }
}

function getRequiredAdminSupabase(): SupabaseClient {
  assertServerOnly();
  if (!isSupabaseConfigured()) {
    throw new Error("Brak konfiguracji serwerowej Supabase (SUPABASE_URL / SUPABASE_SECRET_KEY).");
  }
  return getSupabaseClient();
}

export interface ClassInquiryStats {
  total: number;
  byChannel: {
    webhook: number;
    chat: number;
    triage: number;
    analyze: number;
  };
  byType: {
    korepetycyjne: number;
    egzaminacyjne: number;
    konkursowe: number;
    inne: number;
  };
}

export interface AdminDailyPoint {
  dayIso: string;
  label: string;
  newUsers: number;
  activeUsers: number;
  conversations: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  classInquiries: number;
}

export interface AdminDashboardData {
  days: 7 | 30;
  sinceDayIso: string;
  sinceUtcIso: string;
  totalUsers: number;
  newUsersInPeriod: number;
  activeUsersInPeriod: number;
  conversationsInPeriod: number;
  callsCount: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number | null;
  pricedCallsCount: number;
  unpricedCallsCount: number;
  unpricedModels: string[];
  classInquiries: ClassInquiryStats;
  daily: AdminDailyPoint[];
}

export interface AdminUserRow {
  id: string;
  email: string;
  createdAt: string;
  createdAtWarsaw: string;
  lastSignInAt: string | null;
  lastSignInAtWarsaw: string;
  conversationCount: number;
  tokens7d: number;
  tokensToday: number;
  blockedAttempts: number;
  isBanned: boolean;
  bannedUntil: string | null;
  isAdmin: boolean;
}

function buildWarsawDateWindow(days: 7 | 30, now: Date = new Date()) {
  const keys: Array<{ dayIso: string; label: string }> = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const startIso = getWarsawDayStartUtcIso(offset, now);
    // Używamy południa dnia docelowego, żeby jednoznacznie odczytać datę w Europe/Warsaw.
    const noon = new Date(Date.parse(startIso) + 12 * 60 * 60 * 1000);
    const dayIso = getWarsawDayIso(noon);
    const [, month, day] = dayIso.split("-");
    keys.push({ dayIso, label: `${day}.${month}` });
  }
  const sinceUtcIso = getWarsawDayStartUtcIso(days - 1, now);
  return { keys, sinceUtcIso, sinceDayIso: keys[0]?.dayIso ?? getWarsawDayIso(now) };
}

async function listAllAuthUsers(supabase: SupabaseClient): Promise<User[]> {
  const users: User[] = [];
  const perPage = 1000;
  for (let page = 1; page <= 5; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(`Nie udało się pobrać listy kont z Supabase Auth: ${error.message}`);
    }
    const batch = data?.users ?? [];
    users.push(...batch);
    if (batch.length < perPage) break;
  }
  return users;
}

function isUserCurrentlyBanned(user: User, nowMs: number = Date.now()): boolean {
  const bannedUntil = (user as { banned_until?: string | null }).banned_until;
  if (!bannedUntil) return false;
  const parsed = Date.parse(bannedUntil);
  return !Number.isNaN(parsed) && parsed > nowMs;
}

export async function getAdminDashboardData(days: 7 | 30): Promise<AdminDashboardData> {
  const supabase = getRequiredAdminSupabase();
  const now = new Date();
  const { keys, sinceUtcIso, sinceDayIso } = buildWarsawDateWindow(days, now);

  // Z public.conversations pobieramy wyłącznie zanonimizowane metadane (id, user_id, created_at) — nigdy title ani messages.
  const [authUsers, convRes, usageRes, briefingsRes] = await Promise.all([
    listAllAuthUsers(supabase),
    supabase
      .from("conversations")
      .select("id, user_id, created_at")
      .gte("created_at", sinceUtcIso)
      .limit(10_000),
    supabase
      .from("api_usage")
      .select("user_id, created_at, endpoint, model, input_tokens, output_tokens")
      .gte("created_at", sinceUtcIso)
      .limit(20_000),
    supabase
      .from("briefings")
      .select("id, created_at, status, trigger_type, sources")
      .eq("trigger_type", "webhook")
      .gte("created_at", sinceUtcIso)
      .limit(5_000),
  ]);

  if (convRes.error) {
    throw new Error(`Nie udało się pobrać metryk rozmów: ${convRes.error.message}`);
  }
  if (usageRes.error) {
    throw new Error(`Nie udało się pobrać metryk użycia tokenów: ${usageRes.error.message}`);
  }
  if (briefingsRes.error) {
    throw new Error(`Nie udało się pobrać zapytań o zajęcia z webhooków: ${briefingsRes.error.message}`);
  }

  const dailyMap = new Map<string, AdminDailyPoint & { activeSet: Set<string> }>();
  for (const key of keys) {
    dailyMap.set(key.dayIso, {
      dayIso: key.dayIso,
      label: key.label,
      newUsers: 0,
      activeUsers: 0,
      conversations: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      classInquiries: 0,
      activeSet: new Set<string>(),
    });
  }

  const classInquiries: ClassInquiryStats = {
    total: 0,
    byChannel: { webhook: 0, chat: 0, triage: 0, analyze: 0 },
    byType: { korepetycyjne: 0, egzaminacyjne: 0, konkursowe: 0, inne: 0 },
  };

  const classifyLessonType = (raw: unknown): keyof ClassInquiryStats["byType"] => {
    const val = typeof raw === "string" ? raw.toLowerCase() : "";
    if (val.includes("korepet")) return "korepetycyjne";
    if (val.includes("egzamin")) return "egzaminacyjne";
    if (val.includes("konkurs") || val.includes("olimpiad")) return "konkursowe";
    return "inne";
  };

  for (const row of (briefingsRes.data ?? []) as Array<{
    created_at: string;
    status: string | null;
    sources: { type?: unknown; data?: { typ_zajec?: unknown } } | null;
  }>) {
    if (row.status === "przetwarzanie") continue;
    if (row.sources?.type !== "zapytanie_o_zajecia") continue;
    const lessonType = classifyLessonType(row.sources?.data?.typ_zajec);
    classInquiries.byChannel.webhook += 1;
    classInquiries.byType[lessonType] += 1;
    const createdMs = Date.parse(row.created_at);
    if (!Number.isNaN(createdMs)) {
      const bucket = dailyMap.get(getWarsawDayIso(new Date(createdMs)));
      if (bucket) bucket.classInquiries += 1;
    }
  }

  const periodActiveUsers = new Set<string>();
  const sinceMs = Date.parse(sinceUtcIso);
  let newUsersInPeriod = 0;

  for (const u of authUsers) {
    const createdMs = Date.parse(u.created_at);
    if (!Number.isNaN(createdMs) && createdMs >= sinceMs) {
      newUsersInPeriod += 1;
      const dayIso = getWarsawDayIso(new Date(createdMs));
      const bucket = dailyMap.get(dayIso);
      if (bucket) bucket.newUsers += 1;
    }
  }

  const convRows = (convRes.data ?? []) as Array<{
    id: number | string;
    user_id: string | null;
    created_at: string;
  }>;
  for (const row of convRows) {
    const createdMs = Date.parse(row.created_at);
    if (Number.isNaN(createdMs)) continue;
    const dayIso = getWarsawDayIso(new Date(createdMs));
    const bucket = dailyMap.get(dayIso);
    if (bucket) {
      bucket.conversations += 1;
      if (row.user_id) {
        bucket.activeSet.add(row.user_id);
        periodActiveUsers.add(row.user_id);
      }
    }
  }

  const usageRows = (usageRes.data ?? []) as Array<{
    user_id: string;
    created_at: string;
    endpoint: string | null;
    model: string | null;
    input_tokens: number | null;
    output_tokens: number | null;
  }>;

  let totalInput = 0;
  let totalOutput = 0;
  let totalCostUsd = 0;
  let pricedCallsCount = 0;
  let unpricedCallsCount = 0;
  const unpricedModelsSet = new Set<string>();

  for (const row of usageRows) {
    const createdMs = Date.parse(row.created_at);
    if (Number.isNaN(createdMs)) continue;
    const inTok = Math.max(0, Number(row.input_tokens ?? 0));
    const outTok = Math.max(0, Number(row.output_tokens ?? 0));
    totalInput += inTok;
    totalOutput += outTok;

    const callCost = estimateCallCostUsd(row.model, inTok, outTok);
    if (callCost !== null) {
      totalCostUsd += callCost;
      pricedCallsCount += 1;
    } else {
      unpricedCallsCount += 1;
      unpricedModelsSet.add(row.model?.trim() || "nieznany model");
    }

    const dayIso = getWarsawDayIso(new Date(createdMs));
    const bucket = dailyMap.get(dayIso);
    if (bucket) {
      bucket.inputTokens += inTok;
      bucket.outputTokens += outTok;
      bucket.totalTokens += inTok + outTok;
      if (callCost !== null) {
        bucket.estimatedCostUsd += callCost;
      }
      if (row.user_id) {
        bucket.activeSet.add(row.user_id);
        periodActiveUsers.add(row.user_id);
      }
    }

    const ep = row.endpoint ?? "";
    if (ep.startsWith("/api/agent:chat|zapytanie_o_zajecia")) {
      const suffix = ep.split(":")[2] ?? "inne";
      classInquiries.byChannel.chat += 1;
      classInquiries.byType[classifyLessonType(suffix)] += 1;
      if (bucket) bucket.classInquiries += 1;
    } else if (ep === "/api/agent:analyze|zapytanie_o_zajecia") {
      classInquiries.byChannel.analyze += 1;
      classInquiries.byType.inne += 1;
      if (bucket) bucket.classInquiries += 1;
    } else if (ep.startsWith("/api/email-triage|zapytanie_o_zajecia:")) {
      const parsedCount = Number(ep.split(":")[1] ?? "0");
      if (Number.isInteger(parsedCount) && parsedCount > 0) {
        classInquiries.byChannel.triage += parsedCount;
        classInquiries.byType.inne += parsedCount;
        if (bucket) bucket.classInquiries += parsedCount;
      }
    }
  }

  classInquiries.total =
    classInquiries.byChannel.webhook +
    classInquiries.byChannel.chat +
    classInquiries.byChannel.triage +
    classInquiries.byChannel.analyze;

  const daily: AdminDailyPoint[] = keys.map((key) => {
    const b = dailyMap.get(key.dayIso)!;
    return {
      dayIso: b.dayIso,
      label: b.label,
      newUsers: b.newUsers,
      activeUsers: b.activeSet.size,
      conversations: b.conversations,
      inputTokens: b.inputTokens,
      outputTokens: b.outputTokens,
      totalTokens: b.totalTokens,
      estimatedCostUsd: Number(b.estimatedCostUsd.toFixed(6)),
      classInquiries: b.classInquiries,
    };
  });

  const estimatedCostUsd =
    usageRows.length === 0 ? null : pricedCallsCount > 0 ? Number(totalCostUsd.toFixed(6)) : null;

  return {
    days,
    sinceDayIso,
    sinceUtcIso,
    totalUsers: authUsers.length,
    newUsersInPeriod,
    activeUsersInPeriod: periodActiveUsers.size,
    conversationsInPeriod: convRows.length,
    callsCount: usageRows.length,
    inputTokens: totalInput,
    outputTokens: totalOutput,
    totalTokens: totalInput + totalOutput,
    estimatedCostUsd,
    pricedCallsCount,
    unpricedCallsCount,
    unpricedModels: Array.from(unpricedModelsSet).sort(),
    classInquiries,
    daily,
  };
}

export async function getAdminUsersData(): Promise<AdminUserRow[]> {
  const supabase = getRequiredAdminSupabase();
  const now = new Date();
  const nowMs = now.getTime();
  const since7dUtcIso = getWarsawDayStartUtcIso(6, now);
  const todayStartMs = Date.parse(getWarsawDayStartUtcIso(0, now));

  const [authUsers, convRes, usageRes, secRes] = await Promise.all([
    listAllAuthUsers(supabase),
    supabase.from("conversations").select("user_id").limit(20_000),
    supabase
      .from("api_usage")
      .select("user_id, created_at, input_tokens, output_tokens")
      .gte("created_at", since7dUtcIso)
      .limit(20_000),
    supabase.from("security_events").select("user_id, kind").limit(10_000),
  ]);

  if (convRes.error) {
    throw new Error(`Nie udało się policzyć rozmów użytkowników: ${convRes.error.message}`);
  }
  if (usageRes.error) {
    throw new Error(`Nie udało się pobrać zużycia tokenów: ${usageRes.error.message}`);
  }
  if (secRes.error) {
    throw new Error(`Nie udało się pobrać zdarzeń bezpieczeństwa: ${secRes.error.message}`);
  }

  const convCounts = new Map<string, number>();
  for (const row of (convRes.data ?? []) as Array<{ user_id: string | null }>) {
    if (!row.user_id) continue;
    convCounts.set(row.user_id, (convCounts.get(row.user_id) ?? 0) + 1);
  }

  const tokens7dMap = new Map<string, number>();
  const tokensTodayMap = new Map<string, number>();
  for (const row of (usageRes.data ?? []) as Array<{
    user_id: string;
    created_at: string;
    input_tokens: number | null;
    output_tokens: number | null;
  }>) {
    const sum = Math.max(0, Number(row.input_tokens ?? 0)) + Math.max(0, Number(row.output_tokens ?? 0));
    tokens7dMap.set(row.user_id, (tokens7dMap.get(row.user_id) ?? 0) + sum);
    const createdMs = Date.parse(row.created_at);
    if (!Number.isNaN(createdMs) && createdMs >= todayStartMs) {
      tokensTodayMap.set(row.user_id, (tokensTodayMap.get(row.user_id) ?? 0) + sum);
    }
  }

  const blockedMap = new Map<string, number>();
  for (const row of (secRes.data ?? []) as Array<{ user_id: string | null; kind: string }>) {
    if (!row.user_id) continue;
    if (row.kind === "blokada konta" || row.kind === "odblokowanie konta") continue;
    blockedMap.set(row.user_id, (blockedMap.get(row.user_id) ?? 0) + 1);
  }

  return authUsers
    .map((u): AdminUserRow => {
      const bannedUntil = (u as { banned_until?: string | null }).banned_until ?? null;
      const email = u.email ?? "brak adresu";
      return {
        id: u.id,
        email,
        createdAt: u.created_at,
        createdAtWarsaw: formatWarsawDateTime(u.created_at),
        lastSignInAt: u.last_sign_in_at ?? null,
        lastSignInAtWarsaw: u.last_sign_in_at ? formatWarsawDateTime(u.last_sign_in_at) : "nigdy",
        conversationCount: convCounts.get(u.id) ?? 0,
        tokens7d: tokens7dMap.get(u.id) ?? 0,
        tokensToday: tokensTodayMap.get(u.id) ?? 0,
        blockedAttempts: blockedMap.get(u.id) ?? 0,
        isBanned: isUserCurrentlyBanned(u, nowMs),
        bannedUntil,
        isAdmin: isAdminEmail(u.email),
      };
    })
    .sort((a, b) => b.tokens7d - a.tokens7d);
}

export type SetBanResult =
  | { ok: true; user: { id: string; email: string; isBanned: boolean; bannedUntil: string | null } }
  | { ok: false; status: 400 | 404 | 500; message: string };

export async function setUserBanStatus(params: {
  adminUserId: string;
  adminEmail: string | null;
  targetUserId: string;
  action: "ban" | "unban";
}): Promise<SetBanResult> {
  if (params.targetUserId === params.adminUserId) {
    return {
      ok: false,
      status: 400,
      message: "Nie możesz zablokować własnego konta administratora.",
    };
  }

  const supabase = getRequiredAdminSupabase();
  const { data: lookup, error: lookupErr } = await supabase.auth.admin.getUserById(
    params.targetUserId,
  );
  if (lookupErr || !lookup?.user) {
    return {
      ok: false,
      status: 404,
      message: "Nie znaleziono wskazanego konta użytkownika.",
    };
  }

  const targetUser = lookup.user;
  if (isAdminEmail(targetUser.email)) {
    return {
      ok: false,
      status: 400,
      message: "Nie można zablokować konta administratora z listy ADMIN_EMAILS.",
    };
  }

  const { data: updated, error: updateErr } = await supabase.auth.admin.updateUserById(
    params.targetUserId,
    {
      ban_duration: params.action === "ban" ? "876000h" : "none",
    },
  );
  if (updateErr || !updated?.user) {
    return {
      ok: false,
      status: 500,
      message: `Nie udało się zmienić stanu konta: ${updateErr?.message ?? "brak odpowiedzi"}.`,
    };
  }

  const targetEmail = updated.user.email ?? targetUser.email ?? "brak adresu";
  const whenWarsaw = formatWarsawDateTime(new Date().toISOString());
  await logSecurityEvent({
    userId: params.targetUserId,
    userEmail: targetEmail,
    kind: params.action === "ban" ? "blokada konta" : "odblokowanie konta",
    reason:
      params.action === "ban"
        ? `Administrator ${params.adminEmail ?? "admin"} zablokował konto ${targetEmail} (${whenWarsaw})`
        : `Administrator ${params.adminEmail ?? "admin"} odblokował konto ${targetEmail} (${whenWarsaw})`,
  });

  const bannedUntil = (updated.user as { banned_until?: string | null }).banned_until ?? null;
  return {
    ok: true,
    user: {
      id: updated.user.id,
      email: targetEmail,
      isBanned: isUserCurrentlyBanned(updated.user),
      bannedUntil,
    },
  };
}
