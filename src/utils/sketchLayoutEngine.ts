import { createWorker, OEM, PSM, type Block, type LoggerMessage } from 'tesseract.js';
import type {
  CatalogRoom,
  ParametricFloorLayout,
  RoomPlacement,
  RoomRotation,
} from '../types/autoLayout';
import {
  DEFAULT_MAIN_WALL_M,
  placeRoomInLayout,
  sharedWallThicknessM,
} from './wallMergeEngine';

export type SketchOcrLang = 'eng' | 'ara' | 'eng+ara';

export interface SketchPinPoint {
  id: string;
  roomId: string;
  /** Normalized image coordinate [0..1] from left edge. */
  normX: number;
  /** Normalized image coordinate [0..1] from top edge. */
  normY: number;
  source: 'ocr' | 'manual';
  labelText?: string;
  confidence?: number;
}

export interface AssembledRoomBox {
  room: CatalogRoom;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: RoomRotation;
}

export interface SketchAssemblyResult {
  boxes: AssembledRoomBox[];
  worldBounds: { x: number; y: number; w: number; h: number };
  /** Tight bounding box of placed pins in normalized [0..1] image coordinates for 1:1 underlay alignment. */
  pinNormBounds?: { minX: number; maxX: number; minY: number; maxY: number };
}

export interface SketchOcrProgress {
  statusText: string;
  progress: number; // 0..1
}

export interface SketchOcrResult {
  pins: SketchPinPoint[];
  rawTokensCount: number;
  unmatchedTokens: string[];
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Convert Arabic-Indic / Persian digits to standard ASCII digits.
 */
export function normalizeDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Normalize Arabic text for forgiving OCR fuzzy matching.
 */
function normalizeArabicText(input: string): string {
  return normalizeDigits(input)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // diacritics & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىي]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Build a local same-origin URL under ./tesseract/ so Tesseract.js never contacts external CDNs.
 */
function getLocalTesseractUrl(relativeFile: string): string {
  const base =
    typeof document !== 'undefined' && document.baseURI
      ? document.baseURI
      : typeof window !== 'undefined'
        ? window.location.href
        : 'http://localhost/';
  return new URL(`./tesseract/${relativeFile}`, base).href;
}

function getLocalTesseractDir(): string {
  return getLocalTesseractUrl('').replace(/\/$/, '');
}

/**
 * Preprocess a sketch photo on an offscreen canvas (resize, grayscale, contrast boost,
 * soft adaptive threshold) to drastically improve handwritten digit and Arabic label OCR.
 */
export async function preprocessSketchImage(
  imageSource: HTMLImageElement | HTMLCanvasElement | string
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  let img: HTMLImageElement | HTMLCanvasElement;
  if (typeof imageSource === 'string') {
    img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذّر قراءة صورة السكتش.'));
      el.src = imageSource;
    });
  } else {
    img = imageSource;
  }

  const natW =
    img instanceof HTMLImageElement ? img.naturalWidth || img.width || 1 : img.width || 1;
  const natH =
    img instanceof HTMLImageElement ? img.naturalHeight || img.height || 1 : img.height || 1;

  // Upscale tiny images slightly and downscale huge phone photos for fast offline OCR
  const maxDim = 1800;
  const minDim = 900;
  let scale = 1;
  const largest = Math.max(natW, natH);
  if (largest > maxDim) scale = maxDim / largest;
  else if (largest < minDim) scale = Math.min(2.2, minDim / largest);

  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { canvas, width: w, height: h };

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Compute grayscale + global luminance stats
  const gray = new Uint8Array(w * h);
  let sum = 0;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    gray[p] = g;
    sum += g;
  }
  const mean = sum / (w * h);

  // Soft contrast enhancement + gentle binarization biased to keep dark pen ink sharp
  const whitePoint = Math.min(250, Math.max(150, mean + 18));
  const blackPoint = Math.max(30, Math.min(125, mean - 68));
  const span = Math.max(1, whitePoint - blackPoint);

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const norm = (gray[p] - blackPoint) / span;
    const boosted = norm <= 0 ? 0 : norm >= 1 ? 255 : Math.round(norm * 255);
    // Keep soft anti-aliased edges while pushing paper background cleanly to pure white
    const out = boosted > 210 ? 255 : boosted < 120 ? 0 : boosted;
    d[i] = out;
    d[i + 1] = out;
    d[i + 2] = out;
    d[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
  return { canvas, width: w, height: h };
}

function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0;
    if (count > 0) {
      hits++;
      bigramsA.set(bg, count - 1);
    }
  }
  return (2 * hits) / (a.length + b.length - 2);
}

interface IndexedCatalogRoom {
  room: CatalogRoom;
  refNumber: number; // 1-based reference number
  normDisplay: string;
  normName: string;
  tokens: string[];
}

