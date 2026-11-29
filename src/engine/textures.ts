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

/**
 * Authentic 16×16 Minecraft pixel-art raster helpers targeting 32×32 atlas slots
 * (each classic Minecraft texel maps cleanly to a razor-sharp 2×2 pixel block).
 */
function px16(
  api: TileCanvasApi,
  x: number,
  y: number,
  color: string,
  height?: number,
  rough?: number,
  metal?: number,
): void {
  if (x < 0 || x >= 16 || y < 0 || y >= 16) return;
  api.rect(x * 2, y * 2, 2, 2, color, height, rough, metal);
}

function rect16(
  api: TileCanvasApi,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  height?: number,
  rough?: number,
  metal?: number,
): void {
  api.rect(x * 2, y * 2, w * 2, h * 2, color, height, rough, metal);
}

function emit16(api: TileCanvasApi, x: number, y: number, color: string): void {
  if (x < 0 || x >= 16 || y < 0 || y >= 16) return;
  api.emitRect(x * 2, y * 2, 2, 2, color);
}

function emitRect16(api: TileCanvasApi, x: number, y: number, w: number, h: number, color: string): void {
  api.emitRect(x * 2, y * 2, w * 2, h * 2, color);
}

function clearRect16(api: TileCanvasApi, x: number, y: number, w: number, h: number): void {
  api.clearRect(x * 2, y * 2, w * 2, h * 2);
}

function fillNoise16(
  api: TileCanvasApi,
  palette: readonly string[],
  seed: number,
  heightBase = 128,
  heightSpread = 10,
  rough?: number,
  metal?: number,
): void {
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const n = api.rnd(x, y, seed);
      const idx = Math.min(palette.length - 1, Math.floor(n * palette.length));
      const h = clampByte(heightBase + (n - 0.5) * heightSpread * 2);
      px16(api, x, y, palette[idx], h, rough, metal);
    }
  }
}

function drawGrid16(
  api: TileCanvasApi,
  rows: readonly string[],
  palette: Record<string, string>,
  heightBase = 138,
  rough?: number,
  emitPalette?: Record<string, string>,
): void {
  for (let y = 0; y < 16; y++) {
    const row = rows[y] ?? '';
    for (let x = 0; x < 16; x++) {
      const ch = row[x];
      if (!ch || ch === '.' || ch === ' ') continue;
      const col = palette[ch];
      if (!col) continue;
      px16(api, x, y, col, heightBase, rough);
      const em = emitPalette?.[ch];
      if (em) emit16(api, x, y, em);
    }
  }
}

function paintStoneBase(api: TileCanvasApi, seed: number): void {
  // Classic horizontal-mottled 16x16 vanilla Minecraft stone strata
  const grays = ['#7d7d7d', '#757575', '#878787', '#6e6e6e', '#8f8f8f'];
  const heights = [128, 122, 134, 116, 138];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const streak = api.rnd(x >> 1, y, seed);
      const fine = api.rnd(x, y, seed + 9);
      const v = streak * 0.65 + fine * 0.35;
      const idx = Math.min(grays.length - 1, Math.floor(v * grays.length));
      px16(api, x, y, grays[idx], heights[idx]);
    }
  }
}

function paintOreTile(
  api: TileCanvasApi,
  darkHex: string,
  midHex: string,
  brightHex: string,
  _specHex: string,
  crystalRough: number,
  seed: number,
  emissiveHex?: string,
): void {
  paintStoneBase(api, 40);
  // Classic 16x16 clustered Minecraft ore veins
  const clusterSeeds: Array<[number, number]> = [
    [3, 3],
    [11, 2],
    [7, 7],
    [2, 11],
    [12, 11],
    [6, 13],
  ];
  const metal = crystalRough < 0.36 ? 0.52 : 0.14;
  for (let i = 0; i < clusterSeeds.length; i++) {
    const [cx, cy] = clusterSeeds[i];
    const jx = Math.floor(api.rnd(i, 0, seed) * 3) - 1;
    const jy = Math.floor(api.rnd(0, i, seed) * 3) - 1;
    const ox = Math.max(1, Math.min(13, cx + jx));
    const oy = Math.max(1, Math.min(13, cy + jy));
    px16(api, ox, oy, brightHex, 152, Math.max(0.16, crystalRough - 0.08), metal);
    px16(api, ox + 1, oy, midHex, 146, crystalRough, metal);
    px16(api, ox, oy + 1, midHex, 144, crystalRough, metal);
    if (emissiveHex) {
      emit16(api, ox, oy, emissiveHex);
    }
    if (api.rnd(ox, oy, seed + 3) > 0.35) {
      px16(api, ox + 1, oy + 1, darkHex, 132, crystalRough + 0.08, metal * 0.6);
    }
    if (api.rnd(ox, oy, seed + 7) > 0.5) {
      px16(api, ox - 1, oy + 1, darkHex, 130, crystalRough + 0.08, metal * 0.6);
    }
  }
}

function paintOakPlanks(api: TileCanvasApi, seed: number): void {
  // Authentic 16x16 4-board vanilla Minecraft oak planks (warm natural honey-oak, gentle seams)
  const palette = {
    base: '#b38c56',
    light: '#c29b63',
    dark: '#a07c4a',
    seam: '#836236',
  };
  for (let row = 0; row < 4; row++) {
    const y0 = row * 4;
    const joint = ((row * 5 + 3) % 14) + 1;
    for (let y = y0; y < y0 + 4; y++) {
      for (let x = 0; x < 16; x++) {
        if (y === y0 + 3 || x === joint) {
          px16(api, x, y, palette.seam, 122, 0.85);
        } else if (y === y0) {
          const c = api.rnd(x, y, seed) > 0.32 ? palette.light : palette.base;
          px16(api, x, y, c, 134, 0.79);
        } else {
          const grain = api.rnd(x >> 1, y, seed + 13);
          const c = grain > 0.64 ? palette.light : grain < 0.28 ? palette.dark : palette.base;
          px16(api, x, y, c, 129, 0.81);
        }
      }
    }
  }
}

