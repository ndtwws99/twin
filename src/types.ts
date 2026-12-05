export type WorkspaceTab = "video" | "realtime" | "dubbing" | "srt";

export type DemoClipId = "ja_tokyo" | "zh_ancient" | "ko_drama";

export type DubbingStatus = "idle" | "generating" | "ready" | "error";

export interface SubtitleCue {
  id: string;
  start: number;
  end: number;
  originalText: string;
  translatedText: string;
  audioBase64?: string;
  audioDuration?: number;
  dubbingStatus?: DubbingStatus;
  dubbingError?: string;
}

export interface CropRegion {
  /** Normalized 0..1 coordinates relative to video frame */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SubtitleStyle {
  fontSize: number;
  bottomMargin: number;
  textColor: string;
  bgOpacity: number;
  showBilingual: boolean;
  bold: boolean;
}

export interface RealtimeLogEntry {
  id: string;
  timestamp: number;
  videoTime?: number;
  originalText: string;
  translatedText: string;
  detectedLang: string;
}

export interface OptionItem {
  value: string;
  label: string;
  hint?: string;
}

export const SOURCE_LANGUAGES: OptionItem[] = [
  { value: "auto", label: "Tự động nhận diện (CJK / Latin)" },
  { value: "zh", label: "Tiếng Trung (Giản / Phồn)" },
  { value: "ja", label: "Tiếng Nhật" },
  { value: "ko", label: "Tiếng Hàn" },
  { value: "en", label: "Tiếng Anh" },
  { value: "vi", label: "Tiếng Việt" },
];

export const TARGET_LANGUAGES: OptionItem[] = [
  { value: "vi", label: "Tiếng Việt" },
  { value: "en", label: "Tiếng Anh" },
  { value: "zh", label: "Tiếng Trung" },
  { value: "ja", label: "Tiếng Nhật" },
  { value: "ko", label: "Tiếng Hàn" },
];

export const TRANSLATION_STYLES: OptionItem[] = [
  { value: "natural", label: "Tự nhiên (Phim hiện đại)" },
  { value: "historical", label: "Cổ trang / Tiên hiệp (Hán Việt)" },
  { value: "anime", label: "Anime / Manga" },
  { value: "documentary", label: "Tài liệu / Tin tức" },
  { value: "review", label: "Review phim / Vlog ngắn" },
];

export interface VoiceOption {
  id: string;
  name: string;
  gender: string;
  role: string;
}

export const TTS_VOICES: VoiceOption[] = [
  { id: "Kore", name: "Kore — Minh Anh", gender: "Nữ", role: "Trầm ấm, thuyết minh phim điện ảnh" },
  { id: "Zephyr", name: "Zephyr — Thảo Vy", gender: "Nữ", role: "Trong trẻo, anime & vlog đời sống" },
  { id: "Puck", name: "Puck — Hoàng Nam", gender: "Nam", role: "Năng động, review phim & giải trí" },
  { id: "Charon", name: "Charon — Quốc Bảo", gender: "Nam", role: "Điềm đạm, tài liệu & cổ trang" },
  { id: "Fenrir", name: "Fenrir — Đức Huy", gender: "Nam", role: "Mạnh mẽ, hành động & trailer" },
];

export const TTS_STYLES: OptionItem[] = [
  {
    value: "Natural, warm, expressive Vietnamese movie narrator",
    label: "Thuyết minh phim truyền cảm",
  },
  {
    value: "Clear, crisp, steady news anchor narration in Vietnamese",
    label: "Tin tức / Tài liệu rõ ràng",
  },
  {
    value: "Energetic, fast-paced, engaging Vietnamese video reviewer",
    label: "Review phim nhanh gọn",
  },
  {
    value: "Calm, dignified, classical historical drama narrator in Vietnamese",
    label: "Cổ trang / Kiếm hiệp trang trọng",
  },
  {
    value: "Gentle, youthful, natural conversational Vietnamese tone",
    label: "Hội thoại trẻ trung tự nhiên",
  },
];

export const DEFAULT_CROP_REGION: CropRegion = {
  x: 0.08,
  y: 0.77,
  w: 0.84,
  h: 0.17,
};

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  fontSize: 22,
  bottomMargin: 8,
  textColor: "#FFFFFF",
  bgOpacity: 0.72,
  showBilingual: false,
  bold: true,
};
