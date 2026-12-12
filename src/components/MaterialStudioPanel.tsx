import React from 'react';
import {
  BrickWall,
  DoorOpen,
  Eye,
  Grid,
  Home,
  Layers,
  Paintbrush,
  Sparkles,
} from 'lucide-react';
import type {
  CeilingId,
  ConcreteGrade,
  DoorMaterialId,
  FloorFinishId,
  RoofCoverId,
  RoofTrussId,
  WallMaterialId,
  WindowMaterialId,
} from '../types/building';
import { useEstimator } from '../state/useEstimatorStore';

interface OptionCard<T extends string> {
  id: T;
  label: string;
  spec: string;
  swatchStyle?: React.CSSProperties;
}

const WALL_OPTIONS: OptionCard<WallMaterialId>[] = [
  {
    id: 'machine_cut_stone',
    label: 'Ndarugo Stone',
    spec: '9" ext / 6" int dressed quarry',
    swatchStyle: {
      background:
        'repeating-linear-gradient(0deg, #787d82 0px, #787d82 7px, #52575c 7px, #52575c 8px)',
    },
  },
  {
    id: 'concrete_block',
    label: 'Concrete Block',
    spec: 'KeBS 6" / 9" hollow blocks',
    swatchStyle: {
      background:
        'repeating-linear-gradient(0deg, #9aa3ab 0px, #9aa3ab 7px, #687078 7px, #687078 8px)',
    },
  },
  {
    id: 'issb',
    label: 'ISSB Interlock',
    spec: 'Stabilized soil eco-blocks',
    swatchStyle: {
      background:
        'repeating-linear-gradient(0deg, #b56845 0px, #b56845 6px, #80442a 6px, #80442a 7px)',
    },
  },
  {
    id: 'clay_brick',
    label: 'Burnt Clay Brick',
    spec: 'Traditional red-ochre kiln',
    swatchStyle: {
      background:
        'repeating-linear-gradient(0deg, #a6412b 0px, #a6412b 5px, #722b1b 5px, #722b1b 6px)',
    },
  },
];

const CONCRETE_OPTIONS: OptionCard<ConcreteGrade>[] = [
  {
    id: 'class_20',
    label: 'Class 20 (1:2:4)',
    spec: '32.5N Cement • Bungalows & footings',
  },
  {
    id: 'class_25',
    label: 'Class 25 (1:1.5:3)',
    spec: '42.5N Cement • Multi-storey RC',
  },
];

const TRUSS_OPTIONS: OptionCard<RoofTrussId>[] = [
  { id: 'cypress_timber', label: 'Treated Cypress', spec: '4×2 / 3×2 tanalised' },
  { id: 'bluegum_timber', label: 'Bluegum Hardwood', spec: 'Heavy-duty rafters' },
  { id: 'light_gauge_steel', label: 'Light-Gauge Steel', spec: 'Galvanised C-section' },
];

const ROOF_COVER_OPTIONS: OptionCard<RoofCoverId>[] = [
  { id: 'mabati_box_g28', label: 'Box Profile G28', spec: 'Gauge 28 pre-painted' },
  { id: 'mabati_versatile', label: 'Versatile Mabati', spec: 'Step-tile profile' },
  { id: 'stone_coated_tile', label: 'Decra Stone-Coated', spec: 'Aluzinc granular tile' },
  { id: 'concrete_tile', label: 'Concrete Roof Tile', spec: 'Double Roman interlocking' },
  { id: 'flat_rc_slab', label: 'Flat RC Roof Slab', spec: 'Waterproofed terrace deck' },
];

const FLOOR_OPTIONS: OptionCard<FloorFinishId>[] = [
  { id: 'ceramic_tile', label: 'Ceramic Tiles', spec: '400×400mm + adhesive' },
  { id: 'porcelain_tile', label: 'Porcelain Tiles', spec: '600×600mm polished' },
  { id: 'terrazzo', label: 'Kenyan Terrazzo', spec: 'Marble-chip cast in-situ' },
  { id: 'wood_laminate', label: 'Wood Laminate', spec: '8mm AC4 oak planks' },
  { id: 'screed_only', label: 'Cement Screed', spec: '35mm power-floated' },
];

const CEILING_OPTIONS: OptionCard<CeilingId>[] = [
  { id: 'gypsum', label: 'Gypsum Board', spec: '12mm acoustic + steel grid' },
  { id: 'cypress_tng', label: 'Cypress T&G', spec: 'Varnished timber slats' },
  { id: 'plastered_soffit', label: 'Plastered Soffit', spec: 'Direct RC skim coat' },
];

