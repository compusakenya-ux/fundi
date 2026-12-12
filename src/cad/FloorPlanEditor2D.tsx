import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  DoorOpen,
  Grid2X2,
  Maximize2,
  MousePointer2,
  Plus,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  BuildingDimensions,
  FloorPlan2D,
  Opening2D,
  Room2D,
  RoomType,
  WallSegment2D,
} from '../types/building';
import {
  deriveWallsAndBoundsFromRooms,
  getWallAxis,
  getWallLength,
  snapToQuarterMeter,
} from './wallGraph';

export interface FloorPlanEditor2DProps {
  floorPlan: FloorPlan2D;
  dimensions: BuildingDimensions;
  onChangeFloorPlan: (next: FloorPlan2D) => void;
  selectedRoomId?: string | null;
  onSelectRoom?: (id: string | null) => void;
}

type EditorMode = 'select' | 'add_window' | 'add_door';
type ResizeHandle = 'se' | 'e' | 's' | 'w' | 'n';

interface RoomStyleSpec {
  label: string;
  fill: string;
  stroke: string;
  text: string;
  defaultWidth: number;
  defaultDepth: number;
}

const ROOM_STYLES: Record<RoomType, RoomStyleSpec> = {
  living: {
    label: 'Living',
    fill: 'rgba(245, 158, 11, 0.14)',
    stroke: '#f59e0b',
    text: '#FAF6F0',
    defaultWidth: 4.5,
    defaultDepth: 4.0,
  },
  bedroom: {
    label: 'Bedroom',
    fill: 'rgba(132, 169, 108, 0.16)',
    stroke: '#9cb87c',
    text: '#FAF6F0',
    defaultWidth: 3.5,
    defaultDepth: 3.25,
  },
  kitchen: {
    label: 'Kitchen',
    fill: 'rgba(234, 88, 12, 0.17)',
    stroke: '#fb923c',
    text: '#FAF6F0',
    defaultWidth: 3.25,
    defaultDepth: 3.0,
  },
  bathroom: {
    label: 'Bathroom',
    fill: 'rgba(194, 178, 152, 0.17)',
    stroke: '#d4c3aa',
    text: '#FAF6F0',
    defaultWidth: 2.25,
    defaultDepth: 2.0,
  },
  dining: {
    label: 'Dining',
    fill: 'rgba(217, 119, 6, 0.15)',
    stroke: '#f59e0b',
    text: '#FAF6F0',
    defaultWidth: 3.25,
    defaultDepth: 3.0,
  },
  study: {
    label: 'Study',
    fill: 'rgba(180, 130, 86, 0.16)',
    stroke: '#d29b68',
    text: '#FAF6F0',
    defaultWidth: 3.0,
    defaultDepth: 2.5,
  },
  veranda: {
    label: 'Veranda',
    fill: 'rgba(249, 115, 22, 0.15)',
    stroke: '#fb923c',
    text: '#FAF6F0',
    defaultWidth: 4.0,
    defaultDepth: 1.75,
  },
  corridor: {
    label: 'Corridor',
    fill: 'rgba(142, 128, 115, 0.13)',
    stroke: '#8E8073',
    text: '#E8DFD5',
    defaultWidth: 1.75,
    defaultDepth: 3.5,
  },
};

const QUICK_ADD_ROOM_TYPES: RoomType[] = [
  'bedroom',
  'living',
  'kitchen',
  'bathroom',
  'dining',
  'study',
  'veranda',
  'corridor',
];

const MIN_ROOM_SIZE = 1.5;
const SETBACK_M = 1.5;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function sanitizeClipId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

interface RoomLabelLayout {
  nameLines: string[];
  titleFont: number;
  dimLine: string | null;
  subFont: number;
}

/**
 * Dynamically fits room title + metric dimensions inside a room's interior box
 * (after wall/opening inset), wrapping multi-word names onto 2 balanced lines
 * for narrow rooms and truncating cleanly if still tight.
 */
function computeRoomLabelLayout(room: Room2D): RoomLabelLayout {
  const innerW = Math.max(0.5, room.width - 0.44);
  const innerH = Math.max(0.5, room.depth - 0.42);
  const area = room.width * room.depth;

  const cleanTokens = room.name
    .replace(/\s*\/\s*/g, ' / ')
    .split(/\s+/)
    .filter((t) => t.length > 0 && t !== '/');

  let rawLines: string[];
  if (cleanTokens.length >= 2 && room.depth >= 1.8 && room.width < 3.8) {
    let bestSplit = 1;
    let bestMaxLen = Infinity;
    for (let i = 1; i < cleanTokens.length; i++) {
      const left = cleanTokens.slice(0, i).join(' ');
      const right = cleanTokens.slice(i).join(' ');
      const maxLen = Math.max(left.length, right.length);
      if (maxLen < bestMaxLen) {
        bestMaxLen = maxLen;
        bestSplit = i;
      }
    }
    rawLines = [
      cleanTokens.slice(0, bestSplit).join(' '),
      cleanTokens.slice(bestSplit).join(' '),
    ];
  } else {
    rawLines = [room.name];
  }

  const fullDim = `${room.width.toFixed(1)}×${room.depth.toFixed(1)}m (${area.toFixed(1)} m²)`;
  const compactDim = `${room.width.toFixed(1)}×${room.depth.toFixed(1)}m`;
  const areaOnlyDim = `${area.toFixed(1)} m²`;

  let dimLine: string | null = null;
  if (innerH >= 0.92 && innerW >= 1.05) {
    if (innerW >= fullDim.length * 0.145 && innerH >= 1.15) {
      dimLine = fullDim;
    } else if (innerW >= compactDim.length * 0.155 && innerH >= 1.1) {
      dimLine = compactDim;
    } else {
      dimLine = areaOnlyDim;
    }
  }

  const longestNameChars = Math.max(1, ...rawLines.map((l) => l.length));
  const maxTitleByW = innerW / (longestNameChars * 0.6);
  const verticalSlots = rawLines.length * 1.25 + (dimLine ? 1.1 : 0.25);
  const maxTitleByH = innerH / verticalSlots;
  const titleFont = Math.max(0.16, Math.min(0.34, maxTitleByW, maxTitleByH));

  const maxCharsPerLine = Math.max(4, Math.floor(innerW / (titleFont * 0.6)));
  const nameLines = rawLines.map((line) =>
    line.length > maxCharsPerLine
      ? `${line.slice(0, Math.max(3, maxCharsPerLine - 1)).trimEnd()}…`
      : line
  );

  let subFont = 0.18;
  if (dimLine) {
    const maxSubByW = innerW / (dimLine.length * 0.64);
    subFont = Math.max(0.14, Math.min(0.24, titleFont * 0.82, maxSubByW));
    if (dimLine.length * subFont * 0.64 > innerW * 1.04) {
      dimLine = null;
    }
  }

  return { nameLines, titleFont, dimLine, subFont };
}

interface DragState {
  kind: 'move' | 'resize' | 'pan';
  roomId?: string;
  handle?: ResizeHandle;
  pointerId: number;
  startWorldX: number;
  startWorldY: number;
  startClientX: number;
  startClientY: number;
  origRoom?: Room2D;
  origPan?: { x: number; y: number };
  frozenPlotOrigin: { x: number; y: number };
}

