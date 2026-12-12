import React, {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  AlertTriangle,
  Box,
  Camera,
  CheckCircle2,
  Eye,
  Layers,
  PaintBucket,
  Pause,
  Play,
  RotateCcw,
  Scan,
  ShieldAlert,
} from 'lucide-react';
import type {
  BoQReport,
  BuildingDimensions,
  ConstructionStage,
  FloorPlan2D,
  MaterialSelections,
  RenderStyle,
  RoofCoverId,
  SoilType,
  WallMaterialId,
} from '../types/building';
import { computeRidgeHeightM, HouseModel3D } from './HouseModel3D';

export interface Viewport3DProps {
  dimensions: BuildingDimensions;
  materials: MaterialSelections;
  floorPlan: FloorPlan2D;
  stage: ConstructionStage;
  onStageChange: (stage: ConstructionStage) => void;
  renderStyle: RenderStyle;
  onRenderStyleChange: (style: RenderStyle) => void;
  showRawMasonry: boolean;
  onToggleRawMasonry: (show: boolean) => void;
  boq?: BoQReport;
}

type CameraPresetId = 'isometric' | 'front' | 'side' | 'top' | 'foundation';

const STAGE_METADATA: Record<ConstructionStage, { short: string; title: string }> = {
  1: { short: 'Footing', title: 'Stage 1: Excavation, Strip Footings & Stem Walls' },
  2: { short: 'Slab', title: 'Stage 2: Hardcore, 1000g DPM, BRC A142 & Slab' },
  3: { short: 'Walls', title: 'Stage 3: Masonry Walling & RC Columns' },
  4: { short: 'Frame', title: 'Stage 4: Ring Beam, Lintels & Suspended Slabs' },
  5: { short: 'Roof', title: 'Stage 5: Structural Trusses, Cover & PVC Gutters' },
  6: { short: 'Doors', title: 'Stage 6: External Glazing, Windows & Doors' },
  7: { short: 'Finish', title: 'Stage 7: Plaster, Paint, Flooring & Ceilings' },
};

const SOIL_LABELS: Record<SoilType, string> = {
  red_coffee: 'Red Coffee Soil',
  black_cotton: 'Black Cotton Clay',
  murram: 'Murram / Laterite',
  rocky: 'Rocky Bedrock',
};

const WALL_LABELS: Record<WallMaterialId, string> = {
  machine_cut_stone: 'Machine-Cut Stone',
  concrete_block: 'Concrete Blocks',
  issb: 'ISSB Interlocking',
  clay_brick: 'Burnt Clay Brick',
};

const ROOF_LABELS: Record<RoofCoverId, string> = {
  mabati_box_g28: 'Box Profile G28',
  mabati_versatile: 'Versatile Mabati',
  stone_coated_tile: 'Stone-Coated Tile',
  concrete_tile: 'Concrete Tiles',
  flat_rc_slab: 'Flat RC Slab',
};

const CAMERA_PRESETS: { id: CameraPresetId; label: string }[] = [
  { id: 'isometric', label: 'Isometric' },
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Side' },
  { id: 'top', label: 'Top Plan' },
  { id: 'foundation', label: 'Foundation' },
];

// ---------------------------------------------------------------------------
// WebGL Error Boundary
// ---------------------------------------------------------------------------

