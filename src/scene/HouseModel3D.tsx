import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type {
  BoQReport,
  BuildingDimensions,
  ConstructionStage,
  FloorPlan2D,
  MaterialSelections,
  Opening2D,
  OverrideImpact,
  RenderStyle,
  Room2D,
  WallSegment2D,
} from '../types/building';
import { getProceduralTextures, type TextureKind } from './textures';

export interface HouseModel3DProps {
  dimensions: BuildingDimensions;
  materials: MaterialSelections;
  floorPlan: FloorPlan2D;
  stage: ConstructionStage;
  renderStyle: RenderStyle;
  showRawMasonry: boolean;
  boq?: BoQReport;
}

// ---------------------------------------------------------------------------
// Shared Architectural Constants
// ---------------------------------------------------------------------------

const RING_BEAM_H = 0.225;
const DPC_H = 0.015;
const PLINTH_BASE_Y = 0.15; // Top of stem wall / base of ground slab
const BLINDING_H = 0.05;
const FOOTING_H = 0.2;
const HARDCORE_H = 0.3;
const LINTEL_H = 0.18;
const PLINTH_SKIRT_H = 0.45;
const PARAPET_H = 0.9;

interface WallPart {
  key: string;
  u0: number;
  u1: number;
  y0: number;
  y1: number;
  isLintel?: boolean;
}

interface PlacedOpening {
  opening: Opening2D;
  u0: number;
  u1: number;
  sillH: number;
  topH: number;
}

interface WallAnalysis {
  wall: WallSegment2D;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  length: number;
  angleY: number;
  openings: PlacedOpening[];
  parts: WallPart[];
}

interface ColumnNode {
  key: string;
  x: number;
  z: number;
  isExternal: boolean;
}

/**
 * In wing-local coordinates, the ridge ALWAYS runs along local X (`rotY = 0` or `Math.PI / 2`).
 * For a secondary L-shaped wing, `attachEnd` tells us whether the `-X` or `+X` local end
 * joins into the main wing (so that end gets NO outer eaves overhang, NO fascia/gutter,
 * NO hip bevel, and NO trusses inside the main wing's volume!).
 */
interface RoofWing {
  key: string;
  cx: number;
  cz: number;
  /** Total wall length along ridge axis (including inward valley extension if secondary) */
  wallLen: number;
  /** Span perpendicular to ridge axis */
  wallSpan: number;
  /** 'x' = ridge runs along world X; 'z' = ridge runs along world Z */
  ridgeAxis: 'x' | 'z';
  isMain: boolean;
  /** Which local X end attaches into the main roof wing */
  attachEnd: 'none' | 'minX' | 'maxX';
  /** Length of the inward overlap into the main wing (metres) */
  inwardOverlap: number;
}

type WarningSeverity = 'warning' | 'critical';

interface OverrideHighlightState {
  substructure?: WarningSeverity;
  slab?: WarningSeverity;
  walling?: WarningSeverity;
  structure?: WarningSeverity;
  roofing?: WarningSeverity;
  finishes?: WarningSeverity;
}

// ---------------------------------------------------------------------------
// Geometry & FloorPlan Helpers
// ---------------------------------------------------------------------------

function normalizeFloorPlan(
  floorPlan: FloorPlan2D,
  dimensions: BuildingDimensions
): {
  rooms: Room2D[];
  walls: WallSegment2D[];
  openings: Opening2D[];
  centerX: number;
  centerZ: number;
  bboxW: number;
  bboxD: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  let rooms = floorPlan.rooms;
  let walls = floorPlan.walls;
  const openings = floorPlan.openings ?? [];

  if (!rooms || rooms.length === 0) {
    const w = Math.max(4, dimensions.footprintLengthM);
    const d = Math.max(4, dimensions.footprintWidthM);
    rooms = [
      {
        id: 'fallback-room',
        name: 'Main Space',
        type: 'living',
        x: 0,
        y: 0,
        width: w,
        depth: d,
        floor: 0,
      },
    ];
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const r of rooms) {
    minX = Math.min(minX, r.x);
    maxX = Math.max(maxX, r.x + r.width);
    minY = Math.min(minY, r.y);
    maxY = Math.max(maxY, r.y + r.depth);
  }

  if (!walls || walls.length === 0) {
    const t = dimensions.wallThicknessExtM || 0.2;
    walls = [
      { id: 'fw-n', start: { x: minX, y: minY }, end: { x: maxX, y: minY }, isExternal: true, thicknessM: t },
      { id: 'fw-e', start: { x: maxX, y: minY }, end: { x: maxX, y: maxY }, isExternal: true, thicknessM: t },
      { id: 'fw-s', start: { x: maxX, y: maxY }, end: { x: minX, y: maxY }, isExternal: true, thicknessM: t },
      { id: 'fw-w', start: { x: minX, y: maxY }, end: { x: minX, y: minY }, isExternal: true, thicknessM: t },
    ];
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = dimensions.footprintLengthM;
    minY = 0;
    maxY = dimensions.footprintWidthM;
  }

  const bboxW = Math.max(1, maxX - minX);
  const bboxD = Math.max(1, maxY - minY);
  const centerX = (minX + maxX) / 2;
  const centerZ = (minY + maxY) / 2;

  return { rooms, walls, openings, centerX, centerZ, bboxW, bboxD, minX, maxX, minY, maxY };
}

/** Compute exact ridge height above ground level (m) for HUD badge & camera framing. */
export function computeRidgeHeightM(
  dimensions: BuildingDimensions,
  floorPlan: FloorPlan2D
): number {
  const slabTopY = PLINTH_BASE_Y + Math.max(0.1, dimensions.slabThicknessM);
  const eavesY = slabTopY + dimensions.storeys * dimensions.floorHeightM;
  if (dimensions.roofType === 'flat_rc' || dimensions.roofPitchDeg <= 0) {
    return Number((eavesY + PARAPET_H).toFixed(2));
  }
  const norm = normalizeFloorPlan(floorPlan, dimensions);
  const topRooms = getStoreyRooms(norm.rooms, dimensions.storeys - 1);
  const wings = computeRoofWings(
    topRooms,
    norm.centerX,
    norm.centerZ,
    norm.minX,
    norm.maxX,
    norm.minY,
    norm.maxY
  );
  const maxSpan = Math.max(...wings.map((w) => w.wallSpan)) + dimensions.eavesOverhangM * 2;
  const rad = (Math.min(48, Math.max(8, dimensions.roofPitchDeg)) * Math.PI) / 180;
  const rise = (maxSpan / 2) * Math.tan(rad);
  return Number((eavesY + rise).toFixed(2));
}

function getStoreyRooms(allRooms: Room2D[], storeyIndex: number): Room2D[] {
  const exact = allRooms.filter((r) => r.floor === storeyIndex);
  if (exact.length > 0) return exact;
  const ground = allRooms.filter((r) => r.floor === undefined || r.floor === 0);
  return ground.length > 0 ? ground : allRooms;
}

function getStoreyWalls(allWalls: WallSegment2D[], storeyIndex: number): WallSegment2D[] {
  const exact = allWalls.filter((w) => w.floor === storeyIndex);
  if (exact.length > 0) return exact;
  const ground = allWalls.filter((w) => w.floor === undefined || w.floor === 0);
  return ground.length > 0 ? ground : allWalls;
}

/** Splits a wall cleanly around all its openings into non-overlapping solid pieces. */
function analyzeWall(
  wall: WallSegment2D,
  allOpenings: Opening2D[],
  centerX: number,
  centerZ: number,
  wallHeight: number
): WallAnalysis | null {
  const x1 = wall.start.x - centerX;
  const z1 = wall.start.y - centerZ;
  const x2 = wall.end.x - centerX;
  const z2 = wall.end.y - centerZ;
  const dx = x2 - x1;
  const dz = z2 - z1;
  const length = Math.hypot(dx, dz);
  if (length < 0.08) return null;

  const angleY = Math.atan2(-dz, dx);

  const wallOpenings = allOpenings
    .filter((o) => o.wallId === wall.id)
    .map((o) => {
      const safeW = Math.min(Math.max(0.45, o.widthM), Math.max(0.45, length - 0.16));
      const margin = Math.min(0.12, Math.max(0.04, (length - safeW) / 2));
      const rawCenter = o.offsetRatio * length;
      const center = Math.min(Math.max(rawCenter, margin + safeW / 2), length - margin - safeW / 2);
      const u0 = Math.max(0.02, center - safeW / 2);
      const u1 = Math.min(length - 0.02, center + safeW / 2);
      const sillH = o.type === 'door' ? 0 : Math.max(0.15, Math.min(o.sillHeightM, wallHeight - 0.55));
      const topH = Math.min(wallHeight - 0.04, sillH + Math.max(0.45, o.heightM));
      return { opening: o, u0, u1, sillH, topH };
    })
    .filter((p) => p.u1 - p.u0 > 0.25)
    .sort((a, b) => a.u0 - b.u0);

  const placed: PlacedOpening[] = [];
  for (const cand of wallOpenings) {
    if (placed.length === 0) {
      placed.push(cand);
    } else {
      const prev = placed[placed.length - 1];
      if (cand.u0 >= prev.u1 + 0.06) {
        placed.push(cand);
      }
    }
  }

  const parts: WallPart[] = [];
  let cursor = 0;

  for (let i = 0; i < placed.length; i++) {
    const p = placed[i];
    if (p.u0 - cursor > 0.02) {
      parts.push({
        key: `${wall.id}-pier-${i}`,
        u0: cursor,
        u1: p.u0,
        y0: 0,
        y1: wallHeight,
      });
    }

    if (p.sillH > 0.02) {
      parts.push({
        key: `${wall.id}-sill-${i}`,
        u0: p.u0,
        u1: p.u1,
        y0: 0,
        y1: p.sillH,
      });
    }

    const lintelTop = Math.min(wallHeight, p.topH + LINTEL_H);
    if (lintelTop - p.topH > 0.02) {
      parts.push({
        key: `${wall.id}-lintel-${i}`,
        u0: p.u0,
        u1: p.u1,
        y0: p.topH,
        y1: lintelTop,
        isLintel: true,
      });
    }
    if (wallHeight - lintelTop > 0.02) {
      parts.push({
        key: `${wall.id}-head-${i}`,
        u0: p.u0,
        u1: p.u1,
        y0: lintelTop,
        y1: wallHeight,
      });
    }

    cursor = p.u1;
  }

  if (length - cursor > 0.02) {
    parts.push({
      key: `${wall.id}-pier-end`,
      u0: cursor,
      u1: length,
      y0: 0,
      y1: wallHeight,
    });
  }

  return { wall, x1, z1, x2, z2, length, angleY, openings: placed, parts };
}

/** Extract deduplicated structural column locations from wall corners & junctions. */
function extractColumnNodes(walls: WallSegment2D[], centerX: number, centerZ: number): ColumnNode[] {
  const nodes: ColumnNode[] = [];
  const addPoint = (px: number, py: number, isExternal: boolean) => {
    const x = px - centerX;
    const z = py - centerZ;
    const existing = nodes.find((n) => Math.hypot(n.x - x, n.z - z) < 0.28);
    if (existing) {
      if (isExternal) existing.isExternal = true;
      return;
    }
    nodes.push({
      key: `col-${Math.round(x * 20)}-${Math.round(z * 20)}`,
      x,
      z,
      isExternal,
    });
  };

  for (const w of walls) {
    addPoint(w.start.x, w.start.y, w.isExternal);
    addPoint(w.end.x, w.end.y, w.isExternal);
  }
  return nodes;
}

/**
 * Decomposes rectangular OR L-shaped/multi-wing room layouts into clean roof wings.
 * Guarantees the wider-span wing is always the primary wing so secondary wings tuck cleanly
 * into the primary roof slope with zero protruding ridge or trusses.
 */
