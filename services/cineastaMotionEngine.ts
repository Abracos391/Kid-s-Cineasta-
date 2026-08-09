// Cineasta Motion Engine - 100% Client-Side Video & Animation Pipeline (R$ 0,00 Custo de Servidor)
// Supports: Ken Burns, 3D Parallax/Depth Illusion, Real-Time Physics Particles, Breathing Loop, Dynamic Karaoke Subtitles (Shorts Style).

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
    const img = new Image();
    img.crossOrigin = 'anonymous';

    // If external URL, add cache buster to bypass browser cached headers
    if (!src.startsWith('data:')) {
      const buster = src.includes('?') ? `${src}&_cb=${Date.now()}` : `${src}?_cb=${Date.now()}`;
      img.src = buster;
    } else {
      img.src = src;
    }

    img.onload = () => resolve(img);
    img.onerror = () => {
      // Fallback
      const fallback = createFallbackImage();
      resolve(fallback);
    };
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
export const decodeBase64PCMToAudioBuffer = (audioCtx: AudioContext, base64: string): AudioBuffer => {
  const cleanBase64 = base64.includes('base64,') ? base64.split('base64,')[1] : base64;
  const binaryString = window.atob(cleanBase64.trim());
  const len = binaryString.length;
  const numOfSamples = Math.floor(len / 2);
  const audioBuffer = audioCtx.createBuffer(1, numOfSamples, 24000);
  const channelData = audioBuffer.getChannelData(0);

  const dataView = new DataView(new ArrayBuffer(len));
  for (let i = 0; i < len; i++) {
    dataView.setUint8(i, binaryString.charCodeAt(i));
  }

  for (let i = 0; i < numOfSamples; i++) {
    const int16Sample = dataView.getInt16(i * 2, true);
    channelData[i] = int16Sample / 32768.0;
  }

  return audioBuffer;
};

/**
 * Main Frame Rendering Function for Cineasta Motion Engine
 */
