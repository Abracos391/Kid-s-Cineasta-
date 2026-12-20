/**
 * Shared audio utilities for Cineasta Kids.
 * Handles safe PCM extraction (stripping accidental RIFF/WAV headers and aligning even bytes),
 * WAV generation, AudioBuffer decoding, continuous silent keepalive for MediaRecorder sync,
 * and a lightweight zero-network synthesized background music bed.
 */

export interface ExtractedPCMData {
  bytes: Uint8Array;
  sampleRate: number;
}

const DEFAULT_SAMPLE_RATE = 24000;

/**
 * Strips data-URL prefixes, whitespace, and any accidental RIFF/WAVE header,
 * returning aligned 16-bit Little Endian mono PCM bytes (guaranteed even length).
 */
export const extractRawPCMBytes = (
  base64Audio: string,
  fallbackSampleRate: number = DEFAULT_SAMPLE_RATE
): ExtractedPCMData => {
  if (!base64Audio || typeof base64Audio !== 'string') {
    return { bytes: new Uint8Array(0), sampleRate: fallbackSampleRate };
  }

  const cleanBase64 = (
    base64Audio.includes('base64,') ? base64Audio.split('base64,')[1] : base64Audio
  ).replace(/\s+/g, '');

  const binaryString = window.atob(cleanBase64);
  const rawLen = binaryString.length;
  const raw = new Uint8Array(rawLen);
  for (let i = 0; i < rawLen; i++) {
    raw[i] = binaryString.charCodeAt(i);
  }

  let pcmStart = 0;
  let pcmEnd = raw.length;
  let sampleRate = fallbackSampleRate;

  // Detect embedded RIFF/WAVE container and extract its true PCM data chunk
  if (
    raw.length >= 44 &&
    raw[0] === 0x52 && // 'R'
    raw[1] === 0x49 && // 'I'
    raw[2] === 0x46 && // 'F'
    raw[3] === 0x46 && // 'F'
    raw[8] === 0x57 && // 'W'
    raw[9] === 0x41 && // 'A'
    raw[10] === 0x56 && // 'V'
    raw[11] === 0x45 // 'E'
  ) {
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    let offset = 12;
    let foundData = false;

    while (offset + 8 <= raw.length) {
      const chunkId =
        String.fromCharCode(raw[offset]) +
        String.fromCharCode(raw[offset + 1]) +
        String.fromCharCode(raw[offset + 2]) +
        String.fromCharCode(raw[offset + 3]);
      const chunkSize = view.getUint32(offset + 4, true);

      if (chunkId === 'fmt ' && offset + 16 <= raw.length) {
        const parsedRate = view.getUint32(offset + 12, true);
        if (parsedRate >= 8000 && parsedRate <= 96000) {
          sampleRate = parsedRate;
        }
      } else if (chunkId === 'data') {
        pcmStart = offset + 8;
        pcmEnd = Math.min(raw.length, pcmStart + chunkSize);
        foundData = true;
        break;
      }

      offset += 8 + chunkSize + (chunkSize % 2);
    }

    if (!foundData) {
      pcmStart = 44;
      pcmEnd = raw.length;
    }
  }

  // Enforce 16-bit sample alignment (even byte length)
  const sliceLen = Math.max(0, pcmEnd - pcmStart);
  const evenLen = sliceLen - (sliceLen % 2);
  if (evenLen <= 0) {
    return { bytes: new Uint8Array(0), sampleRate };
  }

  return {
    bytes: raw.slice(pcmStart, pcmStart + evenLen),
    sampleRate,
  };
};

/**
 * Decodes Base64 16-bit PCM Little Endian Mono audio into an AudioBuffer safely.
 */
export const safeDecodePCMToAudioBuffer = (
  audioCtx: AudioContext,
  base64Audio: string,
  fallbackSampleRate: number = DEFAULT_SAMPLE_RATE
): AudioBuffer => {
  const { bytes, sampleRate } = extractRawPCMBytes(base64Audio, fallbackSampleRate);
  if (bytes.length < 2) {
    throw new Error('Áudio inválido ou vazio.');
  }

  const numOfSamples = bytes.length / 2;
  const audioBuffer = audioCtx.createBuffer(1, numOfSamples, sampleRate);
  const channelData = audioBuffer.getChannelData(0);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  for (let i = 0; i < numOfSamples; i++) {
    channelData[i] = view.getInt16(i * 2, true) / 32768.0;
  }

  return audioBuffer;
};

/**
 * Builds a valid RIFF/WAVE Blob (16-bit mono PCM) from one or more aligned PCM byte arrays.
 */
