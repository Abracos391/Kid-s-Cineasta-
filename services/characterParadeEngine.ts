/**
 * Desfile Surpresa dos Personagens Falantes — Cineasta Kids (v2 Full-Body Cutout Standard)
 * Independent foreground-stage animation layer synchronized strictly to each speech turn's real audio progress.
 *
 * Visual standard (calibrated directly from the BotKids reference video at 1280x720):
 * - NO tiny circular ball/medallion crop.
 * - Full-body transparent cutout sprite (border flood-fill background removal + auto-trim + edge feathering).
 * - Standardized character height & vehicle/animal ratios for both 16:9 and 9:16.
 * - Zero external API calls (100% local Canvas 2D rendering, R$ 0,00).
 * - Safe baseline stays cleanly ABOVE speaker name badge & subtitles.
 * - Prominent microphone ALWAYS positioned cleanly in front of the speaker (never covering the face/eyes).
 * - Creative memory prevents repeating consecutive vehicles or directions.
 * - Supports same-speaker consecutive turn continuity.
 */

import { StoryChapter } from '../types';
import {
  getParadeLibraryItems,
  getParadeLibraryItem,
  getCachedVehicleSprite,
  preloadParadeVehicleSprite,
  ParadeLibraryItem,
} from './paradeLibrary';
import { NarrativeEvent, isVehicleAllowedInStoryWorld } from './narrativeDirector';

export type ParadeVehicleId = string; // Extensible: any ID from /public/assets/parade/library.json + 'livro_magico'

export type ParadeDirection = 'ltr' | 'rtl';

export interface AvatarCutoutSprite {
  canvas: HTMLCanvasElement;
  mode: 'transparent_sprite' | 'soft_frame';
  width: number;
  height: number;
  aspectRatio: number;
  footCenterRatio: number; // 0..1 horizontal center of opaque bottom pixels (anchors feet onto deck)
}

export interface ParadeTurnPlan {
  turnKey: string;
  speakerType: 'narrator' | 'character';
  speakerId: string;
  speakerName: string;
  vehicle: ParadeVehicleId;
  direction: ParadeDirection;
  keepOnEnter: boolean; // same character spoke previous turn in this scene
  keepOnExit: boolean;  // same character speaks next turn in this scene
  accentColor: string;
  trailStyle: 'sparkles' | 'smoke' | 'hearts' | 'rainbow' | 'tech' | 'flame';
}

export interface ParadeCastAvatar {
  id: string;
  name: string;
  img?: HTMLImageElement | HTMLCanvasElement;
  cutout?: AvatarCutoutSprite;
}

export interface ParadeRenderContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  isPortrait: boolean;
  subtitleStyle: 'karaoke' | 'clean' | 'classic';
  elapsedMs: number;
  turnProgress: number; // 0..1 locked to actual audio duration
  turnPlan: ParadeTurnPlan;
  avatarImg?: HTMLImageElement | HTMLCanvasElement;
  avatarCutout?: AvatarCutoutSprite;
  castAvatars?: ParadeCastAvatar[];
  speakerName: string;
  emotion?: string;
  narrativeEvent?: NarrativeEvent;
  hasCleanBackground?: boolean;
}

/**
 * OFFICIAL CINEASTA KIDS PROPORTION STANDARD (derived from 1280x720 BotKids reference).
 * All vehicle parts, mic heads, trails and shadows scale proportionally from `charHeight`.
 */
export const PARADE_PROPORTION_STANDARD = {
  landscape16x9: {
    charHeightRatio: 0.222,     // ~160px on 1280x720 (total actor + skate ~192px = 26.7% of frame height)
    maxCharWidthRatio: 1.12,    // clamp extra-wide quadrupeds relative to charHeight
    safeBottomMargin: 186,      // wheels ground at y=534 (cleanly above speaker badge top y=548)
    cleanBottomMargin: 34,      // wheels skim near bottom in 'clean' mode (y=686)
    offscreenMarginU: 118,      // entry/exit padding in charHeight units (u = charHeight / 100)
  },
  portrait9x16: {
    charHeightRatio: 0.148,     // ~189px on 720x1280 (~26.3% of width; crisp on smartphones)
    maxCharWidthRatio: 1.05,
    safeBottomMargin: 278,      // wheels ground at y=1002 (cleanly above speaker badge top y=1018)
    cleanBottomMargin: 76,      // clean mode bottom clearance
    offscreenMarginU: 118,
  },
  /** Vehicle horizontal footprint relative to character height (1.00 = equal to character height). */
  vehicleFootprintRatio: {
    skate: 0.88,
    patinete: 0.86,
    bicicleta: 1.04,
    tartaruga: 1.08,
    moto_foguete: 1.14,
    nave_espacial: 1.18,
    tapete_voador: 1.12,
    balao: 0.72,
    carrinho_corrida: 1.16,
    trenzinho: 1.18,
    plataforma_tech: 1.08,
    palco_movel: 1.12,
    nuvem_voadora: 1.12,
    carrinho_sorvete: 1.10,
    livro_magico: 1.10,
  } as Record<ParadeVehicleId, number>,
  micHeadRadiusRatio: 0.082,    // ~13px mesh head on 720p
  micMountHeightRatio: 0.54,    // 54% up from feet (chest/chin level — never blocks eyes)
} as const;

export interface ParadeMetrics {
  charHeight: number;
  u: number; // 1% of charHeight — universal proportional design unit
  maxCharWidth: number;
  groundY: number;
  offMargin: number;
}

export const getParadeMetrics = (
  width: number,
  height: number,
  isPortrait: boolean,
  subtitleStyle: 'karaoke' | 'clean' | 'classic'
): ParadeMetrics => {
  const cfg = isPortrait
    ? PARADE_PROPORTION_STANDARD.portrait9x16
    : PARADE_PROPORTION_STANDARD.landscape16x9;
  const charHeight = Math.round(height * cfg.charHeightRatio);
  const u = charHeight / 100;
  const maxCharWidth = Math.min(width * 0.42, charHeight * cfg.maxCharWidthRatio);
  const bottomMargin = subtitleStyle === 'clean' ? cfg.cleanBottomMargin : cfg.safeBottomMargin;
  const groundY = height - bottomMargin;
  const offMargin = cfg.offscreenMarginU * u;

  return { charHeight, u, maxCharWidth, groundY, offMargin };
};

// --- SMART FULL-BODY CUTOUT ENGINE (ZERO API COST, PRESERVES EYES & INTERNAL WHITES) ---

const avatarCutoutCache = new WeakMap<object, AvatarCutoutSprite>();

