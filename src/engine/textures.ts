import * as THREE from 'three/webgpu';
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
import {
  resolvePbrAtlasMapUrl,
  resolveTargetPbrAtlasSize,
  ULTRA_8K_ATLAS_URLS,
  type AtlasManifestMaps,
  type PbrAtlasTier,
} from '../game/ultraAssets';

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
 * Faithful-32+ Minecraft stone strata: smooth medium gray rock with iconic
 * horizontal Minecraft rock smears, subtle interlocking fissures, and crisp 32x32 grain.
 */
function paintStoneBase(api: TileCanvasApi, seed: number): void {
  const [br, bg, bb] = parseHex('#7e7e7e');
  for (let y = 0; y < TILE_PX; y++) {
    const rowShift = Math.floor(api.rnd(0, y >> 1, seed + 5) * 6);
    for (let x = 0; x < TILE_PX; x++) {
      // Iconic horizontal Minecraft stone stratification (stretched 2.4x horizontally)
      const strata = valueNoise2D((x + rowShift) / 6.5, y / 2.6, 8, seed);
      const broad = api.fbm(x, y, 7, seed + 11);
      const crack = worleyNoise2D(x / 10, y / 10, 4, seed + 23);
      const fine = (api.rnd(x, y, seed + 37) - 0.5) * 9;
      let delta = (strata - 0.5) * 24 + (broad - 0.5) * 14 + fine;
      let h = 132 + (strata - 0.5) * 34 + (broad - 0.5) * 18;
      if (crack < 0.085) {
        delta -= 16;
        h -= 24;
      } else if (strata > 0.76) {
        delta += 7;
        h += 10;
      }
      const r = clampByte(br + delta);
      const g = clampByte(bg + delta);
      const b = clampByte(bb + delta);
      api.px(x, y, `rgb(${r},${g},${b})`, clampByte(h), 0.85);
    }
  }
}

/**
 * Faithful-32+ Minecraft Ore painter: distinctive faceted mineral clusters embedded in
 * recessed stone pockets with authentic shadow rims, specular catchlights & calibrated metalness.
 */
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
  paintStoneBase(api, 404);
  const clusters: Array<[number, number, number, number]> = [
    [4, 4, 6, 4],
    [19, 3, 7, 5],
    [11, 13, 7, 5],
    [3, 21, 6, 5],
    [21, 18, 6, 5],
    [13, 25, 6, 4],
  ];
  const metal = crystalRough < 0.34 ? 0.62 : 0.16;
  for (let i = 0; i < clusters.length; i++) {
    const [bx, by, bw, bh] = clusters[i];
    const jx = Math.round((api.rnd(i, 1, seed) - 0.5) * 3);
    const jy = Math.round((api.rnd(1, i, seed) - 0.5) * 3);
    const ox = Math.max(1, Math.min(TILE_PX - bw - 2, bx + jx));
    const oy = Math.max(1, Math.min(TILE_PX - bh - 2, by + jy));

    // Recessed dark stone socket underneath the mineral chunk
    for (let dy = 0; dy <= bh; dy++) {
      for (let dx = 0; dx <= bw; dx++) {
        if ((dx === 0 || dx === bw) && (dy === 0 || dy === bh)) continue;
        const px = ox + dx;
        const py = oy + dy;
        if (dy === bh || dx === bw) {
          api.px(px, py, '#565656', 102, 0.9);
        }
      }
    }
    // Faceted ore body (classic angled Minecraft crystal nugget)
    for (let dy = 0; dy < bh; dy++) {
      for (let dx = 0; dx < bw; dx++) {
        const cornerCut =
          (dx === 0 && dy === 0) ||
          (dx === bw - 1 && dy === bh - 1) ||
          (dx === bw - 1 && dy === 0 && api.rnd(i, dx, seed + 7) > 0.45) ||
          (dx === 0 && dy === bh - 1 && api.rnd(i, dy, seed + 13) > 0.45);
        if (cornerCut) continue;
        const px = ox + dx;
        const py = oy + dy;
        const isSpec = dx <= 1 && dy <= 1 && (dx + dy === 1);
        const isBright = dy === 0 || (dx === 1 && dy <= 1);
        const isDark = dy === bh - 1 || dx === bw - 1;
        const col = isSpec ? specHex : isBright ? brightHex : isDark ? darkHex : midHex;
        const h = isSpec ? 228 : isBright ? 204 : isDark ? 156 : 184;
        api.px(px, py, col, h, isSpec ? Math.max(0.12, crystalRough - 0.1) : crystalRough, metal);
        if (emissiveHex && !isDark) {
          api.emit(px, py, isSpec ? brightHex : emissiveHex);
        }
      }
    }
  }
}

/**
 * Faithful-32+ Minecraft Oak Planks: 4 crisp 8px horizontal honey-oak boards with
 * 1px recessed board seams, staggered vertical end-joints, subtle top catchlight & smooth wood grain.
 */
function paintOakPlanks(api: TileCanvasApi, seed: number): void {
  const boardTones = ['#b6915a', '#ae8953', '#bc9760', '#a8834d'];
  const joints = [10, 24, 6, 19];
  for (let row = 0; row < 4; row++) {
    const y0 = row * 8;
    const joint = joints[row];
    const [br, bg, bb] = parseHex(boardTones[row]);
    for (let ly = 0; ly < 8; ly++) {
      const y = y0 + ly;
      for (let x = 0; x < TILE_PX; x++) {
        // 1px recessed horizontal & staggered vertical plank seams
        if (ly === 7 || x === joint) {
          const seamJ = (api.rnd(x, y, seed + 3) - 0.5) * 10;
          api.px(x, y, shiftRgb('#6f5129', seamJ), 88, 0.88);
          continue;
        }
        // Subtle 1px shaded edge right above seam / beside joint
        const nearDark = ly === 6 || x === (joint + TILE_PX - 1) % TILE_PX;
        // Soft 1px top-bevel highlight on each plank
        const topBevel = ly === 0 || x === (joint + 1) % TILE_PX;
        // Flowing horizontal 32x32 wood-grain streaks
        const grain =
          (valueNoise2D((x + row * 7) / 8, y / 1.8, 8, seed + 17) - 0.5) * 20 +
          (ridgeNoise2D((x + row * 11) / 10, y / 2.2, 8, seed + 29) - 0.5) * 10;
        const fine = (api.rnd(x, y, seed + 41) - 0.5) * 6;
        let delta = grain + fine;
        let h = 136 + grain * 0.8;
        if (topBevel) {
          delta += 12;
          h += 18;
        } else if (nearDark) {
          delta -= 10;
          h -= 14;
        }
        const r = clampByte(br + delta);
        const g = clampByte(bg + delta * 0.92);
        const b = clampByte(bb + delta * 0.78);
        api.px(x, y, `rgb(${r},${g},${b})`, clampByte(h), 0.79);
      }
    }
  }
}

/**
 * Faithful-32+ Minecraft Interlocking Cobblestone (and Mossy Cobblestone):
 * 16 organically rounded interlocking cobbles matching classic Minecraft's iconic stone rhythm,
 * shaded with sunlit top-left bevels, micro-textured faces, and recessed dark mortar crevices.
 */
function paintCobblestone(api: TileCanvasApi, seed: number, mossy = false): void {
  // Deterministic stone cells on a 32x32 toroidal grid matching Minecraft cobblestone proportions
  const stones: Array<[number, number, number, number, number]> = [
    // [cx, cy, rx, ry, toneOffset]
    [4, 3, 5.2, 3.6, 6],
    [14, 3, 6.0, 3.6, -4],
    [25, 3, 6.2, 3.8, 9],
    [9, 10, 5.8, 3.8, 3],
    [20, 10, 5.6, 3.6, -6],
    [30, 10, 5.4, 3.7, 5],
    [3, 17, 5.4, 3.9, -5],
    [13, 17, 6.0, 3.8, 8],
    [24, 17, 5.8, 3.7, -2],
    [7, 24, 5.8, 3.7, 7],
    [18, 24, 5.8, 3.8, -4],
    [28, 24, 5.4, 3.7, 2],
    [2, 30, 5.2, 3.4, 4],
    [12, 30, 5.6, 3.4, -5],
    [22, 30, 5.8, 3.4, 6],
  ];

  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      // Find closest & second-closest stone center toroidally (weighted elliptical Voronoi)
      let d1 = 99;
      let d2 = 99;
      let bestTone = 0;
      let bestDx = 0;
      let bestDy = 0;
      const warpX = (valueNoise2D(x / 5, y / 5, 8, seed + 13) - 0.5) * 1.35;
      const warpY = (valueNoise2D(x / 5, y / 5, 8, seed + 27) - 0.5) * 1.15;

      for (let i = 0; i < stones.length; i++) {
        const [sx, sy, rx, ry, tone] = stones[i];
        let dx = x + warpX - sx;
        let dy = y + warpY - sy;
        if (dx > 16) dx -= 32;
        if (dx < -16) dx += 32;
        if (dy > 16) dy -= 32;
        if (dy < -16) dy += 32;
        const d = Math.hypot(dx / rx, dy / ry);
        if (d < d1) {
          d2 = d1;
          d1 = d;
          bestTone = tone;
          bestDx = dx / rx;
          bestDy = dy / ry;
        } else if (d < d2) {
          d2 = d;
        }
      }

      const seamDist = d2 - d1;
      const grain = (api.rnd(x, y, seed + 51) - 0.5) * 11 + (api.fbm(x, y, 6, seed + 61) - 0.5) * 12;

      if (seamDist < 0.13) {
        // Recessed cobblestone mortar crack (natural dark gray, not black)
        const mortar = clampByte(92 + grain * 0.55);
        api.px(x, y, `rgb(${mortar},${mortar},${mortar})`, 92, 0.93);
      } else {
        // Raised sculpted cobble face with top-left catchlight & bottom-right bevel shadow
        const bevel = (-bestDx * 0.42 - bestDy * 0.68) * 16;
        const rimBoost = seamDist < 0.25 ? (bevel > 0 ? 9 : -10) : 0;
        const lum = clampByte(132 + bestTone + bevel + rimBoost + grain);
        const h = clampByte(142 + Math.min(1, seamDist * 2.2) * 30 + bevel * 0.6);
        api.px(x, y, `rgb(${lum},${lum},${lum})`, h, 0.85);
      }

      if (mossy) {
        const mossPatch = api.fbm(x, y, 5, seed + 91);
        const fineM = api.rnd(x, y, seed + 97);
        const inMortar = seamDist < 0.24;
        if ((inMortar && mossPatch > 0.36 && fineM > 0.25) || (mossPatch > 0.59 && fineM > 0.28)) {
          const mCol =
            fineM > 0.72 ? '#6ca148' : fineM > 0.38 ? '#528336' : '#3c6626';
          api.px(x, y, shiftRgb(mCol, (fineM - 0.5) * 12), inMortar ? 124 : 158, 0.93);
        }
      }
    }
  }
}