interface ErrorBoundaryProps {
  children: React.ReactNode;
  onRetry: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class CanvasErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unable to initialize WebGL 3D rendering context.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center bg-[#110F0D] p-6 text-center text-[#E8DFD5]">
          <AlertTriangle className="mb-3 h-10 w-10 text-amber-400" />
          <h3 className="text-base font-semibold text-[#FAF6F0]">Fundi-Sena 3D Viewport Unavailable</h3>
          <p className="mt-1.5 max-w-md text-xs text-[#A39485]">{this.state.message}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              this.props.onRetry();
            }}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 px-3.5 py-2 text-xs font-semibold text-[#140E0A] transition hover:from-orange-400 hover:to-amber-400"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reload 3D Engine
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ---------------------------------------------------------------------------
// Procedural Sky-to-Horizon Architectural Backdrop
// ---------------------------------------------------------------------------

const ArchitecturalSkyDome: React.FC = () => {
  const skyTexture = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#2e2520'); // Warm twilight bronze zenith
    grad.addColorStop(0.24, '#6d584b'); // Soft highland dusk-bronze
    grad.addColorStop(0.41, '#cca984'); // Golden-hour sunlit sky
    grad.addColorStop(0.49, '#f6e7d4'); // Crisp warm cream-gold horizon
    grad.addColorStop(0.53, '#e4d2bc'); // Soft savanna horizon mist
    grad.addColorStop(0.62, '#302822'); // Warm charcoal-earth studio blend
    grad.addColorStop(1.0, '#14100d'); // Warm obsidian nadir
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 16, 256);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => {
    return () => {
      skyTexture?.dispose();
    };
  }, [skyTexture]);

  if (!skyTexture) return null;

  return (
    <mesh scale={[-1, 1, 1]} raycast={() => null}>
      <sphereGeometry args={[125, 24, 24]} />
      <meshBasicMaterial map={skyTexture} side={THREE.BackSide} depthWrite={false} fog={false} />
    </mesh>
  );
};

// ---------------------------------------------------------------------------
// Site Plot Ground Plane + Excavation Cutout + 1.5m Kenya Code Setback Frame
// ---------------------------------------------------------------------------

