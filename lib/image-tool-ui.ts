import { isModelSource, type ModelSource } from "@/lib/model-source";
import { isAllowedImageType } from "@/lib/image-validation";

// Widok części wiadomości z wynikiem narzędzia generujObraz (bez importów serwerowych).
export type ImageToolView =
  | { kind: "running" }
  | {
      kind: "image";
      url: string;
      mediaType: string;
      modelId?: string;
      modelSource?: ModelSource;
    }
  | { kind: "error"; message: string }
  | { kind: "omitted" };

type ToolPartLike = { type: string; state?: unknown; output?: unknown; errorText?: unknown };

// Wynik narzędzia pochodzi z serwera, ale traktujemy go ostrożnie: obraz pokazujemy tylko wtedy,
// gdy typ jest dozwolony, a dane wyglądają jak base64.
export function viewImageToolPart(part: ToolPartLike): ImageToolView {
  const state = part.state;
  if (state === "input-streaming" || state === "input-available") return { kind: "running" };

  if (state === "output-error") {
    const text = typeof part.errorText === "string" && part.errorText ? part.errorText : "Nie udało się wygenerować obrazu.";
    return { kind: "error", message: text.slice(0, 300) };
  }

  if (state === "output-available" && typeof part.output === "object" && part.output !== null) {
    const o = part.output as Record<string, unknown>;
    if (o.ok === false && typeof o.error === "string") return { kind: "error", message: o.error.slice(0, 300) };
    if (
      o.ok === true &&
      isAllowedImageType(o.mediaType) &&
      typeof o.base64 === "string" &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(o.base64)
    ) {
      return {
        kind: "image",
        url: `data:${o.mediaType};base64,${o.base64}`,
        mediaType: o.mediaType,
        modelId: typeof o.modelId === "string" && o.modelId.length <= 200 ? o.modelId : undefined,
        modelSource: isModelSource(o.modelSource) ? o.modelSource : undefined,
      };
    }
  }
  return { kind: "omitted" };
}
