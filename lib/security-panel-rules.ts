import { tokenCount } from "@/lib/usage-rules";

// Reguły panelu bezpieczeństwa (/admin/security) bez dostępu do sieci i bazy (łatwe do testów): alerty o przekroczeniach limitów
// i ranking użytkowników według tokenów zużytych dziś.

export type SecurityEventRow = {
  id: number | string;
  created_at: string;
  user_id: string | null;
  user_email: string | null;
  kind: string;
  reason: string;
};

export type UsageRow = {
  user_id: string;
  user_email: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
};

export type TopUser = {
  userId: string;
  email: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  // Czy zużycie osiągnęło dzienny limit tokenów.
  overLimit: boolean;
};

// Najwięksi użytkownicy według tokenów (wejściowe + wyjściowe) z podanych wierszy api_usage (zwykle z dzisiejszego dnia).
export function topUsersByTokens(rows: ReadonlyArray<UsageRow>, dailyLimit: number, topN = 10): TopUser[] {
  const byUser = new Map<string, TopUser>();
  for (const row of rows) {
    const current =
      byUser.get(row.user_id) ??
      { userId: row.user_id, email: row.user_email ?? "(brak adresu)", calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, overLimit: false };
    current.calls += 1;
    current.inputTokens += tokenCount(row.input_tokens);
    current.outputTokens += tokenCount(row.output_tokens);
    if (row.user_email) current.email = row.user_email;
    byUser.set(row.user_id, current);
  }
  const list = [...byUser.values()].map((user) => {
    const totalTokens = user.inputTokens + user.outputTokens;
    return { ...user, totalTokens, overLimit: totalTokens >= dailyLimit };
  });
  return list.sort((a, b) => b.totalTokens - a.totalTokens || b.calls - a.calls).slice(0, topN);
}

export const LIMIT_KINDS = ["limit godzinowy", "limit dzienny"] as const;

export type LimitAlert = {
  userId: string | null;
  email: string;
  kind: string;
  // Liczba zapisanych zdarzeń (przekroczenia są zapisywane najwyżej raz na 10 minut), więc to nie liczba odrzuconych prób.
  events: number;
  lastAt: string;
};

// Alerty: kto dziś przekroczył limit (osobno godzinowy i dzienny), od najświeższego.
export function limitAlerts(events: ReadonlyArray<SecurityEventRow>): LimitAlert[] {
  const groups = new Map<string, LimitAlert>();
  for (const event of events) {
    if (!(LIMIT_KINDS as readonly string[]).includes(event.kind)) continue;
    const key = `${event.user_id ?? event.user_email ?? "?"}|${event.kind}`;
    const current = groups.get(key);
    if (!current) {
      groups.set(key, { userId: event.user_id, email: event.user_email ?? "(brak adresu)", kind: event.kind, events: 1, lastAt: event.created_at });
    } else {
      current.events += 1;
      if (event.created_at > current.lastAt) current.lastAt = event.created_at;
    }
  }
  return [...groups.values()].sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
}
