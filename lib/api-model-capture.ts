// Przechwytuje identyfikator modelu z SUROWEJ odpowiedzi API (pole "model" w JSON-ie).
// Potrzebne dla obrazów: provider OpenRouter wpisuje do wyniku SDK tylko przekazany identyfikator,
// więc bez tego nie da się odróżnić "model z API" od "model, o który poprosiliśmy".
export function createModelCapturingFetch(baseFetch: typeof fetch = fetch) {
  let model: string | undefined;
  const capturingFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const res = await baseFetch(input, init);
    try {
      const body: unknown = await res.clone().json();
      const value = (body as { model?: unknown } | null)?.model;
      if (typeof value === "string" && value.length > 0 && value.length <= 200) model = value;
    } catch {
      // odpowiedź bez JSON-a (np. błąd): pole modelu pominięte
    }
    return res;
  };
  return { fetch: capturingFetch as typeof fetch, getModel: () => model };
}
