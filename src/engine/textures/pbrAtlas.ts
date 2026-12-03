import * as THREE from 'three';
import { ATLAS_GRID, BlockId, getBlockDef } from '../../core/blocks';
import { mulberry32 } from '../../core/noise';

const TILE_PX = 32;
const ATLAS_PX = ATLAS_GRID * TILE_PX; // 256×256

export interface PbrAtlasBundle {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
  dispose: () => void;
}

function drawNoiseTile(
  ctx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  base: [number, number, number],
  variance: number,
  seed: number,
  speckle?: { color: [number, number, number]; prob: number },
): void {
  const rng = mulberry32(seed);
  for (let py = 0; py < TILE_PX; py += 2) {
    for (let px = 0; px < TILE_PX; px += 2) {
      const n = (rng() - 0.5) * 2 * variance;
      let r = base[0] + n;
      let g = base[1] + n;
      let b = base[2] + n;
      let bh = 128 + n * 2.2;
      if (speckle && rng() < speckle.prob) {
        r = speckle.color[0];
        g = speckle.color[1];
        b = speckle.color[2];
        bh = 190;
      }
      ctx.fillStyle = `rgb(${Math.max(0, Math.min(255, Math.round(r)))},${Math.max(0, Math.min(255, Math.round(g)))},${Math.max(0, Math.min(255, Math.round(b)))})`;
      ctx.fillRect(ox + px, oy + py, 2, 2);
      const bv = Math.max(0, Math.min(255, Math.round(bh)));
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(ox + px, oy + py, 2, 2);
    }
  }
}

function drawBrickPattern(
  ctx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  brickColor: [number, number, number],
  mortarColor: [number, number, number],
  seed: number,
): void {
  drawNoiseTile(ctx, bCtx, ox, oy, brickColor, 14, seed);
  ctx.fillStyle = `rgb(${mortarColor[0]},${mortarColor[1]},${mortarColor[2]})`;
  bCtx.fillStyle = 'rgb(42,42,42)';
  for (let row = 0; row < 4; row++) {
    const y = oy + row * 8;
    ctx.fillRect(ox, y, TILE_PX, 2);
    bCtx.fillRect(ox, y, TILE_PX, 2);
    const offset = (row % 2) * 8;
    for (let col = 0; col < 2; col++) {
      const x = ox + ((col * 16 + offset) % TILE_PX);
      ctx.fillRect(x, y, 2, 8);
      bCtx.fillRect(x, y, 2, 8);
    }
  }
}

function drawCrystalTile(
  ctx: CanvasRenderingContext2D,
  bCtx: CanvasRenderingContext2D,
  eCtx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  dark: string,
  mid: string,
  bright: string,
  emissive: string,
  seed: number,
): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = dark;
  ctx.fillRect(ox, oy, TILE_PX, TILE_PX);
  eCtx.fillStyle = emissive;
  eCtx.globalAlpha = 0.55;
  eCtx.fillRect(ox, oy, TILE_PX, TILE_PX);
  eCtx.globalAlpha = 1;

  // Faceted crystalline veins
  for (let i = 0; i < 8; i++) {
    const x = ox + Math.floor(rng() * 20);
    const y = oy + Math.floor(rng() * 20);
    const w = 6 + Math.floor(rng() * 10);
    const h = 6 + Math.floor(rng() * 10);
    ctx.fillStyle = i % 2 === 0 ? mid : bright;
    ctx.fillRect(x, y, Math.min(w, ox + TILE_PX - x), Math.min(h, oy + TILE_PX - y));
    bCtx.fillStyle = i % 2 === 0 ? 'rgb(190,190,190)' : 'rgb(240,240,240)';
    bCtx.fillRect(x, y, Math.min(w, ox + TILE_PX - x), Math.min(h, oy + TILE_PX - y));
    if (i % 3 === 0) {
      eCtx.fillStyle = bright;
      eCtx.fillRect(x + 2, y + 2, Math.max(2, Math.min(w - 4, ox + TILE_PX - x - 2)), Math.max(2, Math.min(h - 4, oy + TILE_PX - y - 2)));
    }
  }
  // Crisp beveled architectural rim
  ctx.strokeStyle = bright;
  ctx.lineWidth = 2;
  ctx.strokeRect(ox + 1, oy + 1, TILE_PX - 2, TILE_PX - 2);
}

