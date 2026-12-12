import { describe, it, expect } from 'vitest';
import {
  evaluateKenyaBuildingCode,
  getRecommendedFoundationDepth,
} from '../src/engine/index';
import { HOUSE_PRESETS } from '../src/cad/index';
import type {
  BuildingDimensions,
  MaterialSelections,
  OverrideImpact,
} from '../src/types/building';

function getCompliantBaseline(): {
  dimensions: BuildingDimensions;
  materials: MaterialSelections;
} {
  const preset = HOUSE_PRESETS.find((p) => p.id === 'kenya-3br-bungalow') ?? HOUSE_PRESETS[0];
  return {
    dimensions: {
      ...preset.dimensions,
      plotLengthM: 22,
      plotWidthM: 20,
      footprintLengthM: 12,
      footprintWidthM: 10,
      storeys: 1,
      floorHeightM: 3.0,
      soilType: 'red_coffee',
      foundationDepthM: 1.2,
      roofType: 'gable',
      roofPitchDeg: 25,
      windowCount: 10,
      avgWindowWidthM: 1.5,
      avgWindowHeightM: 1.4,
    },
    materials: {
      ...preset.materials,
      concreteGrade: 'class_20',
      waterCementRatio: 0.5,
    },
  };
}

describe('Kenya National Building Code 2024 (NCA) Compliance Engine', () => {
  it('passes all critical checks for a compliant residential preset', () => {
    const { dimensions, materials } = getCompliantBaseline();
    const checks = evaluateKenyaBuildingCode(dimensions, materials);

    expect(checks.length).toBeGreaterThanOrEqual(6);
    const failures = checks.filter((c) => c.status === 'fail');
    expect(failures, `Unexpected failures: ${JSON.stringify(failures)}`).toHaveLength(0);
  });

  it('fails when plot setback is less than 1.5m on any side', () => {
    const { dimensions, materials } = getCompliantBaseline();

    // Footprint 12m on 14m plot => 1.0m setback per side (< 1.5m)
    const tightLength = evaluateKenyaBuildingCode(
      { ...dimensions, plotLengthM: 14, footprintLengthM: 12 },
      materials
    );
    const setbackCheckLen = tightLength.find((c) =>
      `${c.id} ${c.title} ${c.message}`.toLowerCase().includes('setback')
    );
    expect(setbackCheckLen).toBeDefined();
    expect(setbackCheckLen!.status).toBe('fail');

    // Footprint 10m on 12m plot => 1.0m setback per side (< 1.5m)
    const tightWidth = evaluateKenyaBuildingCode(
      { ...dimensions, plotWidthM: 12, footprintWidthM: 10 },
      materials
    );
    const setbackCheckWid = tightWidth.find((c) =>
      `${c.id} ${c.title} ${c.message}`.toLowerCase().includes('setback')
    );
    expect(setbackCheckWid).toBeDefined();
    expect(setbackCheckWid!.status).toBe('fail');
  });

  it('fails when habitable ceiling height is below 2.7m', () => {
    const { dimensions, materials } = getCompliantBaseline();
    const checks = evaluateKenyaBuildingCode({ ...dimensions, floorHeightM: 2.4 }, materials);

    const ceilingCheck = checks.find((c) =>
      `${c.id} ${c.title} ${c.message}`.toLowerCase().match(/ceiling|height|headroom/)
    );
    expect(ceilingCheck).toBeDefined();
    expect(ceilingCheck!.status).toBe('fail');
  });

  it('fails when black cotton soil foundation depth is below 1.8m and passes when compliant', () => {
    const { dimensions, materials } = getCompliantBaseline();

    expect(getRecommendedFoundationDepth('black_cotton', 1)).toBeGreaterThanOrEqual(1.8);
    expect(getRecommendedFoundationDepth('black_cotton', 2)).toBeGreaterThanOrEqual(2.1);

    const shallowChecks = evaluateKenyaBuildingCode(
      { ...dimensions, soilType: 'black_cotton', foundationDepthM: 1.2 },
      materials
    );
    const shallowCheck = shallowChecks.find((c) =>
      `${c.id} ${c.title} ${c.message}`.toLowerCase().match(/foundation|soil|black cotton/)
    );
    expect(shallowCheck).toBeDefined();
    expect(shallowCheck!.status).toBe('fail');

    const deepChecks = evaluateKenyaBuildingCode(
      { ...dimensions, soilType: 'black_cotton', foundationDepthM: 1.8 },
      materials
    );
    const deepCheck = deepChecks.find((c) =>
      `${c.id} ${c.title} ${c.message}`.toLowerCase().match(/foundation|soil|black cotton/)
    );
    expect(deepCheck).toBeDefined();
    expect(deepCheck!.status).toBe('pass');
  });

  it('flags water-to-cement ratio outside 0.45-0.55 and fails extreme ratios (<0.42 or >0.58)', () => {
    const { dimensions, materials } = getCompliantBaseline();

    const findWc = (wc: number) =>
      evaluateKenyaBuildingCode(dimensions, { ...materials, waterCementRatio: wc }).find((c) =>
        `${c.id} ${c.title} ${c.message}`.toLowerCase().match(/water|w\/c/)
      );

    const okCheck = findWc(0.5);
    expect(okCheck).toBeDefined();
    expect(okCheck!.status).toBe('pass');

    const highWarnCheck = findWc(0.57);
    expect(highWarnCheck).toBeDefined();
    expect(['warning', 'fail']).toContain(highWarnCheck!.status);

    const highFailCheck = findWc(0.62);
    expect(highFailCheck).toBeDefined();
    expect(highFailCheck!.status).toBe('fail');

    const lowFailCheck = findWc(0.4);
    expect(lowFailCheck).toBeDefined();
    expect(lowFailCheck!.status).toBe('fail');
  });

  it('flags window-to-floor area ratio below 10% for natural light & ventilation', () => {
    const { dimensions, materials } = getCompliantBaseline();

    // 1 window of 0.6m x 0.6m = 0.36 m² on 120 m² floor = 0.3% << 10%
    const darkChecks = evaluateKenyaBuildingCode(
      { ...dimensions, windowCount: 1, avgWindowWidthM: 0.6, avgWindowHeightM: 0.6 },
      materials
    );
    const lightCheck = darkChecks.find((c) =>
      `${c.id} ${c.title} ${c.message}`.toLowerCase().match(/window|light|ventilation|glaz/)
    );
    expect(lightCheck).toBeDefined();
    expect(['warning', 'fail']).toContain(lightCheck!.status);
  });

  it('flags excessive plot coverage (>65% fail), shallow pitched roof, and Class 20 on multi-storey', () => {
    const { dimensions, materials } = getCompliantBaseline();

    // High plot coverage: 120 m² on 140 m² plot = 85.7% > 65%
    const denseChecks = evaluateKenyaBuildingCode(
      { ...dimensions, plotLengthM: 14, plotWidthM: 10 },
      materials
    );
    const covCheck = denseChecks.find((c) =>
      `${c.id} ${c.title} ${c.message}`.toLowerCase().includes('coverage')
    );
    expect(covCheck).toBeDefined();
    expect(covCheck!.status).toBe('fail');

    // Low gable roof pitch (< 15 deg)
    const flatPitchChecks = evaluateKenyaBuildingCode(
      { ...dimensions, roofType: 'gable', roofPitchDeg: 10 },
      materials
    );
    const pitchCheck = flatPitchChecks.find((c) =>
      `${c.id} ${c.title} ${c.message}`.toLowerCase().match(/pitch|roof/)
    );
    expect(pitchCheck).toBeDefined();
    expect(['warning', 'fail']).toContain(pitchCheck!.status);

    // 2 storeys using Class 20 concrete
    const multiStoreyChecks = evaluateKenyaBuildingCode(
      { ...dimensions, storeys: 2, foundationDepthM: 1.5 },
      { ...materials, concreteGrade: 'class_20' }
    );
    const gradeCheck = multiStoreyChecks.find((c) =>
      `${c.id} ${c.title} ${c.message}`.toLowerCase().match(/class 25|concrete grade|grade/)
    );
    expect(gradeCheck).toBeDefined();
    expect(['warning', 'fail']).toContain(gradeCheck!.status);
  });

  it('surfaces critical/warning quantity override impacts as compliance checks', () => {
    const { dimensions, materials } = getCompliantBaseline();
    const overrideImpacts: OverrideImpact[] = [
      {
        key: 'cementBags',
        label: 'Cement (50kg bags)',
        computedQty: 300,
        overrideQty: 180,
        unit: 'bags',
        deltaQty: -120,
        deltaPct: -40,
        deltaCostKes: -86400,
        severity: 'critical',
        engineeringNote: 'Cement reduced by 40%, risking structural concrete failure.',
      },
    ];

    const checks = evaluateKenyaBuildingCode(dimensions, materials, undefined, overrideImpacts);
    const overrideCheck = checks.find((c) =>
      `${c.id} ${c.title} ${c.message}`.toLowerCase().includes('cement')
    );
    expect(overrideCheck).toBeDefined();
    expect(['warning', 'fail']).toContain(overrideCheck!.status);
  });
});
