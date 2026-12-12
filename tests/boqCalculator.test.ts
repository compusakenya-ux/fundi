import { describe, it, expect } from 'vitest';
import {
  REGION_MULTIPLIERS,
  SOIL_PROFILES,
  createDefaultPriceMap,
  getEffectiveUnitRateKes,
  getRecommendedFoundationDepth,
  calculateBoQ,
  exportBoQToCsv,
} from '../src/engine/index';
import { HOUSE_PRESETS } from '../src/cad/index';
import type {
  BuildingDimensions,
  FloorFinishId,
  MaterialKey,
  RegionId,
  RoofCoverId,
  RoofTrussId,
  SoilType,
  WallMaterialId,
} from '../src/types/building';

const ALL_MATERIAL_KEYS: MaterialKey[] = [
  'cement_32_5',
  'cement_42_5',
  'river_sand',
  'plaster_sand',
  'ballast',
  'hardcore',
  'murram',
  'water_1000l',
  'stone_9inch',
  'stone_6inch',
  'concrete_block_6',
  'concrete_block_9',
  'issb_block',
  'clay_brick',
  'hoop_iron_roll',
  'rebar_d8',
  'rebar_d10',
  'rebar_d12',
  'rebar_d16',
  'binding_wire_kg',
  'brc_a142',
  'dpm_1000g_sqm',
  'dpc_roll',
  'anti_termite_l',
  'formwork_timber_ft',
  'cypress_4x2_ft',
  'cypress_3x2_ft',
  'cypress_2x2_ft',
  'cypress_fascia_ft',
  'bluegum_4x2_ft',
  'bluegum_3x2_ft',
  'lgs_truss_m',
  'wire_nails_kg',
  'roofing_nails_kg',
  'mabati_box_m',
  'mabati_versatile_m',
  'stone_coated_tile_pc',
  'concrete_tile_pc',
  'ridge_cap_pc',
  'pvc_gutter_m',
  'steel_window_sqm',
  'aluminium_window_sqm',
  'upvc_window_sqm',
  'mahogany_door_pc',
  'steel_door_pc',
  'flush_door_pc',
  'ceramic_tile_sqm',
  'porcelain_tile_sqm',
  'terrazzo_sqm',
  'wood_laminate_sqm',
  'tile_adhesive_bag',
  'gypsum_board_pc',
  'tng_ceiling_sqm',
  'paint_primer_l',
  'paint_interior_l',
  'paint_exterior_l',
  'paint_gloss_l',
  'electrical_kit_sqm',
  'plumbing_kit_bath',
];

function getBasePreset() {
  return HOUSE_PRESETS.find((p) => p.id === 'kenya-3br-bungalow') ?? HOUSE_PRESETS[0];
}

