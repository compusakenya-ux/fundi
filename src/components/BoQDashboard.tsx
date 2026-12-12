import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Download,
  FileJson,
  FileSpreadsheet,
  GitCompare,
  Maximize2,
  Minimize2,
  PackageCheck,
  Printer,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { BoQSectionId } from '../types/building';
import { REGION_MULTIPLIERS, SOIL_PROFILES, exportBoQToCsv } from '../engine';
import { useEstimator } from '../state/useEstimatorStore';
import {
  MATERIAL_CATEGORY_LABELS,
  formatArea,
  formatKes,
  formatKesCompact,
  formatKesDelta,
  formatQty,
} from '../state/formatters';

export type BoQTabId = 'elemental' | 'materials' | 'compliance' | 'compare';
export type DrawerSize = 'collapsed' | 'half' | 'expanded';

export interface BoQDashboardProps {
  activeTab: BoQTabId;
  onTabChange: (tab: BoQTabId) => void;
  drawerSize: DrawerSize;
  onDrawerSizeChange: (size: DrawerSize) => void;
}

const SECTION_COLORS = [
  '#ea580c', // A. Substructure — Burnt Copper
  '#f97316', // B. Superstructure — Sena Tangerine
  '#f59e0b', // C. Walling — Harvest Gold
  '#dc2626', // D. Roofing — Warm Terracotta
  '#b45309', // E. Openings — Bronze
  '#10b981', // F. Finishes — Savanna Jade
  '#d97706', // G. MEP — Sandstone
];

const SECTION_SHORT_LABELS: Record<BoQSectionId, string> = {
  substructure: 'A. Substructure',
  superstructure: 'B. Superstructure',
  walling: 'C. Walling',
  roofing: 'D. Roofing',
  openings: 'E. Openings',
  finishes_paint: 'F. Finishes',
  mep_materials: 'G. MEP',
};

