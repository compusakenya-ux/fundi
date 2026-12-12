import * as THREE from 'three';
import type {
  FloorFinishId,
  RoofCoverId,
  SoilType,
  WallMaterialId,
} from '../types/building';

export type TextureKind =
  | WallMaterialId
  | RoofCoverId
  | FloorFinishId
  | SoilType
  | 'plaster_stucco'
  | 'concrete_raw'
  | 'timber_cypress'
  | 'timber_bluegum'
  | 'lgs_steel'
  | 'gypsum_ceiling'
  | 'hardcore_stone';

export interface ProceduralMaterialTextures {
  map: THREE.Texture;
  bumpMap: THREE.Texture;
  roughness: number;
  metalness: number;
  bumpScale: number;
}

interface BaseCanvasEntry {
  diffuse: HTMLCanvasElement;
  bump: HTMLCanvasElement;
  roughness: number;
  metalness: number;
  bumpScale: number;
}

const baseCanvasCache = new Map<TextureKind, BaseCanvasEntry>();
const tiledTextureCache = new Map<string, ProceduralMaterialTextures>();

/** Deterministic PRNG (Mulberry32) so procedural textures look consistent across renders. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createCanvasPair(size = 512): {
  diffuse: HTMLCanvasElement;
  dCtx: CanvasRenderingContext2D;
  bump: HTMLCanvasElement;
  bCtx: CanvasRenderingContext2D;
} {
  const diffuse = document.createElement('canvas');
  diffuse.width = size;
  diffuse.height = size;
  const dCtx = diffuse.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bCtx = bump.getContext('2d')!;

  return { diffuse, dCtx, bump, bCtx };
}

function addFineNoise(
  ctx: CanvasRenderingContext2D,
  size: number,
  rand: () => number,
  count: number,
  minAlpha: number,
  maxAlpha: number,
  radiusMax = 2.2
): void {
  for (let i = 0; i < count; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.6 + rand() * radiusMax;
    const light = rand() > 0.5;
    const alpha = minAlpha + rand() * (maxAlpha - minAlpha);
    ctx.fillStyle = light
      ? `rgba(255,255,255,${alpha.toFixed(3)})`
      : `rgba(15,18,22,${alpha.toFixed(3)})`;
    ctx.fillRect(x, y, r, r);
  }
}

function generateBaseCanvas(kind: TextureKind): BaseCanvasEntry {
  const cached = baseCanvasCache.get(kind);
  if (cached) return cached;

  const size = 512;
  const { diffuse, dCtx, bump, bCtx } = createCanvasPair(size);
  const rand = mulberry32(
    kind.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 1337)
  );

  let roughness = 0.85;
  let metalness = 0.04;
  let bumpScale = 0.035;

  switch (kind) {
    // -----------------------------------------------------------------------
    // WALLING MATERIALS
    // -----------------------------------------------------------------------
    case 'machine_cut_stone': {
      // Kenyan Ndarugo grey machine-cut quarry stone: 200mm courses, dressed stone faces & recessed mortar
      roughness = 0.88;
      metalness = 0.03;
      bumpScale = 0.05;

      // Mortar base
      dCtx.fillStyle = '#6c7075';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#383838';
      bCtx.fillRect(0, 0, size, size);

      const rows = 8;
      const cols = 4;
      const rowH = size / rows;
      const colW = size / cols;
      const joint = 4;

      for (let r = 0; r < rows; r++) {
        const offset = r % 2 === 0 ? 0 : colW * 0.5;
        for (let c = -1; c <= cols; c++) {
          const x = c * colW + offset + joint * 0.5;
          const y = r * rowH + joint * 0.5;
          const w = colW - joint;
          const h = rowH - joint;

          const tone = Math.floor(138 + (rand() - 0.5) * 30);
          const warm = Math.floor((rand() - 0.4) * 10);
          dCtx.fillStyle = `rgb(${tone + warm}, ${tone + Math.floor(warm * 0.4)}, ${tone - Math.floor(warm * 0.4)})`;
          dCtx.fillRect(x, y, w, h);

          // Subtle chiselled bevel border on dressed stone
          dCtx.strokeStyle = 'rgba(225,228,232,0.22)';
          dCtx.lineWidth = 2;
          dCtx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);

          // Diagonal machine-cut saw striations
          dCtx.strokeStyle = 'rgba(40,45,50,0.08)';
          dCtx.lineWidth = 1;
          for (let s = 0; s < 5; s++) {
            const sy = y + ((s + 0.5) * h) / 5;
            dCtx.beginPath();
            dCtx.moveTo(x + 3, sy);
            dCtx.lineTo(x + w - 3, sy + (rand() - 0.5) * 4);
            dCtx.stroke();
          }

          // Bump: raised block with bright dressed face
          const bVal = Math.floor(195 + (rand() - 0.5) * 28);
          bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
          bCtx.fillRect(x + 1, y + 1, w - 2, h - 2);
        }
      }
      addFineNoise(dCtx, size, rand, 2800, 0.03, 0.11, 2.0);
      addFineNoise(bCtx, size, rand, 2400, 0.04, 0.14, 2.0);
      break;
    }

    case 'concrete_block': {
      // Clean light-grey running-bond hollow concrete blocks
      roughness = 0.9;
      metalness = 0.02;
      bumpScale = 0.035;

      dCtx.fillStyle = '#8b9198';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#484848';
      bCtx.fillRect(0, 0, size, size);

      const rows = 8;
      const cols = 4;
      const rowH = size / rows;
      const colW = size / cols;
      const joint = 3.5;

      for (let r = 0; r < rows; r++) {
        const offset = r % 2 === 0 ? 0 : colW * 0.5;
        for (let c = -1; c <= cols; c++) {
          const x = c * colW + offset + joint * 0.5;
          const y = r * rowH + joint * 0.5;
          const w = colW - joint;
          const h = rowH - joint;

          const v = Math.floor(182 + (rand() - 0.5) * 16);
          dCtx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 4})`;
          dCtx.fillRect(x, y, w, h);

          const bv = Math.floor(210 + (rand() - 0.5) * 18);
          bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
          bCtx.fillRect(x, y, w, h);
        }
      }
      addFineNoise(dCtx, size, rand, 4000, 0.03, 0.09, 1.8);
      addFineNoise(bCtx, size, rand, 3500, 0.05, 0.15, 1.8);
      break;
    }

    case 'issb': {
      // Warm terracotta Kenyan interlocking stabilized soil blocks (dry-stack bevelled courses)
      roughness = 0.87;
      metalness = 0.02;
      bumpScale = 0.045;

      dCtx.fillStyle = '#733b22';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#303030';
      bCtx.fillRect(0, 0, size, size);

      const rows = 10;
      const cols = 4;
      const rowH = size / rows;
      const colW = size / cols;
      const joint = 2.5;

      for (let r = 0; r < rows; r++) {
        const offset = r % 2 === 0 ? 0 : colW * 0.5;
        for (let c = -1; c <= cols; c++) {
          const x = c * colW + offset + joint * 0.5;
          const y = r * rowH + joint * 0.5;
          const w = colW - joint;
          const h = rowH - joint;

          const baseR = Math.floor(184 + (rand() - 0.5) * 26);
          const baseG = Math.floor(104 + (rand() - 0.5) * 20);
          const baseB = Math.floor(64 + (rand() - 0.5) * 16);
          dCtx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
          dCtx.fillRect(x, y, w, h);

          // Chamfered interlocking top highlight & bottom shadow
          dCtx.fillStyle = 'rgba(255,220,185,0.22)';
          dCtx.fillRect(x + 1, y + 1, w - 2, 3);
          dCtx.fillStyle = 'rgba(55,22,10,0.28)';
          dCtx.fillRect(x + 1, y + h - 4, w - 2, 3);

          const bv = Math.floor(205 + (rand() - 0.5) * 20);
          bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
          bCtx.fillRect(x + 1, y + 2, w - 2, h - 4);
        }
      }
      addFineNoise(dCtx, size, rand, 3200, 0.03, 0.1, 1.8);
      addFineNoise(bCtx, size, rand, 2600, 0.04, 0.12, 1.6);
      break;
    }

    case 'clay_brick': {
      // Rich red-ochre Kenyan burnt clay brickwork
      roughness = 0.86;
      metalness = 0.03;
      bumpScale = 0.048;

      dCtx.fillStyle = '#c2bcb3';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#404040';
      bCtx.fillRect(0, 0, size, size);

      const rows = 14;
      const cols = 6;
      const rowH = size / rows;
      const colW = size / cols;
      const joint = 3.5;

      for (let r = 0; r < rows; r++) {
        const offset = r % 2 === 0 ? 0 : colW * 0.5;
        for (let c = -1; c <= cols; c++) {
          const x = c * colW + offset + joint * 0.5;
          const y = r * rowH + joint * 0.5;
          const w = colW - joint;
          const h = rowH - joint;

          // Kiln-fired variation
          const kiln = rand();
          let rr = 166;
          let gg = 66;
          let bb = 44;
          if (kiln < 0.15) {
            rr = 122;
            gg = 48;
            bb = 36;
          } else if (kiln > 0.82) {
            rr = 192;
            gg = 88;
            bb = 50;
          } else {
            rr += Math.floor((rand() - 0.5) * 24);
            gg += Math.floor((rand() - 0.5) * 16);
            bb += Math.floor((rand() - 0.5) * 12);
          }

          dCtx.fillStyle = `rgb(${rr},${gg},${bb})`;
          dCtx.fillRect(x, y, w, h);

          const bv = Math.floor(205 + (rand() - 0.5) * 30);
          bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
          bCtx.fillRect(x + 0.5, y + 0.5, w - 1, h - 1);
        }
      }
      addFineNoise(dCtx, size, rand, 2800, 0.03, 0.11, 1.8);
      addFineNoise(bCtx, size, rand, 2400, 0.04, 0.14, 1.8);
      break;
    }

    case 'plaster_stucco': {
      // Neutral white hand-troweled Kenyan sand-cement stucco plaster (tinted by paint hex)
      roughness = 0.88;
      metalness = 0.01;
      bumpScale = 0.014;

      dCtx.fillStyle = '#f8f8f6';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#808080';
      bCtx.fillRect(0, 0, size, size);

      // Gentle plaster trowel clouds
      for (let i = 0; i < 140; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const rad = 14 + rand() * 34;
        const shade = rand() > 0.5 ? 255 : 228;
        dCtx.fillStyle = `rgba(${shade},${shade},${shade},0.06)`;
        dCtx.beginPath();
        dCtx.arc(x, y, rad, 0, Math.PI * 2);
        dCtx.fill();

        const bShade = rand() > 0.5 ? 165 : 100;
        bCtx.fillStyle = `rgba(${bShade},${bShade},${bShade},0.09)`;
        bCtx.beginPath();
        bCtx.arc(x, y, rad * 0.8, 0, Math.PI * 2);
        bCtx.fill();
      }
      addFineNoise(dCtx, size, rand, 3500, 0.015, 0.045, 1.5);
      addFineNoise(bCtx, size, rand, 4500, 0.04, 0.14, 1.6);
      break;
    }

    // -----------------------------------------------------------------------
    // ROOFING COVER MATERIALS (neutral greyscale base tinted by roofColorHex)
    // -----------------------------------------------------------------------
    case 'mabati_box_g28': {
      // Bold trapezoidal corrugated iron sheets (Box Profile G28)
      roughness = 0.36;
      metalness = 0.45;
      bumpScale = 0.065;

      const ribs = 8;
      const ribW = size / ribs;
      for (let i = 0; i < ribs; i++) {
        const x0 = i * ribW;
        // Flat pan
        const panGrad = dCtx.createLinearGradient(x0, 0, x0 + ribW, 0);
        panGrad.addColorStop(0.0, '#c8cdd2');
        panGrad.addColorStop(0.28, '#dce1e6');
        panGrad.addColorStop(0.54, '#d4d9de');
        // Left sloped rib wall (shadow)
        panGrad.addColorStop(0.58, '#8d949b');
        panGrad.addColorStop(0.66, '#f6f8fa');
        // Crown of trapezoidal rib
        panGrad.addColorStop(0.84, '#ffffff');
        // Right sloped rib wall (deep shadow)
        panGrad.addColorStop(0.9, '#6e757d');
        panGrad.addColorStop(1.0, '#c8cdd2');

        dCtx.fillStyle = panGrad;
        dCtx.fillRect(x0, 0, ribW + 0.5, size);

        // Bump map matching trapezoidal profile
        const bGrad = bCtx.createLinearGradient(x0, 0, x0 + ribW, 0);
        bGrad.addColorStop(0.0, '#363636');
        bGrad.addColorStop(0.55, '#3a3a3a');
        bGrad.addColorStop(0.64, '#f0f0f0');
        bGrad.addColorStop(0.86, '#f5f5f5');
        bGrad.addColorStop(0.95, '#363636');
        bGrad.addColorStop(1.0, '#363636');
        bCtx.fillStyle = bGrad;
        bCtx.fillRect(x0, 0, ribW + 0.5, size);
      }
      // Subtle horizontal sheet lap seam
      dCtx.fillStyle = 'rgba(0,0,0,0.14)';
      dCtx.fillRect(0, size * 0.5, size, 2);
      break;
    }

    case 'mabati_versatile': {
      // Step-tile pressed corrugated iron sheet profile
      roughness = 0.4;
      metalness = 0.36;
      bumpScale = 0.07;

      const waves = 6;
      const waveW = size / waves;
      const steps = 4;
      const stepH = size / steps;

      for (let i = 0; i < waves; i++) {
        const x0 = i * waveW;
        const grad = dCtx.createLinearGradient(x0, 0, x0 + waveW, 0);
        grad.addColorStop(0.0, '#8f969e');
        grad.addColorStop(0.25, '#e8edf2');
        grad.addColorStop(0.5, '#ffffff');
        grad.addColorStop(0.75, '#c5ccd4');
        grad.addColorStop(1.0, '#8f969e');
        dCtx.fillStyle = grad;
        dCtx.fillRect(x0, 0, waveW + 0.5, size);

        const bGrad = bCtx.createLinearGradient(x0, 0, x0 + waveW, 0);
        bGrad.addColorStop(0.0, '#404040');
        bGrad.addColorStop(0.5, '#f2f2f2');
        bGrad.addColorStop(1.0, '#404040');
        bCtx.fillStyle = bGrad;
        bCtx.fillRect(x0, 0, waveW + 0.5, size);
      }

      // Horizontal pressed tile steps
      for (let s = 0; s < steps; s++) {
        const y0 = s * stepH;
        const sGrad = dCtx.createLinearGradient(0, y0, 0, y0 + 18);
        sGrad.addColorStop(0, 'rgba(0,0,0,0.42)');
        sGrad.addColorStop(0.45, 'rgba(0,0,0,0.16)');
        sGrad.addColorStop(1, 'rgba(255,255,255,0.06)');
        dCtx.fillStyle = sGrad;
        dCtx.fillRect(0, y0, size, 18);

        bCtx.fillStyle = 'rgba(20,20,20,0.75)';
        bCtx.fillRect(0, y0, size, 7);
      }
      break;
    }

    case 'stone_coated_tile': {
      // Textured Decra-style granular stone-chip scalloped panels
      roughness = 0.88;
      metalness = 0.08;
      bumpScale = 0.075;

      const cols = 7;
      const rows = 5;
      const cw = size / cols;
      const rh = size / rows;

      dCtx.fillStyle = '#cfd4d8';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#707070';
      bCtx.fillRect(0, 0, size, size);

      for (let r = 0; r < rows; r++) {
        const y0 = r * rh;
        for (let c = 0; c < cols; c++) {
          const x0 = c * cw;
          const grad = dCtx.createLinearGradient(x0, 0, x0 + cw, 0);
          grad.addColorStop(0.0, '#8d9196');
          grad.addColorStop(0.3, '#dfe3e6');
          grad.addColorStop(0.65, '#f2f4f6');
          grad.addColorStop(1.0, '#868b90');
          dCtx.fillStyle = grad;
          dCtx.fillRect(x0, y0, cw + 0.5, rh);

          const bGrad = bCtx.createLinearGradient(x0, 0, x0 + cw, 0);
          bGrad.addColorStop(0.0, '#444444');
          bGrad.addColorStop(0.5, '#eaeaea');
          bGrad.addColorStop(1.0, '#444444');
          bCtx.fillStyle = bGrad;
          bCtx.fillRect(x0, y0, cw + 0.5, rh);
        }
        // Deep scalloped nose step shadow
        const stepGrad = dCtx.createLinearGradient(0, y0, 0, y0 + 16);
        stepGrad.addColorStop(0, 'rgba(10,12,15,0.52)');
        stepGrad.addColorStop(0.5, 'rgba(10,12,15,0.18)');
        stepGrad.addColorStop(1, 'rgba(255,255,255,0)');
        dCtx.fillStyle = stepGrad;
        dCtx.fillRect(0, y0, size, 16);

        bCtx.fillStyle = 'rgba(18,18,18,0.85)';
        bCtx.fillRect(0, y0, size, 8);
      }

      // Dense mineral stone-chip granulation
      addFineNoise(dCtx, size, rand, 9500, 0.08, 0.28, 2.2);
      addFineNoise(bCtx, size, rand, 9500, 0.12, 0.34, 2.2);
      break;
    }

    case 'concrete_tile': {
      // Overlapping curved Roman concrete roof tiles
      roughness = 0.78;
      metalness = 0.04;
      bumpScale = 0.07;

      const cols = 6;
      const rows = 5;
      const cw = size / cols;
      const rh = size / rows;

      for (let r = 0; r < rows; r++) {
        const y0 = r * rh;
        for (let c = 0; c < cols; c++) {
          const x0 = c * cw;
          const vShift = Math.floor((rand() - 0.5) * 18);
          const grad = dCtx.createLinearGradient(x0, 0, x0 + cw, 0);
          grad.addColorStop(0.0, `rgb(${155 + vShift},${155 + vShift},${155 + vShift})`);
          grad.addColorStop(0.22, `rgb(${232 + vShift},${232 + vShift},${232 + vShift})`);
          grad.addColorStop(0.46, `rgb(${180 + vShift},${180 + vShift},${180 + vShift})`);
          grad.addColorStop(0.76, `rgb(${215 + vShift},${215 + vShift},${215 + vShift})`);
          grad.addColorStop(1.0, `rgb(${135 + vShift},${135 + vShift},${135 + vShift})`);
          dCtx.fillStyle = grad;
          dCtx.fillRect(x0, y0, cw + 0.5, rh);

          const bGrad = bCtx.createLinearGradient(x0, 0, x0 + cw, 0);
          bGrad.addColorStop(0.0, '#444');
          bGrad.addColorStop(0.25, '#eee');
          bGrad.addColorStop(0.55, '#888');
          bGrad.addColorStop(0.8, '#ccc');
          bGrad.addColorStop(1.0, '#3a3a3a');
          bCtx.fillStyle = bGrad;
          bCtx.fillRect(x0, y0, cw + 0.5, rh);
        }

        // Thick overlapping tile lip shadow
        dCtx.fillStyle = 'rgba(0,0,0,0.45)';
        dCtx.fillRect(0, y0 + rh - 8, size, 8);
        bCtx.fillStyle = '#202020';
        bCtx.fillRect(0, y0 + rh - 6, size, 6);
      }
      addFineNoise(dCtx, size, rand, 3600, 0.03, 0.1, 1.8);
      break;
    }

    case 'flat_rc_slab': {
      // Waterproofed screed / APP torch-on bitumen deck
      roughness = 0.85;
      metalness = 0.05;
      bumpScale = 0.025;

      dCtx.fillStyle = '#9ea4aa';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#828282';
      bCtx.fillRect(0, 0, size, size);

      // Membrane roll lap seams
      for (let x = 0; x < size; x += 128) {
        dCtx.fillStyle = 'rgba(35,40,45,0.22)';
        dCtx.fillRect(x, 0, 5, size);
        dCtx.fillStyle = 'rgba(255,255,255,0.12)';
        dCtx.fillRect(x + 5, 0, 2, size);
        bCtx.fillStyle = '#505050';
        bCtx.fillRect(x, 0, 4, size);
      }
      // Subtle transverse expansion joint
      dCtx.fillStyle = 'rgba(25,28,32,0.28)';
      dCtx.fillRect(0, 254, size, 4);
      bCtx.fillStyle = '#383838';
      bCtx.fillRect(0, 254, size, 4);

      addFineNoise(dCtx, size, rand, 5000, 0.04, 0.12, 2.0);
      addFineNoise(bCtx, size, rand, 4500, 0.05, 0.16, 1.8);
      break;
    }

    // -----------------------------------------------------------------------
    // FLOOR FINISHES
    // -----------------------------------------------------------------------
    case 'ceramic_tile': {
      roughness = 0.35;
      metalness = 0.05;
      bumpScale = 0.018;

      dCtx.fillStyle = '#b4aba0';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#404040';
      bCtx.fillRect(0, 0, size, size);

      const grid = 4;
      const cell = size / grid;
      const grout = 4;
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          const x = c * cell + grout * 0.5;
          const y = r * cell + grout * 0.5;
          const w = cell - grout;
          const h = cell - grout;

          const base = Math.floor(234 + (rand() - 0.5) * 10);
          dCtx.fillStyle = `rgb(${base},${base - 6},${base - 14})`;
          dCtx.fillRect(x, y, w, h);

          // Subtle ceramic glaze variation
          const grad = dCtx.createLinearGradient(x, y, x + w, y + h);
          grad.addColorStop(0, 'rgba(255,255,255,0.16)');
          grad.addColorStop(1, 'rgba(180,165,145,0.08)');
          dCtx.fillStyle = grad;
          dCtx.fillRect(x, y, w, h);

          bCtx.fillStyle = '#e8e8e8';
          bCtx.fillRect(x, y, w, h);
        }
      }
      break;
    }

    case 'porcelain_tile': {
      // Large-format glossy marble-veined porcelain tiles
      roughness = 0.18;
      metalness = 0.08;
      bumpScale = 0.01;

      dCtx.fillStyle = '#d4d8dc';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#606060';
      bCtx.fillRect(0, 0, size, size);

      const grid = 2;
      const cell = size / grid;
      const grout = 2.5;
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          const x = c * cell + grout * 0.5;
          const y = r * cell + grout * 0.5;
          const w = cell - grout;
          const h = cell - grout;

          dCtx.fillStyle = '#f5f4f0';
          dCtx.fillRect(x, y, w, h);

          // Calacatta marble veins clipped to tile
          dCtx.save();
          dCtx.beginPath();
          dCtx.rect(x, y, w, h);
          dCtx.clip();

          for (let v = 0; v < 5; v++) {
            dCtx.strokeStyle =
              v % 2 === 0
                ? 'rgba(148,156,166,0.24)'
                : 'rgba(186,168,142,0.18)';
            dCtx.lineWidth = 1.2 + rand() * 3.0;
            dCtx.beginPath();
            let px = x + rand() * w * 0.3;
            let py = y + rand() * h;
            dCtx.moveTo(px, py);
            for (let seg = 0; seg < 6; seg++) {
              px += w * 0.18 + (rand() - 0.3) * 24;
              py += (rand() - 0.5) * 48;
              dCtx.lineTo(px, py);
            }
            dCtx.stroke();
          }
          dCtx.restore();

          bCtx.fillStyle = '#f0f0f0';
          bCtx.fillRect(x, y, w, h);
        }
      }
      break;
    }

    case 'terrazzo': {
      // Classic Kenyan speckled marble-chip terrazzo with thin brass divider strip
      roughness = 0.32;
      metalness = 0.06;
      bumpScale = 0.015;

      dCtx.fillStyle = '#dedad0';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#d0d0d0';
      bCtx.fillRect(0, 0, size, size);

      const chipPalette = [
        '#3a3d42',
        '#6e6a63',
        '#c27b4b',
        '#f4f2ec',
        '#8a7d6b',
        '#25292e',
        '#d1b993',
      ];
      for (let i = 0; i < 1600; i++) {
        const cx = rand() * size;
        const cy = rand() * size;
        const rx = 2 + rand() * 6.5;
        const ry = 2 + rand() * 5.5;
        const angle = rand() * Math.PI;
        dCtx.save();
        dCtx.translate(cx, cy);
        dCtx.rotate(angle);
        dCtx.fillStyle =
          chipPalette[Math.floor(rand() * chipPalette.length)];
        dCtx.beginPath();
        dCtx.moveTo(-rx, -ry * 0.5);
        dCtx.lineTo(rx * 0.8, -ry);
        dCtx.lineTo(rx, ry * 0.7);
        dCtx.lineTo(-rx * 0.6, ry);
        dCtx.closePath();
        dCtx.fill();
        dCtx.restore();
      }
      // Thin brass dividing strips
      dCtx.fillStyle = '#bfa054';
      dCtx.fillRect(0, 0, size, 3);
      dCtx.fillRect(0, 0, 3, size);
      break;
    }

    case 'wood_laminate': {
      // Warm oak planks
      roughness = 0.44;
      metalness = 0.03;
      bumpScale = 0.022;

      const planks = 8;
      const plankH = size / planks;
      for (let p = 0; p < planks; p++) {
        const y0 = p * plankH;
        const seamX = Math.floor(((p * 173) % size) + 40) % size;

        const rBase = Math.floor(172 + (rand() - 0.5) * 24);
        const gBase = Math.floor(124 + (rand() - 0.5) * 18);
        const bBase = Math.floor(76 + (rand() - 0.5) * 14);
        dCtx.fillStyle = `rgb(${rBase},${gBase},${bBase})`;
        dCtx.fillRect(0, y0, size, plankH);

        // Wood grain streaks
        for (let g = 0; g < 22; g++) {
          const gy = y0 + rand() * plankH;
          dCtx.strokeStyle =
            rand() > 0.5
              ? 'rgba(82,46,20,0.16)'
              : 'rgba(232,192,140,0.12)';
          dCtx.lineWidth = 1 + rand() * 1.8;
          dCtx.beginPath();
          dCtx.moveTo(0, gy);
          dCtx.bezierCurveTo(
            size * 0.33,
            gy + (rand() - 0.5) * 6,
            size * 0.66,
            gy + (rand() - 0.5) * 6,
            size,
            gy
          );
          dCtx.stroke();
        }

        // Plank groove borders
        dCtx.fillStyle = 'rgba(55,30,12,0.55)';
        dCtx.fillRect(0, y0, size, 2);
        dCtx.fillRect(seamX, y0, 2, plankH);

        bCtx.fillStyle = '#d4d4d4';
        bCtx.fillRect(0, y0 + 2, size, plankH - 2);
        bCtx.fillStyle = '#404040';
        bCtx.fillRect(0, y0, size, 2);
        bCtx.fillRect(seamX, y0, 2, plankH);
      }
      break;
    }

    case 'screed_only': {
      // Hand-troweled grey cement screed
      roughness = 0.88;
      metalness = 0.02;
      bumpScale = 0.022;

      dCtx.fillStyle = '#9aa0a6';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#808080';
      bCtx.fillRect(0, 0, size, size);

      for (let i = 0; i < 65; i++) {
        const cx = rand() * size;
        const cy = rand() * size;
        const rad = 25 + rand() * 55;
        dCtx.strokeStyle =
          rand() > 0.5
            ? 'rgba(220,225,230,0.08)'
            : 'rgba(65,70,75,0.09)';
        dCtx.lineWidth = 5 + rand() * 8;
        dCtx.beginPath();
        dCtx.arc(cx, cy, rad, rand() * Math.PI, rand() * Math.PI + 1.4);
        dCtx.stroke();
      }
      addFineNoise(dCtx, size, rand, 5000, 0.03, 0.1, 2.0);
      addFineNoise(bCtx, size, rand, 4500, 0.04, 0.14, 1.8);
      break;
    }

    // -----------------------------------------------------------------------
    // KENYAN SOIL CROSS-SECTION TEXTURES
    // -----------------------------------------------------------------------
    case 'red_coffee': {
      // Rich red Kenyan Kikuyu loam earth
      roughness = 0.95;
      metalness = 0.0;
      bumpScale = 0.055;

      dCtx.fillStyle = '#8e3b24';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#808080';
      bCtx.fillRect(0, 0, size, size);

      for (let i = 0; i < 240; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 8 + rand() * 28;
        const pick = rand();
        dCtx.fillStyle =
          pick < 0.4
            ? 'rgba(116,44,24,0.28)'
            : pick < 0.8
              ? 'rgba(164,74,42,0.24)'
              : 'rgba(68,26,14,0.25)';
        dCtx.beginPath();
        dCtx.arc(x, y, r, 0, Math.PI * 2);
        dCtx.fill();

        const bv = Math.floor(85 + rand() * 110);
        bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.3)`;
        bCtx.beginPath();
        bCtx.arc(x, y, r * 0.7, 0, Math.PI * 2);
        bCtx.fill();
      }
      addFineNoise(dCtx, size, rand, 6500, 0.06, 0.2, 2.5);
      addFineNoise(bCtx, size, rand, 6000, 0.08, 0.26, 2.5);
      break;
    }

    case 'black_cotton': {
      // Dark charcoal-black expansive clay with deep polygonal shrinkage cracks
      roughness = 0.94;
      metalness = 0.01;
      bumpScale = 0.075;

      dCtx.fillStyle = '#252629';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#b4b4b4';
      bCtx.fillRect(0, 0, size, size);

      // Clay mottling
      for (let i = 0; i < 160; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 10 + rand() * 30;
        const v = Math.floor(28 + rand() * 26);
        dCtx.fillStyle = `rgba(${v},${v + 1},${v + 3},0.35)`;
        dCtx.beginPath();
        dCtx.arc(x, y, r, 0, Math.PI * 2);
        dCtx.fill();
      }

      // Desiccation polygonal cracks
      for (let k = 0; k < 44; k++) {
        let px = rand() * size;
        let py = rand() * size;
        dCtx.strokeStyle = 'rgba(8,9,10,0.85)';
        dCtx.lineWidth = 1.5 + rand() * 3.0;
        bCtx.strokeStyle = '#121212';
        bCtx.lineWidth = dCtx.lineWidth + 1.5;

        dCtx.beginPath();
        bCtx.beginPath();
        dCtx.moveTo(px, py);
        bCtx.moveTo(px, py);
        for (let s = 0; s < 5; s++) {
          px += (rand() - 0.5) * 85;
          py += (rand() - 0.5) * 85;
          dCtx.lineTo(px, py);
          bCtx.lineTo(px, py);
        }
        dCtx.stroke();
        bCtx.stroke();
      }
      addFineNoise(dCtx, size, rand, 4800, 0.05, 0.16, 2.0);
      break;
    }

    case 'murram': {
      // Ochre gravelly laterite
      roughness = 0.94;
      metalness = 0.0;
      bumpScale = 0.068;

      dCtx.fillStyle = '#b67d39';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#7c7c7c';
      bCtx.fillRect(0, 0, size, size);

      const pebbles = ['#8f5522', '#d29a4e', '#6f421d', '#c48335', '#9d6830'];
      for (let i = 0; i < 1400; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 1.8 + rand() * 6.0;
        dCtx.fillStyle = pebbles[Math.floor(rand() * pebbles.length)];
        dCtx.beginPath();
        dCtx.ellipse(x, y, r, r * (0.6 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
        dCtx.fill();

        const bv = Math.floor(150 + rand() * 95);
        bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bCtx.beginPath();
        bCtx.arc(x, y, r * 0.9, 0, Math.PI * 2);
        bCtx.fill();
      }
      addFineNoise(dCtx, size, rand, 3600, 0.05, 0.18, 2.0);
      break;
    }

    case 'rocky': {
      // Grey fractured basalt/phonolite bedrock
      roughness = 0.9;
      metalness = 0.04;
      bumpScale = 0.08;

      dCtx.fillStyle = '#5c636b';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#909090';
      bCtx.fillRect(0, 0, size, size);

      // Angular fractured strata
      for (let i = 0; i < 55; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const w = 36 + rand() * 95;
        const h = 18 + rand() * 44;
        const v = Math.floor(72 + rand() * 58);
        dCtx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
        dCtx.beginPath();
        dCtx.moveTo(x, y);
        dCtx.lineTo(x + w, y + (rand() - 0.5) * 14);
        dCtx.lineTo(x + w * 0.85, y + h);
        dCtx.lineTo(x + w * 0.1, y + h + (rand() - 0.5) * 12);
        dCtx.closePath();
        dCtx.fill();
        dCtx.strokeStyle = 'rgba(24,28,32,0.75)';
        dCtx.lineWidth = 2;
        dCtx.stroke();

        const bv = Math.floor(110 + rand() * 120);
        bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bCtx.fill();
        bCtx.strokeStyle = '#1a1a1a';
        bCtx.lineWidth = 2.5;
        bCtx.stroke();
      }
      addFineNoise(dCtx, size, rand, 4500, 0.05, 0.16, 2.0);
      break;
    }

    // -----------------------------------------------------------------------
    // STRUCTURAL / AUXILIARY TEXTURES
    // -----------------------------------------------------------------------
    case 'concrete_raw': {
      roughness = 0.88;
      metalness = 0.02;
      bumpScale = 0.025;

      dCtx.fillStyle = '#a6adb5';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#808080';
      bCtx.fillRect(0, 0, size, size);

      // Subtle formwork lift lines
      for (let y = 0; y < size; y += 64) {
        dCtx.fillStyle = 'rgba(55,60,65,0.12)';
        dCtx.fillRect(0, y, size, 2);
        bCtx.fillStyle = '#606060';
        bCtx.fillRect(0, y, size, 2);
      }
      addFineNoise(dCtx, size, rand, 5000, 0.04, 0.12, 2.0);
      addFineNoise(bCtx, size, rand, 4500, 0.05, 0.15, 2.0);
      break;
    }

    case 'timber_cypress': {
      roughness = 0.72;
      metalness = 0.02;
      bumpScale = 0.024;

      dCtx.fillStyle = '#d4a36a';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#909090';
      bCtx.fillRect(0, 0, size, size);

      for (let i = 0; i < 85; i++) {
        const y = rand() * size;
        dCtx.strokeStyle =
          rand() > 0.5 ? 'rgba(138,88,38,0.22)' : 'rgba(245,216,174,0.18)';
        dCtx.lineWidth = 1 + rand() * 2.5;
        dCtx.beginPath();
        dCtx.moveTo(0, y);
        dCtx.lineTo(size, y + (rand() - 0.5) * 10);
        dCtx.stroke();
      }
      break;
    }

    case 'timber_bluegum': {
      roughness = 0.76;
      metalness = 0.02;
      bumpScale = 0.028;

      dCtx.fillStyle = '#7c4a2d';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#888888';
      bCtx.fillRect(0, 0, size, size);

      for (let i = 0; i < 95; i++) {
        const y = rand() * size;
        dCtx.strokeStyle =
          rand() > 0.5 ? 'rgba(52,26,12,0.28)' : 'rgba(162,108,72,0.18)';
        dCtx.lineWidth = 1.2 + rand() * 2.5;
        dCtx.beginPath();
        dCtx.moveTo(0, y);
        dCtx.lineTo(size, y + (rand() - 0.5) * 10);
        dCtx.stroke();
      }
      break;
    }

    case 'lgs_steel': {
      roughness = 0.34;
      metalness = 0.72;
      bumpScale = 0.012;

      dCtx.fillStyle = '#bcc6d0';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#888888';
      bCtx.fillRect(0, 0, size, size);

      // Galvanized spangle + brushed lines
      for (let i = 0; i < 160; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const v = Math.floor(175 + (rand() - 0.5) * 35);
        dCtx.fillStyle = `rgba(${v},${v + 5},${v + 10},0.35)`;
        dCtx.fillRect(x, y, 8 + rand() * 18, 6 + rand() * 14);
      }
      break;
    }

    case 'gypsum_ceiling': {
      roughness = 0.9;
      metalness = 0.0;
      bumpScale = 0.008;

      dCtx.fillStyle = '#f5f6f8';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#808080';
      bCtx.fillRect(0, 0, size, size);

      addFineNoise(dCtx, size, rand, 1800, 0.01, 0.03, 1.4);
      break;
    }

    case 'hardcore_stone': {
      roughness = 0.95;
      metalness = 0.02;
      bumpScale = 0.075;

      dCtx.fillStyle = '#5d6166';
      dCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#383838';
      bCtx.fillRect(0, 0, size, size);

      for (let i = 0; i < 420; i++) {
        const cx = rand() * size;
        const cy = rand() * size;
        const r = 6 + rand() * 14;
        const v = Math.floor(88 + rand() * 72);
        dCtx.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
        dCtx.beginPath();
        dCtx.moveTo(cx - r, cy - r * 0.4);
        dCtx.lineTo(cx + r * 0.6, cy - r);
        dCtx.lineTo(cx + r, cy + r * 0.5);
        dCtx.lineTo(cx - r * 0.5, cy + r);
        dCtx.closePath();
        dCtx.fill();
        dCtx.strokeStyle = 'rgba(20,22,25,0.55)';
        dCtx.lineWidth = 1.2;
        dCtx.stroke();

        const bv = Math.floor(140 + rand() * 105);
        bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bCtx.fill();
      }
      break;
    }
  }

  const entry: BaseCanvasEntry = {
    diffuse,
    bump,
    roughness,
    metalness,
    bumpScale,
  };
  baseCanvasCache.set(kind, entry);
  return entry;
}

function createFallbackTexture(): ProceduralMaterialTextures {
  const data = new Uint8Array([200, 200, 200, 255]);
  const map = new THREE.DataTexture(data, 1, 1);
  map.needsUpdate = true;
  const bumpMap = new THREE.DataTexture(data, 1, 1);
  bumpMap.needsUpdate = true;
  return { map, bumpMap, roughness: 0.85, metalness: 0.05, bumpScale: 0.02 };
}

/**
 * Returns a memoized procedural PBR texture set (`map` + `bumpMap` + PBR scalars)
 * tiled to the requested repeat values (quantized to 0.25 steps to keep GPU cache small).
 */
export function getProceduralTextures(
  kind: TextureKind,
  repeatX = 1,
  repeatY = 1
): ProceduralMaterialTextures {
  if (typeof document === 'undefined') {
    return createFallbackTexture();
  }

  const qx = Math.max(0.25, Math.round(repeatX * 4) / 4);
  const qy = Math.max(0.25, Math.round(repeatY * 4) / 4);
  const cacheKey = `${kind}:${qx}x${qy}`;

  const existing = tiledTextureCache.get(cacheKey);
  if (existing) return existing;

  const base = generateBaseCanvas(kind);

  const map = new THREE.CanvasTexture(base.diffuse);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(qx, qy);
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(base.bump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(qx, qy);
  bumpMap.anisotropy = 8;
  bumpMap.needsUpdate = true;

  const result: ProceduralMaterialTextures = {
    map,
    bumpMap,
    roughness: base.roughness,
    metalness: base.metalness,
    bumpScale: base.bumpScale,
  };

  tiledTextureCache.set(cacheKey, result);
  return result;
}