export function createPbrVoxelAtlas(maxAnisotropy: number): PbrAtlasBundle {
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = ATLAS_PX;
  albedoCanvas.height = ATLAS_PX;
  const ctx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = ATLAS_PX;
  bumpCanvas.height = ATLAS_PX;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, ATLAS_PX, ATLAS_PX);

  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = ATLAS_PX;
  emissiveCanvas.height = ATLAS_PX;
  const eCtx = emissiveCanvas.getContext('2d')!;
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, ATLAS_PX, ATLAS_PX);

  const tileOrigin = (tile: number): [number, number] => [
    (tile % ATLAS_GRID) * TILE_PX,
    Math.floor(tile / ATLAS_GRID) * TILE_PX,
  ];

  // 0: Grass Top
  {
    const [x, y] = tileOrigin(0);
    drawNoiseTile(ctx, bCtx, x, y, [78, 168, 72], 18, 101, { color: [108, 198, 88], prob: 0.14 });
  }
  // 1: Grass Side
  {
    const [x, y] = tileOrigin(1);
    drawNoiseTile(ctx, bCtx, x, y, [126, 86, 60], 14, 102);
    ctx.fillStyle = '#4ea847';
    ctx.fillRect(x, y, TILE_PX, 8);
    ctx.fillStyle = '#3b8c3b';
    for (let px = 0; px < TILE_PX; px += 4) {
      const drip = 6 + ((px * 7) % 7);
      ctx.fillRect(x + px, y + 6, 4, drip - 4);
    }
  }
  // 2: Dirt
  {
    const [x, y] = tileOrigin(2);
    drawNoiseTile(ctx, bCtx, x, y, [126, 86, 60], 16, 103, { color: [94, 64, 44], prob: 0.16 });
  }
  // 3: Stone
  {
    const [x, y] = tileOrigin(3);
    drawNoiseTile(ctx, bCtx, x, y, [130, 138, 149], 16, 104, { color: [104, 112, 124], prob: 0.14 });
  }
  // 4: Cobblestone
  {
    const [x, y] = tileOrigin(4);
    drawBrickPattern(ctx, bCtx, x, y, [112, 120, 132], [68, 74, 84], 105);
  }
  // 5: Basalt
  {
    const [x, y] = tileOrigin(5);
    drawNoiseTile(ctx, bCtx, x, y, [58, 65, 78], 12, 106);
    ctx.fillStyle = 'rgba(20, 26, 36, 0.45)';
    for (let px = 4; px < TILE_PX; px += 8) ctx.fillRect(x + px, y, 2, TILE_PX);
  }
  // 6: Sand
  {
    const [x, y] = tileOrigin(6);
    drawNoiseTile(ctx, bCtx, x, y, [218, 198, 146], 12, 107);
  }
  // 7: Sandstone
  {
    const [x, y] = tileOrigin(7);
    drawNoiseTile(ctx, bCtx, x, y, [202, 178, 122], 10, 108);
    ctx.fillStyle = 'rgba(155, 130, 82, 0.45)';
    ctx.fillRect(x, y + 8, TILE_PX, 2);
    ctx.fillRect(x, y + 22, TILE_PX, 2);
  }
  // 8: Terracotta
  {
    const [x, y] = tileOrigin(8);
    drawNoiseTile(ctx, bCtx, x, y, [184, 98, 68], 12, 109);
    ctx.fillStyle = 'rgba(140, 64, 42, 0.38)';
    ctx.fillRect(x, y + 12, TILE_PX, 4);
  }
  // 9: Water
  {
    const [x, y] = tileOrigin(9);
    drawNoiseTile(ctx, bCtx, x, y, [42, 152, 212], 14, 110, { color: [106, 206, 242], prob: 0.14 });
  }
  // 10: Snow
  {
    const [x, y] = tileOrigin(10);
    drawNoiseTile(ctx, bCtx, x, y, [234, 244, 252], 8, 111);
  }
  // 11: Ice
  {
    const [x, y] = tileOrigin(11);
    drawNoiseTile(ctx, bCtx, x, y, [142, 208, 246], 14, 112);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.moveTo(x + 4, y + 26);
    ctx.lineTo(x + 26, y + 4);
    ctx.stroke();
  }
  // 12: Bedrock
  {
    const [x, y] = tileOrigin(12);
    drawNoiseTile(ctx, bCtx, x, y, [34, 38, 48], 22, 113);
  }
  // 13: Oak Log Top
  {
    const [x, y] = tileOrigin(13);
    drawNoiseTile(ctx, bCtx, x, y, [166, 130, 84], 12, 114);
    ctx.strokeStyle = '#6c4d31';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 2, y + 2, TILE_PX - 4, TILE_PX - 4);
    ctx.strokeStyle = '#8b643f';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 8, y + 8, TILE_PX - 16, TILE_PX - 16);
  }
  // 14: Oak Log Side
  {
    const [x, y] = tileOrigin(14);
    drawNoiseTile(ctx, bCtx, x, y, [108, 77, 49], 14, 115);
    ctx.fillStyle = 'rgba(62, 42, 24, 0.55)';
    for (let px = 2; px < TILE_PX; px += 6) ctx.fillRect(x + px, y, 2, TILE_PX);
  }
  // 15: Oak Leaves
  {
    const [x, y] = tileOrigin(15);
    drawNoiseTile(ctx, bCtx, x, y, [56, 138, 58], 24, 116, { color: [92, 178, 76], prob: 0.22 });
  }
  // 16: Oak Planks
  {
    const [x, y] = tileOrigin(16);
    drawNoiseTile(ctx, bCtx, x, y, [168, 126, 76], 10, 117);
    ctx.fillStyle = 'rgba(92, 64, 34, 0.55)';
    for (let py = 0; py < TILE_PX; py += 8) ctx.fillRect(x, y + py, TILE_PX, 2);
  }
  // 17: Spruce Log Top
  {
    const [x, y] = tileOrigin(17);
    drawNoiseTile(ctx, bCtx, x, y, [122, 92, 58], 10, 118);
    ctx.strokeStyle = '#3f2a19';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 2, y + 2, TILE_PX - 4, TILE_PX - 4);
  }
  // 18: Spruce Log Side
  {
    const [x, y] = tileOrigin(18);
    drawNoiseTile(ctx, bCtx, x, y, [72, 48, 30], 12, 119);
    ctx.fillStyle = 'rgba(34, 22, 12, 0.55)';
    for (let px = 3; px < TILE_PX; px += 6) ctx.fillRect(x + px, y, 2, TILE_PX);
  }
  // 19: Spruce Leaves
  {
    const [x, y] = tileOrigin(19);
    drawNoiseTile(ctx, bCtx, x, y, [42, 102, 74], 20, 120, { color: [66, 134, 96], prob: 0.2 });
  }
  // 20: Crystal Leaves (emissive teal foliage!)
  {
    const [x, y] = tileOrigin(20);
    drawCrystalTile(ctx, bCtx, eCtx, x, y, '#0e6668', '#1fb8a6', '#5eead4', '#0d9488', 121);
  }
  // 21..25: Ores
  const oreConfigs: [number, [number, number, number], string | null][] = [
    [21, [30, 34, 42], null], // Coal
    [22, [212, 184, 152], null], // Iron
    [23, [248, 206, 62], '#a16207'], // Gold
    [24, [56, 228, 242], '#0891b2'], // Diamond
    [25, [192, 108, 252], '#9333ea'], // Amethyst Aether Ore
  ];
  for (const [tile, oreRgb, glow] of oreConfigs) {
    const [x, y] = tileOrigin(tile);
    drawNoiseTile(ctx, bCtx, x, y, [122, 130, 142], 14, 130 + tile, { color: oreRgb, prob: 0.16 });
    if (glow) {
      eCtx.fillStyle = glow;
      eCtx.fillRect(x + 6, y + 6, 6, 6);
      eCtx.fillRect(x + 18, y + 16, 6, 6);
    }
  }
  // 26: Stone Bricks
  {
    const [x, y] = tileOrigin(26);
    drawBrickPattern(ctx, bCtx, x, y, [138, 148, 162], [86, 94, 108], 140);
  }
  // 27: Obsidian
  {
    const [x, y] = tileOrigin(27);
    drawNoiseTile(ctx, bCtx, x, y, [28, 22, 46], 14, 141, { color: [88, 52, 142], prob: 0.12 });
    eCtx.fillStyle = '#3b1c6e';
    eCtx.fillRect(x + 8, y + 10, 4, 12);
  }
  // 28: Crystal Glass
  {
    const [x, y] = tileOrigin(28);
    ctx.fillStyle = 'rgba(196, 238, 252, 0.38)';
    ctx.fillRect(x, y, TILE_PX, TILE_PX);
    ctx.strokeStyle = '#94d8f2';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, TILE_PX - 2, TILE_PX - 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillRect(x + 5, y + 5, 6, 2);
    ctx.fillRect(x + 5, y + 7, 2, 6);
  }
  // 29: vNeon Lantern
  {
    const [x, y] = tileOrigin(29);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x, y, TILE_PX, TILE_PX);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(x + 5, y + 5, TILE_PX - 10, TILE_PX - 10);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(x + 9, y + 9, TILE_PX - 18, TILE_PX - 18);
    eCtx.fillStyle = '#fbbf24';
    eCtx.fillRect(x + 5, y + 5, TILE_PX - 10, TILE_PX - 10);
  }
  // 30: Glowstone
  {
    const [x, y] = tileOrigin(30);
    drawCrystalTile(ctx, bCtx, eCtx, x, y, '#b45309', '#f59e0b', '#fef08a', '#f59e0b', 142);
  }
  // 31: Amethyst Crystal Monolith
  {
    const [x, y] = tileOrigin(31);
    drawCrystalTile(ctx, bCtx, eCtx, x, y, '#4c1d95', '#9333ea', '#e879f9', '#7e22ce', 143);
  }
  // 32: Prismarine Core
  {
    const [x, y] = tileOrigin(32);
    drawCrystalTile(ctx, bCtx, eCtx, x, y, '#0e4c64', '#06b6d4', '#67e8f9', '#0891b2', 144);
  }
  // 33: vNeon Beacon
  {
    const [x, y] = tileOrigin(33);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x, y, TILE_PX, TILE_PX);
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 2, y + 2, TILE_PX - 4, TILE_PX - 4);
    ctx.fillStyle = '#2dd4bf';
    ctx.fillRect(x + 7, y + 7, TILE_PX - 14, TILE_PX - 14);
    ctx.fillStyle = '#ecfeff';
    ctx.fillRect(x + 11, y + 11, TILE_PX - 22, TILE_PX - 22);
    eCtx.fillStyle = '#2dd4bf';
    eCtx.fillRect(x + 4, y + 4, TILE_PX - 8, TILE_PX - 8);
  }
  // 34: Magma
  {
    const [x, y] = tileOrigin(34);
    drawCrystalTile(ctx, bCtx, eCtx, x, y, '#451a03', '#ea580c', '#fde047', '#dc2626', 145);
  }
  // 35: Crafting Table Top
  {
    const [x, y] = tileOrigin(35);
    drawNoiseTile(ctx, bCtx, x, y, [156, 108, 62], 10, 146);
    ctx.strokeStyle = '#472c15';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 3, y + 3, TILE_PX - 6, TILE_PX - 6);
    ctx.beginPath();
    ctx.moveTo(x + 12, y + 3); ctx.lineTo(x + 12, y + 29);
    ctx.moveTo(x + 20, y + 3); ctx.lineTo(x + 20, y + 29);
    ctx.moveTo(x + 3, y + 12); ctx.lineTo(x + 29, y + 12);
    ctx.moveTo(x + 3, y + 20); ctx.lineTo(x + 29, y + 20);
    ctx.stroke();
  }
  // 36: Crafting Table Side
  {
    const [x, y] = tileOrigin(36);
    drawNoiseTile(ctx, bCtx, x, y, [142, 98, 56], 10, 147);
    ctx.fillStyle = '#3b2412';
    ctx.fillRect(x, y, TILE_PX, 5);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(x + 7, y + 9, 5, 14);
    ctx.fillRect(x + 18, y + 11, 7, 10);
  }
  // 37: TNT Top
  {
    const [x, y] = tileOrigin(37);
    drawNoiseTile(ctx, bCtx, x, y, [185, 38, 38], 14, 148);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x + 11, y + 11, 10, 10);
  }
  // 38: TNT Side
  {
    const [x, y] = tileOrigin(38);
    drawNoiseTile(ctx, bCtx, x, y, [212, 44, 44], 12, 149);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(x, y + 10, TILE_PX, 12);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x + 4, y + 13, 6, 2); ctx.fillRect(x + 6, y + 15, 2, 5);
    ctx.fillRect(x + 13, y + 13, 2, 7); ctx.fillRect(x + 15, y + 15, 2, 3); ctx.fillRect(x + 17, y + 13, 2, 7);
    ctx.fillRect(x + 22, y + 13, 6, 2); ctx.fillRect(x + 24, y + 15, 2, 5);
  }
  // 39: Tall Grass (transparent alpha)
  {
    const [x, y] = tileOrigin(39);
    ctx.clearRect(x, y, TILE_PX, TILE_PX);
    ctx.fillStyle = '#4cb848';
    const blades = [4, 9, 14, 19, 24];
    for (let i = 0; i < blades.length; i++) {
      const bx = x + blades[i];
      const h = 14 + (i % 3) * 5;
      ctx.fillRect(bx, y + TILE_PX - h, 3, h);
    }
  }
  // 40: Aether Crystal Flower
  {
    const [x, y] = tileOrigin(40);
    ctx.clearRect(x, y, TILE_PX, TILE_PX);
    ctx.fillStyle = '#2dd4bf';
    ctx.fillRect(x + 14, y + 14, 4, 18);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(x + 9, y + 6, 14, 10);
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(x + 13, y + 8, 6, 6);
    eCtx.fillStyle = '#38bdf8';
    eCtx.fillRect(x + 9, y + 6, 14, 10);
  }

  const setupTex = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestMipmapLinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = Math.min(8, maxAnisotropy);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const albedo = setupTex(albedoCanvas, true);
  const bump = setupTex(bumpCanvas, false);
  const emissive = setupTex(emissiveCanvas, true);

  return {
    albedo,
    bump,
    emissive,
    dispose: () => {
      albedo.dispose();
      bump.dispose();
      emissive.dispose();
    },
  };
}

