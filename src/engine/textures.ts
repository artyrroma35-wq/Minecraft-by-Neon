import * as THREE from 'three';
import { BlockId, getItemDef, TILE } from '../game/blocks';
import {
  ATLAS_GRID,
  ATLAS_PX,
  computeTileUVRect,
  getTileBaseMetalness,
  getTileBaseRoughness,
  TILE_PX,
  TileUVRect,
} from '../game/textureSpec';
import {
  buildZeroBleedMipChain,
  computeScharrNormal3x3,
  MipFilterKind,
  ridgeNoise2D,
  synthesizeTilePbrPass,
  worleyNoise2D,
} from '../game/texturePipeline';

export { ATLAS_GRID, ATLAS_PX, TILE_PX };
export type { TileUVRect };

function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Smooth tileable 2D value noise in [0, 1] for organic clumping & stone strata. */
function valueNoise2D(x: number, y: number, period: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const wrap = (n: number) => ((n % period) + period) % period;
  const a = hash2(wrap(x0), wrap(y0), seed);
  const b = hash2(wrap(x0 + 1), wrap(y0), seed);
  const c = hash2(wrap(x0), wrap(y0 + 1), seed);
  const d = hash2(wrap(x0 + 1), wrap(y0 + 1), seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function parseHex(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function shiftRgb(hex: string, delta: number, warmShift = 0): string {
  const [br, bg, bb] = parseHex(hex);
  const r = clampByte(br + delta + warmShift);
  const g = clampByte(bg + delta + warmShift * 0.35);
  const b = clampByte(bb + delta - warmShift * 0.5);
  return `rgb(${r},${g},${b})`;
}

interface TileCanvasApi {
  px: (x: number, y: number, color: string, height?: number, rough?: number, metal?: number) => void;
  rect: (x: number, y: number, w: number, h: number, color: string, height?: number, rough?: number, metal?: number) => void;
  emit: (x: number, y: number, color: string) => void;
  emitRect: (x: number, y: number, w: number, h: number, color: string) => void;
  clearRect: (x: number, y: number, w: number, h: number) => void;
  bump: (x: number, y: number, height: number) => void;
  rough: (x: number, y: number, roughness01: number) => void;
  metal: (x: number, y: number, metalness01: number) => void;
  rnd: (x: number, y: number, s?: number) => number;
  fbm: (x: number, y: number, scale: number, seed: number) => number;
}

type TilePainter = (api: TileCanvasApi) => void;

function fillLayeredNoise(
  api: TileCanvasApi,
  baseHex: string,
  coarseAmp: number,
  fineAmp: number,
  seed: number,
  heightBase = 128,
  heightAmp = 24,
  alpha = 1,
): void {
  const [br, bg, bb] = parseHex(baseHex);
  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      const coarse = (api.fbm(x, y, 6, seed) - 0.5) * 2;
      const fine = (api.rnd(x, y, seed + 17) - 0.5) * 2;
      const delta = coarse * coarseAmp + fine * fineAmp;
      const warm = (api.fbm(x, y, 10, seed + 31) - 0.5) * 6;
      const r = clampByte(br + delta + warm);
      const g = clampByte(bg + delta + warm * 0.3);
      const b = clampByte(bb + delta - warm * 0.4);
      const col = alpha < 1 ? `rgba(${r},${g},${b},${alpha})` : `rgb(${r},${g},${b})`;
      const h = clampByte(heightBase + coarse * heightAmp + fine * (heightAmp * 0.35));
      api.px(x, y, col, h);
    }
  }
}

function paintStoneBase(api: TileCanvasApi, seed: number): void {
  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      // Sedimentary quarry strata + Worley mineral cleavage facets + fine feldspar speckle
      const strata = (valueNoise2D(x / 8, y / 3, 8, seed) - 0.5) * 20;
      const cell = worleyNoise2D(x / 8, y / 8, 4, seed + 51);
      const fracture = cell < 0.14 ? -18 * (1 - cell / 0.14) : 0;
      const clump = (api.fbm(x, y, 5, seed + 11) - 0.5) * 14;
      const grain = (api.rnd(x, y, seed + 29) - 0.5) * 10;
      const quartz = api.rnd(x, y, seed + 61) > 0.94 ? 14 : 0;
      const v = clampByte(126 + strata + clump + grain + fracture + quartz);
      const cool = (api.rnd(x, y, seed + 43) - 0.5) * 5;
      const h = clampByte(132 + strata * 1.15 + clump * 0.85 + fracture * 2.4 + quartz * 0.8);
      api.px(
        x,
        y,
        `rgb(${clampByte(v + cool)},${v},${clampByte(v - cool * 0.45)})`,
        h,
        quartz > 0 ? 0.56 : fracture < -6 ? 0.94 : undefined,
      );
    }
  }
  // Subtle hairline quarry veins with sunlit upper edge
  for (let c = 0; c < 3; c++) {
    let cx = Math.floor(api.rnd(c, 1, seed + 70) * 24) + 2;
    let cy = Math.floor(api.rnd(c, 2, seed + 71) * 26) + 2;
    for (let s = 0; s < 6; s++) {
      if (cx >= 0 && cx < TILE_PX && cy >= 0 && cy < TILE_PX) {
        api.px(cx, cy, '#5c5f65', 66, 0.95);
        if (cy > 0) api.px(cx, cy - 1, '#989ca2', 158, 0.78);
      }
      cx += 1;
      if (api.rnd(c, s, seed + 75) > 0.65) cy += 1;
    }
  }
}

function paintOreTile(
  api: TileCanvasApi,
  darkHex: string,
  midHex: string,
  brightHex: string,
  specHex: string,
  crystalRough: number,
  seed: number,
  emissiveHex?: string,
): void {
  paintStoneBase(api, seed);

  // 5 clustered multi-pixel mineral veins with recessed stone sockets and specular crystal facets
  const clusters: Array<[number, number, number, number]> = [
    [5, 5, 5, 4],
    [19, 6, 6, 4],
    [11, 14, 6, 5],
    [22, 20, 5, 5],
    [5, 22, 6, 4],
  ];

  for (let ci = 0; ci < clusters.length; ci++) {
    const [ox, oy, w, h] = clusters[ci];
    // Dark recessed stone socket rim around cluster
    for (let dy = -1; dy <= h; dy++) {
      for (let dx = -1; dx <= w; dx++) {
        const px = ox + dx;
        const py = oy + dy;
        if (px < 0 || px >= TILE_PX || py < 0 || py >= TILE_PX) continue;
        const dist = Math.hypot((dx - (w - 1) / 2) / (w * 0.58), (dy - (h - 1) / 2) / (h * 0.58));
        if (dist > 0.92 && dist < 1.28) {
          api.px(px, py, dy < 0 ? '#5c5e62' : '#96989c', dy < 0 ? 74 : 156);
        }
      }
    }
    // Faceted crystal nugget body
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const px = ox + dx;
        const py = oy + dy;
        const dist = Math.hypot((dx - (w - 1) / 2) / (w * 0.56), (dy - (h - 1) / 2) / (h * 0.56));
        if (dist > 1.02) continue;
        const isTopLeft = dx <= Math.floor(w / 2) && dy <= Math.floor(h / 2);
        const isBottomEdge = dy >= h - 1 || dx >= w - 1;
        let col = midHex;
        let bh = 186;
        let r = crystalRough;
        if (dx === 1 && dy === 1) {
          col = specHex;
          bh = 232;
          r = Math.max(0.12, crystalRough - 0.1);
          if (emissiveHex) api.emit(px, py, emissiveHex);
        } else if (isTopLeft && api.rnd(px, py, seed + 90 + ci) > 0.35) {
          col = brightHex;
          bh = 208;
        } else if (isBottomEdge) {
          col = darkHex;
          bh = 148;
          r = crystalRough + 0.1;
        }
        api.px(px, py, col, bh, r, crystalRough < 0.36 ? 0.62 : 0.18);
      }
    }
  }
}

function paintOakPlanks(api: TileCanvasApi, seed: number): void {
  const plankCount = 4;
  const plankH = TILE_PX / plankCount; // 8px each
  const plankTones = ['#b98f58', '#ad834d', '#be955d', '#b28750'];
  const jointCols = [16, 6, 23, 12];

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    const base = plankTones[p % plankTones.length];
    const jointX = jointCols[p % jointCols.length];

    for (let dy = 0; dy < plankH; dy++) {
      const y = y0 + dy;
      for (let x = 0; x < TILE_PX; x++) {
        const isHSeam = dy === 0;
        const isVSeam = x === jointX;
        if (isHSeam || isVSeam) {
          api.px(x, y, '#6e4d28', 42, 0.9);
          continue;
        }
        const isBevelTop = dy === 1 || x === jointX + 1;
        const isBevelBottom = dy === plankH - 1 || x === jointX - 1;
        const grain = (valueNoise2D(x / 9, y * 0.9, 16, seed + p * 7) - 0.5) * 18;
        const fine = (api.rnd(x, y, seed + 40) - 0.5) * 6;
        const bevel = isBevelTop ? 13 : isBevelBottom ? -12 : 0;
        const h = isBevelTop ? 166 : isBevelBottom ? 104 : clampByte(138 + grain * 0.6);
        api.px(x, y, shiftRgb(base, grain + fine + bevel, 2), h);
      }
    }

    // Recessed wooden dowel pegs near plank joints
    const pegY = y0 + 4;
    const leftPegX = (jointX - 2 + TILE_PX) % TILE_PX;
    const rightPegX = (jointX + 2) % TILE_PX;
    api.px(leftPegX, pegY, '#5b3f1f', 78);
    api.px(rightPegX, pegY, '#5b3f1f', 78);
  }
}

function paintCobblestone(api: TileCanvasApi, seed: number): void {
  // Deep recessed mortar bed
  api.rect(0, 0, TILE_PX, TILE_PX, '#46484b', 34, 0.94);

  // Hand-arranged interlocking 32x32 cobblestones (tiled seamlessly at borders)
  const stones: Array<[number, number, number, number, string]> = [
    [1, 1, 9, 7, '#84868a'],
    [11, 1, 11, 8, '#77797d'],
    [23, 1, 8, 7, '#8d8f93'],
    [1, 9, 7, 8, '#727579'],
    [9, 10, 10, 7, '#8a8b8e'],
    [20, 9, 11, 8, '#7b7d81'],
    [1, 18, 11, 6, '#87898c'],
    [13, 18, 9, 7, '#75787c'],
    [23, 18, 8, 7, '#828488'],
    [1, 25, 8, 6, '#797b7f'],
    [10, 26, 12, 5, '#898b8f'],
    [23, 26, 8, 5, '#73767a'],
  ];

  stones.forEach(([sx, sy, sw, sh, base], idx) => {
    for (let dy = 0; dy < sh; dy++) {
      for (let dx = 0; dx < sw; dx++) {
        // Round off the 4 outer corners of each cobble for organic stone silhouettes
        const corner = (dx === 0 || dx === sw - 1) && (dy === 0 || dy === sh - 1);
        if (corner) continue;

        const px = sx + dx;
        const py = sy + dy;
        const topLit = dy === 0 || (dy === 1 && dx > 0 && dx < sw - 1);
        const botShade = dy === sh - 1 || dx === sw - 1;
        const leftLit = dx === 0 && dy > 0 && dy < sh - 1;
        const n = (api.fbm(px, py, 4, seed + idx * 5) - 0.5) * 18 + (api.rnd(px, py, seed + idx) - 0.5) * 8;
        const shade = (topLit ? 19 : 0) + (leftLit ? 8 : 0) - (botShade ? 21 : 0);
        const warm = idx % 3 === 0 ? 4 : idx % 3 === 1 ? -3 : 0;
        const bh = clampByte(166 + (topLit ? 32 : 0) - (botShade ? 40 : 0) + n * 0.65);
        api.px(px, py, shiftRgb(base, n + shade, warm), bh);
      }
    }
  });

  // Subtle weathered mossy specks tucked into mortar intersections for lived-in stonework
  for (let i = 0; i < 10; i++) {
    const mx = Math.floor(api.rnd(i, 1, seed + 95) * 30) + 1;
    const my = Math.floor(api.rnd(i, 2, seed + 96) * 30) + 1;
    if (mx % 10 === 0 || my % 8 === 0) {
      api.px(mx, my, '#4e6340', 54, 0.92);
    }
  }
}

function paintLeafCanopy(
  api: TileCanvasApi,
  darkHex: string,
  midHex: string,
  brightHex: string,
  tipHex: string,
  seed: number,
): void {
  // Draw overlapping organic pixel-art leaf sprigs with natural sky gaps
  const sprigCenters: Array<[number, number, number]> = [
    [4, 4, 4], [12, 3, 4], [21, 5, 4], [28, 3, 3],
    [2, 11, 4], [9, 10, 5], [17, 11, 4], [25, 11, 5],
    [5, 19, 5], [14, 18, 4], [22, 19, 5], [29, 18, 4],
    [3, 27, 4], [11, 26, 5], [19, 27, 4], [27, 26, 5],
  ];

  // Subtle dark inner branch twigs
  for (let i = 0; i < 6; i++) {
    const bx = Math.floor(api.rnd(i, 0, seed + 1) * 24) + 3;
    const by = Math.floor(api.rnd(i, 1, seed + 2) * 24) + 3;
    api.rect(bx, by, 3, 2, darkHex, 95);
  }

  for (let i = 0; i < sprigCenters.length; i++) {
    const [cx, cy, rad] = sprigCenters[i];
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const px = (cx + dx + TILE_PX) % TILE_PX;
        const py = (cy + dy + TILE_PX) % TILE_PX;
        // Diamond-oval leaf cluster silhouette
        const d = Math.abs(dx) * 0.85 + Math.abs(dy) * 0.95;
        if (d > rad + 0.3) continue;
        // Leave occasional crisp cutout pinholes between sprigs
        if (d > rad - 0.6 && api.rnd(px, py, seed + 20 + i) < 0.45) continue;

        let col = midHex;
        let h = 148;
        if (dy < -1 && dx <= 0) {
          col = api.rnd(px, py, seed + 40) > 0.45 ? tipHex : brightHex;
          h = 188;
        } else if (dy <= 0) {
          col = api.rnd(px, py, seed + 41) > 0.55 ? brightHex : midHex;
          h = 165;
        } else if (dy >= rad - 1 || dx >= rad - 1) {
          col = darkHex;
          h = 104;
        } else {
          col = api.rnd(px, py, seed + 42) > 0.72 ? darkHex : midHex;
          h = 136;
        }
        api.px(px, py, col, h);
      }
    }
  }
}

function paintWoolWeave(api: TileCanvasApi, baseHex: string, seed: number): void {
  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      // Interlocking woven knitted loops every 4x4 px
      const cellX = x % 4;
      const cellY = y % 4;
      const weave = ((Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 ? cellX === 0 || cellY === 3 : cellY === 0 || cellX === 3)
        ? -12
        : cellX === 1 && cellY === 1
          ? 10
          : 0;
      const fluff = (api.fbm(x, y, 5, seed) - 0.5) * 14 + (api.rnd(x, y, seed + 9) - 0.5) * 8;
      const h = clampByte(132 + weave * 2.2 + fluff * 0.7);
      api.px(x, y, shiftRgb(baseHex, weave + fluff), h);
    }
  }
}