function assertReportInvariants(report: ReturnType<typeof calculateBoQ>, contextLabel: string) {
  expect(report.currency, `${contextLabel}: currency`).toBe('KES');
  expect(Number.isFinite(report.grandTotalMaterialsKes), `${contextLabel}: finite grandTotal`).toBe(true);
  expect(report.grandTotalMaterialsKes, `${contextLabel}: positive grandTotal`).toBeGreaterThan(0);
  expect(Number.isFinite(report.grossFloorAreaSqm), `${contextLabel}: finite GFA`).toBe(true);
  expect(report.grossFloorAreaSqm, `${contextLabel}: positive GFA`).toBeGreaterThan(0);
  expect(Number.isFinite(report.footprintAreaSqm), `${contextLabel}: finite footprint`).toBe(true);
  expect(report.footprintAreaSqm, `${contextLabel}: positive footprint`).toBeGreaterThan(0);
  expect(Number.isFinite(report.costPerSqmKes), `${contextLabel}: finite cost/sqm`).toBe(true);
  expect(report.costPerSqmKes, `${contextLabel}: positive cost/sqm`).toBeGreaterThan(0);
  expect(Number.isFinite(report.plotCoveragePct), `${contextLabel}: finite coverage`).toBe(true);
  expect(report.plotCoveragePct, `${contextLabel}: non-negative coverage`).toBeGreaterThanOrEqual(0);

  // Metrics finite and non-negative
  for (const [k, v] of Object.entries(report.metrics)) {
    expect(Number.isFinite(v), `${contextLabel}: metric ${k} finite`).toBe(true);
    expect(v, `${contextLabel}: metric ${k} >= 0`).toBeGreaterThanOrEqual(0);
  }

  // Sections finite, non-negative, and sum to grandTotalMaterialsKes
  expect(report.sections.length, `${contextLabel}: 7 IQSK sections`).toBe(7);
  let sumSections = 0;
  let sumShare = 0;
  for (const sec of report.sections) {
    expect(Number.isFinite(sec.subtotalKes), `${contextLabel}: section ${sec.id} finite`).toBe(true);
    expect(sec.subtotalKes, `${contextLabel}: section ${sec.id} >= 0`).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(sec.shareOfTotalPct), `${contextLabel}: section ${sec.id} share finite`).toBe(true);
    expect(sec.shareOfTotalPct, `${contextLabel}: section ${sec.id} share >= 0`).toBeGreaterThanOrEqual(0);
    sumSections += sec.subtotalKes;
    sumShare += sec.shareOfTotalPct;

    for (const item of sec.items) {
      expect(Number.isFinite(item.quantity), `${contextLabel}: item ${item.id} qty finite`).toBe(true);
      expect(item.quantity, `${contextLabel}: item ${item.id} qty >= 0`).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(item.unitRateKes), `${contextLabel}: item ${item.id} rate finite`).toBe(true);
      expect(item.unitRateKes, `${contextLabel}: item ${item.id} rate >= 0`).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(item.totalKes), `${contextLabel}: item ${item.id} total finite`).toBe(true);
      expect(item.totalKes, `${contextLabel}: item ${item.id} total >= 0`).toBeGreaterThanOrEqual(0);
    }
  }

  expect(Math.abs(sumSections - report.grandTotalMaterialsKes), `${contextLabel}: section sum matches grandTotal`).toBeLessThanOrEqual(5);
  expect(sumShare, `${contextLabel}: share sum ~100%`).toBeGreaterThan(99);
  expect(sumShare, `${contextLabel}: share sum ~100%`).toBeLessThan(101);

  // Raw materials finite and non-negative
  expect(report.rawMaterials.length, `${contextLabel}: rawMaterials non-empty`).toBeGreaterThan(0);
  for (const rm of report.rawMaterials) {
    expect(Number.isFinite(rm.quantity), `${contextLabel}: rm ${rm.materialKey} qty finite`).toBe(true);
    expect(rm.quantity, `${contextLabel}: rm ${rm.materialKey} qty >= 0`).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(rm.unitRateKes), `${contextLabel}: rm ${rm.materialKey} rate finite`).toBe(true);
    expect(rm.unitRateKes, `${contextLabel}: rm ${rm.materialKey} rate >= 0`).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(rm.totalKes), `${contextLabel}: rm ${rm.materialKey} total finite`).toBe(true);
    expect(rm.totalKes, `${contextLabel}: rm ${rm.materialKey} total >= 0`).toBeGreaterThanOrEqual(0);
  }
}

describe('Kenyan Material Prices & Regional Multipliers', () => {
  it('populates all 59 MaterialKey entries with valid positive Nairobi baseline KES prices', () => {
    const priceMap = createDefaultPriceMap();
    for (const key of ALL_MATERIAL_KEYS) {
      const item = priceMap[key];
      expect(item, `missing price entry for ${key}`).toBeDefined();
      expect(item.key).toBe(key);
      expect(item.label.length).toBeGreaterThan(0);
      expect(item.unit.length).toBeGreaterThan(0);
      expect(item.basePriceKes).toBeGreaterThan(0);
    }
  });

  it('applies regional multipliers and honors explicit user KES overrides directly', () => {
    const priceMap = createDefaultPriceMap();
    const cement = priceMap.cement_32_5;
    expect(REGION_MULTIPLIERS.nairobi.multiplier).toBe(1.0);
    expect(REGION_MULTIPLIERS.upcountry.multiplier).toBeGreaterThan(1.0);

    expect(getEffectiveUnitRateKes(cement, 1.0)).toBe(cement.basePriceKes);
    expect(getEffectiveUnitRateKes(cement, REGION_MULTIPLIERS.upcountry.multiplier)).toBe(
      Math.round(cement.basePriceKes * REGION_MULTIPLIERS.upcountry.multiplier)
    );

    const overridden = { ...cement, overridePriceKes: 999 };
    expect(getEffectiveUnitRateKes(overridden, REGION_MULTIPLIERS.upcountry.multiplier)).toBe(999);
  });
});