export const buildWavBlobFromPCMChunks = (
  pcmChunks: Uint8Array[],
  sampleRate: number = DEFAULT_SAMPLE_RATE
): Blob => {
  const alignedChunks = pcmChunks.map((chunk) =>
    chunk.length % 2 === 0 ? chunk : chunk.slice(0, chunk.length - 1)
  );
  const totalLength = alignedChunks.reduce((acc, c) => acc + c.length, 0);

  const mergedBuffer = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of alignedChunks) {
    if (chunk.length === 0) continue;
    mergedBuffer.set(chunk, offset);
    offset += chunk.length;
  }

  const wavHeader = new ArrayBuffer(44);
  const view = new DataView(wavHeader);
  const writeString = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(pos + i, str.charCodeAt(i));
    }
  };

  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + mergedBuffer.length, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeString(36, 'data');
  view.setUint32(40, mergedBuffer.length, true);

  return new Blob([wavHeader, mergedBuffer], { type: 'audio/wav' });
};

/**
 * Triggers a safe browser download for a Blob without revoking the URL too early.
 */
export const triggerSafeBlobDownload = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 4000);
};

/**
 * Connects a continuous silent audio source to `destination` so that
 * MediaStreamAudioDestinationNode + MediaRecorder NEVER collapse silent gaps
 * or shift audio relative to video timestamps.
 */
export const attachSilentKeepAlive = (
  audioCtx: AudioContext,
  destination: AudioNode
): (() => void) => {
  const buffer = audioCtx.createBuffer(1, audioCtx.sampleRate, audioCtx.sampleRate);
  // All zeros = exact digital silence keeping the audio clock continuously emitted
  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;

  const gain = audioCtx.createGain();
  gain.gain.value = 1;

  source.connect(gain);
  gain.connect(destination);
  source.start();

  return () => {
    try {
      source.stop();
    } catch {
      // already stopped
    }
    try {
      source.disconnect();
      gain.disconnect();
    } catch {
      // ignore disconnect errors
    }
  };
};

export interface AmbientMusicBed {
  setGain: (targetGain: number, rampSec?: number) => void;
  stop: () => void;
}

/**
 * Zero-network, copyright-free gentle children's music-box ambient bed
 * synthesized purely with Web Audio API (no external CDN / 404 failures).
 */
export const startGentleAmbientMusicBed = (
  audioCtx: AudioContext,
  destination: AudioNode,
  initialGain: number = 0.045
): AmbientMusicBed => {
  const masterGain = audioCtx.createGain();
  masterGain.gain.setValueAtTime(Math.max(0, initialGain), audioCtx.currentTime);
  masterGain.connect(destination);

  // Soft warm pad chord loop (C major pentatonic lullaby progression)
  const melodyHz = [
    523.25, 659.25, 783.99, 659.25, // C5 E5 G5 E5
    587.33, 659.25, 523.25, 392.0,  // D5 E5 C5 G4
    440.0, 523.25, 659.25, 587.33,  // A4 C5 E5 D5
    392.0, 440.0, 523.25, 523.25,   // G4 A4 C5 C5
  ];

  const bassHz = [261.63, 220.0, 174.61, 196.0]; // C4 A3 F3 G3
  let stopped = false;
  let noteIdx = 0;
  let timerId: number | null = null;

  const scheduleNextNote = () => {
    if (stopped || audioCtx.state === 'closed') return;

    const now = audioCtx.currentTime + 0.03;
    const freq = melodyHz[noteIdx % melodyHz.length];

    // Gentle music-box pluck
    const osc = audioCtx.createOscillator();
    const noteGain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);

    noteGain.gain.setValueAtTime(0.0001, now);
    noteGain.gain.linearRampToValueAtTime(0.28, now + 0.04);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);

    osc.connect(noteGain);
    noteGain.connect(masterGain);
    osc.start(now);
    osc.stop(now + 1.1);

    // Warm soft bass every 4 beats
    if (noteIdx % 4 === 0) {
      const bassOsc = audioCtx.createOscillator();
      const bassGain = audioCtx.createGain();
      bassOsc.type = 'sine';
      bassOsc.frequency.setValueAtTime(bassHz[Math.floor(noteIdx / 4) % bassHz.length], now);

      bassGain.gain.setValueAtTime(0.0001, now);
      bassGain.gain.linearRampToValueAtTime(0.18, now + 0.18);
      bassGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);

      bassOsc.connect(bassGain);
      bassGain.connect(masterGain);
      bassOsc.start(now);
      bassOsc.stop(now + 2.25);
    }

    noteIdx++;
    timerId = window.setTimeout(scheduleNextNote, 560);
  };

  scheduleNextNote();

  return {
    setGain: (targetGain: number, rampSec: number = 0.25) => {
      try {
        const now = audioCtx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
        masterGain.gain.linearRampToValueAtTime(Math.max(0, targetGain), now + rampSec);
      } catch {
        // ignore if context closed
      }
    },
    stop: () => {
      stopped = true;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      try {
        const now = audioCtx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setValueAtTime(masterGain.gain.value, now);
        masterGain.gain.linearRampToValueAtTime(0, now + 0.15);
      } catch {
        // ignore
      }
      window.setTimeout(() => {
        try {
          masterGain.disconnect();
        } catch {
          // ignore
        }
      }, 220);
    },
  };
};
