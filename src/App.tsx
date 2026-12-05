import React, { useEffect, useRef, useState } from "react";
import { Moon, Sun, Upload } from "lucide-react";
import {
  CropRegion,
  DEFAULT_CROP_REGION,
  DEFAULT_SUBTITLE_STYLE,
  DemoClipId,
  SubtitleCue,
  SubtitleStyle,
  WorkspaceTab,
} from "./types";
import { DEMO_CLIPS } from "./utils/demoVideo";
import { VideoStudioView } from "./components/VideoStudioView";
import { RealtimeScreenView } from "./components/RealtimeScreenView";
import { DubbingStudioView } from "./components/DubbingStudioView";
import { SrtTranslatorView } from "./components/SrtTranslatorView";

const NAV_TABS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: "video", label: "Phụ đề Video" },
  { id: "realtime", label: "Dịch màn hình" },
  { id: "dubbing", label: "Thuyết minh AI" },
  { id: "srt", label: "Biên dịch SRT" },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("video");
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("vtranslate_theme") === "dark";
  });

  const [demoClipId, setDemoClipId] = useState<DemoClipId>("ja_tokyo");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoName, setVideoName] = useState<string>("");

  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [cropRegion, setCropRegion] = useState<CropRegion>(DEFAULT_CROP_REGION);
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>(DEFAULT_SUBTITLE_STYLE);

  const [sourceLang, setSourceLang] = useState<string>("ja");
  const [targetLang, setTargetLang] = useState<string>("vi");
  const [translationStyle, setTranslationStyle] = useState<string>("anime");
  const [glossary, setGlossary] = useState<string>("");

  const headerVideoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    localStorage.setItem("vtranslate_theme", isDark ? "dark" : "light");
  }, [isDark]);

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  const handleSelectVideoFile = (file: File) => {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    const nextUrl = URL.createObjectURL(file);
    setVideoFile(file);
    setVideoUrl(nextUrl);
    setVideoName(file.name);
    setSourceLang("auto");
    setTranslationStyle("natural");
    setActiveTab("video");
  };

  const handleSelectDemoClip = (id: DemoClipId) => {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(null);
    setVideoFile(null);
    setVideoName("");
    setDemoClipId(id);
    const meta = DEMO_CLIPS[id];
    setSourceLang(meta.sourceLang);
    setTranslationStyle(meta.style);
    setCues([]);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-[#0B1120] dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-[#0B1120]/95">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 py-3 sm:px-6">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab("video")}
            className="font-display flex shrink-0 items-center gap-2 whitespace-nowrap text-base font-bold tracking-tight text-slate-900 dark:text-white"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect width="24" height="24" rx="6" fill="#2563EB" />
              <path
                d="M6.5 7.5L10.5 16.5L14.5 7.5"
                stroke="white"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M15.5 11H19M17.25 9.25V16.25"
                stroke="#93C5FD"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            vTranslate Studio
          </button>

          {/* Zone 2: 4 Single-line Navigation Links */}
          <nav
            aria-label="Không gian làm việc"
            className="flex items-center gap-5 overflow-x-auto text-sm font-medium sm:gap-7"
          >
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative shrink-0 whitespace-nowrap py-1 transition-colors ${
                    active
                      ? "text-blue-600 dark:text-blue-400"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[13px] h-0.5 bg-blue-600 dark:bg-blue-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            <input
              ref={headerVideoInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleSelectVideoFile(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => headerVideoInputRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
            >
              <Upload className="h-3.5 w-3.5" />
              Tải video
            </button>
          </div>
        </div>
      </header>

      {/* Active Workspace Viewport */}
      <main className="flex-1">
        {activeTab === "video" && (
          <VideoStudioView
            cues={cues}
            setCues={setCues}
            videoUrl={videoUrl}
            videoFile={videoFile}
            videoName={videoName}
            onSelectVideoFile={handleSelectVideoFile}
            demoClipId={demoClipId}
            onSelectDemoClip={handleSelectDemoClip}
            cropRegion={cropRegion}
            setCropRegion={setCropRegion}
            subtitleStyle={subtitleStyle}
            setSubtitleStyle={setSubtitleStyle}
            sourceLang={sourceLang}
            setSourceLang={setSourceLang}
            targetLang={targetLang}
            setTargetLang={setTargetLang}
            translationStyle={translationStyle}
            setTranslationStyle={setTranslationStyle}
            glossary={glossary}
            setGlossary={setGlossary}
            onNavigateTab={(t) => setActiveTab(t)}
          />
        )}

        {activeTab === "realtime" && (
          <RealtimeScreenView
            cropRegion={cropRegion}
            setCropRegion={setCropRegion}
            sourceLang={sourceLang}
            setSourceLang={setSourceLang}
            targetLang={targetLang}
            setTargetLang={setTargetLang}
            translationStyle={translationStyle}
            setTranslationStyle={setTranslationStyle}
            glossary={glossary}
            demoClipId={demoClipId}
            onSelectDemoClip={handleSelectDemoClip}
            onExportLogsToEditor={(importedCues) => {
              setCues(importedCues);
              setActiveTab("video");
            }}
          />
        )}

        {activeTab === "dubbing" && (
          <DubbingStudioView
            cues={cues}
            setCues={setCues}
            onBackToVideo={() => setActiveTab("video")}
          />
        )}

        {activeTab === "srt" && (
          <SrtTranslatorView
            sourceLang={sourceLang}
            setSourceLang={setSourceLang}
            targetLang={targetLang}
            setTargetLang={setTargetLang}
            translationStyle={translationStyle}
            setTranslationStyle={setTranslationStyle}
            glossary={glossary}
            setGlossary={setGlossary}
            onSendToStudio={(translated) => {
              setCues(translated);
              setActiveTab("dubbing");
            }}
          />
        )}
      </main>

      {/* Quiet Studio Footer with Privacy Note & Theme Switch */}
      <footer className="border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B1120]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs text-slate-500 dark:text-slate-400 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span>© 2026 vTranslate Studio</span>
            <span aria-hidden="true">·</span>
            <span>
              Giải mã video và cắt vùng phụ đề trực tiếp trên trình duyệt — không lưu trữ video cá nhân.
            </span>
          </div>

          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            {isDark ? "Giao diện sáng" : "Giao diện tối"}
          </button>
        </div>
      </footer>
    </div>
  );
}
