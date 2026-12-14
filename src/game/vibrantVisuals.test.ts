import assert from 'node:assert/strict';
import test from 'node:test';
import { BlockId } from './blocks';
import {
  computeBeerLambertTransmittance,
  computeNetherAtmosphere,
  computeSkyAtmosphere,
  computeSnellsWindowFactor,
  computeWaterSchlickFresnel,
} from './graphicsMath';
import {
  applyColoredBlockLightTint,
  applyColoredBlockLightTintInto,
  computeChunkBlockLight,
  getBlockEmissionRGB,
  getBlockLightColorHex,
} from './lighting';
import { selectBiomeAtmosphere } from './shaderPack';
import { VoxelWorld } from './world';

test('computeSkyAtmosphere produces calibrated day, sunset, midnight, snow, and dry-rain palettes', () => {
  const day = computeSkyAtmosphere(0.85, 0, 0, 0);
  assert.ok(day.zenith.b > day.zenith.g && day.zenith.g > day.zenith.r, 'day zenith should be rich blue');
  assert.ok(day.horizon.b > 0.8 && day.horizon.r > day.zenith.r, 'day horizon should be bright airy blue');

  const sunset = computeSkyAtmosphere(0.02, 0, 0, 0);
  assert.ok(sunset.horizon.r > sunset.horizon.g && sunset.horizon.g > sunset.horizon.b, 'sunset horizon should be warm apricot-gold');
  assert.ok(sunset.zenith.b > sunset.zenith.r, 'sunset zenith should retain slate-teal blue');
  assert.ok(sunset.glowStrength > day.glowStrength * 0.7, 'sunset Mie glow should be prominent');

  const midnight = computeSkyAtmosphere(-0.75, 0, 0, 0);
  assert.ok(midnight.zenith.r < 0.02 && midnight.zenith.g < 0.02 && midnight.zenith.b < 0.03, 'midnight zenith must be deep black-navy');
  assert.equal(midnight.glowStrength, 0, 'sun glow must be zero at midnight');

  const dryRain = computeSkyAtmosphere(0.7, 1, 0, 1);
  const normalRain = computeSkyAtmosphere(0.7, 1, 0, 0);
  assert.ok(dryRain.horizon.r > normalRain.horizon.r, 'desert dry rain should have warmer sand-horizon tint than regular rain');
  assert.ok(dryRain.zenith.g > normalRain.zenith.g, 'desert dry rain zenith should shift dusty teal');
});

test('computeNetherAtmosphere distinguishes Soul Valley cyan-teal from Nether Wastes crimson', () => {
  const soul = computeNetherAtmosphere('Soul Valley');
  const wastes = computeNetherAtmosphere('Nether Wastes');

  assert.ok(soul.fog.g > soul.fog.r && soul.fog.b > soul.fog.r, 'Soul Valley fog should be eerie cyan-teal');
  assert.ok(wastes.fog.r > wastes.fog.g * 3 && wastes.fog.r > wastes.fog.b * 3, 'Nether Wastes fog should be deep crimson');
});

test('Beer-Lambert water transmittance, Snell window, and Schlick Fresnel obey physical optics', () => {
  const surface = computeBeerLambertTransmittance(0);
  assert.deepEqual(surface, { r: 1, g: 1, b: 1 });

  const mid = computeBeerLambertTransmittance(6);
  assert.ok(mid.r < mid.g && mid.g < mid.b, 'red must absorb fastest, then green, then blue');
  assert.ok(mid.b > 0.5 && mid.r < 0.2, '6m depth should be turquoise-blue');

  const straightUp = computeSnellsWindowFactor(1.0);
  const grazing = computeSnellsWindowFactor(0.2);
  const critical = computeSnellsWindowFactor(0.66);
  assert.equal(straightUp, 1, 'looking straight up underwater is fully inside Snell window');
  assert.equal(grazing, 0, 'grazing upward angle underwater is full Total Internal Reflection');
  assert.ok(critical > 0.3 && critical < 0.7, 'transition happens smoothly around water critical angle ~48.6 deg');

  const fNormal = computeWaterSchlickFresnel(1.0);
  const fGrazing = computeWaterSchlickFresnel(0.0);
  assert.ok(Math.abs(fNormal - 0.02) < 1e-6, 'water F0 at normal incidence is 0.02');
  assert.ok(Math.abs(fGrazing - 1.0) < 1e-6, 'water Fresnel approaches 1.0 at grazing angle');
});

