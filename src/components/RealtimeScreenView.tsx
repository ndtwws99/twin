import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Copy,
  Loader2,
  Monitor,
  Play,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  CropRegion,
  DemoClipId,
  RealtimeLogEntry,
  SOURCE_LANGUAGES,
  SubtitleCue,
  TARGET_LANGUAGES,
  TRANSLATION_STYLES,
  TTS_STYLES,
  TTS_VOICES,
} from "../types";
import { DEMO_CLIPS, drawDemoVideoFrame } from "../utils/demoVideo";
import { captureCropFromSource, computeFingerprintDiff } from "../utils/frameCapture";
import { base64WavToBlob } from "../utils/audioWav";
import { formatDisplayTime, normalizeTextForCompare } from "../utils/srt";
import { generateSpeechWav, ocrAndTranslateFrame } from "../services/api";
import { RegionOverlay } from "./RegionOverlay";

interface RealtimeScreenViewProps {
  cropRegion: CropRegion;
  setCropRegion: (r: CropRegion) => void;
  sourceLang: string;
  setSourceLang: (v: string) => void;
  targetLang: string;
  setTargetLang: (v: string) => void;
  translationStyle: string;
  setTranslationStyle: (v: string) => void;
  glossary: string;
  demoClipId: DemoClipId;
  onSelectDemoClip: (id: DemoClipId) => void;
  onExportLogsToEditor: (cues: SubtitleCue[]) => void;
}

type InputSourceMode = "demo" | "screen";
type RealtimeTtsEngine = "gemini" | "browser";

