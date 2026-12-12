import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type {
  BoQReport,
  BuildingDimensions,
  ConstructionStage,
  FloorPlan2D,
  HousePreset,
  MaterialKey,
  MaterialPriceMap,
  MaterialSelections,
  QuantityOverrideKey,
  QuantityOverrides,
  RegionId,
  RenderStyle,
  SavedScenario,
  ViewMode,
} from '../types/building';
import {
  calculateBoQ,
  createDefaultPriceMap,
  getRecommendedFoundationDepth,
} from '../engine';
import {
  HOUSE_PRESETS,
  deriveWallsAndBoundsFromRooms,
  scaleFloorPlanToDimensions,
  syncDimensionsFromFloorPlan,
} from '../cad';

const SCENARIOS_STORAGE_KEY = 'fundi_sena_saved_scenarios_v1';
const LEGACY_SCENARIOS_STORAGE_KEY = 'jengacost3d_saved_scenarios_v1';

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function loadScenariosFromStorage(): SavedScenario[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw =
      window.localStorage.getItem(SCENARIOS_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_SCENARIOS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as SavedScenario[];
  } catch {
    return [];
  }
}

function persistScenariosToStorage(scenarios: SavedScenario[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(SCENARIOS_STORAGE_KEY, JSON.stringify(scenarios));
  } catch {
    // Ignore quota or private-browsing storage errors
  }
}

export interface EstimatorContextValue {
  // Core state
  activePresetId: string;
  projectName: string;
  dimensions: BuildingDimensions;
  floorPlan: FloorPlan2D;
  materials: MaterialSelections;
  region: RegionId;
  priceMap: MaterialPriceMap;
  quantityOverrides: QuantityOverrides;
  stage: ConstructionStage;
  viewMode: ViewMode;
  renderStyle: RenderStyle;
  showRawMasonry: boolean;
  selectedRoomId: string | null;
  savedScenarios: SavedScenario[];
  presets: HousePreset[];

  // Derived live BoQ
  boq: BoQReport;
  overriddenPriceCount: number;
  overriddenQuantityCount: number;

  // Actions
  setProjectName: (name: string) => void;
  selectPreset: (presetId: string) => void;
  updateDimensions: (patch: Partial<BuildingDimensions>) => void;
  updateFloorPlan: (next: FloorPlan2D) => void;
  updateMaterials: (patch: Partial<MaterialSelections>) => void;
  setRegion: (region: RegionId) => void;
  setMaterialPrice: (key: MaterialKey, priceKes: number | undefined) => void;
  resetAllPrices: () => void;
  setQuantityOverride: (key: QuantityOverrideKey, value: number | undefined) => void;
  resetQuantityOverrides: () => void;
  setStage: (stage: ConstructionStage) => void;
  setViewMode: (mode: ViewMode) => void;
  setRenderStyle: (style: RenderStyle) => void;
  setShowRawMasonry: (show: boolean) => void;
  setSelectedRoomId: (id: string | null) => void;
  saveScenario: (name: string) => SavedScenario;
  loadScenario: (id: string) => boolean;
  deleteScenario: (id: string) => void;
  exportProjectJson: () => string;
  importProjectJson: (jsonStr: string) => { ok: boolean; error?: string };
}

const EstimatorContext = createContext<EstimatorContextValue | null>(null);

