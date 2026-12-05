import React, { useRef, useState } from "react";
import {
  ArrowRight,
  Copy,
  Download,
  FileText,
  Languages,
  Loader2,
  Upload,
} from "lucide-react";
import {
  SOURCE_LANGUAGES,
  SubtitleCue,
  TARGET_LANGUAGES,
  TRANSLATION_STYLES,
} from "../types";
import {
  downloadBlob,
  exportSrt,
  exportVtt,
  formatSrtTime,
  parseSrtOrVtt,
} from "../utils/srt";
import { translateBatchSubtitles } from "../services/api";

interface SrtTranslatorViewProps {
  sourceLang: string;
  setSourceLang: (v: string) => void;
  targetLang: string;
  setTargetLang: (v: string) => void;
  translationStyle: string;
  setTranslationStyle: (v: string) => void;
  glossary: string;
  setGlossary: (v: string) => void;
  onSendToStudio: (cues: SubtitleCue[]) => void;
}

const SAMPLE_SRT = `1
00:00:01,000 --> 00:00:03,600
今晚的月色真是格外明亮。

2
00:00:04,100 --> 00:00:07,200
阁下千里迢迢而来，所为何事？

3
00:00:07,600 --> 00:00:10,500
江湖路远，但求问心无愧。

4
00:00:11,000 --> 00:00:14,200
这把剑，我守护了整整十年。`;

