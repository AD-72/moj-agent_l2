// Stały styl marki Pracowni z Oknem na Świat dopisywany wyłącznie po stronie serwera.
export const BRAND_STYLE_NAME = "Pracownia z Oknem na Świat (16:9)";
export const BRAND_ASPECT_RATIO = "16:9" as const;

export const BRAND_STYLE_SUFFIX =
  "Styl marki Pracowni z Oknem na Świat: czysta, nowoczesna ilustracja edukacyjna, " +
  "jasne ciepłe tło w odcieniach kremu i bieli, akcenty głębokiego granatu (#1e3a8a) oraz ciepłego złota (#d97706), " +
  "subtelny motyw światła wpadającego przez okno, przyjazny nastrój nauki matematyki i informatyki, " +
  "kompozycja panoramiczna 16:9, bez losowych napisów i znaków wodnych.";

export function applyBrandStyle(userPrompt: string): string {
  const cleaned = userPrompt.trim();
  if (!cleaned) return BRAND_STYLE_SUFFIX;
  return `${cleaned}. ${BRAND_STYLE_SUFFIX}`;
}
