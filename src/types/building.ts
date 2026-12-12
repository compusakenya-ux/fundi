/**
 * Canonical shared TypeScript interfaces for JengaCost 3D.
 *
 * Grounded in:
 * - Kenya National Building Code 2024 (NCA)
 * - IQSK Standard Method of Measurement of Building Works (SMM)
 * - Approach B: 2D Metric Floor-Plan CAD Drafter + Synced Parametric 3D BIM & Cost Engine
 * - Materials-Only pure BoQ totals in Kenyan Shillings (KES) exclusively
 */

// ---------------------------------------------------------------------------
// Core Architectural, Structural & Studio Enums / Unions
// ---------------------------------------------------------------------------

export type SoilType = 'red_coffee' | 'murram' | 'rocky' | 'black_cotton';

export type RoofType = 'gable' | 'hip' | 'flat_rc';

export type WallMaterialId =
  | 'machine_cut_stone'
  | 'concrete_block'
  | 'issb'
  | 'clay_brick';

export type ConcreteGrade = 'class_20' | 'class_25';

export type RoofTrussId =
  | 'cypress_timber'
  | 'bluegum_timber'
  | 'light_gauge_steel';

export type RoofCoverId =
  | 'mabati_box_g28'
  | 'mabati_versatile'
  | 'stone_coated_tile'
  | 'concrete_tile'
  | 'flat_rc_slab';

export type FloorFinishId =
  | 'ceramic_tile'
  | 'porcelain_tile'
  | 'terrazzo'
  | 'wood_laminate'
  | 'screed_only';

export type CeilingId = 'gypsum' | 'cypress_tng' | 'plastered_soffit';

export type WindowMaterialId =
  | 'steel_casement'
  | 'aluminium_sliding'
  | 'upvc_glazed';

export type DoorMaterialId =
  | 'mahogany_hardwood'
  | 'steel_security'
  | 'flush_timber';

export type RegionId =
  | 'nairobi'
  | 'mombasa'
  | 'kisumu'
  | 'nakuru'
  | 'upcountry';

/**
 * 7 sequential Kenyan residential construction stages for 3D progressive build view:
 * 1: Site clearance, excavation & foundations (substructure)
 * 2: Ground floor slab & damp proofing
 * 3: Ground & upper structural frame + walling
 * 4: Ring beam, lintels & suspended slabs
 * 5: Roof trusses & roof covering
 * 6: Doors, windows & external glazing
 * 7: Finishes, plaster, paint & MEP fittings
 */
export type ConstructionStage = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type ViewMode = '3d' | 'split' | '2d';

export type RenderStyle = 'realistic' | 'xray_structural' | 'exploded';

// ---------------------------------------------------------------------------
// 2D Metric Floor-Plan CAD Types
// ---------------------------------------------------------------------------

export interface Point2D {
  x: number;
  y: number;
}

export type RoomType =
  | 'living'
  | 'bedroom'
  | 'kitchen'
  | 'bathroom'
  | 'corridor'
  | 'veranda'
  | 'dining'
  | 'study';

export interface Room2D {
  id: string;
  name: string;
  type: RoomType;
  /** Left edge coordinate in metres */
  x: number;
  /** Top edge coordinate in metres */
  y: number;
  /** Room width along X axis in metres */
  width: number;
  /** Room depth along Y axis in metres */
  depth: number;
  /** Optional floor level (0 = ground floor, 1 = first floor, 2 = second floor) */
  floor?: number;
}

export interface WallSegment2D {
  id: string;
  start: Point2D;
  end: Point2D;
  isExternal: boolean;
  thicknessM: number;
  /** Optional floor level (0 = ground floor) */
  floor?: number;
}

export interface Opening2D {
  id: string;
  wallId: string;
  type: 'door' | 'window';
  /** Normalized position along the wall segment (0..1) */
  offsetRatio: number;
  widthM: number;
  heightM: number;
  sillHeightM: number;
  isExternalDoor?: boolean;
}

export interface FloorPlanBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  widthM: number;
  depthM: number;
  footprintAreaSqm: number;
  externalPerimeterM: number;
  internalWallLengthM: number;
}

export interface FloorPlan2D {
  id: string;
  name: string;
  rooms: Room2D[];
  walls: WallSegment2D[];
  openings: Opening2D[];
  bounds: FloorPlanBounds;
}

// ---------------------------------------------------------------------------
// Parametric Building Dimensions & Material Selections
// ---------------------------------------------------------------------------

