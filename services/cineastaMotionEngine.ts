// Cineasta Motion Engine - 100% Client-Side Video & Animation Pipeline (R$ 0,00 Custo de Servidor)
// Supports: Ken Burns, 3D Parallax/Depth Illusion, Real-Time Physics Particles, Breathing Loop, Dynamic Karaoke Subtitles (Shorts Style), Living Layered Scenes & 3D Gold Pop Title.

import { LivingSceneLayer, LivingSceneConfig, StoryEffectCue } from '../types';
import { safeDecodePCMToAudioBuffer } from './audioUtils';
import {
  ParadeTurnPlan,
  AvatarCutoutSprite,
  drawCharacterParadeLayer,
  processAvatarCutout,
} from './characterParadeEngine';
import {
  drawStoryEffectsBackLayer,
  drawStoryEffectsAtmosphereLayer,
} from './storyEffectsEngine';
import { NarrativeEvent, ForegroundGrounding, isDuplicateCastLayer } from './narrativeDirector';

export { processAvatarCutout };
export type { AvatarCutoutSprite };

export type MotionPreset = 'aventura' | 'calmo' | 'divertido';
export type MotionMode = 'free' | 'premium'; // Free: Ken Burns simples | Premium: História Viva (Parallax + Partículas + Respiração + Avatares)
export type SubtitleStyle = 'karaoke' | 'clean' | 'classic'; // karaoke: Dinâmica Estilo Shorts/Reels | clean: Tela Limpa (Zero texto) | classic: Legenda Padrão

// Helper de sanitização de texto para garantir zero contaminação de [SFX], tags ou instruções na tela
const sanitizeText = (text?: string): string => {
  if (!text) return '';
  return text
    .replace(/\[\s*(?:SFX|sfx|Fx|FX|Câmera|Camera|Som|Efeito|Áudio|Audio|Tada|TADA|Direction|Nota|Trilha)[^\]]*\]/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/🎵\s*\([^)]*\):?/gi, '')
    .replace(/\([^)]*cantando[^)]*\):?/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
};

export interface MotionSceneInput {
  title: string;
  text: string;
  imageUrl?: string;
  audioBase64?: string;
  durationMs?: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  maxAlpha: number;
  color: string;
  type: 'star' | 'sparkle' | 'confetti' | 'bubble' | 'dust';
  rotation: number;
  rotationSpeed: number;
  pulsePhase: number;
}

export class MotionParticleSystem {
  particles: Particle[] = [];
  preset: MotionPreset = 'calmo';
  width: number = 1280;
  height: number = 720;

  constructor(preset: MotionPreset = 'calmo', width = 1280, height = 720) {
    this.preset = preset;
    this.width = width;
    this.height = height;
    this.initPool(preset);
  }

  setPreset(preset: MotionPreset) {
    this.preset = preset;
    this.initPool(preset);
  }

  setDimensions(width: number, height: number) {
    this.width = width;
    this.height = height;
  }

  initPool(preset: MotionPreset) {
    this.particles = [];
    const count = preset === 'aventura' ? 45 : preset === 'divertido' ? 55 : 35;
    const colors =
      preset === 'aventura'
        ? ['#FFD700', '#FF9F1C', '#FFFFFF', '#4CC9F0']
        : preset === 'divertido'
        ? ['#FF477E', '#FFD166', '#06D6A0', '#118AB2', '#9D4EDD']
        : ['#FFF3B0', '#E2EAFC', '#FFFFFF', '#D8F3DC'];

    for (let i = 0; i < count; i++) {
      this.particles.push(this.createParticle(colors, true));
    }
  }

  createParticle(colors: string[], initial = false): Particle {
    const color = colors[Math.floor(Math.random() * colors.length)];
    let type: Particle['type'] = 'sparkle';
    if (this.preset === 'calmo') {
      type = Math.random() > 0.4 ? 'star' : 'dust';
    } else if (this.preset === 'divertido') {
      type = Math.random() > 0.4 ? 'confetti' : 'bubble';
    } else {
      type = Math.random() > 0.5 ? 'sparkle' : 'star';
    }

    return {
      x: Math.random() * this.width,
      y: initial ? Math.random() * this.height : this.height + 20,
      vx: (Math.random() - 0.5) * (this.preset === 'aventura' ? 1.8 : 0.8),
      vy: this.preset === 'divertido' ? -(Math.random() * 2.0 + 0.8) : -(Math.random() * 1.2 + 0.4),
      size: Math.random() * (this.preset === 'divertido' ? 10 : 7) + 3,
      alpha: Math.random() * 0.2 + 0.1,
      maxAlpha: Math.random() * 0.5 + 0.35,
      color,
      type,
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.08,
      pulsePhase: Math.random() * Math.PI * 2,
    };
  }

  updateAndDraw(ctx: CanvasRenderingContext2D, deltaSec = 0.016) {
    const colors =
      this.preset === 'aventura'
        ? ['#FFD700', '#FF9F1C', '#FFFFFF', '#4CC9F0']
        : this.preset === 'divertido'
        ? ['#FF477E', '#FFD166', '#06D6A0', '#118AB2', '#9D4EDD']
        : ['#FFF3B0', '#E2EAFC', '#FFFFFF', '#D8F3DC'];

    ctx.save();
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.rotation += p.rotationSpeed;
      p.pulsePhase += 0.05;

      // Wrap-around
      if (p.y < -30 || p.x < -30 || p.x > this.width + 30) {
        this.particles[i] = this.createParticle(colors);
        continue;
      }

      const pulseAlpha = Math.min(1.0, Math.max(0.1, p.maxAlpha * (0.7 + Math.sin(p.pulsePhase) * 0.3)));
      ctx.globalAlpha = pulseAlpha;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);

      if (p.type === 'star') {
        this.drawStar(ctx, 0, 0, 5, p.size, p.size / 2.2, p.color);
      } else if (p.type === 'confetti') {
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.6);
      } else if (p.type === 'bubble') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        ctx.fill();
      } else {
        // Sparkle / Dust
        ctx.beginPath();
        ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 6;
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private drawStar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    spikes: number,
    outerRadius: number,
    innerRadius: number,
    color: string
  ) {
    let rot = (Math.PI / 2) * 3;
    let x = cx;
    let y = cy;
    const step = Math.PI / spikes;

    ctx.beginPath();
    ctx.moveTo(cx, cy - outerRadius);
    for (let i = 0; i < spikes; i++) {
      x = cx + Math.cos(rot) * outerRadius;
      y = cy + Math.sin(rot) * outerRadius;
      ctx.lineTo(x, y);
      rot += step;

      x = cx + Math.cos(rot) * innerRadius;
      y = cy + Math.sin(rot) * innerRadius;
      ctx.lineTo(x, y);
      rot += step;
    }
    ctx.lineTo(cx, cy - outerRadius);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.fill();
  }
}

