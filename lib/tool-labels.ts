// Etykiety i kolejność kroków narzędzi pokazywane nad odpowiedzią asystenta.
// Gdy żadne narzędzie nie zostało użyte, lista jest pusta (nic się nie wyświetla).

const KNOWN: Record<string, string> = {
  pogoda: "🌦 pogoda",
  waluty: "💱 waluty",
  swieta: "📅 swieta",
  wikipedia: "📚 wikipedia",
  kalkulator: "🧮 kalkulator",
  czas: "🕒 czas",
  notatki: "📝 notatki",
  diagnostyka: "🩺 diagnostyka",
  katalogKsiazek: "📖 katalogKsiazek",
  wycenaZajec: "💼 wycenaZajec",
  kalendarzFeriiIWakacji: "🎒 kalendarzFeriiIWakacji",
  wygenerujObraz: "🎨 wygenerujObraz",
  zapiszProfil: "👤 zapiszProfil",
  searchKnowledge: "📚 baza wiedzy",
};

export type ToolStepItem = {
  step: number;
  name: string;
  label: string;
};

export function labelForTool(name: string): string {
  if (name === "webSearch") return "🔎 wyszukiwanie";
  return KNOWN[name] ?? `🛠 ${name}`;
}

export function extractToolSteps(parts: ReadonlyArray<{ type: string }>): ToolStepItem[] {
  const steps: ToolStepItem[] = [];
  let hasWebSearchTool = false;
  let addedSourceSearch = false;

  for (const part of parts) {
    if (part.type.startsWith("tool-")) {
      const name = part.type.slice("tool-".length);
      if (name === "webSearch") hasWebSearchTool = true;
      steps.push({
        step: steps.length + 1,
        name,
        label: labelForTool(name),
      });
    } else if (part.type === "source-url" && !hasWebSearchTool && !addedSourceSearch) {
      addedSourceSearch = true;
      steps.push({
        step: steps.length + 1,
        name: "webSearch",
        label: labelForTool("webSearch"),
      });
    }
  }

  return steps;
}

export function usedToolLabels(parts: ReadonlyArray<{ type: string }>): string[] {
  const labels: string[] = [];
  for (const item of extractToolSteps(parts)) {
    if (!labels.includes(item.label)) labels.push(item.label);
  }
  return labels;
}

// Wyciąga krótkie, sprawdzalne ustalenia z zakończonych wywołań narzędzi,
// aby po zatrzymaniu na limicie kroków użytkownik nie zobaczył pustej odpowiedzi.
export function summarizePartialToolOutputs(
  parts: ReadonlyArray<{ type: string; state?: string; output?: unknown }>,
): string[] {
  const lines: string[] = [];

  for (const part of parts) {
    if (!part.type.startsWith("tool-") || part.state !== "output-available") continue;
    const name = part.type.slice("tool-".length);
    const label = labelForTool(name);
    const out = part.output;
    if (typeof out !== "object" || out === null) continue;
    const rec = out as Record<string, unknown>;

    if (rec.ok === false && typeof rec.blad === "string") {
      lines.push(`${label}: ${rec.blad}`);
      continue;
    }

    if (name === "pogoda" && typeof rec.miejsce === "string") {
      const temp =
        rec.temperaturaMinC !== undefined && rec.temperaturaMaxC !== undefined
          ? `${rec.temperaturaMinC}–${rec.temperaturaMaxC}°C`
          : "";
      const stan = typeof rec.stanPogody === "string" ? rec.stanPogody : "";
      const data = typeof rec.data === "string" ? ` (${rec.data})` : "";
      lines.push(`${label}: ${rec.miejsce}${data} — ${[temp, stan].filter(Boolean).join(", ")}`);
    } else if (name === "waluty" && typeof rec.kod === "string" && rec.kursSredniPLN !== undefined) {
      const converted =
        rec.kwotaWejsciowa !== undefined && rec.przeliczenieZPLN !== undefined
          ? ` (${rec.kwotaWejsciowa} PLN ≈ ${rec.przeliczenieZPLN} ${rec.kod})`
          : "";
      lines.push(`${label}: 1 ${rec.kod} = ${rec.kursSredniPLN} PLN${converted}`);
    } else if (name === "kalkulator" && typeof rec.wyrazenie === "string") {
      lines.push(`${label}: ${rec.wyrazenie}`);
    } else if (name === "czas" && typeof rec.strefa === "string" && typeof rec.godzina === "string") {
      lines.push(`${label}: ${rec.strefa} — ${rec.data ?? ""} ${rec.godzina}`.trim());
    } else if (name === "swieta" && typeof rec.kraj === "string") {
      lines.push(`${label}: ${rec.kraj} — znaleziono ${rec.liczbaSwiat ?? 0} świąt`);
    } else if (name === "wikipedia" && typeof rec.tytul === "string") {
      lines.push(`${label}: ${rec.tytul}`);
    } else if (name === "notatki" && typeof rec.komunikat === "string") {
      lines.push(`${label}: ${rec.komunikat}`);
    } else if (name === "katalogKsiazek" && typeof rec.zapytanie === "string") {
      lines.push(`${label}: wyniki dla „${rec.zapytanie}”`);
    } else if (name === "wycenaZajec" && rec.doZaplatyZl !== undefined) {
      lines.push(`${label}: łącznie ${rec.lacznaKwotaZl} zł, do zapłaty ${rec.doZaplatyZl} zł`);
    } else if (name === "searchKnowledge") {
      const fragmenty = Array.isArray(rec.fragmenty) ? rec.fragmenty : [];
      if (fragmenty.length > 0) {
        const titles = [...new Set(fragmenty.map((f) => String((f as { title?: unknown }).title ?? "")).filter(Boolean))];
        lines.push(`${label}: znaleziono w ${titles.join(", ")}`);
      } else {
        lines.push(`${label}: brak pasujących fragmentów`);
      }
    } else {
      lines.push(`${label}: pobrano dane`);
    }
  }

  return lines;
}
