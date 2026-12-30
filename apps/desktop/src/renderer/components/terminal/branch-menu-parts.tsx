import type { ReactNode } from "react";

export function Row({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-3 py-1.5 text-text-secondary">
      <span className="flex w-3 shrink-0 justify-center">{icon}</span>
      {children}
    </div>
  );
}

export function IconButton({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-text-muted hover:bg-white/10 hover:text-text-primary"
    >
      {children}
    </button>
  );
}

export function MenuItem({
  icon,
  onClick,
  children,
}: {
  icon: ReactNode;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-text-secondary hover:bg-white/5 hover:text-text-primary"
    >
      <span className="flex w-3 shrink-0 justify-center">{icon}</span>
      {children}
    </button>
  );
}
