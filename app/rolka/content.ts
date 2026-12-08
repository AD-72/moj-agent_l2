import { HERO, FEATURES } from "@/app/_welcome/content";
import { PRODUCT_NAME } from "@/lib/landing-content";

// Rolka (strona /rolka): 15 sekund w trzech częściach. Teksty są krótsze wersjami tych ze strony powitalnej,
// a każde zdanie o możliwościach ma to samo pokrycie w kodzie co tam (sprawdza je npm run test:landing).
export const REEL_SECONDS = 15;

// 0–3 s: problem odbiorcy jednym zdaniem.
export const PROBLEM_SENTENCE = "Wszystko wygląda na pilne, a zacząć trzeba od jednego zadania.";

// 3–10 s: trzy rzeczy, jedna po drugiej (po 7/3 sekundy każda).
export const THINGS = [
  { number: FEATURES.items[0].number, title: FEATURES.items[0].title, line: "Układa plan dnia według ważności." },
  { number: FEATURES.items[1].number, title: FEATURES.items[1].title, line: "Zna Twoje godziny pracy i stałe terminy." },
  { number: FEATURES.items[2].number, title: FEATURES.items[2].title, line: "Układa maile od najpilniejszych." },
];

// 10–15 s: nazwa, hasło ze strony powitalnej i adres aplikacji.
export const FINAL_NAME = PRODUCT_NAME;
export const FINAL_SLOGAN = [HERO.line1, HERO.line2];

// Adres z NEXT_PUBLIC_SITE_URL, pokazany bez „https://”. Bez zmiennej (albo przy złej wartości) rolka pokazuje samą nazwę.
export function siteAddress(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return (url.host + url.pathname).replace(/\/$/, "");
  } catch {
    return null;
  }
}

export function reelTexts(address: string | null): string[] {
  return [PROBLEM_SENTENCE, ...THINGS.flatMap((t) => [t.title, t.line]), FINAL_NAME, ...FINAL_SLOGAN, ...(address ? [address] : [])];
}
