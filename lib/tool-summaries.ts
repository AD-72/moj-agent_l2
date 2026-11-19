// Krótkie podsumowanie tego, co agent zdążył ustalić narzędziami. Czat pokazuje je, gdy agent
// zatrzymał się na limicie kroków, żeby użytkownik nie został z pustą odpowiedzią.
// To czyste, deterministyczne formatowanie wyników narzędzi: bez dodatkowego wywołania modelu,
// więc nie przekracza limitu kroków. Bez importów serwerowych (działa w przeglądarce).

export type Finding = { narzedzie: string; tekst: string };

type PartLike = { type: string; state?: unknown; output?: unknown };

const MAX_LENGTH = 170;

const rec = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const nr = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const fmt = (n: number) => n.toLocaleString("pl-PL", { maximumFractionDigits: 4 });

function cut(text: string, max = MAX_LENGTH): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : clean.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

function firstSentence(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const end = clean.search(/[.!?](\s|$)/);
  return end > 0 && end < 140 ? clean.slice(0, end + 1) : cut(clean, 120);
}

const FORMATTERS: Record<string, (o: Record<string, unknown>) => string | undefined> = {
  pogoda: (o) => {
    const place = str(o.miejsce);
    const day = str(o.dzien);
    const weather = str(o.pogoda);
    if (!place || !day || !weather) return undefined;
    const min = nr(o.temperaturaMinC);
    const max = nr(o.temperaturaMaxC);
    const temp = min !== undefined && max !== undefined ? `, ${fmt(min)}…${fmt(max)}°C` : "";
    return `${place}, ${day}: ${weather}${temp}`;
  },
  waluty: (o) => {
    const code = str(o.waluta);
    const rate = nr(o.kursSredniPLN);
    if (!code || rate === undefined) return undefined;
    const date = str(o.dataKursu);
    const conv = rec(o.przeliczenie);
    const amount = nr(conv?.kwota);
    const result = nr(conv?.wynik);
    const extra =
      conv && amount !== undefined && result !== undefined ? ` · ${fmt(amount)} ${str(conv.z) ?? ""} = ${fmt(result)} ${str(conv.na) ?? ""}` : "";
    return `1 ${code} = ${fmt(rate)} zł${date ? ` (NBP, ${date})` : ""}${extra}`;
  },
  swieta: (o) => {
    const country = str(o.kraj);
    const year = nr(o.rok);
    const count = nr(o.liczba);
    return country && year !== undefined && count !== undefined ? `${country} ${year}: ${count} dni wolnych od pracy` : undefined;
  },
  wikipedia: (o) => {
    const title = str(o.tytul);
    const summary = str(o.streszczenie);
    return title ? `${title}${summary ? `: ${firstSentence(summary)}` : ""}` : undefined;
  },
  kalkulator: (o) => str(o.zapis),
  czas: (o) => {
    const zone = str(o.strefa);
    const date = str(o.data);
    const time = str(o.godzina);
    return zone && date && time ? `${zone}: ${date}, ${time}` : undefined;
  },
  notatki: (o) => {
    if (o.akcja === "zapisz") {
      const number = nr(rec(o.zapisano)?.numer);
      return number !== undefined ? `zapisano notatkę nr ${number}` : "zapisano notatkę";
    }
    const count = nr(o.liczbaNotatek);
    return count !== undefined ? `zapisanych notatek: ${count}` : undefined;
  },
  diagnostyka: (o) => {
    const model = str(o.model);
    const tools = Array.isArray(o.narzedzia) ? o.narzedzia.length : undefined;
    const limit = nr(o.limitKrokow);
    return model ? `model ${model}${tools !== undefined ? `, narzędzi: ${tools}` : ""}${limit !== undefined ? `, limit kroków: ${limit}` : ""}` : undefined;
  },
  slownik: (o) => {
    const word = str(o.slowo);
    const meanings = Array.isArray(o.znaczenia) ? o.znaczenia : [];
    const firstDefinition = Array.isArray(rec(meanings[0])?.definicje) ? str(rec((rec(meanings[0])?.definicje as unknown[])[0])?.definicja) : undefined;
    return word ? `${word}${firstDefinition ? `: ${firstSentence(firstDefinition)}` : ""}` : undefined;
  },
  searchKnowledge: (o) => {
    const hits = Array.isArray(o.wyniki) ? o.wyniki : [];
    const first = rec(hits[0]);
    const title = str(first?.tytul);
    return title ? `baza wiedzy: ${title}${hits.length > 1 ? ` (+${hits.length - 1})` : ""}` : "baza wiedzy: brak pasujących fragmentów";
  },
  zapiszProfil: (o) => {
    const saved = rec(o.zapisano);
    const name = str(saved?.imie);
    const facts = rec(saved?.fakty);
    const keys = facts ? Object.keys(facts) : [];
    const parts = [name ? `imię: ${name}` : undefined, keys.length > 0 ? `fakty: ${keys.join(", ")}` : undefined].filter(Boolean);
    return parts.length > 0 ? `zapamiętano (${parts.join("; ")})` : "zapamiętano";
  },
  generujObraz: () => "obraz wygenerowany",
};

// Zbiera udane wyniki narzędzi (ok: true) w kolejności użycia. Nieudane i nieznane narzędzia pomija.
export function summarizeFindings(parts: ReadonlyArray<PartLike>): Finding[] {
  const findings: Finding[] = [];
  for (const part of parts) {
    if (!part.type.startsWith("tool-") || part.state !== "output-available") continue;
    const name = part.type.slice("tool-".length);
    const output = rec(part.output);
    const format = FORMATTERS[name];
    if (!output || output.ok !== true || !format) continue;
    const text = format(output);
    if (text) findings.push({ narzedzie: name, tekst: cut(text) });
  }
  return findings;
}