export interface BuildingDimensions {
  plotLengthM: number;
  plotWidthM: number;
  footprintLengthM: number;
  footprintWidthM: number;
  storeys: 1 | 2 | 3;
  floorHeightM: number;
  soilType: SoilType;
  foundationDepthM: number;
  roofType: RoofType;
  roofPitchDeg: number;
  eavesOverhangM: number;
  wallThicknessExtM: number;
  wallThicknessIntM: number;
  slabThicknessM: number;
  bedrooms: number;
  bathrooms: number;
  internalWallLengthM: number;
  externalDoorCount: number;
  internalDoorCount: number;
  windowCount: number;
  avgWindowWidthM: number;
  avgWindowHeightM: number;
}

export interface MaterialSelections {
  wallMaterial: WallMaterialId;
  concreteGrade: ConcreteGrade;
  roofTruss: RoofTrussId;
  roofCover: RoofCoverId;
  floorFinish: FloorFinishId;
  ceiling: CeilingId;
  windowMaterial: WindowMaterialId;
  doorMaterial: DoorMaterialId;
  exteriorPaintHex: string;
  interiorPaintHex: string;
  roofColorHex: string;
  trimColorHex: string;
  waterCementRatio: number;
  wasteFactorPct: number;
}

// ---------------------------------------------------------------------------
// Kenyan Construction Material Catalog & Pricing (KES only)
// ---------------------------------------------------------------------------

export type MaterialKey =
  | 'cement_32_5'
  | 'cement_42_5'
  | 'river_sand'
  | 'plaster_sand'
  | 'ballast'
  | 'hardcore'
  | 'murram'
  | 'water_1000l'
  | 'stone_9inch'
  | 'stone_6inch'
  | 'concrete_block_6'
  | 'concrete_block_9'
  | 'issb_block'
  | 'clay_brick'
  | 'hoop_iron_roll'
  | 'rebar_d8'
  | 'rebar_d10'
  | 'rebar_d12'
  | 'rebar_d16'
  | 'binding_wire_kg'
  | 'brc_a142'
  | 'dpm_1000g_sqm'
  | 'dpc_roll'
  | 'anti_termite_l'
  | 'formwork_timber_ft'
  | 'cypress_4x2_ft'
  | 'cypress_3x2_ft'
  | 'cypress_2x2_ft'
  | 'cypress_fascia_ft'
  | 'bluegum_4x2_ft'
  | 'bluegum_3x2_ft'
  | 'lgs_truss_m'
  | 'wire_nails_kg'
  | 'roofing_nails_kg'
  | 'mabati_box_m'
  | 'mabati_versatile_m'
  | 'stone_coated_tile_pc'
  | 'concrete_tile_pc'
  | 'ridge_cap_pc'
  | 'pvc_gutter_m'
  | 'steel_window_sqm'
  | 'aluminium_window_sqm'
  | 'upvc_window_sqm'
  | 'mahogany_door_pc'
  | 'steel_door_pc'
  | 'flush_door_pc'
  | 'ceramic_tile_sqm'
  | 'porcelain_tile_sqm'
  | 'terrazzo_sqm'
  | 'wood_laminate_sqm'
  | 'tile_adhesive_bag'
  | 'gypsum_board_pc'
  | 'tng_ceiling_sqm'
  | 'paint_primer_l'
  | 'paint_interior_l'
  | 'paint_exterior_l'
  | 'paint_gloss_l'
  | 'electrical_kit_sqm'
  | 'plumbing_kit_bath';

export type MaterialCategory =
  | 'cement_aggregates'
  | 'masonry'
  | 'steel_reinforcement'
  | 'waterproofing_earthworks'
  | 'timber_roofing'
  | 'openings'
  | 'finishes_paint'
  | 'mep';

export interface MaterialPriceItem {
  key: MaterialKey;
  label: string;
  unit: string;
  category: MaterialCategory;
  /** Baseline market price in KES (Nairobi reference rate) */
  basePriceKes: number;
  /** Optional user-supplied price override in KES */
  overridePriceKes?: number;
  /** Market specification note (e.g. "50kg bag, KS EAS 18-1") */
  spec?: string;
}

export type MaterialPriceMap = Record<MaterialKey, MaterialPriceItem>;

// ---------------------------------------------------------------------------
// Quantity Overrides & Engineering Impact
// ---------------------------------------------------------------------------

export type QuantityOverrideKey =
  | MaterialKey
  | 'cementBags'
  | 'sandTonnes'
  | 'ballastTonnes'
  | 'wallUnits'
  | 'rebarTotalKg'
  | 'roofingAreaSqm'
  | 'paintLitres'
  | 'floorTilesSqm';

