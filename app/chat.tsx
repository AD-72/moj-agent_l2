"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type FileUIPart } from "ai";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { stripOldFiles } from "@/lib/chat-history";
import type { ChatMessage } from "@/lib/chat-types";
import { detectImageType, isAllowedImageType, MAX_IMAGE_BYTES } from "@/lib/image-validation";
import { MAX_IMAGE_PROMPT_LENGTH } from "@/lib/request-guard";
import { collectSources, formatRetrieved } from "@/lib/sources";
import { usedToolLabels } from "@/lib/tool-labels";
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

// Sprawdza zdjęcie PRZED wysłaniem (serwer i tak sprawdza je jeszcze raz).
async function checkImageFile(file: File): Promise<string | null> {
  if (!isAllowedImageType(file.type)) return "Dozwolone formaty zdjęć: jpg, png, webp.";
  if (file.size > MAX_IMAGE_BYTES) return "Zdjęcie jest za duże (maksymalnie 4 MB).";
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (detectImageType(head) !== file.type) return "Zawartość pliku nie jest zdjęciem w wybranym formacie.";
  return null;
}

function isShowableImage(part: { mediaType: string; url: string }): boolean {
  return isAllowedImageType(part.mediaType) && part.url.startsWith(`data:${part.mediaType};base64,`);
}

export default function Chat() {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState("");
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);

  // Do serwera idzie historia rozmowy, ale tylko z najnowszym zdjęciem (starsze zamienione na adnotację).
  const transport = useMemo(
    () =>
      new DefaultChatTransport<ChatMessage>({
        api: "/api/chat",
        prepareSendMessagesRequest: ({ messages }) => ({ body: { messages: stripOldFiles(messages) } }),
      }),
    [],
  );

  const { messages, setMessages, sendMessage, status, error, clearError } = useChat<ChatMessage>({
    transport,
    onError: (e) => {
      // Sesja wygasła: odśwież stronę, serwer pokaże ekran hasła.
      if ((e as { statusCode?: number }).statusCode === 401) router.refresh();
    },
  });

  const busy = status === "submitted" || status === "streaming";
  // Podczas wywołania narzędzia (np. czasu) asystent nie ma jeszcze tekstu.
  const last = messages[messages.length - 1];
  const noTextYet =
    last?.role === "assistant" &&
    !last.parts.some((part) => part.type === "text" && part.text.length > 0);
  const thinking = status === "submitted" || (status === "streaming" && noTextYet);
  const canSend = (input.trim().length > 0 || attachment !== null) && !busy && !imageBusy;
  const canGenerate = input.trim().length > 0 && !busy && !imageBusy;

  async function handlePickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // pozwala wybrać ten sam plik ponownie
    if (!file) return;
    setAttachError(null);
    const problem = await checkImageFile(file);
    if (problem) {
      setAttachment(null);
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
    if ((!text && !attachment) || busy || imageBusy) return;
    clearError();
    setImageError(null);
    setAttachError(null);
    if (attachment) {
      void (text ? sendMessage({ text, files: [attachment.part] }) : sendMessage({ files: [attachment.part] }));
    } else {
      void sendMessage({ text });
    }
    setInput("");
    setAttachment(null);
  }

  async function handleGenerate() {
    const prompt = input.trim();
    if (!prompt || busy || imageBusy) return;
    if (prompt.length > MAX_IMAGE_PROMPT_LENGTH) {
      setImageError(`Opis obrazu jest za długi (maksymalnie ${MAX_IMAGE_PROMPT_LENGTH} znaków).`);
      return;
    }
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
        modelSource?: "api" | "requested";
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
        setImageError(body?.error?.message ?? `Nie udało się wygenerować obrazu (HTTP ${res.status}).`);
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
      setImageBusy(false);
    }
  }

  return (
    <>
      <section className={styles.chat} aria-label="Rozmowa" aria-live="polite">
        {messages.map((message, index) => {
          const sources = message.role === "assistant" ? collectSources(message.parts) : [];
          const retrieved = formatRetrieved(message.metadata?.retrievedAt);
          const tools = message.role === "assistant" ? usedToolLabels(message.parts) : [];
          const generated = message.role === "assistant" && message.metadata?.generated === true;
          // Odpowiedź na wiadomość ze zdjęciem: poprzednia wiadomość użytkownika ma część "file".
          const previous = messages[index - 1];
          const answersPhoto =
            message.role === "assistant" &&
            !generated &&
            previous?.role === "user" &&
            previous.parts.some((p) => p.type === "file");
          const modelId = message.metadata?.modelId;
          return (
            <div
              key={message.id}
              className={message.role === "user" ? styles.user : styles.assistant}
            >
              {tools.length > 0 && (
                <div className={styles.tools} aria-label="Użyte narzędzia">
                  {tools.map((label) => (
                    <span key={label} className={styles.tool}>
                      {label}
                    </span>
                  ))}
                </div>
              )}
              {message.parts.map((part, i) => {
                if (part.type === "text") return <span key={i}>{part.text}</span>;
                if (part.type === "file" && isShowableImage(part)) {
                  return (
                    // eslint-disable-next-line @next/next/no-img-element -- obraz z data URL, bez optymalizacji Next
                    <img
                      key={i}
                      className={generated ? styles.generatedImage : styles.thumb}
                      src={part.url}
                      alt={generated ? "Wygenerowany obraz" : part.filename ?? "Dodane zdjęcie"}
                    />
                  );
                }
                return null;
              })}
              {(generated || answersPhoto) && modelId && (
                <small className={styles.modelLine}>
                  model: {modelId}
                  {generated && message.metadata?.modelSource === "api" && " (z odpowiedzi API)"}
                  {generated &&
                    message.metadata?.modelSource === "requested" &&
                    " (zażądany; API obrazów nie podaje modelu w odpowiedzi)"}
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
          );
        })}

        {thinking && <p className={styles.waiting}>Chatbot myśli…</p>}
        {imageBusy && <p className={styles.waiting}>Generuję obraz…</p>}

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

      <form className={styles.form} onSubmit={handleSubmit}>
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={handlePickFile}
        />
        <input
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
          {imageBusy ? "Generuję…" : "Wygeneruj obraz"}
        </button>
        <button className={styles.button} type="submit" disabled={!canSend}>
          {busy ? "Czekaj…" : "Wyślij"}
        </button>
      </form>
    </>
  );
}
