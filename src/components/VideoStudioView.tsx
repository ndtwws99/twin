import React, { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  Download,
  Film,
  Languages,
  Loader2,
  Pause,
  Play,
  Plus,
  ScanText,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  CropRegion,
  DemoClipId,
  SOURCE_LANGUAGES,
  SubtitleCue,
  SubtitleStyle,
  TARGET_LANGUAGES,
  TRANSLATION_STYLES,
} from "../types";
import { DEMO_CLIPS, drawDemoVideoFrame } from "../utils/demoVideo";
import {
  captureCropFromSource,
  computeFingerprintDiff,
  drawSubtitleOverlayOnCanvas,
} from "../utils/frameCapture";
import {
  downloadBlob,
  exportSrt,
  exportVtt,
  formatDisplayTime,
  normalizeTextForCompare,
  parseSrtOrVtt,
  parseTranscriptToCues,
} from "../utils/srt";
import {
  base64WavToBlob,
  extractAudioWavBase64FromFile,
  stitchTimedDubbingWav,
} from "../utils/audioWav";
import {
  ocrAndTranslateFrame,
  transcribeAudioToText,
  translateBatchSubtitles,
} from "../services/api";
import { RegionOverlay } from "./RegionOverlay";

interface VideoStudioViewProps {
  cues: SubtitleCue[];
  setCues: React.Dispatch<React.SetStateAction<SubtitleCue[]>>;
  videoUrl: string | null;
  videoFile: File | null;
  videoName: string;
  onSelectVideoFile: (file: File) => void;
  demoClipId: DemoClipId;
  onSelectDemoClip: (id: DemoClipId) => void;
  cropRegion: CropRegion;
  setCropRegion: (r: CropRegion) => void;
  subtitleStyle: SubtitleStyle;
  setSubtitleStyle: React.Dispatch<React.SetStateAction<SubtitleStyle>>;
  sourceLang: string;
  setSourceLang: (v: string) => void;
  targetLang: string;
  setTargetLang: (v: string) => void;
  translationStyle: string;
  setTranslationStyle: (v: string) => void;
  glossary: string;
  setGlossary: (v: string) => void;
  onNavigateTab: (tab: "dubbing") => void;
}