const TILE_PAINTERS: Record<number, TilePainter> = {
  [TILE.GRASS_TOP]: (api) => {
    fillLayeredNoise(api, '#5c9f3a', 15, 7, 10, 134, 24);
    // Layered meadow blade tufts, sunlit tips, and subtle wild clover specks
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const v = api.rnd(x, y, 11);
        if (v > 0.86) {
          api.px(x, y, '#7ec450', 176);
          if (y + 1 < TILE_PX) api.px(x, y + 1, '#47802c', 108);
          if (x + 1 < TILE_PX && v > 0.93) api.px(x + 1, y, '#6cb242', 158);
        } else if (v < 0.11) {
          api.px(x, y, '#3f7325', 96);
        } else if (v > 0.495 && v < 0.506) {
          // Tiny sun-dappled meadow clover highlight
          api.px(x, y, '#96d663', 184);
        }
      }
    }
  },

  [TILE.GRASS_SIDE]: (api) => {
    // Rich clumped dirt below
    TILE_PAINTERS[TILE.DIRT](api);
    // Scalloped overhanging turf lip with crisp layered drop-shadow beneath
    for (let x = 0; x < TILE_PX; x++) {
      const wave = Math.sin(x * 0.45) * 1.5 + (api.rnd(x, 0, 21) - 0.5) * 3.4;
      const overhang = Math.max(5, Math.min(13, Math.round(7.8 + wave)));
      for (let y = 0; y < overhang; y++) {
        const grain = (api.rnd(x, y, 22) - 0.5) * 18;
        let col: string;
        let h: number;
        if (y === 0) {
          col = shiftRgb('#7bc350', grain * 0.6);
          h = 186;
        } else if (y === overhang - 1) {
          col = shiftRgb('#396c21', grain * 0.5);
          h = 152;
        } else {
          col = shiftRgb(y < overhang - 2 ? '#5fa53d' : '#4b8a2e', grain);
          h = 170;
        }
        api.px(x, y, col, h);
      }
      // Subtle cast shadow onto the dirt directly beneath the grass overhang
      if (overhang < TILE_PX) {
        api.px(x, overhang, '#513622', 90);
      }
      if (overhang + 1 < TILE_PX && api.rnd(x, 1, 25) > 0.4) {
        api.px(x, overhang + 1, '#66462f', 106);
      }
    }
  },

  [TILE.DIRT]: (api) => {
    fillLayeredNoise(api, '#855d3f', 16, 8, 30, 126, 28);
    // Embedded small rounded pebbles & loamy soil clumps
    for (let i = 0; i < 20; i++) {
      const px = Math.floor(api.rnd(i, 1, 32) * 30) + 1;
      const py = Math.floor(api.rnd(i, 2, 33) * 30) + 1;
      const isPebble = i % 3 === 0;
      if (isPebble) {
        api.px(px, py, '#a19383', 168);
        api.px(px + 1, py, '#776a5e', 142);
        api.px(px, py + 1, '#583d29', 94);
      } else {
        api.px(px, py, '#5a3b25', 90);
        if (px + 1 < TILE_PX) api.px(px + 1, py, '#a67b56', 150);
      }
    }
  },

  [TILE.STONE]: (api) => {
    paintStoneBase(api, 40);
  },

  [TILE.COBBLESTONE]: (api) => {
    paintCobblestone(api, 50);
  },

  [TILE.OAK_LOG_SIDE]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        // Vertical sinuous bark ridges and deep furrowed troughs
        const wobble = Math.sin(y * 0.25 + x * 0.3) * 0.7;
        const ridgePos = ((x + wobble) % 6 + 6) % 6;
        const isDeepFurrow = ridgePos < 1.15;
        const isRidgeCrest = ridgePos >= 2.2 && ridgePos < 4.0;
        const n = (valueNoise2D(x / 3, y / 7, 16, 60) - 0.5) * 20 + (api.rnd(x, y, 61) - 0.5) * 9;
        const offset = isDeepFurrow ? -30 : isRidgeCrest ? 16 : -4;
        const h = isDeepFurrow ? 46 : isRidgeCrest ? 192 : 124;
        api.px(x, y, shiftRgb('#674c2f', offset + n, isRidgeCrest ? 3 : -2), clampByte(h + n * 0.65));
      }
    }
    // Small organic bark knot + subtle mossy bark lichen flecks
    api.rect(19, 13, 3, 4, '#3a2715', 66);
    api.px(20, 14, '#846442', 160);
    api.px(7, 22, '#5a6e3e', 170);
    api.px(8, 23, '#4c5f34', 156);
    api.px(25, 6, '#586c3d', 168);
  },

  [TILE.OAK_LOG_TOP]: (api) => {
    // Outer thick dark bark border
    fillLayeredNoise(api, '#543c23', 10, 6, 64, 152, 20);
    // Sapwood + concentric annual growth rings
    for (let y = 2; y < TILE_PX - 2; y++) {
      for (let x = 2; x < TILE_PX - 2; x++) {
        const dx = x - 15.5;
        const dy = y - 15.5;
        const radial = Math.hypot(dx, dy) + (api.fbm(x, y, 6, 65) - 0.5) * 1.6;
        const isBarkEdge = x === 2 || x === 29 || y === 2 || y === 29;
        if (isBarkEdge) {
          api.px(x, y, '#7e5d38', 132);
          continue;
        }
        const ringWave = Math.sin(radial * 2.1);
        const isDarkRing = ringWave < -0.35;
        const grain = (api.rnd(x, y, 66) - 0.5) * 10;
        const base = radial < 4 ? '#987246' : isDarkRing ? '#a98251' : '#cfa873';
        api.px(x, y, shiftRgb(base, grain), isDarkRing ? 112 : 144);
      }
    }
    // Heartwood radial split lines
    api.rect(15, 11, 1, 9, '#7a5933', 76);
    api.rect(12, 16, 8, 1, '#7a5933', 76);
  },

  [TILE.OAK_LEAVES]: (api) => {
    paintLeafCanopy(api, '#265318', '#3c7c25', '#5aa236', '#79c24a', 70);
  },

  [TILE.OAK_PLANKS]: (api) => {
    paintOakPlanks(api, 80);
  },

  [TILE.SAND]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        // Tileable wind-carved desert dune ridges + sparkling silica micro-grains
        const ridge = (ridgeNoise2D(x / 8, y / 4, 8, 92) - 0.5) * 15;
        const ripple = Math.sin(y * 0.3927 + Math.sin(x * 0.1963) * 1.15) * 7;
        const fine = (api.rnd(x, y, 90) - 0.5) * 14;
        const glint = api.rnd(x, y, 91) > 0.93 ? 22 : 0;
        const h = clampByte(128 + ridge * 1.9 + ripple * 1.6 + fine * 0.35);
        api.px(
          x,
          y,
          shiftRgb('#dfd197', ridge * 0.55 + ripple + fine + glint, glint > 0 ? 5 : 2),
          h,
          glint > 0 ? 0.28 : undefined,
        );
      }
    }
  },

  [TILE.WATER]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const cell = worleyNoise2D(x / 8, y / 8, 4, 102);
        const w1 = Math.sin((x * 0.3927 + y * 0.1963) * 2.0);
        const w2 = Math.cos((x * 0.1963 - y * 0.3927) * 2.0);
        const wave = (w1 + w2) * 8 + (api.rnd(x, y, 100) - 0.5) * 6;
        const causticWeb = cell < 0.2 ? (0.2 - cell) * 115 : 0;
        const r = clampByte(32 + wave * 0.45 + causticWeb * 0.72);
        const g = clampByte(118 + wave * 0.85 + causticWeb * 0.95);
        const b = clampByte(212 + wave * 0.85 + causticWeb * 0.75);
        api.px(x, y, `rgba(${r},${g},${b},0.78)`, clampByte(128 + wave * 2.1 + causticWeb * 1.2), 0.12);
      }
    }
  },

  [TILE.BEDROCK]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const plate = api.fbm(x, y, 4, 110);
        const fine = api.rnd(x, y, 111);
        const v = plate * 0.72 + fine * 0.28;
        let col = '#17171a';
        let h = 50;
        if (v > 0.66) {
          col = '#64666c';
          h = 205;
        } else if (v > 0.48) {
          col = '#43454a';
          h = 148;
        } else if (v > 0.3) {
          col = '#2b2c30';
          h = 98;
        }
        api.px(x, y, col, h);
      }
    }
  },

  [TILE.COAL_ORE]: (api) => paintOreTile(api, '#141517', '#26282c', '#3c4047', '#585d66', 0.48, 120),
  [TILE.IRON_ORE]: (api) => paintOreTile(api, '#8a6952', '#c8a182', '#e4c3a6', '#fff0de', 0.34, 130),
  [TILE.GOLD_ORE]: (api) => paintOreTile(api, '#9b6c0e', '#e4b31c', '#ffe252', '#fff9b8', 0.24, 140, '#6e5210'),
  [TILE.DIAMOND_ORE]: (api) => paintOreTile(api, '#138291', '#2ed6db', '#88f8fa', '#e8ffff', 0.2, 150, '#1e8a96'),

  [TILE.GLASS]: (api) => {
    // Beveled crystal glass border with delicate corner joints & diagonal glare streaks
    api.rect(0, 0, TILE_PX, 2, '#c8ebf5', 175, 0.2);
    api.rect(0, 30, TILE_PX, 2, '#8ebbd0', 155, 0.2);
    api.rect(0, 0, 2, TILE_PX, '#c8ebf5', 175, 0.2);
    api.rect(30, 0, 2, TILE_PX, '#8ebbd0', 155, 0.2);
    // Subtle inner aqua bevel
    api.rect(2, 2, 28, 1, 'rgba(220,248,255,0.65)', 148, 0.18);
    api.rect(2, 2, 1, 28, 'rgba(220,248,255,0.65)', 148, 0.18);
    // Crisp white diagonal reflection glints
    const glints: Array<[number, number]> = [
      [5, 8], [6, 7], [7, 6], [8, 5],
      [6, 11], [7, 10], [8, 9], [9, 8], [10, 7], [11, 6],
      [21, 25], [22, 24], [23, 23], [24, 22], [25, 21],
    ];
    for (const [gx, gy] of glints) {
      api.px(gx, gy, '#effbff', 180, 0.12);
    }
  },

  [TILE.BRICKS]: (api) => {
    // Recessed light-gray lime mortar bed
    fillLayeredNoise(api, '#ccc5ba', 5, 4, 169, 44, 8);
    const rows = 4;
    const rowH = 8;
    const brickTones = ['#9d4838', '#ab503e', '#8f3f31', '#a54c3b', '#964435'];

    for (let row = 0; row < rows; row++) {
      const y0 = row * rowH;
      const offset = row % 2 === 0 ? 0 : 8;
      for (let col = -1; col < 3; col++) {
        const x0 = col * 16 + offset;
        const tone = brickTones[Math.abs(row * 3 + col + 7) % brickTones.length];
        for (let dy = 0; dy < 7; dy++) {
          for (let dx = 0; dx < 15; dx++) {
            const bx = x0 + dx;
            const by = y0 + dy;
            if (bx < 0 || bx >= TILE_PX || by < 0 || by >= TILE_PX) continue;
            const topBevel = dy === 0 ? 14 : 0;
            const leftBevel = dx === 0 ? 7 : 0;
            const botShadow = dy === 6 ? -16 : dx === 14 ? -10 : 0;
            const grain = (api.fbm(bx, by, 4, 170) - 0.5) * 14 + (api.rnd(bx, by, 171) - 0.5) * 8;
            const bh = clampByte(174 + (dy === 0 ? 22 : dy === 6 ? -26 : 0) + grain * 0.4);
            api.px(bx, by, shiftRgb(tone, topBevel + leftBevel + botShadow + grain, 3), bh);
          }
        }
      }
    }
  },

  [TILE.CRAFTING_TOP]: (api) => {
    fillLayeredNoise(api, '#ba8c52', 8, 5, 180, 146, 12);
    // Chamfered dark-oak perimeter frame
    api.rect(0, 0, TILE_PX, 2, '#5a3a1d', 178);
    api.rect(0, 30, TILE_PX, 2, '#492e15', 178);
    api.rect(0, 0, 2, TILE_PX, '#5a3a1d', 178);
    api.rect(30, 0, 2, TILE_PX, '#492e15', 178);
    // Inner gold-oak highlight rim
    api.rect(2, 2, 28, 1, '#d6a96c', 162);
    api.rect(2, 2, 1, 28, '#d6a96c', 162);
    // 3x3 inlaid crafting grid grooves
    for (const g of [11, 20]) {
      api.rect(g, 2, 2, 28, '#533519', 62);
      api.rect(2, g, 28, 2, '#533519', 62);
      api.rect(g + 2, 3, 1, 26, '#d3a669', 158);
      api.rect(3, g + 2, 26, 1, '#d3a669', 158);
    }
    // Corner brass studs
    for (const [rx, ry] of [[1, 1], [30, 1], [1, 30], [30, 30]]) {
      api.px(rx, ry, '#e5c163', 210, 0.26);
    }
  },

  [TILE.CRAFTING_SIDE]: (api) => {
    paintOakPlanks(api, 190);
    // Thick tabletop overhang molding
    api.rect(0, 0, TILE_PX, 5, '#724b26', 184);
    api.rect(0, 0, TILE_PX, 1, '#98693b', 194);
    api.rect(0, 5, TILE_PX, 1, '#462c13', 68);
    // Left: Hanging steel handsaw with teeth + wooden handle
    api.rect(6, 7, 5, 4, '#5a391b', 192);
    api.rect(7, 8, 3, 2, '#8b5d31', 160);
    api.rect(6, 11, 5, 13, '#adb5bd', 196, 0.32);
    api.rect(6, 11, 1, 13, '#dce3e9', 208, 0.24);
    for (let ty = 12; ty < 24; ty += 2) {
      api.px(11, ty, '#767e86', 170, 0.36);
    }
    // Right: Hanging forged iron hammer & pincers
    api.rect(19, 8, 8, 4, '#5a6068', 198, 0.34);
    api.rect(20, 8, 6, 1, '#8d96a0', 210, 0.26);
    api.rect(22, 12, 2, 13, '#7b532b', 185);
    api.rect(23, 12, 1, 13, '#9d6e3e', 192);
  },

  [TILE.FURNACE_FRONT]: (api) => {
    paintCobblestone(api, 200);
    // Heavy dressed stone outer bezel
    api.rect(0, 0, TILE_PX, 3, '#63666b', 175);
    api.rect(0, 29, TILE_PX, 3, '#55585d', 175);
    // Upper ash-vent slot
    api.rect(5, 6, 22, 8, '#414347', 88);
    api.rect(6, 7, 20, 6, '#1c1d20', 30);
    api.rect(7, 8, 18, 2, '#2d2f34', 44);
    // Lower vaulted firebox with glowing orange/gold embers & iron grate
    api.rect(6, 17, 20, 11, '#3b3939', 82);
    api.rect(8, 18, 16, 9, '#171312', 26);
    // Glowing coal bed (self-illuminated in emissive atlas)
    api.rect(9, 22, 14, 4, '#b83c14', 110, 0.4);
    api.emitRect(9, 22, 14, 4, '#9a2c0c');
    api.rect(10, 22, 12, 3, '#f2781c', 130, 0.32);
    api.emitRect(10, 22, 12, 3, '#e86814');
    api.rect(12, 23, 8, 2, '#ffd859', 148, 0.26);
    api.emitRect(12, 23, 8, 2, '#ffcf48');
    api.rect(14, 23, 4, 1, '#fff7c4', 160, 0.22);
    api.emitRect(14, 23, 4, 1, '#fff2b0');
    // Vertical forged iron grate bars across firebox
    for (const gx of [11, 16, 20]) {
      api.rect(gx, 18, 1, 8, '#2b2d30', 172, 0.42);
      api.emitRect(gx, 18, 1, 8, '#000000');
    }
  },

  [TILE.FURNACE_SIDE]: (api) => {
    paintCobblestone(api, 210);
    api.rect(0, 0, TILE_PX, 3, '#66696e', 176);
    api.rect(0, 3, TILE_PX, 1, '#434549', 58);
    api.rect(0, 15, TILE_PX, 1, '#434549', 58);
    api.rect(0, 16, TILE_PX, 1, '#8d9095', 166);
  },

  [TILE.FURNACE_TOP]: (api) => {
    paintStoneBase(api, 220);
    // Dressed stone masonry border with quartered stone slab joints
    api.rect(0, 0, TILE_PX, 2, '#53555a', 74);
    api.rect(0, 30, TILE_PX, 2, '#53555a', 74);
    api.rect(0, 0, 2, TILE_PX, '#53555a', 74);
    api.rect(30, 0, 2, TILE_PX, '#53555a', 74);
    api.rect(15, 2, 2, 28, '#5c5f64', 76);
    api.rect(2, 15, 28, 2, '#5c5f64', 76);
  },

  [TILE.SNOW]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const drift = (ridgeNoise2D(x / 8, y / 8, 4, 232) - 0.5) * 14 + (api.fbm(x, y, 7, 230) - 0.5) * 10;
        const frostGlint = api.rnd(x, y, 231) > 0.91 ? 16 : 0;
        const r = clampByte(234 + drift + frostGlint);
        const g = clampByte(244 + drift + frostGlint);
        const b = clampByte(252 + drift * 0.65 + frostGlint);
        api.px(
          x,
          y,
          `rgb(${r},${g},${b})`,
          clampByte(132 + drift * 1.7 + frostGlint * 0.9),
          frostGlint > 0 ? 0.22 : undefined,
        );
      }
    }
  },

  [TILE.SNOW_SIDE]: (api) => {
    TILE_PAINTERS[TILE.DIRT](api);
    for (let x = 0; x < TILE_PX; x++) {
      const wave = Math.sin(x * 0.4 + 1.1) * 1.8 + (api.rnd(x, 0, 241) - 0.5) * 3.0;
      const drop = Math.max(6, Math.min(14, Math.round(9 + wave)));
      for (let y = 0; y < drop; y++) {
        const isBottom = y === drop - 1;
        const isShade = y === drop - 2;
        const sparkle = !isBottom && api.rnd(x, y, 242) > 0.9;
        const col = isBottom ? '#b6d0e0' : isShade ? '#d8eaf4' : sparkle ? '#ffffff' : '#f1f8fc';
        api.px(x, y, col, isBottom ? 156 : 176, sparkle ? 0.24 : undefined);
      }
      if (drop < TILE_PX) api.px(x, drop, '#593d29', 96);
    }
  },

  [TILE.ICE]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const frost = (api.fbm(x, y, 6, 250) - 0.5) * 18;
        const crack = worleyNoise2D(x / 8, y / 8, 4, 252);
        const vein = crack < 0.1 ? (0.1 - crack) * 420 : 0;
        const r = clampByte(132 + frost + vein * 0.9);
        const g = clampByte(190 + frost + vein * 0.75);
        const b = clampByte(244 + frost * 0.5 + vein * 0.35);
        api.px(
          x,
          y,
          `rgba(${r},${g},${b},0.84)`,
          clampByte(128 + frost + vein * 1.4),
          vein > 6 ? 0.1 : 0.18,
        );
      }
    }
    // Crisp glacial specular diagonal streaks
    for (let i = 3; i < 24; i++) {
      api.px(i, i, 'rgba(238,250,255,0.94)', 176, 0.08);
      if (i + 3 < 28 && i < 18) api.px(i + 5, i, 'rgba(222,245,255,0.78)', 162, 0.12);
    }
  },

  [TILE.BIRCH_LOG_SIDE]: (api) => {
    fillLayeredNoise(api, '#e3e0d6', 9, 5, 260, 140, 16);
    // Iconic horizontal charcoal birch lenticels with warm amber inner-bark accents
    const marks: Array<[number, number, number, number]> = [
      [3, 4, 8, 2], [18, 3, 7, 1],
      [11, 9, 10, 2], [25, 11, 6, 2],
      [2, 16, 9, 2], [16, 17, 7, 2],
      [8, 23, 11, 2], [22, 26, 8, 2],
      [3, 28, 6, 1],
    ];
    for (const [mx, my, mw, mh] of marks) {
      api.rect(mx, my, mw, mh, '#363431', 72);
      api.rect(mx + 1, my, Math.max(1, mw - 2), 1, '#57524a', 88);
      if (my + mh < TILE_PX) {
        api.rect(mx, my + mh, mw, 1, '#c4b89f', 124);
      }
    }
  },

  [TILE.BIRCH_LOG_TOP]: (api) => {
    fillLayeredNoise(api, '#dcd9ce', 7, 4, 270, 152, 14);
    for (let y = 2; y < TILE_PX - 2; y++) {
      for (let x = 2; x < TILE_PX - 2; x++) {
        const radial = Math.hypot(x - 15.5, y - 15.5);
        const isRing = Math.sin(radial * 2.0) < -0.3;
        const n = (api.rnd(x, y, 271) - 0.5) * 8;
        api.px(x, y, shiftRgb(isRing ? '#b89d70' : '#d6be93', n), isRing ? 114 : 144);
      }
    }
  },

  [TILE.BIRCH_LEAVES]: (api) => {
    paintLeafCanopy(api, '#416f25', '#649c3d', '#86be55', '#a6da6e', 280);
  },

  [TILE.CACTUS_SIDE]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        // 4 deeply fluted vertical cactus ribs
        const rib = x % 8;
        const shade = rib === 0 || rib === 7 ? -24 : rib === 3 || rib === 4 ? 14 : 0;
        const n = (api.rnd(x, y, 290) - 0.5) * 10;
        const h = rib === 0 || rib === 7 ? 68 : rib === 3 || rib === 4 ? 178 : 132;
        api.px(x, y, shiftRgb('#4b8733', shade + n), h);
      }
    }
    // Crisp dark spine clusters along each rib ridge
    for (let x = 3; x < TILE_PX; x += 8) {
      for (let y = 3; y < TILE_PX; y += 7) {
        api.px(x, y, '#1d3315', 210);
        api.px(x + 1, y, '#d8d4b8', 218);
      }
    }
  },

  [TILE.CACTUS_TOP]: (api) => {
    fillLayeredNoise(api, '#4f8c37', 10, 6, 300, 140, 18);
    api.rect(2, 2, 28, 28, '#5da142', 152);
    api.rect(6, 6, 20, 20, '#498232', 136);
    api.rect(13, 13, 6, 6, '#396b25', 112);
    api.rect(15, 15, 2, 2, '#8ac460', 170);
  },

  [TILE.TALL_GRASS]: (api) => {
    const blades: Array<[number, number, number]> = [
      [4, 15, -1], [7, 21, -1], [10, 18, 1], [13, 25, -1],
      [16, 22, 1], [19, 26, -1], [22, 19, 1], [25, 22, 1], [28, 14, 1],
    ];
    for (const [bx, height, dir] of blades) {
      for (let s = 0; s < height; s++) {
        const y = 31 - s;
        const bend = Math.floor((s * s) / 140) * dir;
        const x = Math.max(1, Math.min(30, bx + bend));
        const col = s > height * 0.72 ? '#88cf53' : s > height * 0.35 ? '#5da339' : '#3a7223';
        api.px(x, y, col, 155);
        if (s < height * 0.55) {
          api.px(Math.min(31, x + 1), y, '#47842c', 142);
        }
      }
    }
  },

  [TILE.FLOWER_RED]: (api) => {
    // Curved shaded stem + twin leaves
    for (let y = 14; y < 32; y++) {
      const sx = y < 22 ? 15 : 16;
      api.px(sx, y, '#357123', 140);
      api.px(sx + 1, y, '#4e9134', 156);
    }
    api.rect(11, 22, 4, 3, '#5aa13b', 150);
    api.px(10, 21, '#78be51', 160);
    api.rect(18, 19, 4, 3, '#4c8e32', 150);
    api.px(22, 18, '#78be51', 160);
    // Shaded multi-petal poppy blossom
    api.rect(10, 7, 12, 8, '#c92424', 172);
    api.rect(12, 5, 8, 11, '#df3232', 180);
    api.rect(11, 6, 4, 4, '#ff5c5c', 194);
    api.rect(17, 6, 4, 3, '#f24444', 188);
    api.rect(14, 9, 4, 4, '#291214', 142);
    api.px(15, 10, '#4f2828', 152);
  },

  [TILE.FLOWER_YELLOW]: (api) => {
    for (let y = 16; y < 32; y++) {
      api.px(15, y, '#3d7c27', 140);
      api.px(16, y, '#589c3b', 156);
    }
    api.rect(11, 24, 4, 3, '#5da33d', 150);
    api.rect(17, 21, 4, 3, '#4f9133', 150);
    // Dandelion head with bright crown petals
    api.rect(10, 8, 12, 8, '#ebb91c', 175);
    api.rect(12, 6, 8, 11, '#f8d735', 186);
    api.rect(11, 7, 5, 4, '#fff27a', 196);
    api.rect(14, 10, 4, 4, '#c78a0e', 152);
    api.px(15, 11, '#ffe666', 168);
  },

  [TILE.BOOKSHELF_SIDE]: (api) => {
    paintOakPlanks(api, 340);
    const shelves = [
      { y: 4, h: 10 },
      { y: 18, h: 10 },
    ];
    const palette: Array<[string, string]> = [
      ['#9f2b2b', '#c94444'],
      ['#2d589c', '#4a7bc7'],
      ['#2e7a39', '#49a156'],
      ['#b08225', '#d9a73d'],
      ['#743682', '#9b52ad'],
      ['#b55029', '#d96e43'],
      ['#366e6e', '#529494'],
    ];

    for (let si = 0; si < shelves.length; si++) {
      const { y, h } = shelves[si];
      // Deep shadowed shelf interior
      api.rect(2, y, 28, h, '#2c1c0f', 48, 0.92);
      let bx = 2;
      let bi = 0;
      while (bx < 29) {
        const bw = bx + 4 <= 30 && api.rnd(bx, si, 342) > 0.45 ? 4 : 3;
        if (bx + bw > 30) break;
        const bh = h - (api.rnd(bx, si, 343) > 0.65 ? 2 : 1);
        const by = y + (h - bh);
        const [darkC, lightC] = palette[(bi * 3 + si * 2 + Math.floor(api.rnd(bx, si, 344) * 7)) % palette.length];
        api.rect(bx, by, bw, bh, darkC, 158, 0.78);
        api.rect(bx, by, 1, bh, lightC, 174, 0.72);
        // Gold-leaf or cream spine title band
        api.rect(bx, by + 2, bw, 1, '#f2dfa8', 184, 0.45);
        if (bh >= 8) {
          api.rect(bx, by + bh - 2, bw, 1, '#e0c684', 176, 0.48);
        }
        // Subtle shadow gap between books
        api.rect(bx + bw - 1, by, 1, bh, '#24170c', 82);
        bx += bw;
        bi++;
      }
      // Shelf plank lip shadow
      api.rect(2, y + h, 28, 1, '#684724', 110);
    }
  },

  [TILE.TNT_SIDE]: (api) => {
    // Vertical bundled cylindrical red dynamite sticks
    for (let x = 0; x < TILE_PX; x++) {
      const stickPos = x % 4;
      const shade = stickPos === 0 ? -24 : stickPos === 1 ? 16 : stickPos === 2 ? 4 : -12;
      const h = stickPos === 0 ? 78 : stickPos === 1 ? 174 : 148;
      for (let y = 0; y < TILE_PX; y++) {
        const n = (api.rnd(x, y, 350) - 0.5) * 8;
        api.px(x, y, shiftRgb('#c83224', shade + n), h);
      }
    }
    // Dark strapping bands above & below the label
    api.rect(0, 9, TILE_PX, 2, '#2a2220', 175);
    api.rect(0, 21, TILE_PX, 2, '#2a2220', 175);
    // Crisp off-white paper label
    api.rect(0, 11, TILE_PX, 10, '#ede8dc', 162, 0.88);
    api.rect(0, 11, TILE_PX, 1, '#ffffff', 168);
    api.rect(0, 20, TILE_PX, 1, '#cfc7b6', 150);
    // Crisp pixel typography "T N T"
    // T
    api.rect(4, 13, 6, 2, '#1c1c1e', 155);
    api.rect(6, 15, 2, 4, '#1c1c1e', 155);
    // N
    api.rect(12, 13, 2, 6, '#1c1c1e', 155);
    api.rect(14, 14, 1, 2, '#1c1c1e', 155);
    api.rect(15, 15, 1, 2, '#1c1c1e', 155);
    api.rect(16, 16, 1, 2, '#1c1c1e', 155);
    api.rect(17, 13, 2, 6, '#1c1c1e', 155);
    // T
    api.rect(22, 13, 6, 2, '#1c1c1e', 155);
    api.rect(24, 15, 2, 4, '#1c1c1e', 155);
  },

  [TILE.TNT_TOP]: (api) => {
    api.rect(0, 0, TILE_PX, TILE_PX, '#7d1e15', 110);
    // Grid of circular stick ends
    for (let gy = 2; gy < 30; gy += 7) {
      for (let gx = 2; gx < 30; gx += 7) {
        api.rect(gx, gy, 6, 6, '#cc3526', 166);
        api.rect(gx + 1, gy + 1, 4, 4, '#e24938', 180);
        api.rect(gx + 2, gy + 2, 2, 2, '#282424', 120);
      }
    }
    // Central braided fuse bundle
    api.rect(12, 12, 8, 8, '#202022', 148);
    api.rect(14, 14, 4, 4, '#dfd6c2', 196);
  },

  [TILE.GLOWSTONE]: (api) => {
    // Dark bronze mineral matrix with luminous faceted amber-gold crystals
    fillLayeredNoise(api, '#85581e', 12, 6, 370, 72, 16);
    api.emitRect(0, 0, TILE_PX, TILE_PX, '#382208');
    const crystals: Array<[number, number, number, number]> = [
      [2, 2, 9, 8], [13, 1, 10, 9], [25, 3, 6, 8],
      [1, 12, 8, 9], [11, 12, 11, 8], [23, 13, 8, 8],
      [3, 23, 10, 7], [15, 22, 9, 8], [25, 23, 6, 7],
    ];
    for (let i = 0; i < crystals.length; i++) {
      const [cx, cy, cw, ch] = crystals[i];
      for (let dy = 0; dy < ch; dy++) {
        for (let dx = 0; dx < cw; dx++) {
          const edge = dx === 0 || dy === 0 || dx === cw - 1 || dy === ch - 1;
          const core = dx >= 2 && dx < cw - 2 && dy >= 2 && dy < ch - 2;
          const col = core ? '#fff8cc' : edge ? '#d39634' : '#f7cf63';
          const emCol = core ? '#ffe994' : edge ? '#9e6816' : '#e0a938';
          const h = core ? 218 : edge ? 132 : 182;
          const r = core ? 0.24 : 0.38;
          api.px(cx + dx, cy + dy, col, h, r);
          api.emit(cx + dx, cy + dy, emCol);
        }
      }
    }
  },

  [TILE.OBSIDIAN]: (api) => {
    // Sleek volcanic glass with Worley conchoidal fracture planes & subtle deep royal-amethyst sheen
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const f1 = api.fbm(x, y, 5, 380);
        const cell = worleyNoise2D(x / 8, y / 8, 4, 382);
        let col = '#100a1c';
        let h = 118;
        let r = 0.34;
        let m = 0.16;
        if (cell < 0.09) {
          col = '#3d2568';
          h = 166;
          r = 0.24;
          m = 0.28;
        } else if (f1 > 0.62) {
          col = '#2a1a47';
          h = 152;
          r = 0.28;
          m = 0.22;
        } else if (f1 > 0.42) {
          col = '#1b112e';
          h = 132;
          r = 0.34;
        }
        api.px(x, y, col, h, r, m);
      }
    }
  },

  [TILE.SANDSTONE_SIDE]: (api) => {
    // Dressed smooth upper cornice + layered sedimentary sandstone body
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const strata = Math.sin(y * 0.55) * 7 + (api.fbm(x, y, 6, 390) - 0.5) * 12;
        const fine = (api.rnd(x, y, 391) - 0.5) * 8;
        let base = '#d8c890';
        let h = clampByte(132 + strata * 1.4);
        if (y < 6) {
          base = '#e8dca8';
          h = 162;
        } else if (y === 6 || y === 7) {
          base = '#b3a068';
          h = 72;
        } else if (y === 8) {
          base = '#efe4b4';
          h = 168;
        }
        api.px(x, y, shiftRgb(base, strata + fine), h);
      }
    }
    // Carved geometric frieze notches along top cornice
    for (let x = 2; x < TILE_PX; x += 6) {
      api.rect(x, 2, 3, 2, '#c4b37a', 96);
    }
  },

  [TILE.SANDSTONE_TOP]: (api) => {
    fillLayeredNoise(api, '#e3d69f', 9, 5, 400, 140, 14);
    // Subtle dressed ashlar outer bevel
    api.rect(0, 0, TILE_PX, 1, '#efe4b4', 162);
    api.rect(0, 0, 1, TILE_PX, '#efe4b4', 162);
    api.rect(0, 31, TILE_PX, 1, '#bfa972', 102);
    api.rect(31, 0, 1, TILE_PX, '#bfa972', 102);
  },

  [TILE.TORCH]: (api) => {
    // Wooden torch stick with charred iron collar & multi-tone glowing flame
    api.rect(14, 12, 4, 20, '#855b30', 152);
    api.rect(14, 12, 1, 20, '#a67642', 168);
    api.rect(17, 12, 1, 20, '#5e3d1d', 120);
    // Iron collar band
    api.rect(13, 12, 6, 2, '#3a3c40', 180, 0.36);
    // Glowing flame core (self-illuminated in emissive atlas)
    api.rect(13, 6, 6, 6, '#ff7b14', 190, 0.25);
    api.emitRect(13, 6, 6, 6, '#f26a0c');
    api.rect(14, 4, 4, 7, '#ffc633', 205, 0.2);
    api.emitRect(14, 4, 4, 7, '#ffbe28');
    api.rect(15, 3, 2, 6, '#fff8ba', 220, 0.16);
    api.emitRect(15, 3, 2, 6, '#fff4ad');
    api.px(15, 2, '#ffffff', 230, 0.12);
    api.emit(15, 2, '#ffffff');
  },

  [TILE.GRAVEL]: (api) => {
    // Packed multi-tone rounded river pebbles
    api.rect(0, 0, TILE_PX, TILE_PX, '#565350', 64);
    const pebblePalette = ['#9a9590', '#837f7a', '#aba6a1', '#6e6a66', '#94887c'];
    for (let gy = 0; gy < TILE_PX; gy += 4) {
      for (let gx = 0; gx < TILE_PX; gx += 4) {
        const jx = Math.floor((api.rnd(gx, gy, 420) - 0.5) * 2);
        const jy = Math.floor((api.rnd(gx, gy, 421) - 0.5) * 2);
        const px0 = gx + jx;
        const py0 = gy + jy;
        const base = pebblePalette[Math.floor(api.rnd(gx, gy, 422) * pebblePalette.length)];
        for (let dy = 0; dy < 4; dy++) {
          for (let dx = 0; dx < 4; dx++) {
            if ((dx === 0 || dx === 3) && (dy === 0 || dy === 3)) continue;
            const px = ((px0 + dx) % TILE_PX + TILE_PX) % TILE_PX;
            const py = ((py0 + dy) % TILE_PX + TILE_PX) % TILE_PX;
            const shade = dy === 0 ? 15 : dy === 3 ? -16 : 0;
            api.px(px, py, shiftRgb(base, shade), dy === 0 ? 184 : dy === 3 ? 96 : 154);
          }
        }
      }
    }
  },

  [TILE.WOOL_WHITE]: (api) => paintWoolWeave(api, '#eceae3', 430),
  [TILE.WOOL_RED]: (api) => paintWoolWeave(api, '#b8322c', 440),
  [TILE.WOOL_BLUE]: (api) => paintWoolWeave(api, '#365aa8', 450),

  [TILE.BED_TOP]: (api) => {
    // Quilted crimson wool blanket
    paintWoolWeave(api, '#c4322b', 460);
    // Crisp folded white turnover sheet band
    api.rect(0, 11, TILE_PX, 4, '#ece9e1', 162);
    api.rect(0, 11, TILE_PX, 1, '#ffffff', 176);
    api.rect(0, 15, TILE_PX, 1, '#8c1e18', 82);
    // Plump white pillow at head of bed with soft indentation
    api.rect(0, 0, TILE_PX, 11, '#dedad0', 142);
    api.rect(2, 2, 28, 7, '#f7f5f0', 184);
    api.rect(4, 3, 24, 5, '#ffffff', 198);
    api.rect(10, 5, 12, 2, '#e8e5dc', 168);
    // Footboard dark shadow seam
    api.rect(0, 30, TILE_PX, 2, '#7d1a15', 86);
  },

  [TILE.BED_SIDE]: (api) => {
    paintOakPlanks(api, 470);
    // Pillow + blanket overhang on upper half
    api.rect(0, 0, 11, 11, '#ece9e1', 176);
    api.rect(1, 1, 9, 8, '#ffffff', 188);
    api.rect(11, 0, 21, 11, '#c4322b', 174);
    api.rect(11, 10, 21, 2, '#8c1f1a', 132);
    // Sturdy carved oak rail
    api.rect(0, 12, TILE_PX, 10, '#ad7e46', 162);
    api.rect(0, 12, TILE_PX, 1, '#cf9d5e', 178);
    api.rect(0, 21, TILE_PX, 1, '#6b4922', 94);
    // Bed legs + shadowed underside gap
    api.rect(5, 22, 22, 10, '#4a3017', 58);
    api.rect(0, 22, 5, 10, '#785027', 170);
    api.rect(27, 22, 5, 10, '#785027', 170);
  },

  [TILE.CHEST_TOP]: (api) => {
    fillLayeredNoise(api, '#a97434', 9, 5, 480, 148, 14);
    // Plank lines across chest lid
    for (const y of [10, 20]) {
      api.rect(3, y, 26, 1, '#6f481c', 74);
      api.rect(3, y + 1, 26, 1, '#c79047', 160);
    }
    // Hammered dark-oak & iron perimeter bands
    api.rect(0, 0, TILE_PX, 3, '#4c3014', 194, 0.45);
    api.rect(0, 29, TILE_PX, 3, '#4c3014', 194, 0.45);
    api.rect(0, 0, 3, TILE_PX, '#4c3014', 194, 0.45);
    api.rect(29, 0, 3, TILE_PX, '#4c3014', 194, 0.45);
    api.rect(3, 3, 26, 1, '#d19b51', 168);
    // Corner iron rivets
    for (const [rx, ry] of [[1, 1], [30, 1], [1, 30], [30, 30]]) {
      api.px(rx, ry, '#8b939b', 222, 0.28);
    }
  },

  [TILE.CHEST_SIDE]: (api) => {
    fillLayeredNoise(api, '#9e6b2d', 9, 5, 490, 146, 14);
    api.rect(0, 0, TILE_PX, 3, '#482d12', 192, 0.46);
    api.rect(0, 29, TILE_PX, 3, '#482d12', 192, 0.46);
    api.rect(0, 0, 3, TILE_PX, '#482d12', 192, 0.46);
    api.rect(29, 0, 3, TILE_PX, '#482d12', 192, 0.46);
    // Deep lid separation groove
    api.rect(0, 10, TILE_PX, 2, '#2d1a09', 36, 0.9);
    api.rect(3, 12, 26, 1, '#c78f46', 164);
  },

  [TILE.CHEST_FRONT]: (api) => {
    TILE_PAINTERS[TILE.CHEST_SIDE](api);
    // Embossed hammered-iron & gleaming gold padlock clasp
    api.rect(12, 8, 8, 9, '#4c5158', 214, 0.32);
    api.rect(13, 9, 6, 7, '#d8b454', 228, 0.22);
    api.rect(14, 10, 4, 2, '#fff0a6', 238, 0.16);
    api.rect(15, 13, 2, 2, '#2a2216', 95, 0.7);
  },

  [TILE.DOOR_CLOSED]: (api) => {
    fillLayeredNoise(api, '#a17440', 8, 5, 510, 148, 12);
    // Outer chamfered oak door stiles & rails
    api.rect(0, 0, TILE_PX, 3, '#684722', 184);
    api.rect(0, 29, TILE_PX, 3, '#5c3e1d', 184);
    api.rect(0, 0, 3, TILE_PX, '#684722', 184);
    api.rect(29, 0, 3, TILE_PX, '#5c3e1d', 184);
    // Upper 4-pane window cutouts (alpha < 0.45 for clean alphaTest transparency)
    api.clearRect(5, 5, 9, 9);
    api.clearRect(18, 5, 9, 9);
    api.rect(5, 5, 9, 9, 'rgba(180,224,248,0.18)', 120, 0.18);
    api.rect(18, 5, 9, 9, 'rgba(180,224,248,0.18)', 120, 0.18);
    // Crisp corner window glint pixels (opaque)
    api.px(6, 6, '#e2f6ff', 172, 0.14);
    api.px(7, 6, '#bfe6f8', 165, 0.16);
    api.px(19, 6, '#e2f6ff', 172, 0.14);
    // Center muntin & mid-rail
    api.rect(14, 3, 4, 13, '#6d4b24', 182);
    api.rect(3, 14, 26, 3, '#6d4b24', 186);
    api.rect(3, 17, 26, 1, '#c29356', 166);
    // Recessed lower architectural wooden panels
    api.rect(6, 20, 8, 7, '#7c562c', 102);
    api.rect(7, 21, 6, 5, '#996d3b', 132);
    api.rect(18, 20, 8, 7, '#7c562c', 102);
    api.rect(19, 21, 6, 5, '#996d3b', 132);
    // Forged iron ring handle + heavy strap hinges
    api.rect(23, 18, 4, 5, '#2f3236', 216, 0.34);
    api.rect(24, 19, 2, 3, '#c8a653', 228, 0.24);
    api.rect(1, 6, 3, 4, '#36393e', 208, 0.36);
    api.rect(1, 22, 3, 4, '#36393e', 208, 0.36);
  },

  [TILE.DOOR_OPEN]: (api) => {
    // Slim carved oak doorway jamb so player sees & walks cleanly through
    api.rect(0, 0, TILE_PX, 4, '#6e4c25', 180);
    api.rect(0, 3, TILE_PX, 1, '#4c3216', 110);
    api.rect(0, 0, 5, TILE_PX, '#9b6e3b', 176);
    api.rect(0, 0, 2, TILE_PX, '#6d4b24', 184);
    api.rect(27, 0, 5, TILE_PX, '#745028', 176);
    api.rect(3, 19, 2, 4, '#35383d', 208, 0.34);
  },

  [TILE.FARMLAND]: (api) => {
    // Rich dark tilled loam with plowed horizontal furrows
    fillLayeredNoise(api, '#5a3a22', 11, 6, 530, 128, 16);
    for (let y = 3; y < TILE_PX; y += 6) {
      api.rect(0, y, TILE_PX, 2, '#3d2514', 64);
      api.rect(0, y + 2, TILE_PX, 1, '#755033', 176);
    }
  },

  [TILE.WHEAT_0]: (api) => {
    // Young tender green sprouts
    const xs = [4, 9, 14, 19, 24, 28];
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      const h = 7 + (i % 3) * 2;
      api.rect(x, 32 - h, 2, h, '#48992e', 148);
      api.px(x, 32 - h, '#7cd44c', 164);
    }
  },

  [TILE.WHEAT_1]: (api) => {
    // Mid-growth green-gold wheat stalks
    const xs = [3, 8, 13, 18, 23, 28];
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      const h = 15 + (i % 2) * 4;
      api.rect(x, 32 - h, 2, h, '#679c32', 150);
      api.rect(x - 1, 32 - h, 3, 4, '#a8b83d', 168);
      api.px(x, 32 - h - 1, '#d1d458', 178);
    }
  },

  [TILE.WHEAT_2]: (api) => {
    // Full golden ripe harvest wheat sheaves
    const xs = [3, 7, 12, 16, 21, 26];
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      const h = 23 + (i % 3) * 2;
      api.rect(x, 32 - h, 2, h, '#a8832c', 148);
      api.rect(x - 1, 32 - h, 4, 9, '#deb33e', 174);
      api.rect(x, 32 - h + 1, 2, 7, '#f7d863', 190);
      api.px(x, 32 - h - 1, '#fff099', 198);
    }
  },

  [TILE.LAVA]: (api) => {
    // Viscous molten magma with Worley cooled basalt crust plates & incandescent convection channels
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const cell = worleyNoise2D(x / 8, y / 8, 4, 572);
        const ridge = ridgeNoise2D(x / 8, y / 8, 4, 573);
        const f1 = api.fbm(x, y, 6, 570);
        const heat = (1 - Math.min(1, cell * 1.4)) * 0.55 + ridge * 0.25 + f1 * 0.2;
        if (heat > 0.68) {
          api.px(x, y, '#fff7a8', 222, 0.18);
          api.emit(x, y, '#ffec7a');
        } else if (heat > 0.5) {
          api.px(x, y, '#ff7d14', 184, 0.28);
          api.emit(x, y, '#ff6d0a');
        } else if (heat > 0.35) {
          api.px(x, y, '#cf2f0c', 142, 0.42);
          api.emit(x, y, '#b02406');
        } else {
          api.px(x, y, '#3d140a', 88, 0.72);
          api.emit(x, y, '#290a04');
        }
      }
    }
  },

  [TILE.LADDER]: (api) => {
    // Sturdy vertical oak rails + horizontal rungs (alpha cutout between rungs)
    api.rect(4, 0, 4, TILE_PX, '#8c6132', 170);
    api.rect(4, 0, 1, TILE_PX, '#b5834a', 184);
    api.rect(24, 0, 4, TILE_PX, '#8c6132', 170);
    api.rect(24, 0, 1, TILE_PX, '#b5834a', 184);
    for (const ry of [3, 11, 19, 27]) {
      api.rect(2, ry, 28, 3, '#a67640', 186);
      api.rect(2, ry, 28, 1, '#cc9a5e', 198);
      api.rect(2, ry + 2, 28, 1, '#5e3c1b', 110);
    }
  },

  [TILE.REDSTONE_LAMP_OFF]: (api) => {
    // Unlit bronze-framed redstone lamp with recessed amber-brown glass cells
    fillLayeredNoise(api, '#54341e', 10, 5, 590, 128, 14);
    api.rect(0, 0, TILE_PX, 3, '#331d10', 180, 0.65);
    api.rect(0, 29, TILE_PX, 3, '#331d10', 180, 0.65);
    api.rect(0, 0, 3, TILE_PX, '#331d10', 180, 0.65);
    api.rect(29, 0, 3, TILE_PX, '#331d10', 180, 0.65);
    api.rect(14, 3, 4, 26, '#3a2212', 175);
    api.rect(3, 14, 26, 4, '#3a2212', 175);
    for (const [qx, qy] of [[4, 4], [19, 4], [4, 19], [19, 19]]) {
      api.rect(qx, qy, 9, 9, '#734b2b', 142, 0.45);
      api.rect(qx + 1, qy + 1, 7, 7, '#875c36', 152, 0.4);
    }
  },

  [TILE.REDSTONE_LAMP_ON]: (api) => {
    // Warmly illuminated redstone lamp with bright golden-amber glass & full emissive glow
    api.rect(0, 0, TILE_PX, TILE_PX, '#8c5a22', 165, 0.35);
    api.emitRect(0, 0, TILE_PX, TILE_PX, '#6e4210');
    api.rect(0, 0, TILE_PX, 3, '#5c3816', 184, 0.5);
    api.rect(0, 29, TILE_PX, 3, '#5c3816', 184, 0.5);
    api.rect(0, 0, 3, TILE_PX, '#5c3816', 184, 0.5);
    api.rect(29, 0, 3, TILE_PX, '#5c3816', 184, 0.5);
    api.rect(14, 3, 4, 26, '#6e441a', 178);
    api.rect(3, 14, 26, 4, '#6e441a', 178);
    for (const [qx, qy] of [[4, 4], [19, 4], [4, 19], [19, 19]]) {
      api.rect(qx, qy, 9, 9, '#ffd666', 208, 0.2);
      api.emitRect(qx, qy, 9, 9, '#f5c044');
      api.rect(qx + 2, qy + 2, 5, 5, '#fff8c7', 224, 0.14);
      api.emitRect(qx + 2, qy + 2, 5, 5, '#fff3b0');
    }
  },

  [TILE.ENCHANT_TOP]: (api) => {
    // Obsidian border + royal crimson velvet drape + glowing cyan diamond corner inlays
    TILE_PAINTERS[TILE.OBSIDIAN](api);
    api.rect(3, 3, 26, 26, '#8f1d28', 168, 0.72);
    api.rect(5, 5, 22, 22, '#b82534', 178, 0.68);
    // Gold embroidered trim
    api.rect(4, 4, 24, 1, '#e6bd4e', 196, 0.32);
    api.rect(4, 27, 24, 1, '#e6bd4e', 196, 0.32);
    api.rect(4, 4, 1, 24, '#e6bd4e', 196, 0.32);
    api.rect(27, 4, 1, 24, '#e6bd4e', 196, 0.32);
    // Glowing arcane cyan diamond corners + center rune
    for (const [dx, dy] of [[1, 1], [28, 1], [1, 28], [28, 28]]) {
      api.rect(dx, dy, 3, 3, '#52f5f5', 224, 0.18);
      api.emitRect(dx, dy, 3, 3, '#2ed8e6');
    }
    api.rect(13, 13, 6, 6, '#38e8ff', 216, 0.22);
    api.emitRect(13, 13, 6, 6, '#5c6cff');
    api.rect(14, 14, 4, 4, '#d9faff', 228, 0.16);
    api.emitRect(14, 14, 4, 4, '#9ceeff');
  },

  [TILE.ENCHANT_SIDE]: (api) => {
    // Carved obsidian base + overhanging crimson altar cloth & diamond corners
    TILE_PAINTERS[TILE.OBSIDIAN](api);
    api.rect(0, 0, TILE_PX, 7, '#a82230', 176, 0.68);
    api.rect(0, 7, TILE_PX, 2, '#d9ad3f', 194, 0.32);
    api.rect(11, 7, 10, 8, '#961e2b', 170, 0.7);
    api.rect(12, 14, 8, 2, '#e6bd4e', 192, 0.32);
    // Corner glowing diamonds
    api.rect(1, 2, 3, 4, '#4cf2f2', 224, 0.18);
    api.emitRect(1, 2, 3, 4, '#2ed8e6');
    api.rect(28, 2, 3, 4, '#4cf2f2', 224, 0.18);
    api.emitRect(28, 2, 3, 4, '#2ed8e6');
  },

  [TILE.LEVER]: (api) => {
    // Cobblestone base plate + wooden handle + redstone tip
    TILE_PAINTERS[TILE.COBBLESTONE](api);
    api.rect(12, 4, 8, 24, '#8f6234', 172);
    api.rect(13, 4, 2, 24, '#b8864c', 184);
    api.rect(12, 2, 8, 4, '#e03b2f', 206, 0.3);
    api.emitRect(13, 2, 6, 3, '#ff4d3d');
  },

  [TILE.NETHERRACK]: (api) => {
    // Craggy crimson volcanic rock with scorched sulfur veins
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const f1 = api.fbm(x, y, 5, 640);
        const f2 = api.fbm(x + 7, y - 5, 3, 641);
        const grain = (api.rnd(x, y, 642) - 0.5) * 20;
        const crack = Math.abs(f1 - f2) < 0.065;
        if (crack) {
          api.px(x, y, '#3d1216', 58, 0.94);
        } else {
          const base = f1 > 0.62 ? '#913838' : f1 > 0.36 ? '#722628' : '#571b1e';
          api.px(x, y, shiftRgb(base, grain, 4), clampByte(118 + f1 * 68), 0.9);
        }
      }
    }
  },

  [TILE.SOUL_SAND]: (api) => {
    // Dark brooding soul-soil with subtle sunken ghostly visage depressions
    fillLayeredNoise(api, '#4b382c', 14, 7, 650, 126, 26);
    const faces: Array<[number, number]> = [[4, 4], [18, 5], [10, 18], [22, 20]];
    for (const [fx, fy] of faces) {
      api.rect(fx, fy, 8, 8, '#3b2b21', 96);
      // Sunken eye sockets + wailing mouth
      api.rect(fx + 1, fy + 2, 2, 2, '#211712', 42);
      api.rect(fx + 5, fy + 2, 2, 2, '#211712', 42);
      api.rect(fx + 2, fy + 5, 4, 2, '#1c130e', 38);
      api.px(fx + 3, fy + 1, '#634d3e', 152);
    }
  },

  [TILE.NETHER_BRICKS]: (api) => {
    // Dark charred fortress masonry with warm crimson-plum sheen
    fillLayeredNoise(api, '#1f0e14', 4, 3, 660, 42, 6);
    const tones = ['#3c1d26', '#46222c', '#341820', '#4d2631'];
    for (let row = 0; row < 4; row++) {
      const y0 = row * 8;
      const offset = row % 2 === 0 ? 0 : 8;
      for (let col = -1; col < 3; col++) {
        const x0 = col * 16 + offset;
        const tone = tones[Math.abs(row * 3 + col + 5) % tones.length];
        for (let dy = 0; dy < 7; dy++) {
          for (let dx = 0; dx < 15; dx++) {
            const bx = x0 + dx;
            const by = y0 + dy;
            if (bx < 0 || bx >= TILE_PX || by < 0 || by >= TILE_PX) continue;
            const bevel = dy === 0 ? 14 : dy === 6 ? -14 : dx === 0 ? 6 : 0;
            const n = (api.rnd(bx, by, 661) - 0.5) * 10;
            api.px(bx, by, shiftRgb(tone, bevel + n, 2), clampByte(168 + bevel * 1.4), 0.72, 0.14);
          }
        }
      }
    }
  },

  [TILE.QUARTZ_ORE]: (api) => {
    TILE_PAINTERS[TILE.NETHERRACK](api);
    const veins: Array<[number, number, number, number]> = [
      [4, 5, 6, 4], [18, 4, 7, 5], [10, 14, 7, 5], [22, 19, 6, 5], [5, 22, 7, 4],
    ];
    for (const [ox, oy, w, h] of veins) {
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          if ((dx === 0 || dx === w - 1) && (dy === 0 || dy === h - 1)) continue;
          const hi = dx <= 1 && dy <= 1;
          const lo = dy === h - 1 || dx === w - 1;
          const col = hi ? '#ffffff' : lo ? '#b8ae9e' : '#ebe4d5';
          api.px(ox + dx, oy + dy, col, hi ? 228 : lo ? 156 : 196, 0.28, 0.25);
        }
      }
    }
  },

  [TILE.NETHER_PORTAL]: (api) => {
    // Swirling luminous amethyst dimensional vortex
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const dx = (x - 15.5) / 15.5;
        const dy = (y - 15.5) / 15.5;
        const dist = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx) + dist * 4.2;
        const swirl = Math.sin(angle * 3.0) * 0.5 + 0.5;
        const ring = Math.sin(dist * 14.0) * 0.5 + 0.5;
        const v = swirl * 0.65 + ring * 0.35;
        const r = clampByte(118 + v * 110);
        const g = clampByte(24 + v * 72);
        const b = clampByte(192 + v * 63);
        api.px(x, y, `rgba(${r},${g},${b},0.84)`, clampByte(130 + v * 70), 0.14);
        api.emit(x, y, `rgb(${clampByte(r * 0.92)},${clampByte(g * 0.85)},${clampByte(b)})`);
      }
    }
  },

  [TILE.EMERALD_ORE]: (api) =>
    paintOreTile(api, '#0b6b38', '#15bf5e', '#58f296', '#d6ffea', 0.2, 690, '#128a46'),

  [TILE.SPRUCE_LOG_SIDE]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const ridge = ((x + Math.sin(y * 0.3) * 0.6) % 5 + 5) % 5;
        const furrow = ridge < 1.1;
        const crest = ridge >= 2.2 && ridge < 3.6;
        const n = (api.fbm(x, y, 4, 700) - 0.5) * 18 + (api.rnd(x, y, 701) - 0.5) * 8;
        const delta = furrow ? -24 : crest ? 14 : -4;
        api.px(x, y, shiftRgb('#3f2918', delta + n, 2), furrow ? 48 : crest ? 186 : 122);
      }
    }
  },

  [TILE.SPRUCE_LOG_TOP]: (api) => {
    fillLayeredNoise(api, '#362213', 8, 5, 710, 152, 16);
    for (let y = 2; y < TILE_PX - 2; y++) {
      for (let x = 2; x < TILE_PX - 2; x++) {
        const radial = Math.hypot(x - 15.5, y - 15.5);
        const ring = Math.sin(radial * 2.2) < -0.25;
        const n = (api.rnd(x, y, 711) - 0.5) * 8;
        api.px(x, y, shiftRgb(ring ? '#6e4c2e' : '#946c44', n), ring ? 112 : 146);
      }
    }
  },

  [TILE.SPRUCE_LEAVES]: (api) => {
    paintLeafCanopy(api, '#173828', '#25573d', '#3a7a56', '#569c72', 720);
  },

  [TILE.LANTERN]: (api) => {
    // Wrought-iron lantern frame + warm amber-gold glowing glass core
    api.rect(12, 2, 8, 3, '#3c424a', 196, 0.34, 0.8);
    api.rect(14, 0, 4, 3, '#5c6570', 210, 0.28, 0.85);
    api.rect(8, 5, 16, 4, '#2f343b', 200, 0.34, 0.82);
    api.rect(9, 6, 14, 1, '#687380', 216, 0.26, 0.88);
    api.rect(8, 25, 16, 5, '#2b3036', 198, 0.36, 0.82);
    api.rect(9, 26, 14, 1, '#5d6773', 212, 0.28, 0.86);
    // Side iron cage bars
    api.rect(9, 9, 2, 16, '#363c44', 194, 0.34, 0.82);
    api.rect(21, 9, 2, 16, '#363c44', 194, 0.34, 0.82);
    // Luminous golden core glass
    api.rect(11, 9, 10, 16, '#ff9c24', 174, 0.18, 0.05);
    api.emitRect(11, 9, 10, 16, '#f28718');
    api.rect(12, 11, 8, 12, '#ffd659', 196, 0.14, 0.02);
    api.emitRect(12, 11, 8, 12, '#ffc942');
    api.rect(14, 13, 4, 8, '#fff8c9', 214, 0.1, 0.0);
    api.emitRect(14, 13, 4, 8, '#fff2b0');
  },

  [TILE.HAY_SIDE]: (api) => {
    // Bundled golden wheat straw with twin crimson harvest straps
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const stalk = (x % 2 === 0 ? 10 : -8) + (api.rnd(x, Math.floor(y / 3), 740) - 0.5) * 22;
        const fine = (api.rnd(x, y, 741) - 0.5) * 10;
        api.px(x, y, shiftRgb('#cfa632', stalk + fine, 3), clampByte(132 + stalk * 2), 0.92);
      }
    }
    for (const bandY of [7, 22]) {
      api.rect(0, bandY, TILE_PX, 3, '#a62a24', 184, 0.84);
      api.rect(0, bandY, TILE_PX, 1, '#cf4038', 196, 0.8);
      api.rect(0, bandY + 2, TILE_PX, 1, '#6e1915', 132, 0.88);
    }
  },

  [TILE.HAY_TOP]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const weave = ((x + y) % 3 === 0 ? 12 : -10) + (api.fbm(x, y, 4, 750) - 0.5) * 22;
        api.px(x, y, shiftRgb('#c79f2e', weave, 3), clampByte(136 + weave * 1.8), 0.92);
      }
    }
  },

  [TILE.MOSSY_COBBLE]: (api) => {
    paintCobblestone(api, 760);
    // Lush creeping emerald-forest moss nestled across stone joints & edges
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const m = api.fbm(x, y, 5, 761);
        const edge = x % 10 === 0 || y % 8 === 0;
        if (m > 0.62 || (edge && m > 0.42)) {
          const n = (api.rnd(x, y, 762) - 0.5) * 18;
          api.px(x, y, shiftRgb(m > 0.72 ? '#598f3a' : '#3d6b28', n), 162, 0.94, 0.0);
        }
      }
    }
  },

  [TILE.EMERALD_BLOCK]: (api) => {
    // Gleaming faceted royal emerald block with bevels & metallic sheen
    api.rect(0, 0, TILE_PX, TILE_PX, '#0f8f47', 148, 0.24, 0.65);
    api.rect(2, 2, 28, 28, '#19c964', 176, 0.2, 0.72);
    api.rect(5, 5, 22, 22, '#34e87f', 202, 0.16, 0.78);
    api.rect(9, 9, 14, 14, '#7afab0', 222, 0.14, 0.82);
    api.rect(11, 11, 6, 6, '#d4ffe6', 238, 0.1, 0.88);
    // Sharp chamfered bevel lines
    api.rect(0, 0, TILE_PX, 2, '#69f7a4', 194, 0.18, 0.76);
    api.rect(0, 0, 2, TILE_PX, '#69f7a4', 194, 0.18, 0.76);
    api.rect(0, 30, TILE_PX, 2, '#0a5e2e', 110, 0.28, 0.58);
    api.rect(30, 0, 2, TILE_PX, '#0a5e2e', 110, 0.28, 0.58);
    api.emitRect(11, 11, 5, 5, '#19944e');
  },

  [TILE.IRON_BLOCK]: (api) => {
    fillLayeredNoise(api, '#d5dde6', 6, 3, 780, 152, 8);
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const brush = Math.sin((x + y * 0.25) * 0.7) * 5;
        const border = x < 2 || y < 2 ? 18 : x >= 30 || y >= 30 ? -24 : 0;
        api.px(x, y, shiftRgb('#d5dde6', brush + border), clampByte(155 + border * 2), 0.26, 0.84);
      }
    }
    api.rect(3, 3, 26, 1, '#f4f8fc', 180, 0.2, 0.9);
    api.rect(3, 3, 1, 26, '#f4f8fc', 180, 0.2, 0.9);
    api.rect(3, 28, 26, 1, '#8c96a2', 112, 0.34, 0.78);
    api.rect(28, 3, 1, 26, '#8c96a2', 112, 0.34, 0.78);
  },

  [TILE.GOLD_BLOCK]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const shimmer = Math.sin((x - y) * 0.4) * 9 + (api.rnd(x, y, 790) - 0.5) * 8;
        const border = x < 2 || y < 2 ? 22 : x >= 30 || y >= 30 ? -30 : 0;
        api.px(x, y, shiftRgb('#f5c63b', shimmer + border, 4), clampByte(160 + border * 2), 0.2, 0.92);
      }
    }
    api.rect(3, 3, 26, 2, '#fff09c', 206, 0.14, 0.96);
    api.rect(3, 3, 2, 26, '#fff09c', 206, 0.14, 0.96);
    api.rect(3, 27, 26, 2, '#b87d14', 102, 0.32, 0.82);
    api.rect(27, 3, 2, 26, '#b87d14', 102, 0.32, 0.82);
  },

  [TILE.DIAMOND_BLOCK]: (api) => {
    api.rect(0, 0, TILE_PX, TILE_PX, '#22b8cf', 150, 0.2, 0.72);
    api.rect(2, 2, 28, 28, '#4be9f7', 182, 0.16, 0.78);
    api.rect(6, 6, 20, 20, '#8ff7ff', 210, 0.12, 0.82);
    api.rect(10, 10, 10, 10, '#dbfeff', 236, 0.08, 0.88);
    api.rect(0, 0, TILE_PX, 2, '#b8fcff', 200, 0.14, 0.8);
    api.rect(0, 0, 2, TILE_PX, '#b8fcff', 200, 0.14, 0.8);
    api.rect(0, 30, TILE_PX, 2, '#0e7490', 104, 0.26, 0.64);
    api.rect(30, 0, 2, TILE_PX, '#0e7490', 104, 0.26, 0.64);
    api.emitRect(9, 9, 12, 12, '#38e8f7');
  },

  [TILE.BEACON_CORE]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const d = Math.hypot(x - 15.5, y - 15.5);
        const col = d < 6 ? '#ffffff' : d < 11 ? '#9efcff' : d < 15 ? '#3be4f5' : '#1b9eb8';
        api.px(x, y, col, clampByte(245 - d * 6), 0.1, 0.25);
        api.emit(x, y, d < 8 ? '#e6ffff' : '#35e8ff');
      }
    }
  },

  [TILE.CAMPFIRE_LOG]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const bark = ((x + Math.sin(y * 0.4)) % 5 + 5) % 5 < 1.3;
        const n = (api.rnd(x, y, 810) - 0.5) * 16;
        if (y > 20 && api.rnd(x, y, 811) > 0.72) {
          api.px(x, y, '#ff7314', 178, 0.4);
          api.emit(x, y, '#ff5e08');
        } else {
          api.px(x, y, shiftRgb(bark ? '#291a10' : '#4a311e', n), bark ? 72 : 148, 0.9);
        }
      }
    }
  },

  [TILE.CAMPFIRE_FIRE]: (api) => {
    // Vivid roaring campfire tongues (transparent cutout background)
    const flames: Array<[number, number, number]> = [
      [8, 17, 5], [15, 25, 7], [22, 19, 5], [12, 20, 4], [19, 22, 4],
    ];
    for (const [fx, fh, fw] of flames) {
      for (let s = 0; s < fh; s++) {
        const y = 31 - s;
        const half = Math.max(1, Math.round(fw * (1 - s / (fh + 2))));
        const sway = Math.round(Math.sin(s * 0.45 + fx) * 1.2);
        for (let dx = -half; dx <= half; dx++) {
          const x = Math.max(0, Math.min(31, fx + dx + sway));
          const core = Math.abs(dx) <= Math.max(0, half - 2) && s < fh * 0.65;
          const mid = s < fh * 0.78;
          const col = core ? '#fff7a8' : mid ? '#ffb324' : '#f24e0c';
          api.px(x, y, col, core ? 225 : 190, 0.2);
          api.emit(x, y, col);
        }
      }
    }
  },

  [TILE.ANVIL]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const f = api.fbm(x, y, 5, 830);
        const edge = x < 2 || y < 2 ? 22 : x >= 30 || y >= 30 ? -18 : 0;
        const wear = (api.rnd(x, y, 831) - 0.5) * 16;
        api.px(x, y, shiftRgb('#3e434a', (f - 0.5) * 24 + edge + wear), clampByte(142 + edge * 2), 0.36, 0.82);
      }
    }
  },

  [TILE.RAIL]: (api) => {
    // Oak wooden railway ties across X + twin gleaming steel rails along Z
    for (const sy of [3, 11, 19, 27]) {
      api.rect(2, sy, 28, 4, '#7d542b', 132, 0.88);
      api.rect(2, sy, 28, 1, '#a67441', 152, 0.84);
      api.rect(2, sy + 3, 28, 1, '#4f3216', 92, 0.9);
    }
    for (const rx of [6, 22]) {
      api.rect(rx, 0, 4, TILE_PX, '#9aa5b1', 212, 0.26, 0.86);
      api.rect(rx + 1, 0, 2, TILE_PX, '#e2e8f0', 232, 0.18, 0.92);
    }
  },

  [TILE.POWERED_RAIL]: (api) => {
    // Dark oak ties + gleaming gold-copper rails + glowing redstone power core!
    for (const sy of [3, 11, 19, 27]) {
      api.rect(2, sy, 28, 4, '#6b4420', 132, 0.88);
      api.rect(2, sy, 28, 1, '#946234', 150, 0.84);
    }
    for (const rx of [6, 22]) {
      api.rect(rx, 0, 4, TILE_PX, '#d99a1e', 212, 0.22, 0.9);
      api.rect(rx + 1, 0, 2, TILE_PX, '#ffe678', 236, 0.14, 0.95);
    }
    // Glowing crimson redstone strip in the center
    api.rect(14, 0, 4, TILE_PX, '#ef233c', 216, 0.22, 0.35);
    api.emitRect(14, 0, 4, TILE_PX, '#ff2e43');
    api.rect(15, 0, 2, TILE_PX, '#ff99a8', 232, 0.16, 0.2);
    api.emitRect(15, 0, 2, TILE_PX, '#ff7588');
  },

  [TILE.JUKEBOX_TOP]: (api) => {
    fillLayeredNoise(api, '#6e3d20', 10, 5, 860, 148, 14);
    api.rect(0, 0, TILE_PX, 3, '#472512', 180, 0.72);
    api.rect(0, 29, TILE_PX, 3, '#472512', 180, 0.72);
    api.rect(0, 0, 3, TILE_PX, '#472512', 180, 0.72);
    api.rect(29, 0, 3, TILE_PX, '#472512', 180, 0.72);
    // Brass corner studs + dark vinyl disc slot across center
    for (const [bx, by] of [[3, 3], [27, 3], [3, 27], [27, 27]]) {
      api.rect(bx, by, 2, 2, '#e6bd4e', 210, 0.28, 0.82);
    }
    api.rect(8, 14, 16, 4, '#141218', 36, 0.85);
    api.rect(9, 15, 14, 2, '#2d2638', 48, 0.7);
  },

  [TILE.JUKEBOX_SIDE]: (api) => {
    fillLayeredNoise(api, '#693a1e', 10, 5, 870, 146, 14);
    api.rect(0, 0, TILE_PX, 3, '#422210', 184, 0.72);
    api.rect(0, 29, TILE_PX, 3, '#422210', 184, 0.72);
    api.rect(0, 0, 3, TILE_PX, '#422210', 184, 0.72);
    api.rect(29, 0, 3, TILE_PX, '#422210', 184, 0.72);
    // Recessed acoustic speaker grille + golden diamond inlay
    api.rect(6, 7, 20, 18, '#381e0f', 92, 0.84);
    for (let y = 9; y < 24; y += 3) {
      api.rect(8, y, 16, 1, '#1e1008', 48, 0.9);
      api.rect(8, y + 1, 16, 1, '#874f2b', 154, 0.78);
    }
    api.rect(14, 14, 4, 4, '#3be8f5', 220, 0.18, 0.45);
    api.emitRect(15, 15, 2, 2, '#38e8ff');
  },

  [TILE.COBWEB]: (api) => {
    // Crisp radial + concentric dusty white cobweb strands on transparent cutout
    for (let i = 0; i < TILE_PX; i++) {
      api.px(i, i, '#e6e8ec', 150, 0.92);
      api.px(31 - i, i, '#e6e8ec', 150, 0.92);
      api.px(15, i, '#d8dce3', 142, 0.94);
      api.px(i, 15, '#d8dce3', 142, 0.94);
    }
    for (const r of [5, 10, 14]) {
      for (let a = 0; a < 48; a++) {
        const ang = (a / 48) * Math.PI * 2;
        const x = Math.round(15.5 + Math.cos(ang) * r);
        const y = Math.round(15.5 + Math.sin(ang) * r);
        if (x >= 0 && x < TILE_PX && y >= 0 && y < TILE_PX) {
          api.px(x, y, '#f1f5f9', 158, 0.92);
        }
      }
    }
  },

  [TILE.MOSS_BLOCK]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const f = api.fbm(x, y, 5, 890);
        const tuft = (api.rnd(x, y, 891) - 0.5) * 22;
        const base = f > 0.62 ? '#78b83d' : f > 0.36 ? '#57962c' : '#3d701e';
        api.px(x, y, shiftRgb(base, tuft, 4), clampByte(120 + f * 75), 0.95);
      }
    }
  },

  [TILE.GLOW_VINES]: (api) => {
    // Hanging emerald cave vines studded with radiant golden glow berries!
    const stalks = [7, 15, 23];
    for (const sx of stalks) {
      const len = sx === 15 ? 30 : 24;
      for (let y = 0; y < len; y++) {
        const wave = Math.round(Math.sin(y * 0.45 + sx) * 1.2);
        const x = Math.max(1, Math.min(30, sx + wave));
        api.px(x, y, '#2f7a32', 148, 0.82);
        api.px(x + 1, y, '#4ea344', 162, 0.8);
        if (y % 5 === 2) {
          api.rect(x - 2, y, 2, 2, '#5cb84d', 166, 0.82);
          api.rect(x + 2, y + 1, 2, 2, '#3d8f3b', 154, 0.82);
        }
      }
    }
    const berries: Array<[number, number]> = [[6, 8], [15, 13], [22, 10], [14, 24], [8, 19], [23, 20]];
    for (const [bx, by] of berries) {
      api.rect(bx, by, 3, 3, '#ffaa1d', 208, 0.22);
      api.emitRect(bx, by, 3, 3, '#ff9c14');
      api.px(bx + 1, by + 1, '#fff6b0', 236, 0.12);
      api.emit(bx + 1, by + 1, '#fff299');
    }
  },

  [TILE.CHISELED_SANDSTONE]: (api) => {
    TILE_PAINTERS[TILE.SANDSTONE_TOP](api);
    // Double carved temple border + iconic geometric glyph in center
    api.rect(2, 2, 28, 2, '#b8a269', 92);
    api.rect(2, 28, 28, 2, '#b8a269', 92);
    api.rect(2, 2, 2, 28, '#b8a269', 92);
    api.rect(28, 2, 2, 28, '#b8a269', 92);
    // Temple creeper/sun face glyph relief
    api.rect(8, 8, 5, 5, '#9e874e', 74);
    api.rect(19, 8, 5, 5, '#9e874e', 74);
    api.rect(13, 13, 6, 5, '#9e874e', 74);
    api.rect(10, 17, 12, 4, '#9e874e', 74);
    api.rect(10, 21, 3, 4, '#9e874e', 74);
    api.rect(19, 21, 3, 4, '#9e874e', 74);
  },

  [TILE.PRESSURE_PLATE]: (api) => {
    fillLayeredNoise(api, '#8d9299', 9, 4, 920, 148, 14);
    api.rect(0, 0, TILE_PX, 2, '#b5bcc4', 178, 0.78);
    api.rect(0, 0, 2, TILE_PX, '#b5bcc4', 178, 0.78);
    api.rect(0, 30, TILE_PX, 2, '#5c6066', 102, 0.86);
    api.rect(30, 0, 2, TILE_PX, '#5c6066', 102, 0.86);
  },

  [TILE.REDSTONE_ORE]: (api) => {
    TILE_PAINTERS[TILE.STONE](api);
    const specks: Array<[number, number, number, number]> = [
      [4, 5, 4, 3], [14, 3, 5, 3], [22, 8, 4, 4], [7, 15, 5, 3],
      [18, 16, 4, 4], [4, 24, 5, 3], [15, 25, 4, 3], [24, 22, 4, 4],
    ];
    for (const [sx, sy, sw, sh] of specks) {
      api.rect(sx, sy, sw, sh, '#991b1b', 180, 0.42, 0.2);
      api.rect(sx + 1, sy, Math.max(1, sw - 2), Math.max(1, sh - 1), '#ef4444', 216, 0.28, 0.25);
      api.px(sx + 1, sy, '#fca5a5', 238, 0.16, 0.3);
      api.emitRect(sx, sy, sw, sh, '#dc2626');
    }
  },

  [TILE.REDSTONE_DUST]: (api) => {
    // Deep unpowered crimson mineral powder
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const n = (api.rnd(x, y, 930) - 0.5) * 28;
        api.px(x, y, shiftRgb('#5c0e0e', n), clampByte(112 + n), 0.72, 0.12);
      }
    }
  },

  [TILE.REDSTONE_DUST_ON]: (api) => {
    // Vibrant glowing ruby-red active redstone energy trace
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const n = (api.rnd(x, y, 935) - 0.5) * 32;
        const hot = api.rnd(x, y, 936) > 0.78;
        api.px(x, y, hot ? '#ff9999' : shiftRgb('#ff2424', n), hot ? 240 : 196, 0.22, 0.2);
        api.emit(x, y, hot ? '#ff6b6b' : '#ee1a1a');
      }
    }
  },

  [TILE.REDSTONE_TORCH]: (api) => {
    // Wooden stem with glowing ruby-red crystal head
    api.rect(14, 12, 4, 20, '#7c552e', 135, 0.84);
    api.rect(15, 12, 2, 20, '#966939', 155, 0.82);
    api.rect(12, 4, 8, 8, '#b91c1c', 185, 0.34, 0.18);
    api.rect(13, 5, 6, 6, '#ef4444', 225, 0.22, 0.22);
    api.rect(14, 6, 4, 4, '#fecaca', 248, 0.12, 0.25);
    api.emitRect(12, 4, 8, 8, '#ff2e2e');
  },

  [TILE.PISTON_TOP]: (api) => {
    // Warm reinforced oak plank pusher plate with iron bolt rivets
    TILE_PAINTERS[TILE.OAK_PLANKS](api);
    api.rect(0, 0, TILE_PX, 2, '#d1a86a', 176, 0.72);
    api.rect(0, 30, TILE_PX, 2, '#6b4a24', 96, 0.84);
    api.rect(0, 0, 2, TILE_PX, '#d1a86a', 176, 0.72);
    api.rect(30, 0, 2, TILE_PX, '#6b4a24', 96, 0.84);
    for (const [bx, by] of [[4, 4], [25, 4], [4, 25], [25, 25]]) {
      api.rect(bx, by, 3, 3, '#64748b', 190, 0.34, 0.65);
      api.px(bx, by, '#cbd5e1', 216, 0.24, 0.75);
    }
  },

  [TILE.PISTON_TOP_STICKY]: (api) => {
    TILE_PAINTERS[TILE.PISTON_TOP](api);
    // Glossy emerald-lime slime adhesive layer across piston face
    for (let y = 3; y < 29; y++) {
      for (let x = 3; x < 29; x++) {
        const blob = api.fbm(x, y, 4, 945);
        if (blob > 0.32) {
          const gloss = blob > 0.68;
          api.px(x, y, gloss ? '#bbf7d0' : blob > 0.5 ? '#86efac' : '#4ade80', gloss ? 215 : 172, 0.2, 0.08);
        }
      }
    }
  },

  [TILE.PISTON_SIDE]: (api) => {
    // Upper oak rim + heavy forged iron band + cobblestone mechanical housing
    TILE_PAINTERS[TILE.COBBLESTONE](api);
    // Top oak piston head collar (y 0..7)
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const grain = ((x + y * 3) % 7 === 0 ? -12 : 0) + (api.rnd(x, y, 950) - 0.5) * 10;
        api.px(x, y, shiftRgb('#b38850', grain), 166, 0.78);
      }
    }
    // Iron reinforcement collar (y 8..13) with vertical brackets
    api.rect(0, 8, TILE_PX, 5, '#6b7280', 184, 0.36, 0.62);
    api.rect(0, 8, TILE_PX, 1, '#cbd5e1', 212, 0.26, 0.72);
    api.rect(0, 12, TILE_PX, 1, '#374151', 96, 0.48, 0.52);
    api.rect(12, 8, 8, 22, '#525b66', 175, 0.38, 0.62);
    api.rect(14, 14, 4, 12, '#3b424c', 110, 0.5, 0.45);
  },

  [TILE.PISTON_BOTTOM]: (api) => {
    TILE_PAINTERS[TILE.COBBLESTONE](api);
    api.rect(6, 6, 20, 20, '#4b5563', 132, 0.44, 0.48);
    api.rect(10, 10, 12, 12, '#374151', 92, 0.52, 0.42);
    api.rect(13, 13, 6, 6, '#991b1b', 160, 0.35, 0.2);
  },

  [TILE.STONE_BUTTON]: (api) => {
    fillLayeredNoise(api, '#898e96', 10, 4, 960, 152, 14);
    api.rect(0, 0, TILE_PX, 3, '#c4cad2', 186, 0.76);
    api.rect(0, 0, 3, TILE_PX, '#c4cad2', 186, 0.76);
    api.rect(0, 29, TILE_PX, 3, '#4b5058', 94, 0.86);
    api.rect(29, 0, 3, TILE_PX, '#4b5058', 94, 0.86);
  },

  [TILE.END_STONE]: (api) => {
    // Cratered lunar stone with Worley porous dimples & calibrated parchment rim highlights (no HDR blowout)
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const cell = worleyNoise2D(x / 8, y / 8, 4, 973);
        const f = api.fbm(x, y, 5, 970);
        const grain = (api.rnd(x, y, 972) - 0.5) * 14;
        const isCrater = cell > 0.68;
        const isRim = cell > 0.56 && cell <= 0.68;
        const base = isCrater ? '#9c9e64' : isRim ? '#dcdea8' : f > 0.58 ? '#d1d39a' : '#c4c788';
        const h = isCrater ? 84 : isRim ? 186 : clampByte(138 + f * 34);
        api.px(x, y, shiftRgb(base, grain, 4), h, isCrater ? 0.94 : 0.84);
      }
    }
  },

  [TILE.PURPUR]: (api) => {
    // Chiseled End-City lavender purpur tiles
    fillLayeredNoise(api, '#a979a9', 9, 4, 980, 148, 12);
    api.rect(0, 0, TILE_PX, 2, '#c89bc8', 176, 0.78);
    api.rect(0, 15, TILE_PX, 2, '#7d507d', 98, 0.88);
    api.rect(0, 30, TILE_PX, 2, '#7d507d', 98, 0.88);
    api.rect(15, 0, 2, 16, '#7d507d', 98, 0.88);
    api.rect(7, 16, 2, 16, '#7d507d', 98, 0.88);
    api.rect(23, 16, 2, 16, '#7d507d', 98, 0.88);
    api.rect(2, 2, 12, 12, '#b98ab9', 162, 0.8);
    api.rect(18, 2, 12, 12, '#b282b2', 158, 0.8);
  },

  [TILE.END_PORTAL_FRAME_TOP]: (api) => {
    // Ornate teal stone border framing pale End Stone Eye socket
    fillLayeredNoise(api, '#477c6e', 10, 4, 985, 166, 12);
    api.rect(0, 0, TILE_PX, 3, '#6ca898', 194, 0.74);
    api.rect(0, 29, TILE_PX, 3, '#2d5348', 112, 0.86);
    api.rect(0, 0, 3, TILE_PX, '#6ca898', 194, 0.74);
    api.rect(29, 0, 3, TILE_PX, '#2d5348', 112, 0.86);
    api.rect(7, 7, 18, 18, '#dcdf9f', 132, 0.84);
    api.rect(10, 10, 12, 12, '#213f37', 74, 0.9);
  },

  [TILE.END_PORTAL_FRAME_SIDE]: (api) => {
    // Teal upper cornice + End Stone base
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const g = (api.rnd(x, y, 986) - 0.5) * 14;
        if (y < 9) {
          const c = y < 2 ? '#6ca898' : y > 7 ? '#2c5247' : '#477c6e';
          api.px(x, y, shiftRgb(c, g, 3), 170, 0.78);
        } else {
          const base = api.fbm(x, y, 4, 987) < 0.3 ? '#b8ba7c' : '#dcdf9f';
          api.px(x, y, shiftRgb(base, g, 3), 140, 0.86);
        }
      }
    }
    // Carved cyan-gold filigree tabs
    api.rect(4, 9, 5, 6, '#38685c', 152, 0.8);
    api.rect(23, 9, 5, 6, '#38685c', 152, 0.8);
  },

  [TILE.END_PORTAL_EYE]: (api) => {
    fillLayeredNoise(api, '#10b981', 12, 4, 990, 188, 12);
    api.rect(0, 0, TILE_PX, 3, '#047857', 142, 0.35);
    api.rect(0, 29, TILE_PX, 3, '#047857', 142, 0.35);
    api.rect(12, 6, 8, 20, '#022c22', 110, 0.2);
    api.rect(14, 10, 4, 12, '#000000', 95, 0.15);
    api.rect(7, 7, 5, 5, '#a7f3d0', 224, 0.12);
    api.emitRect(4, 4, 24, 24, '#22c55e');
  },

  [TILE.END_PORTAL]: (api) => {
    // Deep cosmic starry void plane with glowing cyan/violet nebula stars!
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const neb = api.fbm(x, y, 5, 992);
        const r = api.rnd(x, y, 993);
        let col = neb > 0.56 ? '#1c1038' : '#090714';
        if (r > 0.968) col = '#67e8f9';
        else if (r > 0.945) col = '#e879f9';
        else if (r > 0.922) col = '#818cf8';
        api.px(x, y, col, 180, 0.18);
        if (r > 0.922) {
          api.emit(x, y, col);
        }
      }
    }
  },

  [TILE.DRAGON_EGG]: (api) => {
    // Glossy obsidian eggshell speckled with royal magenta-purple runes
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const r = api.rnd(x, y, 995);
        const col = r > 0.91 ? '#a855f7' : r > 0.83 ? '#581c87' : r > 0.45 ? '#15101e' : '#0b0812';
        api.px(x, y, col, r > 0.91 ? 196 : 144, 0.34, 0.25);
        if (r > 0.93) api.emit(x, y, '#c026d3');
      }
    }
  },

  // --- Expansions 1-5: 28 Ultra-Detail 32x32 Block Tiles (112..139) ---
  [TILE.DEEPSLATE]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const band = Math.sin(y * 0.52 + api.fbm(x, y, 6, 1120) * 3.5);
        const grain = (api.rnd(x, y, 1121) - 0.5) * 16;
        const base = band > 0.35 ? '#555863' : band < -0.35 ? '#353740' : '#454752';
        api.px(x, y, shiftRgb(base, grain, 3), clampByte(132 + band * 34), 0.86);
      }
    }
  },

  [TILE.AMETHYST_BLOCK]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const cell = worleyNoise2D(x / 8, y / 8, 4, 1130);
        const facet = (x + y * 2) % 9 < 2 ? 22 : 0;
        const base = cell < 0.28 ? '#d8b4fe' : cell < 0.58 ? '#9333ea' : '#581c87';
        api.px(x, y, shiftRgb(base, facet, 6), clampByte(195 - cell * 95), 0.18, 0.42);
        if (cell < 0.18) api.emit(x, y, '#c084fc');
      }
    }
  },

  [TILE.AMETHYST_CLUSTER]: (api) => {
    // Faceted glowing crystal shards radiating upward on transparent cutout
    const shards: Array<[number, number, number, number]> = [
      [13, 4, 6, 26], [7, 10, 5, 20], [20, 9, 5, 21], [4, 17, 4, 13], [24, 16, 4, 14],
    ];
    for (const [sx, sy, sw, sh] of shards) {
      api.rect(sx, sy, sw, sh, '#7e22ce', 175, 0.18, 0.4);
      api.rect(sx + 1, sy + 1, Math.max(1, sw - 2), Math.max(1, sh - 3), '#c084fc', 218, 0.14, 0.46);
      api.rect(sx + 1, sy, Math.max(1, sw - 3), 4, '#f3e8ff', 246, 0.1, 0.5);
      api.emitRect(sx + 1, sy + 1, Math.max(1, sw - 2), Math.max(1, sh - 4), '#a855f7');
    }
  },

  [TILE.SCULK_BLOCK]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const vein = api.fbm(x, y, 4, 1150);
        const star = api.rnd(x, y, 1151);
        const glow = star > 0.91 || (vein > 0.66 && star > 0.55);
        const col = glow ? '#2dd4bf' : vein > 0.52 ? '#115e59' : '#081c24';
        api.px(x, y, col, glow ? 196 : 122, glow ? 0.28 : 0.72);
        if (glow) api.emit(x, y, '#14b8a6');
      }
    }
  },

  [TILE.SCULK_SENSOR]: (api) => {
    TILE_PAINTERS[TILE.SCULK_BLOCK](api);
    api.rect(0, 0, TILE_PX, 3, '#0f766e', 178, 0.35);
    api.rect(0, 29, TILE_PX, 3, '#0f766e', 178, 0.35);
    api.rect(10, 10, 12, 12, '#0d9488', 210, 0.24);
    api.rect(13, 13, 6, 6, '#5eead4', 242, 0.14);
    api.emitRect(11, 11, 10, 10, '#2dd4bf');
  },

  [TILE.GLOW_BERRIES]: (api) => {
    TILE_PAINTERS[TILE.GLOW_VINES](api);
    for (const [bx, by] of [[9, 6], [18, 9], [12, 17], [20, 21], [7, 23]]) {
      api.rect(bx, by, 4, 4, '#f59e0b', 222, 0.18);
      api.rect(bx + 1, by + 1, 2, 2, '#fef08a', 248, 0.1);
      api.emitRect(bx, by, 4, 4, '#fbbf24');
    }
  },

  [TILE.PRISMARINE]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const cell = worleyNoise2D(x / 7, y / 7, 4, 1180);
        const isMortar = cell > 0.64;
        const base = isMortar ? '#2c6b66' : cell < 0.26 ? '#67c7b8' : '#43968c';
        api.px(x, y, shiftRgb(base, (api.rnd(x, y, 1181) - 0.5) * 14, 4), isMortar ? 88 : 162, isMortar ? 0.85 : 0.58);
      }
    }
  },

  [TILE.SEA_LANTERN]: (api) => {
    fillLayeredNoise(api, '#8ad9cf', 8, 4, 1190, 165, 10);
    api.rect(0, 0, TILE_PX, 3, '#4c9e96', 148, 0.42);
    api.rect(0, 29, TILE_PX, 3, '#4c9e96', 148, 0.42);
    api.rect(0, 0, 3, TILE_PX, '#4c9e96', 148, 0.42);
    api.rect(29, 0, 3, TILE_PX, '#4c9e96', 148, 0.42);
    api.rect(5, 5, 22, 22, '#cffafe', 214, 0.18);
    api.rect(9, 9, 14, 14, '#ffffff', 245, 0.1);
    api.emitRect(5, 5, 22, 22, '#99f6e4');
  },

  [TILE.CORAL_RED]: (api) => {
    for (let b = 0; b < 5; b++) {
      const bx = 5 + b * 5;
      const h = 16 + (b % 3) * 4;
      for (let y = 31; y >= 31 - h; y--) {
        const w = y < 31 - h + 6 ? 4 : 3;
        const sway = Math.round(Math.sin(y * 0.35 + b) * 1.4);
        api.rect(bx + sway, y, w, 1, y < 18 ? '#f87171' : '#dc2626', 165, 0.72);
      }
    }
  },

  [TILE.CORAL_BLUE]: (api) => {
    for (let b = 0; b < 5; b++) {
      const bx = 4 + b * 5;
      const h = 18 + ((b * 2) % 3) * 4;
      for (let y = 31; y >= 31 - h; y--) {
        const sway = Math.round(Math.cos(y * 0.32 + b) * 1.3);
        api.rect(bx + sway, y, 3, 1, y < 16 ? '#60a5fa' : '#2563eb', 165, 0.72);
      }
    }
  },

  [TILE.KELP]: (api) => {
    for (const sx of [9, 19]) {
      for (let y = 2; y < 32; y++) {
        const wave = Math.round(Math.sin(y * 0.35 + sx) * 2.2);
        api.rect(sx + wave, y, 4, 1, y % 4 === 0 ? '#4ade80' : '#15803d', 150, 0.78);
        if (y % 5 === 0) {
          api.rect(sx + wave - 2, y, 2, 2, '#22c55e', 158, 0.78);
          api.rect(sx + wave + 4, y + 1, 2, 2, '#166534', 142, 0.8);
        }
      }
    }
  },

  [TILE.CONDUIT]: (api) => {
    fillLayeredNoise(api, '#38bdf8', 10, 4, 1230, 185, 12);
    api.rect(0, 0, TILE_PX, 4, '#cbd5e1', 202, 0.3, 0.45);
    api.rect(0, 28, TILE_PX, 4, '#94a3b8', 152, 0.36, 0.4);
    api.rect(0, 0, 4, TILE_PX, '#cbd5e1', 202, 0.3, 0.45);
    api.rect(28, 0, 4, TILE_PX, '#94a3b8', 152, 0.36, 0.4);
    api.rect(9, 9, 14, 14, '#0284c7', 216, 0.16);
    api.rect(12, 12, 8, 8, '#e0f2fe', 248, 0.08);
    api.emitRect(8, 8, 16, 16, '#38bdf8');
  },

  [TILE.ANCIENT_DEBRIS_SIDE]: (api) => {
    fillLayeredNoise(api, '#5d4237', 12, 4, 1240, 145, 14);
    for (const y of [4, 12, 20, 27]) {
      api.rect(0, y, TILE_PX, 2, '#8b6a58', 188, 0.55, 0.32);
      api.rect(0, y + 2, TILE_PX, 2, '#3a2720', 92, 0.84, 0.15);
    }
  },

  [TILE.ANCIENT_DEBRIS_TOP]: (api) => {
    fillLayeredNoise(api, '#5d4237', 10, 4, 1250, 142, 12);
    for (const r of [12, 8, 4]) {
      api.rect(16 - r, 16 - r, r * 2, 2, '#8c6b58', 186, 0.52, 0.34);
      api.rect(16 - r, 16 + r - 2, r * 2, 2, '#3b2820', 92, 0.82);
      api.rect(16 - r, 16 - r, 2, r * 2, '#8c6b58', 186, 0.52, 0.34);
      api.rect(16 + r - 2, 16 - r, 2, r * 2, '#3b2820', 92, 0.82);
    }
  },

  [TILE.BLACKSTONE]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const cell = worleyNoise2D(x / 7, y / 7, 4, 1260);
        const grain = (api.rnd(x, y, 1261) - 0.5) * 14;
        const base = cell > 0.62 ? '#18151d' : cell < 0.25 ? '#3d3747' : '#2a2531';
        api.px(x, y, shiftRgb(base, grain, 3), cell > 0.62 ? 84 : 154, 0.84);
      }
    }
  },

  [TILE.GILDED_BLACKSTONE]: (api) => {
    TILE_PAINTERS[TILE.BLACKSTONE](api);
    for (const [gx, gy, gw, gh] of [[4, 5, 5, 4], [17, 4, 6, 4], [9, 15, 6, 5], [22, 18, 5, 4], [5, 24, 5, 4]]) {
      api.rect(gx, gy, gw, gh, '#d97706', 185, 0.28, 0.72);
      api.rect(gx + 1, gy, Math.max(1, gw - 2), Math.max(1, gh - 1), '#facc15', 220, 0.2, 0.82);
      api.px(gx + 1, gy, '#fef9c3', 244, 0.14, 0.88);
    }
  },

  [TILE.SMITHING_TOP]: (api) => {
    fillLayeredNoise(api, '#3a3b47', 8, 4, 1280, 160, 10);
    api.rect(0, 0, TILE_PX, 2, '#64748b', 194, 0.34, 0.68);
    api.rect(0, 30, TILE_PX, 2, '#1e293b', 96, 0.52, 0.55);
    api.rect(7, 9, 18, 6, '#94a3b8', 214, 0.26, 0.76);
    api.rect(13, 15, 6, 9, '#64748b', 192, 0.32, 0.72);
  },

  [TILE.SMITHING_SIDE]: (api) => {
    TILE_PAINTERS[TILE.OAK_PLANKS](api);
    api.rect(0, 0, TILE_PX, 8, '#363847', 175, 0.36, 0.65);
    api.rect(0, 8, TILE_PX, 2, '#1e202b', 95, 0.5, 0.55);
    // Hanging hammer & tongs silhouette
    api.rect(7, 13, 5, 4, '#94a3b8', 192, 0.3, 0.72);
    api.rect(9, 17, 2, 9, '#7c5328', 156, 0.8);
    api.rect(20, 13, 4, 12, '#64748b', 186, 0.34, 0.68);
  },

  [TILE.NETHERITE_BLOCK]: (api) => {
    fillLayeredNoise(api, '#474047', 7, 4, 1300, 162, 10);
    api.rect(0, 0, TILE_PX, 3, '#6b626b', 206, 0.26, 0.78);
    api.rect(0, 0, 3, TILE_PX, '#6b626b', 206, 0.26, 0.78);
    api.rect(0, 29, TILE_PX, 3, '#262126', 86, 0.44, 0.68);
    api.rect(29, 0, 3, TILE_PX, '#262126', 86, 0.44, 0.68);
    api.rect(6, 6, 20, 20, '#383238', 132, 0.32, 0.74);
    api.rect(10, 10, 12, 12, '#544b54', 188, 0.24, 0.82);
  },

  [TILE.REPEATER_OFF]: (api) => {
    TILE_PAINTERS[TILE.STONE](api);
    api.rect(14, 4, 4, 24, '#5c1212', 142, 0.55);
    api.rect(12, 7, 8, 5, '#7f1d1d', 186, 0.36);
    api.rect(12, 20, 8, 5, '#7f1d1d', 186, 0.36);
  },

  [TILE.REPEATER_ON]: (api) => {
    TILE_PAINTERS[TILE.STONE](api);
    api.rect(14, 4, 4, 24, '#ef4444', 182, 0.24);
    api.rect(12, 7, 8, 5, '#fca5a5', 228, 0.16);
    api.rect(12, 20, 8, 5, '#fca5a5', 228, 0.16);
    api.emitRect(12, 5, 8, 22, '#ff2a2a');
  },

  [TILE.OBSERVER_FRONT]: (api) => {
    TILE_PAINTERS[TILE.COBBLESTONE](api);
    api.rect(3, 3, 26, 26, '#52525b', 148, 0.72);
    // Iconic stern Observer eyes & mouth
    api.rect(7, 9, 6, 6, '#e2e8f0', 190, 0.35);
    api.rect(19, 9, 6, 6, '#e2e8f0', 190, 0.35);
    api.rect(9, 11, 3, 3, '#18181b', 95, 0.5);
    api.rect(20, 11, 3, 3, '#18181b', 95, 0.5);
    api.rect(10, 20, 12, 4, '#18181b', 88, 0.65);
  },

  [TILE.OBSERVER_SIDE]: (api) => {
    TILE_PAINTERS[TILE.COBBLESTONE](api);
    api.rect(13, 6, 6, 20, '#3f3f46', 142, 0.65);
    api.rect(13, 13, 6, 6, '#ef4444', 196, 0.26);
    api.emitRect(14, 14, 4, 4, '#dc2626');
  },

  [TILE.HOPPER_TOP]: (api) => {
    fillLayeredNoise(api, '#52525b', 8, 4, 1350, 168, 10);
    api.rect(0, 0, TILE_PX, 4, '#71717a', 196, 0.32, 0.65);
    api.rect(0, 28, TILE_PX, 4, '#27272a', 110, 0.46, 0.55);
    api.rect(5, 5, 22, 22, '#18181b', 64, 0.62, 0.45);
    api.rect(10, 10, 12, 12, '#09090b', 32, 0.72, 0.35);
  },

  [TILE.HOPPER_SIDE]: (api) => {
    fillLayeredNoise(api, '#4b5059', 8, 4, 1360, 162, 10);
    api.rect(0, 0, TILE_PX, 3, '#94a3b8', 202, 0.28, 0.68);
    api.rect(0, 14, TILE_PX, 2, '#27272a', 96, 0.48, 0.58);
  },

  [TILE.DISPENSER_FRONT]: (api) => {
    TILE_PAINTERS[TILE.FURNACE_SIDE](api);
    api.rect(8, 8, 16, 16, '#18181b', 62, 0.82);
    api.rect(11, 11, 10, 10, '#09090b', 34, 0.9);
    api.rect(7, 7, 18, 2, '#a1a1aa', 186, 0.5);
  },

  [TILE.NOTE_BLOCK]: (api) => {
    fillLayeredNoise(api, '#7c4a2d', 10, 4, 1380, 152, 12);
    api.rect(0, 0, TILE_PX, 2, '#a1623f', 182, 0.72);
    api.rect(0, 30, TILE_PX, 2, '#4a2815', 96, 0.86);
    api.rect(0, 0, 2, TILE_PX, '#a1623f', 182, 0.72);
    api.rect(30, 0, 2, TILE_PX, '#4a2815', 96, 0.86);
    // Acoustic speaker grille & golden note emblem
    for (let y = 7; y <= 24; y += 4) {
      api.rect(7, y, 18, 2, '#3d2010', 84, 0.9);
    }
    api.rect(14, 10, 3, 10, '#facc15', 214, 0.28, 0.45);
    api.rect(17, 10, 5, 3, '#facc15', 214, 0.28, 0.45);
    api.rect(11, 18, 5, 4, '#facc15', 214, 0.28, 0.45);
  },

  [TILE.SLIME_BLOCK]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const inner = x >= 6 && x < 26 && y >= 6 && y < 26;
        const rim = x < 2 || x >= 30 || y < 2 || y >= 30;
        const n = (api.rnd(x, y, 1390) - 0.5) * 16;
        const col = rim ? '#a3e635' : inner ? '#4d9e38' : '#73cc52';
        api.px(x, y, shiftRgb(col, n, 4), inner ? 185 : 155, 0.16);
      }
    }
  },
};

