// Pomocnik testów (scripts/test-ochrona.mjs): pozwala uruchomić prawdziwy kod z lib/ bezpośrednio w Node, bez budowania aplikacji.
// - adresy „@/…” wskazują na pliki projektu,
// - „server-only”, logowanie (lib/auth.ts) i połączenie z Supabase (lib/supabase.ts) są zastąpione atrapami z scripts/test-stubs/,
//   więc test nie dotyka ani modelu, ani prawdziwej bazy.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const stubs = {
  "server-only": "scripts/test-stubs/empty.mjs",
  "@/lib/supabase": "scripts/test-stubs/supabase.mjs",
  "@/lib/auth": "scripts/test-stubs/auth.mjs",
};

export async function resolve(specifier, context, nextResolve) {
  if (stubs[specifier]) return { url: pathToFileURL(path.join(root, stubs[specifier])).href, shortCircuit: true };
  if (specifier.startsWith("@/")) {
    const base = path.join(root, specifier.slice(2));
    for (const ext of [".ts", ".tsx", ".js"]) {
      if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}
