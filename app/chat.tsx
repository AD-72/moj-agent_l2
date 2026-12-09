"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/chat-types";
import type { ImageToolOutput } from "@/lib/image-tool";
import {
  MAX_IMAGE_PROMPT_LENGTH,
  resolveClientImageType,
  validateClientImageFile,
} from "@/lib/image-validation";
import { collectSources, formatRetrieved } from "@/lib/sources";
import { usedToolLabels } from "@/lib/tool-labels";
import styles from "./page.module.css";

type PendingImage = {
  dataUrl: string;
  mediaType: string;
  filename: string;
};

type GeneratedImageItem = {
  id: string;
  afterMessageCount: number;
  prompt: string;
  dataUrl: string;
  mediaType: string;
  modelId: string;
  brandStyle?: string;
};

const IMAGE_SUGGESTIONS = [
  "Minimalistyczny plakat na korepetycje z matematyki i informatyki, styl zeszytu, ciepłe kolory",
  "Nowoczesna grafika zapraszająca na kurs przygotowujący do egzaminu ósmoklasisty i matury",
  "Ilustracja na post o olimpiadzie informatycznej: otwarte okno z kodem i geometrią, styl flat",
] as const;

function extensionForMediaType(mediaType: string): string {
  if (mediaType === "image/jpeg") return "jpg";
  if (mediaType === "image/webp") return "webp";
  return "png";
}

function stripToolImageDataUrls(outgoing: ChatMessage[]) {
  return outgoing.map((msg) => ({
    ...msg,
    parts: msg.parts.map((part) => {
      if (part.type === "tool-wygenerujObraz" && "output" in part && part.output) {
        const out = part.output as ImageToolOutput;
        if (out.ok && out.dataUrl) {
          const rest = { ...out };
          delete rest.dataUrl;
          return { ...part, output: rest };
        }
      }
      return part;
    }),
  }));
}