test('RGB colored block light propagates distinct hues for Torch, Sea Lantern, and Nether Portal', () => {
  const torchRgb = getBlockEmissionRGB(BlockId.Torch);
  const seaRgb = getBlockEmissionRGB(BlockId.SeaLantern);
  const portalRgb = getBlockEmissionRGB(BlockId.NetherPortal);

  assert.ok(torchRgb[0] > torchRgb[2], 'torch should emit warm amber (R > B)');
  assert.ok(seaRgb[2] > seaRgb[0] && seaRgb[1] > seaRgb[0], 'sea lantern should emit oceanic cyan (G,B > R)');
  assert.ok(portalRgb[2] > portalRgb[1] && portalRgb[0] > portalRgb[1], 'nether portal should emit violet-magenta (R,B > G)');

  assert.notEqual(getBlockLightColorHex(BlockId.Torch), getBlockLightColorHex(BlockId.SeaLantern));
  assert.notEqual(getBlockLightColorHex(BlockId.SeaLantern), getBlockLightColorHex(BlockId.NetherPortal));

  const world = new VoxelWorld('4242', 'overworld');
  // Clear a small flat room at y = 20..24 in chunk (0, 0)
  for (let x = 2; x <= 13; x++) {
    for (let z = 2; z <= 13; z++) {
      world.setBlock(x, 19, z, BlockId.Stone);
      for (let y = 20; y <= 24; y++) {
        world.setBlock(x, y, z, BlockId.Air);
      }
    }
  }
  world.setBlock(4, 20, 4, BlockId.SeaLantern);
  world.setBlock(11, 20, 11, BlockId.Torch);

  const grid = computeChunkBlockLight(world, 0, 0);
  // 1 block adjacent to Sea Lantern: cyan dominant
  assert.ok(grid.sampleB(5, 20, 4) > grid.sampleR(5, 20, 4), 'neighbor of sea lantern must receive cyan light');
  assert.ok(grid.sampleG(5, 20, 4) > grid.sampleR(5, 20, 4), 'neighbor of sea lantern must have strong green channel');
  // 1 block adjacent to Torch: warm amber dominant
  assert.ok(grid.sampleR(10, 20, 11) > grid.sampleB(10, 20, 11), 'neighbor of torch must receive warm amber light');

  // Verify applyColoredBlockLightTintInto matches pure tuple variant bit-for-bit
  const scratch = new Float32Array([0.4, 0.4, 0.4]);
  applyColoredBlockLightTintInto(scratch, 6, 13, 14);
  const pure = applyColoredBlockLightTint(0.4, 0.4, 0.4, 6, 13, 14);
  assert.ok(Math.abs(scratch[0] - pure[0]) < 1e-6);
  assert.ok(Math.abs(scratch[1] - pure[1]) < 1e-6);
  assert.ok(Math.abs(scratch[2] - pure[2]) < 1e-6);
  assert.ok(pure[2] > pure[0] && pure[1] > pure[0], 'cyan RGB light must tint vertex cool cyan');
});

test('selectBiomeAtmosphere routes Soul Valley to soul_ash and restricts fireflies to dusk/night', () => {
  assert.equal(selectBiomeAtmosphere('nether', 'Soul Valley', 0.5, 0, false), 'soul_ash');
  assert.equal(selectBiomeAtmosphere('nether', 'Nether Wastes', 0.5, 0, false), 'nether_ash');
  assert.equal(selectBiomeAtmosphere('overworld', 'Swamp', 0.1, 0, false), 'fireflies');
  assert.equal(selectBiomeAtmosphere('overworld', 'Swamp', 0.8, 0, false), 'none');
});