export interface AtlasBundle {
  colorTexture: THREE.CanvasTexture;
  bumpTexture: THREE.CanvasTexture;
  normalTexture: THREE.CanvasTexture;
  roughnessTexture: THREE.CanvasTexture;
  metalnessTexture: THREE.CanvasTexture;
  emissiveTexture: THREE.CanvasTexture;
  atlasCanvas: HTMLCanvasElement;
}

interface AtlasCanvases {
  colorCanvas: HTMLCanvasElement;
  bumpCanvas: HTMLCanvasElement;
  normalCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
  metalnessCanvas: HTMLCanvasElement;
  emissiveCanvas: HTMLCanvasElement;
  colorBuf: Uint8ClampedArray;
  normalBuf: Uint8ClampedArray;
  roughBuf: Uint8ClampedArray;
  metalBuf: Uint8ClampedArray;
  emissiveBuf: Uint8ClampedArray;
}

let cachedAtlasCanvases: AtlasCanvases | null = null;
const iconUrlCache = new Map<BlockId, string>();
const parsedColorCache = new Map<string, [number, number, number, number]>();

function parseCssColor(color: string): [number, number, number, number] {
  const cached = parsedColorCache.get(color);
  if (cached) return cached;

  let res: [number, number, number, number] = [0, 0, 0, 255];
  if (color.charCodeAt(0) === 35 /* '#' */) {
    const n = parseInt(color.slice(1), 16);
    res = [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  } else if (color.startsWith('rgba(')) {
    const parts = color.slice(5, -1).split(',');
    res = [
      clampByte(Number(parts[0])),
      clampByte(Number(parts[1])),
      clampByte(Number(parts[2])),
      clampByte(Number(parts[3]) * 255),
    ];
  } else if (color.startsWith('rgb(')) {
    const parts = color.slice(4, -1).split(',');
    res = [
      clampByte(Number(parts[0])),
      clampByte(Number(parts[1])),
      clampByte(Number(parts[2])),
      255,
    ];
  }
  parsedColorCache.set(color, res);
  return res;
}

function buildAtlasCanvases(): AtlasCanvases {
  if (cachedAtlasCanvases) return cachedAtlasCanvases;

  const pixelCount = ATLAS_PX * ATLAS_PX;
  const colorBuf = new Uint8ClampedArray(pixelCount * 4);
  const heightVals = new Uint8Array(pixelCount);
  heightVals.fill(128);
  const bumpBuf = new Uint8ClampedArray(pixelCount * 4);
  const normalBuf = new Uint8ClampedArray(pixelCount * 4);
  const roughBuf = new Uint8ClampedArray(pixelCount * 4);
  const metalBuf = new Uint8ClampedArray(pixelCount * 4);
  const emissiveBuf = new Uint8ClampedArray(pixelCount * 4);

  // Initialize default flat bump, matte roughness, dielectric metalness, neutral normal, black emissive
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    bumpBuf[o] = 128;
    bumpBuf[o + 1] = 128;
    bumpBuf[o + 2] = 128;
    bumpBuf[o + 3] = 255;

    normalBuf[o] = 128;
    normalBuf[o + 1] = 128;
    normalBuf[o + 2] = 255;
    normalBuf[o + 3] = 255;

    roughBuf[o] = 230;
    roughBuf[o + 1] = 230;
    roughBuf[o + 2] = 230;
    roughBuf[o + 3] = 255;

    metalBuf[o] = 8;
    metalBuf[o + 1] = 8;
    metalBuf[o + 2] = 8;
    metalBuf[o + 3] = 255;

    emissiveBuf[o] = 0;
    emissiveBuf[o + 1] = 0;
    emissiveBuf[o + 2] = 0;
    emissiveBuf[o + 3] = 255;
  }

  const blendColorPx = (idx4: number, r: number, g: number, b: number, a: number) => {
    if (a >= 255 || colorBuf[idx4 + 3] === 0) {
      colorBuf[idx4] = r;
      colorBuf[idx4 + 1] = g;
      colorBuf[idx4 + 2] = b;
      colorBuf[idx4 + 3] = a;
      return;
    }
    if (a <= 0) return;
    const sa = a / 255;
    const da = colorBuf[idx4 + 3] / 255;
    const outA = sa + da * (1 - sa);
    if (outA <= 0) return;
    colorBuf[idx4] = Math.round((r * sa + colorBuf[idx4] * da * (1 - sa)) / outA);
    colorBuf[idx4 + 1] = Math.round((g * sa + colorBuf[idx4 + 1] * da * (1 - sa)) / outA);
    colorBuf[idx4 + 2] = Math.round((b * sa + colorBuf[idx4 + 2] * da * (1 - sa)) / outA);
    colorBuf[idx4 + 3] = Math.round(outA * 255);
  };

  for (const [tileStr, painter] of Object.entries(TILE_PAINTERS)) {
    const tileIdx = Number(tileStr);
    const col = tileIdx % ATLAS_GRID;
    const row = Math.floor(tileIdx / ATLAS_GRID);
    const ox = col * TILE_PX;
    const oy = row * TILE_PX;

    // Seed tile's PBR roughness & metalness base from calibrated pure textureSpec
    const baseRoughByte = clampByte(getTileBaseRoughness(tileIdx) * 255);
    const baseMetalByte = clampByte(getTileBaseMetalness(tileIdx) * 255);
    for (let dy = 0; dy < TILE_PX; dy++) {
      const rowBase = (oy + dy) * ATLAS_PX + ox;
      for (let dx = 0; dx < TILE_PX; dx++) {
        const o = (rowBase + dx) * 4;
        roughBuf[o] = baseRoughByte;
        roughBuf[o + 1] = baseRoughByte;
        roughBuf[o + 2] = baseRoughByte;
        metalBuf[o] = baseMetalByte;
        metalBuf[o + 1] = baseMetalByte;
        metalBuf[o + 2] = baseMetalByte;
      }
    }

    const setBump = (x: number, y: number, h: number) => {
      const b = clampByte(h);
      const pi = (oy + y) * ATLAS_PX + (ox + x);
      heightVals[pi] = b;
      const o = pi * 4;
      bumpBuf[o] = b;
      bumpBuf[o + 1] = b;
      bumpBuf[o + 2] = b;
    };

    const setRough = (x: number, y: number, rough01: number) => {
      const rv = clampByte(rough01 * 255);
      const o = ((oy + y) * ATLAS_PX + (ox + x)) * 4;
      roughBuf[o] = rv;
      roughBuf[o + 1] = rv;
      roughBuf[o + 2] = rv;
    };

    const setMetal = (x: number, y: number, metal01: number) => {
      const mv = clampByte(metal01 * 255);
      const o = ((oy + y) * ATLAS_PX + (ox + x)) * 4;
      metalBuf[o] = mv;
      metalBuf[o + 1] = mv;
      metalBuf[o + 2] = mv;
    };

    const setEmissive = (x: number, y: number, color: string) => {
      const [r, g, b] = parseCssColor(color);
      const o = ((oy + y) * ATLAS_PX + (ox + x)) * 4;
      emissiveBuf[o] = r;
      emissiveBuf[o + 1] = g;
      emissiveBuf[o + 2] = b;
      emissiveBuf[o + 3] = 255;
    };

    const api: TileCanvasApi = {
      px: (x, y, color, height, rough, metal) => {
        if (x < 0 || x >= TILE_PX || y < 0 || y >= TILE_PX) return;
        const [r, g, b, a] = parseCssColor(color);
        const o = ((oy + y) * ATLAS_PX + (ox + x)) * 4;
        blendColorPx(o, r, g, b, a);
        if (height !== undefined) setBump(x, y, height);
        if (rough !== undefined) setRough(x, y, rough);
        if (metal !== undefined) setMetal(x, y, metal);
      },
      rect: (x, y, w, h, color, height, rough, metal) => {
        const x0 = Math.max(0, x);
        const y0 = Math.max(0, y);
        const x1 = Math.min(TILE_PX, x + w);
        const y1 = Math.min(TILE_PX, y + h);
        if (x1 <= x0 || y1 <= y0) return;
        const [r, g, b, a] = parseCssColor(color);
        const bh = height !== undefined ? clampByte(height) : -1;
        const rv = rough !== undefined ? clampByte(rough * 255) : -1;
        const mv = metal !== undefined ? clampByte(metal * 255) : -1;
        for (let py = y0; py < y1; py++) {
          const rowBase = (oy + py) * ATLAS_PX + ox;
          for (let px = x0; px < x1; px++) {
            const pi = rowBase + px;
            const o = pi * 4;
            blendColorPx(o, r, g, b, a);
            if (bh >= 0) {
              heightVals[pi] = bh;
              bumpBuf[o] = bh;
              bumpBuf[o + 1] = bh;
              bumpBuf[o + 2] = bh;
            }
            if (rv >= 0) {
              roughBuf[o] = rv;
              roughBuf[o + 1] = rv;
              roughBuf[o + 2] = rv;
            }
            if (mv >= 0) {
              metalBuf[o] = mv;
              metalBuf[o + 1] = mv;
              metalBuf[o + 2] = mv;
            }
          }
        }
      },
      emit: (x, y, color) => {
        if (x < 0 || x >= TILE_PX || y < 0 || y >= TILE_PX) return;
        setEmissive(x, y, color);
      },
      emitRect: (x, y, w, h, color) => {
        const x0 = Math.max(0, x);
        const y0 = Math.max(0, y);
        const x1 = Math.min(TILE_PX, x + w);
        const y1 = Math.min(TILE_PX, y + h);
        if (x1 <= x0 || y1 <= y0) return;
        const [r, g, b] = parseCssColor(color);
        for (let py = y0; py < y1; py++) {
          const rowBase = (oy + py) * ATLAS_PX + ox;
          for (let px = x0; px < x1; px++) {
            const o = (rowBase + px) * 4;
            emissiveBuf[o] = r;
            emissiveBuf[o + 1] = g;
            emissiveBuf[o + 2] = b;
            emissiveBuf[o + 3] = 255;
          }
        }
      },
      clearRect: (x, y, w, h) => {
        const x0 = Math.max(0, x);
        const y0 = Math.max(0, y);
        const x1 = Math.min(TILE_PX, x + w);
        const y1 = Math.min(TILE_PX, y + h);
        for (let py = y0; py < y1; py++) {
          const rowBase = (oy + py) * ATLAS_PX + ox;
          for (let px = x0; px < x1; px++) {
            const o = (rowBase + px) * 4;
            colorBuf[o] = 0;
            colorBuf[o + 1] = 0;
            colorBuf[o + 2] = 0;
            colorBuf[o + 3] = 0;
          }
        }
      },
      bump: (x, y, height) => {
        if (x < 0 || x >= TILE_PX || y < 0 || y >= TILE_PX) return;
        setBump(x, y, height);
      },
      rough: (x, y, roughness01) => {
        if (x < 0 || x >= TILE_PX || y < 0 || y >= TILE_PX) return;
        setRough(x, y, roughness01);
      },
      metal: (x, y, metalness01) => {
        if (x < 0 || x >= TILE_PX || y < 0 || y >= TILE_PX) return;
        setMetal(x, y, metalness01);
      },
      rnd: (x, y, s = tileIdx) => hash2(x, y, s),
      fbm: (x, y, scale, seed) => {
        const p = Math.max(2, Math.round(TILE_PX / scale));
        const n1 = valueNoise2D(x / scale, y / scale, p, seed);
        const n2 = valueNoise2D((x * 2) / scale, (y * 2) / scale, p * 2, seed + 13);
        return n1 * 0.68 + n2 * 0.32;
      },
    };

    painter(api);

    // Full 3-pass LabPBR synthesis: architectural bevels, 3x3 Scharr normals, micro-cavity AO,
    // edge curvature, ORM channel packing (R=CavityAO, G=Roughness, B=Porosity), Material packing
    // (R=Subsurface, G=AnimMode, B=Metalness), and warm emissive halo pre-filtering!
    synthesizeTilePbrPass(tileIdx, {
      colorBuf,
      heightVals,
      bumpBuf,
      normalBuf,
      roughBuf,
      metalBuf,
      emissiveBuf,
    });
  }

  const flushCanvas = (buf: Uint8ClampedArray): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_PX;
    canvas.height = ATLAS_PX;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(ATLAS_PX, ATLAS_PX);
    img.data.set(buf);
    ctx.putImageData(img, 0, 0);
    return canvas;
  };

  cachedAtlasCanvases = {
    colorCanvas: flushCanvas(colorBuf),
    bumpCanvas: flushCanvas(bumpBuf),
    normalCanvas: flushCanvas(normalBuf),
    roughnessCanvas: flushCanvas(roughBuf),
    metalnessCanvas: flushCanvas(metalBuf),
    emissiveCanvas: flushCanvas(emissiveBuf),
    colorBuf,
    normalBuf,
    roughBuf,
    metalBuf,
    emissiveBuf,
  };
  return cachedAtlasCanvases;
}

