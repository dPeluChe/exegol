import { ChevronDown, ChevronRight, Copy } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { CapturedElement } from "../../lib/design-capture";
import { placeIssueBubble } from "../../lib/fit-menu";
import { sendLabel, type TargetGroup } from "../terminal/send-targets";
import type { TargetPicker } from "../terminal/use-send-to";
import { AgentIcon } from "./AgentIcon";

type Size = { width: number; height: number };
const SECTION = "px-1 pt-1 text-[9px] font-semibold text-text-muted";

function TargetRows({
  group,
  names,
  onSend,
}: {
  group: TargetGroup;
  names: Record<string, string>;
  onSend: (agentId: string) => void;
}) {
  return (
    <>
      <p className={SECTION}>{group.label}</p>
      {group.targets.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onSend(t.id)}
          className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[10px] text-blue-200 hover:bg-blue-500/15"
        >
          <AgentIcon provider={t.cliType} size={11} />
          <span className="truncate">{sendLabel(t, names[t.id])}</span>
        </button>
      ))}
    </>
  );
}

interface IssueBubbleProps {
  element: CapturedElement;
  message: string;
  onMessageChange: (v: string) => void;
  targets: TargetPicker;
  onSend: (agentId: string) => void;
  onCopy: () => void;
  onDismiss: () => void;
}

export function IssueBubble({
  element,
  message,
  onMessageChange,
  targets,
  onSend,
  onCopy,
  onDismiss,
}: IssueBubbleProps) {
  const [showFolded, setShowFolded] = useState(false);
  const open = targets.groups.filter((g) => !g.folded);
  const folded = targets.groups.filter((g) => g.folded);
  // Nothing in this project: the other projects are the whole list
  const foldedShown = showFolded || open.length === 0;
  const { rect } = element;
  const ref = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<{ bubble: Size; box: Size } | null>(null);
  const [at, setAt] = useState<{ left: number; top: number } | undefined>();
  const dragFrom = useRef<{ px: number; py: number; left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.offsetParent;
    if (!el || !(parent instanceof HTMLElement)) return;
    const measure = () =>
      setSizes({
        bubble: { width: el.offsetWidth, height: el.scrollHeight },
        box: { width: parent.clientWidth, height: parent.clientHeight },
      });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(parent);
    return () => ro.disconnect();
  }, []);

  const fit = sizes && placeIssueBubble(rect, sizes.bubble, sizes.box, at);
  const arrow = fit?.arrow;

  return (
    <div
      ref={ref}
      className="absolute z-30 w-72 overflow-y-auto rounded-xl border border-blue-500/30 bg-bg-secondary/95 shadow-2xl backdrop-blur-sm"
      style={
        fit
          ? { left: fit.left, top: fit.top, maxHeight: fit.maxHeight }
          : { left: 0, top: 0, visibility: "hidden" }
      }
    >
      {arrow && (
        <div
          className="absolute h-2.5 w-2.5 border-blue-500/30 bg-bg-secondary/95"
          style={{
            left: Math.min(
              Math.max(rect.x + rect.width / 2 - (fit?.left ?? 0), 12),
              (sizes?.bubble.width ?? 288) - 12,
            ),
            ...(arrow === "down"
              ? { bottom: -6, borderRightWidth: 1, borderBottomWidth: 1 }
              : { top: -6, borderLeftWidth: 1, borderTopWidth: 1 }),
            transform: "translateX(-50%) rotate(45deg)",
          }}
        />
      )}
      <div className="p-3">
        <div
          className="mb-1 flex cursor-grab touch-none select-none items-center justify-between active:cursor-grabbing"
          title="Drag to move"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("button")) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            if (!fit) return;
            dragFrom.current = { px: e.clientX, py: e.clientY, left: fit.left, top: fit.top };
          }}
          onPointerMove={(e) => {
            const from = dragFrom.current;
            if (!from || !sizes) return;
            const next = {
              left: from.left + e.clientX - from.px,
              top: from.top + e.clientY - from.py,
            };
            const kept = placeIssueBubble(rect, sizes.bubble, sizes.box, next);
            setAt({ left: kept.left, top: kept.top });
          }}
          onPointerUp={() => {
            dragFrom.current = null;
          }}
          onPointerCancel={() => {
            dragFrom.current = null;
          }}
        >
          <span className="text-[10px] font-medium text-blue-300">
            &lt;{element.tagName}&gt; {rect.width}×{rect.height}px
          </span>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss"
            className="text-[10px] leading-none text-text-muted hover:text-text-primary"
          >
            ×
          </button>
        </div>
        <p className="mb-2 truncate font-mono text-[9px] text-text-muted">{element.selector}</p>
        <textarea
          value={message}
          onChange={(e) => onMessageChange(e.target.value)}
          placeholder="Describe what needs to change (optional)..."
          aria-label="What needs to change"
          className="w-full resize-none rounded border border-border bg-bg-primary px-2 py-1 text-[10px] text-text-primary placeholder:text-text-muted/50 focus:border-blue-500/50 focus:outline-none"
          rows={2}
        />
        <div className="mt-2 max-h-48 overflow-y-auto">
          {targets.groups.length === 0 && (
            <p className="px-1 text-[10px] text-text-muted">No live agent to send to</p>
          )}
          {open.map((g) => (
            <TargetRows key={g.label} group={g} names={targets.names} onSend={onSend} />
          ))}
          {open.length > 0 && folded.length > 0 && (
            <button
              type="button"
              aria-expanded={showFolded}
              onClick={() => setShowFolded(!showFolded)}
              className="mt-1 flex w-full items-center gap-1 rounded px-1 py-0.5 text-[9px] text-text-muted hover:bg-white/10 hover:text-text-primary"
            >
              {showFolded ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
              Other projects ({folded.length})
            </button>
          )}
          {foldedShown &&
            folded.map((g) => (
              <TargetRows key={g.label} group={g} names={targets.names} onSend={onSend} />
            ))}
        </div>
        <div className="mt-2 flex items-center">
          <button
            type="button"
            onClick={onCopy}
            className="ml-auto flex items-center gap-1 rounded border border-border px-2 py-1 text-[9px] text-text-secondary hover:bg-white/5 hover:text-text-primary"
            title="Copy the report to paste it anywhere"
          >
            <Copy className="h-2.5 w-2.5" /> Copy
          </button>
        </div>
      </div>
    </div>
  );
}
