import { useRef, useState } from "react";
import { useLatest } from "../../hooks/use-latest";
import { useMountEffect } from "../../hooks/use-mount-effect";
import { fitImage, imageCamera, panImage, type Size, zoomImage } from "../../lib/image-zoom";
import type { Camera } from "../../lib/views-canvas";
import { ZoomControls } from "../common/ZoomControls";

// A mouse wheel notch is about 100, a pinch step under 10: without a cap one notch jumps 2.7x
const MAX_WHEEL_STEP = 25;

/** An image that zooms (pinch, Ctrl or Cmd + wheel, double click, + - 0) and pans (drag, scroll) */
export function ImageViewer({ src, alt }: { src: string; alt: string }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<Size | null>(null);
  const [image, setImage] = useState<Size | null>(null);
  const [failed, setFailed] = useState(false);
  // Null: fitted, and stays fitted as the pane is resized
  const [camera, setCamera] = useState<Camera | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const latest = useLatest({ frame, image });

  const zoomBy = (factor: number, at?: { x: number; y: number }) => {
    const { frame, image } = latest.current;
    if (frame && image) setCamera((prev) => zoomImage(prev, image, frame, factor, at));
  };
  const panBy = (dx: number, dy: number) => {
    const { frame, image } = latest.current;
    if (frame && image) setCamera((prev) => panImage(prev, image, frame, dx, dy));
  };

  useMountEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry?.contentRect ?? { width: 0, height: 0 };
      // A hidden project's pane measures 0
      if (width > 0 && height > 0) setFrame({ width, height });
    });
    observer.observe(el);
    // React's onWheel is passive: it cannot stop the pinch from zooming the app
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!e.ctrlKey && !e.metaKey) {
        // Shift + wheel is sideways; only macOS swaps the axis itself
        const sideways = e.shiftKey && e.deltaX === 0;
        return sideways ? panBy(-e.deltaY, 0) : panBy(-e.deltaX, -e.deltaY);
      }
      const rect = el.getBoundingClientRect();
      const step = Math.min(MAX_WHEEL_STEP, Math.max(-MAX_WHEEL_STEP, e.deltaY));
      zoomBy(Math.exp(-step * 0.01), { x: e.clientX - rect.left, y: e.clientY - rect.top });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener("wheel", onWheel);
    };
  });

  const cam = frame && image ? imageCamera(camera, image, frame) : null;
  const fitZoom = frame && image ? fitImage(image, frame).k : 1;
  // A resize can bring the fit up to a saved camera: that one is fitted, with nothing to pan
  const zoomed = camera !== null && camera.k > fitZoom;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: key scope of the image and its zoom buttons
    <div
      className="relative h-full overflow-hidden bg-[repeating-conic-gradient(#ffffff08_0%_25%,transparent_0%_50%)] bg-[length:16px_16px]"
      onKeyDown={(e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === "+" || e.key === "=") zoomBy(1.25);
        else if (e.key === "-") zoomBy(1 / 1.25);
        else if (e.key === "0") setCamera(null);
      }}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a pan and zoom surface; the buttons below do the same */}
      <div
        ref={frameRef}
        tabIndex={-1}
        className={`h-full w-full touch-none select-none outline-none ${zoomed ? "cursor-grab active:cursor-grabbing" : ""}`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          const from = drag.current;
          if (!from) return;
          drag.current = { x: e.clientX, y: e.clientY };
          panBy(e.clientX - from.x, e.clientY - from.y);
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onDoubleClick={(e) => {
          if (zoomed) return setCamera(null);
          if (!frame || !image) return;
          const rect = e.currentTarget.getBoundingClientRect();
          // To 100%, or twice the size when it already shows at about 100%
          zoomBy(fitZoom < 0.8 ? 1 / fitZoom : 2, {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
          });
        }}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          onError={() => {
            setImage(null);
            setFailed(true);
          }}
          onLoad={(e) => {
            setFailed(false);
            const { naturalWidth, naturalHeight } = e.currentTarget;
            // An SVG with no size of its own can report 0
            setImage({ width: naturalWidth || 300, height: naturalHeight || 150 });
          }}
          className="absolute left-0 top-0 max-w-none"
          // Sized, not scaled: an SVG stays sharp
          style={
            cam && image
              ? {
                  width: image.width * cam.k,
                  height: image.height * cam.k,
                  transform: `translate(${cam.x}px, ${cam.y}px)`,
                }
              : { visibility: "hidden" }
          }
        />
      </div>
      {failed && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-text-muted">
          Cannot show this image: the file may be damaged or incomplete.
        </p>
      )}
      {cam && (
        <ZoomControls
          zoom={cam.k}
          fitTitle="Fit the image"
          onZoomBy={zoomBy}
          onFit={() => setCamera(null)}
        />
      )}
    </div>
  );
}
