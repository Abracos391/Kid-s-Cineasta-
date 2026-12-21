/**
 * Extensible Synchronized Story Effects Library — Cineasta Kids
 *
 * Manages:
 *  - Declarative catalog loaded from `/assets/effects/library.json` (zero code changes to add new 3D props!)
 *  - White-background sprite cleaning & caching for 3D effect assets (reuses `cleanVehicleImageToSprite`)
 *  - Strict schema validation & clamping for AI-supplied `StoryEffectCue` objects
 *  - Zero-token hybrid keyword detector so obvious cues (flores, chuva, estrelas, tartaruga, etc.)
 *    work even on legacy stories or when AI omits `fxCues`.
 */

import rawEffectsCatalog from '../public/assets/effects/library.json';
import {
  DialogueTurn,
  StoryEffectCue,
  StoryEffectRegion,
  StoryEffectSfx,
} from '../types';
import { CleanedVehicleSprite, cleanVehicleImageToSprite } from './paradeLibrary';

export type StoryEffectRenderMode =
  | 'trail_behind'
  | 'rain'
  | 'snow'
  | 'wind_leaves'
  | 'bubbles'
  | 'shooting_stars'
  | 'sparkles'
  | 'confetti'
  | 'sprite_sky_pass'
  | 'sprite_sky_drift'
  | 'sprite_ground_pass';

export interface StoryEffectLibraryItem {
  id: string;
  label: string;
  category: 'natureza' | 'ceu_fantasia' | 'personagem_objeto';
  mode: StoryEffectRenderMode;
  region: StoryEffectRegion;
  heightRatio: number;
  sfx: StoryEffectSfx;
  keywords: string[];
  colors?: string[];
  /** Optional 3D white-background PNG/JPG (from /assets/effects/ or /assets/parade/). */
  assetUrl?: string;
  facing?: 'right' | 'left';
  scaleRatio?: number;
}

export const MAX_SIMULTANEOUS_EFFECTS = 2;

const DEFAULT_ITEMS: StoryEffectLibraryItem[] =
  (rawEffectsCatalog as { items: StoryEffectLibraryItem[] }).items || [];

let runtimeItems: StoryEffectLibraryItem[] = [...DEFAULT_ITEMS];
let catalogLoaded = false;
let catalogPromise: Promise<StoryEffectLibraryItem[]> | null = null;

const effectSpriteCache = new Map<string, CleanedVehicleSprite>();
const effectSpritePromises = new Map<string, Promise<CleanedVehicleSprite | null>>();

export const getStoryEffectsLibraryItems = (): StoryEffectLibraryItem[] => runtimeItems;

export const getStoryEffectItem = (id: string): StoryEffectLibraryItem | undefined =>
  runtimeItems.find((item) => item.id === id);

/** Compact ID list used in the single Gemini story prompt (minimal token footprint!). */
export const getCompactEffectIdList = (): string =>
  runtimeItems.map((item) => item.id).join(', ');

export const loadStoryEffectsCatalog = async (): Promise<StoryEffectLibraryItem[]> => {
  if (catalogLoaded) return runtimeItems;
  if (catalogPromise) return catalogPromise;

  catalogPromise = (async () => {
    try {
      if (typeof fetch !== 'function') {
        catalogLoaded = true;
        return runtimeItems;
      }
      const res = await fetch('/assets/effects/library.json', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json?.items) && json.items.length > 0) {
          runtimeItems = json.items;
        }
      }
    } catch {
      // Keep bundled default catalog safely
    } finally {
      catalogLoaded = true;
    }
    return runtimeItems;
  })();

  return catalogPromise;
};

export const getCachedEffectSprite = (id: string): CleanedVehicleSprite | null =>
  effectSpriteCache.get(id) || null;

export const preloadStoryEffectSprite = (id: string): Promise<CleanedVehicleSprite | null> => {
  if (effectSpriteCache.has(id)) return Promise.resolve(effectSpriteCache.get(id)!);
  if (effectSpritePromises.has(id)) return effectSpritePromises.get(id)!;

  const item = getStoryEffectItem(id);
  if (!item?.assetUrl || typeof Image === 'undefined') return Promise.resolve(null);

  const cacheKey = `fx_${item.id}`;
  const promise = new Promise<CleanedVehicleSprite | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const sprite = cleanVehicleImageToSprite(cacheKey, img);
      if (sprite) {
        effectSpriteCache.set(id, sprite);
      }
      resolve(sprite);
    };
    img.onerror = () => resolve(null);
    img.src = item.assetUrl!;
  });

  effectSpritePromises.set(id, promise);
  return promise;
};