describe('Concrete Mix Yields & Water-to-Cement Ratio', () => {
  it('computes concrete volumes, blinding (1:4:8), Class 20 (1:2:4) vs Class 25 (1:1.5:3), and water-to-cement demand', () => {
    const preset = getBasePreset();
    const priceMap = createDefaultPriceMap();

    const dims2Storey: BuildingDimensions = {
      ...preset.dimensions,
      storeys: 2,
    };

    const class20Report = calculateBoQ({
      dimensions: dims2Storey,
      materials: { ...preset.materials, concreteGrade: 'class_20', waterCementRatio: 0.5 },
      priceMap,
      region: 'nairobi',
      floorPlan: preset.floorPlan,
    });

    const class25Report = calculateBoQ({
      dimensions: dims2Storey,
      materials: { ...preset.materials, concreteGrade: 'class_25', waterCementRatio: 0.5 },
      priceMap,
      region: 'nairobi',
      floorPlan: preset.floorPlan,
    });

    // Substructure includes 50mm 1:4:8 blinding line item
    const substructure = class20Report.sections.find((s) => s.id === 'substructure');
    expect(substructure).toBeDefined();
    const hasBlinding = substructure!.items.some((item) =>
      `${item.description} ${item.formulaNote ?? ''}`.toLowerCase().includes('blinding')
    );
    expect(hasBlinding).toBe(true);

    // Concrete volume sums properly
    const m = class20Report.metrics;
    expect(m.foundationVolumeCum).toBeGreaterThan(0);
    expect(m.groundSlabVolumeCum).toBeGreaterThan(0);
    expect(m.suspendedSlabVolumeCum).toBeGreaterThan(0);
    expect(m.columnsBeamsVolumeCum).toBeGreaterThan(0);
    expect(m.totalConcreteVolumeCum).toBeGreaterThanOrEqual(
      m.foundationVolumeCum + m.groundSlabVolumeCum + m.suspendedSlabVolumeCum + m.columnsBeamsVolumeCum - 0.5
    );

    // Class 25 (1:1.5:3, 42.5N cement) uses more cement / higher superstructure cost than Class 20 (1:2:4)
    const c25Cement425 = class25Report.rawMaterials.find((r) => r.materialKey === 'cement_42_5');
    expect(c25Cement425).toBeDefined();
    expect(c25Cement425!.quantity).toBeGreaterThan(0);
    expect(class25Report.metrics.totalCementBags).toBeGreaterThan(class20Report.metrics.totalCementBags);

    const super20 = class20Report.sections.find((s) => s.id === 'superstructure')!;
    const super25 = class25Report.sections.find((s) => s.id === 'superstructure')!;
    expect(super25.subtotalKes).toBeGreaterThan(super20.subtotalKes);

    // Water-to-cement ratio: 0.50 = 25L/50kg bag mixing + curing water
    expect(class20Report.metrics.totalWaterLitres).toBeGreaterThanOrEqual(
      class20Report.metrics.totalCementBags * 25
    );

    // Higher water-to-cement ratio strictly increases water demand
    const wetReport = calculateBoQ({
      dimensions: dims2Storey,
      materials: { ...preset.materials, concreteGrade: 'class_20', waterCementRatio: 0.55 },
      priceMap,
      region: 'nairobi',
      floorPlan: preset.floorPlan,
    });
    const dryReport = calculateBoQ({
      dimensions: dims2Storey,
      materials: { ...preset.materials, concreteGrade: 'class_20', waterCementRatio: 0.45 },
      priceMap,
      region: 'nairobi',
      floorPlan: preset.floorPlan,
    });
    expect(wetReport.metrics.totalWaterLitres).toBeGreaterThan(dryReport.metrics.totalWaterLitres);
  });
});