/**
 * Generates crisp miniature SVG data icons for every block, tool, weapon, and relic in the HUD/Inventory.
 */
const ICON_CACHE = new Map<BlockId, string>();

export function getItemSvgIcon(id: BlockId): string {
  const cached = ICON_CACHE.get(id);
  if (cached) return cached;
  const def = getBlockDef(id);
  const c = def.colorHex;
  let inner = '';

  if (def.toolKind === 'pickaxe') {
    inner = `
      <path d="M5 19 L17 7" stroke="#8b5a2b" stroke-width="2.6" stroke-linecap="square"/>
      <path d="M8 4 L19 5 L20 16 L17 14 L16 8 L10 7 Z" fill="${c}" stroke="#080d16" stroke-width="1.4"/>
    `;
  } else if (def.toolKind === 'axe') {
    inner = `
      <path d="M6 19 L16 9" stroke="#8b5a2b" stroke-width="2.6" stroke-linecap="square"/>
      <path d="M12 4 L20 6 L19 14 L13 12 Z" fill="${c}" stroke="#080d16" stroke-width="1.4"/>
    `;
  } else if (def.toolKind === 'sword') {
    inner = `
      <path d="M5 19 L9 15" stroke="#785028" stroke-width="2.8" stroke-linecap="square"/>
      <path d="M7 13 L11 17" stroke="#cbd5e1" stroke-width="2.5"/>
      <path d="M9 15 L19 4 L20 5 L11 15 Z" fill="${c}" stroke="#080d16" stroke-width="1.2"/>
    `;
  } else if (id === BlockId.AetherBow) {
    inner = `
      <path d="M6 18 C6 10, 10 6, 18 6" fill="none" stroke="${c}" stroke-width="2.6"/>
      <line x1="6" y1="18" x2="18" y2="6" stroke="#e2e8f0" stroke-width="1.2"/>
    `;
  } else if (id === BlockId.NeonShield) {
    inner = `
      <path d="M6 4 H18 V12 C18 16 12 20 12 20 C12 20 6 16 6 12 Z" fill="${c}" stroke="#e2e8f0" stroke-width="1.6"/>
      <path d="M12 7 L15 11 L12 15 L9 11 Z" fill="#22d3ee"/>
    `;
  } else if (def.category === 'food') {
    inner = `
      <circle cx="12" cy="13" r="6.5" fill="${c}" stroke="#080d16" stroke-width="1.5"/>
      <path d="M12 6 L15 3" stroke="#4ade80" stroke-width="2"/>
      <circle cx="10" cy="11" r="1.6" fill="rgba(255,255,255,0.45)"/>
    `;
  } else if (def.category === 'material') {
    inner = `
      <polygon points="12,3 19,12 12,21 5,12" fill="${c}" stroke="#080d16" stroke-width="1.5"/>
      <polygon points="12,6 16,12 12,15 8,12" fill="rgba(255,255,255,0.35)"/>
    `;
  } else {
    // Isometric 3D voxel cube thumbnail
    inner = `
      <polygon points="12,3 21,7.5 12,12 3,7.5" fill="${c}" stroke="#080d16" stroke-width="1.1"/>
      <polygon points="3,7.5 12,12 12,21 3,16.5" fill="${c}" fill-opacity="0.78" stroke="#080d16" stroke-width="1.1"/>
      <polygon points="21,7.5 12,12 12,21 21,16.5" fill="${c}" fill-opacity="0.58" stroke="#080d16" stroke-width="1.1"/>
      ${def.emissiveHex ? `<polygon points="12,6 16,8 12,10 8,8" fill="${def.emissiveHex}" fill-opacity="0.85"/>` : ''}
    `;
  }

  const svg = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${inner}</svg>`)}`;
  ICON_CACHE.set(id, svg);
  return svg;
}