const colorDistance = (r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number => {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
};

/**
 * Converts a character avatar image into a trimmed, full-body transparent PNG canvas
 * using border flood-fill so enclosed whites (eyes, teeth, helmets, clouds, shoes) are preserved!
 * Gracefully falls back to `soft_frame` if the image has a busy photo background.
 */
export const processAvatarCutout = (
  source: HTMLImageElement | HTMLCanvasElement
): AvatarCutoutSprite => {
  if (avatarCutoutCache.has(source)) {
    return avatarCutoutCache.get(source)!;
  }

  const rawW = (source as HTMLImageElement).naturalWidth || source.width || 512;
  const rawH = (source as HTMLImageElement).naturalHeight || source.height || 512;
  const maxSide = 512;
  const downScale = Math.min(1, maxSide / Math.max(rawW, rawH));
  const w = Math.max(1, Math.round(rawW * downScale));
  const h = Math.max(1, Math.round(rawH * downScale));

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const ctx = work.getContext('2d', { willReadFrequently: true });

  const makeFallback = (): AvatarCutoutSprite => {
    const sprite: AvatarCutoutSprite = {
      canvas: work,
      mode: 'soft_frame',
      width: w,
      height: h,
      aspectRatio: w / h,
      footCenterRatio: 0.5,
    };
    avatarCutoutCache.set(source, sprite);
    return sprite;
  };

  if (!ctx) return makeFallback();
  ctx.drawImage(source as CanvasImageSource, 0, 0, w, h);

  let imgData: ImageData;
  try {
    imgData = ctx.getImageData(0, 0, w, h);
  } catch {
    // Tainted CORS image fallback
    return makeFallback();
  }

  const data = imgData.data;

  // Check if image already has real alpha transparency
  let preTransparent = 0;
  const sampleStep = Math.max(1, Math.floor((w * h) / 4096));
  let sampledCount = 0;
  for (let p = 0; p < w * h; p += sampleStep) {
    if (data[p * 4 + 3] < 40) preTransparent++;
    sampledCount++;
  }
  const hasNativeAlpha = preTransparent > sampledCount * 0.08;

  if (!hasNativeAlpha) {
    // Sample perimeter corners to detect background color & uniformity
    const samplePts = [
      [1, 1],
      [w - 2, 1],
      [1, h - 2],
      [w - 2, h - 2],
      [Math.floor(w / 2), 1],
      [1, Math.floor(h * 0.25)],
      [w - 2, Math.floor(h * 0.25)],
    ];
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    const samples: [number, number, number][] = [];
    for (const [sx, sy] of samplePts) {
      const idx = (Math.max(0, Math.min(h - 1, sy)) * w + Math.max(0, Math.min(w - 1, sx))) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      samples.push([r, g, b]);
      sumR += r;
      sumG += g;
      sumB += b;
    }
    const bgR = sumR / samples.length;
    const bgG = sumG / samples.length;
    const bgB = sumB / samples.length;
    const bgMax = Math.max(bgR, bgG, bgB);
    const bgMin = Math.min(bgR, bgG, bgB);
    const bgBright = (bgR + bgG + bgB) / 3;
    const bgSat = bgMax - bgMin;

    let consistentCorners = 0;
    for (const [r, g, b] of samples) {
      if (colorDistance(r, g, b, bgR, bgG, bgB) <= 44) consistentCorners++;
    }

    const isBrightStudioBg = bgBright >= 200 && bgSat <= 44 && consistentCorners >= 4;
    const isSolidColorBg = consistentCorners >= 5;

    if (!isBrightStudioBg && !isSolidColorBg) {
      return makeFallback();
    }

    const matchThreshold = isBrightStudioBg ? 64 : 44;
    const visited = new Uint8Array(w * h);
    const removed = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;

    const matchesBg = (pxIndex: number): boolean => {
      const i = pxIndex * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < 32) return true;
      const dist = colorDistance(r, g, b, bgR, bgG, bgB);
      if (dist <= matchThreshold) return true;
      if (isBrightStudioBg) {
        const bright = (r + g + b) / 3;
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        if (bright >= 230 && sat <= 24) return true;
      }
      return false;
    };

    const pushIfBg = (x: number, y: number) => {
      if (x < 0 || x >= w || y < 0 || y >= h) return;
      const p = y * w + x;
      if (visited[p]) return;
      visited[p] = 1;
      if (matchesBg(p)) {
        removed[p] = 1;
        queue[tail++] = p;
      }
    };

    // Seed flood-fill from all 4 edges
    for (let x = 0; x < w; x++) {
      pushIfBg(x, 0);
      pushIfBg(x, h - 1);
    }
    for (let y = 1; y < h - 1; y++) {
      pushIfBg(0, y);
      pushIfBg(w - 1, y);
    }

    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      const y = (p - x) / w;
      pushIfBg(x - 1, y);
      pushIfBg(x + 1, y);
      pushIfBg(x, y - 1);
      pushIfBg(x, y + 1);
    }

    // Apply alpha removal
    let removedCount = 0;
    for (let p = 0; p < w * h; p++) {
      if (removed[p]) {
        data[p * 4 + 3] = 0;
        removedCount++;
      }
    }

    const removedRatio = removedCount / (w * h);
    if (removedRatio < 0.08 || removedRatio > 0.96) {
      return makeFallback();
    }

    // Soft 2-px boundary feathering to eliminate white halo fringes on dark scenes
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        if (removed[p]) continue;
        const touchesBg =
          removed[p - 1] || removed[p + 1] || removed[p - w] || removed[p + w];
        if (!touchesBg) continue;
        const i = p * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const dist = colorDistance(r, g, b, bgR, bgG, bgB);
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        if (isBrightStudioBg && dist < 115 && sat < 34) {
          const factor = Math.max(0.18, Math.min(1, (dist - 36) / 79));
          data[i + 3] = Math.round(data[i + 3] * factor);
        } else if (dist < 72) {
          const factor = Math.max(0.25, Math.min(1, (dist - 24) / 48));
          data[i + 3] = Math.round(data[i + 3] * factor);
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }

  // Tight bounding-box auto-trim so EVERY character scales uniformly to exact target height
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let foundAny = false;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 28) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        foundAny = true;
      }
    }
  }

  if (!foundAny) return makeFallback();

  const pad = 2;
  const cx0 = Math.max(0, minX - pad);
  const cy0 = Math.max(0, minY - pad);
  const cx1 = Math.min(w - 1, maxX + pad);
  const cy1 = Math.min(h - 1, maxY + pad);
  const tw = Math.max(1, cx1 - cx0 + 1);
  const th = Math.max(1, cy1 - cy0 + 1);

  const trimmed = document.createElement('canvas');
  trimmed.width = tw;
  trimmed.height = th;
  const tCtx = trimmed.getContext('2d');
  if (!tCtx) return makeFallback();
  tCtx.drawImage(work, cx0, cy0, tw, th, 0, 0, tw, th);

  // Measure horizontal foot center from bottom 12% of opaque pixels
  const footStartY = Math.max(minY, Math.floor(maxY - (maxY - minY) * 0.12));
  let footSumX = 0;
  let footWeight = 0;
  for (let y = footStartY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const a = data[(y * w + x) * 4 + 3];
      if (a > 40) {
        footSumX += x - cx0;
        footWeight++;
      }
    }
  }
  const rawFootRatio = footWeight > 0 ? footSumX / footWeight / tw : 0.5;
  const footCenterRatio = Math.max(0.28, Math.min(0.72, rawFootRatio));

  const sprite: AvatarCutoutSprite = {
    canvas: trimmed,
    mode: 'transparent_sprite',
    width: tw,
    height: th,
    aspectRatio: tw / th,
    footCenterRatio,
  };
  avatarCutoutCache.set(source, sprite);
  return sprite;
};

const CHARACTER_VEHICLE_POOL: ParadeVehicleId[] = [
  'skate',
  'patinete',
  'bicicleta',
  'tartaruga',
  'moto_foguete',
  'nave_espacial',
  'tapete_voador',
  'balao',
  'carrinho_corrida',
  'trenzinho',
  'plataforma_tech',
  'palco_movel',
  'nuvem_voadora',
  'carrinho_sorvete',
];

const VEHICLE_ACCENTS: Record<ParadeVehicleId, { color: string; trail: ParadeTurnPlan['trailStyle'] }> = {
  skate: { color: '#FF6B35', trail: 'sparkles' },
  patinete: { color: '#00D2FF', trail: 'sparkles' },
  bicicleta: { color: '#2EC4B6', trail: 'sparkles' },
  tartaruga: { color: '#52B788', trail: 'hearts' },
  moto_foguete: { color: '#FF3E78', trail: 'flame' },
  nave_espacial: { color: '#7B61FF', trail: 'tech' },
  tapete_voador: { color: '#9D4EDD', trail: 'rainbow' },
  balao: { color: '#FFB703', trail: 'sparkles' },
  carrinho_corrida: { color: '#EF233C', trail: 'smoke' },
  trenzinho: { color: '#F77F00', trail: 'smoke' },
  plataforma_tech: { color: '#00F5D4', trail: 'tech' },
  palco_movel: { color: '#FFD700', trail: 'sparkles' },
  nuvem_voadora: { color: '#90E0EF', trail: 'rainbow' },
  carrinho_sorvete: { color: '#FF70A6', trail: 'hearts' },
  livro_magico: { color: '#FFD700', trail: 'sparkles' },
};

// Simple deterministic hash so plans remain rock-solid between preview & export
const hashString = (input: string): number => {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
};

const getContextWeights = (
  theme: string,
  speakerName: string,
  emotion: string
): Partial<Record<ParadeVehicleId, number>> => {
  const hay = `${theme} ${speakerName} ${emotion}`.toLowerCase();
  const w: Partial<Record<ParadeVehicleId, number>> = {};

  if (/espaç|espac|planeta|sol|lua|estrela|plut|cometa|galáx|galax|foguete|haley|terra/.test(hay)) {
    w.nave_espacial = 4;
    w.moto_foguete = 4;
    w.plataforma_tech = 3;
    w.nuvem_voadora = 2;
  }
  if (/rob[oô]|tech|bot|máquin|maquin|futuro|ci[eê]ncia|laser/.test(hay)) {
    w.skate = 4;
    w.plataforma_tech = 4;
    w.nave_espacial = 3;
    w.patinete = 3;
  }
  if (/animal|floresta|fazenda|bicho|natureza|campo|calmo|tranquil|jardim/.test(hay)) {
    w.tartaruga = 4;
    w.balao = 3;
    w.nuvem_voadora = 3;
    w.bicicleta = 2;
  }
  if (/mágic|magic|fada|fantasia|sonho|castelo|reino|brux|princesa|príncipe/.test(hay)) {
    w.tapete_voador = 5;
    w.nuvem_voadora = 4;
    w.balao = 3;
  }
  if (/corrida|rápid|rapid|veloc|aventura|empolgad|esport/.test(hay)) {
    w.carrinho_corrida = 4;
    w.moto_foguete = 4;
    w.skate = 4;
    w.patinete = 3;
  }
  if (/festa|doce|sorvete|divertid|alegre|brincalh|coméd|comed|engraç/.test(hay)) {
    w.carrinho_sorvete = 4;
    w.palco_movel = 4;
    w.balao = 3;
    w.trenzinho = 3;
  }
  return w;
};

const getActiveCategories = (
  theme: string,
  speakerName: string,
  emotion: string
): Set<string> => {
  const hay = `${theme} ${speakerName} ${emotion}`.toLowerCase();
  const cats = new Set<string>();
  if (/espaç|espac|planeta|sol|lua|estrela|plut|cometa|galáx|galax|foguete|haley|terra|alien/.test(hay)) {
    cats.add('espaco');
  }
  if (/rob[oô]|tech|bot|máquin|maquin|futuro|ci[eê]ncia|laser|oficina/.test(hay)) {
    cats.add('robo');
  }
  if (/animal|floresta|fazenda|bicho|natureza|campo|jardim|mar|oceano|praia/.test(hay)) {
    cats.add('animal');
    cats.add('natureza');
  }
  if (/calmo|tranquil|dormir|noite|sonho|carinh|paz/.test(hay)) {
    cats.add('calmo');
  }
  if (/mágic|magic|fada|fantasia|castelo|reino|brux|princesa|príncipe|drag|unic/.test(hay)) {
    cats.add('magia');
    cats.add('fantasia');
  }
  if (/corrida|rápid|rapid|veloc|aventura|empolgad|esport/.test(hay)) {
    cats.add('velocidade');
    cats.add('aventura');
  }
  if (/festa|doce|sorvete|divertid|alegre|brincalh|coméd|comed|engraç/.test(hay)) {
    cats.add('festa');
  }
  if (/escola|aula|professor|aluno|amig|parque|cidade|ônibus|onibus/.test(hay)) {
    cats.add('escola');
    cats.add('urbano');
  }
  return cats;
};

const getLibraryMeta = (id: ParadeVehicleId): { color: string; trail: ParadeTurnPlan['trailStyle'] } => {
  const libItem = getParadeLibraryItem(id);
  if (libItem) {
    return { color: libItem.accentColor, trail: libItem.trailStyle };
  }
  return VEHICLE_ACCENTS[id] || { color: '#FFD700', trail: 'sparkles' };
};

/**
 * Generates a complete, anti-repetitive, context-aware Parade Plan for every dialogue turn
 * (and legacy chapter) in a story. Automatically uses ALL items registered in `/assets/parade/library.json`
 * (25 ready today, scalable to 50+ with zero code changes!).
 */
