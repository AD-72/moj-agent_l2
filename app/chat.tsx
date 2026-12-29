"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { normalizeConversationId, type ChatMessage } from "@/lib/chat-types";
import type { ImageToolOutput } from "@/lib/image-tool";
import {
  MAX_IMAGE_PROMPT_LENGTH,
  resolveClientImageType,
  validateClientImageFile,
} from "@/lib/image-validation";
import { extractKnowledgeSources } from "@/lib/knowledge-chunking";
import { buildGreetingText } from "@/lib/profile-shared";
import { collectSources, formatRetrieved } from "@/lib/sources";
import { extractToolSteps, summarizePartialToolOutputs } from "@/lib/tool-labels";
import { PRODUCT_EXAMPLE_QUESTION } from "./landing-page";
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

function extractReadableChatError(err: Error | undefined): string | null {
  const raw = err?.message?.trim();
  if (!raw) return null;
  if (raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string }; message?: string };
      if (parsed.error?.message?.trim()) return parsed.error.message.trim();
      if (parsed.message?.trim()) return parsed.message.trim();
    } catch {
      // zostawiamy surową treść błędu z serwera
    }
  }
  return raw;
}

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

interface ChatProps {
  initialConversationId?: string | null;
  initialMessages?: ChatMessage[];
  initialProfileName?: string | null;
  initialHasProfile?: boolean;
  dbWarning?: string | null;
  resetCounter?: number;
  draftPrompt?: { id: number; text: string } | null;
  onStatusMetaChange?: (meta: { busy: boolean; hasContent: boolean }) => void;
}