/**
 * Preload an image safely handling CORS with fallback SVG
 */
export const preloadImageSafe = async (src?: string): Promise<HTMLImageElement> => {
  return new Promise((resolve) => {
    if (!src) {
      resolve(createFallbackImage());
      return;
    }
    let settled = false;
    const finish = (result: HTMLImageElement) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };
    const timer = window.setTimeout(() => {
      finish(createFallbackImage());
    }, 8000);

    const img = new Image();
    img.crossOrigin = 'anonymous';

    // If external URL, add cache buster to bypass browser cached headers
    if (!src.startsWith('data:')) {
      const buster = src.includes('?') ? `${src}&_cb=${Date.now()}` : `${src}?_cb=${Date.now()}`;
      img.src = buster;
    } else {
      img.src = src;
    }

    img.onload = () => finish(img);
    img.onerror = () => finish(createFallbackImage());
  });
};

const createFallbackImage = (): HTMLImageElement => {
  const img = new Image();
  img.src =
    'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%236366F1"/><stop offset="100%" stop-color="%23A855F7"/></linearGradient></defs><rect width="100%" height="100%" fill="url(%23g)"/><circle cx="640" cy="360" r="180" fill="%23FFD700" opacity="0.25"/><text x="50%" y="50%" font-family="sans-serif" font-weight="bold" font-size="54" fill="%23FFFFFF" dominant-baseline="middle" text-anchor="middle">✨ Cineasta Kids 🎨</text></svg>';
  return img;
};

/**
 * Decodes 16-bit PCM Little Endian Mono 24kHz Base64 string directly to an AudioBuffer
 */
export const decodeBase64PCMToAudioBuffer = (
  audioCtx: AudioContext,
  base64: string,
  sampleRate: number = 24000
): AudioBuffer => {
  return safeDecodePCMToAudioBuffer(audioCtx, base64, sampleRate);
};

/**
 * Helper to draw a 4-pointed glittering sparkle star
 */
export const drawSparkleStar = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string = '#FFFFFF'
) => {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  const inner = radius * 0.22;
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2;
    const nextAngle = angle + Math.PI / 4;
    if (i === 0) {
      ctx.moveTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    } else {
      ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    }
    ctx.lineTo(cx + Math.cos(nextAngle) * inner, cy + Math.sin(nextAngle) * inner);
  }
  ctx.closePath();
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.fill();
  ctx.restore();
};

/**
 * 3D Gleaming Gold "Cineasta Kids" Title Pop (As seen in the showcase video)
 */
