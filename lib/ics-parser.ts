// Prosty parser plików .ics (iCalendar) eksportowanych z Kalendarza Google — działa lokalnie w przeglądarce.

const WEEKDAY_NAMES_PL = [
  "Niedziela",
  "Poniedziałek",
  "Wtorek",
  "Środa",
  "Czwartek",
  "Piątek",
  "Sobota",
] as const;

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, " ")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .replace(/\s+/g, " ")
    .trim();
}

function parseIcsDate(rawValue: string): { date: Date; allDay: boolean; sortKey: number } | null {
  const cleaned = rawValue.trim();

  // Wydarzenie całodniowe: YYYYMMDD
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(cleaned);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    const date = new Date(Number(y), Number(m) - 1, Number(d), 0, 0, 0);
    if (Number.isNaN(date.getTime())) return null;
    return { date, allDay: true, sortKey: date.getTime() };
  }

  // Wydarzenie z godziną: YYYYMMDDTHHMMSS(Z)
  const dateTime = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(cleaned);
  if (dateTime) {
    const [, y, m, d, hh, mm, ss = "00", isUtc] = dateTime;
    const date = isUtc
      ? new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss)))
      : new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss));
    if (Number.isNaN(date.getTime())) return null;
    return { date, allDay: false, sortKey: date.getTime() };
  }

  return null;
}

function formatWarsawParts(date: Date): { weekday: string; isoDate: string; time: string } {
  const weekday = WEEKDAY_NAMES_PL[
    new Date(date.toLocaleString("en-US", { timeZone: "Europe/Warsaw" })).getDay()
  ];
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    weekday,
    isoDate: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
  };
}

function extractFieldValue(lines: string[], fieldName: string): string | null {
  const prefix = `${fieldName}`;
  for (const line of lines) {
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const keyPart = line.slice(0, colonIdx).toUpperCase();
    if (keyPart === prefix || keyPart.startsWith(`${prefix};`)) {
      return line.slice(colonIdx + 1).trim();
    }
  }
  return null;
}

export function parseGoogleCalendarIcs(
  icsContent: string,
  maxEvents = 60,
): { ok: true; text: string; count: number } | { ok: false; error: string } {
  if (!icsContent || !icsContent.trim()) {
    return { ok: false, error: "Wybrany plik .ics jest pusty." };
  }

  // Rozwijamy zawinięte linie zgodnie ze standardem RFC 5545.
  const unfolded = icsContent.replace(/\r?\n[ \t]/g, "");
  const eventBlocks = unfolded.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/gi) ?? [];

  if (eventBlocks.length === 0) {
    return {
      ok: false,
      error: "W pliku .ics nie znaleziono żadnych wydarzeń (brak sekcji VEVENT).",
    };
  }

  const parsedEvents: Array<{ sortKey: number; formatted: string }> = [];

  for (const block of eventBlocks) {
    const lines = block.split(/\r?\n/);
    const rawSummary = extractFieldValue(lines, "SUMMARY");
    const rawStart = extractFieldValue(lines, "DTSTART");
    const rawEnd = extractFieldValue(lines, "DTEND");
    const rawLocation = extractFieldValue(lines, "LOCATION");
    const rawDescription = extractFieldValue(lines, "DESCRIPTION");

    const title = rawSummary ? unescapeIcsText(rawSummary) : "Wydarzenie bez tytułu";
    const start = rawStart ? parseIcsDate(rawStart) : null;
    const end = rawEnd ? parseIcsDate(rawEnd) : null;

    let whenLabel = "brak danych o terminie";
    let sortKey = Number.MAX_SAFE_INTEGER;

    if (start) {
      sortKey = start.sortKey;
      if (start.allDay) {
        const { weekday, isoDate } = formatWarsawParts(start.date);
        whenLabel = `${weekday}, ${isoDate} (cały dzień)`;
      } else {
        const startParts = formatWarsawParts(start.date);
        const endTime = end && !end.allDay ? formatWarsawParts(end.date).time : null;
        whenLabel = endTime
          ? `${startParts.weekday}, ${startParts.isoDate} ${startParts.time}–${endTime}`
          : `${startParts.weekday}, ${startParts.isoDate} ${startParts.time}`;
      }
    }

    const details: string[] = [`- ${whenLabel} | ${title}`];
    if (rawLocation) {
      const loc = unescapeIcsText(rawLocation);
      if (loc) details.push(`miejsce: ${loc.slice(0, 80)}`);
    }
    if (rawDescription) {
      const desc = unescapeIcsText(rawDescription);
      if (desc) details.push(`opis: ${desc.slice(0, 140)}`);
    }

    parsedEvents.push({ sortKey, formatted: details.join(" | ") });
  }

  parsedEvents.sort((a, b) => a.sortKey - b.sortKey);
  const limited = parsedEvents.slice(0, maxEvents);

  return {
    ok: true,
    text: limited.map((e) => e.formatted).join("\n"),
    count: limited.length,
  };
}
