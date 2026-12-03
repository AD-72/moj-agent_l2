import { generateImage } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { createModelCapturingFetch } from "@/lib/api-model-capture";
import { lookupGenerationModel } from "@/lib/generation-lookup";
import type { ModelSource } from "@/lib/model-source";
import { buildImageRequest, IMAGE_MODEL_ID } from "@/lib/image-config";
import { ImageFormatError } from "@/lib/image-errors";
import { isAllowedImageType, type AllowedImageType } from "@/lib/image-validation";
import { addUsage, setUsageModel } from "@/lib/usage-context";

export const IMAGE_TIMEOUT_MS = 90_000;

export type GeneratedIcon = {
  mediaType: AllowedImageType;
  base64: string;
  modelId: string;
  // Skąd pochodzi modelId: "api" (pole z odpowiedzi), "generation" (potwierdzone zapytaniem o generację)
  // albo "requested" (API nie podało modelu, pokazujemy zażądany).
  modelSource: ModelSource;
};

// Wspólne generowanie obrazu dla przycisku "Wygeneruj obraz" (/api/image) i dla narzędzia modelu.
// Rzuca błędy SDK/dostawcy: wywołujący zamienia je na komunikat (classifyImageError).
export async function generateIcon(apiKey: string, subject: string, signal?: AbortSignal): Promise<GeneratedIcon> {
  // Provider obrazów wpisuje do wyniku SDK tylko przekazany identyfikator modelu, więc pole "model"
  // czytamy z surowej odpowiedzi API (jeśli je zawiera).
  const capture = createModelCapturingFetch();
  const openrouter = createOpenRouter({ apiKey, fetch: capture.fetch });
  const timeout = AbortSignal.timeout(IMAGE_TIMEOUT_MS);

  const result = await generateImage({
    model: openrouter.imageModel(IMAGE_MODEL_ID),
    // Temat od użytkownika + stałe reguły stylu (kolory strony, jedna linia, nastrój, ikonka 1:1).
    ...buildImageRequest(subject),
    maxRetries: 1,
    abortSignal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });

  // Użycie z AI SDK (jeśli dostawca je zwraca) trafia do wiersza api_usage tego wywołania.
  addUsage(result.usage);
  const image = result.image;
  if (!isAllowedImageType(image.mediaType)) throw new ImageFormatError(image.mediaType);

  // 1) pole "model" z odpowiedzi, 2) model z zapytania o generację (po X-Generation-Id),
  // 3) w ostateczności model zażądany, wyraźnie tak oznaczony.
  let modelId = capture.getModel();
  let modelSource: ModelSource = modelId ? "api" : "requested";
  if (!modelId) {
    const generationId = capture.getGenerationId();
    const confirmed = generationId ? await lookupGenerationModel(apiKey, generationId) : undefined;
    if (confirmed) {
      modelId = confirmed;
      modelSource = "generation";
    }
  }
  setUsageModel(modelId ?? IMAGE_MODEL_ID);
  return {
    mediaType: image.mediaType,
    base64: image.base64,
    modelId: modelId ?? IMAGE_MODEL_ID,
    modelSource,
  };
}
