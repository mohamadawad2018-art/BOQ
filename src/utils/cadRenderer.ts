import type { Floor } from '../types/boq';
import {
  resolveOpeningStyle,
  type CadColumn,
  type CadDoorStyle,
  type CadFloorPlan,
  type CadOpening,
  type CadPoint,
  type CadWall,
  type CadWindowStyle,
} from '../types/cad';
import {
  computePlanBounds,
  createEmptyCadFloorPlan,
  formatFloorMatchLabel,
  getColumnCorners,
  getFloorHeight,
  getWallOpeningSegments,
  wallLength,
  type SnapResult,
} from './cadGeometry';
import { downloadBlobOffline, sanitizeDownloadFilename } from './mobileDownload';

export interface CadViewport {
  /** World origin offset in screen CSS pixels */
  offsetX: number;
  offsetY: number;
  /** Zoom scale: CSS pixels per 1 meter */
  zoom: number;
}

export type CadSelection =
  | { kind: 'wall'; id: string }
  | { kind: 'column'; id: string }
  | { kind: 'opening'; wallId: string; id: string }
  | { kind: 'room'; id: string }
  | { kind: 'dimension'; id: string }
  | { kind: 'sketch'; id: string }
  | { kind: 'rect'; id: string }
  | { kind: 'circle'; id: string }
  | null;

export interface CadDraftOverlay {
  kind: 'wall' | 'dimension' | 'sketch' | 'rect' | 'circle';
  start: CadPoint;
  end: CadPoint;
  thickness?: number;
  filled?: boolean;
  color: string;
  lineWeight: number;
}

export interface CadOpeningPreview {
  wall: CadWall;
  opening: CadOpening;
  distStart: number;
  distEnd: number;
}

export interface CadRenderOptions {
  theme: 'dark' | 'light';
  showGrid?: boolean;
  selection?: CadSelection;
  eraseHover?: CadSelection;
  openingPreview?: CadOpeningPreview | null;
  chainAnchor?: CadPoint | null;
  eraserCursor?: { x: number; y: number; radiusPx: number } | null;
  draft?: CadDraftOverlay | null;
  snap?: SnapResult | null;
}

export function worldToScreen(pt: CadPoint, vp: CadViewport): { x: number; y: number } {
  return {
    x: vp.offsetX + pt.x * vp.zoom,
    y: vp.offsetY - pt.y * vp.zoom, // Y-up in world coords
  };
}

export function screenToWorld(sx: number, sy: number, vp: CadViewport): CadPoint {
  return {
    x: (sx - vp.offsetX) / vp.zoom,
    y: (vp.offsetY - sy) / vp.zoom,
  };
}

