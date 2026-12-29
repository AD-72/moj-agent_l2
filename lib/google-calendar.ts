import { MAX_CALENDAR_INPUT_LENGTH } from "@/lib/missions";

export const GOOGLE_CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
export const GOOGLE_CALENDAR_COOKIE = "gcal_access";
export const GOOGLE_CALENDAR_COOKIE_MAX_AGE = 3300; // 55 minut (token Google wygasa po ~60 min)

const TIME_ZONE = "Europe/Warsaw";
const MAX_EVENTS_FETCH = 60;
const MAX_DESCRIPTION_LENGTH = 160;
const MAX_LOCATION_LENGTH = 80;

export type CalendarWeekChoice = "current" | "next";

export interface WorkweekRange {
  timeMin: string;
  timeMax: string;
  rangeLabel: string;
}

export interface GoogleCalendarFetchSuccess {
  ok: true;
  week: CalendarWeekChoice;
  rangeLabel: string;
  count: number;
  text: string;
}

export type GoogleCalendarErrorCode = "reconnect_required" | "api_disabled" | "upstream_error";

export interface GoogleCalendarFetchFailure {
  ok: false;
  code: GoogleCalendarErrorCode;
  message: string;
}

export type GoogleCalendarFetchResult = GoogleCalendarFetchSuccess | GoogleCalendarFetchFailure;

interface GoogleCalendarCookiePayload {
  uid: string;
  token: string;
}

interface GoogleCalendarEventItem {
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: {
    date?: string;
    dateTime?: string;
  };
  end?: {
    date?: string;
    dateTime?: string;
  };
}

interface GoogleCalendarApiResponse {
  items?: GoogleCalendarEventItem[];
  error?: {
    code?: number;
    status?: string;
    message?: string;
    errors?: Array<{
      reason?: string;
      message?: string;
    }>;
  };
}

export function googleCalendarCookieOptions(maxAge = GOOGLE_CALENDAR_COOKIE_MAX_AGE) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

export function encodeGoogleCalendarCookie(uid: string, token: string): string {
  const payload: GoogleCalendarCookiePayload = { uid, token };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeGoogleCalendarCookie(
  raw: string | undefined,
  expectedUid: string,
): string | null {
  if (!raw || !expectedUid) return null;
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const parsed = JSON.parse(decoded) as Partial<GoogleCalendarCookiePayload>;
    if (
      typeof parsed?.uid === "string" &&
      parsed.uid === expectedUid &&
      typeof parsed?.token === "string" &&
      parsed.token.trim().length > 0
    ) {
      return parsed.token.trim();
    }
    return null;
  } catch {
    return null;
  }
}

export function peekGoogleCalendarCookieUid(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const parsed = JSON.parse(decoded) as Partial<GoogleCalendarCookiePayload>;
    return typeof parsed?.uid === "string" ? parsed.uid : null;
  } catch {
    return null;
  }
}

function formatDateInWarsaw(date: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = Number(parts.find((p) => p.type === "year")?.value ?? "1970");
  const month = Number(parts.find((p) => p.type === "month")?.value ?? "1");
  const day = Number(parts.find((p) => p.type === "day")?.value ?? "1");
  return { year, month, day };
}

function toIsoDate(dateUtc: Date): string {
  const y = dateUtc.getUTCFullYear();
  const m = String(dateUtc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dateUtc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function toPolishDate(dateUtc: Date): string {
  const y = dateUtc.getUTCFullYear();
  const m = String(dateUtc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dateUtc.getUTCDate()).padStart(2, "0");
  return `${d}.${m}.${y}`;
}

function getWarsawOffset(dateUtc: Date): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: TIME_ZONE,
      timeZoneName: "longOffset",
    }).formatToParts(dateUtc);
    const tzName = parts.find((p) => p.type === "timeZoneName")?.value ?? "";
    const normalized = tzName.replace(/^GMT/i, "").trim();
    if (/^[+-]\d{2}:\d{2}$/.test(normalized)) {
      return normalized;
    }
    if (normalized === "") {
      return "+00:00";
    }
  } catch {
    // Fallback na offset zimowy Europe/Warsaw.
  }
  return "+01:00";
}

export function getWorkweekRange(
  week: CalendarWeekChoice,
  referenceDate = new Date(),
): WorkweekRange {
  const { year, month, day } = formatDateInWarsaw(referenceDate);
  const currentDayUtc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const dow = currentDayUtc.getUTCDay(); // 0 = niedziela, 1 = poniedziałek, ..., 6 = sobota
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  const weekOffsetDays = week === "next" ? 7 : 0;

  const mondayUtc = new Date(currentDayUtc);
  mondayUtc.setUTCDate(currentDayUtc.getUTCDate() + diffToMonday + weekOffsetDays);

  const fridayUtc = new Date(mondayUtc);
  fridayUtc.setUTCDate(mondayUtc.getUTCDate() + 4);

  const mondayIso = toIsoDate(mondayUtc);
  const fridayIso = toIsoDate(fridayUtc);
  const monOffset = getWarsawOffset(mondayUtc);
  const friOffset = getWarsawOffset(fridayUtc);

  return {
    timeMin: `${mondayIso}T00:00:00${monOffset}`,
    timeMax: `${fridayIso}T23:59:59${friOffset}`,
    rangeLabel: `${toPolishDate(mondayUtc)} – ${toPolishDate(fridayUtc)}`,
  };
}

