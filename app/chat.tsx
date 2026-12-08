"use client";

import { useChat } from "@ai-sdk/react";
import { EXAMPLE_QUESTION } from "@/lib/landing-content";
import { DefaultChatTransport, type FileUIPart } from "ai";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { STOP_MESSAGES } from "@/lib/agent-limits";
import { stripOldFiles } from "@/lib/chat-history";
import { GREETING_ID_PREFIX, greetingText } from "@/lib/greeting";
import type { ChatMessage } from "@/lib/chat-types";
import { IMAGE_PROMPT_SUGGESTIONS } from "@/lib/image-suggestions";
import { collectKnowledgeSources, similarityPercent } from "@/lib/knowledge-sources";
import { IMAGE_TOOL_NAME } from "@/lib/image-tool-name";
import { modelSourceLabel, type ModelSource } from "@/lib/model-source";
import { isOwnNewConversation, markNewConversation } from "@/lib/new-conversations";
import { viewImageToolPart } from "@/lib/image-tool-ui";
import { isAllowedImageType, validateImageFile } from "@/lib/image-validation";
import { MAX_IMAGE_PROMPT_LENGTH } from "@/lib/request-guard";
import { collectSources, formatRetrieved } from "@/lib/sources";
import { summarizeFindings } from "@/lib/tool-summaries";
import { formatSeconds } from "@/lib/task-stats";
import { usedToolSteps } from "@/lib/tool-labels";
import styles from "./page.module.css";

type Attachment = { part: FileUIPart; name: string };

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Nie udało się odczytać pliku."));
    reader.readAsDataURL(file);
  });
}

// Sprawdza zdjęcie od razu w przeglądarce, ZANIM cokolwiek pójdzie na serwer
// (serwer i tak sprawdza je jeszcze raz). Czyta tylko pierwsze bajty pliku.
async function checkImageFile(file: File): Promise<string | null> {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  return validateImageFile(file, head);
}

// Rozszerzenie pliku do pobrania na podstawie typu obrazu.
function extensionFor(mediaType: string): string {
  return mediaType === "image/jpeg" ? "jpg" : mediaType === "image/webp" ? "webp" : "png";
}

function isShowableImage(part: { mediaType: string; url: string }): boolean {
  return isAllowedImageType(part.mediaType) && part.url.startsWith(`data:${part.mediaType};base64,`);
}

// Powitanie na początku nowej rozmowy: po imieniu, gdy imię jest w profilu; przy całkiem pustym profilu (pierwsze wejście)
// powitanie z dwoma pytaniami (kurs, liczba zajęć). Profil czytamy z /api/profile (sesja), więc to profil zalogowanej osoby.
async function loadGreeting(signal?: AbortSignal): Promise<string> {
  try {
    const res = await fetch("/api/profile", { signal });
    if (!res.ok) return greetingText(null, false);
    const data = (await res.json()) as {
      enabled: boolean;
      profile: { name: string | null; preferences?: Record<string, unknown> };
    };
    return greetingText(data.profile ?? null, data.enabled);
  } catch {
    return greetingText(null, false);
  }
}

function greetingMessage(conversationId: string, text: string): ChatMessage {
  return { id: `${GREETING_ID_PREFIX}${conversationId}`, role: "assistant", parts: [{ type: "text", text }] };
}

// Pamięć rozmów: "loading" = wczytuję ostatnią rozmowę, "on" = zapis działa, "off" = baza nie jest skonfigurowana,
// "error" = nie udało się wczytać zapisanej rozmowy (czat działa dalej, bez pamięci).
type Memory = "loading" | "on" | "off" | "error";

