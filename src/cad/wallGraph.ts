import type {
  BuildingDimensions,
  FloorPlan2D,
  FloorPlanBounds,
  HousePreset,
  Opening2D,
  Room2D,
  WallSegment2D,
} from '../types/building';

const EPS = 1e-4;

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function round4(n: number): number {
  const r = Math.round(n * 10000) / 10000;
  return Object.is(r, -0) ? 0 : r;
}

export function snapToQuarterMeter(value: number): number {
  const snapped = Math.round(value * 4) / 4;
  return Object.is(snapped, -0) ? 0 : snapped;
}

function dedupeSorted(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (out.length === 0 || Math.abs(v - out[out.length - 1]) > EPS) {
      out.push(round4(v));
    }
  }
  return out;
}

function fmtIdNum(n: number): string {
  const cleaned = round2(n);
  return cleaned.toFixed(2);
}

function makeWallId(
  isExternal: boolean,
  axis: 'h' | 'v',
  coord: number,
  startCoord: number,
  endCoord: number
): string {
  const prefix = isExternal ? 'ext' : 'int';
  const a = Math.min(startCoord, endCoord);
  const b = Math.max(startCoord, endCoord);
  if (axis === 'h') {
    return `${prefix}-h-y${fmtIdNum(coord)}-x${fmtIdNum(a)}-${fmtIdNum(b)}`;
  }
  return `${prefix}-v-x${fmtIdNum(coord)}-y${fmtIdNum(a)}-${fmtIdNum(b)}`;
}

interface ParsedWallGeometry {
  isExternal: boolean;
  axis: 'h' | 'v';
  coord: number;
  startCoord: number;
  endCoord: number;
}

function parseWallId(wallId: string): ParsedWallGeometry | null {
  const match = /^(ext|int)-(h|v)-(?:y|x)(-?\d+(?:\.\d+)?)-(?:x|y)(-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)$/.exec(
    wallId
  );
  if (!match) return null;
  const isExternal = match[1] === 'ext';
  const axis = match[2] as 'h' | 'v';
  const coord = Number(match[3]);
  const startCoord = Number(match[4]);
  const endCoord = Number(match[5]);
  if (
    !Number.isFinite(coord) ||
    !Number.isFinite(startCoord) ||
    !Number.isFinite(endCoord)
  ) {
    return null;
  }
  return { isExternal, axis, coord, startCoord, endCoord };
}

export function getWallLength(wall: WallSegment2D): number {
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  return Math.hypot(dx, dy);
}

export function getWallAxis(wall: WallSegment2D): 'h' | 'v' {
  return Math.abs(wall.end.y - wall.start.y) <= Math.abs(wall.end.x - wall.start.x)
    ? 'h'
    : 'v';
}

function clampOpeningToWall(
  opening: Opening2D,
  wall: WallSegment2D,
  desiredRatio: number
): Opening2D | null {
  const len = getWallLength(wall);
  if (len < 0.55) return null;

  const maxWidth = Math.max(0.45, round2(len - 0.16));
  const widthM = round2(Math.min(Math.max(0.45, opening.widthM), maxWidth));
  if (widthM > len - 0.08) return null;

  const halfRatio = widthM / (2 * len);
  const minRatio = Math.min(0.5, Math.max(0.15, halfRatio + 0.02));
  const maxRatio = Math.max(0.5, Math.min(0.85, 1 - halfRatio - 0.02));

  let clampedRatio: number;
  if (minRatio >= maxRatio) {
    clampedRatio = 0.5;
  } else {
    clampedRatio = Math.max(minRatio, Math.min(maxRatio, desiredRatio));
  }

  return {
    ...opening,
    wallId: wall.id,
    widthM,
    offsetRatio: round4(clampedRatio),
    isExternalDoor:
      opening.type === 'door'
        ? wall.isExternal
        : opening.isExternalDoor,
  };
}

function sameRoomSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Geometric CAD engine:
 * Decomposes axis-aligned room rectangles via 2D coordinate compression into
 * elementary grid cells and edges, computes exact union footprint area,
 * classifies each boundary edge as external (1-sided) or shared internal
 * (2-sided, strictly deduplicated), merges collinear touching runs into clean
 * WallSegment2D primitives with deterministic IDs, and re-maps existing
 * openings onto matching walls.
 */
