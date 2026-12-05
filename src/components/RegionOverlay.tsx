import React, { useRef, useState } from "react";
import { CropRegion } from "../types";

interface RegionOverlayProps {
  region: CropRegion;
  onChange: (next: CropRegion) => void;
  visible: boolean;
  label?: string;
  activeScanning?: boolean;
}

type DragMode = "move" | "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w" | null;

export const RegionOverlay: React.FC<RegionOverlayProps> = ({
  region,
  onChange,
  visible,
  label = "Vùng quét phụ đề OCR",
  activeScanning = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<DragMode>(null);
  const startRef = useRef<{
    clientX: number;
    clientY: number;
    initial: CropRegion;
    mode: DragMode;
  } | null>(null);

  if (!visible) return null;

  const beginDrag = (mode: DragMode, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(mode);
    startRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      initial: { ...region },
      mode,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const start = startRef.current;
    const container = containerRef.current;
    if (!start || !container) return;

    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = (e.clientX - start.clientX) / rect.width;
    const dy = (e.clientY - start.clientY) / rect.height;
    const init = start.initial;
    const minW = 0.14;
    const minH = 0.08;

    let { x, y, w, h } = init;

    if (start.mode === "move") {
      x = Math.max(0, Math.min(1 - w, init.x + dx));
      y = Math.max(0, Math.min(1 - h, init.y + dy));
    } else {
      if (start.mode?.includes("w")) {
        const nextX = Math.max(0, Math.min(init.x + init.w - minW, init.x + dx));
        w = init.w + (init.x - nextX);
        x = nextX;
      }
      if (start.mode?.includes("e")) {
        w = Math.max(minW, Math.min(1 - x, init.w + dx));
      }
      if (start.mode?.includes("n")) {
        const nextY = Math.max(0, Math.min(init.y + init.h - minH, init.y + dy));
        h = init.h + (init.y - nextY);
        y = nextY;
      }
      if (start.mode?.includes("s")) {
        h = Math.max(minH, Math.min(1 - y, init.h + dy));
      }
    }

    onChange({
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
      w: Number(w.toFixed(4)),
      h: Number(h.toFixed(4)),
    });
  };

  const endDrag = () => {
    setDragging(null);
    startRef.current = null;
  };

  const boxStyle: React.CSSProperties = {
    left: `${region.x * 100}%`,
    top: `${region.y * 100}%`,
    width: `${region.w * 100}%`,
    height: `${region.h * 100}%`,
  };

  return (
    <div
      ref={containerRef}
      className="pointer-events-none absolute inset-0 z-20 select-none"
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <div
        style={boxStyle}
        onPointerDown={(e) => beginDrag("move", e)}
        className={`pointer-events-auto absolute cursor-move rounded-md border-2 transition-colors ${
          activeScanning
            ? "border-amber-400 bg-amber-400/10 shadow-[0_0_0_9999px_rgba(2,6,23,0.34)]"
            : dragging
              ? "border-blue-400 bg-blue-500/15 shadow-[0_0_0_9999px_rgba(2,6,23,0.38)]"
              : "border-blue-500/95 bg-blue-500/8 shadow-[0_0_0_9999px_rgba(2,6,23,0.28)]"
        }`}
      >
        {/* Clean label above ROI box */}
        <div className="pointer-events-none absolute -top-7 left-0 flex items-center gap-2 whitespace-nowrap rounded bg-slate-950/90 px-2 py-0.5 text-[11px] font-medium text-white shadow-sm">
          <span>{label}</span>
          <span className="font-mono-tabular text-slate-300">
            {Math.round(region.w * 100)}%×{Math.round(region.h * 100)}%
          </span>
        </div>

        {/* 4 Corner resize handles */}
        <button
          type="button"
          aria-label="Kéo góc trên trái"
          onPointerDown={(e) => beginDrag("nw", e)}
          className="absolute -left-2 -top-2 h-4 w-4 cursor-nwse-resize rounded-sm border border-white bg-blue-600 shadow"
        />
        <button
          type="button"
          aria-label="Kéo góc trên phải"
          onPointerDown={(e) => beginDrag("ne", e)}
          className="absolute -right-2 -top-2 h-4 w-4 cursor-nesw-resize rounded-sm border border-white bg-blue-600 shadow"
        />
        <button
          type="button"
          aria-label="Kéo góc dưới trái"
          onPointerDown={(e) => beginDrag("sw", e)}
          className="absolute -bottom-2 -left-2 h-4 w-4 cursor-nesw-resize rounded-sm border border-white bg-blue-600 shadow"
        />
        <button
          type="button"
          aria-label="Kéo góc dưới phải"
          onPointerDown={(e) => beginDrag("se", e)}
          className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-sm border border-white bg-blue-600 shadow"
        />

        {/* Edge resize handles */}
        <div
          onPointerDown={(e) => beginDrag("n", e)}
          className="absolute -top-1.5 left-4 right-4 h-3 cursor-ns-resize"
        />
        <div
          onPointerDown={(e) => beginDrag("s", e)}
          className="absolute -bottom-1.5 left-4 right-4 h-3 cursor-ns-resize"
        />
        <div
          onPointerDown={(e) => beginDrag("w", e)}
          className="absolute -left-1.5 bottom-4 top-4 w-3 cursor-ew-resize"
        />
        <div
          onPointerDown={(e) => beginDrag("e", e)}
          className="absolute -right-1.5 bottom-4 top-4 w-3 cursor-ew-resize"
        />
      </div>
    </div>
  );
};
