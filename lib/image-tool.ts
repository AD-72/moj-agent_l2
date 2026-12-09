import { APICallError, NoContentGeneratedError, generateImage, tool } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { z } from "zod";
import {
  applyBrandStyle,
  BRAND_ASPECT_RATIO,
  BRAND_STYLE_NAME,
} from "@/lib/brand-image-style";
import { MAX_IMAGE_PROMPT_LENGTH } from "@/lib/image-validation";

const DEFAULT_TIMEOUT_MS = 60_000;
export const IMAGE_MODEL_ID = "google/gemini-3.1-flash-image-preview";

export type BrandedImageResult =
  | {
      ok: true;
      dataUrl: string;
      mediaType: string;
      modelId: string;
      brandStyle: string;
      prompt: string;
    }
  | {
      ok: false;
      status: number;
      blad: string;
    };

export function classifyImageError(error: unknown): { status: number; message: string } {
  if (NoContentGeneratedError.isInstance(error)) {
    return {
      status: 422,
      message: "Model nie wygenerował obrazu dla tego opisu. Zmień opis i spróbuj ponownie.",
    };
  }

  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    if (status === 401 || status === 403) {
      return {
        status: 502,
        message: "Dostawca odrzucił klucz API. Sprawdź konfigurację OPENROUTER_API_KEY na serwerze.",
      };
    }
    if (status === 402) {
      return {
        status: 502,
        message: "Brak wystarczających środków na koncie OpenRouter do wygenerowania obrazu.",
      };
    }
    if (status === 404 || status === 422) {
      return {
        status: 422,
        message: `Model obrazów (${IMAGE_MODEL_ID}) jest obecnie niedostępny po stronie OpenRouter lub dostawcy.`,
      };
    }
    if (status === 429) {
      return {
        status: 503,
        message: "Dostawca ogranicza liczbę zapytań (429). Odczekaj chwilę i spróbuj ponownie.",
      };
    }
    return {
      status: 502,
      message: `Nie udało się wygenerować obrazu (błąd dostawcy${status ? ` HTTP ${status}` : ""}).`,
    };
  }

  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return {
      status: 504,
      message: "Generowanie obrazu trwało zbyt długo i zostało przerwane. Spróbuj ponownie.",
    };
  }

  return {
    status: 502,
    message: "Nie udało się połączyć z modelem generującym obrazy. Spróbuj ponownie za chwilę.",
  };
}

export async function generateBrandedImage({
  apiKey,
  prompt,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: {
  apiKey: string;
  prompt: string;
  timeoutMs?: number;
}): Promise<BrandedImageResult> {
  const cleanedPrompt = prompt.trim();
  if (cleanedPrompt.length === 0) {
    return { ok: false, status: 400, blad: "Wpisz opis obrazu, który chcesz wygenerować." };
  }
  if (cleanedPrompt.length > MAX_IMAGE_PROMPT_LENGTH) {
    return {
      ok: false,
      status: 400,
      blad: `Opis obrazu jest za długi (maksymalnie ${MAX_IMAGE_PROMPT_LENGTH} znaków).`,
    };
  }

  const openrouter = createOpenRouter({ apiKey });

  try {
    const result = await generateImage({
      model: openrouter.imageModel(IMAGE_MODEL_ID),
      prompt: applyBrandStyle(cleanedPrompt),
      aspectRatio: BRAND_ASPECT_RATIO,
      abortSignal: AbortSignal.timeout(timeoutMs),
    });

    const mediaType = result.image.mediaType || "image/png";
    const dataUrl = `data:${mediaType};base64,${result.image.base64}`;
    const callResp = result.calls[0]?.response;
    const actualModelId =
      callResp?.headers?.["x-openrouter-model"] ?? callResp?.modelId ?? "nieznany";

    return {
      ok: true,
      dataUrl,
      mediaType,
      modelId: actualModelId,
      brandStyle: BRAND_STYLE_NAME,
      prompt: cleanedPrompt,
    };
  } catch (error) {
    console.error("Błąd generowania obrazu:", error);
    const classified = classifyImageError(error);
    return { ok: false, status: classified.status, blad: classified.message };
  }
}

export type ImageToolOutput =
  | {
      ok: true;
      dataUrl?: string;
      mediaType: string;
      modelId: string;
      brandStyle: string;
      prompt: string;
    }
  | {
      ok: false;
      blad: string;
    };

// Tworzy narzędzie generowania obrazu z toModelOutput:
// przeglądarka dostaje dataUrl obrazu, a do modelu wraca wyłącznie krótki tekst.
export function createImageTool(apiKey: string) {
  return tool({
    description:
      "Generuje obraz (Nano Banana 2) w stałym stylu marki Pracowni z Oknem na Świat na podstawie opisu (do 500 znaków). " +
      "Użyj, gdy użytkownik prosi o wygenerowanie obrazu, grafiki, plakatu lub ilustracji. " +
      "Przy zadaniach złożonych (np. pogoda lub termin + grafika) najpierw zbierz informacje innymi narzędziami, a dopiero potem wygeneruj obraz.",
    inputSchema: z.object({
      prompt: z
        .string()
        .min(1)
        .max(MAX_IMAGE_PROMPT_LENGTH)
        .describe("Opis obrazu do wygenerowania po polsku lub angielsku (do 500 znaków)."),
    }),
    execute: async ({ prompt }): Promise<ImageToolOutput> => {
      const generated = await generateBrandedImage({ apiKey, prompt });
      if (!generated.ok) {
        return { ok: false, blad: generated.blad };
      }
      return {
        ok: true,
        dataUrl: generated.dataUrl,
        mediaType: generated.mediaType,
        modelId: generated.modelId,
        brandStyle: generated.brandStyle,
        prompt: generated.prompt,
      };
    },
    toModelOutput: ({ output }) => ({
      type: "text",
      value: output.ok
        ? "Obraz został wygenerowany i wyświetlony użytkownikowi."
        : `Nie udało się wygenerować obrazu: ${output.blad}`,
    }),
  });
}