function paintCobblestone(api: TileCanvasApi, seed: number, mossy = false): void {
  // Authentic 16x16 classic Minecraft interlocking cobblestone (dense irregular stones, soft grey mortar)
  const rows = [
    'MLHHHMLMHHHHMLHM',
    'HMMMMMHMMMMMMHMH',
    'MDDDDMMDDDDDDMMD',
    'LMHHHLMHHMLMHHML',
    'MHMMMHMMMHMMMHMM',
    'MDMMMMDDMMMMDMDD',
    'MDLLDMLHHHLMHHML',
    'LHHHLHMMMMMHMMMH',
    'HMMMMMMDDDDMMDDM',
    'MMDDDMLMHHHMLMHH',
    'LMHHHLHMMMMMHMMM',
    'HMMMMMMDDDDMMDDD',
    'MDMMMMDLMHHMLMHH',
    'LHHHLMHHMMMMHMMM',
    'HMMMMHMMMDDMMMDM',
    'MDDDDMDDDDMDDDDM',
  ];
  const palette: Record<string, { col: string; h: number }> = {
    H: { col: '#9a9a9a', h: 136 },
    L: { col: '#8b8b8b', h: 132 },
    M: { col: '#7b7b7b', h: 128 },
    D: { col: '#636363', h: 121 },
  };
  for (let y = 0; y < 16; y++) {
    const row = rows[y];
    for (let x = 0; x < 16; x++) {
      const ch = row[x];
      const base = palette[ch] ?? palette.M;
      const jitter = Math.round((api.rnd(x, y, seed) - 0.5) * 14);
      px16(api, x, y, shiftRgb(base.col, jitter), base.h, 0.88);
    }
  }
  if (mossy) {
    const mossCols = ['#4d7b33', '#5f913f', '#3d6628', '#6ca14a'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const isMortar = rows[y][x] === 'D';
        const cluster = api.rnd(x >> 1, y >> 1, seed + 55);
        const fine = api.rnd(x, y, seed + 59);
        if ((isMortar && fine > 0.36) || (cluster > 0.56 && fine > 0.34)) {
          px16(api, x, y, mossCols[Math.floor(fine * mossCols.length)], 133, 0.92);
        }
      }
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
  // Authentic crunchy 16x16 vanilla Minecraft leaves with crisp square cutout gaps
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const clump = api.rnd(x >> 1, y >> 1, seed);
      const fine = api.rnd(x, y, seed + 19);
      const hole = clump < 0.23 && fine < 0.64;
      if (hole) continue; // crisp alpha=0 cutout gap
      const v = clump * 0.4 + fine * 0.6;
      if (v > 0.78) px16(api, x, y, tipHex, 144);
      else if (v > 0.52) px16(api, x, y, brightHex, 136);
      else if (v > 0.26) px16(api, x, y, midHex, 128);
      else px16(api, x, y, darkHex, 118);
    }
  }
}

function paintWoolWeave(api: TileCanvasApi, baseHex: string, seed: number): void {
  const light = shiftRgb(baseHex, 14);
  const dark = shiftRgb(baseHex, -16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const weave = ((x >> 1) + (y >> 1)) % 2 === 0;
      const n = api.rnd(x, y, seed);
      const col = weave
        ? n > 0.55
          ? light
          : baseHex
        : n > 0.65
          ? baseHex
          : dark;
      px16(api, x, y, col, weave ? 134 : 124);
    }
  }
}

function paintLogTop16(
  api: TileCanvasApi,
  bark: { base: string; light: string; dark: string; innerEdge: string },
  wood: { base: string; light: string; dark: string },
  seed: number,
): void {
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const dist = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      if (dist >= 6.5) {
        const b = api.rnd(x, y, seed);
        px16(api, x, y, b > 0.55 ? bark.light : b < 0.25 ? bark.dark : bark.base, 136);
      } else if (dist >= 5.5) {
        px16(api, x, y, bark.innerEdge, 122);
      } else {
        const ring = Math.floor(dist) % 2;
        const n = api.rnd(x, y, seed + 7);
        if (dist < 1.5) px16(api, x, y, wood.dark, 122);
        else if (ring === 0) px16(api, x, y, n > 0.5 ? wood.light : wood.base, 134);
        else px16(api, x, y, n > 0.5 ? wood.base : wood.dark, 126);
      }
    }
  }
}

function paintLogSide16(
  api: TileCanvasApi,
  bark: { base: string; light: string; dark: string },
  seed: number,
): void {
  // Authentic vertical 16x16 vanilla oak/spruce bark texture with subtle natural ridges
  for (let x = 0; x < 16; x++) {
    const ridge = x % 4 === 0;
    const highlightCol = x % 4 === 2;
    for (let y = 0; y < 16; y++) {
      const n = api.rnd(x, y >> 1, seed);
      const fine = api.rnd(x, y, seed + 19);
      if (ridge && n > 0.22) px16(api, x, y, bark.dark, 123);
      else if ((highlightCol && n > 0.35) || fine > 0.78) px16(api, x, y, bark.light, 134);
      else px16(api, x, y, bark.base, 128);
    }
  }
}

function paintMineralBlock16(
  api: TileCanvasApi,
  palette: { highlight: string; light: string; base: string; bevel: string; midDark: string; dark: string },
  seed: number,
  rough = 0.22,
  metal = 0.78,
): void {
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const minEdge = Math.min(x, y);
      const maxEdge = Math.max(x, y);
      if (minEdge === 0) {
        px16(api, x, y, palette.highlight, 146, rough * 0.85, metal);
      } else if (maxEdge === 15) {
        px16(api, x, y, palette.dark, 114, rough * 1.15, metal * 0.9);
      } else if (minEdge === 1 || maxEdge === 14) {
        px16(api, x, y, minEdge === 1 ? palette.light : palette.midDark, minEdge === 1 ? 140 : 120, rough, metal);
      } else if (x === 2 || y === 2 || x === 13 || y === 13) {
        px16(api, x, y, palette.bevel, 130, rough, metal);
      } else {
        const diag = Math.abs(x - y);
        if (diag <= 1 && x >= 4 && x <= 11) {
          px16(api, x, y, palette.highlight, 144, rough * 0.8, metal);
        } else if (api.rnd(x, y, seed) > 0.65) {
          px16(api, x, y, palette.light, 136, rough, metal);
        } else {
          px16(api, x, y, palette.base, 132, rough, metal);
        }
      }
    }
  }
}

