import type {
  MaterialPriceItem,
  MaterialPriceMap,
  RegionId,
  SoilType,
} from '../types/building';

export interface RegionMultiplierInfo {
  label: string;
  multiplier: number;
  note: string;
}

export interface SoilProfileInfo {
  label: string;
  minFoundationDepthM: number;
  description: string;
  requiresRaftOrDeepStrip: boolean;
}

/**
 * Kenyan regional material haulage & market supply multipliers relative to Nairobi baseline (1.00).
 */
export const REGION_MULTIPLIERS: Record<RegionId, RegionMultiplierInfo> = {
  nairobi: {
    label: 'Nairobi Metro',
    multiplier: 1.0,
    note: 'Baseline Nairobi, Kiambu & Machakos quarry/depot market rates.',
  },
  nakuru: {
    label: 'Nakuru / Rift Valley',
    multiplier: 1.04,
    note: '+4% regional haulage and hardware distribution adjustment.',
  },
  mombasa: {
    label: 'Mombasa / Coast',
    multiplier: 1.06,
    note: '+6% coastal freight, marine-grade hardware & coral/stone logistics.',
  },
  kisumu: {
    label: 'Kisumu / Western',
    multiplier: 1.08,
    note: '+8% Western Kenya transport and aggregate haulage variance.',
  },
  upcountry: {
    label: 'Upcountry / Rural',
    multiplier: 1.14,
    note: '+14% long-haul delivery, rural hardware markup & quarry transport.',
  },
};

/**
 * Kenyan geotechnical soil profiles aligned with NCA / Kenya National Building Code 2024.
 */
export const SOIL_PROFILES: Record<SoilType, SoilProfileInfo> = {
  red_coffee: {
    label: 'Red Coffee Soil (Kikuyu Red)',
    minFoundationDepthM: 1.2,
    description:
      'Well-drained deep volcanic red loam common in Nairobi, Kiambu & Central Highlands. Stable bearing stratum from 1.2m.',
    requiresRaftOrDeepStrip: false,
  },
  murram: {
    label: 'Murram / Laterite',
    minFoundationDepthM: 1.0,
    description:
      'Firm gravelly lateritic soil with good drainage and dependable bearing capacity from 1.0m.',
    requiresRaftOrDeepStrip: false,
  },
  rocky: {
    label: 'Rocky / Hard Stratum',
    minFoundationDepthM: 0.6,
    description:
      'Shallow volcanic tuff or bedrock with high bearing capacity; minimum 0.6m keying depth required.',
    requiresRaftOrDeepStrip: false,
  },
  black_cotton: {
    label: 'Black Cotton Soil (Expansive Clay)',
    minFoundationDepthM: 1.8,
    description:
      'Highly expansive montmorillonite clay (Kitengela, Athi River, Syokimau, Ruai, Kisumu). Requires full excavation past active zone (>=1.8m), reinforced deep strip/raft footing, and compacted murram backfill.',
    requiresRaftOrDeepStrip: true,
  },
};

/**
 * Authentic Nairobi baseline KES market price catalog covering all 59 MaterialKey entries.
 * Pure Materials-Only rates (excludes labour and statutory fees).
 */