export function deriveWallsAndBoundsFromRooms(
  rooms: Room2D[],
  wallThicknessExtM: number,
  wallThicknessIntM: number,
  existingOpenings?: Opening2D[]
): {
  walls: WallSegment2D[];
  openings: Opening2D[];
  bounds: FloorPlanBounds;
} {
  const validRooms = rooms
    .filter(
      (r) =>
        Number.isFinite(r.x) &&
        Number.isFinite(r.y) &&
        Number.isFinite(r.width) &&
        Number.isFinite(r.depth) &&
        r.width > EPS &&
        r.depth > EPS
    )
    .map((r) => ({
      ...r,
      x: round4(r.x),
      y: round4(r.y),
      width: round4(r.width),
      depth: round4(r.depth),
    }));

  if (validRooms.length === 0) {
    return {
      walls: [],
      openings: [],
      bounds: {
        minX: 0,
        minY: 0,
        maxX: 0,
        maxY: 0,
        widthM: 0,
        depthM: 0,
        footprintAreaSqm: 0,
        externalPerimeterM: 0,
        internalWallLengthM: 0,
      },
    };
  }

  const extThick = Math.max(0.1, round4(wallThicknessExtM || 0.2));
  const intThick = Math.max(0.08, round4(wallThicknessIntM || 0.15));

  // 1. Collect unique sorted X and Y grid coordinates
  const rawXs: number[] = [];
  const rawYs: number[] = [];
  for (const r of validRooms) {
    rawXs.push(r.x, r.x + r.width);
    rawYs.push(r.y, r.y + r.depth);
  }
  const xs = dedupeSorted(rawXs);
  const ys = dedupeSorted(rawYs);

  const nx = xs.length - 1;
  const ny = ys.length - 1;

  // 2. Determine which room IDs cover each elementary cell (i, j)
  const cellRooms: string[][][] = Array.from({ length: nx }, () =>
    Array.from({ length: ny }, () => [])
  );

  let unionArea = 0;

  for (let i = 0; i < nx; i++) {
    const cx = (xs[i] + xs[i + 1]) / 2;
    const dx = xs[i + 1] - xs[i];
    for (let j = 0; j < ny; j++) {
      const cy = (ys[j] + ys[j + 1]) / 2;
      const dy = ys[j + 1] - ys[j];
      const covering: string[] = [];
      for (const r of validRooms) {
        if (
          cx > r.x + EPS / 10 &&
          cx < r.x + r.width - EPS / 10 &&
          cy > r.y + EPS / 10 &&
          cy < r.y + r.depth - EPS / 10
        ) {
          covering.push(r.id);
        }
      }
      covering.sort();
      cellRooms[i][j] = covering;
      if (covering.length > 0) {
        unionArea += dx * dy;
      }
    }
  }

  // Classify an elementary edge separating sideA and sideB.
  // Returns null if no wall exists, or a merge key encoding external/internal and facing side.
  const classifyEdge = (
    sideA: string[],
    sideB: string[]
  ): { isExternal: boolean; mergeKey: string } | null => {
    const occA = sideA.length > 0;
    const occB = sideB.length > 0;
    if (!occA && !occB) return null;
    if (occA && !occB) return { isExternal: true, mergeKey: 'ext-A' };
    if (!occA && occB) return { isExternal: true, mergeKey: 'ext-B' };
    // Both sides are occupied by rooms: wall exists iff the room sets differ
    if (!sameRoomSet(sideA, sideB)) {
      return { isExternal: false, mergeKey: 'int' };
    }
    return null;
  };

  const walls: WallSegment2D[] = [];

  // 3. Extract & merge horizontal wall runs along each y = ys[j]
  for (let j = 0; j < ys.length; j++) {
    const y = ys[j];
    let runStart: number | null = null;
    let runEnd: number | null = null;
    let runClass: { isExternal: boolean; mergeKey: string } | null = null;

    const flushRun = () => {
      if (runStart !== null && runEnd !== null && runClass !== null) {
        const len = runEnd - runStart;
        if (len > EPS) {
          const isExternal = runClass.isExternal;
          walls.push({
            id: makeWallId(isExternal, 'h', y, runStart, runEnd),
            start: { x: round4(runStart), y: round4(y) },
            end: { x: round4(runEnd), y: round4(y) },
            isExternal,
            thicknessM: isExternal ? extThick : intThick,
            floor: 0,
          });
        }
      }
      runStart = null;
      runEnd = null;
      runClass = null;
    };

    for (let i = 0; i < nx; i++) {
      const above = j > 0 ? cellRooms[i][j - 1] : [];
      const below = j < ny ? cellRooms[i][j] : [];
      const cls = classifyEdge(above, below);

      if (!cls) {
        flushRun();
      } else if (
        runClass &&
        runClass.mergeKey === cls.mergeKey &&
        runEnd !== null &&
        Math.abs(runEnd - xs[i]) <= EPS
      ) {
        runEnd = xs[i + 1];
      } else {
        flushRun();
        runStart = xs[i];
        runEnd = xs[i + 1];
        runClass = cls;
      }
    }
    flushRun();
  }

  // 4. Extract & merge vertical wall runs along each x = xs[i]
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    let runStart: number | null = null;
    let runEnd: number | null = null;
    let runClass: { isExternal: boolean; mergeKey: string } | null = null;

    const flushRun = () => {
      if (runStart !== null && runEnd !== null && runClass !== null) {
        const len = runEnd - runStart;
        if (len > EPS) {
          const isExternal = runClass.isExternal;
          walls.push({
            id: makeWallId(isExternal, 'v', x, runStart, runEnd),
            start: { x: round4(x), y: round4(runStart) },
            end: { x: round4(x), y: round4(runEnd) },
            isExternal,
            thicknessM: isExternal ? extThick : intThick,
            floor: 0,
          });
        }
      }
      runStart = null;
      runEnd = null;
      runClass = null;
    };

    for (let j = 0; j < ny; j++) {
      const left = i > 0 ? cellRooms[i - 1][j] : [];
      const right = i < nx ? cellRooms[i][j] : [];
      const cls = classifyEdge(left, right);

      if (!cls) {
        flushRun();
      } else if (
        runClass &&
        runClass.mergeKey === cls.mergeKey &&
        runEnd !== null &&
        Math.abs(runEnd - ys[j]) <= EPS
      ) {
        runEnd = ys[j + 1];
      } else {
        flushRun();
        runStart = ys[j];
        runEnd = ys[j + 1];
        runClass = cls;
      }
    }
    flushRun();
  }

  // Deterministic sort: external walls first, then by ID
  walls.sort((a, b) => {
    if (a.isExternal !== b.isExternal) return a.isExternal ? -1 : 1;
    return a.id.localeCompare(b.id);
  });

  // 5. Compute exact FloorPlanBounds
  const minX = xs[0];
  const maxX = xs[xs.length - 1];
  const minY = ys[0];
  const maxY = ys[ys.length - 1];

  let externalPerimeterM = 0;
  let internalWallLengthM = 0;
  for (const w of walls) {
    const len = getWallLength(w);
    if (w.isExternal) {
      externalPerimeterM += len;
    } else {
      internalWallLengthM += len;
    }
  }

  const bounds: FloorPlanBounds = {
    minX: round2(minX),
    minY: round2(minY),
    maxX: round2(maxX),
    maxY: round2(maxY),
    widthM: round2(maxX - minX),
    depthM: round2(maxY - minY),
    footprintAreaSqm: round2(unionArea),
    externalPerimeterM: round2(externalPerimeterM),
    internalWallLengthM: round2(internalWallLengthM),
  };

  // 6. Preserve or geometrically re-map existingOpenings onto derived walls
  const wallById = new Map<string, WallSegment2D>();
  for (const w of walls) {
    wallById.set(w.id, w);
  }

  const mappedOpenings: Opening2D[] = [];
  if (existingOpenings && existingOpenings.length > 0) {
    for (const op of existingOpenings) {
      // Exact wall ID match
      const exactWall = wallById.get(op.wallId);
      if (exactWall) {
        const clamped = clampOpeningToWall(op, exactWall, op.offsetRatio);
        if (clamped) mappedOpenings.push(clamped);
        continue;
      }

      // Geometric fallback using self-describing wallId
      const parsed = parseWallId(op.wallId);
      if (!parsed) continue;

      const oldPos =
        parsed.startCoord +
        (parsed.endCoord - parsed.startCoord) * op.offsetRatio;

      let bestWall: WallSegment2D | null = null;
      let bestDist = Infinity;
      let bestRatio = 0.5;

      for (const w of walls) {
        const axis = getWallAxis(w);
        if (axis !== parsed.axis) continue;

        const wCoord = axis === 'h' ? w.start.y : w.start.x;
        const wStart =
          axis === 'h'
            ? Math.min(w.start.x, w.end.x)
            : Math.min(w.start.y, w.end.y);
        const wEnd =
          axis === 'h'
            ? Math.max(w.start.x, w.end.x)
            : Math.max(w.start.y, w.end.y);
        const wLen = wEnd - wStart;
        if (wLen < Math.max(0.55, op.widthM * 0.75)) continue;

        const perpDist = Math.abs(wCoord - parsed.coord);
        // Must stay close to original wall plane (within 0.65m during interactive resize/move)
        if (perpDist > 0.65) continue;

        const alongDist =
          oldPos < wStart
            ? wStart - oldPos
            : oldPos > wEnd
              ? oldPos - wEnd
              : 0;
        if (alongDist > 0.55) continue;

        // Slight preference for matching external/internal classification
        const typePenalty = w.isExternal === parsed.isExternal ? 0 : 0.15;
        const score = perpDist + alongDist + typePenalty;
        if (score < bestDist) {
          bestDist = score;
          bestWall = w;
          bestRatio = (oldPos - wStart) / wLen;
        }
      }

      if (bestWall) {
        const remapped = clampOpeningToWall(op, bestWall, bestRatio);
        if (remapped) mappedOpenings.push(remapped);
      }
    }
  }

  return {
    walls,
    openings: mappedOpenings,
    bounds,
  };
}