const TILE_PAINTERS: Record<number, TilePainter> = {
  [TILE.GRASS_TOP]: (api) => {
    // Authentic vanilla Minecraft Plains meadow grass (natural calm greens, calibrated for ACESFilmic daylight)
    const greens = ['#5a8e3a', '#518233', '#639941', '#4a782d', '#6ba348', '#45702a'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const n = (api.rnd(x, y, 202) + api.rnd(x >> 1, y >> 1, 207)) * 0.5;
        const idx = Math.min(greens.length - 1, Math.floor(n * greens.length));
        px16(api, x, y, greens[idx], clampByte(124 + n * 12));
      }
    }
  },

  [TILE.GRASS_SIDE]: (api) => {
    TILE_PAINTERS[TILE.DIRT](api);
    // Crisp stepped 16x16 vanilla Minecraft grass overhang (2..4 px drops)
    const topColors = ['#5e943d', '#548735', '#68a045', '#4c7c2f'];
    for (let x = 0; x < 16; x++) {
      const depth = 2 + Math.floor(api.rnd(x, 0, 303) * 3);
      for (let y = 0; y < depth; y++) {
        const c = topColors[Math.floor(api.rnd(x, y, 307) * topColors.length)];
        px16(api, x, y, c, 134);
      }
      px16(api, x, depth, '#46742b', 130);
      if (api.rnd(x, 1, 309) > 0.55) {
        px16(api, x, depth + 1, '#684c35', 124);
      }
    }
  },

  [TILE.DIRT]: (api) => {
    const base = ['#8c6647', '#835e41', '#956d4d', '#7a573b', '#9e7655', '#704f35'];
    fillNoise16(api, base, 101, 128, 7);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const r = api.rnd(x, y, 118);
        if (r < 0.07) px16(api, x, y, '#62442c', 121);
        else if (r > 0.93) px16(api, x, y, '#aa815e', 135);
        else if (r > 0.48 && r < 0.515) px16(api, x, y, '#847e78', 136);
      }
    }
  },

  [TILE.STONE]: (api) => {
    paintStoneBase(api, 404);
  },

  [TILE.COBBLESTONE]: (api) => {
    paintCobblestone(api, 500, false);
  },

  [TILE.OAK_LOG_SIDE]: (api) => {
    paintLogSide16(api, { base: '#6f583a', light: '#856b48', dark: '#59452c' }, 802);
  },

  [TILE.OAK_LOG_TOP]: (api) => {
    paintLogTop16(
      api,
      { base: '#6f583a', light: '#826846', dark: '#5a462d', innerEdge: '#4f3c25' },
      { base: '#b8945e', light: '#caa670', dark: '#947345' },
      801,
    );
  },

  [TILE.OAK_LEAVES]: (api) => {
    paintLeafCanopy(api, '#2f5c1c', '#417629', '#528b36', '#619c42', 820);
  },

  [TILE.OAK_PLANKS]: (api) => {
    paintOakPlanks(api, 810);
  },

  [TILE.SAND]: (api) => {
    // Crisp 16x16 vanilla Minecraft desert sand speckles
    fillNoise16(api, ['#dfd39a', '#e8dca5', '#d5c78b', '#cbb97b', '#eee2b0'], 701, 128, 7);
  },

  [TILE.WATER]: (api) => {
    const cols = ['rgba(47,115,219,0.82)', 'rgba(60,131,232,0.82)', 'rgba(38,101,199,0.82)', 'rgba(84,155,245,0.86)'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const wave = Math.sin((x + y * 0.7) * 0.8) * 0.5 + 0.5;
        const n = api.rnd(x, y, 850);
        const idx = wave + n > 1.35 ? 3 : Math.floor(n * 3);
        px16(api, x, y, cols[idx], 128 + (idx === 3 ? 8 : 0), 0.12);
      }
    }
  },

  [TILE.BEDROCK]: (api) => {
    const cols = ['#161616', '#262626', '#3a3a3a', '#525252', '#6a6a6a', '#2d2d2d'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const block = api.rnd(x >> 1, y >> 1, 610);
        const fine = api.rnd(x, y, 611);
        const v = (block + fine) * 0.5;
        const idx = Math.min(cols.length - 1, Math.floor(v * cols.length));
        px16(api, x, y, cols[idx], clampByte(112 + v * 32));
      }
    }
  },

  [TILE.COAL_ORE]: (api) => paintOreTile(api, '#101010', '#212121', '#383838', '#484848', 0.48, 830),
  [TILE.IRON_ORE]: (api) => paintOreTile(api, '#9e7255', '#d4ab8e', '#eccab2', '#fff0de', 0.34, 831),
  [TILE.GOLD_ORE]: (api) => paintOreTile(api, '#b88b14', '#f7d438', '#fff79e', '#fff9b8', 0.24, 832, '#5a430d'),
  [TILE.DIAMOND_ORE]: (api) => paintOreTile(api, '#179e92', '#43e8d8', '#abfff8', '#e8ffff', 0.2, 833, '#187c85'),

  [TILE.GLASS]: (api) => {
    rect16(api, 1, 1, 14, 14, 'rgba(200,240,250,0.14)', 128, 0.14);
    for (let i = 0; i < 16; i++) {
      px16(api, i, 0, '#b5e3ee', 142, 0.18);
      px16(api, i, 15, '#96cbd9', 136, 0.18);
      px16(api, 0, i, '#b5e3ee', 142, 0.18);
      px16(api, 15, i, '#96cbd9', 136, 0.18);
    }
    const glints: Array<[number, number]> = [
      [2, 3], [3, 2], [2, 4], [4, 2],
      [11, 13], [12, 12], [13, 11],
      [5, 11], [6, 10],
    ];
    for (const [gx, gy] of glints) {
      px16(api, gx, gy, '#eefaff', 146, 0.1);
    }
  },

  [TILE.BRICKS]: (api) => {
    rect16(api, 0, 0, 16, 16, '#c7c1b8', 112, 0.9);
    for (let row = 0; row < 4; row++) {
      const y0 = row * 4;
      const offset = (row % 2) * 4;
      for (let y = y0; y < y0 + 3; y++) {
        for (let x = 0; x < 16; x++) {
          if ((x + offset) % 8 === 0) continue;
          const n = api.rnd(x, y, 930 + row);
          const col = n > 0.65 ? '#b35443' : n < 0.25 ? '#873a2c' : '#9c4636';
          px16(api, x, y, col, 136, 0.84);
        }
      }
    }
  },

  [TILE.CRAFTING_TOP]: (api) => {
    fillNoise16(api, ['#9e703c', '#ad7d45', '#8f6333'], 870, 132, 6);
    for (let i = 0; i < 16; i++) {
      px16(api, i, 0, '#6e4b25', 140);
      px16(api, i, 15, '#6e4b25', 140);
      px16(api, 0, i, '#6e4b25', 140);
      px16(api, 15, i, '#6e4b25', 140);
    }
    for (let i = 1; i < 15; i++) {
      px16(api, 5, i, '#593b1c', 114);
      px16(api, 10, i, '#593b1c', 114);
      px16(api, i, 5, '#593b1c', 114);
      px16(api, i, 10, '#593b1c', 114);
    }
  },

  [TILE.CRAFTING_SIDE]: (api) => {
    paintOakPlanks(api, 871);
    rect16(api, 0, 0, 16, 3, '#6e4b25', 140);
    rect16(api, 0, 3, 16, 1, '#523618', 118);
    drawGrid16(
      api,
      [
        '................',
        '................',
        '................',
        '................',
        '................',
        '..III.....HH....',
        '..I.I....HHHH...',
        '..III.....BB....',
        '..B.......BB....',
        '..B.......BB....',
        '..B.......BB....',
        '................',
        '................',
        '................',
        '................',
        '................',
      ],
      { I: '#b8c0c8', H: '#595e66', B: '#5e3c1b' },
      142,
      0.38,
    );
  },

  [TILE.FURNACE_FRONT]: (api) => {
    TILE_PAINTERS[TILE.FURNACE_SIDE](api);
    rect16(api, 4, 2, 8, 5, '#2b2b2b', 112);
    rect16(api, 5, 3, 6, 4, '#1b1b1b', 102);
    rect16(api, 3, 7, 10, 2, '#919191', 136);
    rect16(api, 4, 10, 8, 5, '#2b2b2b', 112);
    rect16(api, 5, 11, 6, 3, '#1a1a1a', 102);
    // Warm glowing firebox embers
    rect16(api, 5, 12, 6, 2, '#e86814', 124, 0.34);
    emitRect16(api, 5, 12, 6, 2, '#d85c10');
    rect16(api, 6, 12, 4, 1, '#ffcf48', 132, 0.28);
    emitRect16(api, 6, 12, 4, 1, '#ffcf48');
  },

  [TILE.FURNACE_SIDE]: (api) => {
    paintStoneBase(api, 881);
    for (let x = 0; x < 16; x++) {
      px16(api, x, 0, '#5c5c5c', 118);
      px16(api, x, 5, '#606060', 118);
      px16(api, x, 10, '#606060', 118);
      px16(api, x, 15, '#585858', 118);
    }
  },

  [TILE.FURNACE_TOP]: (api) => {
    paintStoneBase(api, 880);
    for (let i = 0; i < 16; i++) {
      px16(api, i, 0, '#5a5a5a', 120);
      px16(api, i, 15, '#5a5a5a', 120);
      px16(api, 0, i, '#5a5a5a', 120);
      px16(api, 15, i, '#5a5a5a', 120);
      if (i > 1 && i < 14) {
        px16(api, i, 2, '#999999', 136);
        px16(api, 2, i, '#999999', 136);
      }
    }
  },

  [TILE.SNOW]: (api) => {
    fillNoise16(api, ['#f2f7fc', '#ffffff', '#e8f0f8', '#dce8f5'], 980, 130, 6);
  },

  [TILE.SNOW_SIDE]: (api) => {
    TILE_PAINTERS[TILE.DIRT](api);
    const topColors = ['#f4f8fc', '#e8f0f7', '#ffffff', '#dbe6f2'];
    for (let x = 0; x < 16; x++) {
      const depth = 2 + Math.floor(api.rnd(x, 0, 333) * 3);
      for (let y = 0; y < depth; y++) {
        px16(api, x, y, topColors[Math.floor(api.rnd(x, y, 307) * topColors.length)], 138);
      }
      px16(api, x, depth, '#c9d7e6', 132);
    }
  },

  [TILE.ICE]: (api) => {
    fillNoise16(api, ['rgba(150,202,250,0.82)', 'rgba(166,212,252,0.82)', 'rgba(136,191,245,0.82)'], 985, 128, 6, 0.16);
    for (let i = 1; i < 14; i++) {
      if (i < 9) px16(api, i, i + 2, 'rgba(223,242,255,0.92)', 136, 0.1);
      if (i > 4 && i < 13) px16(api, i, i - 3, 'rgba(239,249,255,0.92)', 136, 0.1);
    }
  },

  [TILE.BIRCH_LOG_SIDE]: (api) => {
    fillNoise16(api, ['#ebeae6', '#dfded8', '#f5f4f0', '#d3d2cb'], 804, 130, 6);
    const scars: Array<[number, number, number]> = [
      [1, 2, 5], [10, 3, 4], [4, 6, 6], [12, 7, 3],
      [0, 10, 4], [7, 11, 5], [3, 14, 6], [11, 14, 4],
    ];
    for (const [sx, sy, sw] of scars) {
      for (let i = 0; i < sw; i++) {
        px16(api, (sx + i) % 16, sy, i === 0 || i === sw - 1 ? '#575754' : '#2b2b29', 114);
        if (api.rnd(sx + i, sy, 813) > 0.55) {
          px16(api, (sx + i) % 16, (sy + 1) % 16, '#7a7a75', 122);
        }
      }
    }
  },

  [TILE.BIRCH_LOG_TOP]: (api) => {
    paintLogTop16(
      api,
      { base: '#e5e5df', light: '#f2f2ed', dark: '#333330', innerEdge: '#807a68' },
      { base: '#d9c897', light: '#e8d8aa', dark: '#b5a271' },
      803,
    );
  },

  [TILE.BIRCH_LEAVES]: (api) => {
    paintLeafCanopy(api, '#4b782b', '#669d3f', '#7eb651', '#94c965', 821);
  },

  [TILE.CACTUS_SIDE]: (api) => {
    for (let x = 0; x < 16; x++) {
      const ribDark = x % 4 === 0;
      const ribLight = x % 4 === 2;
      for (let y = 0; y < 16; y++) {
        let col = ribDark ? '#325c1c' : ribLight ? '#639e40' : '#4a802d';
        let h = ribDark ? 116 : ribLight ? 138 : 128;
        if (x % 4 === 1 && y % 4 === 1) {
          col = '#1b330f';
          h = 144;
        }
        if (x % 4 === 2 && y % 4 === 1) {
          col = '#d4cca1';
          h = 146;
        }
        px16(api, x, y, col, h);
      }
    }
  },

  [TILE.CACTUS_TOP]: (api) => {
    rect16(api, 0, 0, 16, 16, '#4c822f', 128);
    for (let i = 0; i < 16; i++) {
      px16(api, i, 0, '#2e541a', 136);
      px16(api, i, 15, '#2e541a', 136);
      px16(api, 0, i, '#2e541a', 136);
      px16(api, 15, i, '#2e541a', 136);
      px16(api, i, 3, '#639e40', 134);
      px16(api, i, 12, '#639e40', 134);
      px16(api, 3, i, '#639e40', 134);
      px16(api, 12, i, '#639e40', 134);
    }
    rect16(api, 6, 6, 4, 4, '#386320', 120);
    px16(api, 7, 7, '#75b54e', 138);
    px16(api, 8, 8, '#75b54e', 138);
  },

  [TILE.TALL_GRASS]: (api) => {
    drawGrid16(
      api,
      [
        '................',
        '................',
        '....G......G....',
        '.G..G..L...G..G.',
        '.G..L..G..L...G.',
        '.L..G..G..G..L..',
        '..G.G..L..G..G..',
        '..G.L.GG..L..G..',
        '..L.GGGG.GG..L..',
        '.GG.GGGG.GGG.G..',
        '.GG.GDDG.GGG.GG.',
        '.GG.DDDD.GDDGGG.',
        '..GGDDDDDDDDDG..',
        '..DDDDDDDDDDDD..',
        '...DDDDDDDDDD...',
        '...DDDDDDDDDD...',
      ],
      { L: '#75bc48', G: '#579c33', D: '#3a6f20' },
      134,
    );
  },

  [TILE.FLOWER_RED]: (api) => {
    drawGrid16(
      api,
      [
        '................',
        '......RRRR......',
        '.....RRKKRR.....',
        '.....RKKKKR.....',
        '.....RRKKRR.....',
        '......RRRR......',
        '.......GG.......',
        '.......GG.......',
        '.....GGGG.......',
        '.......GG.GG....',
        '.......GGGG.....',
        '......GG........',
        '.......GG.......',
        '.......GG.......',
        '.......dd.......',
        '.......dd.......',
      ],
      { R: '#d9261e', K: '#211c1c', G: '#4d8e29', d: '#36681b' },
      138,
    );
  },

  [TILE.FLOWER_YELLOW]: (api) => {
    drawGrid16(
      api,
      [
        '................',
        '................',
        '......YYYY......',
        '.....YYOOYY.....',
        '.....YOOOOY.....',
        '.....YYOOYY.....',
        '......YYYY......',
        '.......GG.......',
        '.......GG.......',
        '.....GGGG.......',
        '....GGG.GG......',
        '........GG.GG...',
        '.......GGGGG....',
        '.......GG.......',
        '.......GG.......',
        '.......dd.......',
      ],
      { Y: '#f5df3d', O: '#d4a615', G: '#4f942a', d: '#376a1b' },
      138,
    );
  },

  [TILE.BOOKSHELF_SIDE]: (api) => {
    paintOakPlanks(api, 895);
    rect16(api, 0, 3, 16, 4, '#3b2814', 112);
    rect16(api, 0, 10, 16, 4, '#3b2814', 112);
    const spineColors = ['#b5322a', '#2c5da8', '#3c8532', '#d4a62a', '#8c532b', '#dcd4b8', '#2a8f88'];
    for (const rowBase of [3, 10]) {
      for (let x = 1; x < 15; x++) {
        if (api.rnd(x, rowBase, 899) < 0.14) continue;
        const col = spineColors[Math.floor(api.rnd(x, rowBase + 1, 900) * spineColors.length)];
        const heightOffset = api.rnd(x, rowBase + 2, 901) > 0.65 ? 1 : 0;
        for (let y = rowBase + heightOffset; y < rowBase + 4; y++) {
          px16(api, x, y, y === rowBase + 1 ? '#e8dfa8' : col, 136);
        }
      }
    }
  },

  [TILE.TNT_SIDE]: (api) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (y >= 5 && y <= 10) {
          px16(api, x, y, y === 5 || y === 10 ? '#dcdcd6' : '#f4f4ee', 136);
        } else {
          const seam = x % 4 === 0;
          px16(api, x, y, seam ? '#8f2218' : x % 4 === 1 ? '#e04638' : '#c73326', seam ? 116 : 134);
        }
      }
    }
    drawGrid16(
      api,
      [
        '................',
        '................',
        '................',
        '................',
        '................',
        '................',
        '.KKK.K..K.KKK...',
        '..K..KK.K..K....',
        '..K..K.KK..K....',
        '..K..K..K..K....',
        '................',
        '................',
        '................',
        '................',
        '................',
        '................',
      ],
      { K: '#1c1c1c' },
      138,
    );
  },

  [TILE.TNT_TOP]: (api) => {
    rect16(api, 0, 0, 16, 16, '#872118', 120);
    for (let y = 1; y < 15; y++) {
      for (let x = 1; x < 15; x++) {
        const stickEdge = x % 3 === 0 || y % 3 === 0;
        px16(api, x, y, stickEdge ? '#6b1912' : '#c93a2c', stickEdge ? 116 : 136);
      }
    }
    rect16(api, 6, 6, 4, 4, '#dcdcdc', 140);
    rect16(api, 7, 7, 2, 2, '#3d3d3d', 126);
  },

  [TILE.GLOWSTONE]: (api) => {
    const cols = ['#754b14', '#9c671d', '#d99e2b', '#f7d354', '#fff29e'];
    const emCols = ['#382208', '#684210', '#b57e1e', '#e8be42', '#ffe98a'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const clump = api.rnd(x >> 1, y >> 1, 920);
        const fine = api.rnd(x, y, 921);
        const v = clump * 0.65 + fine * 0.35;
        const idx = Math.min(cols.length - 1, Math.floor(v * cols.length));
        px16(api, x, y, cols[idx], 120 + idx * 7, 0.36);
        emit16(api, x, y, emCols[idx]);
      }
    }
  },

  [TILE.OBSIDIAN]: (api) => {
    const cols = ['#110c1c', '#1a122b', '#271b40', '#0a0712', '#372657'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const n = (api.rnd(x >> 1, y >> 1, 910) + api.rnd(x, y, 911)) * 0.5;
        const idx = Math.min(cols.length - 1, Math.floor(n * cols.length));
        px16(api, x, y, cols[idx], 122 + idx * 4, 0.36, 0.16);
      }
    }
  },

  [TILE.SANDSTONE_SIDE]: (api) => {
    fillNoise16(api, ['#dfd39a', '#e6daa6', '#d4c587'], 708, 128, 7);
    for (let x = 0; x < 16; x++) {
      px16(api, x, 0, '#ebdfa8', 138);
      px16(api, x, 4, '#bda968', 118);
      px16(api, x, 11, '#c7b575', 122);
      if (x % 4 === 0 || x % 4 === 3) {
        px16(api, x, 1, '#c5b371', 122);
      }
    }
  },

  [TILE.SANDSTONE_TOP]: (api) => {
    fillNoise16(api, ['#e0d49c', '#e8dca8', '#d5c68a'], 705, 130, 6);
    for (let i = 0; i < 16; i++) {
      px16(api, i, 0, '#cbb977', 124);
      px16(api, i, 15, '#cbb977', 124);
      px16(api, 0, i, '#cbb977', 124);
      px16(api, 15, i, '#cbb977', 124);
    }
  },

  [TILE.TORCH]: (api) => {
    drawGrid16(
      api,
      [
        '................',
        '.......YY.......',
        '......YWWY......',
        '......YWWY......',
        '......OYYO......',
        '.......OO.......',
        '.......BB.......',
        '.......Db.......',
        '.......BD.......',
        '.......Db.......',
        '.......BD.......',
        '.......Db.......',
        '.......BD.......',
        '.......Db.......',
        '.......BD.......',
        '.......DD.......',
      ],
      { W: '#fffce0', Y: '#ffd93d', O: '#ff7b14', B: '#8a6134', b: '#a17342', D: '#614120' },
      142,
      0.5,
      { W: '#fff6c4', Y: '#ffcc33', O: '#f26a0c' },
    );
  },

  [TILE.GRAVEL]: (api) => {
    fillNoise16(api, ['#86807e', '#736d6b', '#999390', '#5e5957', '#aba6a2', '#7e7672'], 720, 128, 12);
  },

  [TILE.WOOL_WHITE]: (api) => paintWoolWeave(api, '#e6e6e3', 990),
  [TILE.WOOL_RED]: (api) => paintWoolWeave(api, '#b02d26', 991),
  [TILE.WOOL_BLUE]: (api) => paintWoolWeave(api, '#365aa8', 992),

  [TILE.BED_TOP]: (api) => {
    paintWoolWeave(api, '#b82e27', 460);
    rect16(api, 0, 5, 16, 2, '#ece9e1', 136);
    rect16(api, 0, 0, 16, 5, '#dedad0', 132);
    rect16(api, 1, 1, 14, 3, '#f7f5f0', 142);
  },

  [TILE.BED_SIDE]: (api) => {
    paintOakPlanks(api, 470);
    rect16(api, 0, 0, 5, 5, '#ece9e1', 138);
    rect16(api, 5, 0, 11, 5, '#b82e27', 136);
    rect16(api, 0, 6, 16, 5, '#a87d46', 132);
    rect16(api, 2, 11, 12, 5, '#4a3017', 114);
    rect16(api, 0, 11, 2, 5, '#785027', 136);
    rect16(api, 14, 11, 2, 5, '#785027', 136);
  },

  [TILE.CHEST_TOP]: (api) => {
    fillNoise16(api, ['#9e7130', '#ad7d39', '#8f6428'], 890, 130, 6);
    for (let i = 0; i < 16; i++) {
      px16(api, i, 0, '#593b14', 138);
      px16(api, i, 15, '#593b14', 138);
      px16(api, 0, i, '#593b14', 138);
      px16(api, 15, i, '#593b14', 138);
      if (i > 1 && i < 14) {
        px16(api, i, 2, '#bf8d45', 136);
        px16(api, 2, i, '#bf8d45', 136);
        px16(api, i, 13, '#734e1d', 122);
        px16(api, 13, i, '#734e1d', 122);
      }
    }
  },

  [TILE.CHEST_SIDE]: (api) => {
    fillNoise16(api, ['#9e7130', '#ab7b38', '#8f6428'], 891, 130, 6);
    for (let i = 0; i < 16; i++) {
      px16(api, i, 0, '#593b14', 138);
      px16(api, i, 5, '#422b0c', 112);
      px16(api, i, 6, '#bd8c44', 136);
      px16(api, i, 15, '#4d3210', 132);
      px16(api, 0, i, '#593b14', 138);
      px16(api, 15, i, '#593b14', 138);
    }
  },

  [TILE.CHEST_FRONT]: (api) => {
    TILE_PAINTERS[TILE.CHEST_SIDE](api);
    rect16(api, 6, 4, 4, 4, '#545454', 142, 0.34, 0.65);
    rect16(api, 7, 4, 2, 3, '#e2e2e2', 148, 0.22, 0.78);
    px16(api, 7, 4, '#ffffff', 152, 0.16, 0.85);
    px16(api, 8, 6, '#9c9c9c', 138, 0.3, 0.68);
  },

  [TILE.DOOR_CLOSED]: (api) => {
    drawGrid16(
      api,
      [
        'BBBBBBBBBBBBBBBB',
        'BDDDDDDDDDDDDDDB',
        'BDWWWWWWWWWWWWDB',
        'BDW..W....W..WDB',
        'BDW..W....W..WDB',
        'BDWWWWWWWWWWWWDB',
        'BDW..W....W..WDB',
        'BDW..W....W..WDB',
        'BDWWWWWWWWWWWWDB',
        'BDDDDDDDDDDDDDDB',
        'BWWWWWWWWWWKKWWB',
        'BWWDDDDDDDDKKWWB',
        'BWWDDDDDDDDDDWWB',
        'BWWDDDDDDDDDDWWB',
        'BWWWWWWWWWWWWWWB',
        'BBBBBBBBBBBBBBBB',
      ],
      { B: '#6e4d26', D: '#8c6334', W: '#ab7d46', K: '#383838' },
      134,
    );
    clearRect16(api, 3, 3, 2, 2);
    clearRect16(api, 6, 3, 4, 2);
    clearRect16(api, 11, 3, 2, 2);
    clearRect16(api, 3, 6, 2, 2);
    clearRect16(api, 6, 6, 4, 2);
    clearRect16(api, 11, 6, 2, 2);
  },

  [TILE.DOOR_OPEN]: (api) => {
    rect16(api, 0, 0, 16, 2, '#6e4c25', 136);
    rect16(api, 0, 0, 2, 16, '#8c6334', 136);
    rect16(api, 14, 0, 2, 16, '#745028', 136);
    rect16(api, 1, 9, 1, 2, '#383838', 142);
  },

  [TILE.FARMLAND]: (api) => {
    const cols = { hi: '#5a3b22', base: '#492e18', dark: '#36200f', furrow: '#261509' };
    for (let y = 0; y < 16; y++) {
      const furrow = y % 4 === 3;
      const ridgeTop = y % 4 === 0;
      for (let x = 0; x < 16; x++) {
        const n = api.rnd(x, y, 808);
        if (furrow) px16(api, x, y, n > 0.65 ? cols.dark : cols.furrow, 114);
        else if (ridgeTop) px16(api, x, y, n > 0.4 ? cols.hi : cols.base, 138);
        else px16(api, x, y, n > 0.55 ? cols.base : cols.dark, 126);
      }
    }
  },

  [TILE.WHEAT_0]: (api) => {
    const xs = [2, 4, 7, 9, 12, 14];
    for (let i = 0; i < xs.length; i++) {
      const h = 3 + (i % 3);
      rect16(api, xs[i], 16 - h, 1, h, '#48992e', 134);
      px16(api, xs[i], 16 - h, '#7cd44c', 140);
    }
  },

  [TILE.WHEAT_1]: (api) => {
    const xs = [1, 4, 6, 9, 11, 14];
    for (let i = 0; i < xs.length; i++) {
      const h = 7 + (i % 2) * 2;
      rect16(api, xs[i], 16 - h, 1, h, '#679c32', 134);
      rect16(api, xs[i], 16 - h, 1, 2, '#c5cf4a', 140);
    }
  },

  [TILE.WHEAT_2]: (api) => {
    const xs = [1, 3, 6, 8, 11, 13];
    for (let i = 0; i < xs.length; i++) {
      const h = 11 + (i % 3);
      rect16(api, xs[i], 16 - h, 1, h, '#a8832c', 134);
      rect16(api, xs[i], 16 - h, 2, 4, '#deb33e', 140);
      px16(api, xs[i], 16 - h, '#f7d863', 144);
    }
  },

  [TILE.LAVA]: (api) => {
    const cols = ['#9c1d05', '#cf3e0a', '#ee6912', '#ffa624', '#ffeb5c'];
    const emCols = ['#781404', '#b83208', '#e05b0e', '#f5981c', '#ffe44c'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const blob = (api.rnd(x >> 1, y >> 1, 860) + api.rnd(x, y, 861)) * 0.5;
        const idx = Math.min(cols.length - 1, Math.floor(blob * cols.length));
        px16(api, x, y, cols[idx], 122 + idx * 6, 0.3);
        emit16(api, x, y, emCols[idx]);
      }
    }
  },

  [TILE.LADDER]: (api) => {
    drawGrid16(
      api,
      [
        '..LR........LR..',
        '..LR........LR..',
        '..LRRRRRRRRRRR..',
        '..LDDDDDDDDDDR..',
        '..LR........LR..',
        '..LR........LR..',
        '..LRRRRRRRRRRR..',
        '..LDDDDDDDDDDR..',
        '..LR........LR..',
        '..LR........LR..',
        '..LRRRRRRRRRRR..',
        '..LDDDDDDDDDDR..',
        '..LR........LR..',
        '..LR........LR..',
        '..LRRRRRRRRRRR..',
        '..LDDDDDDDDDDR..',
      ],
      { L: '#bd9256', R: '#9c733e', D: '#735126' },
      138,
    );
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
    fillNoise16(api, ['#6e2b2b', '#823636', '#541e1e', '#944545', '#421515'], 940, 128, 12);
  },

  [TILE.SOUL_SAND]: (api) => {
    fillNoise16(api, ['#4b382c', '#574235', '#3e2e24', '#634d3e'], 650, 126, 10);
    const faces: Array<[number, number]> = [[2, 2], [9, 3], [5, 9], [11, 10]];
    for (const [fx, fy] of faces) {
      px16(api, fx, fy + 1, '#261a13', 112);
      px16(api, fx + 2, fy + 1, '#261a13', 112);
      rect16(api, fx + 1, fy + 2, 2, 1, '#1e140e', 110);
    }
  },

  [TILE.NETHER_BRICKS]: (api) => {
    rect16(api, 0, 0, 16, 16, '#1f0e14', 114, 0.8);
    for (let row = 0; row < 4; row++) {
      const y0 = row * 4;
      const offset = (row % 2) * 4;
      for (let y = y0; y < y0 + 3; y++) {
        for (let x = 0; x < 16; x++) {
          if ((x + offset) % 8 === 0) continue;
          const n = api.rnd(x, y, 661 + row);
          px16(api, x, y, n > 0.65 ? '#4d2631' : n < 0.25 ? '#341820' : '#3e1e27', 134, 0.72);
        }
      }
    }
  },

  [TILE.QUARTZ_ORE]: (api) => {
    TILE_PAINTERS[TILE.NETHERRACK](api);
    const veins: Array<[number, number]> = [[3, 3], [10, 2], [6, 8], [12, 10], [3, 12]];
    for (const [ox, oy] of veins) {
      px16(api, ox, oy, '#ffffff', 148, 0.28);
      px16(api, ox + 1, oy, '#ebe4d5', 142, 0.32);
      px16(api, ox, oy + 1, '#d4cab8', 136, 0.36);
    }
  },

  [TILE.NETHER_PORTAL]: (api) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const dx = (x - 7.5) / 7.5;
        const dy = (y - 7.5) / 7.5;
        const dist = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx) + dist * 4.2;
        const v = (Math.sin(angle * 3.0) * 0.5 + 0.5) * 0.65 + (Math.sin(dist * 10.0) * 0.5 + 0.5) * 0.35;
        const r = clampByte(118 + v * 110);
        const g = clampByte(24 + v * 72);
        const b = clampByte(192 + v * 63);
        px16(api, x, y, `rgba(${r},${g},${b},0.84)`, 132, 0.16);
        emit16(api, x, y, `rgb(${clampByte(r * 0.9)},${clampByte(g * 0.85)},${clampByte(b)})`);
      }
    }
  },

  [TILE.EMERALD_ORE]: (api) =>
    paintOreTile(api, '#0c8a3a', '#1be066', '#8cffb5', '#d6ffea', 0.2, 834, '#128a46'),

  [TILE.SPRUCE_LOG_SIDE]: (api) => {
    paintLogSide16(api, { base: '#3a2515', light: '#4e3420', dark: '#28180c' }, 806);
  },

  [TILE.SPRUCE_LOG_TOP]: (api) => {
    paintLogTop16(
      api,
      { base: '#3d2817', light: '#4e351f', dark: '#2b1b0e', innerEdge: '#24160b' },
      { base: '#8e6940', light: '#a17a4f', dark: '#6d4e2d' },
      805,
    );
  },

  [TILE.SPRUCE_LEAVES]: (api) => {
    paintLeafCanopy(api, '#23442a', '#345e3d', '#46744f', '#588a61', 822);
  },

  [TILE.LANTERN]: (api) => {
    rect16(api, 6, 1, 4, 2, '#3c424a', 142, 0.34, 0.8);
    rect16(api, 7, 0, 2, 2, '#5c6570', 146, 0.28, 0.85);
    rect16(api, 4, 3, 8, 2, '#2f343b', 142, 0.34, 0.82);
    rect16(api, 4, 13, 8, 3, '#2b3036', 142, 0.36, 0.82);
    rect16(api, 4, 5, 1, 8, '#363c44', 140, 0.34, 0.82);
    rect16(api, 11, 5, 1, 8, '#363c44', 140, 0.34, 0.82);
    rect16(api, 5, 5, 6, 8, '#ff9c24', 136, 0.2, 0.05);
    emitRect16(api, 5, 5, 6, 8, '#f28718');
    rect16(api, 6, 6, 4, 6, '#ffd659', 142, 0.14, 0.02);
    emitRect16(api, 6, 6, 4, 6, '#ffc942');
    rect16(api, 7, 7, 2, 4, '#fff8c9', 146, 0.1, 0.0);
    emitRect16(api, 7, 7, 2, 4, '#fff2b0');
  },

  [TILE.HAY_SIDE]: (api) => {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const n = api.rnd(x, y >> 1, 740);
        const col = x % 2 === 0 ? (n > 0.5 ? '#d9b23b' : '#c79e2c') : n > 0.5 ? '#bfa032' : '#ad8924';
        px16(api, x, y, col, 128 + (x % 2 === 0 ? 4 : -4), 0.9);
      }
    }
    rect16(api, 0, 3, 16, 2, '#a62a24', 138, 0.84);
    rect16(api, 0, 11, 16, 2, '#a62a24', 138, 0.84);
  },

  [TILE.HAY_TOP]: (api) => {
    fillNoise16(api, ['#cfa632', '#c29828', '#deb642', '#b38a20'], 750, 128, 8, 0.9);
  },

  [TILE.MOSSY_COBBLE]: (api) => {
    paintCobblestone(api, 500, true);
  },

  [TILE.EMERALD_BLOCK]: (api) => {
    paintMineralBlock16(
      api,
      { highlight: '#9effc8', light: '#4bf08d', base: '#1fd168', bevel: '#16b355', midDark: '#109446', dark: '#0a6e32' },
      843,
      0.2,
      0.72,
    );
  },

  [TILE.IRON_BLOCK]: (api) => {
    paintMineralBlock16(
      api,
      { highlight: '#ffffff', light: '#ebebeb', base: '#d9d9d9', bevel: '#c4c4c4', midDark: '#ababab', dark: '#8c8c8c' },
      841,
      0.24,
      0.86,
    );
  },

  [TILE.GOLD_BLOCK]: (api) => {
    paintMineralBlock16(
      api,
      { highlight: '#fff89e', light: '#ffe854', base: '#f5cb2f', bevel: '#dfb01d', midDark: '#c49212', dark: '#9e6f0a' },
      842,
      0.2,
      0.9,
    );
  },

  [TILE.DIAMOND_BLOCK]: (api) => {
    paintMineralBlock16(
      api,
      { highlight: '#a6fff8', light: '#6bf2e8', base: '#45dbcf', bevel: '#2bb8ad', midDark: '#239e94', dark: '#187870' },
      840,
      0.18,
      0.74,
    );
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

  // Albedo atlas with ZERO-BLEED per-tile mipmap pyramid: authentic Minecraft crisp pixel art
  // (NearestFilter mag + NearestMipmapLinearFilter min + 8x Aniso — sharp up close, zero shimmer far away)
  const colorTexture = new THREE.CanvasTexture(colorCanvas);
  colorTexture.colorSpace = THREE.SRGBColorSpace;
  colorTexture.magFilter = THREE.NearestFilter;
  colorTexture.minFilter = THREE.NearestMipmapLinearFilter;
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