describe('Walling Material Swaps & Opening Deductions', () => {
  it('yields physically accurate unit counts per m² across machine_cut_stone, concrete_block, issb, and clay_brick', () => {
    const preset = getBasePreset();
    const priceMap = createDefaultPriceMap();

    const runWithWall = (wallMaterial: WallMaterialId) =>
      calculateBoQ({
        dimensions: preset.dimensions,
        materials: { ...preset.materials, wallMaterial, wasteFactorPct: 5 },
        priceMap,
        region: 'nairobi',
        floorPlan: preset.floorPlan,
      });

    const stoneReport = runWithWall('machine_cut_stone');
    const blockReport = runWithWall('concrete_block');
    const issbReport = runWithWall('issb');
    const brickReport = runWithWall('clay_brick');

    const getWallMasonryCount = (report: ReturnType<typeof calculateBoQ>, keys: MaterialKey[]) => {
      const wallSection = report.sections.find((s) => s.id === 'walling')!;
      return wallSection.items
        .filter((item) => item.materialKey && keys.includes(item.materialKey))
        .reduce((acc, item) => acc + item.quantity, 0);
    };

    const netTotalWallArea =
      stoneReport.metrics.externalWallAreaNetSqm + stoneReport.metrics.internalWallAreaNetSqm;
    expect(netTotalWallArea).toBeGreaterThan(0);
    expect(stoneReport.metrics.openingsAreaSqm).toBeGreaterThan(0);
    expect(stoneReport.metrics.externalWallAreaNetSqm).toBeLessThan(
      stoneReport.metrics.externalWallAreaGrossSqm
    );

    const stoneUnits = getWallMasonryCount(stoneReport, ['stone_9inch', 'stone_6inch']);
    const blockUnits = getWallMasonryCount(blockReport, ['concrete_block_9', 'concrete_block_6']);
    const issbUnits = getWallMasonryCount(issbReport, ['issb_block']);
    const brickUnits = getWallMasonryCount(brickReport, ['clay_brick']);

    // Physical Kenyan unit densities with ~5% waste:
    // Machine-cut stone ~12.3/m² (+5% ≈ 12.9)
    const stonePerSqm = stoneUnits / netTotalWallArea;
    expect(stonePerSqm).toBeGreaterThan(11.5);
    expect(stonePerSqm).toBeLessThan(15.5);

    // Concrete block ~12.5/m² (+5% ≈ 13.1)
    const blockPerSqm = blockUnits / netTotalWallArea;
    expect(blockPerSqm).toBeGreaterThan(11.5);
    expect(blockPerSqm).toBeLessThan(15.5);

    // ISSB ~29.5/m² (+5% ≈ 31.0)
    const issbPerSqm = issbUnits / netTotalWallArea;
    expect(issbPerSqm).toBeGreaterThan(26.5);
    expect(issbPerSqm).toBeLessThan(35.0);

    // Clay brick: ~118/m² external (1-brick) & ~59/m² internal (½-brick)
    const expectedBricks =
      (brickReport.metrics.externalWallAreaNetSqm * 118 +
        brickReport.metrics.internalWallAreaNetSqm * 59) *
      1.05;
    expect(brickUnits).toBeGreaterThan(expectedBricks * 0.8);
    expect(brickUnits).toBeLessThan(expectedBricks * 1.25);

    // Strict physical ordering: clay_brick > issb > stone/block
    expect(brickUnits).toBeGreaterThan(issbUnits);
    expect(issbUnits).toBeGreaterThan(stoneUnits);
  });

  it('deducts openings area so larger windows reduce net wall area and masonry units', () => {
    const preset = getBasePreset();
    const priceMap = createDefaultPriceMap();

    const smallWindows = calculateBoQ({
      dimensions: { ...preset.dimensions, windowCount: 4, avgWindowWidthM: 1.0, avgWindowHeightM: 1.0 },
      materials: preset.materials,
      priceMap,
      region: 'nairobi',
    });

    const largeWindows = calculateBoQ({
      dimensions: { ...preset.dimensions, windowCount: 12, avgWindowWidthM: 1.8, avgWindowHeightM: 1.5 },
      materials: preset.materials,
      priceMap,
      region: 'nairobi',
    });

    expect(largeWindows.metrics.openingsAreaSqm).toBeGreaterThan(smallWindows.metrics.openingsAreaSqm);
    expect(largeWindows.metrics.externalWallAreaNetSqm).toBeLessThan(
      smallWindows.metrics.externalWallAreaNetSqm
    );

    const getWallStones = (r: ReturnType<typeof calculateBoQ>) =>
      r.sections
        .find((s) => s.id === 'walling')!
        .items.filter((i) => i.materialKey === 'stone_9inch' || i.materialKey === 'stone_6inch')
        .reduce((a, b) => a + b.quantity, 0);

    expect(getWallStones(largeWindows)).toBeLessThan(getWallStones(smallWindows));
  });
});

