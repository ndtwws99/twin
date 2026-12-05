import { DemoClipId } from "../types";

export interface DemoHardsubLine {
  start: number;
  end: number;
  text: string;
}

export interface DemoClipMeta {
  id: DemoClipId;
  title: string;
  sourceLang: string;
  langBadge: string;
  style: string;
  duration: number;
  description: string;
  lines: DemoHardsubLine[];
}

export const DEMO_CLIPS: Record<DemoClipId, DemoClipMeta> = {
  ja_tokyo: {
    id: "ja_tokyo",
    title: "Tokyo Đêm Mưa (Hardsub Nhật)",
    sourceLang: "ja",
    langBadge: "JA → VI",
    style: "anime",
    duration: 16,
    description: "Phân cảnh anime phố đêm Tokyo có phụ đề cứng tiếng Nhật sẵn trên khung hình.",
    lines: [
      { start: 0.4, end: 3.3, text: "今日はいい天気ですね。" },
      { start: 3.7, end: 6.8, text: "この街の夜は本当に綺麗だ。" },
      { start: 7.2, end: 10.3, text: "もう少しだけ一緒に歩いてくれない？" },
      { start: 10.7, end: 13.4, text: "忘れないよ、今日見たこの景色のことを。" },
      { start: 13.8, end: 15.8, text: "また明日、同じ場所で会おうね。" },
    ],
  },
  zh_ancient: {
    id: "zh_ancient",
    title: "Giang Nam Nguyệt Dạ (Hardsub Trung)",
    sourceLang: "zh",
    langBadge: "ZH → VI",
    style: "historical",
    duration: 16,
    description: "Phân cảnh phim cổ trang dưới trăng với phụ đề cứng chữ Hán rõ nét.",
    lines: [
      { start: 0.4, end: 3.3, text: "今晚的月色真是格外明亮。" },
      { start: 3.7, end: 6.8, text: "阁下千里迢迢而来，所为何事？" },
      { start: 7.2, end: 10.3, text: "江湖路远，但求问心无愧。" },
      { start: 10.7, end: 13.4, text: "这把剑，我守护了整整十年。" },
      { start: 13.8, end: 15.8, text: "来日方长，后会有期。" },
    ],
  },
  ko_drama: {
    id: "ko_drama",
    title: "Hoàng Hôn Seoul (Hardsub Hàn)",
    sourceLang: "ko",
    langBadge: "KO → VI",
    style: "natural",
    duration: 16,
    description: "Phân cảnh phim Hàn Quốc chiều hoàng hôn với phụ đề cứng tiếng Hàn.",
    lines: [
      { start: 0.4, end: 3.3, text: "오늘 하루도 정말 고생 많았어요." },
      { start: 3.7, end: 6.8, text: "사실 오래전부터 하고 싶은 말이 있었어요." },
      { start: 7.2, end: 10.3, text: "비가 그치면 같이 한강에 갈까요?" },
      { start: 10.7, end: 13.4, text: "지금 이 순간이 영원했으면 좋겠어요." },
      { start: 13.8, end: 15.8, text: "내일도 우리 꼭 다시 만나요." },
    ],
  },
};

/**
 * Deterministically renders a rich 16:9 frame with authentic burned-in hardsubs
 * at timestamp `timeSec` so users can immediately test real pixel OCR & translation.
 */