export type QuantityOverrides = Partial<Record<QuantityOverrideKey, number>>;

export interface OverrideImpact {
  key: QuantityOverrideKey;
  label: string;
  computedQty: number;
  overrideQty: number;
  unit: string;
  deltaQty: number;
  deltaPct: number;
  deltaCostKes: number;
  severity: 'info' | 'warning' | 'critical';
  engineeringNote: string;
}

// ---------------------------------------------------------------------------
// IQSK SMM Materials-Only Bill of Quantities & NCA 2024 Compliance
// ---------------------------------------------------------------------------

export type BoQSectionId =
  | 'substructure'
  | 'superstructure'
  | 'walling'
  | 'roofing'
  | 'openings'
  | 'finishes_paint'
  | 'mep_materials';

export interface BoQLineItem {
  id: string;
  /** IQSK SMM reference code (e.g., "D.1", "F.2", "G.1") */
  smmRef: string;
  sectionId: BoQSectionId;
  description: string;
  materialKey?: MaterialKey;
  quantity: number;
  computedQuantity?: number;
  unit: string;
  unitRateKes: number;
  totalKes: number;
  isOverridden?: boolean;
  formulaNote?: string;
}

export interface BoQSection {
  id: BoQSectionId;
  code: string;
  title: string;
  stage: ConstructionStage;
  items: BoQLineItem[];
  subtotalKes: number;
  shareOfTotalPct: number;
}

export interface RawMaterialSummaryItem {
  materialKey: MaterialKey;
  label: string;
  category: MaterialCategory;
  quantity: number;
  computedQuantity: number;
  unit: string;
  unitRateKes: number;
  totalKes: number;
  isOverridden: boolean;
  usageBreakdown?: string;
}

export type ComplianceStatus = 'pass' | 'warning' | 'fail';

export interface ComplianceCheck {
  id: string;
  /** NCA / Kenya National Building Code 2024 clause reference */
  codeRef: string;
  title: string;
  status: ComplianceStatus;
  measuredValue: string;
  requiredValue: string;
  message: string;
  recommendation?: string;
}

export interface BoQMetrics {
  externalWallAreaGrossSqm: number;
  externalWallAreaNetSqm: number;
  internalWallAreaNetSqm: number;
  openingsAreaSqm: number;
  roofPlanAreaSqm: number;
  roofSlopedAreaSqm: number;
  foundationVolumeCum: number;
  groundSlabVolumeCum: number;
  suspendedSlabVolumeCum: number;
  columnsBeamsVolumeCum: number;
  totalConcreteVolumeCum: number;
  totalRebarKg: number;
  totalCementBags: number;
  totalPaintLitres: number;
  totalWaterLitres: number;
}

export interface BoQReport {
  /** Strictly Kenyan Shillings (KES) — no USD currency toggle */
  currency: 'KES';
  region: RegionId;
  regionMultiplier: number;
  /** Pure materials-only grand total in KES (excludes labour and statutory fees) */
  grandTotalMaterialsKes: number;
  /** Gross floor area across all storeys in m² */
  grossFloorAreaSqm: number;
  /** Ground-level building footprint area in m² */
  footprintAreaSqm: number;
  /** Pure materials cost per m² of GFA in KES */
  costPerSqmKes: number;
  /** Plot coverage percentage (footprint / plot area * 100) */
  plotCoveragePct: number;
  /** Waste factor applied (%) */
  wasteFactorPct: number;
  sections: BoQSection[];
  rawMaterials: RawMaterialSummaryItem[];
  complianceChecks: ComplianceCheck[];
  overrideImpacts: OverrideImpact[];
  metrics: BoQMetrics;
  generatedAtIso: string;
}

// ---------------------------------------------------------------------------
// House Presets & Saved Scenarios
// ---------------------------------------------------------------------------

export interface HousePreset {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  badge?: string;
  dimensions: BuildingDimensions;
  materials: MaterialSelections;
  floorPlan: FloorPlan2D;
}

export interface SavedScenario {
  id: string;
  name: string;
  savedAtIso: string;
  region: RegionId;
  dimensions: BuildingDimensions;
  materials: MaterialSelections;
  floorPlan: FloorPlan2D;
  priceOverrides?: Partial<Record<MaterialKey, number>>;
  quantityOverrides?: QuantityOverrides;
  cachedTotalMaterialsKes: number;
  cachedCostPerSqmKes: number;
  cachedGrossFloorAreaSqm: number;
}