const SitePlotGround: React.FC<{
  plotLengthM: number;
  plotWidthM: number;
  footprintW: number;
  footprintD: number;
  setbackCompliant: boolean;
}> = ({ plotLengthM, plotWidthM, footprintW, footprintD, setbackCompliant }) => {
  const plotL = Math.max(8, plotLengthM);
  const plotW = Math.max(8, plotWidthM);
  const cutW = Math.min(plotL - 0.6, footprintW + 2.2);
  const cutD = Math.min(plotW - 0.6, footprintD + 2.2);

  // Plot lawn shape with a clean central excavation cutout so soil strata & footings stay visible
  const plotGeo = useMemo(() => {
    const outer = new THREE.Shape();
    outer.moveTo(-plotL / 2, -plotW / 2);
    outer.lineTo(plotL / 2, -plotW / 2);
    outer.lineTo(plotL / 2, plotW / 2);
    outer.lineTo(-plotL / 2, plotW / 2);
    outer.closePath();

    if (cutW > 0.5 && cutD > 0.5) {
      const hole = new THREE.Path();
      hole.moveTo(-cutW / 2, -cutD / 2);
      hole.lineTo(cutW / 2, -cutD / 2);
      hole.lineTo(cutW / 2, cutD / 2);
      hole.lineTo(-cutW / 2, cutD / 2);
      hole.closePath();
      outer.holes.push(hole);
    }

    const geo = new THREE.ShapeGeometry(outer);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, [plotL, plotW, cutW, cutD]);

  useEffect(() => {
    return () => {
      plotGeo.dispose();
    };
  }, [plotGeo]);

  // 1.5m Kenya Building Code 2024 Setback inner perimeter
  const setbackL = Math.max(1.5, plotL - 3.0);
  const setbackW = Math.max(1.5, plotW - 3.0);
  const setbackColor = setbackCompliant ? '#10b981' : '#ef4444';
  const setbackEmissive = setbackCompliant ? '#059669' : '#dc2626';

  return (
    <group name="site-plot-ground">
      {/* Surrounding Warm Charcoal-Earth Studio Apron */}
      <mesh position={[0, -0.06, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <ringGeometry args={[Math.hypot(plotL, plotW) * 0.52, 95, 48]} />
        <meshStandardMaterial color="#27211c" roughness={0.96} />
      </mesh>

      {/* Site Plot Lawn Surface (with central excavation cutout around house plinth) */}
      <mesh geometry={plotGeo} position={[0, -0.015, 0]} receiveShadow>
        <meshStandardMaterial color="#5d6c43" roughness={0.94} side={THREE.DoubleSide} />
      </mesh>

      {/* Outer Plot Boundary Line & 4 Corner Survey Beacons */}
      <group position={[0, 0.01, 0]}>
        <mesh position={[0, 0, plotW / 2]}>
          <boxGeometry args={[plotL + 0.08, 0.03, 0.07]} />
          <meshStandardMaterial color="#e8dfd4" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0, -plotW / 2]}>
          <boxGeometry args={[plotL + 0.08, 0.03, 0.07]} />
          <meshStandardMaterial color="#e8dfd4" roughness={0.6} />
        </mesh>
        <mesh position={[plotL / 2, 0, 0]}>
          <boxGeometry args={[0.07, 0.03, plotW]} />
          <meshStandardMaterial color="#e8dfd4" roughness={0.6} />
        </mesh>
        <mesh position={[-plotL / 2, 0, 0]}>
          <boxGeometry args={[0.07, 0.03, plotW]} />
          <meshStandardMaterial color="#e8dfd4" roughness={0.6} />
        </mesh>

        {/* 4 Ivory/Copper Kenya Survey Corner Beacons */}
        {(
          [
            [-plotL / 2, -plotW / 2],
            [plotL / 2, -plotW / 2],
            [plotL / 2, plotW / 2],
            [-plotL / 2, plotW / 2],
          ] as [number, number][]
        ).map(([bx, bz], idx) => (
          <group key={`beacon-${idx}`} position={[bx, 0.16, bz]}>
            <mesh castShadow>
              <boxGeometry args={[0.16, 0.34, 0.16]} />
              <meshStandardMaterial color="#faf6f0" roughness={0.6} />
            </mesh>
            <mesh position={[0, 0.18, 0]}>
              <boxGeometry args={[0.18, 0.05, 0.18]} />
              <meshStandardMaterial color="#ea580c" roughness={0.45} />
            </mesh>
          </group>
        ))}
      </group>

      {/* Glowing 1.5m Kenya Building Code Setback Perimeter Frame */}
      <group position={[0, 0.035, 0]} name="nca-setback-frame">
        <mesh position={[0, 0, setbackW / 2]}>
          <boxGeometry args={[setbackL + 0.07, 0.04, 0.075]} />
          <meshStandardMaterial
            color={setbackColor}
            emissive={setbackEmissive}
            emissiveIntensity={0.85}
            roughness={0.35}
          />
        </mesh>
        <mesh position={[0, 0, -setbackW / 2]}>
          <boxGeometry args={[setbackL + 0.07, 0.04, 0.075]} />
          <meshStandardMaterial
            color={setbackColor}
            emissive={setbackEmissive}
            emissiveIntensity={0.85}
            roughness={0.35}
          />
        </mesh>
        <mesh position={[setbackL / 2, 0, 0]}>
          <boxGeometry args={[0.075, 0.04, setbackW]} />
          <meshStandardMaterial
            color={setbackColor}
            emissive={setbackEmissive}
            emissiveIntensity={0.85}
            roughness={0.35}
          />
        </mesh>
        <mesh position={[-setbackL / 2, 0, 0]}>
          <boxGeometry args={[0.075, 0.04, setbackW]} />
          <meshStandardMaterial
            color={setbackColor}
            emissive={setbackEmissive}
            emissiveIntensity={0.85}
            roughness={0.35}
          />
        </mesh>
      </group>
    </group>
  );
};

// ---------------------------------------------------------------------------
// Smooth Camera Preset Controller
// ---------------------------------------------------------------------------

interface CameraControllerProps {
  preset: CameraPresetId;
  presetVersion: number;
  span: number;
  ridgeHeight: number;
  foundationDepth: number;
}

const CameraController: React.FC<CameraControllerProps> = ({
  preset,
  presetVersion,
  span,
  ridgeHeight,
  foundationDepth,
}) => {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const animating = useRef(false);
  const targetPos = useRef(new THREE.Vector3(16, 12, 16));
  const targetLook = useRef(new THREE.Vector3(0, 2.2, 0));

  useEffect(() => {
    const dist = Math.max(11, span * 1.45 + ridgeHeight * 0.75);
    const midY = Math.max(1.5, ridgeHeight * 0.42);

    switch (preset) {
      case 'isometric':
        targetPos.current.set(dist * 0.74, dist * 0.56, dist * 0.76);
        targetLook.current.set(0, midY, 0);
        break;
      case 'front':
        targetPos.current.set(0, midY + 1.2, dist * 1.05);
        targetLook.current.set(0, midY, 0);
        break;
      case 'side':
        targetPos.current.set(dist * 1.05, midY + 1.2, 0);
        targetLook.current.set(0, midY, 0);
        break;
      case 'top':
        targetPos.current.set(0.01, dist * 1.4, 0.01);
        targetLook.current.set(0, 0.5, 0);
        break;
      case 'foundation':
        targetPos.current.set(dist * 0.62, Math.max(1.1, foundationDepth * 0.4), dist * 0.68);
        targetLook.current.set(0, -foundationDepth * 0.45, 0);
        break;
    }
    animating.current = true;
  }, [preset, presetVersion, span, ridgeHeight, foundationDepth]);

  useFrame((_, delta) => {
    if (!animating.current || !controlsRef.current) return;
    const t = Math.min(1, delta * 5.2);
    camera.position.lerp(targetPos.current, t);
    controlsRef.current.target.lerp(targetLook.current, t);
    controlsRef.current.update();

    if (
      camera.position.distanceTo(targetPos.current) < 0.05 &&
      controlsRef.current.target.distanceTo(targetLook.current) < 0.05
    ) {
      animating.current = false;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.07}
      minDistance={4}
      maxDistance={85}
      maxPolarAngle={Math.PI * 0.64}
      onStart={() => {
        animating.current = false;
      }}
    />
  );
};

// ---------------------------------------------------------------------------
// Main Viewport3D Component
// ---------------------------------------------------------------------------

export const Viewport3D: React.FC<Viewport3DProps> = ({
  dimensions,
  materials,
  floorPlan,
  stage,
  onStageChange,
  renderStyle,
  onRenderStyleChange,
  showRawMasonry,
  onToggleRawMasonry,
  boq,
}) => {
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('isometric');
  const [presetVersion, setPresetVersion] = useState(0);
  const [canvasKey, setCanvasKey] = useState(0);
  const [contextLost, setContextLost] = useState(false);
  const [isPlayingBuild, setIsPlayingBuild] = useState(false);

  const triggerCameraPreset = useCallback((next: CameraPresetId) => {
    setCameraPreset(next);
    setPresetVersion((v) => v + 1);
  }, []);

  // Optional sequential auto-play through Stages 1 -> 7
  useEffect(() => {
    if (!isPlayingBuild) return;
    const timer = window.setInterval(() => {
      onStageChange((stage >= 7 ? 1 : stage + 1) as ConstructionStage);
    }, 1700);
    return () => window.clearInterval(timer);
  }, [isPlayingBuild, stage, onStageChange]);

  const footprintW = Math.max(
    1,
    floorPlan.bounds?.widthM || dimensions.footprintLengthM
  );
  const footprintD = Math.max(
    1,
    floorPlan.bounds?.depthM || dimensions.footprintWidthM
  );
  const ridgeHeightM = useMemo(
    () => computeRidgeHeightM(dimensions, floorPlan),
    [dimensions, floorPlan]
  );

  const setbackX = (dimensions.plotLengthM - footprintW) / 2;
  const setbackZ = (dimensions.plotWidthM - footprintD) / 2;
  const setbackCompliant = setbackX >= 1.499 && setbackZ >= 1.499;

  const sceneSpan = Math.max(
    footprintW,
    footprintD,
    dimensions.plotLengthM * 0.55,
    dimensions.plotWidthM * 0.55
  );
  const shadowExtent = Math.max(18, Math.max(dimensions.plotLengthM, dimensions.plotWidthM) * 0.85);

  const activeOverrideAlerts = useMemo(
    () => (boq?.overrideImpacts ?? []).filter((i) => i.severity !== 'info'),
    [boq?.overrideImpacts]
  );
  const hasCriticalOverride = activeOverrideAlerts.some((i) => i.severity === 'critical');

  const stageInfo = STAGE_METADATA[stage];

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#110F0D] select-none">
      {/* ================================================================= */}
      {/* 3D REACT THREE FIBER CANVAS WITH ERROR BOUNDARY                   */}
      {/* ================================================================= */}
      <CanvasErrorBoundary onRetry={() => setCanvasKey((k) => k + 1)}>
        {contextLost ? (
          <div className="flex h-full w-full flex-col items-center justify-center bg-[#110F0D] p-6 text-center text-[#E8DFD5]">
            <AlertTriangle className="mb-3 h-9 w-9 text-amber-400" />
            <p className="text-sm font-medium text-[#FAF6F0]">WebGL Graphics Context Lost</p>
            <button
              type="button"
              onClick={() => {
                setContextLost(false);
                setCanvasKey((k) => k + 1);
              }}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 px-3 py-1.5 text-xs font-semibold text-[#140E0A] hover:from-orange-400 hover:to-amber-400"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restore 3D Viewport
            </button>
          </div>
        ) : (
          <Canvas
            key={canvasKey}
            shadows
            dpr={[1, 2]}
            camera={{ position: [17, 13, 18], fov: 42, near: 0.15, far: 300 }}
            gl={{
              antialias: true,
              toneMapping: THREE.ACESFilmicToneMapping,
              toneMappingExposure: 1.06,
            }}
            onCreated={({ gl }) => {
              const canvas = gl.domElement;
              const onLost = (e: Event) => {
                e.preventDefault();
                setContextLost(true);
              };
              const onRestored = () => {
                setContextLost(false);
              };
              canvas.addEventListener('webglcontextlost', onLost, false);
              canvas.addEventListener('webglcontextrestored', onRestored, false);
            }}
          >
            <color attach="background" args={['#e6d4be']} />
            <fog attach="fog" args={['#e3d0b8', 46, 128]} />

            {/* Procedural Kenyan Golden-Hour Highland Sky Dome */}
            <ArchitecturalSkyDome />

            {/* Kenyan Golden-Hour Architectural Studio Lighting Rig */}
            <ambientLight intensity={0.38} color="#fff7ed" />
            <hemisphereLight args={['#ffecd2', '#4c3b2c', 0.72]} />
            <directionalLight
              position={[24, 28, 18]}
              intensity={1.72}
              color="#fff0d4"
              castShadow
              shadow-mapSize={[2048, 2048]}
              shadow-camera-left={-shadowExtent}
              shadow-camera-right={shadowExtent}
              shadow-camera-top={shadowExtent}
              shadow-camera-bottom={-shadowExtent}
              shadow-camera-near={2}
              shadow-camera-far={95}
              shadow-bias={-0.0004}
              shadow-normalBias={0.025}
            />
            <directionalLight position={[-20, 14, -16]} intensity={0.48} color="#fed7aa" />

            {/* Site Plot Ground + 1.5m Kenya Code Setback Frame */}
            <SitePlotGround
              plotLengthM={dimensions.plotLengthM}
              plotWidthM={dimensions.plotWidthM}
              footprintW={footprintW}
              footprintD={footprintD}
              setbackCompliant={setbackCompliant}
            />

            {/* Parametric Synced 3D House BIM Model */}
            <HouseModel3D
              dimensions={dimensions}
              materials={materials}
              floorPlan={floorPlan}
              stage={stage}
              renderStyle={renderStyle}
              showRawMasonry={showRawMasonry}
              boq={boq}
            />

            {/* Smooth Camera Preset & Orbit Controller */}
            <CameraController
              preset={cameraPreset}
              presetVersion={presetVersion}
              span={sceneSpan}
              ridgeHeight={ridgeHeightM}
              foundationDepth={dimensions.foundationDepthM}
            />
          </Canvas>
        )}
      </CanvasErrorBoundary>

      {/* ================================================================= */}
      {/* TOP HUD: ARCHITECTURAL TELEMETRY BADGE + CAMERA PRESETS           */}
      {/* ================================================================= */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1.5">
          <div className="pointer-events-auto rounded-xl border border-[#3B3026] bg-[#181411]/90 px-3 py-2 text-[11px] text-[#E8DFD5] shadow-xl shadow-black/40 backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="font-mono font-semibold text-orange-300 tabular-nums">
                {footprintW.toFixed(1)}m × {footprintD.toFixed(1)}m
              </span>
              <span className="text-[#4D3F33]">|</span>
              <span className="font-medium text-[#FAF6F0] tabular-nums">
                {dimensions.storeys} {dimensions.storeys === 1 ? 'Storey' : 'Storeys'}
              </span>
              <span className="text-[#4D3F33]">|</span>
              <span className="text-[#C9BEB2] tabular-nums">
                Ridge <strong className="font-mono text-[#FAF6F0]">{ridgeHeightM.toFixed(1)}m</strong>
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  setbackCompliant
                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35'
                    : 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/45'
                }`}
              >
                {setbackCompliant ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <ShieldAlert className="h-3 w-3" />
                )}
                1.5m Setback {setbackCompliant ? 'OK' : 'Breach'}
              </span>
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[#A39485]">
              <span>
                Soil: <strong className="text-[#F0E7DC]">{SOIL_LABELS[dimensions.soilType]}</strong>{' '}
                ({dimensions.foundationDepthM.toFixed(1)}m)
              </span>
              <span>•</span>
              <span>
                Wall: <strong className="text-[#F0E7DC]">{WALL_LABELS[materials.wallMaterial]}</strong>
              </span>
              <span>•</span>
              <span>
                Roof: <strong className="text-[#F0E7DC]">{ROOF_LABELS[materials.roofCover]}</strong>
              </span>
            </div>
          </div>

          {/* Override Engineering Warning Pill */}
          {activeOverrideAlerts.length > 0 && (
            <div
              className={`pointer-events-auto inline-flex w-fit items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium shadow-md backdrop-blur-md ${
                hasCriticalOverride
                  ? 'border-rose-500/60 bg-rose-950/90 text-rose-200'
                  : 'border-amber-500/55 bg-amber-950/90 text-amber-200'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>
                {activeOverrideAlerts.length} Override{' '}
                {hasCriticalOverride ? 'Structural Alert' : 'Warning'} Highlighted in 3D
              </span>
            </div>
          )}
        </div>

        {/* Camera Presets Bar */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-[#3B3026] bg-[#181411]/90 p-1 shadow-xl shadow-black/40 backdrop-blur-md">
          <span className="hidden items-center px-1.5 text-[10px] font-medium uppercase tracking-wider text-[#A39485] lg:inline-flex">
            <Camera className="mr-1 h-3 w-3 text-orange-400" />
            Cam
          </span>
          {CAMERA_PRESETS.map((p) => {
            const active = cameraPreset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => triggerCameraPreset(p.id)}
                className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                  active
                    ? 'bg-orange-500/25 text-orange-200 ring-1 ring-orange-400/55'
                    : 'text-[#C9BEB2] hover:bg-[#2A221B] hover:text-[#FAF6F0]'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ================================================================= */}
      {/* BOTTOM HUD: 7-STAGE PHASING SCRUBBER + RENDER STYLE + SURFACE     */}
      {/* ================================================================= */}
      <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex flex-col gap-2">
        <div className="pointer-events-auto flex flex-col gap-2 rounded-2xl border border-[#3B3026] bg-[#181411]/92 px-3.5 py-2.5 shadow-2xl shadow-black/50 backdrop-blur-md">
          {/* Top row of bottom HUD: Stage Title + Render Mode + Surface Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsPlayingBuild((p) => !p)}
                title={isPlayingBuild ? 'Pause build sequence' : 'Play 7-stage build sequence'}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-orange-500/20 text-orange-300 ring-1 ring-orange-500/45 transition hover:bg-orange-500/30"
              >
                {isPlayingBuild ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              </button>
              <span className="text-xs font-semibold text-[#FAF6F0]">{stageInfo.title}</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Render Style Switch (strictly mutually exclusive active copper highlight) */}
              <div
                role="group"
                aria-label="3D render style"
                className="inline-flex items-center rounded-lg border border-[#3B3026] bg-[#120F0C]/95 p-0.5 text-[11px]"
              >
                <button
                  type="button"
                  aria-pressed={renderStyle === 'realistic'}
                  onClick={() => onRenderStyleChange('realistic')}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition ${
                    renderStyle === 'realistic'
                      ? 'bg-gradient-to-r from-orange-500 to-amber-500 font-semibold text-[#140E0A] shadow-sm'
                      : 'bg-transparent font-medium text-[#C9BEB2] hover:bg-[#241D17] hover:text-[#FAF6F0]'
                  }`}
                >
                  <Eye className="h-3 w-3" />
                  Realistic
                </button>
                <button
                  type="button"
                  aria-pressed={renderStyle === 'xray_structural'}
                  onClick={() => onRenderStyleChange('xray_structural')}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition ${
                    renderStyle === 'xray_structural'
                      ? 'bg-gradient-to-r from-orange-500 to-amber-500 font-semibold text-[#140E0A] shadow-sm'
                      : 'bg-transparent font-medium text-[#C9BEB2] hover:bg-[#241D17] hover:text-[#FAF6F0]'
                  }`}
                >
                  <Scan className="h-3 w-3" />
                  X-Ray Rebar
                </button>
                <button
                  type="button"
                  aria-pressed={renderStyle === 'exploded'}
                  onClick={() => onRenderStyleChange('exploded')}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition ${
                    renderStyle === 'exploded'
                      ? 'bg-gradient-to-r from-orange-500 to-amber-500 font-semibold text-[#140E0A] shadow-sm'
                      : 'bg-transparent font-medium text-[#C9BEB2] hover:bg-[#241D17] hover:text-[#FAF6F0]'
                  }`}
                >
                  <Layers className="h-3 w-3" />
                  Exploded
                </button>
              </div>

              {/* Surface Toggle: Painted Finish vs Raw Masonry */}
              <div
                role="group"
                aria-label="Wall surface display"
                className="inline-flex items-center rounded-lg border border-[#3B3026] bg-[#120F0C]/95 p-0.5 text-[11px]"
              >
                <button
                  type="button"
                  aria-pressed={!showRawMasonry}
                  onClick={() => onToggleRawMasonry(false)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition ${
                    !showRawMasonry
                      ? 'bg-[#332921] font-semibold text-orange-200 ring-1 ring-orange-400/50 shadow-sm'
                      : 'bg-transparent font-medium text-[#C9BEB2] hover:bg-[#241D17] hover:text-[#FAF6F0]'
                  }`}
                >
                  <PaintBucket className="h-3 w-3" />
                  Painted Finish
                </button>
                <button
                  type="button"
                  aria-pressed={showRawMasonry}
                  onClick={() => onToggleRawMasonry(true)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition ${
                    showRawMasonry
                      ? 'bg-savanna-600 font-semibold text-[#FAF6F0] ring-1 ring-orange-400/50 shadow-sm'
                      : 'bg-transparent font-medium text-[#C9BEB2] hover:bg-[#241D17] hover:text-[#FAF6F0]'
                  }`}
                >
                  <Box className="h-3 w-3" />
                  Raw Masonry
                </button>
              </div>
            </div>
          </div>

          {/* Bottom row: Clickable Stage Pills 1..7 + Range Slider */}
          <div className="flex flex-col gap-1.5">
            <div className="grid grid-cols-7 gap-1">
              {([1, 2, 3, 4, 5, 6, 7] as ConstructionStage[]).map((st) => {
                const isCurrent = stage === st;
                const isBuilt = st <= stage;
                return (
                  <button
                    key={st}
                    type="button"
                    title={STAGE_METADATA[st].title}
                    onClick={() => {
                      setIsPlayingBuild(false);
                      onStageChange(st);
                    }}
                    className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1 py-1 text-[10px] font-medium transition ${
                      isCurrent
                        ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-[#140E0A] shadow-sm shadow-orange-950/50 font-semibold'
                        : isBuilt
                          ? 'bg-[#261F19]/90 text-orange-200/90 ring-1 ring-orange-500/25 hover:bg-[#332921]'
                          : 'bg-[#1D1713]/75 text-[#8E8073] hover:bg-[#261F19] hover:text-[#E8DFD5]'
                    }`}
                  >
                    <span className="font-mono">{st}</span>
                    <span className="hidden sm:inline">{STAGE_METADATA[st].short}</span>
                  </button>
                );
              })}
            </div>
            <input
              type="range"
              min={1}
              max={7}
              step={1}
              value={stage}
              aria-label="Construction stage scrubber"
              onChange={(e) => {
                setIsPlayingBuild(false);
                onStageChange(Number(e.target.value) as ConstructionStage);
              }}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#2C231C] accent-orange-500"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