export const EstimatorProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const initialPreset = HOUSE_PRESETS[0];

  const [activePresetId, setActivePresetId] = useState<string>(initialPreset.id);
  const [projectName, setProjectName] = useState<string>(initialPreset.name);
  const [dimensions, setDimensions] = useState<BuildingDimensions>(() =>
    cloneData(initialPreset.dimensions)
  );
  const [floorPlan, setFloorPlan] = useState<FloorPlan2D>(() =>
    cloneData(initialPreset.floorPlan)
  );
  const [materials, setMaterials] = useState<MaterialSelections>(() =>
    cloneData(initialPreset.materials)
  );
  const [region, setRegionState] = useState<RegionId>('nairobi');
  const [priceMap, setPriceMap] = useState<MaterialPriceMap>(() =>
    createDefaultPriceMap()
  );
  const [quantityOverrides, setQuantityOverrides] = useState<QuantityOverrides>({});
  const [stage, setStage] = useState<ConstructionStage>(7);
  // Default to split view so users immediately experience synchronized 2D CAD + 3D BIM
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [renderStyle, setRenderStyle] = useState<RenderStyle>('realistic');
  const [showRawMasonry, setShowRawMasonry] = useState<boolean>(false);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [savedScenarios, setSavedScenarios] = useState<SavedScenario[]>(() =>
    loadScenariosFromStorage()
  );

  useEffect(() => {
    persistScenariosToStorage(savedScenarios);
  }, [savedScenarios]);

  const boq = useMemo<BoQReport>(
    () =>
      calculateBoQ({
        dimensions,
        materials,
        priceMap,
        region,
        floorPlan,
        quantityOverrides,
      }),
    [dimensions, materials, priceMap, region, floorPlan, quantityOverrides]
  );

  const overriddenPriceCount = useMemo(() => {
    return Object.values(priceMap).filter(
      (item) => item.overridePriceKes !== undefined
    ).length;
  }, [priceMap]);

  const overriddenQuantityCount = useMemo(() => {
    return Object.values(quantityOverrides).filter(
      (val) => typeof val === 'number' && Number.isFinite(val)
    ).length;
  }, [quantityOverrides]);

  const selectPreset = useCallback((presetId: string) => {
    const found = HOUSE_PRESETS.find((p: HousePreset) => p.id === presetId);
    if (!found) return;
    setActivePresetId(found.id);
    setProjectName(found.name);
    setDimensions(cloneData(found.dimensions));
    setFloorPlan(cloneData(found.floorPlan));
    setMaterials(cloneData(found.materials));
    setQuantityOverrides({});
    setSelectedRoomId(null);
    setShowRawMasonry(false);
    setStage(7);
  }, []);

  const updateDimensions = useCallback((patch: Partial<BuildingDimensions>) => {
    setDimensions((prev) => {
      const next: BuildingDimensions = { ...prev, ...patch };

      // Auto-adjust recommended foundation depth when soil type changes
      if (patch.soilType !== undefined && patch.foundationDepthM === undefined) {
        next.foundationDepthM = getRecommendedFoundationDepth(
          patch.soilType,
          next.storeys
        );
      }

      // Sync roofCover if user switches roofType to/from flat_rc
      if (patch.roofType === 'flat_rc') {
        setMaterials((prevMat) =>
          prevMat.roofCover === 'flat_rc_slab'
            ? prevMat
            : { ...prevMat, roofCover: 'flat_rc_slab' }
        );
      } else if (patch.roofType !== undefined) {
        setMaterials((prevMat) =>
          prevMat.roofCover === 'flat_rc_slab'
            ? { ...prevMat, roofCover: 'mabati_box_g28' }
            : prevMat
        );
      }

      const footprintChanged =
        (patch.footprintLengthM !== undefined &&
          Math.abs(patch.footprintLengthM - prev.footprintLengthM) > 0.001) ||
        (patch.footprintWidthM !== undefined &&
          Math.abs(patch.footprintWidthM - prev.footprintWidthM) > 0.001);

      const wallThicknessChanged =
        (patch.wallThicknessExtM !== undefined &&
          Math.abs(patch.wallThicknessExtM - prev.wallThicknessExtM) > 0.0001) ||
        (patch.wallThicknessIntM !== undefined &&
          Math.abs(patch.wallThicknessIntM - prev.wallThicknessIntM) > 0.0001);

      if (footprintChanged) {
        setFloorPlan((prevPlan) => {
          const scaled = scaleFloorPlanToDimensions(
            prevPlan,
            next.footprintLengthM,
            next.footprintWidthM,
            next.wallThicknessExtM,
            next.wallThicknessIntM
          );
          return scaled;
        });
      } else if (wallThicknessChanged) {
        setFloorPlan((prevPlan) => {
          const derived = deriveWallsAndBoundsFromRooms(
            prevPlan.rooms,
            next.wallThicknessExtM,
            next.wallThicknessIntM,
            prevPlan.openings
          );
          return {
            ...prevPlan,
            walls: derived.walls,
            openings: derived.openings,
            bounds: derived.bounds,
          };
        });
      }

      return next;
    });
  }, []);

  const updateFloorPlan = useCallback((nextPlan: FloorPlan2D) => {
    setFloorPlan(nextPlan);
    setDimensions((prevDim) => syncDimensionsFromFloorPlan(nextPlan, prevDim));
  }, []);

  const updateMaterials = useCallback((patch: Partial<MaterialSelections>) => {
    setMaterials((prev) => {
      const next: MaterialSelections = { ...prev, ...patch };

      // Instantly reveal raw masonry texture in 3D when user swaps walling material
      if (
        patch.wallMaterial !== undefined &&
        patch.wallMaterial !== prev.wallMaterial
      ) {
        setShowRawMasonry(true);
      }

      // If user picks a paint color while raw masonry is on, switch back to painted finish
      if (
        patch.exteriorPaintHex !== undefined &&
        patch.exteriorPaintHex !== prev.exteriorPaintHex
      ) {
        setShowRawMasonry(false);
      }

      // Sync roofType when selecting/deselecting flat_rc_slab
      if (patch.roofCover === 'flat_rc_slab') {
        setDimensions((prevDim) =>
          prevDim.roofType === 'flat_rc'
            ? prevDim
            : { ...prevDim, roofType: 'flat_rc' }
        );
      } else if (
        patch.roofCover !== undefined &&
        prev.roofCover === 'flat_rc_slab'
      ) {
        setDimensions((prevDim) =>
          prevDim.roofType === 'flat_rc'
            ? { ...prevDim, roofType: 'gable' }
            : prevDim
        );
      }

      return next;
    });
  }, []);

  const setRegion = useCallback((nextRegion: RegionId) => {
    setRegionState(nextRegion);
  }, []);

  const setMaterialPrice = useCallback(
    (key: MaterialKey, priceKes: number | undefined) => {
      setPriceMap((prev) => {
        const existing = prev[key];
        if (!existing) return prev;
        const sanitized =
          priceKes === undefined || !Number.isFinite(priceKes)
            ? undefined
            : Math.max(0, Math.round(priceKes));
        return {
          ...prev,
          [key]: {
            ...existing,
            overridePriceKes: sanitized,
          },
        };
      });
    },
    []
  );

  const resetAllPrices = useCallback(() => {
    setPriceMap(createDefaultPriceMap());
  }, []);

  const setQuantityOverride = useCallback(
    (key: QuantityOverrideKey, value: number | undefined) => {
      setQuantityOverrides((prev) => {
        const next = { ...prev };
        if (value === undefined || !Number.isFinite(value)) {
          delete next[key];
        } else {
          next[key] = Math.max(0, value);
        }
        return next;
      });
    },
    []
  );

  const resetQuantityOverrides = useCallback(() => {
    setQuantityOverrides({});
  }, []);

  const saveScenario = useCallback(
    (name: string): SavedScenario => {
      const trimmed = name.trim() || `${projectName} Snapshot`;
      const priceOverrides: Partial<Record<MaterialKey, number>> = {};
      (Object.keys(priceMap) as MaterialKey[]).forEach((k) => {
        if (priceMap[k].overridePriceKes !== undefined) {
          priceOverrides[k] = priceMap[k].overridePriceKes;
        }
      });

      const scenario: SavedScenario = {
        id: `sc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: trimmed,
        savedAtIso: new Date().toISOString(),
        region,
        dimensions: cloneData(dimensions),
        materials: cloneData(materials),
        floorPlan: cloneData(floorPlan),
        priceOverrides:
          Object.keys(priceOverrides).length > 0 ? priceOverrides : undefined,
        quantityOverrides:
          Object.keys(quantityOverrides).length > 0
            ? cloneData(quantityOverrides)
            : undefined,
        cachedTotalMaterialsKes: boq.grandTotalMaterialsKes,
        cachedCostPerSqmKes: boq.costPerSqmKes,
        cachedGrossFloorAreaSqm: boq.grossFloorAreaSqm,
      };

      setSavedScenarios((prev) => [scenario, ...prev].slice(0, 12));
      return scenario;
    },
    [
      projectName,
      priceMap,
      region,
      dimensions,
      materials,
      floorPlan,
      quantityOverrides,
      boq,
    ]
  );

  const loadScenario = useCallback(
    (id: string): boolean => {
      const target = savedScenarios.find((s) => s.id === id);
      if (!target) return false;
      setProjectName(target.name);
      setRegionState(target.region);
      setDimensions(cloneData(target.dimensions));
      setMaterials(cloneData(target.materials));
      setFloorPlan(cloneData(target.floorPlan));
      setQuantityOverrides(
        target.quantityOverrides ? cloneData(target.quantityOverrides) : {}
      );
      const basePrices = createDefaultPriceMap();
      if (target.priceOverrides) {
        (Object.keys(target.priceOverrides) as MaterialKey[]).forEach((k) => {
          const val = target.priceOverrides?.[k];
          if (basePrices[k] && val !== undefined) {
            basePrices[k] = { ...basePrices[k], overridePriceKes: val };
          }
        });
      }
      setPriceMap(basePrices);
      setSelectedRoomId(null);
      return true;
    },
    [savedScenarios]
  );

  const deleteScenario = useCallback((id: string) => {
    setSavedScenarios((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const exportProjectJson = useCallback((): string => {
    const priceOverrides: Partial<Record<MaterialKey, number>> = {};
    (Object.keys(priceMap) as MaterialKey[]).forEach((k) => {
      if (priceMap[k].overridePriceKes !== undefined) {
        priceOverrides[k] = priceMap[k].overridePriceKes;
      }
    });

    const payload = {
      schema: 'fundi-sena.project.v1',
      exportedAtIso: new Date().toISOString(),
      currency: 'KES',
      projectName,
      activePresetId,
      region,
      dimensions,
      materials,
      floorPlan,
      priceOverrides,
      quantityOverrides,
    };
    return JSON.stringify(payload, null, 2);
  }, [
    projectName,
    activePresetId,
    region,
    dimensions,
    materials,
    floorPlan,
    priceMap,
    quantityOverrides,
  ]);

  const importProjectJson = useCallback(
    (jsonStr: string): { ok: boolean; error?: string } => {
      try {
        const parsed = JSON.parse(jsonStr);
        if (
          !parsed ||
          typeof parsed !== 'object' ||
          !parsed.dimensions ||
          !parsed.materials ||
          !parsed.floorPlan
        ) {
          return {
            ok: false,
            error: 'Invalid Fundi-Sena project JSON structure.',
          };
        }

        setProjectName(
          typeof parsed.projectName === 'string'
            ? parsed.projectName
            : 'Imported Kenyan Project'
        );
        if (typeof parsed.activePresetId === 'string') {
          setActivePresetId(parsed.activePresetId);
        }
        if (typeof parsed.region === 'string') {
          setRegionState(parsed.region as RegionId);
        }
        setDimensions(cloneData(parsed.dimensions as BuildingDimensions));
        setMaterials(cloneData(parsed.materials as MaterialSelections));
        setFloorPlan(cloneData(parsed.floorPlan as FloorPlan2D));
        setQuantityOverrides(
          parsed.quantityOverrides
            ? cloneData(parsed.quantityOverrides as QuantityOverrides)
            : {}
        );

        const nextPrices = createDefaultPriceMap();
        if (parsed.priceOverrides && typeof parsed.priceOverrides === 'object') {
          (Object.keys(parsed.priceOverrides) as MaterialKey[]).forEach((k) => {
            const val = parsed.priceOverrides[k];
            if (nextPrices[k] && typeof val === 'number' && Number.isFinite(val)) {
              nextPrices[k] = { ...nextPrices[k], overridePriceKes: val };
            }
          });
        }
        setPriceMap(nextPrices);
        setSelectedRoomId(null);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to parse JSON.',
        };
      }
    },
    []
  );

  const value = useMemo<EstimatorContextValue>(
    () => ({
      activePresetId,
      projectName,
      dimensions,
      floorPlan,
      materials,
      region,
      priceMap,
      quantityOverrides,
      stage,
      viewMode,
      renderStyle,
      showRawMasonry,
      selectedRoomId,
      savedScenarios,
      presets: HOUSE_PRESETS,
      boq,
      overriddenPriceCount,
      overriddenQuantityCount,
      setProjectName,
      selectPreset,
      updateDimensions,
      updateFloorPlan,
      updateMaterials,
      setRegion,
      setMaterialPrice,
      resetAllPrices,
      setQuantityOverride,
      resetQuantityOverrides,
      setStage,
      setViewMode,
      setRenderStyle,
      setShowRawMasonry,
      setSelectedRoomId,
      saveScenario,
      loadScenario,
      deleteScenario,
      exportProjectJson,
      importProjectJson,
    }),
    [
      activePresetId,
      projectName,
      dimensions,
      floorPlan,
      materials,
      region,
      priceMap,
      quantityOverrides,
      stage,
      viewMode,
      renderStyle,
      showRawMasonry,
      selectedRoomId,
      savedScenarios,
      boq,
      overriddenPriceCount,
      overriddenQuantityCount,
      selectPreset,
      updateDimensions,
      updateFloorPlan,
      updateMaterials,
      setRegion,
      setMaterialPrice,
      resetAllPrices,
      setQuantityOverride,
      resetQuantityOverrides,
      saveScenario,
      loadScenario,
      deleteScenario,
      exportProjectJson,
      importProjectJson,
    ]
  );

  return React.createElement(EstimatorContext.Provider, { value }, children);
};

export function useEstimator(): EstimatorContextValue {
  const ctx = useContext(EstimatorContext);
  if (!ctx) {
    throw new Error('useEstimator must be used within an EstimatorProvider');
  }
  return ctx;
}