export const BoQDashboard: React.FC<BoQDashboardProps> = ({
  activeTab,
  onTabChange,
  drawerSize,
  onDrawerSizeChange,
}) => {
  const {
    projectName,
    dimensions,
    materials,
    region,
    boq,
    savedScenarios,
    saveScenario,
    loadScenario,
    deleteScenario,
    exportProjectJson,
    importProjectJson,
  } = useEstimator();

  const [expandedSections, setExpandedSections] = useState<
    Record<string, boolean>
  >({
    substructure: true,
    walling: true,
  });
  const [materialSearch, setMaterialSearch] = useState('');
  const [newScenarioName, setNewScenarioName] = useState('');
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const toggleSection = (id: string) => {
    setExpandedSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const chartData = useMemo(
    () =>
      boq.sections.map((sec, idx) => ({
        id: sec.id,
        code: sec.code,
        name: sec.title,
        shortName: SECTION_SHORT_LABELS[sec.id] ?? `${sec.code}. ${sec.title}`,
        subtotalKes: Math.max(0, Math.round(sec.subtotalKes)),
        sharePct: sec.shareOfTotalPct,
        color: SECTION_COLORS[idx % SECTION_COLORS.length],
      })),
    [boq.sections]
  );

  const complianceCounts = useMemo(() => {
    let pass = 0;
    let warning = 0;
    let fail = 0;
    for (const c of boq.complianceChecks) {
      if (c.status === 'fail') fail += 1;
      else if (c.status === 'warning') warning += 1;
      else pass += 1;
    }
    return { pass, warning, fail };
  }, [boq.complianceChecks]);

  const filteredRawMaterials = useMemo(() => {
    const q = materialSearch.trim().toLowerCase();
    if (!q) return boq.rawMaterials;
    return boq.rawMaterials.filter(
      (rm) =>
        rm.label.toLowerCase().includes(q) ||
        MATERIAL_CATEGORY_LABELS[rm.category].toLowerCase().includes(q) ||
        (rm.usageBreakdown?.toLowerCase().includes(q) ?? false)
    );
  }, [boq.rawMaterials, materialSearch]);

  const handleDownloadCsv = () => {
    const csv = exportBoQToCsv(boq, projectName);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fundi-sena-boq-${projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const json = exportProjectJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fundi-sena-project-${projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = importProjectJson(String(reader.result ?? ''));
      setImportMessage(
        result.ok
          ? `Imported "${file.name}" successfully.`
          : result.error ?? 'Failed to import JSON.'
      );
      setTimeout(() => setImportMessage(null), 4000);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCreateScenario = (e: React.FormEvent) => {
    e.preventDefault();
    const name =
      newScenarioName.trim() ||
      `${projectName} • ${materials.wallMaterial.replace(/_/g, ' ')}`;
    saveScenario(name);
    setNewScenarioName('');
  };

  const heightClass =
    drawerSize === 'collapsed'
      ? 'h-[44px]'
      : drawerSize === 'half'
      ? 'h-[42vh]'
      : 'h-[76vh]';

  const tabs: {
    id: BoQTabId;
    label: string;
    icon: React.ReactNode;
    badge?: React.ReactNode;
  }[] = [
    {
      id: 'elemental',
      label: 'Elemental BoQ',
      icon: <BarChart3 className="h-3.5 w-3.5" />,
    },
    {
      id: 'materials',
      label: 'Materials',
      icon: <PackageCheck className="h-3.5 w-3.5" />,
      badge: (
        <span className="rounded bg-[#26201A] px-1.5 py-0.2 text-[10px] text-[#C9BEB2] tabular-nums">
          {boq.rawMaterials.length}
        </span>
      ),
    },
    {
      id: 'compliance',
      label: 'Kenya Code 2024',
      icon: <ShieldCheck className="h-3.5 w-3.5" />,
      badge: (
        <span
          className={`rounded px-1.5 py-0.2 text-[10px] font-semibold tabular-nums ${
            complianceCounts.fail > 0
              ? 'bg-rose-500/20 text-rose-300'
              : complianceCounts.warning > 0
              ? 'bg-amber-500/20 text-amber-300'
              : 'bg-emerald-500/20 text-emerald-300'
          }`}
        >
          {complianceCounts.fail > 0
            ? `${complianceCounts.fail} Fail`
            : complianceCounts.warning > 0
            ? `${complianceCounts.warning} Warn`
            : `${complianceCounts.pass} Pass`}
        </span>
      ),
    },
    {
      id: 'compare',
      label: 'Compare',
      icon: <GitCompare className="h-3.5 w-3.5" />,
      badge:
        savedScenarios.length > 0 ? (
          <span className="rounded bg-orange-500/20 px-1.5 py-0.2 text-[10px] text-orange-300 tabular-nums">
            {savedScenarios.length}
          </span>
        ) : undefined,
    },
  ];

  return (
    <>
      {/* Interactive Bottom Drawer (Screen Only) */}
      <section
        className={`no-print flex flex-col border-t border-[#332A22] bg-[#14110E]/95 backdrop-blur transition-all duration-200 ${heightClass}`}
      >
        {/* Drawer Top Bar */}
        <div className="flex h-[44px] shrink-0 items-center justify-between gap-2 border-b border-[#332A22] px-3">
          <div className="flex items-center gap-1 min-w-0 overflow-x-auto">
            {tabs.map((tab) => {
              const active = activeTab === tab.id && drawerSize !== 'collapsed';
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    onTabChange(tab.id);
                    if (drawerSize === 'collapsed') {
                      onDrawerSizeChange('half');
                    }
                  }}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#26201A] text-orange-200 border border-orange-500/45'
                      : 'text-[#8E8073] hover:bg-[#1E1915] hover:text-[#FAF6F0]'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {tab.badge}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {drawerSize === 'collapsed' ? (
              <>
                <button
                  type="button"
                  onClick={() => onDrawerSizeChange('half')}
                  className="inline-flex items-center gap-1 rounded-md border border-[#3B3026] bg-[#1A1613] px-2.5 py-1 text-[11px] font-medium text-[#FAF6F0] hover:border-orange-500/60 hover:bg-[#241E19] transition-colors"
                  title="Open BoQ Dashboard (Half Height)"
                >
                  <ChevronUp className="h-3.5 w-3.5 text-orange-400" />
                  <span>Open BoQ</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDrawerSizeChange('expanded')}
                  className="inline-flex items-center gap-1 rounded-md border border-[#3B3026] bg-[#1A1613] px-2 py-1 text-[11px] font-medium text-[#C9BEB2] hover:border-[#46392E] hover:bg-[#241E19] hover:text-[#FAF6F0] transition-colors"
                  title="Open BoQ Dashboard in Full Height"
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>Full Height</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onDrawerSizeChange(
                      drawerSize === 'expanded' ? 'half' : 'expanded'
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-[#3B3026] bg-[#1A1613] px-2.5 py-1 text-[11px] font-medium text-[#FAF6F0] hover:border-orange-500/60 hover:bg-[#241E19] transition-colors"
                  title={
                    drawerSize === 'expanded'
                      ? 'Switch BoQ Drawer to Half Height'
                      : 'Expand BoQ Drawer to Full Height'
                  }
                >
                  {drawerSize === 'expanded' ? (
                    <>
                      <Minimize2 className="h-3 w-3 text-orange-400" />
                      <span>Half</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="h-3 w-3 text-orange-400" />
                      <span>Full Height</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onDrawerSizeChange('collapsed')}
                  className="inline-flex items-center gap-1 rounded-md border border-[#3B3026] bg-[#1A1613] px-2.5 py-1 text-[11px] font-medium text-[#C9BEB2] hover:border-[#46392E] hover:bg-[#241E19] hover:text-[#FAF6F0] transition-colors"
                  title="Minimize BoQ Drawer"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                  <span>Minimize</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Drawer Body */}
        {drawerSize !== 'collapsed' && (
          <div className="flex-1 overflow-y-auto p-3">
            {/* TAB 1: Elemental BoQ */}
            {activeTab === 'elemental' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Recharts Horizontal Bar Chart */}
                <div className="lg:col-span-5 min-w-0 rounded-lg border border-[#332A22] bg-[#1A1613] p-3 flex flex-col">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-semibold text-[#FAF6F0]">
                        Elemental Material Cost Distribution (KES)
                      </h4>
                      <p className="text-[10.5px] text-[#8E8073]">
                        IQSK SMM 7-element breakdown • Pure Materials Only
                      </p>
                    </div>
                    <span className="font-mono text-xs font-bold text-amber-300 tabular-nums shrink-0">
                      {formatKes(boq.grandTotalMaterialsKes)}
                    </span>
                  </div>

                  <div className="h-[240px] w-full min-w-0">
                    <ResponsiveContainer width="100%" height={240}>
                      <BarChart
                        data={chartData}
                        layout="vertical"
                        margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="#2B231C"
                          horizontal={false}
                        />
                        <XAxis
                          type="number"
                          domain={[0, 'dataMax']}
                          tickFormatter={(v) => formatKesCompact(Number(v))}
                          tick={{ fill: '#C9BEB2', fontSize: 10 }}
                          stroke="#3B3026"
                        />
                        <YAxis
                          type="category"
                          dataKey="shortName"
                          width={125}
                          interval={0}
                          tick={{ fill: '#FAF6F0', fontSize: 11 }}
                          stroke="#3B3026"
                        />
                        <Tooltip
                          cursor={{ fill: 'rgba(244, 107, 30, 0.1)' }}
                          contentStyle={{
                            backgroundColor: '#1A1613',
                            border: '1px solid #46392E',
                            borderRadius: '8px',
                            color: '#FAF6F0',
                            fontSize: '12px',
                          }}
                          labelStyle={{ color: '#FAF6F0', fontWeight: 600 }}
                          itemStyle={{ color: '#fb923c', fontWeight: 600 }}
                          formatter={(value, _name, item) => [
                            `${formatKes(Number(value))} (${(
                              item?.payload?.sharePct ?? 0
                            ).toFixed(1)}%)`,
                            item?.payload?.name ?? 'Materials',
                          ]}
                        />
                        <Bar
                          dataKey="subtotalKes"
                          fill="#f97316"
                          barSize={18}
                          radius={[0, 4, 4, 0]}
                          isAnimationActive={false}
                        >
                          {chartData.map((entry) => (
                            <Cell key={entry.id} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Expandable Elemental BoQ Accordion Tables */}
                <div className="lg:col-span-7 min-w-0 space-y-2">
                  {boq.sections.map((sec, idx) => {
                    const open = Boolean(expandedSections[sec.id]);
                    const accentColor =
                      SECTION_COLORS[idx % SECTION_COLORS.length];
                    return (
                      <div
                        key={sec.id}
                        className="rounded-lg border border-[#332A22] bg-[#1A1613] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSection(sec.id)}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[#241E19] transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {open ? (
                              <ChevronDown className="h-4 w-4 text-[#8E8073] shrink-0" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-[#8E8073] shrink-0" />
                            )}
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: accentColor }}
                            />
                            <span className="rounded bg-[#26201A] border border-[#3B3026] px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-200">
                              {sec.code}
                            </span>
                            <span className="truncate text-xs font-semibold text-[#FAF6F0]">
                              {sec.title}
                            </span>
                            <span className="hidden sm:inline text-[10px] text-[#8E8073]">
                              ({sec.items.length} items)
                            </span>
                          </div>
                          <div className="flex items-center gap-3 shrink-0 font-mono text-xs tabular-nums">
                            <span className="text-[11px] text-[#8E8073]">
                              {sec.shareOfTotalPct.toFixed(1)}%
                            </span>
                            <span className="font-bold text-[#FAF6F0]">
                              {formatKes(sec.subtotalKes)}
                            </span>
                          </div>
                        </button>

                        {open && (
                          <div className="overflow-x-auto border-t border-[#332A22]">
                            <table className="w-full text-left text-[11px]">
                              <thead className="bg-[#120F0D] text-[10px] uppercase tracking-wider text-[#8E8073]">
                                <tr>
                                  <th className="px-2.5 py-1.5">SMM</th>
                                  <th className="px-2.5 py-1.5">
                                    Material &amp; Takeoff Formula
                                  </th>
                                  <th className="px-2.5 py-1.5 text-right">
                                    Qty
                                  </th>
                                  <th className="px-2.5 py-1.5">Unit</th>
                                  <th className="px-2.5 py-1.5 text-right">
                                    Rate (KES)
                                  </th>
                                  <th className="px-2.5 py-1.5 text-right">
                                    Total (KES)
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#2B231C]">
                                {sec.items.map((item) => (
                                  <tr
                                    key={item.id}
                                    className={
                                      item.isOverridden
                                        ? 'bg-amber-950/20'
                                        : 'hover:bg-[#221D18]'
                                    }
                                  >
                                    <td className="px-2.5 py-1.5 font-mono text-[10px] text-[#8E8073] whitespace-nowrap">
                                      {item.smmRef}
                                    </td>
                                    <td className="px-2.5 py-1.5">
                                      <div className="font-medium text-[#FAF6F0]">
                                        {item.description}
                                        {item.isOverridden && (
                                          <span className="ml-1.5 rounded bg-amber-500/20 px-1 text-[9px] font-bold text-amber-300">
                                            MOD
                                          </span>
                                        )}
                                      </div>
                                      {item.formulaNote && (
                                        <div className="text-[10px] text-[#8E8073]">
                                          {item.formulaNote}
                                        </div>
                                      )}
                                    </td>
                                    <td className="px-2.5 py-1.5 text-right font-mono text-[#FAF6F0] tabular-nums whitespace-nowrap">
                                      {formatQty(item.quantity)}
                                    </td>
                                    <td className="px-2.5 py-1.5 text-[#8E8073] whitespace-nowrap">
                                      {item.unit}
                                    </td>
                                    <td className="px-2.5 py-1.5 text-right font-mono text-[#C9BEB2] tabular-nums whitespace-nowrap">
                                      {formatKes(item.unitRateKes)}
                                    </td>
                                    <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-amber-300 tabular-nums whitespace-nowrap">
                                      {formatKes(item.totalKes)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <div className="flex items-center justify-between rounded-lg border border-orange-500/40 bg-orange-950/25 px-3 py-2 text-xs">
                    <div>
                      <span className="font-semibold text-orange-200">
                        Grand Total — Materials Only (KES)
                      </span>
                      <span className="ml-2 text-[10.5px] text-[#C9BEB2]">
                        Excludes labour, preliminaries &amp; NCA statutory fees
                      </span>
                    </div>
                    <span className="font-mono text-sm font-bold text-amber-300 tabular-nums">
                      {formatKes(boq.grandTotalMaterialsKes)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: Full Material Schedule */}
            {activeTab === 'materials' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-[#FAF6F0]">
                      Consolidated Kenyan Hardware Purchase Schedule
                    </h4>
                    <p className="text-[10.5px] text-[#8E8073]">
                      All active raw materials summed across all 7 construction
                      stages (includes {boq.wasteFactorPct}% site waste).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={materialSearch}
                      onChange={(e) => setMaterialSearch(e.target.value)}
                      placeholder="Filter materials..."
                      className="h-7 w-44 rounded border border-[#3B3026] bg-[#1A1613] px-2 text-xs text-[#FAF6F0] placeholder:text-[#8E8073] focus:border-orange-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleDownloadCsv}
                      className="inline-flex h-7 items-center gap-1.5 rounded bg-gradient-to-r from-[#F46B1E] to-[#FF9F2E] px-2.5 text-xs font-semibold text-[#140E0A] hover:brightness-110"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      Export CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex h-7 items-center gap-1.5 rounded border border-[#3B3026] bg-[#1A1613] px-2.5 text-xs font-medium text-[#FAF6F0] hover:bg-[#241E19]"
                    >
                      <Printer className="h-3.5 w-3.5 text-amber-400" />
                      Print A4
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-lg border border-[#332A22]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#1A1613] text-[10px] uppercase tracking-wider text-[#8E8073]">
                      <tr>
                        <th className="px-3 py-2">Material</th>
                        <th className="px-3 py-2">Category</th>
                        <th className="px-3 py-2 text-right">Quantity</th>
                        <th className="px-3 py-2">Unit</th>
                        <th className="px-3 py-2 text-right">
                          Unit Rate (KES)
                        </th>
                        <th className="px-3 py-2 text-right">Total (KES)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2B231C] bg-[#14110E]">
                      {filteredRawMaterials.map((rm) => (
                        <tr
                          key={rm.materialKey}
                          className={
                            rm.isOverridden
                              ? 'bg-amber-950/20'
                              : 'hover:bg-[#1E1915]'
                          }
                        >
                          <td className="px-3 py-2">
                            <div className="font-medium text-[#FAF6F0]">
                              {rm.label}
                              {rm.isOverridden && (
                                <span className="ml-1.5 rounded bg-amber-500/20 px-1 text-[9px] font-bold text-amber-300">
                                  OVERRIDDEN
                                </span>
                              )}
                            </div>
                            {rm.usageBreakdown && (
                              <div className="text-[10px] text-[#8E8073]">
                                {rm.usageBreakdown}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-[11px] text-[#8E8073]">
                            {MATERIAL_CATEGORY_LABELS[rm.category]}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-[#FAF6F0] tabular-nums">
                            {formatQty(rm.quantity)}
                          </td>
                          <td className="px-3 py-2 text-[#8E8073]">
                            {rm.unit}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-[#C9BEB2] tabular-nums">
                            {formatKes(rm.unitRateKes)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-amber-300 tabular-nums">
                            {formatKes(rm.totalKes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-[#1A1613] font-semibold text-[#FAF6F0]">
                      <tr>
                        <td colSpan={5} className="px-3 py-2 text-right">
                          Total Materials Only ({REGION_MULTIPLIERS[region].label}
                          ):
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-amber-300 tabular-nums">
                          {formatKes(boq.grandTotalMaterialsKes)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 3: Kenya Code 2024 Audit */}
            {activeTab === 'compliance' && (
              <div className="space-y-3">
                {/* Summary Scorecard Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                  <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-2">
                    <div className="text-[10px] text-emerald-300">Passed</div>
                    <div className="font-mono text-lg font-bold text-emerald-200 tabular-nums">
                      {complianceCounts.pass}
                    </div>
                  </div>
                  <div className="rounded-lg border border-amber-500/35 bg-amber-950/20 p-2">
                    <div className="text-[10px] text-amber-300">Warnings</div>
                    <div className="font-mono text-lg font-bold text-amber-200 tabular-nums">
                      {complianceCounts.warning}
                    </div>
                  </div>
                  <div className="rounded-lg border border-rose-500/35 bg-rose-950/20 p-2">
                    <div className="text-[10px] text-rose-300">
                      Non-Compliant
                    </div>
                    <div className="font-mono text-lg font-bold text-rose-200 tabular-nums">
                      {complianceCounts.fail}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#332A22] bg-[#1A1613] p-2">
                    <div className="text-[10px] text-[#8E8073]">
                      Concrete Volume
                    </div>
                    <div className="font-mono text-sm font-bold text-[#FAF6F0] tabular-nums mt-1">
                      {formatQty(boq.metrics.totalConcreteVolumeCum, 1)} m³
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#332A22] bg-[#1A1613] p-2">
                    <div className="text-[10px] text-[#8E8073]">
                      Total Steel Rebar
                    </div>
                    <div className="font-mono text-sm font-bold text-[#FAF6F0] tabular-nums mt-1">
                      {formatQty(boq.metrics.totalRebarKg, 0)} kg
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#332A22] bg-[#1A1613] p-2">
                    <div className="text-[10px] text-[#8E8073]">
                      Water Demand
                    </div>
                    <div className="font-mono text-sm font-bold text-amber-300 tabular-nums mt-1">
                      {formatQty(boq.metrics.totalWaterLitres, 0)} L
                    </div>
                  </div>
                </div>

                {/* Compliance Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {boq.complianceChecks.map((check) => {
                    const cardStyle =
                      check.status === 'fail'
                        ? 'border-rose-500/45 bg-rose-950/20'
                        : check.status === 'warning'
                        ? 'border-amber-500/45 bg-amber-950/20'
                        : 'border-emerald-500/30 bg-emerald-950/15';
                    const StatusIcon =
                      check.status === 'fail'
                        ? XCircle
                        : check.status === 'warning'
                        ? AlertTriangle
                        : CheckCircle2;
                    const iconColor =
                      check.status === 'fail'
                        ? 'text-rose-400'
                        : check.status === 'warning'
                        ? 'text-amber-400'
                        : 'text-emerald-400';

                    return (
                      <div
                        key={check.id}
                        className={`rounded-lg border p-3 space-y-1.5 ${cardStyle}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <StatusIcon
                              className={`h-4 w-4 shrink-0 ${iconColor}`}
                            />
                            <span className="text-xs font-semibold text-[#FAF6F0]">
                              {check.title}
                            </span>
                          </div>
                          <span className="rounded bg-[#120F0D] px-1.5 py-0.5 font-mono text-[10px] text-[#C9BEB2] border border-[#332A22] shrink-0">
                            {check.codeRef}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
                          <span className="text-[#C9BEB2]">
                            Measured:{' '}
                            <strong className="text-[#FAF6F0]">
                              {check.measuredValue}
                            </strong>
                          </span>
                          <span className="text-[#8E8073]">
                            Required:{' '}
                            <strong className="text-[#C9BEB2]">
                              {check.requiredValue}
                            </strong>
                          </span>
                        </div>

                        <p className="text-[11px] text-[#C9BEB2] leading-snug">
                          {check.message}
                        </p>

                        {check.recommendation && (
                          <p className="text-[10.5px] text-orange-300/90 leading-snug">
                            Advice: {check.recommendation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 4: Scenario Compare */}
            {activeTab === 'compare' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#332A22] bg-[#1A1613] p-3">
                  <form
                    onSubmit={handleCreateScenario}
                    className="flex flex-wrap items-center gap-2 flex-1"
                  >
                    <input
                      type="text"
                      value={newScenarioName}
                      onChange={(e) => setNewScenarioName(e.target.value)}
                      placeholder="Snapshot name (e.g. ISSB + Decra vs Ndarugo + Mabati)"
                      className="h-8 min-w-[220px] flex-1 rounded border border-[#3B3026] bg-[#120F0D] px-2.5 text-xs text-[#FAF6F0] placeholder:text-[#8E8073] focus:border-orange-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex h-8 items-center gap-1.5 rounded bg-gradient-to-r from-[#F46B1E] to-[#FF9F2E] px-3 text-xs font-semibold text-[#140E0A] hover:brightness-110"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      Save Current Snapshot
                    </button>
                  </form>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="inline-flex h-8 items-center gap-1.5 rounded border border-[#3B3026] bg-[#120F0D] px-2.5 text-xs text-[#FAF6F0] hover:border-orange-500/60"
                      title="Export Fundi-Sena project configuration as JSON"
                    >
                      <FileJson className="h-3.5 w-3.5 text-orange-400" />
                      Export JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex h-8 items-center gap-1.5 rounded border border-[#3B3026] bg-[#120F0D] px-2.5 text-xs text-[#FAF6F0] hover:border-emerald-500/60"
                      title="Import saved Fundi-Sena JSON"
                    >
                      <Upload className="h-3.5 w-3.5 text-emerald-400" />
                      Import JSON
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/json"
                      onChange={handleImportFile}
                      className="hidden"
                    />
                  </div>
                </div>

                {importMessage && (
                  <div className="rounded border border-orange-500/45 bg-orange-950/30 px-3 py-1.5 text-xs text-orange-200">
                    {importMessage}
                  </div>
                )}

                {savedScenarios.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#3B3026] bg-[#1A1613]/60 p-6 text-center space-y-1">
                    <p className="text-xs font-medium text-[#C9BEB2]">
                      No saved cost scenarios yet.
                    </p>
                    <p className="text-[11px] text-[#8E8073]">
                      Save your current build (e.g., Ndarugo Stone + Box Mabati),
                      then swap materials (e.g., ISSB + Stone-Coated Tiles) to
                      compare exact KES savings side by side.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-[#332A22]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#1A1613] text-[10px] uppercase tracking-wider text-[#8E8073]">
                        <tr>
                          <th className="px-3 py-2">Scenario</th>
                          <th className="px-3 py-2">Spec Summary</th>
                          <th className="px-3 py-2 text-right">GFA</th>
                          <th className="px-3 py-2 text-right">Cost / m²</th>
                          <th className="px-3 py-2 text-right">
                            Materials Total (KES)
                          </th>
                          <th className="px-3 py-2 text-right">
                            Delta vs Active
                          </th>
                          <th className="px-3 py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2B231C] bg-[#14110E]">
                        {/* Active Baseline Row */}
                        <tr className="bg-orange-950/25">
                          <td className="px-3 py-2 font-semibold text-orange-200">
                            {projectName}{' '}
                            <span className="ml-1 rounded bg-orange-500/20 px-1.5 py-0.5 text-[9px] uppercase">
                              Active
                            </span>
                          </td>
                          <td className="px-3 py-2 text-[11px] text-[#C9BEB2]">
                            {dimensions.storeys}F •{' '}
                            {SOIL_PROFILES[dimensions.soilType].label} •{' '}
                            {materials.wallMaterial.replace(/_/g, ' ')} •{' '}
                            {materials.roofCover.replace(/_/g, ' ')}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatArea(boq.grossFloorAreaSqm)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatKes(boq.costPerSqmKes)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-[#FAF6F0] tabular-nums">
                            {formatKes(boq.grandTotalMaterialsKes)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-[#8E8073]">
                            Baseline
                          </td>
                          <td className="px-3 py-2 text-right text-[10px] text-[#8E8073]">
                            Live
                          </td>
                        </tr>

                        {/* Saved Snapshots */}
                        {savedScenarios.map((sc) => {
                          const deltaKes =
                            sc.cachedTotalMaterialsKes -
                            boq.grandTotalMaterialsKes;
                          const deltaPct =
                            boq.grandTotalMaterialsKes > 0
                              ? (deltaKes / boq.grandTotalMaterialsKes) * 100
                              : 0;
                          return (
                            <tr key={sc.id} className="hover:bg-[#1E1915]">
                              <td className="px-3 py-2">
                                <div className="font-semibold text-[#FAF6F0]">
                                  {sc.name}
                                </div>
                                <div className="text-[10px] text-[#8E8073]">
                                  {REGION_MULTIPLIERS[sc.region].label} •{' '}
                                  {new Date(sc.savedAtIso).toLocaleDateString()}
                                </div>
                              </td>
                              <td className="px-3 py-2 text-[11px] text-[#8E8073]">
                                {sc.dimensions.storeys}F •{' '}
                                {SOIL_PROFILES[sc.dimensions.soilType].label} •{' '}
                                {sc.materials.wallMaterial.replace(/_/g, ' ')} •{' '}
                                {sc.materials.roofCover.replace(/_/g, ' ')}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-[#C9BEB2]">
                                {formatArea(sc.cachedGrossFloorAreaSqm)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-[#C9BEB2]">
                                {formatKes(sc.cachedCostPerSqmKes)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-bold text-amber-300 tabular-nums">
                                {formatKes(sc.cachedTotalMaterialsKes)}
                              </td>
                              <td
                                className={`px-3 py-2 text-right font-mono font-semibold tabular-nums ${
                                  deltaKes < 0
                                    ? 'text-emerald-400'
                                    : deltaKes > 0
                                    ? 'text-rose-400'
                                    : 'text-[#8E8073]'
                                }`}
                              >
                                {formatKesDelta(deltaKes)} (
                                {deltaPct >= 0 ? '+' : ''}
                                {deltaPct.toFixed(1)}%)
                              </td>
                              <td className="px-3 py-2 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => loadScenario(sc.id)}
                                    className="inline-flex items-center gap-1 rounded border border-orange-500/45 bg-orange-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-orange-300 hover:bg-orange-500/25"
                                  >
                                    <Download className="h-3 w-3" />
                                    Load
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteScenario(sc.id)}
                                    className="rounded border border-[#3B3026] p-1 text-[#8E8073] hover:border-rose-500/50 hover:text-rose-400"
                                    title="Delete saved scenario"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Print-Only Formal A4 Fundi-Sena IQSK SMM Materials BoQ Report */}
      <div className="hidden print-only print-boq-container">
        <div className="mb-4 border-b-2 border-[#d9480f] pb-3">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <img
                src="./sena-logo.png"
                alt="Fundi-Sena"
                className="h-10 w-10 rounded-lg object-cover"
              />
              <div>
                <h1 className="text-xl font-bold text-[#1c1917]">
                  Fundi-Sena — Materials-Only Bill of Quantities (KES)
                </h1>
                <p className="text-xs text-[#57534e]">
                  Measured per IQSK Standard Method of Measurement (SMM) &amp;
                  Kenya National Building Code 2024 (NCA)
                </p>
              </div>
            </div>
            <div className="text-right text-xs">
              <div className="font-bold">{projectName}</div>
              <div>
                Region: {REGION_MULTIPLIERS[region].label} (×
                {boq.regionMultiplier.toFixed(2)})
              </div>
              <div>
                Date: {new Date(boq.generatedAtIso).toLocaleDateString('en-KE')}
              </div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-4 gap-2 text-xs">
            <div className="border border-[#d6d3d1] p-2">
              <div className="text-[10px] uppercase text-[#57534e]">
                Materials Total (KES)
              </div>
              <div className="text-sm font-bold">
                {formatKes(boq.grandTotalMaterialsKes)}
              </div>
            </div>
            <div className="border border-[#d6d3d1] p-2">
              <div className="text-[10px] uppercase text-[#57534e]">
                Cost / m² (GFA)
              </div>
              <div className="text-sm font-bold">
                {formatKes(boq.costPerSqmKes)} / m²
              </div>
            </div>
            <div className="border border-[#d6d3d1] p-2">
              <div className="text-[10px] uppercase text-[#57534e]">
                Gross Floor Area
              </div>
              <div className="text-sm font-bold">
                {formatArea(boq.grossFloorAreaSqm)} ({dimensions.storeys}F)
              </div>
            </div>
            <div className="border border-[#d6d3d1] p-2">
              <div className="text-[10px] uppercase text-[#57534e]">
                Soil / Foundation
              </div>
              <div className="text-sm font-bold">
                {SOIL_PROFILES[dimensions.soilType].label} (
                {dimensions.foundationDepthM.toFixed(1)}m)
              </div>
            </div>
          </div>
        </div>

        {/* Elemental Summary */}
        <h2 className="mb-2 text-sm font-bold uppercase">
          1. Elemental Summary (Materials Only — KES)
        </h2>
        <table className="mb-4">
          <thead>
            <tr>
              <th>Code</th>
              <th>Element</th>
              <th style={{ textAlign: 'right' }}>Share (%)</th>
              <th style={{ textAlign: 'right' }}>Subtotal (KES)</th>
            </tr>
          </thead>
          <tbody>
            {boq.sections.map((s) => (
              <tr key={s.id}>
                <td>{s.code}</td>
                <td>{s.title}</td>
                <td style={{ textAlign: 'right' }}>
                  {s.shareOfTotalPct.toFixed(1)}%
                </td>
                <td style={{ textAlign: 'right', fontWeight: 600 }}>
                  {formatKes(s.subtotalKes)}
                </td>
              </tr>
            ))}
            <tr>
              <td colSpan={3} style={{ textAlign: 'right', fontWeight: 700 }}>
                GRAND TOTAL — MATERIALS ONLY (EXCLUDES LABOUR &amp; STATUTORY
                FEES)
              </td>
              <td style={{ textAlign: 'right', fontWeight: 700 }}>
                {formatKes(boq.grandTotalMaterialsKes)}
              </td>
            </tr>
          </tbody>
        </table>

        {/* Detailed BoQ Sections */}
        <h2 className="mb-2 text-sm font-bold uppercase">
          2. Detailed Elemental Bill of Quantities
        </h2>
        {boq.sections.map((sec) => (
          <div key={sec.id} className="mb-4 print-avoid-break">
            <h3 className="mb-1 text-xs font-bold">
              {sec.code} — {sec.title} ({formatKes(sec.subtotalKes)})
            </h3>
            <table>
              <thead>
                <tr>
                  <th>SMM</th>
                  <th>Description</th>
                  <th style={{ textAlign: 'right' }}>Qty</th>
                  <th>Unit</th>
                  <th style={{ textAlign: 'right' }}>Rate (KES)</th>
                  <th style={{ textAlign: 'right' }}>Total (KES)</th>
                </tr>
              </thead>
              <tbody>
                {sec.items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.smmRef}</td>
                    <td>{item.description}</td>
                    <td style={{ textAlign: 'right' }}>
                      {formatQty(item.quantity)}
                    </td>
                    <td>{item.unit}</td>
                    <td style={{ textAlign: 'right' }}>
                      {formatKes(item.unitRateKes)}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {formatKes(item.totalKes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

        {/* Consolidated Hardware Material Schedule */}
        <div className="print-page-break">
          <h2 className="mb-2 text-sm font-bold uppercase">
            3. Consolidated Material Purchase Schedule
          </h2>
          <table>
            <thead>
              <tr>
                <th>Material</th>
                <th style={{ textAlign: 'right' }}>Qty</th>
                <th>Unit</th>
                <th style={{ textAlign: 'right' }}>Rate (KES)</th>
                <th style={{ textAlign: 'right' }}>Total (KES)</th>
              </tr>
            </thead>
            <tbody>
              {boq.rawMaterials.map((rm) => (
                <tr key={rm.materialKey}>
                  <td>{rm.label}</td>
                  <td style={{ textAlign: 'right' }}>
                    {formatQty(rm.quantity)}
                  </td>
                  <td>{rm.unit}</td>
                  <td style={{ textAlign: 'right' }}>
                    {formatKes(rm.unitRateKes)}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {formatKes(rm.totalKes)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Kenya Building Code 2024 Compliance Summary */}
        <div className="mt-4 print-avoid-break">
          <h2 className="mb-2 text-sm font-bold uppercase">
            4. Kenya National Building Code 2024 (NCA) Compliance Audit
          </h2>
          <table>
            <thead>
              <tr>
                <th>Clause</th>
                <th>Check</th>
                <th>Status</th>
                <th>Measured vs Required</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {boq.complianceChecks.map((c) => (
                <tr key={c.id}>
                  <td>{c.codeRef}</td>
                  <td>{c.title}</td>
                  <td style={{ textTransform: 'uppercase', fontWeight: 700 }}>
                    {c.status}
                  </td>
                  <td>
                    {c.measuredValue} / {c.requiredValue}
                  </td>
                  <td>{c.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
};
