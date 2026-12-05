import { SubtitleCue } from "../types";

export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64WavToBlob(base64: string): Blob {
  const bytes = base64ToUint8Array(base64);
  return new Blob([bytes.buffer as ArrayBuffer], { type: "audio/wav" });
}

interface ParsedWav {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  pcmDataOffset: number;
  pcmDataLength: number;
  samples: Int16Array;
}

export function parseWavBytes(bytes: Uint8Array): ParsedWav | null {
  if (bytes.length < 44) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (riff !== "RIFF") return null;

  let offset = 12;
  let sampleRate = 24000;
  let channels = 1;
  let bitsPerSample = 16;
  let pcmDataOffset = 44;
  let pcmDataLength = bytes.length - 44;

  while (offset + 8 <= bytes.length) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkId === "fmt ") {
      channels = view.getUint16(offset + 10, true) || 1;
      sampleRate = view.getUint32(offset + 12, true) || 24000;
      bitsPerSample = view.getUint16(offset + 22, true) || 16;
    } else if (chunkId === "data") {
      pcmDataOffset = offset + 8;
      pcmDataLength = Math.min(chunkSize, bytes.length - pcmDataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  const sampleCount = Math.floor(pcmDataLength / 2);
  const samples = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    samples[i] = view.getInt16(pcmDataOffset + i * 2, true);
  }

  return {
    sampleRate,
    channels,
    bitsPerSample,
    pcmDataOffset,
    pcmDataLength,
    samples,
  };
}

export function getWavDurationSeconds(base64: string): number {
  const parsed = parseWavBytes(base64ToUint8Array(base64));
  if (!parsed || parsed.sampleRate <= 0) return 0;
  const bytesPerSample = (parsed.bitsPerSample / 8) * parsed.channels;
  return parsed.pcmDataLength / (parsed.sampleRate * bytesPerSample);
}

export function encodePcmToWavBlob(samples: Int16Array, sampleRate = 24000): Blob {
  const dataByteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Audio format = PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, "data");
  view.setUint32(40, dataByteLength, true);

  let pos = 44;
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(pos, samples[i], true);
    pos += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

/**
 * Mixes all dubbed cues onto one synchronized 24kHz mono 16-bit WAV timeline.
 */
export function stitchTimedDubbingWav(
  cues: SubtitleCue[],
  minDurationSeconds: number
): Blob | null {
  const readyCues = cues.filter((c) => Boolean(c.audioBase64));
  if (readyCues.length === 0) return null;

  const targetRate = 24000;
  let maxEndSec = Math.max(1, minDurationSeconds);

  const decodedItems = readyCues
    .map((cue) => {
      const parsed = parseWavBytes(base64ToUint8Array(cue.audioBase64!));
      if (!parsed) return null;
      const dur = parsed.samples.length / parsed.sampleRate;
      maxEndSec = Math.max(maxEndSec, cue.start + dur + 0.35);
      return { cue, parsed };
    })
    .filter((item): item is { cue: SubtitleCue; parsed: ParsedWav } => item !== null);

  if (decodedItems.length === 0) return null;

  const totalSamples = Math.ceil(maxEndSec * targetRate);
  const mixBuffer = new Float32Array(totalSamples);

  for (const { cue, parsed } of decodedItems) {
    const startSample = Math.max(0, Math.floor(cue.start * targetRate));
    const ratio = parsed.sampleRate / targetRate;
    const outLen = Math.floor(parsed.samples.length / ratio);

    for (let i = 0; i < outLen; i++) {
      const destIdx = startSample + i;
      if (destIdx >= totalSamples) break;
      const srcIdx = Math.min(parsed.samples.length - 1, Math.floor(i * ratio));
      mixBuffer[destIdx] += parsed.samples[srcIdx] / 32768;
    }
  }

  const outInt16 = new Int16Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    const clamped = Math.max(-0.98, Math.min(0.98, mixBuffer[i]));
    outInt16[i] = Math.round(clamped * 32767);
  }

  return encodePcmToWavBlob(outInt16, targetRate);
}

/**
 * Decodes an uploaded local video/audio file into a compact 16kHz mono WAV base64 clip
 * for server-side Gemini audio transcription.
 */
export async function extractAudioWavBase64FromFile(
  file: File,
  maxSeconds = 90
): Promise<{ base64: string; duration: number }> {
  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const targetRate = 16000;
    const clipDuration = Math.min(decoded.duration, maxSeconds);
    const outLength = Math.floor(clipDuration * targetRate);
    const ratio = decoded.sampleRate / targetRate;
    const numChannels = decoded.numberOfChannels;

    const mono = new Int16Array(outLength);
    const channelData: Float32Array[] = [];
    for (let c = 0; c < numChannels; c++) {
      channelData.push(decoded.getChannelData(c));
    }

    for (let i = 0; i < outLength; i++) {
      const srcIdx = Math.min(decoded.length - 1, Math.floor(i * ratio));
      let sum = 0;
      for (let c = 0; c < numChannels; c++) {
        sum += channelData[c][srcIdx];
      }
      const avg = Math.max(-1, Math.min(1, sum / numChannels));
      mono[i] = Math.round(avg * 32767);
    }

    const wavBlob = encodePcmToWavBlob(mono, targetRate);
    const wavBytes = new Uint8Array(await wavBlob.arrayBuffer());
    return {
      base64: uint8ArrayToBase64(wavBytes),
      duration: clipDuration,
    };
  } finally {
    await ctx.close();
  }
}
