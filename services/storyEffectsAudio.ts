/**
 * Local Zero-Cost Story Effects SFX Synthesizer (Web Audio API) — Cineasta Kids
 *
 * Generates gentle, playful, non-intrusive sound effects synced to visual cues
 * (flower bloom chime, soft rain hush, gentle wind sweep, bubble pops, shooting star twinkle,
 * party sparkle chord, soft footstep). ZERO external API calls, ZERO tokens, narration always foreground!
 */

import { StoryEffectSfx } from '../types';

const createNoiseBuffer = (ctx: AudioContext, durationSec: number): AudioBuffer => {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
};

const playTone = (
  ctx: AudioContext,
  dest: AudioNode,
  freqStart: number,
  freqEnd: number,
  startAt: number,
  durationSec: number,
  peakGain: number,
  type: OscillatorType = 'sine'
) => {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, startAt);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), startAt + durationSec);
  }
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(peakGain, startAt + Math.min(0.03, durationSec * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

  osc.connect(gain);
  gain.connect(dest);
  osc.start(startAt);
  osc.stop(startAt + durationSec + 0.02);
};

/**
 * Schedules a subtle local SFX at `startAtSec` (relative to `ctx.currentTime`).
 * Safe no-op when `sfx === 'none'`, context unavailable, or closed.
 */
export const scheduleEffectSfx = (
  ctx: AudioContext | null | undefined,
  destination: AudioNode | null | undefined,
  sfx: StoryEffectSfx | undefined,
  startAtSec: number,
  volumeScale: number = 1.0
): void => {
  if (!ctx || !destination || !sfx || sfx === 'none' || ctx.state === 'closed') return;
  const vol = Math.max(0, Math.min(1, volumeScale));
  if (vol <= 0.001) return;

  const t = Math.max(ctx.currentTime, startAtSec);

  try {
    switch (sfx) {
      case 'bloom':
        playTone(ctx, destination, 523.25, 587.33, t, 0.22, 0.035 * vol, 'sine');
        playTone(ctx, destination, 659.25, 783.99, t + 0.08, 0.28, 0.032 * vol, 'sine');
        break;
      case 'star':
      case 'sparkle':
        playTone(ctx, destination, 1046.5, 1318.5, t, 0.18, 0.028 * vol, 'triangle');
        playTone(ctx, destination, 1567.98, 2093.0, t + 0.07, 0.26, 0.022 * vol, 'sine');
        break;
      case 'chime_soft':
        playTone(ctx, destination, 880, 880, t, 0.35, 0.02 * vol, 'sine');
        playTone(ctx, destination, 1174.66, 1174.66, t + 0.12, 0.32, 0.016 * vol, 'sine');
        break;
      case 'celebrate':
        playTone(ctx, destination, 523.25, 523.25, t, 0.25, 0.028 * vol, 'triangle');
        playTone(ctx, destination, 659.25, 659.25, t + 0.07, 0.28, 0.028 * vol, 'triangle');
        playTone(ctx, destination, 783.99, 1046.5, t + 0.14, 0.38, 0.032 * vol, 'sine');
        break;
      case 'bubbles':
        playTone(ctx, destination, 320, 740, t, 0.09, 0.028 * vol, 'sine');
        playTone(ctx, destination, 420, 920, t + 0.14, 0.1, 0.024 * vol, 'sine');
        playTone(ctx, destination, 360, 820, t + 0.28, 0.09, 0.02 * vol, 'sine');
        break;
      case 'soft_step':
        playTone(ctx, destination, 160, 95, t, 0.07, 0.024 * vol, 'sine');
        playTone(ctx, destination, 150, 90, t + 0.28, 0.07, 0.02 * vol, 'sine');
        break;
      case 'whoosh':
      case 'wind':
      case 'rain': {
        const dur = sfx === 'rain' ? 1.4 : sfx === 'wind' ? 1.1 : 0.45;
        const src = ctx.createBufferSource();
        src.buffer = createNoiseBuffer(ctx, dur);
        const filter = ctx.createBiquadFilter();
        filter.type = sfx === 'rain' ? 'bandpass' : 'lowpass';
        filter.frequency.setValueAtTime(
          sfx === 'rain' ? 1800 : sfx === 'wind' ? 650 : 900,
          t
        );
        if (sfx === 'whoosh') {
          filter.frequency.exponentialRampToValueAtTime(220, t + dur);
        }
        const gain = ctx.createGain();
        const peak = sfx === 'rain' ? 0.018 * vol : sfx === 'wind' ? 0.022 * vol : 0.03 * vol;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(peak, t + dur * 0.22);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(destination);
        src.start(t);
        src.stop(t + dur + 0.05);
        break;
      }
      default:
        break;
    }
  } catch {
    // Non-fatal: never interrupt narration or export
  }
};