function capitalize(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatTimeInWarsaw(isoDateTime: string): string {
  return new Intl.DateTimeFormat("pl-PL", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(isoDateTime));
}

function formatWeekdayAndIso(dateObj: Date): string {
  const weekday = new Intl.DateTimeFormat("pl-PL", {
    timeZone: TIME_ZONE,
    weekday: "long",
  }).format(dateObj);
  const { year, month, day } = formatDateInWarsaw(dateObj);
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return `${capitalize(weekday)}, ${iso}`;
}

function cleanText(raw: string | undefined, maxLength: number): string {
  if (!raw) return "";
  const stripped = raw
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (stripped.length <= maxLength) return stripped;
  return `${stripped.slice(0, maxLength - 1).trimEnd()}…`;
}

function formatCalendarEventLine(event: GoogleCalendarEventItem): string | null {
  const startDate = event.start?.date;
  const startDateTime = event.start?.dateTime;
  const endDateTime = event.end?.dateTime;
  if (!startDate && !startDateTime) return null;

  const title = cleanText(event.summary, 120) || "(Bez tytułu)";
  const location = cleanText(event.location, MAX_LOCATION_LENGTH);
  const description = cleanText(event.description, MAX_DESCRIPTION_LENGTH);

  let whenLabel: string;
  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    const [y, m, d] = startDate.split("-").map(Number);
    const utcDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    whenLabel = `${formatWeekdayAndIso(utcDate)} (cały dzień)`;
  } else if (startDateTime) {
    const startDateObj = new Date(startDateTime);
    if (Number.isNaN(startDateObj.getTime())) return null;
    const dayPrefix = formatWeekdayAndIso(startDateObj);
    const startTime = formatTimeInWarsaw(startDateTime);
    const endTime =
      endDateTime && !Number.isNaN(new Date(endDateTime).getTime())
        ? formatTimeInWarsaw(endDateTime)
        : null;
    whenLabel = endTime ? `${dayPrefix} ${startTime}–${endTime}` : `${dayPrefix} ${startTime}`;
  } else {
    return null;
  }

  const parts = [`- ${whenLabel}`, title];
  if (location) parts.push(`miejsce: ${location}`);
  if (description) parts.push(`opis: ${description}`);
  return parts.join(" | ");
}

export async function fetchGoogleCalendarEvents(
  accessToken: string,
  week: CalendarWeekChoice,
  signal?: AbortSignal,
): Promise<GoogleCalendarFetchResult> {
  const range = getWorkweekRange(week);
  const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
  url.searchParams.set("timeMin", range.timeMin);
  url.searchParams.set("timeMax", range.timeMax);
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("maxResults", String(MAX_EVENTS_FETCH));
  url.searchParams.set("timeZone", TIME_ZONE);

  let res: Response;
  try {
    res = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal,
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      ok: false,
      code: "upstream_error",
      message: isTimeout
        ? "Kalendarz Google nie odpowiedział na czas. Spróbuj ponownie za chwilę."
        : "Nie udało się połączyć z Kalendarzem Google. Sprawdź połączenie i spróbuj ponownie.",
    };
  }

  const body = (await res.json().catch(() => null)) as GoogleCalendarApiResponse | null;

  if (!res.ok) {
    if (res.status === 401) {
      return {
        ok: false,
        code: "reconnect_required",
        message:
          "Dostęp do Kalendarza Google wygasł. Kliknij „Połącz Kalendarz Google (tylko odczyt)”, aby odświeżyć połączenie.",
      };
    }

    if (res.status === 403) {
      const reason = body?.error?.errors?.[0]?.reason ?? "";
      const apiStatus = body?.error?.status ?? "";
      const msg = (body?.error?.message ?? "").toLowerCase();

      if (
        reason === "accessNotConfigured" ||
        msg.includes("has not been used in project") ||
        msg.includes("is disabled")
      ) {
        return {
          ok: false,
          code: "api_disabled",
          message:
            "Google Calendar API nie jest jeszcze włączone w Google Cloud Console. Włącz „Google Calendar API” w APIs & Services → Library i spróbuj ponownie.",
        };
      }

      if (
        reason === "insufficientPermissions" ||
        apiStatus === "PERMISSION_DENIED" ||
        msg.includes("insufficient") ||
        msg.includes("scope")
      ) {
        return {
          ok: false,
          code: "reconnect_required",
          message:
            "Konto nie ma jeszcze zgody na odczyt Kalendarza Google. Kliknij „Połącz Kalendarz Google (tylko odczyt)” i zaznacz zgodę na wyświetlanie kalendarza.",
        };
      }

      return {
        ok: false,
        code: "upstream_error",
        message: "Google odmówił dostępu do Kalendarza Google (HTTP 403).",
      };
    }

    return {
      ok: false,
      code: "upstream_error",
      message: `Nie udało się pobrać wydarzeń z Kalendarza Google (HTTP ${res.status}).`,
    };
  }

  const items = Array.isArray(body?.items) ? body.items : [];
  const activeItems = items.filter((item) => item && item.status !== "cancelled");
  const lines = activeItems
    .map(formatCalendarEventLine)
    .filter((line): line is string => line !== null);

  let text = lines.join("\n");
  if (text.length > MAX_CALENDAR_INPUT_LENGTH) {
    text = text.slice(0, MAX_CALENDAR_INPUT_LENGTH);
  }

  return {
    ok: true,
    week,
    rangeLabel: range.rangeLabel,
    count: lines.length,
    text,
  };
}