export const preloadStoryEffectSprites = async (ids?: string[]): Promise<void> => {
  await loadStoryEffectsCatalog();
  const list =
    ids && ids.length > 0
      ? Array.from(new Set(ids))
      : runtimeItems.filter((i) => Boolean(i.assetUrl)).map((i) => i.id);
  await Promise.all(list.map((id) => preloadStoryEffectSprite(id)));
};

const VALID_REGIONS = new Set<StoryEffectRegion>(['sky', 'ground_behind', 'atmosphere']);
const VALID_DIRECTIONS = new Set(['ltr', 'rtl', 'up', 'down']);
const VALID_SFX = new Set<StoryEffectSfx>([
  'none',
  'bloom',
  'rain',
  'wind',
  'bubbles',
  'star',
  'sparkle',
  'celebrate',
  'whoosh',
  'soft_step',
  'chime_soft',
]);

const clamp01 = (n: number, fallback: number): number => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
};

const normalizeForMatch = (input: string): string =>
  input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

/**
 * Validates & sanitizes a raw cue array (from Gemini JSON or external data).
 * - Rejects unknown effect IDs (never lets AI invent unsupported effects!)
 * - Rejects cues without a trigger string
 * - Clamps startRatio/durationRatio/intensity/density to safe bounds
 * - Limits simultaneous active effects to MAX_SIMULTANEOUS_EFFECTS (default 2)
 */
export const validateAndSanitizeEffectCues = (
  rawCues: unknown,
  maxActive: number = MAX_SIMULTANEOUS_EFFECTS
): StoryEffectCue[] => {
  if (!Array.isArray(rawCues) || rawCues.length === 0) return [];

  const result: StoryEffectCue[] = [];
  const seenIds = new Set<string>();

  for (const raw of rawCues) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    const item = getStoryEffectItem(id);
    if (!item) continue; // Reject unsupported effect IDs
    if (seenIds.has(id)) continue; // Avoid stacking duplicates in the same turn

    const trigger = typeof obj.trigger === 'string' ? obj.trigger.trim() : '';
    if (!trigger) continue; // Reject cues without narrative trigger text

    const startRatio = clamp01(Number(obj.startRatio ?? 0.04), 0.04);
    const maxAllowedDur = Math.max(0.25, 1.0 - startRatio);
    const durationRatio = Math.min(
      maxAllowedDur,
      Math.max(0.25, clamp01(Number(obj.durationRatio ?? 0.88), 0.88))
    );

    const regionRaw = typeof obj.region === 'string' ? obj.region : item.region;
    const region: StoryEffectRegion = VALID_REGIONS.has(regionRaw as StoryEffectRegion)
      ? (regionRaw as StoryEffectRegion)
      : item.region;

    const directionRaw = typeof obj.direction === 'string' ? obj.direction : undefined;
    const direction = directionRaw && VALID_DIRECTIONS.has(directionRaw)
      ? (directionRaw as StoryEffectCue['direction'])
      : undefined;

    const sfxRaw = typeof obj.sfx === 'string' ? obj.sfx : item.sfx;
    const sfx: StoryEffectSfx = VALID_SFX.has(sfxRaw as StoryEffectSfx)
      ? (sfxRaw as StoryEffectSfx)
      : item.sfx;

    result.push({
      id,
      trigger,
      startRatio: Number(startRatio.toFixed(3)),
      durationRatio: Number(durationRatio.toFixed(3)),
      intensity: Number(clamp01(Number(obj.intensity ?? 0.72), 0.72).toFixed(2)),
      density: Number(clamp01(Number(obj.density ?? 0.65), 0.65).toFixed(2)),
      region,
      ...(direction ? { direction } : {}),
      sfx,
    });

    seenIds.add(id);
    if (result.length >= maxActive) break;
  }

  return result;
};

