// Etykiety użytych narzędzi pokazywane nad odpowiedzią asystenta.
// Gdy żadne narzędzie nie zostało użyte, lista jest pusta (nic się nie wyświetla).

// Każde narzędzie agenta ma etykietę z nazwą (jak w poleceniu: pogoda, waluty, swieta, ...).
const KNOWN: Record<string, string> = {
  pogoda: "🌦 pogoda",
  waluty: "💱 waluty",
  swieta: "🎉 swieta",
  wikipedia: "📖 wikipedia",
  kalkulator: "🧮 kalkulator",
  czas: "🕒 czas",
  notatki: "📝 notatki",
  diagnostyka: "🩺 diagnostyka",
  slownik: "📚 slownik",
  generujObraz: "🖼 generujObraz",
};

export function usedToolLabels(parts: ReadonlyArray<{ type: string }>): string[] {
  const labels: string[] = [];
  const add = (label: string) => {
    if (!labels.includes(label)) labels.push(label);
  };

  for (const part of parts) {
    // Narzędzia wywołane przez model (nasze funkcje) mają typ "tool-<nazwa>".
    if (part.type.startsWith("tool-")) {
      const name = part.type.slice("tool-".length);
      if (name === "webSearch") add("🔎 wyszukiwanie");
      else add(KNOWN[name] ?? `🛠 ${name}`);
    }
    // Wyszukiwanie wykonuje OpenRouter po swojej stronie: widać je po źródłach w odpowiedzi.
    if (part.type === "source-url") add("🔎 wyszukiwanie");
  }
  return labels;
}