interface WallHoverPreview {
  wall: WallSegment2D;
  ratio: number;
  worldX: number;
  worldY: number;
}

export const FloorPlanEditor2D: React.FC<FloorPlanEditor2DProps> = ({
  floorPlan,
  dimensions,
  onChangeFloorPlan,
  selectedRoomId: controlledSelectedRoomId,
  onSelectRoom,
}) => {
  const [internalSelectedRoomId, setInternalSelectedRoomId] = useState<string | null>(null);
  const selectedRoomId =
    controlledSelectedRoomId !== undefined
      ? controlledSelectedRoomId
      : internalSelectedRoomId;

  const setSelectedRoom = useCallback(
    (id: string | null) => {
      if (onSelectRoom) {
        onSelectRoom(id);
      } else {
        setInternalSelectedRoomId(id);
      }
    },
    [onSelectRoom]
  );

  const [mode, setMode] = useState<EditorMode>('select');
  const [selectedOpeningId, setSelectedOpeningId] = useState<string | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [wallPreview, setWallPreview] = useState<WallHoverPreview | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const addMenuRef = useRef<HTMLDivElement | null>(null);

  // Reset pan/zoom & opening selection when switching presets
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSelectedOpeningId(null);
    setWallPreview(null);
  }, [floorPlan.id]);

  // Close Add Room dropdown on outside click
  useEffect(() => {
    if (!addMenuOpen) return;
    const handleDocClick = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setAddMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, [addMenuOpen]);

  const { bounds, rooms, walls, openings } = floorPlan;

  // Plot boundary centered on footprint bounds (frozen during active room drag so room glides across plot)
  const computedPlotOrigin = useMemo(() => {
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    return {
      x: round2(cx - dimensions.plotLengthM / 2),
      y: round2(cy - dimensions.plotWidthM / 2),
    };
  }, [bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, dimensions.plotLengthM, dimensions.plotWidthM]);

  const plotOrigin =
    isDragging && dragRef.current
      ? dragRef.current.frozenPlotOrigin
      : computedPlotOrigin;

  const plotX = plotOrigin.x;
  const plotY = plotOrigin.y;
  const plotW = Math.max(4, dimensions.plotLengthM);
  const plotH = Math.max(4, dimensions.plotWidthM);

  // 1.5m Kenya Building Code 2024 Setback Rectangle
  const sbMinX = plotX + SETBACK_M;
  const sbMinY = plotY + SETBACK_M;
  const sbMaxX = plotX + plotW - SETBACK_M;
  const sbMaxY = plotY + plotH - SETBACK_M;
  const sbWidth = Math.max(0, sbMaxX - sbMinX);
  const sbHeight = Math.max(0, sbMaxY - sbMinY);

  const violatingRoomIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of rooms) {
      if (
        r.x < sbMinX - 0.01 ||
        r.x + r.width > sbMaxX + 0.01 ||
        r.y < sbMinY - 0.01 ||
        r.y + r.depth > sbMaxY + 0.01
      ) {
        set.add(r.id);
      }
    }
    return set;
  }, [rooms, sbMinX, sbMaxX, sbMinY, sbMaxY]);

  const hasSetbackViolation =
    violatingRoomIds.size > 0 ||
    plotW - bounds.widthM < SETBACK_M * 2 - 0.01 ||
    plotH - bounds.depthM < SETBACK_M * 2 - 0.01;

  // Dimension line offsets: keep anchored cleanly near the building (0.95m offset)
  // and lift PLOT title cleanly above both the plot top edge and building dimension pill
  const dimOffsetTop = bounds.minY - 0.95;
  const dimOffsetLeft = bounds.minX - 0.95;
  const plotHeaderY = Math.min(plotY - 0.36, dimOffsetTop - 0.72);

  // Compute viewBox in metres with generous headroom for exterior callouts & plot header
  const viewBox = useMemo(() => {
    const pad = 2.6;
    const contentMinX = Math.min(plotX, bounds.minX, dimOffsetLeft - 0.7) - pad;
    const contentMaxX = Math.max(plotX + plotW, bounds.maxX) + pad;
    const contentMinY = Math.min(plotY, bounds.minY, plotHeaderY - 0.5) - pad * 0.85;
    const contentMaxY = Math.max(plotY + plotH, bounds.maxY) + pad * 0.95;

    const baseW = Math.max(10, contentMaxX - contentMinX);
    const baseH = Math.max(8, contentMaxY - contentMinY);
    const centerX = (contentMinX + contentMaxX) / 2 + pan.x;
    const centerY = (contentMinY + contentMaxY) / 2 + pan.y;

    const vbW = baseW / zoom;
    const vbH = baseH / zoom;
    return {
      x: centerX - vbW / 2,
      y: centerY - vbH / 2,
      w: vbW,
      h: vbH,
    };
  }, [
    plotX,
    plotY,
    plotW,
    plotH,
    bounds.minX,
    bounds.maxX,
    bounds.minY,
    bounds.maxY,
    dimOffsetLeft,
    plotHeaderY,
    zoom,
    pan.x,
    pan.y,
  ]);

  const wallById = useMemo(() => {
    const map = new Map<string, WallSegment2D>();
    for (const w of walls) map.set(w.id, w);
    return map;
  }, [walls]);

  const openingStats = useMemo(() => {
    let win = 0;
    let extD = 0;
    let intD = 0;
    for (const op of openings) {
      if (op.type === 'window') {
        win += 1;
      } else {
        const w = wallById.get(op.wallId);
        const isExt = op.isExternalDoor ?? w?.isExternal ?? false;
        if (isExt) extD += 1;
        else intD += 1;
      }
    }
    return { win, extD, intD };
  }, [openings, wallById]);

  const clientToWorld = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const transformed = pt.matrixTransform(ctm.inverse());
    return { x: transformed.x, y: transformed.y };
  }, []);

  const commitRoomsChange = useCallback(
    (nextRooms: Room2D[], nextOpenings?: Opening2D[]) => {
      const derived = deriveWallsAndBoundsFromRooms(
        nextRooms,
        dimensions.wallThicknessExtM,
        dimensions.wallThicknessIntM,
        nextOpenings ?? floorPlan.openings
      );
      onChangeFloorPlan({
        ...floorPlan,
        rooms: nextRooms,
        walls: derived.walls,
        openings: derived.openings,
        bounds: derived.bounds,
      });
    },
    [dimensions.wallThicknessExtM, dimensions.wallThicknessIntM, floorPlan, onChangeFloorPlan]
  );

  // Add a new room of chosen type flush next to the footprint
  const handleAddRoom = useCallback(
    (type: RoomType) => {
      const style = ROOM_STYLES[type];
      const existingOfType = rooms.filter((r) => r.type === type).length;
      const name =
        existingOfType === 0
          ? style.label
          : `${style.label} ${existingOfType + 1}`;

      const newW = style.defaultWidth;
      const newD = style.defaultDepth;

      let newX = snapToQuarterMeter(bounds.maxX);
      let newY = snapToQuarterMeter(bounds.minY);
      if (newX + newW > sbMaxX && bounds.maxY + newD <= sbMaxY + 2) {
        newX = snapToQuarterMeter(bounds.minX);
        newY = snapToQuarterMeter(bounds.maxY);
      }

      const newRoom: Room2D = {
        id: `room-${type}-${Date.now().toString(36)}`,
        name,
        type,
        x: newX,
        y: newY,
        width: newW,
        depth: newD,
        floor: 0,
      };

      const nextRooms = [...rooms, newRoom];
      commitRoomsChange(nextRooms);
      setSelectedRoom(newRoom.id);
      setSelectedOpeningId(null);
      setMode('select');
      setAddMenuOpen(false);
    },
    [rooms, bounds.maxX, bounds.minX, bounds.minY, bounds.maxY, sbMaxX, sbMaxY, commitRoomsChange, setSelectedRoom]
  );

  const handleDeleteSelectedRoom = useCallback(() => {
    if (!selectedRoomId || rooms.length <= 1) return;
    const nextRooms = rooms.filter((r) => r.id !== selectedRoomId);
    commitRoomsChange(nextRooms);
    setSelectedRoom(null);
  }, [selectedRoomId, rooms, commitRoomsChange, setSelectedRoom]);

  const handleDeleteOpening = useCallback(
    (openingId: string) => {
      const nextOpenings = openings.filter((o) => o.id !== openingId);
      onChangeFloorPlan({
        ...floorPlan,
        openings: nextOpenings,
      });
      if (selectedOpeningId === openingId) {
        setSelectedOpeningId(null);
      }
    },
    [openings, floorPlan, onChangeFloorPlan, selectedOpeningId]
  );

  // Keyboard shortcuts (Delete / Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        setMode('select');
        setSelectedOpeningId(null);
        setWallPreview(null);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedOpeningId) {
          e.preventDefault();
          handleDeleteOpening(selectedOpeningId);
        } else if (selectedRoomId && rooms.length > 1) {
          e.preventDefault();
          handleDeleteSelectedRoom();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedOpeningId, selectedRoomId, rooms.length, handleDeleteOpening, handleDeleteSelectedRoom]);

  // Project a world point onto a wall segment
  const projectPointOnWall = useCallback(
    (wall: WallSegment2D, wx: number, wy: number) => {
      const dx = wall.end.x - wall.start.x;
      const dy = wall.end.y - wall.start.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-6) return { ratio: 0.5, px: wall.start.x, py: wall.start.y, dist: Infinity };
      const rawT = ((wx - wall.start.x) * dx + (wy - wall.start.y) * dy) / lenSq;
      const clampedT = Math.max(0.15, Math.min(0.85, rawT));
      const px = wall.start.x + dx * clampedT;
      const py = wall.start.y + dy * clampedT;
      const dist = Math.hypot(wx - px, wy - py);
      return { ratio: clampedT, px, py, dist };
    },
    []
  );

  const handlePlaceOpeningOnWall = useCallback(
    (wall: WallSegment2D, clientX: number, clientY: number) => {
      const len = getWallLength(wall);
      if (len < 0.7) return;
      const world = clientToWorld(clientX, clientY);
      const { ratio } = projectPointOnWall(wall, world.x, world.y);

      const isWindow = mode === 'add_window';
      const defaultW = isWindow ? 1.5 : wall.isExternal ? 1.0 : 0.9;
      const widthM = round2(Math.min(defaultW, Math.max(0.6, len - 0.25)));
      const halfRatio = widthM / (2 * len);
      const minR = Math.min(0.5, Math.max(0.15, halfRatio + 0.03));
      const maxR = Math.max(0.5, Math.min(0.85, 1 - halfRatio - 0.03));
      const safeRatio =
        minR >= maxR ? 0.5 : Math.max(minR, Math.min(maxR, ratio));

      const newOpening: Opening2D = {
        id: `op-${isWindow ? 'w' : 'd'}-${Date.now().toString(36)}`,
        wallId: wall.id,
        type: isWindow ? 'window' : 'door',
        offsetRatio: Math.round(safeRatio * 1000) / 1000,
        widthM,
        heightM: isWindow ? 1.2 : 2.1,
        sillHeightM: isWindow ? 0.9 : 0,
        isExternalDoor: isWindow ? undefined : wall.isExternal,
      };

      onChangeFloorPlan({
        ...floorPlan,
        openings: [...openings, newOpening],
      });
      setSelectedOpeningId(newOpening.id);
    },
    [mode, clientToWorld, projectPointOnWall, floorPlan, openings, onChangeFloorPlan]
  );

  // Pointer interactions on SVG canvas
  const handleRoomPointerDown = useCallback(
    (e: React.PointerEvent, room: Room2D) => {
      if (mode !== 'select') return;
      e.stopPropagation();
      setSelectedRoom(room.id);
      setSelectedOpeningId(null);

      const world = clientToWorld(e.clientX, e.clientY);
      dragRef.current = {
        kind: 'move',
        roomId: room.id,
        pointerId: e.pointerId,
        startWorldX: world.x,
        startWorldY: world.y,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origRoom: { ...room },
        frozenPlotOrigin: { ...computedPlotOrigin },
      };
      setIsDragging(true);
      svgRef.current?.setPointerCapture(e.pointerId);
    },
    [mode, setSelectedRoom, clientToWorld, computedPlotOrigin]
  );

  const handleResizePointerDown = useCallback(
    (e: React.PointerEvent, room: Room2D, handle: ResizeHandle) => {
      if (mode !== 'select') return;
      e.stopPropagation();
      const world = clientToWorld(e.clientX, e.clientY);
      dragRef.current = {
        kind: 'resize',
        roomId: room.id,
        handle,
        pointerId: e.pointerId,
        startWorldX: world.x,
        startWorldY: world.y,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origRoom: { ...room },
        frozenPlotOrigin: { ...computedPlotOrigin },
      };
      setIsDragging(true);
      svgRef.current?.setPointerCapture(e.pointerId);
    },
    [mode, clientToWorld, computedPlotOrigin]
  );

  const handleBackgroundPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (mode !== 'select') return;
      setSelectedRoom(null);
      setSelectedOpeningId(null);
      const world = clientToWorld(e.clientX, e.clientY);
      dragRef.current = {
        kind: 'pan',
        pointerId: e.pointerId,
        startWorldX: world.x,
        startWorldY: world.y,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPan: { ...pan },
        frozenPlotOrigin: { ...computedPlotOrigin },
      };
      setIsDragging(true);
      svgRef.current?.setPointerCapture(e.pointerId);
    },
    [mode, setSelectedRoom, clientToWorld, pan, computedPlotOrigin]
  );

  const handleSvgPointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const drag = dragRef.current;

      // Update opening placement hover ghost when in + Window / + Door mode
      if (!drag && (mode === 'add_window' || mode === 'add_door')) {
        const world = clientToWorld(e.clientX, e.clientY);
        let closest: WallHoverPreview | null = null;
        let bestDist = 0.6;
        for (const w of walls) {
          if (getWallLength(w) < 0.7) continue;
          const proj = projectPointOnWall(w, world.x, world.y);
          if (proj.dist < bestDist) {
            bestDist = proj.dist;
            closest = {
              wall: w,
              ratio: proj.ratio,
              worldX: proj.px,
              worldY: proj.py,
            };
          }
        }
        setWallPreview(closest);
        return;
      }

      if (!drag) return;

      if (drag.kind === 'pan' && drag.origPan && svgRef.current) {
        const rect = svgRef.current.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const scaleX = viewBox.w / rect.width;
          const scaleY = viewBox.h / rect.height;
          const dxWorld = (e.clientX - drag.startClientX) * scaleX;
          const dyWorld = (e.clientY - drag.startClientY) * scaleY;
          setPan({
            x: drag.origPan.x - dxWorld,
            y: drag.origPan.y - dyWorld,
          });
        }
        return;
      }

      if (!drag.origRoom || !drag.roomId) return;
      const world = clientToWorld(e.clientX, e.clientY);
      const dx = world.x - drag.startWorldX;
      const dy = world.y - drag.startWorldY;
      const orig = drag.origRoom;

      if (drag.kind === 'move') {
        const nextX = snapToQuarterMeter(orig.x + dx);
        const nextY = snapToQuarterMeter(orig.y + dy);
        const current = rooms.find((r) => r.id === drag.roomId);
        if (current && current.x === nextX && current.y === nextY) return;

        const nextRooms = rooms.map((r) =>
          r.id === drag.roomId ? { ...r, x: nextX, y: nextY } : r
        );
        commitRoomsChange(nextRooms);
        return;
      }

      if (drag.kind === 'resize' && drag.handle) {
        let nextX = orig.x;
        let nextY = orig.y;
        let nextW = orig.width;
        let nextD = orig.depth;

        if (drag.handle === 'se' || drag.handle === 'e') {
          nextW = Math.max(MIN_ROOM_SIZE, snapToQuarterMeter(orig.width + dx));
        }
        if (drag.handle === 'se' || drag.handle === 's') {
          nextD = Math.max(MIN_ROOM_SIZE, snapToQuarterMeter(orig.depth + dy));
        }
        if (drag.handle === 'w') {
          const rightEdge = orig.x + orig.width;
          const candidateX = Math.min(
            rightEdge - MIN_ROOM_SIZE,
            snapToQuarterMeter(orig.x + dx)
          );
          nextX = candidateX;
          nextW = round2(rightEdge - candidateX);
        }
        if (drag.handle === 'n') {
          const bottomEdge = orig.y + orig.depth;
          const candidateY = Math.min(
            bottomEdge - MIN_ROOM_SIZE,
            snapToQuarterMeter(orig.y + dy)
          );
          nextY = candidateY;
          nextD = round2(bottomEdge - candidateY);
        }

        const current = rooms.find((r) => r.id === drag.roomId);
        if (
          current &&
          current.x === nextX &&
          current.y === nextY &&
          current.width === nextW &&
          current.depth === nextD
        ) {
          return;
        }

        const nextRooms = rooms.map((r) =>
          r.id === drag.roomId
            ? { ...r, x: nextX, y: nextY, width: nextW, depth: nextD }
            : r
        );
        commitRoomsChange(nextRooms);
      }
    },
    [mode, walls, clientToWorld, projectPointOnWall, viewBox.w, viewBox.h, rooms, commitRoomsChange]
  );

  const handleSvgPointerUp = useCallback((e: React.PointerEvent<SVGSVGElement>) => {
    if (dragRef.current) {
      try {
        svgRef.current?.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture already released
      }
      dragRef.current = null;
      setIsDragging(false);
    }
  }, []);

  const handleWheel = useCallback((e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setZoom((z) => Math.max(0.5, Math.min(3.5, round2(z * factor))));
  }, []);

  const handleZoomIn = () => setZoom((z) => Math.min(3.5, round2(z * 1.2)));
  const handleZoomOut = () => setZoom((z) => Math.max(0.5, round2(z / 1.2)));
  const handleFitView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // Compute SVG geometry for an opening on a wall
  const renderOpening = (op: Opening2D, isGhost = false) => {
    const wall = wallById.get(op.wallId);
    if (!wall) return null;
    const axis = getWallAxis(wall);
    const cx = wall.start.x + (wall.end.x - wall.start.x) * op.offsetRatio;
    const cy = wall.start.y + (wall.end.y - wall.start.y) * op.offsetRatio;
    const half = op.widthM / 2;
    const thick = Math.max(0.16, wall.thicknessM);
    const isSelected = !isGhost && selectedOpeningId === op.id;

    if (op.type === 'window') {
      const x1 = axis === 'h' ? cx - half : cx;
      const y1 = axis === 'h' ? cy : cy - half;
      const x2 = axis === 'h' ? cx + half : cx;
      const y2 = axis === 'h' ? cy : cy + half;
      const nx = axis === 'h' ? 0 : 1;
      const ny = axis === 'h' ? 1 : 0;
      const gOff = thick * 0.28;

      return (
        <g
          key={op.id}
          className={isGhost ? 'pointer-events-none opacity-80' : 'cursor-pointer'}
          onClick={(e) => {
            if (isGhost || mode !== 'select') return;
            e.stopPropagation();
            setSelectedOpeningId(op.id);
            setSelectedRoom(null);
          }}
        >
          {/* Clear wall opening mask matching Warm Obsidian canvas */}
          <line
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke="#13100E"
            strokeWidth={thick + 0.06}
            strokeLinecap="butt"
          />
          {/* Window sill / outer frame box */}
          <rect
            x={axis === 'h' ? x1 : cx - thick / 2}
            y={axis === 'h' ? cy - thick / 2 : y1}
            width={axis === 'h' ? op.widthM : thick}
            height={axis === 'h' ? thick : op.widthM}
            fill="rgba(251, 191, 36, 0.20)"
            stroke={isSelected ? '#f97316' : '#fbbf24'}
            strokeWidth={isSelected ? 0.065 : 0.045}
          />
          {/* Double architectural glazing lines */}
          <line
            x1={x1 + nx * gOff}
            y1={y1 + ny * gOff}
            x2={x2 + nx * gOff}
            y2={y2 + ny * gOff}
            stroke={isSelected ? '#fed7aa' : '#fde68a'}
            strokeWidth={0.03}
          />
          <line
            x1={x1 - nx * gOff}
            y1={y1 - ny * gOff}
            x2={x2 - nx * gOff}
            y2={y2 - ny * gOff}
            stroke={isSelected ? '#fed7aa' : '#fde68a'}
            strokeWidth={0.03}
          />
          {/* Hitbox */}
          {!isGhost && (
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="transparent"
              strokeWidth={0.45}
            />
          )}
          {/* Quick delete badge when selected */}
          {isSelected && (
            <g
              transform={`translate(${cx + (axis === 'h' ? 0 : 0.45)}, ${cy - (axis === 'h' ? 0.45 : 0)})`}
              onClick={(e) => {
                e.stopPropagation();
                handleDeleteOpening(op.id);
              }}
              className="cursor-pointer"
            >
              <circle r={0.28} fill="#ef4444" stroke="#13100E" strokeWidth={0.05} />
              <line x1={-0.1} y1={-0.1} x2={0.1} y2={0.1} stroke="#FAF6F0" strokeWidth={0.06} strokeLinecap="round" />
              <line x1={0.1} y1={-0.1} x2={-0.1} y2={0.1} stroke="#FAF6F0" strokeWidth={0.06} strokeLinecap="round" />
            </g>
          )}
        </g>
      );
    }

    // Door with quarter-circle architectural swing arc
    const isExtDoor = op.isExternalDoor ?? wall.isExternal;
    const doorColor = isSelected ? '#fed7aa' : isExtDoor ? '#f97316' : '#fb923c';
    const r = op.widthM;

    const fpCx = (bounds.minX + bounds.maxX) / 2;
    const fpCy = (bounds.minY + bounds.maxY) / 2;

    let hingeX: number;
    let hingeY: number;
    let jambX: number;
    let jambY: number;
    let leafEndX: number;
    let leafEndY: number;
    let sweepFlag: 0 | 1;

    if (axis === 'h') {
      hingeX = cx - half;
      hingeY = cy;
      jambX = cx + half;
      jambY = cy;
      const swingDir = cy <= fpCy ? 1 : -1;
      leafEndX = hingeX;
      leafEndY = hingeY + swingDir * r;
      sweepFlag = swingDir > 0 ? 1 : 0;
    } else {
      hingeX = cx;
      hingeY = cy - half;
      jambX = cx;
      jambY = cy + half;
      const swingDir = cx <= fpCx ? 1 : -1;
      leafEndX = hingeX + swingDir * r;
      leafEndY = hingeY;
      sweepFlag = swingDir > 0 ? 0 : 1;
    }

    const arcPath = `M ${jambX} ${jambY} A ${r} ${r} 0 0 ${sweepFlag} ${leafEndX} ${leafEndY}`;

    return (
      <g
        key={op.id}
        className={isGhost ? 'pointer-events-none opacity-80' : 'cursor-pointer'}
        onClick={(e) => {
          if (isGhost || mode !== 'select') return;
          e.stopPropagation();
          setSelectedOpeningId(op.id);
          setSelectedRoom(null);
        }}
      >
        {/* Clear wall break */}
        <line
          x1={hingeX}
          y1={hingeY}
          x2={jambX}
          y2={jambY}
          stroke="#13100E"
          strokeWidth={thick + 0.08}
          strokeLinecap="butt"
        />
        {/* Quarter-circle door swing arc */}
        <path
          d={arcPath}
          fill="rgba(249, 115, 22, 0.08)"
          stroke={doorColor}
          strokeWidth={0.035}
          strokeDasharray="0.1 0.07"
        />
        {/* Door leaf panel */}
        <line
          x1={hingeX}
          y1={hingeY}
          x2={leafEndX}
          y2={leafEndY}
          stroke={doorColor}
          strokeWidth={isSelected ? 0.08 : 0.06}
          strokeLinecap="round"
        />
        {/* Hinge dot */}
        <circle cx={hingeX} cy={hingeY} r={0.06} fill={doorColor} />
        {/* Generous click hitbox */}
        {!isGhost && (
          <line
            x1={hingeX}
            y1={hingeY}
            x2={jambX}
            y2={jambY}
            stroke="transparent"
            strokeWidth={0.5}
          />
        )}
        {/* Quick delete badge when selected */}
        {isSelected && (
          <g
            transform={`translate(${cx + (axis === 'h' ? 0 : 0.45)}, ${cy - (axis === 'h' ? 0.45 : 0)})`}
            onClick={(e) => {
              e.stopPropagation();
              handleDeleteOpening(op.id);
            }}
            className="cursor-pointer"
          >
            <circle r={0.28} fill="#ef4444" stroke="#13100E" strokeWidth={0.05} />
            <line x1={-0.1} y1={-0.1} x2={0.1} y2={0.1} stroke="#FAF6F0" strokeWidth={0.06} strokeLinecap="round" />
            <line x1={0.1} y1={-0.1} x2={-0.1} y2={0.1} stroke="#FAF6F0" strokeWidth={0.06} strokeLinecap="round" />
          </g>
        )}
      </g>
    );
  };

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.id === selectedRoomId) ?? null,
    [rooms, selectedRoomId]
  );

  // Ghost preview opening while placing window/door
  const ghostOpening: Opening2D | null = useMemo(() => {
    if (!wallPreview || (mode !== 'add_window' && mode !== 'add_door')) {
      return null;
    }
    const isWin = mode === 'add_window';
    const len = getWallLength(wallPreview.wall);
    const defaultW = isWin ? 1.5 : wallPreview.wall.isExternal ? 1.0 : 0.9;
    return {
      id: '__ghost__',
      wallId: wallPreview.wall.id,
      type: isWin ? 'window' : 'door',
      offsetRatio: wallPreview.ratio,
      widthM: round2(Math.min(defaultW, Math.max(0.6, len - 0.25))),
      heightM: isWin ? 1.2 : 2.1,
      sillHeightM: isWin ? 0.9 : 0,
      isExternalDoor: isWin ? undefined : wallPreview.wall.isExternal,
    };
  }, [wallPreview, mode]);

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#13100E] text-[#FAF6F0] select-none">
      {/* Sleek Single-Row Interactive CAD Toolbar — Warm Espresso & Sena Sunset Copper */}
      <div className="z-20 flex shrink-0 items-center justify-between gap-1.5 border-b border-[#332A22] bg-[#1A1613]/95 px-2 py-1.5 backdrop-blur-sm">
        {/* Left: Mode Switcher + Add Room + Delete */}
        <div className="flex min-w-0 items-center gap-1">
          <div className="flex shrink-0 items-center rounded-md border border-[#332A22] bg-[#120F0D] p-0.5">
            <button
              type="button"
              onClick={() => {
                setMode('select');
                setWallPreview(null);
              }}
              className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap transition ${
                mode === 'select'
                  ? 'bg-orange-500/20 text-orange-300 ring-1 ring-orange-500/50'
                  : 'text-[#A8998A] hover:text-[#FAF6F0]'
              }`}
              title="Select, move, and resize rooms (Snap 0.25m)"
            >
              <MousePointer2 className="h-3.5 w-3.5 shrink-0" />
              <span>Select</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('add_window');
                setSelectedOpeningId(null);
              }}
              className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap transition ${
                mode === 'add_window'
                  ? 'bg-orange-500/25 text-orange-200 ring-1 ring-orange-400/55'
                  : 'text-[#A8998A] hover:text-[#FAF6F0]'
              }`}
              title="Click any wall to add a window"
            >
              <Grid2X2 className="h-3.5 w-3.5 shrink-0" />
              <span>+Win</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('add_door');
                setSelectedOpeningId(null);
              }}
              className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap transition ${
                mode === 'add_door'
                  ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/55'
                  : 'text-[#A8998A] hover:text-[#FAF6F0]'
              }`}
              title="Click any wall to add a door"
            >
              <DoorOpen className="h-3.5 w-3.5 shrink-0" />
              <span>+Door</span>
            </button>
          </div>

          {/* Quick Add Room Dropdown */}
          <div className="relative shrink-0" ref={addMenuRef}>
            <button
              type="button"
              onClick={() => setAddMenuOpen((prev) => !prev)}
              className="flex items-center gap-1 rounded-md border border-orange-500/40 bg-orange-500/15 px-2 py-1 text-[11px] font-medium text-orange-300 whitespace-nowrap transition hover:bg-orange-500/25"
              title="Add a new room to the floor plan"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>Room</span>
              <ChevronDown className="h-3 w-3 shrink-0 opacity-80" />
            </button>
            {addMenuOpen && (
              <div className="absolute left-0 top-full z-30 mt-1.5 w-44 rounded-lg border border-[#46392E] bg-[#1E1915]/95 p-1 shadow-xl backdrop-blur-md">
                {QUICK_ADD_ROOM_TYPES.map((rt) => {
                  const st = ROOM_STYLES[rt];
                  return (
                    <button
                      key={rt}
                      type="button"
                      onClick={() => handleAddRoom(rt)}
                      className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs text-[#FAF6F0] transition hover:bg-[#2C241E]"
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-sm border"
                          style={{
                            backgroundColor: st.fill,
                            borderColor: st.stroke,
                          }}
                        />
                        <span>{st.label}</span>
                      </span>
                      <span className="font-mono text-[10px] text-[#A8998A]">
                        {st.defaultWidth}×{st.defaultDepth}m
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Delete Selected Room / Opening */}
          <button
            type="button"
            disabled={(!selectedRoomId || rooms.length <= 1) && !selectedOpeningId}
            onClick={() => {
              if (selectedOpeningId) {
                handleDeleteOpening(selectedOpeningId);
              } else {
                handleDeleteSelectedRoom();
              }
            }}
            className="flex shrink-0 items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 whitespace-nowrap transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-35"
            title={
              selectedOpeningId
                ? 'Delete selected opening (Del)'
                : rooms.length <= 1
                  ? 'At least one room is required'
                  : 'Delete selected room (Del)'
            }
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            <span>Del</span>
          </button>
        </div>

        {/* Right: Compact Zoom Controls */}
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={handleZoomOut}
            className="rounded border border-[#332A22] bg-[#120F0D] p-1 text-[#C9BEB2] transition hover:border-orange-500/40 hover:text-[#FAF6F0]"
            title="Zoom Out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span
            className="w-9 text-center font-mono text-[10px] text-[#C9BEB2] tabular-nums"
            title="Metric grid snap: 0.25m"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            className="rounded border border-[#332A22] bg-[#120F0D] p-1 text-[#C9BEB2] transition hover:border-orange-500/40 hover:text-[#FAF6F0]"
            title="Zoom In"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitView}
            className="rounded border border-[#332A22] bg-[#120F0D] p-1 text-[#C9BEB2] transition hover:border-orange-500/40 hover:text-[#FAF6F0]"
            title="Fit Plan to View"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Mode Hint Banner (when placing windows or doors) */}
      {(mode === 'add_window' || mode === 'add_door') && (
        <div className="pointer-events-none absolute left-1/2 top-12 z-20 -translate-x-1/2 rounded-full border border-orange-500/45 bg-[#1A1613]/95 px-3 py-1 text-[11px] font-medium text-orange-200 shadow-lg backdrop-blur">
          Click any wall to place a {mode === 'add_window' ? 'window (1.5m × 1.2m)' : 'door'} • Press Esc to finish
        </div>
      )}

      {/* Selected Room Floating Pill */}
      {selectedRoom && mode === 'select' && (
        <div className="pointer-events-none absolute right-2.5 top-12 z-20 flex items-center gap-2 rounded-lg border border-[#46392E] bg-[#1A1613]/90 px-2.5 py-1 text-[11px] text-[#FAF6F0] shadow-lg backdrop-blur">
          <span
            className="h-2.5 w-2.5 rounded-sm"
            style={{ backgroundColor: ROOM_STYLES[selectedRoom.type].stroke }}
          />
          <span className="font-semibold">{selectedRoom.name}</span>
          <span className="font-mono text-[#C9BEB2]">
            {selectedRoom.width.toFixed(2)}×{selectedRoom.depth.toFixed(2)}m (
            {(selectedRoom.width * selectedRoom.depth).toFixed(1)} m²)
          </span>
        </div>
      )}

      {/* Main Architectural Metric SVG Canvas */}
      <div className="relative flex-1 overflow-hidden">
        <svg
          ref={svgRef}
          className={`h-full w-full touch-none ${
            mode === 'select'
              ? isDragging
                ? 'cursor-grabbing'
                : 'cursor-grab'
              : 'cursor-crosshair'
          }`}
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
          preserveAspectRatio="xMidYMid meet"
          onPointerDown={handleBackgroundPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerCancel={handleSvgPointerUp}
          onPointerLeave={() => setWallPreview(null)}
          onWheel={handleWheel}
        >
          <defs>
            {/* 0.25m Minor Warm Sand Grid */}
            <pattern
              id="cad-grid-minor"
              width="0.25"
              height="0.25"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 0.25 0 L 0 0 0 0.25"
                fill="none"
                stroke="#26201B"
                strokeWidth="0.016"
              />
            </pattern>
            {/* 1.0m Major Warm Bronze-Sand Grid */}
            <pattern
              id="cad-grid-major"
              width="1"
              height="1"
              patternUnits="userSpaceOnUse"
            >
              <rect width="1" height="1" fill="url(#cad-grid-minor)" />
              <path
                d="M 1 0 L 0 0 0 1"
                fill="none"
                stroke="#382F27"
                strokeWidth="0.028"
              />
            </pattern>
            {/* Subtle warm copper diagonal hatch for Veranda */}
            <pattern
              id="cad-veranda-hatch"
              width="0.5"
              height="0.5"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="0.5"
                stroke="rgba(251, 146, 60, 0.18)"
                strokeWidth="0.03"
              />
            </pattern>
            {/* Per-room clipPaths inset inside wall thickness so labels NEVER bleed over walls */}
            {rooms.map((room) => {
              const inset = 0.16;
              return (
                <clipPath
                  key={`clip-${room.id}`}
                  id={`cad-room-clip-${sanitizeClipId(room.id)}`}
                >
                  <rect
                    x={room.x + inset}
                    y={room.y + inset}
                    width={Math.max(0.1, room.width - inset * 2)}
                    height={Math.max(0.1, room.depth - inset * 2)}
                  />
                </clipPath>
              );
            })}
          </defs>

          {/* Infinite Warm Obsidian Grid Backdrop */}
          <rect
            x={viewBox.x - 100}
            y={viewBox.y - 100}
            width={viewBox.w + 200}
            height={viewBox.h + 200}
            fill="url(#cad-grid-major)"
          />

          {/* Plot Boundary & Plot Header (cleanly positioned above plot & dimension lines) */}
          <g>
            <rect
              x={plotX}
              y={plotY}
              width={plotW}
              height={plotH}
              fill="rgba(26, 22, 19, 0.52)"
              stroke="#57483C"
              strokeWidth={0.07}
            />
            <text
              x={plotX}
              y={plotHeaderY}
              fill="#A8998A"
              fontSize={0.36}
              fontFamily="JetBrains Mono, monospace"
              fontWeight={600}
              className="pointer-events-none"
            >
              PLOT {plotW.toFixed(1)}m × {plotH.toFixed(1)}m ({(plotW * plotH).toFixed(0)} m²)
            </text>
          </g>

          {/* 1.5m Kenya National Building Code Setback Line (Emerald Pass / Red Breach) */}
          {sbWidth > 0 && sbHeight > 0 && (
            <g>
              <rect
                x={sbMinX}
                y={sbMinY}
                width={sbWidth}
                height={sbHeight}
                fill={hasSetbackViolation ? 'rgba(239, 68, 68, 0.06)' : 'none'}
                stroke={hasSetbackViolation ? '#ef4444' : '#10b981'}
                strokeWidth={hasSetbackViolation ? 0.08 : 0.055}
                strokeDasharray="0.35 0.22"
              />
              <text
                x={sbMaxX - 0.2}
                y={sbMaxY - 0.22}
                textAnchor="end"
                fill={hasSetbackViolation ? '#f87171' : '#34d399'}
                fontSize={0.3}
                fontFamily="JetBrains Mono, monospace"
                fontWeight={600}
                className="pointer-events-none"
              >
                {hasSetbackViolation
                  ? '1.5m NCA SETBACK VIOLATION'
                  : '1.5m KENYA CODE SETBACK'}
              </text>
            </g>
          )}

          {/* Warm Architectural Room Fills & Clipped Dynamic Labels */}
          <g>
            {rooms.map((room) => {
              const st = ROOM_STYLES[room.type] ?? ROOM_STYLES.living;
              const isSelected = room.id === selectedRoomId;
              const isViolating = violatingRoomIds.has(room.id);
              const cx = room.x + room.width / 2;
              const cy = room.y + room.depth / 2;
              const label = computeRoomLabelLayout(room);
              const lineGap = label.titleFont * 1.18;
              const dimGap = label.dimLine ? label.subFont * 1.35 : 0;
              const blockHeight =
                (label.nameLines.length - 1) * lineGap +
                (label.dimLine ? label.titleFont * 0.55 + dimGap * 0.65 : 0);
              const firstLineY = cy - blockHeight / 2;

              return (
                <g
                  key={room.id}
                  onPointerDown={(e) => handleRoomPointerDown(e, room)}
                  className={mode === 'select' ? 'cursor-move' : 'cursor-crosshair'}
                >
                  <rect
                    x={room.x}
                    y={room.y}
                    width={room.width}
                    height={room.depth}
                    fill={st.fill}
                    stroke={
                      isViolating
                        ? '#ef4444'
                        : isSelected
                          ? '#f97316'
                          : st.stroke
                    }
                    strokeWidth={isSelected ? 0.09 : isViolating ? 0.08 : 0.03}
                    strokeOpacity={isSelected || isViolating ? 1 : 0.45}
                  />
                  {room.type === 'veranda' && (
                    <rect
                      x={room.x}
                      y={room.y}
                      width={room.width}
                      height={room.depth}
                      fill="url(#cad-veranda-hatch)"
                      className="pointer-events-none"
                    />
                  )}

                  {/* Clipped Room Label Group — guaranteed never to bleed across walls */}
                  <g
                    clipPath={`url(#cad-room-clip-${sanitizeClipId(room.id)})`}
                    className="pointer-events-none"
                  >
                    {label.nameLines.map((lineText, idx) => (
                      <text
                        key={idx}
                        x={cx}
                        y={firstLineY + idx * lineGap}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={isViolating ? '#fecaca' : st.text}
                        fontSize={label.titleFont}
                        fontWeight={600}
                      >
                        {lineText}
                      </text>
                    ))}
                    {label.dimLine && (
                      <text
                        x={cx}
                        y={
                          firstLineY +
                          (label.nameLines.length - 1) * lineGap +
                          label.titleFont * 0.62 +
                          label.subFont * 0.55
                        }
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#C9BEB2"
                        fontSize={label.subFont}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {label.dimLine}
                      </text>
                    )}
                  </g>
                </g>
              );
            })}
          </g>

          {/* Derived Structural Walls (200mm Warm Ivory Ext vs 150mm Warm Stone Int) */}
          <g>
            {walls.map((wall) => {
              const isHovered = wallPreview?.wall.id === wall.id;
              return (
                <g key={wall.id}>
                  <line
                    x1={wall.start.x}
                    y1={wall.start.y}
                    x2={wall.end.x}
                    y2={wall.end.y}
                    stroke={
                      isHovered
                        ? mode === 'add_window'
                          ? '#fbbf24'
                          : '#f97316'
                        : wall.isExternal
                          ? '#EFE7DC'
                          : '#A8998A'
                    }
                    strokeWidth={wall.thicknessM}
                    strokeLinecap="square"
                  />
                  {/* Generous interactive wall hit target in + Window / + Door mode */}
                  {(mode === 'add_window' || mode === 'add_door') && (
                    <line
                      x1={wall.start.x}
                      y1={wall.start.y}
                      x2={wall.end.x}
                      y2={wall.end.y}
                      stroke="transparent"
                      strokeWidth={0.55}
                      className="cursor-crosshair"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePlaceOpeningOnWall(wall, e.clientX, e.clientY);
                      }}
                    />
                  )}
                </g>
              );
            })}
          </g>

          {/* Openings (Windows & Doors) */}
          <g>
            {openings.map((op) => renderOpening(op, false))}
            {ghostOpening && renderOpening(ghostOpening, true)}
          </g>

          {/* Sena Sunset Copper Resize Handles for Selected Room */}
          {selectedRoom && mode === 'select' && (
            <g>
              {/* Selection glow ring */}
              <rect
                x={selectedRoom.x}
                y={selectedRoom.y}
                width={selectedRoom.width}
                height={selectedRoom.depth}
                fill="none"
                stroke="#f97316"
                strokeWidth={0.075}
                strokeDasharray="0.22 0.14"
                className="pointer-events-none"
              />
              {/* Bottom-right corner resize handle */}
              <rect
                x={selectedRoom.x + selectedRoom.width - 0.22}
                y={selectedRoom.y + selectedRoom.depth - 0.22}
                width={0.44}
                height={0.44}
                rx={0.07}
                fill="#f97316"
                stroke="#13100E"
                strokeWidth={0.06}
                className="cursor-nwse-resize"
                onPointerDown={(e) => handleResizePointerDown(e, selectedRoom, 'se')}
              />
              {/* Right edge handle */}
              <rect
                x={selectedRoom.x + selectedRoom.width - 0.14}
                y={selectedRoom.y + selectedRoom.depth / 2 - 0.24}
                width={0.28}
                height={0.48}
                rx={0.06}
                fill="#fb923c"
                stroke="#13100E"
                strokeWidth={0.05}
                className="cursor-ew-resize"
                onPointerDown={(e) => handleResizePointerDown(e, selectedRoom, 'e')}
              />
              {/* Bottom edge handle */}
              <rect
                x={selectedRoom.x + selectedRoom.width / 2 - 0.24}
                y={selectedRoom.y + selectedRoom.depth - 0.14}
                width={0.48}
                height={0.28}
                rx={0.06}
                fill="#fb923c"
                stroke="#13100E"
                strokeWidth={0.05}
                className="cursor-ns-resize"
                onPointerDown={(e) => handleResizePointerDown(e, selectedRoom, 's')}
              />
              {/* Left edge handle */}
              <rect
                x={selectedRoom.x - 0.14}
                y={selectedRoom.y + selectedRoom.depth / 2 - 0.24}
                width={0.28}
                height={0.48}
                rx={0.06}
                fill="#fb923c"
                stroke="#13100E"
                strokeWidth={0.05}
                className="cursor-ew-resize"
                onPointerDown={(e) => handleResizePointerDown(e, selectedRoom, 'w')}
              />
              {/* Top edge handle */}
              <rect
                x={selectedRoom.x + selectedRoom.width / 2 - 0.24}
                y={selectedRoom.y - 0.14}
                width={0.48}
                height={0.28}
                rx={0.06}
                fill="#fb923c"
                stroke="#13100E"
                strokeWidth={0.05}
                className="cursor-ns-resize"
                onPointerDown={(e) => handleResizePointerDown(e, selectedRoom, 'n')}
              />
            </g>
          )}

          {/* Architectural Exterior Dimension Callouts (Top & Left — Sena Sunset Copper) */}
          {bounds.widthM > 0 && bounds.depthM > 0 && (
            <g className="pointer-events-none">
              {/* Top Overall Width Dimension */}
              <line
                x1={bounds.minX}
                y1={bounds.minY - 0.2}
                x2={bounds.minX}
                y2={dimOffsetTop - 0.2}
                stroke="#57483C"
                strokeWidth={0.03}
              />
              <line
                x1={bounds.maxX}
                y1={bounds.minY - 0.2}
                x2={bounds.maxX}
                y2={dimOffsetTop - 0.2}
                stroke="#57483C"
                strokeWidth={0.03}
              />
              <line
                x1={bounds.minX}
                y1={dimOffsetTop}
                x2={bounds.maxX}
                y2={dimOffsetTop}
                stroke="#f97316"
                strokeWidth={0.04}
              />
              {/* Architectural 45° End Ticks */}
              <line
                x1={bounds.minX - 0.15}
                y1={dimOffsetTop + 0.15}
                x2={bounds.minX + 0.15}
                y2={dimOffsetTop - 0.15}
                stroke="#fb923c"
                strokeWidth={0.055}
              />
              <line
                x1={bounds.maxX - 0.15}
                y1={dimOffsetTop + 0.15}
                x2={bounds.maxX + 0.15}
                y2={dimOffsetTop - 0.15}
                stroke="#fb923c"
                strokeWidth={0.055}
              />
              <rect
                x={(bounds.minX + bounds.maxX) / 2 - 1.15}
                y={dimOffsetTop - 0.3}
                width={2.3}
                height={0.58}
                rx={0.14}
                fill="#1A1613"
                stroke="#f97316"
                strokeWidth={0.035}
              />
              <text
                x={(bounds.minX + bounds.maxX) / 2}
                y={dimOffsetTop}
                textAnchor="middle"
                dominantBaseline="central"
                fill="#FAF6F0"
                fontSize={0.34}
                fontFamily="JetBrains Mono, monospace"
                fontWeight={700}
              >
                {bounds.widthM.toFixed(2)} m
              </text>

              {/* Left Overall Depth Dimension */}
              <line
                x1={bounds.minX - 0.2}
                y1={bounds.minY}
                x2={dimOffsetLeft - 0.2}
                y2={bounds.minY}
                stroke="#57483C"
                strokeWidth={0.03}
              />
              <line
                x1={bounds.minX - 0.2}
                y1={bounds.maxY}
                x2={dimOffsetLeft - 0.2}
                y2={bounds.maxY}
                stroke="#57483C"
                strokeWidth={0.03}
              />
              <line
                x1={dimOffsetLeft}
                y1={bounds.minY}
                x2={dimOffsetLeft}
                y2={bounds.maxY}
                stroke="#f97316"
                strokeWidth={0.04}
              />
              <line
                x1={dimOffsetLeft - 0.15}
                y1={bounds.minY + 0.15}
                x2={dimOffsetLeft + 0.15}
                y2={bounds.minY - 0.15}
                stroke="#fb923c"
                strokeWidth={0.055}
              />
              <line
                x1={dimOffsetLeft - 0.15}
                y1={bounds.maxY + 0.15}
                x2={dimOffsetLeft + 0.15}
                y2={bounds.maxY - 0.15}
                stroke="#fb923c"
                strokeWidth={0.055}
              />
              <g
                transform={`translate(${dimOffsetLeft}, ${(bounds.minY + bounds.maxY) / 2}) rotate(-90)`}
              >
                <rect
                  x={-1.15}
                  y={-0.3}
                  width={2.3}
                  height={0.58}
                  rx={0.14}
                  fill="#1A1613"
                  stroke="#f97316"
                  strokeWidth={0.035}
                />
                <text
                  x={0}
                  y={0}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#FAF6F0"
                  fontSize={0.34}
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight={700}
                >
                  {bounds.depthM.toFixed(2)} m
                </text>
              </g>
            </g>
          )}

          {/* Architectural North Compass Indicator */}
          <g
            transform={`translate(${plotX + plotW - 0.85}, ${plotY + 0.85})`}
            className="pointer-events-none opacity-85"
          >
            <circle r={0.5} fill="#1A1613" stroke="#57483C" strokeWidth={0.04} />
            <polygon points="0,-0.38 0.15,0.15 0,0.04 -0.15,0.15" fill="#f97316" />
            <text
              x={0}
              y={0.35}
              textAnchor="middle"
              fill="#C9BEB2"
              fontSize={0.25}
              fontFamily="JetBrains Mono, monospace"
              fontWeight={700}
            >
              N
            </text>
          </g>
        </svg>
      </div>

      {/* Bottom Live CAD Telemetry Summary Bar — Warm Espresso & Copper */}
      <div className="z-10 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[#332A22] bg-[#1A1613]/95 px-2.5 py-1.5 text-[11px] font-mono">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[#C9BEB2] tabular-nums">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="text-[#8E8073]">Footprint</span>
            <strong className="text-orange-400">
              {bounds.footprintAreaSqm.toFixed(1)} m²
            </strong>
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="text-[#8E8073]">Ext Perim</span>
            <strong className="text-[#FAF6F0]">
              {bounds.externalPerimeterM.toFixed(1)} m
            </strong>
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="text-[#8E8073]">Int Walls</span>
            <strong className="text-[#FAF6F0]">
              {bounds.internalWallLengthM.toFixed(1)} m
            </strong>
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-[#332A22] bg-[#120F0D] px-1.5 py-0.5 text-[10px] whitespace-nowrap">
            <strong className="text-amber-300">{openingStats.win}W</strong>
            <span className="text-[#57483C]">·</span>
            <strong className="text-orange-400">{openingStats.extD}ED</strong>
            <span className="text-[#57483C]">·</span>
            <strong className="text-amber-200">{openingStats.intD}ID</strong>
          </span>
        </div>

        <div
          className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
            hasSetbackViolation
              ? 'border border-rose-500/40 bg-rose-500/15 text-rose-300'
              : 'border border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
          }`}
        >
          {hasSetbackViolation ? (
            <>
              <AlertTriangle className="h-3 w-3" />
              <span>1.5m Setback Breach</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="h-3 w-3" />
              <span>NCA 1.5m OK</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
