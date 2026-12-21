/**
 * Synchronized Story Effects Renderer — Cineasta Kids
 *
 * Composes BOTH:
 *  1) Real 3D library props/creatures from `/assets/effects/` & `/assets/parade/` (transparent sprites)
 *  2) Lightweight cohesive atmospheric layers (blossoming flowers behind speaker, rain, snow,
 *     wind leaves, floating bubbles, shooting stars, sparkles, confetti)
 *
 * Strictly preserves:
 *  - Background art visibility
 *  - Speaker face, mouth & full-body silhouette (ground_behind & sky layers render BEHIND speaker!)
 *  - Subtitle & speaker badge safe bands
 *  - Deterministic output so live playback & exported video match frame-for-frame!
 */

import { StoryEffectCue } from '../types';
import {
  getCachedEffectSprite,
  getStoryEffectItem,
  preloadStoryEffectSprite,
  StoryEffectLibraryItem,
} from './storyEffectsLibrary';

export interface StoryEffectsRenderArgs {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  isPortrait: boolean;
  subtitleStyle: 'karaoke' | 'clean' | 'classic';
  elapsedSec: number;
  turnProgress: number; // 0..1 within current dialogue turn
  cues: StoryEffectCue[];
  /** Optional parade direction ('ltr' | 'rtl') so flower trails grow strictly behind speaker! */
  speakerDirection?: 'ltr' | 'rtl';
}

const seeded = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

/** Smooth fade-in and fade-out envelope (0..1) inside each cue's active window. */
const computeCueEnvelope = (cue: StoryEffectCue, turnProgress: number): { active: boolean; localP: number; alpha: number } => {
  const end = cue.startRatio + cue.durationRatio;
  if (turnProgress < cue.startRatio || turnProgress > end) {
    return { active: false, localP: 0, alpha: 0 };
  }
  const localP = Math.max(0, Math.min(1, (turnProgress - cue.startRatio) / Math.max(0.01, cue.durationRatio)));
  const fadeIn = Math.min(1, localP / 0.14);
  const fadeOut = Math.min(1, (1 - localP) / 0.16);
  const alpha = Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));
  return { active: true, localP, alpha };
};

const getSafeBounds = (height: number, isPortrait: boolean, subtitleStyle: 'karaoke' | 'clean' | 'classic') => {
  const groundY =
    subtitleStyle === 'clean'
      ? height - (isPortrait ? 130 : 72)
      : isPortrait
      ? 1002
      : 534;
  const maxSafeAtmosphereY =
    subtitleStyle === 'clean'
      ? height - (isPortrait ? 90 : 50)
      : height - (isPortrait ? 270 : 175);
  return { groundY: Math.min(groundY, height - 40), maxSafeAtmosphereY };
};

