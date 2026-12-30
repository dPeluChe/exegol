import {
  type AgentMessage,
  acceptsFollowUps,
  type ChatPage,
  type OlderChatPage,
  type SpeechFeedback,
} from "@exegol/shared";
import { cn } from "@exegol/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, SendHorizontal } from "lucide-react";
import { Fragment, memo, useMemo, useState } from "react";
import { useSeesCommander } from "../../../hooks/use-commander-unread";
import { useCommanderVoice } from "../../../hooks/use-commander-voice";
import { useMountEffect } from "../../../hooks/use-mount-effect";
import { useNameLinks } from "../../../hooks/use-name-links";
import { useVoiceFeedback } from "../../../hooks/use-voice-feedback";
import { isClaudeQuestion } from "../../../lib/claude-question";
import { hasClipboardImage } from "../../../lib/clipboard-image";
import { firstUnreadId } from "../../../lib/commander-unread";
import { answersPrompt } from "../../../lib/dictation/target";
import { fileDragToPaste, finderFilesToPaste, hasFileDragData } from "../../../lib/file-drag";
import {
  appendChatPage,
  type ChatHistory,
  chatSummary,
  chatTime,
  mergeChat,
  prependChatPage,
  type SessionBubble,
  sameBubble,
  toolsLine,
} from "../../../lib/session-chat";
import { speakReply } from "../../../lib/speech/player";
import { useLiveReplies } from "../../../lib/speech/use-live-replies";
import { trpcInvoke, trpcMutate } from "../../../lib/trpc-client";
import { type AgentState, useAgentStore } from "../../../stores/agents";
import { DEFAULT_CHAT_FONT, useAppStore } from "../../../stores/app";
import { setChatDraft, useChatDraftStore } from "../../../stores/chat-drafts";
import { toastError } from "../../../stores/toasts";
import { AgentQuestion, useScreenDialog, useScreenGate } from "../../agents/AgentQuestion";
import { AgentIcon } from "../../common/AgentIcon";
import { DictationWidget } from "../../layout/StatusBarDictation";
import { FollowUpList, useFollowUps } from "../../terminal/FollowUpControl";
import { DELIVERY, peerName, useAgentMessages } from "./AgentMessages";
import { ChatMarkdown, ChatNames } from "./ChatMarkdown";
import { MentionMenu, useMentions } from "./ChatMentions";
import { ChatWorking } from "./ChatWorking";
import { CopyReply } from "./CopyReply";
import { RateReading } from "./RateReading";
import { SpeakButton } from "./SpeakButton";

const FALLBACK_POLL_MS = 15_000;
const NO_TURNS: ChatHistory["turns"] = [];
const NO_MESSAGES: AgentMessage[] = [];
const SHOWN_STEP = 100;

function useChat(agentId: string) {
  const queryClient = useQueryClient();
  const queryKey = ["chatTurns", agentId];
  useMountEffect(() =>
    window.api.onChatUpdated((event) => {
      if (event.agentId !== agentId) return;
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ["messages", "agent", agentId] });
    }),
  );
  const chat = useQuery({
    queryKey,
    queryFn: async () => {
      const cursor = queryClient.getQueryData<ChatHistory>(queryKey)?.cursor ?? undefined;
      const page = await trpcInvoke<ChatPage>("agents.chatTurns", { agentId, cursor });
      // Read after the wait: older turns may have landed meanwhile
      return appendChatPage(queryClient.getQueryData<ChatHistory>(queryKey), page);
    },
    refetchInterval: FALLBACK_POLL_MS,
  }).data;
  const older = useMutation({
    mutationFn: (before: string) =>
      trpcInvoke<OlderChatPage>("agents.chatOlder", { agentId, before }),
    onSuccess: (page, before) =>
      queryClient.setQueryData<ChatHistory>(
        queryKey,
        (held) => held && prependChatPage(held, page, before),
      ),
    onError: toastError("Could not load earlier messages"),
  });
  return { chat, older };
}