/**
 * Synchronizes BuildingDimensions with live 2D floor plan geometry and openings
 * while preserving user-controlled structural/site parameters (storeys, floorHeightM,
 * soilType, foundationDepthM, roofType, roofPitchDeg, eavesOverhangM, plot dims, etc.).
 */
export function syncDimensionsFromFloorPlan(
  floorPlan: FloorPlan2D,
  current: BuildingDimensions
): BuildingDimensions {
  const { bounds, rooms, walls, openings } = floorPlan;

  const wallExternalById = new Map<string, boolean>();
  for (const w of walls) {
    wallExternalById.set(w.id, w.isExternal);
  }

  const bedroomRooms = rooms.filter((r) => r.type === 'bedroom').length;
  const bathroomRooms = rooms.filter((r) => r.type === 'bathroom').length;

  const windows = openings.filter((o) => o.type === 'window');
  const doors = openings.filter((o) => o.type === 'door');

  let externalDoorCount = 0;
  let internalDoorCount = 0;
  for (const d of doors) {
    const isExt =
      d.isExternalDoor ?? wallExternalById.get(d.wallId) ?? false;
    if (isExt) {
      externalDoorCount += 1;
    } else {
      internalDoorCount += 1;
    }
  }

  const avgWindowWidthM =
    windows.length > 0
      ? round2(
          windows.reduce((acc, w) => acc + w.widthM, 0) / windows.length
        )
      : current.avgWindowWidthM;

  const avgWindowHeightM =
    windows.length > 0
      ? round2(
          windows.reduce((acc, w) => acc + w.heightM, 0) / windows.length
        )
      : current.avgWindowHeightM;

  return {
    ...current,
    footprintLengthM:
      bounds.widthM > 0 ? round2(bounds.widthM) : current.footprintLengthM,
    footprintWidthM:
      bounds.depthM > 0 ? round2(bounds.depthM) : current.footprintWidthM,
    internalWallLengthM: round2(bounds.internalWallLengthM),
    bedrooms: bedroomRooms,
    bathrooms: bathroomRooms,
    windowCount: windows.length,
    externalDoorCount,
    internalDoorCount,
    avgWindowWidthM,
    avgWindowHeightM,
  };
}

/**
 * Proportionally scales room coordinates & sizes to match targetLengthM × targetWidthM
 * (snapped to the 0.25m metric grid via shared edge coordinate mapping so touching rooms
 * stay flush with zero gaps or overlaps), re-derives walls/bounds, and preserves openings.
 */
