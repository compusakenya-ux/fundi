import React, { useMemo, useState } from 'react';
import { Filter, RotateCcw, Search, Tag, X } from 'lucide-react';
import type {
  MaterialCategory,
  MaterialKey,
  RawMaterialSummaryItem,
} from '../types/building';
import { REGION_MULTIPLIERS, getEffectiveUnitRateKes } from '../engine';
import { useEstimator } from '../state/useEstimatorStore';
import {
  MATERIAL_CATEGORY_LABELS,
  MATERIAL_CATEGORY_ORDER,
  formatKes,
  formatQty,
} from '../state/formatters';

export const PriceSheetPanel: React.FC = () => {
  const {
    priceMap,
    region,
    boq,
    overriddenPriceCount,
    setMaterialPrice,
    resetAllPrices,
  } = useEstimator();

  const [searchQuery, setSearchQuery] = useState('');
  const [onlyUsedInHouse, setOnlyUsedInHouse] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<
    MaterialCategory | 'all'
  >('all');

  const regionInfo = REGION_MULTIPLIERS[region];

  const activeMaterialLookup = useMemo(() => {
    const map = new Map<MaterialKey, RawMaterialSummaryItem>();
    for (const rm of boq.rawMaterials) {
      map.set(rm.materialKey, rm);
    }
    return map;
  }, [boq.rawMaterials]);

  const allItems = useMemo(() => {
    const keys = Object.keys(priceMap) as MaterialKey[];
    return keys.map((key) => {
      const item = priceMap[key];
      const activeUsage = activeMaterialLookup.get(key);
      const baselineRegionalRate = Math.round(
        item.basePriceKes * regionInfo.multiplier
      );
      const effectiveRate = getEffectiveUnitRateKes(item, regionInfo.multiplier);
      return {
        item,
        activeUsage,
        isUsed: Boolean(activeUsage && activeUsage.quantity > 0),
        baselineRegionalRate,
        effectiveRate,
      };
    });
  }, [priceMap, activeMaterialLookup, regionInfo.multiplier]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems
      .filter((entry) => {
        if (onlyUsedInHouse && !entry.isUsed) return false;
        if (
          selectedCategory !== 'all' &&
          entry.item.category !== selectedCategory
        ) {
          return false;
        }
        if (!q) return true;
        return (
          entry.item.label.toLowerCase().includes(q) ||
          entry.item.unit.toLowerCase().includes(q) ||
          (entry.item.spec?.toLowerCase().includes(q) ?? false) ||
          MATERIAL_CATEGORY_LABELS[entry.item.category]
            .toLowerCase()
            .includes(q)
        );
      })
      .sort((a, b) => {
        if (a.isUsed !== b.isUsed) return a.isUsed ? -1 : 1;
        const aCost = a.activeUsage?.totalKes ?? 0;
        const bCost = b.activeUsage?.totalKes ?? 0;
        if (bCost !== aCost) return bCost - aCost;
        return a.item.label.localeCompare(b.item.label);
      });
  }, [allItems, onlyUsedInHouse, selectedCategory, searchQuery]);

  const usedCount = useMemo(
    () => allItems.filter((e) => e.isUsed).length,
    [allItems]
  );

  return (
    <div className="space-y-3 pb-6">
      {/* Header Banner */}
      <div className="rounded-lg border border-orange-500/35 bg-gradient-to-br from-orange-950/35 via-[#1C1612] to-[#1A1613] p-2.5 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <Tag className="h-3.5 w-3.5 text-orange-400" />
              <h3 className="text-xs font-semibold text-orange-200">
                Adjustable Material Prices (KES)
              </h3>
            </div>
            <p className="mt-0.5 text-[10.5px] text-[#C9BEB2]">
              Type your local Kenyan hardware store prices — BoQ recalculates
              instantly. Region:{' '}
              <span className="font-semibold text-[#FAF6F0]">
                {regionInfo.label}
              </span>
              .
            </p>
          </div>
          {overriddenPriceCount > 0 && (
            <button
              type="button"
              onClick={resetAllPrices}
              className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-500/45 bg-amber-500/15 px-2 py-1 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/25"
              title="Reset all edited prices back to Nairobi/Regional baseline"
            >
              <RotateCcw className="h-3 w-3" />
              Reset ({overriddenPriceCount})
            </button>
          )}
        </div>

        {/* Toggle: Used in Current House vs All 59 Materials */}
        <div className="grid grid-cols-2 gap-1 rounded-md bg-[#120F0D] p-0.5 border border-[#332A22]">
          <button
            type="button"
            onClick={() => setOnlyUsedInHouse(true)}
            className={`rounded py-1 text-[11px] font-semibold transition-all ${
              onlyUsedInHouse
                ? 'bg-gradient-to-r from-[#F46B1E] to-[#FF9F2E] text-[#140E0A]'
                : 'text-[#8E8073] hover:text-[#FAF6F0]'
            }`}
          >
            Used in House ({usedCount})
          </button>
          <button
            type="button"
            onClick={() => setOnlyUsedInHouse(false)}
            className={`rounded py-1 text-[11px] font-semibold transition-all ${
              !onlyUsedInHouse
                ? 'bg-gradient-to-r from-[#F46B1E] to-[#FF9F2E] text-[#140E0A]'
                : 'text-[#8E8073] hover:text-[#FAF6F0]'
            }`}
          >
            All {allItems.length} Materials
          </button>
        </div>
      </div>

      {/* Search + Category Filter */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#8E8073]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search cement, sand, Ndarugo stone, mabati..."
            className="h-8 w-full rounded-md border border-[#3B3026] bg-[#120F0D] pl-8 pr-7 text-xs text-[#FAF6F0] placeholder:text-[#8E8073] focus:border-orange-500 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-2 text-[#8E8073] hover:text-[#FAF6F0]"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          <Filter className="h-3 w-3 shrink-0 text-[#8E8073] mr-0.5" />
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors ${
              selectedCategory === 'all'
                ? 'bg-orange-500/20 text-orange-200 border border-orange-500/50'
                : 'bg-[#1A1613] text-[#8E8073] border border-[#332A22] hover:text-[#FAF6F0]'
            }`}
          >
            All
          </button>
          {MATERIAL_CATEGORY_ORDER.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  active
                    ? 'bg-orange-500/20 text-orange-200 border border-orange-500/50'
                    : 'bg-[#1A1613] text-[#8E8073] border border-[#332A22] hover:text-[#FAF6F0]'
                }`}
              >
                {MATERIAL_CATEGORY_LABELS[cat].split(',')[0]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Material Price List */}
      <div className="space-y-2">
        {filteredItems.length === 0 ? (
          <div className="rounded-lg border border-[#332A22] bg-[#1A1613] p-4 text-center text-xs text-[#8E8073]">
            No materials match your search filter.
          </div>
        ) : (
          filteredItems.map(
            ({
              item,
              activeUsage,
              isUsed,
              baselineRegionalRate,
              effectiveRate,
            }) => {
              const isOverridden = item.overridePriceKes !== undefined;
              const diffPct =
                baselineRegionalRate > 0
                  ? Math.round(
                      ((effectiveRate - baselineRegionalRate) /
                        baselineRegionalRate) *
                        100
                    )
                  : 0;

              return (
                <div
                  key={item.key}
                  className={`rounded-lg border p-2.5 transition-colors ${
                    isOverridden
                      ? 'border-amber-500/50 bg-amber-950/20'
                      : isUsed
                      ? 'border-[#332A22] bg-[#1A1613] hover:border-[#46392E]'
                      : 'border-[#2A221B] bg-[#14110E] opacity-85'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold text-[#FAF6F0] leading-snug">
                          {item.label}
                        </span>
                        {isOverridden && (
                          <span className="rounded bg-amber-500/20 px-1 py-0.2 text-[9px] font-bold uppercase text-amber-300">
                            Edited
                          </span>
                        )}
                      </div>
                      {item.spec && (
                        <p className="text-[10px] text-[#8E8073] truncate">
                          {item.spec}
                        </p>
                      )}
                    </div>

                    {/* Editable KES Unit Price Input */}
                    <div className="flex items-center gap-1 shrink-0">
                      <div className="relative flex items-center">
                        <span className="pointer-events-none absolute left-2 text-[10px] font-semibold text-[#8E8073]">
                          KES
                        </span>
                        <input
                          type="number"
                          min={0}
                          step={item.basePriceKes >= 5000 ? 100 : 10}
                          aria-label={`${item.label} unit price in KES`}
                          value={effectiveRate}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw === '') {
                              setMaterialPrice(item.key, undefined);
                              return;
                            }
                            const parsed = parseFloat(raw);
                            if (Number.isFinite(parsed)) {
                              setMaterialPrice(item.key, parsed);
                            }
                          }}
                          className={`h-7 w-28 rounded border pl-9 pr-2 text-right font-mono text-xs font-semibold tabular-nums focus:outline-none ${
                            isOverridden
                              ? 'border-amber-500/70 bg-[#120F0D] text-amber-200 focus:border-amber-400'
                              : 'border-[#3B3026] bg-[#120F0D] text-amber-300 focus:border-orange-500'
                          }`}
                        />
                      </div>
                      {isOverridden && (
                        <button
                          type="button"
                          onClick={() => setMaterialPrice(item.key, undefined)}
                          className="flex h-7 w-6 items-center justify-center rounded border border-[#3B3026] bg-[#1A1613] text-[#8E8073] hover:border-amber-500/50 hover:text-amber-300"
                          title="Reset to regional baseline rate"
                        >
                          <RotateCcw className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Bottom metadata row: Qty, Baseline Comparison, Line Total */}
                  <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#2E261F] pt-1.5 text-[10.5px]">
                    <div className="flex items-center gap-2 text-[#8E8073]">
                      <span className="font-mono text-[#C9BEB2]">
                        per {item.unit}
                      </span>
                      <span>•</span>
                      <span>
                        Base:{' '}
                        <span className="font-mono text-[#C9BEB2]">
                          {formatKes(baselineRegionalRate)}
                        </span>
                        {isOverridden && diffPct !== 0 && (
                          <span
                            className={`ml-1 font-mono font-semibold ${
                              diffPct > 0 ? 'text-rose-400' : 'text-emerald-400'
                            }`}
                          >
                            ({diffPct > 0 ? '+' : ''}
                            {diffPct}%)
                          </span>
                        )}
                      </span>
                    </div>

                    {isUsed && activeUsage ? (
                      <div className="text-right font-mono tabular-nums">
                        <span className="text-[#8E8073] mr-1.5">
                          {formatQty(activeUsage.quantity)} {activeUsage.unit} =
                        </span>
                        <span className="font-semibold text-[#FAF6F0]">
                          {formatKes(activeUsage.totalKes)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-[10px] italic text-[#8E8073]">
                        Not in active spec
                      </span>
                    )}
                  </div>
                </div>
              );
            }
          )
        )}
      </div>
    </div>
  );
};