const drawBlossomingFlower = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  petalColor: string,
  centerColor: string,
  sway: number
) => {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(sway);
  ctx.scale(scale, scale);

  // Stem & tiny leaves
  ctx.strokeStyle = '#15803D';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(3, -18, 0, -34);
  ctx.stroke();

  ctx.fillStyle = '#22C55E';
  ctx.beginPath();
  ctx.ellipse(-7, -14, 7, 3.5, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(7, -18, 7, 3.5, 0.5, 0, Math.PI * 2);
  ctx.fill();

  // Petals
  ctx.translate(0, -36);
  ctx.fillStyle = petalColor;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.ellipse(0, -9, 6, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Warm golden center
  ctx.fillStyle = centerColor;
  ctx.beginPath();
  ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
};

const drawTrailBehindFlowers = (
  ctx: CanvasRenderingContext2D,
  width: number,
  groundY: number,
  localP: number,
  alpha: number,
  cue: StoryEffectCue,
  item: StoryEffectLibraryItem,
  direction: 'ltr' | 'rtl',
  elapsedSec: number
) => {
  const colors = item.colors || ['#FF69B4', '#FFD700', '#A78BFA', '#FB7185'];
  const count = Math.max(6, Math.round(8 + cue.density * 10));
  const margin = width * 0.08;
  const span = width - margin * 2;

  ctx.save();
  ctx.globalAlpha = alpha * Math.max(0.5, cue.intensity);

  for (let i = 0; i < count; i++) {
    const frac = i / Math.max(1, count - 1);
    // Bloom sequentially BEHIND the speaker's path!
    const appearAt = frac * 0.72;
    if (localP < appearAt) continue;

    const growRaw = Math.min(1, (localP - appearAt) / 0.16);
    // Elastic gentle pop
    const bloomScale = (growRaw < 1 ? 1 - Math.pow(1 - growRaw, 3) * 0.95 : 1) * (0.72 + seeded(i + 5) * 0.42);
    const x =
      direction === 'ltr'
        ? margin + frac * span
        : width - margin - frac * span;
    const jitterY = (seeded(i + 19) - 0.5) * 14;
    const sway = Math.sin(elapsedSec * 2.4 + i * 0.9) * 0.08;
    const petalColor = colors[i % colors.length];

    // If a custom 3D flower sprite is registered in library.json, draw it instead!
    const sprite3d = getCachedEffectSprite(item.id);
    if (sprite3d) {
      const h = 58 * bloomScale;
      const w = h * sprite3d.aspectRatio;
      ctx.save();
      ctx.translate(x, groundY + jitterY);
      ctx.rotate(sway);
      ctx.drawImage(sprite3d.canvas, -w / 2, -h, w, h);
      ctx.restore();
    } else {
      drawBlossomingFlower(ctx, x, groundY + jitterY, bloomScale, petalColor, '#FACC15', sway);
    }
  }
  ctx.restore();
};

const draw3DSpriteCue = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  groundY: number,
  localP: number,
  alpha: number,
  cue: StoryEffectCue,
  item: StoryEffectLibraryItem,
  elapsedSec: number
) => {
  const sprite = getCachedEffectSprite(item.id);
  if (!sprite) {
    void preloadStoryEffectSprite(item.id);
    return;
  }

  const baseSize = Math.min(width, height) * (item.scaleRatio || 0.18);
  const drawW = sprite.aspectRatio >= 1 ? baseSize * 1.25 : baseSize * sprite.aspectRatio;
  const drawH = drawW / sprite.aspectRatio;
  const dir: 'ltr' | 'rtl' =
    cue.direction === 'rtl' ? 'rtl' : cue.direction === 'ltr' ? 'ltr' : 'ltr';
  const startX = dir === 'ltr' ? -drawW : width + drawW;
  const endX = dir === 'ltr' ? width + drawW : -drawW;
  const x = startX + (endX - startX) * localP;

  let y = height * 0.22;
  if (item.mode === 'sprite_ground_pass') {
    y = groundY - drawH + 8 + Math.abs(Math.sin(elapsedSec * 5.2)) * -4;
  } else if (item.mode === 'sprite_sky_pass') {
    y = height * 0.18 + Math.sin(localP * Math.PI) * -height * 0.06;
  } else {
    y = height * 0.15 + Math.sin(elapsedSec * 2.1) * 12;
  }

  ctx.save();
  ctx.globalAlpha = alpha * Math.max(0.65, cue.intensity);
  ctx.translate(x, y + drawH / 2);
  if (dir === 'rtl' && item.facing !== 'left') {
    ctx.scale(-1, 1);
  }
  ctx.drawImage(sprite.canvas, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
};

const drawShootingStars = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  localP: number,
  alpha: number,
  cue: StoryEffectCue,
  elapsedSec: number
) => {
  const skyMaxY = height * 0.44;
  ctx.save();
  ctx.globalAlpha = alpha * Math.max(0.55, cue.intensity);

  // Soft twinkling background stars
  const starCount = Math.round(14 + cue.density * 14);
  for (let i = 0; i < starCount; i++) {
    const sx = seeded(i * 3.1 + 7) * width;
    const sy = 20 + seeded(i * 5.7 + 13) * skyMaxY;
    const twinkle = 0.45 + Math.abs(Math.sin(elapsedSec * 3.5 + i * 1.4)) * 0.55;
    const r = (2 + seeded(i + 2) * 3) * twinkle;
    ctx.fillStyle = i % 3 === 0 ? '#FEF08A' : '#FFFFFF';
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2–3 shooting stars crossing upper sky
  const cometCount = cue.density > 0.7 ? 3 : 2;
  for (let c = 0; c < cometCount; c++) {
    const offset = c * 0.28;
    const p = ((localP + offset) % 1);
    const x = width * (0.08 + p * 0.96);
    const y = skyMaxY * (0.12 + c * 0.26 + p * 0.28);
    const tailLen = 90 + c * 18;
    const grad = ctx.createLinearGradient(x, y, x - tailLen, y - tailLen * 0.35);
    grad.addColorStop(0, 'rgba(255, 245, 160, 0.95)');
    grad.addColorStop(1, 'rgba(255, 245, 160, 0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - tailLen, y - tailLen * 0.35);
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
};

const drawSparkles = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  alpha: number,
  cue: StoryEffectCue,
  item: StoryEffectLibraryItem,
  elapsedSec: number
) => {
  const colors = item.colors || ['#FFD700', '#FFFBEB', '#F472B6'];
  const count = Math.round(14 + cue.density * 14);
  ctx.save();
  ctx.globalAlpha = alpha * Math.max(0.5, cue.intensity);
  for (let i = 0; i < count; i++) {
    const x = seeded(i * 4.3 + 2) * width;
    const y = 30 + seeded(i * 6.1 + 9) * (height * item.heightRatio);
    const pulse = 0.3 + Math.abs(Math.sin(elapsedSec * 4.2 + i * 1.1)) * 0.7;
    const r = (4 + seeded(i) * 5) * pulse;
    ctx.fillStyle = colors[i % colors.length];
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r * 0.35, y - r * 0.35);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x + r * 0.35, y + r * 0.35);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r * 0.35, y + r * 0.35);
    ctx.lineTo(x - r, y);
    ctx.lineTo(x - r * 0.35, y - r * 0.35);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
};

const drawConfetti = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  alpha: number,
  cue: StoryEffectCue,
  item: StoryEffectLibraryItem,
  elapsedSec: number
) => {
  const colors = item.colors || ['#FFD700', '#FF69B4', '#32CD32', '#38BDF8'];
  const count = Math.round(22 + cue.density * 18);
  const maxY = height * item.heightRatio;
  ctx.save();
  ctx.globalAlpha = alpha * Math.max(0.55, cue.intensity);
  for (let i = 0; i < count; i++) {
    const speed = 75 + seeded(i + 4) * 90;
    const x = seeded(i * 2.9 + 1) * width + Math.sin(elapsedSec * 2.5 + i) * 18;
    const y = (seeded(i * 7.3) * maxY + elapsedSec * speed) % (maxY + 20) - 10;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(elapsedSec * 3.5 + i);
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(-5, -3, 10, 6);
    ctx.restore();
  }
  ctx.restore();
};

