// Lista kroków pokazywana nad odpowiedzią asystenta: narzędzia w kolejności użycia
// (czat numeruje je i łączy strzałkami, np. „1. pogoda → 2. waluty → 3. kalkulator”).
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
  zapiszProfil: "🧠 zapiszProfil",
  searchKnowledge: "🗂 searchKnowledge",
  generujObraz: "🖼 generujObraz",
};

const SEARCH_LABEL = "🔎 wyszukiwanie";

// Każde użycie narzędzia to osobny krok, także gdy to samo narzędzie padło kilka razy
// (np. „1. pogoda → 2. pogoda → 3. kalkulator”).
export function usedToolSteps(parts: ReadonlyArray<{ type: string }>): string[] {
  const steps: string[] = [];
  // Wyszukiwanie wykonuje OpenRouter po swojej stronie: widać je po źródłach w odpowiedzi.
  // Źródła z jednego wyszukiwania przychodzą razem, więc liczymy je jako jeden krok.
  let inSearch = false;

  for (const part of parts) {
    if (part.type === "source-url") {
      if (!inSearch) steps.push(SEARCH_LABEL);
      inSearch = true;
      continue;
    }
    inSearch = false;
    // Narzędzia wywołane przez model (nasze funkcje) mają typ "tool-<nazwa>".
    if (part.type.startsWith("tool-")) {
      const name = part.type.slice("tool-".length);
      if (name === "webSearch") {
        steps.push(SEARCH_LABEL);
        inSearch = true; // następujące po tym źródła należą do tego samego kroku
      } else {
        steps.push(KNOWN[name] ?? `🛠 ${name}`);
      }
    }
  }
  return steps;
}
