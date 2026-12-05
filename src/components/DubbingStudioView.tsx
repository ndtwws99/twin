import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Download,
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  Square,
  Volume2,
} from "lucide-react";
import { SubtitleCue, TTS_STYLES, TTS_VOICES } from "../types";
import {
  base64WavToBlob,
  getWavDurationSeconds,
  stitchTimedDubbingWav,
} from "../utils/audioWav";
import { downloadBlob, formatDisplayTime } from "../utils/srt";
import { generateSpeechWav } from "../services/api";

interface DubbingStudioViewProps {
  cues: SubtitleCue[];
  setCues: React.Dispatch<React.SetStateAction<SubtitleCue[]>>;
  onBackToVideo: () => void;
}

const SAMPLE_DUB_CUES: SubtitleCue[] = [
  {
    id: "dub_sample_1",
    start: 0.4,
    end: 3.3,
    originalText: "今日はいい天気ですね。",
    translatedText: "Hôm nay thời tiết thật đẹp phải không?",
    dubbingStatus: "idle",
  },
  {
    id: "dub_sample_2",
    start: 3.7,
    end: 6.8,
    originalText: "この街の夜は本当に綺麗だ。",
    translatedText: "Màn đêm ở thành phố này thực sự quá đỗi lung linh.",
    dubbingStatus: "idle",
  },
  {
    id: "dub_sample_3",
    start: 7.2,
    end: 10.3,
    originalText: "もう少しだけ一緒に歩いてくれない？",
    translatedText: "Cậu đi dạo cùng mình thêm một chút nữa được không?",
    dubbingStatus: "idle",
  },
  {
    id: "dub_sample_4",
    start: 10.7,
    end: 13.4,
    originalText: "忘れないよ、今日見たこの景色のことを。",
    translatedText: "Mình sẽ không bao giờ quên khung cảnh mà chúng ta thấy hôm nay.",
    dubbingStatus: "idle",
  },
];