export const drawCineastaKidsGoldPopTitle = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  elapsedSec: number,
  isPortrait: boolean
) => {
  const startSec = 2.0;
  if (elapsedSec < startSec) return;

  const t = elapsedSec - startSec;
  let scale = 1.0;
  let alpha = 1.0;

  if (t < 0.5) {
    const p = t / 0.5;
    // Elastic spring pop
    scale = p < 0.7 ? (p / 0.7) * 1.2 : 1.2 - ((p - 0.7) / 0.3) * 0.2;
    alpha = Math.min(1.0, p * 2);
  } else {
    // Gentle pulse and breathing
    scale = 1.0 + Math.sin(t * 2.5) * 0.025;
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  const titleY = isPortrait ? height * 0.11 : height * 0.12;
  const titleX = width / 2;

  ctx.translate(titleX, titleY);
  ctx.scale(scale, scale);

  const fontSize = isPortrait ? 44 : 48;
  ctx.font = `900 ${fontSize}px "Fredoka", "Fredoka One", "Arial Black", cursive, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const text = 'Cineasta Kids';

  // 1. 3D Extruded Deep Shadow (Cast downwards)
  ctx.fillStyle = '#662D00';
  for (let offset = 7; offset >= 1; offset--) {
    ctx.fillText(text, 0, offset);
  }

  // 2. Thick Outer Dark Border
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 10;
  ctx.lineJoin = 'round';
  ctx.strokeText(text, 0, 0);

  // 3. Shiny Gold Gradient Fill
  const textWidth = ctx.measureText(text).width;
  const goldGrad = ctx.createLinearGradient(-textWidth / 2, -fontSize / 2, textWidth / 2, fontSize / 2);
  goldGrad.addColorStop(0, '#FFF9C4');
  goldGrad.addColorStop(0.3, '#FFD700');
  goldGrad.addColorStop(0.65, '#FF9F1C');
  goldGrad.addColorStop(0.9, '#FF6B00');
  goldGrad.addColorStop(1, '#FFD700');

  ctx.fillStyle = goldGrad;
  ctx.fillText(text, 0, 0);

  // 4. Inner White Highlight Stroke
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
  ctx.lineWidth = 2.5;
  ctx.strokeText(text, 0, -1);

  // 5. Sparkle Stars (rotating glittering 4-point stars on letters)
  const sparkleTime = t * 4;
  const sparkles = [
    { x: -textWidth * 0.42, y: -fontSize * 0.35, phase: 0 },
    { x: textWidth * 0.05, y: -fontSize * 0.4, phase: 2 },
    { x: textWidth * 0.42, y: fontSize * 0.25, phase: 4 },
  ];

  sparkles.forEach((sp) => {
    const spAlpha = Math.max(0, Math.sin(sparkleTime + sp.phase));
    if (spAlpha > 0.1) {
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate((sparkleTime + sp.phase) * 0.6);
      ctx.globalAlpha = spAlpha * alpha;
      drawSparkleStar(ctx, 0, 0, 12 * spAlpha, '#FFFFFF');
      drawSparkleStar(ctx, 0, 0, 7 * spAlpha, '#FFE57F');
      ctx.restore();
    }
  });

  ctx.restore();
};

// Cache for chroma-keyed sticker canvases to avoid recalculating pixel transparency on every frame
const processedStickersMap = new WeakMap<HTMLImageElement, HTMLCanvasElement>();

/**
 * Removes white/near-white backgrounds from sticker images (chroma keying)
 * Returns an HTMLCanvasElement with transparent background.
 */
export const processStickerChromaKey = (
  img: HTMLImageElement | HTMLCanvasElement
): HTMLCanvasElement | HTMLImageElement => {
  if (img instanceof HTMLCanvasElement) return img;
  if (processedStickersMap.has(img)) return processedStickersMap.get(img)!;

  const w = img.naturalWidth || img.width || 512;
  const h = img.naturalHeight || img.height || 512;
  const offCanvas = document.createElement('canvas');
  offCanvas.width = w;
  offCanvas.height = h;
  const ctx = offCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return img;

  ctx.drawImage(img, 0, 0, w, h);
  try {
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      // Check if pixel is white, off-white or light gray (background of generated sticker)
      if (r > 190 && g > 190 && b > 190) {
        const brightness = (r + g + b) / 3;
        if (brightness > 228) {
          data[i + 3] = 0; // Pure white background -> 100% Transparent
        } else {
          // Smooth anti-aliased alpha transition near object boundaries
          const alphaFactor = (228 - brightness) / 38;
          data[i + 3] = Math.max(0, Math.min(255, Math.floor(data[i + 3] * alphaFactor)));
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
    processedStickersMap.set(img, offCanvas);
    return offCanvas;
  } catch (e) {
    console.warn('Chroma key error:', e);
    return img;
  }
};

/**
 * Loads an image asset, executes chroma keying to strip white/background pixels,
 * and exports it as a pristine transparent PNG data URL (data:image/png;base64,...).
 */
export const convertAssetToTransparentPng = async (imageUrl: string): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = imageUrl.startsWith('data:') ? '' : 'anonymous';
    img.onload = () => {
      try {
        const canvas = processStickerChromaKey(img);
        if (canvas instanceof HTMLCanvasElement) {
          const pngUrl = canvas.toDataURL('image/png');
          resolve(pngUrl);
          return;
        }
      } catch (err) {
        console.warn('Error converting asset to transparent PNG:', err);
      }
      resolve(imageUrl);
    };
    img.onerror = () => {
      console.warn('Could not load image for transparent PNG conversion, falling back to original URL');
      resolve(imageUrl);
    };
    img.src = imageUrl;
  });
};

/**
 * Render Atores da Cena Viva em Movimento Contínuo (Animais e Personagens em Travessia / Caminhada Real)
 * 1. Atores de Cena: Atravessam o cenário de uma borda a outra ou entram e param para interagir.
 * 2. Ciclo de Passada / Caminhada Infantil Simulada (Bobbing & Tilt Walk Cycle):
 *    - Oscilação rítmica vertical dos passos (sobe e desce natural)
 *    - Inclinação orgânica para frente e para trás alternando a passada (waddle)
 *    - Orientação horizontal correta (olha para a direção do movimento)
 *    - Sombra projetada suave no chão para ancorar o personagem ao solo
 * 3. Sincronia com a narração (início no timing exato da frase).
 */
export const drawLivingSceneLayers = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  elapsedSec: number,
  layersWithImgs: { layer: LivingSceneLayer; img: HTMLImageElement | HTMLCanvasElement }[],
  isPortrait: boolean
) => {
  if (!layersWithImgs || layersWithImgs.length === 0) return;

  layersWithImgs.forEach(({ layer, img }, idx) => {
    const enterAt = layer.enterAtSeconds ?? (0.3 + idx * 0.7);
    if (elapsedSec < enterAt) return; // Ainda não chegou o momento da narração

    const t = elapsedSec - enterAt;
    const duration = layer.durationSeconds || 6.5; // Tempo da caminhada / travessia

    // Determina o tipo de movimento
    const movementType =
      layer.movementType ||
      (layer.animation === 'fly_across' ? 'fly_across' : idx % 2 === 0 ? 'walk_across' : 'enter_and_stay');

    // Determina a direção (esquerda para a direita ou direita para a esquerda)
    const direction =
      layer.direction || (idx % 2 === 0 ? 'left_to_right' : 'right_to_left');

    // Altitude (chão ou céu)
    const altitude =
      layer.altitude || (movementType === 'fly_across' ? 'sky' : 'ground');

    // Imagem limpa com recorte de borda (preserva olhos/brancos internos) + fallback para chroma-key clássico
    const cutout = processAvatarCutout(img);
    const cleanImg = cutout.mode === 'transparent_sprite' ? cutout.canvas : processStickerChromaKey(img);
    const imgWidth = cleanImg instanceof HTMLCanvasElement ? cleanImg.width : cleanImg.naturalWidth || 400;
    const imgHeight = cleanImg instanceof HTMLCanvasElement ? cleanImg.height : cleanImg.naturalHeight || 400;
    const imgAspect = imgWidth / imgHeight;

    // Padrão oficial de tamanho calibrado pelo vídeo de referência BotKids (1280x720):
    // - Atores/veículos de solo: ~24.5% da altura em 16:9 (~176px @ 720p) | ~15.5% em 9:16 (~198px @ 1280p)
    // - Criaturas aéreas (aves/insetos): ~12.5% em 16:9 (~90px) | ~9.5% em 9:16 (~121px)
    const baseScale = layer.position?.scale ?? 0.95;
    const trimmedFactor = cutout.mode === 'transparent_sprite' ? 1.0 : 1.48;
    const targetRatio =
      altitude === 'sky'
        ? isPortrait
          ? 0.095
          : 0.125
        : isPortrait
        ? 0.155
        : 0.245;
    const targetHeight = height * targetRatio * baseScale * trimmedFactor;
    const targetWidth = targetHeight * imgAspect;

    // Posição Y base de acordo com a altitude (aves voam acima da cabeça dos personagens)
    let baseY = altitude === 'sky' 
      ? height * (isPortrait ? 0.15 : 0.14)
      : height * (isPortrait ? 0.65 : 0.68);

    // Se o usuário especificou y customizado na camada, respeita
    if (layer.position?.y && layer.position.y !== 68) {
      baseY = (layer.position.y / 100) * height;
    }

    let currentX = 0;
    let isMoving = true;
    const progress = Math.min(1.0, t / duration);

    // Cálculo da trajetória horizontal X
    if (movementType === 'walk_across' || movementType === 'trot_across' || movementType === 'fly_across') {
      // Atravessa de um lado ao outro da tela
      if (direction === 'left_to_right') {
        const startX = -targetWidth * 0.7;
        const endX = width + targetWidth * 0.7;
        currentX = startX + (endX - startX) * progress;
      } else {
        const startX = width + targetWidth * 0.7;
        const endX = -targetWidth * 0.7;
        currentX = startX + (endX - startX) * progress;
      }
      if (progress >= 1.0) {
        // Já completou a travessia
        return;
      }
    } else {
      // 'enter_and_stay': Entra caminhando e para no terço da cena para participar
      const walkInTime = Math.min(duration * 0.5, 3.0);
      const walkInProgress = Math.min(1.0, t / walkInTime);

      const targetStopX = direction === 'left_to_right'
        ? (layer.position?.x ? (layer.position.x / 100) * width : width * 0.28)
        : (layer.position?.x ? (layer.position.x / 100) * width : width * 0.72);

      if (walkInProgress < 1.0) {
        // Ainda está caminhando até a posição
        const easeWalk = 1 - Math.pow(1 - walkInProgress, 2);
        const startX = direction === 'left_to_right' ? -targetWidth * 0.6 : width + targetWidth * 0.6;
        currentX = startX + (targetStopX - startX) * easeWalk;
        isMoving = true;
      } else {
        // Parou na posição e fica interagindo / respirando
        currentX = targetStopX;
        isMoving = false;
      }
    }

    // Física do Ciclo de Passada (Bobbing & Tilt)
    let bobbing = 0;
    let tilt = 0;
    let squashY = 1.0;

    if (movementType === 'fly_across' || altitude === 'sky') {
      // Voo Ondulante de Pássaro/Borboleta
      bobbing = Math.sin(t * 3.5 + idx) * (height * 0.035);
      tilt = Math.cos(t * 3.5 + idx) * 0.08;
      squashY = 1.0 + Math.sin(t * 8.0) * 0.06; // bater de asas
    } else if (isMoving) {
      // Ciclo de Caminhada / Trote Infantil
      const stepFreq = movementType === 'trot_across' ? 9.5 : 7.0; // passos por segundo
      const bobHeight = movementType === 'trot_across' ? height * 0.032 : height * 0.022;

      // Passada ritmada (sobe e desce dos passos)
      bobbing = -Math.abs(Math.sin(t * stepFreq)) * bobHeight;
      // Inclinação alternada do corpo (balanço natural da passada)
      tilt = Math.sin(t * stepFreq) * (movementType === 'trot_across' ? 0.10 : 0.065);
      // Leve compressão e estiramento elástico no solo
      squashY = 1.0 + Math.sin(t * stepFreq * 2) * 0.03;
    } else {
      // Respiração orgânica em repouso
      bobbing = Math.sin(t * 2.2 + idx) * 4;
      tilt = Math.sin(t * 1.5 + idx) * 0.02;
      squashY = 1.0 + Math.sin(t * 2.0) * 0.02;
    }

    const finalY = baseY + bobbing;

    // 1. Desenha Sombra Projetada Suave no Solo (Apenas para criaturas terrestres)
    if (altitude !== 'sky') {
      ctx.save();
      const shadowY = baseY + targetHeight * 0.44;
      ctx.translate(currentX, shadowY);
      ctx.scale(1, 0.28);
      ctx.beginPath();
      // A sombra se contrai levemente quando o animal salta na passada
      const shadowRadius = (targetWidth * 0.38) * (1 - Math.abs(bobbing) / (height * 0.06) * 0.25);
      ctx.arc(0, 0, Math.max(10, shadowRadius), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
      ctx.fill();
      ctx.restore();
    }

    // 2. Desenha o Ator em Movimento
    ctx.save();
    ctx.translate(currentX, finalY);

    // Se estiver se movendo para a esquerda, espelha horizontalmente para sempre olhar para frente
    if (direction === 'right_to_left') {
      ctx.scale(-1, 1);
    }

    ctx.rotate(tilt);
    ctx.scale(1.0, squashY);

    // Suave profundidade com sombra projetada
    ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 4;

    ctx.drawImage(cleanImg, -targetWidth / 2, -targetHeight / 2, targetWidth, targetHeight);
    ctx.restore();
  });
};

export interface ActiveSpeakerInfo {
  speakerType: 'narrator' | 'character';
  avatarId?: string;
  speakerName: string;
  emotion?: string;
}

export interface CastAvatarRenderItem {
  id: string;
  name: string;
  img: HTMLImageElement | HTMLCanvasElement;
  cutout?: AvatarCutoutSprite;
}

/**
 * Draws a crisp, rounded speaker name badge cleanly positioned without overlapping subtitles.
 */
const drawSpeakerBadge = (
  ctx: CanvasRenderingContext2D,
  label: string,
  centerX: number,
  centerY: number,
  isNarrator: boolean,
  isPortrait: boolean
) => {
  const cleanLabel = sanitizeText(label);
  if (!cleanLabel) return;

  ctx.save();
  const fontSize = isPortrait ? 20 : 21;
  ctx.font = `700 ${fontSize}px "Fredoka", "Arial Rounded MT Bold", "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const padX = 18;
  const badgeHeight = isPortrait ? 34 : 36;
  const textWidth = ctx.measureText(cleanLabel).width;
  const badgeWidth = textWidth + padX * 2;
  const x = centerX - badgeWidth / 2;
  const y = centerY - badgeHeight / 2;
  const r = badgeHeight / 2;

  ctx.fillStyle = isNarrator ? 'rgba(30, 41, 59, 0.92)' : '#FFD700';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 3.5;

  ctx.beginPath();
  ctx.roundRect(x, y, badgeWidth, badgeHeight, r);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isNarrator ? '#FFFFFF' : '#000000';
  ctx.fillText(cleanLabel, centerX, centerY + 1);
  ctx.restore();
};

/**
 * Draws cast avatars with clear active-speaker highlight (NO lip-sync).
 * Speaking character scales up with golden glow and subtle bounce; others gently dim and stay calm.
 */
const drawActiveCastOverlay = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  elapsedMs: number,
  castAvatars: CastAvatarRenderItem[],
  activeSpeaker: ActiveSpeakerInfo,
  isPortrait: boolean
) => {
  if (!castAvatars || castAvatars.length === 0) return;

  const visibleCast = castAvatars.slice(0, 4);
  const count = visibleCast.length;
  const baseSize = isPortrait ? (count <= 2 ? 78 : 64) : count <= 2 ? 96 : 80;
  const marginX = isPortrait ? 26 : 44;
  const gap = isPortrait ? 16 : 22;

  // Place avatars near bottom-left/right flanks ABOVE the subtitle band so nothing overlaps text
  const baseCenterY = isPortrait ? height - 335 : height - 205;

  visibleCast.forEach((member, idx) => {
    const isSpeaking =
      activeSpeaker.speakerType === 'character' &&
      ((activeSpeaker.avatarId && member.id === activeSpeaker.avatarId) ||
        member.name.trim().toLowerCase() === activeSpeaker.speakerName.trim().toLowerCase());

    const scale = isSpeaking ? 1.14 : 0.86;
    const size = baseSize * scale;
    const bounce = isSpeaking ? Math.abs(Math.sin((elapsedMs / 1000) * 6.0)) * 10 : 0;

    let centerX: number;
    if (count === 1) {
      centerX = marginX + baseSize * 0.65;
    } else if (count === 2) {
      centerX = idx === 0 ? marginX + baseSize * 0.6 : width - marginX - baseSize * 0.6;
    } else if (idx < Math.ceil(count / 2)) {
      centerX = marginX + baseSize * 0.6 + idx * (baseSize + gap);
    } else {
      const rightIdx = idx - Math.ceil(count / 2);
      centerX = width - marginX - baseSize * 0.6 - rightIdx * (baseSize + gap);
    }

    const centerY = baseCenterY - bounce;

    ctx.save();
    ctx.globalAlpha = isSpeaking ? 1.0 : 0.62;

    if (isSpeaking) {
      ctx.shadowColor = 'rgba(255, 215, 0, 0.85)';
      ctx.shadowBlur = 18;
    }

    // Outer Ring
    ctx.beginPath();
    ctx.arc(centerX, centerY, size / 2 + (isSpeaking ? 6 : 3), 0, Math.PI * 2);
    ctx.fillStyle = isSpeaking ? '#FFD700' : '#475569';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = isSpeaking ? 4 : 2.5;
    ctx.strokeStyle = '#000000';
    ctx.stroke();

    // Inner White Ring
    ctx.beginPath();
    ctx.arc(centerX, centerY, size / 2 + 1.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    // Avatar Image Clip
    ctx.save();
    ctx.beginPath();
    ctx.arc(centerX, centerY, size / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(member.img, centerX - size / 2, centerY - size / 2, size, size);
    ctx.restore();

    // Compact Name Pill underneath
    const pillFontSize = isSpeaking ? 15 : 13;
    ctx.font = `700 ${pillFontSize}px "Fredoka", "Arial Rounded MT Bold", "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const shortName = member.name.length > 14 ? member.name.slice(0, 13) + '…' : member.name;
    const pillW = Math.max(58, ctx.measureText(shortName).width + 16);
    const pillH = isSpeaking ? 24 : 20;
    const pillY = centerY + size / 2 + 12;

    ctx.fillStyle = isSpeaking ? '#FFD700' : 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(centerX - pillW / 2, pillY - pillH / 2, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isSpeaking ? '#000000' : '#FFFFFF';
    ctx.fillText(shortName, centerX, pillY + 0.5);

    ctx.restore();
  });
};

/**
 * Subtle zero-cost foreground grounding layer drawn AFTER characters' feet and strictly BEFORE subtitles.
 * Hugs ONLY the outer bottom flanks so faces, knees, and central subtitle text stay completely unobstructed.
 */
const drawForegroundGroundingLayer = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  groundY: number,
  mode: ForegroundGrounding,
  elapsedSec: number,
  isPortrait: boolean
) => {
  if (!mode || mode === 'none') return;

  ctx.save();
  if (mode === 'foliage') {
    const clusters = [
      { baseX: 0.02, dir: 1, hFactor: isPortrait ? 0.065 : 0.105, shade: '#0B2E22', blades: 5 },
      { baseX: 0.10, dir: 1, hFactor: isPortrait ? 0.052 : 0.082, shade: '#144532', blades: 4 },
      { baseX: 0.18, dir: 1, hFactor: isPortrait ? 0.040 : 0.062, shade: '#1B5E3F', blades: 3 },
      { baseX: 0.82, dir: -1, hFactor: isPortrait ? 0.040 : 0.062, shade: '#1B5E3F', blades: 3 },
      { baseX: 0.90, dir: -1, hFactor: isPortrait ? 0.052 : 0.082, shade: '#144532', blades: 4 },
      { baseX: 0.98, dir: -1, hFactor: isPortrait ? 0.065 : 0.105, shade: '#0B2E22', blades: 5 },
    ];
    const baseY = Math.min(height, groundY + Math.round(height * 0.032));
    clusters.forEach((cl, cIdx) => {
      const cx = width * cl.baseX;
      ctx.fillStyle = cl.shade;
      ctx.globalAlpha = cIdx === 0 || cIdx === 5 ? 0.72 : 0.56;
      for (let b = 0; b < cl.blades; b++) {
        const bladeSpread = (b - (cl.blades - 1) / 2) * (width * 0.015);
        const bladeH = height * cl.hFactor * (0.72 + ((b * 37) % 10) * 0.032);
        const bladeW = Math.max(8, width * 0.014);
        const sway = Math.sin(elapsedSec * 1.35 + cIdx * 0.9 + b * 0.7) * Math.max(2, width * 0.004);
        const lean = cl.dir * bladeW * 0.9 + sway;

        ctx.beginPath();
        ctx.moveTo(cx + bladeSpread - bladeW * 0.65, baseY + 12);
        ctx.quadraticCurveTo(
          cx + bladeSpread + lean * 0.45,
          baseY - bladeH * 0.55,
          cx + bladeSpread + lean,
          baseY - bladeH
        );
        ctx.quadraticCurveTo(
          cx + bladeSpread + bladeW * 0.7 + lean * 0.35,
          baseY - bladeH * 0.48,
          cx + bladeSpread + bladeW * 0.65,
          baseY + 12
        );
        ctx.closePath();
        ctx.fill();
      }
    });
  } else if (mode === 'water_mist') {
    const flankXs = [0.06, 0.14, 0.21, 0.79, 0.86, 0.94];
    flankXs.forEach((fx, idx) => {
      const driftX = Math.sin(elapsedSec * 0.9 + idx * 1.3) * (width * 0.012);
      const px = width * fx + driftX;
      const py = groundY + (idx % 2 === 0 ? 4 : -6);
      const rx = width * (isPortrait ? 0.095 : 0.075);
      const ry = Math.max(10, height * 0.022);
      const grad = ctx.createRadialGradient(px, py, 2, px, py, rx);
      grad.addColorStop(0, 'rgba(224, 242, 254, 0.28)');
      grad.addColorStop(0.6, 'rgba(186, 230, 253, 0.12)');
      grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle translucent ripple arc hugging outer edge
      ctx.strokeStyle = 'rgba(240, 249, 255, 0.26)';
      ctx.lineWidth = Math.max(1.2, height * 0.0022);
      ctx.beginPath();
      ctx.ellipse(px, py + ry * 0.42, rx * 0.62, ry * 0.26, 0, Math.PI * 0.12, Math.PI * 0.88);
      ctx.stroke();
    });
  }
  ctx.restore();
};

/**
 * Main Frame Rendering Function for Cineasta Motion Engine
 */
export const renderMotionSceneFrame = ({
  ctx,
  canvas,
  img,
  progress,
  turnProgress,
  elapsedMs,
  preset = 'calmo',
  mode = 'premium',
  sceneIndex = 0,
  chapterTitle,
  chapterText,
  avatarImages = [],
  castAvatars,
  activeSpeaker,
  livingLayers = [],
  titleAnimation = 'cineasta_kids_gold_pop',
  particleSystem,
  aspectRatio = '16:9',
  subtitleStyle = 'karaoke',
  paradeEnabled = false,
  paradeTurnPlan,
  effectCues,
  narrativeEvent,
  hasCleanBackground = false,
}: {
  ctx: CanvasRenderingContext2D;
  canvas: HTMLCanvasElement;
  img: HTMLImageElement;
  progress: number; // 0.0 -> 1.0 (whole scene)
  turnProgress?: number; // 0.0 -> 1.0 (current dialogue turn, if any)
  elapsedMs: number;
  preset: MotionPreset;
  mode: MotionMode;
  sceneIndex: number;
  chapterTitle: string;
  chapterText: string;
  avatarImages?: HTMLImageElement[];
  castAvatars?: CastAvatarRenderItem[];
  activeSpeaker?: ActiveSpeakerInfo;
  livingLayers?: { layer: LivingSceneLayer; img: HTMLImageElement | HTMLCanvasElement }[];
  titleAnimation?: 'cineasta_kids_gold_pop' | 'none' | string;
  particleSystem?: MotionParticleSystem;
  aspectRatio?: '16:9' | '9:16';
  subtitleStyle?: SubtitleStyle;
  paradeEnabled?: boolean;
  paradeTurnPlan?: ParadeTurnPlan;
  effectCues?: StoryEffectCue[];
  narrativeEvent?: NarrativeEvent;
  hasCleanBackground?: boolean;
}) => {
  const width = canvas.width;
  const height = canvas.height;
  const isPortrait = aspectRatio === '9:16';
  const isPremium = mode === 'premium';
  const elapsedSec = elapsedMs / 1000;

  // Sanitiza rigorosamente textos de qualquer tag residual ([SFX], etc.)
  const cleanText = sanitizeText(chapterText);
  const subtitleProgress = typeof turnProgress === 'number' ? turnProgress : progress;

  ctx.clearRect(0, 0, width, height);

  // 1. Intentional Camera Framing (reuses single background image; 0 extra calls!)
  let currentScale: number;
  let panX = 0;
  let panY = 0;
  let breathingScale = 1.0;
  let tiltOffset = 0;

  if (narrativeEvent) {
    // Calm, shot-driven framing tied directly to the narrative beat (no frantic wobble!)
    const z0 = narrativeEvent.cameraZoomStart;
    const z1 = narrativeEvent.cameraZoomEnd;
    currentScale = z0 + (z1 - z0) * subtitleProgress;

    const maxFocusPanX = width * Math.min(0.035, (currentScale - 1.0) * 0.42);
    const maxFocusPanY = height * Math.min(0.025, (currentScale - 1.0) * 0.35);
    panX = (0.5 - narrativeEvent.cameraFocusX) * 2 * maxFocusPanX;
    panY = (0.5 - narrativeEvent.cameraFocusY) * 2 * maxFocusPanY;
    breathingScale = narrativeEvent.calmCamera ? 1.0 : 1.0 + Math.sin(elapsedSec * Math.PI) * 0.008;
    tiltOffset = 0;
  } else {
    const dir = sceneIndex % 4;
    let zoomStart = 1.0;
    let zoomEnd = preset === 'aventura' ? 1.18 : preset === 'divertido' ? 1.14 : 1.10;
    if (dir === 1 || dir === 3) {
      const temp = zoomStart;
      zoomStart = zoomEnd;
      zoomEnd = temp;
    }
    currentScale = zoomStart + (zoomEnd - zoomStart) * progress;

    const maxPan = width * 0.04;
    if (dir === 0) {
      panX = (progress - 0.5) * -maxPan;
    } else if (dir === 1) {
      panX = (progress - 0.5) * maxPan;
    } else if (dir === 2) {
      panY = (progress - 0.5) * -(maxPan * 0.6);
    } else {
      panX = Math.sin(progress * Math.PI) * (maxPan * 0.5);
    }
    if (isPremium) {
      breathingScale = 1.0 + Math.sin((elapsedMs / 1000) * Math.PI) * 0.015;
      tiltOffset = Math.sin((elapsedMs / 1500) * Math.PI) * 8;
    }
  }

  // Aspect ratio fitting
  const canvasAspect = width / height;
  const imgAspect = (img.naturalWidth || img.width || 1280) / (img.naturalHeight || img.height || 720);
  let baseDrawWidth = width;
  let baseDrawHeight = height;

  if (imgAspect > canvasAspect) {
    baseDrawWidth = height * imgAspect;
  } else {
    baseDrawHeight = width / imgAspect;
  }

  const finalDrawWidth = baseDrawWidth * currentScale * breathingScale;
  const finalDrawHeight = baseDrawHeight * currentScale * breathingScale;
  const drawX = (width - finalDrawWidth) / 2 + panX + (isPremium ? tiltOffset : 0);
  const drawY = (height - finalDrawHeight) / 2 + panY;

  // Draw background image with optional zero-cost depth-of-field blur & dim on focus shots
  const blurPx = narrativeEvent?.backgroundBlurPx || 0;
  const dimAlpha = narrativeEvent?.backgroundDimAlpha || 0;

  ctx.save();
  if (blurPx > 0 && 'filter' in ctx) {
    try {
      const pad = Math.ceil(blurPx * 2.5);
      ctx.filter = `blur(${blurPx}px)`;
      ctx.drawImage(img, drawX - pad, drawY - pad, finalDrawWidth + pad * 2, finalDrawHeight + pad * 2);
    } catch {
      ctx.filter = 'none';
      ctx.drawImage(img, drawX, drawY, finalDrawWidth, finalDrawHeight);
    }
  } else {
    ctx.drawImage(img, drawX, drawY, finalDrawWidth, finalDrawHeight);
  }
  ctx.restore();

  if (dimAlpha > 0) {
    ctx.save();
    ctx.fillStyle = `rgba(10, 14, 26, ${Math.min(0.45, dimAlpha).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 3. Draw ambient-only Living Scene layers (NEVER duplicate cast characters; hide ground layers during active dialogue!)
  if (livingLayers && livingLayers.length > 0) {
    const castNames = (castAvatars || []).map((c) => c.name).filter(Boolean);
    const isDialogueActive = Boolean(paradeEnabled && narrativeEvent && narrativeEvent.speakerType === 'character');
    const safeAmbientLayers = livingLayers.filter((entry) => {
      if (isDuplicateCastLayer(entry.layer, castNames)) return false;
      const altitude = entry.layer.altitude || (entry.layer.movementType === 'fly_across' || entry.layer.animation === 'fly_across' ? 'sky' : 'ground');
      if (isDialogueActive && altitude !== 'sky') return false;
      return true;
    });
    if (safeAmbientLayers.length > 0) {
      drawLivingSceneLayers(ctx, width, height, elapsedSec, safeAmbientLayers, isPortrait);
    }
  }

  // 3B. Synchronized Story Effects — Atmosphere (soft rain/snow/bubbles/leaves above safe band)
  if (effectCues && effectCues.length > 0) {
    drawStoryEffectsAtmosphereLayer({
      ctx,
      width,
      height,
      isPortrait,
      subtitleStyle,
      elapsedSec,
      turnProgress: subtitleProgress,
      cues: effectCues,
      speakerDirection: paradeTurnPlan?.direction || 'ltr',
    });
  }

  // 4. Draw Particle System Overlay (Premium Mode)
  if (isPremium && particleSystem) {
    particleSystem.updateAndDraw(ctx);
  }

  // 5. 3D Sparkling Gold "Cineasta Kids" Title Animation (never draws chapter title caption!)
  if (titleAnimation === 'cineasta_kids_gold_pop') {
    drawCineastaKidsGoldPopTitle(ctx, width, height, elapsedSec, isPortrait);
  }

  // 6. Contrast Vignette / Dark Bottom Gradient for Subtitles (only if not clean mode)
  if (subtitleStyle !== 'clean') {
    const gradientHeight = isPortrait ? height * 0.45 : height * 0.40;
    const grad = ctx.createLinearGradient(0, height - gradientHeight, 0, height);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.0)');
    grad.addColorStop(0.32, 'rgba(0, 0, 0, 0.58)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.92)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, height - gradientHeight, width, gradientHeight);
  }

  // 6B. Synchronized Story Effects — Sky & Ground-Behind Layer (strictly BEHIND speaker!)
  if (effectCues && effectCues.length > 0) {
    drawStoryEffectsBackLayer({
      ctx,
      width,
      height,
      isPortrait,
      subtitleStyle,
      elapsedSec,
      turnProgress: subtitleProgress,
      cues: effectCues,
      speakerDirection: paradeTurnPlan?.direction || 'ltr',
    });
  }

  // 7. Surprise Character Parade Layer (independent bottom-stage layer with rotating vehicles & mic)
  const useParadeForFrame = Boolean(paradeEnabled && paradeTurnPlan);
  if (useParadeForFrame && paradeTurnPlan) {
    let paradeAvatarImg: HTMLImageElement | HTMLCanvasElement | undefined;
    let paradeAvatarCutout: AvatarCutoutSprite | undefined;
    if (paradeTurnPlan.speakerType === 'character') {
      const targetId = activeSpeaker?.avatarId || paradeTurnPlan.speakerId;
      const targetName = (activeSpeaker?.speakerName || paradeTurnPlan.speakerName || '').trim().toLowerCase();
      const matched =
        castAvatars?.find((c) => c.id === targetId) ||
        castAvatars?.find((c) => c.name.trim().toLowerCase() === targetName);
      paradeAvatarImg = matched?.img || avatarImages?.[0];
      paradeAvatarCutout = matched?.cutout;
    }

    drawCharacterParadeLayer({
      ctx,
      width,
      height,
      isPortrait,
      subtitleStyle,
      elapsedMs,
      turnProgress: subtitleProgress,
      turnPlan: paradeTurnPlan,
      avatarImg: paradeAvatarImg,
      avatarCutout: paradeAvatarCutout,
      castAvatars,
      speakerName: activeSpeaker?.speakerName || paradeTurnPlan.speakerName,
      emotion: activeSpeaker?.emotion,
      narrativeEvent,
      hasCleanBackground,
    });
  } else if (activeSpeaker && castAvatars && castAvatars.length > 0 && (!livingLayers || livingLayers.length === 0)) {
    // Classic static active-speaker highlight when parade is disabled
    drawActiveCastOverlay(ctx, width, height, elapsedMs, castAvatars, activeSpeaker, isPortrait);
  } else if (isPremium && avatarImages && avatarImages.length > 0 && (!livingLayers || livingLayers.length === 0)) {
    avatarImages.slice(0, 2).forEach((avImg, idx) => {
      const isLeft = idx === 0;
      const bounce = Math.abs(Math.sin((elapsedMs / 1000) * 5.5)) * 14;
      const avSize = isPortrait ? 90 : 120;
      const avX = isLeft ? (isPortrait ? 30 : 60) : width - (isPortrait ? 30 : 60) - avSize;
      const avY = height - (isPortrait ? 360 : 210) - bounce;

      ctx.save();
      ctx.beginPath();
      ctx.arc(avX + avSize / 2, avY + avSize / 2, avSize / 2 + 6, 0, Math.PI * 2);
      ctx.fillStyle = '#FFD700';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#000000';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(avX + avSize / 2, avY + avSize / 2, avSize / 2 + 2, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(avX + avSize / 2, avY + avSize / 2, avSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(avImg, avX, avY, avSize, avSize);
      ctx.restore();
    });
  }

  // 7B. Subtle foreground grounding layer strictly on lower outer edges (after feet, before subtitles!)
  if (narrativeEvent && narrativeEvent.foregroundGrounding !== 'none') {
    const maxSafeGroundY =
      subtitleStyle === 'clean'
        ? Math.round(height * 0.88)
        : Math.round(height * (isPortrait ? 0.73 : 0.80));
    const fgGroundY = Math.min(maxSafeGroundY, Math.round(height * narrativeEvent.groundYRatio));
    drawForegroundGroundingLayer(
      ctx,
      width,
      height,
      fgGroundY,
      narrativeEvent.foregroundGrounding,
      elapsedSec,
      isPortrait
    );
  }

  // If mode is 'clean', skip subtitles (keeping visual scene & parade clean)
  if (subtitleStyle === 'clean') {
    return;
  }

  // 8. Optional Speaker Name Badge above subtitle (dialogue / mixed mode)
  if (activeSpeaker && activeSpeaker.speakerName) {
    const badgeY =
      subtitleStyle === 'karaoke'
        ? height - (isPortrait ? 245 : 154)
        : height - (isPortrait ? 242 : 162);
    drawSpeakerBadge(
      ctx,
      activeSpeaker.speakerName,
      width / 2,
      badgeY,
      activeSpeaker.speakerType === 'narrator',
      isPortrait
    );
  }

  // 9. Dynamic Karaoke Subtitles (Shorts / Reels Style) or Classic
  const words = cleanText.split(' ').filter(Boolean);
  if (words.length === 0) return;

  if (subtitleStyle === 'karaoke') {
    const activeWordIdx = Math.min(words.length - 1, Math.max(0, Math.floor(subtitleProgress * words.length)));

    const chunkSize = isPortrait ? 4 : 5;
    const currentChunkIndex = Math.floor(activeWordIdx / chunkSize);
    const chunkWords = words.slice(currentChunkIndex * chunkSize, (currentChunkIndex + 1) * chunkSize);
    const chunkActiveIdx = activeWordIdx % chunkSize;

    ctx.save();
    const fontFamily = '"Fredoka", "Arial Rounded MT Bold", "Segoe UI", sans-serif';
    let baseFontSize = isPortrait ? 36 : 38;
    const activeScale = 1.12;
    const subY = height - (isPortrait ? 175 : 88);
    const maxAllowedWidth = width - (isPortrait ? 60 : 120);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    const measureChunk = (fontSize: number) => {
      const activeSize = Math.round(fontSize * activeScale);
      const wordGap = Math.max(14, Math.round(fontSize * 0.45));
      const strokePad = 6;
      const widths = chunkWords.map((w, i) => {
        ctx.font = `700 ${i === chunkActiveIdx ? activeSize : fontSize}px ${fontFamily}`;
        return ctx.measureText(w).width + strokePad;
      });
      const total = widths.reduce((a, b) => a + b, 0) + wordGap * Math.max(0, chunkWords.length - 1);
      return { widths, wordGap, total, activeSize };
    };

    let layout = measureChunk(baseFontSize);
    while (layout.total > maxAllowedWidth && baseFontSize > 20) {
      baseFontSize -= 2;
      layout = measureChunk(baseFontSize);
    }

    let currentX = (width - layout.total) / 2;

    chunkWords.forEach((word, i) => {
      const isWordActive = i === chunkActiveIdx;
      const wordCenterX = currentX + layout.widths[i] / 2;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;

      if (isWordActive) {
        ctx.font = `700 ${layout.activeSize}px ${fontFamily}`;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = Math.max(6, Math.round(layout.activeSize * 0.22));
        ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = 8;
        ctx.strokeText(word, wordCenterX, subY - 4);
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#FFD700';
        ctx.fillText(word, wordCenterX, subY - 4);
      } else {
        ctx.font = `700 ${baseFontSize}px ${fontFamily}`;
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = Math.max(5, Math.round(baseFontSize * 0.2));
        ctx.shadowBlur = 0;
        ctx.strokeText(word, wordCenterX, subY);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(word, wordCenterX, subY);
      }

      ctx.restore();
      currentX += layout.widths[i] + layout.wordGap;
    });

    ctx.restore();
  } else {
    ctx.save();
    const subFontSize = isPortrait ? 30 : 30;
    ctx.font = `700 ${subFontSize}px "Fredoka", "Arial Rounded MT Bold", "Segoe UI", sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const maxTextWidth = width - (isPortrait ? 120 : 280);
    const lines: string[] = [];
    let currentLine = '';

    for (let n = 0; n < words.length; n++) {
      const testLine = currentLine + words[n] + ' ';
      const metrics = ctx.measureText(testLine);
      if (metrics.width > maxTextWidth && n > 0) {
        lines.push(currentLine.trim());
        currentLine = words[n] + ' ';
      } else {
        currentLine = testLine;
      }
    }
    lines.push(currentLine.trim());

    const startY = height - (isPortrait ? 185 : 108);
    const lineSpacing = isPortrait ? 42 : 38;

    lines.slice(0, isPortrait ? 4 : 3).forEach((line, lineIdx) => {
      const lineY = startY + lineIdx * lineSpacing;
      ctx.strokeText(line, width / 2, lineY);
      ctx.fillText(line, width / 2, lineY);
    });
    ctx.restore();
  }
};

/**
 * Supported MIME Types detection for WebM/MP4
 */
export const getPreferredVideoMimeType = (): string => {
  const types = [
    // Prefer real WebM containers with Opus audio for universal sync & browser support
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=opus',
    'video/webm',
    // Fallback to true MP4 (H.264 + AAC) only when WebM isn't supported
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ];
  for (const type of types) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return 'video/webm';
};

export const getFileExtensionForMimeType = (mimeType?: string): 'mp4' | 'webm' => {
  if (mimeType && mimeType.toLowerCase().includes('mp4')) return 'mp4';
  return 'webm';
};

export const getVideoFormatLabel = (mimeType?: string): string => {
  return `.${getFileExtensionForMimeType(mimeType).toUpperCase()}`;
};