function buildCatalogIndex(catalog: CatalogRoom[]): IndexedCatalogRoom[] {
  return catalog.map((room, idx) => {
    const normDisplay = normalizeArabicText(room.displayName);
    const normName = normalizeArabicText(room.name);
    const tokens = Array.from(
      new Set(
        `${normDisplay} ${normName}`
          .split(' ')
          .filter((t) => t.length >= 2)
      )
    );
    return {
      room,
      refNumber: idx + 1,
      normDisplay,
      normName,
      tokens,
    };
  });
}

function matchTokenToRoom(
  rawText: string,
  indexed: IndexedCatalogRoom[],
  usedRoomIds: Set<string>
): { entry: IndexedCatalogRoom; score: number } | null {
  const cleanedDigits = normalizeDigits(rawText).trim();

  // 1. Direct numeric match (e.g. "1", "(2)", "3.", "#4")
  const numMatch = cleanedDigits.match(/^(?:[#(.\-]*\s*)(\d{1,3})(?:\s*[).\-:]*)$/);
  if (numMatch) {
    const num = Number.parseInt(numMatch[1], 10);
    if (Number.isFinite(num) && num >= 1) {
      const exact = indexed.find((e) => e.refNumber === num && !usedRoomIds.has(e.room.roomId));
      if (exact) return { entry: exact, score: 1.0 };
    }
  }

  // 2. Numeric prefix inside short OCR fragment (e.g., "1/", "1|", "2]")
  const shortNum = cleanedDigits.match(/(\d{1,2})/);
  if (shortNum && cleanedDigits.length <= 3) {
    const num = Number.parseInt(shortNum[1], 10);
    const exact = indexed.find((e) => e.refNumber === num && !usedRoomIds.has(e.room.roomId));
    if (exact) return { entry: exact, score: 0.9 };
  }

  // 3. Arabic / text fuzzy match
  const norm = normalizeArabicText(rawText);
  if (norm.length < 2) return null;

  let best: { entry: IndexedCatalogRoom; score: number } | null = null;
  for (const entry of indexed) {
    if (usedRoomIds.has(entry.room.roomId)) continue;
    let score = 0;

    if (entry.normDisplay === norm || entry.normName === norm) {
      score = 1.0;
    } else if (
      (entry.normDisplay.includes(norm) || norm.includes(entry.normDisplay)) &&
      Math.min(norm.length, entry.normDisplay.length) >= 3
    ) {
      score = 0.88;
    } else if (
      (entry.normName.includes(norm) || norm.includes(entry.normName)) &&
      Math.min(norm.length, entry.normName.length) >= 3
    ) {
      score = 0.85;
    } else {
      const simFull = Math.max(
        diceSimilarity(norm, entry.normDisplay),
        diceSimilarity(norm, entry.normName)
      );
      let simTok = 0;
      for (const tok of entry.tokens) {
        simTok = Math.max(simTok, diceSimilarity(norm, tok));
      }
      score = Math.max(simFull, simTok * 0.95);
    }

    if (score >= 0.62 && (!best || score > best.score)) {
      best = { entry, score };
    }
  }

  return best;
}

interface RawOcrCandidate {
  text: string;
  normX: number;
  normY: number;
  confidence: number;
}

function extractWordCandidates(blocks: Block[] | null, imgW: number, imgH: number): RawOcrCandidate[] {
  if (!blocks || blocks.length === 0) return [];
  const out: RawOcrCandidate[] = [];
  for (const block of blocks) {
    for (const para of block.paragraphs ?? []) {
      for (const line of para.lines ?? []) {
        const lineWords = line.words ?? [];
        for (const w of lineWords) {
          const text = (w.text ?? '').trim();
          if (!text) continue;
          const cx = (w.bbox.x0 + w.bbox.x1) / 2;
          const cy = (w.bbox.y0 + w.bbox.y1) / 2;
          out.push({
            text,
            normX: Math.min(0.98, Math.max(0.02, cx / Math.max(1, imgW))),
            normY: Math.min(0.98, Math.max(0.02, cy / Math.max(1, imgH))),
            confidence: Number.isFinite(w.confidence) ? w.confidence : 0,
          });
        }
        // Also try full line phrase for multi-word Arabic room names like "غرفة نوم"
        const lineText = (line.text ?? '').trim();
        if (lineWords.length >= 2 && lineText.length <= 28) {
          const cx = (line.bbox.x0 + line.bbox.x1) / 2;
          const cy = (line.bbox.y0 + line.bbox.y1) / 2;
          out.push({
            text: lineText,
            normX: Math.min(0.98, Math.max(0.02, cx / Math.max(1, imgW))),
            normY: Math.min(0.98, Math.max(0.02, cy / Math.max(1, imgH))),
            confidence: Number.isFinite(line.confidence) ? line.confidence : 0,
          });
        }
      }
    }
  }
  return out;
}

function translateOcrStatus(msg: LoggerMessage): string {
  const s = (msg.status || '').toLowerCase();
  if (s.includes('loading tesseract core')) return 'جاري تشغيل محرك القراءة المحلي...';
  if (s.includes('initializing tesseract')) return 'جاري تجهيز المحرك...';
  if (s.includes('loading language')) return 'جاري تحميل بيانات اللغة أوفلاين...';
  if (s.includes('initializing api')) return 'جاري تهيئة قارئ السكتش...';
  if (s.includes('recognizing text')) return 'جاري قراءة أرقام وأسماء الغرف...';
  return 'جاري تحليل صورة السكتش محلياً...';
}

/**
 * Run 100% offline Tesseract.js OCR on a sketch image using bundled local assets in ./tesseract/.
 */
export async function runLocalSketchOcr(
  imageSource: HTMLImageElement | HTMLCanvasElement | string,
  lang: SketchOcrLang,
  catalog: CatalogRoom[],
  onProgress?: (info: SketchOcrProgress) => void
): Promise<SketchOcrResult> {
  if (catalog.length === 0) {
    return { pins: [], rawTokensCount: 0, unmatchedTokens: [] };
  }

  onProgress?.({ statusText: 'جاري تحسين وضوح صورة السكتش...', progress: 0.08 });
  const { canvas, width, height } = await preprocessSketchImage(imageSource);

  const workerPath = getLocalTesseractUrl('worker.min.js');
  const corePath = getLocalTesseractUrl('tesseract-core-lstm.wasm.js');
  const langPath = getLocalTesseractDir();

  const worker = await createWorker(lang, OEM.LSTM_ONLY, {
    workerPath,
    corePath,
    langPath,
    workerBlobURL: false,
    gzip: true,
    cacheMethod: 'none',
    logger: (m) => {
      onProgress?.({
        statusText: translateOcrStatus(m),
        progress: Math.min(0.95, 0.12 + (m.progress || 0) * 0.8),
      });
    },
  });

  try {
    // Sparse text mode excels on hand-drawn floorplans with isolated labels inside boxes
    const params: Record<string, string> = {
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      preserve_interword_spaces: '0',
    };
    if (lang === 'eng') {
      // Numbers only gives dramatically higher accuracy for handwritten room numbers 1, 2, 3...
      params.tessedit_char_whitelist = '0123456789';
    }
    await worker.setParameters(params);

    const result = await worker.recognize(canvas, {}, { blocks: true, text: true });
    let candidates = extractWordCandidates(result.data.blocks, width, height);

    // Fallback pass with AUTO mode if sparse mode found very few tokens
    if (candidates.length < Math.min(2, catalog.length)) {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
      });
      const fallbackResult = await worker.recognize(canvas, {}, { blocks: true, text: true });
      const fallbackCandidates = extractWordCandidates(fallbackResult.data.blocks, width, height);
      if (fallbackCandidates.length > candidates.length) {
        candidates = fallbackCandidates;
      }
    }

    const indexed = buildCatalogIndex(catalog);
    const usedRoomIds = new Set<string>();
    const pins: SketchPinPoint[] = [];
    const unmatchedTokens: string[] = [];

    // Prioritize higher-confidence matches and exact numeric hits
    const scoredCandidates = candidates
      .filter((c) => c.confidence >= 25 || /^\d+$/.test(normalizeDigits(c.text).trim()))
      .sort((a, b) => b.confidence - a.confidence);

    // Two-pass matching: exact numbers & high-score full names first, then fuzzy matches
    const rankedMatches: Array<{
      candidate: RawOcrCandidate;
      entry: IndexedCatalogRoom;
      score: number;
    }> = [];

    for (const c of scoredCandidates) {
      const m = matchTokenToRoom(c.text, indexed, new Set());
      if (m) {
        rankedMatches.push({ candidate: c, entry: m.entry, score: m.score + (c.confidence / 100) * 0.25 });
      } else if (c.text.trim().length >= 1) {
        unmatchedTokens.push(c.text.trim());
      }
    }

    rankedMatches.sort((a, b) => b.score - a.score);

    for (const rm of rankedMatches) {
      if (usedRoomIds.has(rm.entry.room.roomId)) continue;
      // Avoid dropping two pins directly on top of each other from line vs word duplicate
      const tooClose = pins.some(
        (p) => Math.hypot(p.normX - rm.candidate.normX, p.normY - rm.candidate.normY) < 0.045
      );
      if (tooClose) continue;

      usedRoomIds.add(rm.entry.room.roomId);
      pins.push({
        id: `ocr-${rm.entry.room.roomId}-${Date.now().toString(36)}-${pins.length}`,
        roomId: rm.entry.room.roomId,
        normX: round3(rm.candidate.normX),
        normY: round3(rm.candidate.normY),
        source: 'ocr',
        labelText: rm.candidate.text,
        confidence: Math.round(rm.candidate.confidence),
      });
    }

    onProgress?.({ statusText: 'اكتملت القراءة المحلية.', progress: 1 });
    return {
      pins,
      rawTokensCount: candidates.length,
      unmatchedTokens: Array.from(new Set(unmatchedTokens)).slice(0, 8),
    };
  } finally {
    await worker.terminate().catch(() => undefined);
  }
}

function boxesOverlapWithGap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  minGap: number
): boolean {
  return (
    a.x < b.x + b.w + minGap - 1e-4 &&
    a.x + a.w + minGap - 1e-4 > b.x &&
    a.y < b.y + b.h + minGap - 1e-4 &&
    a.y + a.h + minGap - 1e-4 > b.y
  );
}

