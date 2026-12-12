import type {
  BoQLineItem,
  BoQMetrics,
  BoQReport,
  BoQSection,
  BoQSectionId,
  BuildingDimensions,
  ConstructionStage,
  FloorPlan2D,
  MaterialKey,
  MaterialPriceMap,
  MaterialSelections,
  OverrideImpact,
  QuantityOverrideKey,
  QuantityOverrides,
  RawMaterialSummaryItem,
  RegionId,
} from '../types/building';
import {
  REGION_MULTIPLIERS,
  createDefaultPriceMap,
  getEffectiveUnitRateKes,
} from './kenyaPrices';
import { evaluateKenyaBuildingCode } from './kenyaBuildingCode';

export interface CalculateBoQInput {
  dimensions: BuildingDimensions;
  materials: MaterialSelections;
  priceMap: MaterialPriceMap;
  region: RegionId;
  floorPlan?: FloorPlan2D;
  quantityOverrides?: QuantityOverrides;
}

// ---------------------------------------------------------------------------
// Engineering Constants (KeBS / IQSK SMM / BS 8110)
// ---------------------------------------------------------------------------

/** Standard 12m steel rebar weights via W = D^2 / 162.2 * 12 (kg per bar) */
const REBAR_BAR_WEIGHT_KG: Record<
  'rebar_d8' | 'rebar_d10' | 'rebar_d12' | 'rebar_d16',
  number
> = {
  rebar_d8: (8 * 8 / 162.2) * 12, // 4.735 kg
  rebar_d10: (10 * 10 / 162.2) * 12, // 7.398 kg
  rebar_d12: (12 * 12 / 162.2) * 12, // 10.654 kg
  rebar_d16: (16 * 16 / 162.2) * 12, // 18.940 kg
};

const REBAR_LAP_WASTE_FACTOR = 1.09; // +9% lap & cutting waste
const BINDING_WIRE_KG_PER_KG_REBAR = 12 / 1000; // 12 kg per 1,000 kg rebar
const CEMENT_BAG_VOLUME_CUM = 0.0347; // 50kg bag @ 1,440 kg/m³
const CONCRETE_DRY_VOLUME_FACTOR = 1.54;
const MORTAR_DRY_VOLUME_FACTOR = 1.33;
const RIVER_SAND_DENSITY_T_CUM = 1.6;
const PLASTER_SAND_DENSITY_T_CUM = 1.55;
const BALLAST_DENSITY_T_CUM = 1.55;
const HARDCORE_DENSITY_T_CUM = 1.5;
const MURRAM_DENSITY_T_CUM = 1.6;
const CURING_WATER_L_PER_BAG = 18; // 7-day site curing allowance per 50kg bag
const METRES_TO_FEET = 3.28084;

interface ConcreteYield {
  cementBagsPerCum: number;
  sandTonnesPerCum: number;
  ballastTonnesPerCum: number;
  mixLabel: string;
}

function getConcreteYield(
  ratioCement: number,
  ratioSand: number,
  ratioBallast: number,
  mixLabel: string,
): ConcreteYield {
  const sum = ratioCement + ratioSand + ratioBallast;
  const cementCum = (CONCRETE_DRY_VOLUME_FACTOR * ratioCement) / sum;
  const sandCum = (CONCRETE_DRY_VOLUME_FACTOR * ratioSand) / sum;
  const ballastCum = (CONCRETE_DRY_VOLUME_FACTOR * ratioBallast) / sum;
  return {
    cementBagsPerCum: cementCum / CEMENT_BAG_VOLUME_CUM,
    sandTonnesPerCum: sandCum * RIVER_SAND_DENSITY_T_CUM,
    ballastTonnesPerCum: ballastCum * BALLAST_DENSITY_T_CUM,
    mixLabel,
  };
}

const MIX_1_4_8 = getConcreteYield(1, 4, 8, '1:4:8 Class 10 Blinding');
const MIX_1_2_4 = getConcreteYield(1, 2, 4, '1:2:4 Class 20 RC');
const MIX_1_15_3 = getConcreteYield(1, 1.5, 3, '1:1.5:3 Class 25 Structural RC');

function getMortarYield(ratioSand: number): {
  cementBagsPerCum: number;
  sandTonnesPerCum: number;
} {
  const sum = 1 + ratioSand;
  const cementCum = (MORTAR_DRY_VOLUME_FACTOR * 1) / sum;
  const sandCum = (MORTAR_DRY_VOLUME_FACTOR * ratioSand) / sum;
  return {
    cementBagsPerCum: cementCum / CEMENT_BAG_VOLUME_CUM,
    sandTonnesPerCum: sandCum * PLASTER_SAND_DENSITY_T_CUM,
  };
}

const MORTAR_1_4 = getMortarYield(4);
const MORTAR_1_3 = getMortarYield(3);

// ---------------------------------------------------------------------------
// Safe Numeric Helpers
// ---------------------------------------------------------------------------

function safeNum(val: number, fallback = 0): number {
  return Number.isFinite(val) ? val : fallback;
}

function safePos(val: number, fallback: number): number {
  return Number.isFinite(val) && val > 0 ? val : fallback;
}

function safeNonNeg(val: number, fallback = 0): number {
  return Number.isFinite(val) && val >= 0 ? val : fallback;
}

function round2(n: number): number {
  const s = safeNum(n, 0);
  return Math.round(s * 100) / 100;
}

function round1(n: number): number {
  const s = safeNum(n, 0);
  return Math.round(s * 10) / 10;
}

function ceilInt(n: number): number {
  const s = safeNonNeg(n, 0);
  return Math.ceil(s);
}

function clamp(n: number, min: number, max: number): number {
  const s = safeNum(n, min);
  return Math.min(max, Math.max(min, s));
}

function waterLitresForCementBags(bags: number, wcRatio: number): number {
  const safeBags = safeNonNeg(bags, 0);
  const safeWc = clamp(wcRatio, 0.3, 0.85);
  return safeBags * (50 * safeWc + CURING_WATER_L_PER_BAG);
}

// ---------------------------------------------------------------------------
// Geometry Extraction (Synced to 2D FloorPlan or Parametric Dimensions)
// ---------------------------------------------------------------------------

interface DerivedGeometry {
  footprintLengthM: number;
  footprintWidthM: number;
  footprintAreaSqm: number;
  grossFloorAreaSqm: number;
  externalPerimeterM: number;
  internalWallLengthM: number;
  storeys: 1 | 2 | 3;
  floorHeightM: number;
  externalWallAreaGrossSqm: number;
  externalWallAreaNetSqm: number;
  internalWallAreaGrossSqm: number;
  internalWallAreaNetSqm: number;
  totalWindowAreaSqm: number;
  extDoorCount: number;
  totalIntDoorCount: number;
  openingsAreaSqm: number;
  wetRoomUnits: number;
  totalOpeningsWidthPerFloorM: number;
}

function deriveGeometry(
  dimensions: BuildingDimensions,
  floorPlan?: FloorPlan2D,
): DerivedGeometry {
  const storeys: 1 | 2 | 3 =
    dimensions.storeys === 3 ? 3 : dimensions.storeys === 2 ? 2 : 1;
  const floorHeightM = safePos(dimensions.floorHeightM, 2.8);

  const hasValidPlan = Boolean(
    floorPlan &&
      floorPlan.bounds &&
      floorPlan.bounds.footprintAreaSqm > 0 &&
      floorPlan.bounds.widthM > 0 &&
      floorPlan.bounds.depthM > 0,
  );

  const footprintLengthM = hasValidPlan
    ? safePos(floorPlan!.bounds.widthM, safePos(dimensions.footprintLengthM, 10))
    : safePos(dimensions.footprintLengthM, 10);
  const footprintWidthM = hasValidPlan
    ? safePos(floorPlan!.bounds.depthM, safePos(dimensions.footprintWidthM, 8))
    : safePos(dimensions.footprintWidthM, 8);
  const footprintAreaSqm = hasValidPlan
    ? safePos(floorPlan!.bounds.footprintAreaSqm, footprintLengthM * footprintWidthM)
    : footprintLengthM * footprintWidthM;
  const externalPerimeterM = hasValidPlan
    ? safePos(floorPlan!.bounds.externalPerimeterM, 2 * (footprintLengthM + footprintWidthM))
    : 2 * (footprintLengthM + footprintWidthM);
  const internalWallLengthM = hasValidPlan
    ? safeNonNeg(floorPlan!.bounds.internalWallLengthM, safeNonNeg(dimensions.internalWallLengthM, 0))
    : safeNonNeg(dimensions.internalWallLengthM, 0);

  const grossFloorAreaSqm = footprintAreaSqm * storeys;

  let windowAreaPerFloorSqm = 0;
  let extDoorCount = 0;
  let extDoorAreaSqm = 0;
  let intDoorCountPerFloor = 0;
  let intDoorAreaPerFloorSqm = 0;
  let totalOpeningsWidthPerFloorM = 0;

  if (hasValidPlan && floorPlan!.openings.length > 0) {
    const wallById = new Map(floorPlan!.walls.map((w) => [w.id, w]));
    for (const op of floorPlan!.openings) {
      const w = safeNonNeg(op.widthM, 0);
      const h = safeNonNeg(op.heightM, 0);
      const area = w * h;
      totalOpeningsWidthPerFloorM += w;
      if (op.type === 'window') {
        windowAreaPerFloorSqm += area;
      } else {
        const hostWall = wallById.get(op.wallId);
        const isExt = op.isExternalDoor ?? hostWall?.isExternal ?? false;
        if (isExt) {
          extDoorCount += 1;
          extDoorAreaSqm += area;
        } else {
          intDoorCountPerFloor += 1;
          intDoorAreaPerFloorSqm += area;
        }
      }
    }
    if (extDoorCount === 0 && dimensions.externalDoorCount > 0) {
      extDoorCount = Math.round(safeNonNeg(dimensions.externalDoorCount, 1));
      extDoorAreaSqm = extDoorCount * 0.9 * 2.1;
    }
  } else {
    const winCount = safeNonNeg(dimensions.windowCount, 0);
    const avgW = safePos(dimensions.avgWindowWidthM, 1.4);
    const avgH = safePos(dimensions.avgWindowHeightM, 1.3);
    windowAreaPerFloorSqm = winCount * avgW * avgH;
    extDoorCount = Math.round(safeNonNeg(dimensions.externalDoorCount, 2));
    extDoorAreaSqm = extDoorCount * 0.9 * 2.1;
    intDoorCountPerFloor = Math.round(safeNonNeg(dimensions.internalDoorCount, 4));
    intDoorAreaPerFloorSqm = intDoorCountPerFloor * 0.85 * 2.1;
    totalOpeningsWidthPerFloorM =
      winCount * avgW + extDoorCount * 0.9 + intDoorCountPerFloor * 0.85;
  }

  const totalWindowAreaSqm = windowAreaPerFloorSqm * storeys;
  const totalIntDoorCount = intDoorCountPerFloor * storeys;
  const totalIntDoorAreaSqm = intDoorAreaPerFloorSqm * storeys;

  const externalWallAreaGrossSqm = externalPerimeterM * floorHeightM * storeys;
  const internalWallAreaGrossSqm = internalWallLengthM * floorHeightM * storeys;

  const extOpeningsAreaSqm = totalWindowAreaSqm + extDoorAreaSqm;
  const externalWallAreaNetSqm = Math.max(
    0,
    externalWallAreaGrossSqm - extOpeningsAreaSqm,
  );
  const internalWallAreaNetSqm = Math.max(
    0,
    internalWallAreaGrossSqm - totalIntDoorAreaSqm,
  );

  // Wet-room count for plumbing (bathrooms + 0.5 per kitchen, scaled for upper storeys)
  let bathCount = Math.max(1, safeNonNeg(dimensions.bathrooms, 1));
  let kitchenCount = 1;
  if (hasValidPlan && floorPlan!.rooms.length > 0) {
    const planBaths = floorPlan!.rooms.filter((r) => r.type === 'bathroom').length;
    const planKitchens = floorPlan!.rooms.filter((r) => r.type === 'kitchen').length;
    if (planBaths > 0) {
      // If multi-storey, upper floor usually adds at least 1 bathroom if plan only draws ground floor
      bathCount = Math.max(planBaths * storeys, safeNonNeg(dimensions.bathrooms, planBaths));
    }
    if (planKitchens > 0) {
      kitchenCount = planKitchens;
    }
  }
  const wetRoomUnits = round1(Math.max(1, bathCount + 0.5 * kitchenCount));

  return {
    footprintLengthM,
    footprintWidthM,
    footprintAreaSqm,
    grossFloorAreaSqm,
    externalPerimeterM,
    internalWallLengthM,
    storeys,
    floorHeightM,
    externalWallAreaGrossSqm,
    externalWallAreaNetSqm,
    internalWallAreaGrossSqm,
    internalWallAreaNetSqm,
    totalWindowAreaSqm,
    extDoorCount,
    totalIntDoorCount,
    openingsAreaSqm: extOpeningsAreaSqm + totalIntDoorAreaSqm,
    wetRoomUnits,
    totalOpeningsWidthPerFloorM,
  };
}