function buildMipCanvases(
  baseBuf: Uint8ClampedArray,
  kind: MipFilterKind,
): HTMLCanvasElement[] {
  const levels = buildZeroBleedMipChain(baseBuf, ATLAS_PX, ATLAS_GRID, kind);
  return levels.map((lvl) => {
    const c = document.createElement('canvas');
    c.width = lvl.width;
    c.height = lvl.height;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(lvl.width, lvl.height);
    img.data.set(lvl.data);
    ctx.putImageData(img, 0, 0);
    return c;
  });
}

export function buildAtlasCanvas(): HTMLCanvasElement {
  return buildAtlasCanvases().colorCanvas;
}

export function createBlockAtlasTextures(renderer: THREE.WebGLRenderer): AtlasBundle {
  const {
    colorCanvas,
    bumpCanvas,
    normalCanvas,
    roughnessCanvas,
    metalnessCanvas,
    emissiveCanvas,
    colorBuf,
    normalBuf,
    roughBuf,
    metalBuf,
    emissiveBuf,
  } = buildAtlasCanvases();

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // Albedo atlas with ZERO-BLEED per-tile mipmap pyramid: razor-sharp pixel art up close (Nearest),
  // silky-smooth anti-aliased terrain & coverage-preserved foliage at distance (LinearMipmapLinear + 8x Aniso)!
  const colorTexture = new THREE.CanvasTexture(colorCanvas);
  colorTexture.colorSpace = THREE.SRGBColorSpace;
  colorTexture.magFilter = THREE.NearestFilter;
  colorTexture.minFilter = THREE.LinearMipmapLinearFilter;
  colorTexture.generateMipmaps = false;
  colorTexture.mipmaps = buildMipCanvases(colorBuf, 'albedo') as unknown as THREE.Texture['mipmaps'];
  colorTexture.anisotropy = maxAniso;
  colorTexture.needsUpdate = true;

  // Linear structural height/bump map (NoColorSpace)
  const bumpTexture = new THREE.CanvasTexture(bumpCanvas);
  bumpTexture.colorSpace = THREE.NoColorSpace;
  bumpTexture.magFilter = THREE.NearestFilter;
  bumpTexture.minFilter = THREE.NearestFilter;
  bumpTexture.generateMipmaps = false;
  bumpTexture.needsUpdate = true;

  // Linear 3x3 Scharr tangent-space normal map with unit-renormalized per-tile mipmap chain!
  const normalTexture = new THREE.CanvasTexture(normalCanvas);
  normalTexture.colorSpace = THREE.NoColorSpace;
  normalTexture.magFilter = THREE.NearestFilter;
  normalTexture.minFilter = THREE.LinearMipmapLinearFilter;
  normalTexture.generateMipmaps = false;
  normalTexture.mipmaps = buildMipCanvases(normalBuf, 'normal') as unknown as THREE.Texture['mipmaps'];
  normalTexture.anisotropy = maxAniso;
  normalTexture.needsUpdate = true;

  // Packed ORM map (R=CavityAO, G=Modulated Roughness, B=Rain Porosity) with zero-bleed mipmaps!
  const roughnessTexture = new THREE.CanvasTexture(roughnessCanvas);
  roughnessTexture.colorSpace = THREE.NoColorSpace;
  roughnessTexture.magFilter = THREE.NearestFilter;
  roughnessTexture.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessTexture.generateMipmaps = false;
  roughnessTexture.mipmaps = buildMipCanvases(roughBuf, 'orm') as unknown as THREE.Texture['mipmaps'];
  roughnessTexture.anisotropy = maxAniso;
  roughnessTexture.needsUpdate = true;

  // Packed Material map (R=Subsurface, G=AnimMode, B=Metalness) with zero-bleed mipmaps!
  const metalnessTexture = new THREE.CanvasTexture(metalnessCanvas);
  metalnessTexture.colorSpace = THREE.NoColorSpace;
  metalnessTexture.magFilter = THREE.NearestFilter;
  metalnessTexture.minFilter = THREE.LinearMipmapLinearFilter;
  metalnessTexture.generateMipmaps = false;
  metalnessTexture.mipmaps = buildMipCanvases(metalBuf, 'orm') as unknown as THREE.Texture['mipmaps'];
  metalnessTexture.anisotropy = maxAniso;
  metalnessTexture.needsUpdate = true;

  // Self-illuminated emissive glow map with energy-preserving per-tile mipmaps + warm halo!
  const emissiveTexture = new THREE.CanvasTexture(emissiveCanvas);
  emissiveTexture.colorSpace = THREE.SRGBColorSpace;
  emissiveTexture.magFilter = THREE.NearestFilter;
  emissiveTexture.minFilter = THREE.LinearMipmapLinearFilter;
  emissiveTexture.generateMipmaps = false;
  emissiveTexture.mipmaps = buildMipCanvases(emissiveBuf, 'emissive') as unknown as THREE.Texture['mipmaps'];
  emissiveTexture.anisotropy = maxAniso;
  emissiveTexture.needsUpdate = true;

  return {
    colorTexture,
    bumpTexture,
    normalTexture,
    roughnessTexture,
    metalnessTexture,
    emissiveTexture,
    atlasCanvas: colorCanvas,
  };
}

