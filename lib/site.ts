// Adres strony (NEXT_PUBLIC_SITE_URL) dla metadanych: podgląd linku, obraz udostępniania. Zła albo brakująca wartość
// nie psuje strony: wtedy używamy adresu lokalnego (podgląd linków działa dopiero po ustawieniu prawdziwego adresu).
export function getSiteUrl(): URL {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (raw) {
    try {
      const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
      return url;
    } catch {
      // przechodzimy do adresu lokalnego
    }
  }
  return new URL("http://localhost:3000");
}

export const SITE_DESCRIPTION =
  "Pomocnik biura porządkuje zadania według ważności i układa z nich plan na dziś. Dla osób pracujących w sekretariacie i administracji szkoły.";
