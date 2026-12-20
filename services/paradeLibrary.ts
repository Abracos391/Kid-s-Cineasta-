/**
 * Extensible 3D Parade Vehicle Library Loader & Sprite Cleaner — Cineasta Kids
 *
 * Reads `/assets/parade/library.json` (with built-in fallback to the 25 bundled assets so
 * even offline/test imports always have the catalog ready) and cleanly strips solid white
 * backdrops + soft studio ground shadows from each vehicle sprite via border flood-fill.
 *
 * Adding new assets (#26..#50+):
 *   1. Drop the white-background PNG/JPG (facing RIGHT) into `/public/assets/parade/`.
 *   2. Add one entry to `/public/assets/parade/library.json`.
 *   Zero engine code changes required!
 */

import rawCatalog from '../public/assets/parade/library.json';

export type ParadeTrailStyle = 'sparkles' | 'smoke' | 'hearts' | 'rainbow' | 'tech' | 'flame';

export interface ParadeLibraryItem {
  id: string;
  file: string;
  label: string;
  categories: string[];
  /** Target horizontal width relative to character height (e.g. 0.96 = 96% of charHeight). */
  footprintRatio: number;
  /** Normalized X anchor (0..1 from left of trimmed sprite) where character feet/hips rest. */
  mountX: number;
  /** Normalized Y anchor (0..1 from top of trimmed sprite) where character feet/hips rest. */
  mountY: number;
  /** True for flying/hovering transports (smooth floating motion instead of wheel bob). */
  hover: boolean;
  accentColor: string;
  trailStyle: ParadeTrailStyle;
}

export interface CleanedVehicleSprite {
  id: string;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  aspectRatio: number;
}

const DEFAULT_ITEMS: ParadeLibraryItem[] = (rawCatalog as { items: ParadeLibraryItem[] }).items || [];

let runtimeItems: ParadeLibraryItem[] = [...DEFAULT_ITEMS];
let catalogLoaded = false;
let catalogLoadPromise: Promise<ParadeLibraryItem[]> | null = null;

const cleanedSpriteCache = new Map<string, CleanedVehicleSprite>();
const spriteLoadPromises = new Map<string, Promise<CleanedVehicleSprite | null>>();

/** Returns all currently registered 3D parade library entries synchronously. */
export const getParadeLibraryItems = (): ParadeLibraryItem[] => runtimeItems;

/** Looks up a library entry by ID (returns undefined if legacy procedural ID like 'livro_magico'). */
export const getParadeLibraryItem = (id: string): ParadeLibraryItem | undefined =>
  runtimeItems.find((item) => item.id === id);

/** Public URL for a library sprite file. */
export const getParadeAssetUrl = (file: string): string => `/assets/parade/${file}`;

/**
 * Refreshes the runtime catalog from `/assets/parade/library.json` so adding new files
 * dynamically in public/ works without modifying any TypeScript code.
 */
