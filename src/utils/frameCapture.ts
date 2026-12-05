import { CropRegion, SubtitleCue, SubtitleStyle } from "../types";

export interface CapturedCrop {
  dataUrl: string;
  fingerprint: Uint8Array;
  width: number;
  height: number;
}

/**
 * Extracts the selected subtitle ROI from a <video> or <canvas>,
 * optionally applies a luminance/contrast background-noise filter,
 * and computes a lightweight grayscale fingerprint for fast frame-diff detection.
 */
export function captureCropFromSource(
  source: HTMLVideoElement | HTMLCanvasElement,
  crop: CropRegion,
  noiseFilter = 0
): CapturedCrop | null {
  const srcW =
    source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const srcH =
    source instanceof HTMLVideoElement ? source.videoHeight : source.height;

  if (!srcW || !srcH) return null;

  const sx = Math.max(0, Math.round(crop.x * srcW));
  const sy = Math.max(0, Math.round(crop.y * srcH));
  const sw = Math.max(24, Math.min(srcW - sx, Math.round(crop.w * srcW)));
  const sh = Math.max(16, Math.min(srcH - sy, Math.round(crop.h * srcH)));

  // Cap OCR image width to 960px for crisp CJK legibility + fast upload
  const scale = sw > 960 ? 960 / sw : 1;
  const outW = Math.max(24, Math.round(sw * scale));
  const outH = Math.max(16, Math.round(sh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, outW, outH);

  // Optional background-noise suppression slider (0 = raw, 1..100 = isolate bright subtitle strokes)
  if (noiseFilter > 0) {
    const imgData = ctx.getImageData(0, 0, outW, outH);
    const data = imgData.data;
    const strength = Math.min(1, noiseFilter / 100);
    // Threshold scales from 115 (gentle) up to 215 (strict white/yellow subtitle isolation)
    const lumCutoff = 115 + strength * 100;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      if (lum < lumCutoff) {
        // Darken background clutter smoothly
        const factor = Math.max(0.05, 1 - strength * 0.92);
        data[i] = Math.round(r * factor);
        data[i + 1] = Math.round(g * factor);
        data[i + 2] = Math.round(b * factor);
      } else {
        // Boost foreground text brightness for clean OCR
        const boost = 1 + strength * 0.35;
        data[i] = Math.min(255, Math.round(r * boost));
        data[i + 1] = Math.min(255, Math.round(g * boost));
        data[i + 2] = Math.min(255, Math.round(b * boost));
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  // Build 48x14 grayscale fingerprint for cheap pixel-delta comparison
  const fpCanvas = document.createElement("canvas");
  fpCanvas.width = 48;
  fpCanvas.height = 14;
  const fpCtx = fpCanvas.getContext("2d", { willReadFrequently: true });
  const fingerprint = new Uint8Array(48 * 14);
  if (fpCtx) {
    fpCtx.drawImage(canvas, 0, 0, 48, 14);
    const fpData = fpCtx.getImageData(0, 0, 48, 14).data;
    for (let i = 0, p = 0; i < fpData.length; i += 4, p++) {
      fingerprint[p] = Math.round(
        0.299 * fpData[i] + 0.587 * fpData[i + 1] + 0.114 * fpData[i + 2]
      );
    }
  }

  const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
  return { dataUrl, fingerprint, width: outW, height: outH };
}

export function computeFingerprintDiff(a: Uint8Array | null, b: Uint8Array | null): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 1;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / (a.length * 255);
}

/**
 * Draws styled translated (and optionally original bilingual) subtitles onto a 2D canvas
 * for accurate burned-in video export.
 */
export function drawSubtitleOverlayOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cue: SubtitleCue | null,
  style: SubtitleStyle
): void {
  if (!cue) return;
  const translated = cue.translatedText.trim();
  const original = cue.originalText.trim();
  const primaryText = translated || original;
  if (!primaryText) return;

  ctx.save();
  const scaleFactor = height / 480;
  const fontPx = Math.max(14, Math.round(style.fontSize * scaleFactor));
  const weight = style.bold ? "700" : "500";
  ctx.font = `${weight} ${fontPx}px 'Be Vietnam Pro', system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const maxLineWidth = width * 0.86;
  const wrapText = (text: string): string[] => {
    const paragraphs = text.split("\n");
    const lines: string[] = [];
    for (const para of paragraphs) {
      const words = para.split(" ");
      let current = "";
      for (const word of words) {
        const test = current ? `${current} ${word}` : word;
        if (ctx.measureText(test).width > maxLineWidth && current) {
          lines.push(current);
          current = word;
        } else {
          current = test;
        }
      }
      if (current) lines.push(current);
    }
    return lines;
  };

  const mainLines = wrapText(primaryText);
  const secondaryLines =
    style.showBilingual && translated && original ? wrapText(original) : [];

  const lineHeight = fontPx * 1.32;
  const secFontPx = Math.max(12, Math.round(fontPx * 0.78));
  const secLineHeight = secFontPx * 1.28;

  const totalTextHeight =
    mainLines.length * lineHeight +
    (secondaryLines.length > 0 ? secondaryLines.length * secLineHeight + 6 : 0);

  const padX = Math.round(18 * scaleFactor);
  const padY = Math.round(10 * scaleFactor);

  let widest = 0;
  for (const line of mainLines) {
    widest = Math.max(widest, ctx.measureText(line).width);
  }
  if (secondaryLines.length > 0) {
    ctx.font = `500 ${secFontPx}px 'Be Vietnam Pro', system-ui, sans-serif`;
    for (const line of secondaryLines) {
      widest = Math.max(widest, ctx.measureText(line).width);
    }
  }

  const boxW = Math.min(width * 0.92, widest + padX * 2);
  const boxH = totalTextHeight + padY * 2;
  const bottomPx = (style.bottomMargin / 100) * height;
  const boxY = Math.max(12, height - bottomPx - boxH);
  const boxX = (width - boxW) / 2;

  if (style.bgOpacity > 0.02) {
    ctx.fillStyle = `rgba(10, 15, 28, ${style.bgOpacity.toFixed(2)})`;
    const r = Math.round(10 * scaleFactor);
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, r);
    ctx.fill();
  }

  let cursorY = boxY + padY;

  if (secondaryLines.length > 0) {
    ctx.font = `500 ${secFontPx}px 'Be Vietnam Pro', system-ui, sans-serif`;
    ctx.fillStyle = "rgba(226, 232, 240, 0.88)";
    for (const line of secondaryLines) {
      cursorY += secLineHeight / 2;
      ctx.fillText(line, width / 2, cursorY);
      cursorY += secLineHeight / 2;
    }
    cursorY += 6;
  }

  ctx.font = `${weight} ${fontPx}px 'Be Vietnam Pro', system-ui, sans-serif`;
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2, Math.round(fontPx * 0.12));
  ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
  ctx.fillStyle = style.textColor;

  for (const line of mainLines) {
    cursorY += lineHeight / 2;
    if (style.bgOpacity < 0.35) {
      ctx.strokeText(line, width / 2, cursorY);
    }
    ctx.fillText(line, width / 2, cursorY);
    cursorY += lineHeight / 2;
  }

  ctx.restore();
}
