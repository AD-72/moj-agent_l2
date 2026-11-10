import { z } from "zod";

const GENERATION_API = "https://openrouter.ai/api/v1/generation";
const TIMEOUT_MS = 5000;
const RETRY_DELAY_MS = 800;

const generationResponse = z.object({
  data: z.object({ model: z.string().min(1).max(200) }),
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Pyta OpenRouter, jakiego modelu faktycznie użyto w danej generacji
// (GET /api/v1/generation?id=..., pole data.model). Dane generacji mogą pojawić się z opóźnieniem,
// więc próbujemy dwa razy. Nigdy nie rzuca błędu: przy braku odpowiedzi zwraca undefined,
// a wywołujący pokazuje wtedy model zażądany, wyraźnie tak oznaczony.
export async function lookupGenerationModel(apiKey: string, generationId: string): Promise<string | undefined> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await sleep(RETRY_DELAY_MS);
    try {
      const res = await fetch(`${GENERATION_API}?id=${encodeURIComponent(generationId)}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      if (!res.ok) continue;
      const parsed = generationResponse.safeParse(await res.json());
      if (parsed.success) return parsed.data.data.model;
    } catch {
      // sieć, timeout, zły JSON: próbujemy ponownie, a na końcu wracamy bez modelu
    }
  }
  return undefined;
}