export const buildStoryParadePlans = (
  chapters: StoryChapter[],
  storyTheme: string = ''
): Map<string, ParadeTurnPlan> => {
  const plans = new Map<string, ParadeTurnPlan>();
  const libraryPool: ParadeLibraryItem[] = getParadeLibraryItems();
  const has3DLibrary = libraryPool.length > 0;
  const recentVehicles: ParadeVehicleId[] = [];
  const recentDirections: ParadeDirection[] = [];
  let stepCounter = 0;

  for (let cIdx = 0; cIdx < chapters.length; cIdx++) {
    const chap = chapters[cIdx];
    const turns = chap.dialogueTurns || [];

    if (turns.length === 0) {
      const key = `${cIdx}:legacy`;
      plans.set(key, {
        turnKey: key,
        speakerType: 'narrator',
        speakerId: 'narrator',
        speakerName: 'Narrador',
        vehicle: 'livro_magico',
        direction: cIdx % 2 === 0 ? 'ltr' : 'rtl',
        keepOnEnter: false,
        keepOnExit: false,
        accentColor: VEHICLE_ACCENTS.livro_magico.color,
        trailStyle: VEHICLE_ACCENTS.livro_magico.trail,
      });
      continue;
    }

    for (let tIdx = 0; tIdx < turns.length; tIdx++) {
      const turn = turns[tIdx];
      const prevTurn = tIdx > 0 ? turns[tIdx - 1] : undefined;
      const nextTurn = tIdx < turns.length - 1 ? turns[tIdx + 1] : undefined;
      const key = `${cIdx}:${tIdx}`;

      const speakerId =
        turn.speakerType === 'narrator' ? 'narrator' : turn.avatarId || turn.speakerName.toLowerCase();
      const prevSpeakerId = prevTurn
        ? prevTurn.speakerType === 'narrator'
          ? 'narrator'
          : prevTurn.avatarId || prevTurn.speakerName.toLowerCase()
        : null;
      const nextSpeakerId = nextTurn
        ? nextTurn.speakerType === 'narrator'
          ? 'narrator'
          : nextTurn.avatarId || nextTurn.speakerName.toLowerCase()
        : null;

      const keepOnEnter = prevSpeakerId !== null && prevSpeakerId === speakerId;
      const keepOnExit = nextSpeakerId !== null && nextSpeakerId === speakerId;

      const prevPlan = prevTurn ? plans.get(`${cIdx}:${tIdx - 1}`) : undefined;

      let vehicle: ParadeVehicleId;
      let direction: ParadeDirection;

      if (keepOnEnter && prevPlan) {
        vehicle = prevPlan.vehicle;
        direction = prevPlan.direction;
      } else if (turn.speakerType === 'narrator') {
        vehicle = getParadeLibraryItem('livro_magico_aberto') ? 'livro_magico_aberto' : 'livro_magico';
        const lastDir = recentDirections[recentDirections.length - 1];
        direction = lastDir === 'rtl' ? 'ltr' : stepCounter % 4 === 2 ? 'rtl' : 'ltr';
      } else {
        const seed = hashString(`${storyTheme}|${cIdx}|${tIdx}|${speakerId}|${turn.text.slice(0, 18)}`);
        const lastVehicle = recentVehicles[recentVehicles.length - 1];
        const last6 = new Set(recentVehicles.slice(-6));
        const weighted: ParadeVehicleId[] = [];

        if (has3DLibrary) {
          const activeCats = getActiveCategories(storyTheme, turn.speakerName, turn.emotion || '');
          const worldFiltered = libraryPool.filter(
            (i) =>
              !i.categories.includes('narrador') &&
              isVehicleAllowedInStoryWorld(i.id, storyTheme, `${chapters[cIdx]?.text || ''} ${turn.text || ''}`)
          );
          const candidatePool = worldFiltered.length > 0 ? worldFiltered : libraryPool.filter((i) => !i.categories.includes('narrador'));
          const effectivePool = candidatePool.length > 0 ? candidatePool : libraryPool;

          for (const item of effectivePool) {
            if (effectivePool.length > 1 && item.id === lastVehicle) continue;
            const baseWeight = last6.has(item.id) ? 1 : 3;
            let bonus = 0;
            for (const cat of item.categories) {
              if (activeCats.has(cat)) bonus += 3;
            }
            const total = baseWeight + bonus;
            for (let k = 0; k < total; k++) weighted.push(item.id);
          }

          vehicle = weighted[seed % weighted.length] || effectivePool[seed % effectivePool.length].id;
        } else {
          const contextWeights = getContextWeights(storyTheme, turn.speakerName, turn.emotion || '');
          const allowedLegacyPool = CHARACTER_VEHICLE_POOL.filter((v) =>
            isVehicleAllowedInStoryWorld(v, storyTheme, `${chapters[cIdx]?.text || ''} ${turn.text || ''}`)
          );
          const safeLegacyPool = allowedLegacyPool.length > 0 ? allowedLegacyPool : ['bicicleta', 'tartaruga', 'balao'];
          for (const v of safeLegacyPool) {
            if (v === lastVehicle) continue;
            const baseWeight = last6.has(v) ? 1 : 3;
            const bonus = contextWeights[v] || 0;
            for (let k = 0; k < baseWeight + bonus; k++) weighted.push(v);
          }
          vehicle = weighted[seed % weighted.length] || safeLegacyPool[seed % safeLegacyPool.length];
        }

        const lastDir = recentDirections[recentDirections.length - 1];
        if (lastDir === 'rtl') {
          direction = 'ltr';
        } else {
          direction = (seed + stepCounter) % 7 === 0 || (seed + stepCounter) % 7 === 4 ? 'rtl' : 'ltr';
        }
      }

      if (!keepOnEnter) {
        if (turn.speakerType === 'character') {
          recentVehicles.push(vehicle);
          if (recentVehicles.length > 10) recentVehicles.shift();
        }
        recentDirections.push(direction);
        if (recentDirections.length > 3) recentDirections.shift();
        stepCounter++;
      }

      const meta = getLibraryMeta(vehicle);
      plans.set(key, {
        turnKey: key,
        speakerType: turn.speakerType,
        speakerId,
        speakerName: turn.speakerName,
        vehicle,
        direction,
        keepOnEnter,
        keepOnExit,
        accentColor: meta.color,
        trailStyle: meta.trail,
      });
    }
  }

  return plans;
};

// --- EASING HELPERS ---
const easeOutBack = (t: number): number => {
  const c1 = 1.35;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

const easeInQuad = (t: number): number => t * t;

const computeLaneProgress = (
  turnProgress: number,
  keepOnEnter: boolean,
  keepOnExit: boolean
): number => {
  const p = Math.max(0, Math.min(1, turnProgress));

  if (keepOnEnter && keepOnExit) {
    return 0.36 + p * 0.28;
  }

  if (keepOnEnter && !keepOnExit) {
    if (p < 0.84) {
      return 0.42 + (p / 0.84) * 0.38;
    }
    const exitT = (p - 0.84) / 0.16;
    return 0.80 + easeInQuad(exitT) * 0.20;
  }

  if (!keepOnEnter && keepOnExit) {
    if (p < 0.15) {
      const enterT = p / 0.15;
      return easeOutBack(Math.min(1, enterT)) * 0.24;
    }
    return 0.24 + ((p - 0.15) / 0.85) * 0.22;
  }

  if (p < 0.14) {
    const enterT = p / 0.14;
    return easeOutBack(Math.min(1, enterT)) * 0.22;
  }
  if (p <= 0.86) {
    const midT = (p - 0.14) / 0.72;
    return 0.22 + midT * 0.56;
  }
  const exitT = (p - 0.86) / 0.14;
  return 0.78 + easeInQuad(exitT) * 0.22;
};

// --- DRAWING HELPERS (ALL IN PROPORTIONAL UNIT `u = charHeight / 100`) ---
const drawRoundedRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) => {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
};

const drawWheel = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  spin: number,
  rimColor: string
) => {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(spin);

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = '#1E293B';
  ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.2);
  ctx.strokeStyle = '#0F172A';
  ctx.stroke();

  // Tire highlight rim
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.stroke();

  // Inner rim
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
  ctx.fillStyle = rimColor;
  ctx.fill();

  // Crisp spokes for unmistakable rolling motion
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(1.2, r * 0.14);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = '#0F172A';
  ctx.fill();

  ctx.restore();
};