describe('Steel Rebar Weight (D²/162.2 × L) & Binding Wire (12 kg/tonne)', () => {
  it('matches standard 12m rebar unit weights and 12 kg/tonne binding wire ratio', () => {
    const maisonette =
      HOUSE_PRESETS.find((p) => p.id === 'kenya-4br-maisonette') ?? getBasePreset();
    const priceMap = createDefaultPriceMap();

    const report = calculateBoQ({
      dimensions: maisonette.dimensions,
      materials: maisonette.materials,
      priceMap,
      region: 'nairobi',
      floorPlan: maisonette.floorPlan,
    });

    const barDiameters: Array<{ key: MaterialKey; d: number }> = [
      { key: 'rebar_d8', d: 8 },
      { key: 'rebar_d10', d: 10 },
      { key: 'rebar_d12', d: 12 },
      { key: 'rebar_d16', d: 16 },
    ];

    let weightFrom12mBarsKg = 0;
    let totalBars = 0;
    for (const { key, d } of barDiameters) {
      const rm = report.rawMaterials.find((r) => r.materialKey === key);
      if (rm && rm.quantity > 0) {
        totalBars += rm.quantity;
        const unitBarWeightKg = ((d * d) / 162.2) * 12;
        weightFrom12mBarsKg += rm.quantity * unitBarWeightKg;
      }
    }

    expect(totalBars).toBeGreaterThan(0);
    expect(report.metrics.totalRebarKg).toBeGreaterThan(0);

    // Theoretical bar weight vs reported totalRebarKg should agree closely (allowing bar count rounding/waste)
    const ratio = weightFrom12mBarsKg / report.metrics.totalRebarKg;
    expect(ratio).toBeGreaterThan(0.8);
    expect(ratio).toBeLessThan(1.25);

    // Binding wire = ~12 kg per 1,000 kg rebar
    const bindingWire = report.rawMaterials.find((r) => r.materialKey === 'binding_wire_kg');
    expect(bindingWire).toBeDefined();
    const expectedBindingKg = (report.metrics.totalRebarKg / 1000) * 12;
    expect(bindingWire!.quantity).toBeGreaterThanOrEqual(Math.floor(expectedBindingKg * 0.85));
    expect(bindingWire!.quantity).toBeLessThanOrEqual(Math.ceil(expectedBindingKg * 1.3) + 2);
  });
});