/**
 * Faithful-32+ Minecraft Leaf Canopy: overlapping crisp 32x32 miniature foliage tufts
 * with sunlit upper leaf clusters, shaded inner clusters, and organic cutout breathing holes.
 */
function paintLeafCanopy(
  api: TileCanvasApi,
  darkHex: string,
  midHex: string,
  brightHex: string,
  tipHex: string,
  seed: number,
): void {
  // Base sparse leafy clusters with crisp alpha=0 Minecraft canopy holes
  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      const f = api.fbm(x, y, 5, seed);
      const cell = worleyNoise2D(x / 5.5, y / 5.5, 6, seed + 13);
      const fine = api.rnd(x, y, seed + 29);
      // Organic cutout gaps (~18% transparent holes so sunlight filters through trees)
      if (f < 0.27 && cell > 0.34 && fine < 0.76) continue;
      // Layered 32x32 leaf cluster shading
      const leafVal = f * 0.52 + (1 - cell) * 0.28 + fine * 0.2;
      const jitter = (fine - 0.5) * 10;
      if (leafVal > 0.72) {
        api.px(x, y, shiftRgb(tipHex, jitter, 3), 178, 0.84);
      } else if (leafVal > 0.54) {
        api.px(x, y, shiftRgb(brightHex, jitter, 2), 156, 0.86);
      } else if (leafVal > 0.36) {
        api.px(x, y, shiftRgb(midHex, jitter), 134, 0.89);
      } else {
        api.px(x, y, shiftRgb(darkHex, jitter), 108, 0.92);
      }
    }
  }
  // Crisp individual overlapping 3x3 leaf Sprigs for unmistakable Faithful-32 Minecraft texture
  for (let i = 0; i < 26; i++) {
    const lx = Math.floor(api.rnd(i, 0, seed + 71) * TILE_PX);
    const ly = Math.floor(api.rnd(0, i, seed + 73) * TILE_PX);
    const lit = api.rnd(i, i, seed + 79) > 0.45;
    const put = (dx: number, dy: number, col: string, h: number) => {
      const px = (lx + dx + TILE_PX) % TILE_PX;
      const py = (ly + dy + TILE_PX) % TILE_PX;
      api.px(px, py, col, h, 0.85);
    };
    put(0, 0, lit ? tipHex : brightHex, 184);
    put(1, 0, lit ? brightHex : midHex, 168);
    put(0, 1, lit ? brightHex : midHex, 164);
    put(1, 1, midHex, 146);
    put(2, 1, darkHex, 122);
    put(1, 2, darkHex, 118);
  }
}

/**
 * Faithful-32+ Minecraft Woven Wool: soft 32x32 cross-woven knitted yarn fibers.
 */
function paintWoolWeave(api: TileCanvasApi, baseHex: string, seed: number): void {
  const [br, bg, bb] = parseHex(baseHex);
  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      const cellX = x % 4;
      const cellY = y % 4;
      const warpOver = ((x >> 2) + (y >> 2)) % 2 === 0;
      const threadProfile = warpOver
        ? Math.sin(((cellX + 0.5) / 4) * Math.PI)
        : Math.sin(((cellY + 0.5) / 4) * Math.PI);
      const fuzz = (api.rnd(x, y, seed) - 0.5) * 14 + (api.fbm(x, y, 6, seed + 17) - 0.5) * 10;
      const delta = (threadProfile - 0.55) * 24 + fuzz;
      const h = clampByte(116 + threadProfile * 46 + (api.rnd(x, y, seed + 5) - 0.5) * 10);
      api.px(
        x,
        y,
        `rgb(${clampByte(br + delta)},${clampByte(bg + delta)},${clampByte(bb + delta)})`,
        h,
        0.95,
      );
    }
  }
}

/**
 * Faithful-32+ Minecraft Log End-Grain (Top/Bottom): bark rim + dark cambium + concentric growth rings.
 */
function paintLogTop32(
  api: TileCanvasApi,
  bark: { base: string; light: string; dark: string; innerEdge: string },
  wood: { base: string; light: string; dark: string },
  seed: number,
): void {
  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      const dx = Math.abs(x - 15.5);
      const dy = Math.abs(y - 15.5);
      const boxDist = Math.max(dx, dy);
      const radDist = Math.hypot(dx, dy);
      const n = (api.rnd(x, y, seed) - 0.5) * 12;
      if (boxDist >= 13.0) {
        const b = api.fbm(x, y, 4, seed + 3);
        const col = b > 0.6 ? bark.light : b < 0.34 ? bark.dark : bark.base;
        api.px(x, y, shiftRgb(col, n), clampByte(142 + b * 24), 0.88);
      } else if (boxDist >= 11.8) {
        api.px(x, y, shiftRgb(bark.innerEdge, n * 0.6), 104, 0.9);
      } else {
        // Blended rounded-square Minecraft growth rings
        const ringCoord = radDist * 0.62 + boxDist * 0.38;
        const ringWave = Math.sin(ringCoord * 1.95 + api.fbm(x, y, 6, seed + 9) * 1.1);
        const col =
          ringCoord < 2.2
            ? wood.dark
            : ringWave > 0.35
              ? wood.light
              : ringWave < -0.35
                ? wood.dark
                : wood.base;
        api.px(x, y, shiftRgb(col, n * 0.8), clampByte(132 + ringWave * 16), 0.82);
      }
    }
  }
}

/**
 * Faithful-32+ Minecraft Vertical Bark (Oak / Spruce): natural undulating fibrous vertical
 * bark ridges & crevices at full 32x32 detail — zero harsh zebra stripes!
 */
function paintLogSide32(
  api: TileCanvasApi,
  bark: { base: string; light: string; dark: string; crevice: string },
  seed: number,
): void {
  const [br, bg, bb] = parseHex(bark.base);
  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      // Vertically elongated interlocking bark ridges + subtle horizontal bark breaks
      const ridge = ridgeNoise2D(x / 3.4, y / 10.5, 16, seed);
      const furrow = valueNoise2D(x / 4.2, y / 12.0, 8, seed + 19);
      const knot = api.fbm(x, y, 6, seed + 31);
      const fine = (api.rnd(x, y, seed + 47) - 0.5) * 10;
      const v = ridge * 0.58 + furrow * 0.27 + knot * 0.15;

      let col: string;
      let h: number;
      if (v < 0.24) {
        col = shiftRgb(bark.crevice, fine * 0.6);
        h = 104;
      } else if (v < 0.46) {
        col = shiftRgb(bark.dark, fine * 0.8);
        h = 122;
      } else if (v > 0.7) {
        col = shiftRgb(bark.light, fine * 0.9);
        h = 160;
      } else {
        const d = (v - 0.55) * 20 + fine;
        col = `rgb(${clampByte(br + d)},${clampByte(bg + d * 0.92)},${clampByte(bb + d * 0.84)})`;
        h = clampByte(136 + (v - 0.5) * 36);
      }
      api.px(x, y, col, h, 0.89);
    }
  }
}

/**
 * Faithful-32+ Minecraft Mineral Block (Iron, Gold, Diamond, Emerald):
 * Multi-step chamfered specular border, authentic inner luster & subtle brushed/crystalline sheen.
 */
function paintMineralBlock32(
  api: TileCanvasApi,
  palette: { highlight: string; light: string; base: string; bevel: string; midDark: string; dark: string },
  seed: number,
  rough = 0.22,
  metal = 0.78,
  emeraldCut = false,
): void {
  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      const minE = Math.min(x, y);
      const maxE = Math.max(x, y);
      const fine = (api.rnd(x, y, seed) - 0.5) * 8;
      if (minE === 0) {
        api.px(x, y, palette.highlight, 196, rough * 0.78, metal);
      } else if (maxE === 31) {
        api.px(x, y, palette.dark, 96, rough * 1.15, metal * 0.9);
      } else if (minE <= 2) {
        api.px(x, y, shiftRgb(palette.light, fine * 0.5), 178, rough * 0.88, metal);
      } else if (maxE >= 29) {
        api.px(x, y, shiftRgb(palette.midDark, fine * 0.5), 112, rough * 1.08, metal * 0.92);
      } else if (minE === 3 || maxE === 28) {
        api.px(x, y, palette.bevel, 132, rough, metal);
      } else if (emeraldCut) {
        // Iconic stepped concentric Minecraft Emerald Block cut
        const ring = Math.max(Math.abs(x - 15.5), Math.abs(y - 15.5));
        const topLeft = x + y < 31;
        const col =
          ring < 4.5
            ? topLeft
              ? palette.highlight
              : palette.light
            : ring < 7.2
              ? topLeft
                ? palette.light
                : palette.midDark
              : ring < 10.2
                ? topLeft
                  ? palette.base
                  : palette.bevel
                : palette.base;
        api.px(x, y, shiftRgb(col, fine * 0.6), clampByte(192 - ring * 5), rough, metal);
      } else {
        // Classic Minecraft diagonal sheen across brushed iron / gleaming gold / faceted diamond
        const diag = Math.abs(x - y);
        const glint = diag <= 2 && x >= 7 && x <= 24;
        const secondaryGlint = Math.abs(x - y - 9) <= 1 && x >= 14 && x <= 26;
        const col = glint
          ? palette.highlight
          : secondaryGlint || api.fbm(x, y, 6, seed + 9) > 0.62
            ? palette.light
            : palette.base;
        api.px(
          x,
          y,
          shiftRgb(col, fine),
          glint ? 186 : 156,
          glint ? rough * 0.72 : rough,
          metal,
        );
      }
    }
  }
}

