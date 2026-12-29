"use client";

import { useCallback, useState } from "react";
import type { ChatMessage } from "@/lib/chat-types";
import type { UserDisplayInfo } from "@/lib/user-display";
import Analyzer from "./analyzer";
import AppShell from "./app-shell";
import Chat from "./chat";
import styles from "./page.module.css";

type Mode = "chat" | "analysis";

interface WorkspaceProps {
  userEmail?: string | null;
  userDisplay?: UserDisplayInfo | null;
  chatKey?: string;
  initialConversationId?: string | null;
  initialMessages?: ChatMessage[];
  initialProfileName?: string | null;
  initialHasProfile?: boolean;
  initialTab?: Mode;
  dbWarning?: string | null;
}

export default function Workspace({
  userEmail = null,
  userDisplay = null,
  chatKey = "empty",
  initialConversationId = null,
  initialMessages = [],
  initialProfileName = null,
  initialHasProfile = false,
  initialTab = "chat",
  dbWarning = null,
}: WorkspaceProps) {
  const [mode, setMode] = useState<Mode>(initialTab);
  const [resetCounter, setResetCounter] = useState(0);
  const [draftPrompt, setDraftPrompt] = useState<{ id: number; text: string } | null>(null);
  const [chatMeta, setChatMeta] = useState({
    busy: false,
    hasContent: initialMessages.length > 0,
  });

  const handleStatusMetaChange = useCallback(
    (meta: { busy: boolean; hasContent: boolean }) => {
      setChatMeta((prev) =>
        prev.busy === meta.busy && prev.hasContent === meta.hasContent ? prev : meta,
      );
    },
    [],
  );

  function handleNewConversation() {
    setMode("chat");
    setResetCounter((c) => c + 1);
  }

  function handlePickPrompt(prompt: string) {
    setMode("chat");
    setDraftPrompt({ id: Date.now(), text: prompt });
  }

  return (
    <AppShell
      userEmail={userEmail}
      userDisplay={userDisplay}
      activeHomeMode={mode}
      onSelectHomeMode={setMode}
      onNewConversation={handleNewConversation}
      newConversationDisabled={mode === "chat" && (chatMeta.busy || !chatMeta.hasContent)}
      onPickPrompt={handlePickPrompt}
      quickPromptsDisabled={chatMeta.busy}
    >
      {/* Oba tryby zostają zamontowane, żeby przełączanie w panelu bocznym nie kasowało rozmowy ani wyniku. */}
      <div className={styles.panel} hidden={mode !== "chat"}>
        <Chat
          key={chatKey}
          initialConversationId={initialConversationId}
          initialMessages={initialMessages}
          initialProfileName={initialProfileName}
          initialHasProfile={initialHasProfile}
          dbWarning={dbWarning}
          resetCounter={resetCounter}
          draftPrompt={draftPrompt}
          onStatusMetaChange={handleStatusMetaChange}
        />
      </div>
      <div className={styles.panel} hidden={mode !== "analysis"}>
        <div className={styles.chatTopBar}>
          <div>
            <h1 className={styles.topBarTitle}>Analiza wiadomości</h1>
            <p className={styles.topBarSub}>Kategoria, priorytet i szkic odpowiedzi w ustalonych polach</p>
          </div>
        </div>
        <Analyzer />
      </div>
    </AppShell>
  );
}