describe('Soil Escalation (Black Cotton vs Red Coffee vs Rocky)', () => {
  it('enforces deeper foundations and strictly higher substructure cost on black_cotton soil', () => {
    expect(SOIL_PROFILES.black_cotton.requiresRaftOrDeepStrip).toBe(true);
    expect(getRecommendedFoundationDepth('black_cotton', 1)).toBeGreaterThanOrEqual(1.8);
    expect(getRecommendedFoundationDepth('black_cotton', 1)).toBeGreaterThan(
      getRecommendedFoundationDepth('red_coffee', 1)
    );
    expect(getRecommendedFoundationDepth('red_coffee', 1)).toBeGreaterThan(
      getRecommendedFoundationDepth('rocky', 1)
    );

    const preset = getBasePreset();
    const priceMap = createDefaultPriceMap();

    const runSoil = (soilType: SoilType) =>
      calculateBoQ({
        dimensions: {
          ...preset.dimensions,
          soilType,
          foundationDepthM: getRecommendedFoundationDepth(soilType, preset.dimensions.storeys),
        },
        materials: preset.materials,
        priceMap,
        region: 'nairobi',
        floorPlan: preset.floorPlan,
      });

    const blackCotton = runSoil('black_cotton');
    const redCoffee = runSoil('red_coffee');
    const rocky = runSoil('rocky');

    const subCost = (r: ReturnType<typeof calculateBoQ>) =>
      r.sections.find((s) => s.id === 'substructure')!.subtotalKes;

    expect(subCost(blackCotton)).toBeGreaterThan(subCost(redCoffee));
    expect(subCost(redCoffee)).toBeGreaterThan(subCost(rocky));
    expect(blackCotton.grandTotalMaterialsKes).toBeGreaterThan(redCoffee.grandTotalMaterialsKes);
    expect(redCoffee.grandTotalMaterialsKes).toBeGreaterThan(rocky.grandTotalMaterialsKes);
  });
});

describe('Monotonicity & Global Invariants', () => {
  it('strictly increases grandTotalMaterialsKes when length, width, storeys, region multiplier, or KES price increase', () => {
    const preset = getBasePreset();
    const priceMap = createDefaultPriceMap();

    const base = calculateBoQ({
      dimensions: preset.dimensions,
      materials: preset.materials,
      priceMap,
      region: 'nairobi',
    });

    const longer = calculateBoQ({
      dimensions: { ...preset.dimensions, footprintLengthM: preset.dimensions.footprintLengthM + 2 },
      materials: preset.materials,
      priceMap,
      region: 'nairobi',
    });
    expect(longer.grandTotalMaterialsKes).toBeGreaterThan(base.grandTotalMaterialsKes);

    const wider = calculateBoQ({
      dimensions: { ...preset.dimensions, footprintWidthM: preset.dimensions.footprintWidthM + 2 },
      materials: preset.materials,
      priceMap,
      region: 'nairobi',
    });
    expect(wider.grandTotalMaterialsKes).toBeGreaterThan(base.grandTotalMaterialsKes);

    const twoStorey = calculateBoQ({
      dimensions: { ...preset.dimensions, storeys: 2 },
      materials: preset.materials,
      priceMap,
      region: 'nairobi',
    });
    const threeStorey = calculateBoQ({
      dimensions: { ...preset.dimensions, storeys: 3 },
      materials: preset.materials,
      priceMap,
      region: 'nairobi',
    });
    expect(twoStorey.grandTotalMaterialsKes).toBeGreaterThan(base.grandTotalMaterialsKes);
    expect(threeStorey.grandTotalMaterialsKes).toBeGreaterThan(twoStorey.grandTotalMaterialsKes);

    // Upcountry multiplier > Nairobi
    const upcountry = calculateBoQ({
      dimensions: preset.dimensions,
      materials: preset.materials,
      priceMap,
      region: 'upcountry',
    });
    expect(upcountry.grandTotalMaterialsKes).toBeGreaterThan(base.grandTotalMaterialsKes);

    // Increasing any active material KES price strictly increases grandTotalMaterialsKes
    for (const activeKey of ['cement_32_5', 'stone_9inch', 'rebar_d12', 'mabati_box_m'] as MaterialKey[]) {
      const customPrices = createDefaultPriceMap();
      customPrices[activeKey] = {
        ...customPrices[activeKey],
        overridePriceKes: customPrices[activeKey].basePriceKes + 500,
      };
      const pricier = calculateBoQ({
        dimensions: preset.dimensions,
        materials: preset.materials,
        priceMap: customPrices,
        region: 'nairobi',
      });
      expect(
        pricier.grandTotalMaterialsKes,
        `increasing ${activeKey} price should increase grand total`
      ).toBeGreaterThan(base.grandTotalMaterialsKes);
    }
  });

  it('produces zero NaN, Infinity, or negative values across all 4 presets and material combinations', () => {
    const priceMap = createDefaultPriceMap();

    // All 4 presets across regions
    const regions: RegionId[] = ['nairobi', 'nakuru', 'mombasa', 'kisumu', 'upcountry'];
    for (const preset of HOUSE_PRESETS) {
      for (const region of regions) {
        const report = calculateBoQ({
          dimensions: preset.dimensions,
          materials: preset.materials,
          priceMap,
          region,
          floorPlan: preset.floorPlan,
        });
        assertReportInvariants(report, `${preset.id}@${region}`);
      }
    }

    // Sweep material selections
    const preset = getBasePreset();
    const walls: WallMaterialId[] = ['machine_cut_stone', 'concrete_block', 'issb', 'clay_brick'];
    const trusses: RoofTrussId[] = ['cypress_timber', 'bluegum_timber', 'light_gauge_steel'];
    const covers: RoofCoverId[] = [
      'mabati_box_g28',
      'mabati_versatile',
      'stone_coated_tile',
      'concrete_tile',
      'flat_rc_slab',
    ];
    const floors: FloorFinishId[] = [
      'ceramic_tile',
      'porcelain_tile',
      'terrazzo',
      'wood_laminate',
      'screed_only',
    ];

    for (const wallMaterial of walls) {
      const report = calculateBoQ({
        dimensions: preset.dimensions,
        materials: { ...preset.materials, wallMaterial },
        priceMap,
        region: 'nairobi',
        floorPlan: preset.floorPlan,
      });
      assertReportInvariants(report, `wall=${wallMaterial}`);
    }

    for (const roofTruss of trusses) {
      for (const roofCover of covers) {
        const roofType = roofCover === 'flat_rc_slab' ? 'flat_rc' : preset.dimensions.roofType;
        const report = calculateBoQ({
          dimensions: { ...preset.dimensions, roofType },
          materials: { ...preset.materials, roofTruss, roofCover },
          priceMap,
          region: 'nairobi',
          floorPlan: preset.floorPlan,
        });
        assertReportInvariants(report, `truss=${roofTruss},cover=${roofCover}`);
      }
    }

    for (const floorFinish of floors) {
      const report = calculateBoQ({
        dimensions: preset.dimensions,
        materials: { ...preset.materials, floorFinish },
        priceMap,
        region: 'nairobi',
        floorPlan: preset.floorPlan,
      });
      assertReportInvariants(report, `floor=${floorFinish}`);
    }
  });
});