const TILE_PAINTERS: Record<number, TilePainter> = {
  [TILE.GRASS_TOP]: (api) => {
    // Faithful-32+ Minecraft Plains Meadow Grass: natural calm greens with crisp 32x32 turf micro-blades
    const [br, bg, bb] = parseHex('#5c8f3c');
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const clump = api.fbm(x, y, 5, 202);
        const blades = ridgeNoise2D(x / 3.2, y / 3.2, 10, 207);
        const fine = (api.rnd(x, y, 211) - 0.5) * 14;
        const delta = (clump - 0.5) * 24 + (blades - 0.5) * 18 + fine;
        const warm = (api.fbm(x, y, 8, 219) - 0.5) * 7;
        const r = clampByte(br + delta * 0.84 + warm);
        const g = clampByte(bg + delta * 1.04 + warm * 0.45);
        const b = clampByte(bb + delta * 0.62 - warm * 0.35);
        const h = clampByte(122 + clump * 24 + blades * 20);
        api.px(x, y, `rgb(${r},${g},${b})`, h, 0.9);
      }
    }
  },

  [TILE.GRASS_SIDE]: (api) => {
    // Faithful-32+ Minecraft Grass Side: authentic earthy dirt + lush 32x32 hanging grass fringe
    TILE_PAINTERS[TILE.DIRT](api);
    const [gr, gg, gb] = parseHex('#5d923d');
    for (let x = 0; x < TILE_PX; x++) {
      // Iconic organic stepped Minecraft grass overhang (5..11px at 32x32 resolution)
      const wave = valueNoise2D(x / 3.2, 0.5, 10, 303);
      const blade = api.rnd(x, 0, 307);
      const depth = 5 + Math.floor(wave * 5 + blade * 2.2);
      for (let y = 0; y < depth; y++) {
        const fine = (api.rnd(x, y, 311) - 0.5) * 12;
        const topRim = y <= 1 ? 10 : 0;
        const tipShade = y === depth - 1 ? -14 : y === depth - 2 ? -5 : 0;
        const d = topRim + tipShade + fine;
        api.px(
          x,
          y,
          `rgb(${clampByte(gr + d * 0.85)},${clampByte(gg + d * 1.05)},${clampByte(gb + d * 0.65)})`,
          clampByte(158 - y * 2 + (y === depth - 1 ? -10 : 6)),
          0.88,
        );
      }
      // Subtle 1-2px dark contact shadow cast by overhanging grass onto the soil below
      if (depth < TILE_PX) {
        api.px(x, depth, '#5b3f29', 102, 0.94);
      }
      if (depth + 1 < TILE_PX && api.rnd(x, 2, 317) > 0.45) {
        api.px(x, depth + 1, '#6d4d34', 112, 0.92);
      }
    }
  },

  [TILE.DIRT]: (api) => {
    // Faithful-32+ Minecraft Earthy Soil: layered warm loam clumps + classic subtle Minecraft pebbles
    const [br, bg, bb] = parseHex('#855f42');
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const clod = api.fbm(x, y, 5, 101);
        const fine = (api.rnd(x, y, 107) - 0.5) * 14;
        const delta = (clod - 0.5) * 32 + fine;
        const r = clampByte(br + delta);
        const g = clampByte(bg + delta * 0.86);
        const b = clampByte(bb + delta * 0.72);
        const h = clampByte(118 + clod * 36 + fine * 0.5);
        api.px(x, y, `rgb(${r},${g},${b})`, h, 0.92);
      }
    }
    // Iconic tiny Minecraft dirt pebbles & dark root flecks (2x2 shaded stones)
    const pebbles: Array<[number, number]> = [
      [4, 6], [19, 4], [26, 12], [11, 16], [22, 23], [6, 26], [15, 28],
    ];
    for (const [px, py] of pebbles) {
      api.px(px, py, '#a09990', 158, 0.86);
      api.px(px + 1, py, '#888078', 148, 0.88);
      api.px(px, py + 1, '#7c746c', 142, 0.88);
      api.px(px + 1, py + 1, '#5c422c', 112, 0.92);
    }
  },

  [TILE.STONE]: (api) => {
    paintStoneBase(api, 404);
  },

  [TILE.COBBLESTONE]: (api) => {
    paintCobblestone(api, 500, false);
  },

  [TILE.OAK_LOG_SIDE]: (api) => {
    paintLogSide32(
      api,
      { base: '#755c3e', light: '#8b704e', dark: '#634d33', crevice: '#4f3c26' },
      802,
    );
  },

  [TILE.OAK_LOG_TOP]: (api) => {
    paintLogTop32(
      api,
      { base: '#755c3e', light: '#8a6f4d', dark: '#5e4930', innerEdge: '#4b3822' },
      { base: '#b99660', light: '#caa873', dark: '#967546' },
      801,
    );
  },

  [TILE.OAK_LEAVES]: (api) => {
    paintLeafCanopy(api, '#315c1e', '#43772a', '#558e38', '#68a247', 820);
  },

  [TILE.OAK_PLANKS]: (api) => {
    paintOakPlanks(api, 810);
  },

  [TILE.SAND]: (api) => {
    // Faithful-32+ Minecraft Desert Sand: warm golden cream with delicate wind-swept dune ripples
    const [br, bg, bb] = parseHex('#ded29c');
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const ripple = ridgeNoise2D(x / 9, y / 5.5, 8, 701);
        const f = api.fbm(x, y, 6, 703);
        const grain = (api.rnd(x, y, 709) - 0.5) * 12;
        const delta = (ripple - 0.5) * 14 + (f - 0.5) * 14 + grain;
        const r = clampByte(br + delta);
        const g = clampByte(bg + delta * 0.94);
        const b = clampByte(bb + delta * 0.78);
        api.px(x, y, `rgb(${r},${g},${b})`, clampByte(122 + ripple * 22 + f * 12), 0.9);
      }
    }
  },

  [TILE.WATER]: (api) => {
    // Smooth 32x32 layered Minecraft rippling water caustics
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const w1 = valueNoise2D(x / 5.5, y / 4.2, 8, 850);
        const w2 = ridgeNoise2D(x / 6.5, y / 6.5, 8, 853);
        const v = w1 * 0.55 + w2 * 0.45;
        const r = clampByte(38 + v * 42);
        const g = clampByte(106 + v * 58);
        const b = clampByte(208 + v * 44);
        const a = v > 0.74 ? 0.86 : 0.8;
        api.px(x, y, `rgba(${r},${g},${b},${a})`, clampByte(118 + v * 34), 0.12);
      }
    }
  },

  [TILE.BEDROCK]: (api) => {
    // Iconic dark high-contrast fractured Minecraft Bedrock
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const cell = worleyNoise2D(x / 5, y / 5, 6, 610);
        const f = api.fbm(x, y, 4, 611);
        const fine = (api.rnd(x, y, 613) - 0.5) * 20;
        const lum = clampByte(26 + (cell > 0.46 ? 56 : 0) + f * 48 + fine);
        api.px(x, y, `rgb(${lum},${lum},${lum})`, clampByte(96 + lum * 0.8), 0.92);
      }
    }
  },

  [TILE.COAL_ORE]: (api) => paintOreTile(api, '#121212', '#242424', '#383838', '#4d4d4d', 0.52, 830),
  [TILE.IRON_ORE]: (api) => paintOreTile(api, '#9b7054', '#cfa78a', '#ebc9b0', '#fff0df', 0.34, 831),
  [TILE.GOLD_ORE]: (api) => paintOreTile(api, '#b58412', '#f2cb32', '#ffef85', '#fff9c4', 0.22, 832, '#5a410b'),
  [TILE.DIAMOND_ORE]: (api) => paintOreTile(api, '#149a90', '#3ee4d6', '#9efff7', '#e8ffff', 0.18, 833, '#177c85'),

  [TILE.GLASS]: (api) => {
    // Ultra-clean 32x32 Faithful Minecraft Glass: crisp framed cyan-white border & diagonal glints
    api.rect(2, 2, 28, 28, 'rgba(205,242,252,0.12)', 128, 0.12);
    // Outer 1px rim & 1px inner bevel
    api.rect(0, 0, TILE_PX, 1, '#c8edf5', 164, 0.16);
    api.rect(0, 0, 1, TILE_PX, '#c8edf5', 164, 0.16);
    api.rect(0, 31, TILE_PX, 1, '#93c9d8', 132, 0.18);
    api.rect(31, 0, 1, TILE_PX, '#93c9d8', 132, 0.18);
    api.rect(1, 1, 30, 1, '#a7d8e5', 148, 0.16);
    api.rect(1, 1, 1, 30, '#a7d8e5', 148, 0.16);
    api.rect(1, 30, 30, 1, '#7fb8c8', 126, 0.18);
    api.rect(30, 1, 1, 30, '#7fb8c8', 126, 0.18);
    // Crisp Minecraft diagonal specular sheen streaks
    const streaks: Array<[number, number, number]> = [
      [4, 7, 4], [5, 10, 5], [22, 24, 4], [24, 26, 3],
    ];
    for (const [sx, sy, len] of streaks) {
      for (let i = 0; i < len; i++) {
        api.px(sx + i, sy - i, 'rgba(242,252,255,0.88)', 160, 0.08);
      }
    }
  },

  [TILE.BRICKS]: (api) => {
    // Faithful-32+ Minecraft Running-Bond Terracotta Bricks with 1px recessed mortar
    fillLayeredNoise(api, '#c2bbb1', 6, 4, 929, 92, 8);
    const brickTones = ['#a34d3d', '#964435', '#ad5544', '#8b3d30'];
    for (let row = 0; row < 4; row++) {
      const y0 = row * 8;
      const offset = (row % 2) * 8;
      for (let ly = 0; ly < 7; ly++) {
        const y = y0 + ly;
        for (let x = 0; x < TILE_PX; x++) {
          const bx = (x + offset) % 16;
          if (bx === 0) continue; // 1px vertical mortar seam
          const brickId = Math.floor(((x + offset) % 32) / 16) + row * 2;
          const base = brickTones[brickId % brickTones.length];
          const n = (api.rnd(x, y, 931 + row) - 0.5) * 14 + (api.fbm(x, y, 5, 933) - 0.5) * 12;
          const topEdge = ly === 0 || bx === 1 ? 11 : 0;
          const botEdge = ly === 6 || bx === 15 ? -13 : 0;
          const h = ly === 0 ? 164 : ly === 6 ? 128 : 148;
          api.px(x, y, shiftRgb(base, n + topEdge + botEdge, 3), h, 0.84);
        }
      }
    }
  },

  [TILE.CRAFTING_TOP]: (api) => {
    // Faithful-32+ Minecraft Crafting Table Top: warm oak border + beveled 3x3 crafting grid
    fillLayeredNoise(api, '#a97a44', 10, 5, 870, 140, 10);
    // 2px dark oak outer frame
    api.rect(0, 0, TILE_PX, 2, '#694722', 164);
    api.rect(0, 30, TILE_PX, 2, '#5c3d1c', 132);
    api.rect(0, 0, 2, TILE_PX, '#694722', 164);
    api.rect(30, 0, 2, TILE_PX, '#5c3d1c', 132);
    api.rect(2, 2, 28, 1, '#c7995e', 168);
    api.rect(2, 2, 1, 28, '#c7995e', 168);
    // Crisp 3x3 recessed crafting grid slots (at x/y = 11 and 20)
    for (const g of [11, 20]) {
      api.rect(g, 2, 1, 28, '#4f3316', 92);
      api.rect(g + 1, 2, 1, 28, '#c7985e', 152);
      api.rect(2, g, 28, 1, '#4f3316', 92);
      api.rect(2, g + 1, 28, 1, '#c7985e', 152);
    }
  },

  [TILE.CRAFTING_SIDE]: (api) => {
    // Faithful-32+ Minecraft Crafting Table Side: 32x32 oak planks + wooden lip + saw & hammer
    paintOakPlanks(api, 871);
    // Darker oak workbench tabletop overhang (y = 0..6)
    api.rect(0, 0, TILE_PX, 5, '#734e26', 166);
    api.rect(0, 0, TILE_PX, 1, '#946836', 176);
    api.rect(0, 5, TILE_PX, 2, '#4d3216', 102);
    // Hanging iron saw on left (x 5..11, y 9..22)
    api.rect(6, 9, 4, 2, '#5c3b1c', 166);
    api.rect(5, 11, 2, 3, '#784f27', 164);
    api.rect(9, 11, 2, 3, '#784f27', 164);
    api.rect(6, 13, 4, 9, '#b8c2cc', 176, 0.34, 0.72);
    api.rect(6, 13, 1, 9, '#e2eaf2', 186, 0.24, 0.8);
    for (let ty = 14; ty < 22; ty += 2) {
      api.px(10, ty, '#dce4ec', 172, 0.3, 0.75);
    }
    // Hanging blacksmith hammer on right (x 19..26, y 10..23)
    api.rect(19, 10, 8, 4, '#5e656e', 178, 0.36, 0.74);
    api.rect(19, 10, 8, 1, '#9aa3ad', 188, 0.28, 0.8);
    api.rect(22, 14, 2, 10, '#6e4720', 164, 0.8);
    api.rect(22, 14, 1, 10, '#8f6030', 170, 0.78);
  },

  [TILE.FURNACE_FRONT]: (api) => {
    // Faithful-32+ Minecraft Furnace Front: chiseled stone masonry + arched firebox + glowing embers
    TILE_PAINTERS[TILE.FURNACE_SIDE](api);
    // Upper smelting chamber recess
    api.rect(7, 4, 18, 10, '#363636', 102);
    api.rect(8, 5, 16, 8, '#1e1e1e', 78);
    api.rect(9, 5, 14, 2, '#141414', 68);
    // Stone shelf divider
    api.rect(5, 14, 22, 4, '#8f8f8f', 162);
    api.rect(5, 14, 22, 1, '#adadad', 174);
    api.rect(5, 17, 22, 1, '#595959', 112);
    // Lower fuel firebox with glowing embers & flickering flames
    api.rect(7, 20, 18, 10, '#303030', 100);
    api.rect(8, 21, 16, 8, '#1a1514', 76);
    api.rect(9, 25, 14, 4, '#d94e0c', 132, 0.32);
    api.emitRect(9, 25, 14, 4, '#cf4408');
    api.rect(10, 23, 12, 4, '#ff8c1a', 152, 0.26);
    api.emitRect(10, 23, 12, 4, '#f57e12');
    api.rect(12, 24, 8, 3, '#ffe159', 168, 0.2);
    api.emitRect(12, 24, 8, 3, '#ffd540');
    api.rect(14, 25, 4, 2, '#fff9c4', 180, 0.16);
    api.emitRect(14, 25, 4, 2, '#fff4ad');
  },

  [TILE.FURNACE_SIDE]: (api) => {
    paintStoneBase(api, 881);
    // Chiseled horizontal furnace stone masonry bands
    for (const sy of [0, 10, 20, 31]) {
      api.rect(0, sy, TILE_PX, 1, '#545454', 96);
      if (sy < 31) api.rect(0, sy + 1, TILE_PX, 1, '#9c9c9c', 156);
    }
    api.rect(15, 0, 1, 10, '#5a5a5a', 100);
    api.rect(7, 10, 1, 10, '#5a5a5a', 100);
    api.rect(23, 10, 1, 10, '#5a5a5a', 100);
    api.rect(15, 20, 1, 11, '#5a5a5a', 100);
  },

  [TILE.FURNACE_TOP]: (api) => {
    paintStoneBase(api, 880);
    // Iconic smooth Minecraft furnace top stone slab with mitered inner border
    api.rect(0, 0, TILE_PX, 2, '#5a5a5a', 104);
    api.rect(0, 30, TILE_PX, 2, '#5a5a5a', 104);
    api.rect(0, 0, 2, TILE_PX, '#5a5a5a', 104);
    api.rect(30, 0, 2, TILE_PX, '#5a5a5a', 104);
    api.rect(3, 3, 26, 1, '#a6a6a6', 162);
    api.rect(3, 3, 1, 26, '#a6a6a6', 162);
    api.rect(3, 28, 26, 1, '#666666', 118);
    api.rect(28, 3, 1, 26, '#666666', 118);
  },

  [TILE.SNOW]: (api) => {
    // Crisp winter Minecraft snow with delicate cool blue-white powder contours
    const [br, bg, bb] = parseHex('#f0f6fc');
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const f = api.fbm(x, y, 6, 980);
        const sparkle = api.rnd(x, y, 981) > 0.94 ? 10 : 0;
        const delta = (f - 0.5) * 16 + sparkle;
        api.px(
          x,
          y,
          `rgb(${clampByte(br + delta * 0.85)},${clampByte(bg + delta * 0.95)},${clampByte(bb + delta)})`,
          clampByte(126 + f * 26 + sparkle),
          sparkle > 0 ? 0.52 : 0.94,
        );
      }
    }
  },

  [TILE.SNOW_SIDE]: (api) => {
    TILE_PAINTERS[TILE.DIRT](api);
    for (let x = 0; x < TILE_PX; x++) {
      const wave = valueNoise2D(x / 3.4, 0.5, 10, 333);
      const depth = 6 + Math.floor(wave * 5 + api.rnd(x, 0, 335) * 2);
      for (let y = 0; y < depth; y++) {
        const cool = y === depth - 1 ? -18 : y === depth - 2 ? -8 : 0;
        const n = (api.rnd(x, y, 337) - 0.5) * 8;
        api.px(
          x,
          y,
          `rgb(${clampByte(242 + cool + n)},${clampByte(248 + cool * 0.7 + n)},${clampByte(255 + cool * 0.4 + n)})`,
          clampByte(162 - y * 2),
          0.93,
        );
      }
      if (depth < TILE_PX) api.px(x, depth, '#5b4331', 102, 0.94);
    }
  },

  [TILE.ICE]: (api) => {
    // Translucent Minecraft Glacial Ice with delicate diagonal crystal fractures
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const f = api.fbm(x, y, 6, 985);
        const crack = worleyNoise2D(x / 9, y / 9, 4, 987);
        const diag = Math.abs((x - y + 32) % 16 - 5) <= 0.6 && y > 3 && y < 27;
        const bright = crack < 0.09 || diag;
        const r = clampByte((bright ? 220 : 146) + (f - 0.5) * 22);
        const g = clampByte((bright ? 242 : 198) + (f - 0.5) * 18);
        const b = clampByte((bright ? 255 : 248) + (f - 0.5) * 12);
        api.px(x, y, `rgba(${r},${g},${b},${bright ? 0.9 : 0.8})`, bright ? 168 : 132, bright ? 0.1 : 0.18);
      }
    }
  },

  [TILE.BIRCH_LOG_SIDE]: (api) => {
    // Faithful-32+ Minecraft Birch Bark: creamy papery white bark with dark horizontal lenticel scars
    fillLayeredNoise(api, '#e7e5de', 9, 5, 804, 138, 12);
    const scars: Array<[number, number, number, number]> = [
      [2, 3, 9, 2], [19, 5, 8, 2], [7, 11, 11, 2], [23, 14, 7, 2],
      [1, 19, 8, 2], [14, 21, 10, 2], [5, 27, 11, 2], [22, 28, 7, 2],
    ];
    for (const [sx, sy, sw, sh] of scars) {
      for (let dy = 0; dy < sh; dy++) {
        for (let dx = 0; dx < sw; dx++) {
          const px = (sx + dx) % TILE_PX;
          const py = (sy + dy) % TILE_PX;
          const edge = dx === 0 || dx === sw - 1;
          const col = edge ? '#6e6a62' : dy === 0 ? '#2b2a27' : '#43413c';
          api.px(px, py, col, edge ? 116 : 96, 0.9);
        }
      }
    }
  },

  [TILE.BIRCH_LOG_TOP]: (api) => {
    paintLogTop32(
      api,
      { base: '#e6e5de', light: '#f4f3ee', dark: '#363532', innerEdge: '#807966' },
      { base: '#d9c896', light: '#e8d8aa', dark: '#b5a170' },
      803,
    );
  },

  [TILE.BIRCH_LEAVES]: (api) => {
    paintLeafCanopy(api, '#4b782b', '#669d3f', '#7eb651', '#95ca66', 821);
  },

  [TILE.CACTUS_SIDE]: (api) => {
    // Faithful-32+ Minecraft Fluted Cactus with 32x32 vertical ribs & crisp spines
    for (let x = 0; x < TILE_PX; x++) {
      const rib = Math.sin((x / 8) * Math.PI * 2);
      for (let y = 0; y < TILE_PX; y++) {
        const fine = (api.rnd(x, y, 730) - 0.5) * 10;
        const base = rib > 0.45 ? '#619d3e' : rib < -0.45 ? '#315b1b' : '#4a802d';
        api.px(x, y, shiftRgb(base, fine), clampByte(132 + rib * 28), 0.86);
      }
    }
    // Classic Minecraft black-base cactus spines on rib crests
    for (let rx = 2; rx < TILE_PX; rx += 8) {
      for (let ry = 3; ry < TILE_PX; ry += 7) {
        api.px(rx, ry, '#1c3310', 152);
        api.px(rx + 1, ry, '#dfd7ab', 176);
        api.px(rx, ry + 1, '#254216', 148);
      }
    }
  },

  [TILE.CACTUS_TOP]: (api) => {
    fillLayeredNoise(api, '#4d832f', 9, 4, 732, 134, 12);
    api.rect(0, 0, TILE_PX, 2, '#2d5319', 154);
    api.rect(0, 30, TILE_PX, 2, '#2d5319', 154);
    api.rect(0, 0, 2, TILE_PX, '#2d5319', 154);
    api.rect(30, 0, 2, TILE_PX, '#2d5319', 154);
    api.rect(5, 5, 22, 1, '#68a644', 158);
    api.rect(5, 26, 22, 1, '#68a644', 158);
    api.rect(5, 5, 1, 22, '#68a644', 158);
    api.rect(26, 5, 1, 22, '#68a644', 158);
    api.rect(12, 12, 8, 8, '#376320', 112);
    api.rect(14, 14, 4, 4, '#79ba52', 162);
  },

  [TILE.TALL_GRASS]: (api) => {
    // Graceful 32x32 Minecraft meadow grass blades curving naturally from the soil
    const blades: Array<[number, number, number]> = [
      [5, 16, -2], [9, 24, -1], [13, 21, 0], [16, 26, 1],
      [20, 22, 1], [24, 24, 2], [27, 15, 2], [11, 14, -1], [22, 16, 1],
    ];
    for (const [bx, bh, lean] of blades) {
      for (let i = 0; i < bh; i++) {
        const t = i / bh;
        const y = 31 - i;
        const x = Math.max(1, Math.min(30, Math.round(bx + lean * t * t * 2.2)));
        const col = t > 0.72 ? '#78be4b' : t > 0.35 ? '#569b33' : '#396d20';
        api.px(x, y, col, clampByte(132 + t * 34), 0.86);
        if (t < 0.68 && x + 1 < TILE_PX) {
          api.px(x + 1, y, t > 0.35 ? '#4c8c2c' : '#2f5c1a', clampByte(124 + t * 24), 0.88);
        }
      }
    }
  },

  [TILE.FLOWER_RED]: (api) => {
    // Classic 32x32 Minecraft Poppy: crisp stem, two side leaves, scarlet cup petals & dark stamen
    for (let y = 12; y < 32; y++) {
      const x = 15 + (y > 22 ? 0 : y > 17 ? 1 : 0);
      api.px(x, y, '#4a8c28', 142);
      api.px(x + 1, y, '#386d1d', 132);
    }
    // Side leaves
    api.rect(11, 20, 4, 2, '#5ca334', 148);
    api.rect(10, 19, 3, 2, '#4a8c28', 144);
    api.rect(17, 23, 4, 2, '#5ca334', 148);
    api.rect(19, 22, 3, 2, '#4a8c28', 144);
    // Scarlet poppy blossom (y 4..13, x 10..21)
    api.rect(11, 5, 10, 7, '#c7221a', 158);
    api.rect(12, 4, 8, 9, '#e33126', 166);
    api.rect(10, 6, 12, 5, '#d6281e', 162);
    api.rect(13, 5, 6, 2, '#ff594d', 176);
    // Iconic dark poppy center
    api.rect(14, 7, 4, 3, '#241a1a', 136);
    api.px(15, 8, '#4a3535', 146);
  },

  [TILE.FLOWER_YELLOW]: (api) => {
    // Classic 32x32 Minecraft Dandelion: sunny golden blossom on a tender green stem
    for (let y = 14; y < 32; y++) {
      const x = 15 + (y < 20 ? 1 : 0);
      api.px(x, y, '#4e932a', 142);
      api.px(x + 1, y, '#3b731e', 132);
    }
    api.rect(11, 22, 4, 2, '#5fa636', 148);
    api.rect(17, 25, 4, 2, '#5fa636', 148);
    // Dandelion golden crown
    api.rect(11, 7, 10, 7, '#e6ba1e', 162);
    api.rect(12, 6, 8, 9, '#f7dd36', 170);
    api.rect(10, 8, 12, 5, '#f0ce29', 166);
    api.rect(13, 7, 6, 3, '#fff47d', 180);
    api.rect(14, 10, 4, 2, '#c99312', 148);
  },

  [TILE.BOOKSHELF_SIDE]: (api) => {
    // Faithful-32+ Minecraft Bookshelf: 32x32 oak plank shelves filled with leather-bound tomes
    paintOakPlanks(api, 895);
    const spineColors = ['#a82e26', '#2b589e', '#387d2f', '#c99a26', '#7d4925', '#d9d0b4', '#26807a', '#6c3483'];
    for (const shelfY of [5, 19]) {
      api.rect(0, shelfY, TILE_PX, 10, '#2e1e0e', 88, 0.9);
      let bx = 1;
      while (bx < 30) {
        const bw = 3 + Math.floor(api.rnd(bx, shelfY, 898) * 2);
        if (bx + bw > 31) break;
        const skip = api.rnd(bx, shelfY + 1, 899) < 0.08;
        if (!skip) {
          const col = spineColors[Math.floor(api.rnd(bx, shelfY + 2, 900) * spineColors.length)];
          const topOff = api.rnd(bx, shelfY + 3, 901) > 0.62 ? 1 : 0;
          const bh = 10 - topOff;
          api.rect(bx, shelfY + topOff, bw, bh, col, 154, 0.78);
          api.rect(bx, shelfY + topOff, 1, bh, shiftRgb(col, 16), 162, 0.76);
          api.rect(bx + bw - 1, shelfY + topOff, 1, bh, shiftRgb(col, -20), 134, 0.84);
          // Gold spine band
          api.rect(bx, shelfY + topOff + 2, bw, 1, '#e6d391', 164, 0.5);
          api.rect(bx, shelfY + 8, bw, 1, '#d4c17d', 158, 0.55);
        }
        bx += bw;
      }
      // Shelf divider lip
      api.rect(0, shelfY + 10, TILE_PX, 1, '#c9a36b', 156);
    }
  },

  [TILE.TNT_SIDE]: (api) => {
    // Faithful-32+ Minecraft TNT: crimson dynamite sticks wrapped in crisp white TNT band
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        if (y >= 10 && y <= 21) {
          const bandCol = y === 10 || y === 21 ? '#d4d4ce' : y === 11 || y === 20 ? '#e6e6e0' : '#f4f4ee';
          api.px(x, y, shiftRgb(bandCol, (api.rnd(x, y, 912) - 0.5) * 6), 156, 0.86);
        } else {
          const stickX = x % 6;
          const seam = stickX === 0;
          const highlight = stickX === 2;
          const col = seam ? '#7a1c14' : highlight ? '#e0473a' : '#c43225';
          api.px(x, y, shiftRgb(col, (api.rnd(x, y, 913) - 0.5) * 10), seam ? 96 : highlight ? 166 : 144, 0.82);
        }
      }
    }
    // Crisp 32x32 "TNT" lettering centered on white band
    const drawLetter = (ox: number, rows: string[]) => {
      for (let r = 0; r < rows.length; r++) {
        for (let c = 0; c < rows[r].length; c++) {
          if (rows[r][c] === '#') api.px(ox + c, 12 + r, '#1a1a1a', 162, 0.8);
        }
      }
    };
    const T = ['######', '######', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..'];
    const N = ['##..##', '###.##', '######', '##.###', '##..##', '##..##', '##..##', '##..##'];
    drawLetter(4, T);
    drawLetter(13, N);
    drawLetter(22, T);
  },

  [TILE.TNT_TOP]: (api) => {
    fillLayeredNoise(api, '#852017', 8, 4, 915, 118, 10);
    for (let gy = 2; gy < 30; gy += 6) {
      for (let gx = 2; gx < 30; gx += 6) {
        api.rect(gx, gy, 5, 5, '#c9382a', 154, 0.82);
        api.rect(gx + 1, gy + 1, 3, 3, '#df4b3d', 164, 0.8);
        api.px(gx + 2, gy + 2, '#f2e8c9', 172, 0.85);
      }
    }
    api.rect(12, 12, 8, 8, '#dedede', 162);
    api.rect(14, 14, 4, 4, '#3a3a3a', 124);
  },

  [TILE.GLOWSTONE]: (api) => {
    // Faithful-32+ Minecraft Glowstone: crystalline amber-gold mineral clusters with dark veins & warm bloom
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const cell = worleyNoise2D(x / 6.2, y / 6.2, 5, 920);
        const f = api.fbm(x, y, 5, 921);
        const fine = (api.rnd(x, y, 923) - 0.5) * 14;
        if (cell < 0.14) {
          api.px(x, y, shiftRgb('#6b4110', fine), 96, 0.72);
          api.emit(x, y, '#3b2106');
        } else if (cell > 0.56 || f > 0.68) {
          api.px(x, y, shiftRgb('#fff29c', fine * 0.5), 212, 0.24);
          api.emit(x, y, '#ffe57a');
        } else if (cell > 0.34) {
          api.px(x, y, shiftRgb('#f2c849', fine * 0.7), 178, 0.32);
          api.emit(x, y, '#e0ac30');
        } else {
          api.px(x, y, shiftRgb('#ba7f1e', fine * 0.8), 144, 0.42);
          api.emit(x, y, '#8f5b12');
        }
      }
    }
  },

  [TILE.OBSIDIAN]: (api) => {
    // Faithful-32+ Minecraft Obsidian: volcanic purple-black glass with conchoidal fracture sheen
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const cell = worleyNoise2D(x / 6.5, y / 6.5, 5, 910);
        const f = api.fbm(x, y, 5, 911);
        const fine = (api.rnd(x, y, 913) - 0.5) * 10;
        const base =
          cell < 0.14
            ? '#0a0612'
            : cell > 0.62 && f > 0.5
              ? '#3d2863'
              : f > 0.56
                ? '#261840'
                : '#150d24';
        api.px(x, y, shiftRgb(base, fine), clampByte(112 + cell * 82), 0.32, 0.2);
      }
    }
  },

  [TILE.SANDSTONE_SIDE]: (api) => {
    // Faithful-32+ Minecraft Sandstone: smooth sculpted top cornice + stratified sandy stone base
    TILE_PAINTERS[TILE.SAND](api);
    // Smooth cut upper frieze (y = 0..7)
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const fine = (api.rnd(x, y, 708) - 0.5) * 8;
        const notch = y >= 2 && y <= 5 && x % 8 === 0;
        const base = y === 0 ? '#eee2ae' : y === 7 ? '#b8a363' : notch ? '#c2ae6d' : '#e3d7a1';
        api.px(x, y, shiftRgb(base, fine), y === 7 ? 104 : notch ? 116 : 154, 0.84);
      }
    }
    // Lower masonry stratum seam
    api.rect(0, 21, TILE_PX, 1, '#b8a364', 108, 0.88);
    api.rect(0, 22, TILE_PX, 1, '#ebe0ad', 148, 0.85);
  },

  [TILE.SANDSTONE_TOP]: (api) => {
    TILE_PAINTERS[TILE.SAND](api);
    api.rect(0, 0, TILE_PX, 1, '#c7b575', 118);
    api.rect(0, 31, TILE_PX, 1, '#b8a566', 114);
    api.rect(0, 0, 1, TILE_PX, '#c7b575', 118);
    api.rect(31, 0, 1, TILE_PX, '#b8a566', 114);
  },

  [TILE.TORCH]: (api) => {
    // Crisp 32x32 Minecraft Torch: carved wooden shaft + blazing ember crown
    api.rect(14, 12, 4, 20, '#7d562d', 152, 0.84);
    api.rect(14, 12, 1, 20, '#a17340', 164, 0.82);
    api.rect(17, 12, 1, 20, '#593b1c', 136, 0.88);
    // Flame core
    api.rect(13, 6, 6, 6, '#ff7714', 184, 0.25);
    api.emitRect(13, 6, 6, 6, '#f26a0c');
    api.rect(14, 4, 4, 7, '#ffd638', 214, 0.18);
    api.emitRect(14, 4, 4, 7, '#ffcc29');
    api.rect(15, 5, 2, 4, '#fffce0', 238, 0.1);
    api.emitRect(15, 5, 2, 4, '#fff6bd');
  },

  [TILE.GRAVEL]: (api) => {
    // Faithful-32+ Minecraft Gravel: dense rounded multi-tone river pebbles
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const cell = worleyNoise2D(x / 4.2, y / 4.2, 8, 720);
        const tone = api.fbm(x, y, 4, 721);
        const fine = (api.rnd(x, y, 723) - 0.5) * 14;
        const base =
          cell < 0.14
            ? '#595452'
            : tone > 0.64
              ? '#a19b97'
              : tone < 0.34
                ? '#706a68'
                : '#87817e';
        api.px(x, y, shiftRgb(base, fine), clampByte(102 + cell * 86), 0.92);
      }
    }
  },

  [TILE.WOOL_WHITE]: (api) => paintWoolWeave(api, '#e6e6e3', 990),
  [TILE.WOOL_RED]: (api) => paintWoolWeave(api, '#b02d26', 991),
  [TILE.WOOL_BLUE]: (api) => paintWoolWeave(api, '#365aa8', 992),

  [TILE.BED_TOP]: (api) => {
    paintWoolWeave(api, '#b82e27', 460);
    // Crisp folded white linen sheet + plump stitched pillow
    api.rect(0, 10, TILE_PX, 4, '#ece9e1', 162, 0.92);
    api.rect(0, 13, TILE_PX, 1, '#c9c4b8', 132, 0.94);
    api.rect(0, 0, TILE_PX, 10, '#dedad0', 148, 0.94);
    api.rect(2, 2, 28, 7, '#f7f5f0', 176, 0.92);
    api.rect(2, 8, 28, 1, '#d6d1c5', 144, 0.94);
  },

  [TILE.BED_SIDE]: (api) => {
    paintOakPlanks(api, 470);
    api.rect(0, 0, 10, 10, '#ece9e1', 164, 0.92);
    api.rect(10, 0, 22, 10, '#b82e27', 158, 0.92);
    api.rect(0, 10, TILE_PX, 2, '#91221c', 124, 0.94);
    api.rect(0, 12, TILE_PX, 10, '#a87d46', 148, 0.82);
    api.rect(4, 22, 24, 10, '#3e2712', 92, 0.9);
    api.rect(0, 22, 4, 10, '#785027', 162, 0.84);
    api.rect(28, 22, 4, 10, '#785027', 162, 0.84);
  },

  [TILE.CHEST_TOP]: (api) => {
    // Faithful-32+ Minecraft Oak Chest Top with dark framed timber banding & recessed wood slats
    fillLayeredNoise(api, '#a37534', 9, 4, 890, 142, 10);
    for (const sy of [8, 16, 24]) api.rect(3, sy, 26, 1, '#78521e', 112);
    api.rect(0, 0, TILE_PX, 3, '#543712', 168);
    api.rect(0, 29, TILE_PX, 3, '#472e0e', 152);
    api.rect(0, 0, 3, TILE_PX, '#543712', 168);
    api.rect(29, 0, 3, TILE_PX, '#472e0e', 152);
    api.rect(3, 3, 26, 1, '#c7964c', 166);
    api.rect(3, 3, 1, 26, '#c7964c', 166);
  },

  [TILE.CHEST_SIDE]: (api) => {
    fillLayeredNoise(api, '#a17332', 9, 4, 891, 142, 10);
    for (const sx of [8, 16, 24]) api.rect(sx, 3, 1, 26, '#7a5420', 114);
    api.rect(0, 0, TILE_PX, 3, '#543712', 168);
    api.rect(0, 29, TILE_PX, 3, '#472e0e', 152);
    api.rect(0, 0, 3, TILE_PX, '#543712', 168);
    api.rect(29, 0, 3, TILE_PX, '#472e0e', 152);
    // Chest lid parting seam
    api.rect(0, 10, TILE_PX, 2, '#3b250a', 86);
    api.rect(3, 12, 26, 1, '#c7964c', 162);
  },

  [TILE.CHEST_FRONT]: (api) => {
    TILE_PAINTERS[TILE.CHEST_SIDE](api);
    // Beveled 3D iron/silver chest clasp centered across lid seam
    api.rect(12, 8, 8, 9, '#4c5259', 184, 0.34, 0.72);
    api.rect(13, 9, 6, 7, '#d8dde3', 208, 0.22, 0.84);
    api.rect(13, 9, 6, 2, '#ffffff', 226, 0.14, 0.9);
    api.rect(15, 13, 2, 2, '#3c4045', 152, 0.4, 0.65);
  },

  [TILE.DOOR_CLOSED]: (api) => {
    // Faithful-32+ Minecraft Oak Door: solid carved panels + 6 crisp transparent upper window panes + iron handle
    paintOakPlanks(api, 876);
    // Heavy outer oak stiles & rails
    api.rect(0, 0, TILE_PX, 3, '#6b4a24', 166);
    api.rect(0, 29, TILE_PX, 3, '#5c3e1d', 154);
    api.rect(0, 0, 3, TILE_PX, '#6b4a24', 166);
    api.rect(29, 0, 3, TILE_PX, '#5c3e1d', 154);
    api.rect(3, 17, 26, 3, '#6b4a24', 162);
    // Recessed lower timber panel
    api.rect(5, 21, 22, 7, '#8c6334', 118);
    api.rect(6, 22, 20, 5, '#a37640', 132);
    // Iron handle & escutcheon
    api.rect(23, 18, 4, 4, '#3a3f45', 186, 0.34, 0.74);
    api.rect(24, 19, 2, 2, '#7d858f', 198, 0.26, 0.82);
    // 6 crisp transparent window cutouts in upper door half
    for (const wy of [5, 11]) {
      for (const wx of [5, 12, 22]) {
        const ww = wx === 12 ? 8 : 5;
        api.clearRect(wx, wy, ww, 4);
      }
    }
  },

  [TILE.DOOR_OPEN]: (api) => {
    api.rect(0, 0, TILE_PX, 3, '#6b4a24', 164);
    api.rect(0, 0, 3, TILE_PX, '#8c6334', 164);
    api.rect(29, 0, 3, TILE_PX, '#745028', 164);
    api.rect(1, 18, 2, 4, '#3a3f45', 182, 0.34, 0.72);
  },

  [TILE.FARMLAND]: (api) => {
    // Rich 32x32 tilled moist Minecraft farmland furrows
    for (let y = 0; y < TILE_PX; y++) {
      const furrowPhase = Math.sin(((y % 8) / 8) * Math.PI * 2);
      for (let x = 0; x < TILE_PX; x++) {
        const f = api.fbm(x, y, 5, 808);
        const fine = (api.rnd(x, y, 809) - 0.5) * 14;
        const base = furrowPhase > 0.35 ? '#5c3c22' : furrowPhase < -0.45 ? '#261509' : '#432915';
        api.px(x, y, shiftRgb(base, (f - 0.5) * 16 + fine), clampByte(126 + furrowPhase * 42), 0.9);
      }
    }
  },

  [TILE.WHEAT_0]: (api) => {
    const xs = [4, 9, 14, 19, 24, 28];
    for (let i = 0; i < xs.length; i++) {
      const h = 6 + (i % 3) * 2;
      api.rect(xs[i], 32 - h, 2, h, '#48992e', 148);
      api.rect(xs[i], 32 - h, 2, 2, '#7ed64d', 164);
    }
  },

  [TILE.WHEAT_1]: (api) => {
    const xs = [3, 8, 13, 18, 23, 28];
    for (let i = 0; i < xs.length; i++) {
      const h = 14 + (i % 2) * 4;
      api.rect(xs[i], 32 - h, 2, h, '#679c32', 148);
      api.rect(xs[i], 32 - h, 2, 5, '#c9d44c', 166);
    }
  },

  [TILE.WHEAT_2]: (api) => {
    const xs = [3, 8, 13, 18, 23, 28];
    for (let i = 0; i < xs.length; i++) {
      const h = 22 + (i % 3) * 3;
      api.rect(xs[i], 32 - h, 2, h, '#a6812a', 148);
      api.rect(xs[i] - 1, 32 - h, 4, 8, '#deb33e', 166);
      api.rect(xs[i], 32 - h, 2, 3, '#fae06b', 178);
    }
  },

  [TILE.LAVA]: (api) => {
    // Rich 32x32 molten Minecraft lava cells with glowing golden veins & dark basalt crusts
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const cell = worleyNoise2D(x / 6.5, y / 6.5, 5, 860);
        const flow = api.fbm(x, y, 5, 861);
        const v = (1 - cell) * 0.58 + flow * 0.42;
        let col: string;
        let em: string;
        if (v > 0.76) {
          col = '#ffeb5c';
          em = '#ffe347';
        } else if (v > 0.6) {
          col = '#ffa324';
          em = '#f59218';
        } else if (v > 0.44) {
          col = '#eb6210';
          em = '#db540b';
        } else if (v > 0.3) {
          col = '#c43608';
          em = '#a82a06';
        } else {
          col = '#7a1904';
          em = '#5c1002';
        }
        api.px(x, y, col, clampByte(116 + v * 72), 0.28);
        api.emit(x, y, em);
      }
    }
  },

  [TILE.LADDER]: (api) => {
    // Crisp 32x32 oak ladder side rails + 4 beveled rungs
    api.rect(4, 0, 4, TILE_PX, '#9c733e', 158);
    api.rect(4, 0, 1, TILE_PX, '#c4985a', 168);
    api.rect(7, 0, 1, TILE_PX, '#6e4d23', 132);
    api.rect(24, 0, 4, TILE_PX, '#9c733e', 158);
    api.rect(24, 0, 1, TILE_PX, '#c4985a', 168);
    api.rect(27, 0, 1, TILE_PX, '#6e4d23', 132);
    for (const ry of [4, 12, 20, 28]) {
      api.rect(4, ry, 24, 3, '#a67b44', 164);
      api.rect(4, ry, 24, 1, '#cca164', 174);
      api.rect(4, ry + 2, 24, 1, '#6b4a21', 124);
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
    // Faithful-32+ Minecraft Netherrack: bumpy deep crimson volcanic rock
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const cell = worleyNoise2D(x / 5.5, y / 5.5, 6, 940);
        const f = api.fbm(x, y, 5, 941);
        const fine = (api.rnd(x, y, 943) - 0.5) * 16;
        const base =
          cell < 0.14
            ? '#471919'
            : f > 0.66
              ? '#8c3c3c'
              : f < 0.34
                ? '#5c2222'
                : '#732e2e';
        api.px(x, y, shiftRgb(base, fine, 4), clampByte(104 + cell * 74), 0.88);
      }
    }
  },

  [TILE.SOUL_SAND]: (api) => {
    fillLayeredNoise(api, '#4f3b2f', 12, 6, 650, 128, 18);
    // Iconic hollow soul faces sculpted into the 32x32 soil
    const faces: Array<[number, number]> = [[4, 4], [19, 6], [9, 18], [22, 20]];
    for (const [fx, fy] of faces) {
      api.rect(fx, fy + 2, 2, 2, '#241811', 86);
      api.rect(fx + 4, fy + 2, 2, 2, '#241811', 86);
      api.rect(fx + 1, fy + 5, 4, 3, '#1c120c', 78);
    }
  },

  [TILE.NETHER_BRICKS]: (api) => {
    fillLayeredNoise(api, '#1c0c12', 5, 3, 660, 88, 6);
    for (let row = 0; row < 4; row++) {
      const y0 = row * 8;
      const offset = (row % 2) * 8;
      for (let ly = 0; ly < 7; ly++) {
        const y = y0 + ly;
        for (let x = 0; x < TILE_PX; x++) {
          const bx = (x + offset) % 16;
          if (bx === 0) continue;
          const n = (api.rnd(x, y, 661 + row) - 0.5) * 14;
          const edge = ly === 0 ? 10 : ly === 6 ? -10 : 0;
          api.px(x, y, shiftRgb('#3d1e27', n + edge, 2), ly === 0 ? 160 : 144, 0.72);
        }
      }
    }
  },

  [TILE.QUARTZ_ORE]: (api) => {
    TILE_PAINTERS[TILE.NETHERRACK](api);
    const veins: Array<[number, number]> = [[5, 5], [20, 4], [12, 15], [23, 19], [6, 24]];
    for (const [ox, oy] of veins) {
      api.rect(ox, oy, 5, 4, '#d9cfc0', 178, 0.34, 0.16);
      api.rect(ox, oy, 4, 3, '#f2ece1', 198, 0.26, 0.2);
      api.rect(ox + 1, oy, 2, 2, '#ffffff', 222, 0.18, 0.22);
    }
  },

  [TILE.NETHER_PORTAL]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const dx = (x - 15.5) / 15.5;
        const dy = (y - 15.5) / 15.5;
        const dist = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx) + dist * 4.2;
        const v = (Math.sin(angle * 3.0) * 0.5 + 0.5) * 0.65 + (Math.sin(dist * 10.0) * 0.5 + 0.5) * 0.35;
        const r = clampByte(118 + v * 112);
        const g = clampByte(26 + v * 74);
        const b = clampByte(192 + v * 63);
        api.px(x, y, `rgba(${r},${g},${b},0.84)`, clampByte(132 + v * 48), 0.16);
        api.emit(x, y, `rgb(${clampByte(r * 0.92)},${clampByte(g * 0.85)},${b})`);
      }
    }
  },

  [TILE.EMERALD_ORE]: (api) =>
    paintOreTile(api, '#0c8a3a', '#1be066', '#8cffb5', '#d6ffea', 0.18, 834, '#128a46'),

  [TILE.SPRUCE_LOG_SIDE]: (api) => {
    paintLogSide32(
      api,
      { base: '#3d2716', light: '#523620', dark: '#2e1d10', crevice: '#1f130a' },
      806,
    );
  },

  [TILE.SPRUCE_LOG_TOP]: (api) => {
    paintLogTop32(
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
    // Crisp 32x32 wrought-iron Minecraft Lantern with warm glowing glass core
    api.rect(12, 2, 8, 3, '#3c424a', 176, 0.34, 0.8);
    api.rect(14, 0, 4, 3, '#5c6570', 186, 0.28, 0.85);
    api.rect(8, 5, 16, 4, '#2f343b', 184, 0.34, 0.82);
    api.rect(8, 5, 16, 1, '#555d68', 194, 0.28, 0.86);
    api.rect(8, 25, 16, 6, '#2b3036', 182, 0.36, 0.82);
    api.rect(8, 9, 2, 16, '#363c44', 176, 0.34, 0.82);
    api.rect(22, 9, 2, 16, '#363c44', 176, 0.34, 0.82);
    api.rect(10, 9, 12, 16, '#ff9c24', 164, 0.2, 0.05);
    api.emitRect(10, 9, 12, 16, '#f28718');
    api.rect(12, 11, 8, 12, '#ffd659', 194, 0.14, 0.02);
    api.emitRect(12, 11, 8, 12, '#ffc942');
    api.rect(14, 13, 4, 8, '#fff8c9', 222, 0.1, 0.0);
    api.emitRect(14, 13, 4, 8, '#fff2b0');
  },

  [TILE.HAY_SIDE]: (api) => {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const stalk = ridgeNoise2D(x / 2.2, y / 9.0, 16, 740);
        const fine = (api.rnd(x, y, 741) - 0.5) * 14;
        const base = stalk > 0.62 ? '#deb740' : stalk < 0.32 ? '#ad8721' : '#c99f2c';
        api.px(x, y, shiftRgb(base, fine), clampByte(116 + stalk * 48), 0.9);
      }
    }
    api.rect(0, 6, TILE_PX, 4, '#a62a24', 168, 0.84);
    api.rect(0, 6, TILE_PX, 1, '#c94038', 176, 0.82);
    api.rect(0, 22, TILE_PX, 4, '#a62a24', 168, 0.84);
    api.rect(0, 22, TILE_PX, 1, '#c94038', 176, 0.82);
  },

  [TILE.HAY_TOP]: (api) => {
    fillLayeredNoise(api, '#cca22f', 12, 8, 750, 132, 18);
  },

  [TILE.MOSSY_COBBLE]: (api) => {
    paintCobblestone(api, 500, true);
  },

  [TILE.EMERALD_BLOCK]: (api) => {
    paintMineralBlock32(
      api,
      { highlight: '#9effc8', light: '#4bf08d', base: '#1fd168', bevel: '#16b355', midDark: '#109446', dark: '#0a6e32' },
      843,
      0.2,
      0.72,
      true,
    );
  },

  [TILE.IRON_BLOCK]: (api) => {
    paintMineralBlock32(
      api,
      { highlight: '#ffffff', light: '#ebebeb', base: '#d9d9d9', bevel: '#c4c4c4', midDark: '#ababab', dark: '#8c8c8c' },
      841,
      0.24,
      0.86,
    );
  },

  [TILE.GOLD_BLOCK]: (api) => {
    paintMineralBlock32(
      api,
      { highlight: '#fff89e', light: '#ffe854', base: '#f5cb2f', bevel: '#dfb01d', midDark: '#c49212', dark: '#9e6f0a' },
      842,
      0.2,
      0.9,
    );
  },

  [TILE.DIAMOND_BLOCK]: (api) => {
    paintMineralBlock32(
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
  classicBackups?: {
    colorCanvas: HTMLCanvasElement;
    bumpCanvas: HTMLCanvasElement;
    normalCanvas: HTMLCanvasElement;
    roughnessCanvas: HTMLCanvasElement;
    colorMips: THREE.Texture['mipmaps'];
    bumpMips: THREE.Texture['mipmaps'];
    normalMips: THREE.Texture['mipmaps'];
    roughnessMips: THREE.Texture['mipmaps'];
  };
  is4kActive?: boolean;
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

export function createBlockAtlasTextures(
  rendererOrAniso:
    | number
    | {
        getMaxAnisotropy?: () => number;
        capabilities?: { getMaxAnisotropy?: () => number };
      },
): AtlasBundle {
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

  const rawAniso =
    typeof rendererOrAniso === 'number'
      ? rendererOrAniso
      : typeof rendererOrAniso.getMaxAnisotropy === 'function'
        ? rendererOrAniso.getMaxAnisotropy()
        : typeof rendererOrAniso.capabilities?.getMaxAnisotropy === 'function'
          ? rendererOrAniso.capabilities.getMaxAnisotropy()
          : 4;
  const maxAniso = Math.max(1, Math.min(8, rawAniso || 4));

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
    classicBackups: {
      colorCanvas,
      bumpCanvas,
      normalCanvas,
      roughnessCanvas,
      colorMips: colorTexture.mipmaps,
      bumpMips: bumpTexture.mipmaps,
      normalMips: normalTexture.mipmaps,
      roughnessMips: roughnessTexture.mipmaps,
    },
    is4kActive: false,
  };
}

interface BakedUltraPbrCanvases {
  colorCanvas: HTMLCanvasElement;
  bumpCanvas: HTMLCanvasElement;
  normalCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
  resolution: string;
  tierLabel: PbrAtlasTier;
  cappedByGpu: boolean;
  targetSize: number;
}

export interface AtlasPbrOptions {
  maxTextureSize?: number;
  isSoftwareGl?: boolean;
  ktx2Ready?: boolean;
  onProgress?: (fraction: number, detail: string) => void;
}

export interface AppliedAtlasPbrResult {
  active: boolean;
  resolution: string;
  tierLabel: PbrAtlasTier;
  cappedByGpu: boolean;
}

let cachedUltraPbrKey = '';
let cachedUltraPbrPromise: Promise<BakedUltraPbrCanvases | null> | null = null;

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

interface DecodedAtlasImage {
  source: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  close: () => void;
}

async function decodeAtlasSource(url: string): Promise<DecodedAtlasImage> {
  if (typeof createImageBitmap === 'function' && typeof fetch === 'function') {
    try {
      const resp = await fetch(url);
      if (resp.ok) {
        const blob = await resp.blob();
        const bitmap = await createImageBitmap(blob);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          close: () => {
            try {
              bitmap.close();
            } catch {
              // Ignore already-closed bitmap
            }
          },
        };
      }
    } catch {
      // Fall back to HTMLImageElement below
    }
  }
  const img = await loadImageElement(url);
  return {
    source: img,
    width: img.naturalWidth || 8192,
    height: img.naturalHeight || 8192,
    close: () => {},
  };
}