// ---------------------------------------------------------------------------
// Main IQSK SMM Materials-Only BoQ Calculator
// ---------------------------------------------------------------------------

export function calculateBoQ(input: CalculateBoQInput): BoQReport {
  const { dimensions, materials, region, floorPlan, quantityOverrides } = input;
  const defaultMap = createDefaultPriceMap();
  const priceMap: MaterialPriceMap = { ...defaultMap, ...input.priceMap };
  const regionInfo = REGION_MULTIPLIERS[region] ?? REGION_MULTIPLIERS.nairobi;
  const regionMultiplier = regionInfo.multiplier;

  const wasteFactorPct = clamp(dimensions ? materials.wasteFactorPct : 8, 0, 35);
  const wasteMul = 1 + wasteFactorPct / 100;
  const wcRatio = clamp(materials.waterCementRatio, 0.35, 0.75);

  const geom = deriveGeometry(dimensions, floorPlan);
  const plotAreaSqm =
    safePos(dimensions.plotLengthM, geom.footprintLengthM + 3) *
    safePos(dimensions.plotWidthM, geom.footprintWidthM + 3);
  const plotCoveragePct = round2((geom.footprintAreaSqm / plotAreaSqm) * 100);

  const rateOf = (key: MaterialKey): number =>
    getEffectiveUnitRateKes(priceMap[key], regionMultiplier);

  const unitOf = (key: MaterialKey): string => priceMap[key].unit;

  const makeItem = (
    id: string,
    smmRef: string,
    sectionId: BoQSectionId,
    description: string,
    materialKey: MaterialKey,
    rawQty: number,
    formulaNote: string,
    rounding: 'ceil' | 'round1' | 'round2' = 'round2',
  ): BoQLineItem => {
    const cleanQty = safeNonNeg(rawQty, 0);
    const qty =
      rounding === 'ceil'
        ? ceilInt(cleanQty)
        : rounding === 'round1'
          ? round1(cleanQty)
          : round2(cleanQty);
    const unitRateKes = rateOf(materialKey);
    const totalKes = Math.round(qty * unitRateKes);
    return {
      id,
      smmRef,
      sectionId,
      description,
      materialKey,
      quantity: qty,
      computedQuantity: qty,
      unit: unitOf(materialKey),
      unitRateKes,
      totalKes,
      isOverridden: false,
      formulaNote,
    };
  };

  // Concrete grade selection for structural frame
  const isClass25 = materials.concreteGrade === 'class_25';
  const structCementKey: MaterialKey = isClass25 ? 'cement_42_5' : 'cement_32_5';
  const structMix = isClass25 ? MIX_1_15_3 : MIX_1_2_4;

  // =========================================================================
  // SECTION 1: SUBSTRUCTURE (IQSK SMM Section D — Stages 1 & 2)
  // =========================================================================
  const subItems: BoQLineItem[] = [];
  const isBlackCotton = dimensions.soilType === 'black_cotton';
  const isRocky = dimensions.soilType === 'rocky';
  const trenchLengthM = geom.externalPerimeterM + geom.internalWallLengthM * 0.85;
  const foundationDepthM = Math.max(0.4, safePos(dimensions.foundationDepthM, 1.2));

  // Soil-calibrated strip footing dimensions
  const baseFootingWidthM = isBlackCotton ? 0.8 : isRocky ? 0.5 : 0.6;
  const footingWidthM = baseFootingWidthM + (geom.storeys - 1) * 0.1;
  const baseFootingThickM = isBlackCotton ? 0.3 : isRocky ? 0.15 : 0.2;
  const footingThickM = baseFootingThickM + (geom.storeys - 1) * 0.05;

  // 1a. 50mm Blinding (1:4:8)
  const blindingVolCum = trenchLengthM * footingWidthM * 0.05 * wasteMul;
  const blindingCement = blindingVolCum * MIX_1_4_8.cementBagsPerCum;
  const blindingSand = blindingVolCum * MIX_1_4_8.sandTonnesPerCum;
  const blindingBallast = blindingVolCum * MIX_1_4_8.ballastTonnesPerCum;

  // 1b. RC Strip Footing (1:2:4 or Class 25 for multi-storey)
  const footingVolCum = trenchLengthM * footingWidthM * footingThickM * wasteMul;
  const footingMix = geom.storeys >= 2 && isClass25 ? MIX_1_15_3 : MIX_1_2_4;
  const footingCementKey: MaterialKey =
    geom.storeys >= 2 && isClass25 ? 'cement_42_5' : 'cement_32_5';
  const footingCement = footingVolCum * footingMix.cementBagsPerCum;
  const footingSand = footingVolCum * footingMix.sandTonnesPerCum;
  const footingBallast = footingVolCum * footingMix.ballastTonnesPerCum;

  // 1c. Ground Floor Slab (125mm+ Class 20 1:2:4)
  const groundSlabThickM = Math.max(0.1, safePos(dimensions.slabThicknessM, 0.125));
  const groundSlabVolCum = geom.footprintAreaSqm * groundSlabThickM * wasteMul;
  const slabCement = groundSlabVolCum * MIX_1_2_4.cementBagsPerCum;
  const slabSand = groundSlabVolCum * MIX_1_2_4.sandTonnesPerCum;
  const slabBallast = groundSlabVolCum * MIX_1_2_4.ballastTonnesPerCum;

  // 1d. Foundation Stem Walling (9" Ndarugo quarry stone + 1:4 mortar)
  const plinthAboveGroundM = 0.3;
  const stemWallHeightM = Math.max(
    0.45,
    foundationDepthM - footingThickM - 0.05 + plinthAboveGroundM,
  );
  const stemWallAreaSqm = trenchLengthM * stemWallHeightM;
  const stemStoneQty = stemWallAreaSqm * 12.3 * wasteMul;
  const stemMortarVolCum = stemWallAreaSqm * 0.025 * wasteMul;
  const stemMortarCement = stemMortarVolCum * MORTAR_1_4.cementBagsPerCum;
  const stemMortarSand = stemMortarVolCum * MORTAR_1_4.sandTonnesPerCum;

  // Combine 32.5N & 42.5N substructure cement cleanly
  const subCement325 =
    blindingCement +
    slabCement +
    stemMortarCement +
    (footingCementKey === 'cement_32_5' ? footingCement : 0);
  const subCement425 = footingCementKey === 'cement_42_5' ? footingCement : 0;

  subItems.push(
    makeItem(
      'sub-cement-325',
      'D.1',
      'substructure',
      'Substructure Cement 32.5N (blinding, ground slab, footing & foundation mortar)',
      'cement_32_5',
      subCement325,
      `Blinding ${round2(blindingVolCum)}m³ (1:4:8) + Slab ${round2(groundSlabVolCum)}m³ (1:2:4) + Stem mortar ${round2(stemMortarVolCum)}m³`,
      'ceil',
    ),
  );
  if (subCement425 > 0) {
    subItems.push(
      makeItem(
        'sub-cement-425',
        'D.1b',
        'substructure',
        'Substructure Structural Cement 42.5N (Class 25 multi-storey strip footings)',
        'cement_42_5',
        subCement425,
        `Footings ${round2(footingVolCum)}m³ @ ${round2(MIX_1_15_3.cementBagsPerCum)} bags/m³`,
        'ceil',
      ),
    );
  }
  subItems.push(
    makeItem(
      'sub-river-sand',
      'D.2',
      'substructure',
      'Washed River Sand (blinding, strip footings & ground floor slab concrete)',
      'river_sand',
      blindingSand + footingSand + slabSand,
      `Total sub-concrete ${round2(blindingVolCum + footingVolCum + groundSlabVolCum)}m³`,
      'round1',
    ),
    makeItem(
      'sub-plaster-sand',
      'D.3',
      'substructure',
      'Fine Sand for Foundation Wall 1:4 Mortar',
      'plaster_sand',
      stemMortarSand,
      `Stem wall area ${round1(stemWallAreaSqm)}m² × 0.025m³/m² mortar`,
      'round1',
    ),
    makeItem(
      'sub-ballast',
      'D.4',
      'substructure',
      'Crushed Ballast 12–20mm (blinding, strip footings & ground slab)',
      'ballast',
      blindingBallast + footingBallast + slabBallast,
      `Concrete volume ${round2(blindingVolCum + footingVolCum + groundSlabVolCum)}m³`,
      'round1',
    ),
  );

  // 1e. Strip Footing Reinforcement (D12 longitudinal + D10 transverse links)
  const footingLongBarCount =
    (isBlackCotton ? 6 : 3) + (geom.storeys >= 2 ? 2 : 0);
  const footingD12LengthM =
    trenchLengthM * footingLongBarCount * REBAR_LAP_WASTE_FACTOR;
  const footingD12Bars = ceilInt(footingD12LengthM / 12);

  const linkSpacingM = isBlackCotton ? 0.175 : 0.2;
  const linkLengthM = footingWidthM + 0.18;
  const footingD10LengthM =
    (trenchLengthM / linkSpacingM) *
    linkLengthM *
    (isBlackCotton ? 1.5 : 1.0) *
    REBAR_LAP_WASTE_FACTOR;
  const footingD10Bars = ceilInt(footingD10LengthM / 12);

  const subRebarKg =
    footingD12Bars * REBAR_BAR_WEIGHT_KG.rebar_d12 +
    footingD10Bars * REBAR_BAR_WEIGHT_KG.rebar_d10;
  const subBindingWireKg = subRebarKg * BINDING_WIRE_KG_PER_KG_REBAR;

  subItems.push(
    makeItem(
      'sub-rebar-d12',
      'D.5',
      'substructure',
      `Strip Footing Main Bars D12 (${footingLongBarCount} longitudinal bars${isBlackCotton ? ', Black Cotton heavy mat' : ''})`,
      'rebar_d12',
      footingD12Bars,
      `${round1(trenchLengthM)}m × ${footingLongBarCount} bars × 1.09 lap / 12m`,
      'ceil',
    ),
    makeItem(
      'sub-rebar-d10',
      'D.6',
      'substructure',
      `Strip Footing Distribution Bars D10 (@ ${Math.round(linkSpacingM * 1000)}mm c/c)`,
      'rebar_d10',
      footingD10Bars,
      `${round1(footingD10LengthM)}m total / 12m bar`,
      'ceil',
    ),
    makeItem(
      'sub-binding-wire',
      'D.7',
      'substructure',
      'Substructure Rebar Binding Wire (12 kg / 1,000 kg steel)',
      'binding_wire_kg',
      subBindingWireKg,
      `${round1(subRebarKg)} kg rebar × 0.012`,
      'ceil',
    ),
    makeItem(
      'sub-stone-9',
      'D.8',
      'substructure',
      `Foundation Stem Walling — 9" Quarry Stone (${round2(stemWallHeightM)}m height incl. plinth)`,
      'stone_9inch',
      stemStoneQty,
      `${round1(trenchLengthM)}m × ${round2(stemWallHeightM)}m × 12.3/m² × ${round2(wasteMul)}`,
      'ceil',
    ),
    makeItem(
      'sub-hardcore',
      'D.9',
      'substructure',
      '300mm Hand-Packed Hardcore Sub-Base',
      'hardcore',
      geom.footprintAreaSqm * 0.3 * HARDCORE_DENSITY_T_CUM * wasteMul,
      `${round1(geom.footprintAreaSqm)}m² × 0.30m × 1.50 t/m³`,
      'round1',
    ),
  );

  // Murram blinding (50mm) + Black Cotton replacement backfill
  const murramBlindingTonnes =
    geom.footprintAreaSqm * 0.05 * MURRAM_DENSITY_T_CUM * wasteMul;
  const blackCottonBackfillDepthM = isBlackCotton
    ? Math.max(0.45, Math.min(0.85, foundationDepthM * 0.38))
    : 0;
  const blackCottonBackfillTonnes =
    geom.footprintAreaSqm * blackCottonBackfillDepthM * MURRAM_DENSITY_T_CUM;

  subItems.push(
    makeItem(
      'sub-murram',
      'D.10',
      'substructure',
      isBlackCotton
        ? `50mm Murram Blinding + ${Math.round(blackCottonBackfillDepthM * 1000)}mm Black Cotton Replacement Backfill`
        : '50mm Compacted Murram / Quarry Dust Blinding over Hardcore',
      'murram',
      murramBlindingTonnes + blackCottonBackfillTonnes,
      isBlackCotton
        ? `${round1(geom.footprintAreaSqm)}m² × (0.05m + ${round2(blackCottonBackfillDepthM)}m backfill) × 1.60 t/m³`
        : `${round1(geom.footprintAreaSqm)}m² × 0.05m × 1.60 t/m³`,
      'round1',
    ),
    makeItem(
      'sub-anti-termite',
      'D.11',
      'substructure',
      'Anti-Termite Chemical Soil Treatment (Foundation & Slab)',
      'anti_termite_l',
      (geom.footprintAreaSqm + trenchLengthM * 0.6) * 0.05,
      '5L concentrate per 100m² treated area',
      'ceil',
    ),
    makeItem(
      'sub-dpm',
      'D.12',
      'substructure',
      '1000-Gauge Polythene DPM Sheet (+12% laps & turn-up)',
      'dpm_1000g_sqm',
      geom.footprintAreaSqm * 1.12,
      `${round1(geom.footprintAreaSqm)}m² × 1.12`,
      'ceil',
    ),
    makeItem(
      'sub-brc-a142',
      'D.13',
      'substructure',
      'BRC A142 Ground Slab Mesh Reinforcement (+12% lap)',
      'brc_a142',
      (geom.footprintAreaSqm * 1.12) / 20,
      `${round1(geom.footprintAreaSqm * 1.12)}m² / 20m² pack`,
      'ceil',
    ),
    makeItem(
      'sub-dpc',
      'D.14',
      'substructure',
      'Bituminous Damp Proof Course (DPC) under All Walls',
      'dpc_roll',
      ((geom.externalPerimeterM + geom.internalWallLengthM) * 1.05) / 15,
      `${round1(geom.externalPerimeterM + geom.internalWallLengthM)}m × 1.05 / 15m roll`,
      'ceil',
    ),
  );

  const subWaterLitres = waterLitresForCementBags(
    subCement325 + subCement425,
    wcRatio,
  );
  subItems.push(
    makeItem(
      'sub-water',
      'D.15',
      'substructure',
      `Substructure Mixing (w/c ${wcRatio.toFixed(2)}) & 7-Day Curing Water`,
      'water_1000l',
      subWaterLitres / 1000,
      `${ceilInt(subCement325 + subCement425)} bags × (${round1(50 * wcRatio)}L mix + ${CURING_WATER_L_PER_BAG}L cure)`,
      'round1',
    ),
  );

  // =========================================================================
  // SECTION 2: SUPERSTRUCTURE (IQSK SMM Section F — Stages 3 & 4)
  // =========================================================================
  const supItems: BoQLineItem[] = [];

  // RC Columns
  const columnCount = Math.max(
    4,
    Math.ceil(geom.externalPerimeterM / 3.8) + Math.floor(geom.footprintAreaSqm / 28),
  );
  const colSizeM = geom.storeys >= 2 ? 0.225 : 0.2;
  const colHeightEachM = geom.floorHeightM * geom.storeys + foundationDepthM * 0.5;
  const columnsVolCum = columnCount * colSizeM * colSizeM * colHeightEachM;

  // Ring Beams (every storey)
  const ringBeamLenPerFloorM = geom.externalPerimeterM + geom.internalWallLengthM * 0.5;
  const ringBeamDepthM = geom.storeys >= 2 ? 0.25 : 0.2;
  const ringBeamsVolCum =
    ringBeamLenPerFloorM * 0.2 * ringBeamDepthM * geom.storeys;

  // Lintels over openings
  const lintelsLenM = (geom.totalOpeningsWidthPerFloorM + 6) * geom.storeys;
  const lintelsVolCum = lintelsLenM * 0.2 * 0.2;

  const columnsBeamsVolCum = (columnsVolCum + ringBeamsVolCum + lintelsVolCum) * wasteMul;

  // Suspended Slabs & Stairs (when storeys >= 2)
  const upperSlabCount = geom.storeys - 1;
  const suspendedSlabThickM = Math.max(0.15, safePos(dimensions.slabThicknessM, 0.15));
  const stairVolCum = upperSlabCount * 2.6;
  const suspendedSlabVolCum =
    upperSlabCount > 0
      ? (geom.footprintAreaSqm * suspendedSlabThickM * upperSlabCount + stairVolCum) *
        wasteMul
      : 0;

  const totalSupConcreteVolCum = columnsBeamsVolCum + suspendedSlabVolCum;
  const supCementBags = totalSupConcreteVolCum * structMix.cementBagsPerCum;
  const supSandTonnes = totalSupConcreteVolCum * structMix.sandTonnesPerCum;
  const supBallastTonnes = totalSupConcreteVolCum * structMix.ballastTonnesPerCum;

  supItems.push(
    makeItem(
      'sup-cement',
      'F.1',
      'superstructure',
      `Superstructure Concrete Cement (${structMix.mixLabel})`,
      structCementKey,
      supCementBags,
      `Frame ${round2(columnsBeamsVolCum)}m³ + Suspended slabs ${round2(suspendedSlabVolCum)}m³`,
      'ceil',
    ),
    makeItem(
      'sup-river-sand',
      'F.2',
      'superstructure',
      'Superstructure Washed River Sand (columns, ring beams, lintels & slabs)',
      'river_sand',
      supSandTonnes,
      `${round2(totalSupConcreteVolCum)}m³ × ${round2(structMix.sandTonnesPerCum)} t/m³`,
      'round1',
    ),
    makeItem(
      'sup-ballast',
      'F.3',
      'superstructure',
      'Superstructure Crushed Ballast 12–20mm',
      'ballast',
      supBallastTonnes,
      `${round2(totalSupConcreteVolCum)}m³ × ${round2(structMix.ballastTonnesPerCum)} t/m³`,
      'round1',
    ),
  );

  // Rebar takeoff for superstructure
  const useD16Cols = geom.storeys >= 2;
  const colMainLenM = columnCount * 4 * colHeightEachM * REBAR_LAP_WASTE_FACTOR;
  const supD16Bars = useD16Cols ? ceilInt(colMainLenM / 12) : 0;

  const beamLintelD12LenM =
    (ringBeamLenPerFloorM * geom.storeys * 4 + lintelsLenM * 4) *
    REBAR_LAP_WASTE_FACTOR;
  const slabD12LenM =
    upperSlabCount > 0
      ? geom.footprintAreaSqm * upperSlabCount * 5.2 * REBAR_LAP_WASTE_FACTOR
      : 0;
  const supD12LenM =
    beamLintelD12LenM + slabD12LenM + (useD16Cols ? 0 : colMainLenM);
  const supD12Bars = ceilInt(supD12LenM / 12);

  const slabD10LenM =
    upperSlabCount > 0
      ? (geom.footprintAreaSqm * upperSlabCount * 7.8 + upperSlabCount * 160) *
        REBAR_LAP_WASTE_FACTOR
      : 0;
  const supD10Bars = slabD10LenM > 0 ? ceilInt(slabD10LenM / 12) : 0;

  // D8 stirrups for columns, ring beams & lintels @ 200mm c/c (perimeter ~0.78m)
  const stirrupCount =
    (columnCount * colHeightEachM +
      ringBeamLenPerFloorM * geom.storeys +
      lintelsLenM) /
    0.2;
  const supD8LenM = stirrupCount * 0.8 * REBAR_LAP_WASTE_FACTOR;
  const supD8Bars = ceilInt(supD8LenM / 12);

  const supRebarKg =
    supD16Bars * REBAR_BAR_WEIGHT_KG.rebar_d16 +
    supD12Bars * REBAR_BAR_WEIGHT_KG.rebar_d12 +
    supD10Bars * REBAR_BAR_WEIGHT_KG.rebar_d10 +
    supD8Bars * REBAR_BAR_WEIGHT_KG.rebar_d8;
  const supBindingWireKg = supRebarKg * BINDING_WIRE_KG_PER_KG_REBAR;

  if (supD16Bars > 0) {
    supItems.push(
      makeItem(
        'sup-rebar-d16',
        'F.4',
        'superstructure',
        `Column Main Reinforcement D16 (${columnCount} columns × 4 bars)`,
        'rebar_d16',
        supD16Bars,
        `${round1(colMainLenM)}m / 12m (W = 16²/162.2 × L = ${round1(supD16Bars * REBAR_BAR_WEIGHT_KG.rebar_d16)} kg)`,
        'ceil',
      ),
    );
  }
  supItems.push(
    makeItem(
      'sup-rebar-d12',
      'F.5',
      'superstructure',
      upperSlabCount > 0
        ? 'Ring Beams, Lintels & Suspended Slab Bottom/Main Rebar D12'
        : 'Columns, Ring Beams & Lintels Main Reinforcement D12',
      'rebar_d12',
      supD12Bars,
      `${round1(supD12LenM)}m / 12m (${round1(supD12Bars * REBAR_BAR_WEIGHT_KG.rebar_d12)} kg)`,
      'ceil',
    ),
  );
  if (supD10Bars > 0) {
    supItems.push(
      makeItem(
        'sup-rebar-d10',
        'F.6',
        'superstructure',
        'Suspended Slab Top Distribution & Staircase Rebar D10',
        'rebar_d10',
        supD10Bars,
        `${round1(slabD10LenM)}m / 12m (${round1(supD10Bars * REBAR_BAR_WEIGHT_KG.rebar_d10)} kg)`,
        'ceil',
      ),
    );
  }
  supItems.push(
    makeItem(
      'sup-rebar-d8',
      'F.7',
      'superstructure',
      'Column, Ring Beam & Lintel Stirrups/Links D8 (@ 200mm c/c)',
      'rebar_d8',
      supD8Bars,
      `${ceilInt(stirrupCount)} links × 0.80m × 1.09 / 12m (${round1(supD8Bars * REBAR_BAR_WEIGHT_KG.rebar_d8)} kg)`,
      'ceil',
    ),
    makeItem(
      'sup-binding-wire',
      'F.8',
      'superstructure',
      'Superstructure Rebar Binding Wire (12 kg / 1,000 kg rebar)',
      'binding_wire_kg',
      supBindingWireKg,
      `${round1(supRebarKg)} kg steel × 0.012`,
      'ceil',
    ),
  );

  // Formwork timber (running ft of 6" shuttering boards + props) & nails
  const formworkContactSqm =
    columnCount * 4 * colSizeM * geom.floorHeightM * (geom.storeys === 1 ? 1 : 1.45) +
    ringBeamLenPerFloorM * 2 * ringBeamDepthM * (geom.storeys === 1 ? 1 : 1.4) +
    lintelsLenM * 0.6 +
    (upperSlabCount > 0 ? geom.footprintAreaSqm * 1.15 : 0);
  // 1 running ft of 6" (0.15m) board covers ~0.046 m²; apply 0.55 reuse efficiency
  const formworkTimberFt = (formworkContactSqm / 0.046) * 0.55;
  const formworkNailsKg = formworkContactSqm * 0.14;

  supItems.push(
    makeItem(
      'sup-formwork',
      'F.9',
      'superstructure',
      'Formwork Shuttering Timber & Props (columns, beams, lintels & slabs)',
      'formwork_timber_ft',
      formworkTimberFt,
      `${round1(formworkContactSqm)}m² contact area (with shuttering reuse)`,
      'ceil',
    ),
    makeItem(
      'sup-nails',
      'F.10',
      'superstructure',
      'Formwork Assorted Wire Nails',
      'wire_nails_kg',
      formworkNailsKg,
      `${round1(formworkContactSqm)}m² × 0.14 kg/m²`,
      'ceil',
    ),
  );

  const supWaterLitres = waterLitresForCementBags(supCementBags, wcRatio);
  supItems.push(
    makeItem(
      'sup-water',
      'F.11',
      'superstructure',
      `Superstructure Concrete Mixing (w/c ${wcRatio.toFixed(2)}) & Curing Water`,
      'water_1000l',
      supWaterLitres / 1000,
      `${ceilInt(supCementBags)} bags × (${round1(50 * wcRatio)}L + ${CURING_WATER_L_PER_BAG}L cure)`,
      'round1',
    ),
  );

  // =========================================================================
  // SECTION 3: WALLING (IQSK SMM Section G — Stage 3)
  // =========================================================================
  const wallItems: BoQLineItem[] = [];

  let extWallKey: MaterialKey = 'stone_9inch';
  let intWallKey: MaterialKey = 'stone_6inch';
  let extUnitsPerSqm = 12.3;
  let intUnitsPerSqm = 12.3;
  let extMortarCumPerSqm = 0.024;
  let intMortarCumPerSqm = 0.018;
  let extWallLabel = 'External 9" Machine-Cut Quarry Stone Walling (net of openings)';
  let intWallLabel = 'Internal 6" Machine-Cut Quarry Stone Partitions (net of openings)';

  switch (materials.wallMaterial) {
    case 'concrete_block':
      extWallKey = 'concrete_block_9';
      intWallKey = 'concrete_block_6';
      extUnitsPerSqm = 12.5;
      intUnitsPerSqm = 12.5;
      extMortarCumPerSqm = 0.022;
      intMortarCumPerSqm = 0.016;
      extWallLabel = 'External 9" Hollow Concrete Block Walling (net of openings)';
      intWallLabel = 'Internal 6" Hollow Concrete Block Partitions (net of openings)';
      break;
    case 'issb':
      extWallKey = 'issb_block';
      intWallKey = 'issb_block';
      extUnitsPerSqm = 29.5;
      intUnitsPerSqm = 29.5;
      extMortarCumPerSqm = 0.006;
      intMortarCumPerSqm = 0.006;
      extWallLabel = 'External Interlocking Stabilized Soil Block (ISSB) Walling';
      intWallLabel = 'Internal Interlocking Stabilized Soil Block (ISSB) Partitions';
      break;
    case 'clay_brick':
      extWallKey = 'clay_brick';
      intWallKey = 'clay_brick';
      extUnitsPerSqm = 118;
      intUnitsPerSqm = 59;
      extMortarCumPerSqm = 0.045;
      intMortarCumPerSqm = 0.022;
      extWallLabel = 'External 1-Brick (215mm) Burnt Clay Brick Walling (net)';
      intWallLabel = 'Internal ½-Brick (102.5mm) Burnt Clay Brick Partitions (net)';
      break;
    case 'machine_cut_stone':
    default:
      break;
  }

  const extWallUnits = geom.externalWallAreaNetSqm * extUnitsPerSqm * wasteMul;
  const intWallUnits = geom.internalWallAreaNetSqm * intUnitsPerSqm * wasteMul;

  const wallMortarVolCum =
    (geom.externalWallAreaNetSqm * extMortarCumPerSqm +
      geom.internalWallAreaNetSqm * intMortarCumPerSqm) *
    wasteMul;
  const wallMortarCement = wallMortarVolCum * MORTAR_1_4.cementBagsPerCum;
  const wallMortarSand = wallMortarVolCum * MORTAR_1_4.sandTonnesPerCum;
  const wallWaterLitres = waterLitresForCementBags(wallMortarCement, wcRatio);

  // Hoop iron laid every 2 courses (~0.40m vertical spacing), ~140m per 20kg roll
  const hoopIronLengthM =
    (geom.externalWallAreaNetSqm + geom.internalWallAreaNetSqm) / 0.4;
  const hoopIronRolls = hoopIronLengthM / 140;

  wallItems.push(
    makeItem(
      'wall-ext-units',
      'G.1',
      'walling',
      extWallLabel,
      extWallKey,
      extWallUnits,
      `${round1(geom.externalWallAreaNetSqm)}m² net × ${extUnitsPerSqm}/m² × ${round2(wasteMul)}`,
      'ceil',
    ),
    makeItem(
      'wall-int-units',
      'G.2',
      'walling',
      intWallLabel,
      intWallKey,
      intWallUnits,
      `${round1(geom.internalWallAreaNetSqm)}m² net × ${intUnitsPerSqm}/m² × ${round2(wasteMul)}`,
      'ceil',
    ),
    makeItem(
      'wall-mortar-cement',
      'G.3',
      'walling',
      'Masonry Bedding Mortar Cement 32.5N (1:4 mix)',
      'cement_32_5',
      wallMortarCement,
      `${round2(wallMortarVolCum)}m³ mortar × ${round2(MORTAR_1_4.cementBagsPerCum)} bags/m³`,
      'ceil',
    ),
    makeItem(
      'wall-mortar-sand',
      'G.4',
      'walling',
      'Masonry Bedding Fine Mortar Sand (1:4 mix)',
      'plaster_sand',
      wallMortarSand,
      `${round2(wallMortarVolCum)}m³ mortar × ${round2(MORTAR_1_4.sandTonnesPerCum)} t/m³`,
      'round1',
    ),
    makeItem(
      'wall-hoop-iron',
      'G.5',
      'walling',
      'Galvanized Hoop Iron Wall Tie Reinforcement (every 2 courses)',
      'hoop_iron_roll',
      hoopIronRolls,
      `${round1(hoopIronLengthM)}m / 140m per 20kg roll`,
      'ceil',
    ),
    makeItem(
      'wall-water',
      'G.6',
      'walling',
      'Masonry Mortar Mixing & Wall Curing Water',
      'water_1000l',
      wallWaterLitres / 1000,
      `${ceilInt(wallMortarCement)} bags mortar cement`,
      'round1',
    ),
  );

  // =========================================================================
  // SECTION 4: ROOFING (IQSK SMM Section H/J — Stage 5)
  // =========================================================================
  const roofItems: BoQLineItem[] = [];
  const eavesOverhangM = clamp(dimensions.eavesOverhangM, 0, 1.5);
  const isFlatRoof =
    dimensions.roofType === 'flat_rc' || materials.roofCover === 'flat_rc_slab';

  // Exact polygon offset area with eaves overhang
  const roofPlanAreaSqm = isFlatRoof
    ? geom.footprintAreaSqm
    : geom.footprintAreaSqm +
      geom.externalPerimeterM * eavesOverhangM +
      4 * eavesOverhangM * eavesOverhangM;

  const pitchDeg = isFlatRoof ? 0 : clamp(dimensions.roofPitchDeg, 5, 60);
  const pitchRad = (pitchDeg * Math.PI) / 180;
  const hipWasteFactor = dimensions.roofType === 'hip' ? 1.05 : 1.0;
  const roofSlopedAreaSqm = isFlatRoof
    ? roofPlanAreaSqm
    : (roofPlanAreaSqm / Math.cos(pitchRad)) * hipWasteFactor;

  let roofFlatConcreteVolCum = 0;
  let roofFlatRebarKg = 0;

  if (isFlatRoof) {
    // Waterproof RC Flat Roof Slab + Parapet Wall + Downpipes
    roofFlatConcreteVolCum = roofPlanAreaSqm * 0.15 * wasteMul;
    const flatCement = roofFlatConcreteVolCum * structMix.cementBagsPerCum;
    const flatSand = roofFlatConcreteVolCum * structMix.sandTonnesPerCum;
    const flatBallast = roofFlatConcreteVolCum * structMix.ballastTonnesPerCum;
    const flatD12Bars = ceilInt((roofPlanAreaSqm * 5.0 * REBAR_LAP_WASTE_FACTOR) / 12);
    const flatD10Bars = ceilInt((roofPlanAreaSqm * 7.2 * REBAR_LAP_WASTE_FACTOR) / 12);
    roofFlatRebarKg =
      flatD12Bars * REBAR_BAR_WEIGHT_KG.rebar_d12 +
      flatD10Bars * REBAR_BAR_WEIGHT_KG.rebar_d10;
    const flatBindingWire = roofFlatRebarKg * BINDING_WIRE_KG_PER_KG_REBAR;
    const parapetStones = geom.externalPerimeterM * 0.9 * 12.3 * wasteMul;
    const flatWaterLitres = waterLitresForCementBags(flatCement, wcRatio);

    roofItems.push(
      makeItem(
        'roof-flat-cement',
        'H.1',
        'roofing',
        `Flat RC Roof Slab Concrete Cement (${structMix.mixLabel})`,
        structCementKey,
        flatCement,
        `${round2(roofFlatConcreteVolCum)}m³ (150mm slab)`,
        'ceil',
      ),
      makeItem(
        'roof-flat-sand',
        'H.2',
        'roofing',
        'Flat RC Roof Slab River Sand',
        'river_sand',
        flatSand,
        `${round2(roofFlatConcreteVolCum)}m³ × ${round2(structMix.sandTonnesPerCum)} t/m³`,
        'round1',
      ),
      makeItem(
        'roof-flat-ballast',
        'H.3',
        'roofing',
        'Flat RC Roof Slab Ballast (12–20mm)',
        'ballast',
        flatBallast,
        `${round2(roofFlatConcreteVolCum)}m³ × ${round2(structMix.ballastTonnesPerCum)} t/m³`,
        'round1',
      ),
      makeItem(
        'roof-flat-rebar-d12',
        'H.4',
        'roofing',
        'Flat RC Roof Slab Main Reinforcement D12',
        'rebar_d12',
        flatD12Bars,
        `${round1(roofPlanAreaSqm)}m² × 5.0 m/m² × 1.09 / 12m`,
        'ceil',
      ),
      makeItem(
        'roof-flat-rebar-d10',
        'H.5',
        'roofing',
        'Flat RC Roof Slab Distribution Reinforcement D10',
        'rebar_d10',
        flatD10Bars,
        `${round1(roofPlanAreaSqm)}m² × 7.2 m/m² × 1.09 / 12m`,
        'ceil',
      ),
      makeItem(
        'roof-flat-wire',
        'H.6',
        'roofing',
        'Flat Roof Slab Binding Wire',
        'binding_wire_kg',
        flatBindingWire,
        `${round1(roofFlatRebarKg)} kg × 0.012`,
        'ceil',
      ),
      makeItem(
        'roof-parapet-stone',
        'H.7',
        'roofing',
        'Flat Roof 900mm Parapet Wall (6" Quarry Stone)',
        'stone_6inch',
        parapetStones,
        `${round1(geom.externalPerimeterM)}m × 0.90m × 12.3/m²`,
        'ceil',
      ),
      makeItem(
        'roof-flat-membrane',
        'H.8',
        'roofing',
        'Flat Roof Waterproofing Membrane Underlay',
        'dpm_1000g_sqm',
        roofPlanAreaSqm * 1.15,
        `${round1(roofPlanAreaSqm)}m² × 1.15 lap & parapet turn-up`,
        'ceil',
      ),
      makeItem(
        'roof-flat-downpipes',
        'H.9',
        'roofing',
        'Flat Roof Stormwater Outlets & PVC Downpipes',
        'pvc_gutter_m',
        geom.storeys * geom.floorHeightM * 4 + 8,
        '4 corner rainwater downpipes + roof outlets',
        'ceil',
      ),
      makeItem(
        'roof-flat-water',
        'H.10',
        'roofing',
        'Flat Roof Slab Concrete Mixing & Curing Water',
        'water_1000l',
        flatWaterLitres / 1000,
        `${ceilInt(flatCement)} bags cement`,
        'round1',
      ),
    );
  } else {
    // Pitched Roof (Gable or Hip)
    const spanM = Math.min(geom.footprintLengthM, geom.footprintWidthM);
    const runLenM = Math.max(geom.footprintLengthM, geom.footprintWidthM);
    const trussCount = Math.max(4, Math.ceil(runLenM / 1.2) + 1);
    const rafterEachM = (spanM / 2 + eavesOverhangM) / Math.cos(pitchRad);
    const riseM = (spanM / 2) * Math.tan(pitchRad);

    // Total truss timber lengths (metres -> running feet)
    const mainMembersM =
      (trussCount * (spanM + 2 * rafterEachM) + geom.externalPerimeterM) * wasteMul;
    const webAndPurlinsM =
      (trussCount * (riseM + spanM * 0.85) + roofSlopedAreaSqm * 1.1) * wasteMul;
    const battensM = roofSlopedAreaSqm * 2.2 * wasteMul;
    const fasciaM =
      (geom.externalPerimeterM +
        8 * eavesOverhangM +
        (dimensions.roofType === 'gable' ? 4 * rafterEachM : 0)) *
      1.05;

    if (materials.roofTruss === 'light_gauge_steel') {
      const lgsTotalM = (mainMembersM + webAndPurlinsM + battensM * 0.6) * 0.92;
      roofItems.push(
        makeItem(
          'roof-lgs-truss',
          'H.1',
          'roofing',
          `Light-Gauge Steel (LGS) Roof Trusses & Battens (${trussCount} trusses @ 1.2m c/c)`,
          'lgs_truss_m',
          lgsTotalM,
          `Sloped area ${round1(roofSlopedAreaSqm)}m², span ${round1(spanM)}m`,
          'ceil',
        ),
      );
    } else if (materials.roofTruss === 'bluegum_timber') {
      roofItems.push(
        makeItem(
          'roof-bg-4x2',
          'H.1',
          'roofing',
          `Seasoned Bluegum 4"×2" Rafters, Tie Beams & Wall Plates (${trussCount} trusses)`,
          'bluegum_4x2_ft',
          mainMembersM * METRES_TO_FEET,
          `${round1(mainMembersM)}m × 3.281 ft/m`,
          'ceil',
        ),
        makeItem(
          'roof-bg-3x2',
          'H.2',
          'roofing',
          'Seasoned Bluegum 3"×2" Struts, King Posts & Purlins',
          'bluegum_3x2_ft',
          webAndPurlinsM * METRES_TO_FEET,
          `${round1(webAndPurlinsM)}m × 3.281 ft/m`,
          'ceil',
        ),
        makeItem(
          'roof-battens-2x2',
          'H.3',
          'roofing',
          'Treated Cypress 2"×2" Roof Battens & Brandering',
          'cypress_2x2_ft',
          battensM * METRES_TO_FEET,
          `${round1(roofSlopedAreaSqm)}m² × 2.2m/m² × 3.281 ft/m`,
          'ceil',
        ),
      );
    } else {
      // Treated Cypress Timber (default)
      roofItems.push(
        makeItem(
          'roof-cyp-4x2',
          'H.1',
          'roofing',
          `Treated Cypress 4"×2" Rafters, Tie Beams & Wall Plates (${trussCount} trusses)`,
          'cypress_4x2_ft',
          mainMembersM * METRES_TO_FEET,
          `${round1(mainMembersM)}m × 3.281 ft/m`,
          'ceil',
        ),
        makeItem(
          'roof-cyp-3x2',
          'H.2',
          'roofing',
          'Treated Cypress 3"×2" Struts, King Posts & Purlins',
          'cypress_3x2_ft',
          webAndPurlinsM * METRES_TO_FEET,
          `${round1(webAndPurlinsM)}m × 3.281 ft/m`,
          'ceil',
        ),
        makeItem(
          'roof-cyp-2x2',
          'H.3',
          'roofing',
          'Treated Cypress 2"×2" Roof Battens & Brandering',
          'cypress_2x2_ft',
          battensM * METRES_TO_FEET,
          `${round1(roofSlopedAreaSqm)}m² × 2.2m/m² × 3.281 ft/m`,
          'ceil',
        ),
      );
    }

    roofItems.push(
      makeItem(
        'roof-fascia',
        'H.4',
        'roofing',
        'Planed Cypress 8"×1" Fascia & Barge Boards',
        'cypress_fascia_ft',
        fasciaM * METRES_TO_FEET,
        `${round1(fasciaM)}m × 3.281 ft/m`,
        'ceil',
      ),
      makeItem(
        'roof-wire-nails',
        'H.5',
        'roofing',
        'Roof Truss Structural Wire Nails / Fasteners',
        'wire_nails_kg',
        roofSlopedAreaSqm * (materials.roofTruss === 'light_gauge_steel' ? 0.1 : 0.2),
        `${round1(roofSlopedAreaSqm)}m² sloped roof`,
        'ceil',
      ),
    );

    // Roof Cover
    switch (materials.roofCover) {
      case 'mabati_versatile':
        roofItems.push(
          makeItem(
            'roof-cover',
            'H.6',
            'roofing',
            'Gauge 28 Versatile Step-Tile Mabati Sheets (1.0m cover)',
            'mabati_versatile_m',
            roofSlopedAreaSqm * 1.1 * wasteMul,
            `${round1(roofSlopedAreaSqm)}m² × 1.10 end-lap × ${round2(wasteMul)}`,
            'ceil',
          ),
        );
        break;
      case 'stone_coated_tile':
        roofItems.push(
          makeItem(
            'roof-cover',
            'H.6',
            'roofing',
            'Stone-Coated Steel Roof Tiles (Decra-style, 0.46 m²/pc)',
            'stone_coated_tile_pc',
            (roofSlopedAreaSqm * wasteMul) / 0.46,
            `${round1(roofSlopedAreaSqm)}m² × ${round2(wasteMul)} / 0.46 m²/tile`,
            'ceil',
          ),
        );
        break;
      case 'concrete_tile':
        roofItems.push(
          makeItem(
            'roof-cover',
            'H.6',
            'roofing',
            'Interlocking Concrete Roof Tiles (~10 pcs/m²)',
            'concrete_tile_pc',
            roofSlopedAreaSqm * 10 * wasteMul,
            `${round1(roofSlopedAreaSqm)}m² × 10 pcs/m² × ${round2(wasteMul)}`,
            'ceil',
          ),
        );
        break;
      case 'mabati_box_g28':
      default:
        roofItems.push(
          makeItem(
            'roof-cover',
            'H.6',
            'roofing',
            'Gauge 28 Pre-Painted Box Profile Mabati (1.0m cover)',
            'mabati_box_m',
            roofSlopedAreaSqm * 1.08 * wasteMul,
            `${round1(roofSlopedAreaSqm)}m² × 1.08 end-lap × ${round2(wasteMul)}`,
            'ceil',
          ),
        );
        break;
    }

    const ridgeLengthM =
      dimensions.roofType === 'hip'
        ? Math.max(2, runLenM - spanM) +
          4 * Math.hypot(spanM / 2 + eavesOverhangM, rafterEachM)
        : runLenM + 2 * eavesOverhangM;
    const ridgeCapPcs = ridgeLengthM / 1.8;
    const gutterLenM =
      geom.externalPerimeterM + 8 * eavesOverhangM + geom.storeys * geom.floorHeightM * 4;

    roofItems.push(
      makeItem(
        'roof-nails',
        'H.7',
        'roofing',
        'Galvanized Roofing Nails / EPDM Washer Screws',
        'roofing_nails_kg',
        roofSlopedAreaSqm * 0.12,
        `${round1(roofSlopedAreaSqm)}m² × 0.12 kg/m²`,
        'ceil',
      ),
      makeItem(
        'roof-ridge-caps',
        'H.8',
        'roofing',
        `Matching Ridge & Hip Caps (${round1(ridgeLengthM)}m total)`,
        'ridge_cap_pc',
        ridgeCapPcs,
        `${round1(ridgeLengthM)}m / 1.8m effective length`,
        'ceil',
      ),
      makeItem(
        'roof-gutters',
        'H.9',
        'roofing',
        '150mm uPVC Stormwater Gutters, Brackets & Downpipes (NCA 2024)',
        'pvc_gutter_m',
        gutterLenM,
        `Eaves perimeter + 4 downpipes (${round1(gutterLenM)}m)`,
        'ceil',
      ),
    );
  }

  // =========================================================================
  // SECTION 5: OPENINGS — DOORS & WINDOWS (IQSK SMM Section L — Stage 6)
  // =========================================================================
  const openingItems: BoQLineItem[] = [];

  const windowKey: MaterialKey =
    materials.windowMaterial === 'upvc_glazed'
      ? 'upvc_window_sqm'
      : materials.windowMaterial === 'aluminium_sliding'
        ? 'aluminium_window_sqm'
        : 'steel_window_sqm';
  const windowLabel =
    materials.windowMaterial === 'upvc_glazed'
      ? 'uPVC Double-Glazed Windows (supply complete with glass & hardware)'
      : materials.windowMaterial === 'aluminium_sliding'
        ? 'Powder-Coated Aluminium Sliding Windows (tinted 6mm glass)'
        : 'Steel Casement Windows (burglar grilles & 4mm clear glazing)';

  const extDoorKey: MaterialKey =
    materials.doorMaterial === 'steel_security'
      ? 'steel_door_pc'
      : materials.doorMaterial === 'flush_timber'
        ? 'flush_door_pc'
        : 'mahogany_door_pc';
  const extDoorLabel =
    materials.doorMaterial === 'steel_security'
      ? 'Heavy-Duty Steel Security External Doors (complete with locks)'
      : materials.doorMaterial === 'flush_timber'
        ? 'Timber External Doors (frame & mortise lock)'
        : 'Solid Panelled Mahogany External Doors (frame & 3-lever lock)';

  openingItems.push(
    makeItem(
      'open-windows',
      'L.1',
      'openings',
      windowLabel,
      windowKey,
      geom.totalWindowAreaSqm,
      `Exact total window glazed area (${round1(geom.totalWindowAreaSqm)}m² across ${geom.storeys} storey${geom.storeys > 1 ? 's' : ''})`,
      'round1',
    ),
    makeItem(
      'open-ext-doors',
      'L.2',
      'openings',
      extDoorLabel,
      extDoorKey,
      geom.extDoorCount,
      `${geom.extDoorCount} external door leaf & frame sets`,
      'ceil',
    ),
    makeItem(
      'open-int-doors',
      'L.3',
      'openings',
      'Internal Semi-Solid Flush Doors (cypress frame & ironmongery)',
      'flush_door_pc',
      geom.totalIntDoorCount,
      `${geom.totalIntDoorCount} internal room doors across ${geom.storeys} storey${geom.storeys > 1 ? 's' : ''}`,
      'ceil',
    ),
  );

  // =========================================================================
  // SECTION 6: FINISHES, PLASTERING & PAINT (IQSK SMM Section N/P — Stage 7)
  // =========================================================================
  const finishItems: BoQLineItem[] = [];

  // Internal plaster (12mm, 1:4) & External render (15mm, 1:3)
  const internalPlasterAreaSqm =
    geom.externalWallAreaNetSqm + geom.internalWallAreaNetSqm * 2;
  const externalRenderAreaSqm = geom.externalWallAreaNetSqm;
  const ceilingSoffitPlasterVolCum =
    materials.ceiling === 'plastered_soffit'
      ? geom.grossFloorAreaSqm * 0.01 * wasteMul
      : 0;

  const intPlasterVolCum =
    internalPlasterAreaSqm * 0.012 * wasteMul + ceilingSoffitPlasterVolCum;
  const extRenderVolCum = externalRenderAreaSqm * 0.015 * wasteMul;
  const screedVolCum = geom.grossFloorAreaSqm * 0.035 * wasteMul;

  const finishCementBags =
    intPlasterVolCum * MORTAR_1_4.cementBagsPerCum +
    (extRenderVolCum + screedVolCum) * MORTAR_1_3.cementBagsPerCum;
  const finishPlasterSandTonnes =
    intPlasterVolCum * MORTAR_1_4.sandTonnesPerCum +
    extRenderVolCum * MORTAR_1_3.sandTonnesPerCum;
  const screedRiverSandTonnes = screedVolCum * MORTAR_1_3.sandTonnesPerCum;
  const finishWaterLitres = waterLitresForCementBags(finishCementBags, wcRatio);

  finishItems.push(
    makeItem(
      'fin-cement',
      'N.1',
      'finishes_paint',
      'Plastering, External Render & 35mm Floor Screed Cement 32.5N',
      'cement_32_5',
      finishCementBags,
      `12mm Int plaster (${round1(internalPlasterAreaSqm)}m²) + 15mm Ext render (${round1(externalRenderAreaSqm)}m²) + 35mm screed (${round1(geom.grossFloorAreaSqm)}m²)`,
      'ceil',
    ),
    makeItem(
      'fin-plaster-sand',
      'N.2',
      'finishes_paint',
      'Fine Plastering Sand (internal 1:4 plaster & external 1:3 render)',
      'plaster_sand',
      finishPlasterSandTonnes,
      `${round2(intPlasterVolCum + extRenderVolCum)}m³ plaster/render`,
      'round1',
    ),
    makeItem(
      'fin-screed-sand',
      'N.3',
      'finishes_paint',
      'Washed River Sand for 35mm Cement-Sand Floor Screed (1:3)',
      'river_sand',
      screedRiverSandTonnes,
      `${round2(screedVolCum)}m³ screed`,
      'round1',
    ),
    makeItem(
      'fin-water',
      'N.4',
      'finishes_paint',
      'Plaster, Screed Mixing & Curing Water',
      'water_1000l',
      finishWaterLitres / 1000,
      `${ceilInt(finishCementBags)} bags finishing cement`,
      'round1',
    ),
  );

  // Floor finish
  const floorFinishAreaSqm = geom.grossFloorAreaSqm * wasteMul;
  if (materials.floorFinish === 'ceramic_tile') {
    finishItems.push(
      makeItem(
        'fin-floor',
        'N.5',
        'finishes_paint',
        'Glazed Ceramic Floor Tiles (incl. skirting & cutting waste)',
        'ceramic_tile_sqm',
        floorFinishAreaSqm,
        `${round1(geom.grossFloorAreaSqm)}m² × ${round2(wasteMul)}`,
        'ceil',
      ),
      makeItem(
        'fin-tile-adhesive',
        'N.6',
        'finishes_paint',
        'Cementitious Tile Adhesive & Grout (25kg bags @ 4.5 m²/bag)',
        'tile_adhesive_bag',
        floorFinishAreaSqm / 4.5,
        `${round1(floorFinishAreaSqm)}m² / 4.5 m²/bag`,
        'ceil',
      ),
    );
  } else if (materials.floorFinish === 'porcelain_tile') {
    finishItems.push(
      makeItem(
        'fin-floor',
        'N.5',
        'finishes_paint',
        'Polished Porcelain Floor Tiles (incl. cutting waste)',
        'porcelain_tile_sqm',
        floorFinishAreaSqm,
        `${round1(geom.grossFloorAreaSqm)}m² × ${round2(wasteMul)}`,
        'ceil',
      ),
      makeItem(
        'fin-tile-adhesive',
        'N.6',
        'finishes_paint',
        'Porcelain Tile Adhesive & Grout (25kg bags @ 4.5 m²/bag)',
        'tile_adhesive_bag',
        floorFinishAreaSqm / 4.5,
        `${round1(floorFinishAreaSqm)}m² / 4.5 m²/bag`,
        'ceil',
      ),
    );
  } else if (materials.floorFinish === 'terrazzo') {
    finishItems.push(
      makeItem(
        'fin-floor',
        'N.5',
        'finishes_paint',
        'In-Situ Marble-Chip Terrazzo Materials & Brass Strips',
        'terrazzo_sqm',
        floorFinishAreaSqm,
        `${round1(geom.grossFloorAreaSqm)}m² × ${round2(wasteMul)}`,
        'ceil',
      ),
    );
  } else if (materials.floorFinish === 'wood_laminate') {
    finishItems.push(
      makeItem(
        'fin-floor',
        'N.5',
        'finishes_paint',
        'AC4 Wood Laminate Flooring & Underlayment',
        'wood_laminate_sqm',
        floorFinishAreaSqm,
        `${round1(geom.grossFloorAreaSqm)}m² × ${round2(wasteMul)}`,
        'ceil',
      ),
    );
  }

  // Ceiling finish
  if (materials.ceiling === 'gypsum') {
    finishItems.push(
      makeItem(
        'fin-ceiling',
        'N.7',
        'finishes_paint',
        'Gypsum Ceiling Boards (2.4m×1.2m sheets + channels allowance)',
        'gypsum_board_pc',
        (geom.grossFloorAreaSqm * wasteMul) / 2.88,
        `${round1(geom.grossFloorAreaSqm)}m² × ${round2(wasteMul)} / 2.88 m²/sheet`,
        'ceil',
      ),
    );
  } else if (materials.ceiling === 'cypress_tng') {
    finishItems.push(
      makeItem(
        'fin-ceiling',
        'N.7',
        'finishes_paint',
        'Planed Cypress Tongue & Groove (T&G) Ceiling Boards',
        'tng_ceiling_sqm',
        geom.grossFloorAreaSqm * wasteMul,
        `${round1(geom.grossFloorAreaSqm)}m² × ${round2(wasteMul)}`,
        'ceil',
      ),
    );
  }

  // Paint system (Crown / Duracoat Kenyan specification)
  const paintableCeilingSqm =
    materials.ceiling === 'cypress_tng' ? 0 : geom.grossFloorAreaSqm;
  const primerAreaSqm =
    internalPlasterAreaSqm + externalRenderAreaSqm + paintableCeilingSqm;
  const interiorPaintAreaSqm = internalPlasterAreaSqm + paintableCeilingSqm;
  const exteriorPaintAreaSqm = externalRenderAreaSqm;
  const glossAreaSqm =
    geom.externalPerimeterM * 0.35 +
    (geom.extDoorCount + geom.totalIntDoorCount) * 3.6;

  finishItems.push(
    makeItem(
      'fin-paint-primer',
      'P.1',
      'finishes_paint',
      'Alkali-Resistant Plaster Primer (1 coat @ 11 m²/L)',
      'paint_primer_l',
      (primerAreaSqm * 1) / 11,
      `${round1(primerAreaSqm)}m² / 11 m²/L`,
      'ceil',
    ),
    makeItem(
      'fin-paint-interior',
      'P.2',
      'finishes_paint',
      'Interior Emulsion Paint — Crown / Duracoat (2 coats @ 12 m²/L)',
      'paint_interior_l',
      (interiorPaintAreaSqm * 2) / 12,
      `${round1(interiorPaintAreaSqm)}m² × 2 coats / 12 m²/L`,
      'ceil',
    ),
    makeItem(
      'fin-paint-exterior',
      'P.3',
      'finishes_paint',
      'Exterior Weatherguard Paint (2 coats @ 11 m²/L)',
      'paint_exterior_l',
      (exteriorPaintAreaSqm * 2) / 11,
      `${round1(exteriorPaintAreaSqm)}m² × 2 coats / 11 m²/L`,
      'ceil',
    ),
    makeItem(
      'fin-paint-gloss',
      'P.4',
      'finishes_paint',
      'Super Gloss Enamel Paint for Trim, Fascias & Doors (2 coats @ 13 m²/L)',
      'paint_gloss_l',
      (glossAreaSqm * 2) / 13,
      `${round1(glossAreaSqm)}m² × 2 coats / 13 m²/L`,
      'ceil',
    ),
  );

  // =========================================================================
  // SECTION 7: MEP MATERIALS (IQSK SMM Section Q/R — Stage 7)
  // =========================================================================
  const mepItems: BoQLineItem[] = [
    makeItem(
      'mep-electrical',
      'Q.1',
      'mep_materials',
      'Electrical Materials Kit (PVC conduits, copper wiring, consumer unit, switches & LEDs)',
      'electrical_kit_sqm',
      geom.grossFloorAreaSqm,
      `${round1(geom.grossFloorAreaSqm)}m² GFA`,
      'round1',
    ),
    makeItem(
      'mep-plumbing',
      'R.1',
      'mep_materials',
      'Plumbing Materials Kit (PPR/uPVC pipes, WC suites, basins, mixers & traps)',
      'plumbing_kit_bath',
      geom.wetRoomUnits,
      `${geom.wetRoomUnits} wet-room equivalents (bathrooms + kitchen)`,
      'round1',
    ),
  ];

  // Assemble the 7 IQSK SMM Sections
  const sections: BoQSection[] = [
    {
      id: 'substructure',
      code: 'A',
      title: 'Substructure & Foundations',
      stage: 1 as ConstructionStage,
      items: subItems,
      subtotalKes: 0,
      shareOfTotalPct: 0,
    },
    {
      id: 'superstructure',
      code: 'B',
      title: 'Superstructure Concrete Frame & Slabs',
      stage: 4 as ConstructionStage,
      items: supItems,
      subtotalKes: 0,
      shareOfTotalPct: 0,
    },
    {
      id: 'walling',
      code: 'C',
      title: 'External & Internal Masonry Walling',
      stage: 3 as ConstructionStage,
      items: wallItems,
      subtotalKes: 0,
      shareOfTotalPct: 0,
    },
    {
      id: 'roofing',
      code: 'D',
      title: 'Roof Structure, Covering & Stormwater',
      stage: 5 as ConstructionStage,
      items: roofItems,
      subtotalKes: 0,
      shareOfTotalPct: 0,
    },
    {
      id: 'openings',
      code: 'E',
      title: 'Doors, Windows & Glazing',
      stage: 6 as ConstructionStage,
      items: openingItems,
      subtotalKes: 0,
      shareOfTotalPct: 0,
    },
    {
      id: 'finishes_paint',
      code: 'F',
      title: 'Plaster, Screed, Flooring, Ceiling & Paint',
      stage: 7 as ConstructionStage,
      items: finishItems,
      subtotalKes: 0,
      shareOfTotalPct: 0,
    },
    {
      id: 'mep_materials',
      code: 'G',
      title: 'Electrical & Plumbing Materials',
      stage: 7 as ConstructionStage,
      items: mepItems,
      subtotalKes: 0,
      shareOfTotalPct: 0,
    },
  ];

  // =========================================================================
  // APPLY QUANTITY OVERRIDES (Direct MaterialKey + Aggregate Keys)
  // =========================================================================
  const overrideImpacts = applyQuantityOverrides(
    sections,
    priceMap,
    quantityOverrides,
    {
      roofSlopedAreaSqm,
      grossFloorAreaSqm: geom.grossFloorAreaSqm,
      wallAreaNetSqm: geom.externalWallAreaNetSqm + geom.internalWallAreaNetSqm,
    },
  );

  // =========================================================================
  // FINALIZE TOTALS, RAW MATERIAL SCHEDULE & METRICS
  // =========================================================================
  let grandTotalMaterialsKes = 0;
  for (const sec of sections) {
    sec.subtotalKes = sec.items.reduce((sum, item) => sum + item.totalKes, 0);
    grandTotalMaterialsKes += sec.subtotalKes;
  }
  for (const sec of sections) {
    sec.shareOfTotalPct =
      grandTotalMaterialsKes > 0
        ? round2((sec.subtotalKes / grandTotalMaterialsKes) * 100)
        : 0;
  }

  const rawMaterials = buildRawMaterialSchedule(sections, priceMap, regionMultiplier);

  // Recompute live metrics from final (post-override) line items
  let totalCementBags = 0;
  let totalRebarKg = 0;
  let totalPaintLitres = 0;
  let totalWaterLitres = 0;

  for (const rm of rawMaterials) {
    if (rm.materialKey === 'cement_32_5' || rm.materialKey === 'cement_42_5') {
      totalCementBags += rm.quantity;
    } else if (
      rm.materialKey === 'rebar_d8' ||
      rm.materialKey === 'rebar_d10' ||
      rm.materialKey === 'rebar_d12' ||
      rm.materialKey === 'rebar_d16'
    ) {
      totalRebarKg += rm.quantity * REBAR_BAR_WEIGHT_KG[rm.materialKey];
    } else if (
      rm.materialKey === 'paint_primer_l' ||
      rm.materialKey === 'paint_interior_l' ||
      rm.materialKey === 'paint_exterior_l' ||
      rm.materialKey === 'paint_gloss_l'
    ) {
      totalPaintLitres += rm.quantity;
    } else if (rm.materialKey === 'water_1000l') {
      totalWaterLitres += rm.quantity * 1000;
    }
  }

  const foundationVolumeCum = round2(blindingVolCum + footingVolCum);
  const groundSlabVolumeCum = round2(groundSlabVolCum);
  const suspendedSlabVolumeCum = round2(suspendedSlabVolCum + roofFlatConcreteVolCum);
  const columnsBeamsVolumeCum = round2(columnsBeamsVolCum);
  const totalConcreteVolumeCum = round2(
    foundationVolumeCum +
      groundSlabVolumeCum +
      suspendedSlabVolumeCum +
      columnsBeamsVolumeCum,
  );

  const metrics: BoQMetrics = {
    externalWallAreaGrossSqm: round2(geom.externalWallAreaGrossSqm),
    externalWallAreaNetSqm: round2(geom.externalWallAreaNetSqm),
    internalWallAreaNetSqm: round2(geom.internalWallAreaNetSqm),
    openingsAreaSqm: round2(geom.openingsAreaSqm),
    roofPlanAreaSqm: round2(roofPlanAreaSqm),
    roofSlopedAreaSqm: round2(roofSlopedAreaSqm),
    foundationVolumeCum,
    groundSlabVolumeCum,
    suspendedSlabVolumeCum,
    columnsBeamsVolumeCum,
    totalConcreteVolumeCum,
    totalRebarKg: round1(totalRebarKg),
    totalCementBags: round1(totalCementBags),
    totalPaintLitres: round1(totalPaintLitres),
    totalWaterLitres: Math.round(totalWaterLitres),
  };

  const complianceChecks = evaluateKenyaBuildingCode(
    dimensions,
    materials,
    floorPlan,
    overrideImpacts,
  );

  const costPerSqmKes =
    geom.grossFloorAreaSqm > 0
      ? Math.round(grandTotalMaterialsKes / geom.grossFloorAreaSqm)
      : 0;

  return {
    currency: 'KES',
    region,
    regionMultiplier,
    grandTotalMaterialsKes,
    grossFloorAreaSqm: round2(geom.grossFloorAreaSqm),
    footprintAreaSqm: round2(geom.footprintAreaSqm),
    costPerSqmKes,
    plotCoveragePct,
    wasteFactorPct,
    sections,
    rawMaterials,
    complianceChecks,
    overrideImpacts,
    metrics,
    generatedAtIso: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Quantity Override Engine & Engineering Impact Diagnostics
// ---------------------------------------------------------------------------

const AGGREGATE_OVERRIDE_KEYS = new Set<string>([
  'cementBags',
  'sandTonnes',
  'ballastTonnes',
  'wallUnits',
  'rebarTotalKg',
  'roofingAreaSqm',
  'paintLitres',
  'floorTilesSqm',
]);

function classifyOverrideImpact(
  key: QuantityOverrideKey,
  deltaPct: number,
  wallAreaNetSqm: number,
): { severity: 'info' | 'warning' | 'critical'; engineeringNote: string } {
  const absPct = Math.abs(deltaPct);
  const pctStr = `${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}%`;

  // Cement checks
  if (key === 'cementBags' || key === 'cement_32_5' || key === 'cement_42_5') {
    if (deltaPct <= -10) {
      return {
        severity: 'critical',
        engineeringNote: `Cement cut by ${Math.abs(deltaPct).toFixed(1)}%: weakens concrete below Class 20/25 design strength and raises the effective water-to-cement ratio (KS EAS 18-1 structural risk).`,
      };
    }
    if (deltaPct < -3) {
      return {
        severity: 'warning',
        engineeringNote: `Cement reduced (${pctStr}): leaves tight mix margin; verify batching strictly to maintain 28-day concrete & mortar strength.`,
      };
    }
    return {
      severity: 'info',
      engineeringNote: `Cement adjusted (${pctStr}) for site contingency buffer.`,
    };
  }

  // Water checks
  if (key === 'water_1000l') {
    if (deltaPct >= 30) {
      return {
        severity: 'critical',
        engineeringNote: `Water increased by ${deltaPct.toFixed(1)}%: excessive mixing water pushes w/c ratio well above 0.55, causing bleeding, shrinkage cracks, and weakened concrete.`,
      };
    }
    if (deltaPct >= 15) {
      return {
        severity: 'warning',
        engineeringNote: `Water increased (${pctStr}): keep extra water dedicated to curing only; do not exceed 0.55 w/c in concrete mixes.`,
      };
    }
    if (deltaPct <= -30) {
      return {
        severity: 'critical',
        engineeringNote: `Water cut by ${Math.abs(deltaPct).toFixed(1)}%: insufficient water for cement hydration and 7-day curing (risk of dry unworkable concrete, w/c < 0.42).`,
      };
    }
    if (deltaPct <= -15) {
      return {
        severity: 'warning',
        engineeringNote: `Water reduced (${pctStr}): ensure full 7-day wet curing of slabs and plaster is not compromised.`,
      };
    }
    return {
      severity: 'info',
      engineeringNote: `Construction water adjusted (${pctStr}).`,
    };
  }

  // Structural steel / rebar
  if (
    key === 'rebarTotalKg' ||
    key === 'rebar_d8' ||
    key === 'rebar_d10' ||
    key === 'rebar_d12' ||
    key === 'rebar_d16' ||
    key === 'brc_a142'
  ) {
    if (deltaPct <= -8) {
      return {
        severity: 'critical',
        engineeringNote: `Structural reinforcement cut by ${Math.abs(deltaPct).toFixed(1)}%: violates BS 8110 / NCA 2024 minimum steel ratios in footings, columns, or ring beams.`,
      };
    }
    if (deltaPct < -2) {
      return {
        severity: 'warning',
        engineeringNote: `Steel reinforcement reduced (${pctStr}): cuts into standard 9% lap and bending allowance.`,
      };
    }
    return {
      severity: 'info',
      engineeringNote: `Reinforcement steel adjusted (${pctStr}).`,
    };
  }

  // Masonry walling units
  if (
    key === 'wallUnits' ||
    key === 'stone_9inch' ||
    key === 'stone_6inch' ||
    key === 'concrete_block_9' ||
    key === 'concrete_block_6' ||
    key === 'issb_block' ||
    key === 'clay_brick'
  ) {
    if (deltaPct <= -10) {
      const unbuiltSqm = round1((Math.abs(deltaPct) / 100) * wallAreaNetSqm);
      return {
        severity: 'critical',
        engineeringNote: `Masonry units cut by ${Math.abs(deltaPct).toFixed(1)}%: shortfall leaves roughly ~${unbuiltSqm} m² of unbuilt walling.`,
      };
    }
    if (deltaPct < -3) {
      return {
        severity: 'warning',
        engineeringNote: `Masonry units reduced (${pctStr}): tighter than site dressing & breakage allowance.`,
      };
    }
    return {
      severity: 'info',
      engineeringNote: `Masonry walling quantity adjusted (${pctStr}).`,
    };
  }

  // Sand & ballast aggregates
  if (
    key === 'sandTonnes' ||
    key === 'river_sand' ||
    key === 'plaster_sand' ||
    key === 'ballastTonnes' ||
    key === 'ballast'
  ) {
    if (deltaPct <= -12) {
      return {
        severity: 'warning',
        engineeringNote: `Aggregate quantity cut (${pctStr}): may cause concrete/mortar yield shortfall or overly rich shrinkage-prone mixes.`,
      };
    }
    return {
      severity: 'info',
      engineeringNote: `Aggregate supply adjusted (${pctStr}).`,
    };
  }

  // Roofing cover / area
  if (
    key === 'roofingAreaSqm' ||
    key === 'mabati_box_m' ||
    key === 'mabati_versatile_m' ||
    key === 'stone_coated_tile_pc' ||
    key === 'concrete_tile_pc'
  ) {
    if (deltaPct <= -10) {
      return {
        severity: 'critical',
        engineeringNote: `Roof cover cut by ${Math.abs(deltaPct).toFixed(1)}%: insufficient sheets/tiles to cover eaves & overlaps, risking roof leaks.`,
      };
    }
    if (deltaPct < -3) {
      return {
        severity: 'warning',
        engineeringNote: `Roof cover reduced (${pctStr}): leaves little overlap/cutting tolerance.`,
      };
    }
    return {
      severity: 'info',
      engineeringNote: `Roofing coverage adjusted (${pctStr}).`,
    };
  }

  // Paint & Floor finishes
  if (
    key === 'paintLitres' ||
    key === 'paint_primer_l' ||
    key === 'paint_interior_l' ||
    key === 'paint_exterior_l' ||
    key === 'paint_gloss_l' ||
    key === 'floorTilesSqm' ||
    key === 'ceramic_tile_sqm' ||
    key === 'porcelain_tile_sqm' ||
    key === 'terrazzo_sqm' ||
    key === 'wood_laminate_sqm'
  ) {
    if (deltaPct <= -10) {
      return {
        severity: 'warning',
        engineeringNote: `Finishing quantity cut (${pctStr}): may reduce required 2-coat paint coverage or leave floor areas incomplete.`,
      };
    }
    return {
      severity: 'info',
      engineeringNote: `Finishing quantity adjusted (${pctStr}).`,
    };
  }

  // Default for remaining materials (timber, nails, hardware, MEP)
  if (deltaPct <= -15) {
    return {
      severity: 'warning',
      engineeringNote: `Quantity reduced by ${Math.abs(deltaPct).toFixed(1)}% below IQSK SMM calculated requirement.`,
    };
  }
  return {
    severity: 'info',
    engineeringNote:
      absPct < 0.1
        ? 'Matches calculated quantity.'
        : `Manual quantity override (${pctStr}) applied to BoQ.`,
  };
}

function applyQuantityOverrides(
  sections: BoQSection[],
  priceMap: MaterialPriceMap,
  overrides: QuantityOverrides | undefined,
  ctx: {
    roofSlopedAreaSqm: number;
    grossFloorAreaSqm: number;
    wallAreaNetSqm: number;
  },
): OverrideImpact[] {
  if (!overrides) return [];

  const impacts: OverrideImpact[] = [];
  const allItems: BoQLineItem[] = sections.flatMap((s) => s.items);

  const scaleItems = (
    items: BoQLineItem[],
    scale: number,
  ): { beforeCostKes: number; afterCostKes: number } => {
    let beforeCostKes = 0;
    let afterCostKes = 0;
    for (const item of items) {
      beforeCostKes += item.totalKes;
      const newQty = round2(Math.max(0, item.quantity * scale));
      item.quantity = newQty;
      item.totalKes = Math.round(newQty * item.unitRateKes);
      item.isOverridden = true;
      afterCostKes += item.totalKes;
    }
    return { beforeCostKes, afterCostKes };
  };

  // Pass 1: Direct MaterialKey overrides
  for (const [rawKey, rawVal] of Object.entries(overrides)) {
    if (rawVal === undefined || !Number.isFinite(rawVal) || rawVal < 0) continue;
    if (AGGREGATE_OVERRIDE_KEYS.has(rawKey)) continue;

    const matKey = rawKey as MaterialKey;
    const priceItem = priceMap[matKey];
    if (!priceItem) continue;

    const matching = allItems.filter((i) => i.materialKey === matKey);
    if (matching.length === 0) continue;

    const computedQty = matching.reduce(
      (s, i) => s + (i.computedQuantity ?? i.quantity),
      0,
    );
    const currentQty = matching.reduce((s, i) => s + i.quantity, 0);
    if (computedQty <= 0 && currentQty <= 0) continue;

    const overrideQty = round2(rawVal);
    const scale = currentQty > 0 ? overrideQty / currentQty : 0;
    const { beforeCostKes, afterCostKes } = scaleItems(matching, scale);

    const deltaQty = round2(overrideQty - computedQty);
    const deltaPct =
      computedQty > 0 ? round2((deltaQty / computedQty) * 100) : 0;
    const { severity, engineeringNote } = classifyOverrideImpact(
      matKey,
      deltaPct,
      ctx.wallAreaNetSqm,
    );

    impacts.push({
      key: matKey,
      label: priceItem.label,
      computedQty: round2(computedQty),
      overrideQty,
      unit: priceItem.unit,
      deltaQty,
      deltaPct,
      deltaCostKes: afterCostKes - beforeCostKes,
      severity,
      engineeringNote,
    });
  }

  // Pass 2: Aggregate overrides
  const applyAggregate = (
    aggKey: QuantityOverrideKey,
    label: string,
    unit: string,
    matching: BoQLineItem[],
    computedMeasure: number,
    currentMeasure: number,
    overrideVal: number,
    extraLinkedItems?: BoQLineItem[],
  ) => {
    if (matching.length === 0 || computedMeasure <= 0) return;
    const overrideQty = round2(overrideVal);
    const scale = currentMeasure > 0 ? overrideQty / currentMeasure : 0;
    const primaryDelta = scaleItems(matching, scale);
    const extraDelta =
      extraLinkedItems && extraLinkedItems.length > 0
        ? scaleItems(extraLinkedItems, scale)
        : { beforeCostKes: 0, afterCostKes: 0 };

    const deltaQty = round2(overrideQty - computedMeasure);
    const deltaPct = round2((deltaQty / computedMeasure) * 100);
    const { severity, engineeringNote } = classifyOverrideImpact(
      aggKey,
      deltaPct,
      ctx.wallAreaNetSqm,
    );

    impacts.push({
      key: aggKey,
      label,
      computedQty: round2(computedMeasure),
      overrideQty,
      unit,
      deltaQty,
      deltaPct,
      deltaCostKes:
        primaryDelta.afterCostKes -
        primaryDelta.beforeCostKes +
        (extraDelta.afterCostKes - extraDelta.beforeCostKes),
      severity,
      engineeringNote,
    });
  };

  if (
    overrides.cementBags !== undefined &&
    Number.isFinite(overrides.cementBags) &&
    overrides.cementBags >= 0
  ) {
    const items = allItems.filter(
      (i) => i.materialKey === 'cement_32_5' || i.materialKey === 'cement_42_5',
    );
    const computed = items.reduce((s, i) => s + (i.computedQuantity ?? i.quantity), 0);
    const current = items.reduce((s, i) => s + i.quantity, 0);
    applyAggregate(
      'cementBags',
      'Total Cement (50kg Bags)',
      '50kg bags',
      items,
      computed,
      current,
      overrides.cementBags,
    );
  }

  if (
    overrides.sandTonnes !== undefined &&
    Number.isFinite(overrides.sandTonnes) &&
    overrides.sandTonnes >= 0
  ) {
    const items = allItems.filter(
      (i) => i.materialKey === 'river_sand' || i.materialKey === 'plaster_sand',
    );
    const computed = items.reduce((s, i) => s + (i.computedQuantity ?? i.quantity), 0);
    const current = items.reduce((s, i) => s + i.quantity, 0);
    applyAggregate(
      'sandTonnes',
      'Total Sand (River & Plaster)',
      'tonnes',
      items,
      computed,
      current,
      overrides.sandTonnes,
    );
  }

  if (
    overrides.ballastTonnes !== undefined &&
    Number.isFinite(overrides.ballastTonnes) &&
    overrides.ballastTonnes >= 0
  ) {
    const items = allItems.filter((i) => i.materialKey === 'ballast');
    const computed = items.reduce((s, i) => s + (i.computedQuantity ?? i.quantity), 0);
    const current = items.reduce((s, i) => s + i.quantity, 0);
    applyAggregate(
      'ballastTonnes',
      'Total Crushed Ballast',
      'tonnes',
      items,
      computed,
      current,
      overrides.ballastTonnes,
    );
  }

  if (
    overrides.wallUnits !== undefined &&
    Number.isFinite(overrides.wallUnits) &&
    overrides.wallUnits >= 0
  ) {
    const wallKeys = new Set<MaterialKey>([
      'stone_9inch',
      'stone_6inch',
      'concrete_block_9',
      'concrete_block_6',
      'issb_block',
      'clay_brick',
    ]);
    const items = allItems.filter(
      (i) => i.materialKey && wallKeys.has(i.materialKey),
    );
    const computed = items.reduce((s, i) => s + (i.computedQuantity ?? i.quantity), 0);
    const current = items.reduce((s, i) => s + i.quantity, 0);
    applyAggregate(
      'wallUnits',
      'Walling Masonry Units',
      'pcs',
      items,
      computed,
      current,
      overrides.wallUnits,
    );
  }

  if (
    overrides.rebarTotalKg !== undefined &&
    Number.isFinite(overrides.rebarTotalKg) &&
    overrides.rebarTotalKg >= 0
  ) {
    const items = allItems.filter(
      (i) =>
        i.materialKey === 'rebar_d8' ||
        i.materialKey === 'rebar_d10' ||
        i.materialKey === 'rebar_d12' ||
        i.materialKey === 'rebar_d16',
    );
    const barWeight = (item: BoQLineItem) => {
      const k = item.materialKey as keyof typeof REBAR_BAR_WEIGHT_KG;
      return REBAR_BAR_WEIGHT_KG[k] ?? 0;
    };
    const computedKg = items.reduce(
      (s, i) => s + (i.computedQuantity ?? i.quantity) * barWeight(i),
      0,
    );
    const currentKg = items.reduce((s, i) => s + i.quantity * barWeight(i), 0);
    const bindingItems = allItems.filter((i) => i.materialKey === 'binding_wire_kg');
    applyAggregate(
      'rebarTotalKg',
      'Total Structural Steel Rebar',
      'kg',
      items,
      computedKg,
      currentKg,
      overrides.rebarTotalKg,
      bindingItems,
    );
  }

  if (
    overrides.roofingAreaSqm !== undefined &&
    Number.isFinite(overrides.roofingAreaSqm) &&
    overrides.roofingAreaSqm >= 0
  ) {
    const coverKeys = new Set<MaterialKey>([
      'mabati_box_m',
      'mabati_versatile_m',
      'stone_coated_tile_pc',
      'concrete_tile_pc',
    ]);
    const items = allItems.filter(
      (i) => i.materialKey && coverKeys.has(i.materialKey),
    );
    applyAggregate(
      'roofingAreaSqm',
      'Roof Covering Area',
      'm²',
      items,
      ctx.roofSlopedAreaSqm,
      ctx.roofSlopedAreaSqm,
      overrides.roofingAreaSqm,
    );
  }

  if (
    overrides.paintLitres !== undefined &&
    Number.isFinite(overrides.paintLitres) &&
    overrides.paintLitres >= 0
  ) {
    const paintKeys = new Set<MaterialKey>([
      'paint_primer_l',
      'paint_interior_l',
      'paint_exterior_l',
      'paint_gloss_l',
    ]);
    const items = allItems.filter(
      (i) => i.materialKey && paintKeys.has(i.materialKey),
    );
    const computed = items.reduce((s, i) => s + (i.computedQuantity ?? i.quantity), 0);
    const current = items.reduce((s, i) => s + i.quantity, 0);
    applyAggregate(
      'paintLitres',
      'Total Paint System',
      'litres',
      items,
      computed,
      current,
      overrides.paintLitres,
    );
  }

  if (
    overrides.floorTilesSqm !== undefined &&
    Number.isFinite(overrides.floorTilesSqm) &&
    overrides.floorTilesSqm >= 0
  ) {
    const floorKeys = new Set<MaterialKey>([
      'ceramic_tile_sqm',
      'porcelain_tile_sqm',
      'terrazzo_sqm',
      'wood_laminate_sqm',
    ]);
    const items = allItems.filter(
      (i) => i.materialKey && floorKeys.has(i.materialKey),
    );
    const adhesiveItems = allItems.filter(
      (i) => i.materialKey === 'tile_adhesive_bag',
    );
    const computed = items.reduce((s, i) => s + (i.computedQuantity ?? i.quantity), 0);
    const current = items.reduce((s, i) => s + i.quantity, 0);
    applyAggregate(
      'floorTilesSqm',
      'Flooring Finish Area',
      'm²',
      items,
      computed,
      current,
      overrides.floorTilesSqm,
      adhesiveItems,
    );
  }

  return impacts;
}

// ---------------------------------------------------------------------------
// Consolidated Raw Material Schedule Builder
// ---------------------------------------------------------------------------

function buildRawMaterialSchedule(
  sections: BoQSection[],
  priceMap: MaterialPriceMap,
  regionMultiplier: number,
): RawMaterialSummaryItem[] {
  const bucket = new Map<
    MaterialKey,
    {
      quantity: number;
      computedQuantity: number;
      totalKes: number;
      isOverridden: boolean;
      usages: Set<string>;
    }
  >();

  for (const sec of sections) {
    for (const item of sec.items) {
      if (!item.materialKey) continue;
      const existing = bucket.get(item.materialKey);
      if (existing) {
        existing.quantity = round2(existing.quantity + item.quantity);
        existing.computedQuantity = round2(
          existing.computedQuantity + (item.computedQuantity ?? item.quantity),
        );
        existing.totalKes += item.totalKes;
        existing.isOverridden = existing.isOverridden || Boolean(item.isOverridden);
        existing.usages.add(sec.title);
      } else {
        bucket.set(item.materialKey, {
          quantity: round2(item.quantity),
          computedQuantity: round2(item.computedQuantity ?? item.quantity),
          totalKes: item.totalKes,
          isOverridden: Boolean(item.isOverridden),
          usages: new Set([sec.title]),
        });
      }
    }
  }

  const result: RawMaterialSummaryItem[] = [];
  for (const [materialKey, agg] of bucket.entries()) {
    const priceItem = priceMap[materialKey];
    if (!priceItem) continue;
    result.push({
      materialKey,
      label: priceItem.label,
      category: priceItem.category,
      quantity: agg.quantity,
      computedQuantity: agg.computedQuantity,
      unit: priceItem.unit,
      unitRateKes: getEffectiveUnitRateKes(priceItem, regionMultiplier),
      totalKes: agg.totalKes,
      isOverridden: agg.isOverridden,
      usageBreakdown: Array.from(agg.usages).join(' • '),
    });
  }

  result.sort((a, b) => b.totalKes - a.totalKes);
  return result;
}

// ---------------------------------------------------------------------------
// CSV Export (IQSK SMM Elemental BoQ + Consolidated Material Schedule)
// ---------------------------------------------------------------------------

function csvCell(value: string | number | boolean | undefined): string {
  const str = value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportBoQToCsv(report: BoQReport, projectName: string): string {
  const lines: string[] = [];

  lines.push(
    ['Fundi-Sena — Kenya Materials-Only Bill of Quantities (IQSK SMM)', '']
      .map(csvCell)
      .join(','),
  );
  lines.push(['Project Name', projectName || 'Untitled Kenyan Residence'].map(csvCell).join(','));
  lines.push(['Currency', report.currency].map(csvCell).join(','));
  lines.push(
    [
      'Region',
      `${REGION_MULTIPLIERS[report.region]?.label ?? report.region} (x${report.regionMultiplier.toFixed(2)})`,
    ]
      .map(csvCell)
      .join(','),
  );
  lines.push(['Gross Floor Area (m²)', report.grossFloorAreaSqm].map(csvCell).join(','));
  lines.push(['Ground Footprint (m²)', report.footprintAreaSqm].map(csvCell).join(','));
  lines.push(['Plot Coverage (%)', report.plotCoveragePct].map(csvCell).join(','));
  lines.push(['Site Waste Factor (%)', report.wasteFactorPct].map(csvCell).join(','));
  lines.push(
    ['Grand Total Materials Only (KES)', report.grandTotalMaterialsKes].map(csvCell).join(','),
  );
  lines.push(['Materials Cost per m² (KES)', report.costPerSqmKes].map(csvCell).join(','));
  lines.push(['Generated At', report.generatedAtIso].map(csvCell).join(','));
  lines.push('');

  // Elemental BoQ Table
  lines.push(
    [
      'Section Code',
      'Section Title',
      'SMM Ref',
      'Description',
      'Quantity',
      'Unit',
      'Unit Rate (KES)',
      'Total (KES)',
      'Overridden',
      'Formula Note',
    ]
      .map(csvCell)
      .join(','),
  );

  for (const section of report.sections) {
    for (const item of section.items) {
      lines.push(
        [
          section.code,
          section.title,
          item.smmRef,
          item.description,
          item.quantity,
          item.unit,
          item.unitRateKes,
          item.totalKes,
          item.isOverridden ? 'YES' : 'NO',
          item.formulaNote ?? '',
        ]
          .map(csvCell)
          .join(','),
      );
    }
    lines.push(
      [
        section.code,
        `${section.title} — SUBTOTAL`,
        '',
        `${section.shareOfTotalPct.toFixed(1)}% of Materials Total`,
        '',
        '',
        '',
        section.subtotalKes,
        '',
        '',
      ]
        .map(csvCell)
        .join(','),
    );
  }

  lines.push(
    [
      '',
      'GRAND TOTAL (MATERIALS ONLY — KES)',
      '',
      'Excludes labour & statutory fees',
      '',
      '',
      '',
      report.grandTotalMaterialsKes,
      '',
      '',
    ]
      .map(csvCell)
      .join(','),
  );
  lines.push('');

  // Consolidated Raw Material Schedule
  lines.push(['CONSOLIDATED HARDWARE MATERIAL SCHEDULE (KES)'].map(csvCell).join(','));
  lines.push(
    [
      'Material Key',
      'Material',
      'Category',
      'Quantity',
      'Unit',
      'Unit Rate (KES)',
      'Total (KES)',
      'Usage',
    ]
      .map(csvCell)
      .join(','),
  );

  for (const rm of report.rawMaterials) {
    lines.push(
      [
        rm.materialKey,
        rm.label,
        rm.category,
        rm.quantity,
        rm.unit,
        rm.unitRateKes,
        rm.totalKes,
        rm.usageBreakdown ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }

  return lines.join('\r\n');
}