export const VideoStudioView: React.FC<VideoStudioViewProps> = ({
  cues,
  setCues,
  videoUrl,
  videoFile,
  videoName,
  onSelectVideoFile,
  demoClipId,
  onSelectDemoClip,
  cropRegion,
  setCropRegion,
  subtitleStyle,
  setSubtitleStyle,
  sourceLang,
  setSourceLang,
  targetLang,
  setTargetLang,
  translationStyle,
  setTranslationStyle,
  glossary,
  setGlossary,
  onNavigateTab,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const demoCanvasRef = useRef<HTMLCanvasElement>(null);
  const srtInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0.8);
  const [duration, setDuration] = useState(DEMO_CLIPS[demoClipId].duration);
  const [isMuted, setIsMuted] = useState(false);
  const [playDubbedPreview, setPlayDubbedPreview] = useState(true);

  const [showCropBox, setShowCropBox] = useState(true);
  const [noiseFilter, setNoiseFilter] = useState(25);
  const [scanIntervalSec, setScanIntervalSec] = useState(1.4);
  const [cropPreviewUrl, setCropPreviewUrl] = useState<string | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState({ current: 0, total: 0, status: "" });
  const scanAbortRef = useRef<AbortController | null>(null);

  const [isTranslatingBatch, setIsTranslatingBatch] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isExportingVideo, setIsExportingVideo] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);

  const [showStylePanel, setShowStylePanel] = useState(false);
  const [showGlossary, setShowGlossary] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Synced dubbing audio playback tracker
  const activeDubAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastTriggeredCueIdRef = useRef<string | null>(null);

  const isDemoMode = !videoUrl;
  const activeDemoClip = DEMO_CLIPS[demoClipId];

  // Reset duration when switching between demo clip and uploaded video
  useEffect(() => {
    if (isDemoMode) {
      setDuration(activeDemoClip.duration);
      setCurrentTime((prev) => Math.min(prev, activeDemoClip.duration));
    }
  }, [isDemoMode, activeDemoClip.duration]);

  // Render demo canvas whenever time or demoClipId updates
  useEffect(() => {
    if (!isDemoMode) return;
    const canvas = demoCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawDemoVideoFrame(ctx, canvas.width, canvas.height, demoClipId, currentTime);
  }, [isDemoMode, demoClipId, currentTime]);

  // Playback loop for Demo Canvas mode
  useEffect(() => {
    if (!isDemoMode || !isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next >= activeDemoClip.duration) {
          setIsPlaying(false);
          return 0;
        }
        return next;
      });
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isDemoMode, isPlaying, activeDemoClip.duration]);

  // Active subtitle cue at current playhead
  const activeCue =
    cues.find((c) => currentTime >= c.start && currentTime <= c.end) || null;

  // Synchronized dubbed audio playback during video play
  useEffect(() => {
    if (!isPlaying || !playDubbedPreview) {
      if (activeDubAudioRef.current) {
        activeDubAudioRef.current.pause();
        activeDubAudioRef.current = null;
      }
      lastTriggeredCueIdRef.current = null;
      return;
    }

    if (activeCue && activeCue.audioBase64 && lastTriggeredCueIdRef.current !== activeCue.id) {
      lastTriggeredCueIdRef.current = activeCue.id;
      if (activeDubAudioRef.current) {
        activeDubAudioRef.current.pause();
      }
      const blobUrl = URL.createObjectURL(base64WavToBlob(activeCue.audioBase64));
      const audio = new Audio(blobUrl);
      audio.onended = () => URL.revokeObjectURL(blobUrl);
      activeDubAudioRef.current = audio;
      audio.play().catch(() => {});
    } else if (!activeCue) {
      lastTriggeredCueIdRef.current = null;
    }
  }, [isPlaying, playDubbedPreview, activeCue]);

  // Update small cropped ROI preview whenever cropRegion, noiseFilter, or paused frame changes
  useEffect(() => {
    if (isPlaying || isScanning) return;
    const timer = window.setTimeout(() => {
      const src = isDemoMode ? demoCanvasRef.current : videoRef.current;
      if (!src) return;
      const cap = captureCropFromSource(src, cropRegion, noiseFilter);
      if (cap) setCropPreviewUrl(cap.dataUrl);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [cropRegion, noiseFilter, currentTime, isDemoMode, demoClipId, isPlaying, isScanning]);

  const togglePlay = () => {
    if (isDemoMode) {
      if (currentTime >= activeDemoClip.duration - 0.1) setCurrentTime(0);
      setIsPlaying((p) => !p);
    } else {
      const v = videoRef.current;
      if (!v) return;
      if (v.paused) {
        v.play().catch(() => {});
      } else {
        v.pause();
      }
    }
  };

  const seekTo = (t: number) => {
    const clamped = Math.max(0, Math.min(duration || 1, t));
    setCurrentTime(clamped);
    lastTriggeredCueIdRef.current = null;
    if (!isDemoMode && videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
  };

  const seekVideoAsync = (v: HTMLVideoElement, t: number): Promise<void> =>
    new Promise((resolve) => {
      const onSeeked = () => {
        v.removeEventListener("seeked", onSeeked);
        resolve();
      };
      v.addEventListener("seeked", onSeeked);
      v.currentTime = t;
    });

  const handleScanCurrentFrame = async () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    const src = isDemoMode ? demoCanvasRef.current : videoRef.current;
    if (!src) return;

    const captured = captureCropFromSource(src, cropRegion, noiseFilter);
    if (!captured) {
      setErrorMsg("Không thể chụp vùng phụ đề từ khung hình hiện tại.");
      return;
    }
    setCropPreviewUrl(captured.dataUrl);
    setIsScanning(true);
    setScanProgress({ current: 1, total: 1, status: "Đang nhận diện OCR & dịch khung hình..." });

    try {
      const result = await ocrAndTranslateFrame({
        imageBase64: captured.dataUrl,
        sourceLang,
        targetLang,
        style: translationStyle,
        glossary,
        translate: true,
      });

      if (!result.hasSubtitle || !result.originalText) {
        setNoticeMsg(
          "Không phát hiện chữ phụ đề trong vùng khoanh hiện tại. Hãy điều chỉnh lại khung OCR."
        );
      } else {
        const start = Number(Math.max(0, currentTime - 0.2).toFixed(2));
        const end = Number(Math.min(duration || currentTime + 3, currentTime + 2.6).toFixed(2));
        const newCue: SubtitleCue = {
          id: `ocr_${Date.now()}`,
          start,
          end,
          originalText: result.originalText,
          translatedText: result.translatedText,
          dubbingStatus: "idle",
        };
        setCues((prev) => [...prev, newCue].sort((a, b) => a.start - b.start));
        setNoticeMsg(`Đã trích xuất và dịch 1 câu phụ đề tại ${formatDisplayTime(currentTime)}.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Lỗi nhận diện OCR.");
    } finally {
      setIsScanning(false);
    }
  };

  const handleFullVideoOcrScan = async () => {
    setErrorMsg(null);
    setNoticeMsg(null);

    const totalDur = isDemoMode ? activeDemoClip.duration : videoRef.current?.duration || 0;
    if (!totalDur || totalDur <= 0) {
      setErrorMsg("Chưa xác định được thời lượng video để quét OCR.");
      return;
    }

    if (!isDemoMode && videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
    setIsPlaying(false);

    const abortCtrl = new AbortController();
    scanAbortRef.current = abortCtrl;
    setIsScanning(true);

    // Sample timestamps evenly (capped at 45 steps for fast interactive turnaround)
    const step = Math.max(scanIntervalSec, totalDur / 45);
    const sampleTimes: number[] = [];
    for (let t = 0.5; t < totalDur - 0.15; t += step) {
      sampleTimes.push(Number(t.toFixed(2)));
    }

    const extracted: SubtitleCue[] = [];
    let prevFingerprint: Uint8Array | null = null;
    let lastContext = "";

    try {
      for (let i = 0; i < sampleTimes.length; i++) {
        if (abortCtrl.signal.aborted) break;
        const t = sampleTimes[i];
        setCurrentTime(t);
        setScanProgress({
          current: i + 1,
          total: sampleTimes.length,
          status: `Đang phân tích khung ${i + 1}/${sampleTimes.length} (${formatDisplayTime(t)})`,
        });

        let srcElement: HTMLVideoElement | HTMLCanvasElement | null = null;
        if (isDemoMode) {
          const canvas = demoCanvasRef.current;
          if (canvas) {
            const ctx = canvas.getContext("2d");
            if (ctx) drawDemoVideoFrame(ctx, canvas.width, canvas.height, demoClipId, t);
            srcElement = canvas;
          }
        } else if (videoRef.current) {
          await seekVideoAsync(videoRef.current, t);
          srcElement = videoRef.current;
        }

        if (!srcElement) continue;
        const captured = captureCropFromSource(srcElement, cropRegion, noiseFilter);
        if (!captured) continue;
        setCropPreviewUrl(captured.dataUrl);

        // Skip redundant OCR if pixel region barely changed from previous sampled frame
        const diff = computeFingerprintDiff(prevFingerprint, captured.fingerprint);
        prevFingerprint = captured.fingerprint;
        if (diff < 0.025 && extracted.length > 0) {
          extracted[extracted.length - 1].end = Number(Math.min(totalDur, t + step * 0.85).toFixed(2));
          continue;
        }

        const ocrRes = await ocrAndTranslateFrame(
          {
            imageBase64: captured.dataUrl,
            sourceLang,
            targetLang,
            style: translationStyle,
            glossary,
            previousContext: lastContext,
            translate: true,
          },
          abortCtrl.signal
        );

        if (!ocrRes.hasSubtitle || !ocrRes.originalText) {
          continue;
        }

        const normNew = normalizeTextForCompare(ocrRes.originalText);
        const lastCue = extracted[extracted.length - 1];
        const normPrev = lastCue ? normalizeTextForCompare(lastCue.originalText) : "";

        if (lastCue && normNew && normNew === normPrev) {
          // Extend active subtitle duration cleanly
          lastCue.end = Number(Math.min(totalDur, t + step * 0.85).toFixed(2));
        } else {
          if (lastCue && lastCue.end > t - 0.1) {
            lastCue.end = Number(Math.max(lastCue.start + 0.4, t - 0.1).toFixed(2));
          }
          extracted.push({
            id: `scan_${Date.now()}_${extracted.length}`,
            start: Number(Math.max(0, t - 0.25).toFixed(2)),
            end: Number(Math.min(totalDur, t + step * 0.9).toFixed(2)),
            originalText: ocrRes.originalText,
            translatedText: ocrRes.translatedText,
            dubbingStatus: "idle",
          });
          lastContext = `${ocrRes.originalText} -> ${ocrRes.translatedText}`;
        }

        setCues([...extracted]);
      }

      if (extracted.length > 0) {
        setNoticeMsg(
          `Hoàn tất bóc tách ${extracted.length} câu phụ đề Hardsub và dịch ngữ cảnh sang ${
            TARGET_LANGUAGES.find((l) => l.value === targetLang)?.label || targetLang
          }.`
        );
      } else if (!abortCtrl.signal.aborted) {
        setNoticeMsg("Không tìm thấy phụ đề cứng trong vùng đã chọn. Hãy kéo khung OCR đúng vị trí chữ.");
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        setErrorMsg(err instanceof Error ? err.message : "Đã xảy ra lỗi khi quét OCR video.");
      }
    } finally {
      setIsScanning(false);
      scanAbortRef.current = null;
    }
  };

  const stopScan = () => {
    scanAbortRef.current?.abort();
    setIsScanning(false);
  };

  const handleTranscribeAudio = async () => {
    if (!videoFile) {
      setErrorMsg("Tính năng nhận diện giọng nói yêu cầu tải lên tệp video/âm thanh từ máy của bạn.");
      return;
    }
    setErrorMsg(null);
    setNoticeMsg(null);
    setIsTranscribing(true);

    try {
      const { base64, duration: clipDur } = await extractAudioWavBase64FromFile(videoFile, 90);
      const { transcript } = await transcribeAudioToText({
        audioBase64: base64,
        mimeType: "audio/wav",
        sourceLang,
      });
      const parsed = parseTranscriptToCues(transcript, clipDur);
      if (parsed.length === 0) {
        setNoticeMsg("Không phát hiện lời thoại rõ ràng trong đoạn âm thanh.");
      } else {
        setCues(parsed);
        setNoticeMsg(
          `Đã tách ${parsed.length} dòng thoại từ âm thanh video. Nhấn "Dịch toàn bộ bằng AI" để dịch ngữ cảnh.`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Không thể tách âm thanh hoặc nhận diện lời thoại."
      );
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleBatchTranslate = async () => {
    if (cues.length === 0) {
      setErrorMsg("Chưa có câu phụ đề nào để dịch.");
      return;
    }
    setErrorMsg(null);
    setNoticeMsg(null);
    setIsTranslatingBatch(true);

    try {
      const items = cues
        .filter((c) => c.originalText.trim().length > 0)
        .map((c) => ({ id: c.id, text: c.originalText }));

      const { translations } = await translateBatchSubtitles({
        items,
        sourceLang,
        targetLang,
        style: translationStyle,
        glossary,
      });

      const map = new Map(translations.map((t) => [t.id, t.translatedText]));
      setCues((prev) =>
        prev.map((cue) =>
          map.has(cue.id)
            ? {
                ...cue,
                translatedText: map.get(cue.id) || cue.translatedText,
                audioBase64: undefined,
                dubbingStatus: "idle",
              }
            : cue
        )
      );
      setNoticeMsg(`Đã biên dịch đồng bộ ${translations.length} câu phụ đề theo ngữ cảnh.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Lỗi khi dịch hàng loạt phụ đề.");
    } finally {
      setIsTranslatingBatch(false);
    }
  };

  const handleImportSrt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseSrtOrVtt(text);
    if (parsed.length === 0) {
      setErrorMsg("Tệp SRT/VTT không đúng định dạng hoặc không có nội dung.");
    } else {
      setErrorMsg(null);
      setCues(parsed);
      setNoticeMsg(`Đã nhập ${parsed.length} dòng phụ đề từ ${file.name}.`);
    }
    e.target.value = "";
  };

  const handleExportBurnedVideo = async () => {
    if (typeof MediaRecorder === "undefined") {
      setErrorMsg("Trình duyệt hiện tại không hỗ trợ MediaRecorder để xuất video.");
      return;
    }
    const totalDur = isDemoMode ? activeDemoClip.duration : videoRef.current?.duration || 0;
    if (!totalDur) return;

    setErrorMsg(null);
    setNoticeMsg(null);
    setIsPlaying(false);
    setIsExportingVideo(true);
    setExportProgress(0);

    try {
      const outW = isDemoMode ? 960 : Math.min(1280, videoRef.current?.videoWidth || 960);
      const outH = isDemoMode ? 540 : Math.min(720, videoRef.current?.videoHeight || 540);
      const exportCanvas = document.createElement("canvas");
      exportCanvas.width = outW;
      exportCanvas.height = outH;
      const ctx = exportCanvas.getContext("2d");
      if (!ctx) throw new Error("Không khởi tạo được bộ dựng khung hình Canvas.");

      const videoStream = exportCanvas.captureStream(25);
      const combinedTracks = [...videoStream.getVideoTracks()];

      // If dubbed cues exist, mix timed WAV track into the exported WebM video
      let audioCtx: AudioContext | null = null;
      const dubbedWavBlob = stitchTimedDubbingWav(cues, totalDur);
      if (dubbedWavBlob) {
        audioCtx = new AudioContext();
        const arrBuf = await dubbedWavBlob.arrayBuffer();
        const decoded = await audioCtx.decodeAudioData(arrBuf);
        const dest = audioCtx.createMediaStreamDestination();
        const srcNode = audioCtx.createBufferSource();
        srcNode.buffer = decoded;
        srcNode.connect(dest);
        combinedTracks.push(...dest.stream.getAudioTracks());
        srcNode.start(0);
      }

      const mixedStream = new MediaStream(combinedTracks);
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
        ? "video/webm;codecs=vp9,opus"
        : "video/webm";
      const recorder = new MediaRecorder(mixedStream, { mimeType });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const recordingDone = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: "video/webm" }));
      });

      recorder.start(250);

      const startWall = performance.now();
      if (!isDemoMode && videoRef.current) {
        videoRef.current.currentTime = 0;
        videoRef.current.muted = true;
        await videoRef.current.play();
      }

      await new Promise<void>((resolve) => {
        const renderLoop = () => {
          const elapsed = isDemoMode
            ? (performance.now() - startWall) / 1000
            : videoRef.current?.currentTime || 0;

          if (elapsed >= totalDur || (!isDemoMode && videoRef.current?.ended)) {
            setExportProgress(100);
            resolve();
            return;
          }

          if (isDemoMode) {
            drawDemoVideoFrame(ctx, outW, outH, demoClipId, elapsed);
          } else if (videoRef.current) {
            ctx.drawImage(videoRef.current, 0, 0, outW, outH);
          }

          const cueAtTime = cues.find((c) => elapsed >= c.start && elapsed <= c.end) || null;
          drawSubtitleOverlayOnCanvas(ctx, outW, outH, cueAtTime, subtitleStyle);

          setExportProgress(Math.min(99, Math.round((elapsed / totalDur) * 100)));
          requestAnimationFrame(renderLoop);
        };
        requestAnimationFrame(renderLoop);
      });

      if (!isDemoMode && videoRef.current) {
        videoRef.current.pause();
        videoRef.current.muted = isMuted;
      }

      recorder.stop();
      const outBlob = await recordingDone;
      if (audioCtx) await audioCtx.close();

      const safeBase = (videoName || "vtranslate_video").replace(/\.[^.]+$/, "");
      downloadBlob(outBlob, `${safeBase}_vi_sub.webm`);
      setNoticeMsg(
        dubbedWavBlob
          ? "Đã xuất video gắn phụ đề kèm giọng thuyết minh AI (.webm)."
          : "Đã xuất video gắn phụ đề mới (.webm)."
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Không thể xuất video lúc này.");
    } finally {
      setIsExportingVideo(false);
      setExportProgress(0);
    }
  };

  const updateCueField = (
    id: string,
    field: "originalText" | "translatedText" | "start" | "end",
    value: string | number
  ) => {
    setCues((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        if (field === "translatedText") {
          return { ...c, translatedText: String(value), audioBase64: undefined, dubbingStatus: "idle" };
        }
        return { ...c, [field]: value };
      })
    );
  };

  const addNewCue = () => {
    const start = Number(currentTime.toFixed(2));
    const end = Number(Math.min(duration || start + 3, start + 2.8).toFixed(2));
    setCues((prev) =>
      [
        ...prev,
        {
          id: `manual_${Date.now()}`,
          start,
          end,
          originalText: "",
          translatedText: "",
          dubbingStatus: "idle" as const,
        },
      ].sort((a, b) => a.start - b.start)
    );
  };

  const deleteCue = (id: string) => {
    setCues((prev) => prev.filter((c) => c.id !== id));
  };

  const dubbedCount = cues.filter((c) => Boolean(c.audioBase64)).length;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
      {/* Compact Workspace Sub-Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Bóc tách phụ đề Hardsub &amp; Biên tập Video
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Khoanh vùng phụ đề cứng trên khung hình · Quét OCR đa ngôn ngữ · Dịch ngữ cảnh &amp; Xuất video
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onSelectVideoFile(f);
              e.target.value = "";
            }}
          />
          <input
            ref={srtInputRef}
            type="file"
            accept=".srt,.vtt"
            className="hidden"
            onChange={handleImportSrt}
          />
          <button
            type="button"
            onClick={() => videoInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            Tải video cục bộ
          </button>
          <button
            type="button"
            onClick={() => srtInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Film className="h-3.5 w-3.5" />
            Nhập .SRT / .VTT
          </button>
          <button
            type="button"
            disabled={isExportingVideo}
            onClick={handleExportBurnedVideo}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
          >
            {isExportingVideo ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Đang xuất {exportProgress}%
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" />
                Xuất Video (.webm)
              </>
            )}
          </button>
        </div>
      </div>

      {/* Feedback Banners */}
      {errorMsg && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="font-medium underline"
          >
            Đóng
          </button>
        </div>
      )}
      {noticeMsg && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span>{noticeMsg}</span>
          <button
            type="button"
            onClick={() => setNoticeMsg(null)}
            className="font-medium underline"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Main 12-Column Studio Split */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT: Video Preview Stage + OCR Controls (7 cols) */}
        <div className="space-y-4 lg:col-span-7">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {/* Demo Clip Selector / Active Video Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {videoUrl ? videoName : activeDemoClip.title}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                  {videoUrl ? "Video cục bộ" : activeDemoClip.langBadge}
                </span>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                {(Object.keys(DEMO_CLIPS) as DemoClipId[]).map((id) => {
                  const clip = DEMO_CLIPS[id];
                  const active = isDemoMode && demoClipId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSelectDemoClip(id)}
                      className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? "bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white"
                          : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                      }`}
                    >
                      Mẫu {clip.langBadge.split(" ")[0]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 16:9 Viewport Stage */}
            <div className="relative aspect-video w-full overflow-hidden bg-slate-950">
              {isDemoMode ? (
                <canvas
                  ref={demoCanvasRef}
                  width={960}
                  height={540}
                  className="h-full w-full object-contain"
                />
              ) : (
                <video
                  ref={videoRef}
                  src={videoUrl || undefined}
                  muted={isMuted}
                  playsInline
                  className="h-full w-full object-contain"
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur)) setDuration(dur);
                  }}
                  onTimeUpdate={(e) => {
                    if (!isScanning) setCurrentTime(e.currentTarget.currentTime);
                  }}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                />
              )}

              {/* Draggable OCR Region Box */}
              <RegionOverlay
                region={cropRegion}
                onChange={setCropRegion}
                visible={showCropBox}
                activeScanning={isScanning}
              />

              {/* Live Translated Subtitle Preview Overlay */}
              {activeCue && (activeCue.translatedText || activeCue.originalText) && (
                <div
                  className="pointer-events-none absolute inset-x-4 z-10 flex justify-center text-center"
                  style={{ bottom: `${subtitleStyle.bottomMargin}%` }}
                >
                  <div
                    className="max-w-[90%] rounded-lg px-4 py-1.5 leading-snug"
                    style={{
                      backgroundColor: `rgba(10, 15, 28, ${subtitleStyle.bgOpacity})`,
                      color: subtitleStyle.textColor,
                      fontSize: `${Math.max(13, Math.round(subtitleStyle.fontSize * 0.88))}px`,
                      fontWeight: subtitleStyle.bold ? 700 : 500,
                    }}
                  >
                    {subtitleStyle.showBilingual &&
                      activeCue.translatedText &&
                      activeCue.originalText && (
                        <div className="mb-0.5 text-[0.76em] font-normal text-slate-300">
                          {activeCue.originalText}
                        </div>
                      )}
                    <div>{activeCue.translatedText || activeCue.originalText}</div>
                  </div>
                </div>
              )}
            </div>

            {/* Timeline Scrubber & Transport Controls */}
            <div className="border-t border-slate-200 px-4 py-3 dark:border-slate-800">
              {/* Visual Cue Marker Bar */}
              <div className="relative mb-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                {cues.map((cue) => {
                  const left = duration > 0 ? (cue.start / duration) * 100 : 0;
                  const width =
                    duration > 0 ? Math.max(1.2, ((cue.end - cue.start) / duration) * 100) : 2;
                  return (
                    <div
                      key={cue.id}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      className={`absolute top-0 bottom-0 rounded-full ${
                        cue.audioBase64
                          ? "bg-emerald-500/80"
                          : cue.translatedText
                            ? "bg-blue-600/80"
                            : "bg-slate-400/70"
                      }`}
                    />
                  );
                })}
                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  step={0.05}
                  value={currentTime}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  aria-label="Thanh tua thời gian video"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
                <div
                  style={{ left: `${duration > 0 ? (currentTime / duration) * 100 : 0}%` }}
                  className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-slate-900 dark:bg-white"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
                    aria-label={isPlaying ? "Tạm dừng" : "Phát video"}
                  >
                    {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  </button>
                  <span className="font-mono-tabular text-xs text-slate-600 dark:text-slate-300">
                    {formatDisplayTime(currentTime)} / {formatDisplayTime(duration)}
                  </span>
                  {!isDemoMode && (
                    <button
                      type="button"
                      onClick={() => setIsMuted((m) => !m)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      aria-label={isMuted ? "Bật tiếng" : "Tắt tiếng"}
                    >
                      {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {dubbedCount > 0 && (
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={playDubbedPreview}
                        onChange={(e) => setPlayDubbedPreview(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      Nghe thuyết minh AI ({dubbedCount})
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowCropBox((s) => !s)}
                    className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      showCropBox
                        ? "border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300"
                        : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    {showCropBox ? "Ẩn khung OCR" : "Hiện khung OCR"}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* OCR Pipeline & Background Filter Control Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Trình quét phụ đề cứng (Hardsub OCR)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tự động dò khung hình thay đổi, lọc nhiễu nền và trích xuất câu thoại thành tệp SRT
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isScanning ? (
                  <button
                    type="button"
                    onClick={stopScan}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-red-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-700"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    Dừng quét
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleScanCurrentFrame}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <ScanText className="h-3.5 w-3.5" />
                      Quét khung hiện tại
                    </button>
                    <button
                      type="button"
                      onClick={handleFullVideoOcrScan}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Quét OCR toàn video
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Active Scan Progress */}
            {isScanning && (
              <div className="mt-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                    {scanProgress.status}
                  </span>
                  <span className="font-mono-tabular text-slate-500">
                    {scanProgress.total > 0
                      ? `${Math.round((scanProgress.current / scanProgress.total) * 100)}%`
                      : "0%"}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all duration-200"
                    style={{
                      width: `${
                        scanProgress.total > 0
                          ? Math.round((scanProgress.current / scanProgress.total) * 100)
                          : 10
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Noise Filter + Scan Interval + Cropped Region Preview */}
            <div className="mt-3.5 grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="space-y-3 sm:col-span-7">
                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <label
                      htmlFor="noise-filter-slider"
                      className="font-medium text-slate-700 dark:text-slate-300"
                    >
                      Bộ lọc nhiễu chữ nền
                    </label>
                    <span className="font-mono-tabular text-slate-500">{noiseFilter}%</span>
                  </div>
                  <input
                    id="noise-filter-slider"
                    type="range"
                    min={0}
                    max={90}
                    step={5}
                    value={noiseFilter}
                    onChange={(e) => setNoiseFilter(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="scan-interval-select"
                      className="text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Bước quét khung hình:
                    </label>
                    <select
                      id="scan-interval-select"
                      value={scanIntervalSec}
                      onChange={(e) => setScanIntervalSec(Number(e.target.value))}
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <option value={0.8}>0.8 giây (Nhanh / chi tiết)</option>
                      <option value={1.4}>1.4 giây (Cân bằng)</option>
                      <option value={2.2}>2.2 giây (Tiết kiệm)</option>
                    </select>
                  </div>

                  {videoFile && (
                    <button
                      type="button"
                      disabled={isTranscribing}
                      onClick={handleTranscribeAudio}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {isTranscribing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <AudioLines className="h-3.5 w-3.5" />
                      )}
                      Nhận diện lời thoại (Audio → SRT)
                    </button>
                  )}
                </div>
              </div>

              {/* Live Cropped ROI Preview */}
              <div className="sm:col-span-5">
                <div className="mb-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                  Vùng ảnh gửi OCR (sau lọc nền)
                </div>
                <div className="flex h-16 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-950 dark:border-slate-700">
                  {cropPreviewUrl ? (
                    <img
                      src={cropPreviewUrl}
                      alt="Ảnh cắt vùng phụ đề OCR"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-500">Chưa có ảnh xem trước</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT: Subtitle Cue Table & AI Context Translation (5 cols) */}
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          {/* Translation Config Header */}
          <div className="space-y-3 border-b border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Danh sách phụ đề
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">{cues.length} câu</span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowStylePanel((v) => !v)}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Kiểu chữ
                </button>
                <button
                  type="button"
                  onClick={() => setShowGlossary((v) => !v)}
                  className="whitespace-nowrap rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Thuật ngữ
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Ngôn ngữ nguồn"
                value={sourceLang}
                onChange={(e) => setSourceLang(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {SOURCE_LANGUAGES.map((l) => (
                  <option key={l.value} value={l.value}>
                    Nguồn: {l.label}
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
                    Đích: {l.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Phong cách dịch"
                value={translationStyle}
                onChange={(e) => setTranslationStyle(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {TRANSLATION_STYLES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={isTranslatingBatch || cues.length === 0}
                onClick={handleBatchTranslate}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-600 dark:hover:bg-blue-700"
              >
                {isTranslatingBatch ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Languages className="h-3.5 w-3.5" />
                )}
                Dịch lại toàn bộ
              </button>
            </div>

            {/* Collapsible Glossary */}
            {showGlossary && (
              <div className="pt-1">
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Bảng thuật ngữ / Tên nhân vật (mỗi dòng 1 cặp, ví dụ: 林凡 = Lâm Phàm)
                </label>
                <textarea
                  rows={2}
                  value={glossary}
                  onChange={(e) => setGlossary(e.target.value)}
                  placeholder="Ví dụ:&#10;林凡 = Lâm Phàm&#10;仙界 = Tiên Giới"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                />
              </div>
            )}

            {/* Collapsible Subtitle Appearance Controls */}
            {showStylePanel && (
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                    <span>Cỡ chữ</span>
                    <span className="font-mono-tabular">{subtitleStyle.fontSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={14}
                    max={34}
                    value={subtitleStyle.fontSize}
                    onChange={(e) =>
                      setSubtitleStyle((s) => ({ ...s, fontSize: Number(e.target.value) }))
                    }
                    className="w-full accent-blue-600"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                    <span>Vị trí đáy</span>
                    <span className="font-mono-tabular">{subtitleStyle.bottomMargin}%</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={35}
                    value={subtitleStyle.bottomMargin}
                    onChange={(e) =>
                      setSubtitleStyle((s) => ({ ...s, bottomMargin: Number(e.target.value) }))
                    }
                    className="w-full accent-blue-600"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                    <span>Độ đậm nền</span>
                    <span className="font-mono-tabular">
                      {Math.round(subtitleStyle.bgOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(subtitleStyle.bgOpacity * 100)}
                    onChange={(e) =>
                      setSubtitleStyle((s) => ({
                        ...s,
                        bgOpacity: Number(e.target.value) / 100,
                      }))
                    }
                    className="w-full accent-blue-600"
                  />
                </div>
                <div className="flex flex-col justify-center gap-1.5">
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={subtitleStyle.showBilingual}
                      onChange={(e) =>
                        setSubtitleStyle((s) => ({ ...s, showBilingual: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-blue-600"
                    />
                    Hiện phụ đề song ngữ
                  </label>
                  <div className="flex items-center gap-1.5">
                    {["#FFFFFF", "#FDE047", "#7DD3FC"].map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Chọn màu chữ ${hex}`}
                        onClick={() => setSubtitleStyle((s) => ({ ...s, textColor: hex }))}
                        style={{ backgroundColor: hex }}
                        className={`h-4 w-4 rounded-full border ${
                          subtitleStyle.textColor === hex
                            ? "border-blue-600 ring-2 ring-blue-600/30"
                            : "border-slate-400"
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Scrollable Cue List */}
          <div className="max-h-[470px] flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
            {cues.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <ScanText className="mb-3 h-8 w-8 text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Chưa có dòng phụ đề nào
                </p>
                <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
                  Nhấn &ldquo;Quét OCR toàn video&rdquo; để tự động bóc tách phụ đề cứng trên video mẫu hoặc video bạn tải lên, hoặc nhập tệp .SRT có sẵn.
                </p>
                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleFullVideoOcrScan}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Bắt đầu quét OCR
                  </button>
                  <button
                    type="button"
                    onClick={addNewCue}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm thủ công
                  </button>
                </div>
              </div>
            ) : (
              cues.map((cue, idx) => {
                const isActive = activeCue?.id === cue.id;
                return (
                  <div
                    key={cue.id}
                    className={`px-4 py-3 transition-colors ${
                      isActive
                        ? "bg-blue-50/70 dark:bg-blue-950/30"
                        : "hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => seekTo(cue.start + 0.05)}
                        className="flex items-center gap-2 text-left text-[11px] text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
                      >
                        <span className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-200">
                          #{String(idx + 1).padStart(2, "0")}
                        </span>
                        <span className="font-mono-tabular">
                          {formatDisplayTime(cue.start)} → {formatDisplayTime(cue.end)}
                        </span>
                        {cue.audioBase64 && (
                          <span className="text-emerald-600 dark:text-emerald-400">· Đã lồng tiếng</span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => deleteCue(cue.id)}
                        aria-label="Xóa dòng phụ đề"
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <input
                      type="text"
                      value={cue.originalText}
                      onChange={(e) => updateCueField(cue.id, "originalText", e.target.value)}
                      placeholder="Phụ đề gốc (OCR)..."
                      className="mb-1.5 w-full rounded border border-transparent bg-slate-100/70 px-2 py-1 text-xs text-slate-600 focus:border-blue-500 focus:bg-white focus:outline-none dark:bg-slate-800/70 dark:text-slate-300 dark:focus:bg-slate-950"
                    />

                    <textarea
                      rows={2}
                      value={cue.translatedText}
                      onChange={(e) => updateCueField(cue.id, "translatedText", e.target.value)}
                      placeholder="Bản dịch tiếng Việt..."
                      className="w-full resize-none rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                );
              })
            )}
          </div>

          {/* Cue Table Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
            <button
              type="button"
              onClick={addNewCue}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Thêm câu
            </button>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={cues.length === 0}
                onClick={() => {
                  const content = exportSrt(cues, "translated");
                  downloadBlob(
                    new Blob([content], { type: "text/plain;charset=utf-8" }),
                    "vtranslate_vi.srt"
                  );
                }}
                className="whitespace-nowrap rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Tải .SRT
              </button>
              <button
                type="button"
                disabled={cues.length === 0}
                onClick={() => {
                  const content = exportSrt(cues, "bilingual");
                  downloadBlob(
                    new Blob([content], { type: "text/plain;charset=utf-8" }),
                    "vtranslate_song_ngu.srt"
                  );
                }}
                className="whitespace-nowrap rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                SRT Song ngữ
              </button>
              <button
                type="button"
                disabled={cues.length === 0}
                onClick={() => {
                  const content = exportVtt(cues, "translated");
                  downloadBlob(
                    new Blob([content], { type: "text/vtt;charset=utf-8" }),
                    "vtranslate_vi.vtt"
                  );
                }}
                className="whitespace-nowrap rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                .VTT
              </button>
              <button
                type="button"
                disabled={cues.length === 0}
                onClick={() => onNavigateTab("dubbing")}
                className="whitespace-nowrap rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
              >
                Tạo thuyết minh AI →
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
