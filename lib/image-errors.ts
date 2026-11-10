import { APICallError, NoContentGeneratedError } from "ai";
import { IMAGE_MODEL_ID } from "@/lib/image-config";

export type ImageFailure = { code: string; message: string; status: number };

// Model zwrócił obraz w formacie spoza listy dozwolonych (jpg, png, webp).
export class ImageFormatError extends Error {
  readonly mediaType: string;
  constructor(mediaType: string) {
    super(`Nieobsługiwany format obrazu: ${mediaType}`);
    this.name = "ImageFormatError";
    this.mediaType = mediaType;
  }
}

// Zamienia błąd SDK / dostawcy na zrozumiały komunikat po polsku. Szczegóły idą tylko do logu serwera.
export function classifyImageError(error: unknown): ImageFailure {
  if (error instanceof ImageFormatError) {
    return { code: "bad_format", status: 502, message: "Model zwrócił obraz w nieobsługiwanym formacie. Spróbuj ponownie." };
  }

  if (NoContentGeneratedError.isInstance(error)) {
    return {
      code: "no_image",
      status: 502,
      message: "Model nie zwrócił obrazu (możliwa odmowa z powodu zasad treści). Zmień opis i spróbuj ponownie.",
    };
  }

  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    const body = typeof error.responseBody === "string" ? error.responseBody : "";
    const text = `${error.message} ${body}`.toLowerCase();
    if (status === 402) {
      return {
        code: "no_credits",
        status: 502,
        message: "Generowanie obrazu nie powiodło się: brak środków na koncie OpenRouter. Doładuj konto i spróbuj ponownie.",
      };
    }
    if (status === 401 || status === 403) {
      return {
        code: "bad_key",
        status: 502,
        message: "Dostawca odrzucił klucz API. Sprawdź OPENROUTER_API_KEY na serwerze.",
      };
    }
    if (status === 404 || status === 503 || /no endpoints|not found|unavailable|no available|overloaded/.test(text)) {
      return {
        code: "model_unavailable",
        status: 503,
        message: `Model obrazów ${IMAGE_MODEL_ID} jest teraz niedostępny. Spróbuj ponownie za chwilę albo wybierz inny model obrazów.`,
      };
    }
    if (status === 429) {
      return {
        code: "rate_limited",
        status: 503,
        message: "Dostawca ogranicza liczbę zapytań (429). Odczekaj chwilę i spróbuj ponownie.",
      };
    }
    if (status === 400 || status === 422) {
      return {
        code: "rejected",
        status: 422,
        message: "Dostawca odrzucił ten opis obrazu (np. z powodu zasad treści). Zmień opis i spróbuj ponownie.",
      };
    }
    return {
      code: "provider_error",
      status: 502,
      message: `Błąd dostawcy modelu obrazów${status ? ` (HTTP ${status})` : ""}. Spróbuj ponownie za chwilę.`,
    };
  }

  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return { code: "timeout", status: 504, message: "Model obrazów nie odpowiedział w wyznaczonym czasie. Spróbuj ponownie." };
  }

  return {
    code: "provider_error",
    status: 502,
    message: "Nie udało się połączyć z modelem obrazów. Spróbuj ponownie za chwilę.",
  };
}
