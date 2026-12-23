import { Maximize, Minus, Plus } from "lucide-react";

const button = "rounded p-1 hover:bg-bg-tertiary";

/** Zoom out, the current zoom, zoom in and fit, in the corner of a surface that pans and zooms */
export function ZoomControls({
  zoom,
  fitTitle,
  onZoomBy,
  onFit,
}: {
  zoom: number;
  fitTitle: string;
  onZoomBy: (factor: number) => void;
  onFit: () => void;
}) {
  return (
    <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded-lg border border-border bg-bg-secondary p-1 text-text-secondary">
      <button type="button" title="Zoom out" className={button} onClick={() => onZoomBy(1 / 1.25)}>
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className="w-10 text-center text-[11px] tabular-nums">{Math.round(zoom * 100)}%</span>
      <button type="button" title="Zoom in" className={button} onClick={() => onZoomBy(1.25)}>
        <Plus className="h-3.5 w-3.5" />
      </button>
      <button type="button" title={fitTitle} className={button} onClick={onFit}>
        <Maximize className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
