import React, { useState } from 'react';
import {
  Banknote,
  FlaskConical,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  Ruler,
} from 'lucide-react';
import { FloorPlanEditor2D } from './cad';
import { Viewport3D } from './scene';
import { EstimatorProvider, useEstimator } from './state/useEstimatorStore';
import { TopBar } from './components/TopBar';
import { DimensionPanel } from './components/DimensionPanel';
import { MaterialStudioPanel } from './components/MaterialStudioPanel';
import { PriceSheetPanel } from './components/PriceSheetPanel';
import { QuantityLabPanel } from './components/QuantityLabPanel';
import {
  BoQDashboard,
  type BoQTabId,
  type DrawerSize,
} from './components/BoQDashboard';

type WorkbenchTabId = 'dimensions' | 'materials' | 'prices' | 'qtylab';

const StudioWorkspace: React.FC = () => {
  const {
    dimensions,
    floorPlan,
    materials,
    boq,
    stage,
    viewMode,
    renderStyle,
    showRawMasonry,
    selectedRoomId,
    overriddenPriceCount,
    overriddenQuantityCount,
    updateFloorPlan,
    setStage,
    setRenderStyle,
    setShowRawMasonry,
    setSelectedRoomId,
  } = useEstimator();

  const [workbenchTab, setWorkbenchTab] =
    useState<WorkbenchTabId>('dimensions');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [boqTab, setBoqTab] = useState<BoQTabId>('elemental');
  const [drawerSize, setDrawerSize] = useState<DrawerSize>('collapsed');

  const handleOpenComplianceTab = () => {
    setBoqTab('compliance');
    if (drawerSize === 'collapsed') setDrawerSize('half');
  };

  const handleOpenCompareTab = () => {
    setBoqTab('compare');
    if (drawerSize === 'collapsed') setDrawerSize('half');
  };

  const sidebarTabs: {
    id: WorkbenchTabId;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }[] = [
    {
      id: 'dimensions',
      label: 'Dimensions',
      icon: <Ruler className="h-3.5 w-3.5" />,
    },
    {
      id: 'materials',
      label: 'Materials',
      icon: <Layers className="h-3.5 w-3.5" />,
    },
    {
      id: 'prices',
      label: 'KES Prices',
      icon: <Banknote className="h-3.5 w-3.5" />,
      badge: overriddenPriceCount > 0 ? overriddenPriceCount : undefined,
    },
    {
      id: 'qtylab',
      label: 'Qty Lab',
      icon: <FlaskConical className="h-3.5 w-3.5" />,
      badge: overriddenQuantityCount > 0 ? overriddenQuantityCount : undefined,
    },
  ];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#110F0D] text-[#FAF6F0] print:h-auto print:w-auto print:overflow-visible">
      {/* Top Architectural Engineering Header */}
      <TopBar
        onOpenComplianceTab={handleOpenComplianceTab}
        onOpenCompareTab={handleOpenCompareTab}
      />

      {/* Main Studio Body */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative print:block print:overflow-visible">
        {/* Left Workbench Sidebar */}
        {sidebarOpen ? (
          <aside className="no-print flex w-[348px] xl:w-[374px] shrink-0 flex-col border-r border-[#332A22] bg-[#14110E]">
            {/* 4 Workbench Tabs + Collapse Toggle */}
            <div className="flex items-center border-b border-[#332A22] bg-[#110F0D] px-1.5 pt-1.5">
              <div className="grid flex-1 grid-cols-4 gap-1">
                {sidebarTabs.map((tab) => {
                  const active = workbenchTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setWorkbenchTab(tab.id)}
                      className={`relative flex flex-col items-center justify-center gap-0.5 rounded-t-md px-1 py-2 text-[10.5px] font-semibold transition-colors ${
                        active
                          ? 'bg-[#1A1613] text-orange-300 border-x border-t border-[#3B3026] shadow-inner'
                          : 'text-[#8E8073] hover:bg-[#1A1613]/60 hover:text-[#FAF6F0]'
                      }`}
                    >
                      {active && (
                        <span className="pointer-events-none absolute inset-x-2 top-0 h-[2px] rounded-full bg-gradient-to-r from-[#F46B1E] to-[#FF9F2E]" />
                      )}
                      {tab.icon}
                      <span className="truncate">{tab.label}</span>
                      {tab.badge !== undefined && (
                        <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-orange-500 px-1 text-[9px] font-bold text-[#140E0A] tabular-nums">
                          {tab.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="mb-1 ml-1 rounded p-1.5 text-[#8E8073] hover:bg-[#241E19] hover:text-[#FAF6F0]"
                title="Collapse Workbench Sidebar"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </div>

            {/* Active Panel Scroll Container */}
            <div className="flex-1 overflow-y-auto px-3 pt-3">
              {workbenchTab === 'dimensions' && <DimensionPanel />}
              {workbenchTab === 'materials' && <MaterialStudioPanel />}
              {workbenchTab === 'prices' && <PriceSheetPanel />}
              {workbenchTab === 'qtylab' && <QuantityLabPanel />}
            </div>
          </aside>
        ) : (
          <div className="no-print flex w-10 shrink-0 flex-col items-center border-r border-[#332A22] bg-[#14110E] py-2 gap-2">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded p-1.5 text-[#8E8073] hover:bg-[#241E19] hover:text-[#FAF6F0]"
              title="Expand Workbench Sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
            {sidebarTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setWorkbenchTab(tab.id);
                  setSidebarOpen(true);
                }}
                className={`relative rounded p-1.5 transition-colors ${
                  workbenchTab === tab.id
                    ? 'bg-orange-500/20 text-orange-300 border border-orange-500/40'
                    : 'text-[#8E8073] hover:bg-[#241E19] hover:text-[#FAF6F0]'
                }`}
                title={tab.label}
              >
                {tab.icon}
              </button>
            ))}
          </div>
        )}

        {/* Center Workspace: 2D CAD + 3D BIM + Bottom BoQ Drawer */}
        <main className="flex flex-1 min-w-0 min-h-0 flex-col overflow-hidden print:block print:overflow-visible">
          <div className="no-print flex flex-1 min-h-0 overflow-hidden">
            {/* 2D Metric CAD Floor Plan Pane */}
            {(viewMode === '2d' || viewMode === 'split') && (
              <div
                className={`relative flex flex-col min-h-0 min-w-0 overflow-hidden ${
                  viewMode === 'split'
                    ? 'w-[46%] border-r border-[#332A22]'
                    : 'flex-1'
                }`}
              >
                <FloorPlanEditor2D
                  floorPlan={floorPlan}
                  dimensions={dimensions}
                  onChangeFloorPlan={updateFloorPlan}
                  selectedRoomId={selectedRoomId}
                  onSelectRoom={setSelectedRoomId}
                />
              </div>
            )}

            {/* 3D Parametric BIM House Viewport */}
            {(viewMode === '3d' || viewMode === 'split') && (
              <div
                className={`relative flex flex-col min-h-0 min-w-0 overflow-hidden ${
                  viewMode === 'split' ? 'w-[54%]' : 'flex-1'
                }`}
              >
                <Viewport3D
                  dimensions={dimensions}
                  materials={materials}
                  floorPlan={floorPlan}
                  stage={stage}
                  onStageChange={setStage}
                  renderStyle={renderStyle}
                  onRenderStyleChange={setRenderStyle}
                  showRawMasonry={showRawMasonry}
                  onToggleRawMasonry={setShowRawMasonry}
                  boq={boq}
                />
              </div>
            )}
          </div>

          {/* Collapsible Bottom Analytical BoQ Dashboard */}
          <BoQDashboard
            activeTab={boqTab}
            onTabChange={setBoqTab}
            drawerSize={drawerSize}
            onDrawerSizeChange={setDrawerSize}
          />
        </main>
      </div>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <EstimatorProvider>
      <StudioWorkspace />
    </EstimatorProvider>
  );
};

export default App;