export const renderMotionSceneFrame = ({
  ctx,
  canvas,
  img,
  progress,
  elapsedMs,
  preset = 'calmo',
  mode = 'premium',
  sceneIndex = 0,
  chapterTitle,
  chapterText,
  avatarImages = [],
  particleSystem,
  aspectRatio = '16:9',
  subtitleStyle = 'karaoke',
}: {
  ctx: CanvasRenderingContext2D;
  canvas: HTMLCanvasElement;
  img: HTMLImageElement;
  progress: number; // 0.0 -> 1.0
  elapsedMs: number;
  preset: MotionPreset;
  mode: MotionMode;
  sceneIndex: number;
  chapterTitle: string;
  chapterText: string;
  avatarImages?: HTMLImageElement[];
  particleSystem?: MotionParticleSystem;
  aspectRatio?: '16:9' | '9:16';
  subtitleStyle?: SubtitleStyle;
}) => {
  const width = canvas.width;
  const height = canvas.height;
  const isPortrait = aspectRatio === '9:16';
  const isPremium = mode === 'premium';

  // Sanitiza rigorosamente títulos e textos de qualquer tag residual ([SFX], etc.)
  const cleanTitle = sanitizeText(chapterTitle);
  const cleanText = sanitizeText(chapterText);

  ctx.clearRect(0, 0, width, height);

  // 1. Ken Burns Calculations (Direction varies smoothly based on sceneIndex)
  // Directions: 0 = ZoomIn + PanLeft, 1 = ZoomOut + PanRight, 2 = ZoomIn + PanUp, 3 = ZoomOut + PanCenter
  const dir = sceneIndex % 4;
  let zoomStart = 1.0;
  let zoomEnd = preset === 'aventura' ? 1.18 : preset === 'divertido' ? 1.14 : 1.10;

  if (dir === 1 || dir === 3) {
    // Invert zoom direction
    const temp = zoomStart;
    zoomStart = zoomEnd;
    zoomEnd = temp;
  }

  const currentScale = zoomStart + (zoomEnd - zoomStart) * progress;

  // Pan offsets
  let panX = 0;
  let panY = 0;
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

  // 2. Parallax Depth & Breathing Pulse (Premium Mode)
  let breathingScale = 1.0;
  let tiltOffset = 0;

  if (isPremium) {
    // Breathing cycle (~2 seconds loop)
    breathingScale = 1.0 + Math.sin((elapsedMs / 1000) * Math.PI) * 0.015;
    // Gentle 3D parallax tilt
    tiltOffset = Math.sin((elapsedMs / 1500) * Math.PI) * 8;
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

  // Draw background image
  ctx.save();
  ctx.drawImage(img, drawX, drawY, finalDrawWidth, finalDrawHeight);
  ctx.restore();

  // 3. Draw Particle System Overlay (Premium Mode)
  if (isPremium && particleSystem) {
    particleSystem.updateAndDraw(ctx);
  }

  // 4. Contrast Vignette / Dark Bottom Gradient for Subtitles (apenas se não for tela limpa)
  if (subtitleStyle !== 'clean') {
    const gradientHeight = isPortrait ? height * 0.45 : height * 0.38;
    const grad = ctx.createLinearGradient(0, height - gradientHeight, 0, height);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.0)');
    grad.addColorStop(0.3, 'rgba(0, 0, 0, 0.55)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.90)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, height - gradientHeight, width, gradientHeight);
  }

  // 5. Talking Avatars Overlay (Premium Mode)
  if (isPremium && avatarImages && avatarImages.length > 0) {
    avatarImages.slice(0, 2).forEach((avImg, idx) => {
      const isLeft = idx === 0;
      const bounce = Math.abs(Math.sin((elapsedMs / 1000) * 5.5)) * 14;
      const avSize = isPortrait ? 90 : 120;
      const avX = isLeft ? (isPortrait ? 30 : 60) : width - (isPortrait ? 30 : 60) - avSize;
      const avY = height - (isPortrait ? 360 : 210) - bounce;

      ctx.save();
      // Outer Glow / Ring
      ctx.beginPath();
      ctx.arc(avX + avSize / 2, avY + avSize / 2, avSize / 2 + 6, 0, Math.PI * 2);
      ctx.fillStyle = '#FFD700'; // Yellow Gold Ring
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#000000';
      ctx.stroke();

      // White inner ring
      ctx.beginPath();
      ctx.arc(avX + avSize / 2, avY + avSize / 2, avSize / 2 + 2, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();

      // Avatar Clip
      ctx.beginPath();
      ctx.arc(avX + avSize / 2, avY + avSize / 2, avSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(avImg, avX, avY, avSize, avSize);
      ctx.restore();
    });
  }

  // Se modo for 'clean' (Tela Limpa / Imersão Total), não renderiza blocos de texto
  if (subtitleStyle === 'clean') {
    return;
  }

  // 6. Subtitles & Chapter Label in YouTube Kids Styling
  // Top Chapter Badge
  ctx.save();
  const chapterFontSize = isPortrait ? 30 : 26;
  ctx.font = `900 ${chapterFontSize}px "Fredoka", "Comic Neue", "Fredoka One", cursive, sans-serif`;
  ctx.fillStyle = '#FFD700'; // Gold yellow
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 7;
  ctx.textAlign = 'center';
  const labelY = height - (isPortrait ? 270 : 155);
  ctx.strokeText(cleanTitle.toUpperCase(), width / 2, labelY);
  ctx.fillText(cleanTitle.toUpperCase(), width / 2, labelY);
  ctx.restore();

  // 7. Dynamic Karaoke Subtitles (Shorts / Reels Style) or Classic
  const words = cleanText.split(' ').filter(Boolean);
  if (words.length === 0) return;

  if (subtitleStyle === 'karaoke') {
    // LEGENDA DINÂMICA ESTILO SHORTS / REELS (PALAVRA POR PALAVRA / KARAOKÊ DE ALTA RETENÇÃO)
    const activeWordIdx = Math.min(words.length - 1, Math.max(0, Math.floor(progress * words.length)));
    
    // Chunk words in groups of 4-5 words centered around active word
    const chunkSize = isPortrait ? 4 : 5;
    const currentChunkIndex = Math.floor(activeWordIdx / chunkSize);
    const chunkWords = words.slice(currentChunkIndex * chunkSize, (currentChunkIndex + 1) * chunkSize);
    const chunkActiveIdx = activeWordIdx % chunkSize;

    ctx.save();
    const baseFontSize = isPortrait ? 34 : 32;
    const subY = height - (isPortrait ? 180 : 95);

    // Calculate total width of chunk to center it perfectly
    ctx.font = `900 ${baseFontSize}px "Fredoka", "Comic Neue", cursive, sans-serif`;
    const spaceWidth = ctx.measureText(' ').width;
    const wordWidths = chunkWords.map((w, i) => {
      const isWordActive = i === chunkActiveIdx;
      if (isWordActive) {
        ctx.font = `900 ${baseFontSize * 1.15}px "Fredoka", "Comic Neue", cursive, sans-serif`;
        const m = ctx.measureText(w);
        ctx.font = `900 ${baseFontSize}px "Fredoka", "Comic Neue", cursive, sans-serif`;
        return m.width;
      }
      return ctx.measureText(w).width;
    });

    const totalChunkWidth = wordWidths.reduce((a, b) => a + b, 0) + spaceWidth * (chunkWords.length - 1);
    let currentX = width / 2 - totalChunkWidth / 2;

    chunkWords.forEach((word, i) => {
      const isWordActive = i === chunkActiveIdx;
      ctx.save();
      
      if (isWordActive) {
        // Active word: Gold yellow, scale bounce, vivid glow, thick black border
        const activeFontSize = Math.round(baseFontSize * 1.15);
        ctx.font = `900 ${activeFontSize}px "Fredoka", "Comic Neue", cursive, sans-serif`;
        ctx.fillStyle = '#FFD700'; // Destaque Amarelo Ouro
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 9;
        ctx.shadowColor = '#FFD700';
        ctx.shadowBlur = 12;
        
        ctx.strokeText(word, currentX + wordWidths[i] / 2, subY - 3);
        ctx.fillText(word, currentX + wordWidths[i] / 2, subY - 3);
      } else {
        // Inactive words: Crisp white with dark border
        ctx.font = `900 ${baseFontSize}px "Fredoka", "Comic Neue", cursive, sans-serif`;
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 6;
        ctx.shadowBlur = 0;
        
        ctx.strokeText(word, currentX + wordWidths[i] / 2, subY);
        ctx.fillText(word, currentX + wordWidths[i] / 2, subY);
      }
      
      ctx.restore();
      currentX += wordWidths[i] + spaceWidth;
    });

    ctx.restore();

  } else {
    // MODO CLÁSSICO DE LEGENDA MULTI-LINHA
    ctx.save();
    const subFontSize = isPortrait ? 30 : 28;
    ctx.font = `bold ${subFontSize}px "Comic Neue", "Fredoka", cursive, sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 6;
    ctx.textAlign = 'center';

    const maxTextWidth = width - (isPortrait ? 140 : 420);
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

    const startY = height - (isPortrait ? 190 : 105);
    const lineSpacing = isPortrait ? 42 : 36;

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
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=h264',
    'video/webm',
  ];
  for (const type of types) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return 'video/webm';
};