describe('Quantity Overrides & Engineering Impacts', () => {
  it('adjusts grandTotalMaterialsKes accurately and emits warnings on dangerous cuts or excess water', () => {
    const preset = getBasePreset();
    const priceMap = createDefaultPriceMap();

    const base = calculateBoQ({
      dimensions: preset.dimensions,
      materials: preset.materials,
      priceMap,
      region: 'nairobi',
      floorPlan: preset.floorPlan,
    });
    expect(base.overrideImpacts).toHaveLength(0);

    // Cut cementBags by 35% -> lowers cost and triggers warning/critical impact
    const reducedCement = Math.max(1, Math.round(base.metrics.totalCementBags * 0.65));
    const cutCementReport = calculateBoQ({
      dimensions: preset.dimensions,
      materials: preset.materials,
      priceMap,
      region: 'nairobi',
      floorPlan: preset.floorPlan,
      quantityOverrides: { cementBags: reducedCement },
    });
    expect(cutCementReport.grandTotalMaterialsKes).toBeLessThan(base.grandTotalMaterialsKes);
    const cementImpact = cutCementReport.overrideImpacts.find((i) => i.key === 'cementBags');
    expect(cementImpact).toBeDefined();
    expect(cementImpact!.deltaQty).toBeLessThan(0);
    expect(cementImpact!.deltaCostKes).toBeLessThan(0);
    expect(['warning', 'critical']).toContain(cementImpact!.severity);

    // Cut rebarTotalKg by 35% -> lowers cost and triggers structural warning/critical
    const reducedRebar = Math.max(1, Math.round(base.metrics.totalRebarKg * 0.65));
    const cutRebarReport = calculateBoQ({
      dimensions: preset.dimensions,
      materials: preset.materials,
      priceMap,
      region: 'nairobi',
      floorPlan: preset.floorPlan,
      quantityOverrides: { rebarTotalKg: reducedRebar },
    });
    expect(cutRebarReport.grandTotalMaterialsKes).toBeLessThan(base.grandTotalMaterialsKes);
    const rebarImpact = cutRebarReport.overrideImpacts.find((i) => i.key === 'rebarTotalKg');
    expect(rebarImpact).toBeDefined();
    expect(['warning', 'critical']).toContain(rebarImpact!.severity);

    // Cut wallUnits by 30% -> lowers cost and triggers masonry warning/critical
    const wallStoneRm = base.rawMaterials.filter(
      (r) => r.materialKey === 'stone_9inch' || r.materialKey === 'stone_6inch'
    );
    const totalStones = wallStoneRm.reduce((a, b) => a + b.quantity, 0);
    const cutWallReport = calculateBoQ({
      dimensions: preset.dimensions,
      materials: preset.materials,
      priceMap,
      region: 'nairobi',
      floorPlan: preset.floorPlan,
      quantityOverrides: { wallUnits: Math.max(1, Math.round(totalStones * 0.7)) },
    });
    expect(cutWallReport.grandTotalMaterialsKes).toBeLessThan(base.grandTotalMaterialsKes);
    const wallImpact = cutWallReport.overrideImpacts.find((i) => i.key === 'wallUnits');
    expect(wallImpact).toBeDefined();
    expect(['warning', 'critical']).toContain(wallImpact!.severity);

    // Double water_1000l -> increases cost and warns on w/c ratio violation
    const baseWater = base.rawMaterials.find((r) => r.materialKey === 'water_1000l');
    expect(baseWater).toBeDefined();
    const excessWaterReport = calculateBoQ({
      dimensions: preset.dimensions,
      materials: preset.materials,
      priceMap,
      region: 'nairobi',
      floorPlan: preset.floorPlan,
      quantityOverrides: { water_1000l: Math.ceil(baseWater!.quantity * 2.2) },
    });
    expect(excessWaterReport.grandTotalMaterialsKes).toBeGreaterThan(base.grandTotalMaterialsKes);
    const waterImpact = excessWaterReport.overrideImpacts.find((i) => i.key === 'water_1000l');
    expect(waterImpact).toBeDefined();
    expect(['warning', 'critical']).toContain(waterImpact!.severity);
  });
});