/**
 * High-detail 32x32 branching shatter fracture webs with chipped light bevels & dark core depth.
 */
export function createCrackTextures(): THREE.CanvasTexture[] {
  const stages: THREE.CanvasTexture[] = [];
  for (let stage = 0; stage < 8; stage++) {
    const c = document.createElement('canvas');
    c.width = TILE_PX;
    c.height = TILE_PX;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, TILE_PX, TILE_PX);

    const alpha = Math.min(0.92, 0.44 + stage * 0.068);
    // Central impact crater at higher mining stages
    if (stage >= 2) {
      const craterR = Math.min(4, stage - 1);
      ctx.fillStyle = `rgba(8,8,10,${alpha * 0.85})`;
      ctx.fillRect(15 - craterR, 15 - craterR, craterR * 2 + 1, craterR * 2 + 1);
      ctx.fillStyle = `rgba(255,255,255,${alpha * 0.24})`;
      ctx.fillRect(15 - craterR, 15 - craterR - 1, craterR * 2 + 1, 1);
    }

    const branches = 4 + stage * 2;
    for (let i = 0; i < branches; i++) {
      let x = 15 + Math.floor((hash2(i, stage, 901) - 0.5) * 6);
      let y = 15 + Math.floor((hash2(i, stage, 902) - 0.5) * 6);
      const angle = (i / branches) * Math.PI * 2 + hash2(i, stage, 905) * 0.65;
      const dxBase = Math.cos(angle);
      const dyBase = Math.sin(angle);
      const steps = 4 + Math.floor(stage * 2.3);

      for (let s = 0; s < steps; s++) {
        const px = Math.max(0, Math.min(TILE_PX - 1, Math.round(x)));
        const py = Math.max(0, Math.min(TILE_PX - 1, Math.round(y)));
        // Crisp sunlit chipped stone rim alongside dark fracture
        if (py > 0) {
          ctx.fillStyle = `rgba(255,255,255,${alpha * 0.22})`;
          ctx.fillRect(px, py - 1, 1, 1);
        }
        if (px > 0) {
          ctx.fillStyle = `rgba(255,255,255,${alpha * 0.14})`;
          ctx.fillRect(px - 1, py, 1, 1);
        }
        ctx.fillStyle = `rgba(8,9,12,${alpha})`;
        const thick = stage >= 5 && s < 5 ? 2 : 1;
        ctx.fillRect(px, py, thick, thick);

        // Secondary forked hairline splinter on mature cracks
        if (stage >= 3 && s === Math.floor(steps * 0.5) && hash2(i, s, 912) > 0.45) {
          const fx = Math.max(0, Math.min(TILE_PX - 1, px + (dxBase >= 0 ? 1 : -1)));
          const fy = Math.max(0, Math.min(TILE_PX - 1, py + (dyBase >= 0 ? -1 : 1)));
          ctx.fillStyle = `rgba(12,13,18,${alpha * 0.78})`;
          ctx.fillRect(fx, fy, 1, 1);
          ctx.fillRect(Math.max(0, Math.min(TILE_PX - 1, fx + (dxBase >= 0 ? 1 : -1))), fy, 1, 1);
        }

        x += dxBase + (hash2(i, s, 903 + stage) - 0.5) * 1.25;
        y += dyBase + (hash2(i, s, 904 + stage) - 0.5) * 1.25;
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    stages.push(tex);
  }
  return stages;
}

export function getTileUVRect(tileIndex: number): TileUVRect {
  return computeTileUVRect(tileIndex);
}

export type PixelSkinStyle = 'mottled' | 'wool' | 'hide' | 'cloth' | 'bone' | 'hair' | 'leather' | 'scales';

const pixelSkinTextureCache = new Map<string, THREE.CanvasTexture>();
const pixelSkinNormalCache = new Map<string, THREE.CanvasTexture>();

function computeSkinHeightAndDelta(
  x: number,
  y: number,
  size: number,
  style: PixelSkinStyle,
  seed: number,
): [number, number] {
  const n = hash2(x, y, seed * 31 + 7) - 0.5;
  const coarse = valueNoise2D(x / 5, y / 5, 8, seed * 17 + 3) - 0.5;
  let delta = 0;
  let height = 128;

  switch (style) {
    case 'wool': {
      // Soft knitted curl clusters at 32x32 resolution
      const cx = x % 4;
      const cy = y % 4;
      const curl =
        ((Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0
          ? cx === 0 || cy === 3
          : cy === 0 || cx === 3)
          ? -15
          : cx === 1 && cy === 1
            ? 12
            : 2;
      delta = curl + coarse * 20 + n * 9;
      height = 132 + curl * 2.6 + coarse * 28;
      break;
    }
    case 'hide': {
      // Directional fur brush strokes + natural hide mottling
      const fur = (hash2(x, Math.floor(y / 2), seed * 13 + 5) - 0.5) * 14;
      const patch = coarse * 28 + (y % 6 === 0 ? -4 : 2);
      delta = patch + fur * 0.65 + n * 8;
      height = 128 + fur * 1.9 + coarse * 24;
      break;
    }
    case 'cloth': {
      // Crisp linen weave + double-stitched tunic hems
      const weave = (x + y) % 2 === 0 ? 6 : -6;
      const hem = y <= 1 || y >= size - 2 ? -16 : y === 2 || y === size - 3 ? 9 : 0;
      delta = weave + hem + coarse * 14 + n * 6;
      height = 130 + weave * 2.2 + (hem < 0 ? -24 : hem > 0 ? 18 : 0);
      break;
    }
    case 'bone': {
      // Articulated rib & cartilage ridges with porous marrow speckles
      const rib = y % 5 === 0 ? -22 : y % 5 === 1 ? 11 : y % 5 === 4 ? -8 : 2;
      delta = rib + n * 10 + coarse * 12;
      height = 132 + rib * 2.8 + n * 12;
      break;
    }
    case 'hair': {
      const strand = x % 2 === 0 ? 9 : -9;
      const wave = (hash2(x, Math.floor(y / 4), seed + 5) - 0.5) * 20;
      delta = strand + wave;
      height = 132 + strand * 2.5 + wave * 1.2;
      break;
    }
    case 'leather': {
      // Saddlery leather grain + saddle-stitch border seam
      const stitch = (y === 2 || y === size - 3) && x % 3 !== 0 ? -18 : 0;
      const grain = (worleyNoise2D(x / 6, y / 6, 6, seed + 19) - 0.5) * 18;
      delta = stitch + grain + coarse * 16 + n * 8;
      height = 132 + stitch * 2.0 + grain * 1.8;
      break;
    }
    case 'scales': {
      // Overlapping dragon/ender armor scale plates
      const row = Math.floor(y / 4);
      const sx = (x + (row % 2) * 2) % 4;
      const sy = y % 4;
      const scaleEdge = sy === 3 || sx === 3 ? -20 : sy === 0 && sx === 1 ? 16 : 2;
      delta = scaleEdge + coarse * 16 + n * 8;
      height = 136 + scaleEdge * 3.1;
      break;
    }
    case 'mottled':
    default: {
      // High-definition Faithful-32+ blocky mob pixel mottling
      delta = coarse * 26 + n * 14;
      height = 128 + coarse * 30 + n * 16;
      break;
    }
  }
  return [delta, clampByte(height)];
}

/**
 * Generates and caches crisp 32x32 ultra-detailed pixel-art albedo textures for mobs and the
 * 3rd-person player avatar so characters match the handcrafted 32x32 PBR voxel world
 * without leaking GPU textures on entity spawn/despawn.
 */
export function createPixelSkinTexture(
  hexColor: number,
  style: PixelSkinStyle = 'mottled',
  seed = 1,
): THREE.CanvasTexture {
  const key = `${hexColor.toString(16)}_${style}_${seed}`;
  const existing = pixelSkinTextureCache.get(key);
  if (existing) return existing;

  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const br = (hexColor >> 16) & 255;
  const bg = (hexColor >> 8) & 255;
  const bb = hexColor & 255;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [delta] = computeSkinHeightAndDelta(x, y, size, style, seed);
      const warm = delta > 0 ? 3 : -2;
      const o = (y * size + x) * 4;
      data[o] = clampByte(br + delta + warm);
      data[o + 1] = clampByte(bg + delta + warm * 0.4);
      data[o + 2] = clampByte(bb + delta - warm * 0.5);
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  pixelSkinTextureCache.set(key, tex);
  return tex;
}

/**
 * Generates and caches a matching 32x32 3x3-Scharr tangent-space normal map for mob & avatar
 * skins so wool curls, cloth weave, bone ribs, fur strokes, and dragon scales catch 3D light!
 */
export function createPixelSkinNormalTexture(
  style: PixelSkinStyle = 'mottled',
  seed = 1,
): THREE.CanvasTexture {
  const key = `${style}_${seed}`;
  const existing = pixelSkinNormalCache.get(key);
  if (existing) return existing;

  const size = 32;
  const heights = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [, h] = computeSkinHeightAndDelta(x, y, size, style, seed);
      heights[y * size + x] = h;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const sample = (sx: number, sy: number) => heights[(((sy % size) + size) % size) * size + (((sx % size) + size) % size)];
  const strength = style === 'scales' || style === 'bone' ? 2.8 : style === 'wool' || style === 'leather' ? 2.4 : 1.9;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [nr, ng, nb] = computeScharrNormal3x3(
        sample(x - 1, y - 1),
        sample(x, y - 1),
        sample(x + 1, y - 1),
        sample(x - 1, y),
        sample(x + 1, y),
        sample(x - 1, y + 1),
        sample(x, y + 1),
        sample(x + 1, y + 1),
        strength,
      );
      const o = (y * size + x) * 4;
      data[o] = nr;
      data[o + 1] = ng;
      data[o + 2] = nb;
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  pixelSkinNormalCache.set(key, tex);
  return tex;
}

/**
 * Generates crisp pixel-art 2D data URLs for blocks (isometric mini-cube or flat sprite)
 * and shaded tools/items for HUD hotbar, inventory slots, and crafting UI.
 */
export function getItemIconUrl(id: BlockId): string {
  const cached = iconUrlCache.get(id);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const def = getItemDef(id);

  if (def.isBlock && def.faces) {
    const atlas = buildAtlasCanvas();
    if (def.cross || def.torch || def.shape === 'lantern' || def.shape === 'ladder') {
      const tile = def.faces.side;
      const sx = (tile % ATLAS_GRID) * TILE_PX;
      const sy = Math.floor(tile / ATLAS_GRID) * TILE_PX;
      ctx.drawImage(atlas, sx, sy, TILE_PX, TILE_PX, 2, 2, 28, 28);
    } else if (def.shape === 'dust') {
      // Crisp glowing Minecraft-style Redstone Dust powder pile
      const p = (x: number, y: number, col: string) => {
        ctx.fillStyle = col;
        ctx.fillRect(x * 2, y * 2, 2, 2);
      };
      const dustPixels: Array<[number, number, string]> = [
        [7, 4, '#990b0b'], [8, 4, '#cc1414'],
        [6, 5, '#b81010'], [7, 5, '#ff3333'], [8, 5, '#e81c1c'], [9, 5, '#8f0a0a'],
        [5, 6, '#990b0b'], [6, 6, '#ff4d4d'], [7, 6, '#ff1a1a'], [8, 6, '#ff6666'], [9, 6, '#cc1414'], [10, 6, '#7a0808'],
        [4, 7, '#8f0a0a'], [5, 7, '#e81c1c'], [6, 7, '#ff2626'], [7, 7, '#ff8080'], [8, 7, '#ff2626'], [9, 7, '#e81c1c'], [10, 7, '#b81010'], [11, 7, '#700606'],
        [3, 8, '#7a0808'], [4, 8, '#cc1414'], [5, 8, '#ff4d4d'], [6, 8, '#ff1a1a'], [7, 8, '#e81c1c'], [8, 8, '#ff4d4d'], [9, 8, '#ff1a1a'], [10, 8, '#cc1414'], [11, 8, '#990b0b'], [12, 8, '#660505'],
        [3, 9, '#660505'], [4, 9, '#b81010'], [5, 9, '#e81c1c'], [6, 9, '#ff6666'], [7, 9, '#cc1414'], [8, 9, '#e81c1c'], [9, 9, '#b81010'], [10, 9, '#ff3333'], [11, 9, '#8f0a0a'], [12, 9, '#550404'],
        [4, 10, '#700606'], [5, 10, '#990b0b'], [6, 10, '#cc1414'], [7, 10, '#b81010'], [8, 10, '#990b0b'], [9, 10, '#cc1414'], [10, 10, '#8f0a0a'], [11, 10, '#550404'],
        [5, 11, '#550404'], [6, 11, '#7a0808'], [7, 11, '#8f0a0a'], [8, 11, '#7a0808'], [9, 11, '#700606'], [10, 11, '#4d0303'],
        [3, 5, '#ff4d4d'], [12, 6, '#e81c1c'], [13, 10, '#b81010'], [2, 10, '#cc1414'],
      ];
      dustPixels.forEach(([x, y, col]) => p(x, y, col));
    } else if (def.shape === 'plate') {
      // Thin isometric stone Pressure Plate
      drawIsometricMiniBlockIcon(ctx, atlas, def.faces.top, def.faces.side, def.faces.side, 0.92, 0.22, 16, 15.5);
    } else if (def.shape === 'button') {
      // Compact raised isometric Stone Button
      drawIsometricMiniBlockIcon(ctx, atlas, def.faces.top, def.faces.side, def.faces.side, 0.54, 0.34, 16, 13.5);
    } else if (def.shape === 'dragon_egg') {
      // Iconic tapered obsidian & purple speckled Dragon Egg icon
      const p = (x: number, y: number, col: string) => {
        ctx.fillStyle = col;
        ctx.fillRect(x * 2, y * 2, 2, 2);
      };
      const rows = [
        '................',
        '.......DD.......',
        '......DPPD......',
        '.....DDPPDD.....',
        '....DDMDDDDD....',
        '....DDDDPPDD....',
        '...DDPDDDDMDD...',
        '...DDDDDDPDDD...',
        '...DDMDDDDDDD...',
        '...DDDDPPDDDD...',
        '...DDPDDDDMDD...',
        '....DDDDDDDD....',
        '....DDPDDPDD....',
        '.....DDDDDD.....',
        '......DDDD......',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'D') p(x, y, '#171122');
          else if (ch === 'P') p(x, y, '#7e22ce');
          else if (ch === 'M') p(x, y, '#d946ef');
        }
      }
    } else {
      drawIsometricBlockIcon(ctx, atlas, def.faces.top, def.faces.side, def.faces.front ?? def.faces.side);
    }
  } else {
    drawToolOrMaterialIcon(ctx, id);
  }

  const url = canvas.toDataURL('image/png');
  iconUrlCache.set(id, url);
  return url;
}

