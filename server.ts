import express from "express";
import type { Request, Response } from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const IS_PROD = process.env.NODE_ENV === "production";

const VALID_VOICES = new Set(["Kore", "Puck", "Charon", "Fenrir", "Zephyr"]);

const LANG_LABELS: Record<string, string> = {
  auto: "tự động nhận diện (Trung, Nhật, Hàn, Anh, Việt hoặc ngôn ngữ khác)",
  zh: "Tiếng Trung (Giản thể / Phồn thể)",
  ja: "Tiếng Nhật",
  ko: "Tiếng Hàn",
  en: "Tiếng Anh",
  vi: "Tiếng Việt",
  th: "Tiếng Thái",
  fr: "Tiếng Pháp",
};

const STYLE_PROMPTS: Record<string, string> = {
  natural:
    "Dịch tự nhiên, mượt mà, đúng ngữ cảnh hội thoại đời thường như phim hiện đại chiếu rạp. Không dịch word-by-word cứng nhắc.",
  historical:
    "Dịch theo phong cách phim cổ trang / tiên hiệp / kiếm hiệp với từ Hán Việt chuẩn mực, xưng hô (ta - ngươi, huynh - muội, tại hạ, cô nương, điện hạ...) hợp ngữ cảnh.",
  anime:
    "Dịch phong cách anime / manga trẻ trung, tự nhiên, giữ đúng sắc thái cảm xúc và cách xưng hô thân mật hoặc kính ngữ Nhật Bản.",
  documentary:
    "Dịch trang trọng, rõ ràng, chuẩn xác thuật ngữ như thuyết minh phim tài liệu hoặc bản tin thời sự.",
  review:
    "Dịch ngắn gọn, súc tích, nhịp nhanh, hấp dẫn như phong cách review phim / vlog ngắn.",
};

let cachedAi: GoogleGenAI | null = null;
let cachedTtsAi: GoogleGenAI | null = null;
let cachedKey = "";

function getGeminiClients(): { ai: GoogleGenAI; ttsAi: GoogleGenAI } | null {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;
  if (cachedAi && cachedTtsAi && cachedKey === apiKey) {
    return { ai: cachedAi, ttsAi: cachedTtsAi };
  }
  cachedKey = apiKey;
  cachedAi = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
  // speechMetadata and speechConfig require v1beta on @google/genai >= 3.0.0
  cachedTtsAi = new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
  return { ai: cachedAi, ttsAi: cachedTtsAi };
}

function handleGeminiError(res: Response, err: unknown, fallbackMessage: string) {
  const errorObj = err as { status?: number; code?: number; message?: string };
  const status = Number(errorObj?.status || errorObj?.code) || 500;
  const msg = String(errorObj?.message || "");
  console.error("[vTranslate Gemini Error]", status, msg);

  if (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)
  ) {
    return res.status(status >= 400 && status < 500 ? status : 403).json({
      error:
        "Khóa Gemini API chưa hợp lệ hoặc thiếu quyền truy cập. Vui lòng kiểm tra trong mục Settings > Secrets.",
    });
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(msg)) {
    return res.status(429).json({
      error:
        "Hệ thống Gemini đang chạm giới hạn tạm thời (429). Vui lòng đợi vài giây rồi thử lại.",
    });
  }
  if (status === 404 || /NOT_FOUND/i.test(msg)) {
    return res.status(404).json({
      error: "Mô hình AI yêu cầu hiện không khả dụng. Vui lòng thử lại sau.",
    });
  }
  return res.status(500).json({
    error: fallbackMessage,
  });
}