describe('CSV Export', () => {
  it('outputs valid CSV containing project name, KES totals, and IQSK SMM refs', () => {
    const preset = getBasePreset();
    const priceMap = createDefaultPriceMap();
    const report = calculateBoQ({
      dimensions: preset.dimensions,
      materials: preset.materials,
      priceMap,
      region: 'nairobi',
      floorPlan: preset.floorPlan,
    });

    const csv = exportBoQToCsv(report, 'Kiambu 3BR Residence');
    const lines = csv.trim().split(/\r?\n/);

    expect(lines.length).toBeGreaterThan(10);
    expect(csv).toContain('Fundi-Sena');
    expect(csv).not.toContain('JengaCost');
    expect(csv).toContain('Kiambu 3BR Residence');
    expect(csv).toContain('KES');

    // Should include at least some SMM references from the report
    const sampleSmmRef = report.sections[0].items[0]?.smmRef;
    expect(sampleSmmRef).toBeTruthy();
    expect(csv).toContain(sampleSmmRef);

    // Should contain grand total numeric value (formatted or raw)
    const rawTotal = String(Math.round(report.grandTotalMaterialsKes));
    const formattedTotal = Math.round(report.grandTotalMaterialsKes).toLocaleString('en-KE');
    expect(csv.includes(rawTotal) || csv.includes(formattedTotal)).toBe(true);
  });
});