function drawIsometricMiniBlockIcon(
  ctx: CanvasRenderingContext2D,
  atlas: HTMLCanvasElement,
  topTile: number,
  leftTile: number,
  rightTile: number,
  xzScale: number,
  yScale: number,
  cx: number,
  topY: number,
): void {
  const drawFace = (tile: number, a: number, b: number, c: number, d: number, e: number, f: number, shade: number) => {
    const sx = (tile % ATLAS_GRID) * TILE_PX;
    const sy = Math.floor(tile / ATLAS_GRID) * TILE_PX;
    ctx.save();
    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(atlas, sx, sy, TILE_PX, TILE_PX, 0, 0, 16, 16);
    if (shade < 1) {
      ctx.fillStyle = `rgba(0,0,0,${1 - shade})`;
      ctx.fillRect(0, 0, 16, 16);
    }
    ctx.restore();
  };
  const h = 0.78 * xzScale;
  const v = 0.39 * xzScale;
  const dy = 0.88 * yScale;
  drawFace(topTile, h, v, -h, v, cx, topY, 1.0);
  drawFace(leftTile, h, v, 0, dy, cx - h * 16, topY + v * 16, 0.80);
  drawFace(rightTile, h, -v, 0, dy, cx, topY + v * 32, 0.62);
}