const FALLBACK_ULTRA_TILE_INDICES: readonly number[] = [
  0, 1, 2, 3, 4, 5, 8, 9, 11, 17, 21, 22, 23, 24, 25, 26, 38, 39, 40, 42, 43,
  44, 45, 53, 64, 65, 66, 70, 74, 75, 76, 77, 78, 79, 80, 83, 89, 91, 92, 104,
  105,
];

function compositeUltraPbrCanvas(
  baseCanvas: HTMLCanvasElement,
  overlay: DecodedAtlasImage,
  size: number,
  tileIndices: readonly number[],
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d')!;
  // 1. Preserve crisp alpha-tested cutouts (tall grass, flowers, leaves, glass, torches) & specialty tiles
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(baseCanvas, 0, 0, size, size);
  // 2. Blit ONLY the solid 8K (8192x8192, 512px/tile) Poly Haven PBR scan tiles listed in manifest.json
  //    (prevents opaque WebP background from overwriting transparent cutout slots!)
  const srcW = overlay.width || size;
  const srcH = overlay.height || size;
  ctx.imageSmoothingEnabled = srcW !== size || srcH !== size;
  if (ctx.imageSmoothingEnabled && 'imageSmoothingQuality' in ctx) {
    ctx.imageSmoothingQuality = 'high';
  }
  const srcTileW = srcW / ATLAS_GRID;
  const srcTileH = srcH / ATLAS_GRID;
  const dstTile = size / ATLAS_GRID;
  for (let i = 0; i < tileIndices.length; i++) {
    const tileIdx = tileIndices[i];
    if (!Number.isInteger(tileIdx) || tileIdx < 0 || tileIdx >= ATLAS_GRID * ATLAS_GRID) continue;
    const col = tileIdx % ATLAS_GRID;
    const row = Math.floor(tileIdx / ATLAS_GRID);
    ctx.drawImage(
      overlay.source,
      col * srcTileW,
      row * srcTileH,
      srcTileW,
      srcTileH,
      col * dstTile,
      row * dstTile,
      dstTile,
      dstTile,
    );
  }
  return out;
}

