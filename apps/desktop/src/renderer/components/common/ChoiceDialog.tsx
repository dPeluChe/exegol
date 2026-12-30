import * as Dialog from "@radix-ui/react-dialog";
import { type ReactNode, useRef } from "react";

export interface Choice {
  label: string;
  /** Absent: the dialog only closes */
  run?: () => void;
  kind?: "muted" | "plain" | "primary";
  /** Takes the focus on open: the choice Enter should make */
  focus?: boolean;
}

const KIND = {
  muted: "text-text-muted hover:bg-white/5",
  plain: "text-text-secondary hover:bg-white/5",
  primary: "bg-accent font-semibold text-white hover:bg-accent/90",
};

/** The workspace pane an element sits in; null elsewhere (Dashboard card, floating window) */
export const paneHostOf = (el: Element | null): HTMLElement | null =>
  el?.closest<HTMLElement>("[data-pane-id]") ?? null;

/** A question with more than two answers (ConfirmDialog has two) */
export function ChoiceDialog({
  title,
  children,
  choices,
  onClose,
  container,
}: {
  title: string;
  children: ReactNode;
  choices: Choice[];
  onClose: () => void;
  /** The pane it is about (`paneHostOf`): shown over that pane alone, the rest stays usable */
  container?: HTMLElement | null;
}) {
  const focusRef = useRef<HTMLButtonElement>(null);
  const inPane = !!container;
  return (
    <Dialog.Root open modal={!inPane} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal container={container ?? undefined}>
        {inPane ? (
          // A click on it (or anywhere outside) closes with no choice made, as Escape does
          <div className="absolute inset-0 z-40 bg-black/50" aria-hidden />
        ) : (
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        )}
        <Dialog.Content
          onOpenAutoFocus={(e) => {
            if (!focusRef.current) return;
            e.preventDefault();
            // A focused webview keeps the keys (Esc included) unless it lets go first
            (document.activeElement as HTMLElement | null)?.blur();
            focusRef.current.focus();
          }}
          className={`${inPane ? "absolute z-50 max-h-[calc(100%-1rem)] w-[calc(100%-1rem)]" : "fixed z-50 max-h-[85vh] w-[calc(100%-2rem)]"} left-1/2 top-1/2 flex max-w-sm -translate-x-1/2 -translate-y-1/2 flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-bg-secondary p-5 shadow-2xl`}
        >
          <Dialog.Title className="min-w-0 text-sm font-semibold text-text-primary">
            {title}
          </Dialog.Title>
          <Dialog.Description asChild>
            <div className="space-y-2 text-[11px] text-text-secondary">{children}</div>
          </Dialog.Description>
          <div className="flex flex-wrap justify-end gap-2">
            {choices.map((c) => (
              <button
                key={c.label}
                ref={c.focus ? focusRef : undefined}
                type="button"
                onClick={() => {
                  c.run?.();
                  onClose();
                }}
                className={`rounded-lg px-3 py-1.5 text-[11px] font-medium ${KIND[c.kind ?? "plain"]}`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