export function scaleFloorPlanToDimensions(
  floorPlan: FloorPlan2D,
  targetLengthM: number,
  targetWidthM: number,
  wallThicknessExtM: number,
  wallThicknessIntM: number
): FloorPlan2D {
  if (floorPlan.rooms.length === 0) {
    return floorPlan;
  }

  const curWidth = floorPlan.bounds.widthM;
  const curDepth = floorPlan.bounds.depthM;
  if (curWidth <= EPS || curDepth <= EPS) {
    return floorPlan;
  }

  const safeTargetL = Math.max(3.0, snapToQuarterMeter(targetLengthM));
  const safeTargetW = Math.max(3.0, snapToQuarterMeter(targetWidthM));

  const scaleX = safeTargetL / curWidth;
  const scaleY = safeTargetW / curDepth;
  const { minX, minY, maxX, maxY } = floorPlan.bounds;

  const mapX = (x: number): number => {
    if (Math.abs(x - minX) <= EPS) return round2(minX);
    if (Math.abs(x - maxX) <= EPS) return round2(minX + safeTargetL);
    return round2(minX + snapToQuarterMeter((x - minX) * scaleX));
  };

  const mapY = (y: number): number => {
    if (Math.abs(y - minY) <= EPS) return round2(minY);
    if (Math.abs(y - maxY) <= EPS) return round2(minY + safeTargetW);
    return round2(minY + snapToQuarterMeter((y - minY) * scaleY));
  };

  // Capture world-space opening locations before scaling so openings transfer accurately
  const oldWallMap = new Map<string, WallSegment2D>();
  for (const w of floorPlan.walls) {
    oldWallMap.set(w.id, w);
  }

  const openingSnapshots = floorPlan.openings
    .map((op) => {
      const w = oldWallMap.get(op.wallId);
      if (!w) return null;
      const axis = getWallAxis(w);
      const wx = w.start.x + (w.end.x - w.start.x) * op.offsetRatio;
      const wy = w.start.y + (w.end.y - w.start.y) * op.offsetRatio;
      return {
        op,
        axis,
        isExternal: w.isExternal,
        scaledX: minX + (wx - minX) * scaleX,
        scaledY: minY + (wy - minY) * scaleY,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  // Scale rooms via shared coordinate mapping (keeps touching walls flush!)
  const scaledRooms: Room2D[] = floorPlan.rooms.map((r) => {
    const x0 = mapX(r.x);
    const x1 = mapX(r.x + r.width);
    const y0 = mapY(r.y);
    const y1 = mapY(r.y + r.depth);

    const width = Math.max(0.75, round2(x1 - x0));
    const depth = Math.max(0.75, round2(y1 - y0));

    return {
      ...r,
      x: x0,
      y: y0,
      width,
      depth,
    };
  });

  const derived = deriveWallsAndBoundsFromRooms(
    scaledRooms,
    wallThicknessExtM,
    wallThicknessIntM
  );

  // Re-attach every opening to the closest corresponding scaled wall
  const preservedOpenings: Opening2D[] = [];
  for (const snap of openingSnapshots) {
    let bestWall: WallSegment2D | null = null;
    let bestScore = Infinity;
    let bestRatio = snap.op.offsetRatio;

    for (const w of derived.walls) {
      const axis = getWallAxis(w);
      if (axis !== snap.axis) continue;

      const wStart =
        axis === 'h'
          ? Math.min(w.start.x, w.end.x)
          : Math.min(w.start.y, w.end.y);
      const wEnd =
        axis === 'h'
          ? Math.max(w.start.x, w.end.x)
          : Math.max(w.start.y, w.end.y);
      const wLen = wEnd - wStart;
      if (wLen < 0.55) continue;

      const wCoord = axis === 'h' ? w.start.y : w.start.x;
      const targetCoord = axis === 'h' ? snap.scaledY : snap.scaledX;
      const targetAlong = axis === 'h' ? snap.scaledX : snap.scaledY;

      const perpDist = Math.abs(wCoord - targetCoord);
      const alongDist =
        targetAlong < wStart
          ? wStart - targetAlong
          : targetAlong > wEnd
            ? targetAlong - wEnd
            : 0;
      const extPenalty = w.isExternal === snap.isExternal ? 0 : 0.4;
      const score = perpDist * 2 + alongDist + extPenalty;

      if (score < bestScore) {
        bestScore = score;
        bestWall = w;
        bestRatio = (targetAlong - wStart) / wLen;
      }
    }

    if (bestWall && bestScore < 2.5) {
      const placed = clampOpeningToWall(snap.op, bestWall, bestRatio);
      if (placed) preservedOpenings.push(placed);
    }
  }

  return {
    ...floorPlan,
    rooms: scaledRooms,
    walls: derived.walls,
    openings: preservedOpenings,
    bounds: derived.bounds,
  };
}

// ---------------------------------------------------------------------------
// Preset Builder Helper
// ---------------------------------------------------------------------------

interface OpeningPlacementSpec {
  id: string;
  axis: 'h' | 'v';
  /** Wall line coordinate: y for horizontal walls, x for vertical walls */
  coord: number;
  /** Center position along the wall: x for horizontal walls, y for vertical walls */
  pos: number;
  type: 'door' | 'window';
  widthM: number;
  heightM: number;
  sillHeightM: number;
  isExternalDoor?: boolean;
}

function buildPresetFloorPlan(
  id: string,
  name: string,
  rooms: Room2D[],
  wallThicknessExtM: number,
  wallThicknessIntM: number,
  openingSpecs: OpeningPlacementSpec[]
): FloorPlan2D {
  const { walls, bounds } = deriveWallsAndBoundsFromRooms(
    rooms,
    wallThicknessExtM,
    wallThicknessIntM
  );

  const openings: Opening2D[] = [];
  for (const spec of openingSpecs) {
    const wall = walls.find((w) => {
      const axis = getWallAxis(w);
      if (axis !== spec.axis) return false;
      const wCoord = axis === 'h' ? w.start.y : w.start.x;
      if (Math.abs(wCoord - spec.coord) > 0.05) return false;
      const wStart =
        axis === 'h'
          ? Math.min(w.start.x, w.end.x)
          : Math.min(w.start.y, w.end.y);
      const wEnd =
        axis === 'h'
          ? Math.max(w.start.x, w.end.x)
          : Math.max(w.start.y, w.end.y);
      return spec.pos >= wStart - 0.05 && spec.pos <= wEnd + 0.05;
    });

    if (!wall) continue;

    const wStart =
      spec.axis === 'h'
        ? Math.min(wall.start.x, wall.end.x)
        : Math.min(wall.start.y, wall.end.y);
    const wEnd =
      spec.axis === 'h'
        ? Math.max(wall.start.x, wall.end.x)
        : Math.max(wall.start.y, wall.end.y);
    const wLen = Math.max(0.01, wEnd - wStart);
    const rawRatio = (spec.pos - wStart) / wLen;

    const placed = clampOpeningToWall(
      {
        id: spec.id,
        wallId: wall.id,
        type: spec.type,
        offsetRatio: rawRatio,
        widthM: spec.widthM,
        heightM: spec.heightM,
        sillHeightM: spec.sillHeightM,
        isExternalDoor:
          spec.type === 'door'
            ? (spec.isExternalDoor ?? wall.isExternal)
            : undefined,
      },
      wall,
      rawRatio
    );

    if (placed) openings.push(placed);
  }

  return {
    id,
    name,
    rooms,
    walls,
    openings,
    bounds,
  };
}

// ---------------------------------------------------------------------------
// 4 Authentic Kenyan Residential Presets
// ---------------------------------------------------------------------------

// 1. 3-Bedroom Kenyan Bungalow (12.0m x 10.0m = 120.0 m²)
const PRESET_3BR_ROOMS: Room2D[] = [
  { id: 'r-veranda', name: 'Entry Veranda', type: 'veranda', x: 0, y: 0, width: 6.0, depth: 2.0, floor: 0 },
  { id: 'r-living', name: 'Living Lounge', type: 'living', x: 0, y: 2.0, width: 6.0, depth: 4.5, floor: 0 },
  { id: 'r-dining', name: 'Dining Room', type: 'dining', x: 0, y: 6.5, width: 2.75, depth: 3.5, floor: 0 },
  { id: 'r-kitchen', name: 'Kitchen', type: 'kitchen', x: 2.75, y: 6.5, width: 3.25, depth: 3.5, floor: 0 },
  { id: 'r-master', name: 'Master Bedroom', type: 'bedroom', x: 6.0, y: 0, width: 4.0, depth: 4.0, floor: 0 },
  { id: 'r-bath-m', name: 'Master Ensuite', type: 'bathroom', x: 10.0, y: 0, width: 2.0, depth: 4.0, floor: 0 },
  { id: 'r-corridor', name: 'Corridor', type: 'corridor', x: 6.0, y: 4.0, width: 2.0, depth: 4.0, floor: 0 },
  { id: 'r-bath-c', name: 'Common Bath', type: 'bathroom', x: 6.0, y: 8.0, width: 2.0, depth: 2.0, floor: 0 },
  { id: 'r-bed2', name: 'Bedroom 2', type: 'bedroom', x: 8.0, y: 4.0, width: 4.0, depth: 3.0, floor: 0 },
  { id: 'r-bed3', name: 'Bedroom 3', type: 'bedroom', x: 8.0, y: 7.0, width: 4.0, depth: 3.0, floor: 0 },
];

const PRESET_3BR_PLAN = buildPresetFloorPlan(
  'kenya-3br-bungalow',
  '3-Bedroom Kenyan Bungalow',
  PRESET_3BR_ROOMS,
  0.2,
  0.15,
  [
    // External doors (front entrance via veranda + rear kitchen door)
    { id: 'op-3br-ed1', axis: 'h', coord: 0, pos: 3.0, type: 'door', widthM: 1.2, heightM: 2.1, sillHeightM: 0, isExternalDoor: true },
    { id: 'op-3br-ed2', axis: 'h', coord: 10.0, pos: 4.6, type: 'door', widthM: 1.0, heightM: 2.1, sillHeightM: 0, isExternalDoor: true },
    // External windows (9 windows, ~15.9 m² > 10% of 120 m² NCA requirement)
    { id: 'op-3br-w1', axis: 'h', coord: 0, pos: 8.0, type: 'window', widthM: 1.8, heightM: 1.3, sillHeightM: 0.9 },
    { id: 'op-3br-w2', axis: 'h', coord: 0, pos: 11.0, type: 'window', widthM: 0.9, heightM: 0.9, sillHeightM: 1.3 },
    { id: 'op-3br-w3', axis: 'v', coord: 0, pos: 4.25, type: 'window', widthM: 2.0, heightM: 1.3, sillHeightM: 0.9 },
    { id: 'op-3br-w4', axis: 'v', coord: 0, pos: 8.25, type: 'window', widthM: 1.5, heightM: 1.2, sillHeightM: 0.9 },
    { id: 'op-3br-w5', axis: 'h', coord: 10.0, pos: 1.4, type: 'window', widthM: 1.5, heightM: 1.2, sillHeightM: 0.9 },
    { id: 'op-3br-w6', axis: 'h', coord: 10.0, pos: 7.0, type: 'window', widthM: 0.9, heightM: 0.9, sillHeightM: 1.3 },
    { id: 'op-3br-w7', axis: 'h', coord: 10.0, pos: 10.0, type: 'window', widthM: 1.6, heightM: 1.2, sillHeightM: 0.9 },
    { id: 'op-3br-w8', axis: 'v', coord: 12.0, pos: 5.5, type: 'window', widthM: 1.6, heightM: 1.2, sillHeightM: 0.9 },
    { id: 'op-3br-w9', axis: 'v', coord: 12.0, pos: 8.5, type: 'window', widthM: 1.6, heightM: 1.2, sillHeightM: 0.9 },
    // Internal doors
    { id: 'op-3br-id1', axis: 'h', coord: 2.0, pos: 3.0, type: 'door', widthM: 1.1, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-3br-id2', axis: 'v', coord: 6.0, pos: 5.2, type: 'door', widthM: 1.0, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-3br-id3', axis: 'h', coord: 6.5, pos: 1.5, type: 'door', widthM: 1.0, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-3br-id4', axis: 'v', coord: 2.75, pos: 8.2, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-3br-id5', axis: 'h', coord: 4.0, pos: 7.0, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-3br-id6', axis: 'v', coord: 10.0, pos: 2.5, type: 'door', widthM: 0.8, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-3br-id7', axis: 'v', coord: 8.0, pos: 5.5, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-3br-id8', axis: 'v', coord: 8.0, pos: 7.5, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-3br-id9', axis: 'h', coord: 8.0, pos: 7.0, type: 'door', widthM: 0.8, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
  ]
);

const PRESET_3BR_DIMS: BuildingDimensions = syncDimensionsFromFloorPlan(
  PRESET_3BR_PLAN,
  {
    plotLengthM: 20,
    plotWidthM: 18,
    footprintLengthM: 12,
    footprintWidthM: 10,
    storeys: 1,
    floorHeightM: 3.0,
    soilType: 'red_coffee',
    foundationDepthM: 1.2,
    roofType: 'gable',
    roofPitchDeg: 25,
    eavesOverhangM: 0.6,
    wallThicknessExtM: 0.2,
    wallThicknessIntM: 0.15,
    slabThicknessM: 0.125,
    bedrooms: 3,
    bathrooms: 2,
    internalWallLengthM: 32,
    externalDoorCount: 2,
    internalDoorCount: 9,
    windowCount: 9,
    avgWindowWidthM: 1.5,
    avgWindowHeightM: 1.2,
  }
);

// 2. 2-Bedroom Starter Bungalow (9.5m x 8.5m = 80.75 m²)
const PRESET_2BR_ROOMS: Room2D[] = [
  { id: 'r2-veranda', name: 'Front Veranda', type: 'veranda', x: 0, y: 0, width: 5.0, depth: 1.5, floor: 0 },
  { id: 'r2-living', name: 'Living & Dining', type: 'living', x: 0, y: 1.5, width: 5.0, depth: 4.5, floor: 0 },
  { id: 'r2-kitchen', name: 'Kitchen', type: 'kitchen', x: 0, y: 6.0, width: 5.0, depth: 2.5, floor: 0 },
  { id: 'r2-bed1', name: 'Master Bedroom', type: 'bedroom', x: 5.0, y: 0, width: 4.5, depth: 3.25, floor: 0 },
  { id: 'r2-lobby', name: 'Lobby', type: 'corridor', x: 5.0, y: 3.25, width: 1.75, depth: 2.0, floor: 0 },
  { id: 'r2-bath', name: 'Bathroom & WC', type: 'bathroom', x: 6.75, y: 3.25, width: 2.75, depth: 2.0, floor: 0 },
  { id: 'r2-bed2', name: 'Bedroom 2', type: 'bedroom', x: 5.0, y: 5.25, width: 4.5, depth: 3.25, floor: 0 },
];

const PRESET_2BR_PLAN = buildPresetFloorPlan(
  'kenya-2br-starter',
  '2-Bedroom Starter Bungalow',
  PRESET_2BR_ROOMS,
  0.2,
  0.15,
  [
    // External doors
    { id: 'op-2br-ed1', axis: 'h', coord: 0, pos: 2.5, type: 'door', widthM: 1.1, heightM: 2.1, sillHeightM: 0, isExternalDoor: true },
    { id: 'op-2br-ed2', axis: 'h', coord: 8.5, pos: 2.0, type: 'door', widthM: 0.95, heightM: 2.1, sillHeightM: 0, isExternalDoor: true },
    // External windows (6 windows, ~10.4 m² > 10% of 80.75 m²)
    { id: 'op-2br-w1', axis: 'h', coord: 0, pos: 7.25, type: 'window', widthM: 1.6, heightM: 1.2, sillHeightM: 0.9 },
    { id: 'op-2br-w2', axis: 'v', coord: 0, pos: 3.75, type: 'window', widthM: 1.8, heightM: 1.25, sillHeightM: 0.9 },
    { id: 'op-2br-w3', axis: 'v', coord: 0, pos: 7.25, type: 'window', widthM: 1.4, heightM: 1.1, sillHeightM: 1.0 },
    { id: 'op-2br-w4', axis: 'v', coord: 9.5, pos: 1.6, type: 'window', widthM: 1.4, heightM: 1.2, sillHeightM: 0.9 },
    { id: 'op-2br-w5', axis: 'v', coord: 9.5, pos: 4.25, type: 'window', widthM: 0.9, heightM: 0.9, sillHeightM: 1.3 },
    { id: 'op-2br-w6', axis: 'h', coord: 8.5, pos: 7.25, type: 'window', widthM: 1.6, heightM: 1.2, sillHeightM: 0.9 },
    // Internal doors
    { id: 'op-2br-id1', axis: 'h', coord: 1.5, pos: 2.5, type: 'door', widthM: 1.0, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-2br-id2', axis: 'h', coord: 6.0, pos: 2.5, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-2br-id3', axis: 'v', coord: 5.0, pos: 4.25, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-2br-id4', axis: 'h', coord: 3.25, pos: 5.85, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-2br-id5', axis: 'v', coord: 6.75, pos: 4.25, type: 'door', widthM: 0.8, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-2br-id6', axis: 'h', coord: 5.25, pos: 5.85, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
  ]
);

const PRESET_2BR_DIMS: BuildingDimensions = syncDimensionsFromFloorPlan(
  PRESET_2BR_PLAN,
  {
    plotLengthM: 16,
    plotWidthM: 14,
    footprintLengthM: 9.5,
    footprintWidthM: 8.5,
    storeys: 1,
    floorHeightM: 2.85,
    soilType: 'murram',
    foundationDepthM: 1.0,
    roofType: 'hip',
    roofPitchDeg: 25,
    eavesOverhangM: 0.6,
    wallThicknessExtM: 0.2,
    wallThicknessIntM: 0.15,
    slabThicknessM: 0.125,
    bedrooms: 2,
    bathrooms: 1,
    internalWallLengthM: 22,
    externalDoorCount: 2,
    internalDoorCount: 6,
    windowCount: 6,
    avgWindowWidthM: 1.45,
    avgWindowHeightM: 1.15,
  }
);

// 3. 4-Bedroom L-Shaped Executive Bungalow (Custom L-Polygon = 156.0 m²)
const PRESET_4BR_L_ROOMS: Room2D[] = [
  { id: 'rl-kitchen', name: 'Kitchen & Pantry', type: 'kitchen', x: 0, y: 0, width: 4.5, depth: 3.5, floor: 0 },
  { id: 'rl-dining', name: 'Dining Room', type: 'dining', x: 4.5, y: 0, width: 4.0, depth: 3.5, floor: 0 },
  { id: 'rl-living', name: 'Grand Lounge', type: 'living', x: 8.5, y: 0, width: 5.5, depth: 5.5, floor: 0 },
  { id: 'rl-veranda', name: 'Courtyard Veranda', type: 'veranda', x: 8.5, y: 5.5, width: 5.5, depth: 2.0, floor: 0 },
  { id: 'rl-bed2', name: 'Bedroom 2', type: 'bedroom', x: 0, y: 3.5, width: 3.5, depth: 3.5, floor: 0 },
  { id: 'rl-bed3', name: 'Bedroom 3', type: 'bedroom', x: 0, y: 7.0, width: 3.5, depth: 3.25, floor: 0 },
  { id: 'rl-corridor', name: 'Gallery Hall', type: 'corridor', x: 3.5, y: 3.5, width: 1.5, depth: 6.75, floor: 0 },
  { id: 'rl-study', name: 'Foyer & Study', type: 'study', x: 5.0, y: 3.5, width: 3.5, depth: 2.0, floor: 0 },
  { id: 'rl-bath-c', name: 'Common Bath', type: 'bathroom', x: 5.0, y: 5.5, width: 3.5, depth: 2.0, floor: 0 },
  { id: 'rl-bed4', name: 'Bedroom 4', type: 'bedroom', x: 5.0, y: 7.5, width: 3.5, depth: 2.75, floor: 0 },
  { id: 'rl-master', name: 'Master Suite', type: 'bedroom', x: 0, y: 10.25, width: 5.5, depth: 3.25, floor: 0 },
  { id: 'rl-bath-m', name: 'Master Ensuite', type: 'bathroom', x: 5.5, y: 10.25, width: 3.0, depth: 3.25, floor: 0 },
];

const PRESET_4BR_L_PLAN = buildPresetFloorPlan(
  'kenya-4br-l-villa',
  '4-Bedroom L-Shaped Executive Bungalow',
  PRESET_4BR_L_ROOMS,
  0.2,
  0.15,
  [
    // External doors (courtyard veranda entry + kitchen service door)
    { id: 'op-4l-ed1', axis: 'h', coord: 7.5, pos: 11.25, type: 'door', widthM: 1.4, heightM: 2.2, sillHeightM: 0, isExternalDoor: true },
    { id: 'op-4l-ed2', axis: 'v', coord: 0, pos: 1.75, type: 'door', widthM: 1.0, heightM: 2.1, sillHeightM: 0, isExternalDoor: true },
    // External windows (11 windows, ~22.1 m² > 10% of 156 m²)
    { id: 'op-4l-w1', axis: 'h', coord: 0, pos: 2.25, type: 'window', widthM: 1.6, heightM: 1.2, sillHeightM: 0.95 },
    { id: 'op-4l-w2', axis: 'h', coord: 0, pos: 6.5, type: 'window', widthM: 1.8, heightM: 1.3, sillHeightM: 0.9 },
    { id: 'op-4l-w3', axis: 'h', coord: 0, pos: 11.25, type: 'window', widthM: 2.2, heightM: 1.4, sillHeightM: 0.8 },
    { id: 'op-4l-w4', axis: 'v', coord: 14.0, pos: 2.75, type: 'window', widthM: 2.0, heightM: 1.4, sillHeightM: 0.8 },
    { id: 'op-4l-w5', axis: 'v', coord: 0, pos: 5.25, type: 'window', widthM: 1.6, heightM: 1.2, sillHeightM: 0.9 },
    { id: 'op-4l-w6', axis: 'v', coord: 0, pos: 8.6, type: 'window', widthM: 1.6, heightM: 1.2, sillHeightM: 0.9 },
    { id: 'op-4l-w7', axis: 'v', coord: 0, pos: 11.85, type: 'window', widthM: 1.6, heightM: 1.2, sillHeightM: 0.9 },
    { id: 'op-4l-w8', axis: 'h', coord: 13.5, pos: 2.75, type: 'window', widthM: 2.0, heightM: 1.3, sillHeightM: 0.9 },
    { id: 'op-4l-w9', axis: 'h', coord: 13.5, pos: 7.0, type: 'window', widthM: 1.0, heightM: 0.9, sillHeightM: 1.3 },
    { id: 'op-4l-w10', axis: 'v', coord: 8.5, pos: 8.9, type: 'window', widthM: 1.6, heightM: 1.2, sillHeightM: 0.9 },
    { id: 'op-4l-w11', axis: 'v', coord: 8.5, pos: 11.85, type: 'window', widthM: 1.0, heightM: 0.9, sillHeightM: 1.3 },
    // Internal doors
    { id: 'op-4l-id1', axis: 'h', coord: 5.5, pos: 11.25, type: 'door', widthM: 1.2, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4l-id2', axis: 'v', coord: 8.5, pos: 2.0, type: 'door', widthM: 1.2, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4l-id3', axis: 'v', coord: 4.5, pos: 1.75, type: 'door', widthM: 1.0, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4l-id4', axis: 'v', coord: 8.5, pos: 4.5, type: 'door', widthM: 1.0, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4l-id5', axis: 'v', coord: 5.0, pos: 4.5, type: 'door', widthM: 1.0, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4l-id6', axis: 'v', coord: 3.5, pos: 5.25, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4l-id7', axis: 'v', coord: 3.5, pos: 8.6, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4l-id8', axis: 'v', coord: 5.0, pos: 6.5, type: 'door', widthM: 0.8, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4l-id9', axis: 'v', coord: 5.0, pos: 8.9, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4l-id10', axis: 'h', coord: 10.25, pos: 4.25, type: 'door', widthM: 0.95, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4l-id11', axis: 'v', coord: 5.5, pos: 11.85, type: 'door', widthM: 0.85, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
  ]
);

const PRESET_4BR_L_DIMS: BuildingDimensions = syncDimensionsFromFloorPlan(
  PRESET_4BR_L_PLAN,
  {
    plotLengthM: 22,
    plotWidthM: 20,
    footprintLengthM: 14,
    footprintWidthM: 13.5,
    storeys: 1,
    floorHeightM: 3.1,
    soilType: 'red_coffee',
    foundationDepthM: 1.2,
    roofType: 'hip',
    roofPitchDeg: 27,
    eavesOverhangM: 0.65,
    wallThicknessExtM: 0.2,
    wallThicknessIntM: 0.15,
    slabThicknessM: 0.125,
    bedrooms: 4,
    bathrooms: 2,
    internalWallLengthM: 48,
    externalDoorCount: 2,
    internalDoorCount: 11,
    windowCount: 11,
    avgWindowWidthM: 1.64,
    avgWindowHeightM: 1.2,
  }
);

// 4. 4-Bedroom Nairobi Maisonette (2 Storeys, 11.0m x 9.5m = 104.5 m² footprint / 209.0 m² GFA)
const PRESET_4BR_MAIS_ROOMS: Room2D[] = [
  { id: 'rm-veranda', name: 'Entry Porch', type: 'veranda', x: 0, y: 0, width: 5.5, depth: 1.5, floor: 0 },
  { id: 'rm-living', name: 'Sunken Lounge', type: 'living', x: 0, y: 1.5, width: 5.5, depth: 4.5, floor: 0 },
  { id: 'rm-dining', name: 'Dining Area', type: 'dining', x: 0, y: 6.0, width: 2.5, depth: 3.5, floor: 0 },
  { id: 'rm-kitchen', name: 'Fitted Kitchen', type: 'kitchen', x: 2.5, y: 6.0, width: 3.0, depth: 3.5, floor: 0 },
  { id: 'rm-bed1', name: 'Guest / Master BR', type: 'bedroom', x: 5.5, y: 0, width: 3.5, depth: 4.0, floor: 0 },
  { id: 'rm-bath1', name: 'Ensuite Bath', type: 'bathroom', x: 9.0, y: 0, width: 2.0, depth: 4.0, floor: 0 },
  { id: 'rm-stair', name: 'Stair Lobby', type: 'corridor', x: 5.5, y: 4.0, width: 2.0, depth: 3.5, floor: 0 },
  { id: 'rm-bath2', name: 'Cloakroom / Bath', type: 'bathroom', x: 5.5, y: 7.5, width: 2.0, depth: 2.0, floor: 0 },
  { id: 'rm-bed2', name: 'Family / BR 2', type: 'bedroom', x: 7.5, y: 4.0, width: 3.5, depth: 3.5, floor: 0 },
  { id: 'rm-study', name: 'Study / Office', type: 'study', x: 7.5, y: 7.5, width: 3.5, depth: 2.0, floor: 0 },
];

const PRESET_4BR_MAIS_PLAN = buildPresetFloorPlan(
  'kenya-4br-maisonette',
  '4-Bedroom Nairobi Maisonette',
  PRESET_4BR_MAIS_ROOMS,
  0.2,
  0.15,
  [
    // External doors
    { id: 'op-4m-ed1', axis: 'h', coord: 0, pos: 2.75, type: 'door', widthM: 1.2, heightM: 2.2, sillHeightM: 0, isExternalDoor: true },
    { id: 'op-4m-ed2', axis: 'h', coord: 9.5, pos: 4.0, type: 'door', widthM: 1.0, heightM: 2.1, sillHeightM: 0, isExternalDoor: true },
    // External windows (10 generous windows per floor, ~21.7 m² per floor -> passes >=10% both per-footprint & total GFA)
    { id: 'op-4m-w1', axis: 'h', coord: 0, pos: 7.25, type: 'window', widthM: 1.8, heightM: 1.35, sillHeightM: 0.85 },
    { id: 'op-4m-w2', axis: 'h', coord: 0, pos: 10.0, type: 'window', widthM: 1.0, heightM: 1.0, sillHeightM: 1.2 },
    { id: 'op-4m-w3', axis: 'v', coord: 0, pos: 3.75, type: 'window', widthM: 2.2, heightM: 1.4, sillHeightM: 0.8 },
    { id: 'op-4m-w4', axis: 'v', coord: 0, pos: 7.75, type: 'window', widthM: 1.6, heightM: 1.3, sillHeightM: 0.9 },
    { id: 'op-4m-w5', axis: 'h', coord: 9.5, pos: 1.25, type: 'window', widthM: 1.6, heightM: 1.3, sillHeightM: 0.9 },
    { id: 'op-4m-w6', axis: 'h', coord: 9.5, pos: 6.5, type: 'window', widthM: 1.0, heightM: 1.0, sillHeightM: 1.2 },
    { id: 'op-4m-w7', axis: 'h', coord: 9.5, pos: 9.25, type: 'window', widthM: 1.8, heightM: 1.3, sillHeightM: 0.9 },
    { id: 'op-4m-w8', axis: 'v', coord: 11.0, pos: 2.0, type: 'window', widthM: 1.4, heightM: 1.2, sillHeightM: 0.95 },
    { id: 'op-4m-w9', axis: 'v', coord: 11.0, pos: 5.75, type: 'window', widthM: 1.8, heightM: 1.35, sillHeightM: 0.85 },
    { id: 'op-4m-w10', axis: 'v', coord: 11.0, pos: 8.5, type: 'window', widthM: 1.4, heightM: 1.25, sillHeightM: 0.9 },
    // Internal doors
    { id: 'op-4m-id1', axis: 'h', coord: 1.5, pos: 2.75, type: 'door', widthM: 1.1, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4m-id2', axis: 'h', coord: 6.0, pos: 1.25, type: 'door', widthM: 1.0, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4m-id3', axis: 'v', coord: 2.5, pos: 7.75, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4m-id4', axis: 'v', coord: 5.5, pos: 5.0, type: 'door', widthM: 1.0, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4m-id5', axis: 'h', coord: 4.0, pos: 6.5, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4m-id6', axis: 'v', coord: 9.0, pos: 2.2, type: 'door', widthM: 0.8, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4m-id7', axis: 'v', coord: 7.5, pos: 5.75, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4m-id8', axis: 'h', coord: 7.5, pos: 6.5, type: 'door', widthM: 0.8, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
    { id: 'op-4m-id9', axis: 'h', coord: 7.5, pos: 9.0, type: 'door', widthM: 0.9, heightM: 2.1, sillHeightM: 0, isExternalDoor: false },
  ]
);

const PRESET_4BR_MAIS_DIMS: BuildingDimensions = syncDimensionsFromFloorPlan(
  PRESET_4BR_MAIS_PLAN,
  {
    plotLengthM: 18,
    plotWidthM: 16,
    footprintLengthM: 11,
    footprintWidthM: 9.5,
    storeys: 2,
    floorHeightM: 3.0,
    soilType: 'black_cotton',
    foundationDepthM: 2.1,
    roofType: 'hip',
    roofPitchDeg: 27,
    eavesOverhangM: 0.65,
    wallThicknessExtM: 0.2,
    wallThicknessIntM: 0.15,
    slabThicknessM: 0.15,
    bedrooms: 4,
    bathrooms: 4,
    internalWallLengthM: 31,
    externalDoorCount: 2,
    internalDoorCount: 9,
    windowCount: 10,
    avgWindowWidthM: 1.56,
    avgWindowHeightM: 1.25,
  }
);

export const HOUSE_PRESETS: HousePreset[] = [
  {
    id: 'kenya-3br-bungalow',
    name: '3-Bedroom Kenyan Bungalow',
    subtitle: '12m × 10m • 120 m² • Red Coffee Soil',
    description:
      'Classic Kenyan family bungalow with master ensuite, living lounge, dining, kitchen, veranda, Ndarugo machine-cut stone walling, and Box Profile Mabati G28 gable roof.',
    badge: 'Popular',
    dimensions: PRESET_3BR_DIMS,
    materials: {
      wallMaterial: 'machine_cut_stone',
      concreteGrade: 'class_20',
      roofTruss: 'cypress_timber',
      roofCover: 'mabati_box_g28',
      floorFinish: 'ceramic_tile',
      ceiling: 'gypsum',
      windowMaterial: 'steel_casement',
      doorMaterial: 'mahogany_hardwood',
      exteriorPaintHex: '#ebe4d8',
      interiorPaintHex: '#f8fafc',
      roofColorHex: '#7c2d12',
      trimColorHex: '#334155',
      waterCementRatio: 0.5,
      wasteFactorPct: 7,
    },
    floorPlan: PRESET_3BR_PLAN,
  },
  {
    id: 'kenya-2br-starter',
    name: '2-Bedroom Starter Bungalow',
    subtitle: '9.5m × 8.5m • 80.75 m² • Murram Soil',
    description:
      'Cost-efficient Kenyan starter home on murram soil using hollow concrete blocks, Versatile Mabati hip roof, steel casement windows, and compact circulation.',
    badge: 'Starter',
    dimensions: PRESET_2BR_DIMS,
    materials: {
      wallMaterial: 'concrete_block',
      concreteGrade: 'class_20',
      roofTruss: 'cypress_timber',
      roofCover: 'mabati_versatile',
      floorFinish: 'ceramic_tile',
      ceiling: 'gypsum',
      windowMaterial: 'steel_casement',
      doorMaterial: 'steel_security',
      exteriorPaintHex: '#e7e5e4',
      interiorPaintHex: '#f8fafc',
      roofColorHex: '#1e3a5f',
      trimColorHex: '#475569',
      waterCementRatio: 0.5,
      wasteFactorPct: 7,
    },
    floorPlan: PRESET_2BR_PLAN,
  },
  {
    id: 'kenya-4br-l-villa',
    name: '4-Bedroom L-Shaped Executive Bungalow',
    subtitle: 'Custom L-Footprint • 156 m² • Courtyard Villa',
    description:
      'Non-rectangular L-shaped executive bungalow wrapping a sunlit patio courtyard, with machine-cut stone, Decra-style stone-coated steel tiles, aluminium sliding windows, and porcelain floors.',
    badge: 'L-Shape CAD',
    dimensions: PRESET_4BR_L_DIMS,
    materials: {
      wallMaterial: 'machine_cut_stone',
      concreteGrade: 'class_20',
      roofTruss: 'cypress_timber',
      roofCover: 'stone_coated_tile',
      floorFinish: 'porcelain_tile',
      ceiling: 'gypsum',
      windowMaterial: 'aluminium_sliding',
      doorMaterial: 'mahogany_hardwood',
      exteriorPaintHex: '#f3efe6',
      interiorPaintHex: '#ffffff',
      roofColorHex: '#27272a',
      trimColorHex: '#1e293b',
      waterCementRatio: 0.48,
      wasteFactorPct: 8,
    },
    floorPlan: PRESET_4BR_L_PLAN,
  },
  {
    id: 'kenya-4br-maisonette',
    name: '4-Bedroom Nairobi Maisonette',
    subtitle: '2 Storeys • 11m × 9.5m • 209 m² GFA • Black Cotton',
    description:
      'Two-storey Nairobi suburban maisonette engineered for expansive Black Cotton Soil with deep strip footings, Class 25 structural concrete, machine-cut stone, and stone-coated hip roof.',
    badge: '2-Storey',
    dimensions: PRESET_4BR_MAIS_DIMS,
    materials: {
      wallMaterial: 'machine_cut_stone',
      concreteGrade: 'class_25',
      roofTruss: 'cypress_timber',
      roofCover: 'stone_coated_tile',
      floorFinish: 'porcelain_tile',
      ceiling: 'gypsum',
      windowMaterial: 'aluminium_sliding',
      doorMaterial: 'mahogany_hardwood',
      exteriorPaintHex: '#e5e0d5',
      interiorPaintHex: '#f8fafc',
      roofColorHex: '#1f2937',
      trimColorHex: '#0f172a',
      waterCementRatio: 0.48,
      wasteFactorPct: 8,
    },
    floorPlan: PRESET_4BR_MAIS_PLAN,
  },
];