export default function Chat() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);

  const [input, setInput] = useState("");
  const [pendingImage, setPendingImage] = useState<PendingImage | null>(null);
  const [generatedImages, setGeneratedImages] = useState<GeneratedImageItem[]>([]);
  const [generatingImage, setGeneratingImage] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport<ChatMessage>({
        api: "/api/agent",
        body: { mode: "chat" },
        prepareSendMessagesRequest: ({ messages: outgoing, body }) => ({
          body: {
            ...body,
            mode: "chat",
            messages: stripToolImageDataUrls(outgoing),
          },
        }),
      }),
    [],
  );

  // Wysyła historię rozmowy do wspólnego endpointu /api/agent (mode: "chat").
  const { messages, sendMessage, status, error, clearError } = useChat<ChatMessage>({
    transport,
    onError: (e) => {
      // Sesja wygasła: odśwież stronę, serwer pokaże ekran hasła.
      if ((e as { statusCode?: number }).statusCode === 401) router.refresh();
    },
  });

  const chatBusy = status === "submitted" || status === "streaming";
  const busy = chatBusy || generatingImage;

  const last = messages[messages.length - 1];
  const hasVisibleOutput =
    last?.role === "assistant" &&
    last.parts.some(
      (part) =>
        (part.type === "text" && part.text.length > 0) || part.type === "tool-wygenerujObraz",
    );
  const thinking = status === "submitted" || (status === "streaming" && !hasVisibleOutput);

  const canSend = (input.trim().length > 0 || pendingImage !== null) && !busy;
  const canGenerateImage = input.trim().length > 0 && !busy;

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    clearError();
    const validationError = validateClientImageFile(file);
    if (validationError) {
      setClientError(validationError);
      setPendingImage(null);
      return;
    }

    const mediaType = resolveClientImageType(file) ?? "image/png";
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        setClientError("Nie udało się odczytać wybranego zdjęcia.");
        return;
      }
      setClientError(null);
      setPendingImage({
        dataUrl: reader.result,
        mediaType,
        filename: file.name,
      });
    };
    reader.onerror = () => {
      setClientError("Nie udało się odczytać wybranego zdjęcia.");
    };
    reader.readAsDataURL(file);
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const text = input.trim();
    if (!text && !pendingImage) return;

    clearError();
    setClientError(null);

    if (pendingImage) {
      sendMessage({
        text: text || "Co widzisz na tym zdjęciu?",
        files: [
          {
            type: "file",
            mediaType: pendingImage.mediaType,
            filename: pendingImage.filename,
            url: pendingImage.dataUrl,
          },
        ],
      });
      setPendingImage(null);
    } else {
      sendMessage({ text });
    }
    setInput("");
  }

  async function handleGenerateImage() {
    if (busy) return;
    const prompt = input.trim();
    clearError();
    setClientError(null);

    if (!prompt) {
      setClientError("Wpisz opis obrazu, który chcesz wygenerować.");
      return;
    }
    if (prompt.length > MAX_IMAGE_PROMPT_LENGTH) {
      setClientError(
        `Opis obrazu jest za długi (${prompt.length}/${MAX_IMAGE_PROMPT_LENGTH} znaków).`,
      );
      return;
    }

    const afterMessageCount = messages.length;
    setGeneratingImage(true);
    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "image", prompt }),
      });

      if (res.status === 401) {
        router.refresh();
        return;
      }

      let data: unknown = null;
      try {
        data = await res.json();
      } catch {
        // odpowiedź nie jest JSON-em
      }

      const body = data as {
        ok?: boolean;
        image?: { dataUrl?: string; mediaType?: string };
        modelId?: string;
        brandStyle?: string;
        error?: { message?: string };
      } | null;

      if (!res.ok || !body?.ok || !body.image?.dataUrl) {
        setClientError(
          body?.error?.message ?? `Nie udało się wygenerować obrazu (HTTP ${res.status}).`,
        );
        return;
      }

      setGeneratedImages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${prev.length}`,
          afterMessageCount,
          prompt,
          dataUrl: body.image!.dataUrl!,
          mediaType: body.image!.mediaType || "image/png",
          modelId: body.modelId || "nieznany",
          brandStyle: body.brandStyle,
        },
      ]);
      setInput("");
    } catch {
      setClientError("Brak połączenia z serwerem podczas generowania obrazu.");
    } finally {
      setGeneratingImage(false);
    }
  }

  function renderGeneratedSlot(slotIndex: number) {
    return generatedImages
      .filter((item) => item.afterMessageCount === slotIndex)
      .map((item) => (
        <Fragment key={item.id}>
          <div className={styles.user}>{item.prompt}</div>
          <div className={styles.assistant}>
            <img src={item.dataUrl} alt={item.prompt} className={styles.generatedImage} />
            <div className={styles.imageMetaRow}>
              <a
                href={item.dataUrl}
                download={`obraz-${item.id}.${extensionForMediaType(item.mediaType)}`}
                className={styles.downloadLink}
              >
                Pobierz
              </a>
              <small className={styles.modelTag}>
                model: {item.modelId}
                {item.brandStyle ? ` · styl: ${item.brandStyle}` : ""}
              </small>
            </div>
          </div>
        </Fragment>
      ));
  }

  const combinedError = clientError ?? error?.message ?? null;

  return (
    <>
      <section className={styles.chat} aria-label="Rozmowa" aria-live="polite">
        {messages.map((message, index) => {
          const sources = message.role === "assistant" ? collectSources(message.parts) : [];
          const retrieved = formatRetrieved(message.metadata?.retrievedAt);
          const tools = message.role === "assistant" ? usedToolLabels(message.parts) : [];
          const previousMessage = index > 0 ? messages[index - 1] : null;
          const repliedToImage =
            message.role === "assistant" &&
            previousMessage?.role === "user" &&
            previousMessage.parts.some((p) => p.type === "file");
          const modelId = message.metadata?.modelId;

          return (
            <Fragment key={message.id}>
              {renderGeneratedSlot(index)}
              <div className={message.role === "user" ? styles.user : styles.assistant}>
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
                  if (part.type === "text") {
                    return <span key={i}>{part.text}</span>;
                  }
                  if (
                    part.type === "file" &&
                    typeof part.mediaType === "string" &&
                    part.mediaType.startsWith("image/")
                  ) {
                    return (
                      <img
                        key={i}
                        src={part.url}
                        alt={part.filename ?? "Załączone zdjęcie"}
                        className={styles.thumb}
                      />
                    );
                  }
                  if (part.type === "tool-wygenerujObraz") {
                    const toolPart = part as {
                      state?: string;
                      output?: ImageToolOutput;
                      errorText?: string;
                    };
                    if (toolPart.state === "input-streaming" || toolPart.state === "input-available") {
                      return (
                        <p key={i} className={styles.waiting}>
                          Generuję obraz…
                        </p>
                      );
                    }
                    if (toolPart.state === "output-error") {
                      return (
                        <p key={i} className={styles.error}>
                          {toolPart.errorText || "Nie udało się wygenerować obrazu."}
                        </p>
                      );
                    }
                    if (toolPart.state === "output-available" && toolPart.output) {
                      const out = toolPart.output;
                      if (!out.ok) {
                        return (
                          <p key={i} className={styles.error}>
                            {out.blad}
                          </p>
                        );
                      }
                      if (out.dataUrl) {
                        return (
                          <div key={i} className={styles.toolImageBlock}>
                            <img
                              src={out.dataUrl}
                              alt={out.prompt}
                              className={styles.generatedImage}
                            />
                            <div className={styles.imageMetaRow}>
                              <a
                                href={out.dataUrl}
                                download={`obraz-${message.id}-${i}.${extensionForMediaType(out.mediaType)}`}
                                className={styles.downloadLink}
                              >
                                Pobierz
                              </a>
                              <small className={styles.modelTag}>
                                model: {out.modelId} · styl: {out.brandStyle}
                              </small>
                            </div>
                          </div>
                        );
                      }
                    }
                  }
                  return null;
                })}
                {message.role === "assistant" && message.metadata?.stoppedAtStepLimit && (
                  <p className={styles.stepLimit}>Przerwałem po 5 krokach.</p>
                )}
                {repliedToImage && modelId && (
                  <div className={styles.modelRow}>
                    <small className={styles.modelTag}>model: {modelId}</small>
                  </div>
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
            </Fragment>
          );
        })}

        {renderGeneratedSlot(messages.length)}

        {thinking && <p className={styles.waiting}>Chatbot myśli…</p>}
        {generatingImage && <p className={styles.waiting}>Generuję obraz…</p>}

        {combinedError && (
          <p className={styles.error} role="alert">
            {combinedError}
          </p>
        )}
      </section>

      {pendingImage && (
        <div className={styles.attachmentPreview}>
          <img
            src={pendingImage.dataUrl}
            alt={pendingImage.filename}
            className={styles.previewThumb}
          />
          <span className={styles.attachmentName}>{pendingImage.filename}</span>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => setPendingImage(null)}
            disabled={busy}
          >
            Usuń
          </button>
        </div>
      )}

      <form className={styles.form} onSubmit={handleSubmit}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={handleFileChange}
        />
        <button
          type="button"
          className={styles.secondary}
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
        >
          Dodaj zdjęcie
        </button>
        <input
          ref={textInputRef}
          className={styles.input}
          type="text"
          name="message"
          placeholder="Napisz wiadomość albo opis obrazu..."
          aria-label="Wiadomość"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (clientError) setClientError(null);
          }}
        />
        <button className={styles.button} type="submit" disabled={!canSend}>
          {chatBusy ? "Czekaj…" : "Wyślij"}
        </button>
        <button
          type="button"
          className={styles.secondary}
          onClick={handleGenerateImage}
          disabled={!canGenerateImage}
        >
          {generatingImage ? "Generuję…" : "Wygeneruj obraz"}
        </button>
      </form>

      <div className={styles.suggestions} aria-label="Podpowiedzi opisów obrazu">
        <span className={styles.suggestionsLabel}>Podpowiedzi obrazu:</span>
        {IMAGE_SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            className={styles.suggestionBtn}
            disabled={busy}
            onClick={() => {
              setClientError(null);
              setInput(suggestion);
              textInputRef.current?.focus();
            }}
          >
            {suggestion}
          </button>
        ))}
      </div>
    </>
  );
}