async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "25mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, hasKey: Boolean((process.env.GEMINI_API_KEY || "").trim()) });
  });

  /**
   * POST /api/ocr
   * Multimodal Hardsub OCR + optional instant contextual translation in 1 low-latency call.
   */
  app.post("/api/ocr", async (req: Request, res: Response) => {
    const clients = getGeminiClients();
    if (!clients) {
      return res.status(503).json({
        error:
          "Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng kiểm tra trong mục Settings > Secrets.",
      });
    }

    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const imageBase64 = typeof body.imageBase64 === "string" ? body.imageBase64.trim() : "";
      const mimeType =
        typeof body.mimeType === "string" && body.mimeType.startsWith("image/")
          ? body.mimeType
          : "image/jpeg";
      const sourceLang = typeof body.sourceLang === "string" ? body.sourceLang : "auto";
      const targetLang = typeof body.targetLang === "string" ? body.targetLang : "vi";
      const style = typeof body.style === "string" ? body.style : "natural";
      const glossary = typeof body.glossary === "string" ? body.glossary.trim().slice(0, 1200) : "";
      const previousContext =
        typeof body.previousContext === "string" ? body.previousContext.trim().slice(0, 400) : "";
      const shouldTranslate = body.translate !== false;

      if (!imageBase64) {
        return res.status(400).json({ error: "Thiếu dữ liệu ảnh vùng phụ đề để nhận diện OCR." });
      }

      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
      const srcDesc = LANG_LABELS[sourceLang] || sourceLang;
      const dstDesc = LANG_LABELS[targetLang] || targetLang;
      const styleGuide = STYLE_PROMPTS[style] || STYLE_PROMPTS.natural;

      const promptParts = [
        `Bạn là hệ thống OCR phụ đề video (Hardsub) chuyên nghiệp kết hợp biên dịch viên.`,
        `Hãy đọc chính xác dòng phụ đề hiển thị trong ảnh cắt vùng phụ đề này.`,
        `Ngôn ngữ nguồn dự kiến: ${srcDesc}.`,
        `QUY TẮC OCR:`,
        `- Bỏ qua logo kênh, watermark góc, biển hiệu mờ ở hậu cảnh; chỉ trích xuất đúng chữ phụ đề chính.`,
        `- Nếu ảnh KHÔNG có phụ đề rõ ràng, trả về hasSubtitle = false, originalText = "", translatedText = "".`,
        `- Giữ nguyên ký tự gốc (chữ Hán, Kana/Kanji, Hangul, Latin) chính xác, không tự bịa chữ.`,
      ];

      if (shouldTranslate) {
        promptParts.push(
          `QUY TẮC DỊCH SANG ${dstDesc.toUpperCase()}:`,
          `- ${styleGuide}`,
          `- Chỉ trả về bản dịch tự nhiên, không giải thích thêm, không thêm ngoặc kép thừa.`
        );
        if (glossary) {
          promptParts.push(`Bảng thuật ngữ / tên riêng cần giữ nhất quán:\n${glossary}`);
        }
        if (previousContext) {
          promptParts.push(`Câu thoại ngay trước đó để giữ mạch ngữ cảnh: "${previousContext}"`);
        }
      } else {
        promptParts.push(`Không cần dịch, đặt translatedText = "".`);
      }

      const response = await clients.ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: cleanBase64,
              },
            },
            { text: promptParts.join("\n") },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              hasSubtitle: {
                type: Type.BOOLEAN,
                description: "True nếu khung hình chứa phụ đề đọc được, false nếu không có.",
              },
              detectedLang: {
                type: Type.STRING,
                description: "Mã ngôn ngữ nhận diện được, ví dụ: zh, ja, ko, en, vi.",
              },
              originalText: {
                type: Type.STRING,
                description: "Văn bản phụ đề gốc trích xuất chính xác từ khung hình.",
              },
              translatedText: {
                type: Type.STRING,
                description: "Bản dịch sang ngôn ngữ đích mượt mà sát ngữ cảnh.",
              },
            },
            required: ["hasSubtitle", "detectedLang", "originalText", "translatedText"],
          },
        },
      });

      const raw = (response.text || "{}").trim();
      const parsed = JSON.parse(raw) as {
        hasSubtitle?: boolean;
        detectedLang?: string;
        originalText?: string;
        translatedText?: string;
      };

      const originalText = (parsed.originalText || "").trim();
      const hasSubtitle = Boolean(parsed.hasSubtitle && originalText.length > 0);

      return res.json({
        hasSubtitle,
        detectedLang: (parsed.detectedLang || sourceLang || "auto").trim(),
        originalText: hasSubtitle ? originalText : "",
        translatedText: hasSubtitle ? (parsed.translatedText || "").trim() : "",
      });
    } catch (err) {
      return handleGeminiError(
        res,
        err,
        "Không thể nhận diện OCR khung hình lúc này. Vui lòng thử lại."
      );
    }
  });

  /**
   * POST /api/translate-batch
   * Context-aware batch subtitle translation preserving dialogue continuity & glossary.
   */
  app.post("/api/translate-batch", async (req: Request, res: Response) => {
    const clients = getGeminiClients();
    if (!clients) {
      return res.status(503).json({
        error:
          "Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng kiểm tra trong mục Settings > Secrets.",
      });
    }

    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const items = Array.isArray(body.items) ? body.items : [];
      const sourceLang = typeof body.sourceLang === "string" ? body.sourceLang : "auto";
      const targetLang = typeof body.targetLang === "string" ? body.targetLang : "vi";
      const style = typeof body.style === "string" ? body.style : "natural";
      const glossary = typeof body.glossary === "string" ? body.glossary.trim().slice(0, 2000) : "";

      const sanitized = items
        .slice(0, 80)
        .map((it: { id?: string | number; text?: string }) => ({
          id: String(it?.id ?? ""),
          text: typeof it?.text === "string" ? it.text.trim().slice(0, 1000) : "",
        }))
        .filter((it: { id: string; text: string }) => it.id && it.text);

      if (sanitized.length === 0) {
        return res.status(400).json({ error: "Danh sách câu phụ đề cần dịch đang trống." });
      }

      const srcDesc = LANG_LABELS[sourceLang] || sourceLang;
      const dstDesc = LANG_LABELS[targetLang] || targetLang;
      const styleGuide = STYLE_PROMPTS[style] || STYLE_PROMPTS.natural;

      const systemInstruction = [
        `Bạn là biên dịch viên phụ đề phim chuyên nghiệp (tương đương nhóm dịch phim chất lượng cao).`,
        `Nhiệm vụ: Dịch toàn bộ danh sách câu phụ đề theo đúng thứ tự, giữ mạch đối thoại và xưng hô nhất quán giữa các câu liền kề.`,
        `Ngôn ngữ nguồn: ${srcDesc}. Ngôn ngữ đích: ${dstDesc}.`,
        `Phong cách dịch: ${styleGuide}`,
        glossary ? `Bảng thuật ngữ / Tên riêng bắt buộc tuân thủ:\n${glossary}` : "",
        `Trả về đầy đủ đúng từng id đầu vào, không bỏ sót, không gộp dòng.`,
      ]
        .filter(Boolean)
        .join("\n");

      const response = await clients.ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: JSON.stringify(sanitized),
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              translations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    translatedText: { type: Type.STRING },
                  },
                  required: ["id", "translatedText"],
                },
              },
            },
            required: ["translations"],
          },
        },
      });

      const raw = (response.text || "{}").trim();
      const parsed = JSON.parse(raw) as {
        translations?: Array<{ id: string; translatedText: string }>;
      };

      return res.json({
        translations: Array.isArray(parsed.translations) ? parsed.translations : [],
      });
    } catch (err) {
      return handleGeminiError(
        res,
        err,
        "Không thể dịch hàng loạt phụ đề lúc này. Vui lòng thử lại."
      );
    }
  });

  /**
   * POST /api/transcribe
   * Audio-to-subtitle transcription using gemini-3.5-transcribe.
   */
  app.post("/api/transcribe", async (req: Request, res: Response) => {
    const clients = getGeminiClients();
    if (!clients) {
      return res.status(503).json({
        error:
          "Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng kiểm tra trong mục Settings > Secrets.",
      });
    }

    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const audioBase64 = typeof body.audioBase64 === "string" ? body.audioBase64.trim() : "";
      const mimeType =
        typeof body.mimeType === "string" &&
        (body.mimeType.startsWith("audio/") || body.mimeType.startsWith("video/"))
          ? body.mimeType
          : "audio/wav";
      const sourceLang = typeof body.sourceLang === "string" ? body.sourceLang : "auto";

      if (!audioBase64) {
        return res.status(400).json({ error: "Thiếu dữ liệu âm thanh để nhận diện lời thoại." });
      }

      const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, "");
      const langHint = LANG_LABELS[sourceLang] || sourceLang;

      const response = await clients.ai.models.generateContent({
        model: "gemini-3.5-transcribe",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: cleanBase64,
              },
            },
            {
              text:
                `Transcribe this speech accurately (${langHint}). ` +
                `Format each spoken segment on its own line with timestamps like: [MM:SS - MM:SS] Spoken text.`,
            },
          ],
        },
      });

      const transcript = (response.text || "").trim();
      return res.json({ transcript });
    } catch (err) {
      return handleGeminiError(
        res,
        err,
        "Không thể nhận diện âm thanh lúc này. Vui lòng thử tệp ngắn hơn hoặc định dạng WAV/MP3."
      );
    }
  });

  /**
   * POST /api/tts
   * Generate natural Vietnamese (or target language) voiceover via gemini-3.8-flash-lite-tts.
   * Returns complete 24kHz mono 16-bit WAV encoded in base64.
   */
  app.post("/api/tts", async (req: Request, res: Response) => {
    const clients = getGeminiClients();
    if (!clients) {
      return res.status(503).json({
        error:
          "Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng kiểm tra trong mục Settings > Secrets.",
      });
    }

    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const text = typeof body.text === "string" ? body.text.trim().slice(0, 1200) : "";
      const voiceName =
        typeof body.voiceName === "string" && VALID_VOICES.has(body.voiceName)
          ? body.voiceName
          : "Kore";
      const style =
        typeof body.style === "string" && body.style.trim()
          ? body.style.trim().slice(0, 200)
          : "Natural, warm, clear Vietnamese movie narrator";

      if (!text) {
        return res.status(400).json({ error: "Vui lòng nhập lời thoại cần tạo giọng thuyết minh." });
      }

      const response = await clients.ttsAi.models.generateContent({
        model: "gemini-3.8-flash-lite-tts",
        contents: [
          {
            role: "user",
            parts: [
              {
                text,
                speechMetadata: {
                  style,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const audioBase64 =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data || "";

      if (!audioBase64) {
        return res.status(502).json({
          error: "AI thuyết minh chưa trả về dữ liệu âm thanh. Vui lòng thử lại.",
        });
      }

      return res.json({
        audioBase64,
        mimeType: "audio/wav",
      });
    } catch (err) {
      return handleGeminiError(
        res,
        err,
        "Không thể tạo giọng đọc thuyết minh AI lúc này. Vui lòng thử lại."
      );
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Not found");
      }
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`vTranslate Studio running at http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start vTranslate Studio server:", err);
  process.exit(1);
});
