import { ChevronDown, ChevronRight, Copy } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { CapturedElement } from "../../lib/design-capture";
import { pageRectToHost, placeIssueBubble } from "../../lib/fit-menu";
import { sendLabel, type TargetGroup } from "../terminal/send-targets";
import type { TargetPicker } from "../terminal/use-send-to";
import { AgentIcon } from "./AgentIcon";

type Size = { width: number; height: number };
type Point = { x: number; y: number };
const WIDTH = 288;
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
  /** The webview the element was picked in: its offset in the host and zoom move the rect */
  page?: { view: () => HTMLElement | null; zoom?: number };
}

export function IssueBubble({
  element,
  message,
  onMessageChange,
  targets,
  onSend,
  onCopy,
  onDismiss,
  page,
}: IssueBubbleProps) {
  const [showFolded, setShowFolded] = useState(false);
  const open = targets.groups.filter((g) => !g.folded);
  const folded = targets.groups.filter((g) => g.folded);
  // Nothing in this project: the other projects are the whole list
  const foldedShown = showFolded || open.length === 0;
  const ref = useRef<HTMLDivElement>(null);
  const pageRef = useRef(page);
  pageRef.current = page;
  const contentRef = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<{ height: number; box: Size; offset: Point } | null>(null);
  const [at, setAt] = useState<{ left: number; top: number } | undefined>();
  const dragFrom = useRef<{ px: number; py: number; left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const parent = ref.current?.offsetParent;
    const content = contentRef.current;
    if (!content || !(parent instanceof HTMLElement)) return;
    const measure = () => {
      const host = parent.getBoundingClientRect();
      const view = pageRef.current?.view()?.getBoundingClientRect();
      setSizes({
        height: content.offsetHeight + 2,
        box: { width: parent.clientWidth, height: parent.clientHeight },
        offset: view ? { x: view.left - host.left, y: view.top - host.top } : { x: 0, y: 0 },
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(content);
    ro.observe(parent);
    return () => ro.disconnect();
  }, []);

  const rect = sizes
    ? pageRectToHost(element.rect, { ...sizes.offset, zoom: page?.zoom ?? 1 })
    : element.rect;
  const place = (spot?: { left: number; top: number }) =>
    sizes && placeIssueBubble(rect, { width: WIDTH, height: sizes.height }, sizes.box, spot);
  const fit = place(at);
  const arrow = fit?.arrow;

  return (
    <div
      ref={ref}
      className="absolute z-30"
      style={
        fit
          ? { left: fit.left, top: fit.top, width: fit.width }
          : { left: 0, top: 0, width: WIDTH, visibility: "hidden" }
      }
    >
      {arrow && fit && (
        <div
          className="absolute z-10 h-2.5 w-2.5 border-blue-500/30 bg-bg-secondary"
          style={{
            left: Math.min(Math.max(rect.x + rect.width / 2 - fit.left, 12), fit.width - 12),
            ...(arrow === "down"
              ? { bottom: -5, borderRightWidth: 1, borderBottomWidth: 1 }
              : { top: -5, borderLeftWidth: 1, borderTopWidth: 1 }),
            transform: "translateX(-50%) rotate(45deg)",
          }}
        />
      )}
      <div
        className="overflow-y-auto rounded-xl border border-blue-500/30 bg-bg-secondary/95 shadow-2xl backdrop-blur-sm"
        style={fit ? { maxHeight: fit.maxHeight } : undefined}
      >
        <div ref={contentRef} className="p-3">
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
              if (!from) return;
              const next = {
                left: from.left + e.clientX - from.px,
                top: from.top + e.clientY - from.py,
              };
              const kept = place(next);
              if (kept) setAt({ left: kept.left, top: kept.top });
            }}
            onPointerUp={() => {
              dragFrom.current = null;
            }}
            onPointerCancel={() => {
              dragFrom.current = null;
            }}
          >
            <span className="text-[10px] font-medium text-blue-300">
              &lt;{element.tagName}&gt; {element.rect.width}×{element.rect.height}px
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
    </div>
  );
}
