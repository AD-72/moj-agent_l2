import { z } from "zod";

// Wspólna walidacja obrazów dla przeglądarki i serwera (bez importów serwerowych).
export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
export const MAX_IMAGE_DATA_URL_LENGTH = 5_700_000;
export const MAX_IMAGE_PROMPT_LENGTH = 500;

export type AllowedImageType = (typeof ALLOWED_IMAGE_TYPES)[number];

const EXTENSION_TO_MIME: Record<string, AllowedImageType> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

const DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

export const imageRequestSchema = z.strictObject({
  prompt: z.string(),
});

export function resolveClientImageType(file: { type: string; name?: string }): AllowedImageType | null {
  const normalizedType = file.type.toLowerCase().trim();
  if ((ALLOWED_IMAGE_TYPES as readonly string[]).includes(normalizedType)) {
    return normalizedType as AllowedImageType;
  }
  if (!normalizedType && file.name) {
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    return EXTENSION_TO_MIME[ext] ?? null;
  }
  return null;
}

export function validateClientImageFile(file: { type: string; size: number; name?: string }): string | null {
  if (!resolveClientImageType(file)) {
    return "Dozwolone są wyłącznie zdjęcia w formacie JPG, PNG lub WebP.";
  }
  if (file.size <= 0) {
    return "Wybrany plik jest pusty.";
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return "Zdjęcie jest za duże — maksymalny rozmiar to 4 MB.";
  }
  return null;
}

export function estimateBase64Bytes(base64: string): number {
  let padding = 0;
  if (base64.endsWith("==")) padding = 2;
  else if (base64.endsWith("=")) padding = 1;
  return Math.floor((base64.length * 3) / 4) - padding;
}

export function validateImageFilePart(part: unknown): string | null {
  if (typeof part !== "object" || part === null) {
    return "nieprawidłowa część pliku";
  }

  const record = part as {
    type?: unknown;
    mediaType?: unknown;
    url?: unknown;
    providerReference?: unknown;
  };

  if (record.providerReference !== undefined) {
    return "niedozwolona referencja providera w pliku użytkownika";
  }

  if (
    typeof record.mediaType !== "string" ||
    !(ALLOWED_IMAGE_TYPES as readonly string[]).includes(record.mediaType)
  ) {
    return "niedozwolony format pliku (dozwolone wyłącznie JPG, PNG, WebP)";
  }

  if (typeof record.url !== "string" || record.url.length > MAX_IMAGE_DATA_URL_LENGTH) {
    return "plik obrazu przekracza dopuszczalny rozmiar (maks. 4 MB)";
  }

  const match = DATA_URL_RE.exec(record.url);
  if (!match) {
    return "nieprawidłowy format danych obrazu (wymagany data URL JPG, PNG lub WebP)";
  }

  if (match[1] !== record.mediaType) {
    return "niezgodny typ MIME obrazu";
  }

  const bytes = estimateBase64Bytes(match[2]);
  if (bytes <= 0 || bytes > MAX_IMAGE_BYTES) {
    return "plik obrazu przekracza maksymalny rozmiar 4 MB";
  }

  return null;
}
