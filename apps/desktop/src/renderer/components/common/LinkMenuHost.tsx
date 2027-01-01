import { Copy, ExternalLink, Globe } from "lucide-react";
import { useRef } from "react";
import { useDismiss } from "../../hooks/use-dismiss";
import { openInBrowser } from "../../lib/open-in-browser";
import { closeLinkMenu, type LinkMenu, useLinkMenuStore } from "../../stores/link-menu";
import { toastError } from "../../stores/toasts";
import { canOpenInPane, openTerminalUrl } from "../terminal/terminal-link-actions";
import { type MenuItem, MenuItemButton, MenuPopup } from "./ContextMenu";

function linkItems({ url, agentId }: LinkMenu): MenuItem[] {
  const browser = {
    label: "Open in Default Browser",
    icon: ExternalLink,
    action: () => openInBrowser(url),
  };
  const copy = {
    label: "Copy URL",
    icon: Copy,
    action: () =>
      void navigator.clipboard.writeText(url).catch(toastError("Could not copy the URL")),
  };
  if (!agentId || !canOpenInPane(agentId)) return [browser, copy];
  const exegol = {
    label: "Open in Exegol Browser",
    icon: Globe,
    action: () => openTerminalUrl(agentId, url, "plain"),
  };
  return [exegol, browser, copy];
}

function OpenLinkMenu({ menu }: { menu: LinkMenu }) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, true, closeLinkMenu);
  return (
    <MenuPopup menuRef={ref} point={menu}>
      {/* The terminal keeps the keyboard: the next thing may be pasting the URL in it */}
      <div role="none" onMouseDown={(e) => e.preventDefault()}>
        <p className="max-w-[320px] truncate px-2.5 py-1 text-[10px] text-text-muted">{menu.url}</p>
        {linkItems(menu).map((item) => (
          <MenuItemButton key={item.label} item={item} onClose={closeLinkMenu} />
        ))}
      </div>
    </MenuPopup>
  );
}

/** Right-click on a link, in any terminal or chat of this window */
export function LinkMenuHost() {
  const menu = useLinkMenuStore((s) => s.menu);
  return menu && <OpenLinkMenu menu={menu} />;
}
