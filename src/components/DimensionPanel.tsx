import React from 'react';
import {
  AlertTriangle,
  Building2,
  Droplets,
  Home,
  Layers,
  Maximize2,
  Mountain,
  Percent,
} from 'lucide-react';
import type { RoofType, SoilType } from '../types/building';
import { SOIL_PROFILES, getRecommendedFoundationDepth } from '../engine';
import { useEstimator } from '../state/useEstimatorStore';
import { formatArea } from '../state/formatters';

interface MetricSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (val: number) => void;
  badge?: string;
  warningText?: string;
  hint?: string;
}

const MetricSlider: React.FC<MetricSliderProps> = ({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
  badge,
  warningText,
  hint,
}) => {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-[#FAF6F0]">{label}</span>
          {badge && (
            <span className="rounded bg-[#26201A] border border-[#3B3026] px-1.5 py-0.5 text-[10px] font-medium text-[#C9BEB2]">
              {badge}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={Number.isFinite(value) ? Number(value.toFixed(2)) : 0}
            onChange={(e) => {
              const parsed = parseFloat(e.target.value);
              if (Number.isFinite(parsed)) {
                onChange(Math.min(max, Math.max(min, parsed)));
              }
            }}
            className="w-16 rounded border border-[#3B3026] bg-[#120F0D] px-1.5 py-0.5 text-right font-mono text-xs text-amber-300 tabular-nums focus:border-orange-500 focus:outline-none"
          />
          <span className="w-6 text-[11px] text-[#8E8073]">{unit}</span>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="h-1.5 w-full cursor-pointer accent-orange-500"
      />
      {warningText && (
        <div className="flex items-center gap-1 text-[11px] text-amber-400">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span>{warningText}</span>
        </div>
      )}
      {hint && !warningText && (
        <p className="text-[10px] text-[#8E8073]">{hint}</p>
      )}
    </div>
  );
};

export const DimensionPanel: React.FC = () => {
  const { dimensions, materials, boq, updateDimensions, updateMaterials } =
    useEstimator();

  const recommendedDepth = getRecommendedFoundationDepth(
    dimensions.soilType,
    dimensions.storeys
  );
  const setbackX = (dimensions.plotLengthM - dimensions.footprintLengthM) / 2;
  const setbackY = (dimensions.plotWidthM - dimensions.footprintWidthM) / 2;
  const minSetback = Math.min(setbackX, setbackY);

  const wcRatio = materials.waterCementRatio;
  const wcSafe = wcRatio >= 0.45 && wcRatio <= 0.55;
  const wcCritical = wcRatio < 0.42 || wcRatio > 0.58;
  const waterPerBagL = Math.round(wcRatio * 50 * 10) / 10;

  const soilTypes: SoilType[] = ['red_coffee', 'murram', 'rocky', 'black_cotton'];
  const roofTypes: { id: RoofType; label: string }[] = [
    { id: 'gable', label: 'Gable' },
    { id: 'hip', label: 'Hip' },
    { id: 'flat_rc', label: 'Flat RC' },
  ];

  return (
    <div className="space-y-4 pb-6">
      {/* Section 1: Plot & Setbacks */}
      <section className="rounded-lg border border-[#332A22] bg-[#1A1613] p-3 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#C9BEB2]">
            <Maximize2 className="h-3.5 w-3.5 text-orange-400" />
            Plot &amp; NCA Setbacks
          </h3>
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
              boq.plotCoveragePct > 65
                ? 'bg-rose-500/20 text-rose-300'
                : boq.plotCoveragePct > 50
                ? 'bg-amber-500/20 text-amber-300'
                : 'bg-emerald-500/20 text-emerald-300'
            }`}
          >
            Coverage: {boq.plotCoveragePct.toFixed(1)}%
          </span>
        </div>

        <MetricSlider
          label="Plot Length"
          value={dimensions.plotLengthM}
          min={10}
          max={40}
          step={0.5}
          unit="m"
          onChange={(v) => updateDimensions({ plotLengthM: v })}
        />

        <MetricSlider
          label="Plot Width"
          value={dimensions.plotWidthM}
          min={8}
          max={35}
          step={0.5}
          unit="m"
          onChange={(v) => updateDimensions({ plotWidthM: v })}
          warningText={
            minSetback < 1.5
              ? `Min setback ${minSetback.toFixed(2)}m < 1.5m Kenya Building Code 2024 minimum`
              : undefined
          }
          hint={`Plot Area: ${formatArea(
            dimensions.plotLengthM * dimensions.plotWidthM
          )} • Min setback: ${Math.max(0, minSetback).toFixed(2)}m`}
        />
      </section>

      {/* Section 2: House Footprint & Storeys */}
      <section className="rounded-lg border border-[#332A22] bg-[#1A1613] p-3 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#C9BEB2]">
            <Building2 className="h-3.5 w-3.5 text-amber-400" />
            Building Envelope
          </h3>
          <span className="font-mono text-[11px] text-[#C9BEB2] tabular-nums">
            GFA {formatArea(boq.grossFloorAreaSqm)}
          </span>
        </div>

        <MetricSlider
          label="Footprint Length"
          value={dimensions.footprintLengthM}
          min={6}
          max={24}
          step={0.25}
          unit="m"
          onChange={(v) => updateDimensions({ footprintLengthM: v })}
        />

        <MetricSlider
          label="Footprint Width"
          value={dimensions.footprintWidthM}
          min={5}
          max={20}
          step={0.25}
          unit="m"
          onChange={(v) => updateDimensions({ footprintWidthM: v })}
          hint="Synced bi-directionally with the 2D CAD Floor Plan"
        />

        {/* Storeys Selector */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#FAF6F0]">
              Number of Storeys
            </span>
            <span className="text-[11px] text-[#8E8073]">
              {dimensions.storeys === 1
                ? 'Bungalow'
                : dimensions.storeys === 2
                ? 'Maisonette (G+1)'
                : '3-Storey (G+2)'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {([1, 2, 3] as const).map((s) => {
              const active = dimensions.storeys === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => updateDimensions({ storeys: s })}
                  className={`rounded-md border py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'border-orange-500 bg-orange-500/20 text-orange-200 ring-1 ring-orange-500/30'
                      : 'border-[#332A22] bg-[#14110E] text-[#8E8073] hover:border-[#46392E] hover:text-[#FAF6F0]'
                  }`}
                >
                  {s} {s === 1 ? 'Storey' : 'Storeys'}
                </button>
              );
            })}
          </div>
        </div>

        <MetricSlider
          label="Ceiling Height"
          value={dimensions.floorHeightM}
          min={2.4}
          max={4.2}
          step={0.1}
          unit="m"
          badge="NCA ≥ 2.7m"
          onChange={(v) => updateDimensions({ floorHeightM: v })}
          warningText={
            dimensions.floorHeightM < 2.7
              ? 'Below 2.7m Kenya Building Code minimum for habitable rooms'
              : undefined
          }
        />
      </section>

      {/* Section 3: Kenyan Geotechnical Soil Profile & Foundation */}
      <section className="rounded-lg border border-[#332A22] bg-[#1A1613] p-3 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#C9BEB2]">
            <Mountain className="h-3.5 w-3.5 text-orange-400" />
            Soil &amp; Substructure
          </h3>
          <Layers className="h-3.5 w-3.5 text-[#8E8073]" />
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {soilTypes.map((st) => {
            const profile = SOIL_PROFILES[st];
            const active = dimensions.soilType === st;
            const isBlackCotton = st === 'black_cotton';
            return (
              <button
                key={st}
                type="button"
                onClick={() => updateDimensions({ soilType: st })}
                className={`rounded-md border p-2 text-left transition-all ${
                  active
                    ? isBlackCotton
                      ? 'border-amber-500 bg-amber-500/15 text-amber-100 ring-1 ring-amber-500/40'
                      : 'border-orange-500 bg-orange-500/15 text-orange-100 ring-1 ring-orange-500/30'
                    : 'border-[#332A22] bg-[#14110E] text-[#C9BEB2] hover:border-[#46392E]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-semibold leading-tight">
                    {profile.label}
                  </span>
                  {isBlackCotton && (
                    <span className="h-2 w-2 rounded-full bg-amber-400 shrink-0" />
                  )}
                </div>
                <div className="mt-1 font-mono text-[10px] text-[#8E8073]">
                  Min {profile.minFoundationDepthM.toFixed(1)}m
                </div>
              </button>
            );
          })}
        </div>

        {dimensions.soilType === 'black_cotton' && (
          <div className="rounded-md border border-amber-500/45 bg-amber-950/35 p-2.5 text-[11px] text-amber-200 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>Black Cotton Soil (Expansive Clay) Active</span>
            </div>
            <p className="text-[10.5px] leading-relaxed text-amber-200/85">
              Kenya Building Code requires deep strip/raft excavation (≥{' '}
              {recommendedDepth.toFixed(1)}m), wider RC footings, heavier D12/D16
              rebar, and full murram/hardcore backfill replacement.
            </p>
          </div>
        )}

        <MetricSlider
          label="Foundation Depth"
          value={dimensions.foundationDepthM}
          min={0.5}
          max={3.0}
          step={0.1}
          unit="m"
          badge={`Rec ≥ ${recommendedDepth.toFixed(1)}m`}
          onChange={(v) => updateDimensions({ foundationDepthM: v })}
          warningText={
            dimensions.foundationDepthM < recommendedDepth
              ? `Shallower than ${recommendedDepth.toFixed(1)}m NCA recommendation for ${
                  SOIL_PROFILES[dimensions.soilType].label
                }`
              : undefined
          }
        />
      </section>

      {/* Section 4: Roof Geometry */}
      <section className="rounded-lg border border-[#332A22] bg-[#1A1613] p-3 space-y-3">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#C9BEB2]">
          <Home className="h-3.5 w-3.5 text-orange-400" />
          Roof Geometry
        </h3>

        <div className="grid grid-cols-3 gap-1.5">
          {roofTypes.map((rt) => {
            const active = dimensions.roofType === rt.id;
            return (
              <button
                key={rt.id}
                type="button"
                onClick={() => updateDimensions({ roofType: rt.id })}
                className={`rounded-md border py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-orange-500 bg-orange-500/20 text-orange-200 ring-1 ring-orange-500/30'
                    : 'border-[#332A22] bg-[#14110E] text-[#8E8073] hover:border-[#46392E] hover:text-[#FAF6F0]'
                }`}
              >
                {rt.label}
              </button>
            );
          })}
        </div>

        {dimensions.roofType !== 'flat_rc' && (
          <MetricSlider
            label="Roof Pitch"
            value={dimensions.roofPitchDeg}
            min={10}
            max={45}
            step={1}
            unit="°"
            badge="NCA ≥ 15°"
            onChange={(v) => updateDimensions({ roofPitchDeg: v })}
            warningText={
              dimensions.roofPitchDeg < 15
                ? 'Pitch below 15° risks rainwater back-flow on pitched Kenyan roofs'
                : undefined
            }
          />
        )}

        <MetricSlider
          label="Eaves Overhang"
          value={dimensions.eavesOverhangM}
          min={0.3}
          max={1.2}
          step={0.05}
          unit="m"
          onChange={(v) => updateDimensions({ eavesOverhangM: v })}
        />
      </section>

      {/* Section 5: Concrete Mix Water/Cement Ratio & Site Waste */}
      <section className="rounded-lg border border-[#332A22] bg-[#1A1613] p-3 space-y-3">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#C9BEB2]">
          <Droplets className="h-3.5 w-3.5 text-amber-400" />
          Concrete Mix &amp; Site Waste
        </h3>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#FAF6F0]">
              Water-to-Cement Ratio (w/c)
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                wcSafe
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : wcCritical
                  ? 'bg-rose-500/20 text-rose-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {wcRatio.toFixed(2)} ({waterPerBagL} L/bag)
            </span>
          </div>

          <div className="relative pt-1">
            {/* Safe Zone Visual Strip (0.45 - 0.55 on 0.40 - 0.65 scale = 20% to 60%) */}
            <div className="pointer-events-none mb-1 h-1.5 w-full overflow-hidden rounded-full bg-[#2B231C] relative">
              <div
                className="absolute top-0 bottom-0 bg-emerald-500/65"
                style={{ left: '20%', width: '40%' }}
              />
            </div>
            <input
              type="range"
              min={0.4}
              max={0.65}
              step={0.01}
              value={wcRatio}
              onChange={(e) =>
                updateMaterials({
                  waterCementRatio: parseFloat(e.target.value),
                })
              }
              className="h-1.5 w-full cursor-pointer accent-orange-500"
            />
            <div className="mt-1 flex justify-between text-[10px] font-mono text-[#8E8073]">
              <span>0.40 (Stiff)</span>
              <span className="text-emerald-400 font-semibold">
                0.45–0.55 Safe Zone
              </span>
              <span>0.65 (Weak)</span>
            </div>
          </div>

          {!wcSafe && (
            <div
              className={`flex items-center gap-1 text-[11px] ${
                wcCritical ? 'text-rose-400' : 'text-amber-400'
              }`}
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span>
                {wcRatio > 0.55
                  ? 'Excess water lowers compressive concrete strength & increases shrinkage cracking.'
                  : 'Too little water risks incomplete hydration & honeycombing.'}
              </span>
            </div>
          )}
        </div>

        <div className="pt-1 border-t border-[#332A22]">
          <div className="mb-1 flex items-center gap-1 text-[11px] text-[#8E8073]">
            <Percent className="h-3 w-3 text-[#8E8073]" />
            <span>Cutting, Breakage &amp; Site Wastage Allowance</span>
          </div>
          <MetricSlider
            label="Site Waste Factor"
            value={materials.wasteFactorPct}
            min={0}
            max={20}
            step={1}
            unit="%"
            onChange={(v) => updateMaterials({ wasteFactorPct: v })}
            hint="Standard Kenyan QS allowance is 5%–10% across masonry & finishes."
          />
        </div>
      </section>
    </div>
  );
};
