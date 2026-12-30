import { cn, Tooltip, TooltipContent, TooltipTrigger } from "@exegol/ui";
import type { ReactNode } from "react";

const MAX_LINES = 8;

/** Shape of an icon with its count in a row */
export const COUNT_ICON = "flex h-4 shrink-0 items-center gap-0.5 text-[10px]";

/** A row icon carries its number only from 2: one item is the icon alone, the tooltip says it */
export function shownCount(n: number): number | null {
  return n > 1 ? n : null;
}

/** A count in a row with what it counts on hover: a heading and one line per item */
export function CountTip({
  label,
  lines = [],
  className,
  footer,
  onClick,
  children,
}: {
  label: string;
  lines?: string[];
  className: string;
  /** Last line of the tooltip; it mounts when the tooltip opens */
  footer?: ReactNode;
  /** A mouse shortcut: the row around it is a button already, so the same action needs a real
   *  button somewhere else */
  onClick?: () => void;
  children: ReactNode;
}) {
  const shown = lines.slice(0, MAX_LINES);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: see onClick */}
        <span
          className={cn(className, onClick && "cursor-pointer hover:opacity-70")}
          role="img"
          aria-label={label}
          onClick={
            onClick &&
            ((e) => {
              e.stopPropagation();
              onClick();
            })
          }
          onDoubleClick={onClick && ((e) => e.stopPropagation())}
        >
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-72">
        <p className="font-medium">{label}</p>
        {shown.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines can repeat; the list never reorders
          <p key={i} className="truncate text-text-muted">
            {line}
          </p>
        ))}
        {lines.length > MAX_LINES && (
          <p className="text-text-muted">+{lines.length - MAX_LINES} more</p>
        )}
        {footer}
      </TooltipContent>
    </Tooltip>
  );
}