export function createDefaultPriceMap(): MaterialPriceMap {
  return {
    // -------------------------------------------------------------------------
    // Cement & Aggregates
    // -------------------------------------------------------------------------
    cement_32_5: {
      key: 'cement_32_5',
      label: 'Portland Cement 32.5N',
      unit: '50kg bag',
      category: 'cement_aggregates',
      basePriceKes: 720,
      spec: 'KS EAS 18-1 CEM IV/B 32.5N — mortar, plaster, screed & Class 20 concrete',
    },
    cement_42_5: {
      key: 'cement_42_5',
      label: 'Structural Cement 42.5N',
      unit: '50kg bag',
      category: 'cement_aggregates',
      basePriceKes: 860,
      spec: 'KS EAS 18-1 CEM I/II 42.5N — Class 25 columns, beams & suspended slabs',
    },
    river_sand: {
      key: 'river_sand',
      label: 'Washed River Sand',
      unit: 'tonne',
      category: 'cement_aggregates',
      basePriceKes: 2300,
      spec: 'Coarse washed Machakos/river concrete sand (~1.60 t/m³)',
    },
    plaster_sand: {
      key: 'plaster_sand',
      label: 'Fine Plaster Sand',
      unit: 'tonne',
      category: 'cement_aggregates',
      basePriceKes: 2400,
      spec: 'Fine sieved sand for masonry mortar, internal plaster & render (~1.55 t/m³)',
    },
    ballast: {
      key: 'ballast',
      label: 'Crushed Ballast (12–20mm)',
      unit: 'tonne',
      category: 'cement_aggregates',
      basePriceKes: 2200,
      spec: 'Machine-crushed graded quarry ballast for RC concrete (~1.55 t/m³)',
    },
    hardcore: {
      key: 'hardcore',
      label: 'Quarry Hardcore Stone',
      unit: 'tonne',
      category: 'waterproofing_earthworks',
      basePriceKes: 1800,
      spec: '150–225mm hand-packed quarry hardcore sub-base (~1.50 t/m³)',
    },
    murram: {
      key: 'murram',
      label: 'Murram / Quarry Dust',
      unit: 'tonne',
      category: 'waterproofing_earthworks',
      basePriceKes: 1450,
      spec: 'Compacted murram blinding & Black Cotton backfill replacement (~1.60 t/m³)',
    },
    water_1000l: {
      key: 'water_1000l',
      label: 'Construction Water',
      unit: '1,000L',
      category: 'cement_aggregates',
      basePriceKes: 350,
      spec: 'Clean potable site water for concrete/mortar mixing & 7-day curing',
    },

    // -------------------------------------------------------------------------
    // Masonry Units & Wall Reinforcement
    // -------------------------------------------------------------------------
    stone_9inch: {
      key: 'stone_9inch',
      label: '9" Machine-Cut Quarry Stone',
      unit: 'pc',
      category: 'masonry',
      basePriceKes: 48,
      spec: '200×200×400mm dressed Ndarugo machine-cut stone (external & foundation walls)',
    },
    stone_6inch: {
      key: 'stone_6inch',
      label: '6" Machine-Cut Quarry Stone',
      unit: 'pc',
      category: 'masonry',
      basePriceKes: 38,
      spec: '150×200×400mm dressed Ndarugo machine-cut stone (internal partitions)',
    },
    concrete_block_6: {
      key: 'concrete_block_6',
      label: '6" Hollow Concrete Block',
      unit: 'pc',
      category: 'masonry',
      basePriceKes: 55,
      spec: '150×200×400mm vibrated hollow concrete block (KS 02-1070, internal)',
    },
    concrete_block_9: {
      key: 'concrete_block_9',
      label: '9" Hollow Concrete Block',
      unit: 'pc',
      category: 'masonry',
      basePriceKes: 72,
      spec: '200×200×400mm load-bearing hollow concrete block (KS 02-1070, external)',
    },
    issb_block: {
      key: 'issb_block',
      label: 'Interlocking Soil Block (ISSB)',
      unit: 'pc',
      category: 'masonry',
      basePriceKes: 35,
      spec: '290×140×115mm cement-stabilized interlocking earth block',
    },
    clay_brick: {
      key: 'clay_brick',
      label: 'Burnt Clay Brick',
      unit: 'pc',
      category: 'masonry',
      basePriceKes: 20,
      spec: '215×102.5×65mm kiln-fired Kenyan structural clay brick',
    },
    hoop_iron_roll: {
      key: 'hoop_iron_roll',
      label: 'Galvanized Hoop Iron (20kg)',
      unit: 'roll',
      category: 'masonry',
      basePriceKes: 2400,
      spec: '25mm × 18G wall tie reinforcement (~140m per 20kg roll)',
    },

    // -------------------------------------------------------------------------
    // Steel Reinforcement
    // -------------------------------------------------------------------------
    rebar_d8: {
      key: 'rebar_d8',
      label: 'Steel Rebar D8 (12m)',
      unit: '12m bar',
      category: 'steel_reinforcement',
      basePriceKes: 600,
      spec: '8mm stirrup/link reinforcement bar (KS EAS 412, 4.74 kg/bar)',
    },
    rebar_d10: {
      key: 'rebar_d10',
      label: 'Steel Rebar D10 (12m)',
      unit: '12m bar',
      category: 'steel_reinforcement',
      basePriceKes: 880,
      spec: '10mm high-yield ribbed bar (KS EAS 412, 7.40 kg/bar)',
    },
    rebar_d12: {
      key: 'rebar_d12',
      label: 'Steel Rebar D12 (12m)',
      unit: '12m bar',
      category: 'steel_reinforcement',
      basePriceKes: 1280,
      spec: '12mm high-yield ribbed bar (KS EAS 412, 10.65 kg/bar)',
    },
    rebar_d16: {
      key: 'rebar_d16',
      label: 'Steel Rebar D16 (12m)',
      unit: '12m bar',
      category: 'steel_reinforcement',
      basePriceKes: 2100,
      spec: '16mm high-yield structural bar (KS EAS 412, 18.94 kg/bar)',
    },
    binding_wire_kg: {
      key: 'binding_wire_kg',
      label: 'Annealed Binding Wire (16G)',
      unit: 'kg',
      category: 'steel_reinforcement',
      basePriceKes: 170,
      spec: '16-gauge black iron rebar tying wire (12 kg per 1,000 kg steel)',
    },
    brc_a142: {
      key: 'brc_a142',
      label: 'BRC A142 Mesh (20m² Pack)',
      unit: '20m² pack',
      category: 'steel_reinforcement',
      basePriceKes: 6200,
      spec: 'Welded A142 (6mm @ 200×200mm) ground slab steel mesh (~20 m² per pack)',
    },

    // -------------------------------------------------------------------------
    // Waterproofing & Earthworks
    // -------------------------------------------------------------------------
    dpm_1000g_sqm: {
      key: 'dpm_1000g_sqm',
      label: '1000G Polythene DPM Sheet',
      unit: 'm²',
      category: 'waterproofing_earthworks',
      basePriceKes: 85,
      spec: '1000-gauge virgin black damp proof membrane under ground slab',
    },
    dpc_roll: {
      key: 'dpc_roll',
      label: 'Bituminous DPC Roll (15m)',
      unit: 'roll',
      category: 'waterproofing_earthworks',
      basePriceKes: 950,
      spec: '200mm × 15m heavy-duty bituminous damp proof course',
    },
    anti_termite_l: {
      key: 'anti_termite_l',
      label: 'Anti-Termite Soil Treatment',
      unit: 'litre',
      category: 'waterproofing_earthworks',
      basePriceKes: 1650,
      spec: 'Concentrated termiticide emulsion for foundation & slab soil treatment',
    },

    // -------------------------------------------------------------------------
    // Formwork, Timber & Roofing
    // -------------------------------------------------------------------------
    formwork_timber_ft: {
      key: 'formwork_timber_ft',
      label: 'Formwork Shuttering Timber',
      unit: 'ft',
      category: 'timber_roofing',
      basePriceKes: 34,
      spec: '1"×6" / 1"×8" cypress shuttering boards & eucalyptus props (running ft)',
    },
    cypress_4x2_ft: {
      key: 'cypress_4x2_ft',
      label: 'Treated Cypress 4"×2"',
      unit: 'ft',
      category: 'timber_roofing',
      basePriceKes: 52,
      spec: '100×50mm pressure-treated cypress rafters, tie beams & wall plates',
    },
    cypress_3x2_ft: {
      key: 'cypress_3x2_ft',
      label: 'Treated Cypress 3"×2"',
      unit: 'ft',
      category: 'timber_roofing',
      basePriceKes: 38,
      spec: '75×50mm treated cypress struts, king posts & roof purlins',
    },
    cypress_2x2_ft: {
      key: 'cypress_2x2_ft',
      label: 'Treated Cypress 2"×2"',
      unit: 'ft',
      category: 'timber_roofing',
      basePriceKes: 26,
      spec: '50×50mm treated cypress roof battens & ceiling brandering',
    },
    cypress_fascia_ft: {
      key: 'cypress_fascia_ft',
      label: 'Cypress Fascia Board 8"×1"',
      unit: 'ft',
      category: 'timber_roofing',
      basePriceKes: 58,
      spec: '200×25mm planed & treated cypress fascia and barge board',
    },
    bluegum_4x2_ft: {
      key: 'bluegum_4x2_ft',
      label: 'Seasoned Bluegum 4"×2"',
      unit: 'ft',
      category: 'timber_roofing',
      basePriceKes: 44,
      spec: '100×50mm seasoned eucalyptus hardwood rafters & tie beams',
    },
    bluegum_3x2_ft: {
      key: 'bluegum_3x2_ft',
      label: 'Seasoned Bluegum 3"×2"',
      unit: 'ft',
      category: 'timber_roofing',
      basePriceKes: 32,
      spec: '75×50mm seasoned eucalyptus struts & roof purlins',
    },
    lgs_truss_m: {
      key: 'lgs_truss_m',
      label: 'Light-Gauge Steel (LGS) Truss',
      unit: 'm',
      category: 'timber_roofing',
      basePriceKes: 420,
      spec: 'Galvanized cold-formed C-channel steel truss & batten sections',
    },
    wire_nails_kg: {
      key: 'wire_nails_kg',
      label: 'Assorted Wire Nails (2"–5")',
      unit: 'kg',
      category: 'timber_roofing',
      basePriceKes: 220,
      spec: 'Mild steel wire nails for formwork & structural timber trusses',
    },
    roofing_nails_kg: {
      key: 'roofing_nails_kg',
      label: 'Roofing Nails / Screws (Washer)',
      unit: 'kg',
      category: 'timber_roofing',
      basePriceKes: 290,
      spec: 'Twisted galvanized roofing nails / Tek screws with EPDM washers',
    },
    mabati_box_m: {
      key: 'mabati_box_m',
      label: 'Box Profile Mabati (Gauge 28)',
      unit: 'm',
      category: 'timber_roofing',
      basePriceKes: 780,
      spec: 'Pre-painted aluminium-zinc Box Profile sheet (1.0m effective cover)',
    },
    mabati_versatile_m: {
      key: 'mabati_versatile_m',
      label: 'Versatile Tile-Profile Mabati',
      unit: 'm',
      category: 'timber_roofing',
      basePriceKes: 1050,
      spec: 'Gauge 28 pre-painted Versatile step-tile sheet (1.0m effective cover)',
    },
    stone_coated_tile_pc: {
      key: 'stone_coated_tile_pc',
      label: 'Stone-Coated Steel Roof Tile',
      unit: 'pc',
      category: 'timber_roofing',
      basePriceKes: 1150,
      spec: 'Decra-style interlocking stone-coated steel tile (0.46 m² cover/pc)',
    },
    concrete_tile_pc: {
      key: 'concrete_tile_pc',
      label: 'Concrete Roof Tile',
      unit: 'pc',
      category: 'timber_roofing',
      basePriceKes: 140,
      spec: 'Double Roman / Manson Hart concrete tile (~10 pcs/m²)',
    },
    ridge_cap_pc: {
      key: 'ridge_cap_pc',
      label: 'Matching Ridge / Hip Cap',
      unit: 'pc',
      category: 'timber_roofing',
      basePriceKes: 650,
      spec: '1.8m effective cover ridge/hip flashing cap',
    },
    pvc_gutter_m: {
      key: 'pvc_gutter_m',
      label: 'PVC Stormwater Gutter & Downpipe',
      unit: 'm',
      category: 'timber_roofing',
      basePriceKes: 480,
      spec: '150mm uPVC rainwater gutter, fascia brackets, corners & downpipe',
    },

    // -------------------------------------------------------------------------
    // Doors & Windows (Openings)
    // -------------------------------------------------------------------------
    steel_window_sqm: {
      key: 'steel_window_sqm',
      label: 'Steel Casement Window + Glass',
      unit: 'm²',
      category: 'openings',
      basePriceKes: 7500,
      spec: 'Standard Kenyan steel casement, burglar grille & 4mm clear glazing',
    },
    aluminium_window_sqm: {
      key: 'aluminium_window_sqm',
      label: 'Aluminium Sliding Window',
      unit: 'm²',
      category: 'openings',
      basePriceKes: 14500,
      spec: 'Powder-coated aluminium frame with 6mm tinted toughened glass',
    },
    upvc_window_sqm: {
      key: 'upvc_window_sqm',
      label: 'uPVC Double-Glazed Window',
      unit: 'm²',
      category: 'openings',
      basePriceKes: 16500,
      spec: 'Multi-chamber uPVC window profile with double glazing & weather seals',
    },
    mahogany_door_pc: {
      key: 'mahogany_door_pc',
      label: 'Solid Mahogany External Door',
      unit: 'pc',
      category: 'openings',
      basePriceKes: 28000,
      spec: '900×2100mm solid panelled mahogany door, hardwood frame & 3-lever lock',
    },
    steel_door_pc: {
      key: 'steel_door_pc',
      label: 'Reinforced Steel Security Door',
      unit: 'pc',
      category: 'openings',
      basePriceKes: 32000,
      spec: '900×2100mm heavy-duty powder-coated steel security door & multi-point lock',
    },
    flush_door_pc: {
      key: 'flush_door_pc',
      label: 'Internal Flush Timber Door',
      unit: 'pc',
      category: 'openings',
      basePriceKes: 8500,
      spec: '850×2100mm mahogany-veneered semi-solid flush door, frame & ironmongery',
    },

    // -------------------------------------------------------------------------
    // Finishes, Flooring, Ceiling & Paint
    // -------------------------------------------------------------------------
    ceramic_tile_sqm: {
      key: 'ceramic_tile_sqm',
      label: 'Glazed Ceramic Floor Tiles',
      unit: 'm²',
      category: 'finishes_paint',
      basePriceKes: 1050,
      spec: '400×400mm / 600×600mm Kenyan ceramic floor tiles (Twyford / Saj)',
    },
    porcelain_tile_sqm: {
      key: 'porcelain_tile_sqm',
      label: 'Polished Porcelain Floor Tiles',
      unit: 'm²',
      category: 'finishes_paint',
      basePriceKes: 2100,
      spec: '600×600mm rectified glazed porcelain floor tiles',
    },
    terrazzo_sqm: {
      key: 'terrazzo_sqm',
      label: 'Terrazzo Chippings & White Cement',
      unit: 'm²',
      category: 'finishes_paint',
      basePriceKes: 2400,
      spec: 'Marble aggregates, white cement & brass/PVC dividing strips (materials)',
    },
    wood_laminate_sqm: {
      key: 'wood_laminate_sqm',
      label: 'AC4 Wood Laminate Flooring',
      unit: 'm²',
      category: 'finishes_paint',
      basePriceKes: 2600,
      spec: '8mm AC4 click-lock oak laminate planks with foam underlayment',
    },
    tile_adhesive_bag: {
      key: 'tile_adhesive_bag',
      label: 'Tile Adhesive & Grout (25kg)',
      unit: '25kg bag',
      category: 'finishes_paint',
      basePriceKes: 850,
      spec: 'Polymer-modified cementitious tile adhesive & joint grout (~4.5 m²/bag)',
    },
    gypsum_board_pc: {
      key: 'gypsum_board_pc',
      label: 'Gypsum Ceiling Board (2.4×1.2m)',
      unit: 'sheet',
      category: 'finishes_paint',
      basePriceKes: 1150,
      spec: '9mm gypsum board (2.88 m²/sheet) incl. stud channels, filler & screws allowance',
    },
    tng_ceiling_sqm: {
      key: 'tng_ceiling_sqm',
      label: 'Cypress T&G Timber Ceiling',
      unit: 'm²',
      category: 'finishes_paint',
      basePriceKes: 1350,
      spec: 'Planed cypress Tongue & Groove ceiling boards + clear wood varnish',
    },
    paint_primer_l: {
      key: 'paint_primer_l',
      label: 'Alkali-Resistant Plaster Primer',
      unit: 'litre',
      category: 'finishes_paint',
      basePriceKes: 375,
      spec: 'Crown / Duracoat universal plaster primer & undercoat (~11 m²/L)',
    },
    paint_interior_l: {
      key: 'paint_interior_l',
      label: 'Interior Vinyl Silk / Matt Paint',
      unit: 'litre',
      category: 'finishes_paint',
      basePriceKes: 575,
      spec: 'Crown / Duracoat washable interior emulsion paint (~12 m²/L per coat)',
    },
    paint_exterior_l: {
      key: 'paint_exterior_l',
      label: 'Exterior Weatherguard Paint',
      unit: 'litre',
      category: 'finishes_paint',
      basePriceKes: 725,
      spec: 'Crown / Duracoat UV & rain-resistant exterior emulsion (~11 m²/L per coat)',
    },
    paint_gloss_l: {
      key: 'paint_gloss_l',
      label: 'Super Gloss Enamel Paint',
      unit: 'litre',
      category: 'finishes_paint',
      basePriceKes: 850,
      spec: 'Oil-based gloss enamel for doors, fascias & steelwork (~13 m²/L per coat)',
    },

    // -------------------------------------------------------------------------
    // MEP Materials
    // -------------------------------------------------------------------------
    electrical_kit_sqm: {
      key: 'electrical_kit_sqm',
      label: 'Electrical Conduits, Cables & Fittings',
      unit: 'm² GFA',
      category: 'mep',
      basePriceKes: 1600,
      spec: 'PVC conduits, KS-certified copper cables, consumer unit, sockets & LED fittings',
    },
    plumbing_kit_bath: {
      key: 'plumbing_kit_bath',
      label: 'Plumbing Pipes & Sanitaryware Kit',
      unit: 'wet-room set',
      category: 'mep',
      basePriceKes: 68000,
      spec: 'PPR/uPVC supply & waste piping, WC suite, basin, mixer taps & floor traps',
    },
  };
}

/**
 * Returns the effective unit rate in KES for a material item.
 * User-supplied `overridePriceKes` takes immediate precedence without regional rescaling.
 */
export function getEffectiveUnitRateKes(
  item: MaterialPriceItem,
  regionMultiplier: number,
): number {
  if (
    item.overridePriceKes !== undefined &&
    Number.isFinite(item.overridePriceKes) &&
    item.overridePriceKes >= 0
  ) {
    return item.overridePriceKes;
  }
  const safeBase = Number.isFinite(item.basePriceKes) && item.basePriceKes >= 0 ? item.basePriceKes : 0;
  const safeMult = Number.isFinite(regionMultiplier) && regionMultiplier > 0 ? regionMultiplier : 1;
  return Math.round(safeBase * safeMult);
}