export function drawDemoVideoFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  clipId: DemoClipId,
  timeSec: number
): void {
  const clip = DEMO_CLIPS[clipId];
  const t = Math.max(0, Math.min(clip.duration, timeSec));

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  if (clipId === "ja_tokyo") {
    // Twilight Shibuya rain aesthetic
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, "#0A1024");
    sky.addColorStop(0.55, "#172554");
    sky.addColorStop(1, "#1E1B4B");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Distant warm glow
    const glow = ctx.createRadialGradient(
      width * (0.28 + Math.sin(t * 0.25) * 0.04),
      height * 0.48,
      20,
      width * 0.3,
      height * 0.48,
      width * 0.42
    );
    glow.addColorStop(0, "rgba(251, 146, 60, 0.28)");
    glow.addColorStop(0.5, "rgba(59, 130, 246, 0.14)");
    glow.addColorStop(1, "rgba(15, 23, 42, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    // City silhouettes
    const buildings = [
      [0.02, 0.36, 0.11],
      [0.14, 0.26, 0.12],
      [0.27, 0.42, 0.09],
      [0.38, 0.22, 0.14],
      [0.54, 0.34, 0.11],
      [0.67, 0.25, 0.13],
      [0.82, 0.38, 0.15],
    ];
    ctx.fillStyle = "#0B1120";
    buildings.forEach(([bx, by, bw], idx) => {
      const x = bx * width;
      const y = by * height;
      const w = bw * width;
      ctx.fillRect(x, y, w, height - y);
      // Lit windows
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 3; c++) {
          const lit = (idx * 7 + r * 3 + c) % 4 !== 0;
          if (!lit) continue;
          ctx.fillStyle =
            (r + idx) % 3 === 0 ? "rgba(253, 224, 71, 0.55)" : "rgba(147, 197, 253, 0.45)";
          ctx.fillRect(x + 12 + c * (w / 3.4), y + 18 + r * 30, w * 0.16, 12);
        }
      }
      ctx.fillStyle = "#0B1120";
    });

    // Moving train light streak across bridge
    const trainX = ((t * 140) % (width + 400)) - 200;
    ctx.fillStyle = "rgba(254, 240, 138, 0.72)";
    ctx.fillRect(trainX, height * 0.58, 170, 5);
    ctx.fillStyle = "rgba(56, 189, 248, 0.22)";
    ctx.fillRect(0, height * 0.59, width, 10);

    // Subtle rain lines
    ctx.strokeStyle = "rgba(191, 219, 254, 0.2)";
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 42; i++) {
      const rx = ((i * 97 + t * 80) % width);
      const ry = ((i * 61 + t * 420) % (height * 0.74));
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 6, ry + 22);
      ctx.stroke();
    }
  } else if (clipId === "zh_ancient") {
    // Moonlit Jiangnan mountain & lantern scene
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, "#09141C");
    sky.addColorStop(0.55, "#122B39");
    sky.addColorStop(1, "#0B1922");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Full moon
    const moonX = width * 0.74;
    const moonY = height * 0.24;
    const moonGlow = ctx.createRadialGradient(moonX, moonY, 18, moonX, moonY, 160);
    moonGlow.addColorStop(0, "rgba(254, 249, 195, 0.92)");
    moonGlow.addColorStop(0.3, "rgba(254, 240, 138, 0.3)");
    moonGlow.addColorStop(1, "rgba(18, 43, 57, 0)");
    ctx.fillStyle = moonGlow;
    ctx.fillRect(moonX - 180, moonY - 180, 360, 360);
    ctx.beginPath();
    ctx.arc(moonX, moonY, 44, 0, Math.PI * 2);
    ctx.fillStyle = "#FEF9C3";
    ctx.fill();

    // Layered ink mountains
    const drawMountain = (baseY: number, amp: number, freq: number, color: string, shift: number) => {
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let x = 0; x <= width; x += 24) {
        const y =
          baseY -
          Math.sin(x * freq + shift) * amp -
          Math.cos(x * freq * 0.5 + shift * 1.4) * (amp * 0.55);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    drawMountain(height * 0.62, 58, 0.0055, "rgba(15, 41, 54, 0.85)", 0.4);
    drawMountain(height * 0.74, 42, 0.008, "#08141C", 2.1);

    // Floating warm fireflies
    for (let i = 0; i < 20; i++) {
      const fx = ((i * 113 + Math.sin(t * 0.8 + i) * 35) % width + width) % width;
      const fy = height * 0.22 + ((i * 47 + Math.cos(t * 0.6 + i * 2) * 24) % (height * 0.45));
      const alpha = 0.35 + 0.55 * Math.abs(Math.sin(t * 1.7 + i));
      ctx.beginPath();
      ctx.arc(fx, fy, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(253, 224, 71, ${alpha.toFixed(2)})`;
      ctx.fill();
    }
  } else {
    // Golden hour Seoul rooftop scene
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, "#1E293B");
    sky.addColorStop(0.42, "#7C2D12");
    sky.addColorStop(0.72, "#EA580C");
    sky.addColorStop(1, "#1E1B4B");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Sun glow
    const sunY = height * (0.52 + t * 0.004);
    const sunGrad = ctx.createRadialGradient(width * 0.5, sunY, 16, width * 0.5, sunY, 260);
    sunGrad.addColorStop(0, "rgba(254, 240, 138, 0.9)");
    sunGrad.addColorStop(0.4, "rgba(251, 146, 60, 0.4)");
    sunGrad.addColorStop(1, "rgba(124, 45, 18, 0)");
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, width, height);

    // Drifting clouds
    ctx.fillStyle = "rgba(255, 237, 213, 0.16)";
    for (let i = 0; i < 5; i++) {
      const cx = ((i * 290 + t * 18) % (width + 260)) - 130;
      const cy = height * (0.16 + (i % 3) * 0.1);
      ctx.beginPath();
      ctx.ellipse(cx, cy, 120, 22, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distant skyline + Namsan tower silhouette
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(0, height * 0.64, width, height * 0.36);
    ctx.fillRect(width * 0.495, height * 0.36, 10, height * 0.28);
    ctx.fillRect(width * 0.484, height * 0.44, 32, 16);
  }

  // Subtle top-right broadcast watermark (tests OCR ability to ignore non-subtitle text!)
  ctx.fillStyle = "rgba(255,255,255,0.42)";
  ctx.font = "600 14px 'Plus Jakarta Sans', sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("HD 1080p", width - 26, 34);

  // Subtle bottom gradient vignette behind hardsub
  const vig = ctx.createLinearGradient(0, height * 0.72, 0, height);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(0,0,0,0.62)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, height * 0.72, width, height * 0.28);

  // Draw the authentic burned-in hardsub for the active timestamp
  const activeLine = clip.lines.find((l) => t >= l.start && t <= l.end);
  if (activeLine) {
    const fontSize = Math.round(height * 0.056);
    ctx.font = `700 ${fontSize}px 'Noto Sans JP', 'Noto Sans SC', 'Noto Sans KR', system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const textY = height * 0.865;
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(5, Math.round(fontSize * 0.16));
    ctx.strokeStyle = "rgba(0, 0, 0, 0.92)";
    ctx.strokeText(activeLine.text, width / 2, textY);

    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(activeLine.text, width / 2, textY);
  }

  ctx.restore();
}