const WINDOW_OPTIONS: OptionCard<WindowMaterialId>[] = [
  { id: 'steel_casement', label: 'Steel Casement', spec: 'Standard Kenyan burglar-proof' },
  { id: 'aluminium_sliding', label: 'Aluminium Sliding', spec: 'Powder-coated modern frame' },
  { id: 'upvc_glazed', label: 'uPVC Double Glazed', spec: 'Thermal & acoustic seal' },
];

const DOOR_OPTIONS: OptionCard<DoorMaterialId>[] = [
  { id: 'mahogany_hardwood', label: 'Mahogany Panel', spec: 'Solid hardwood entry' },
  { id: 'steel_security', label: 'Steel Security', spec: 'Multi-lock armoured entry' },
  { id: 'flush_timber', label: 'Flush Timber', spec: 'Semi-solid laminated door' },
];

const EXTERIOR_PAINT_SWATCHES = [
  { name: 'Crown Savanna Cream', hex: '#efe6d5' },
  { name: 'Duracoat Warm Sand', hex: '#dfd1b8' },
  { name: 'Nairobi Stone Grey', hex: '#cbd2d9' },
  { name: 'Rift Valley Ochre', hex: '#d9b08c' },
  { name: 'Coastal White', hex: '#f8fafc' },
  { name: 'Karen Sage Mist', hex: '#cdd8cd' },
];

const INTERIOR_PAINT_SWATCHES = [
  { name: 'Brilliant White', hex: '#f8fafc' },
  { name: 'Silk Ivory', hex: '#f5f0e6' },
  { name: 'Soft Pebble', hex: '#e2e8f0' },
  { name: 'Morning Mist', hex: '#e6eff5' },
  { name: 'Warm Almond', hex: '#f1e4d3' },
];

const ROOF_COLOR_SWATCHES = [
  { name: 'Charcoal Grey', hex: '#2f3640' },
  { name: 'Brick Red', hex: '#8b2f24' },
  { name: 'Tile Terracotta', hex: '#a44a2a' },
  { name: 'Deep Jungle Green', hex: '#1f4d3a' },
  { name: 'Sunset Copper', hex: '#b45309' },
  { name: 'Chocolate Brown', hex: '#4a3123' },
];

const TRIM_COLOR_SWATCHES = [
  { name: 'Crisp White', hex: '#f1f5f9' },
  { name: 'Warm Obsidian', hex: '#26201a' },
  { name: 'Espresso Brown', hex: '#3e2723' },
  { name: 'Bronze Stone', hex: '#5c4d42' },
];