export const SrtTranslatorView: React.FC<SrtTranslatorViewProps> = ({
  sourceLang,
  setSourceLang,
  targetLang,
  setTargetLang,
  translationStyle,
  setTranslationStyle,
  glossary,
  setGlossary,
  onSendToStudio,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [rawInput, setRawInput] = useState(SAMPLE_SRT);
  const [translatedCues, setTranslatedCues] = useState<SubtitleCue[]>([]);
  const [outputView, setOutputView] = useState<"table" | "raw">("table");
  const [exportMode, setExportMode] = useState<"translated" | "bilingual">("translated");
  const [isTranslating, setIsTranslating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const parseInputToCues = (text: string): SubtitleCue[] => {
    const parsedSrt = parseSrtOrVtt(text);
    if (parsedSrt.length > 0) return parsedSrt;

    // Treat non-SRT text as line-by-line dialogue
    const lines = text
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    return lines.map((line, idx) => ({
      id: `line_${Date.now()}_${idx}`,
      start: idx * 3,
      end: idx * 3 + 2.7,
      originalText: line,
      translatedText: "",
      dubbingStatus: "idle",
    }));
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawInput(text);
    setErrorMsg(null);
    e.target.value = "";
  };

  const handleTranslate = async () => {
    const cues = parseInputToCues(rawInput);
    if (cues.length === 0) {
      setErrorMsg("Vui lòng dán nội dung tệp .SRT / .VTT hoặc các dòng thoại cần dịch.");
      return;
    }

    setErrorMsg(null);
    setIsTranslating(true);
    try {
      const items = cues.map((c) => ({ id: c.id, text: c.originalText }));
      const { translations } = await translateBatchSubtitles({
        items,
        sourceLang,
        targetLang,
        style: translationStyle,
        glossary,
      });

      const map = new Map(translations.map((t) => [t.id, t.translatedText]));
      setTranslatedCues(
        cues.map((c) => ({
          ...c,
          translatedText: map.get(c.id) || c.originalText,
        }))
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Không thể biên dịch phụ đề lúc này.");
    } finally {
      setIsTranslating(false);
    }
  };

  const formattedOutput = exportSrt(translatedCues, exportMode);

  const handleCopy = async () => {
    if (!formattedOutput) return;
    await navigator.clipboard.writeText(formattedOutput).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Biên dịch tệp SRT / VTT theo ngữ cảnh
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Giữ nguyên chính xác mốc thời gian · Nhất quán xưng hô &amp; tên riêng theo bảng thuật ngữ · Xuất SRT đơn ngữ hoặc song ngữ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".srt,.vtt,.txt"
            className="hidden"
            onChange={handleUploadFile}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            Mở tệp .SRT / .VTT
          </button>
          <button
            type="button"
            disabled={isTranslating || !rawInput.trim()}
            onClick={handleTranslate}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
          >
            {isTranslating ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Đang dịch ngữ cảnh...
              </>
            ) : (
              <>
                <Languages className="h-3.5 w-3.5" />
                Dịch phụ đề ngay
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

      {/* Config Ribbon */}
      <div className="mb-4 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-12">
        <div className="md:col-span-3">
          <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Ngôn ngữ nguồn
          </label>
          <select
            value={sourceLang}
            onChange={(e) => setSourceLang(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {SOURCE_LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Ngôn ngữ đích
          </label>
          <select
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {TARGET_LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Phong cách biên dịch
          </label>
          <select
            value={translationStyle}
            onChange={(e) => setTranslationStyle(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {TRANSLATION_STYLES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-4">
          <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Bảng thuật ngữ / Tên riêng (tùy chọn)
          </label>
          <input
            type="text"
            value={glossary}
            onChange={(e) => setGlossary(e.target.value)}
            placeholder="Ví dụ: 江湖 = Giang Hồ, 阁下 = Các hạ"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          />
        </div>
      </div>

      {/* Dual Pane SRT Workbench */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Source Pane */}
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Nội dung gốc (.SRT / .VTT hoặc từng dòng thoại)
            </span>
            <button
              type="button"
              onClick={() => setRawInput(SAMPLE_SRT)}
              className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              Nạp SRT mẫu
            </button>
          </div>
          <textarea
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            rows={18}
            spellCheck={false}
            placeholder="Dán nội dung tệp SRT hoặc các câu thoại gốc tại đây..."
            className="font-mono-tabular flex-1 resize-none bg-transparent p-4 text-xs leading-relaxed text-slate-800 focus:outline-none dark:text-slate-200"
          />
        </div>

        {/* Translated Output Pane */}
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setOutputView("table")}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  outputView === "table"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                Đối chiếu từng câu
              </button>
              <button
                type="button"
                onClick={() => setOutputView("raw")}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  outputView === "raw"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                Mã SRT hoàn chỉnh
              </button>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Chế độ xuất SRT"
                value={exportMode}
                onChange={(e) => setExportMode(e.target.value as "translated" | "bilingual")}
                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="translated">Chỉ bản dịch</option>
                <option value="bilingual">Song ngữ (Dịch + Gốc)</option>
              </select>
              <button
                type="button"
                disabled={translatedCues.length === 0}
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Copy className="h-3.5 w-3.5" />
                {copied ? "Đã chép" : "Chép"}
              </button>
            </div>
          </div>

          <div className="max-h-[430px] flex-1 overflow-y-auto">
            {translatedCues.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
                <FileText className="mb-3 h-8 w-8 text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Kết quả biên dịch sẽ hiển thị tại đây
                </p>
                <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
                  Nhấn &ldquo;Dịch phụ đề ngay&rdquo; để dịch hàng loạt có giữ mạch ngữ cảnh và mốc thời gian chuẩn.
                </p>
              </div>
            ) : outputView === "raw" ? (
              <pre className="font-mono-tabular whitespace-pre-wrap p-4 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                {formattedOutput}
              </pre>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {translatedCues.map((cue, idx) => (
                  <div key={cue.id} className="px-4 py-3">
                    <div className="mb-1 font-mono-tabular text-[11px] text-slate-400">
                      #{idx + 1} · {formatSrtTime(cue.start)} → {formatSrtTime(cue.end)}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {cue.originalText}
                    </div>
                    <input
                      type="text"
                      value={cue.translatedText}
                      onChange={(e) =>
                        setTranslatedCues((prev) =>
                          prev.map((c) =>
                            c.id === cue.id ? { ...c, translatedText: e.target.value } : c
                          )
                        )
                      }
                      className="mt-1 w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={translatedCues.length === 0}
                onClick={() =>
                  downloadBlob(
                    new Blob([exportSrt(translatedCues, exportMode)], {
                      type: "text/plain;charset=utf-8",
                    }),
                    `vtranslate_${exportMode}.srt`
                  )
                }
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                Tải .SRT
              </button>
              <button
                type="button"
                disabled={translatedCues.length === 0}
                onClick={() =>
                  downloadBlob(
                    new Blob([exportVtt(translatedCues, exportMode)], {
                      type: "text/vtt;charset=utf-8",
                    }),
                    `vtranslate_${exportMode}.vtt`
                  )
                }
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                Tải .VTT
              </button>
            </div>

            <button
              type="button"
              disabled={translatedCues.length === 0}
              onClick={() => onSendToStudio(translatedCues)}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-600 dark:hover:bg-blue-700"
            >
              Đưa sang Thuyết minh AI
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