function computeRoofWings(
  rooms: Room2D[],
  centerX: number,
  centerZ: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number
): RoofWing[] {
  const bboxW = Math.max(1, maxX - minX);
  const bboxD = Math.max(1, maxY - minY);
  const totalArea = rooms.reduce((acc, r) => acc + Math.max(0, r.width * r.depth), 0);
  const fillRatio = totalArea / (bboxW * bboxD);

  if (fillRatio >= 0.87 || rooms.length <= 1) {
    const ridgeAxis: 'x' | 'z' = bboxW >= bboxD ? 'x' : 'z';
    return [
      {
        key: 'wing-main',
        cx: 0,
        cz: 0,
        wallLen: ridgeAxis === 'x' ? bboxW : bboxD,
        wallSpan: ridgeAxis === 'x' ? bboxD : bboxW,
        ridgeAxis,
        isMain: true,
        attachEnd: 'none',
        inwardOverlap: 0,
      },
    ];
  }

  interface Rect {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
  }

  const decomposeAlongX = (): Rect[] => {
    const xs = Array.from(
      new Set(rooms.flatMap((r) => [Number(r.x.toFixed(2)), Number((r.x + r.width).toFixed(2))]))
    ).sort((a, b) => a - b);

    const strips: Rect[] = [];
    for (let i = 0; i < xs.length - 1; i++) {
      const x0 = xs[i];
      const x1 = xs[i + 1];
      if (x1 - x0 < 0.2) continue;
      const midX = (x0 + x1) / 2;
      const overlapping = rooms.filter((r) => r.x <= midX + 0.02 && r.x + r.width >= midX - 0.02);
      if (overlapping.length === 0) continue;
      const y0 = Math.min(...overlapping.map((r) => r.y));
      const y1 = Math.max(...overlapping.map((r) => r.y + r.depth));
      const prev = strips[strips.length - 1];
      if (prev && Math.abs(prev.y0 - y0) < 0.15 && Math.abs(prev.y1 - y1) < 0.15 && Math.abs(prev.x1 - x0) < 0.15) {
        prev.x1 = x1;
      } else {
        strips.push({ x0, x1, y0, y1 });
      }
    }
    return strips;
  };

  const decomposeAlongY = (): Rect[] => {
    const ys = Array.from(
      new Set(rooms.flatMap((r) => [Number(r.y.toFixed(2)), Number((r.y + r.depth).toFixed(2))]))
    ).sort((a, b) => a - b);

    const strips: Rect[] = [];
    for (let i = 0; i < ys.length - 1; i++) {
      const y0 = ys[i];
      const y1 = ys[i + 1];
      if (y1 - y0 < 0.2) continue;
      const midY = (y0 + y1) / 2;
      const overlapping = rooms.filter((r) => r.y <= midY + 0.02 && r.y + r.depth >= midY - 0.02);
      if (overlapping.length === 0) continue;
      const x0 = Math.min(...overlapping.map((r) => r.x));
      const x1 = Math.max(...overlapping.map((r) => r.x + r.width));
      const prev = strips[strips.length - 1];
      if (prev && Math.abs(prev.x0 - x0) < 0.15 && Math.abs(prev.x1 - x1) < 0.15 && Math.abs(prev.y1 - y0) < 0.15) {
        prev.y1 = y1;
      } else {
        strips.push({ x0, x1, y0, y1 });
      }
    }
    return strips;
  };

  const sx = decomposeAlongX();
  const sy = decomposeAlongY();

  // Score decompositions: prefer fewer wings, and on ties prefer the decomposition
  // whose main wing has the larger area (so the wider block becomes the primary ridge!)
  const scoreDecomp = (rects: Rect[]): number => {
    if (rects.length === 0) return -Infinity;
    const areas = rects.map((r) => (r.x1 - r.x0) * (r.y1 - r.y0)).sort((a, b) => b - a);
    return -rects.length * 10000 + areas[0];
  };

  const chosen = scoreDecomp(sx) >= scoreDecomp(sy) ? sx : sy;

  if (chosen.length <= 1) {
    const ridgeAxis: 'x' | 'z' = bboxW >= bboxD ? 'x' : 'z';
    return [
      {
        key: 'wing-main',
        cx: 0,
        cz: 0,
        wallLen: ridgeAxis === 'x' ? bboxW : bboxD,
        wallSpan: ridgeAxis === 'x' ? bboxD : bboxW,
        ridgeAxis,
        isMain: true,
        attachEnd: 'none',
        inwardOverlap: 0,
      },
    ];
  }

  const sorted = [...chosen].sort(
    (a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)
  );
  const mainRect = sorted[0];
  const mainW = mainRect.x1 - mainRect.x0;
  const mainD = mainRect.y1 - mainRect.y0;
  const mainSpan = Math.min(mainW, mainD);

  return sorted.map((rect, idx) => {
    let { x0, x1, y0, y1 } = rect;
    const isMain = idx === 0;

    if (isMain) {
      const rw = Math.max(1.2, x1 - x0);
      const rd = Math.max(1.2, y1 - y0);
      const ridgeAxis: 'x' | 'z' = rw >= rd ? 'x' : 'z';
      return {
        key: `wing-${idx}`,
        cx: (x0 + x1) / 2 - centerX,
        cz: (y0 + y1) / 2 - centerZ,
        wallLen: ridgeAxis === 'x' ? rw : rd,
        wallSpan: ridgeAxis === 'x' ? rd : rw,
        ridgeAxis,
        isMain: true,
        attachEnd: 'none',
        inwardOverlap: 0,
      };
    }

    // Secondary wing: orient ridge perpendicular to attachment seam & extend strictly to meet main slope
    const rawW = x1 - x0;
    const rawD = y1 - y0;
    let ridgeAxis: 'x' | 'z' = rawW >= rawD ? 'x' : 'z';
    let attachEnd: 'none' | 'minX' | 'maxX' = 'none';
    let inwardOverlap = 0;

    // Remember: when ridgeAxis === 'z', group is rotated by +PI/2 around Y, so local +X maps to world -Z!
    // Check world Z = (y - centerZ): local +X -> world -Z (smaller y), local -X -> world +Z (larger y).
    if (Math.abs(x0 - mainRect.x1) < 0.25) {
      // Secondary projects East (+X) from main's East face -> ridge runs along X, attached at local -X
      ridgeAxis = 'x';
      inwardOverlap = Math.min(rawD * 0.5, mainW * 0.5 - 0.05);
      x0 -= inwardOverlap;
      attachEnd = 'minX';
    } else if (Math.abs(x1 - mainRect.x0) < 0.25) {
      // Secondary projects West (-X) from main's West face -> ridge runs along X, attached at local +X
      ridgeAxis = 'x';
      inwardOverlap = Math.min(rawD * 0.5, mainW * 0.5 - 0.05);
      x1 += inwardOverlap;
      attachEnd = 'maxX';
    } else if (Math.abs(y0 - mainRect.y1) < 0.25) {
      // Secondary projects South (+Z / larger y) from main's South face -> ridge along Z, attached at smaller y (local +X!)
      ridgeAxis = 'z';
      inwardOverlap = Math.min(rawW * 0.5, mainD * 0.5 - 0.05);
      y0 -= inwardOverlap;
      attachEnd = 'maxX';
    } else if (Math.abs(y1 - mainRect.y0) < 0.25) {
      // Secondary projects North (-Z / smaller y) from main's North face -> ridge along Z, attached at larger y (local -X!)
      ridgeAxis = 'z';
      inwardOverlap = Math.min(rawW * 0.5, mainD * 0.5 - 0.05);
      y1 += inwardOverlap;
      attachEnd = 'minX';
    }

    const rw = Math.max(1.2, x1 - x0);
    const rd = Math.max(1.2, y1 - y0);
    // Clamp secondary span so its ridge never exceeds the main roof ridge
    const rawSpan = ridgeAxis === 'x' ? rd : rw;
    const clampedSpan = Math.min(rawSpan, mainSpan);

    return {
      key: `wing-${idx}`,
      cx: (x0 + x1) / 2 - centerX,
      cz: (y0 + y1) / 2 - centerZ,
      wallLen: ridgeAxis === 'x' ? rw : rd,
      wallSpan: clampedSpan,
      ridgeAxis,
      isMain: false,
      attachEnd,
      inwardOverlap: Math.max(0, inwardOverlap),
    };
  });
}

/**
 * Builds a watertight, slope-UV-aligned pitched roof shell (gable or hip).
 * Respects `attachEnd` so an L-shaped secondary wing has NO eaves overhang and NO hip bevel
 * on its inner attached end (tucking cleanly into the main roof slope!).
 */
function createPitchedRoofGeometry(
  xMinRoof: number,
  xMaxRoof: number,
  halfRoofSpan: number,
  rise: number,
  isHip: boolean,
  attachEnd: 'none' | 'minX' | 'maxX'
): THREE.BufferGeometry {
  const hipLeft = isHip && attachEnd !== 'minX';
  const hipRight = isHip && attachEnd !== 'maxX';

  // Ensure ridge endpoints never cross each other even on very short wings
  const roofLen = Math.max(0.2, xMaxRoof - xMinRoof);
  const insetL = hipLeft ? Math.min(halfRoofSpan, roofLen * 0.48) : 0;
  const insetR = hipRight ? Math.min(halfRoofSpan, roofLen * 0.48) : 0;

  let ridgeX0 = xMinRoof + insetL;
  let ridgeX1 = xMaxRoof - insetR;
  if (ridgeX0 > ridgeX1) {
    const mid = (xMinRoof + xMaxRoof) / 2;
    ridgeX0 = mid - 0.02;
    ridgeX1 = mid + 0.02;
  }

  const slopeLen = Math.hypot(halfRoofSpan, rise);

  const fl: [number, number, number] = [xMinRoof, 0, halfRoofSpan];
  const fr: [number, number, number] = [xMaxRoof, 0, halfRoofSpan];
  const br: [number, number, number] = [xMaxRoof, 0, -halfRoofSpan];
  const bl: [number, number, number] = [xMinRoof, 0, -halfRoofSpan];
  const rl: [number, number, number] = [ridgeX0, rise, 0];
  const rr: [number, number, number] = [ridgeX1, rise, 0];

  const positions: number[] = [];
  const uvs: number[] = [];
  const tileScale = 1.6;

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    ua: [number, number],
    ub: [number, number],
    uc: [number, number]
  ) => {
    positions.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
  };

  // Front slope (+Z)
  pushTri(
    fl,
    fr,
    rr,
    [fl[0] / tileScale, 0],
    [fr[0] / tileScale, 0],
    [rr[0] / tileScale, slopeLen / tileScale]
  );
  pushTri(
    fl,
    rr,
    rl,
    [fl[0] / tileScale, 0],
    [rr[0] / tileScale, slopeLen / tileScale],
    [rl[0] / tileScale, slopeLen / tileScale]
  );

  // Back slope (-Z)
  pushTri(
    br,
    bl,
    rl,
    [-br[0] / tileScale, 0],
    [-bl[0] / tileScale, 0],
    [-rl[0] / tileScale, slopeLen / tileScale]
  );
  pushTri(
    br,
    rl,
    rr,
    [-br[0] / tileScale, 0],
    [-rl[0] / tileScale, slopeLen / tileScale],
    [-rr[0] / tileScale, slopeLen / tileScale]
  );

  if (hipRight) {
    const hipSlopeLen = Math.hypot(xMaxRoof - ridgeX1, rise);
    pushTri(
      fr,
      br,
      rr,
      [fr[2] / tileScale, 0],
      [br[2] / tileScale, 0],
      [0, hipSlopeLen / tileScale]
    );
  }

  if (hipLeft) {
    const hipSlopeLen = Math.hypot(ridgeX0 - xMinRoof, rise);
    pushTri(
      bl,
      fl,
      rl,
      [-bl[2] / tileScale, 0],
      [-fl[2] / tileScale, 0],
      [0, hipSlopeLen / tileScale]
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Triangular gable infill geometry (extruded to wall thickness). */
function createGableEndGeometry(span: number, rise: number, thickness: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-span / 2, 0);
  shape.lineTo(span / 2, 0);
  shape.lineTo(0, rise);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -thickness / 2);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) / 1.8, uv.getY(i) / 1.8);
  }
  uv.needsUpdate = true;
  return geo;
}