function PeerBubble({ message, agentId }: { message: AgentMessage; agentId: string }) {
  const incoming = message.toAgentId === agentId;
  const peer = useAgentStore((s) =>
    peerName(s.agents, incoming ? message.fromAgentId : message.toAgentId),
  );
  const delivery = message.deliveryState ? DELIVERY[message.deliveryState] : null;
  return (
    <div className="rounded-lg border border-border px-2.5 py-1.5">
      <p className="flex gap-1 text-[10px] text-text-muted">
        {incoming ? `From ${peer}` : `To ${peer}`}
        {delivery && <span className={cn("ml-auto", delivery.tone)}>{delivery.label}</span>}
      </p>
      <div className="text-xs text-text-secondary">
        <ChatMarkdown text={message.content} agentId={agentId} />
      </div>
    </div>
  );
}

interface BubbleProps {
  bubble: SessionBubble;
  agentId: string;
  cliType: string;
  formatted: boolean;
  /** Speaker button and whether a voice is installed; absent, no button */
  voiceReady?: boolean;
  feedback?: SpeechFeedback;
}

function BubbleBody({ bubble, agentId, cliType, formatted, voiceReady, feedback }: BubbleProps) {
  if (bubble.kind === "tools") {
    return <p className="truncate pl-6 text-[10px] text-text-muted">{toolsLine(bubble.names)}</p>;
  }
  if (bubble.kind === "peer") return <PeerBubble message={bubble.message} agentId={agentId} />;
  const time = bubble.at !== null ? chatTime(bubble.at) : null;
  if (bubble.role === "user") {
    return (
      <div className="flex max-w-[85%] flex-col items-end gap-0.5 self-end">
        <p className="whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-accent/20 px-3 py-1.5 text-xs text-text-primary">
          {bubble.text}
        </p>
        {time && <span className="pr-1 text-[9px] text-text-muted">{time}</span>}
      </div>
    );
  }
  return (
    <div className="flex min-w-0 gap-2">
      <span className="mt-1 shrink-0">
        <AgentIcon provider={cliType} size={16} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="rounded-2xl rounded-tl-sm bg-bg-tertiary px-3 py-2 text-xs text-text-secondary">
          {formatted ? (
            <ChatMarkdown text={bubble.text} agentId={agentId} />
          ) : (
            <p className="whitespace-pre-wrap break-words font-mono text-[11px]">{bubble.text}</p>
          )}
        </div>
        <div className="flex items-center gap-1 pl-1">
          {time && <span className="text-[9px] text-text-muted">{time}</span>}
          <CopyReply text={bubble.text} />
          {voiceReady !== undefined && (
            <SpeakButton
              turnId={bubble.id}
              text={bubble.text}
              agentId={agentId}
              ready={voiceReady}
            />
          )}
          {voiceReady && (
            <RateReading turnId={bubble.id} text={bubble.text} agentId={agentId} saved={feedback} />
          )}
        </div>
      </div>
    </div>
  );
}

// By content: mergeChat builds new bubbles on every push, and one push adds one bubble to a
// 200-turn list
const Bubble = memo(
  BubbleBody,
  (a, b) =>
    a.agentId === b.agentId &&
    a.cliType === b.cliType &&
    a.formatted === b.formatted &&
    a.voiceReady === b.voiceReady &&
    a.feedback === b.feedback &&
    sameBubble(a.bubble, b.bubble),
);

interface InputProps {
  agent: AgentState;
  /** Absent in a floating window: no terminal to switch to there */
  onTerminal?: () => void;
  dictation: boolean;
  /** The Commander's chat: `@` offers project and session names */
  mentions: boolean;
}