export default function Chat({
  initialConversationId = null,
  initialMessages = [],
  initialProfileName = null,
  initialHasProfile = false,
  dbWarning = null,
  resetCounter = 0,
  draftPrompt = null,
  onStatusMetaChange,
}: ChatProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const conversationIdRef = useRef<string | null>(initialConversationId);
  const lastResetRef = useRef(resetCounter);
  const lastDraftIdRef = useRef<number | null>(null);

  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    initialConversationId,
  );
  const [profileName, setProfileName] = useState<string | null>(initialProfileName);
  const [hasProfile, setHasProfile] = useState<boolean>(
    initialHasProfile || Boolean(initialProfileName),
  );
  const [input, setInput] = useState("");
  const [pendingImage, setPendingImage] = useState<PendingImage | null>(null);
  const [generatedImages, setGeneratedImages] = useState<GeneratedImageItem[]>([]);
  const [generatingImage, setGeneratingImage] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);
  const [expandedChunks, setExpandedChunks] = useState<Record<string, boolean>>({});

  const transport = useMemo(
    () =>
      new DefaultChatTransport<ChatMessage>({
        api: "/api/agent",
        body: { mode: "chat" },
        prepareSendMessagesRequest: ({ messages: outgoing, body }) => ({
          body: {
            ...body,
            mode: "chat",
            conversationId: conversationIdRef.current,
            messages: stripToolImageDataUrls(outgoing),
          },
        }),
      }),
    [],
  );

  // Wysyła historię rozmowy do wspólnego endpointu /api/agent (mode: "chat").
  const { messages, setMessages, sendMessage, stop, status, error, clearError } =
    useChat<ChatMessage>({
      messages: initialMessages,
      transport,
      onError: (e) => {
        // Sesja wygasła: przejdź na stronę logowania.
        if ((e as { statusCode?: number }).statusCode === 401) {
          window.location.replace("/login");
        }
      },
    });

  // Po pierwszej wiadomości serwer zwraca ID nowej rozmowy w metadata — zapisujemy je bez resetowania strumienia.
  // Gdy model zapisze imię narzędziem zapiszProfil, aktualizujemy od razu lokalne powitanie.
  useEffect(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const cid = normalizeConversationId(messages[i]?.metadata?.conversationId);
      if (cid) {
        if (conversationIdRef.current !== cid) {
          conversationIdRef.current = cid;
          setActiveConversationId(cid);
          if (typeof window !== "undefined") {
            window.history.replaceState(null, "", `/?c=${encodeURIComponent(cid)}`);
          }
        }
        break;
      }
    }

    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const msg = messages[i];
      if (!msg || msg.role !== "assistant") continue;
      for (const part of msg.parts) {
        if (
          part.type === "tool-zapiszProfil" &&
          (part.state === "output-available" || part.state === ("result" as string))
        ) {
          const out = part.output as
            | { ok?: boolean; profil?: { name?: string | null; preferences?: Record<string, string> } }
            | undefined;
          if (out?.ok && out.profil) {
            if (typeof out.profil.name !== "undefined") {
              setProfileName(out.profil.name ?? null);
            }
            const hasPrefs =
              Boolean(out.profil.name?.trim()) ||
              Object.keys(out.profil.preferences ?? {}).length > 0;
            if (hasPrefs) {
              setHasProfile(true);
            }
            return;
          }
        }
      }
    }
  }, [messages]);

  async function handleStop() {
    await stop();
    setMessages((prev) => {
      const lastMsg = prev[prev.length - 1];
      if (lastMsg?.role === "assistant") {
        return prev.map((m, idx) =>
          idx === prev.length - 1
            ? { ...m, metadata: { ...m.metadata, stoppedByUser: true } }
            : m,
        );
      }
      return [
        ...prev,
        {
          id: `stopped-${Date.now()}`,
          role: "assistant",
          parts: [],
          metadata: { stoppedByUser: true },
        },
      ];
    });
  }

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
        body: JSON.stringify({
          mode: "image",
          prompt,
          conversationId: conversationIdRef.current,
        }),
      });

      if (res.status === 401) {
        window.location.replace("/login");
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
        conversationId?: string | number | null;
        error?: { message?: string };
      } | null;

      if (!res.ok || !body?.ok || !body.image?.dataUrl) {
        setClientError(
          body?.error?.message ?? `Nie udało się wygenerować obrazu (HTTP ${res.status}).`,
        );
        return;
      }

      const nextConversationId = normalizeConversationId(body.conversationId);
      if (nextConversationId && conversationIdRef.current !== nextConversationId) {
        conversationIdRef.current = nextConversationId;
        setActiveConversationId(nextConversationId);
        if (typeof window !== "undefined") {
          window.history.replaceState(null, "", `/?c=${encodeURIComponent(nextConversationId)}`);
        }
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

  function handleNewConversation() {
    if (busy) return;
    clearError();
    setClientError(null);
    conversationIdRef.current = null;
    setActiveConversationId(null);
    setMessages([]);
    setGeneratedImages([]);
    setPendingImage(null);
    setExpandedChunks({});
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", "/?c=new");
    }
    textInputRef.current?.focus();
  }

  useEffect(() => {
    onStatusMetaChange?.({
      busy,
      hasContent: messages.length > 0 || generatedImages.length > 0,
    });
  }, [busy, messages.length, generatedImages.length, onStatusMetaChange]);

  useEffect(() => {
    if (resetCounter > 0 && resetCounter !== lastResetRef.current) {
      lastResetRef.current = resetCounter;
      handleNewConversation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetCounter]);

  useEffect(() => {
    if (draftPrompt && draftPrompt.id !== lastDraftIdRef.current) {
      lastDraftIdRef.current = draftPrompt.id;
      setClientError(null);
      setInput(draftPrompt.text);
      textInputRef.current?.focus();
    }
  }, [draftPrompt]);

  const combinedError = clientError ?? extractReadableChatError(error);

  return (
    <>
      <div className={styles.chatTopBar}>
        <div>
          <h1 className={styles.topBarTitle}>Czat z agentem</h1>
          <p className={styles.topBarSub}>Wyceny, baza wiedzy ze źródłami, ferie i notatki biura</p>
        </div>
        <span className={styles.statusPill}>
          {activeConversationId !== null ? "Zapisana w bazie" : "Nowa rozmowa"}
        </span>
      </div>
      {dbWarning && <p className={styles.warningBanner}>{dbWarning}</p>}
      <section className={styles.chat} aria-label="Rozmowa" aria-live="polite">
        {messages.length === 0 && generatedImages.length === 0 && !thinking && !generatingImage && (
          <div className={styles.greetingWrap}>
            <div className={styles.assistant}>{buildGreetingText(profileName, hasProfile)}</div>
            <p className={styles.emptyState}>
              Zadaj pytanie o zajęcia, ceny, ferie, pogodę, wyślij zdjęcie albo wygeneruj grafikę w
              stylu Pracowni.
            </p>
            <button
              type="button"
              className={styles.examplePromptCard}
              disabled={busy}
              onClick={() => {
                clearError();
                setClientError(null);
                sendMessage({ text: PRODUCT_EXAMPLE_QUESTION });
              }}
            >
              <span className={styles.examplePromptLabel}>Wypróbuj gotowy przykład</span>
              <span className={styles.examplePromptText}>{PRODUCT_EXAMPLE_QUESTION}</span>
              <span className={styles.examplePromptAction}>Kliknij, aby wysłać →</span>
            </button>
          </div>
        )}
        {messages.map((message, index) => {
          const sources = message.role === "assistant" ? collectSources(message.parts) : [];
          const knowledgeSources =
            message.role === "assistant"
              ? extractKnowledgeSources(
                  message.parts as ReadonlyArray<{ type: string; state?: string; output?: unknown }>,
                )
              : [];
          const retrieved = formatRetrieved(message.metadata?.retrievedAt);
          const toolSteps = message.role === "assistant" ? extractToolSteps(message.parts) : [];
          const hasAssistantText =
            message.role === "assistant" &&
            message.parts.some((p) => p.type === "text" && p.text.trim().length > 0);
          const partialFindings =
            message.role === "assistant" && !hasAssistantText
              ? summarizePartialToolOutputs(
                  message.parts as ReadonlyArray<{ type: string; state?: string; output?: unknown }>,
                )
              : [];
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
                {toolSteps.length > 0 && (
                  <div className={styles.stepsChain} aria-label="Kolejność kroków narzędzi">
                    {toolSteps.map((item, idx) => (
                      <Fragment key={`${item.step}-${item.name}`}>
                        {idx > 0 && (
                          <span className={styles.stepArrow} aria-hidden="true">
                            →
                          </span>
                        )}
                        <span className={styles.tool}>
                          {item.step}. {item.label}
                        </span>
                      </Fragment>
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
                {message.role === "assistant" &&
                  (message.metadata?.stopReason === "step_limit" ||
                    message.metadata?.stopReason === "tool_limit") && (
                    <div className={styles.limitNotice}>
                      <p className={styles.stepLimit}>
                        {message.metadata.stopReason === "tool_limit"
                          ? "Zatrzymałem się po limicie 16 wywołań narzędzi."
                          : `Zatrzymałem się po ${message.metadata.maxSteps ?? 6} krokach.`}
                      </p>
                      {!hasAssistantText && partialFindings.length > 0 && (
                        <ul className={styles.partialList}>
                          {partialFindings.map((line, idx) => (
                            <li key={idx}>{line}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                {message.role === "assistant" && message.metadata?.stoppedByUser && (
                  <p className={styles.stoppedNotice}>Przerwane przez użytkownika.</p>
                )}
                {repliedToImage && modelId && (
                  <div className={styles.modelRow}>
                    <small className={styles.modelTag}>model: {modelId}</small>
                  </div>
                )}
                {knowledgeSources.length > 0 && (
                  <div className={styles.kbSources}>
                    <strong>Źródła z bazy wiedzy</strong>
                    <ul className={styles.kbSourceList}>
                      {knowledgeSources.map((chunk) => {
                        const toggleKey = `${message.id}-${chunk.id}`;
                        const isOpen = Boolean(expandedChunks[toggleKey]);
                        return (
                          <li key={toggleKey} className={styles.kbSourceItem}>
                            <div className={styles.kbSourceHeader}>
                              <span className={styles.kbSourceTitle}>📎 {chunk.title}</span>
                              <span className={styles.kbSimilarity}>
                                {chunk.similarityPercent}% podobieństwa
                              </span>
                              <button
                                type="button"
                                className={styles.kbToggleBtn}
                                onClick={() =>
                                  setExpandedChunks((prev) => ({
                                    ...prev,
                                    [toggleKey]: !prev[toggleKey],
                                  }))
                                }
                              >
                                {isOpen ? "Ukryj fragment" : "Pokaż fragment"}
                              </button>
                            </div>
                            {isOpen && (
                              <blockquote className={styles.chunkExcerpt}>
                                {chunk.content}
                              </blockquote>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
                {sources.length > 0 && (
                  <div className={styles.sources}>
                    <strong>Źródła</strong>
                    <div className={styles.sourcePills}>
                      {sources.map((source) => (
                        <a
                          key={source.url}
                          href={source.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={styles.sourcePill}
                        >
                          {source.title}
                        </a>
                      ))}
                    </div>
                    {retrieved && <small className={styles.sourceTime}>pobrano: {retrieved}</small>}
                  </div>
                )}
                {message.role === "assistant" && message.metadata?.stepCount !== undefined && (
                  <div className={styles.metricsRow}>
                    <small className={styles.metricsText}>
                      Kroki: {message.metadata.stepCount} · Wywołania narzędzi:{" "}
                      {message.metadata.toolCallCount ?? 0} · Czas:{" "}
                      {((message.metadata.durationMs ?? 0) / 1000).toFixed(1)} s
                    </small>
                  </div>
                )}
              </div>
            </Fragment>
          );
        })}

        {renderGeneratedSlot(messages.length)}

        {thinking && (
          <div className={styles.typingIndicator} aria-live="polite">
            <span className={styles.typingDots} aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <span>Agent pisze…</span>
          </div>
        )}
        {generatingImage && (
          <div className={styles.typingIndicator} aria-live="polite">
            <span className={styles.typingDots} aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <span>Generuję obraz…</span>
          </div>
        )}

        {combinedError && (
          <p className={styles.error} role="alert">
            {combinedError}
          </p>
        )}
      </section>

      <div className={styles.composer}>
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
          <div className={styles.formActions}>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
            >
              Dodaj zdjęcie
            </button>
            <button className={styles.button} type="submit" disabled={!canSend}>
              {chatBusy ? "Czekaj…" : "Wyślij"}
            </button>
            {chatBusy && (
              <button type="button" className={styles.stopButton} onClick={handleStop}>
                Stop
              </button>
            )}
            <button
              type="button"
              className={styles.secondary}
              onClick={handleGenerateImage}
              disabled={!canGenerateImage}
            >
              {generatingImage ? "Generuję…" : "Wygeneruj obraz"}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