function isCorridorRoom(room: CatalogRoom): boolean {
  if (room.spaceType === 'corridor') return true;
  const text = `${room.name} ${room.displayName}`;
  if (/ممر|كوريدور|مجاز|رواق|دهليز|corridor|hallway|passage/i.test(text)) return true;
  const lo = Math.min(room.length, room.width);
  const hi = Math.max(room.length, room.width);
  return lo > 0 && hi / lo >= 2.1;
}

function finalizeAssembly(
  placed: AssembledRoomBox[],
  pinNormBounds: { minX: number; maxX: number; minY: number; maxY: number }
): SketchAssemblyResult {
  // Final strict overlap-free guard pass
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i];
        const b = placed[j];
        const gap = sharedWallThicknessM(a.room.isSubSpace, b.room.isSubSpace);
        if (boxesOverlapWithGap(a, b, gap)) {
          const pushRight = round3(a.x + a.w + gap - b.x);
          const pushDown = round3(a.y + a.h + gap - b.y);
          if (Math.abs(a.y - b.y) < Math.min(a.h, b.h) * 0.45 && pushRight > 0) {
            b.x = round3(b.x + pushRight);
          } else {
            b.y = round3(b.y + Math.max(pushDown, 0.1));
          }
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  // Normalize origin so top-left of clear rectangles starts at (0, 0)
  const originX = Math.min(...placed.map((b) => b.x));
  const originY = Math.min(...placed.map((b) => b.y));
  for (const b of placed) {
    b.x = round3(b.x - originX);
    b.y = round3(b.y - originY);
  }

  const maxRight = Math.max(...placed.map((b) => b.x + b.w));
  const maxBottom = Math.max(...placed.map((b) => b.y + b.h));

  return {
    boxes: placed,
    worldBounds: {
      x: round3(-DEFAULT_MAIN_WALL_M),
      y: round3(-DEFAULT_MAIN_WALL_M),
      w: round3(maxRight + DEFAULT_MAIN_WALL_M * 2),
      h: round3(maxBottom + DEFAULT_MAIN_WALL_M * 2),
    },
    pinNormBounds,
  };
}

