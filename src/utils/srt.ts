import { SubtitleCue } from "../types";

export function formatSrtTime(totalSeconds: number): string {
  const safe = Math.max(0, Number.isFinite(totalSeconds) ? totalSeconds : 0);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = Math.floor(safe % 60);
  const millis = Math.round((safe - Math.floor(safe)) * 1000);
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const pad3 = (n: number) => String(Math.min(999, n)).padStart(3, "0");
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)},${pad3(millis)}`;
}

export function formatVttTime(totalSeconds: number): string {
  return formatSrtTime(totalSeconds).replace(",", ".");
}

export function formatDisplayTime(totalSeconds: number): string {
  const safe = Math.max(0, Number.isFinite(totalSeconds) ? totalSeconds : 0);
  const minutes = Math.floor(safe / 60);
  const seconds = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${tenths}`;
}

export function parseTimecode(raw: string): number {
  const cleaned = raw.trim().replace(",", ".");
  const parts = cleaned.split(":").map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] || 0;
}

export function parseSrtOrVtt(input: string): SubtitleCue[] {
  const normalized = input.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!normalized) return [];

  const body = normalized.replace(/^WEBVTT[^\n]*\n+/i, "");
  const blocks = body.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const timeIdx = lines.findIndex((l) => l.includes("-->"));
    if (timeIdx === -1) continue;

    const [startRaw, endRaw] = lines[timeIdx].split("-->").map((s) => s.trim().split(" ")[0]);
    const start = parseTimecode(startRaw);
    const end = Math.max(start + 0.4, parseTimecode(endRaw));
    const textLines = lines.slice(timeIdx + 1).map((l) => l.replace(/<[^>]+>/g, "").trim());
    const text = textLines.join("\n").trim();
    if (!text) continue;

    cues.push({
      id: `cue_${Date.now()}_${cues.length}_${Math.random().toString(36).slice(2, 6)}`,
      start,
      end,
      originalText: text,
      translatedText: "",
      dubbingStatus: "idle",
    });
  }

  return cues.sort((a, b) => a.start - b.start);
}

export function parseTranscriptToCues(transcript: string, fallbackDuration = 30): SubtitleCue[] {
  const lines = transcript
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const cues: SubtitleCue[] = [];
  const bracketRegex =
    /^\[(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?)\s*[-–>]+\s*(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?)\]\s*(.+)$/;

  for (const line of lines) {
    const match = line.match(bracketRegex);
    if (match) {
      const start = parseTimecode(match[1]);
      const end = Math.max(start + 0.6, parseTimecode(match[2]));
      const text = match[3].trim();
      if (text) {
        cues.push({
          id: `tr_${Date.now()}_${cues.length}`,
          start,
          end,
          originalText: text,
          translatedText: "",
          dubbingStatus: "idle",
        });
      }
    }
  }

  if (cues.length > 0) return cues;

  // Fallback: split sentences evenly across duration
  const sentences = transcript
    .split(/(?<=[.!?。！？])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length === 0) return [];
  const step = Math.max(2, fallbackDuration / sentences.length);
  return sentences.map((text, idx) => ({
    id: `tr_${Date.now()}_${idx}`,
    start: Number((idx * step).toFixed(2)),
    end: Number(Math.min(fallbackDuration, (idx + 1) * step - 0.1).toFixed(2)),
    originalText: text,
    translatedText: "",
    dubbingStatus: "idle",
  }));
}

export function exportSrt(
  cues: SubtitleCue[],
  mode: "translated" | "original" | "bilingual" = "translated"
): string {
  return cues
    .map((cue, idx) => {
      let text = cue.translatedText.trim() || cue.originalText.trim();
      if (mode === "original") {
        text = cue.originalText.trim();
      } else if (mode === "bilingual") {
        const orig = cue.originalText.trim();
        const trans = cue.translatedText.trim();
        text = trans && orig ? `${trans}\n${orig}` : trans || orig;
      }
      return `${idx + 1}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${text}`;
    })
    .join("\n\n");
}

export function exportVtt(
  cues: SubtitleCue[],
  mode: "translated" | "original" | "bilingual" = "translated"
): string {
  const body = cues
    .map((cue) => {
      let text = cue.translatedText.trim() || cue.originalText.trim();
      if (mode === "original") {
        text = cue.originalText.trim();
      } else if (mode === "bilingual") {
        const orig = cue.originalText.trim();
        const trans = cue.translatedText.trim();
        text = trans && orig ? `${trans}\n${orig}` : trans || orig;
      }
      return `${formatVttTime(cue.start)} --> ${formatVttTime(cue.end)}\n${text}`;
    })
    .join("\n\n");
  return `WEBVTT\n\n${body}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function normalizeTextForCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s.,!?;:'"“”‘’、。！？，；：\-—…()\[\]【】]/g, "")
    .trim();
}
