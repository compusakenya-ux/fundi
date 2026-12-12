import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Box,
  CheckCircle2,
  Columns2,
  Download,
  FileSpreadsheet,
  Globe,
  MapPin,
  Monitor,
  Printer,
  ShieldAlert,
  SquareDashedBottom,
} from 'lucide-react';
import type { RegionId, ViewMode } from '../types/building';
import { REGION_MULTIPLIERS, exportBoQToCsv } from '../engine';
import { useEstimator } from '../state/useEstimatorStore';
import { formatArea, formatKes } from '../state/formatters';

declare global {
  interface Window {
    fundiSenaDesktop?: {
      isDesktop?: boolean;
      platform?: string;
    };
  }
}

export interface TopBarProps {
  onOpenComplianceTab: () => void;
  onOpenCompareTab: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  onOpenComplianceTab,
  onOpenCompareTab,
}) => {
  const {
    activePresetId,
    projectName,
    presets,
    region,
    viewMode,
    boq,
    savedScenarios,
    selectPreset,
    setRegion,
    setViewMode,
    saveScenario,
  } = useEstimator();

  const [showSavePopover, setShowSavePopover] = useState(false);
  const [snapshotName, setSnapshotName] = useState('');
  const [savedFeedback, setSavedFeedback] = useState(false);

  const isOfflineDesktop = Boolean(
    typeof window !== 'undefined' && window.fundiSenaDesktop?.isDesktop
  );

  const complianceSummary = useMemo(() => {
    let pass = 0;
    let warning = 0;
    let fail = 0;
    for (const check of boq.complianceChecks) {
      if (check.status === 'fail') fail += 1;
      else if (check.status === 'warning') warning += 1;
      else pass += 1;
    }
    return { pass, warning, fail, total: boq.complianceChecks.length };
  }, [boq.complianceChecks]);

  const handleExportCsv = () => {
    const csv = exportBoQToCsv(boq, projectName);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    a.href = url;
    a.download = `fundi-sena-boq-${safeName || 'project'}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSaveSnapshot = (e: React.FormEvent) => {
    e.preventDefault();
    const label =
      snapshotName.trim() ||
      `${projectName} (${REGION_MULTIPLIERS[region].label})`;
    saveScenario(label);
    setSnapshotName('');
    setShowSavePopover(false);
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 2000);
    onOpenCompareTab();
  };

  const viewModes: { id: ViewMode; label: string; icon: React.ReactNode }[] = [
    { id: '3d', label: '3D View', icon: <Box className="w-3.5 h-3.5" /> },
    {
      id: 'split',
      label: 'Split 2D+3D',
      icon: <Columns2 className="w-3.5 h-3.5" />,
    },
    {
      id: '2d',
      label: '2D CAD',
      icon: <SquareDashedBottom className="w-3.5 h-3.5" />,
    },
  ];

  const badgeClasses =
    complianceSummary.fail > 0
      ? 'bg-rose-500/15 border-rose-500/50 text-rose-300 hover:bg-rose-500/25'
      : complianceSummary.warning > 0
      ? 'bg-amber-500/15 border-amber-500/50 text-amber-300 hover:bg-amber-500/25'
      : 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/25';

  return (
    <header className="no-print sena-header-glow relative z-30 flex flex-wrap items-center justify-between gap-2 border-b border-[#332A22] px-3 py-2 backdrop-blur">
      {/* Left: Sena Logo + Brand + Preset + View Mode */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2.5 pr-3 border-r border-[#332A22]">
          <img
            src="./sena-logo.png"
            alt="Fundi-Sena"
            className="h-9 w-9 rounded-xl shadow-md shadow-orange-950/60 ring-1 ring-orange-400/40 object-cover shrink-0 bg-[#1A1613]"
          />
          <div className="leading-tight">
            <div className="flex items-center gap-1.5">
              <span className="text-[15px] font-bold tracking-tight bg-gradient-to-r from-[#FFBA66] via-[#FAF6F0] to-[#FF9F2E] bg-clip-text text-transparent">
                Fundi-Sena
              </span>
              <span className="rounded bg-orange-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-orange-300 border border-orange-500/35">
                KES
              </span>
              <span className="hidden 2xl:inline-flex items-center gap-1 rounded bg-[#221D18] px-1.5 py-0.5 text-[9.5px] font-medium text-[#C9BEB2] border border-[#3B3026]">
                {isOfflineDesktop ? (
                  <>
                    <Monitor className="h-2.5 w-2.5 text-amber-400" />
                    Offline Desktop
                  </>
                ) : (
                  <>
                    <Globe className="h-2.5 w-2.5 text-orange-400" />
                    Web Studio
                  </>
                )}
              </span>
            </div>
            <p className="text-[10px] text-[#8E8073]">
              Kenya 2024 NCA • 2D/3D BIM &amp; Materials BoQ
            </p>
          </div>
        </div>

        {/* House Preset Selector */}
        <div className="flex items-center gap-1.5">
          <label
            htmlFor="preset-select"
            className="hidden xl:inline text-[11px] font-medium text-[#8E8073]"
          >
            Preset:
          </label>
          <select
            id="preset-select"
            value={activePresetId}
            onChange={(e) => selectPreset(e.target.value)}
            className="h-8 max-w-[215px] rounded-md border border-[#3B3026] bg-[#1A1613] px-2.5 text-xs font-medium text-[#FAF6F0] focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500/60"
            title="Select a Kenyan Residential House Preset"
          >
            {presets.map((preset) => (
              <option
                key={preset.id}
                value={preset.id}
                className="bg-[#1A1613] text-[#FAF6F0]"
              >
                {preset.name}
              </option>
            ))}
          </select>
        </div>

        {/* View Mode Segmented Control */}
        <div
          className="inline-flex items-center rounded-md border border-[#332A22] bg-[#1A1613] p-0.5"
          role="group"
          aria-label="Workspace view mode"
        >
          {viewModes.map((m) => {
            const active = viewMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id)}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-all ${
                  active
                    ? 'bg-gradient-to-r from-[#F46B1E] to-[#FF9F2E] text-[#140E0A] shadow-sm shadow-orange-950/50 font-semibold'
                    : 'text-[#C9BEB2] hover:text-[#FAF6F0] hover:bg-[#26201A]'
                }`}
              >
                {m.icon}
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        {/* Region Dropdown */}
        <div className="flex items-center gap-1 rounded-md border border-[#3B3026] bg-[#1A1613] px-2 h-8">
          <MapPin className="h-3.5 w-3.5 text-orange-400 shrink-0" />
          <select
            aria-label="Kenya Region"
            value={region}
            onChange={(e) => setRegion(e.target.value as RegionId)}
            className="bg-transparent text-xs font-medium text-[#FAF6F0] focus:outline-none pr-1"
            title="Regional logistics & supply index"
          >
            {(Object.keys(REGION_MULTIPLIERS) as RegionId[]).map((regKey) => {
              const info = REGION_MULTIPLIERS[regKey];
              const pct = Math.round((info.multiplier - 1) * 100);
              return (
                <option
                  key={regKey}
                  value={regKey}
                  className="bg-[#1A1613] text-[#FAF6F0]"
                >
                  {info.label}
                  {pct > 0 ? ` (+${pct}%)` : ' (Base)'}
                </option>
              );
            })}
          </select>
        </div>
      </div>

      {/* Right: Live KPI Readouts + NCA Badge + Actions */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Live KPI Strip */}
        <div className="flex items-center gap-3 rounded-lg border border-[#332A22] bg-[#1A1613]/95 px-3 py-1 shadow-inner">
          <div className="leading-tight">
            <div className="text-[9px] font-semibold uppercase tracking-wider text-orange-400">
              Materials Only • KES
            </div>
            <div className="font-mono text-sm font-bold text-[#FAF6F0] tabular-nums">
              {formatKes(boq.grandTotalMaterialsKes)}
            </div>
          </div>

          <div className="h-6 w-px bg-[#332A22]" />

          <div className="hidden sm:block leading-tight">
            <div className="text-[9px] font-medium uppercase tracking-wider text-[#8E8073]">
              Cost / m²
            </div>
            <div className="font-mono text-xs font-semibold text-amber-300 tabular-nums">
              {formatKes(boq.costPerSqmKes)}
              <span className="text-[10px] text-[#8E8073]">/m²</span>
            </div>
          </div>

          <div className="hidden md:block h-6 w-px bg-[#332A22]" />

          <div className="hidden md:block leading-tight">
            <div className="text-[9px] font-medium uppercase tracking-wider text-[#8E8073]">
              GFA
            </div>
            <div className="font-mono text-xs font-semibold text-[#FAF6F0] tabular-nums">
              {formatArea(boq.grossFloorAreaSqm)}
            </div>
          </div>
        </div>

        {/* NCA 2024 Compliance Badge */}
        <button
          type="button"
          onClick={onOpenComplianceTab}
          className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-colors ${badgeClasses}`}
          title="Open Kenya National Building Code 2024 Compliance Audit"
        >
          {complianceSummary.fail > 0 ? (
            <ShieldAlert className="h-3.5 w-3.5" />
          ) : complianceSummary.warning > 0 ? (
            <AlertTriangle className="h-3.5 w-3.5" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" />
          )}
          <span className="hidden lg:inline">NCA 2024:</span>
          <span className="tabular-nums">
            {complianceSummary.fail > 0
              ? `${complianceSummary.fail} Fail`
              : complianceSummary.warning > 0
              ? `${complianceSummary.warning} Warn`
              : `${complianceSummary.pass}/${complianceSummary.total} Pass`}
          </span>
        </button>

        {/* Action Buttons */}
        <div className="relative flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#3B3026] bg-[#1A1613] px-2.5 text-xs font-medium text-[#FAF6F0] hover:border-emerald-500/60 hover:bg-[#241E19] hover:text-emerald-300 transition-colors"
            title="Export Fundi-Sena IQSK SMM Bill of Quantities to CSV"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
            <span className="hidden sm:inline">CSV BoQ</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSavePopover((v) => !v)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#3B3026] bg-[#1A1613] px-2.5 text-xs font-medium text-[#FAF6F0] hover:border-orange-500/60 hover:bg-[#241E19] hover:text-orange-300 transition-colors"
            title="Save Scenario Snapshot for Side-by-Side Comparison"
          >
            <BookmarkPlus className="h-3.5 w-3.5 text-orange-400" />
            <span className="hidden sm:inline">
              {savedFeedback ? 'Saved!' : 'Compare'}
            </span>
            {savedScenarios.length > 0 && (
              <span className="rounded-full bg-orange-500/20 px-1.5 text-[10px] font-semibold text-orange-300 tabular-nums">
                {savedScenarios.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#3B3026] bg-[#1A1613] px-2.5 text-xs font-medium text-[#FAF6F0] hover:border-amber-500/60 hover:bg-[#241E19] hover:text-amber-300 transition-colors"
            title="Print Printable A4 Fundi-Sena BoQ Report (PDF)"
          >
            <Printer className="h-3.5 w-3.5 text-amber-400" />
            <span className="hidden xl:inline">Print PDF</span>
          </button>

          {showSavePopover && (
            <div className="absolute right-0 top-10 z-50 w-72 rounded-lg border border-[#46392E] bg-[#1A1613] p-3 shadow-2xl shadow-black/70">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-[#FAF6F0]">
                  Save Cost Scenario
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowSavePopover(false);
                    onOpenCompareTab();
                  }}
                  className="text-[11px] font-medium text-orange-400 hover:underline"
                >
                  View Saved ({savedScenarios.length})
                </button>
              </div>
              <form onSubmit={handleSaveSnapshot} className="space-y-2">
                <input
                  type="text"
                  value={snapshotName}
                  onChange={(e) => setSnapshotName(e.target.value)}
                  placeholder="e.g. Ndarugo Stone + Box Mabati"
                  className="w-full rounded border border-[#3B3026] bg-[#120F0D] px-2.5 py-1.5 text-xs text-[#FAF6F0] placeholder:text-[#8E8073] focus:border-orange-500 focus:outline-none"
                  autoFocus
                />
                <div className="flex items-center justify-between text-[11px] text-[#C9BEB2]">
                  <span>Current Materials Total:</span>
                  <span className="font-mono font-semibold text-amber-300">
                    {formatKes(boq.grandTotalMaterialsKes)}
                  </span>
                </div>
                <div className="flex justify-end gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowSavePopover(false)}
                    className="rounded px-2.5 py-1 text-xs text-[#8E8073] hover:text-[#FAF6F0]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded bg-gradient-to-r from-[#F46B1E] to-[#FF9F2E] px-3 py-1 text-xs font-semibold text-[#140E0A] hover:brightness-110"
                  >
                    <Download className="h-3 w-3" />
                    Save Snapshot
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
