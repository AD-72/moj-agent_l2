import { generateImage } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { createModelCapturingFetch } from "@/lib/api-model-capture";
import { buildImageRequest, IMAGE_MODEL_ID } from "@/lib/image-config";
import { classifyImageError, type ImageFailure } from "@/lib/image-errors";
import { isAllowedImageType } from "@/lib/image-validation";
import { imageRequestSchema, MAX_IMAGE_PROMPT_LENGTH } from "@/lib/request-guard";
import { hasValidSession } from "@/lib/session";

const TIMEOUT_MS = 90_000;

function fail(failure: ImageFailure) {
  return Response.json({ ok: false, error: { code: failure.code, message: failure.message } }, { status: failure.status });
}

// Generowanie obrazu. Ten plik działa tylko na serwerze: klucz nigdy nie trafia do przeglądarki.
export async function POST(req: Request) {
  // Sesja jest sprawdzana PRZED jakimkolwiek wywołaniem OpenRouter.
  if (!(await hasValidSession())) {
    return Response.json(
      { ok: false, error: { code: "unauthorized", message: "Brak dostępu lub sesja wygasła. Zaloguj się ponownie." } },
      { status: 401 },
    );
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    return fail({
      code: "config",
      status: 500,
      message: "Brak konfiguracji: uzupełnij OPENROUTER_API_KEY w pliku .env.local, a potem uruchom serwer ponownie.",
    });
  }

  let prompt: string;
  try {
    // Dozwolone jest tylko pole `prompt`; dodatkowe pola (np. model, size) kończą się odmową.
    prompt = imageRequestSchema.parse(await req.json()).prompt.trim();
  } catch {
    return fail({
      code: "bad_request",
      status: 400,
      message: "Nieprawidłowe żądanie: dozwolone jest wyłącznie pole prompt z opisem obrazu.",
    });
  }
  if (prompt.length === 0) {
    return fail({ code: "bad_request", status: 400, message: "Opis obrazu jest pusty." });
  }
  if (prompt.length > MAX_IMAGE_PROMPT_LENGTH) {
    return fail({
      code: "bad_request",
      status: 400,
      message: `Opis obrazu jest za długi (maksymalnie ${MAX_IMAGE_PROMPT_LENGTH} znaków).`,
    });
  }

  // Model faktycznie użyty: pole "model" z surowej odpowiedzi API, jeśli je zawiera.
  // Provider obrazów wpisuje do wyniku SDK tylko przekazany identyfikator, więc czytamy odpowiedź sami.
  const capture = createModelCapturingFetch();

  const openrouter = createOpenRouter({ apiKey, fetch: capture.fetch });

  try {
    const result = await generateImage({
      model: openrouter.imageModel(IMAGE_MODEL_ID),
      // Temat od użytkownika + stałe reguły stylu (kolory strony, jedna linia, nastrój, ikonka 1:1).
      ...buildImageRequest(prompt),
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    });

    const image = result.image;
    if (!isAllowedImageType(image.mediaType)) {
      console.error("Obraz w nieobsługiwanym formacie:", image.mediaType);
      return fail({
        code: "bad_format",
        status: 502,
        message: "Model zwrócił obraz w nieobsługiwanym formacie. Spróbuj ponownie.",
      });
    }

    return Response.json({
      ok: true,
      image: { mediaType: image.mediaType, base64: image.base64 },
      modelId: capture.getModel() ?? IMAGE_MODEL_ID,
      modelSource: capture.getModel() ? "api" : "requested",
    });
  } catch (error) {
    console.error("Błąd generowania obrazu:", error);
    return fail(classifyImageError(error));
  }
}
