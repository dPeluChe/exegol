import { Button, cn } from "@exegol/ui";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { editKeys, hasClickModifier } from "../../lib/keymap";
import { Kbd } from "./Kbd";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  /** Cancel takes the focus: Enter keeps things as they are (a destructive close) */
  autoFocusCancel?: boolean;
  cancelLabel?: string;
  variant?: "default" | "destructive";
  /** Confirm waits (a preview still loading) */
  confirmDisabled?: boolean;
  /** Room for a list in the description */
  wide?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "default",
  onConfirm,
  autoFocusCancel = false,
  confirmDisabled = false,
  wide = false,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const handleConfirm = () => {
    if (confirmDisabled) return;
    onConfirm();
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content
          // Cmd+Enter confirms from anywhere in the dialog; Enter alone presses the focused button
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !hasClickModifier(e)) return;
            e.preventDefault();
            handleConfirm();
          }}
          onOpenAutoFocus={(e) => {
            if (!autoFocusCancel) return;
            e.preventDefault();
            // A focused webview keeps the keys (Esc included) unless it lets go first
            (document.activeElement as HTMLElement | null)?.blur();
            cancelRef.current?.focus();
          }}
          className={cn(
            "fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border p-6 shadow-2xl",
            wide ? "max-w-lg" : "max-w-sm",
          )}
          style={{
            background: "var(--bg-secondary)",
            borderColor: "var(--border)",
          }}
        >
          <div className="mb-2 flex items-start justify-between gap-3">
            <Dialog.Title
              title={title}
              className="line-clamp-2 min-w-0 text-base font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              {title}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded transition-colors hover:bg-white/10"
                style={{ color: "var(--text-muted)" }}
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <Dialog.Description asChild>
            <div
              className="mb-6 min-h-0 overflow-y-auto text-sm leading-relaxed"
              style={{ color: "var(--text-secondary)" }}
            >
              {description}
            </div>
          </Dialog.Description>

          <div className="flex justify-end gap-2">
            <Button
              ref={cancelRef}
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="border"
              style={{
                borderColor: "var(--border)",
                color: "var(--text-secondary)",
              }}
            >
              {cancelLabel}
              <Kbd className="ml-2 h-5 text-[9px]">esc</Kbd>
            </Button>
            <Button
              onClick={handleConfirm}
              disabled={confirmDisabled}
              className={cn("text-white", variant === "destructive" && "hover:opacity-90")}
              style={{
                background: variant === "destructive" ? "var(--error)" : "var(--accent)",
              }}
            >
              {confirmLabel}
              <Kbd className="ml-2 h-5 border-white/30 bg-white/15 text-[9px] text-white">
                {editKeys("Cmd+↵").replace("Cmd+", "⌘")}
              </Kbd>
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
