// Typy zdarzeń importu dokumentu i listy dokumentów (współdzielone przez serwer i stronę /upload, bez importów serwerowych).

// Etapy importu pokazywane na żywo: dzielenie tekstu, embeddingi, zapis i (przy zastępowaniu) usunięcie starej wersji.
export type ImportStageName = "split" | "embed" | "save" | "replace";

// Jedna linia strumienia odpowiedzi POST /api/knowledge (NDJSON).
export type ImportEvent =
  | { type: "stage"; stage: ImportStageName; fragmenty?: number }
  // Dokument o tym tytule już jest: bez potwierdzenia nic nie zapisano.
  | { type: "exists"; tytul: string; wersje: { dodano: string; fragmenty: number }[] }
  | { type: "done"; tytul: string; fragmenty: number; uzupelnione: number; zastapiono: number }
  // etap: na którym etapie import się zatrzymał, blad: co się stało, wskazowka: co można zrobić.
  | { type: "error"; etap: string; blad: string; wskazowka: string };

export type KnowledgeDocument = { id: string | number; title: string; createdAt: string; chunkCount: number };