export function fitViewportToPlan(
  plan: CadFloorPlan,
  width: number,
  height: number,
  paddingPx = 72
): CadViewport {
  const safeW = Math.max(200, width);
  const safeH = Math.max(200, height);
  const bounds = computePlanBounds(plan);
  if (!bounds) {
    return { offsetX: safeW / 2, offsetY: safeH / 2, zoom: 56 };
  }
  const spanX = Math.max(1.5, bounds.maxX - bounds.minX);
  const spanY = Math.max(1.5, bounds.maxY - bounds.minY);
  const zoomX = (safeW - paddingPx * 2) / spanX;
  const zoomY = (safeH - paddingPx * 2) / spanY;
  const zoom = Math.max(16, Math.min(180, Math.min(zoomX, zoomY)));
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return {
    offsetX: safeW / 2 - cx * zoom,
    offsetY: safeH / 2 + cy * zoom,
    zoom,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function hexWithAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawShortArcScreen(
  ctx: CanvasRenderingContext2D,
  hingeS: { x: number; y: number },
  latchS: { x: number; y: number },
  tipS: { x: number; y: number },
  lineWidth: number
) {
  const rPx = Math.hypot(latchS.x - hingeS.x, latchS.y - hingeS.y);
  if (rPx < 1) return;
  const a1 = Math.atan2(latchS.y - hingeS.y, latchS.x - hingeS.x);
  const a2 = Math.atan2(tipS.y - hingeS.y, tipS.x - hingeS.x);
  let delta = a2 - a1;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.arc(hingeS.x, hingeS.y, rPx, a1, a2, delta < 0);
  ctx.stroke();
  ctx.restore();
}

function drawOpeningSymbol(
  ctx: CanvasRenderingContext2D,
  p1: CadPoint,
  p2: CadPoint,
  ux: number,
  uy: number,
  nx: number,
  ny: number,
  ht: number,
  op: CadOpening,
  vp: CadViewport,
  theme: 'dark' | 'light',
  state: { selected: boolean; eraseHover: boolean; ghost: boolean }
) {
  const openW = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (openW < 0.04) return;

  const pt = (alongFrac: number, normalOff: number) =>
    worldToScreen(
      {
        x: p1.x + ux * (openW * alongFrac) + nx * normalOff,
        y: p1.y + uy * (openW * alongFrac) + ny * normalOff,
      },
      vp
    );

  const ptM = (alongM: number, normalOff: number) =>
    worldToScreen(
      {
        x: p1.x + ux * alongM + nx * normalOff,
        y: p1.y + uy * alongM + ny * normalOff,
      },
      vp
    );

  const line = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };

  const drawTinyArrow = (
    from: { x: number; y: number },
    to: { x: number; y: number },
    headPx = 4
  ) => {
    const ang = Math.atan2(to.y - from.y, to.x - from.x);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - headPx * Math.cos(ang - 0.55), to.y - headPx * Math.sin(ang - 0.55));
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - headPx * Math.cos(ang + 0.55), to.y - headPx * Math.sin(ang + 0.55));
    ctx.stroke();
  };

  const o1 = pt(0, ht);
  const o2 = pt(1, ht);
  const o3 = pt(1, -ht);
  const o4 = pt(0, -ht);

  ctx.save();
  if (state.ghost) ctx.globalAlpha = 0.85;

  // Clear wall slot behind opening
  ctx.beginPath();
  ctx.moveTo(o1.x, o1.y);
  ctx.lineTo(o2.x, o2.y);
  ctx.lineTo(o3.x, o3.y);
  ctx.lineTo(o4.x, o4.y);
  ctx.closePath();
  ctx.fillStyle = state.eraseHover
    ? 'rgba(239, 68, 68, 0.25)'
    : state.ghost
      ? 'rgba(11, 15, 25, 0.78)'
      : theme === 'dark'
        ? '#0b0f19'
        : '#ffffff';
  ctx.fill();

  const emphasized = state.selected || state.eraseHover;
  const swing = op.swingDir === -1 ? -1 : 1;
  const hingeStart = op.hingeSide !== -1;

  if (op.kind === 'window') {
    const style = resolveOpeningStyle(op) as CadWindowStyle;
    const winColor = state.eraseHover
      ? '#ef4444'
      : state.selected
        ? '#22d3ee'
        : theme === 'dark'
          ? '#38bdf8'
          : '#0284c7';
    ctx.strokeStyle = winColor;

    if (style === 'bay') {
      const proj = Math.min(0.45, Math.max(0.18, openW * 0.24)) * swing;
      const base = ht * 0.65 * swing;
      const inner = base - 0.05 * swing;
      const b0 = pt(0, -ht * swing);
      const b1 = pt(1, -ht * swing);
      const f0 = pt(0, base);
      const f1 = pt(0.22, base + proj);
      const f2 = pt(0.78, base + proj);
      const f3 = pt(1, base);
      const i0 = pt(0.06, inner);
      const i1 = pt(0.25, inner + proj * 0.82);
      const i2 = pt(0.75, inner + proj * 0.82);
      const i3 = pt(0.94, inner);

      ctx.fillStyle = state.eraseHover
        ? 'rgba(239, 68, 68, 0.16)'
        : hexWithAlpha(winColor, theme === 'dark' ? 0.1 : 0.12);
      ctx.beginPath();
      ctx.moveTo(f0.x, f0.y);
      ctx.lineTo(f1.x, f1.y);
      ctx.lineTo(f2.x, f2.y);
      ctx.lineTo(f3.x, f3.y);
      ctx.closePath();
      ctx.fill();

      ctx.lineWidth = emphasized ? 2.4 : 1.6;
      ctx.beginPath();
      ctx.moveTo(o1.x, o1.y);
      ctx.lineTo(o4.x, o4.y);
      ctx.moveTo(o2.x, o2.y);
      ctx.lineTo(o3.x, o3.y);
      ctx.moveTo(b0.x, b0.y);
      ctx.lineTo(b1.x, b1.y);
      ctx.moveTo(f0.x, f0.y);
      ctx.lineTo(f1.x, f1.y);
      ctx.lineTo(f2.x, f2.y);
      ctx.lineTo(f3.x, f3.y);
      ctx.stroke();

      ctx.lineWidth = emphasized ? 1.8 : 1.15;
      ctx.beginPath();
      ctx.moveTo(i0.x, i0.y);
      ctx.lineTo(i1.x, i1.y);
      ctx.lineTo(i2.x, i2.y);
      ctx.lineTo(i3.x, i3.y);
      ctx.stroke();
    } else {
      // Standard outer window frame
      ctx.lineWidth = emphasized ? 2.4 : 1.5;
      ctx.beginPath();
      ctx.moveTo(o1.x, o1.y);
      ctx.lineTo(o2.x, o2.y);
      ctx.moveTo(o4.x, o4.y);
      ctx.lineTo(o3.x, o3.y);
      ctx.moveTo(o1.x, o1.y);
      ctx.lineTo(o4.x, o4.y);
      ctx.moveTo(o2.x, o2.y);
      ctx.lineTo(o3.x, o3.y);
      ctx.stroke();

      if (style === 'sliding') {
        ctx.lineWidth = emphasized ? 2.6 : 2.0;
        line(pt(0.02, ht * 0.28), pt(0.56, ht * 0.28));
        line(pt(0.44, -ht * 0.28), pt(0.98, -ht * 0.28));
        if (openW * vp.zoom >= 34) {
          ctx.lineWidth = 1.1;
          drawTinyArrow(pt(0.2, ht * 1.45), pt(0.42, ht * 1.45), 3.5);
          drawTinyArrow(pt(0.8, -ht * 1.45), pt(0.58, -ht * 1.45), 3.5);
        }
      } else {
        // Double glazing lines
        ctx.lineWidth = emphasized ? 1.9 : 1.25;
        line(pt(0, ht * 0.26), pt(1, ht * 0.26));
        line(pt(0, -ht * 0.26), pt(1, -ht * 0.26));

        if (style === 'casement_single') {
          const hFrac = hingeStart ? 0 : 1;
          const lFrac = hingeStart ? 1 : 0;
          const dir = hingeStart ? 1 : -1;
          const ang = Math.PI / 3; // 60° outward sash
          const hingeS = pt(hFrac, ht * swing);
          const latchS = pt(lFrac, ht * swing);
          const tipS = pt(hFrac + dir * Math.cos(ang), ht * swing + swing * Math.sin(ang) * openW);
          ctx.lineWidth = emphasized ? 2.2 : 1.6;
          line(hingeS, tipS);
          drawShortArcScreen(ctx, hingeS, latchS, tipS, emphasized ? 1.5 : 1.0);
        } else if (style === 'casement_double') {
          const ang = Math.PI / 3;
          const half = 0.5;
          const leafW = openW * half;
          const midS = pt(0.5, ht * swing);
          const hL = pt(0, ht * swing);
          const tL = pt(half * Math.cos(ang), ht * swing + swing * Math.sin(ang) * leafW);
          const hR = pt(1, ht * swing);
          const tR = pt(1 - half * Math.cos(ang), ht * swing + swing * Math.sin(ang) * leafW);
          ctx.lineWidth = emphasized ? 2.1 : 1.5;
          line(hL, tL);
          line(hR, tR);
          drawShortArcScreen(ctx, hL, midS, tL, emphasized ? 1.4 : 0.95);
          drawShortArcScreen(ctx, hR, midS, tR, emphasized ? 1.4 : 0.95);
        } else if (style === 'awning') {
          const proj = Math.min(0.35, Math.max(0.16, openW * 0.42)) * swing;
          const base = ht * swing;
          const c0 = pt(0, base);
          const c1 = pt(1, base);
          const pA = pt(0, base + proj);
          const pB = pt(1, base + proj);
          const apex = pt(0.5, base + proj);
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = emphasized ? 1.8 : 1.15;
          ctx.beginPath();
          ctx.moveTo(c0.x, c0.y);
          ctx.lineTo(pA.x, pA.y);
          ctx.lineTo(pB.x, pB.y);
          ctx.lineTo(c1.x, c1.y);
          ctx.moveTo(c0.x, c0.y);
          ctx.lineTo(apex.x, apex.y);
          ctx.lineTo(c1.x, c1.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  } else {
    const style = resolveOpeningStyle(op) as CadDoorStyle;
    const doorColor = state.eraseHover
      ? '#ef4444'
      : state.selected
        ? '#22d3ee'
        : theme === 'dark'
          ? '#fbbf24'
          : '#b45309';
    ctx.strokeStyle = doorColor;

    // Jamb ticks for every door / cased opening
    ctx.lineWidth = emphasized ? 2.4 : 1.6;
    ctx.beginPath();
    ctx.moveTo(o1.x, o1.y);
    ctx.lineTo(o4.x, o4.y);
    ctx.moveTo(o2.x, o2.y);
    ctx.lineTo(o3.x, o3.y);
    ctx.stroke();

    if (style === 'single') {
      const hFrac = hingeStart ? 0 : 1;
      const lFrac = hingeStart ? 1 : 0;
      const hingeS = pt(hFrac, 0);
      const latchS = pt(lFrac, 0);
      const tipS = pt(hFrac, swing * openW);
      ctx.lineWidth = emphasized ? 3 : 2.2;
      line(hingeS, tipS);
      drawShortArcScreen(ctx, hingeS, latchS, tipS, emphasized ? 1.8 : 1.2);
    } else if (style === 'double') {
      const halfW = openW / 2;
      const midS = pt(0.5, 0);
      const hL = pt(0, 0);
      const tL = pt(0, swing * halfW);
      const hR = pt(1, 0);
      const tR = pt(1, swing * halfW);
      ctx.lineWidth = emphasized ? 2.8 : 2.0;
      line(hL, tL);
      line(hR, tR);
      drawShortArcScreen(ctx, hL, midS, tL, emphasized ? 1.6 : 1.15);
      drawShortArcScreen(ctx, hR, midS, tR, emphasized ? 1.6 : 1.15);
    } else if (style === 'sliding') {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      line(pt(0, 0), pt(1, 0));
      ctx.restore();
      ctx.lineWidth = emphasized ? 2.8 : 2.2;
      line(pt(0.01, ht * 0.28), pt(0.55, ht * 0.28));
      line(pt(0.45, -ht * 0.28), pt(0.99, -ht * 0.28));
      if (openW * vp.zoom >= 32) {
        ctx.lineWidth = 1.2;
        drawTinyArrow(pt(0.18, ht * 1.45), pt(0.42, ht * 1.45), 4);
        drawTinyArrow(pt(0.82, -ht * 1.45), pt(0.58, -ht * 1.45), 4);
      }
    } else if (style === 'folding') {
      const peak = Math.min(0.36, openW * 0.24) * swing;
      const mapF = (f: number) => (hingeStart ? f : 1 - f);
      // Subtle track line
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      line(pt(0, 0), pt(1, 0));
      ctx.restore();
      // 4-panel accordion zigzag
      ctx.lineWidth = emphasized ? 2.6 : 2.0;
      ctx.beginPath();
      const pts = [
        pt(mapF(0), 0),
        pt(mapF(0.22), peak),
        pt(mapF(0.44), 0),
        pt(mapF(0.66), peak),
        pt(mapF(0.88), 0),
      ];
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    } else if (style === 'pocket') {
      const cavityLen = Math.min(openW * 0.65, 0.75);
      const leafEnd = hingeStart ? openW * 0.55 : openW;
      const leafStart = hingeStart ? 0 : openW * 0.45;
      // Dashed pocket cavity extending into wall past hinge
      const cA = hingeStart ? -cavityLen : openW;
      const cB = hingeStart ? 0 : openW + cavityLen;
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = emphasized ? 1.6 : 1.15;
      const k1 = ptM(cA, ht * 0.45);
      const k2 = ptM(cB, ht * 0.45);
      const k3 = ptM(cB, -ht * 0.45);
      const k4 = ptM(cA, -ht * 0.45);
      ctx.beginPath();
      ctx.moveTo(k1.x, k1.y);
      ctx.lineTo(k2.x, k2.y);
      ctx.lineTo(k3.x, k3.y);
      ctx.lineTo(k4.x, k4.y);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
      // Partially extended sliding door leaf
      ctx.lineWidth = emphasized ? 3 : 2.4;
      line(ptM(leafStart, 0), ptM(leafEnd, 0));
      if (openW * vp.zoom >= 30) {
        ctx.lineWidth = 1.2;
        if (hingeStart) {
          drawTinyArrow(ptM(openW * 0.42, ht * 1.4), ptM(openW * 0.14, ht * 1.4), 4);
        } else {
          drawTinyArrow(ptM(openW * 0.58, ht * 1.4), ptM(openW * 0.86, ht * 1.4), 4);
        }
      }
    } else {
      // 'opening' — doorless cased opening / arch (dashed overhead header lines)
      ctx.save();
      ctx.setLineDash([5, 3]);
      ctx.lineWidth = emphasized ? 2.0 : 1.35;
      line(o1, o2);
      line(o4, o3);
      ctx.restore();
    }
  }

  ctx.restore();
}

function drawWall(
  ctx: CanvasRenderingContext2D,
  wall: CadWall,
  vp: CadViewport,
  theme: 'dark' | 'light',
  selection: CadSelection,
  eraseHover: CadSelection
) {
  const len = wallLength(wall);
  if (len < 0.01) return;
  const ux = (wall.x2 - wall.x1) / len;
  const uy = (wall.y2 - wall.y1) / len;
  const nx = -uy;
  const ny = ux;
  const ht = wall.thickness / 2;

  const isWallErase = eraseHover?.kind === 'wall' && eraseHover.id === wall.id;
  const isWallSelected = !isWallErase && selection?.kind === 'wall' && selection.id === wall.id;
  const defaultStroke = theme === 'dark' ? '#e2e8f0' : '#0f172a';
  const strokeColor = isWallErase
    ? '#ef4444'
    : isWallSelected
      ? '#22d3ee'
      : theme === 'light' && wall.color.toLowerCase() === '#e2e8f0'
        ? '#0f172a'
        : wall.color || defaultStroke;
  const fillColor = isWallErase
    ? 'rgba(239, 68, 68, 0.32)'
    : isWallSelected
      ? 'rgba(34, 211, 238, 0.28)'
      : theme === 'dark'
        ? 'rgba(148, 163, 184, 0.22)'
        : 'rgba(51, 65, 85, 0.14)';

  const segments = getWallOpeningSegments(wall);

  for (const seg of segments) {
    const p1 = { x: wall.x1 + ux * seg.start, y: wall.y1 + uy * seg.start };
    const p2 = { x: wall.x1 + ux * seg.end, y: wall.y1 + uy * seg.end };

    if (!seg.opening) {
      const c1 = worldToScreen({ x: p1.x + nx * ht, y: p1.y + ny * ht }, vp);
      const c2 = worldToScreen({ x: p2.x + nx * ht, y: p2.y + ny * ht }, vp);
      const c3 = worldToScreen({ x: p2.x - nx * ht, y: p2.y - ny * ht }, vp);
      const c4 = worldToScreen({ x: p1.x - nx * ht, y: p1.y - ny * ht }, vp);

      ctx.beginPath();
      ctx.moveTo(c1.x, c1.y);
      ctx.lineTo(c2.x, c2.y);
      ctx.lineTo(c3.x, c3.y);
      ctx.lineTo(c4.x, c4.y);
      ctx.closePath();
      ctx.fillStyle = fillColor;
      ctx.fill();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(
        1.2,
        (wall.lineWeight || 2) * (isWallSelected || isWallErase ? 1.5 : 0.95)
      );
      ctx.stroke();
    } else {
      const op = seg.opening;
      const isOpErase =
        isWallErase ||
        (eraseHover?.kind === 'opening' && eraseHover.wallId === wall.id && eraseHover.id === op.id);
      const isOpSelected =
        !isOpErase &&
        selection?.kind === 'opening' &&
        selection.wallId === wall.id &&
        selection.id === op.id;
      drawOpeningSymbol(ctx, p1, p2, ux, uy, nx, ny, ht, op, vp, theme, {
        selected: isOpSelected,
        eraseHover: isOpErase,
        ghost: false,
      });
    }
  }

  // Subtle length label along long walls when zoomed in
  if (vp.zoom >= 34 && len >= 0.8 && (isWallSelected || wall.openings.length === 0)) {
    const mid = worldToScreen({ x: (wall.x1 + wall.x2) / 2, y: (wall.y1 + wall.y2) / 2 }, vp);
    const label = `${len.toFixed(2)}م`;
    ctx.save();
    ctx.translate(mid.x, mid.y);
    let ang = Math.atan2(-(wall.y2 - wall.y1), wall.x2 - wall.x1);
    if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
    ctx.rotate(ang);
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = isWallSelected
      ? '#22d3ee'
      : theme === 'dark'
        ? 'rgba(203, 213, 225, 0.72)'
        : 'rgba(15, 23, 42, 0.65)';
    ctx.fillText(label, 0, -(wall.thickness * vp.zoom) / 2 - 4);
    ctx.restore();
  }
}

function drawColumn(
  ctx: CanvasRenderingContext2D,
  col: CadColumn,
  vp: CadViewport,
  theme: 'dark' | 'light',
  selected: boolean,
  eraseHover: boolean
) {
  const corners = getColumnCorners(col).map((pt) => worldToScreen(pt, vp));
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < corners.length; i++) ctx.lineTo(corners[i].x, corners[i].y);
  ctx.closePath();

  const strokeColor = eraseHover
    ? '#ef4444'
    : selected
      ? '#22d3ee'
      : theme === 'dark'
        ? '#f87171'
        : '#b91c1c';
  ctx.fillStyle = eraseHover
    ? 'rgba(239, 68, 68, 0.42)'
    : selected
      ? 'rgba(34, 211, 238, 0.32)'
      : theme === 'dark'
        ? 'rgba(248, 113, 113, 0.22)'
        : 'rgba(185, 28, 28, 0.14)';
  ctx.fill();

  // Clip & draw 45-degree concrete hatch lines
  ctx.save();
  ctx.clip();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }
  const span = maxX - minX + (maxY - minY);
  const step = Math.max(4, Math.min(9, vp.zoom * 0.08));
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  for (let d = -span; d <= span; d += step) {
    ctx.moveTo(minX + d, minY);
    ctx.lineTo(minX + d - (maxY - minY), maxY);
  }
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = selected || eraseHover ? 2.8 : 1.7;
  ctx.stroke();
  ctx.restore();
}

export function renderCadPlan(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  plan: CadFloorPlan,
  vp: CadViewport,
  options: CadRenderOptions
) {
  const {
    theme,
    showGrid = true,
    selection = null,
    eraseHover = null,
    openingPreview = null,
    chainAnchor = null,
    eraserCursor = null,
    draft = null,
    snap = null,
  } = options;

  ctx.save();
  ctx.fillStyle = theme === 'dark' ? '#0b0f19' : '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // 1. Grid
  if (showGrid) {
    const topLeft = screenToWorld(0, 0, vp);
    const botRight = screenToWorld(width, height, vp);
    const minX = Math.floor(Math.min(topLeft.x, botRight.x)) - 1;
    const maxX = Math.ceil(Math.max(topLeft.x, botRight.x)) + 1;
    const minY = Math.floor(Math.min(topLeft.y, botRight.y)) - 1;
    const maxY = Math.ceil(Math.max(topLeft.y, botRight.y)) + 1;

    const minorStep = vp.zoom >= 55 ? 0.25 : vp.zoom >= 26 ? 0.5 : 1;
    if (minorStep < 1) {
      ctx.strokeStyle = theme === 'dark' ? 'rgba(148, 163, 184, 0.07)' : 'rgba(15, 23, 42, 0.05)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = minX; x <= maxX; x += minorStep) {
        if (Math.abs(x - Math.round(x)) < 1e-4) continue;
        const sx = Math.round(worldToScreen({ x, y: 0 }, vp).x) + 0.5;
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, height);
      }
      for (let y = minY; y <= maxY; y += minorStep) {
        if (Math.abs(y - Math.round(y)) < 1e-4) continue;
        const sy = Math.round(worldToScreen({ x: 0, y }, vp).y) + 0.5;
        ctx.moveTo(0, sy);
        ctx.lineTo(width, sy);
      }
      ctx.stroke();
    }

    // Major 1m lines
    ctx.strokeStyle = theme === 'dark' ? 'rgba(56, 189, 248, 0.14)' : 'rgba(15, 23, 42, 0.11)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = minX; x <= maxX; x += 1) {
      const sx = Math.round(worldToScreen({ x, y: 0 }, vp).x) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
    }
    for (let y = minY; y <= maxY; y += 1) {
      const sy = Math.round(worldToScreen({ x: 0, y }, vp).y) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();

    // Subtle origin crosshair
    const origin = worldToScreen({ x: 0, y: 0 }, vp);
    ctx.strokeStyle = theme === 'dark' ? 'rgba(52, 211, 153, 0.3)' : 'rgba(5, 150, 105, 0.35)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(origin.x - 10, origin.y);
    ctx.lineTo(origin.x + 10, origin.y);
    ctx.moveTo(origin.x, origin.y - 10);
    ctx.lineTo(origin.x, origin.y + 10);
    ctx.stroke();
  }

  // 2. Rooms (fill + tag)
  for (const room of plan.rooms) {
    if (room.polygon.length < 3) continue;
    const isErase = eraseHover?.kind === 'room' && eraseHover.id === room.id;
    const isSel = !isErase && selection?.kind === 'room' && selection.id === room.id;
    const pts = room.polygon.map((p) => worldToScreen(p, vp));
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.fillStyle = isErase
      ? 'rgba(239, 68, 68, 0.26)'
      : hexWithAlpha(room.color || '#38bdf8', isSel ? 0.28 : theme === 'dark' ? 0.13 : 0.16);
    ctx.fill();
    ctx.strokeStyle = isErase
      ? '#ef4444'
      : isSel
        ? '#22d3ee'
        : hexWithAlpha(room.color || '#38bdf8', 0.45);
    ctx.lineWidth = isErase || isSel ? 2 : 1;
    ctx.stroke();
  }

  // 3. Sketch lines
  for (const sl of plan.sketchLines) {
    const isErase = eraseHover?.kind === 'sketch' && eraseHover.id === sl.id;
    const isSel = !isErase && selection?.kind === 'sketch' && selection.id === sl.id;
    const a = worldToScreen({ x: sl.x1, y: sl.y1 }, vp);
    const b = worldToScreen({ x: sl.x2, y: sl.y2 }, vp);
    ctx.strokeStyle = isErase
      ? '#ef4444'
      : isSel
        ? '#22d3ee'
        : theme === 'light' && sl.color.toLowerCase() === '#e2e8f0'
          ? '#1e293b'
          : sl.color || '#c084fc';
    ctx.lineWidth = Math.max(1.2, (sl.lineWeight || 2) * (isErase ? 1.8 : isSel ? 1.5 : 1));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // 3b. Rectangles
  for (const r of plan.rectangles ?? []) {
    if (r.width <= 0 || r.height <= 0) continue;
    const isErase = eraseHover?.kind === 'rect' && eraseHover.id === r.id;
    const isSel = !isErase && selection?.kind === 'rect' && selection.id === r.id;
    const p1 = worldToScreen({ x: r.x, y: r.y + r.height }, vp);
    const p2 = worldToScreen({ x: r.x + r.width, y: r.y }, vp);
    const rx = Math.min(p1.x, p2.x);
    const ry = Math.min(p1.y, p2.y);
    const rw = Math.abs(p2.x - p1.x);
    const rh = Math.abs(p2.y - p1.y);
    const baseColor =
      theme === 'light' && r.color.toLowerCase() === '#e2e8f0' ? '#1e293b' : r.color || '#38bdf8';
    const stroke = isErase ? '#ef4444' : isSel ? '#22d3ee' : baseColor;

    ctx.save();
    if (r.filled || isErase || isSel) {
      ctx.fillStyle = isErase
        ? 'rgba(239, 68, 68, 0.22)'
        : isSel
          ? hexWithAlpha('#22d3ee', r.filled ? 0.24 : 0.1)
          : hexWithAlpha(baseColor, theme === 'dark' ? 0.14 : 0.12);
      ctx.fillRect(rx, ry, rw, rh);
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(1.2, (r.lineWeight || 2) * (isErase ? 1.8 : isSel ? 1.5 : 1));
    ctx.strokeRect(rx, ry, rw, rh);

    if ((isSel || (vp.zoom >= 38 && rw >= 58 && rh >= 26)) && !isErase) {
      ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
      ctx.fillStyle = isSel
        ? '#22d3ee'
        : theme === 'dark'
          ? 'rgba(226, 232, 240, 0.72)'
          : 'rgba(15, 23, 42, 0.65)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${r.width.toFixed(2)}×${r.height.toFixed(2)}م`, rx + rw / 2, ry + rh / 2);
    }
    ctx.restore();
  }

  // 3c. Circles
  for (const c of plan.circles ?? []) {
    if (c.radius <= 0) continue;
    const isErase = eraseHover?.kind === 'circle' && eraseHover.id === c.id;
    const isSel = !isErase && selection?.kind === 'circle' && selection.id === c.id;
    const ctr = worldToScreen({ x: c.cx, y: c.cy }, vp);
    const radPx = c.radius * vp.zoom;
    const baseColor =
      theme === 'light' && c.color.toLowerCase() === '#e2e8f0' ? '#1e293b' : c.color || '#38bdf8';
    const stroke = isErase ? '#ef4444' : isSel ? '#22d3ee' : baseColor;

    ctx.save();
    ctx.beginPath();
    ctx.arc(ctr.x, ctr.y, radPx, 0, Math.PI * 2);
    if (c.filled || isErase || isSel) {
      ctx.fillStyle = isErase
        ? 'rgba(239, 68, 68, 0.22)'
        : isSel
          ? hexWithAlpha('#22d3ee', c.filled ? 0.24 : 0.1)
          : hexWithAlpha(baseColor, theme === 'dark' ? 0.14 : 0.12);
      ctx.fill();
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(1.2, (c.lineWeight || 2) * (isErase ? 1.8 : isSel ? 1.5 : 1));
    ctx.stroke();

    // Subtle center crosshair
    if (radPx >= 10) {
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.moveTo(ctr.x - 4, ctr.y);
      ctx.lineTo(ctr.x + 4, ctr.y);
      ctx.moveTo(ctr.x, ctr.y - 4);
      ctx.lineTo(ctr.x, ctr.y + 4);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if ((isSel || radPx >= 32) && !isErase) {
      ctx.direction = 'rtl';
      ctx.font = '600 10px ui-monospace, SFMono-Regular, "Cairo", monospace';
      ctx.fillStyle = isSel
        ? '#22d3ee'
        : theme === 'dark'
          ? 'rgba(226, 232, 240, 0.72)'
          : 'rgba(15, 23, 42, 0.65)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`نق ${c.radius.toFixed(2)}م`, ctr.x, ctr.y - (radPx >= 24 ? 12 : radPx + 10));
    }
    ctx.restore();
  }

  // 4. Walls & Openings
  for (const wall of plan.walls) {
    drawWall(ctx, wall, vp, theme, selection, eraseHover);
  }

  // 4b. Live ghost preview for opening placement
  if (openingPreview) {
    const { wall, opening, distStart, distEnd } = openingPreview;
    const len = wallLength(wall);
    if (len >= 0.1) {
      const ux = (wall.x2 - wall.x1) / len;
      const uy = (wall.y2 - wall.y1) / len;
      const nx = -uy;
      const ny = ux;
      const ht = wall.thickness / 2;
      const s = Math.max(0, opening.offsetFromStart - opening.width / 2);
      const e = Math.min(len, opening.offsetFromStart + opening.width / 2);
      const p1 = { x: wall.x1 + ux * s, y: wall.y1 + uy * s };
      const p2 = { x: wall.x1 + ux * e, y: wall.y1 + uy * e };
      drawOpeningSymbol(ctx, p1, p2, ux, uy, nx, ny, ht, opening, vp, theme, {
        selected: false,
        eraseHover: false,
        ghost: true,
      });

      const drawCornerChip = (alongM: number, val: number) => {
        if (val < 0.01) return;
        const pos = worldToScreen(
          {
            x: wall.x1 + ux * alongM - nx * (ht + 0.28),
            y: wall.y1 + uy * alongM - ny * (ht + 0.28),
          },
          vp
        );
        const label = `${val.toFixed(2)}م`;
        ctx.save();
        ctx.font = '700 10px ui-monospace, SFMono-Regular, monospace';
        const tw = ctx.measureText(label).width + 10;
        drawRoundedRect(ctx, pos.x - tw / 2, pos.y - 9, tw, 18, 4);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.fill();
        ctx.strokeStyle = opening.kind === 'window' ? '#38bdf8' : '#fbbf24';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, pos.x, pos.y);
        ctx.restore();
      };
      drawCornerChip(s / 2, distStart);
      drawCornerChip(e + (len - e) / 2, distEnd);
    }
  }

  // 5. Columns
  for (const col of plan.columns) {
    const isErase = eraseHover?.kind === 'column' && eraseHover.id === col.id;
    const isSel = !isErase && selection?.kind === 'column' && selection.id === col.id;
    drawColumn(ctx, col, vp, theme, isSel, isErase);
  }

  // 6. Room text tags (drawn above walls/columns for crisp readability)
  for (const room of plan.rooms) {
    const isSel = selection?.kind === 'room' && selection.id === room.id;
    const center = worldToScreen({ x: room.labelX, y: room.labelY }, vp);
    const title = `${room.code} · ${room.label}`;
    const stats = `${room.area.toFixed(2)} م²  |  محيط ${room.perimeter.toFixed(2)} م`;

    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 12px "Cairo", system-ui, sans-serif';
    const w1 = ctx.measureText(title).width;
    ctx.font = '600 10.5px "Cairo", ui-monospace, monospace';
    const w2 = ctx.measureText(stats).width;
    const boxW = Math.max(w1, w2) + 18;
    const boxH = 38;

    drawRoundedRect(ctx, center.x - boxW / 2, center.y - boxH / 2, boxW, boxH, 7);
    ctx.fillStyle = theme === 'dark' ? 'rgba(11, 15, 25, 0.86)' : 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = isSel ? '#22d3ee' : hexWithAlpha(room.color || '#38bdf8', 0.7);
    ctx.lineWidth = isSel ? 1.8 : 1.1;
    ctx.stroke();

    ctx.font = '700 12px "Cairo", system-ui, sans-serif';
    ctx.fillStyle = theme === 'dark' ? '#f8fafc' : '#0f172a';
    ctx.fillText(title, center.x, center.y - 7);
    ctx.font = '600 10.5px "Cairo", ui-monospace, monospace';
    ctx.fillStyle = theme === 'dark' ? '#67e8f9' : '#0369a1';
    ctx.fillText(stats, center.x, center.y + 9);
    ctx.restore();
  }

  // 7. Dimensions
  for (const d of plan.dimensions) {
    const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
    if (len < 0.01) continue;
    const isErase = eraseHover?.kind === 'dimension' && eraseHover.id === d.id;
    const isSel = !isErase && selection?.kind === 'dimension' && selection.id === d.id;
    const ux = (d.x2 - d.x1) / len;
    const uy = (d.y2 - d.y1) / len;
    const nx = -uy;
    const ny = ux;
    const off = d.offset || 0.45;
    const sign = off >= 0 ? 1 : -1;

    const p1 = worldToScreen({ x: d.x1 + nx * sign * 0.06, y: d.y1 + ny * sign * 0.06 }, vp);
    const p2 = worldToScreen({ x: d.x2 + nx * sign * 0.06, y: d.y2 + ny * sign * 0.06 }, vp);
    const d1 = worldToScreen({ x: d.x1 + nx * off, y: d.y1 + ny * off }, vp);
    const d2 = worldToScreen({ x: d.x2 + nx * off, y: d.y2 + ny * off }, vp);
    const e1 = worldToScreen({ x: d.x1 + nx * (off + sign * 0.1), y: d.y1 + ny * (off + sign * 0.1) }, vp);
    const e2 = worldToScreen({ x: d.x2 + nx * (off + sign * 0.1), y: d.y2 + ny * (off + sign * 0.1) }, vp);

    const color = isErase
      ? '#ef4444'
      : isSel
        ? '#22d3ee'
        : theme === 'dark'
          ? '#34d399'
          : '#047857';
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = isErase ? 2.4 : isSel ? 2.1 : 1.3;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(e1.x, e1.y);
    ctx.moveTo(p2.x, p2.y);
    ctx.lineTo(e2.x, e2.y);
    ctx.moveTo(d1.x, d1.y);
    ctx.lineTo(d2.x, d2.y);
    ctx.stroke();

    // Ticks
    const tick = 5;
    ctx.lineWidth = isSel ? 2.4 : 1.7;
    ctx.beginPath();
    ctx.moveTo(d1.x - tick, d1.y - tick);
    ctx.lineTo(d1.x + tick, d1.y + tick);
    ctx.moveTo(d2.x - tick, d2.y - tick);
    ctx.lineTo(d2.x + tick, d2.y + tick);
    ctx.stroke();

    const text = d.overrideText?.trim() || `${len.toFixed(2)} م`;
    const mx = (d1.x + d2.x) / 2;
    const my = (d1.y + d2.y) / 2;
    ctx.font = '700 11px ui-monospace, SFMono-Regular, "Cairo", monospace';
    const tw = ctx.measureText(text).width + 10;
    const th = 18;
    drawRoundedRect(ctx, mx - tw / 2, my - th / 2 - 1, tw, th, 4);
    ctx.fillStyle = theme === 'dark' ? '#0b0f19' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = hexWithAlpha(isSel ? '#22d3ee' : '#10b981', 0.65);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, mx, my);
    ctx.restore();
  }

  // 7b. Active chain drawing anchor
  if (chainAnchor) {
    const ca = worldToScreen(chainAnchor, vp);
    ctx.save();
    ctx.fillStyle = 'rgba(52, 211, 153, 0.9)';
    ctx.beginPath();
    ctx.arc(ca.x, ca.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(ca.x, ca.y, 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 8. Live Draft Preview
  if (draft) {
    const a = worldToScreen(draft.start, vp);
    const b = worldToScreen(draft.end, vp);
    const dx = draft.end.x - draft.start.x;
    const dy = draft.end.y - draft.start.y;
    const len = Math.hypot(dx, dy);
    ctx.save();
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = Math.max(2, draft.lineWeight);
    ctx.setLineDash([6, 4]);

    let readout = '';
    let rx = (a.x + b.x) / 2;
    let ry = (a.y + b.y) / 2 - 18;

    if (draft.kind === 'rect') {
      const left = Math.min(a.x, b.x);
      const top = Math.min(a.y, b.y);
      const rw = Math.abs(b.x - a.x);
      const rh = Math.abs(b.y - a.y);
      if (draft.filled) {
        ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
        ctx.fillRect(left, top, rw, rh);
      }
      ctx.strokeRect(left, top, rw, rh);
      const wM = Math.abs(dx);
      const hM = Math.abs(dy);
      if (wM >= 0.05 || hM >= 0.05) {
        readout = `${wM.toFixed(2)} × ${hM.toFixed(2)} م · ${(wM * hM).toFixed(2)} م²`;
        rx = left + rw / 2;
        ry = top - 16;
      }
    } else if (draft.kind === 'circle') {
      const radPx = Math.hypot(b.x - a.x, b.y - a.y);
      ctx.beginPath();
      ctx.arc(a.x, a.y, radPx, 0, Math.PI * 2);
      if (draft.filled) {
        ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
        ctx.fill();
      }
      ctx.stroke();
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      if (len >= 0.05) {
        readout = `نق ${len.toFixed(2)} م · ق ${(len * 2).toFixed(2)} م`;
        rx = a.x;
        ry = a.y - radPx - 16;
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      if (len >= 0.05) {
        const angleDeg = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360) % 360;
        readout = `${len.toFixed(2)} م · ${angleDeg}°`;
      }
    }
    ctx.setLineDash([]);

    if (readout) {
      ctx.direction = 'rtl';
      ctx.font = '700 11.5px ui-monospace, SFMono-Regular, "Cairo", monospace';
      const tw = ctx.measureText(readout).width + 16;
      drawRoundedRect(ctx, rx - tw / 2, ry - 11, tw, 22, 6);
      ctx.fillStyle = '#0891b2';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(readout, rx, ry);
    }
    ctx.restore();
  }

  // 9. OTRACK Alignment Guides & AutoCAD OSNAP Marker
  if (snap) {
    if (snap.guides && snap.guides.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([6, 4]);
      for (const g of snap.guides) {
        const gs = worldToScreen(g.from, vp);
        const ge = worldToScreen(g.to, vp);
        ctx.beginPath();
        ctx.moveTo(gs.x, gs.y);
        ctx.lineTo(ge.x, ge.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.lineWidth = 1.4;
      for (const g of snap.guides) {
        const gs = worldToScreen(g.from, vp);
        ctx.beginPath();
        ctx.moveTo(gs.x - 4, gs.y);
        ctx.lineTo(gs.x + 4, gs.y);
        ctx.moveTo(gs.x, gs.y - 4);
        ctx.lineTo(gs.x, gs.y + 4);
        ctx.stroke();
      }
      ctx.restore();
    }

    const sp = worldToScreen(snap.point, vp);
    const markerColor =
      snap.kind === 'intersection'
        ? '#fbbf24'
        : snap.kind === 'midpoint' || snap.kind === 'nearest'
          ? '#22d3ee'
          : snap.kind === 'grid'
            ? '#38bdf8'
            : '#34d399';
    ctx.save();
    ctx.strokeStyle = markerColor;
    ctx.fillStyle = hexWithAlpha(markerColor, 0.22);
    ctx.lineWidth = 2;
    const r = 6.5;

    if (snap.kind === 'endpoint') {
      ctx.fillRect(sp.x - r, sp.y - r, r * 2, r * 2);
      ctx.strokeRect(sp.x - r, sp.y - r, r * 2, r * 2);
    } else if (snap.kind === 'midpoint') {
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y - r - 1);
      ctx.lineTo(sp.x + r + 1, sp.y + r);
      ctx.lineTo(sp.x - r - 1, sp.y + r);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (snap.kind === 'intersection') {
      ctx.beginPath();
      ctx.moveTo(sp.x - r, sp.y - r);
      ctx.lineTo(sp.x + r, sp.y + r);
      ctx.moveTo(sp.x + r, sp.y - r);
      ctx.lineTo(sp.x - r, sp.y + r);
      ctx.stroke();
    } else if (snap.kind === 'perpendicular') {
      ctx.beginPath();
      ctx.moveTo(sp.x - r, sp.y + r - 1);
      ctx.lineTo(sp.x + r, sp.y + r - 1);
      ctx.moveTo(sp.x - r, sp.y + r - 1);
      ctx.lineTo(sp.x - r, sp.y - r);
      ctx.moveTo(sp.x - r, sp.y);
      ctx.lineTo(sp.x, sp.y);
      ctx.lineTo(sp.x, sp.y + r - 1);
      ctx.stroke();
    } else if (snap.kind === 'center') {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = markerColor;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (snap.kind === 'nearest') {
      ctx.beginPath();
      ctx.moveTo(sp.x - r, sp.y - r);
      ctx.lineTo(sp.x + r, sp.y - r);
      ctx.lineTo(sp.x - r, sp.y + r);
      ctx.lineTo(sp.x + r, sp.y + r);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (snap.kind === 'tracking') {
      ctx.beginPath();
      ctx.moveTo(sp.x - r - 1, sp.y);
      ctx.lineTo(sp.x + r + 1, sp.y);
      ctx.moveTo(sp.x, sp.y - r - 1);
      ctx.lineTo(sp.x, sp.y + r + 1);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Compact Arabic tooltip label next to marker (skip noisy pill for fine grid)
    if (snap.label && snap.kind !== 'grid') {
      ctx.direction = 'rtl';
      ctx.font = '700 10.5px "Cairo", system-ui, sans-serif';
      const tw = ctx.measureText(snap.label).width + 12;
      const th = 19;
      let tx = sp.x + 12;
      let ty = sp.y - 24;
      if (tx + tw > width - 6) tx = sp.x - tw - 12;
      if (ty < 6) ty = sp.y + 12;
      drawRoundedRect(ctx, tx, ty, tw, th, 4);
      ctx.fillStyle = theme === 'dark' ? 'rgba(11, 15, 25, 0.92)' : 'rgba(255, 255, 255, 0.94)';
      ctx.fill();
      ctx.strokeStyle = hexWithAlpha(markerColor, 0.85);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = markerColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(snap.label, tx + tw / 2, ty + th / 2 + 0.5);
    }
    ctx.restore();
  }

  // 10. Active Eraser Brush Cursor
  if (eraserCursor) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(eraserCursor.x, eraserCursor.y, eraserCursor.radiusPx, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(eraserCursor.x - 4, eraserCursor.y - 4);
    ctx.lineTo(eraserCursor.x + 4, eraserCursor.y + 4);
    ctx.moveTo(eraserCursor.x + 4, eraserCursor.y - 4);
    ctx.lineTo(eraserCursor.x - 4, eraserCursor.y + 4);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

export interface ExportPngOptions {
  projectName: string;
  buildingName: string;
  floor: Floor;
  background: 'dark' | 'light';
  ownerSignature?: string;
}

export async function exportCadFloorToPng(options: ExportPngOptions): Promise<void> {
  const { projectName, buildingName, floor, background, ownerSignature } = options;
  const plan = floor.cadPlan ?? createEmptyCadFloorPlan();
  const width = 1280;
  const height = 860;
  const headerH = 82;
  const footerH = 44;
  const dpr = 2; // 2560 x 1720 crisp High-DPI PNG

  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  ctx.scale(dpr, dpr);
  const isDark = background === 'dark';

  ctx.fillStyle = isDark ? '#0b0f19' : '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Plan area
  const planH = height - headerH - footerH;
  const vp = fitViewportToPlan(plan, width, planH, 76);
  ctx.save();
  ctx.translate(0, headerH);
  ctx.beginPath();
  ctx.rect(0, 0, width, planH);
  ctx.clip();
  renderCadPlan(ctx, width, planH, plan, vp, { theme: background, showGrid: true });
  ctx.restore();

  // Header title bar
  ctx.fillStyle = isDark ? '#111827' : '#f1f5f9';
  ctx.fillRect(0, 0, width, headerH);
  ctx.strokeStyle = isDark ? 'rgba(52, 211, 153, 0.45)' : '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, headerH);
  ctx.lineTo(width, headerH);
  ctx.stroke();

  const matchLabel = formatFloorMatchLabel(floor);
  const titleMain = [
    projectName || 'مخطط هندسي',
    buildingName ? `البناء: ${buildingName}` : '',
    `الطابق: ${floor.name}`,
  ]
    .filter(Boolean)
    .join('  —  ');
  const openCount = plan.walls.reduce((s, w) => s + w.openings.length, 0);
  const subtitle = [
    `الارتفاع: ${getFloorHeight(floor).toFixed(2)} م`,
    matchLabel,
    `جدران: ${plan.walls.length} | أعمدة: ${plan.columns.length} | فتحات: ${openCount} | فراغات: ${plan.rooms.length}`,
    new Date().toLocaleDateString('ar-SY'),
  ]
    .filter(Boolean)
    .join('   •   ');

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.font = '700 22px "Cairo", system-ui, sans-serif';
  ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
  ctx.fillText(titleMain, width - 28, 36);
  ctx.font = '600 13px "Cairo", system-ui, sans-serif';
  ctx.fillStyle = isDark ? '#6ee7b7' : '#0369a1';
  ctx.fillText(subtitle, width - 28, 62);
  ctx.restore();

  // Graphic scale bar (left side of header)
  const scaleMeters = vp.zoom >= 75 ? 1 : vp.zoom >= 35 ? 2 : 5;
  const barPx = scaleMeters * vp.zoom;
  const bx = 28;
  const by = 46;
  ctx.strokeStyle = isDark ? '#e2e8f0' : '#0f172a';
  ctx.lineWidth = 2;
  ctx.strokeRect(bx, by, barPx, 8);
  ctx.fillStyle = isDark ? '#34d399' : '#0f172a';
  ctx.fillRect(bx, by, barPx / 2, 8);
  ctx.font = '700 11px ui-monospace, monospace';
  ctx.fillStyle = isDark ? '#cbd5e1' : '#334155';
  ctx.textAlign = 'left';
  ctx.fillText('0', bx, by - 6);
  ctx.textAlign = 'right';
  ctx.fillText(`${scaleMeters} m`, bx + barPx, by - 6);

  // Footer copyright bar
  ctx.fillStyle = isDark ? '#0f172a' : '#f8fafc';
  ctx.fillRect(0, height - footerH, width, footerH);
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.25)' : '#cbd5e1';
  ctx.beginPath();
  ctx.moveTo(0, height - footerH);
  ctx.lineTo(width, height - footerH);
  ctx.stroke();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.font = '600 12px "Cairo", system-ui, sans-serif';
  ctx.fillStyle = isDark ? '#94a3b8' : '#475569';
  const sig = ownerSignature?.trim() || 'حصر الكميات الهندسي - BOQ';
  ctx.fillText(`حقوق الملكية والبرمجة: ${sig}`, width / 2, height - 17);
  ctx.restore();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png', 1);
  });
  const buf = new Uint8Array(await blob.arrayBuffer());
  const baseName = sanitizeDownloadFilename(
    `${buildingName || projectName || 'plan'}_${floor.name}_${background}`
  );
  await downloadBlobOffline(blob, `${baseName}.png`, 'image/png', buf);
}