const drawTrailEffects = (
  ctx: CanvasRenderingContext2D,
  style: ParadeTurnPlan['trailStyle'],
  accent: string,
  elapsedSec: number,
  rearX: number
) => {
  ctx.save();
  for (let i = 0; i < 5; i++) {
    const phase = (elapsedSec * 2.8 + i * 0.37) % 1;
    const tx = rearX - phase * 48;
    const ty =
      -10 +
      Math.sin(elapsedSec * 6 + i * 1.9) * 7 -
      (style === 'smoke' || style === 'flame' ? phase * 9 : 0);
    const alpha = (1 - phase) * 0.85;

    ctx.globalAlpha = Math.max(0, alpha);

    if (style === 'flame') {
      const grad = ctx.createRadialGradient(tx, ty, 1, tx, ty, 12 * (1 - phase * 0.45));
      grad.addColorStop(0, '#FFF176');
      grad.addColorStop(0.5, '#FF6D00');
      grad.addColorStop(1, 'rgba(255,0,80,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(tx, ty, 12 * (1 - phase * 0.45), 0, Math.PI * 2);
      ctx.fill();
    } else if (style === 'smoke') {
      ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
      ctx.beginPath();
      ctx.arc(tx, ty - phase * 10, 4.5 + phase * 8, 0, Math.PI * 2);
      ctx.fill();
    } else if (style === 'tech') {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(tx, ty, 3.5 + phase * 8, 0, Math.PI * 2);
      ctx.stroke();
    } else if (style === 'hearts') {
      ctx.fillStyle = i % 2 === 0 ? '#FF5D8F' : '#FFD166';
      ctx.beginPath();
      const s = 4 * (1 - phase * 0.32);
      ctx.arc(tx - s * 0.5, ty, s * 0.6, 0, Math.PI * 2);
      ctx.arc(tx + s * 0.5, ty, s * 0.6, 0, Math.PI * 2);
      ctx.moveTo(tx - s * 1.1, ty + s * 0.2);
      ctx.lineTo(tx, ty + s * 1.45);
      ctx.lineTo(tx + s * 1.1, ty + s * 0.2);
      ctx.fill();
    } else if (style === 'rainbow') {
      const colors = ['#FF595E', '#FFCA3A', '#8AC926', '#1982C4', '#9D4EDD'];
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.arc(tx, ty, 4 + (1 - phase) * 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = i % 2 === 0 ? '#FFD700' : '#FFFFFF';
      const r = 2.6 + (1 - phase) * 4;
      ctx.beginPath();
      ctx.moveTo(tx, ty - r);
      ctx.lineTo(tx + r * 0.32, ty - r * 0.32);
      ctx.lineTo(tx + r, ty);
      ctx.lineTo(tx + r * 0.32, ty + r * 0.32);
      ctx.lineTo(tx, ty + r);
      ctx.lineTo(tx - r * 0.32, ty + r * 0.32);
      ctx.lineTo(tx - r, ty);
      ctx.lineTo(tx - r * 0.32, ty - r * 0.32);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
};

interface VehicleMountGeometry {
  footY: number;     // Y (in unit coordinates, ground=0, negative=up) where character feet/body rest flush
  footX: number;     // Optional slight X offset so character sits naturally in saddle/deck
  frontX: number;    // X coordinate of the front of the vehicle (mic stand base)
  standY: number;    // Y coordinate of the mic stand attachment on the vehicle
  rearX: number;     // X coordinate of the rear of the vehicle (trail anchor)
  shadowHalfW: number;
}

/**
 * Draws every vehicle strictly in normalized design units (100 units = character height!),
 * centered near x=0 with ground contact at y=0, facing RIGHT (+X).
 * Sized & detailed to match the BotKids reference video (e.g., bold curved wooden skateboard!).
 */
const drawParadeVehicle = (
  ctx: CanvasRenderingContext2D,
  vehicle: ParadeVehicleId,
  elapsedSec: number
): VehicleMountGeometry => {
  const spin = elapsedSec * 9.5;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  switch (vehicle) {
    case 'skate': {
      // Reference-matched curved wooden skateboard with chunky yellow/gold wheels & dark grip tape
      drawWheel(ctx, -23, -7.5, 7.5, spin, '#F59E0B');
      drawWheel(ctx, 23, -7.5, 7.5, spin, '#F59E0B');
      // Angled metal trucks
      ctx.fillStyle = '#94A3B8';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-26, -16);
      ctx.lineTo(-19, -16);
      ctx.lineTo(-21, -8);
      ctx.lineTo(-25, -8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(19, -16);
      ctx.lineTo(26, -16);
      ctx.lineTo(25, -8);
      ctx.lineTo(21, -8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Curved deck (maple wood underside + subtle upturn nose & tail)
      const deckGrad = ctx.createLinearGradient(-44, -22, 44, -14);
      deckGrad.addColorStop(0, '#EA580C');
      deckGrad.addColorStop(0.5, '#F59E0B');
      deckGrad.addColorStop(1, '#DC2626');

      ctx.beginPath();
      ctx.moveTo(-44, -22.5);
      ctx.quadraticCurveTo(-36, -15, -24, -14.5);
      ctx.lineTo(24, -14.5);
      ctx.quadraticCurveTo(36, -15, 44, -23);
      ctx.lineTo(44, -17.5);
      ctx.quadraticCurveTo(36, -9.5, 24, -9.5);
      ctx.lineTo(-24, -9.5);
      ctx.quadraticCurveTo(-36, -9.5, -44, -17);
      ctx.closePath();
      ctx.fillStyle = deckGrad;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();

      // Dark matte grip tape stripe on top surface
      ctx.beginPath();
      ctx.moveTo(-42.5, -23);
      ctx.quadraticCurveTo(-35, -16.5, -23, -16.2);
      ctx.lineTo(23, -16.2);
      ctx.quadraticCurveTo(35, -16.5, 42.5, -23.5);
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = '#1E293B';
      ctx.stroke();

      ctx.restore();
      return { footY: -15, footX: 0, frontX: 35, standY: -18, rearX: -46, shadowHalfW: 44 };
    }

    case 'patinete': {
      drawWheel(ctx, -28, -8.5, 8.5, spin, '#00F5D4');
      drawWheel(ctx, 29, -8.5, 8.5, spin, '#00F5D4');
      // Foot deck
      drawRoundedRect(ctx, -33, -17, 68, 8.5, 4);
      ctx.fillStyle = '#0EA5E9';
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();
      // Grip stripe
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-26, -18, 48, 2.6);
      // Tall angled steering column
      ctx.beginPath();
      ctx.moveTo(27, -15);
      ctx.lineTo(39, -68);
      ctx.lineWidth = 6.5;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = '#FACC15';
      ctx.stroke();
      // Handle grip
      drawRoundedRect(ctx, 28, -73, 18, 7, 3.5);
      ctx.fillStyle = '#FF3E78';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();

      ctx.restore();
      return { footY: -16, footX: -3, frontX: 36, standY: -46, rearX: -40, shadowHalfW: 42 };
    }

    case 'bicicleta': {
      drawWheel(ctx, -32, -16, 16, spin, '#FFCA3A');
      drawWheel(ctx, 32, -16, 16, spin, '#FFCA3A');
      // Tubular frame
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.moveTo(-32, -16);
      ctx.lineTo(-6, -37);
      ctx.lineTo(24, -37);
      ctx.lineTo(32, -16);
      ctx.moveTo(-6, -37);
      ctx.lineTo(5, -16);
      ctx.lineTo(-32, -16);
      ctx.stroke();
      ctx.strokeStyle = '#2EC4B6';
      ctx.lineWidth = 4;
      ctx.stroke();
      // Saddle
      drawRoundedRect(ctx, -16, -42, 18, 6, 3);
      ctx.fillStyle = '#78350F';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();
      // Handlebar
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(24, -37);
      ctx.lineTo(28, -54);
      ctx.lineTo(39, -54);
      ctx.stroke();
      // Front wicker basket
      ctx.fillStyle = '#F4A261';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, 32, -52, 14, 12, 3);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
      return { footY: -36, footX: -4, frontX: 38, standY: -46, rearX: -52, shadowHalfW: 50 };
    }

    case 'tartaruga': {
      const legSwing = Math.sin(elapsedSec * 7.2) * 5.5;
      ctx.fillStyle = '#74C69D';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2.4;
      // Walking legs
      drawRoundedRect(ctx, -29 + legSwing, -13, 15, 13, 6);
      ctx.fill();
      ctx.stroke();
      drawRoundedRect(ctx, 14 - legSwing, -13, 15, 13, 6);
      ctx.fill();
      ctx.stroke();
      // Tail
      ctx.beginPath();
      ctx.moveTo(-38, -20);
      ctx.lineTo(-52, -16);
      ctx.lineTo(-38, -12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Cute head facing right
      const headBob = Math.sin(elapsedSec * 4.8) * 2.2;
      ctx.beginPath();
      ctx.arc(44, -24 + headBob, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Eye + smile
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(49, -27 + headBob, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(46, -21 + headBob, 4.5, 0.1, Math.PI * 0.8);
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2;
      ctx.stroke();
      // Glossy dome shell
      const shellGrad = ctx.createRadialGradient(-4, -34, 6, 0, -24, 42);
      shellGrad.addColorStop(0, '#74C69D');
      shellGrad.addColorStop(0.55, '#40916C');
      shellGrad.addColorStop(1, '#1B4332');
      ctx.beginPath();
      ctx.ellipse(0, -17, 42, 26, 0, Math.PI, 0, false);
      ctx.closePath();
      ctx.fillStyle = shellGrad;
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();
      // Shell rim
      ctx.fillStyle = '#D8F3DC';
      drawRoundedRect(ctx, -43, -20, 86, 8, 4);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
      return { footY: -36, footX: -2, frontX: 40, standY: -28, rearX: -54, shadowHalfW: 48 };
    }

    case 'moto_foguete': {
      drawWheel(ctx, -32, -13, 13, spin * 1.4, '#FFD700');
      drawWheel(ctx, 32, -13, 13, spin * 1.4, '#FFD700');
      // Thruster cone
      ctx.fillStyle = '#64748B';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-44, -27);
      ctx.lineTo(-56, -36);
      ctx.lineTo(-56, -12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Streamlined chassis
      const bodyGrad = ctx.createLinearGradient(-44, -40, 50, -12);
      bodyGrad.addColorStop(0, '#FF3E78');
      bodyGrad.addColorStop(1, '#FF9F1C');
      ctx.beginPath();
      ctx.moveTo(-44, -19);
      ctx.quadraticCurveTo(-38, -42, 16, -40);
      ctx.lineTo(50, -23);
      ctx.quadraticCurveTo(36, -12, -44, -14);
      ctx.closePath();
      ctx.fillStyle = bodyGrad;
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();
      // White racing stripe
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(-14, -30);
      ctx.lineTo(18, -32);
      ctx.lineTo(9, -22);
      ctx.lineTo(28, -22);
      ctx.lineTo(-5, -18);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
      return { footY: -32, footX: -2, frontX: 44, standY: -26, rearX: -58, shadowHalfW: 52 };
    }

    case 'nave_espacial': {
      const hover = Math.sin(elapsedSec * 5.0) * 4;
      ctx.translate(0, hover);
      // Glowing thrusters underneath
      ctx.fillStyle = 'rgba(0, 245, 212, 0.58)';
      ctx.beginPath();
      ctx.ellipse(-24, -6, 9, 6 + Math.sin(elapsedSec * 14) * 2, 0, 0, Math.PI * 2);
      ctx.ellipse(0, -4, 12, 8 + Math.sin(elapsedSec * 16) * 2, 0, 0, Math.PI * 2);
      ctx.ellipse(24, -6, 9, 6 + Math.sin(elapsedSec * 13) * 2, 0, 0, Math.PI * 2);
      ctx.fill();
      // Metallic saucer body
      const hullGrad = ctx.createLinearGradient(0, -36, 0, -8);
      hullGrad.addColorStop(0, '#E2E8F0');
      hullGrad.addColorStop(0.5, '#7B61FF');
      hullGrad.addColorStop(1, '#312E81');
      ctx.beginPath();
      ctx.ellipse(0, -21, 56, 16, 0, 0, Math.PI * 2);
      ctx.fillStyle = hullGrad;
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();
      // Blinking rim lights
      for (let i = -2; i <= 2; i++) {
        ctx.fillStyle = (Math.floor(elapsedSec * 6) + i + 5) % 2 === 0 ? '#FFD700' : '#00F5D4';
        ctx.beginPath();
        ctx.arc(i * 18, -19, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = '#0F172A';
        ctx.stroke();
      }
      // Subtle translucent back halo dome (leaves full character crisp & un-obscured)
      ctx.beginPath();
      ctx.arc(0, -33, 36, Math.PI, 0, false);
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.restore();
      return { footY: -27 + hover, footX: 0, frontX: 46, standY: -24 + hover, rearX: -58, shadowHalfW: 52 };
    }

    case 'tapete_voador': {
      const floatY = -10 + Math.sin(elapsedSec * 4.5) * 4.5;
      const wave = Math.sin(elapsedSec * 6) * 3.5;
      ctx.translate(0, floatY);
      const carpGrad = ctx.createLinearGradient(-52, -16, 52, -2);
      carpGrad.addColorStop(0, '#7209B7');
      carpGrad.addColorStop(0.5, '#C026D3');
      carpGrad.addColorStop(1, '#560BAD');
      ctx.beginPath();
      ctx.moveTo(-54, -7 + wave);
      ctx.quadraticCurveTo(0, -20 - wave, 54, -10 + wave);
      ctx.lineTo(46, 3 + wave);
      ctx.quadraticCurveTo(0, -5 - wave, -46, 6 + wave);
      ctx.closePath();
      ctx.fillStyle = carpGrad;
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = '#FFD700';
      ctx.stroke();
      // Golden corner tassels
      ctx.fillStyle = '#FFD700';
      [
        [-52, 0 + wave],
        [52, -2 + wave],
      ].forEach(([tx, ty]) => {
        ctx.beginPath();
        ctx.arc(tx, ty, 5, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.restore();
      return { footY: -12 + floatY, footX: 0, frontX: 44, standY: -10 + floatY, rearX: -56, shadowHalfW: 48 };
    }

    case 'balao': {
      const floatY = -8 + Math.sin(elapsedSec * 3.6) * 4;
      ctx.translate(0, floatY);
      // Giant striped balloon tucked safely behind & above the back shoulder (never blocks character face)
      const bX = -46;
      const bY = -98;
      ctx.strokeStyle = '#4A2C2A';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-22, -32);
      ctx.lineTo(bX - 12, bY + 26);
      ctx.moveTo(4, -32);
      ctx.lineTo(bX + 12, bY + 26);
      ctx.stroke();
      // Balloon sphere
      ctx.beginPath();
      ctx.arc(bX, bY, 30, 0, Math.PI * 2);
      ctx.fillStyle = '#FF595E';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();
      // Gold stripe
      ctx.beginPath();
      ctx.ellipse(bX, bY, 13, 29, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#FFD700';
      ctx.fill();
      ctx.stroke();
      // Woven basket
      const baskGrad = ctx.createLinearGradient(0, -34, 0, -4);
      baskGrad.addColorStop(0, '#DDA15E');
      baskGrad.addColorStop(1, '#9C6644');
      drawRoundedRect(ctx, -34, -34, 68, 30, 7);
      ctx.fillStyle = baskGrad;
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();

      ctx.restore();
      return { footY: -31 + floatY, footX: 0, frontX: 34, standY: -24 + floatY, rearX: -40, shadowHalfW: 38 };
    }

    case 'carrinho_corrida': {
      drawWheel(ctx, -30, -13, 13, spin * 1.5, '#FFFFFF');
      drawWheel(ctx, 30, -13, 13, spin * 1.5, '#FFFFFF');
      // Spoiler
      ctx.fillStyle = '#FFD700';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2.4;
      drawRoundedRect(ctx, -52, -40, 12, 24, 3);
      ctx.fill();
      ctx.stroke();
      // Racer chassis
      ctx.beginPath();
      ctx.moveTo(-46, -14);
      ctx.lineTo(-40, -34);
      ctx.lineTo(18, -34);
      ctx.lineTo(54, -18);
      ctx.lineTo(48, -10);
      ctx.closePath();
      ctx.fillStyle = '#EF233C';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();
      // Racing badge #1
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-6, -23, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('1', -6, -22.5);

      ctx.restore();
      return { footY: -31, footX: -2, frontX: 46, standY: -24, rearX: -54, shadowHalfW: 52 };
    }

    case 'trenzinho': {
      drawWheel(ctx, -32, -12, 12, spin, '#FFD700');
      drawWheel(ctx, 0, -12, 12, spin, '#FFD700');
      drawWheel(ctx, 30, -10.5, 10.5, spin, '#FFD700');
      // Smokestack
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(26, -36);
      ctx.lineTo(22, -55);
      ctx.lineTo(38, -55);
      ctx.lineTo(34, -36);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Boiler body
      drawRoundedRect(ctx, -44, -36, 84, 24, 6);
      ctx.fillStyle = '#F77F00';
      ctx.fill();
      ctx.stroke();
      // Front cowcatcher
      ctx.fillStyle = '#EF233C';
      ctx.beginPath();
      ctx.moveTo(40, -28);
      ctx.lineTo(56, -10);
      ctx.lineTo(40, -10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Golden stripe
      ctx.fillStyle = '#FFD700';
      ctx.fillRect(-40, -27, 76, 5.5);

      ctx.restore();
      return { footY: -34, footX: -8, frontX: 42, standY: -30, rearX: -48, shadowHalfW: 52 };
    }

    case 'plataforma_tech': {
      const hover = Math.sin(elapsedSec * 5.8) * 3.5;
      ctx.translate(0, hover);
      const glowGrad = ctx.createRadialGradient(0, -4, 4, 0, -4, 52);
      glowGrad.addColorStop(0, 'rgba(0, 245, 212, 0.85)');
      glowGrad.addColorStop(1, 'rgba(0, 245, 212, 0)');
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.ellipse(0, -4, 50, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      const platGrad = ctx.createLinearGradient(-52, -26, 52, -12);
      platGrad.addColorStop(0, '#0F172A');
      platGrad.addColorStop(0.5, '#1D4ED8');
      platGrad.addColorStop(1, '#0F172A');
      drawRoundedRect(ctx, -52, -25, 104, 15, 7.5);
      ctx.fillStyle = platGrad;
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#00F5D4';
      ctx.stroke();
      ctx.fillStyle = '#00F5D4';
      drawRoundedRect(ctx, -34, -20, 68, 4.5, 2);
      ctx.fill();

      ctx.restore();
      return { footY: -22 + hover, footX: 0, frontX: 44, standY: -20 + hover, rearX: -54, shadowHalfW: 48 };
    }

    case 'palco_movel': {
      drawWheel(ctx, -34, -8.5, 8.5, spin, '#FFD700');
      drawWheel(ctx, 34, -8.5, 8.5, spin, '#FFD700');
      drawRoundedRect(ctx, -54, -28, 108, 19, 5);
      ctx.fillStyle = '#B91C1C';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();
      ctx.fillStyle = '#FFD700';
      ctx.fillRect(-51, -28, 102, 6);
      for (let i = -3; i <= 3; i++) {
        ctx.fillStyle = (Math.floor(elapsedSec * 7) + i) % 2 === 0 ? '#FFFBEB' : '#FBBF24';
        ctx.beginPath();
        ctx.arc(i * 13, -17, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
      return { footY: -26, footX: 0, frontX: 46, standY: -24, rearX: -56, shadowHalfW: 52 };
    }

    case 'nuvem_voadora': {
      const hover = -8 + Math.sin(elapsedSec * 4) * 4;
      ctx.translate(0, hover);
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(-32, -13, 18, 0, Math.PI * 2);
      ctx.arc(-10, -24, 22, 0, Math.PI * 2);
      ctx.arc(16, -20, 21, 0, Math.PI * 2);
      ctx.arc(36, -11, 16, 0, Math.PI * 2);
      ctx.arc(0, -8, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(2, -14, 40, 17, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();

      ctx.restore();
      return { footY: -24 + hover, footX: 0, frontX: 44, standY: -18 + hover, rearX: -54, shadowHalfW: 48 };
    }

    case 'carrinho_sorvete': {
      drawWheel(ctx, -30, -11, 11, spin, '#FFFFFF');
      drawWheel(ctx, 30, -11, 11, spin, '#FFFFFF');
      drawRoundedRect(ctx, -46, -34, 92, 23, 6);
      ctx.fillStyle = '#FF70A6';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#0F172A';
      ctx.stroke();
      ctx.fillStyle = '#FFF0F3';
      for (let x = -34; x <= 26; x += 22) {
        ctx.fillRect(x, -32, 9, 19);
      }
      // Ice cream cone mounted safely at the rear
      ctx.fillStyle = '#E09F3E';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-49, -56);
      ctx.lineTo(-37, -56);
      ctx.lineTo(-43, -34);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#A8DADC';
      ctx.beginPath();
      ctx.arc(-43, -61, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FF5D8F';
      ctx.beginPath();
      ctx.arc(-43, -69, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      return { footY: -32, footX: 4, frontX: 42, standY: -28, rearX: -52, shadowHalfW: 48 };
    }

    case 'livro_magico':
    default: {
      const hover = -10 + Math.sin(elapsedSec * 3.8) * 4.5;
      ctx.translate(0, hover);
      const glow = ctx.createRadialGradient(0, -14, 6, 0, -14, 54);
      glow.addColorStop(0, 'rgba(255, 215, 0, 0.55)');
      glow.addColorStop(1, 'rgba(255, 215, 0, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.ellipse(0, -14, 54, 22, 0, 0, Math.PI * 2);
      ctx.fill();

      // Open golden storybook wings
      ctx.fillStyle = '#FEF3C7';
      ctx.strokeStyle = '#B45309';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.quadraticCurveTo(-28, -26, -48, -14);
      ctx.lineTo(-43, 1);
      ctx.quadraticCurveTo(-21, -8, 0, 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.quadraticCurveTo(28, -26, 48, -14);
      ctx.lineTo(43, 1);
      ctx.quadraticCurveTo(21, -8, 0, 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Center spine gem
      ctx.fillStyle = '#FFD700';
      ctx.beginPath();
      ctx.arc(0, -2, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
      return { footY: -12 + hover, footX: 0, frontX: 40, standY: -14 + hover, rearX: -50, shadowHalfW: 48 };
    }
  }
};

/**
 * Draws the CONSTANT star element: a crisp gleaming microphone ALWAYS positioned
 * cleanly in front of the speaking character at chest/chin level (never blocking the face).
 */
const drawParadeMicrophone = (
  ctx: CanvasRenderingContext2D,
  micX: number,
  micY: number,
  standBaseX: number,
  standBaseY: number,
  accentColor: string,
  elapsedSec: number
) => {
  ctx.save();

  // Chrome boom arm connecting vehicle front to mic
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(standBaseX, standBaseY);
  ctx.quadraticCurveTo(standBaseX + 10, micY + 14, micX, micY + 10);
  ctx.stroke();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Animated golden soundwave rings radiating forward from mic head
  for (let i = 0; i < 2; i++) {
    const waveP = (elapsedSec * 2.4 + i * 0.5) % 1;
    const rad = 10 + waveP * 16;
    ctx.beginPath();
    ctx.arc(micX + 4, micY - 7, rad, -Math.PI * 0.45, Math.PI * 0.35);
    ctx.strokeStyle = `rgba(255, 215, 0, ${(1 - waveP) * 0.88})`;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  // Mic handle tilted slightly toward the speaker
  ctx.translate(micX, micY);
  ctx.rotate(-0.28);

  drawRoundedRect(ctx, -3.5, -1, 7, 18, 3);
  ctx.fillStyle = '#1E293B';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#0F172A';
  ctx.stroke();

  ctx.fillStyle = accentColor;
  ctx.fillRect(-4, -2, 8, 3.6);

  const headGrad = ctx.createRadialGradient(-2, -9, 1, 0, -7, 9);
  headGrad.addColorStop(0, '#FFFFFF');
  headGrad.addColorStop(0.6, '#CBD5E1');
  headGrad.addColorStop(1, '#64748B');
  ctx.beginPath();
  ctx.arc(0, -8, PARADE_PROPORTION_STANDARD.micHeadRadiusRatio * 100, 0, Math.PI * 2);
  ctx.fillStyle = headGrad;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#0F172A';
  ctx.stroke();

  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-6, -8);
  ctx.lineTo(6, -8);
  ctx.moveTo(0, -14);
  ctx.lineTo(0, -2);
  ctx.stroke();

  ctx.restore();
};

/**
 * Draws the Narrator's signature magic storyteller emblem (golden quill & glowing star)
 * above the flying open storybook.
 */
const drawNarratorEmblem = (
  ctx: CanvasRenderingContext2D,
  centerX: number,
  footY: number,
  charHeight: number,
  elapsedSec: number
) => {
  const floatH = Math.sin(elapsedSec * 4.2) * (charHeight * 0.03);
  const cy = footY - charHeight * 0.34 + floatH;
  const r = charHeight * 0.28;

  ctx.save();
  ctx.translate(centerX, cy);
  ctx.rotate(Math.sin(elapsedSec * 2.8) * 0.08);

  // Soft magical aura
  const aura = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.45);
  aura.addColorStop(0, 'rgba(255, 224, 102, 0.85)');
  aura.addColorStop(1, 'rgba(255, 215, 0, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.45, 0, Math.PI * 2);
  ctx.fill();

  // Golden feather quill
  ctx.save();
  ctx.rotate(0.28);
  ctx.fillStyle = '#FEF08A';
  ctx.strokeStyle = '#92400E';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-r * 0.2, r * 0.82);
  ctx.quadraticCurveTo(-r * 0.72, -r * 0.25, r * 0.22, -r * 0.96);
  ctx.quadraticCurveTo(r * 0.72, -r * 0.1, -r * 0.12, r * 0.82);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#B45309';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-r * 0.22, r * 0.95);
  ctx.lineTo(r * 0.14, -r * 0.75);
  ctx.stroke();
  ctx.restore();

  // Twinkling sparkle crown
  const starY = -r * 0.82;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  const sr = r * 0.24 * (0.85 + Math.sin(elapsedSec * 6.5) * 0.15);
  ctx.moveTo(r * 0.36, starY - sr);
  ctx.lineTo(r * 0.36 + sr * 0.3, starY - sr * 0.3);
  ctx.lineTo(r * 0.36 + sr, starY);
  ctx.lineTo(r * 0.36 + sr * 0.3, starY + sr * 0.3);
  ctx.lineTo(r * 0.36, starY + sr);
  ctx.lineTo(r * 0.36 - sr * 0.3, starY + sr * 0.3);
  ctx.lineTo(r * 0.36 - sr, starY);
  ctx.lineTo(r * 0.36 - sr * 0.3, starY - sr * 0.3);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
};

/**
 * Draws the FULL-BODY transparent character cutout standing/riding directly on top of the vehicle.
 * Zero circular ball crop! Subtle breathing/speech tilt & lean preserve original identity cleanly.
 */
const drawParadeFullBodyCharacter = (
  ctx: CanvasRenderingContext2D,
  centerX: number,
  footY: number,
  metrics: ParadeMetrics,
  facingSign: 1 | -1,
  elapsedSec: number,
  cutout: AvatarCutoutSprite,
  options?: {
    alpha?: number;
    isListener?: boolean;
    shadowColor?: string;
    shadowBlur?: number;
  }
): { drawW: number; drawH: number } => {
  let drawH = metrics.charHeight;
  let drawW = drawH * cutout.aspectRatio;
  if (drawW > metrics.maxCharWidth) {
    const k = metrics.maxCharWidth / drawW;
    drawW = metrics.maxCharWidth;
    drawH = drawH * k;
  }

  const isListener = Boolean(options?.isListener);
  // Calm subtle breathing for listeners; natural energy sway for active speaker (no lip-sync distortion!)
  const tilt = isListener
    ? Math.sin(elapsedSec * 1.1) * 0.008
    : facingSign * 0.03 + Math.sin(elapsedSec * 6.2) * 0.028;
  const squashY = isListener
    ? 1.0 + Math.sin(elapsedSec * 1.6) * 0.008
    : 1.0 + Math.sin(elapsedSec * 7.2) * 0.018;

  ctx.save();
  if (typeof options?.alpha === 'number') {
    ctx.globalAlpha = options.alpha;
  }
  ctx.translate(centerX, footY);
  ctx.rotate(tilt);
  ctx.scale(1.0 / Math.sqrt(squashY), squashY);

  if (cutout.mode === 'transparent_sprite') {
    // Anchor character's measured feet center directly at x=0, y=0 (flush on deck/saddle!)
    const drawX = -drawW * cutout.footCenterRatio;
    const drawY = -drawH;

    // Subtle dark drop shadow (or cool recessed dim shadow for listeners) so cutout sits cleanly in scene
    ctx.shadowColor = options?.shadowColor || 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = options?.shadowBlur ?? Math.max(8, drawH * 0.07);
    ctx.shadowOffsetY = isListener ? 2 : 4;

    ctx.drawImage(cutout.canvas, drawX, drawY, drawW, drawH);
  } else {
    // Full-height rounded card fallback ONLY if real photo has complex un-removable background
    const cardW = drawH * 0.78;
    const cardH = drawH * 0.94;
    const cardX = -cardW / 2;
    const cardY = -cardH;
    const radius = cardW * 0.16;

    ctx.save();
    ctx.shadowColor = options?.shadowColor || 'rgba(0, 0, 0, 0.52)';
    ctx.shadowBlur = options?.shadowBlur ?? 12;
    ctx.shadowOffsetY = isListener ? 2 : 4;
    drawRoundedRect(ctx, cardX - 3, cardY - 3, cardW + 6, cardH + 6, radius + 3);
    ctx.fillStyle = isListener ? '#64748B' : '#FFD700';
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.save();
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, radius);
    ctx.clip();
    // Aspect-cover crop favoring head & upper body
    const iw = cutout.width || 1;
    const ih = cutout.height || 1;
    const targetAspect = cardW / cardH;
    let sx = 0;
    let sy = 0;
    let sw = iw;
    let sh = ih;
    if (iw / ih > targetAspect) {
      sw = ih * targetAspect;
      sx = (iw - sw) / 2;
    } else {
      sh = iw / targetAspect;
      sy = (ih - sh) * 0.18;
    }
    ctx.drawImage(cutout.canvas, sx, sy, sw, sh, cardX, cardY, cardW, cardH);
    ctx.restore();

    drawRoundedRect(ctx, cardX - 3, cardY - 3, cardW + 6, cardH + 6, radius + 3);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#0F172A';
    ctx.stroke();
    ctx.restore();

    drawW = cardW;
    drawH = cardH;
  }

  ctx.restore();
  return { drawW, drawH };
};

const easeOutCubic = (t: number): number => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);

/**
 * Draws luminous stepping bubbles directly beneath the character while crossing a river
 * AFTER the decision turn authorizes the crossing.
 */
const drawSteppingBubble = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  elapsedSec: number,
  phaseOffset: number = 0
) => {
  const pulse = 1 + Math.sin(elapsedSec * 4.5 + phaseOffset) * 0.04;
  const r = radius * pulse;

  ctx.save();
  ctx.translate(x, y);

  // Soft water ripple halo
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.45)';
  ctx.lineWidth = Math.max(1.5, r * 0.06);
  ctx.beginPath();
  ctx.ellipse(0, r * 0.85, r * 1.15, r * 0.25, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Translucent iridescent bubble body
  const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.08, 0, 0, r);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.90)');
  grad.addColorStop(0.35, 'rgba(186, 230, 253, 0.55)');
  grad.addColorStop(0.75, 'rgba(56, 189, 248, 0.35)');
  grad.addColorStop(1, 'rgba(14, 165, 233, 0.65)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.lineWidth = Math.max(1.5, r * 0.06);
  ctx.stroke();

  // Crisp glossy highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.36, -r * 0.38, r * 0.22, r * 0.12, -0.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
};

/**
 * Draws a subtle floating thinking cue (?) beside the speaker during obstacle/river questions.
 */
const drawSubtleQuestionCue = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  elapsedSec: number
) => {
  const floatY = Math.sin(elapsedSec * 3.8) * (size * 0.14);
  ctx.save();
  ctx.translate(x, y + floatY);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.lineWidth = Math.max(2, size * 0.08);
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.58, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = `900 ${Math.round(size * 0.78)}px "Fredoka", "Nunito", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?', 0, size * 0.04);
  ctx.restore();
};

/**
 * Draws a crisp golden idea/spark cue beside the speaker during solution/decision beats.
 */
const drawSubtleIdeaCue = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  elapsedSec: number
) => {
  const floatY = Math.sin(elapsedSec * 4.4) * (size * 0.12);
  ctx.save();
  ctx.translate(x, y + floatY);

  const glow = ctx.createRadialGradient(0, 0, size * 0.1, 0, 0, size * 0.95);
  glow.addColorStop(0, 'rgba(254, 240, 138, 0.85)');
  glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.95, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FACC15';
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.lineWidth = Math.max(2, size * 0.08);
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.56, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = `900 ${Math.round(size * 0.72)}px "Fredoka", "Nunito", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', 0, size * 0.03);
  ctx.restore();
};

/**
 * Event-driven, grounded narrative stage renderer (R$ 0,00, deterministic, zero extra API calls).
 * Replaces tiny bottom-parade scrolling with intentional acting:
 *  - Proportional phone-legible scale (25%–40% of frame height on medium/closeup shots)
 *  - Enter -> Stop -> Speak / Think / Cross-on-Decision timing
 *  - Narrator offscreen by default (no distracting flying book unless justified)
 *  - Microphones hidden by default (only visible on interview/podcast/show turns)
 *  - Vehicles rendered ONLY when justified by the script & coherent with the story world
 *  - Subtle contact shadows grounding characters onto bank, ground, bubble, or vehicle
 */
const drawNarrativeStageLayer = ({
  ctx,
  width,
  height,
  isPortrait,
  subtitleStyle,
  elapsedMs,
  turnProgress,
  turnPlan,
  avatarImg,
  avatarCutout,
  castAvatars,
  narrativeEvent,
  hasCleanBackground,
}: ParadeRenderContext & { narrativeEvent: NarrativeEvent }): void => {
  const elapsedSec = elapsedMs / 1000;
  const ev = narrativeEvent;
  const baseMetrics = getParadeMetrics(width, height, isPortrait, subtitleStyle);

  // Compute safe ground line honoring calibrated 16:9 (0.80) and 9:16 (0.72) grounding
  const maxSafeGroundY =
    subtitleStyle === 'clean'
      ? Math.round(height * 0.88)
      : Math.round(height * (isPortrait ? 0.73 : 0.80));
  const groundY = Math.min(maxSafeGroundY, Math.round(height * ev.groundYRatio));
  const maxHeadSafeH = Math.max(80, groundY - Math.round(height * 0.04));

  // Offscreen narrator — renders OFFICIAL cast in a calm establishing wide shot when background is clean!
  // Never leaves the scene empty or relies on fake miniature duplicates.
  if (ev.speakerType === 'narrator' && !ev.showNarratorBook) {
    if (hasCleanBackground && castAvatars && castAvatars.length > 0) {
      const establishingCast = castAvatars.slice(0, 3);
      const count = establishingCast.length;
      const establishH = Math.min(Math.round(height * (isPortrait ? 0.31 : 0.40)), maxHeadSafeH);
      const settleP = easeOutCubic(Math.min(1, turnProgress / 0.25));

      establishingCast.forEach((member, idx) => {
        const memberCutout = member.cutout || (member.img ? processAvatarCutout(member.img) : undefined);
        if (!memberCutout) return;
        const slotX =
          count === 1
            ? width * 0.5
            : count === 2
            ? width * (idx === 0 ? 0.34 : 0.66)
            : width * (0.24 + idx * 0.26);
        const facing: 1 | -1 = count === 1 ? 1 : slotX < width * 0.5 ? 1 : -1;
        const gentleLift = (1 - settleP) * (establishH * 0.035);

        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
        ctx.beginPath();
        ctx.ellipse(slotX, groundY + 3, Math.round(establishH * 0.21), Math.max(4, Math.round(establishH * 0.028)), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        drawParadeFullBodyCharacter(
          ctx,
          slotX,
          groundY - gentleLift,
          {
            ...baseMetrics,
            charHeight: establishH,
            maxCharWidth: Math.round(width * (isPortrait ? 0.40 : 0.28)),
            groundY,
          },
          facing,
          elapsedSec * 0.42 + idx * 0.9,
          memberCutout,
          { alpha: 0.94, isListener: true, shadowColor: 'rgba(0, 0, 0, 0.40)', shadowBlur: Math.max(6, establishH * 0.05) }
        );
      });
    }
    return;
  }
  const charHeight = Math.min(Math.round(height * ev.scaleRatio), maxHeadSafeH);
  const stageMetrics: ParadeMetrics = {
    ...baseMetrics,
    charHeight,
    maxCharWidth: Math.round(
      width * (ev.shotType === 'closeup' ? (isPortrait ? 0.48 : 0.38) : isPortrait ? 0.44 : 0.32)
    ),
    groundY,
  };
  const u = Math.max(0.75, charHeight / 170);

  // Compute intentional position & bobbing per narrative action
  let centerX = width * ev.targetAnchorX;
  let hopOffsetY = 0;
  let facingSign: 1 | -1 = ev.direction === 'ltr' ? 1 : -1;

  if (ev.action === 'enter_and_stop') {
    const enterP = easeOutCubic(Math.min(1, turnProgress / 0.28));
    const startX = width * ev.startAnchorX;
    const targetX = width * ev.targetAnchorX;
    centerX = startX + (targetX - startX) * enterP;
    if (enterP < 0.98) {
      hopOffsetY = Math.abs(Math.sin(elapsedSec * 9.5)) * (charHeight * 0.032);
    }
  } else if (ev.action === 'cross_water' && ev.allowedToCross) {
    // Crossing waits briefly (10%) for the decision cue, then smoothly crosses to right bank
    const crossP = Math.max(0, Math.min(1, (turnProgress - 0.10) / 0.78));
    const eased = easeOutCubic(crossP);
    const startX = width * ev.startAnchorX;
    const targetX = width * ev.targetAnchorX;
    centerX = startX + (targetX - startX) * eased;
    facingSign = targetX >= startX ? 1 : -1;
    // Gentle arc hop (stepping bubble-to-bubble feel!)
    const hops = ev.bridgeEffectHint === 'bubbles' ? 3 : 2;
    hopOffsetY = Math.abs(Math.sin(crossP * Math.PI * hops)) * (charHeight * 0.075) + (ev.bridgeEffectHint === 'bubbles' ? charHeight * 0.07 : 0);
  } else if (ev.action === 'ride_vehicle' && ev.useVehicle) {
    const rideP = easeOutCubic(Math.min(1, turnProgress / 0.85));
    const startX = width * ev.startAnchorX;
    const targetX = width * ev.targetAnchorX;
    centerX = startX + (targetX - startX) * rideP;
    facingSign = targetX >= startX ? 1 : -1;
  } else if (ev.action === 'celebrate') {
    hopOffsetY = Math.abs(Math.sin(elapsedSec * 6.0)) * (charHeight * 0.048);
  } else if (ev.action === 'think_pause' || ev.action === 'stand_talk') {
    // Crisp gentle turn-handoff settle so switching speakers feels alive instead of static
    if (ev.action === 'stand_talk' && !ev.keepOnEnter && turnProgress < 0.16) {
      const settle = easeOutCubic(turnProgress / 0.16);
      hopOffsetY = (1 - settle) * (charHeight * 0.025);
    } else {
      hopOffsetY = 0;
    }
  }

  // Narrator book ONLY when explicitly justified by script ("livro mágico", etc.)
  if (ev.speakerType === 'narrator' && ev.showNarratorBook) {
    const libItem = getParadeLibraryItem('livro_magico_aberto');
    const libSprite = libItem ? getCachedVehicleSprite(libItem.id) : null;
    if (libItem && !libSprite) void preloadParadeVehicleSprite(libItem.id);
    const floatY = Math.sin(elapsedSec * 3.0) * (6 * u);
    const drawY = groundY - floatY;

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.beginPath();
    ctx.ellipse(width * 0.5, groundY + 4 * u, 52 * u, 7 * u, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(width * 0.5, drawY);
    ctx.scale(u, u);
    if (libItem && libSprite) {
      const w = libItem.footprintRatio * 96;
      const h = w / libSprite.aspectRatio;
      ctx.drawImage(libSprite.canvas, -w / 2, -h, w, h);
    } else {
      drawParadeVehicle(ctx, 'livro_magico', elapsedSec);
    }
    ctx.restore();
    return;
  }

  const cutout = avatarCutout || (avatarImg ? processAvatarCutout(avatarImg) : undefined);
  if (!cutout) return;

  // PASS 1 — Simultaneous listening character(s) on the opposite side (recessed & calm)
  let drewAnyListener = false;
  if (ev.listeners && ev.listeners.length > 0 && castAvatars && castAvatars.length > 0) {
    for (const listener of ev.listeners) {
      const targetName = listener.speakerName.trim().toLowerCase();
      const matched =
        castAvatars.find((c) => c.id === listener.avatarId) ||
        castAvatars.find((c) => c.name.trim().toLowerCase() === targetName);
      if (!matched) continue;

      const listenerCutout = matched.cutout || (matched.img ? processAvatarCutout(matched.img) : undefined);
      if (!listenerCutout) continue;

      const listenerCharH = Math.min(Math.round(height * listener.scaleRatio), maxHeadSafeH);
      const listenerX = width * listener.anchorX;
      const listenerShadowHalfW = Math.round(listenerCharH * 0.20);

      // Grounded contact shadow beneath listener
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.beginPath();
      ctx.ellipse(
        listenerX,
        groundY + 3,
        listenerShadowHalfW,
        Math.max(4, Math.round(listenerCharH * 0.028)),
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();

      const listenerMetrics: ParadeMetrics = {
        ...baseMetrics,
        charHeight: listenerCharH,
        maxCharWidth: Math.round(width * (isPortrait ? 0.40 : 0.28)),
        groundY,
      };
      drawParadeFullBodyCharacter(
        ctx,
        listenerX,
        groundY,
        listenerMetrics,
        listener.facingSign,
        elapsedSec * 0.35,
        listenerCutout,
        {
          alpha: 0.80,
          isListener: true,
          shadowColor: 'rgba(15, 23, 42, 0.35)',
          shadowBlur: Math.max(5, listenerCharH * 0.045),
        }
      );
      drewAnyListener = true;
    }
  }

  // PASS 2 — Active speaker contact shadow anchored strictly at the supporting surface
  const shadowScale = Math.max(0.55, ev.contactShadowScale - hopOffsetY / Math.max(1, charHeight * 0.28));
  const shadowHalfW = Math.round(charHeight * 0.22 * shadowScale);
  ctx.save();
  ctx.fillStyle = `rgba(0, 0, 0, ${(ev.contactShadowAlpha * shadowScale).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(centerX, groundY + 3, shadowHalfW, Math.max(4, Math.round(charHeight * 0.032 * shadowScale)), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Optional justified stepping-bubble prop for river crossing AFTER decision
  let footY = groundY - hopOffsetY;
  let actualCharW = charHeight * 0.68;
  let actualCharH = charHeight;
  let mountFrontX = 34;
  let mountStandY = -20;

  if (ev.action === 'cross_water' && ev.allowedToCross && ev.bridgeEffectHint === 'bubbles') {
    const bubbleRadius = Math.max(18, Math.round(charHeight * 0.145));
    // Trailing stepping bubble on the water behind
    if (turnProgress > 0.22) {
      drawSteppingBubble(ctx, centerX - facingSign * bubbleRadius * 2.1, groundY - bubbleRadius * 0.35, bubbleRadius * 0.72, elapsedSec, 1.4);
    }
    // Main bubble carrying the character across the river
    drawSteppingBubble(ctx, centerX, footY + bubbleRadius * 0.45, bubbleRadius, elapsedSec, 0);
    footY -= bubbleRadius * 0.3;
  } else if (ev.useVehicle && ev.vehicleId) {
    // Only script-justified, universe-compatible 3D vehicle sprite
    const libItem = getParadeLibraryItem(ev.vehicleId);
    const libSprite = libItem ? getCachedVehicleSprite(libItem.id) : null;
    if (libItem && !libSprite) void preloadParadeVehicleSprite(libItem.id);

    ctx.save();
    ctx.translate(centerX, groundY - hopOffsetY);
    ctx.scale(facingSign * u, u);
    if (libItem && libSprite) {
      const drawW = libItem.footprintRatio * 100;
      const drawH = drawW / libSprite.aspectRatio;
      const drawX = -drawW / 2;
      const drawY = -drawH;
      ctx.drawImage(libSprite.canvas, drawX, drawY, drawW, drawH);
      footY = groundY - hopOffsetY + (drawY + libItem.mountY * drawH) * u;
      mountFrontX = drawW * 0.42;
      mountStandY = drawY + Math.min(0.68, libItem.mountY + 0.14) * drawH;
    } else {
      const mount = drawParadeVehicle(ctx, ev.vehicleId, elapsedSec);
      footY = groundY - hopOffsetY + mount.footY * u;
      mountFrontX = mount.frontX;
      mountStandY = mount.standY;
    }
    ctx.restore();
  }

  // Subtle warm radial halo behind active speaker when sharing scene with listener(s)
  if (drewAnyListener) {
    ctx.save();
    const haloY = footY - charHeight * 0.56;
    const haloR = charHeight * 0.62;
    const halo = ctx.createRadialGradient(centerX, haloY, charHeight * 0.08, centerX, haloY, haloR);
    halo.addColorStop(0, 'rgba(255, 236, 179, 0.24)');
    halo.addColorStop(0.52, 'rgba(255, 215, 0, 0.08)');
    halo.addColorStop(1, 'rgba(255, 215, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(centerX, haloY, haloR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Draw FULL-BODY transparent active speaker cutout (full brightness, crisp focus!)
  const rendered = drawParadeFullBodyCharacter(
    ctx,
    centerX,
    footY,
    stageMetrics,
    facingSign,
    ev.action === 'think_pause' ? elapsedSec * 0.45 : elapsedSec,
    cutout,
    { alpha: 1.0, isListener: false }
  );
  actualCharW = rendered.drawW;
  actualCharH = rendered.drawH;

  // Subtle thinking cue (?) strictly on genuine obstacle/confusion questions (NEVER on rhetorical suggestions!)
  const shouldShowQuestion =
    typeof ev.showQuestionCue === 'boolean'
      ? ev.showQuestionCue
      : ev.beat === 'question' && !ev.allowedToCross;
  if (shouldShowQuestion) {
    drawSubtleQuestionCue(
      ctx,
      centerX + facingSign * (actualCharW * 0.48),
      footY - actualCharH * 0.92,
      Math.max(18, Math.round(charHeight * 0.13)),
      elapsedSec
    );
  } else if (ev.beat === 'decision' && turnProgress < 0.65) {
    // Crisp golden idea spark (!) rewarding curiosity when a character solves the obstacle
    drawSubtleIdeaCue(
      ctx,
      centerX + facingSign * (actualCharW * 0.48),
      footY - actualCharH * 0.92,
      Math.max(16, Math.round(charHeight * 0.11)),
      elapsedSec
    );
  }

  // Microphone ONLY when explicitly justified by the script (interview/podcast/stage)
  if (ev.showMicrophone) {
    ctx.save();
    ctx.translate(centerX, groundY - hopOffsetY);
    ctx.scale(facingSign * u, u);
    const halfCharWInU = (actualCharW / 2) / u;
    const charHInU = actualCharH / u;
    const micLocalX = Math.max(mountFrontX + 8, halfCharWInU + 12);
    const micLocalY = ((footY - (groundY - hopOffsetY)) / u) - charHInU * PARADE_PROPORTION_STANDARD.micMountHeightRatio;
    drawParadeMicrophone(ctx, micLocalX, micLocalY, mountFrontX - 2, mountStandY, turnPlan.accentColor, elapsedSec);
    ctx.restore();
  }
};

/**
 * Main entry point called by renderMotionSceneFrame to draw the character layer.
 * Uses the event-driven Narrative Stage whenever `narrativeEvent` is supplied;
 * falls back cleanly to legacy parade behavior only for callers without events.
 */
export const drawCharacterParadeLayer = (context: ParadeRenderContext): void => {
  if (context.narrativeEvent) {
    drawNarrativeStageLayer({ ...context, narrativeEvent: context.narrativeEvent });
    return;
  }

  const {
    ctx,
    width,
    height,
    isPortrait,
    subtitleStyle,
    elapsedMs,
    turnProgress,
    turnPlan,
    avatarImg,
    avatarCutout,
  } = context;

  const elapsedSec = elapsedMs / 1000;
  const metrics = getParadeMetrics(width, height, isPortrait, subtitleStyle);
  const u = metrics.u;

  const laneP = computeLaneProgress(turnProgress, turnPlan.keepOnEnter, turnPlan.keepOnExit);
  const startX = turnPlan.direction === 'ltr' ? -metrics.offMargin : width + metrics.offMargin;
  const endX = turnPlan.direction === 'ltr' ? width + metrics.offMargin : -metrics.offMargin;
  const centerX = startX + (endX - startX) * laneP;

  const facingSign: 1 | -1 = turnPlan.direction === 'ltr' ? 1 : -1;
  const cutout =
    turnPlan.speakerType === 'character'
      ? avatarCutout || (avatarImg ? processAvatarCutout(avatarImg) : undefined)
      : undefined;

  ctx.save();
  let mount: VehicleMountGeometry = {
    footY: -15,
    footX: 0,
    frontX: 36,
    standY: -18,
    rearX: -46,
    shadowHalfW: 44,
  };

  const libItem = getParadeLibraryItem(turnPlan.vehicle);
  const libSprite = libItem ? getCachedVehicleSprite(libItem.id) : null;
  if (libItem && !libSprite) {
    void preloadParadeVehicleSprite(libItem.id);
  }

  const isHover = libItem ? libItem.hover : false;
  const bobY = isHover
    ? 6 * u + Math.sin(elapsedSec * 4.2) * (4.5 * u)
    : Math.abs(Math.sin(elapsedSec * 7.2)) * (3.2 * u);

  const shadowHalfW = libItem ? Math.round((libItem.footprintRatio * 50) * u) : 48 * u;
  ctx.fillStyle = isHover ? 'rgba(0, 0, 0, 0.28)' : 'rgba(0, 0, 0, 0.44)';
  ctx.beginPath();
  ctx.ellipse(centerX, metrics.groundY + 2 * u, shadowHalfW, 5.5 * u, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(centerX, metrics.groundY - bobY);
  ctx.scale(facingSign * u, u);

  if (libItem && libSprite) {
    const drawW = libItem.footprintRatio * 100;
    const drawH = drawW / libSprite.aspectRatio;
    const drawX = -drawW / 2;
    const drawY = -drawH;

    ctx.save();
    const vehicleTilt = isHover
      ? Math.sin(elapsedSec * 3.1) * 0.025
      : Math.sin(elapsedSec * 7.2) * 0.012;
    ctx.rotate(vehicleTilt);
    ctx.drawImage(libSprite.canvas, drawX, drawY, drawW, drawH);
    ctx.restore();

    mount = {
      footX: (libItem.mountX - 0.5) * drawW,
      footY: drawY + libItem.mountY * drawH,
      frontX: drawW * 0.42,
      standY: drawY + Math.min(0.68, libItem.mountY + 0.14) * drawH,
      rearX: -drawW * 0.52,
      shadowHalfW: drawW * 0.5,
    };
  } else {
    mount = drawParadeVehicle(ctx, turnPlan.vehicle, elapsedSec);
  }
  drawTrailEffects(ctx, turnPlan.trailStyle, turnPlan.accentColor, elapsedSec, mount.rearX);

  ctx.restore();

  const charScreenX = centerX + facingSign * mount.footX * u;
  const footScreenY = metrics.groundY - bobY + mount.footY * u;

  if (turnPlan.speakerType === 'character' && cutout) {
    drawParadeFullBodyCharacter(
      ctx,
      charScreenX,
      footScreenY,
      metrics,
      facingSign,
      elapsedSec,
      cutout
    );
  } else {
    drawNarratorEmblem(ctx, charScreenX, footScreenY, metrics.charHeight, elapsedSec);
  }

  ctx.restore();
};