/**
 * Estimates startRatio inside a turn (0..0.75) from the position of `trigger` inside `text`
 * using the existing turn-level timing — ZERO extra API calls needed!
 */
export const estimateTriggerStartRatio = (text: string, trigger: string): number => {
  if (!text || !trigger) return 0.04;
  const normText = normalizeForMatch(text);
  const normTrigger = normalizeForMatch(trigger);
  const idx = normText.indexOf(normTrigger);
  if (idx <= 0) return 0.04;
  const ratio = idx / Math.max(1, normText.length);
  return Number(Math.max(0.02, Math.min(0.62, ratio * 0.85)).toFixed(3));
};

/**
 * Zero-token hybrid detector: scans the turn's spoken text for clear narrative keywords
 * matching items in `/assets/effects/library.json`. Returns at most `maxCues` cues.
 * Neutral dialogue returns [] so effects never spam every line without narrative reason!
 */
export const detectKeywordEffectCues = (
  text: string,
  maxCues: number = MAX_SIMULTANEOUS_EFFECTS
): StoryEffectCue[] => {
  if (!text || typeof text !== 'string') return [];
  const normText = normalizeForMatch(text);
  if (normText.length < 3) return [];

  const matches: { item: StoryEffectLibraryItem; keyword: string; pos: number }[] = [];

  for (const item of runtimeItems) {
    let bestPos = -1;
    let bestKw = '';
    for (const kw of item.keywords || []) {
      const normKw = normalizeForMatch(kw);
      if (!normKw) continue;
      const escaped = normKw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
      const m = regex.exec(normText);
      if (m) {
        const pos = m.index + (m[1] ? m[1].length : 0);
        if (bestPos === -1 || pos < bestPos) {
          bestPos = pos;
          bestKw = kw;
        }
      }
    }
    if (bestPos >= 0) {
      matches.push({ item, keyword: bestKw, pos: bestPos });
    }
  }

  // Sort chronologically by appearance inside the spoken line!
  matches.sort((a, b) => a.pos - b.pos);

  // Deduplicate conflicting categories gently so screen stays clean (max 1 atmosphere + 1 sky/ground)
  const picked: StoryEffectCue[] = [];
  let atmosphereCount = 0;

  for (const m of matches) {
    if (m.item.region === 'atmosphere' && atmosphereCount >= 1) continue;
    const startRatio = estimateTriggerStartRatio(text, m.keyword);
    const durationRatio = Math.min(1 - startRatio, Math.max(0.55, 0.92 - startRatio * 0.4));

    picked.push({
      id: m.item.id,
      trigger: m.keyword,
      startRatio,
      durationRatio: Number(durationRatio.toFixed(3)),
      intensity: 0.72,
      density: 0.62,
      region: m.item.region,
      sfx: m.item.sfx,
    });
    if (m.item.region === 'atmosphere') atmosphereCount++;
    if (picked.length >= maxCues) break;
  }

  return picked;
};

/**
 * Resolves the active, validated effect cues for a dialogue turn (or legacy chapter text).
 * Prefers AI-provided compact `fxCues` when valid, and seamlessly falls back to the
 * zero-token keyword detector if `fxCues` is absent or empty.
 */
export const resolveTurnEffectCues = (
  turnOrText: Pick<DialogueTurn, 'text' | 'fxCues'> | string | undefined,
  enabled: boolean = true
): StoryEffectCue[] => {
  if (!enabled || !turnOrText) return [];
  if (typeof turnOrText === 'string') {
    return detectKeywordEffectCues(turnOrText, MAX_SIMULTANEOUS_EFFECTS);
  }

  const aiCues = validateAndSanitizeEffectCues(turnOrText.fxCues, MAX_SIMULTANEOUS_EFFECTS);
  if (aiCues.length > 0) {
    // Re-anchor timing gently to actual trigger position inside spoken line if AI left default 0
    return aiCues.map((cue) => ({
      ...cue,
      startRatio:
        cue.startRatio <= 0.05
          ? estimateTriggerStartRatio(turnOrText.text, cue.trigger)
          : cue.startRatio,
    }));
  }

  return detectKeywordEffectCues(turnOrText.text, MAX_SIMULTANEOUS_EFFECTS);
};
