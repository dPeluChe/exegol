import { createContext, lazy, Suspense } from "react";
import type { NameLink } from "../../../lib/name-links";

export interface ChatMarkdownProps {
  text: string;
  /** None (a note): links show as text, since there is no session to open them in */
  agentId?: string;
  /** Without a session, http(s) links open in the browser on a click */
  webLinks?: boolean;
}

/** The sessions and projects a chat can jump to by name; empty where there is nowhere to jump */
export const ChatNames = createContext<NameLink[]>([]);

function PlainText({ text }: ChatMarkdownProps) {
  return <p className="min-w-0 whitespace-pre-wrap break-words leading-relaxed">{text}</p>;
}

/** Apart from the entry chunk: the Markdown libraries were 0.9 MB of what every start had to read.
 *  A chunk that cannot be read leaves the text plain, not the window broken */
export const loadChatMarkdown = () =>
  import("./ChatMarkdownBody").then(
    (m) => ({ default: m.ChatMarkdownBody }),
    () => ({ default: PlainText }),
  );
const ChatMarkdownBody = lazy(loadChatMarkdown);

/** An agent's text, formatted; plain while the formatter loads */
export function ChatMarkdown(props: ChatMarkdownProps) {
  return (
    <Suspense fallback={<PlainText {...props} />}>
      <ChatMarkdownBody {...props} />
    </Suspense>
  );
}
