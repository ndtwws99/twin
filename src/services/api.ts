export interface OcrRequest {
  imageBase64: string;
  mimeType?: string;
  sourceLang: string;
  targetLang: string;
  style: string;
  glossary?: string;
  previousContext?: string;
  translate?: boolean;
}

export interface OcrResponse {
  hasSubtitle: boolean;
  detectedLang: string;
  originalText: string;
  translatedText: string;
}

export interface BatchTranslateItem {
  id: string;
  text: string;
}

export interface BatchTranslateResponse {
  translations: Array<{ id: string; translatedText: string }>;
}

export interface TtsResponse {
  audioBase64: string;
  mimeType: string;
}

async function postJson<T>(url: string, payload: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Yêu cầu thất bại (HTTP ${res.status}).`);
  }
  return data;
}

export function ocrAndTranslateFrame(
  payload: OcrRequest,
  signal?: AbortSignal
): Promise<OcrResponse> {
  return postJson<OcrResponse>("/api/ocr", payload, signal);
}

export function translateBatchSubtitles(
  payload: {
    items: BatchTranslateItem[];
    sourceLang: string;
    targetLang: string;
    style: string;
    glossary?: string;
  },
  signal?: AbortSignal
): Promise<BatchTranslateResponse> {
  return postJson<BatchTranslateResponse>("/api/translate-batch", payload, signal);
}

export function transcribeAudioToText(
  payload: {
    audioBase64: string;
    mimeType: string;
    sourceLang: string;
  },
  signal?: AbortSignal
): Promise<{ transcript: string }> {
  return postJson<{ transcript: string }>("/api/transcribe", payload, signal);
}

export function generateSpeechWav(
  payload: {
    text: string;
    voiceName: string;
    style: string;
  },
  signal?: AbortSignal
): Promise<TtsResponse> {
  return postJson<TtsResponse>("/api/tts", payload, signal);
}
