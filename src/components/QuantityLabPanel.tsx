import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  FlaskConical,
  Info,
  RotateCcw,
} from 'lucide-react';
import type {
  MaterialKey,
  OverrideImpact,
  QuantityOverrideKey,
  RawMaterialSummaryItem,
} from '../types/building';
import { useEstimator } from '../state/useEstimatorStore';
import { formatKes, formatKesDelta, formatQty } from '../state/formatters';

interface LabControlSpec {
  key: QuantityOverrideKey;
  label: string;
  subtitle: string;
  unit: string;
  computedQty: number;
  currentQty: number;
  step: number;
  extraNote?: string;
}

export const QuantityLabPanel: React.FC = () => {
  const {
    boq,
    materials,
    quantityOverrides,
    overriddenQuantityCount,
    setQuantityOverride,
    resetQuantityOverrides,
  } = useEstimator();

  const [showAllRawItems, setShowAllRawItems] = useState(false);

  const rawByKey = useMemo(() => {
    const map = new Map<MaterialKey, RawMaterialSummaryItem>();
    for (const item of boq.rawMaterials) {
      map.set(item.materialKey, item);
    }
    return map;
  }, [boq.rawMaterials]);

  const impactByKey = useMemo(() => {
    const map = new Map<QuantityOverrideKey, OverrideImpact>();
    for (const imp of boq.overrideImpacts) {
      map.set(imp.key, imp);
    }
    return map;
  }, [boq.overrideImpacts]);

  const sumComputed = (keys: MaterialKey[]): number =>
    keys.reduce((acc, k) => acc + (rawByKey.get(k)?.computedQuantity ?? 0), 0);

  const sumActive = (keys: MaterialKey[]): number =>
    keys.reduce((acc, k) => acc + (rawByKey.get(k)?.quantity ?? 0), 0);

  const coreControls = useMemo<LabControlSpec[]>(() => {
    const wallKeys: MaterialKey[] = [
      'stone_9inch',
      'stone_6inch',
      'concrete_block_9',
      'concrete_block_6',
      'issb_block',
      'clay_brick',
    ];
    const cementKeys: MaterialKey[] = ['cement_32_5', 'cement_42_5'];
    const sandKeys: MaterialKey[] = ['river_sand', 'plaster_sand'];
    const paintKeys: MaterialKey[] = [
      'paint_primer_l',
      'paint_interior_l',
      'paint_exterior_l',
      'paint_gloss_l',
    ];

    const computedWallUnits = sumComputed(wallKeys);
    const activeWallUnits = sumActive(wallKeys);

    const computedCement = sumComputed(cementKeys);
    const activeCement = sumActive(cementKeys);

    const computedSand = sumComputed(sandKeys);
    const activeSand = sumActive(sandKeys);

    const computedBallast = sumComputed(['ballast']);
    const activeBallast = sumActive(['ballast']);

    const waterItem = rawByKey.get('water_1000l');
    const computedWater = waterItem?.computedQuantity ?? 0;
    const activeWater = waterItem?.quantity ?? 0;

    const rebarKeys: MaterialKey[] = [
      'rebar_d8',
      'rebar_d10',
      'rebar_d12',
      'rebar_d16',
    ];
    const rebarSummaryParts = rebarKeys
      .map((k) => {
        const rm = rawByKey.get(k);
        if (!rm || rm.quantity <= 0) return null;
        return `${k.replace('rebar_', '').toUpperCase()}: ${formatQty(
          rm.quantity,
          0
        )} bars`;
      })
      .filter(Boolean);

    const rebarImpact = impactByKey.get('rebarTotalKg');
    const computedRebarKg =
      rebarImpact?.computedQty ?? boq.metrics.totalRebarKg;
    const activeRebarKg =
      quantityOverrides.rebarTotalKg ?? boq.metrics.totalRebarKg;

    const primaryTrussKey: MaterialKey =
      materials.roofTruss === 'bluegum_timber'
        ? 'bluegum_4x2_ft'
        : materials.roofTruss === 'light_gauge_steel'
        ? 'lgs_truss_m'
        : 'cypress_4x2_ft';
    const trussItem = rawByKey.get(primaryTrussKey);

    const wireNailsItem = rawByKey.get('wire_nails_kg');
    const roofingNailsItem = rawByKey.get('roofing_nails_kg');

    const roofImpact = impactByKey.get('roofingAreaSqm');
    const computedRoofArea =
      roofImpact?.computedQty ?? boq.metrics.roofSlopedAreaSqm;
    const activeRoofArea =
      quantityOverrides.roofingAreaSqm ?? boq.metrics.roofSlopedAreaSqm;

    const computedPaint = sumComputed(paintKeys);
    const activePaint = sumActive(paintKeys);

    const list: LabControlSpec[] = [
      {
        key: 'wallUnits',
        label: 'Walling Stones / Blocks / Bricks',
        subtitle: 'Foundation + superstructure masonry units',
        unit: 'pcs',
        computedQty: computedWallUnits,
        currentQty: quantityOverrides.wallUnits ?? activeWallUnits,
        step: 25,
      },
      {
        key: 'cementBags',
        label: 'Portland Cement (50kg Bags)',
        subtitle: 'Concrete, mortar, plaster & floor screed',
        unit: 'bags',
        computedQty: computedCement,
        currentQty: quantityOverrides.cementBags ?? activeCement,
        step: 5,
      },
      {
        key: 'sandTonnes',
        label: 'River & Plaster Sand',
        subtitle: 'Concrete fine aggregate, mortar & rendering',
        unit: 'tonnes',
        computedQty: computedSand,
        currentQty: quantityOverrides.sandTonnes ?? activeSand,
        step: 1,
      },
      {
        key: 'ballastTonnes',
        label: 'Crushed Ballast (½"–¾")',
        subtitle: 'Footings, ground slab, columns, beams & slabs',
        unit: 'tonnes',
        computedQty: computedBallast,
        currentQty: quantityOverrides.ballastTonnes ?? activeBallast,
        step: 1,
      },
      {
        key: 'water_1000l',
        label: 'Construction Water (1,000L Tanks)',
        subtitle: `Concrete mixing (w/c ${materials.waterCementRatio.toFixed(
          2
        )}) + curing & mortar`,
        unit: '×1000L',
        computedQty: computedWater,
        currentQty: quantityOverrides.water_1000l ?? activeWater,
        step: 1,
        extraNote: `≈ ${formatQty(
          (quantityOverrides.water_1000l ?? activeWater) * 1000,
          0
        )} Litres total`,
      },
      {
        key: 'rebarTotalKg',
        label: 'Structural Steel Rebar (D8–D16)',
        subtitle:
          rebarSummaryParts.length > 0
            ? rebarSummaryParts.join(' • ')
            : 'High-tensile BS 4449 reinforcement steel',
        unit: 'kg',
        computedQty: computedRebarKg,
        currentQty: activeRebarKg,
        step: 50,
      },
    ];

    if (trussItem && trussItem.computedQuantity > 0) {
      list.push({
        key: primaryTrussKey,
        label: trussItem.label,
        subtitle: 'Primary roof truss framing members',
        unit: trussItem.unit,
        computedQty: trussItem.computedQuantity,
        currentQty: quantityOverrides[primaryTrussKey] ?? trussItem.quantity,
        step: 10,
      });
    }

    if (wireNailsItem && wireNailsItem.computedQuantity > 0) {
      list.push({
        key: 'wire_nails_kg',
        label: 'Assorted Wire Nails (3"–5")',
        subtitle: 'Roof truss & formwork carpentry fixing',
        unit: 'kg',
        computedQty: wireNailsItem.computedQuantity,
        currentQty:
          quantityOverrides.wire_nails_kg ?? wireNailsItem.quantity,
        step: 1,
      });
    }

    if (roofingNailsItem && roofingNailsItem.computedQuantity > 0) {
      list.push({
        key: 'roofing_nails_kg',
        label: 'Roofing Nails & Rubber Washers',
        subtitle: 'Weatherproof mabati / tile fixing',
        unit: 'kg',
        computedQty: roofingNailsItem.computedQuantity,
        currentQty:
          quantityOverrides.roofing_nails_kg ?? roofingNailsItem.quantity,
        step: 1,
      });
    }

    if (computedRoofArea > 0) {
      list.push({
        key: 'roofingAreaSqm',
        label: 'Roof Covering Area (Sloped)',
        subtitle: 'Mabati sheets / Decra / concrete roof tiles',
        unit: 'm²',
        computedQty: computedRoofArea,
        currentQty: activeRoofArea,
        step: 2,
      });
    }

    list.push({
      key: 'paintLitres',
      label: 'Paint System Total (Primer + Coats)',
      subtitle: 'Undercoat, interior silk, exterior weatherguard & gloss',
      unit: 'L',
      computedQty: computedPaint,
      currentQty: quantityOverrides.paintLitres ?? activePaint,
      step: 5,
    });

    return list;
  }, [
    rawByKey,
    impactByKey,
    boq.metrics,
    materials.waterCementRatio,
    materials.roofTruss,
    quantityOverrides,
  ]);

  const totalOverrideCostDeltaKes = useMemo(() => {
    return boq.overrideImpacts.reduce((sum, imp) => sum + imp.deltaCostKes, 0);
  }, [boq.overrideImpacts]);

  return (
    <div className="space-y-3 pb-6">
      {/* Lab Header */}
      <div className="rounded-lg border border-orange-500/35 bg-gradient-to-br from-orange-950/35 via-[#1C1612] to-[#1A1613] p-2.5 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <FlaskConical className="h-3.5 w-3.5 text-orange-400" />
              <h3 className="text-xs font-semibold text-orange-200">
                Quantity Takeoff &amp; Override Lab
              </h3>
            </div>
            <p className="mt-0.5 text-[10.5px] text-[#C9BEB2]">
              Stress-test site quantities to see live KES cost deltas &amp;
              Kenya Building Code 2024 structural alerts.
            </p>
          </div>
          {overriddenQuantityCount > 0 && (
            <button
              type="button"
              onClick={resetQuantityOverrides}
              className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-500/45 bg-amber-500/15 px-2 py-1 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/25"
            >
              <RotateCcw className="h-3 w-3" />
              Reset ({overriddenQuantityCount})
            </button>
          )}
        </div>

        {/* Live Override Delta Summary */}
        <div className="flex items-center justify-between rounded bg-[#120F0D] px-2.5 py-1.5 border border-[#332A22] text-[11px]">
          <span className="text-[#8E8073]">Net Override Impact (KES):</span>
          <span
            className={`font-mono font-bold tabular-nums ${
              totalOverrideCostDeltaKes > 0
                ? 'text-rose-400'
                : totalOverrideCostDeltaKes < 0
                ? 'text-emerald-400'
                : 'text-[#C9BEB2]'
            }`}
          >
            {formatKesDelta(totalOverrideCostDeltaKes)}
          </span>
        </div>
      </div>

      {/* Active Engineering Alerts from Overrides */}
      {boq.overrideImpacts.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8E8073]">
            Engineering &amp; Cost Impact Alerts ({boq.overrideImpacts.length})
          </div>
          {boq.overrideImpacts.map((imp) => {
            const boxStyle =
              imp.severity === 'critical'
                ? 'border-rose-500/50 bg-rose-950/30 text-rose-200'
                : imp.severity === 'warning'
                ? 'border-amber-500/50 bg-amber-950/30 text-amber-200'
                : 'border-orange-500/45 bg-orange-950/25 text-orange-200';
            const Icon =
              imp.severity === 'critical'
                ? AlertOctagon
                : imp.severity === 'warning'
                ? AlertTriangle
                : Info;

            return (
              <div
                key={imp.key}
                className={`rounded-md border p-2 text-[11px] space-y-1 ${boxStyle}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    {imp.label}
                  </span>
                  <span className="font-mono font-bold tabular-nums">
                    {formatKesDelta(imp.deltaCostKes)}
                  </span>
                </div>
                <p className="text-[10.5px] opacity-90 leading-snug">
                  {imp.engineeringNote}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Core Quantity Controls */}
      <div className="space-y-2">
        {coreControls.map((ctrl) => {
          const isOverridden = quantityOverrides[ctrl.key] !== undefined;
          const impact = impactByKey.get(ctrl.key);
          const sliderMax = Math.max(
            ctrl.step * 4,
            Math.ceil(ctrl.computedQty * 2.0)
          );

          return (
            <div
              key={ctrl.key}
              className={`rounded-lg border p-2.5 space-y-2 transition-colors ${
                isOverridden
                  ? impact?.severity === 'critical'
                    ? 'border-rose-500/50 bg-rose-950/20'
                    : impact?.severity === 'warning'
                    ? 'border-amber-500/50 bg-amber-950/20'
                    : 'border-orange-500/50 bg-orange-950/20'
                  : 'border-[#332A22] bg-[#1A1613]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-[#FAF6F0] leading-tight">
                      {ctrl.label}
                    </span>
                    {isOverridden && (
                      <span className="rounded bg-amber-500/20 px-1 text-[9px] font-bold uppercase text-amber-300">
                        Manual
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-[#8E8073] leading-snug">
                    {ctrl.subtitle}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <input
                    type="number"
                    min={0}
                    step={ctrl.step}
                    aria-label={`${ctrl.label} quantity`}
                    value={Math.round(ctrl.currentQty * 10) / 10}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') {
                        setQuantityOverride(ctrl.key, undefined);
                        return;
                      }
                      const parsed = parseFloat(raw);
                      if (Number.isFinite(parsed)) {
                        setQuantityOverride(ctrl.key, parsed);
                      }
                    }}
                    className={`h-7 w-20 rounded border px-1.5 text-right font-mono text-xs font-semibold tabular-nums focus:outline-none ${
                      isOverridden
                        ? 'border-amber-500/70 bg-[#120F0D] text-amber-200'
                        : 'border-[#3B3026] bg-[#120F0D] text-amber-300 focus:border-orange-500'
                    }`}
                  />
                  <span className="w-10 text-[10px] text-[#8E8073] truncate">
                    {ctrl.unit}
                  </span>
                  {isOverridden && (
                    <button
                      type="button"
                      onClick={() => setQuantityOverride(ctrl.key, undefined)}
                      className="flex h-7 w-6 items-center justify-center rounded border border-[#3B3026] bg-[#1A1613] text-[#8E8073] hover:text-amber-300"
                      title="Reset to engineered takeoff quantity"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>

              <input
                type="range"
                min={0}
                max={sliderMax}
                step={ctrl.step}
                value={Math.min(sliderMax, ctrl.currentQty)}
                onChange={(e) =>
                  setQuantityOverride(ctrl.key, parseFloat(e.target.value))
                }
                className="h-1.5 w-full cursor-pointer accent-orange-500"
              />

              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-[#8E8073]">
                  Engineered:{' '}
                  <span className="font-mono text-[#FAF6F0]">
                    {formatQty(ctrl.computedQty)} {ctrl.unit}
                  </span>
                  {ctrl.extraNote && (
                    <span className="ml-1.5 text-amber-300/90">
                      ({ctrl.extraNote})
                    </span>
                  )}
                </span>
                {impact ? (
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      impact.deltaCostKes > 0
                        ? 'text-rose-400'
                        : impact.deltaCostKes < 0
                        ? 'text-emerald-400'
                        : 'text-[#8E8073]'
                    }`}
                  >
                    {impact.deltaPct >= 0 ? '+' : ''}
                    {impact.deltaPct.toFixed(0)}% •{' '}
                    {formatKesDelta(impact.deltaCostKes)}
                  </span>
                ) : (
                  <span className="text-[10px] text-emerald-400/85">
                    Synced with BIM
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Expandable Individual Raw Material Overrides */}
      <div className="rounded-lg border border-[#332A22] bg-[#1A1613] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowAllRawItems((v) => !v)}
          className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-[#C9BEB2] hover:bg-[#241E19]"
        >
          <span>
            Individual Material Overrides ({boq.rawMaterials.length} items)
          </span>
          {showAllRawItems ? (
            <ChevronDown className="h-4 w-4 text-[#8E8073]" />
          ) : (
            <ChevronRight className="h-4 w-4 text-[#8E8073]" />
          )}
        </button>

        {showAllRawItems && (
          <div className="divide-y divide-[#2B231C] border-t border-[#332A22] max-h-72 overflow-y-auto">
            {boq.rawMaterials.map((rm) => {
              const directOverride = quantityOverrides[rm.materialKey];
              const isDirect = directOverride !== undefined;
              return (
                <div
                  key={rm.materialKey}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-[#FAF6F0]">
                      {rm.label}
                    </div>
                    <div className="text-[10px] text-[#8E8073]">
                      Calc: {formatQty(rm.computedQuantity)} {rm.unit} •{' '}
                      {formatKes(rm.totalKes)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={Math.round(rm.quantity * 10) / 10}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '') {
                          setQuantityOverride(rm.materialKey, undefined);
                          return;
                        }
                        const parsed = parseFloat(raw);
                        if (Number.isFinite(parsed)) {
                          setQuantityOverride(rm.materialKey, parsed);
                        }
                      }}
                      className={`h-6 w-16 rounded border px-1.5 text-right font-mono text-[11px] tabular-nums focus:outline-none ${
                        isDirect || rm.isOverridden
                          ? 'border-amber-500/70 bg-[#120F0D] text-amber-200'
                          : 'border-[#3B3026] bg-[#120F0D] text-[#FAF6F0]'
                      }`}
                    />
                    <span className="w-10 text-[10px] text-[#8E8073] truncate">
                      {rm.unit}
                    </span>
                    {isDirect && (
                      <button
                        type="button"
                        onClick={() =>
                          setQuantityOverride(rm.materialKey, undefined)
                        }
                        className="text-[#8E8073] hover:text-amber-300"
                        title="Reset material override"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