export const loadParadeLibraryCatalog = async (): Promise<ParadeLibraryItem[]> => {
  if (catalogLoaded) return runtimeItems;
  if (catalogLoadPromise) return catalogLoadPromise;

  catalogLoadPromise = (async () => {
    try {
      if (typeof fetch !== 'function') {
        catalogLoaded = true;
        return runtimeItems;
      }
      const res = await fetch('/assets/parade/library.json', { cache: 'no-store' });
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

  return catalogLoadPromise;
};

const colorDist = (r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number => {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
};

/**
 * Strips pure white background + soft neutral studio ground shadows from a 3D vehicle sprite
 * using border flood-fill (preserving interior whites like the lunar rover, cloud, or roller skate!)
 * and trims empty margins tightly so wheels sit flush on the parade baseline.
 */
export const cleanVehicleImageToSprite = (
  id: string,
  img: HTMLImageElement
): CleanedVehicleSprite | null => {
  if (cleanedSpriteCache.has(id)) return cleanedSpriteCache.get(id)!;

  const rawW = img.naturalWidth || img.width || 0;
  const rawH = img.naturalHeight || img.height || 0;
  if (!rawW || !rawH) return null;

  const maxSide = 768; // crisp on 1080p/720p while fast to process once & cache
  const scale = Math.min(1, maxSide / Math.max(rawW, rawH));
  const w = Math.max(1, Math.round(rawW * scale));
  const h = Math.max(1, Math.round(rawH * scale));

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const ctx = work.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, w, h);

  let imgData: ImageData;
  try {
    imgData = ctx.getImageData(0, 0, w, h);
  } catch {
    return null;
  }

  const data = imgData.data;

  // Detect if PNG already carries real alpha transparency
  let preTransparent = 0;
  const step = Math.max(1, Math.floor((w * h) / 4096));
  let sampled = 0;
  for (let p = 0; p < w * h; p += step) {
    if (data[p * 4 + 3] < 40) preTransparent++;
    sampled++;
  }
  const hasNativeAlpha = preTransparent > sampled * 0.08;

  if (!hasNativeAlpha) {
    const visited = new Uint8Array(w * h);
    const removed = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;

    // Border flood-fill tuned specifically for white studio product renders with soft drop shadows
    const isBackdropPixel = (p: number): boolean => {
      const i = p * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < 28) return true;

      const bright = (r + g + b) / 3;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);

      // Pure / near-white backdrop
      if (bright >= 238 && sat <= 18) return true;

      // Soft studio floor shadow / hover glow near bottom band (neutral gray or very pale pastel tint)
      const y = (p - (p % w)) / w;
      if (y > h * 0.72 && bright >= 198 && sat <= 24) return true;
      if (y > h * 0.76 && bright >= 216 && sat <= 46) return true;

      // Tight off-white anti-alias edge tolerance
      if (bright >= 228 && sat <= 14) return true;
      return false;
    };

    const push = (x: number, y: number) => {
      if (x < 0 || x >= w || y < 0 || y >= h) return;
      const p = y * w + x;
      if (visited[p]) return;
      visited[p] = 1;
      if (isBackdropPixel(p)) {
        removed[p] = 1;
        queue[tail++] = p;
      }
    };

    for (let x = 0; x < w; x++) {
      push(x, 0);
      push(x, h - 1);
    }
    for (let y = 1; y < h - 1; y++) {
      push(0, y);
      push(w - 1, y);
    }

    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      const y = (p - x) / w;
      push(x - 1, y);
      push(x + 1, y);
      push(x, y - 1);
      push(x, y + 1);
    }

    // Apply removal
    for (let p = 0; p < w * h; p++) {
      if (removed[p]) {
        data[p * 4 + 3] = 0;
      }
    }

    // Clean 1px soft halo fringe along borders touching removed white pixels
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        if (removed[p]) continue;
        const touchesRemoved =
          removed[p - 1] || removed[p + 1] || removed[p - w] || removed[p + w];
        if (!touchesRemoved) continue;
        const i = p * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const distWhite = colorDist(r, g, b, 255, 255, 255);
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        if (distWhite < 90 && sat < 24) {
          const factor = Math.max(0.15, Math.min(1, (distWhite - 20) / 70));
          data[i + 3] = Math.round(data[i + 3] * factor);
        }
      }
    }

    // Fade faint disconnected floor shadow islands far below main object edges
    ctx.putImageData(imgData, 0, 0);
  }

  // Tight bounding-box auto-trim (ignoring nearly-invisible shadow specks alpha <= 36)
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let found = false;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 38) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }

  if (!found) return null;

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
  if (!tCtx) return null;
  tCtx.drawImage(work, cx0, cy0, tw, th, 0, 0, tw, th);

  const sprite: CleanedVehicleSprite = {
    id,
    canvas: trimmed,
    width: tw,
    height: th,
    aspectRatio: tw / th,
  };
  cleanedSpriteCache.set(id, sprite);
  return sprite;
};

/** Returns a cached cleaned sprite synchronously (for smooth 30/60fps Canvas frames). */
export const getCachedVehicleSprite = (id: string): CleanedVehicleSprite | null =>
  cleanedSpriteCache.get(id) || null;

/** Preloads & cleans a single 3D parade vehicle sprite (idempotent, cached). */
export const preloadParadeVehicleSprite = (id: string): Promise<CleanedVehicleSprite | null> => {
  if (cleanedSpriteCache.has(id)) return Promise.resolve(cleanedSpriteCache.get(id)!);
  if (spriteLoadPromises.has(id)) return spriteLoadPromises.get(id)!;

  const item = getParadeLibraryItem(id);
  if (!item || typeof Image === 'undefined') return Promise.resolve(null);

  const promise = new Promise<CleanedVehicleSprite | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const sprite = cleanVehicleImageToSprite(id, img);
      resolve(sprite);
    };
    img.onerror = () => resolve(null);
    img.src = getParadeAssetUrl(item.file);
  });

  spriteLoadPromises.set(id, promise);
  return promise;
};

/** Preloads all sprites needed by a set of vehicle IDs (or the entire library). */
export const preloadParadeVehicleSprites = async (ids?: string[]): Promise<void> => {
  await loadParadeLibraryCatalog();
  const targetIds = ids && ids.length > 0 ? Array.from(new Set(ids)) : runtimeItems.map((i) => i.id);
  await Promise.all(targetIds.map((id) => preloadParadeVehicleSprite(id)));
};