export const DubbingStudioView: React.FC<DubbingStudioViewProps> = ({
  cues,
  setCues,
  onBackToVideo,
}) => {
  const [voiceName, setVoiceName] = useState("Kore");
  const [ttsStyle, setTtsStyle] = useState(TTS_STYLES[0].value);
  const [playbackRate, setPlaybackRate] = useState(1.0);

  const [quickTestText, setQuickTestText] = useState(
    "Xin chào, đây là giọng thuyết minh tiếng Việt tự nhiên của vTranslate Studio."
  );
  const [isTestingVoice, setIsTestingVoice] = useState(false);

  const [isBatchGenerating, setIsBatchGenerating] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ current: 0, total: 0 });
  const batchAbortRef = useRef<AbortController | null>(null);

  const [playingId, setPlayingId] = useState<string | null>(null);
  const [isPlayingTimeline, setIsPlayingTimeline] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const activeAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
    };
  }, []);

  const stopAudio = () => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    setPlayingId(null);
    setIsPlayingTimeline(false);
  };

  const playBlob = (blob: Blob, id: string, onEnd?: () => void) => {
    stopAudio();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.playbackRate = playbackRate;
    audio.onended = () => {
      URL.revokeObjectURL(url);
      setPlayingId(null);
      setIsPlayingTimeline(false);
      onEnd?.();
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      setPlayingId(null);
      setIsPlayingTimeline(false);
    };
    activeAudioRef.current = audio;
    setPlayingId(id);
    audio.play().catch(() => {
      setPlayingId(null);
    });
  };

  const handleQuickVoiceTest = async () => {
    if (!quickTestText.trim()) return;
    setErrorMsg(null);
    setIsTestingVoice(true);
    try {
      const { audioBase64 } = await generateSpeechWav({
        text: quickTestText.trim(),
        voiceName,
        style: ttsStyle,
      });
      playBlob(base64WavToBlob(audioBase64), "__test__");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Không thể tạo giọng đọc thử.");
    } finally {
      setIsTestingVoice(false);
    }
  };

  const generateCueAudio = async (cue: SubtitleCue, signal?: AbortSignal): Promise<boolean> => {
    const text = (cue.translatedText || cue.originalText).trim();
    if (!text) return false;

    setCues((prev) =>
      prev.map((c) => (c.id === cue.id ? { ...c, dubbingStatus: "generating", dubbingError: undefined } : c))
    );

    try {
      const { audioBase64 } = await generateSpeechWav(
        {
          text,
          voiceName,
          style: ttsStyle,
        },
        signal
      );
      const audioDuration = getWavDurationSeconds(audioBase64);
      setCues((prev) =>
        prev.map((c) =>
          c.id === cue.id
            ? {
                ...c,
                audioBase64,
                audioDuration,
                dubbingStatus: "ready",
                dubbingError: undefined,
              }
            : c
        )
      );
      return true;
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        setCues((prev) =>
          prev.map((c) => (c.id === cue.id ? { ...c, dubbingStatus: "idle" } : c))
        );
        return false;
      }
      const message = err instanceof Error ? err.message : "Lỗi tạo giọng đọc.";
      setCues((prev) =>
        prev.map((c) =>
          c.id === cue.id ? { ...c, dubbingStatus: "error", dubbingError: message } : c
        )
      );
      setErrorMsg(message);
      return false;
    }
  };

  const handleGenerateAll = async (onlyMissing = false) => {
    const targets = cues.filter((c) => {
      const hasText = Boolean((c.translatedText || c.originalText).trim());
      if (!hasText) return false;
      return onlyMissing ? !c.audioBase64 : true;
    });

    if (targets.length === 0) {
      setNoticeMsg("Tất cả câu thoại có nội dung đều đã có giọng thuyết minh.");
      return;
    }

    setErrorMsg(null);
    setNoticeMsg(null);
    const ctrl = new AbortController();
    batchAbortRef.current = ctrl;
    setIsBatchGenerating(true);
    setBatchProgress({ current: 0, total: targets.length });

    let succeeded = 0;
    for (let i = 0; i < targets.length; i++) {
      if (ctrl.signal.aborted) break;
      setBatchProgress({ current: i + 1, total: targets.length });
      const ok = await generateCueAudio(targets[i], ctrl.signal);
      if (ok) succeeded++;
    }

    setIsBatchGenerating(false);
    batchAbortRef.current = null;
    if (succeeded > 0) {
      setNoticeMsg(`Đã tạo xong ${succeeded}/${targets.length} câu thuyết minh AI (WAV 24kHz).`);
    }
  };

  const handleExportMasterWav = () => {
    const lastEnd = cues.reduce((max, c) => Math.max(max, c.end), 5);
    const stitched = stitchTimedDubbingWav(cues, lastEnd);
    if (!stitched) {
      setErrorMsg("Chưa có câu thuyết minh nào được tạo để ghép thành tệp WAV.");
      return;
    }
    downloadBlob(stitched, "vtranslate_thuyet_minh_timeline.wav");
    setNoticeMsg("Đã xuất bản thu thuyết minh đồng bộ mốc thời gian (.wav).");
  };

  const handlePlayFullTimeline = () => {
    if (isPlayingTimeline) {
      stopAudio();
      return;
    }
    const lastEnd = cues.reduce((max, c) => Math.max(max, c.end), 5);
    const stitched = stitchTimedDubbingWav(cues, lastEnd);
    if (!stitched) {
      setErrorMsg("Hãy tạo ít nhất 1 câu thuyết minh để nghe thử dòng thời gian.");
      return;
    }
    setIsPlayingTimeline(true);
    playBlob(stitched, "__timeline__");
  };

  const readyCount = cues.filter((c) => Boolean(c.audioBase64)).length;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Phòng thu Thuyết minh AI &amp; Lồng tiếng Video
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Chuyển đổi phụ đề đã dịch thành giọng thuyết minh tiếng Việt tự nhiên 24kHz · Ghép đúng mốc thời gian từng câu
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onBackToVideo}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Quay lại gắn vào Video
          </button>
          <button
            type="button"
            disabled={readyCount === 0}
            onClick={handleExportMasterWav}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Tải track thuyết minh (.WAV)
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
      {noticeMsg && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span>{noticeMsg}</span>
          <button type="button" onClick={() => setNoticeMsg(null)} className="font-medium underline">
            Đóng
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT: Voice Persona & Quick Voice Lab (4 cols) */}
        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Chọn giọng đọc &amp; sắc thái
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Âm thanh chuẩn phòng thu 24kHz WAV, phát đồng bộ trực tiếp trên video
            </p>

            <div className="mt-3 space-y-2">
              {TTS_VOICES.map((voice) => {
                const selected = voiceName === voice.id;
                return (
                  <button
                    key={voice.id}
                    type="button"
                    onClick={() => setVoiceName(voice.id)}
                    className={`flex w-full items-start justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? "border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40"
                        : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {voice.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {voice.gender} · {voice.role}
                      </div>
                    </div>
                    {selected && (
                      <span className="mt-0.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                        Đang chọn
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Phong cách đọc thuyết minh
                </label>
                <select
                  value={ttsStyle}
                  onChange={(e) => setTtsStyle(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {TTS_STYLES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span>Tốc độ phát nghe thử</span>
                  <span className="font-mono-tabular">{playbackRate.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.8}
                  max={1.4}
                  step={0.05}
                  value={playbackRate}
                  onChange={(e) => setPlaybackRate(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
            </div>
          </div>

          {/* Standalone Quick TTS Test Box */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Thử giọng nhanh
            </h2>
            <textarea
              rows={3}
              value={quickTestText}
              onChange={(e) => setQuickTestText(e.target.value)}
              placeholder="Nhập câu tiếng Việt bất kỳ để nghe thử giọng đọc..."
              className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="button"
              disabled={isTestingVoice || !quickTestText.trim()}
              onClick={handleQuickVoiceTest}
              className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-600 dark:hover:bg-blue-700"
            >
              {isTestingVoice ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Đang tổng hợp giọng nói...
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" />
                  Đọc thử câu này
                </>
              )}
            </button>
          </div>
        </div>

        {/* RIGHT: Synchronized Cue Dubbing Table (8 cols) */}
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Hàng đợi thuyết minh theo mốc thời gian
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">
                {readyCount}/{cues.length} câu hoàn tất
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {readyCount > 0 && (
                <button
                  type="button"
                  onClick={handlePlayFullTimeline}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {isPlayingTimeline ? (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      Dừng nghe
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      Nghe ghép toàn bộ
                    </>
                  )}
                </button>
              )}

              {isBatchGenerating ? (
                <button
                  type="button"
                  onClick={() => batchAbortRef.current?.abort()}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Dừng ({batchProgress.current}/{batchProgress.total})
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={cues.length === 0}
                    onClick={() => handleGenerateAll(true)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    Tạo giọng cho câu chưa có
                  </button>
                  {readyCount > 0 && (
                    <button
                      type="button"
                      onClick={() => handleGenerateAll(false)}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Tạo lại tất cả
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Cue Rows */}
          <div className="max-h-[580px] flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {cues.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <Mic className="mb-3 h-8 w-8 text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Chưa có phụ đề nào để lồng tiếng
                </p>
                <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                  Hãy quét OCR hoặc nhập tệp SRT ở tab &ldquo;Phụ đề Video&rdquo;, hoặc tải nhanh bộ thoại mẫu bên dưới để thử tính năng lồng tiếng ngay.
                </p>
                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCues(SAMPLE_DUB_CUES)}
                    className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    Tải 4 câu thoại mẫu
                  </button>
                  <button
                    type="button"
                    onClick={onBackToVideo}
                    className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Sang tab Phụ đề Video
                  </button>
                </div>
              </div>
            ) : (
              cues.map((cue, idx) => {
                const slotDuration = Math.max(0.4, cue.end - cue.start);
                const audioDur = cue.audioDuration || 0;
                const isOverSlot = audioDur > slotDuration + 0.35;
                const isPlayingRow = playingId === cue.id;
                const displayText = cue.translatedText || cue.originalText;

                return (
                  <div
                    key={cue.id}
                    className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-200">
                          #{String(idx + 1).padStart(2, "0")}
                        </span>
                        <span className="font-mono-tabular">
                          {formatDisplayTime(cue.start)} → {formatDisplayTime(cue.end)} ({slotDuration.toFixed(1)}s)
                        </span>
                        {cue.audioBase64 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-mono-tabular ${
                                isOverSlot
                                  ? "text-amber-600 dark:text-amber-400"
                                  : "text-emerald-600 dark:text-emerald-400"
                              }`}
                            >
                              Giọng đọc {audioDur.toFixed(1)}s{isOverSlot ? " (hơi dài hơn khung)" : ""}
                            </span>
                          </>
                        )}
                        {cue.dubbingError && (
                          <span className="text-red-600 dark:text-red-400">· {cue.dubbingError}</span>
                        )}
                      </div>

                      <input
                        type="text"
                        value={cue.translatedText}
                        onChange={(e) =>
                          setCues((prev) =>
                            prev.map((c) =>
                              c.id === cue.id
                                ? { ...c, translatedText: e.target.value, audioBase64: undefined, dubbingStatus: "idle" }
                                : c
                            )
                          )
                        }
                        placeholder="Nhập lời thuyết minh tiếng Việt..."
                        className="mt-1 w-full rounded border border-transparent bg-transparent py-0.5 text-xs font-medium text-slate-900 focus:border-slate-300 focus:bg-white focus:px-2 focus:outline-none dark:text-slate-100 dark:focus:border-slate-700 dark:focus:bg-slate-950"
                      />
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {cue.audioBase64 && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              isPlayingRow
                                ? stopAudio()
                                : playBlob(base64WavToBlob(cue.audioBase64!), cue.id)
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            {isPlayingRow ? (
                              <Pause className="h-3.5 w-3.5" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                            {isPlayingRow ? "Dừng" : "Nghe"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadBlob(
                                base64WavToBlob(cue.audioBase64!),
                                `cue_${String(idx + 1).padStart(2, "0")}.wav`
                              )
                            }
                            aria-label="Tải tệp WAV câu này"
                            className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        disabled={cue.dubbingStatus === "generating" || !displayText}
                        onClick={() => generateCueAudio(cue)}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-700 dark:hover:bg-slate-600"
                      >
                        {cue.dubbingStatus === "generating" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Mic className="h-3.5 w-3.5" />
                        )}
                        {cue.audioBase64 ? "Tạo lại" : "Tạo giọng"}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
