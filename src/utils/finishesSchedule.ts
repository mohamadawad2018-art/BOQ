import type { Floor, Space } from '../types/boq';
import { calculateSpace } from './calculations';

export interface SpaceFinishRow {
  /** Auto-sequence room code, e.g. "00-01", "00-02", "01-01". */
  code: string;
  /** Room/space function or name as recorded in the app. */
  name: string;
  /** Actual calculated floor finish items (or "-"). */
  floorFinish: string;
  /** Actual calculated wall finish items (or "-"). */
  wallFinish: string;
  /** Actual calculated ceiling finish items (or "-"). */
  ceilingFinish: string;
  /** "10سم" if skirting/baseboard is calculated/enabled, otherwise "-". */
  skirting: string;
}

export interface FloorFinishesSchedule {
  floorId: string;
  floorName: string;
  floorIndex: number;
  title: string;
  rows: SpaceFinishRow[];
}

export function formatFloorFinishCode(floorIndex: number, spaceIndex: number): string {
  const safeFloor = Math.max(0, Math.floor(floorIndex));
  const safeSpace = Math.max(1, Math.floor(spaceIndex) + 1);
  return `${String(safeFloor).padStart(2, '0')}-${String(safeSpace).padStart(2, '0')}`;
}

function buildFloorFinishLabel(space: Space, boq: ReturnType<typeof calculateSpace>['boq']): string {
  const parts: string[] = [];
  if (boq.floorGrinding > 0) parts.push('جلي');
  if (boq.floorCeramic > 0) parts.push('سيراميك');
  if (boq.floorTiles > 0) parts.push('بلاط');
  if (boq.floorGranite > 0) parts.push('غرانيت');
  if (
    parts.length === 0 &&
    space.spaceType === 'staircase' &&
    (boq.stairSteps > 0 || boq.stairLanding > 0)
  ) {
    parts.push('درج وبسطات');
  }
  return parts.length > 0 ? parts.join(' + ') : '-';
}

function buildWallFinishLabel(space: Space, boq: ReturnType<typeof calculateSpace>['boq']): string {
  const hasPaint = boq.wallPaint > 0;
  const hasCeramic = boq.wallCeramic > 0;
  const hasPlaster =
    boq.plaster > 0 && (Boolean(space.wallFullPlaster) || (!hasPaint && !hasCeramic));

  const parts: string[] = [];
  if (hasPlaster && hasPaint) {
    parts.push('طينة ودهان');
  } else {
    if (hasPlaster) parts.push('طينة');
    if (hasPaint) parts.push('دهان');
  }
  if (hasCeramic) parts.push('سيراميك');
  return parts.length > 0 ? parts.join(' + ') : '-';
}

function buildCeilingFinishLabel(boq: ReturnType<typeof calculateSpace>['boq']): string {
  const hasPlaster = boq.ceilingPlaster > 0;
  const hasPaint = boq.ceilingPaint > 0;
  const hasGypsum = boq.ceilingGypsum > 0;
  const hasTiles60 = boq.ceilingTiles60 > 0;
  const hasCeramic = boq.ceilingCeramic > 0;

  const parts: string[] = [];
  if (hasTiles60) parts.push('بلاطات 60*60');
  if (hasCeramic) parts.push('سيراميك');
  if (hasGypsum && hasPaint) {
    parts.push('جبسن بورد ودهان');
  } else if (hasPlaster && hasPaint) {
    parts.push('طينة ودهان');
  } else {
    if (hasGypsum) parts.push('جبسن بورد');
    if (hasPlaster) parts.push('طينة');
    if (hasPaint) parts.push('دهان');
  }
  return parts.length > 0 ? parts.join(' + ') : '-';
}

export function extractSpaceFinishRow(
  space: Space,
  floorIndex: number,
  spaceIndex: number
): SpaceFinishRow {
  const { boq } = calculateSpace(space);
  const name = (space.name || '').trim() || '-';
  const hasSkirting = boq.skirting > 0 || boq.stairSkirting > 0;

  return {
    code: formatFloorFinishCode(floorIndex, spaceIndex),
    name,
    floorFinish: buildFloorFinishLabel(space, boq),
    wallFinish: buildWallFinishLabel(space, boq),
    ceilingFinish: buildCeilingFinishLabel(boq),
    skirting: hasSkirting ? '10سم' : '-',
  };
}

export function extractFloorFinishesSchedule(
  floor: Floor,
  floorIndex = 0
): FloorFinishesSchedule {
  const floorName = (floor.name || '').trim() || `الطابق ${floorIndex + 1}`;
  const rows = (floor.spaces ?? []).map((sp, idx) => extractSpaceFinishRow(sp, floorIndex, idx));
  return {
    floorId: floor.id,
    floorName,
    floorIndex,
    title: `جدول إكساء الفراغات - ${floorName}`,
    rows,
  };
}

/**
 * Extracts one independent finishes schedule per floor.
 * If `allFloors` is supplied with multiple floors, returns a separate table for every floor
 * that contains spaces (preserving the exact 0-based floor index so numbering stays 00-xx, 01-xx...).
 */
export function extractFinishesSchedules(
  activeFloor: Floor,
  activeFloorIndex = 0,
  allFloors?: Floor[]
): FloorFinishesSchedule[] {
  if (Array.isArray(allFloors) && allFloors.length > 0) {
    const schedules = allFloors
      .map((fl, idx) => extractFloorFinishesSchedule(fl, idx))
      .filter((s) => s.rows.length > 0);
    if (schedules.length > 0) return schedules;
  }
  const single = extractFloorFinishesSchedule(activeFloor, activeFloorIndex);
  return single.rows.length > 0 ? [single] : [];
}