/** Map BoQ overrideImpacts to affected structural highlight groups. */
function mapOverrideHighlights(impacts?: OverrideImpact[]): OverrideHighlightState {
  const result: OverrideHighlightState = {};
  if (!impacts || impacts.length === 0) return result;

  const escalate = (current: WarningSeverity | undefined, next: WarningSeverity): WarningSeverity =>
    current === 'critical' || next === 'critical' ? 'critical' : 'warning';

  for (const imp of impacts) {
    if (imp.severity === 'info') continue;
    const sev: WarningSeverity = imp.severity;
    const k = String(imp.key);

    if (
      k.includes('cement') ||
      k.includes('water') ||
      k.includes('ballast') ||
      k.includes('sand') ||
      k.includes('hardcore') ||
      k.includes('murram') ||
      k.includes('dpm') ||
      k.includes('dpc') ||
      k.includes('brc')
    ) {
      result.substructure = escalate(result.substructure, sev);
      result.slab = escalate(result.slab, sev);
      result.structure = escalate(result.structure, sev);
    } else if (k.includes('rebar') || k.includes('binding_wire')) {
      result.substructure = escalate(result.substructure, sev);
      result.structure = escalate(result.structure, sev);
    } else if (
      k.includes('stone') ||
      k.includes('block') ||
      k.includes('issb') ||
      k.includes('brick') ||
      k === 'wallUnits'
    ) {
      result.walling = escalate(result.walling, sev);
    } else if (
      k.includes('mabati') ||
      k.includes('tile_pc') ||
      k.includes('ridge') ||
      k.includes('cypress') ||
      k.includes('bluegum') ||
      k.includes('lgs') ||
      k.includes('roof') ||
      k.includes('gutter')
    ) {
      result.roofing = escalate(result.roofing, sev);
    } else {
      result.finishes = escalate(result.finishes, sev);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Sub-Components for Structural Precision
// ---------------------------------------------------------------------------

/** Exact 3D point-to-point timber/steel framing beam (guarantees zero alignment drift). */
const BeamBetween: React.FC<{
  start: [number, number, number];
  end: [number, number, number];
  width: number;
  depth: number;
  tex: ReturnType<typeof getProceduralTextures>;
}> = ({ start, end, width, depth, tex }) => {
  const { mid, len, quat } = useMemo(() => {
    const a = new THREE.Vector3(...start);
    const b = new THREE.Vector3(...end);
    const dir = new THREE.Vector3().subVectors(b, a);
    const length = dir.length();
    const midpoint = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const q = new THREE.Quaternion();
    if (length > 0.001) {
      q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    }
    return { mid: midpoint, len: length, quat: q };
  }, [start, end]);

  if (len < 0.04) return null;

  return (
    <mesh position={mid} quaternion={quat} castShadow>
      <boxGeometry args={[width, len, depth]} />
      <meshStandardMaterial
        map={tex.map}
        roughness={tex.roughness}
        metalness={tex.metalness}
      />
    </mesh>
  );
};

/** Subtle pulsing architectural wireframe cage shown when an override triggers a warning/critical impact. */
const OverridePulseCage: React.FC<{
  width: number;
  height: number;
  depth: number;
  position: [number, number, number];
  severity: WarningSeverity;
}> = ({ width, height, depth, position, severity }) => {
  const matRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const color = severity === 'critical' ? '#ef4444' : '#f59e0b';

  useFrame(({ clock }) => {
    if (matRef.current) {
      const pulse = 0.28 + 0.35 * (0.5 + 0.5 * Math.sin(clock.getElapsedTime() * 3.8));
      matRef.current.opacity = pulse;
    }
  });

  return (
    <mesh position={position} raycast={() => null}>
      <boxGeometry args={[width, height, depth]} />
      <meshBasicMaterial
        ref={matRef}
        color={color}
        wireframe
        transparent
        opacity={0.45}
        depthWrite={false}
      />
    </mesh>
  );
};

/** 3D Reinforced Concrete Column with bright internal 4-bar D12 + D8 stirrups rebar cage. */
const ColumnWithRebar: React.FC<{
  x: number;
  z: number;
  yBottom: number;
  yTop: number;
  size: number;
  isXray: boolean;
  showRebarOnly?: boolean;
  concreteTex: ReturnType<typeof getProceduralTextures>;
}> = ({ x, z, yBottom, yTop, size, isXray, showRebarOnly = false, concreteTex }) => {
  const height = Math.max(0.1, yTop - yBottom);
  const midY = (yBottom + yTop) / 2;
  const barOffset = size * 0.3;
  const stirrupCount = Math.max(2, Math.floor(height / 0.25));
  const stirrupYs = useMemo(() => {
    const arr: number[] = [];
    for (let i = 0; i <= stirrupCount; i++) {
      arr.push(-height / 2 + 0.06 + ((height - 0.12) * i) / stirrupCount);
    }
    return arr;
  }, [height, stirrupCount]);

  return (
    <group position={[x, midY, z]}>
      {!showRebarOnly && (
        <mesh castShadow={!isXray} receiveShadow={!isXray}>
          <boxGeometry args={[size, height, size]} />
          <meshStandardMaterial
            key={isXray ? 'col-xray' : 'col-solid'}
            map={isXray ? undefined : concreteTex.map}
            bumpMap={isXray ? undefined : concreteTex.bumpMap}
            bumpScale={concreteTex.bumpScale}
            color={isXray ? '#c8b8a6' : '#9fa8b2'}
            roughness={0.85}
            transparent={isXray}
            opacity={isXray ? 0.16 : 1}
            depthWrite={!isXray}
          />
        </mesh>
      )}

      {(isXray || showRebarOnly) && (
        <group renderOrder={4}>
          {/* 4 Vertical D12 Ribbed Main Rebar Bars */}
          {(
            [
              [-barOffset, -barOffset],
              [barOffset, -barOffset],
              [barOffset, barOffset],
              [-barOffset, barOffset],
            ] as [number, number][]
          ).map(([bx, bz], idx) => (
            <mesh key={idx} position={[bx, 0, bz]}>
              <cylinderGeometry args={[0.015, 0.015, height + 0.04, 6]} />
              <meshStandardMaterial
                color="#f97316"
                emissive="#ea580c"
                emissiveIntensity={isXray ? 0.55 : 0.14}
                metalness={0.68}
                roughness={0.28}
              />
            </mesh>
          ))}

          {/* D8 Horizontal Stirrup Links */}
          {stirrupYs.map((sy, idx) => (
            <group key={idx} position={[0, sy, 0]}>
              <mesh position={[0, 0, barOffset]}>
                <boxGeometry args={[barOffset * 2 + 0.02, 0.013, 0.013]} />
                <meshStandardMaterial
                  color="#fbbf24"
                  emissive="#d97706"
                  emissiveIntensity={isXray ? 0.48 : 0.1}
                  metalness={0.7}
                  roughness={0.3}
                />
              </mesh>
              <mesh position={[0, 0, -barOffset]}>
                <boxGeometry args={[barOffset * 2 + 0.02, 0.013, 0.013]} />
                <meshStandardMaterial
                  color="#fbbf24"
                  emissive="#d97706"
                  emissiveIntensity={isXray ? 0.48 : 0.1}
                  metalness={0.7}
                  roughness={0.3}
                />
              </mesh>
              <mesh position={[barOffset, 0, 0]}>
                <boxGeometry args={[0.013, 0.013, barOffset * 2]} />
                <meshStandardMaterial
                  color="#fbbf24"
                  emissive="#d97706"
                  emissiveIntensity={isXray ? 0.48 : 0.1}
                  metalness={0.7}
                  roughness={0.3}
                />
              </mesh>
              <mesh position={[-barOffset, 0, 0]}>
                <boxGeometry args={[0.013, 0.013, barOffset * 2]} />
                <meshStandardMaterial
                  color="#fbbf24"
                  emissive="#d97706"
                  emissiveIntensity={isXray ? 0.48 : 0.1}
                  metalness={0.7}
                  roughness={0.3}
                />
              </mesh>
            </group>
          ))}
        </group>
      )}
    </group>
  );
};

/** 3D Framed Window (Steel Casement, Aluminium Sliding, or uPVC Double-Glazed). */
const WindowUnit3D: React.FC<{
  width: number;
  height: number;
  wallThickness: number;
  windowMaterial: MaterialSelections['windowMaterial'];
  isXray: boolean;
}> = ({ width, height, wallThickness, windowMaterial, isXray }) => {
  const frameDepth = wallThickness + 0.025;
  const frameBar = windowMaterial === 'upvc_glazed' ? 0.06 : windowMaterial === 'aluminium_sliding' ? 0.045 : 0.038;
  const frameColor =
    windowMaterial === 'upvc_glazed'
      ? '#f1f5f9'
      : windowMaterial === 'aluminium_sliding'
        ? '#475569'
        : '#27303a';
  const frameMetalness = windowMaterial === 'upvc_glazed' ? 0.05 : windowMaterial === 'aluminium_sliding' ? 0.72 : 0.62;
  const frameRoughness = windowMaterial === 'upvc_glazed' ? 0.32 : windowMaterial === 'aluminium_sliding' ? 0.28 : 0.42;

  const glassColor =
    windowMaterial === 'aluminium_sliding'
      ? '#7cc4e8'
      : windowMaterial === 'upvc_glazed'
        ? '#a7dcf5'
        : '#88bedb';

  const paneCols = width >= 1.7 ? 3 : width >= 1.0 ? 2 : 1;

  return (
    <group>
      {/* Outer Perimeter Frame */}
      <mesh position={[0, height / 2 - frameBar / 2, 0]} castShadow={!isXray}>
        <boxGeometry args={[width, frameBar, frameDepth]} />
        <meshStandardMaterial
          key={isXray ? 'wf-xray' : 'wf-solid'}
          color={frameColor}
          metalness={frameMetalness}
          roughness={frameRoughness}
          transparent={isXray}
          opacity={isXray ? 0.22 : 1}
          depthWrite={!isXray}
        />
      </mesh>
      <mesh position={[0, -height / 2 + frameBar / 2, 0]} castShadow={!isXray}>
        <boxGeometry args={[width, frameBar, frameDepth]} />
        <meshStandardMaterial
          key={isXray ? 'wf-xray' : 'wf-solid'}
          color={frameColor}
          metalness={frameMetalness}
          roughness={frameRoughness}
          transparent={isXray}
          opacity={isXray ? 0.22 : 1}
          depthWrite={!isXray}
        />
      </mesh>
      <mesh position={[-width / 2 + frameBar / 2, 0, 0]} castShadow={!isXray}>
        <boxGeometry args={[frameBar, height - frameBar * 2, frameDepth]} />
        <meshStandardMaterial
          key={isXray ? 'wf-xray' : 'wf-solid'}
          color={frameColor}
          metalness={frameMetalness}
          roughness={frameRoughness}
          transparent={isXray}
          opacity={isXray ? 0.22 : 1}
          depthWrite={!isXray}
        />
      </mesh>
      <mesh position={[width / 2 - frameBar / 2, 0, 0]} castShadow={!isXray}>
        <boxGeometry args={[frameBar, height - frameBar * 2, frameDepth]} />
        <meshStandardMaterial
          key={isXray ? 'wf-xray' : 'wf-solid'}
          color={frameColor}
          metalness={frameMetalness}
          roughness={frameRoughness}
          transparent={isXray}
          opacity={isXray ? 0.22 : 1}
          depthWrite={!isXray}
        />
      </mesh>

      {/* Exterior Concrete/Stone Window Sill */}
      {!isXray && (
        <mesh position={[0, -height / 2 - 0.025, 0]} castShadow receiveShadow>
          <boxGeometry args={[width + 0.08, 0.045, wallThickness + 0.09]} />
          <meshStandardMaterial color="#cbd2d9" roughness={0.82} />
        </mesh>
      )}

      {/* Vertical Mullions */}
      {!isXray &&
        paneCols > 1 &&
        Array.from({ length: paneCols - 1 }).map((_, idx) => {
          const mx = -width / 2 + ((idx + 1) * width) / paneCols;
          return (
            <mesh key={`vm-${idx}`} position={[mx, 0, 0]} castShadow>
              <boxGeometry args={[frameBar * 0.85, height - frameBar * 2, frameDepth * 0.78]} />
              <meshStandardMaterial color={frameColor} metalness={frameMetalness} roughness={frameRoughness} />
            </mesh>
          );
        })}

      {/* Steel Casement Horizontal Transom & Kenyan Burglar-Bar Grid */}
      {!isXray && windowMaterial === 'steel_casement' && (
        <>
          <mesh position={[0, height * 0.2, 0]}>
            <boxGeometry args={[width - frameBar * 2, 0.025, frameDepth * 0.7]} />
            <meshStandardMaterial color={frameColor} metalness={0.65} roughness={0.4} />
          </mesh>
          <mesh position={[0, -height * 0.16, 0]}>
            <boxGeometry args={[width - frameBar * 2, 0.018, 0.02]} />
            <meshStandardMaterial color={frameColor} metalness={0.65} roughness={0.4} />
          </mesh>
        </>
      )}

      {/* uPVC Upper Fanlight Transom */}
      {!isXray && windowMaterial === 'upvc_glazed' && height > 1.1 && (
        <mesh position={[0, height * 0.24, 0]}>
          <boxGeometry args={[width - frameBar * 2, 0.045, frameDepth * 0.82]} />
          <meshStandardMaterial color={frameColor} roughness={0.3} />
        </mesh>
      )}

      {/* Reflective Tinted Glass Pane */}
      <mesh>
        <boxGeometry args={[Math.max(0.1, width - frameBar * 2), Math.max(0.1, height - frameBar * 2), 0.018]} />
        <meshPhysicalMaterial
          key={isXray ? 'wg-xray' : 'wg-solid'}
          color={glassColor}
          transparent
          opacity={isXray ? 0.1 : 0.48}
          roughness={0.08}
          metalness={0.18}
          reflectivity={0.9}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
};

/** 3D Framed Door (Mahogany Hardwood, Steel Security, Flush Timber, or Upper Balcony French Door). */
const DoorUnit3D: React.FC<{
  width: number;
  height: number;
  wallThickness: number;
  doorMaterial: MaterialSelections['doorMaterial'];
  isUpperExternalBalcony: boolean;
  isXray: boolean;
}> = ({ width, height, wallThickness, doorMaterial, isUpperExternalBalcony, isXray }) => {
  const frameDepth = wallThickness + 0.03;
  const jamb = 0.055;

  if (isUpperExternalBalcony) {
    return (
      <group>
        <WindowUnit3D
          width={width}
          height={height}
          wallThickness={wallThickness}
          windowMaterial="aluminium_sliding"
          isXray={isXray}
        />
        {!isXray && (
          <group position={[0, -height / 2 + 0.52, wallThickness / 2 + 0.09]}>
            <mesh position={[0, 0.48, 0]}>
              <boxGeometry args={[width + 0.1, 0.035, 0.04]} />
              <meshStandardMaterial color="#1e293b" metalness={0.75} roughness={0.3} />
            </mesh>
            <mesh position={[0, -0.42, 0]}>
              <boxGeometry args={[width + 0.1, 0.025, 0.03]} />
              <meshStandardMaterial color="#1e293b" metalness={0.75} roughness={0.3} />
            </mesh>
            {Array.from({ length: Math.max(4, Math.floor(width / 0.16)) }).map((_, i, arr) => {
              const bx = -width / 2 + (i * width) / (arr.length - 1);
              return (
                <mesh key={i} position={[bx, 0.03, 0]}>
                  <boxGeometry args={[0.016, 0.9, 0.016]} />
                  <meshStandardMaterial color="#334155" metalness={0.72} roughness={0.35} />
                </mesh>
              );
            })}
          </group>
        )}
      </group>
    );
  }

  const leafColor =
    doorMaterial === 'mahogany_hardwood'
      ? '#5b2818'
      : doorMaterial === 'steel_security'
        ? '#2d3748'
        : '#a9774b';
  const frameColor =
    doorMaterial === 'mahogany_hardwood'
      ? '#3e1a0f'
      : doorMaterial === 'steel_security'
        ? '#1e2530'
        : '#7c5332';
  const metalness = doorMaterial === 'steel_security' ? 0.65 : 0.06;
  const roughness = doorMaterial === 'steel_security' ? 0.36 : 0.58;
  const handleColor = doorMaterial === 'mahogany_hardwood' ? '#d4af37' : '#cbd5e1';

  const leafW = Math.max(0.3, width - jamb * 2);
  const leafH = Math.max(0.8, height - jamb);

  return (
    <group>
      {/* Door Jambs & Head */}
      <mesh position={[0, height / 2 - jamb / 2, 0]} castShadow={!isXray}>
        <boxGeometry args={[width, jamb, frameDepth]} />
        <meshStandardMaterial
          key={isXray ? 'df-xray' : 'df-solid'}
          color={frameColor}
          metalness={metalness}
          roughness={roughness}
          transparent={isXray}
          opacity={isXray ? 0.18 : 1}
          depthWrite={!isXray}
        />
      </mesh>
      <mesh position={[-width / 2 + jamb / 2, 0, 0]} castShadow={!isXray}>
        <boxGeometry args={[jamb, height, frameDepth]} />
        <meshStandardMaterial
          key={isXray ? 'df-xray' : 'df-solid'}
          color={frameColor}
          metalness={metalness}
          roughness={roughness}
          transparent={isXray}
          opacity={isXray ? 0.18 : 1}
          depthWrite={!isXray}
        />
      </mesh>
      <mesh position={[width / 2 - jamb / 2, 0, 0]} castShadow={!isXray}>
        <boxGeometry args={[jamb, height, frameDepth]} />
        <meshStandardMaterial
          key={isXray ? 'df-xray' : 'df-solid'}
          color={frameColor}
          metalness={metalness}
          roughness={roughness}
          transparent={isXray}
          opacity={isXray ? 0.18 : 1}
          depthWrite={!isXray}
        />
      </mesh>

      {/* Main Door Leaf */}
      <mesh position={[0, -jamb / 2, 0]} castShadow={!isXray} receiveShadow={!isXray}>
        <boxGeometry args={[leafW, leafH, 0.05]} />
        <meshStandardMaterial
          key={isXray ? 'dl-xray' : 'dl-solid'}
          color={leafColor}
          metalness={metalness}
          roughness={roughness}
          transparent={isXray}
          opacity={isXray ? 0.14 : 1}
          depthWrite={!isXray}
        />
      </mesh>

      {/* Decorative Raised Panels / Security Ribs / Handles (hidden in X-Ray to avoid clutter) */}
      {!isXray && (
        <>
          {doorMaterial === 'mahogany_hardwood' && (
            <>
              <mesh position={[0, height * 0.16, 0]}>
                <boxGeometry args={[leafW * 0.66, leafH * 0.3, 0.068]} />
                <meshStandardMaterial color="#6e3220" roughness={0.5} />
              </mesh>
              <mesh position={[0, -height * 0.2, 0]}>
                <boxGeometry args={[leafW * 0.66, leafH * 0.28, 0.068]} />
                <meshStandardMaterial color="#6e3220" roughness={0.5} />
              </mesh>
            </>
          )}

          {doorMaterial === 'steel_security' && (
            <>
              {[-0.55, -0.2, 0.15, 0.5].map((ry, idx) => (
                <mesh key={idx} position={[0, ry, 0]}>
                  <boxGeometry args={[leafW * 0.84, 0.04, 0.066]} />
                  <meshStandardMaterial color="#475569" metalness={0.75} roughness={0.3} />
                </mesh>
              ))}
            </>
          )}

          <mesh position={[leafW * 0.36, -0.05, 0.05]}>
            <boxGeometry args={[0.12, 0.025, 0.04]} />
            <meshStandardMaterial color={handleColor} metalness={0.85} roughness={0.22} />
          </mesh>
          <mesh position={[leafW * 0.36, -0.05, -0.05]}>
            <boxGeometry args={[0.12, 0.025, 0.04]} />
            <meshStandardMaterial color={handleColor} metalness={0.85} roughness={0.22} />
          </mesh>

          <mesh position={[0, -height / 2 + 0.012, 0]} receiveShadow>
            <boxGeometry args={[width + 0.04, 0.024, wallThickness + 0.06]} />
            <meshStandardMaterial color="#94a3b8" roughness={0.75} />
          </mesh>
        </>
      )}
    </group>
  );
};

/**
 * Full 3D Structural Roof Wing (Trusses + Purlins + Gable/Hip Cover + Fascia + Gutters + Downpipes).
 * Every single rafter, hip jack truss, and purlin is mathematically clipped strictly inside
 * the exact hip/gable slope envelope (with >= 0.09m clearance underneath the roof cover).
 */
const PitchedRoofWing3D: React.FC<{
  wing: RoofWing;
  eavesY: number;
  roofPitchDeg: number;
  eavesOverhangM: number;
  roofType: 'gable' | 'hip';
  materials: MaterialSelections;
  stage: ConstructionStage;
  renderStyle: RenderStyle;
  showRawMasonry: boolean;
  coverExplodeDeltaY: number;
  eavesDownpipeDrop: number;
}> = ({
  wing,
  eavesY,
  roofPitchDeg,
  eavesOverhangM,
  roofType,
  materials,
  stage,
  renderStyle,
  showRawMasonry,
  coverExplodeDeltaY,
  eavesDownpipeDrop,
}) => {
  const isXray = renderStyle === 'xray_structural';
  const isHip = roofType === 'hip';
  const rad = (Math.min(48, Math.max(8, roofPitchDeg)) * Math.PI) / 180;
  const tanRad = Math.tan(rad);

  // Outer roof cover X extents (no outer eaves overhang on an attached inner end!)
  const xMinWall = -wing.wallLen / 2;
  const xMaxWall = wing.wallLen / 2;
  const xMinRoof = wing.attachEnd === 'minX' ? xMinWall : xMinWall - eavesOverhangM;
  const xMaxRoof = wing.attachEnd === 'maxX' ? xMaxWall : xMaxWall + eavesOverhangM;
  const roofLen = Math.max(0.4, xMaxRoof - xMinRoof);
  const roofMidX = (xMinRoof + xMaxRoof) / 2;

  const roofSpan = wing.wallSpan + eavesOverhangM * 2;
  const halfRoofSpan = roofSpan / 2;
  const halfWallSpan = wing.wallSpan / 2;

  const rise = halfRoofSpan * tanRad;
  const wallRise = halfWallSpan * tanRad;
  const eavesDrop = eavesOverhangM * tanRad;
  const slopeHalfLen = Math.hypot(halfRoofSpan, rise);

  // Exposed wall zone (excludes the inward overlap inside the main wing so zero framing pokes through main roof!)
  const exposedXMin = wing.attachEnd === 'minX' ? xMinWall + wing.inwardOverlap : xMinWall;
  const exposedXMax = wing.attachEnd === 'maxX' ? xMaxWall - wing.inwardOverlap : xMaxWall;
  const exposedLen = Math.max(0.2, exposedXMax - exposedXMin);
  const exposedMidX = (exposedXMin + exposedXMax) / 2;

  // Exact hip ridge endpoints matching createPitchedRoofGeometry
  const hipLeft = isHip && wing.attachEnd !== 'minX';
  const hipRight = isHip && wing.attachEnd !== 'maxX';
  const insetL = hipLeft ? Math.min(halfRoofSpan, roofLen * 0.48) : 0;
  const insetR = hipRight ? Math.min(halfRoofSpan, roofLen * 0.48) : 0;
  let ridgeX0 = xMinRoof + insetL;
  let ridgeX1 = xMaxRoof - insetR;
  if (ridgeX0 > ridgeX1) {
    const mid = roofMidX;
    ridgeX0 = mid - 0.02;
    ridgeX1 = mid + 0.02;
  }

  // Exact slope tangent on left & right hip faces
  const hipTanL = hipLeft ? rise / Math.max(0.05, ridgeX0 - xMinRoof) : tanRad;
  const hipTanR = hipRight ? rise / Math.max(0.05, xMaxRoof - ridgeX1) : tanRad;

  const trussTexKind: TextureKind =
    materials.roofTruss === 'cypress_timber'
      ? 'timber_cypress'
      : materials.roofTruss === 'bluegum_timber'
        ? 'timber_bluegum'
        : 'lgs_steel';
  const trussTex = useMemo(() => getProceduralTextures(trussTexKind, 2, 1), [trussTexKind]);

  const roofTexKind: TextureKind =
    materials.roofCover === 'flat_rc_slab' ? 'mabati_box_g28' : materials.roofCover;
  const roofTex = useMemo(() => getProceduralTextures(roofTexKind, 1, 1), [roofTexKind]);

  const gableTexKind: TextureKind =
    stage === 7 && !showRawMasonry ? 'plaster_stucco' : materials.wallMaterial;
  const gableTex = useMemo(() => getProceduralTextures(gableTexKind, 1, 1), [gableTexKind]);
  const gableColor = stage === 7 && !showRawMasonry ? materials.exteriorPaintHex : '#ffffff';

  const roofGeo = useMemo(
    () =>
      createPitchedRoofGeometry(
        xMinRoof,
        xMaxRoof,
        halfRoofSpan,
        rise,
        isHip,
        wing.attachEnd
      ),
    [xMinRoof, xMaxRoof, halfRoofSpan, rise, isHip, wing.attachEnd]
  );

  const gableGeo = useMemo(
    () => (!isHip ? createGableEndGeometry(wing.wallSpan, wallRise, 0.2) : null),
    [isHip, wing.wallSpan, wallRise]
  );

  useEffect(() => {
    return () => {
      roofGeo.dispose();
    };
  }, [roofGeo]);

  useEffect(() => {
    return () => {
      gableGeo?.dispose();
    };
  }, [gableGeo]);

  const roofBaseY = eavesY - eavesDrop;
  const coverRef = useRef<THREE.Group | null>(null);
  const coverOffsetProgress = useRef(0);

  useFrame((_, delta) => {
    const speed = Math.min(1, delta * 5.5);
    coverOffsetProgress.current += (coverExplodeDeltaY - coverOffsetProgress.current) * speed;
    if (coverRef.current) {
      coverRef.current.position.y = roofBaseY + 0.16 + coverOffsetProgress.current;
    }
  });

  // Compute truss X positions strictly inside exposed wall zone (spaced ~1.2m)
  const trussXs = useMemo(() => {
    const startX = exposedXMin + 0.22;
    const endX = exposedXMax - 0.22;
    if (endX <= startX + 0.1) return [(exposedXMin + exposedXMax) / 2];
    const spanLen = endX - startX;
    const count = Math.max(2, Math.round(spanLen / 1.2) + 1);
    const xs: number[] = [];
    for (let i = 0; i < count; i++) {
      xs.push(startX + (spanLen * i) / (count - 1));
    }
    return xs;
  }, [exposedXMin, exposedXMax]);

  // Purlin fractions up the slope (kept strictly between wall edge and near-ridge)
  const purlinFractions = useMemo(() => {
    const count = Math.max(2, Math.min(6, Math.round(slopeHalfLen / 1.0)));
    const arr: number[] = [];
    for (let i = 1; i <= count; i++) {
      arr.push(0.14 + ((0.84 - 0.14) * i) / (count + 0.2));
    }
    return arr;
  }, [slopeHalfLen]);

  const memberT = materials.roofTruss === 'light_gauge_steel' ? 0.05 : 0.068;
  const memberD = materials.roofTruss === 'light_gauge_steel' ? 0.08 : 0.095;
  const rotY = wing.ridgeAxis === 'z' ? Math.PI / 2 : 0;

  // Exposed eaves X range for fascia & gutters (never enters main wing on L-shapes!)
  const fasciaXMin = wing.attachEnd === 'minX' ? exposedXMin : xMinRoof;
  const fasciaXMax = wing.attachEnd === 'maxX' ? exposedXMax : xMaxRoof;
  const fasciaLen = Math.max(0.2, fasciaXMax - fasciaXMin);
  const fasciaMidX = (fasciaXMin + fasciaXMax) / 2;

  // Safe ridge board inside framing envelope
  const ridgeBoardX0 = Math.max(exposedXMin + 0.15, ridgeX0 + (hipLeft ? 0.08 : 0.15));
  const ridgeBoardX1 = Math.min(exposedXMax - 0.15, ridgeX1 - (hipRight ? 0.08 : 0.15));
  const ridgeBoardLen = Math.max(0, ridgeBoardX1 - ridgeBoardX0);

  return (
    <group position={[wing.cx, 0, wing.cz]} rotation={[0, rotY, 0]}>
      {/* ================================================================= */}
      {/* STRUCTURAL 3D ROOF TRUSSES (strictly inside roof cover envelope!) */}
      {/* ================================================================= */}
      <group position={[0, eavesY, 0]}>
        {/* Wall Plates along exposed eaves (inset strictly beneath roof cover) */}
        {[-halfWallSpan + 0.09, halfWallSpan - 0.09].map((zp, idx) => (
          <mesh key={`wp-${idx}`} position={[exposedMidX, 0.03, zp]} castShadow>
            <boxGeometry args={[Math.max(0.2, exposedLen - 0.28), 0.06, 0.1]} />
            <meshStandardMaterial
              map={trussTex.map}
              roughness={trussTex.roughness}
              metalness={trussTex.metalness}
            />
          </mesh>
        ))}

        {/* Continuous Ridge Board (strictly below ridge peak) */}
        {ridgeBoardLen > 0.12 && (
          <mesh
            position={[(ridgeBoardX0 + ridgeBoardX1) / 2, wallRise - 0.09, 0]}
            castShadow
          >
            <boxGeometry args={[ridgeBoardLen, 0.11, 0.05]} />
            <meshStandardMaterial
              map={trussTex.map}
              roughness={trussTex.roughness}
              metalness={trussTex.metalness}
            />
          </mesh>
        )}

        {/* Diagonal Hip Rafters on exposed hip corners (mathematically tucked 12cm under hip seam) */}
        {hipLeft && (
          <>
            <BeamBetween
              start={[xMinWall + 0.14, 0.03, halfWallSpan - 0.12]}
              end={[ridgeX0 + 0.04, wallRise - 0.06, 0]}
              width={memberT}
              depth={memberD}
              tex={trussTex}
            />
            <BeamBetween
              start={[xMinWall + 0.14, 0.03, -halfWallSpan + 0.12]}
              end={[ridgeX0 + 0.04, wallRise - 0.06, 0]}
              width={memberT}
              depth={memberD}
              tex={trussTex}
            />
          </>
        )}
        {hipRight && (
          <>
            <BeamBetween
              start={[xMaxWall - 0.14, 0.03, halfWallSpan - 0.12]}
              end={[ridgeX1 - 0.04, wallRise - 0.06, 0]}
              width={memberT}
              depth={memberD}
              tex={trussTex}
            />
            <BeamBetween
              start={[xMaxWall - 0.14, 0.03, -halfWallSpan + 0.12]}
              end={[ridgeX1 - 0.04, wallRise - 0.06, 0]}
              width={memberT}
              depth={memberD}
              tex={trussTex}
            />
          </>
        )}

        {/* Engineering Trusses at 1.2m Centers — Full King-Post under ridge, Truncated Trapezoid under hip ends */}
        {trussXs.map((tx, idx) => {
          // Exact hip ceiling height above eavesY at this X
          const hLeft = hipLeft ? (tx - xMinRoof) * hipTanL - eavesDrop : Infinity;
          const hRight = hipRight ? (xMaxRoof - tx) * hipTanR - eavesDrop : Infinity;
          const hHipLimit = Math.min(hLeft, hRight);

          // Skip trusses too close to hip eave corner where clearance < 0.42m
          if (hHipLimit < 0.42) return null;

          const isTruncatedHip = hHipLimit < wallRise - 0.08;
          const eaveZ = halfWallSpan - 0.1;

          if (!isTruncatedHip) {
            // Full triangular king-post truss strictly inside side slopes
            const apexY = wallRise - 0.06;
            const midZ = eaveZ * 0.48;
            const midY = apexY * 0.52;
            return (
              <group key={`truss-${idx}`}>
                {/* Bottom Tie Beam */}
                <mesh position={[tx, 0.05, 0]} castShadow>
                  <boxGeometry args={[memberT, memberD * 0.9, eaveZ * 2]} />
                  <meshStandardMaterial
                    map={trussTex.map}
                    roughness={trussTex.roughness}
                    metalness={trussTex.metalness}
                  />
                </mesh>

                {/* Central Vertical King Post */}
                {apexY > 0.35 && (
                  <mesh position={[tx, apexY / 2 + 0.04, 0]} castShadow>
                    <boxGeometry args={[memberT, Math.max(0.1, apexY - 0.08), memberD * 0.8]} />
                    <meshStandardMaterial
                      map={trussTex.map}
                      roughness={trussTex.roughness}
                      metalness={trussTex.metalness}
                    />
                  </mesh>
                )}

                {/* Principal Rafters (exact point-to-point, zero overhang poke-through) */}
                <BeamBetween
                  start={[tx, 0.04, eaveZ]}
                  end={[tx, apexY, 0]}
                  width={memberT}
                  depth={memberD}
                  tex={trussTex}
                />
                <BeamBetween
                  start={[tx, 0.04, -eaveZ]}
                  end={[tx, apexY, 0]}
                  width={memberT}
                  depth={memberD}
                  tex={trussTex}
                />

                {/* Diagonal Web Struts */}
                {apexY > 0.65 && (
                  <>
                    <BeamBetween
                      start={[tx, 0.07, 0]}
                      end={[tx, midY, midZ]}
                      width={memberT * 0.8}
                      depth={memberD * 0.7}
                      tex={trussTex}
                    />
                    <BeamBetween
                      start={[tx, 0.07, 0]}
                      end={[tx, midY, -midZ]}
                      width={memberT * 0.8}
                      depth={memberD * 0.7}
                      tex={trussTex}
                    />
                  </>
                )}
              </group>
            );
          }

          // Truncated Hip Jack Truss: horizontal collar strictly 0.12m below hip slope
          const yCollar = Math.max(0.2, hHipLimit - 0.12);
          const zValley = Math.max(0.14, halfRoofSpan - (hHipLimit + eavesDrop) / tanRad);
          const zCollar = Math.min(eaveZ - 0.25, zValley);
          if (zCollar <= 0.12) return null;

          return (
            <group key={`htruss-${idx}`}>
              {/* Bottom Tie Beam */}
              <mesh position={[tx, 0.05, 0]} castShadow>
                <boxGeometry args={[memberT, memberD * 0.9, eaveZ * 2]} />
                <meshStandardMaterial
                  map={trussTex.map}
                  roughness={trussTex.roughness}
                  metalness={trussTex.metalness}
                />
              </mesh>
              {/* Flat Top Collar Beam strictly inside hip slope */}
              <mesh position={[tx, yCollar, 0]} castShadow>
                <boxGeometry args={[memberT, memberD * 0.8, zCollar * 2]} />
                <meshStandardMaterial
                  map={trussTex.map}
                  roughness={trussTex.roughness}
                  metalness={trussTex.metalness}
                />
              </mesh>
              {/* Two Angled Side Jack Rafters */}
              <BeamBetween
                start={[tx, 0.04, eaveZ]}
                end={[tx, yCollar, zCollar]}
                width={memberT}
                depth={memberD * 0.88}
                tex={trussTex}
              />
              <BeamBetween
                start={[tx, 0.04, -eaveZ]}
                end={[tx, yCollar, -zCollar]}
                width={memberT}
                depth={memberD * 0.88}
                tex={trussTex}
              />
              {/* Vertical Web Posts under Collar Ends */}
              {yCollar > 0.35 && (
                <>
                  <mesh position={[tx, yCollar / 2 + 0.03, zCollar * 0.65]}>
                    <boxGeometry args={[memberT * 0.8, yCollar - 0.06, memberD * 0.7]} />
                    <meshStandardMaterial
                      map={trussTex.map}
                      roughness={trussTex.roughness}
                      metalness={trussTex.metalness}
                    />
                  </mesh>
                  <mesh position={[tx, yCollar / 2 + 0.03, -zCollar * 0.65]}>
                    <boxGeometry args={[memberT * 0.8, yCollar - 0.06, memberD * 0.7]} />
                    <meshStandardMaterial
                      map={trussTex.map}
                      roughness={trussTex.roughness}
                      metalness={trussTex.metalness}
                    />
                  </mesh>
                </>
              )}
            </group>
          );
        })}

        {/* Horizontal Side-Slope Purlins strictly clipped inside hip pyramid & exposed zone */}
        {purlinFractions.map((frac, idx) => {
          const pz = (1 - frac) * (halfWallSpan - 0.16);
          const hSlope = (halfRoofSpan - pz) * tanRad - eavesDrop;
          const py = hSlope + 0.045; // Top edge at hSlope + 0.075 < roof shell at hSlope + 0.16

          const xMinHip = hipLeft
            ? xMinRoof + (hSlope + eavesDrop) / hipTanL + 0.28
            : exposedXMin + 0.18;
          const xMaxHip = hipRight
            ? xMaxRoof - (hSlope + eavesDrop) / hipTanR - 0.28
            : exposedXMax - 0.18;

          const pX0 = Math.max(exposedXMin + 0.12, xMinHip);
          const pX1 = Math.min(exposedXMax - 0.12, xMaxHip);
          const pLen = pX1 - pX0;
          if (pLen < 0.28) return null;
          const pMidX = (pX0 + pX1) / 2;

          return (
            <React.Fragment key={`purlin-${idx}`}>
              <mesh position={[pMidX, py, pz]} rotation={[rad, 0, 0]}>
                <boxGeometry args={[pLen, 0.045, 0.06]} />
                <meshStandardMaterial
                  map={trussTex.map}
                  roughness={trussTex.roughness}
                  metalness={trussTex.metalness}
                />
              </mesh>
              <mesh position={[pMidX, py, -pz]} rotation={[-rad, 0, 0]}>
                <boxGeometry args={[pLen, 0.045, 0.06]} />
                <meshStandardMaterial
                  map={trussTex.map}
                  roughness={trussTex.roughness}
                  metalness={trussTex.metalness}
                />
              </mesh>
            </React.Fragment>
          );
        })}

        {/* Horizontal Hip-End Purlins strictly clipped inside the left/right hip triangles */}
        {purlinFractions.map((frac, idx) => {
          const hSlope = frac * (wallRise - 0.25);
          if (hSlope < 0.2) return null;
          const py = hSlope + 0.045;
          const zHalfClip = halfRoofSpan - (hSlope + eavesDrop) / tanRad - 0.28;
          if (zHalfClip < 0.2) return null;

          const pxLeft = xMinRoof + (hSlope + eavesDrop) / hipTanL + 0.08;
          const pxRight = xMaxRoof - (hSlope + eavesDrop) / hipTanR - 0.08;

          return (
            <React.Fragment key={`hpurlin-${idx}`}>
              {hipLeft && pxLeft > xMinWall + 0.15 && (
                <mesh position={[pxLeft, py, 0]} rotation={[0, 0, -rad]}>
                  <boxGeometry args={[0.06, 0.045, zHalfClip * 2]} />
                  <meshStandardMaterial
                    map={trussTex.map}
                    roughness={trussTex.roughness}
                    metalness={trussTex.metalness}
                  />
                </mesh>
              )}
              {hipRight && pxRight < xMaxWall - 0.15 && (
                <mesh position={[pxRight, py, 0]} rotation={[0, 0, rad]}>
                  <boxGeometry args={[0.06, 0.045, zHalfClip * 2]} />
                  <meshStandardMaterial
                    map={trussTex.map}
                    roughness={trussTex.roughness}
                    metalness={trussTex.metalness}
                  />
                </mesh>
              )}
            </React.Fragment>
          );
        })}

        {/* Gable End Triangular Masonry Infill Walls (only on unattached exposed ends) */}
        {!isHip && gableGeo && (
          <>
            {wing.attachEnd !== 'minX' && (
              <mesh
                geometry={gableGeo}
                position={[xMinWall + 0.1, 0, 0]}
                rotation={[0, Math.PI / 2, 0]}
                castShadow={!isXray}
                receiveShadow={!isXray}
              >
                <meshStandardMaterial
                  key={isXray ? 'gable-xray' : 'gable-solid'}
                  map={isXray ? undefined : gableTex.map}
                  bumpMap={isXray ? undefined : gableTex.bumpMap}
                  bumpScale={gableTex.bumpScale}
                  color={isXray ? '#c8b8a6' : gableColor}
                  roughness={gableTex.roughness}
                  transparent={isXray}
                  opacity={isXray ? 0.14 : 1}
                  depthWrite={!isXray}
                />
              </mesh>
            )}
            {wing.attachEnd !== 'maxX' && (
              <mesh
                geometry={gableGeo}
                position={[xMaxWall - 0.1, 0, 0]}
                rotation={[0, Math.PI / 2, 0]}
                castShadow={!isXray}
                receiveShadow={!isXray}
              >
                <meshStandardMaterial
                  key={isXray ? 'gable-xray' : 'gable-solid'}
                  map={isXray ? undefined : gableTex.map}
                  bumpMap={isXray ? undefined : gableTex.bumpMap}
                  bumpScale={gableTex.bumpScale}
                  color={isXray ? '#c8b8a6' : gableColor}
                  roughness={gableTex.roughness}
                  transparent={isXray}
                  opacity={isXray ? 0.14 : 1}
                  depthWrite={!isXray}
                />
              </mesh>
            )}
          </>
        )}
      </group>

      {/* ================================================================= */}
      {/* ROOF COVER SHEETS / TILES + RIDGE CAPS + FASCIA + PVC GUTTERS     */}
      {/* ================================================================= */}
      <group ref={coverRef} position={[0, roofBaseY + 0.16, 0]}>
        {/* Main Textured Pitched Roof Shell */}
        <mesh geometry={roofGeo} castShadow={!isXray} receiveShadow={!isXray}>
          <meshStandardMaterial
            key={isXray ? 'roof-xray' : 'roof-solid'}
            map={isXray ? undefined : roofTex.map}
            bumpMap={isXray ? undefined : roofTex.bumpMap}
            bumpScale={roofTex.bumpScale}
            color={isXray ? '#c8b8a6' : materials.roofColorHex}
            roughness={roofTex.roughness}
            metalness={roofTex.metalness}
            side={THREE.DoubleSide}
            transparent={isXray}
            opacity={isXray ? 0.16 : 1}
            depthWrite={!isXray}
          />
        </mesh>

        {/* Main Ridge Cap */}
        <mesh position={[(ridgeX0 + ridgeX1) / 2, rise + 0.045, 0]} castShadow={!isXray}>
          <boxGeometry args={[Math.max(0.2, ridgeX1 - ridgeX0 + 0.08), 0.08, 0.24]} />
          <meshStandardMaterial
            key={isXray ? 'rcap-xray' : 'rcap-solid'}
            color={materials.roofColorHex}
            roughness={roofTex.roughness}
            metalness={roofTex.metalness}
            transparent={isXray}
            opacity={isXray ? 0.24 : 1}
            depthWrite={!isXray}
          />
        </mesh>

        {/* Hip Diagonal Ridge Caps (only on exposed hipped ends) */}
        {(
          [
            ...(hipLeft
              ? ([
                  [xMinRoof, halfRoofSpan, ridgeX0, 0],
                  [xMinRoof, -halfRoofSpan, ridgeX0, 0],
                ] as [number, number, number, number][])
              : []),
            ...(hipRight
              ? ([
                  [xMaxRoof, halfRoofSpan, ridgeX1, 0],
                  [xMaxRoof, -halfRoofSpan, ridgeX1, 0],
                ] as [number, number, number, number][])
              : []),
          ] as [number, number, number, number][]
        ).map(([ex, ez, rx, rz], idx) => {
          const dx = rx - ex;
          const dy = rise;
          const dz = rz - ez;
          const len = Math.hypot(dx, dy, dz);
          const dir = new THREE.Vector3(dx, dy, dz).normalize();
          const quat = new THREE.Quaternion().setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            dir
          );
          return (
            <mesh
              key={`hipcap-${idx}`}
              position={[(ex + rx) / 2, rise / 2 + 0.035, (ez + rz) / 2]}
              quaternion={quat}
            >
              <boxGeometry args={[0.16, len, 0.14]} />
              <meshStandardMaterial
                key={isXray ? 'hcap-xray' : 'hcap-solid'}
                color={materials.roofColorHex}
                roughness={roofTex.roughness}
                metalness={roofTex.metalness}
                transparent={isXray}
                opacity={isXray ? 0.24 : 1}
                depthWrite={!isXray}
              />
            </mesh>
          );
        })}

        {/* Fascia Boards (Trim Color) strictly along exposed eaves */}
        <mesh position={[fasciaMidX, -0.07, halfRoofSpan]} castShadow={!isXray}>
          <boxGeometry args={[fasciaLen + 0.04, 0.2, 0.035]} />
          <meshStandardMaterial color={materials.trimColorHex} roughness={0.62} />
        </mesh>
        <mesh position={[fasciaMidX, -0.07, -halfRoofSpan]} castShadow={!isXray}>
          <boxGeometry args={[fasciaLen + 0.04, 0.2, 0.035]} />
          <meshStandardMaterial color={materials.trimColorHex} roughness={0.62} />
        </mesh>
        {hipRight && (
          <mesh position={[xMaxRoof, -0.07, 0]} castShadow={!isXray}>
            <boxGeometry args={[0.035, 0.2, roofSpan + 0.04]} />
            <meshStandardMaterial color={materials.trimColorHex} roughness={0.62} />
          </mesh>
        )}
        {hipLeft && (
          <mesh position={[xMinRoof, -0.07, 0]} castShadow={!isXray}>
            <boxGeometry args={[0.035, 0.2, roofSpan + 0.04]} />
            <meshStandardMaterial color={materials.trimColorHex} roughness={0.62} />
          </mesh>
        )}

        {/* Gable Rake Bargeboards (only on unattached exposed ends) */}
        {!isHip &&
          [
            ...(wing.attachEnd !== 'minX' ? [xMinRoof] : []),
            ...(wing.attachEnd !== 'maxX' ? [xMaxRoof] : []),
          ].map((gx, gIdx) => (
            <React.Fragment key={`barge-${gIdx}`}>
              <mesh
                position={[gx, rise / 2 - 0.03, halfRoofSpan / 2]}
                rotation={[rad, 0, 0]}
                castShadow={!isXray}
              >
                <boxGeometry args={[0.04, 0.2, slopeHalfLen + 0.08]} />
                <meshStandardMaterial color={materials.trimColorHex} roughness={0.62} />
              </mesh>
              <mesh
                position={[gx, rise / 2 - 0.03, -halfRoofSpan / 2]}
                rotation={[-rad, 0, 0]}
                castShadow={!isXray}
              >
                <boxGeometry args={[0.04, 0.2, slopeHalfLen + 0.08]} />
                <meshStandardMaterial color={materials.trimColorHex} roughness={0.62} />
              </mesh>
            </React.Fragment>
          ))}

        {/* Kenya Building Code 2024: PVC Stormwater Gutters along exposed eaves */}
        <mesh position={[fasciaMidX, -0.1, halfRoofSpan + 0.065]} castShadow={!isXray}>
          <boxGeometry args={[fasciaLen + 0.12, 0.095, 0.11]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.35} metalness={0.12} />
        </mesh>
        <mesh position={[fasciaMidX, -0.1, -halfRoofSpan - 0.065]} castShadow={!isXray}>
          <boxGeometry args={[fasciaLen + 0.12, 0.095, 0.11]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.35} metalness={0.12} />
        </mesh>

        {/* Corner Rainwater Downpipes (on main wing) */}
        {wing.isMain &&
          (
            [
              [xMinWall + 0.12, halfWallSpan + 0.08, halfRoofSpan + 0.065],
              [xMaxWall - 0.12, -halfWallSpan - 0.08, -halfRoofSpan - 0.065],
            ] as [number, number, number][]
          ).map(([dx, wallZ, gutterZ], idx) => (
            <group key={`dp-${idx}`}>
              <mesh position={[dx, -0.22, (wallZ + gutterZ) / 2]}>
                <boxGeometry args={[0.06, 0.06, Math.abs(gutterZ - wallZ) + 0.06]} />
                <meshStandardMaterial color="#cbd5e1" roughness={0.35} />
              </mesh>
              <mesh position={[dx, -eavesDownpipeDrop / 2 - 0.15, wallZ]} castShadow={!isXray}>
                <cylinderGeometry args={[0.042, 0.042, Math.max(1, eavesDownpipeDrop), 10]} />
                <meshStandardMaterial color="#cbd5e1" roughness={0.35} />
              </mesh>
            </group>
          ))}
      </group>
    </group>
  );
};

// ---------------------------------------------------------------------------
// Main 3D BIM House Model Component
// ---------------------------------------------------------------------------

export const HouseModel3D: React.FC<HouseModel3DProps> = ({
  dimensions,
  materials,
  floorPlan,
  stage,
  renderStyle,
  showRawMasonry,
  boq,
}) => {
  const isXray = renderStyle === 'xray_structural';
  const isExploded = renderStyle === 'exploded';

  const normalized = useMemo(
    () => normalizeFloorPlan(floorPlan, dimensions),
    [floorPlan, dimensions]
  );

  const slabH = Math.max(0.1, dimensions.slabThicknessM);
  const slabTopY = PLINTH_BASE_Y + slabH;
  const foundationDepth = Math.max(0.8, dimensions.foundationDepthM);
  const footingBaseY = -foundationDepth;
  const storeys = dimensions.storeys;
  const floorH = Math.max(2.4, dimensions.floorHeightM);
  const clearWallH = Math.max(1.5, floorH - RING_BEAM_H);
  const eavesY = slabTopY + storeys * floorH;
  const ridgeHeightM = useMemo(
    () => computeRidgeHeightM(dimensions, floorPlan),
    [dimensions, floorPlan]
  );

  // Per-storey room & wall analysis
  const storeyData = useMemo(() => {
    return Array.from({ length: storeys }).map((_, s) => {
      const rooms = getStoreyRooms(normalized.rooms, s);
      const walls = getStoreyWalls(normalized.walls, s);
      const baseY = slabTopY + s * floorH;
      const wallBaseY = s === 0 ? baseY + DPC_H : baseY;
      const wallH = s === 0 ? clearWallH - DPC_H : clearWallH;
      const analyzedWalls = walls
        .map((w) =>
          analyzeWall(w, normalized.openings, normalized.centerX, normalized.centerZ, wallH)
        )
        .filter((a): a is WallAnalysis => a !== null);
      const columns = extractColumnNodes(walls, normalized.centerX, normalized.centerZ);
      return { storeyIndex: s, rooms, walls, analyzedWalls, columns, baseY, wallBaseY, wallH };
    });
  }, [storeys, normalized, slabTopY, floorH, clearWallH]);

  const groundWalls = storeyData[0].analyzedWalls;
  const groundRooms = storeyData[0].rooms;
  const groundColumns = storeyData[0].columns;

  const topRooms = storeyData[storeys - 1].rooms;
  const topWalls = storeyData[storeys - 1].analyzedWalls;

  const roofWings = useMemo(
    () =>
      computeRoofWings(
        topRooms,
        normalized.centerX,
        normalized.centerZ,
        normalized.minX,
        normalized.maxX,
        normalized.minY,
        normalized.maxY
      ),
    [topRooms, normalized]
  );

  // Procedural PBR textures (all memoized)
  const soilTex = useMemo(
    () => getProceduralTextures(dimensions.soilType, 3, 1.5),
    [dimensions.soilType]
  );
  const concreteTex = useMemo(() => getProceduralTextures('concrete_raw', 2, 1), []);
  const foundationStoneTex = useMemo(() => getProceduralTextures('machine_cut_stone', 2, 1), []);
  const hardcoreTex = useMemo(() => getProceduralTextures('hardcore_stone', 3, 3), []);
  const rawWallTex = useMemo(
    () => getProceduralTextures(materials.wallMaterial, 1, 1),
    [materials.wallMaterial]
  );
  const plasterTex = useMemo(() => getProceduralTextures('plaster_stucco', 1, 1), []);
  const floorFinishTex = useMemo(
    () => getProceduralTextures(materials.floorFinish, 2, 2),
    [materials.floorFinish]
  );
  const ceilingTexKind: TextureKind =
    materials.ceiling === 'cypress_tng'
      ? 'timber_cypress'
      : materials.ceiling === 'plastered_soffit'
        ? 'plaster_stucco'
        : 'gypsum_ceiling';
  const ceilingTex = useMemo(() => getProceduralTextures(ceilingTexKind, 2, 2), [ceilingTexKind]);
  const flatRoofTex = useMemo(() => getProceduralTextures('flat_rc_slab', 3, 3), []);

  // Override impact highlights
  const overrideHighlights = useMemo(
    () => mapOverrideHighlights(boq?.overrideImpacts),
    [boq?.overrideImpacts]
  );

  // Smooth exploded vertical offset animation via refs
  const subRef = useRef<THREE.Group | null>(null);
  const slabRef = useRef<THREE.Group | null>(null);
  const storeyWallRefs = useRef<(THREE.Group | null)[]>([]);
  const storeyBeamRefs = useRef<(THREE.Group | null)[]>([]);
  const roofGroupRef = useRef<THREE.Group | null>(null);
  const explodedProgress = useRef(0);

  useFrame((_, delta) => {
    const target = isExploded ? 1 : 0;
    const speed = Math.min(1, delta * 5.5);
    explodedProgress.current += (target - explodedProgress.current) * speed;
    const p = explodedProgress.current;

    if (subRef.current) subRef.current.position.y = -0.85 * p;
    if (slabRef.current) slabRef.current.position.y = 0.05 * p;

    for (let s = 0; s < storeys; s++) {
      const wGrp = storeyWallRefs.current[s];
      if (wGrp) wGrp.position.y = (0.85 + s * 1.45) * p;
      const bGrp = storeyBeamRefs.current[s];
      if (bGrp) bGrp.position.y = (1.55 + s * 1.45) * p;
    }

    if (roofGroupRef.current) {
      roofGroupRef.current.position.y = (1.6 + storeys * 1.45) * p;
    }
  });

  // Choose staircase room for multi-storey buildings (prefer corridor or living room)
  const stairPlacement = useMemo(() => {
    if (storeys < 2) return null;
    const candidates = groundRooms.filter((r) => r.type !== 'veranda' && r.width >= 1.5 && r.depth >= 1.8);
    const chosen =
      candidates.find((r) => r.type === 'corridor') ??
      candidates.find((r) => r.type === 'living') ??
      candidates[0];
    if (!chosen) return null;
    return {
      cx: chosen.x + chosen.width * 0.5 - normalized.centerX,
      cz: chosen.y + chosen.depth * 0.5 - normalized.centerZ,
      runLen: Math.min(2.6, Math.max(1.5, chosen.depth * 0.65)),
      width: Math.min(1.05, Math.max(0.8, chosen.width * 0.35)),
    };
  }, [storeys, groundRooms, normalized]);

  const verandaRooms = useMemo(
    () => groundRooms.filter((r) => r.type === 'veranda'),
    [groundRooms]
  );

  const showPainted = stage === 7 && !showRawMasonry;
  const isFlatRoof = dimensions.roofType === 'flat_rc' || materials.roofCover === 'flat_rc_slab';

  const soilCutW = normalized.bboxW + 2.2;
  const soilCutD = normalized.bboxD + 2.2;
  const soilCutH = foundationDepth + 0.45;

  return (
    <group name="fundi-sena-house-3d">
      {/* =================================================================== */}
      {/* STAGE 1: SUBSTRUCTURE, SOIL CUTAWAY, FOOTINGS, REBAR & STEM WALLS   */}
      {/* =================================================================== */}
      <group ref={subRef} name="stage-1-substructure">
        {/* Translucent Soil Cross-Section Plinth */}
        <mesh position={[0, -soilCutH / 2 - 0.02, 0]} receiveShadow>
          <boxGeometry args={[soilCutW, soilCutH, soilCutD]} />
          <meshStandardMaterial
            key={isXray ? 'soil-xray' : 'soil-normal'}
            map={soilTex.map}
            bumpMap={soilTex.bumpMap}
            bumpScale={soilTex.bumpScale}
            roughness={soilTex.roughness}
            transparent
            opacity={isXray ? 0.15 : stage === 1 || isExploded ? 0.34 : 0.22}
            depthWrite={false}
          />
        </mesh>

        {/* Soil Strata Bottom Cap Bed */}
        <mesh position={[0, -soilCutH - 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[soilCutW, soilCutD]} />
          <meshStandardMaterial
            map={soilTex.map}
            roughness={0.96}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* Strip Footings, 50mm Blinding, 3D Footing Rebar & 9" Quarry Stone Stem Walls */}
        {groundWalls.map((wa) => {
          const footingW = wa.wall.isExternal ? 0.62 : 0.46;
          const blindingW = footingW + 0.1;
          const stemT = wa.wall.isExternal ? 0.225 : 0.15;
          const stemBottomY = footingBaseY + BLINDING_H + FOOTING_H;
          const stemH = Math.max(0.2, PLINTH_BASE_Y - stemBottomY);
          const stirrupCount = Math.max(3, Math.floor(wa.length / 0.3));
          const footingConcreteSemi = stage === 1 || isXray;

          return (
            <group
              key={`sub-${wa.wall.id}`}
              position={[wa.x1, 0, wa.z1]}
              rotation={[0, wa.angleY, 0]}
            >
              {/* Excavation Trench Dark Floor */}
              <mesh position={[wa.length / 2, footingBaseY - 0.015, 0]} receiveShadow>
                <boxGeometry args={[wa.length + footingW, 0.03, blindingW + 0.14]} />
                <meshStandardMaterial color="#27201b" roughness={0.98} />
              </mesh>

              {/* 50mm Mass Concrete Blinding (1:4:8) */}
              <mesh
                position={[wa.length / 2, footingBaseY + BLINDING_H / 2, 0]}
                receiveShadow
              >
                <boxGeometry args={[wa.length + footingW, BLINDING_H, blindingW]} />
                <meshStandardMaterial
                  key={isXray ? 'blind-xray' : 'blind-solid'}
                  color="#8c9299"
                  roughness={0.94}
                  transparent={isXray}
                  opacity={isXray ? 0.16 : 1}
                  depthWrite={!isXray}
                />
              </mesh>

              {/* RC Strip Footing Concrete (Class 20 / 25) */}
              <mesh
                position={[wa.length / 2, footingBaseY + BLINDING_H + FOOTING_H / 2, 0]}
                castShadow={!footingConcreteSemi}
                receiveShadow={!footingConcreteSemi}
              >
                <boxGeometry args={[wa.length + footingW * 0.85, FOOTING_H, footingW]} />
                <meshStandardMaterial
                  key={footingConcreteSemi ? 'ftg-trans' : 'ftg-solid'}
                  map={isXray ? undefined : concreteTex.map}
                  color={isXray ? '#c8b8a6' : '#9aa3ad'}
                  roughness={0.86}
                  transparent={footingConcreteSemi}
                  opacity={isXray ? 0.16 : stage === 1 ? 0.54 : 1}
                  depthWrite={!footingConcreteSemi}
                />
              </mesh>

              {/* 3D Steel Footing Rebar Bars (3 Longitudinal D12 + D10 Distribution Links) */}
              {(stage === 1 || isXray) && (
                <group
                  position={[wa.length / 2, footingBaseY + BLINDING_H + FOOTING_H * 0.45, 0]}
                  renderOrder={4}
                >
                  {[-footingW * 0.32, 0, footingW * 0.32].map((rz, rIdx) => (
                    <mesh
                      key={`flong-${rIdx}`}
                      position={[0, 0, rz]}
                      rotation={[0, 0, Math.PI / 2]}
                    >
                      <cylinderGeometry args={[0.015, 0.015, wa.length + footingW * 0.65, 6]} />
                      <meshStandardMaterial
                        color="#f97316"
                        emissive="#c2410c"
                        emissiveIntensity={isXray ? 0.45 : 0.14}
                        metalness={0.72}
                        roughness={0.28}
                      />
                    </mesh>
                  ))}
                  {Array.from({ length: stirrupCount }).map((_, sIdx) => {
                    const sx =
                      -wa.length / 2 + ((sIdx + 0.5) * wa.length) / stirrupCount;
                    return (
                      <mesh key={`fdist-${sIdx}`} position={[sx, 0.02, 0]}>
                        <boxGeometry args={[0.016, 0.016, footingW * 0.84]} />
                        <meshStandardMaterial
                          color="#fbbf24"
                          emissive="#d97706"
                          emissiveIntensity={isXray ? 0.48 : 0.12}
                          metalness={0.72}
                          roughness={0.3}
                        />
                      </mesh>
                    );
                  })}
                </group>
              )}

              {/* 9" Foundation Quarry Stone Stem Wall */}
              <mesh
                position={[wa.length / 2, stemBottomY + stemH / 2, 0]}
                castShadow={!isXray}
                receiveShadow={!isXray}
              >
                <boxGeometry args={[wa.length, stemH, stemT]} />
                <meshStandardMaterial
                  key={isXray ? 'stem-xray' : 'stem-solid'}
                  map={isXray ? undefined : foundationStoneTex.map}
                  bumpMap={isXray ? undefined : foundationStoneTex.bumpMap}
                  bumpScale={0.04}
                  color={isXray ? '#c8b8a6' : '#8c9096'}
                  roughness={0.92}
                  transparent={isXray}
                  opacity={isXray ? 0.15 : 1}
                  depthWrite={!isXray}
                />
              </mesh>
            </group>
          );
        })}

        {/* Column Starter Rebar Cages Emerging from Strip Footings */}
        {groundColumns.map((col) => (
          <ColumnWithRebar
            key={`starter-${col.key}`}
            x={col.x}
            z={col.z}
            yBottom={footingBaseY + BLINDING_H + 0.06}
            yTop={stage === 1 ? PLINTH_BASE_Y + 0.55 : PLINTH_BASE_Y}
            size={0.22}
            isXray={isXray}
            showRebarOnly={stage === 1 || isXray}
            concreteTex={concreteTex}
          />
        ))}

        {overrideHighlights.substructure && (
          <OverridePulseCage
            width={normalized.bboxW + 0.9}
            height={foundationDepth + 0.2}
            depth={normalized.bboxD + 0.9}
            position={[0, -foundationDepth / 2 + 0.05, 0]}
            severity={overrideHighlights.substructure}
          />
        )}
      </group>

      {/* =================================================================== */}
      {/* STAGE 2: HARDCORE, 1000G BLUE DPM, BRC A142 MESH, SLAB & DPC        */}
      {/* =================================================================== */}
      {stage >= 2 && (
        <group ref={slabRef} name="stage-2-ground-slab">
          {groundRooms.map((room) => {
            const rx = room.x + room.width / 2 - normalized.centerX;
            const rz = room.y + room.depth / 2 - normalized.centerZ;
            const brcStep = 0.45;
            const barsX = Math.max(2, Math.floor(room.width / brcStep));
            const barsZ = Math.max(2, Math.floor(room.depth / brcStep));
            const slabTranslucent = stage === 2 || isXray;

            return (
              <group key={`gslab-${room.id}`} position={[rx, 0, rz]}>
                {/* 300mm Compacted Hardcore Layer */}
                <mesh position={[0, PLINTH_BASE_Y - HARDCORE_H / 2, 0]} receiveShadow={!isXray}>
                  <boxGeometry
                    args={[
                      Math.max(0.2, room.width - 0.14),
                      HARDCORE_H,
                      Math.max(0.2, room.depth - 0.14),
                    ]}
                  />
                  <meshStandardMaterial
                    key={isXray ? 'hc-xray' : 'hc-solid'}
                    map={isXray ? undefined : hardcoreTex.map}
                    bumpMap={isXray ? undefined : hardcoreTex.bumpMap}
                    bumpScale={0.06}
                    color={isXray ? '#64748b' : '#ffffff'}
                    roughness={0.95}
                    transparent={isXray}
                    opacity={isXray ? 0.12 : 1}
                    depthWrite={!isXray}
                  />
                </mesh>

                {/* 1000-Gauge Dark Blue DPM Polythene Sheet */}
                <mesh position={[0, PLINTH_BASE_Y + 0.006, 0]}>
                  <boxGeometry args={[room.width + 0.06, 0.012, room.depth + 0.06]} />
                  <meshStandardMaterial
                    key={isXray ? 'dpm-xray' : 'dpm-solid'}
                    color="#1d4ed8"
                    roughness={0.3}
                    metalness={0.12}
                    transparent={isXray}
                    opacity={isXray ? 0.16 : 0.92}
                    depthWrite={!isXray}
                  />
                </mesh>

                {/* Metallic BRC A142 Wireframe Mesh Grid */}
                {(stage === 2 || isXray) && (
                  <group position={[0, PLINTH_BASE_Y + slabH * 0.55, 0]} renderOrder={4}>
                    {Array.from({ length: barsX + 1 }).map((_, ix) => {
                      const bx = -room.width / 2 + 0.08 + ((room.width - 0.16) * ix) / barsX;
                      return (
                        <mesh key={`bx-${ix}`} position={[bx, 0, 0]}>
                          <boxGeometry args={[0.015, 0.015, Math.max(0.1, room.depth - 0.14)]} />
                          <meshStandardMaterial
                            color={isXray ? '#38bdf8' : '#e2e8f0'}
                            emissive={isXray ? '#0284c7' : '#000000'}
                            emissiveIntensity={isXray ? 0.35 : 0}
                            metalness={0.85}
                            roughness={0.22}
                          />
                        </mesh>
                      );
                    })}
                    {Array.from({ length: barsZ + 1 }).map((_, iz) => {
                      const bz = -room.depth / 2 + 0.08 + ((room.depth - 0.16) * iz) / barsZ;
                      return (
                        <mesh key={`bz-${iz}`} position={[0, 0.008, bz]}>
                          <boxGeometry args={[Math.max(0.1, room.width - 0.14), 0.015, 0.015]} />
                          <meshStandardMaterial
                            color={isXray ? '#38bdf8' : '#e2e8f0'}
                            emissive={isXray ? '#0284c7' : '#000000'}
                            emissiveIntensity={isXray ? 0.35 : 0}
                            metalness={0.85}
                            roughness={0.22}
                          />
                        </mesh>
                      );
                    })}
                  </group>
                )}

                {/* Ground Concrete Slab Conforming to Room Rectangle */}
                <mesh
                  position={[0, PLINTH_BASE_Y + slabH / 2, 0]}
                  castShadow={!slabTranslucent}
                  receiveShadow={!slabTranslucent}
                >
                  <boxGeometry args={[room.width, slabH, room.depth]} />
                  <meshStandardMaterial
                    key={slabTranslucent ? 'gslab-trans' : 'gslab-solid'}
                    map={isXray ? undefined : concreteTex.map}
                    bumpMap={isXray ? undefined : concreteTex.bumpMap}
                    bumpScale={0.02}
                    color={isXray ? '#c8b8a6' : '#b3bac2'}
                    roughness={0.85}
                    transparent={slabTranslucent}
                    opacity={isXray ? 0.14 : stage === 2 ? 0.6 : 1}
                    depthWrite={!slabTranslucent}
                  />
                </mesh>
              </group>
            );
          })}

          {/* Perimeter Slab Edge Support under External Walls + Black Bituminous DPC Strip */}
          {groundWalls.map((wa) => (
            <group
              key={`dpc-${wa.wall.id}`}
              position={[wa.x1, 0, wa.z1]}
              rotation={[0, wa.angleY, 0]}
            >
              {wa.wall.isExternal && (
                <mesh
                  position={[wa.length / 2, PLINTH_BASE_Y + (slabH - 0.004) / 2, 0]}
                  receiveShadow={!isXray}
                >
                  <boxGeometry
                    args={[wa.length + wa.wall.thicknessM, slabH - 0.004, wa.wall.thicknessM + 0.04]}
                  />
                  <meshStandardMaterial
                    key={isXray ? 'edge-xray' : 'edge-solid'}
                    map={isXray ? undefined : concreteTex.map}
                    color="#9fa8b2"
                    roughness={0.88}
                    transparent={isXray}
                    opacity={isXray ? 0.14 : 1}
                    depthWrite={!isXray}
                  />
                </mesh>
              )}
              {!isXray && (
                <mesh position={[wa.length / 2, slabTopY + DPC_H / 2, 0]}>
                  <boxGeometry args={[wa.length, DPC_H, wa.wall.thicknessM + 0.012]} />
                  <meshStandardMaterial color="#111827" roughness={0.75} />
                </mesh>
              )}
            </group>
          ))}

          {overrideHighlights.slab && (
            <OverridePulseCage
              width={normalized.bboxW + 0.5}
              height={slabH + 0.16}
              depth={normalized.bboxD + 0.5}
              position={[0, PLINTH_BASE_Y + slabH / 2, 0]}
              severity={overrideHighlights.slab}
            />
          )}
        </group>
      )}

      {/* =================================================================== */}
      {/* STAGES 3, 4, 6 & 7: PER-STOREY WALLS, COLUMNS, BEAMS, OPENINGS, FINISHES */}
      {/* =================================================================== */}
      {stage >= 3 &&
        storeyData.map((sd) => {
          const s = sd.storeyIndex;
          const beamBottomY = sd.baseY + floorH - RING_BEAM_H;
          const beamMidY = beamBottomY + RING_BEAM_H / 2;

          return (
            <React.Fragment key={`storey-${s}`}>
              {/* STOREY WALLS + RC COLUMNS + STAGE 6 OPENINGS + STAGE 7 FINISHES */}
              <group
                ref={(el) => {
                  storeyWallRefs.current[s] = el;
                }}
                name={`storey-${s}-walls`}
              >
                {/* Masonry / Painted Walls Split Cleanly Around Openings */}
                {sd.analyzedWalls.map((wa) => {
                  const t = Math.max(0.1, wa.wall.thicknessM);
                  const isExt = wa.wall.isExternal;
                  const paintHex = isExt ? materials.exteriorPaintHex : materials.interiorPaintHex;

                  return (
                    <group
                      key={`w-${s}-${wa.wall.id}`}
                      position={[wa.x1, sd.wallBaseY, wa.z1]}
                      rotation={[0, wa.angleY, 0]}
                    >
                      {wa.parts.map((part) => {
                        const partW = part.u1 - part.u0;
                        const partH = part.y1 - part.y0;
                        if (partW < 0.02 || partH < 0.02) return null;
                        const midU = (part.u0 + part.u1) / 2;

                        if (part.isLintel && stage < 4) return null;

                        // At Stage 7 (!showRawMasonry) on external ground-floor walls, render exposed 0.45m plinth skirt!
                        const needsPlinthSplit =
                          showPainted &&
                          isExt &&
                          s === 0 &&
                          !part.isLintel &&
                          part.y0 < PLINTH_SKIRT_H - 0.02;

                        if (needsPlinthSplit) {
                          const skirtTop = Math.min(part.y1, PLINTH_SKIRT_H);
                          const skirtH = skirtTop - part.y0;
                          const upperH = part.y1 - skirtTop;

                          const skirtTex = getProceduralTextures(
                            materials.wallMaterial,
                            Math.max(0.25, partW / 1.6),
                            Math.max(0.25, skirtH / 1.2)
                          );
                          const upperTex = getProceduralTextures(
                            'plaster_stucco',
                            Math.max(0.25, partW / 2.2),
                            Math.max(0.25, upperH / 2.2)
                          );

                          return (
                            <React.Fragment key={part.key}>
                              {skirtH > 0.02 && (
                                <mesh
                                  position={[midU, part.y0 + skirtH / 2, 0]}
                                  castShadow={!isXray}
                                  receiveShadow={!isXray}
                                >
                                  <boxGeometry args={[partW, skirtH, t + 0.012]} />
                                  <meshStandardMaterial
                                    key={isXray ? 'skirt-xray' : 'skirt-solid'}
                                    map={isXray ? undefined : skirtTex.map}
                                    bumpMap={isXray ? undefined : skirtTex.bumpMap}
                                    bumpScale={skirtTex.bumpScale}
                                    color={isXray ? '#c8b8a6' : '#ffffff'}
                                    roughness={skirtTex.roughness}
                                    transparent={isXray}
                                    opacity={isXray ? 0.14 : 1}
                                    depthWrite={!isXray}
                                  />
                                </mesh>
                              )}
                              {upperH > 0.02 && (
                                <mesh
                                  position={[midU, skirtTop + upperH / 2, 0]}
                                  castShadow={!isXray}
                                  receiveShadow={!isXray}
                                >
                                  <boxGeometry args={[partW, upperH, t]} />
                                  <meshStandardMaterial
                                    key={isXray ? 'upw-xray' : 'upw-solid'}
                                    map={isXray ? undefined : upperTex.map}
                                    bumpMap={isXray ? undefined : upperTex.bumpMap}
                                    bumpScale={upperTex.bumpScale}
                                    color={isXray ? '#d6c7b6' : paintHex}
                                    roughness={upperTex.roughness}
                                    transparent={isXray}
                                    opacity={isXray ? 0.14 : 1}
                                    depthWrite={!isXray}
                                  />
                                </mesh>
                              )}
                            </React.Fragment>
                          );
                        }

                        const useConcreteLintel = Boolean(part.isLintel) && !showPainted;
                        const activeTex = useConcreteLintel
                          ? concreteTex
                          : showPainted
                            ? plasterTex
                            : rawWallTex;

                        const scaledTex = useConcreteLintel
                          ? concreteTex
                          : getProceduralTextures(
                              showPainted ? 'plaster_stucco' : materials.wallMaterial,
                              Math.max(0.25, partW / 1.8),
                              Math.max(0.25, partH / 1.5)
                            );

                        return (
                          <group key={part.key}>
                            <mesh
                              position={[midU, part.y0 + partH / 2, 0]}
                              castShadow={!isXray}
                              receiveShadow={!isXray}
                            >
                              <boxGeometry args={[partW, partH, t]} />
                              <meshStandardMaterial
                                key={isXray ? 'wall-xray' : 'wall-solid'}
                                map={isXray ? undefined : scaledTex.map}
                                bumpMap={isXray ? undefined : scaledTex.bumpMap}
                                bumpScale={activeTex.bumpScale}
                                color={
                                  isXray
                                    ? '#d6c7b6'
                                    : useConcreteLintel
                                      ? '#9ca5af'
                                      : showPainted
                                        ? paintHex
                                        : '#ffffff'
                                }
                                roughness={activeTex.roughness}
                                metalness={activeTex.metalness}
                                transparent={isXray}
                                opacity={isXray ? 0.14 : 1}
                                depthWrite={!isXray}
                              />
                            </mesh>

                            {/* Visible Lintel Rebar Bars in X-Ray Mode */}
                            {isXray && part.isLintel && (
                              <group position={[midU, part.y0 + partH / 2, 0]} renderOrder={4}>
                                {[-0.04, 0.04].map((ry, bIdx) => (
                                  <mesh
                                    key={`lbar-${bIdx}`}
                                    position={[0, ry, 0]}
                                    rotation={[0, 0, Math.PI / 2]}
                                  >
                                    <cylinderGeometry args={[0.012, 0.012, partW + 0.2, 6]} />
                                    <meshStandardMaterial
                                      color="#f97316"
                                      emissive="#c2410c"
                                      emissiveIntensity={0.45}
                                      metalness={0.72}
                                      roughness={0.28}
                                    />
                                  </mesh>
                                ))}
                              </group>
                            )}
                          </group>
                        );
                      })}

                      {/* STAGE 6: DOORS & WINDOWS FITTED INTO WALL OPENINGS */}
                      {stage >= 6 &&
                        wa.openings.map((po) => {
                          const ow = po.u1 - po.u0;
                          const oh = po.topH - po.sillH;
                          const midU = (po.u0 + po.u1) / 2;
                          const midY = po.sillH + oh / 2;
                          return (
                            <group key={`op-${s}-${po.opening.id}`} position={[midU, midY, 0]}>
                              {po.opening.type === 'window' ? (
                                <WindowUnit3D
                                  width={ow}
                                  height={oh}
                                  wallThickness={t}
                                  windowMaterial={materials.windowMaterial}
                                  isXray={isXray}
                                />
                              ) : (
                                <DoorUnit3D
                                  width={ow}
                                  height={oh}
                                  wallThickness={t}
                                  doorMaterial={materials.doorMaterial}
                                  isUpperExternalBalcony={s > 0 && wa.wall.isExternal}
                                  isXray={isXray}
                                />
                              )}
                            </group>
                          );
                        })}
                    </group>
                  );
                })}

                {/* RC Corner & Intersection Columns (with bright 3D Rebar Cages in X-Ray mode) */}
                {sd.columns.map((col) => (
                  <ColumnWithRebar
                    key={`rc-${s}-${col.key}`}
                    x={col.x}
                    z={col.z}
                    yBottom={sd.wallBaseY}
                    yTop={beamBottomY}
                    size={
                      col.isExternal
                        ? Math.max(0.22, dimensions.wallThicknessExtM + (showPainted ? 0.004 : 0.014))
                        : 0.18
                    }
                    isXray={isXray}
                    concreteTex={concreteTex}
                  />
                ))}

                {/* STAGE 7: INTERIOR ROOM FLOOR FINISHES, CEILING SOFFITS & VERANDA DETAILS */}
                {stage >= 7 && (
                  <group name={`storey-${s}-finishes`}>
                    {sd.rooms.map((room) => {
                      const rx = room.x + room.width / 2 - normalized.centerX;
                      const rz = room.y + room.depth / 2 - normalized.centerZ;
                      const insetW = Math.max(0.2, room.width - 0.18);
                      const insetD = Math.max(0.2, room.depth - 0.18);
                      const fTex = getProceduralTextures(
                        materials.floorFinish,
                        Math.max(0.5, insetW / 1.4),
                        Math.max(0.5, insetD / 1.4)
                      );

                      return (
                        <group key={`fin-${s}-${room.id}`} position={[rx, 0, rz]}>
                          {/* Floor Finish Tile / Terrazzo / Wood / Screed */}
                          <mesh position={[0, sd.baseY + 0.012, 0]} receiveShadow={!isXray}>
                            <boxGeometry args={[insetW, 0.016, insetD]} />
                            <meshStandardMaterial
                              key={isXray ? 'flr-xray' : 'flr-solid'}
                              map={isXray ? undefined : fTex.map}
                              bumpMap={isXray ? undefined : fTex.bumpMap}
                              bumpScale={fTex.bumpScale}
                              color={isXray ? '#c8b8a6' : '#ffffff'}
                              roughness={floorFinishTex.roughness}
                              metalness={floorFinishTex.metalness}
                              transparent={isXray}
                              opacity={isXray ? 0.1 : 1}
                              depthWrite={!isXray}
                            />
                          </mesh>

                          {/* Interior Ceiling Soffit + Recessed LED Downlights (Gypsum) */}
                          <mesh position={[0, beamBottomY - 0.025, 0]}>
                            <boxGeometry args={[insetW, 0.025, insetD]} />
                            <meshStandardMaterial
                              key={isXray ? 'clg-xray' : 'clg-solid'}
                              map={isXray ? undefined : ceilingTex.map}
                              color={isXray ? '#c8b8a6' : '#ffffff'}
                              roughness={ceilingTex.roughness}
                              transparent={isXray}
                              opacity={isXray ? 0.08 : 1}
                              depthWrite={!isXray}
                            />
                          </mesh>
                          {materials.ceiling === 'gypsum' && !isXray && (
                            <mesh
                              position={[0, beamBottomY - 0.042, 0]}
                              rotation={[Math.PI / 2, 0, 0]}
                            >
                              <circleGeometry args={[0.14, 16]} />
                              <meshStandardMaterial
                                color="#fffbeb"
                                emissive="#fef3c7"
                                emissiveIntensity={0.65}
                              />
                            </mesh>
                          )}
                        </group>
                      );
                    })}

                    {/* Veranda Porch Columns & Entrance Concrete Steps (Ground Floor) */}
                    {s === 0 &&
                      !isXray &&
                      verandaRooms.map((vr) => {
                        const vx0 = vr.x - normalized.centerX;
                        const vx1 = vr.x + vr.width - normalized.centerX;
                        const vz0 = vr.y - normalized.centerZ;
                        const vz1 = vr.y + vr.depth - normalized.centerZ;
                        const vcx = (vx0 + vx1) / 2;
                        const vcz = (vz0 + vz1) / 2;
                        const stepZ =
                          Math.abs(vz1 - normalized.bboxD / 2) < Math.abs(vz0 + normalized.bboxD / 2)
                            ? vz1 + 0.25
                            : vz0 - 0.25;
                        const stepDir = stepZ > vcz ? 1 : -1;

                        return (
                          <group key={`veranda-${vr.id}`}>
                            {(
                              [
                                [vx0 + 0.14, vz1 - 0.14],
                                [vx1 - 0.14, vz1 - 0.14],
                              ] as [number, number][]
                            ).map(([px, pz], pIdx) => (
                              <mesh
                                key={`vp-${pIdx}`}
                                position={[px, slabTopY + 0.25, pz]}
                                castShadow
                                receiveShadow
                              >
                                <boxGeometry args={[0.32, 0.5, 0.32]} />
                                <meshStandardMaterial
                                  map={foundationStoneTex.map}
                                  roughness={0.86}
                                />
                              </mesh>
                            ))}

                            <mesh
                              position={[vcx, slabTopY * 0.62, stepZ]}
                              castShadow
                              receiveShadow
                            >
                              <boxGeometry args={[Math.min(2.0, vr.width * 0.6), slabTopY * 0.52, 0.36]} />
                              <meshStandardMaterial color="#cbd2d9" roughness={0.82} />
                            </mesh>
                            <mesh
                              position={[vcx, slabTopY * 0.24, stepZ + stepDir * 0.34]}
                              castShadow
                              receiveShadow
                            >
                              <boxGeometry args={[Math.min(2.2, vr.width * 0.68), slabTopY * 0.44, 0.36]} />
                              <meshStandardMaterial color="#b8c0c8" roughness={0.85} />
                            </mesh>
                          </group>
                        );
                      })}
                  </group>
                )}
              </group>

              {/* STAGE 4: CONTINUOUS RC RING BEAM, SUSPENDED SLABS & INTERIOR STAIRCASE */}
              {stage >= 4 && (
                <group
                  ref={(el) => {
                    storeyBeamRefs.current[s] = el;
                  }}
                  name={`storey-${s}-ring-beam`}
                >
                  {/* Continuous RC Ring Beam Capping Every Wall */}
                  {sd.analyzedWalls.map((wa) => {
                    const bt = Math.max(0.15, wa.wall.thicknessM + 0.01);
                    const stirrupCount = Math.max(3, Math.floor(wa.length / 0.35));
                    const zOff = bt * 0.28;
                    const yOff = 0.068;

                    return (
                      <group
                        key={`rb-${s}-${wa.wall.id}`}
                        position={[wa.x1, beamMidY, wa.z1]}
                        rotation={[0, wa.angleY, 0]}
                      >
                        <mesh
                          position={[wa.length / 2, 0, 0]}
                          castShadow={!isXray}
                          receiveShadow={!isXray}
                        >
                          <boxGeometry args={[wa.length + 0.08, RING_BEAM_H, bt]} />
                          <meshStandardMaterial
                            key={isXray ? 'rb-xray' : 'rb-solid'}
                            map={isXray ? undefined : showPainted ? plasterTex.map : concreteTex.map}
                            color={
                              isXray
                                ? '#c8b8a6'
                                : showPainted
                                  ? wa.wall.isExternal
                                    ? materials.exteriorPaintHex
                                    : materials.interiorPaintHex
                                  : '#9aa4b0'
                            }
                            roughness={0.84}
                            transparent={isXray}
                            opacity={isXray ? 0.16 : 1}
                            depthWrite={!isXray}
                          />
                        </mesh>

                        {/* Bright 3D Ring Beam Horizontal Rebar Cage (4 D12 Bars + D8 Stirrup Loops) */}
                        {isXray && (
                          <group position={[wa.length / 2, 0, 0]} renderOrder={4}>
                            {(
                              [
                                [-yOff, -zOff],
                                [-yOff, zOff],
                                [yOff, -zOff],
                                [yOff, zOff],
                              ] as [number, number][]
                            ).map(([ry, rz], bIdx) => (
                              <mesh
                                key={`rbar-${bIdx}`}
                                position={[0, ry, rz]}
                                rotation={[0, 0, Math.PI / 2]}
                              >
                                <cylinderGeometry args={[0.014, 0.014, wa.length, 6]} />
                                <meshStandardMaterial
                                  color="#f97316"
                                  emissive="#c2410c"
                                  emissiveIntensity={0.48}
                                  metalness={0.72}
                                  roughness={0.28}
                                />
                              </mesh>
                            ))}
                            {Array.from({ length: stirrupCount }).map((_, stIdx) => {
                              const sx = -wa.length / 2 + ((stIdx + 0.5) * wa.length) / stirrupCount;
                              return (
                                <group key={`rst-${stIdx}`} position={[sx, 0, 0]}>
                                  <mesh position={[0, yOff, 0]}>
                                    <boxGeometry args={[0.012, 0.012, zOff * 2 + 0.015]} />
                                    <meshStandardMaterial
                                      color="#fbbf24"
                                      emissive="#d97706"
                                      emissiveIntensity={0.48}
                                    />
                                  </mesh>
                                  <mesh position={[0, -yOff, 0]}>
                                    <boxGeometry args={[0.012, 0.012, zOff * 2 + 0.015]} />
                                    <meshStandardMaterial
                                      color="#fbbf24"
                                      emissive="#d97706"
                                      emissiveIntensity={0.48}
                                    />
                                  </mesh>
                                  <mesh position={[0, 0, zOff]}>
                                    <boxGeometry args={[0.012, yOff * 2, 0.012]} />
                                    <meshStandardMaterial
                                      color="#fbbf24"
                                      emissive="#d97706"
                                      emissiveIntensity={0.48}
                                    />
                                  </mesh>
                                  <mesh position={[0, 0, -zOff]}>
                                    <boxGeometry args={[0.012, yOff * 2, 0.012]} />
                                    <meshStandardMaterial
                                      color="#fbbf24"
                                      emissive="#d97706"
                                      emissiveIntensity={0.48}
                                    />
                                  </mesh>
                                </group>
                              );
                            })}
                          </group>
                        )}
                      </group>
                    );
                  })}

                  {/* Suspended RC Floor Slab (+ Rebar Mesh in X-Ray) & Interior Flight of Stairs */}
                  {s < storeys - 1 && (
                    <group name={`suspended-slab-${s}`}>
                      {sd.rooms.map((room) => {
                        const rx = room.x + room.width / 2 - normalized.centerX;
                        const rz = room.y + room.depth / 2 - normalized.centerZ;
                        const susH = Math.min(0.16, RING_BEAM_H - 0.01);
                        const slabY = sd.baseY + floorH - susH / 2 - 0.002;
                        const barsX = Math.max(2, Math.floor(room.width / 0.55));
                        const barsZ = Math.max(2, Math.floor(room.depth / 0.55));

                        return (
                          <group key={`sslab-${s}-${room.id}`} position={[rx, slabY, rz]}>
                            <mesh castShadow={!isXray} receiveShadow={!isXray}>
                              <boxGeometry
                                args={[
                                  Math.max(0.2, room.width - 0.12),
                                  susH,
                                  Math.max(0.2, room.depth - 0.12),
                                ]}
                              />
                              <meshStandardMaterial
                                key={isXray ? 'sslab-xray' : 'sslab-solid'}
                                map={isXray ? undefined : concreteTex.map}
                                color={isXray ? '#c8b8a6' : '#a6b0ba'}
                                roughness={0.86}
                                transparent={isXray}
                                opacity={isXray ? 0.14 : 1}
                                depthWrite={!isXray}
                              />
                            </mesh>

                            {/* Suspended Slab D10/D12 Rebar Grid in X-Ray Mode */}
                            {isXray && (
                              <group renderOrder={4}>
                                {Array.from({ length: barsX + 1 }).map((_, ix) => {
                                  const bx = -room.width / 2 + 0.1 + ((room.width - 0.2) * ix) / barsX;
                                  return (
                                    <mesh key={`sbx-${ix}`} position={[bx, 0, 0]}>
                                      <boxGeometry args={[0.014, 0.014, Math.max(0.1, room.depth - 0.2)]} />
                                      <meshStandardMaterial
                                        color="#38bdf8"
                                        emissive="#0284c7"
                                        emissiveIntensity={0.35}
                                      />
                                    </mesh>
                                  );
                                })}
                                {Array.from({ length: barsZ + 1 }).map((_, iz) => {
                                  const bz = -room.depth / 2 + 0.1 + ((room.depth - 0.2) * iz) / barsZ;
                                  return (
                                    <mesh key={`sbz-${iz}`} position={[0, 0.01, bz]}>
                                      <boxGeometry args={[Math.max(0.1, room.width - 0.2), 0.014, 0.014]} />
                                      <meshStandardMaterial
                                        color="#38bdf8"
                                        emissive="#0284c7"
                                        emissiveIntensity={0.35}
                                      />
                                    </mesh>
                                  );
                                })}
                              </group>
                            )}
                          </group>
                        );
                      })}

                      {/* Architectural Interior Flight of Stairs */}
                      {stairPlacement && (
                        <group position={[stairPlacement.cx, sd.baseY, stairPlacement.cz]}>
                          {Array.from({ length: 14 }).map((_, stepIdx) => {
                            const steps = 14;
                            const riseStep = floorH / steps;
                            const tread = stairPlacement.runLen / steps;
                            const sy = (stepIdx + 0.5) * riseStep;
                            const sz = -stairPlacement.runLen / 2 + (stepIdx + 0.5) * tread;
                            return (
                              <mesh
                                key={`step-${stepIdx}`}
                                position={[0, sy, sz]}
                                castShadow={!isXray}
                                receiveShadow={!isXray}
                              >
                                <boxGeometry
                                  args={[stairPlacement.width, riseStep * 0.95, tread * 1.05]}
                                />
                                <meshStandardMaterial
                                  key={isXray ? 'stair-xray' : 'stair-solid'}
                                  color={stage === 7 ? '#d6cfc2' : '#9ca5b0'}
                                  roughness={0.72}
                                  transparent={isXray}
                                  opacity={isXray ? 0.2 : 1}
                                  depthWrite={!isXray}
                                />
                              </mesh>
                            );
                          })}
                          <mesh
                            position={[
                              stairPlacement.width / 2 - 0.04,
                              floorH / 2 + 0.85,
                              0,
                            ]}
                            rotation={[-Math.atan2(floorH, stairPlacement.runLen), 0, 0]}
                          >
                            <boxGeometry
                              args={[0.04, 0.04, Math.hypot(floorH, stairPlacement.runLen)]}
                            />
                            <meshStandardMaterial color="#1e293b" metalness={0.78} roughness={0.3} />
                          </mesh>
                        </group>
                      )}
                    </group>
                  )}
                </group>
              )}
            </React.Fragment>
          );
        })}

      {/* Override Warning Cages for Walling & Superstructure */}
      {stage >= 3 && overrideHighlights.walling && (
        <OverridePulseCage
          width={normalized.bboxW + 0.35}
          height={storeys * floorH}
          depth={normalized.bboxD + 0.35}
          position={[0, slabTopY + (storeys * floorH) / 2, 0]}
          severity={overrideHighlights.walling}
        />
      )}
      {stage >= 4 && overrideHighlights.structure && (
        <OverridePulseCage
          width={normalized.bboxW + 0.45}
          height={RING_BEAM_H + 0.14}
          depth={normalized.bboxD + 0.45}
          position={[0, eavesY - RING_BEAM_H / 2, 0]}
          severity={overrideHighlights.structure}
        />
      )}

      {/* =================================================================== */}
      {/* STAGE 5: ROOFING TRUSSES, COVER, PARAPET, FASCIA & PVC GUTTERS      */}
      {/* =================================================================== */}
      {stage >= 5 && (
        <group ref={roofGroupRef} name="stage-5-roofing">
          {isFlatRoof ? (
            <group name="flat-rc-roof">
              {topRooms.map((room) => {
                const rx = room.x + room.width / 2 - normalized.centerX;
                const rz = room.y + room.depth / 2 - normalized.centerZ;
                return (
                  <mesh
                    key={`flatdeck-${room.id}`}
                    position={[rx, eavesY + 0.09, rz]}
                    castShadow={!isXray}
                    receiveShadow={!isXray}
                  >
                    <boxGeometry args={[room.width + 0.32, 0.18, room.depth + 0.32]} />
                    <meshStandardMaterial
                      key={isXray ? 'fdeck-xray' : 'fdeck-solid'}
                      map={isXray ? undefined : flatRoofTex.map}
                      bumpMap={isXray ? undefined : flatRoofTex.bumpMap}
                      bumpScale={0.025}
                      color={isXray ? '#c8b8a6' : materials.roofColorHex}
                      roughness={0.85}
                      transparent={isXray}
                      opacity={isXray ? 0.16 : 1}
                      depthWrite={!isXray}
                    />
                  </mesh>
                );
              })}

              {topWalls
                .filter((wa) => wa.wall.isExternal)
                .map((wa) => (
                  <group
                    key={`parapet-${wa.wall.id}`}
                    position={[wa.x1, eavesY + 0.18, wa.z1]}
                    rotation={[0, wa.angleY, 0]}
                  >
                    <mesh
                      position={[wa.length / 2, PARAPET_H / 2, 0]}
                      castShadow={!isXray}
                      receiveShadow={!isXray}
                    >
                      <boxGeometry args={[wa.length + 0.22, PARAPET_H, 0.2]} />
                      <meshStandardMaterial
                        key={isXray ? 'para-xray' : 'para-solid'}
                        map={isXray ? undefined : showPainted ? plasterTex.map : rawWallTex.map}
                        color={isXray ? '#c8b8a6' : showPainted ? materials.exteriorPaintHex : '#ffffff'}
                        roughness={0.85}
                        transparent={isXray}
                        opacity={isXray ? 0.16 : 1}
                        depthWrite={!isXray}
                      />
                    </mesh>
                    <mesh position={[wa.length / 2, PARAPET_H + 0.035, 0]} castShadow={!isXray}>
                      <boxGeometry args={[wa.length + 0.28, 0.07, 0.28]} />
                      <meshStandardMaterial
                        key={isXray ? 'cope-xray' : 'cope-solid'}
                        color={materials.trimColorHex}
                        roughness={0.68}
                        transparent={isXray}
                        opacity={isXray ? 0.24 : 1}
                        depthWrite={!isXray}
                      />
                    </mesh>
                  </group>
                ))}
            </group>
          ) : (
            roofWings.map((wing) => (
              <PitchedRoofWing3D
                key={wing.key}
                wing={wing}
                eavesY={eavesY}
                roofPitchDeg={dimensions.roofPitchDeg}
                eavesOverhangM={dimensions.eavesOverhangM}
                roofType={dimensions.roofType === 'hip' ? 'hip' : 'gable'}
                materials={materials}
                stage={stage}
                renderStyle={renderStyle}
                showRawMasonry={showRawMasonry}
                coverExplodeDeltaY={isExploded ? 1.1 : 0}
                eavesDownpipeDrop={Math.max(1.8, eavesY - 0.2)}
              />
            ))
          )}

          {overrideHighlights.roofing && (
            <OverridePulseCage
              width={normalized.bboxW + dimensions.eavesOverhangM * 2 + 0.3}
              height={Math.max(1.2, ridgeHeightM - eavesY + 0.3)}
              depth={normalized.bboxD + dimensions.eavesOverhangM * 2 + 0.3}
              position={[0, eavesY + Math.max(0.6, (ridgeHeightM - eavesY) / 2), 0]}
              severity={overrideHighlights.roofing}
            />
          )}
        </group>
      )}
    </group>
  );
};
