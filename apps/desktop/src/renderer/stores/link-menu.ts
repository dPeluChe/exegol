import { create } from "zustand";
import { isHttpUrl } from "../lib/browser-viewports";

export interface LinkMenu {
  url: string;
  /** The session that printed the link; null for a note or an inbox message */
  agentId: string | null;
  x: number;
  y: number;
}

/** The link the menu is open for, one at a time per window (LinkMenuHost shows it) */
export const useLinkMenuStore = create<{ menu: LinkMenu | null }>()(() => ({ menu: null }));

export const closeLinkMenu = () => useLinkMenuStore.setState({ menu: null });

/** In place of the menu of the pane or card around the link */
export function openLinkMenu(
  event: Pick<MouseEvent, "clientX" | "clientY" | "preventDefault" | "stopPropagation">,
  url: string,
  agentId: string | null,
): void {
  if (!isHttpUrl(url)) return;
  event.preventDefault();
  event.stopPropagation();
  useLinkMenuStore.setState({ menu: { url, agentId, x: event.clientX, y: event.clientY } });
}