export default function Chat({ conversationId: initialConversationId }: { conversationId?: string }) {
  const router = useRouter();
  // Identyfikator bieżącej rozmowy (UUID). Ustawiany po wczytaniu ostatniej rozmowy albo losowany dla nowej;
  // pierwsza wymiana wiadomości tworzy rozmowę w bazie. Ref, bo transport czyta go w chwili wysyłania.
  const conversationId = useRef("");
  const [memory, setMemory] = useState<Memory>("loading");
  // Adres z cudzym, zmyślonym albo usuniętym identyfikatorem rozmowy: pokazujemy „Nie znaleziono” bez żadnych danych.
  const [notFound, setNotFound] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const messageInput = useRef<HTMLInputElement>(null);
  // Blokada natychmiastowa: stan Reacta odświeża się z opóźnieniem, a podwójne kliknięcie
  // mogłoby wysłać dwa zlecenia (i zapłacić za dwa obrazy) zanim przyciski się zablokują.
  const generating = useRef(false);
  const [input, setInput] = useState("");
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);

  // Do serwera idzie historia rozmowy, ale tylko z najnowszym zdjęciem (starsze zamienione na adnotację).
  const transport = useMemo(
    () =>
      new DefaultChatTransport<ChatMessage>({
        api: "/api/agent",
        // Tryb "chat" w jednym endpoincie /api/agent; serwer przyjmuje tylko pola mode i messages.
        // Identyfikator rozmowy (conversationId) dochodzi z opcji wysyłania (sendMessage(..., { body })).
        prepareSendMessagesRequest: ({ messages, body }) => ({
          body: { mode: "chat", messages: stripOldFiles(messages), ...body },
        }),
      }),
    [],
  );

  // Id wiadomości użytkownika, po której przerwano zadanie, zanim agent zdążył cokolwiek odpowiedzieć.
  const [abortedAfter, setAbortedAfter] = useState<string | null>(null);
  // Rozwinięte fragmenty źródeł z bazy wiedzy (klucz: id wiadomości i numer źródła).
  const [openFragments, setOpenFragments] = useState<Set<string>>(new Set());

  const { messages, setMessages, sendMessage, status, error, clearError, stop } = useChat<ChatMessage>({
    transport,
    // Przerwanie przyciskiem „Stop”: zostaje to, co agent zdążył zrobić, z dopiskiem „Przerwane przez użytkownika”.
    onFinish: ({ message, messages: current, isAbort }) => {
      if (!isAbort) return;
      const partial = current.find((m) => m.id === message.id && m.role === "assistant");
      if (partial) {
        setMessages((prev) =>
          prev.map((m) => (m.id === partial.id ? { ...m, metadata: { ...m.metadata, stoppedByUser: true } } : m)),
        );
      } else {
        const last = current[current.length - 1];
        if (last?.role === "user") setAbortedAfter(last.id);
      }
    },
    onError: (e) => {
      // Sesja wygasła: odśwież stronę, serwer pokaże ekran hasła.
      if ((e as { statusCode?: number }).statusCode === 401) router.refresh();
    },
  });

  // „Agent pisze…” widać przez cały czas odpowiedzi (od wysłania do końca strumienia),
  // także gdy agent korzysta z narzędzi i nie ma jeszcze tekstu.
  const busy = status === "submitted" || status === "streaming";
  const canSend = (input.trim().length > 0 || attachment !== null) && !busy && !imageBusy && memory !== "loading";
  const canGenerate = input.trim().length > 0 && !busy && !imageBusy;

  // Po odświeżeniu strony wczytujemy z bazy rozmowę z adresu (/?c=<id>, np. z historii) albo ostatnią zapisaną.
  // Serwer sprawdza sesję. Adres dostaje identyfikator rozmowy, więc F5 odtwarza dokładnie tę rozmowę.
  useEffect(() => {
    const controller = new AbortController();
    const url = initialConversationId ? `/api/conversations/${initialConversationId}` : "/api/conversations/latest";
    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        if (res.status === 401) {
          router.refresh(); // sesja wygasła: serwer pokaże ekran hasła
          return;
        }
        if (res.status === 404 && initialConversationId && !isOwnNewConversation(initialConversationId)) {
          setNotFound(true);
          return;
        }
        // Własna nowa rozmowa, której nie ma jeszcze w bazie, też daje 404: to pusty czat, a nie błąd.
        const isEmpty = res.status === 404;
        if (!res.ok && !isEmpty) throw new Error(String(res.status));
        const data = isEmpty
          ? { enabled: true, conversation: null, messages: [] as ChatMessage[] }
          : ((await res.json()) as { enabled: boolean; conversation: { id: string } | null; messages: ChatMessage[] });
        // Rozmowa, której nie ma jeszcze w bazie (nowa), zachowuje identyfikator z adresu.
        const id = data.conversation?.id ?? initialConversationId ?? crypto.randomUUID();
        if (!data.conversation) markNewConversation(id);
        conversationId.current = id;
        window.history.replaceState(null, "", `/?c=${id}`);
        if (data.messages.length > 0) setMessages(data.messages);
        setMemory(data.enabled ? "on" : "off");
        // Pusta (nowa) rozmowa zaczyna się powitaniem.
        if (data.messages.length === 0) {
          const text = await loadGreeting(controller.signal);
          if (!controller.signal.aborted) {
            setMessages((prev) => (prev.length === 0 ? [greetingMessage(id, text)] : prev));
          }
        }
      })
      .catch((e) => {
        if ((e as { name?: string }).name === "AbortError") return;
        conversationId.current = initialConversationId ?? crypto.randomUUID();
        setMemory("error");
      });
    return () => controller.abort();
  }, [router, setMessages, initialConversationId]);

  // „Nowa rozmowa”: pusty czat z nowym identyfikatorem. Stara rozmowa zostaje w bazie.
  function handleNewConversation() {
    if (busy || imageBusy || generating.current) return;
    setMessages([]);
    const id = crypto.randomUUID();
    markNewConversation(id);
    conversationId.current = id;
    window.history.replaceState(null, "", `/?c=${id}`); // F5 zostaje przy nowej rozmowie, a nie wraca do starej
    // Nowa rozmowa zaczyna się powitaniem (o ile użytkownik nie zdążył już nic napisać).
    void loadGreeting().then((text) => {
      setMessages((prev) => (prev.length === 0 && conversationId.current === id ? [greetingMessage(id, text)] : prev));
    });
    setAbortedAfter(null);
    clearError();
    setInput("");
    setAttachment(null);
    setAttachError(null);
    setImageError(null);
    messageInput.current?.focus();
  }

  async function handlePickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // pozwala wybrać ten sam plik ponownie
    if (!file) return;
    setAttachError(null);
    const problem = await checkImageFile(file);
    if (problem) {
      // Odrzucony plik nie kasuje wcześniej dodanego, poprawnego zdjęcia.
      setAttachError(problem);
      return;
    }
    try {
      const url = await readAsDataUrl(file);
      setAttachment({ part: { type: "file", mediaType: file.type, filename: file.name.slice(0, 200), url }, name: file.name });
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : "Nie udało się odczytać pliku.");
    }
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = input.trim();
    if ((!text && !attachment) || busy || imageBusy || generating.current || memory === "loading") return;
    clearError();
    setImageError(null);
    setAttachError(null);
    // Do każdego zlecenia dołączamy identyfikator rozmowy zapisywanej w bazie.
    const options = conversationId.current ? { body: { conversationId: conversationId.current } } : undefined;
    if (attachment) {
      void (text
        ? sendMessage({ text, files: [attachment.part] }, options)
        : sendMessage({ files: [attachment.part] }, options));
    } else {
      void sendMessage({ text }, options);
    }
    setInput("");
    setAttachment(null);
  }

  // Gotowy przykład do kliknięcia (to samo pytanie co na stronie powitalnej): wysyła się tak, jak zwykła wiadomość.
  function sendExample() {
    if (busy || imageBusy || generating.current || memory === "loading") return;
    clearError();
    setImageError(null);
    setAttachError(null);
    const options = conversationId.current ? { body: { conversationId: conversationId.current } } : undefined;
    void sendMessage({ text: EXAMPLE_QUESTION }, options);
  }

  async function handleGenerate() {
    const prompt = input.trim();
    if (!prompt || busy || imageBusy || generating.current) return;
    if (prompt.length > MAX_IMAGE_PROMPT_LENGTH) {
      setImageError(`Opis obrazu jest za długi (maksymalnie ${MAX_IMAGE_PROMPT_LENGTH} znaków).`);
      return;
    }
    generating.current = true;
    clearError();
    setImageError(null);
    setImageBusy(true);
    try {
      const res = await fetch("/api/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      let data: unknown = null;
      try {
        data = await res.json();
      } catch {
        // odpowiedź nie jest JSON-em: obsłużone niżej
      }
      const body = data as {
        ok?: boolean;
        image?: { mediaType?: string; base64?: string };
        modelId?: string;
        modelSource?: ModelSource;
        error?: { message?: string };
      } | null;

      if (res.status === 401) {
        router.refresh(); // sesja wygasła: serwer pokaże ekran hasła
        return;
      }
      if (res.status === 413) {
        setImageError("Odpowiedź jest za duża dla serwera. Spróbuj ponownie z prostszym opisem.");
        return;
      }
      if (!res.ok || !body?.ok || !body.image?.base64 || !body.image.mediaType || !isAllowedImageType(body.image.mediaType)) {
        setImageError(body?.error?.message ?? "Nie udało się przygotować obrazu. Spróbuj ponownie za chwilę.");
        return;
      }

      const mediaType = body.image.mediaType;
      const userMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: "user",
        parts: [{ type: "text", text: `Wygeneruj obraz: ${prompt}` }],
      };
      const imageMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        parts: [
          { type: "file", mediaType, filename: "obraz", url: `data:${mediaType};base64,${body.image.base64}` },
        ],
        metadata: { generated: true, modelId: body.modelId, modelSource: body.modelSource },
      };
      setMessages((prev) => [...prev, userMessage, imageMessage]);
      setInput("");
    } catch {
      setImageError("Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.");
    } finally {
      generating.current = false;
      setImageBusy(false);
    }
  }

  // Podpowiedź tylko wpisuje opis w pole; obraz powstaje po kliknięciu „Wygeneruj obraz”.
  function applySuggestion(prompt: string) {
    if (busy || imageBusy) return;
    setInput(prompt);
    setImageError(null);
    messageInput.current?.focus();
  }

  if (notFound) {
    return (
      <div role="alert">
        <p className={styles.error}>Nie znaleziono. Taka rozmowa nie istnieje albo nie należy do Ciebie.</p>
        <p>
          <Link href="/">Wróć do czatu</Link>
        </p>
      </div>
    );
  }

  return (
    <>
      <div className={styles.chatBar}>
        <span className={styles.memoryNote} role="status">
          {memory === "loading" && "Wczytuję ostatnią rozmowę…"}
          {memory === "off" && "Rozmowy nie są teraz zapisywane, więc po zamknięciu strony znikną."}
          {memory === "error" && "Nie udało się wczytać zapisanej rozmowy. Czat działa, ale bez pamięci."}
        </span>
        <button
          className={styles.secondary}
          type="button"
          onClick={handleNewConversation}
          disabled={busy || imageBusy || memory === "loading"}
        >
          Nowa rozmowa
        </button>
      </div>
      <section className={styles.chat} aria-label="Rozmowa" aria-live="polite">
        {messages.map((message, index) => {
          const sources = message.role === "assistant" ? collectSources(message.parts) : [];
          // Źródła z bazy wiedzy: fragmenty użyte w odpowiedzi (tylko o wystarczającym podobieństwie).
          const knowledgeSources = message.role === "assistant" ? collectKnowledgeSources(message.parts) : [];
          const retrieved = formatRetrieved(message.metadata?.retrievedAt);
          // Kroki agenta w kolejności użycia (każde użycie narzędzia to osobny, numerowany krok).
          const tools = message.role === "assistant" ? usedToolSteps(message.parts) : [];
          // Przy zatrzymaniu na limicie: to, co agent zdążył ustalić (bez dodatkowego kroku modelu).
          const stopReason = message.role === "assistant" ? message.metadata?.stopReason : undefined;
          const stopped = stopReason !== undefined;
          const stats = message.role === "assistant" ? message.metadata?.stats : undefined;
          const findings = stopped ? summarizeFindings(message.parts) : [];
          const generated = message.role === "assistant" && message.metadata?.generated === true;
          // Odpowiedź na wiadomość ze zdjęciem: poprzednia wiadomość użytkownika ma część "file".
          const previous = messages[index - 1];
          const answersPhoto =
            message.role === "assistant" &&
            !generated &&
            previous?.role === "user" &&
            previous.parts.some((p) => p.type === "file");
          const modelId = message.metadata?.modelId;
          // Przerwano zadanie, zanim agent zdążył odpowiedzieć: dopisek pod wiadomością użytkownika.
          const abortedBeforeReply =
            message.role === "user" && message.id === abortedAfter && messages[index + 1]?.role !== "assistant";
          return (
            <Fragment key={message.id}>
            <div className={message.role === "user" ? styles.user : styles.assistant}>
              {tools.length > 0 && (
                <div className={styles.tools} aria-label="Kroki agenta, po kolei">
                  {tools.map((label, n) => (
                    <span key={n} className={styles.toolStep}>
                      {n > 0 && (
                        <span className={styles.toolArrow} aria-hidden>
                          →
                        </span>
                      )}
                      <span className={styles.tool}>
                        {n + 1}. {label}
                      </span>
                    </span>
                  ))}
                </div>
              )}
              {message.parts.map((part, i) => {
                if (part.type === "text") return <span key={i}>{part.text}</span>;
                // Obraz wygenerowany przez narzędzie generujObraz (model dostaje tylko tekst, obraz idzie do przeglądarki).
                if (part.type === `tool-${IMAGE_TOOL_NAME}`) {
                  const view = viewImageToolPart(part as Parameters<typeof viewImageToolPart>[0]);
                  if (view.kind === "running") {
                    return (
                      <span key={i} className={styles.waiting}>
                        Generuję obraz…
                      </span>
                    );
                  }
                  if (view.kind === "error") {
                    return (
                      <span key={i} className={styles.toolError} role="alert">
                        {view.message}
                      </span>
                    );
                  }
                  if (view.kind === "image") {
                    return (
                      <span key={i} className={styles.imageBlock}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- obraz z data URL, bez optymalizacji Next */}
                        <img className={styles.generatedImage} src={view.url} alt="Wygenerowany obraz" />
                        <a
                          className={styles.download}
                          href={view.url}
                          download={`obraz-${message.id.slice(0, 8)}.${extensionFor(view.mediaType)}`}
                        >
                          Pobierz
                        </a>
                        {view.modelId && (
                          <small className={styles.modelLine}>
                            model: {view.modelId}
                            {modelSourceLabel(view.modelSource)}
                          </small>
                        )}
                      </span>
                    );
                  }
                  return null;
                }
                if (part.type === "file" && isShowableImage(part)) {
                  return (
                    <span key={i} className={styles.imageBlock}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- obraz z data URL, bez optymalizacji Next */}
                      <img
                        className={generated ? styles.generatedImage : styles.thumb}
                        src={part.url}
                        alt={generated ? "Wygenerowany obraz" : part.filename ?? "Dodane zdjęcie"}
                      />
                      {generated && (
                        <a
                          className={styles.download}
                          href={part.url}
                          download={`obraz-${message.id.slice(0, 8)}.${extensionFor(part.mediaType)}`}
                        >
                          Pobierz
                        </a>
                      )}
                    </span>
                  );
                }
                return null;
              })}
              {message.role === "assistant" && message.metadata?.stoppedByUser === true && (
                <div className={styles.userStopped} role="status">
                  Przerwane przez użytkownika
                </div>
              )}
              {knowledgeSources.length > 0 && (
                <div className={styles.kbSources} aria-label="Źródła z bazy wiedzy">
                  <strong>Źródła z bazy wiedzy</strong>
                  <ul>
                    {knowledgeSources.map((source, i) => {
                      const id = `${message.id}:${i}`;
                      const open = openFragments.has(id);
                      return (
                        <li key={id} className={styles.kbItem}>
                          <div className={styles.kbHead}>
                            <span className={styles.kbTitle}>{source.title}</span>
                            <span className={styles.kbSimilarity}>podobieństwo {similarityPercent(source.similarity)}</span>
                            <button
                              type="button"
                              className={styles.kbToggle}
                              aria-expanded={open}
                              aria-controls={`fragment-${id}`}
                              onClick={() =>
                                setOpenFragments((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(id)) next.delete(id);
                                  else next.add(id);
                                  return next;
                                })
                              }
                            >
                              {open ? "Ukryj fragment" : "Pokaż fragment"}
                            </button>
                          </div>
                          {open && (
                            <blockquote id={`fragment-${id}`} className={styles.kbFragment}>
                              {source.text}
                            </blockquote>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              {stopped && (
                <div className={styles.stepLimit} role="status">
                  <strong>{stopReason ? STOP_MESSAGES[stopReason] : ""}</strong>
                  {findings.length > 0 ? (
                    <>
                      <span className={styles.findingsTitle}>Co udało się ustalić:</span>
                      <ul className={styles.findings}>
                        {findings.map((f, i) => (
                          <li key={i}>
                            <b>{f.narzedzie}:</b> {f.tekst}
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <span className={styles.findingsTitle}>Nie udało się jeszcze ustalić żadnych danych.</span>
                  )}
                </div>
              )}
              {stats && (
                <small className={styles.statsLine}>
                  Kroki: {stats.steps} · wywołania narzędzi: {stats.toolCalls} · czas: {formatSeconds(stats.ms)}
                </small>
              )}
              {(generated || answersPhoto) && modelId && (
                <small className={styles.modelLine}>
                  model: {modelId}
                  {generated && modelSourceLabel(message.metadata?.modelSource)}
                </small>
              )}
              {sources.length > 0 && (
                <div className={styles.sources}>
                  <strong>Źródła</strong>
                  <ul>
                    {sources.map((source) => (
                      <li key={source.url}>
                        <a href={source.url} target="_blank" rel="noopener noreferrer">
                          {source.title}
                        </a>
                      </li>
                    ))}
                  </ul>
                  {retrieved && <small>pobrano: {retrieved}</small>}
                </div>
              )}
            </div>
            {abortedBeforeReply && (
              <div className={styles.userStopped} role="status">
                Przerwane przez użytkownika
              </div>
            )}
            </Fragment>
          );
        })}

        {busy && (
          <div className={styles.typing} role="status">
            <span className={styles.dots} aria-hidden>
              <i />
              <i />
              <i />
            </span>
            Agent pisze…
            <button className={styles.stopButton} type="button" onClick={() => void stop()}>
              Stop
            </button>
          </div>
        )}
        {imageBusy && (
          <div className={styles.typing} role="status">
            <span className={styles.dots} aria-hidden>
              <i />
              <i />
              <i />
            </span>
            Generuję obraz…
          </div>
        )}

        {error && (
          <p className={styles.error} role="alert">
            {error.message}
          </p>
        )}
        {imageError && (
          <p className={styles.error} role="alert">
            {imageError}
          </p>
        )}
      </section>

      {/* Dolna część (zdjęcie do wysłania, błędy, pole wiadomości, podpowiedzi) przykleja się do dołu ekranu. */}
      <div className={styles.composer}>
      {attachment && (
        <div className={styles.attachment}>
          {/* eslint-disable-next-line @next/next/no-img-element -- podgląd z data URL */}
          <img className={styles.thumb} src={attachment.part.url} alt="Podgląd dodanego zdjęcia" />
          <span>{attachment.name}</span>
          <button className={styles.secondary} type="button" onClick={() => setAttachment(null)}>
            Usuń
          </button>
        </div>
      )}
      {attachError && (
        <p className={styles.error} role="alert">
          {attachError}
        </p>
      )}

      {memory !== "loading" && !messages.some((message) => message.role === "user") && (
        <div className={styles.suggestions} aria-label="Przykład do kliknięcia">
          <small>Przykład do kliknięcia:</small>
          <button className={`${styles.chip} ${styles.exampleChip}`} type="button" onClick={sendExample} disabled={busy || imageBusy}>
            {EXAMPLE_QUESTION}
          </button>
        </div>
      )}

      <form className={styles.form} onSubmit={handleSubmit}>
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={handlePickFile}
        />
        <input
          ref={messageInput}
          className={styles.input}
          type="text"
          name="message"
          placeholder="Napisz wiadomość lub opis obrazu..."
          aria-label="Wiadomość"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button
          className={styles.secondary}
          type="button"
          onClick={() => fileInput.current?.click()}
          disabled={busy || imageBusy}
        >
          Dodaj zdjęcie
        </button>
        <button className={styles.secondary} type="button" onClick={handleGenerate} disabled={!canGenerate}>
          {imageBusy ? "Generuję obraz…" : "Wygeneruj obraz"}
        </button>
        <button className={styles.button} type="submit" disabled={!canSend}>
          {busy ? "Czekaj…" : "Wyślij"}
        </button>
      </form>

      <div className={styles.suggestions} aria-label="Podpowiedzi opisów obrazu">
        <small>Podpowiedzi opisu obrazu:</small>
        {IMAGE_PROMPT_SUGGESTIONS.map((s) => (
          <button
            key={s.label}
            className={styles.chip}
            type="button"
            title={s.prompt}
            onClick={() => applySuggestion(s.prompt)}
            disabled={busy || imageBusy}
          >
            {s.label}
          </button>
        ))}
      </div>
      </div>
    </>
  );
}