export const RealtimeScreenView: React.FC<RealtimeScreenViewProps> = ({
  cropRegion,
  setCropRegion,
  sourceLang,
  setSourceLang,
  targetLang,
  setTargetLang,
  translationStyle,
  setTranslationStyle,
  glossary,
  demoClipId,
  onSelectDemoClip,
  onExportLogsToEditor,
}) => {
  const screenVideoRef = useRef<HTMLVideoElement>(null);
  const demoCanvasRef = useRef<HTMLCanvasElement>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  const [sourceMode, setSourceMode] = useState<InputSourceMode>("demo");
  const [screenActive, setScreenActive] = useState(false);
  const [demoTime, setDemoTime] = useState(0.5);
  const [isRealtimeRunning, setIsRealtimeRunning] = useState(false);
  const [isBusyFrame, setIsBusyFrame] = useState(false);

  const [intervalMs, setIntervalMs] = useState(1800);
  const [noiseFilter, setNoiseFilter] = useState(20);
  const [enableTts, setEnableTts] = useState(true);
  const [ttsEngine, setTtsEngine] = useState<RealtimeTtsEngine>("gemini");
  const [voiceName, setVoiceName] = useState("Kore");
  const [ttsRate, setTtsRate] = useState(1.05);
  const [ttsPitch, setTtsPitch] = useState(1.0);

  const [liveOriginal, setLiveOriginal] = useState("");
  const [liveTranslated, setLiveTranslated] = useState("");
  const [liveLang, setLiveLang] = useState("");
  const [logs, setLogs] = useState<RealtimeLogEntry[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const prevFingerprintRef = useRef<Uint8Array | null>(null);
  const lastNormalizedTextRef = useRef<string>("");
  const inFlightRef = useRef(false);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);

  const activeClip = DEMO_CLIPS[demoClipId];

  // Clean up screen stream & audio on unmount
  useEffect(() => {
    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Draw demo canvas continuously when in demo mode
  useEffect(() => {
    if (sourceMode !== "demo") return;
    const canvas = demoCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawDemoVideoFrame(ctx, canvas.width, canvas.height, demoClipId, demoTime);
  }, [sourceMode, demoClipId, demoTime]);

  // Animate demo stream continuously while realtime translation is active
  useEffect(() => {
    if (sourceMode !== "demo" || !isRealtimeRunning) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      setDemoTime((prev) => (prev + dt) % activeClip.duration);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [sourceMode, isRealtimeRunning, activeClip.duration]);

  const speakRealtime = async (text: string) => {
    if (!enableTts || !text.trim()) return;

    if (ttsEngine === "browser" && typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = targetLang === "vi" ? "vi-VN" : targetLang;
      utter.rate = ttsRate;
      utter.pitch = ttsPitch;
      window.speechSynthesis.speak(utter);
      return;
    }

    try {
      const { audioBase64 } = await generateSpeechWav({
        text,
        voiceName,
        style: TTS_STYLES[0].value,
      });
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
      }
      const url = URL.createObjectURL(base64WavToBlob(audioBase64));
      const audio = new Audio(url);
      audio.playbackRate = ttsRate;
      audio.onended = () => URL.revokeObjectURL(url);
      activeAudioRef.current = audio;
      audio.play().catch(() => {});
    } catch {
      // Fallback silently to browser TTS if Gemini TTS temporarily throttles during rapid realtime playback
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = targetLang === "vi" ? "vi-VN" : targetLang;
        utter.rate = ttsRate;
        window.speechSynthesis.speak(utter);
      }
    }
  };

  // Realtime scanning interval loop
  useEffect(() => {
    if (!isRealtimeRunning) return;

    const runCaptureCycle = async () => {
      if (inFlightRef.current) return;
      const src =
        sourceMode === "screen" ? screenVideoRef.current : demoCanvasRef.current;
      if (!src) return;

      const captured = captureCropFromSource(src, cropRegion, noiseFilter);
      if (!captured) return;

      const diff = computeFingerprintDiff(prevFingerprintRef.current, captured.fingerprint);
      if (diff < 0.022 && lastNormalizedTextRef.current) {
        return;
      }
      prevFingerprintRef.current = captured.fingerprint;

      inFlightRef.current = true;
      setIsBusyFrame(true);
      try {
        const res = await ocrAndTranslateFrame({
          imageBase64: captured.dataUrl,
          sourceLang,
          targetLang,
          style: translationStyle,
          glossary,
          previousContext: liveTranslated,
          translate: true,
        });

        if (res.hasSubtitle && res.originalText) {
          const norm = normalizeTextForCompare(res.originalText);
          if (norm && norm !== lastNormalizedTextRef.current) {
            lastNormalizedTextRef.current = norm;
            setLiveOriginal(res.originalText);
            setLiveTranslated(res.translatedText || res.originalText);
            setLiveLang(res.detectedLang || sourceLang);

            const entry: RealtimeLogEntry = {
              id: `rt_${Date.now()}`,
              timestamp: Date.now(),
              videoTime: sourceMode === "demo" ? demoTime : undefined,
              originalText: res.originalText,
              translatedText: res.translatedText || res.originalText,
              detectedLang: res.detectedLang || sourceLang,
            };
            setLogs((prev) => [entry, ...prev].slice(0, 60));

            if (enableTts && res.translatedText) {
              speakRealtime(res.translatedText);
            }
          }
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Lỗi quét dịch thời gian thực.");
      } finally {
        inFlightRef.current = false;
        setIsBusyFrame(false);
      }
    };

    // Run once immediately, then on interval
    runCaptureCycle();
    const timer = window.setInterval(runCaptureCycle, intervalMs);
    return () => window.clearInterval(timer);
  }, [
    isRealtimeRunning,
    sourceMode,
    cropRegion,
    noiseFilter,
    sourceLang,
    targetLang,
    translationStyle,
    glossary,
    intervalMs,
    enableTts,
    ttsEngine,
    voiceName,
    ttsRate,
    ttsPitch,
  ]);

  const startScreenShare = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setErrorMsg(
        "Trình duyệt không hỗ trợ chia sẻ màn hình (getDisplayMedia). Bạn có thể dùng luồng Video mẫu để kiểm thử dịch Realtime."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 15 },
        audio: false,
      });

      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      mediaStreamRef.current = stream;
      setSourceMode("screen");
      setScreenActive(true);

      const videoEl = screenVideoRef.current;
      if (videoEl) {
        videoEl.srcObject = stream;
        await videoEl.play();
      }

      stream.getVideoTracks()[0].addEventListener("ended", () => {
        setScreenActive(false);
        setIsRealtimeRunning(false);
        setSourceMode("demo");
      });
    } catch {
      setErrorMsg("Đã hủy chọn cửa sổ/tab chia sẻ màn hình.");
    }
  };

  const stopScreenShare = () => {
    setIsRealtimeRunning(false);
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setScreenActive(false);
    setSourceMode("demo");
  };

  const toggleRealtime = () => {
    setErrorMsg(null);
    if (isRealtimeRunning) {
      setIsRealtimeRunning(false);
      if (activeAudioRef.current) activeAudioRef.current.pause();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    } else {
      prevFingerprintRef.current = null;
      lastNormalizedTextRef.current = "";
      setIsRealtimeRunning(true);
    }
  };

  const handleMoveLogsToEditor = () => {
    if (logs.length === 0) return;
    const chronological = [...logs].reverse();
    const exportedCues: SubtitleCue[] = chronological.map((entry, idx) => {
      const start = entry.videoTime ?? idx * 3;
      const end = start + 2.8;
      return {
        id: `from_rt_${entry.id}`,
        start: Number(start.toFixed(2)),
        end: Number(end.toFixed(2)),
        originalText: entry.originalText,
        translatedText: entry.translatedText,
        dubbingStatus: "idle",
      };
    });
    onExportLogsToEditor(exportedCues);
  };

  const handleCopyLogs = async () => {
    if (logs.length === 0) return;
    const text = [...logs]
      .reverse()
      .map((l) => `${l.originalText}\n→ ${l.translatedText}`)
      .join("\n\n");
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 1800);
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Dịch phụ đề màn hình theo thời gian thực (Realtime)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Chia sẻ tab YouTube, Bilibili, phim ngoại ngữ hoặc dùng luồng mẫu · Khoanh vùng phụ đề · Dịch đè &amp; Đọc TTS trực tiếp
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {screenActive ? (
            <button
              type="button"
              onClick={stopScreenShare}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              Ngắt chia sẻ màn hình
            </button>
          ) : (
            <button
              type="button"
              onClick={startScreenShare}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Monitor className="h-3.5 w-3.5" />
              Chia sẻ màn hình / Tab video
            </button>
          )}

          <button
            type="button"
            onClick={toggleRealtime}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-1.5 text-xs font-medium text-white transition-colors ${
              isRealtimeRunning
                ? "bg-red-600 hover:bg-red-700"
                : "bg-blue-600 hover:bg-blue-700"
            }`}
          >
            {isRealtimeRunning ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" />
                Dừng dịch Realtime
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" />
                Bắt đầu dịch Realtime
              </>
            )}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="font-medium underline">
            Đóng
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT: Live Monitor + Floating Subtitle Overlay (8 cols) */}
        <div className="space-y-4 lg:col-span-8">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {sourceMode === "screen"
                    ? "Luồng màn hình trực tiếp"
                    : `Luồng mẫu: ${activeClip.title}`}
                </span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="text-slate-500 dark:text-slate-400">
                  {isRealtimeRunning
                    ? isBusyFrame
                      ? "Đang nhận diện OCR..."
                      : "Đang theo dõi thay đổi vùng phụ đề"
                    : "Sẵn sàng quét"}
                </span>
              </div>

              {sourceMode === "demo" && (
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                  {(Object.keys(DEMO_CLIPS) as DemoClipId[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        onSelectDemoClip(id);
                        setDemoTime(0.5);
                        prevFingerprintRef.current = null;
                        lastNormalizedTextRef.current = "";
                      }}
                      className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        demoClipId === id
                          ? "bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white"
                          : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                      }`}
                    >
                      {DEMO_CLIPS[id].langBadge}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Live Stage */}
            <div className="relative aspect-video w-full overflow-hidden bg-slate-950">
              <video
                ref={screenVideoRef}
                muted
                playsInline
                className={`h-full w-full object-contain ${sourceMode === "screen" ? "block" : "hidden"}`}
              />
              {sourceMode === "demo" && (
                <canvas
                  ref={demoCanvasRef}
                  width={960}
                  height={540}
                  className="h-full w-full object-contain"
                />
              )}

              <RegionOverlay
                region={cropRegion}
                onChange={setCropRegion}
                visible={true}
                label="Vùng bắt phụ đề Realtime"
                activeScanning={isBusyFrame}
              />
            </div>

            {/* Floating Translated Subtitle Bar (Bong bóng dịch trực tiếp) */}
            <div className="border-t border-slate-200 bg-slate-950 px-5 py-4 text-center dark:border-slate-800">
              <div className="mb-1 flex items-center justify-center gap-2 text-[11px] text-slate-400">
                <span>Bản dịch trực tiếp</span>
                {liveLang && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular uppercase">{liveLang} → {targetLang}</span>
                  </>
                )}
                {isBusyFrame && <Loader2 className="h-3 w-3 animate-spin text-blue-400" />}
              </div>
              {liveTranslated ? (
                <div className="space-y-1">
                  <p className="text-lg font-semibold leading-snug text-white sm:text-xl">
                    {liveTranslated}
                  </p>
                  <p className="text-xs text-slate-400">{liveOriginal}</p>
                </div>
              ) : (
                <p className="py-1 text-sm text-slate-400">
                  Nhấn &ldquo;Bắt đầu dịch Realtime&rdquo; để quét và dịch phụ đề trong khung xanh theo thời gian thực.
                </p>
              )}
            </div>
          </div>

          {/* Realtime OCR & TTS Configuration Strip */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-2">
            <div className="space-y-3">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cấu hình nhận diện &amp; dịch thuật
              </h2>

              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Ngôn ngữ nguồn"
                  value={sourceLang}
                  onChange={(e) => setSourceLang(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {SOURCE_LANGUAGES.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Ngôn ngữ đích"
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {TARGET_LANGUAGES.map((l) => (
                    <option key={l.value} value={l.value}>
                      → {l.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Phong cách dịch"
                  value={translationStyle}
                  onChange={(e) => setTranslationStyle(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {TRANSLATION_STYLES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Chu kỳ quét"
                  value={intervalMs}
                  onChange={(e) => setIntervalMs(Number(e.target.value))}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value={1200}>Quét mỗi 1.2 giây</option>
                  <option value={1800}>Quét mỗi 1.8 giây</option>
                  <option value={2600}>Quét mỗi 2.6 giây</option>
                </select>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span>Bộ lọc nhiễu nền OCR</span>
                  <span className="font-mono-tabular">{noiseFilter}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={90}
                  step={5}
                  value={noiseFilter}
                  onChange={(e) => setNoiseFilter(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
            </div>

            {/* TTS Realtime Settings */}
            <div className="space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800 sm:border-t-0 sm:border-l sm:pl-4 sm:pt-0">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Thuyết minh trực tiếp (TTS Realtime)
                </h2>
                <button
                  type="button"
                  onClick={() => setEnableTts((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                    enableTts
                      ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                      : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                  }`}
                >
                  {enableTts ? (
                    <>
                      <Volume2 className="h-3.5 w-3.5" /> Đang bật
                    </>
                  ) : (
                    <>
                      <VolumeX className="h-3.5 w-3.5" /> Đang tắt
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Bộ tổng hợp giọng nói"
                  value={ttsEngine}
                  onChange={(e) => setTtsEngine(e.target.value as RealtimeTtsEngine)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="gemini">Gemini AI Voice (Tự nhiên)</option>
                  <option value="browser">Trình duyệt (Tức thì)</option>
                </select>

                <select
                  aria-label="Chọn giọng đọc"
                  value={voiceName}
                  disabled={ttsEngine !== "gemini"}
                  onChange={(e) => setVoiceName(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {TTS_VOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="mb-1 flex justify-between text-xs text-slate-600 dark:text-slate-300">
                    <span>Tốc độ đọc</span>
                    <span className="font-mono-tabular">{ttsRate.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.6}
                    step={0.05}
                    value={ttsRate}
                    onChange={(e) => setTtsRate(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs text-slate-600 dark:text-slate-300">
                    <span>Cao độ (Pitch)</span>
                    <span className="font-mono-tabular">{ttsPitch.toFixed(1)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.7}
                    max={1.4}
                    step={0.1}
                    disabled={ttsEngine !== "browser"}
                    value={ttsPitch}
                    onChange={(e) => setTtsPitch(Number(e.target.value))}
                    className="w-full accent-blue-600 disabled:opacity-40"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT: Rolling Realtime Transcript Log (4 cols) */}
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Nhật ký dịch trực tiếp
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">{logs.length}</span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={logs.length === 0}
                onClick={handleCopyLogs}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Copy className="h-3.5 w-3.5" />
                {copiedNotice ? "Đã chép" : "Chép"}
              </button>
              <button
                type="button"
                disabled={logs.length === 0}
                onClick={() => setLogs([])}
                aria-label="Xóa nhật ký"
                className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:bg-red-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-[520px] flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {logs.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Chưa có câu dịch nào
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Các câu phụ đề nhận diện được trong quá trình xem sẽ tự động ghi lại tại đây để bạn theo dõi hoặc chuyển sang biên tập SRT.
                </p>
              </div>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} className="px-4 py-3">
                  <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-mono-tabular">
                      {entry.videoTime !== undefined
                        ? formatDisplayTime(entry.videoTime)
                        : new Date(entry.timestamp).toLocaleTimeString("vi-VN")}
                    </span>
                    <button
                      type="button"
                      onClick={() => speakRealtime(entry.translatedText)}
                      className="text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Đọc lại
                    </button>
                  </div>
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    {entry.translatedText}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {entry.originalText}
                  </p>
                </div>
              ))
            )}
          </div>

          <div className="border-t border-slate-200 p-3 dark:border-slate-800">
            <button
              type="button"
              disabled={logs.length === 0}
              onClick={handleMoveLogsToEditor}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-600 dark:hover:bg-blue-700"
            >
              Chuyển {logs.length} câu sang Trình biên tập SRT
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