const drawRain = (
  ctx: CanvasRenderingContext2D,
  width: number,
  maxSafeY: number,
  alpha: number,
  cue: StoryEffectCue,
  elapsedSec: number
) => {
  const count = Math.round(32 + cue.density * 28);
  ctx.save();
  ctx.globalAlpha = alpha * 0.42 * Math.max(0.45, cue.intensity);
  ctx.strokeStyle = '#E0F2FE';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const speed = 420 + seeded(i + 9) * 180;
    const x = ((seeded(i * 3.7) * width - elapsedSec * 90) % width + width) % width;
    const y = (seeded(i * 11.3) * maxSafeY + elapsedSec * speed) % (maxSafeY + 20) - 20;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 6, y + 22);
    ctx.stroke();
  }
  ctx.restore();
};

const drawSnow = (
  ctx: CanvasRenderingContext2D,
  width: number,
  maxSafeY: number,
  alpha: number,
  cue: StoryEffectCue,
  elapsedSec: number
) => {
  const count = Math.round(28 + cue.density * 26);
  ctx.save();
  ctx.globalAlpha = alpha * 0.68 * Math.max(0.5, cue.intensity);
  for (let i = 0; i < count; i++) {
    const speed = 55 + seeded(i + 3) * 55;
    const x = seeded(i * 4.9) * width + Math.sin(elapsedSec * 1.8 + i) * 20;
    const y = (seeded(i * 8.1) * maxSafeY + elapsedSec * speed) % (maxSafeY + 12) - 6;
    const r = 2.5 + seeded(i) * 3.5;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
};

const drawBubbles = (
  ctx: CanvasRenderingContext2D,
  width: number,
  maxSafeY: number,
  alpha: number,
  cue: StoryEffectCue,
  elapsedSec: number
) => {
  const count = Math.round(12 + cue.density * 12);
  ctx.save();
  ctx.globalAlpha = alpha * 0.62 * Math.max(0.5, cue.intensity);
  for (let i = 0; i < count; i++) {
    const speed = 42 + seeded(i + 6) * 40;
    const x = seeded(i * 5.2) * width + Math.sin(elapsedSec * 1.6 + i) * 16;
    const y = maxSafeY - ((seeded(i * 9.7) * maxSafeY + elapsedSec * speed) % maxSafeY);
    const r = 9 + seeded(i + 1) * 14;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2;
    ctx.fillStyle = 'rgba(186, 230, 253, 0.22)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.arc(x - r * 0.32, y - r * 0.32, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
};

const drawWindLeaves = (
  ctx: CanvasRenderingContext2D,
  width: number,
  maxSafeY: number,
  alpha: number,
  cue: StoryEffectCue,
  item: StoryEffectLibraryItem,
  elapsedSec: number
) => {
  const sprite = getCachedEffectSprite(item.id);
  const colors = item.colors || ['#4ADE80', '#F59E0B'];
  const count = Math.round(8 + cue.density * 8);
  ctx.save();
  ctx.globalAlpha = alpha * 0.72 * Math.max(0.5, cue.intensity);
  for (let i = 0; i < count; i++) {
    const speed = 110 + seeded(i + 5) * 90;
    const x = ((seeded(i * 3.1) * width + elapsedSec * speed) % (width + 80)) - 40;
    const baseY = 45 + seeded(i * 7.4) * (maxSafeY * 0.78);
    const y = baseY + Math.sin(elapsedSec * 2.8 + i) * 22;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(elapsedSec * 1.6 + i);
    if (sprite && i % 3 === 0) {
      const w = 44;
      const h = w / sprite.aspectRatio;
      ctx.drawImage(sprite.canvas, -w / 2, -h / 2, w, h);
    } else {
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.ellipse(0, 0, 11, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
};

/**
 * Renders sky & ground_behind layers STRICTLY BEHIND the talking character and parade vehicle,
 * preserving face, mouth, silhouette, and subtitle legibility.
 */
export const drawStoryEffectsBackLayer = ({
  ctx,
  width,
  height,
  isPortrait,
  subtitleStyle,
  elapsedSec,
  turnProgress,
  cues,
  speakerDirection = 'ltr',
}: StoryEffectsRenderArgs): void => {
  if (!cues || cues.length === 0) return;
  const { groundY } = getSafeBounds(height, isPortrait, subtitleStyle);

  for (const cue of cues) {
    const item = getStoryEffectItem(cue.id);
    if (!item || item.region === 'atmosphere') continue;

    const env = computeCueEnvelope(cue, turnProgress);
    if (!env.active || env.alpha <= 0.01) continue;

    switch (item.mode) {
      case 'trail_behind':
        drawTrailBehindFlowers(ctx, width, groundY, env.localP, env.alpha, cue, item, speakerDirection, elapsedSec);
        break;
      case 'shooting_stars':
        drawShootingStars(ctx, width, height, env.localP, env.alpha, cue, elapsedSec);
        break;
      case 'sparkles':
        drawSparkles(ctx, width, height, env.alpha, cue, item, elapsedSec);
        break;
      case 'confetti':
        drawConfetti(ctx, width, height, env.alpha, cue, item, elapsedSec);
        break;
      case 'sprite_sky_pass':
      case 'sprite_sky_drift':
      case 'sprite_ground_pass':
        draw3DSpriteCue(ctx, width, height, groundY, env.localP, env.alpha, cue, item, elapsedSec);
        break;
      default:
        break;
    }
  }
};

/**
 * Renders subtle atmospheric overlays (rain, snow, wind leaves, bubbles) clipped softly
 * above the speaker badge & subtitle safe band.
 */
export const drawStoryEffectsAtmosphereLayer = ({
  ctx,
  width,
  height,
  isPortrait,
  subtitleStyle,
  elapsedSec,
  turnProgress,
  cues,
}: StoryEffectsRenderArgs): void => {
  if (!cues || cues.length === 0) return;
  const { maxSafeAtmosphereY } = getSafeBounds(height, isPortrait, subtitleStyle);

  for (const cue of cues) {
    const item = getStoryEffectItem(cue.id);
    if (!item || item.region !== 'atmosphere') continue;

    const env = computeCueEnvelope(cue, turnProgress);
    if (!env.active || env.alpha <= 0.01) continue;

    switch (item.mode) {
      case 'rain':
        drawRain(ctx, width, maxSafeAtmosphereY, env.alpha, cue, elapsedSec);
        break;
      case 'snow':
        drawSnow(ctx, width, maxSafeAtmosphereY, env.alpha, cue, elapsedSec);
        break;
      case 'bubbles':
        drawBubbles(ctx, width, maxSafeAtmosphereY, env.alpha, cue, elapsedSec);
        break;
      case 'wind_leaves':
        drawWindLeaves(ctx, width, maxSafeAtmosphereY, env.alpha, cue, item, elapsedSec);
        break;
      default:
        break;
    }
  }
};