async function ensureUltraPbrCanvases(
  backups: NonNullable<AtlasBundle['classicBackups']>,
  options: AtlasPbrOptions = {},
): Promise<BakedUltraPbrCanvases | null> {
  const gpuCap = options.maxTextureSize ?? 8192;
  const isSw = Boolean(options.isSoftwareGl);
  const cacheKey = `${gpuCap}:${isSw ? 1 : 0}`;
  if (cachedUltraPbrPromise && cachedUltraPbrKey === cacheKey) {
    const existing = await cachedUltraPbrPromise;
    options.onProgress?.(
      1,
      existing ? `${existing.tierLabel} PBR атласы (${existing.resolution}) готовы` : 'PBR текстуры готовы',
    );
    return existing;
  }
  cachedUltraPbrKey = cacheKey;
  cachedUltraPbrPromise = (async () => {
    try {
      const report = options.onProgress;
      report?.(0.05, 'Загрузка манифеста PBR...');
      // Fetch manifest + start decoding maps sequentially/off-thread with frame yields so UI stays 60 FPS
      const manifestData = (await fetch(ULTRA_8K_ATLAS_URLS.manifest)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)) as (AtlasManifestMaps & { tileIndices?: number[] }) | null;
      const tileIndices: readonly number[] =
        manifestData && Array.isArray(manifestData.tileIndices) && manifestData.tileIndices.length > 0
          ? manifestData.tileIndices
          : FALLBACK_ULTRA_TILE_INDICES;

      const diffUrl = resolvePbrAtlasMapUrl('diffuse', manifestData, false).url;
      const normUrl = resolvePbrAtlasMapUrl('normal', manifestData, false).url;
      const heightUrl = resolvePbrAtlasMapUrl('height', manifestData, false).url;
      const armUrl = resolvePbrAtlasMapUrl('arm', manifestData, false).url;

      // Kick off parallel HTTP fetches immediately while decoding & compositing one map per frame
      const diffPromise = decodeAtlasSource(diffUrl);
      const normPromise = decodeAtlasSource(normUrl);
      const heightPromise = decodeAtlasSource(heightUrl);
      const armPromise = decodeAtlasSource(armUrl);

      report?.(0.15, 'PBR Diffuse альбедо (1/4)...');
      const diffImg = await diffPromise;
      const negotiated = resolveTargetPbrAtlasSize({
        sourceWidth: diffImg.width || 8192,
        gpuMaxTextureSize: gpuCap,
        isSoftwareGl: isSw,
      });
      const size = negotiated.targetSize;
      const colorCanvas = compositeUltraPbrCanvas(backups.colorCanvas, diffImg, size, tileIndices);
      diffImg.close();
      report?.(0.38, `${negotiated.tierLabel} OpenGL Normal (2/4)...`);
      await yieldFrame();

      const normImg = await normPromise;
      const normalCanvas = compositeUltraPbrCanvas(backups.normalCanvas, normImg, size, tileIndices);
      normImg.close();
      report?.(0.6, `${negotiated.tierLabel} Height / POM карта (3/4)...`);
      await yieldFrame();

      const heightImg = await heightPromise;
      const bumpCanvas = compositeUltraPbrCanvas(backups.bumpCanvas, heightImg, size, tileIndices);
      heightImg.close();
      report?.(0.8, `${negotiated.tierLabel} ARM Roughness/AO (4/4)...`);
      await yieldFrame();

      const armImg = await armPromise;
      const roughnessCanvas = compositeUltraPbrCanvas(backups.roughnessCanvas, armImg, size, tileIndices);
      armImg.close();
      report?.(1.0, `${negotiated.tierLabel} PBR атласы (${negotiated.resolutionLabel}) готовы`);
      await yieldFrame();

      return {
        colorCanvas,
        bumpCanvas,
        normalCanvas,
        roughnessCanvas,
        resolution: negotiated.resolutionLabel,
        tierLabel: negotiated.tierLabel,
        cappedByGpu: negotiated.cappedByGpu,
        targetSize: size,
      };
    } catch {
      cachedUltraPbrPromise = null;
      cachedUltraPbrKey = '';
      return null;
    }
  })();
  return cachedUltraPbrPromise;
}