function drawIsometricBlockIcon(
  ctx: CanvasRenderingContext2D,
  atlas: HTMLCanvasElement,
  topTile: number,
  leftTile: number,
  rightTile: number,
): void {
  const drawTileFace = (tile: number, a: number, b: number, c: number, d: number, e: number, f: number, shade: number) => {
    const sx = (tile % ATLAS_GRID) * TILE_PX;
    const sy = Math.floor(tile / ATLAS_GRID) * TILE_PX;
    ctx.save();
    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(atlas, sx, sy, TILE_PX, TILE_PX, 0, 0, 16, 16);
    if (shade < 1) {
      ctx.fillStyle = `rgba(0,0,0,${1 - shade})`;
      ctx.fillRect(0, 0, 16, 16);
    }
    ctx.restore();
  };

  // Isometric projection centered in 32x32
  drawTileFace(topTile, 0.78, 0.39, -0.78, 0.39, 16, 3.5, 1.0);
  drawTileFace(leftTile, 0.78, 0.39, 0, 0.88, 3.52, 9.74, 0.82);
  drawTileFace(rightTile, 0.78, -0.39, 0, 0.88, 16, 16, 0.66);
}

function drawToolOrMaterialIcon(ctx: CanvasRenderingContext2D, id: BlockId): void {
  const px = (x: number, y: number, color: string) => {
    if (x < 0 || x >= 16 || y < 0 || y >= 16) return;
    ctx.fillStyle = color;
    ctx.fillRect(x * 2, y * 2, 2, 2);
  };

  const handle = () => {
    for (let i = 2; i <= 10; i++) {
      px(i, 15 - i, i % 2 === 0 ? '#7a512a' : '#a3713f');
      if (i > 2 && i < 10) px(i + 1, 15 - i, '#4f3216');
    }
    px(2, 13, '#4f3216');
  };

  // [specular, highlight, mid, shadow]
  const tierColors: Partial<Record<BlockId, [string, string, string, string]>> = {
    [BlockId.WoodPickaxe]: ['#d4ab70', '#b68c55', '#8f6736', '#5c3e1c'],
    [BlockId.StonePickaxe]: ['#c4c6ca', '#9a9ca0', '#707276', '#46484c'],
    [BlockId.IronPickaxe]: ['#ffffff', '#e3e8ee', '#b2bac4', '#6d7580'],
    [BlockId.DiamondPickaxe]: ['#c8ffff', '#52f0f0', '#20b6c4', '#0e6975'],
    [BlockId.WoodAxe]: ['#d4ab70', '#b68c55', '#8f6736', '#5c3e1c'],
    [BlockId.StoneAxe]: ['#c4c6ca', '#9a9ca0', '#707276', '#46484c'],
    [BlockId.WoodShovel]: ['#d4ab70', '#b68c55', '#8f6736', '#5c3e1c'],
    [BlockId.StoneShovel]: ['#c4c6ca', '#9a9ca0', '#707276', '#46484c'],
    [BlockId.WoodSword]: ['#d4ab70', '#b68c55', '#8f6736', '#5c3e1c'],
    [BlockId.StoneSword]: ['#c4c6ca', '#9a9ca0', '#707276', '#46484c'],
    [BlockId.IronSword]: ['#ffffff', '#e3e8ee', '#b2bac4', '#6d7580'],
    [BlockId.DiamondSword]: ['#c8ffff', '#52f0f0', '#20b6c4', '#0e6975'],
  };

  const tc = tierColors[id];

  switch (id) {
    case BlockId.WoodPickaxe:
    case BlockId.StonePickaxe:
    case BlockId.IronPickaxe:
    case BlockId.DiamondPickaxe: {
      handle();
      const [spec, hi, mid, lo] = tc!;
      const head: Array<[number, number, string]> = [
        [5, 2, lo], [6, 2, hi], [7, 2, spec], [8, 2, hi], [9, 2, mid], [10, 2, lo],
        [7, 3, lo], [8, 3, mid], [9, 3, hi], [10, 3, spec], [11, 3, lo],
        [10, 4, mid], [11, 4, hi], [12, 4, lo],
        [11, 5, mid], [12, 5, spec], [13, 5, lo],
        [12, 6, hi], [13, 6, mid], [13, 7, hi], [13, 8, mid], [13, 9, lo], [12, 7, lo],
      ];
      head.forEach(([x, y, col]) => px(x, y, col));
      break;
    }
    case BlockId.WoodAxe:
    case BlockId.StoneAxe: {
      handle();
      const [spec, hi, mid, lo] = tc!;
      for (let x = 7; x <= 13; x++) {
        for (let y = 2; y <= 7; y++) {
          const s = x + y;
          if (s >= 11 && s <= 17) {
            const col = y === 2 || x === 13 ? spec : s === 17 || y === 7 ? lo : s % 2 === 0 ? hi : mid;
            px(x, y, col);
          }
        }
      }
      break;
    }
    case BlockId.WoodShovel:
    case BlockId.StoneShovel: {
      handle();
      const [spec, hi, mid, lo] = tc!;
      for (let x = 9; x <= 13; x++) {
        for (let y = 2; y <= 6; y++) {
          if ((x === 9 && y === 2) || (x === 13 && y === 6)) continue;
          const col = x === 12 && y === 3 ? spec : x === 9 || y === 6 ? lo : (x + y) % 2 === 0 ? hi : mid;
          px(x, y, col);
        }
      }
      break;
    }
    case BlockId.WoodSword:
    case BlockId.StoneSword:
    case BlockId.IronSword:
    case BlockId.DiamondSword: {
      const [spec, hi, mid, lo] = tc!;
      // Pommel & leather-wrapped hilt
      px(2, 13, lo);
      px(3, 12, '#7a512a');
      px(4, 11, '#a3713f');
      // Crossguard
      px(3, 9, lo);
      px(4, 10, hi);
      px(5, 11, hi);
      px(6, 12, lo);
      // Tapered beveled blade
      for (let i = 5; i <= 13; i++) {
        px(i, 15 - i, i >= 11 ? spec : hi);
        if (i < 13) px(i + 1, 15 - i, mid);
        if (i > 5 && i < 13) px(i, 14 - i, lo);
      }
      px(13, 2, spec);
      break;
    }
    case BlockId.Stick: {
      for (let i = 3; i <= 12; i++) {
        px(i, 15 - i, i % 2 === 0 ? '#785029' : '#ad7c46');
        if (i < 12) px(i + 1, 15 - i, '#4f3216');
      }
      break;
    }
    case BlockId.Coal: {
      for (let y = 4; y <= 11; y++) {
        for (let x = 4; x <= 11; x++) {
          const d = Math.hypot(x - 7.5, y - 7.5);
          if (d < 4.2) {
            const col = d > 3.4 ? '#0f1012' : x < 7 && y < 7 ? '#52565e' : (x + y) % 2 === 0 ? '#2b2d32' : '#1b1d20';
            px(x, y, col);
          }
        }
      }
      break;
    }
    case BlockId.IronIngot:
    case BlockId.GoldIngot: {
      const spec = id === BlockId.GoldIngot ? '#fff8b0' : '#ffffff';
      const hi = id === BlockId.GoldIngot ? '#ffe44d' : '#e4e8ee';
      const mid = id === BlockId.GoldIngot ? '#dfa818' : '#b2bac4';
      const lo = id === BlockId.GoldIngot ? '#8f620a' : '#666e78';
      for (let y = 5; y <= 11; y++) {
        const inset = y === 5 ? 2 : y === 6 ? 1 : 0;
        for (let x = 2 + inset; x <= 13 - inset; x++) {
          const col = y === 5 || (y === 6 && x < 9) ? spec : y === 6 ? hi : y >= 10 || x === 13 - inset ? lo : mid;
          px(x, y, col);
        }
      }
      break;
    }
    case BlockId.Diamond: {
      for (let y = 3; y <= 12; y++) {
        for (let x = 3; x <= 12; x++) {
          const manh = Math.abs(x - 7.5) + Math.abs(y - 7.5);
          if (manh <= 4.7) {
            const col =
              manh > 4.0
                ? '#0d6875'
                : y < 6 && x < 8
                  ? '#dcffff'
                  : y < 7
                    ? '#7ef7fa'
                    : y < 10
                      ? '#2ed5db'
                      : '#1795a6';
            px(x, y, col);
          }
        }
      }
      break;
    }
    case BlockId.Apple: {
      px(8, 2, '#5a3a1b');
      px(8, 3, '#784e26');
      px(9, 3, '#4c9430');
      px(10, 4, '#6ec248');
      for (let y = 5; y <= 13; y++) {
        for (let x = 4; x <= 12; x++) {
          const d = Math.hypot((x - 8) * 0.95, y - 8.8);
          if (d < 4.2) {
            const col =
              d > 3.5
                ? '#7c1212'
                : x <= 6 && y <= 7
                  ? '#ff857a'
                  : x <= 7 && y <= 8
                    ? '#f03c35'
                    : '#c81e1e';
            px(x, y, col);
          }
        }
      }
      break;
    }
    case BlockId.RawPorkchop:
    case BlockId.CookedPorkchop: {
      const cooked = id === BlockId.CookedPorkchop;
      for (let y = 5; y <= 11; y++) {
        for (let x = 3; x <= 12; x++) {
          const d = Math.hypot((x - 7.5) * 0.72, y - 8);
          if (d < 3.7) {
            const isRim = d > 2.9;
            const col = cooked
              ? isRim
                ? '#5e3214'
                : y <= 6
                  ? '#e6b87d'
                  : (x + y) % 3 === 0
                    ? '#7d441e'
                    : '#b36b36'
              : isRim
                ? '#9e4640'
                : y <= 6 || x === 4
                  ? '#fbd7ce'
                  : '#db7268';
            px(x, y, col);
          }
        }
      }
      break;
    }
    case BlockId.Bow: {
      const wood: Array<[number, number]> = [
        [4, 2], [5, 2], [6, 3], [7, 4], [8, 5], [9, 6], [9, 7], [9, 8], [9, 9],
        [8, 10], [7, 11], [6, 12], [5, 13], [4, 13],
      ];
      wood.forEach(([x, y], i) => {
        px(x, y, i % 2 === 0 ? '#a87742' : '#7a5226');
        px(x + 1, y, '#4a2e12');
      });
      for (let y = 3; y <= 12; y++) {
        px(4, y, '#f2eee2');
      }
      // Leather grip wrap
      px(9, 7, '#5a3816');
      px(9, 8, '#734a20');
      break;
    }
    case BlockId.Arrow: {
      for (let i = 4; i <= 11; i++) {
        px(i, 15 - i, i % 2 === 0 ? '#8c6236' : '#b3824c');
      }
      // Steel-flint arrowhead
      px(11, 3, '#c8ced4');
      px(12, 3, '#ffffff');
      px(12, 4, '#8d949c');
      px(11, 4, '#aeb5bd');
      px(13, 2, '#ffffff');
      // Crisp white fletching
      px(3, 12, '#f5f5f5');
      px(4, 13, '#cfd4da');
      px(2, 13, '#ffffff');
      px(3, 13, '#e4e7eb');
      break;
    }
    case BlockId.LeatherHelmet:
    case BlockId.IronHelmet:
    case BlockId.GoldHelmet:
    case BlockId.DiamondHelmet:
    case BlockId.LeatherChestplate:
    case BlockId.IronChestplate:
    case BlockId.GoldChestplate:
    case BlockId.DiamondChestplate:
    case BlockId.LeatherLeggings:
    case BlockId.IronLeggings:
    case BlockId.GoldLeggings:
    case BlockId.DiamondLeggings:
    case BlockId.LeatherBoots:
    case BlockId.IronBoots:
    case BlockId.GoldBoots:
    case BlockId.DiamondBoots: {
      const isLeather =
        id === BlockId.LeatherHelmet ||
        id === BlockId.LeatherChestplate ||
        id === BlockId.LeatherLeggings ||
        id === BlockId.LeatherBoots;
      const isIron =
        id === BlockId.IronHelmet ||
        id === BlockId.IronChestplate ||
        id === BlockId.IronLeggings ||
        id === BlockId.IronBoots;
      const isGold =
        id === BlockId.GoldHelmet ||
        id === BlockId.GoldChestplate ||
        id === BlockId.GoldLeggings ||
        id === BlockId.GoldBoots;

      // [specular, highlight, mid, shadow, trim]
      const [spec, hi, mid, lo, trim] = isLeather
        ? ['#d49a68', '#b57845', '#8f562b', '#522e14', '#3b210e']
        : isIron
          ? ['#ffffff', '#e4e9ef', '#b4bcc6', '#69727d', '#3e444c']
          : isGold
            ? ['#fff8b5', '#ffe14c', '#e0a918', '#8f6308', '#5c3c04']
            : ['#d6ffff', '#66f5f5', '#22bccb', '#0d6d7a', '#074652'];

      const drawGrid = (rows: string[]) => {
        for (let y = 0; y < rows.length; y++) {
          const row = rows[y];
          for (let x = 0; x < row.length; x++) {
            const ch = row[x];
            if (ch === 'S') px(x, y, spec);
            else if (ch === 'H') px(x, y, hi);
            else if (ch === 'M') px(x, y, mid);
            else if (ch === 'L') px(x, y, lo);
            else if (ch === 'T') px(x, y, trim);
          }
        }
      };

      if (
        id === BlockId.LeatherHelmet ||
        id === BlockId.IronHelmet ||
        id === BlockId.GoldHelmet ||
        id === BlockId.DiamondHelmet
      ) {
        drawGrid([
          '................',
          '................',
          '.....TTTTTT.....',
          '...TTHSSSSHTT...',
          '..THSSHHHHMMMT..',
          '..THHMMMMMMMLT..',
          '..THMMLLLLMMMT..',
          '..TMMT....TMLT..',
          '..TMMT....TMLT..',
          '..TMLT....TLLT..',
          '..TLLT....TLLT..',
          '...TT......TT...',
          '................',
          '................',
          '................',
          '................',
        ]);
      } else if (
        id === BlockId.LeatherChestplate ||
        id === BlockId.IronChestplate ||
        id === BlockId.GoldChestplate ||
        id === BlockId.DiamondChestplate
      ) {
        drawGrid([
          '................',
          '..TTTT....TTTT..',
          '.THSHTTTTTTHMLT.',
          '.THSSHMMMHMMMLT.',
          '.THHHMMMMMMMLMT.',
          '.TMMHHSHHMMMLLT.',
          '..TTTHMMMMMLTT..',
          '....THHMMMLLT...',
          '....THMMMMLLT...',
          '....TMMMMLLLT...',
          '....TMMMLLLLT...',
          '....TMLLLLLLT...',
          '....TLLLLLLLT...',
          '.....TTTTTTT....',
          '................',
          '................',
        ]);
      } else if (
        id === BlockId.LeatherLeggings ||
        id === BlockId.IronLeggings ||
        id === BlockId.GoldLeggings ||
        id === BlockId.DiamondLeggings
      ) {
        drawGrid([
          '................',
          '................',
          '...TTTTTTTTTT...',
          '...THSSHHHMLT...',
          '...THHMMMMLLT...',
          '...THMMTTMMMT...',
          '...THMT..TMLT...',
          '...TMMT..TMLT...',
          '...TMMT..TLLT...',
          '...TMLT..TLLT...',
          '...TMLT..TLLT...',
          '...TLLT..TLLT...',
          '...TLLT..TLLT...',
          '...TTTT..TTTT...',
          '................',
          '................',
        ]);
      } else {
        drawGrid([
          '................',
          '................',
          '................',
          '................',
          '................',
          '...TTTT..TTTT...',
          '...THMT..THMT...',
          '...THMT..TMMT...',
          '...TMMT..TMLT...',
          '..THMMT..TMLLT..',
          '.THSSMT..THMLLT.',
          '.THMMLT..TMMLLT.',
          '.TLLLLT..TLLLLT.',
          '.TTTTTT..TTTTTT.',
          '................',
          '................',
        ]);
      }
      break;
    }
    case BlockId.Leather: {
      const rows = [
        '................',
        '................',
        '...TTT....TTT...',
        '..THHHTTTTHMTT..',
        '..THSHHHHHMMMT..',
        '...THHMMMMMMLT..',
        '...THMMMMMMLLT..',
        '...THHMMMMMMLT..',
        '...TMMMMMMLLLT..',
        '..THMMMMMMLLLT..',
        '..THMMLLLLLLLT..',
        '..TLLLTTTTLLLT..',
        '...TTT....TTT...',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'S') px(x, y, '#dfaa77');
          else if (ch === 'H') px(x, y, '#be7e49');
          else if (ch === 'M') px(x, y, '#96592b');
          else if (ch === 'L') px(x, y, '#6b3b19');
          else if (ch === 'T') px(x, y, '#42220d');
        }
      }
      break;
    }
    case BlockId.RawBeef:
    case BlockId.CookedBeef: {
      const cooked = id === BlockId.CookedBeef;
      const rows = [
        '................',
        '................',
        '................',
        '.....TTTTTT.....',
        '...TTHHMMMMTT...',
        '..THHSSMMMMMLT..',
        '..THSMMMSSMMLLT.',
        '..TMMMMSSMMLLLT.',
        '..TMMMMMMMLLLLT.',
        '...TMMMMLLLLLT..',
        '....TLLLLLLLT...',
        '.....TTTTTTT....',
        '................',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'S') px(x, y, cooked ? '#d6a472' : '#fce3dc');
          else if (ch === 'H') px(x, y, cooked ? '#a65c32' : '#e05046');
          else if (ch === 'M') px(x, y, cooked ? '#7d3f1d' : '#b82924');
          else if (ch === 'L') px(x, y, cooked ? '#542610' : '#851815');
          else if (ch === 'T') px(x, y, cooked ? '#361708' : '#570e0c');
        }
      }
      break;
    }
    case BlockId.RottenFlesh: {
      const rows = [
        '................',
        '................',
        '....TTTTTT......',
        '...THHMMMMTT....',
        '..THHGMMMMMLT...',
        '..TMMGGMMMLLLT..',
        '..TMMGMMMMMLLT..',
        '...TMMMMGGMLLT..',
        '...TMMMGGMLLLT..',
        '....TMMMLLLLT...',
        '.....TMLLLLT....',
        '......TTTTT.....',
        '................',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'G') px(x, y, '#73913b');
          else if (ch === 'H') px(x, y, '#a8653c');
          else if (ch === 'M') px(x, y, '#7d4628');
          else if (ch === 'L') px(x, y, '#522c18');
          else if (ch === 'T') px(x, y, '#301b0e');
        }
      }
      break;
    }
    case BlockId.Bone: {
      const rows = [
        '................',
        '................',
        '..........TTT...',
        '.........THSHT..',
        '........THSSHTT.',
        '.........TMMHHT.',
        '........THHMLT..',
        '.......THHMLT...',
        '......THHMLT....',
        '.....THHMLT.....',
        '...TTHHMLT......',
        '..THSHMLT.......',
        '..THSMLT........',
        '...TTTT.........',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'S') px(x, y, '#ffffff');
          else if (ch === 'H') px(x, y, '#efeadd');
          else if (ch === 'M') px(x, y, '#ccc5b4');
          else if (ch === 'L') px(x, y, '#968f80');
          else if (ch === 'T') px(x, y, '#524e45');
        }
      }
      break;
    }
    case BlockId.Gunpowder: {
      const rows = [
        '................',
        '................',
        '................',
        '................',
        '......TTTT......',
        '.....THMSHT.....',
        '....THMMMMMT....',
        '...THSMMMLLMT...',
        '..THMMMSMMLLLT..',
        '..TMMMLMMLLMLT..',
        '..TMLMLLLMLLLT..',
        '...TLLLLLLLLT...',
        '....TTTTTTTT....',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'S') px(x, y, '#c7ccd4');
          else if (ch === 'H') px(x, y, '#8f959e');
          else if (ch === 'M') px(x, y, '#636870');
          else if (ch === 'L') px(x, y, '#3c4046');
          else if (ch === 'T') px(x, y, '#1f2124');
        }
      }
      break;
    }
    case BlockId.WoodHoe:
    case BlockId.StoneHoe:
    case BlockId.IronHoe: {
      const [hi, mid, lo] =
        id === BlockId.WoodHoe
          ? ['#d4a46a', '#a87842', '#6b4720']
          : id === BlockId.StoneHoe
            ? ['#b8bcc2', '#868b91', '#54585e']
            : ['#ffffff', '#cfd6de', '#7c858f'];
      // Diagonal stick handle
      for (let i = 3; i <= 11; i++) {
        px(i, 15 - i, i % 2 === 0 ? '#7a5228' : '#a87742');
      }
      // Curved hoe blade at top-right
      px(8, 3, hi);
      px(9, 3, hi);
      px(10, 3, mid);
      px(11, 3, mid);
      px(12, 4, lo);
      px(12, 5, lo);
      px(11, 4, hi);
      break;
    }
    case BlockId.IronAxe:
    case BlockId.DiamondAxe: {
      const [hi, mid, lo] =
        id === BlockId.IronAxe
          ? ['#ffffff', '#cfd6de', '#757e87']
          : ['#b5ffff', '#3fe0e8', '#15828c'];
      for (let i = 3; i <= 11; i++) {
        px(i, 15 - i, i % 2 === 0 ? '#7a5228' : '#a87742');
      }
      for (let y = 2; y <= 6; y++) {
        for (let x = 8; x <= 13; x++) {
          if (x + y >= 11 && x + y <= 17) {
            px(x, y, y <= 3 ? hi : x >= 12 ? lo : mid);
          }
        }
      }
      break;
    }
    case BlockId.IronShovel:
    case BlockId.DiamondShovel: {
      const [hi, mid, lo] =
        id === BlockId.IronShovel
          ? ['#ffffff', '#cfd6de', '#757e87']
          : ['#b5ffff', '#3fe0e8', '#15828c'];
      for (let i = 3; i <= 10; i++) {
        px(i, 15 - i, i % 2 === 0 ? '#7a5228' : '#a87742');
      }
      for (let y = 2; y <= 6; y++) {
        for (let x = 10; x <= 14; x++) {
          if (Math.abs(x - 12) + Math.abs(y - 4) <= 2) {
            px(x, y, y <= 3 ? hi : x >= 13 ? lo : mid);
          }
        }
      }
      break;
    }
    case BlockId.Shield: {
      const rows = [
        '................',
        '...TTTTTTTTTT...',
        '..THSSSSSSSSHT..',
        '..THMWWWWWWMHT..',
        '..THMWWWWWWMHT..',
        '..THMWWSSWWMHT..',
        '..THMWWWWWWMHT..',
        '..THMWWWWWWMHT..',
        '...THMWWWWMHT...',
        '...THMWWWWMHT...',
        '....THMWWMHT....',
        '.....THMMHT.....',
        '......THHT......',
        '.......TT.......',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'S') px(x, y, '#eef2f6');
          else if (ch === 'H') px(x, y, '#b0b8c2');
          else if (ch === 'M') px(x, y, '#6d757e');
          else if (ch === 'W') px(x, y, (x + y) % 2 === 0 ? '#b88549' : '#966934');
          else if (ch === 'T') px(x, y, '#3b2410');
        }
      }
      break;
    }
    case BlockId.FishingRod: {
      for (let i = 3; i <= 11; i++) {
        px(i, 15 - i, i % 2 === 0 ? '#7a5228' : '#ad7d46');
      }
      // Fishing line & bobber
      for (let y = 5; y <= 11; y++) px(12, y, '#dfe6ed');
      px(12, 11, '#ef4444');
      px(12, 12, '#ffffff');
      px(11, 12, '#cbd5e1');
      break;
    }
    case BlockId.WheatSeeds: {
      const coords: Array<[number, number, string]> = [
        [5, 9, '#76b538'], [6, 8, '#a1de54'], [6, 10, '#4f8522'],
        [9, 6, '#76b538'], [10, 5, '#a1de54'], [10, 7, '#4f8522'],
        [8, 11, '#85c441'], [9, 10, '#b5eb67'], [9, 12, '#538a24'],
        [11, 9, '#76b538'], [12, 8, '#a1de54'],
      ];
      for (const [x, y, c] of coords) px(x, y, c);
      break;
    }
    case BlockId.Wheat: {
      for (let i = 3; i <= 12; i++) {
        px(i, 15 - i, '#c4982b');
        px(i, 14 - i, '#f0cc54');
        if (i >= 7) {
          px(i - 1, 14 - i, '#ffe680');
          px(i + 1, 15 - i, '#b08220');
        }
      }
      // Twine tie
      px(6, 10, '#854d27');
      px(7, 9, '#854d27');
      break;
    }
    case BlockId.Bread: {
      const rows = [
        '................',
        '................',
        '................',
        '................',
        '.....TTTTTT.....',
        '...TTHSSSSHTT...',
        '..THSHHHHHMMMT..',
        '..THHMLHMLMMMLT.',
        '..TMMMMMMMMLLLT.',
        '..TLLLLLLLLLLT..',
        '...TTTTTTTTTT...',
        '................',
        '................',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'S') px(x, y, '#fae29c');
          else if (ch === 'H') px(x, y, '#e0ac4c');
          else if (ch === 'M') px(x, y, '#ba7c2c');
          else if (ch === 'L') px(x, y, '#7d4d18');
          else if (ch === 'T') px(x, y, '#4a2b0b');
        }
      }
      break;
    }
    case BlockId.RawFish:
    case BlockId.CookedFish: {
      const cooked = id === BlockId.CookedFish;
      const rows = [
        '................',
        '................',
        '................',
        '.........TTTT...',
        '.......TTHHHHT..',
        '......THSSHHMLT.',
        '..TT.THHHMMMLMT.',
        '..THTTHMMMMLLT..',
        '..TMMTMMMMLLT...',
        '..TT..TLLLLT....',
        '.......TTTT.....',
        '................',
        '................',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'S') px(x, y, cooked ? '#f7d5a1' : '#d2f5f2');
          else if (ch === 'H') px(x, y, cooked ? '#d69754' : '#7ac2bc');
          else if (ch === 'M') px(x, y, cooked ? '#a66830' : '#4d9691');
          else if (ch === 'L') px(x, y, cooked ? '#6b3e18' : '#2d6360');
          else if (ch === 'T') px(x, y, cooked ? '#3d220c' : '#1b3d3b');
        }
      }
      px(11, 5, '#111827');
      break;
    }
    case BlockId.RawChicken:
    case BlockId.CookedChicken: {
      const cooked = id === BlockId.CookedChicken;
      const rows = [
        '................',
        '................',
        '................',
        '.....TTTTTT.....',
        '....THHSSHHT....',
        '...THHMMMMMLT...',
        '...TMMMMMMLLT...',
        '....TMMMMLLT....',
        '....TTTLLLLT....',
        '...TBBTTTTT.....',
        '..TBBT..........',
        '...TT...........',
        '................',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'S') px(x, y, cooked ? '#f0ba73' : '#fce4de');
          else if (ch === 'H') px(x, y, cooked ? '#cc8139' : '#ebb8ad');
          else if (ch === 'M') px(x, y, cooked ? '#a35d22' : '#d49487');
          else if (ch === 'L') px(x, y, cooked ? '#6e3a12' : '#a86c60');
          else if (ch === 'B') px(x, y, '#f5f2e8');
          else if (ch === 'T') px(x, y, cooked ? '#3d1e08' : '#6b3d34');
        }
      }
      break;
    }
    case BlockId.Feather: {
      for (let i = 3; i <= 12; i++) {
        px(i, 15 - i, '#d4d8de');
        if (i >= 5) {
          px(i - 1, 14 - i, '#ffffff');
          px(i, 14 - i, '#f1f5f9');
          px(i + 1, 15 - i, '#e2e8f0');
        }
      }
      break;
    }
    case BlockId.SpiderString: {
      const pts: Array<[number, number]> = [
        [4, 12], [5, 11], [6, 10], [6, 9], [7, 8], [8, 8], [9, 7], [10, 6], [10, 5], [11, 4], [12, 4],
      ];
      for (const [x, y] of pts) {
        px(x, y, '#f8fafc');
        px(x, y + 1, '#94a3b8');
      }
      break;
    }
    case BlockId.BucketEmpty:
    case BlockId.WaterBucket:
    case BlockId.LavaBucket: {
      const fillCol =
        id === BlockId.WaterBucket
          ? '#3887e8'
          : id === BlockId.LavaBucket
            ? '#ff6b14'
            : '#475569';
      const fillHi =
        id === BlockId.WaterBucket
          ? '#7cc4ff'
          : id === BlockId.LavaBucket
            ? '#ffe052'
            : '#64748b';
      const rows = [
        '................',
        '................',
        '.....TTTTTT.....',
        '...TTHSSSSHTT...',
        '..THFFFFFFFFHT..',
        '..THFFGGGGFFHT..',
        '..TTHHHHHHHHTT..',
        '...THSSMMMMHT...',
        '...THHMMMMMLT...',
        '...THMMMMMLLT...',
        '....TMMMMLLT....',
        '....TMLLLLLT....',
        '.....TLLLLT.....',
        '......TTTT......',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'S') px(x, y, '#ffffff');
          else if (ch === 'H') px(x, y, '#d5dde6');
          else if (ch === 'M') px(x, y, '#99a3ad');
          else if (ch === 'L') px(x, y, '#636d78');
          else if (ch === 'F') px(x, y, fillCol);
          else if (ch === 'G') px(x, y, fillHi);
          else if (ch === 'T') px(x, y, '#333a42');
        }
      }
      break;
    }
    case BlockId.PotionHealing:
    case BlockId.PotionSwiftness:
    case BlockId.PotionRegen:
    case BlockId.PotionFireRes: {
      const [liqHi, liqMid, liqLo] =
        id === BlockId.PotionHealing
          ? ['#ff8fa3', '#f43f5e', '#9f1239']
          : id === BlockId.PotionSwiftness
            ? ['#bae6fd', '#38bdf8', '#0369a1']
            : id === BlockId.PotionRegen
              ? ['#fbcfe8', '#ec4899', '#9d174d']
              : ['#fed7aa', '#f97316', '#9a3412'];
      const rows = [
        '................',
        '......CCCC......',
        '......CCCC......',
        '.....TTTTTT.....',
        '......TGGT......',
        '.....TGGGGT.....',
        '....TGHHHHGT....',
        '...TGHHMMMLGT...',
        '...TGHMMMMLLT...',
        '...TGMMMMMLLT...',
        '...TGMMMMLLLT...',
        '....TGLLLLGT....',
        '.....TTTTTT.....',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'C') px(x, y, '#9c6838');
          else if (ch === 'G') px(x, y, '#d8ecfa');
          else if (ch === 'H') px(x, y, liqHi);
          else if (ch === 'M') px(x, y, liqMid);
          else if (ch === 'L') px(x, y, liqLo);
          else if (ch === 'T') px(x, y, '#3b4a5e');
        }
      }
      break;
    }
    case BlockId.Emerald: {
      const rows = [
        '................',
        '......TTTT......',
        '.....THSSHT.....',
        '....THHSSMMT....',
        '...THHMMMMMLT...',
        '...THHMMMMMLT...',
        '...THMMMMMLLT...',
        '...THMMMMMLLT...',
        '...TMMMMMMLLT...',
        '...TMMMMMLLLT...',
        '....TMMMLLLT....',
        '.....TLLLLT.....',
        '......TTTT......',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'S') px(x, y, '#d1ffe6');
          else if (ch === 'H') px(x, y, '#4ef292');
          else if (ch === 'M') px(x, y, '#17c762');
          else if (ch === 'L') px(x, y, '#0d823e');
          else if (ch === 'T') px(x, y, '#064721');
        }
      }
      break;
    }
    case BlockId.Quartz: {
      for (let y = 4; y <= 11; y++) {
        for (let x = 3; x <= 12; x++) {
          const d = Math.abs(x - 7.5) * 0.8 + Math.abs(y - 7.5);
          if (d < 4.4) {
            px(x, y, d > 3.6 ? '#8c8376' : y < 7 ? '#ffffff' : y < 9 ? '#ede6d8' : '#cfc5b4');
          }
        }
      }
      break;
    }
    case BlockId.FlintAndSteel: {
      // Curved steel striker + dark flint chip + bright orange spark
      const steel: Array<[number, number, string]> = [
        [8, 3, '#cbd5e1'], [9, 3, '#f8fafc'], [10, 4, '#ffffff'], [11, 5, '#e2e8f0'],
        [11, 6, '#94a3b8'], [11, 7, '#64748b'], [10, 8, '#94a3b8'], [9, 9, '#cbd5e1'],
        [8, 9, '#64748b'], [7, 4, '#64748b'], [7, 5, '#94a3b8'],
      ];
      for (const [x, y, c] of steel) px(x, y, c);
      // Dark flint shard
      for (let y = 8; y <= 12; y++) {
        for (let x = 3; x <= 7; x++) {
          if (x + y >= 12 && x + y <= 18) {
            px(x, y, y === 8 ? '#64748b' : y <= 10 ? '#334155' : '#1e293b');
          }
        }
      }
      // Hot ignition sparks
      px(6, 6, '#fb923c');
      px(7, 7, '#fef08a');
      px(5, 7, '#f97316');
      break;
    }
    case BlockId.EnderPearl: {
      for (let y = 3; y <= 12; y++) {
        for (let x = 3; x <= 12; x++) {
          const d = Math.hypot(x - 7.5, y - 7.5);
          if (d < 4.8) {
            const col =
              d > 4.0
                ? '#042f2e'
                : d < 1.9
                  ? '#5eead4'
                  : x < 7 && y < 7
                    ? '#2dd4bf'
                    : '#0f766e';
            px(x, y, col);
          }
        }
      }
      px(6, 5, '#ccfbf1');
      break;
    }
    case BlockId.GoldenApple: {
      px(8, 2, '#5a3a1b');
      px(8, 3, '#784e26');
      px(9, 3, '#4c9430');
      px(10, 4, '#6ec248');
      for (let y = 5; y <= 13; y++) {
        for (let x = 4; x <= 12; x++) {
          const d = Math.hypot((x - 8) * 0.95, y - 8.8);
          if (d < 4.2) {
            const col =
              d > 3.5
                ? '#92400e'
                : x <= 6 && y <= 7
                  ? '#fef9c3'
                  : x <= 7 && y <= 8
                    ? '#fde047'
                    : '#eab308';
            px(x, y, col);
          }
        }
      }
      break;
    }
    case BlockId.BlazeRod: {
      for (let i = 3; i <= 12; i++) {
        px(i, 15 - i, i >= 9 ? '#fef08a' : '#f59e0b');
        px(i - 1, 15 - i, '#ea580c');
        px(i, 14 - i, '#fde047');
      }
      px(12, 3, '#ffffff');
      break;
    }
    case BlockId.Boat: {
      const rows = [
        '................',
        '................',
        '................',
        '................',
        '................',
        '..TT........TT..',
        '..THHTTTTTTHHT..',
        '..THMMMMMMMMHT..',
        '..THMLLLLLLMHT..',
        '...THMMMMMMHT...',
        '....TLLLLLLT....',
        '.....TTTTTT.....',
        '................',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'H') px(x, y, '#d4a66a');
          else if (ch === 'M') px(x, y, '#a87942');
          else if (ch === 'L') px(x, y, '#7a5226');
          else if (ch === 'T') px(x, y, '#4a2e12');
        }
      }
      break;
    }
    case BlockId.NetherStar: {
      for (let i = 2; i <= 13; i++) {
        px(7, i, i > 4 && i < 11 ? '#ffffff' : '#c4b5fd');
        px(8, i, i > 4 && i < 11 ? '#ffffff' : '#a78bfa');
        px(i, 7, i > 4 && i < 11 ? '#ffffff' : '#c4b5fd');
        px(i, 8, i > 4 && i < 11 ? '#ffffff' : '#a78bfa');
      }
      for (let d = -3; d <= 3; d++) {
        px(7 + d, 7 + d, '#ede9fe');
        px(8 - d, 7 + d, '#ede9fe');
      }
      px(7, 7, '#ffffff');
      px(8, 8, '#ffffff');
      break;
    }
    case BlockId.Minecart: {
      const rows = [
        '................',
        '................',
        '................',
        '................',
        '..TTTTTTTTTTTT..',
        '..THHHHHHHHHHT..',
        '..THMDDDDDDMHT..',
        '..THMDDDDDDMHT..',
        '..THMMMMMMMMHT..',
        '...THLLLLLLHT...',
        '....TTTTTTTT....',
        '....TT....TT....',
        '................',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'H') px(x, y, '#e2e8f0');
          else if (ch === 'M') px(x, y, '#94a3b8');
          else if (ch === 'L') px(x, y, '#64748b');
          else if (ch === 'D') px(x, y, '#334155');
          else if (ch === 'T') px(x, y, '#1e293b');
        }
      }
      break;
    }
    case BlockId.Spyglass: {
      // Diagonal polished copper & amethyst-lens brass spyglass
      for (let i = 3; i <= 12; i++) {
        const x = i;
        const y = 15 - i;
        const isLens = i >= 11;
        const isRing = i === 6 || i === 9;
        px(x, y, isLens ? '#a855f7' : isRing ? '#facc15' : '#d97706');
        px(x - 1, y, isLens ? '#d8b4fe' : isRing ? '#fef08a' : '#f59e0b');
        px(x, y + 1, isLens ? '#6b21a8' : isRing ? '#ca8a04' : '#92400e');
      }
      px(12, 3, '#f3e8ff');
      break;
    }
    case BlockId.Saddle: {
      const rows = [
        '................',
        '................',
        '................',
        '....TTTTTTTT....',
        '...THHHHHHHHT...',
        '..THHMMMMMMHHT..',
        '..THMMMMMMMMHT..',
        '..TMMLLLLLLMMT..',
        '...TMLL..LLMT...',
        '...TML....LMT...',
        '...TII....IIT...',
        '...TII....IIT...',
        '....TT....TT....',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'H') px(x, y, '#b45309');
          else if (ch === 'M') px(x, y, '#92400e');
          else if (ch === 'L') px(x, y, '#78350f');
          else if (ch === 'I') px(x, y, '#cbd5e1');
          else if (ch === 'T') px(x, y, '#451a03');
        }
      }
      break;
    }
    case BlockId.DiscCat:
    case BlockId.DiscStal:
    case BlockId.DiscPigstep: {
      const [lblHi, lblLo] =
        id === BlockId.DiscCat
          ? ['#4ade80', '#16a34a']
          : id === BlockId.DiscStal
            ? ['#e2e8f0', '#94a3b8']
            : ['#fbbf24', '#dc2626'];
      for (let y = 3; y <= 12; y++) {
        for (let x = 2; x <= 13; x++) {
          const d = Math.hypot((x - 7.5) * 0.85, (y - 7.5) * 1.15);
          if (d <= 5.1) {
            if (d <= 1.2) px(x, y, '#0f172a');
            else if (d <= 2.3) px(x, y, y < 8 ? lblHi : lblLo);
            else if (d > 4.4) px(x, y, '#090d14');
            else px(x, y, (x + y) % 3 === 0 ? '#334155' : '#1e293b');
          }
        }
      }
      break;
    }
    case BlockId.Slimeball: {
      for (let y = 3; y <= 12; y++) {
        for (let x = 3; x <= 12; x++) {
          const d = Math.hypot(x - 7.5, y - 7.5);
          if (d <= 4.6) {
            if (d > 3.7) px(x, y, '#15803d');
            else if (x < 7 && y < 7 && d > 1.3 && d < 3.1) px(x, y, '#dcfce7');
            else if (d < 2.2) px(x, y, '#86efac');
            else px(x, y, '#4ade80');
          }
        }
      }
      break;
    }
    case BlockId.EyeOfEnder: {
      // Radiant emerald-teal Eye of Ender with vertical obsidian slit pupil!
      for (let y = 2; y <= 13; y++) {
        for (let x = 2; x <= 13; x++) {
          const d = Math.hypot(x - 7.5, y - 7.5);
          if (d <= 5.4) {
            if (d > 4.5) px(x, y, '#064e3b');
            else if (Math.abs(x - 7.5) <= 1.0 && Math.abs(y - 7.5) <= 3.1) px(x, y, '#09090b');
            else if (x < 7 && y < 7 && d > 1.8 && d < 3.4) px(x, y, '#ecfdf5');
            else if (d < 3.0) px(x, y, '#6ee7b7');
            else px(x, y, '#10b981');
          }
        }
      }
      break;
    }
    case BlockId.Elytra: {
      // Iconic Minecraft twin folded silver-lavender Elytra glider wings
      const rows = [
        '................',
        '....KK....KK....',
        '...KHHK..KHHK...',
        '..KHLLHKKHLLHK..',
        '..KLLLLKKLLLLK..',
        '.KLLMMLLLLMMLK..',
        '.KLMMMMKKMMMMLK.',
        '.KLMMMDKKDMMMLK.',
        '.KMMMDDKKDDMMMK.',
        '.KMMDDK..KDDMMK.',
        '..KDDDK..KDDDK..',
        '..KDDK....KDDK..',
        '...KK......KK...',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'K') px(x, y, '#272736');
          else if (ch === 'H') px(x, y, '#e2e8f0');
          else if (ch === 'L') px(x, y, '#cbd5e1');
          else if (ch === 'M') px(x, y, '#94a3b8');
          else if (ch === 'D') px(x, y, '#64748b');
        }
      }
      break;
    }
    case BlockId.FireworkRocket: {
      // Red & white striped Firework Rocket with golden spark tip!
      const rows = [
        '................',
        '..........YY....',
        '.........YRR....',
        '........RRWR....',
        '.......RRWWR....',
        '......RWWRR.....',
        '.....RWWWR......',
        '....RRWRR.......',
        '...RRWWR........',
        '...RWRR.........',
        '..KRR...........',
        '.K.K............',
        'K...............',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'R') px(x, y, '#e11d48');
          else if (ch === 'W') px(x, y, '#f8fafc');
          else if (ch === 'Y') px(x, y, '#facc15');
          else if (ch === 'K') px(x, y, '#92400e');
        }
      }
      break;
    }
    // --- Expansions 1-5: 2D Item Icons (226..242) ---
    case BlockId.AmethystShard: {
      for (let i = 0; i < 9; i++) {
        px(5 + Math.floor(i * 0.7), 12 - i, i > 5 ? '#f3e8ff' : '#c084fc');
        px(6 + Math.floor(i * 0.7), 12 - i, i > 6 ? '#e9d5ff' : '#9333ea');
        px(7 + Math.floor(i * 0.7), 12 - i, '#6b21a8');
      }
      break;
    }
    case BlockId.Trident: {
      for (let i = 2; i <= 11; i++) {
        px(i, 15 - i, i % 2 === 0 ? '#0d9488' : '#2dd4bf');
      }
      // Three gleaming aquamarine prongs at top-right
      px(10, 3, '#99f6e4'); px(11, 2, '#ccfbf1');
      px(12, 3, '#5eead4'); px(13, 2, '#ffffff');
      px(13, 5, '#5eead4'); px(14, 4, '#ccfbf1');
      px(11, 4, '#14b8a6'); px(12, 5, '#14b8a6');
      break;
    }
    case BlockId.HeartOfTheSea: {
      for (let y = 3; y <= 12; y++) {
        for (let x = 3; x <= 12; x++) {
          const d = Math.hypot(x - 7.5, y - 7.5);
          if (d <= 4.7) {
            px(x, y, d < 1.8 ? '#f0f9ff' : d < 3.2 ? '#38bdf8' : '#0369a1');
          }
        }
      }
      break;
    }
    case BlockId.NetheriteScrap: {
      for (let y = 4; y <= 12; y++) {
        for (let x = 3; x <= 12; x++) {
          if (Math.abs(x - 7.5) + Math.abs(y - 8) <= 5.5) {
            px(x, y, y < 7 ? '#8d6e63' : y > 10 ? '#3e2723' : '#5d4037');
          }
        }
      }
      break;
    }
    case BlockId.NetheriteIngot: {
      for (let y = 5; y <= 11; y++) {
        for (let x = 2; x <= 13; x++) {
          if ((y === 5 || y === 11) && (x < 4 || x > 11)) continue;
          px(x, y, y <= 6 ? '#78717c' : y >= 10 ? '#272329' : '#4a434d');
        }
      }
      px(5, 6, '#a8a2ad'); px(6, 6, '#a8a2ad');
      break;
    }
    case BlockId.NetheritePickaxe: {
      for (let i = 3; i <= 11; i++) px(i, 15 - i, i % 2 === 0 ? '#5c3c1e' : '#85582e');
      for (let x = 6; x <= 12; x++) px(x, 3, x < 9 ? '#8b8391' : '#524b57');
      for (let y = 4; y <= 9; y++) px(12, y, y < 7 ? '#524b57' : '#2e2933');
      px(11, 4, '#6b6370');
      break;
    }
    case BlockId.NetheriteSword: {
      for (let i = 3; i <= 5; i++) px(i, 15 - i, '#6d4c2c');
      px(5, 9, '#a16207'); px(6, 10, '#a16207'); px(7, 11, '#a16207');
      for (let i = 6; i <= 13; i++) {
        px(i, 15 - i, '#6e6573');
        px(i - 1, 15 - i, '#9c92a3');
        px(i, 16 - i, '#2f2a33');
      }
      break;
    }
    case BlockId.NetheriteAxe: {
      for (let i = 3; i <= 11; i++) px(i, 15 - i, i % 2 === 0 ? '#5c3c1e' : '#85582e');
      for (let y = 2; y <= 6; y++) {
        for (let x = 8; x <= 13; x++) {
          if (x + y >= 11 && x + y <= 17) px(x, y, y <= 3 ? '#9c92a3' : x >= 12 ? '#2f2a33' : '#524b57');
        }
      }
      break;
    }
    case BlockId.NetheriteShovel: {
      for (let i = 3; i <= 10; i++) px(i, 15 - i, i % 2 === 0 ? '#5c3c1e' : '#85582e');
      for (let y = 2; y <= 6; y++) {
        for (let x = 10; x <= 14; x++) {
          if (Math.abs(x - 12) + Math.abs(y - 4) <= 2) px(x, y, y <= 3 ? '#9c92a3' : x >= 13 ? '#2f2a33' : '#524b57');
        }
      }
      break;
    }
    case BlockId.NetheriteHelmet: {
      for (let y = 3; y <= 11; y++) {
        for (let x = 3; x <= 12; x++) {
          if (y >= 8 && x >= 5 && x <= 10) continue;
          px(x, y, y <= 4 ? '#8a8291' : y >= 10 ? '#2b262e' : '#4f4854');
        }
      }
      break;
    }
    case BlockId.NetheriteChestplate: {
      for (let y = 2; y <= 13; y++) {
        for (let x = 2; x <= 13; x++) {
          if (y <= 4 && x >= 6 && x <= 9) continue;
          if (y >= 7 && (x <= 3 || x >= 12)) continue;
          px(x, y, y <= 4 ? '#8a8291' : y >= 11 ? '#2b262e' : '#4f4854');
        }
      }
      break;
    }
    case BlockId.NetheriteLeggings: {
      for (let y = 2; y <= 13; y++) {
        for (let x = 4; x <= 11; x++) {
          if (y >= 6 && x >= 7 && x <= 8) continue;
          px(x, y, y <= 4 ? '#8a8291' : y >= 11 ? '#2b262e' : '#4f4854');
        }
      }
      break;
    }
    case BlockId.NetheriteBoots: {
      for (let y = 6; y <= 13; y++) {
        for (const bx of [3, 9]) {
          for (let dx = 0; dx < 4; dx++) {
            px(bx + dx, y, y <= 7 ? '#8a8291' : y >= 12 ? '#2b262e' : '#4f4854');
          }
        }
      }
      break;
    }
    case BlockId.Crossbow: {
      for (let i = 3; i <= 12; i++) px(i, 15 - i, '#7c522b');
      for (let d = -3; d <= 3; d++) {
        px(9 + d, 6 + d, '#64748b');
        px(8 + d, 7 + d, '#cbd5e1');
      }
      px(12, 3, '#e2e8f0');
      break;
    }
    case BlockId.TotemOfUndying: {
      const rows = [
        '................',
        '.....YYYYYY.....',
        '....YHHHHHHY....',
        '....YHGGHGHY....',
        '....YHHHHHHY....',
        '..YYYHMMMMHYYY..',
        '.YHHHMMMMMMHHHY.',
        '..YYYMMMMMMYYY..',
        '....YMMMMMMY....',
        '....YMMLLMMY....',
        '.....YMLLMY.....',
        '.....YLLLLy.....',
        '......YYYY......',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'H') px(x, y, '#fef08a');
          else if (ch === 'Y') px(x, y, '#ca8a04');
          else if (ch === 'M') px(x, y, '#facc15');
          else if (ch === 'L' || ch === 'y') px(x, y, '#a16207');
          else if (ch === 'G') px(x, y, '#10b981');
        }
      }
      break;
    }
    case BlockId.OminousBanner: {
      for (let y = 2; y <= 14; y++) px(7, y, '#7c522b');
      for (let y = 2; y <= 11; y++) {
        for (let x = 5; x <= 10; x++) {
          const isEye = y === 5 && (x === 6 || x === 9);
          px(x, y, isEye ? '#38bdf8' : y % 3 === 0 ? '#1e293b' : '#64748b');
        }
      }
      break;
    }
    case BlockId.SculkEchoShard: {
      for (let i = 0; i < 9; i++) {
        px(5 + Math.floor(i * 0.7), 12 - i, i > 5 ? '#99f6e4' : '#14b8a6');
        px(6 + Math.floor(i * 0.7), 12 - i, '#0f766e');
        px(7 + Math.floor(i * 0.7), 12 - i, '#042f2e');
      }
      break;
    }
    default:
      px(7, 7, '#ffffff');
  }
}