export const MaterialStudioPanel: React.FC = () => {
  const {
    materials,
    dimensions,
    showRawMasonry,
    updateMaterials,
    setShowRawMasonry,
  } = useEstimator();

  return (
    <div className="space-y-4 pb-6">
      {/* Walling Material */}
      <section className="rounded-lg border border-[#332A22] bg-[#1A1613] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#C9BEB2]">
            <BrickWall className="h-3.5 w-3.5 text-orange-400" />
            Walling Masonry
          </h3>
          <button
            type="button"
            onClick={() => setShowRawMasonry(!showRawMasonry)}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
              showRawMasonry
                ? 'border-orange-500/60 bg-orange-500/20 text-orange-200'
                : 'border-[#3B3026] bg-[#120F0D] text-[#C9BEB2] hover:border-orange-500/50'
            }`}
            title="Toggle 3D walls between Raw Masonry texture and Painted Plaster Finish"
          >
            <Eye className="h-3 w-3" />
            {showRawMasonry ? 'Raw Masonry (3D)' : 'Painted Finish (3D)'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {WALL_OPTIONS.map((opt) => {
            const active = materials.wallMaterial === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateMaterials({ wallMaterial: opt.id })}
                className={`flex items-start gap-2 rounded-md border p-2 text-left transition-all ${
                  active
                    ? 'border-orange-500 bg-orange-500/15 ring-1 ring-orange-500/35'
                    : 'border-[#332A22] bg-[#14110E] hover:border-[#46392E]'
                }`}
              >
                <div
                  className="mt-0.5 h-7 w-7 shrink-0 rounded border border-white/15 shadow-inner"
                  style={opt.swatchStyle}
                />
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#FAF6F0] leading-tight">
                    {opt.label}
                  </div>
                  <div className="mt-0.5 text-[10px] text-[#8E8073] leading-tight">
                    {opt.spec}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Structural Concrete Grade */}
      <section className="rounded-lg border border-[#332A22] bg-[#1A1613] p-3 space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#C9BEB2]">
            <Layers className="h-3.5 w-3.5 text-amber-400" />
            Concrete Structural Grade
          </h3>
          {dimensions.storeys >= 2 && materials.concreteGrade !== 'class_25' && (
            <span className="text-[10px] font-medium text-amber-400">
              Class 25 rec. for {dimensions.storeys} storeys
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {CONCRETE_OPTIONS.map((opt) => {
            const active = materials.concreteGrade === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateMaterials({ concreteGrade: opt.id })}
                className={`rounded-md border p-2 text-left transition-colors ${
                  active
                    ? 'border-orange-500 bg-orange-500/15 text-orange-100 ring-1 ring-orange-500/30'
                    : 'border-[#332A22] bg-[#14110E] text-[#C9BEB2] hover:border-[#46392E]'
                }`}
              >
                <div className="text-[11px] font-semibold">{opt.label}</div>
                <div className="mt-0.5 text-[10px] text-[#8E8073] leading-tight">
                  {opt.spec}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Roof Truss & Cover */}
      <section className="rounded-lg border border-[#332A22] bg-[#1A1613] p-3 space-y-3">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#C9BEB2]">
          <Home className="h-3.5 w-3.5 text-orange-400" />
          Roofing System
        </h3>

        {dimensions.roofType !== 'flat_rc' && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[#8E8073]">
              Roof Truss Framing
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {TRUSS_OPTIONS.map((opt) => {
                const active = materials.roofTruss === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateMaterials({ roofTruss: opt.id })}
                    className={`rounded-md border p-1.5 text-left transition-colors ${
                      active
                        ? 'border-orange-500 bg-orange-500/15 text-orange-100 ring-1 ring-orange-500/30'
                        : 'border-[#332A22] bg-[#14110E] text-[#C9BEB2] hover:border-[#46392E]'
                    }`}
                  >
                    <div className="text-[11px] font-semibold leading-tight">
                      {opt.label}
                    </div>
                    <div className="mt-0.5 text-[9.5px] text-[#8E8073] leading-tight">
                      {opt.spec}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-[#8E8073]">
            Roof Covering
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {ROOF_COVER_OPTIONS.map((opt) => {
              const active = materials.roofCover === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateMaterials({ roofCover: opt.id })}
                  className={`rounded-md border p-2 text-left transition-colors ${
                    active
                      ? 'border-orange-500 bg-orange-500/15 text-orange-100 ring-1 ring-orange-500/30'
                      : 'border-[#332A22] bg-[#14110E] text-[#C9BEB2] hover:border-[#46392E]'
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight">
                    {opt.label}
                  </div>
                  <div className="mt-0.5 text-[10px] text-[#8E8073] leading-tight">
                    {opt.spec}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Flooring & Ceiling */}
      <section className="rounded-lg border border-[#332A22] bg-[#1A1613] p-3 space-y-3">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#C9BEB2]">
          <Grid className="h-3.5 w-3.5 text-amber-400" />
          Flooring &amp; Ceiling Finishes
        </h3>

        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-[#8E8073]">
            Floor Finish
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {FLOOR_OPTIONS.map((opt) => {
              const active = materials.floorFinish === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateMaterials({ floorFinish: opt.id })}
                  className={`rounded-md border p-2 text-left transition-colors ${
                    active
                      ? 'border-orange-500 bg-orange-500/15 text-orange-100 ring-1 ring-orange-500/30'
                      : 'border-[#332A22] bg-[#14110E] text-[#C9BEB2] hover:border-[#46392E]'
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight">
                    {opt.label}
                  </div>
                  <div className="mt-0.5 text-[10px] text-[#8E8073] leading-tight">
                    {opt.spec}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-[#8E8073]">Ceiling</div>
          <div className="grid grid-cols-3 gap-1.5">
            {CEILING_OPTIONS.map((opt) => {
              const active = materials.ceiling === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateMaterials({ ceiling: opt.id })}
                  className={`rounded-md border p-1.5 text-left transition-colors ${
                    active
                      ? 'border-orange-500 bg-orange-500/15 text-orange-100 ring-1 ring-orange-500/30'
                      : 'border-[#332A22] bg-[#14110E] text-[#C9BEB2] hover:border-[#46392E]'
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight">
                    {opt.label}
                  </div>
                  <div className="mt-0.5 text-[9.5px] text-[#8E8073] leading-tight">
                    {opt.spec}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Windows & Doors */}
      <section className="rounded-lg border border-[#332A22] bg-[#1A1613] p-3 space-y-3">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#C9BEB2]">
          <DoorOpen className="h-3.5 w-3.5 text-orange-400" />
          Windows &amp; Doors
        </h3>

        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-[#8E8073]">
            Window Frames &amp; Glazing
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {WINDOW_OPTIONS.map((opt) => {
              const active = materials.windowMaterial === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateMaterials({ windowMaterial: opt.id })}
                  className={`rounded-md border p-1.5 text-left transition-colors ${
                    active
                      ? 'border-orange-500 bg-orange-500/15 text-orange-100 ring-1 ring-orange-500/30'
                      : 'border-[#332A22] bg-[#14110E] text-[#C9BEB2] hover:border-[#46392E]'
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight">
                    {opt.label}
                  </div>
                  <div className="mt-0.5 text-[9.5px] text-[#8E8073] leading-tight">
                    {opt.spec}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-[#8E8073]">
            External Entry Doors
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {DOOR_OPTIONS.map((opt) => {
              const active = materials.doorMaterial === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateMaterials({ doorMaterial: opt.id })}
                  className={`rounded-md border p-1.5 text-left transition-colors ${
                    active
                      ? 'border-orange-500 bg-orange-500/15 text-orange-100 ring-1 ring-orange-500/30'
                      : 'border-[#332A22] bg-[#14110E] text-[#C9BEB2] hover:border-[#46392E]'
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight">
                    {opt.label}
                  </div>
                  <div className="mt-0.5 text-[9.5px] text-[#8E8073] leading-tight">
                    {opt.spec}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Kenyan Paint Palette */}
      <section className="rounded-lg border border-[#332A22] bg-[#1A1613] p-3 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#C9BEB2]">
            <Paintbrush className="h-3.5 w-3.5 text-amber-400" />
            Crown / Duracoat Paint Palette
          </h3>
          <Sparkles className="h-3.5 w-3.5 text-[#8E8073]" />
        </div>

        <SwatchRow
          label="Exterior Weatherguard"
          value={materials.exteriorPaintHex}
          swatches={EXTERIOR_PAINT_SWATCHES}
          onChange={(hex) => updateMaterials({ exteriorPaintHex: hex })}
        />

        <SwatchRow
          label="Interior Silk Emulsion"
          value={materials.interiorPaintHex}
          swatches={INTERIOR_PAINT_SWATCHES}
          onChange={(hex) => updateMaterials({ interiorPaintHex: hex })}
        />

        <SwatchRow
          label="Roof Sheet / Tile Color"
          value={materials.roofColorHex}
          swatches={ROOF_COLOR_SWATCHES}
          onChange={(hex) => updateMaterials({ roofColorHex: hex })}
        />

        <SwatchRow
          label="Fascia &amp; Trim Gloss"
          value={materials.trimColorHex}
          swatches={TRIM_COLOR_SWATCHES}
          onChange={(hex) => updateMaterials({ trimColorHex: hex })}
        />
      </section>
    </div>
  );
};

interface SwatchRowProps {
  label: string;
  value: string;
  swatches: { name: string; hex: string }[];
  onChange: (hex: string) => void;
}

const SwatchRow: React.FC<SwatchRowProps> = ({
  label,
  value,
  swatches,
  onChange,
}) => {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-[#C9BEB2]">{label}</span>
        <span className="font-mono text-[10px] uppercase text-[#8E8073]">
          {value}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {swatches.map((sw) => {
          const active = value.toLowerCase() === sw.hex.toLowerCase();
          return (
            <button
              key={sw.hex}
              type="button"
              onClick={() => onChange(sw.hex)}
              title={`${sw.name} (${sw.hex})`}
              className={`h-6 w-6 rounded-full border-2 transition-transform hover:scale-110 ${
                active
                  ? 'border-orange-400 scale-110 ring-2 ring-orange-500/45'
                  : 'border-[#46392E]'
              }`}
              style={{ backgroundColor: sw.hex }}
            />
          );
        })}
        <label
          className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded border border-[#3B3026] bg-[#120F0D] px-1.5 py-0.5 text-[10px] text-[#C9BEB2] hover:border-orange-500/60"
          title="Pick custom color"
        >
          <span>Custom</span>
          <input
            type="color"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
          />
        </label>
      </div>
    </div>
  );
};