/**
 * Seamlessly swaps the active terrain atlas between the 8K (8192×8192, 512px/tile) Poly Haven
 * PBR + POM texture pack (Diffuse + OpenGL Normal + ARM + Height) and the classic 32px procedural pack,
 * safely respecting GPU maxTextureSize limits.
 */
export async function applyAtlas8KPbrMode(
  atlas: AtlasBundle,
  enabled: boolean,
  options: AtlasPbrOptions = {},
): Promise<AppliedAtlasPbrResult> {
  const backups = atlas.classicBackups;
  if (!backups) {
    return { active: false, resolution: `${ATLAS_PX}×${ATLAS_PX}`, tierLabel: '512', cappedByGpu: false };
  }

  const targetAnisotropy = options.isSoftwareGl ? 2 : 16;

  const swapTex = (
    tex: THREE.CanvasTexture,
    img: HTMLCanvasElement,
    useUltraPbr: boolean,
    isColorMap: boolean,
    classicMips: THREE.Texture['mipmaps'],
    magForClassic: THREE.MagnificationTextureFilter,
    minForClassic: THREE.MinificationTextureFilter,
  ) => {
    // Reallocate GPU texture cleanly when dimensions change (512 <-> 8192/4096)
    tex.dispose();
    tex.image = img;
    tex.colorSpace = isColorMap ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = useUltraPbr ? targetAnisotropy : Math.min(8, targetAnisotropy);
    if (useUltraPbr) {
      tex.mipmaps = [];
      tex.generateMipmaps = true;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
    } else {
      tex.generateMipmaps = false;
      tex.mipmaps = classicMips;
      tex.magFilter = magForClassic;
      tex.minFilter = minForClassic;
    }
    tex.needsUpdate = true;
  };

  if (!enabled) {
    if (atlas.is4kActive) {
      swapTex(
        atlas.colorTexture,
        backups.colorCanvas,
        false,
        true,
        backups.colorMips,
        THREE.NearestFilter,
        THREE.NearestMipmapLinearFilter,
      );
      swapTex(
        atlas.normalTexture,
        backups.normalCanvas,
        false,
        false,
        backups.normalMips,
        THREE.NearestFilter,
        THREE.LinearMipmapLinearFilter,
      );
      swapTex(
        atlas.bumpTexture,
        backups.bumpCanvas,
        false,
        false,
        backups.bumpMips,
        THREE.NearestFilter,
        THREE.LinearMipmapLinearFilter,
      );
      swapTex(
        atlas.roughnessTexture,
        backups.roughnessCanvas,
        false,
        false,
        backups.roughnessMips,
        THREE.NearestFilter,
        THREE.LinearMipmapLinearFilter,
      );
      atlas.is4kActive = false;
    }
    return { active: false, resolution: `${ATLAS_PX}×${ATLAS_PX}`, tierLabel: '512', cappedByGpu: false };
  }

  const baked = await ensureUltraPbrCanvases(backups, options);
  if (!baked) {
    return { active: false, resolution: `${ATLAS_PX}×${ATLAS_PX}`, tierLabel: '512', cappedByGpu: false };
  }

  swapTex(
    atlas.colorTexture,
    baked.colorCanvas,
    true,
    true,
    backups.colorMips,
    THREE.NearestFilter,
    THREE.NearestMipmapLinearFilter,
  );
  swapTex(
    atlas.normalTexture,
    baked.normalCanvas,
    true,
    false,
    backups.normalMips,
    THREE.NearestFilter,
    THREE.LinearMipmapLinearFilter,
  );
  swapTex(
    atlas.bumpTexture,
    baked.bumpCanvas,
    true,
    false,
    backups.bumpMips,
    THREE.NearestFilter,
    THREE.LinearMipmapLinearFilter,
  );
  swapTex(
    atlas.roughnessTexture,
    baked.roughnessCanvas,
    true,
    false,
    backups.roughnessMips,
    THREE.NearestFilter,
    THREE.LinearMipmapLinearFilter,
  );
  atlas.is4kActive = true;
  return {
    active: true,
    resolution: baked.resolution,
    tierLabel: baked.tierLabel,
    cappedByGpu: baked.cappedByGpu,
  };
}

