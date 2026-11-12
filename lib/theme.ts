// Motyw wyglądu: "auto" (zgodny z ustawieniem systemu), "light" albo "dark".
// Bez importów serwerowych: korzystają z tego layout (skrypt startowy) i przełącznik w przeglądarce.
export type ThemeChoice = "auto" | "light" | "dark";

export const THEME_STORAGE_KEY = "theme";

export function parseTheme(value: unknown): ThemeChoice {
  return value === "light" || value === "dark" ? value : "auto";
}

// Kolejność przełączania: Auto -> Jasny -> Ciemny -> Auto.
export function nextTheme(choice: ThemeChoice): ThemeChoice {
  return choice === "auto" ? "light" : choice === "light" ? "dark" : "auto";
}

export const THEME_LABELS: Record<ThemeChoice, string> = {
  auto: "Auto",
  light: "Jasny",
  dark: "Ciemny",
};

// Skrypt uruchamiany w <head>, zanim przeglądarka cokolwiek narysuje: ustawia zapamiętany motyw
// na <html>, więc nie ma „mrugnięcia” w złym motywie. Dla "auto" nic nie robi (działa ustawienie systemu).
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;