/**
 * Convert normalized sketch coordinates (from local OCR or manual Tap-to-Place pins)
 * into clean, non-overlapping room placements preserving exact clear net dimensions
 * and exact shared wall thicknesses (0.15 m main / 0.10 m partition).
 *
 * Automatically detects vertical & horizontal central spine corridors (e.g. Left | ممر | Right
 * or Top | ممر | Bottom), rotates the corridor to match its axis, and normalizes pin coordinates
 * relative to their own tight bounding box so generous white margins never distort the layout.
 */
export function assembleRoomsFromPoints(
  points: SketchPinPoint[],
  catalog: CatalogRoom[],
  imageAspect?: number
): SketchAssemblyResult {
  const catalogById = new Map<string, CatalogRoom>();
  for (const c of catalog) catalogById.set(c.roomId, c);

  // Deduplicate by roomId (last pin wins if user re-assigned)
  const uniqueMap = new Map<string, { pin: SketchPinPoint; room: CatalogRoom }>();
  for (const p of points) {
    const room = catalogById.get(p.roomId);
    if (!room || !room.hasValidDims) continue;
    uniqueMap.set(room.roomId, { pin: p, room });
  }

  const items = Array.from(uniqueMap.values());
  if (items.length === 0) {
    return {
      boxes: [],
      worldBounds: { x: 0, y: 0, w: 6, h: 4 },
    };
  }

  const pinMinX = Math.min(...items.map((it) => it.pin.normX));
  const pinMaxX = Math.max(...items.map((it) => it.pin.normX));
  const pinMinY = Math.min(...items.map((it) => it.pin.normY));
  const pinMaxY = Math.max(...items.map((it) => it.pin.normY));
  const pinNormBounds = { minX: pinMinX, maxX: pinMaxX, minY: pinMinY, maxY: pinMaxY };

  if (items.length === 1) {
    const { room } = items[0];
    return finalizeAssembly(
      [
        {
          room,
          x: 0,
          y: 0,
          w: round3(room.length),
          h: round3(room.width),
          rotation: 0,
        },
      ],
      pinNormBounds
    );
  }

  // Normalize all pins onto their own tight [0..1] x [0..1] bounding box so white paper margins
  // around the drawn floorplan NEVER break row/column/corridor detection!
  const aspect =
    Number.isFinite(imageAspect) && (imageAspect ?? 0) > 0.1 ? (imageAspect as number) : 1;
  const rawSpanX = Math.max(0.02, pinMaxX - pinMinX);
  const rawSpanY = Math.max(0.02, pinMaxY - pinMinY);
  const bboxAspect = (rawSpanX * aspect) / rawSpanY;

  const uOf = (it: { pin: SketchPinPoint }) => (it.pin.normX - pinMinX) / rawSpanX;
  const vOf = (it: { pin: SketchPinPoint }) => (it.pin.normY - pinMinY) / rawSpanY;

  // --- PASS 1 & 2: Detect Central Spine Corridor (Vertical: Left|C|Right OR Horizontal: Top|C|Bottom) ---
  // Evaluate BOTH orientations and pick whichever has stronger physical aspect-adjusted clearance,
  // so symmetric 2x2+corridor plans never misclassify a horizontal corridor as vertical.
  const corridorItems = items.filter((it) => isCorridorRoom(it.room));
  interface CorridorCandidate {
    axis: 'vertical' | 'horizontal';
    score: number;
    cItem: { pin: SketchPinPoint; room: CatalogRoom };
    wingA: Array<{ pin: SketchPinPoint; room: CatalogRoom }>;
    wingB: Array<{ pin: SketchPinPoint; room: CatalogRoom }>;
    cu: number;
    cv: number;
  }
  const corridorCandidates: CorridorCandidate[] = [];

  for (const cItem of corridorItems) {
    const cu = uOf(cItem);
    const cv = vOf(cItem);

    // Candidate A: Vertical spine (LEFT column | CORRIDOR | RIGHT column)
    const left = items.filter((it) => it !== cItem && uOf(it) < cu - 0.16);
    const right = items.filter((it) => it !== cItem && uOf(it) > cu + 0.16);
    const midX = items.filter((it) => it !== cItem && Math.abs(uOf(it) - cu) <= 0.16);
    const hasVerticalWings = left.length >= 2 || right.length >= 2;
    const isSingleRowWithCorridor =
      left.length === 1 &&
      right.length === 1 &&
      Math.abs(vOf(left[0]) - vOf(right[0])) < 0.35 &&
      cItem.room.length > cItem.room.width;

    if (
      left.length > 0 &&
      right.length > 0 &&
      midX.length === 0 &&
      (hasVerticalWings || isSingleRowWithCorridor)
    ) {
      const leftMaxU = Math.max(...left.map((it) => uOf(it)));
      const rightMinU = Math.min(...right.map((it) => uOf(it)));
      const minClearU = Math.min(cu - leftMaxU, rightMinU - cu);
      const score = minClearU * rawSpanX * aspect + (isSingleRowWithCorridor && !hasVerticalWings ? 0.5 : 0);
      corridorCandidates.push({
        axis: 'vertical',
        score,
        cItem,
        wingA: left,
        wingB: right,
        cu,
        cv,
      });
    }

    // Candidate B: Horizontal spine (TOP row | CORRIDOR | BOTTOM row)
    const top = items.filter((it) => it !== cItem && vOf(it) < cv - 0.16);
    const bottom = items.filter((it) => it !== cItem && vOf(it) > cv + 0.16);
    const midY = items.filter((it) => it !== cItem && Math.abs(vOf(it) - cv) <= 0.16);
    const hasHorizWings = top.length >= 2 || bottom.length >= 2;

    if (top.length > 0 && bottom.length > 0 && midY.length === 0 && hasHorizWings) {
      const topMaxV = Math.max(...top.map((it) => vOf(it)));
      const botMinV = Math.min(...bottom.map((it) => vOf(it)));
      const minClearV = Math.min(cv - topMaxV, botMinV - cv);
      const score = minClearV * rawSpanY;
      corridorCandidates.push({
        axis: 'horizontal',
        score,
        cItem,
        wingA: top,
        wingB: bottom,
        cu,
        cv,
      });
    }
  }

  if (corridorCandidates.length > 0) {
    corridorCandidates.sort((a, b) => b.score - a.score);
    const best = corridorCandidates[0];
    const { cItem, cu, cv } = best;

    if (best.axis === 'vertical') {
      const leftSorted = [...best.wingA].sort((a, b) => vOf(a) - vOf(b));
      const rightSorted = [...best.wingB].sort((a, b) => vOf(a) - vOf(b));

      // Orient corridor vertically: narrow width along X, long length along Y
      const cRot: RoomRotation = cItem.room.length > cItem.room.width ? 90 : 0;
      const cw = round3(Math.min(cItem.room.length, cItem.room.width));
      const ch = round3(Math.max(cItem.room.length, cItem.room.width));

      const leftMaxW = Math.max(...leftSorted.map((it) => it.room.length));
      const placed: AssembledRoomBox[] = [];

      // Stack LEFT column top-to-bottom, right-aligned flush against the corridor's left wall
      let ly = 0;
      const leftBoxes: AssembledRoomBox[] = [];
      for (let i = 0; i < leftSorted.length; i++) {
        const r = leftSorted[i].room;
        if (i > 0) {
          ly = round3(ly + sharedWallThicknessM(leftSorted[i - 1].room.isSubSpace, r.isSubSpace));
        }
        const bw = round3(r.length);
        const bh = round3(r.width);
        const bx = round3(leftMaxW - bw);
        leftBoxes.push({ room: r, x: bx, y: ly, w: bw, h: bh, rotation: 0 });
        ly = round3(ly + bh);
      }

      // Compute vertical corridor X flush to the right of left column
      const gapLC = Math.max(
        ...leftSorted.map((it) => sharedWallThicknessM(it.room.isSubSpace, cItem.room.isSubSpace))
      );
      const cx = round3(leftMaxW + gapLC);

      // Stack RIGHT column top-to-bottom, left-aligned flush against the corridor's right wall
      const gapCR = Math.max(
        ...rightSorted.map((it) => sharedWallThicknessM(cItem.room.isSubSpace, it.room.isSubSpace))
      );
      const rx = round3(cx + cw + gapCR);
      let ry = 0;
      const rightBoxes: AssembledRoomBox[] = [];
      for (let i = 0; i < rightSorted.length; i++) {
        const r = rightSorted[i].room;
        if (i > 0) {
          ry = round3(ry + sharedWallThicknessM(rightSorted[i - 1].room.isSubSpace, r.isSubSpace));
        }
        const bw = round3(r.length);
        const bh = round3(r.width);
        rightBoxes.push({ room: r, x: rx, y: ry, w: bw, h: bh, rotation: 0 });
        ry = round3(ry + bh);
      }

      // Align corridor vertically with the wings (bottom-flush when pin sits toward bottom entrance)
      const maxWingH = Math.max(ly, ry);
      let cy = 0;
      if (ch < maxWingH - 0.1 && cv > 0.68) {
        cy = round3(maxWingH - ch);
      }

      placed.push(...leftBoxes);
      placed.push({ room: cItem.room, x: cx, y: cy, w: cw, h: ch, rotation: cRot });
      placed.push(...rightBoxes);

      return finalizeAssembly(placed, pinNormBounds);
    }

    // best.axis === 'horizontal'
    const topSorted = [...best.wingA].sort((a, b) => uOf(a) - uOf(b));
    const bottomSorted = [...best.wingB].sort((a, b) => uOf(a) - uOf(b));

    // Orient corridor horizontally: long length along X, narrow width along Y
    const cRot: RoomRotation = cItem.room.width > cItem.room.length ? 90 : 0;
    const cw = round3(Math.max(cItem.room.length, cItem.room.width));
    const ch = round3(Math.min(cItem.room.length, cItem.room.width));

    const topMaxH = Math.max(...topSorted.map((it) => it.room.width));
    const placed: AssembledRoomBox[] = [];

    // TOP row left-to-right, bottom-aligned flush against top wall of corridor
    let tx = 0;
    const topBoxes: AssembledRoomBox[] = [];
    for (let i = 0; i < topSorted.length; i++) {
      const r = topSorted[i].room;
      if (i > 0) {
        tx = round3(tx + sharedWallThicknessM(topSorted[i - 1].room.isSubSpace, r.isSubSpace));
      }
      const bw = round3(r.length);
      const bh = round3(r.width);
      topBoxes.push({ room: r, x: tx, y: round3(topMaxH - bh), w: bw, h: bh, rotation: 0 });
      tx = round3(tx + bw);
    }

    const gapTC = Math.max(
      ...topSorted.map((it) => sharedWallThicknessM(it.room.isSubSpace, cItem.room.isSubSpace))
    );
    const cy = round3(topMaxH + gapTC);

    const gapCB = Math.max(
      ...bottomSorted.map((it) => sharedWallThicknessM(cItem.room.isSubSpace, it.room.isSubSpace))
    );
    const by = round3(cy + ch + gapCB);
    let bx = 0;
    const bottomBoxes: AssembledRoomBox[] = [];
    for (let i = 0; i < bottomSorted.length; i++) {
      const r = bottomSorted[i].room;
      if (i > 0) {
        bx = round3(bx + sharedWallThicknessM(bottomSorted[i - 1].room.isSubSpace, r.isSubSpace));
      }
      const bw = round3(r.length);
      const bh = round3(r.width);
      bottomBoxes.push({ room: r, x: bx, y: by, w: bw, h: bh, rotation: 0 });
      bx = round3(bx + bw);
    }

    const maxWingW = Math.max(tx, bx);
    let cx = 0;
    if (cw < maxWingW - 0.1 && cu > 0.68) {
      cx = round3(maxWingW - cw);
    }

    placed.push(...topBoxes);
    placed.push({ room: cItem.room, x: cx, y: cy, w: cw, h: ch, rotation: cRot });
    placed.push(...bottomBoxes);

    return finalizeAssembly(placed, pinNormBounds);
  }

  // --- PASS 3: General Multi-Room Plan (using tight [0..1] bbox coordinates!) ---
  const sortedByV = [...items].sort((a, b) => vOf(a) - vOf(b));
  const rowThreshold = 0.28;
  const forceSingleRow = bboxAspect > 2.8 && items.length <= 4 && rawSpanY < rawSpanX * aspect * 0.25;

  const rows: Array<Array<{ pin: SketchPinPoint; room: CatalogRoom }>> = [];
  if (forceSingleRow) {
    rows.push(sortedByV);
  } else {
    let currentRow: Array<{ pin: SketchPinPoint; room: CatalogRoom }> = [sortedByV[0]];
    let currentRowMeanV = vOf(sortedByV[0]);

    for (let i = 1; i < sortedByV.length; i++) {
      const it = sortedByV[i];
      const dv = Math.abs(vOf(it) - currentRowMeanV);
      const minDu = Math.min(...currentRow.map((r) => Math.abs(uOf(it) - uOf(r))));
      const stackedVertically = dv > 0.2 && minDu < dv * 0.9;

      if (!stackedVertically && dv <= rowThreshold) {
        currentRow.push(it);
        currentRowMeanV =
          currentRow.reduce((acc, r) => acc + vOf(r), 0) / currentRow.length;
      } else {
        rows.push(currentRow);
        currentRow = [it];
        currentRowMeanV = vOf(it);
      }
    }
    rows.push(currentRow);
  }

  for (const row of rows) {
    row.sort((a, b) => uOf(a) - uOf(b));
  }

  const rowWidths = rows.map((row) => {
    let total = 0;
    for (let i = 0; i < row.length; i++) {
      total += row[i].room.length;
      if (i > 0) total += sharedWallThicknessM(row[i - 1].room.isSubSpace, row[i].room.isSubSpace);
    }
    return total;
  });
  const widestRowW = Math.max(...rowWidths, 1);

  const placed: AssembledRoomBox[] = [];
  const uByRoomId = new Map<string, number>();
  for (const it of items) uByRoomId.set(it.room.roomId, uOf(it));

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const row = rows[rIdx];
    const rowW = rowWidths[rIdx];

    let startX = 0;
    if (rows.length > 1 && placed.length > 0 && rowW < widestRowW - 0.1) {
      if (rawSpanX * aspect < rawSpanY * 0.32) {
        startX = 0;
      } else {
        const anchorU = uOf(row[0]);
        let bestPrev: AssembledRoomBox | null = null;
        let bestDu = Infinity;
        for (const prev of placed) {
          const pu = uByRoomId.get(prev.room.roomId);
          if (pu === undefined) continue;
          const d = Math.abs(pu - anchorU);
          if (d < bestDu) {
            bestDu = d;
            bestPrev = prev;
          }
        }
        if (bestPrev && bestDu < 0.28) {
          startX = bestPrev.x;
        } else {
          const rowCenterU = row.reduce((acc, it) => acc + uOf(it), 0) / row.length;
          startX = Math.max(0, Math.min(widestRowW - rowW, rowCenterU * widestRowW - rowW / 2));
        }

        for (const prev of placed) {
          if (Math.abs(startX - prev.x) < 0.65) {
            startX = prev.x;
            break;
          }
          if (Math.abs(startX + rowW - (prev.x + prev.w)) < 0.65) {
            startX = prev.x + prev.w - rowW;
            break;
          }
        }
      }
    }

    const rowBoxes: AssembledRoomBox[] = [];
    let cursorX = round3(startX);
    for (let i = 0; i < row.length; i++) {
      const { room } = row[i];
      if (i > 0) {
        const prevRoom = row[i - 1].room;
        cursorX = round3(cursorX + sharedWallThicknessM(prevRoom.isSubSpace, room.isSubSpace));
      }
      rowBoxes.push({
        room,
        x: cursorX,
        y: 0,
        w: round3(room.length),
        h: round3(room.width),
        rotation: 0,
      });
      cursorX = round3(cursorX + room.length);
    }

    if (rIdx === 0) {
      for (const b of rowBoxes) b.y = 0;
    } else {
      let rowTargetY = 0;
      const candidateYs: number[] = [];
      for (const b of rowBoxes) {
        let bestYForBox = 0;
        let touched = false;
        for (const p of placed) {
          const horizOverlap =
            Math.min(b.x + b.w, p.x + p.w) - Math.max(b.x, p.x) > -0.15;
          if (!horizOverlap) continue;
          const gap = sharedWallThicknessM(p.room.isSubSpace, b.room.isSubSpace);
          const cand = round3(p.y + p.h + gap);
          if (!touched || cand > bestYForBox) {
            bestYForBox = cand;
            touched = true;
          }
        }
        if (touched) candidateYs.push(bestYForBox);
      }

      if (candidateYs.length > 0) {
        rowTargetY = Math.max(...candidateYs);
      } else {
        const maxBottom = Math.max(...placed.map((p) => p.y + p.h));
        rowTargetY = round3(maxBottom + DEFAULT_MAIN_WALL_M);
      }

      for (const b of rowBoxes) {
        let ownY = rowTargetY;
        let maxOverlapBottom: number | null = null;
        for (const p of placed) {
          const horizOverlap =
            Math.min(b.x + b.w, p.x + p.w) - Math.max(b.x, p.x) > -0.05;
          if (!horizOverlap) continue;
          const gap = sharedWallThicknessM(p.room.isSubSpace, b.room.isSubSpace);
          const cand = round3(p.y + p.h + gap);
          if (maxOverlapBottom === null || cand > maxOverlapBottom) maxOverlapBottom = cand;
        }
        if (maxOverlapBottom !== null && Math.abs(maxOverlapBottom - rowTargetY) <= 0.35) {
          ownY = rowTargetY;
        } else if (maxOverlapBottom !== null) {
          ownY = maxOverlapBottom;
        }
        b.y = round3(ownY);
      }
    }

    placed.push(...rowBoxes);
  }

  // Magnetic edge-alignment pass: snap nearly-aligned X edges without creating overlaps
  for (let i = 1; i < placed.length; i++) {
    const cur = placed[i];
    let bestSnapX: number | null = null;
    let bestDist = 0.38;
    for (let j = 0; j < placed.length; j++) {
      if (i === j) continue;
      const other = placed[j];
      const candidates = [other.x, other.x + other.w - cur.w];
      for (const cand of candidates) {
        const dist = Math.abs(cand - cur.x);
        if (dist > 0.005 && dist < bestDist) {
          const trial = { ...cur, x: cand };
          const collides = placed.some(
            (p, k) =>
              k !== i &&
              boxesOverlapWithGap(trial, p, sharedWallThicknessM(cur.room.isSubSpace, p.room.isSubSpace))
          );
          if (!collides) {
            bestDist = dist;
            bestSnapX = round3(cand);
          }
        }
      }
    }
    if (bestSnapX !== null) {
      cur.x = bestSnapX;
    }
  }

  return finalizeAssembly(placed, pinNormBounds);
}

/**
 * Commit assembled sketch boxes into a ParametricFloorLayout using the app's native
 * placeRoomInLayout helper so wall rules, openings, clear net areas, and reverse sync
 * remain 100% consistent with the rest of the CAD engine.
 */
export function applySketchAssemblyToLayout(
  baseLayout: ParametricFloorLayout,
  boxes: AssembledRoomBox[]
): ParametricFloorLayout {
  let nextLayout: ParametricFloorLayout = {
    ...baseLayout,
    roomPlacements: [] as RoomPlacement[],
    openingPlacements: [],
    wallOverrides: {},
    updatedAt: new Date().toISOString(),
  };

  const existingBoxes: Array<{ roomId: string; x: number; y: number; w: number; h: number }> = [];
  for (const b of boxes) {
    nextLayout = placeRoomInLayout(nextLayout, b.room, b.x, b.y, b.rotation, existingBoxes);
    existingBoxes.push({
      roomId: b.room.roomId,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
    });
  }

  return nextLayout;
}