/** Backwards-compatible export alias for existing callers. */
export const applyAtlas4KPbrMode = applyAtlas8KPbrMode;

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
    case BlockId.WaterBottle:
    case BlockId.PotionHealing:
    case BlockId.PotionSwiftness:
    case BlockId.PotionRegen:
    case BlockId.PotionFireRes:
    case BlockId.PotionNightVision:
    case BlockId.PotionJumpBoost:
    case BlockId.PotionStrength:
    case BlockId.SplashPotionHarming:
    case BlockId.SplashPotionHealing: {
      const [liqHi, liqMid, liqLo] =
        id === BlockId.WaterBottle
          ? ['#e0f2fe', '#60a5fa', '#2563eb']
          : id === BlockId.PotionHealing || id === BlockId.SplashPotionHealing
            ? ['#ff8fa3', '#f43f5e', '#9f1239']
            : id === BlockId.PotionSwiftness
              ? ['#bae6fd', '#38bdf8', '#0369a1']
              : id === BlockId.PotionRegen
                ? ['#fbcfe8', '#ec4899', '#9d174d']
                : id === BlockId.PotionFireRes
                  ? ['#fed7aa', '#f97316', '#9a3412']
                  : id === BlockId.PotionNightVision
                    ? ['#c7d2fe', '#6366f1', '#312e81']
                    : id === BlockId.PotionJumpBoost
                      ? ['#bbf7d0', '#22c55e', '#15803d']
                      : id === BlockId.PotionStrength
                        ? ['#fca5a5', '#dc2626', '#7f1d1d']
                        : ['#e9d5ff', '#9333ea', '#581c87'];
      const isSplash = id === BlockId.SplashPotionHarming || id === BlockId.SplashPotionHealing;
      const rows = isSplash
        ? [
            '................',
            '.......CC.......',
            '......TTTT......',
            '.....TGGGGT.....',
            '....TGHHHHGT....',
            '...TGHHMMMLGT...',
            '..TGHHMMMMMLLT..',
            '..TGHMMMMMMLLT..',
            '..TGMMMMMMMLLT..',
            '..TGMMMMMMLLLT..',
            '...TGMMMMLLLT...',
            '....TGLLLLGT....',
            '.....TTTTTT.....',
            '................',
            '................',
            '................',
          ]
        : [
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
          if (ch === 'C') px(x, y, isSplash ? '#facc15' : '#9c6838');
          else if (ch === 'G') px(x, y, '#d8ecfa');
          else if (ch === 'H') px(x, y, liqHi);
          else if (ch === 'M') px(x, y, liqMid);
          else if (ch === 'L') px(x, y, liqLo);
          else if (ch === 'T') px(x, y, '#3b4a5e');
        }
      }
      break;
    }
    case BlockId.BlazePowder: {
      const rows = [
        '................',
        '................',
        '.......HH.......',
        '.....HHMMH......',
        '....HMMMMML.....',
        '...HMMHHMMML....',
        '...HMMMMMMLL....',
        '..LMMHHMMMLLL...',
        '...LMMMMMLLL....',
        '....LLMMLLL.....',
        '.....LLLLL......',
        '......LLL.......',
        '................',
        '................',
        '................',
        '................',
      ];
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const ch = rows[y][x];
          if (ch === 'H') px(x, y, '#fef08a');
          else if (ch === 'M') px(x, y, '#f59e0b');
          else if (ch === 'L') px(x, y, '#c2410c');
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
