import { classifyImageError, type ImageFailure } from "@/lib/image-errors";
import { generateIcon } from "@/lib/image-generation";
import { imageRequestSchema, MAX_IMAGE_PROMPT_LENGTH } from "@/lib/request-guard";
import { hasValidSession } from "@/lib/session";

function fail(failure: ImageFailure) {
  return Response.json({ ok: false, error: { code: failure.code, message: failure.message } }, { status: failure.status });
}

// Przycisk „Wygeneruj obraz”. Ten plik działa tylko na serwerze: klucz nigdy nie trafia do przeglądarki.
// (Model może też wygenerować obraz sam, przez narzędzie generujObraz w /api/agent. Oba korzystają
// ze wspólnego lib/image-generation.ts.)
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

  try {
    const image = await generateIcon(apiKey, prompt);
    return Response.json({
      ok: true,
      image: { mediaType: image.mediaType, base64: image.base64 },
      modelId: image.modelId,
      modelSource: image.modelSource,
    });
  } catch (error) {
    console.error("Błąd generowania obrazu:", error);
    return fail(classifyImageError(error));
  }
}
