import { describe, it, expect } from 'vitest';
import {
  HOUSE_PRESETS,
  deriveWallsAndBoundsFromRooms,
  scaleFloorPlanToDimensions,
  syncDimensionsFromFloorPlan,
} from '../src/cad/index';
import type { Room2D, WallSegment2D } from '../src/types/building';

function wallLength(w: WallSegment2D): number {
  const dx = w.end.x - w.start.x;
  const dy = w.end.y - w.start.y;
  return Math.hypot(dx, dy);
}

function canonicalSegmentKey(w: WallSegment2D): string {
  const p1 = `${w.start.x.toFixed(3)},${w.start.y.toFixed(3)}`;
  const p2 = `${w.end.x.toFixed(3)},${w.end.y.toFixed(3)}`;
  return p1 < p2 ? `${p1}|${p2}` : `${p2}|${p1}`;
}

function rectOverlapArea(a: Room2D, b: Room2D): number {
  const ox = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const oy = Math.max(0, Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y));
  return ox * oy;
}

describe('HOUSE_PRESETS Floor Plan Geometry & Wall Graph Invariants', () => {
  it('defines all 4 Kenyan residential presets including L-shaped bungalow and 2-storey maisonette', () => {
    expect(HOUSE_PRESETS).toHaveLength(4);
    const ids = HOUSE_PRESETS.map((p) => p.id);
    expect(ids).toContain('kenya-3br-bungalow');
    expect(ids).toContain('kenya-2br-starter');
    expect(ids).toContain('kenya-4br-l-villa');
    expect(ids).toContain('kenya-4br-maisonette');

    const lVilla = HOUSE_PRESETS.find((p) => p.id === 'kenya-4br-l-villa')!;
    expect(lVilla.floorPlan.bounds.footprintAreaSqm).toBeLessThan(
      lVilla.floorPlan.bounds.widthM * lVilla.floorPlan.bounds.depthM - 1
    );

    const maisonette = HOUSE_PRESETS.find((p) => p.id === 'kenya-4br-maisonette')!;
    expect(maisonette.dimensions.storeys).toBe(2);
    expect(maisonette.dimensions.soilType).toBe('black_cotton');
    expect(maisonette.dimensions.foundationDepthM).toBeGreaterThanOrEqual(1.8);
  });

  it('validates rooms, deduplicated shared internal walls, bounds, and openings across all 4 presets', () => {
    for (const preset of HOUSE_PRESETS) {
      const fp = preset.floorPlan;
      expect(fp.rooms.length, `${preset.id}: non-empty rooms`).toBeGreaterThan(0);
      expect(fp.walls.length, `${preset.id}: non-empty walls`).toBeGreaterThan(0);
      expect(fp.openings.length, `${preset.id}: non-empty openings`).toBeGreaterThan(0);

      // Positive bounds
      expect(fp.bounds.widthM, `${preset.id}: widthM`).toBeGreaterThan(0);
      expect(fp.bounds.depthM, `${preset.id}: depthM`).toBeGreaterThan(0);
      expect(fp.bounds.footprintAreaSqm, `${preset.id}: footprintAreaSqm`).toBeGreaterThan(0);
      expect(fp.bounds.externalPerimeterM, `${preset.id}: externalPerimeterM`).toBeGreaterThan(0);
      expect(fp.bounds.internalWallLengthM, `${preset.id}: internalWallLengthM`).toBeGreaterThan(0);

      expect(fp.bounds.widthM).toBeCloseTo(fp.bounds.maxX - fp.bounds.minX, 2);
      expect(fp.bounds.depthM).toBeCloseTo(fp.bounds.maxY - fp.bounds.minY, 2);

      // Rooms have positive dims and do not overlap
      for (let i = 0; i < fp.rooms.length; i++) {
        const r = fp.rooms[i];
        expect(r.width, `${preset.id} room ${r.name} width`).toBeGreaterThan(0);
        expect(r.depth, `${preset.id} room ${r.name} depth`).toBeGreaterThan(0);
        for (let j = i + 1; j < fp.rooms.length; j++) {
          const other = fp.rooms[j];
          if ((r.floor ?? 0) === (other.floor ?? 0)) {
            expect(
              rectOverlapArea(r, other),
              `${preset.id}: rooms "${r.name}" and "${other.name}" overlap`
            ).toBeLessThan(1e-3);
          }
        }
      }

      // Deduplicated walls (no duplicate identical start-end segments)
      const segKeys = new Set<string>();
      let extSum = 0;
      let intSum = 0;
      for (const w of fp.walls) {
        const len = wallLength(w);
        expect(len, `${preset.id} wall ${w.id} positive length`).toBeGreaterThan(0.01);
        const key = canonicalSegmentKey(w);
        expect(segKeys.has(key), `${preset.id}: duplicate wall segment ${key}`).toBe(false);
        segKeys.add(key);

        if (w.isExternal) {
          extSum += len;
        } else {
          intSum += len;
        }
      }

      expect(extSum, `${preset.id}: external wall sum matches bounds`).toBeCloseTo(
        fp.bounds.externalPerimeterM,
        1
      );
      expect(intSum, `${preset.id}: internal wall sum matches bounds`).toBeCloseTo(
        fp.bounds.internalWallLengthM,
        1
      );

      // Valid openings pointing to existing walls
      const wallIds = new Set(fp.walls.map((w) => w.id));
      for (const op of fp.openings) {
        expect(wallIds.has(op.wallId), `${preset.id}: opening ${op.id} wallId exists`).toBe(true);
        expect(op.offsetRatio, `${preset.id}: opening ${op.id} offsetRatio`).toBeGreaterThan(0);
        expect(op.offsetRatio, `${preset.id}: opening ${op.id} offsetRatio`).toBeLessThan(1);
        expect(op.widthM, `${preset.id}: opening ${op.id} widthM`).toBeGreaterThan(0);
        expect(op.heightM, `${preset.id}: opening ${op.id} heightM`).toBeGreaterThan(0);
        expect(op.sillHeightM, `${preset.id}: opening ${op.id} sillHeightM`).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('deriveWallsAndBoundsFromRooms', () => {
  it('deduplicates shared internal wall between two touching rooms accurately', () => {
    const rooms: Room2D[] = [
      { id: 'r1', name: 'Living', type: 'living', x: 0, y: 0, width: 4, depth: 4 },
      { id: 'r2', name: 'Bedroom', type: 'bedroom', x: 4, y: 0, width: 4, depth: 4 },
    ];

    const result = deriveWallsAndBoundsFromRooms(rooms, 0.2, 0.15);

    expect(result.bounds.widthM).toBeCloseTo(8, 3);
    expect(result.bounds.depthM).toBeCloseTo(4, 3);
    expect(result.bounds.footprintAreaSqm).toBeCloseTo(32, 3);
    expect(result.bounds.externalPerimeterM).toBeCloseTo(24, 3);
    expect(result.bounds.internalWallLengthM).toBeCloseTo(4, 3);

    const internalWalls = result.walls.filter((w) => !w.isExternal);
    const internalLen = internalWalls.reduce((sum, w) => sum + wallLength(w), 0);
    expect(internalLen).toBeCloseTo(4, 3);

    // Ensure no duplicate segments
    const keys = result.walls.map(canonicalSegmentKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('computes exact union area and perimeter for an L-shaped room arrangement', () => {
    const rooms: Room2D[] = [
      { id: 'a', name: 'Living', type: 'living', x: 0, y: 0, width: 6, depth: 4 },
      { id: 'b', name: 'Kitchen', type: 'kitchen', x: 6, y: 0, width: 4, depth: 4 },
      { id: 'c', name: 'Master', type: 'bedroom', x: 0, y: 4, width: 6, depth: 5 },
    ];
    // Total area = 24 + 16 + 30 = 70 m² (bounding box is 10 × 9 = 90 m²)
    // External perimeter = 10 (top) + 4 (right) + 4 (step) + 5 (right lower) + 6 (bottom) + 9 (left) = 38 m
    // Internal shared walls = 4m (a|b) + 6m (a|c) = 10 m
    const result = deriveWallsAndBoundsFromRooms(rooms, 0.2, 0.15);

    expect(result.bounds.widthM).toBeCloseTo(10, 3);
    expect(result.bounds.depthM).toBeCloseTo(9, 3);
    expect(result.bounds.footprintAreaSqm).toBeCloseTo(70, 3);
    expect(result.bounds.externalPerimeterM).toBeCloseTo(38, 3);
    expect(result.bounds.internalWallLengthM).toBeCloseTo(10, 3);
  });
});

describe('scaleFloorPlanToDimensions & syncDimensionsFromFloorPlan', () => {
  it('scales floor plan proportionally and preserves valid walls and openings', () => {
    const preset = HOUSE_PRESETS.find((p) => p.id === 'kenya-3br-bungalow') ?? HOUSE_PRESETS[0];
    const targetL = 15;
    const targetW = 12;

    const scaled = scaleFloorPlanToDimensions(
      preset.floorPlan,
      targetL,
      targetW,
      preset.dimensions.wallThicknessExtM,
      preset.dimensions.wallThicknessIntM
    );

    expect(Math.abs(scaled.bounds.widthM - targetL)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(scaled.bounds.depthM - targetW)).toBeLessThanOrEqual(0.5);
    expect(scaled.bounds.footprintAreaSqm).toBeGreaterThan(preset.floorPlan.bounds.footprintAreaSqm);
    expect(scaled.bounds.externalPerimeterM).toBeGreaterThan(
      preset.floorPlan.bounds.externalPerimeterM
    );
    expect(scaled.rooms.length).toBe(preset.floorPlan.rooms.length);
    expect(scaled.openings.length).toBeGreaterThan(0);

    // Every opening maps to a valid wall ID
    const wallIds = new Set(scaled.walls.map((w) => w.id));
    for (const op of scaled.openings) {
      expect(wallIds.has(op.wallId)).toBe(true);
    }
  });

  it('syncs dimensions cleanly from floor plan while preserving structural/site parameters', () => {
    const preset = HOUSE_PRESETS.find((p) => p.id === 'kenya-4br-maisonette') ?? HOUSE_PRESETS[0];
    const customCurrent = {
      ...preset.dimensions,
      storeys: 3 as const,
      floorHeightM: 3.3,
      soilType: 'black_cotton' as const,
      foundationDepthM: 2.2,
      roofType: 'flat_rc' as const,
      plotLengthM: 30,
      plotWidthM: 25,
    };

    const synced = syncDimensionsFromFloorPlan(preset.floorPlan, customCurrent);

    expect(synced.footprintLengthM).toBeCloseTo(preset.floorPlan.bounds.widthM, 2);
    expect(synced.footprintWidthM).toBeCloseTo(preset.floorPlan.bounds.depthM, 2);
    expect(synced.internalWallLengthM).toBeCloseTo(preset.floorPlan.bounds.internalWallLengthM, 2);

    const expectedBedrooms = preset.floorPlan.rooms.filter((r) => r.type === 'bedroom').length;
    const expectedBathrooms = preset.floorPlan.rooms.filter((r) => r.type === 'bathroom').length;
    const expectedWindows = preset.floorPlan.openings.filter((o) => o.type === 'window').length;

    expect(synced.bedrooms).toBe(expectedBedrooms);
    expect(synced.bathrooms).toBe(expectedBathrooms);
    expect(synced.windowCount).toBe(expectedWindows);

    // Preserved user-set structural/site parameters
    expect(synced.storeys).toBe(3);
    expect(synced.floorHeightM).toBe(3.3);
    expect(synced.soilType).toBe('black_cotton');
    expect(synced.foundationDepthM).toBe(2.2);
    expect(synced.roofType).toBe('flat_rc');
    expect(synced.plotLengthM).toBe(30);
    expect(synced.plotWidthM).toBe(25);
  });
});