function ChatInput({ agent, onTerminal, dictation, mentions }: InputProps) {
  const draft = useChatDraftStore((s) => s.drafts[agent.id] ?? "");
  const setDraft = (text: string) => setChatDraft(agent.id, text);
  const accepts = acceptsFollowUps(agent);
  const dialog = useScreenDialog(agent.id, accepts);
  const attention = useAgentStore((s) => s.attentionItems[agent.id]);
  const claudeAsks = isClaudeQuestion(attention, agent);
  const gate = useScreenGate(agent.id, accepts && !dialog);
  const asks = answersPrompt({
    status: agent.status,
    dialogOnScreen: !!dialog || gate,
    awaitingAnswer: claudeAsks,
  });
  const atPrompt = agent.status === "waiting_input" || agent.status === "idle";
  const queued = useFollowUps(agent.id, accepts);
  const mention = useMentions({
    enabled: mentions,
    ownProjectId: agent.projectId,
    draft,
    setDraft,
  });

  // From the store: a saved image lands after renders that may have changed the draft
  const attach = (text: string) => {
    const now = useChatDraftStore.getState().drafts[agent.id] ?? "";
    setDraft(`${now}${now && !now.endsWith(" ") ? " " : ""}${text}`);
  };
  const attachClipboardImage = async () => {
    try {
      const path = await window.api.terminal.saveClipboardImage();
      if (path) attach(`${path} `);
    } catch (err) {
      toastError("Could not paste the image")(err);
    }
  };
  const [dropping, setDropping] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: (text: string) =>
      trpcMutate<{ delivered: boolean }>("agents.queueFollowUp", { id: agent.id, text }),
    onSuccess: (result, text) => {
      setDraft("");
      setTyped(result.delivered ? text : null);
    },
    onError: toastError("Could not send"),
  });
  const submit = () => {
    const text = draft.trim();
    if (text && !send.isPending) send.mutate(text);
  };

  if (!accepts) {
    return onTerminal ? (
      <button
        type="button"
        onClick={onTerminal}
        className="border-t border-border p-2 text-left text-[11px] text-accent hover:underline"
      >
        The CLI exited: continue in the terminal
      </button>
    ) : (
      <p className="border-t border-border p-2 text-[11px] text-text-muted">The CLI exited.</p>
    );
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a drop target, the input inside takes the keyboard
    <div
      className={cn("flex flex-col gap-1.5 border-t border-border p-2", dropping && "bg-accent/10")}
      onDragOver={(e) => {
        if (!hasFileDragData(e)) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(e) => {
        setDropping(false);
        const text = fileDragToPaste(e);
        if (!text) return;
        e.preventDefault();
        attach(text);
      }}
    >
      {dialog ? (
        <AgentQuestion agentId={agent.id} enabled={accepts} />
      ) : (
        (claudeAsks || gate) &&
        (onTerminal ? (
          <button
            type="button"
            onClick={onTerminal}
            className="self-start text-[11px] text-accent hover:underline"
          >
            Answer in the terminal
          </button>
        ) : (
          <p className="text-[11px] text-text-muted">It asks a question: answer in its terminal.</p>
        ))
      )}
      {queued.length > 0 && <FollowUpList agentId={agent.id} items={queued} />}
      {typed && (
        <p className="truncate text-[10px] text-text-muted">Typed in the terminal: {typed}</p>
      )}
      <div className="relative flex items-end gap-1.5">
        <MentionMenu options={mention.options} active={mention.active} onPick={mention.pick} />
        <textarea
          ref={mention.inputRef}
          data-chat-input
          value={draft}
          disabled={asks}
          onChange={(e) => {
            setDraft(e.target.value);
            setTyped(null);
            mention.track();
          }}
          onSelect={mention.track}
          onPaste={(e) => {
            const files = finderFilesToPaste(e.clipboardData);
            if (!files && !hasClipboardImage(e.clipboardData)) return;
            e.preventDefault();
            if (files) attach(files);
            else void attachClipboardImage();
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || mention.onKeyDown(e)) return;
            if (e.key !== "Enter" || e.shiftKey) return;
            e.preventDefault();
            submit();
          }}
          placeholder={
            asks
              ? "Answer its question first"
              : atPrompt
                ? "Message this session"
                : "Sends when this turn ends"
          }
          aria-label="Message this session"
          className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none rounded border border-border bg-bg-primary px-2 py-1.5 text-xs text-text-primary outline-none placeholder:text-text-muted focus:border-accent disabled:opacity-60"
        />
        {dictation && <DictationWidget />}
        <button
          type="button"
          onClick={submit}
          disabled={asks || !draft.trim() || send.isPending}
          title="Send"
          className="shrink-0 rounded bg-accent p-1.5 text-white hover:bg-accent-hover disabled:opacity-40"
        >
          <SendHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function UnreadMark() {
  return (
    <div className="flex items-center gap-2 text-[10px] font-medium text-accent">
      <span className="h-px flex-1 bg-accent/40" />
      New since you last looked
      <span className="h-px flex-1 bg-accent/40" />
    </div>
  );
}

/** The session as turns. `dictation` off where the widget has no pane to type into; `speak`
 *  (the Commander's chat) reads replies aloud: on click, and new ones when its voice is on */
export function CompanyChat({
  agent,
  where,
  onTerminal,
  dictation = true,
  speak = false,
}: {
  agent: AgentState;
  where: string;
  onTerminal?: () => void;
  dictation?: boolean;
  speak?: boolean;
}) {
  const voice = useCommanderVoice(speak).data;
  useLiveReplies(
    agent.id,
    speak && voice?.settings.auto
      ? (turn) => void speakReply(turn.id, turn.text, agent.id, true)
      : undefined,
  );
  const { chat, older } = useChat(agent.id);
  // undefined: no speaker buttons; false: they point to Settings > Models
  const voiceReady = speak ? voice?.ready === true : undefined;
  const turns = chat?.turns ?? NO_TURNS;
  const [shown, setShown] = useState(SHOWN_STEP);
  const { data: messages = NO_MESSAGES } = useAgentMessages(agent.id);
  const bubbles = useMemo(() => mergeChat(turns, messages, agent.id), [turns, messages, agent.id]);
  const visible = bubbles.slice(-shown);
  const unreadFrom = firstUnreadId(bubbles, useSeesCommander(speak));
  const feedback = useVoiceFeedback(agent.id, voiceReady === true);
  const showEarlier = () => {
    setShown(shown + SHOWN_STEP);
    if (chat?.older && bubbles.length < shown + SHOWN_STEP) older.mutate(chat.older);
  };

  const zoom = useAppStore((s) => s.companyChatFont) / DEFAULT_CHAT_FONT;
  const names = useNameLinks(speak, agent.projectId);

  return (
    <div className="flex h-full min-h-0 flex-col" style={{ zoom }}>
      <div className="flex items-center gap-2 px-2.5 pt-1.5 text-[10px] text-text-muted">
        <span className="flex-1">{chat?.fromTerminal ? "From the terminal" : ""}</span>
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(chatSummary(turns, where, agent.status))
          }
          className="flex items-center gap-1 hover:text-text-primary"
        >
          <Copy className="h-3 w-3" />
          Copy summary
        </button>
      </div>
      {/* column-reverse keeps the newest turn in view without tracking scroll */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto px-2.5 py-2">
        <ChatNames.Provider value={names}>
          <div className="flex flex-col gap-3">
            {(bubbles.length > shown || chat?.older) && (
              <button
                type="button"
                onClick={showEarlier}
                disabled={older.isPending}
                className="self-center rounded-full border border-border px-3 py-1 text-[10px] text-text-muted hover:text-text-primary disabled:opacity-60"
              >
                {older.isPending ? "Loading" : "Earlier messages"}
              </button>
            )}
            {bubbles.length === 0 && chat && (
              <p className="text-xs text-text-muted">Nothing to show yet.</p>
            )}
            {visible.map((bubble) => (
              <Fragment key={bubble.id}>
                {bubble.id === unreadFrom && <UnreadMark />}
                <Bubble
                  bubble={bubble}
                  agentId={agent.id}
                  cliType={agent.cliType}
                  formatted={!!chat?.markdown}
                  voiceReady={voiceReady}
                  feedback={feedback.get(bubble.id)}
                />
              </Fragment>
            ))}
            <ChatWorking agent={agent} />
          </div>
        </ChatNames.Provider>
      </div>
      <ChatInput agent={agent} onTerminal={onTerminal} dictation={dictation} mentions={speak} />
    </div>
  );
}
