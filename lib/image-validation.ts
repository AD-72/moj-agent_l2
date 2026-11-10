// Wspólna (serwer + przeglądarka) walidacja zdjęć dodawanych do rozmowy.
// Zasady: tylko jpg, png, webp; maksymalnie 4 MB; zawartość pliku musi zgadzać się z deklarowanym typem.

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AllowedImageType = (typeof ALLOWED_IMAGE_TYPES)[number];
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB

export function isAllowedImageType(type: unknown): type is AllowedImageType {
  return typeof type === "string" && (ALLOWED_IMAGE_TYPES as readonly string[]).includes(type);
}

// Rozpoznaje format po pierwszych bajtach pliku (a nie po nazwie czy deklaracji przeglądarki).
export function detectImageType(bytes: Uint8Array): AllowedImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  // WebP: "RIFF" ???? "WEBP"
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

// Sprawdza zdjęcie przekazane jako data URL (tak wysyła je przeglądarka).
// Zwraca opis problemu albo null, gdy wszystko jest w porządku.
// Zdalne adresy (http/https) są odrzucane: serwer nie pobiera niczego z internetu na polecenie klienta.
export function inspectImageDataUrl(url: unknown, declaredType: unknown): string | null {
  if (!isAllowedImageType(declaredType)) return "niedozwolony typ zdjęcia (dozwolone: jpg, png, webp)";
  if (typeof url !== "string") return "zdjęcie musi być przesłane jako data URL";
  const prefix = `data:${declaredType};base64,`;
  if (!url.startsWith(prefix)) return "zdjęcie musi być przesłane jako data URL z tym samym typem";

  const payload = url.slice(prefix.length);
  if (payload.length === 0 || payload.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(payload)) {
    return "zdjęcie ma niepoprawne kodowanie base64";
  }
  const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
  const bytes = (payload.length / 4) * 3 - padding;
  if (bytes > MAX_IMAGE_BYTES) return "zdjęcie jest większe niż 4 MB";

  let head: Uint8Array;
  try {
    const binary = atob(payload.slice(0, 24));
    head = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return "zdjęcie ma niepoprawne kodowanie base64";
  }
  if (detectImageType(head) !== declaredType) return "zawartość pliku nie jest zdjęciem zadeklarowanego typu";
  return null;
}

function formatMb(bytes: number): string {
  // Zaokrąglenie w górę: plik nieznacznie ponad limit nie może wyglądać jak „4,0 MB” przy limicie 4 MB.
  return (Math.ceil((bytes / (1024 * 1024)) * 10) / 10).toFixed(1).replace(".", ",");
}

// Sprawdzenie wybranego pliku W PRZEGLĄDARCE, zanim cokolwiek pójdzie na serwer.
// `head` to pierwsze bajty pliku (do rozpoznania formatu po zawartości).
export function validateImageFile(file: { name: string; type: string; size: number }, head: Uint8Array): string | null {
  const name = `„${file.name.slice(0, 60)}”`;
  if (!isAllowedImageType(file.type)) {
    return `Plik ${name} ma niedozwolony format. Dozwolone formaty: jpg, png, webp.`;
  }
  if (file.size === 0) return `Plik ${name} jest pusty.`;
  if (file.size > MAX_IMAGE_BYTES) {
    return `Plik ${name} jest za duży (${formatMb(file.size)} MB). Maksymalny rozmiar to 4 MB.`;
  }
  if (detectImageType(head) !== file.type) {
    return `Plik ${name} nie jest poprawnym zdjęciem w formacie ${file.type.replace("image/", "")}.`;
  }
  return null;
}
