import * as THREE from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  cos,
  dFdx,
  dFdy,
  dot,
  exp,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  normalLocal,
  normalMap,
  normalWorld,
  normalWorldGeometry,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  reflect,
  select,
  sin,
  smoothstep,
  sub,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vertexColor,
} from 'three/tsl';
import type { AtlasBundle } from '../textures';

export interface TerrainShaderUniforms {
  uWaterTime: ReturnType<typeof uniform<'float'>>;
  uSwayEnabled: ReturnType<typeof uniform<'float'>>;
  uCausticsIntensity: ReturnType<typeof uniform<'float'>>;
  uWaterLevel: ReturnType<typeof uniform<'float'>>;
  uUnderwater: ReturnType<typeof uniform<'float'>>;
  uShaderPack: ReturnType<typeof uniform<'float'>>;
  uVibrantStrength: ReturnType<typeof uniform<'float'>>;
  uV2Strength: ReturnType<typeof uniform<'float'>>;
  uPomDepth: ReturnType<typeof uniform<'float'>>;
  uSkyBounce: ReturnType<typeof uniform<'float'>>;
  uAerialScatter: ReturnType<typeof uniform<'float'>>;
  uPixelSpecular: ReturnType<typeof uniform<'float'>>;
  uWaterReflection: ReturnType<typeof uniform<'float'>>;
  uSkyZenithColor: ReturnType<typeof uniform<'color'>>;
  uSkyHorizonColor: ReturnType<typeof uniform<'color'>>;
  uSunGlowColor: ReturnType<typeof uniform<'color'>>;
  uWetness: ReturnType<typeof uniform<'float'>>;
  uSunDir: ReturnType<typeof uniform<'vec3'>>;
}

export interface TerrainMaterialBundle {
  opaqueMaterial: THREE.MeshStandardNodeMaterial;
  cutoutMaterial: THREE.MeshStandardNodeMaterial;
  waterMaterial: THREE.MeshStandardNodeMaterial;
  dropShadowGeo: THREE.CircleGeometry;
  dropShadowMat: THREE.MeshBasicMaterial;
  dropBlockOpaqueMat: THREE.MeshStandardMaterial;
  dropBlockCutoutMat: THREE.MeshStandardMaterial;
}

export interface BaseTerrainMaterialBundle {
  opaqueMaterial: THREE.MeshLambertNodeMaterial;
  cutoutMaterial: THREE.MeshLambertMaterial;
  waterMaterial: THREE.MeshLambertMaterial;
}

/**
 * Builds WebGPU/WebGL2 TSL Vibrant Visuals PBR materials:
 * - Opaque terrain: zero-bleed textureGrad, 2-step POM, MER roughness/metalness, Ice/Glass Fresnel,
 *   Snow SSS wrap tinting, Sky-Bounce GI, Mie Aerial Perspective, and Sun-Projected Beer-Lambert Caustics
 * - Cutout foliage: wind sway, cavity AO, rain wetness, and backlit Subsurface Scattering (SSS)
 * - Water: Texel-snapped 16x16 pixelated wave normals, Schlick Fresnel (F0=0.02), Beer-Lambert RGB depth
 *   absorption (0.35, 0.14, 0.08), dual sun/moon pixelated glints, and underwater Snell's Window (48.6° cone)
 */
export function createTerrainMaterials(
  atlas: AtlasBundle,
  uniforms: TerrainShaderUniforms,
): TerrainMaterialBundle {
  // 1. OPAQUE TERRAIN MATERIAL
  const opaqueMaterial = new THREE.MeshStandardNodeMaterial({
    vertexColors: false,
    roughness: 1.0,
    metalness: 1.0,
  });

  const aTileRect = attribute('aTileRect', 'vec4');
  const localUv = uv();
  const rawAtlasGradUv = localUv.mul(aTileRect.zw);
  const atlasDdx = dFdx(rawAtlasGradUv);
  const atlasDdy = dFdy(rawAtlasGradUv);
  const tileGradFootprint = max(abs(atlasDdx), abs(atlasDdy)).div(max(aTileRect.zw, vec2(0.0001)));
  const mipHalfInset = clamp(max(vec2(0.016), tileGradFootprint.mul(0.58)), vec2(0.016), vec2(0.48));
  const baseTileUv0 = clamp(fract(localUv), mipHalfInset, vec2(1.0).sub(mipHalfInset));

  const voxelViewVec = sub(cameraPosition, positionWorld);
  const camDist = length(voxelViewVec);
  const voxelViewDir = voxelViewVec.div(max(camDist, 0.001));
  const worldUp = normalWorldGeometry.y;

  // 2-step tangent-projected Parallax Occlusion Mapping (zero tile bleed)
  const pomDistFade = float(1.0).sub(smoothstep(10.0, 26.0, camDist));
  const pomScale = uniforms.uPomDepth.mul(pomDistFade);
  const absN = abs(normalWorldGeometry);
  const isTopFace = absN.y.greaterThan(0.5);
  const isXFace = absN.x.greaterThan(0.5);
  const tangViewU = select(isTopFace, voxelViewDir.x, select(isXFace, voxelViewDir.z, voxelViewDir.x));
  const tangViewV = select(isTopFace, voxelViewDir.z, voxelViewDir.y);
  const viewTilt = max(abs(dot(normalWorldGeometry, voxelViewDir)), 0.34);
  const pomDir = vec2(tangViewU, tangViewV).div(viewTilt);

  const initialAtlasUv = aTileRect.xy.add(baseTileUv0.mul(aTileRect.zw));
  const hSample1 = texture(atlas.bumpTexture, initialAtlasUv).grad(atlasDdx, atlasDdy).r;
  const pomShift1 = pomDir.mul(float(0.5).sub(hSample1)).mul(pomScale);
  const baseTileUv1 = clamp(baseTileUv0.add(pomShift1), mipHalfInset, vec2(1.0).sub(mipHalfInset));
  const midAtlasUv = aTileRect.xy.add(baseTileUv1.mul(aTileRect.zw));
  const hSample2 = texture(atlas.bumpTexture, midAtlasUv).grad(atlasDdx, atlasDdy).r;
  const pomShift2 = pomDir.mul(float(0.5).sub(hSample2)).mul(pomScale.mul(0.62));
  const baseTileUv = clamp(baseTileUv1.add(pomShift2), mipHalfInset, vec2(1.0).sub(mipHalfInset));
  const atlasTileUv = aTileRect.xy.add(baseTileUv.mul(aTileRect.zw));

  const colorSample = texture(atlas.colorTexture, atlasTileUv).grad(atlasDdx, atlasDdy);
  const ormSample = texture(atlas.roughnessTexture, atlasTileUv).grad(atlasDdx, atlasDdy);
  const matSample = texture(atlas.metalnessTexture, atlasTileUv).grad(atlasDdx, atlasDdy);
  const emissiveSample = texture(atlas.emissiveTexture, atlasTileUv).grad(atlasDdx, atlasDdy);
  const normalSample = texture(atlas.normalTexture, atlasTileUv).grad(atlasDdx, atlasDdy);
  const heightFinal = hSample2;

  // Macro anti-tiling + cavity AO + POM crevice self-shadowing
  const macroWave = sin(positionWorld.x.mul(0.21).add(cos(positionWorld.z.mul(0.19)))).mul(
    cos(positionWorld.z.mul(0.24).sub(sin(positionWorld.y.mul(0.17)))),
  );
  const macroShade = macroWave.mul(0.018).add(1.0);
  const cavityShade = mix(0.94, 1.02, ormSample.r);
  const pomCreviceAo = mix(
    float(1.0),
    clamp(heightFinal.mul(0.30).add(0.78), 0.74, 1.06),
    uniforms.uV2Strength.mul(pomDistFade),
  );

  // Dynamic rain wetness & puddles
  const porosity = ormSample.b;
  const upExposure = smoothstep(0.25, 0.85, worldUp);
  const wetMask = uniforms.uWetness.mul(porosity).mul(upExposure.mul(0.58).add(0.42));
  const pNoise = sin(positionWorld.x.mul(0.55).add(cos(positionWorld.z.mul(0.48)))).mul(0.5).add(0.5);
  const pNoise2 = cos(positionWorld.x.mul(1.12).sub(positionWorld.z.mul(0.96))).mul(0.5).add(0.5);
  const puddleMask = smoothstep(0.48, 0.74, pNoise.mul(0.65).add(pNoise2.mul(0.35)))
    .mul(upExposure)
    .mul(uniforms.uWetness)
    .mul(smoothstep(0.15, 0.5, porosity));

  // Subtle close-range voxel block seam micro-bevel (fades out cleanly past 18m)
  const edgeDistU = min(baseTileUv0.x, float(1.0).sub(baseTileUv0.x));
  const edgeDistV = min(baseTileUv0.y, float(1.0).sub(baseTileUv0.y));
  const edgeDist = min(edgeDistU, edgeDistV);
  const seamFade = float(1.0).sub(smoothstep(6.0, 17.0, camDist));
  const blockSeamShade = mix(
    float(1.0),
    mix(float(0.955), float(1.01), smoothstep(0.0, 0.042, edgeDist)),
    seamFade.mul(uniforms.uV2Strength),
  );

  const wetDarken = mix(1.0, 0.68, wetMask.mul(0.85));
  let albedoRgb = colorSample.rgb
    .mul(vertexColor().rgb)
    .mul(macroShade)
    .mul(cavityShade)
    .mul(pomCreviceAo)
    .mul(blockSeamShade)
    .mul(wetDarken);

  // Gentle natural botanical grounding (tames extreme neon-green without muddying stone/sand/snow)
  const albedoLuma = dot(albedoRgb, vec3(0.2126, 0.7152, 0.0722));
  const excessGreen = max(float(0.0), albedoRgb.g.sub(max(albedoRgb.r, albedoRgb.b)));
  const grassTame = clamp(excessGreen.mul(1.25), 0.0, 0.22);
  albedoRgb = mix(albedoRgb, vec3(albedoLuma.mul(0.92), albedoLuma.mul(0.98), albedoLuma.mul(0.84)), grassTame);

  // Physical Beer-Lambert spectral depth attenuation on submerged terrain (#008, #012, #067)
  // Red absorbs fastest (0.28/m) -> shallow sand stays golden-sage, deep beds shift lush turquoise-navy
  const wDepth = max(float(0.0), uniforms.uWaterLevel.sub(positionWorld.y));
  const submergedMask = select(positionWorld.y.lessThan(uniforms.uWaterLevel), float(1.0), float(0.0));
  const depthFade = exp(wDepth.mul(-0.14)).mul(smoothstep(0.0, 0.14, wDepth)).mul(submergedMask);
  const blR = exp(wDepth.mul(-0.24));
  const blG = exp(wDepth.mul(-0.10));
  const blB = exp(wDepth.mul(-0.06));
  const submergedBeer = vec3(blR, blG, blB);
  albedoRgb = mix(
    albedoRgb,
    albedoRgb.mul(mix(vec3(1.0), submergedBeer, float(0.45).add(uniforms.uUnderwater.mul(0.25)))),
    submergedMask.mul(smoothstep(0.0, 0.35, wDepth)),
  );

  // End Portal void albedo override (matSample.g >= 0.88)
  const animFlag = matSample.g;
  const isLava = animFlag.greaterThan(0.2).and(animFlag.lessThan(0.48));
  const isFlicker = animFlag.greaterThanEqual(0.55).and(animFlag.lessThan(0.84));
  const isEndPortal = animFlag.greaterThanEqual(0.88);
  const finalAlbedoRgb = select(isEndPortal, vec3(0.012, 0.022, 0.042), albedoRgb);

  // MER Roughness & Metalness calibration (strict matte snow/sand/stone vs wet puddles & glossy ice/metals)
  const baseRough = ormSample.g;
  const wetRough = mix(baseRough, max(float(0.20), baseRough.mul(0.48)), wetMask);
  const finalRough = mix(wetRough, float(0.07), puddleMask);
  const finalMetal = max(matSample.b, puddleMask.mul(0.18));

  // Emissive base + animated lava / flicker / End portal
  let totalEmissive = emissiveSample.rgb.mul(uniforms.uV2Strength.mul(0.26).add(1.12));

  // Lava convection pulse (#025)
  const lp = positionWorld.xz.mul(1.15).add(vec2(uniforms.uWaterTime.mul(0.32), uniforms.uWaterTime.mul(-0.24)));
  const magma1 = sin(lp.x.mul(2.4).add(cos(lp.y.mul(2.1).add(uniforms.uWaterTime.mul(0.9)))));
  const magma2 = cos(lp.x.mul(1.8).sub(lp.y.mul(2.7)).sub(uniforms.uWaterTime.mul(1.15)));
  const lavaPulse = sin(magma1.add(magma2)).mul(0.5).add(0.5).mul(0.40).add(0.80);
  const lavaEmissive = totalEmissive
    .mul(lavaPulse)
    .add(vec3(0.44, 0.14, 0.01).mul(max(float(0.0), magma1.mul(magma2))));

  // Torch/Lantern/Campfire warm subtle flicker
  const blkSeed = floor(positionWorld);
  const bPhase = fract(sin(dot(blkSeed, vec3(19.19, 47.31, 83.17))).mul(43758.5453)).mul(6.2831);
  const flicker = float(0.90)
    .add(sin(uniforms.uWaterTime.mul(5.2).add(bPhase)).mul(0.12))
    .add(sin(uniforms.uWaterTime.mul(11.7).add(bPhase.mul(2.1))).mul(0.06));
  const flickerEmissive = totalEmissive.mul(flicker);

  // End Portal parallax starfield
  const ep1 = positionWorld.xz
    .mul(1.4)
    .add(voxelViewDir.xz.mul(0.65))
    .add(vec2(uniforms.uWaterTime.mul(0.08), uniforms.uWaterTime.mul(-0.06)));
  const ep2 = positionWorld.xz
    .mul(2.7)
    .add(voxelViewDir.xz.mul(1.25))
    .add(vec2(uniforms.uWaterTime.mul(-0.12), uniforms.uWaterTime.mul(0.09)));
  const star1 = pow(fract(sin(dot(floor(ep1.mul(7.0)), vec2(127.1, 311.7))).mul(43758.5453)), 18.0);
  const star2 = pow(fract(sin(dot(floor(ep2.mul(9.0)), vec2(269.5, 183.3))).mul(43758.5453)), 20.0);
  const nebula = sin(ep1.x.mul(2.3).add(cos(ep1.y.mul(2.1).add(uniforms.uWaterTime.mul(0.5))))).mul(0.5).add(0.5);
  const portalEmissive = vec3(0.03, 0.08, 0.14)
    .mul(nebula)
    .add(vec3(0.32, 0.88, 0.96).mul(star1).mul(2.2))
    .add(vec3(0.84, 0.45, 1.0).mul(star2).mul(2.0))
    .mul(uniforms.uShaderPack.mul(0.55).add(1.1));

  totalEmissive = select(isLava, lavaEmissive, totalEmissive);
  totalEmissive = select(isFlicker, flickerEmissive, totalEmissive);
  totalEmissive = select(isEndPortal, portalEmissive, totalEmissive);

  // Ice / Glass / Wet Puddle Dielectric Fresnel Sapphire Sheen (#055, #064) + Gem/Metal Fresnel Glint
  const nDotV = max(dot(normalWorld, voxelViewDir), 0.0);
  const fresnelPow = pow(float(1.0).sub(nDotV), 4.0);
  const glossyDielectricMask = smoothstep(0.34, 0.14, finalRough)
    .mul(float(1.0).sub(smoothstep(0.25, 0.55, finalMetal)))
    .mul(smoothstep(0.4, 0.6, uniforms.uShaderPack));
  const dielectricReflCol = mix(uniforms.uSkyHorizonColor, uniforms.uSkyZenithColor.rgb.mul(vec3(0.85, 0.96, 1.18)), 0.45);
  totalEmissive = totalEmissive.add(
    dielectricReflCol.mul(fresnelPow).mul(glossyDielectricMask).mul(0.28),
  );

  const gemDistFade = float(1.0).sub(smoothstep(14.0, 36.0, camDist));
  const facetGlint = pow(
    max(
      float(0.0),
      sin(
        positionWorld.x
          .mul(6.3)
          .add(positionWorld.y.mul(5.7))
          .add(positionWorld.z.mul(7.1))
          .add(dot(voxelViewDir, uniforms.uSunDir).mul(6.0)),
      ),
    ),
    14.0,
  );
  const gemMask = smoothstep(0.4, 0.5, finalMetal).mul(smoothstep(0.4, 0.6, uniforms.uShaderPack));
  totalEmissive = totalEmissive.add(
    finalAlbedoRgb.mul(fresnelPow.mul(0.11).add(facetGlint.mul(0.15).mul(gemDistFade))).mul(finalMetal).mul(gemMask),
  );

  // Vibrant Visuals Sky-Bounce GI + Warm Sunlit Bounce + Snow SSS Translucency (#005, #007, #014, #055, #064)
  const aboveWater = select(uniforms.uUnderwater.lessThan(0.5), float(1.0), float(0.0));
  const sunFaceDot = dot(normalWorld, uniforms.uSunDir);
  const shadowZone = clamp(float(1.0).sub(max(sunFaceDot, 0.0)), 0.0, 1.0);
  const skyUpMask = smoothstep(-0.35, 0.85, worldUp);
  const groundBounceMask = smoothstep(0.15, -0.85, worldUp);
  const sunElevClamp = max(float(0.08), uniforms.uSunDir.y.add(0.10));
  const nightBounceDim = smoothstep(-0.22, 0.18, uniforms.uSunDir.y).mul(0.84).add(0.16);
  const skyBounceCol = mix(uniforms.uSkyZenithColor.rgb, uniforms.uSkyHorizonColor.rgb, 0.35)
    .mul(skyUpMask)
    .mul(shadowZone)
    .mul(0.13)
    .mul(uniforms.uSkyBounce)
    .mul(nightBounceDim);
  const earthBounceCol = mix(uniforms.uSunGlowColor.rgb, vec3(0.48, 0.40, 0.30), 0.50)
    .mul(groundBounceMask)
    .mul(sunElevClamp)
    .mul(0.075)
    .mul(uniforms.uSkyBounce);
  // Snow subsurface wrap scatter: cool sapphire interior in shadows + warm cream glow near sun edges (#055)
  const isSnowLike = smoothstep(0.68, 0.84, albedoLuma).mul(smoothstep(0.84, 0.93, finalRough));
  const snowSss = mix(vec3(0.18, 0.30, 0.52), uniforms.uSunGlowColor.rgb.mul(0.45), smoothstep(-0.25, 0.55, sunFaceDot))
    .mul(isSnowLike)
    .mul(0.09)
    .mul(uniforms.uSkyBounce)
    .mul(sunElevClamp);
  totalEmissive = totalEmissive.add(
    finalAlbedoRgb.mul(skyBounceCol.add(earthBounceCol)).mul(ormSample.r.mul(0.55).add(0.45)).add(snowSss).mul(aboveWater),
  );

  // Sky-Direction-Matched Rayleigh + Henyey-Greenstein Mie Aerial Perspective (#011, #003, #064)
  const viewRayDir = voxelViewDir.negate();
  const sunAlign = max(dot(viewRayDir, uniforms.uSunDir), 0.0);
  const mieLobe = pow(sunAlign, 5.0).mul(0.68);
  const aerialDist = smoothstep(28.0, 124.0, camDist).mul(uniforms.uAerialScatter).mul(aboveWater);
  const scatterColor = mix(uniforms.uSkyHorizonColor.rgb, uniforms.uSunGlowColor.rgb, clamp(mieLobe, 0.0, 0.85));
  totalEmissive = totalEmissive.add(scatterColor.mul(aerialDist).mul(uniforms.uV2Strength.mul(0.15).add(0.08)));

  // Texel-Snapped 16x16 Pixel-Locked Specular Highlights (#003, #007, #014)
  const pxGloss = clamp(float(1.0).sub(finalRough), 0.0, 1.0);
  const pxSpecMask = max(finalMetal.mul(0.94), max(puddleMask.mul(0.98), smoothstep(0.32, 0.86, pxGloss).mul(0.52)));
  const pxWorldPos = floor(positionWorld.mul(16.0)).add(0.5).div(16.0);
  const pxViewDir = normalize(sub(cameraPosition, pxWorldPos));
  const pxHalf = normalize(uniforms.uSunDir.add(pxViewDir));
  const pxSpecPow = mix(24.0, 82.0, pxGloss);
  const pxSpec = pow(max(dot(normalWorld, pxHalf), 0.0), pxSpecPow);
  const pxSunElev = smoothstep(-0.02, 0.24, uniforms.uSunDir.y).mul(smoothstep(0.0, 0.08, sunFaceDot));
  const pxDistFade = float(1.0).sub(smoothstep(22.0, 56.0, camDist));
  const pxSpecTint = mix(uniforms.uSunGlowColor.rgb, finalAlbedoRgb.mul(1.12), finalMetal.mul(0.6));
  totalEmissive = totalEmissive.add(
    pxSpecTint.mul(pxSpec).mul(pxSpecMask).mul(uniforms.uPixelSpecular).mul(pxSunElev).mul(pxDistFade).mul(0.44),
  );

  // Sun-Projected Dual-Layer Animated Underwater Caustics (#008, #096)
  // Projected along sunDir onto upward-facing underwater terrain, warm sunlit golden-aqua tint (#C8DE9F)
  const caustUpMask = smoothstep(0.18, 0.65, worldUp);
  const sunInvY = float(1.0).div(max(uniforms.uSunDir.y, float(0.38)));
  const sunProjXZ = uniforms.uSunDir.xz.mul(wDepth.mul(sunInvY).mul(0.45));
  const cpRaw = positionWorld.xz.sub(sunProjXZ);
  // Subtle texel-stepped caustic sharpness matching Vibrant Visuals (#008, #096)
  const cp = mix(cpRaw, floor(cpRaw.mul(12.0)).div(12.0), float(0.45)).mul(0.76);
  const ct = uniforms.uWaterTime.mul(1.38);
  const cw1 = sin(cp.x.mul(2.15).add(ct).add(cos(cp.y.mul(1.95).sub(ct.mul(0.82)))));
  const cw2 = cos(cp.x.mul(1.75).sub(ct.mul(0.92)).add(sin(cp.y.mul(2.35).add(ct.mul(1.12)))));
  const cw3 = sin(cp.x.sub(cp.y).mul(1.65).add(ct.mul(0.76)));
  const cellA = pow(clamp(float(1.0).sub(abs(cw1.add(cw2)).mul(0.56)), 0.0, 1.0), 3.4);
  const cellB = pow(clamp(float(1.0).sub(abs(cw2.sub(cw3)).mul(0.58)), 0.0, 1.0), 4.0).mul(0.72);
  const causticPattern = cellA.add(cellB).mul(caustUpMask).mul(depthFade).mul(uniforms.uCausticsIntensity);
  // Shallow sunlit water casts warm golden-sage caustics (#C8DE9F); deeper underwater shifts clean sunlit cyan
  const shallowCausticCol = mix(vec3(0.78, 0.87, 0.62), uniforms.uSunGlowColor.rgb.mul(vec3(0.86, 0.94, 0.72)), 0.45);
  const deepCausticCol = vec3(0.42, 0.86, 0.96);
  const causticTint = mix(shallowCausticCol, deepCausticCol, clamp(wDepth.mul(0.14).add(uniforms.uUnderwater.mul(0.32)), 0.0, 1.0));
  totalEmissive = totalEmissive.add(causticTint.mul(causticPattern).mul(uniforms.uUnderwater.mul(0.32).add(0.48)));

  // Distance-faded tangent-space normal map
  const distNormalFade = float(1.0).sub(smoothstep(28.0, 62.0, camDist).mul(0.62));
  const puddleFlat = float(1.0).sub(puddleMask.mul(0.74));
  const baseNormalAmt = mix(float(0.22), float(0.44), uniforms.uV2Strength);
  const normalStrength = distNormalFade.mul(puddleFlat).mul(baseNormalAmt);

  opaqueMaterial.colorNode = finalAlbedoRgb;
  opaqueMaterial.roughnessNode = finalRough;
  opaqueMaterial.metalnessNode = finalMetal;
  opaqueMaterial.emissiveNode = totalEmissive;
  opaqueMaterial.normalNode = normalMap(normalSample, vec2(normalStrength, normalStrength));

  // 2. CUTOUT FOLIAGE MATERIAL (Wind Sway + Cavity AO + Wetness + Backlit Subsurface Scattering #005, #007)
  const cutoutMaterial = new THREE.MeshStandardNodeMaterial({
    vertexColors: false,
    alphaTest: 0.45,
    roughness: 1.0,
    metalness: 1.0,
    side: THREE.DoubleSide,
  });

  const aSway = attribute('aSway', 'float');
  const swayAmt = aSway.mul(uniforms.uSwayEnabled);
  const swayPhase = positionLocal.x.mul(0.72).add(positionLocal.z.mul(0.64)).add(positionLocal.y.mul(0.35));
  const gustX = sin(uniforms.uWaterTime.mul(1.9).add(swayPhase))
    .mul(0.048)
    .add(sin(uniforms.uWaterTime.mul(3.1).add(swayPhase.mul(1.7))).mul(0.016));
  const gustZ = cos(uniforms.uWaterTime.mul(1.55).add(swayPhase.mul(0.9))).mul(0.032);
  cutoutMaterial.positionNode = positionLocal.add(vec3(gustX.mul(swayAmt), 0.0, gustZ.mul(swayAmt)));

  const cUv = uv();
  const cColor = texture(atlas.colorTexture, cUv);
  const cOrm = texture(atlas.roughnessTexture, cUv);
  const cMat = texture(atlas.metalnessTexture, cUv);
  const cEmissive = texture(atlas.emissiveTexture, cUv);
  const cNormal = texture(atlas.normalTexture, cUv);

  const cAlbedoRaw = cColor.rgb
    .mul(vertexColor().rgb)
    .mul(mix(0.93, 1.02, cOrm.r))
    .mul(mix(1.0, 0.84, uniforms.uWetness.mul(0.55)));
  const cLuma = dot(cAlbedoRaw, vec3(0.2126, 0.7152, 0.0722));
  const cExcessGreen = max(float(0.0), cAlbedoRaw.g.sub(max(cAlbedoRaw.r, cAlbedoRaw.b)));
  const cAlbedo = mix(
    cAlbedoRaw,
    vec3(cLuma.mul(0.92), cLuma.mul(0.98), cLuma.mul(0.84)),
    clamp(cExcessGreen.mul(1.1), 0.0, 0.2),
  );
  const cRough = mix(cOrm.g, max(float(0.24), cOrm.g.mul(0.56)), uniforms.uWetness.mul(0.72));

  // Translucent foliage Subsurface Scattering (golden backlit glow through leaves & tall grass)
  const cViewDir = normalize(sub(positionWorld, cameraPosition));
  const sunBacklit = pow(clamp(dot(cViewDir, uniforms.uSunDir), 0.0, 1.0), 2.4);
  const cSunElev = smoothstep(-0.04, 0.30, uniforms.uSunDir.y);
  const vibrantBoost = uniforms.uVibrantStrength.mul(0.62).add(uniforms.uV2Strength.mul(0.28)).add(1.0);
  const sssAmt = cMat.r
    .mul(cSunElev)
    .mul(sunBacklit.mul(0.58).add(0.14))
    .mul(vibrantBoost)
    .mul(smoothstep(0.4, 0.6, uniforms.uShaderPack));
  const sssTint = mix(
    vec3(1.12, 1.24, 0.72),
    vec3(1.24, 1.32, 0.66).mul(mix(vec3(1.0), uniforms.uSunGlowColor.rgb, 0.55)),
    uniforms.uVibrantStrength,
  );

  cutoutMaterial.colorNode = cAlbedo;
  cutoutMaterial.opacityNode = cColor.a;
  cutoutMaterial.roughnessNode = cRough;
  cutoutMaterial.metalnessNode = cMat.b;
  cutoutMaterial.emissiveNode = cEmissive.rgb.mul(1.12).add(cAlbedo.mul(sssTint).mul(sssAmt));
  cutoutMaterial.normalNode = normalMap(cNormal, vec2(0.18, 0.18));

  // 3. VIBRANT VISUALS WATER & NETHER PORTAL MATERIAL
  // Texel-snapped 16x16 pixelated wave normals + Schlick Fresnel (F0=0.02) + Beer-Lambert RGB Absorption
  // + Dual Sun/Moon Pixel Glint Path + Underwater Snell's Window (48.6° critical cone #012)
  const waterMaterial = new THREE.MeshStandardNodeMaterial({
    vertexColors: false,
    transparent: true,
    opacity: 0.82,
    roughness: 0.08,
    metalness: 0.08,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const wRipple = sin(positionLocal.x.mul(1.45).add(uniforms.uWaterTime.mul(2.1)))
    .mul(0.032)
    .add(cos(positionLocal.z.mul(1.65).sub(uniforms.uWaterTime.mul(1.7))).mul(0.028))
    .add(
      sin(positionLocal.x.add(positionLocal.z).mul(2.5).add(uniforms.uWaterTime.mul(2.8)))
        .mul(0.012)
        .mul(uniforms.uV2Strength),
    );
  const isTopWater = select(normalLocal.y.greaterThan(0.5), float(1.0), float(0.0));
  waterMaterial.positionNode = positionLocal.add(vec3(0.0, wRipple.mul(isTopWater), 0.0));

  const wTex = texture(atlas.colorTexture, uv());
  const wBaseCol = wTex.rgb.mul(vertexColor().rgb);
  const isPortalSurf = wBaseCol.r.greaterThan(0.32).and(wBaseCol.b.greaterThan(0.42)).and(wBaseCol.g.lessThan(0.42));

  // Texel-snapped 1/16-block water coordinates create authentic Vibrant Visuals pixelated waves & glints (#006, #012, #014)
  const pxWaterXZ = floor(positionWorld.xz.mul(16.0)).div(16.0);
  const waveSampleXZ = mix(positionWorld.xz, pxWaterXZ, mix(float(0.62), float(0.84), uniforms.uVibrantStrength));

  const wx1 = cos(
    waveSampleXZ.x
      .mul(2.9)
      .add(uniforms.uWaterTime.mul(2.2))
      .add(sin(waveSampleXZ.y.mul(2.1).sub(uniforms.uWaterTime.mul(1.4)))),
  ).mul(0.115);
  const wz1 = sin(
    waveSampleXZ.y
      .mul(3.2)
      .sub(uniforms.uWaterTime.mul(1.9))
      .add(cos(waveSampleXZ.x.mul(2.3).add(uniforms.uWaterTime.mul(1.6)))),
  ).mul(0.115);
  const wx2 = cos(waveSampleXZ.x.mul(6.4).sub(waveSampleXZ.y.mul(5.6)).add(uniforms.uWaterTime.mul(3.4))).mul(0.052);
  const wz2 = sin(waveSampleXZ.x.mul(5.6).add(waveSampleXZ.y.mul(6.2)).sub(uniforms.uWaterTime.mul(3.0))).mul(-0.052);
  const wx3 = sin(waveSampleXZ.x.mul(12.0).add(waveSampleXZ.y.mul(9.6)).sub(uniforms.uWaterTime.mul(4.5)))
    .mul(0.028)
    .mul(uniforms.uV2Strength);
  const wz3 = cos(waveSampleXZ.x.mul(10.4).sub(waveSampleXZ.y.mul(11.8)).add(uniforms.uWaterTime.mul(4.1)))
    .mul(0.028)
    .mul(uniforms.uV2Strength);
  const waveWorldN = normalize(vec3(wx1.add(wx2).add(wx3).mul(isTopWater), 1.0, wz1.add(wz2).add(wz3).mul(isTopWater)));

  const wViewDir = normalize(sub(cameraPosition, positionWorld));
  const wNDotV = max(abs(dot(waveWorldN, wViewDir)), 0.0);

  // Physical Beer-Lambert optical path absorption (R=0.35, G=0.14, B=0.08):
  // Steep view (shallow optical path) -> warm sage-turquoise (#84B188 / #5DA29B), grazing -> deep oceanic indigo (#0D243C)
  const opticalDepthM = clamp(float(1.15).div(max(wNDotV, float(0.22))).sub(0.65), 0.25, 7.5);
  const beerTrans = vec3(
    exp(opticalDepthM.mul(-0.35)),
    exp(opticalDepthM.mul(-0.14)),
    exp(opticalDepthM.mul(-0.08)),
  );
  const shallowBody = vec3(0.045, 0.34, 0.44); // crystal turquoise shallows (linear RGB)
  const deepBody = vec3(0.008, 0.048, 0.145); // deep ocean indigo (linear RGB)
  const beerBodyCol = mix(deepBody, shallowBody, clamp(beerTrans.g.mul(0.85).add(beerTrans.r.mul(0.25)), 0.0, 1.0));

  const wc1 = sin(waveSampleXZ.x.mul(2.8).add(uniforms.uWaterTime.mul(2.0))).mul(
    cos(waveSampleXZ.y.mul(2.6).sub(uniforms.uWaterTime.mul(1.6))),
  );
  const wc2 = sin(waveSampleXZ.x.mul(4.8).sub(uniforms.uWaterTime.mul(1.5)).add(waveSampleXZ.y.mul(3.8))).mul(0.5);
  const wWaveCrest = max(float(0.0), wc1.add(wc2.mul(0.5)));
  const spBoost = float(1.0).add(uniforms.uShaderPack.mul(0.28)).add(uniforms.uVibrantStrength.mul(0.14));

  const waterBody = mix(wBaseCol.mul(vec3(0.52, 0.84, 0.96)), beerBodyCol, mix(0.45, 0.76, uniforms.uVibrantStrength))
    .add(vec3(0.018, 0.055, 0.075).mul(wWaveCrest).mul(spBoost));

  // Physical Schlick Fresnel (F0 = 0.02, power 5) sky + cloud + horizon reflection (#006, #014, #100)
  const wRefl = reflect(wViewDir.negate(), waveWorldN);
  const reflUp = clamp(wRefl.y, 0.0, 1.0);
  const reflSkyBase = mix(
    uniforms.uSkyHorizonColor.rgb,
    uniforms.uSkyZenithColor.rgb,
    pow(reflUp, 0.56),
  );
  const reflSunFwd = pow(max(dot(normalize(wRefl), uniforms.uSunDir), 0.0), 8.0).mul(
    smoothstep(-0.04, 0.25, uniforms.uSunDir.y),
  );
  const cloudUv = waveSampleXZ
    .mul(0.036)
    .add(wRefl.xz.div(max(wRefl.y.add(0.28), 0.28)).mul(0.24))
    .add(vec2(uniforms.uWaterTime.mul(0.016), 0.0));
  const cWisp = smoothstep(0.42, 0.84, sin(cloudUv.x.mul(2.0).add(cos(cloudUv.y.mul(1.7)))).mul(0.5).add(0.5));
  const reflSky = min(
    mix(
      reflSkyBase.add(uniforms.uSunGlowColor.rgb.mul(reflSunFwd).mul(0.45)),
      mix(uniforms.uSunGlowColor.rgb, vec3(0.95), 0.58),
      cWisp.mul(0.24).mul(smoothstep(0.05, 0.45, reflUp)),
    ),
    vec3(1.15),
  );

  const schlickExact = float(0.02).add(float(0.98).mul(pow(float(1.0).sub(wNDotV), 5.0)));
  const wFresnelMix = clamp(
    schlickExact.mul(float(1.05).add(uniforms.uWaterReflection.mul(0.24))).add(float(0.03).mul(uniforms.uWaterReflection)),
    0.03,
    0.82,
  ).mul(isTopWater);
  const surfaceWaterColor = mix(waterBody, reflSky, wFresnelMix);

  // Underwater Snell's Window (#012): critical angle 48.6° (cos ≈ 0.661) when looking up from beneath water
  const lookingFromBelow = uniforms.uUnderwater.mul(select(cameraPosition.y.lessThan(positionWorld.y), float(1.0), float(0.0))).mul(isTopWater);
  const upRayToSurf = normalize(sub(positionWorld, cameraPosition));
  const snellCos = clamp(dot(upRayToSurf, waveWorldN), 0.0, 1.0);
  const snellWindowMask = smoothstep(0.58, 0.70, snellCos);
  const snellSkyCol = mix(vec3(0.11, 0.35, 0.48), uniforms.uSkyHorizonColor.rgb.mul(vec3(0.72, 0.94, 1.06)), 0.55);
  const snellSunCore = pow(max(dot(upRayToSurf, uniforms.uSunDir), 0.0), 18.0)
    .mul(smoothstep(-0.02, 0.25, uniforms.uSunDir.y));
  const snellRefracted = snellSkyCol.add(uniforms.uSunGlowColor.rgb.mul(snellSunCore).mul(0.85));
  const snellTirDark = vec3(0.035, 0.133, 0.208).add(vec3(0.015, 0.045, 0.07).mul(wWaveCrest)); // #092235 TIR
  const snellFinalCol = mix(snellTirDark, snellRefracted, snellWindowMask);
  const waterFinalColor = mix(surfaceWaterColor, snellFinalCol, lookingFromBelow);

  // Dual Pixel-Locked Sun & Moon Specular Glint Path (#006, #014, #099)
  const sunVis = smoothstep(-0.02, 0.18, uniforms.uSunDir.y);
  const moonDir = uniforms.uSunDir.negate();
  const moonVis = smoothstep(-0.02, 0.22, moonDir.y);
  const wHSun = normalize(uniforms.uSunDir.add(wViewDir));
  const wHMoon = normalize(moonDir.add(wViewDir));
  const sunGlint = pow(max(dot(waveWorldN, wHSun), 0.0), mix(58.0, 148.0, uniforms.uVibrantStrength));
  const moonGlint = pow(max(dot(waveWorldN, wHMoon), 0.0), 96.0);
  const pxShimmer = sin(pxWaterXZ.x.mul(7.2).add(uniforms.uWaterTime.mul(2.8)))
    .mul(cos(pxWaterXZ.y.mul(6.8).sub(uniforms.uWaterTime.mul(2.4))))
    .mul(0.52)
    .add(0.48);
  const sunGlintCol = mix(vec3(1.0, 0.90, 0.60), uniforms.uSunGlowColor.rgb, 0.55)
    .mul(sunGlint)
    .mul(pxShimmer)
    .mul(mix(0.42, 0.92, uniforms.uVibrantStrength))
    .mul(sunVis);
  const moonGlintCol = vec3(0.82, 0.89, 1.0)
    .mul(moonGlint)
    .mul(pxShimmer)
    .mul(0.42)
    .mul(moonVis);
  const waterGlintEmissive = sunGlintCol
    .add(moonGlintCol)
    .mul(float(1.0).sub(lookingFromBelow))
    .mul(smoothstep(0.4, 0.6, uniforms.uShaderPack))
    .add(snellRefracted.mul(snellWindowMask).mul(lookingFromBelow).mul(0.45));

  // Nether Portal swirl
  const swirl = sin(
    positionWorld.y
      .mul(5.2)
      .sub(uniforms.uWaterTime.mul(4.2))
      .add(sin(positionWorld.x.mul(4.1).add(positionWorld.z.mul(4.1)).add(uniforms.uWaterTime.mul(2.3)))),
  )
    .mul(0.5)
    .add(0.5);
  const portalColor = wBaseCol.add(vec3(0.28, 0.05, 0.42).mul(swirl));
  const pSwirl = sin(positionWorld.y.mul(4.8).sub(uniforms.uWaterTime.mul(3.8)).add(positionWorld.x.mul(3.0)))
    .mul(0.45)
    .add(0.55);
  const portalEmissiveCol = vec3(0.92, 0.22, 1.48).mul(pSwirl).mul(smoothstep(0.4, 0.6, uniforms.uShaderPack));

  // Physical angle-dependent opacity: crystal-clear sunlit riverbeds from above, rich reflective ocean at grazing angles
  const surfaceOpacity = clamp(
    wTex.a.mul(mix(0.42, 0.90, smoothstep(0.08, 0.84, float(1.0).sub(wNDotV)))).add(schlickExact.mul(0.28)),
    0.42,
    0.94,
  );
  const snellOpacity = mix(float(0.94), float(0.68), snellWindowMask);
  const finalWaterOpacity = mix(surfaceOpacity, snellOpacity, lookingFromBelow);

  waterMaterial.colorNode = select(isPortalSurf, portalColor, waterFinalColor);
  waterMaterial.opacityNode = select(isPortalSurf, wTex.a.mul(0.82), finalWaterOpacity);
  waterMaterial.emissiveNode = select(isPortalSurf, portalEmissiveCol, waterGlintEmissive);

  // Soft radial contact shadow shared by dropped items
  const dropShadowGeo = new THREE.CircleGeometry(0.22, 12);
  dropShadowGeo.rotateX(-Math.PI / 2);
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 32;
  shCanvas.height = 32;
  const shCtx = shCanvas.getContext('2d')!;
  const shGrad = shCtx.createRadialGradient(16, 16, 2, 16, 16, 15);
  shGrad.addColorStop(0, 'rgba(0,0,0,0.42)');
  shGrad.addColorStop(1, 'rgba(0,0,0,0)');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 32, 32);
  const dropShadowMat = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(shCanvas),
    transparent: true,
    depthWrite: false,
  });

  const dropBlockOpaqueMat = new THREE.MeshStandardMaterial({
    map: atlas.colorTexture,
    normalMap: atlas.normalTexture,
    normalScale: new THREE.Vector2(0.3, 0.3),
    roughnessMap: atlas.roughnessTexture,
    metalnessMap: atlas.metalnessTexture,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: atlas.emissiveTexture,
    emissiveIntensity: 1.05,
    roughness: 1.0,
    metalness: 1.0,
  });

  const dropBlockCutoutMat = new THREE.MeshStandardMaterial({
    map: atlas.colorTexture,
    normalMap: atlas.normalTexture,
    normalScale: new THREE.Vector2(0.2, 0.2),
    roughnessMap: atlas.roughnessTexture,
    metalnessMap: atlas.metalnessTexture,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: atlas.emissiveTexture,
    emissiveIntensity: 1.0,
    transparent: true,
    alphaTest: 0.45,
    roughness: 1.0,
    metalness: 1.0,
  });

  return {
    opaqueMaterial,
    cutoutMaterial,
    waterMaterial,
    dropShadowGeo,
    dropShadowMat,
    dropBlockOpaqueMat,
    dropBlockCutoutMat,
  };
}

/**
 * Lightweight, guaranteed-compilable base voxel terrain materials for software WebGL2
 * renderers (SwiftShader/llvmpipe) and automatic compile-error / zero-draw-call fallback.
 * Uses only a single atlas color lookup per fragment (zero POM, zero dFdx/dFdy/textureGrad,
 * zero extra PBR samplers) so SwiftShader compiles in milliseconds and renders reliably.
 */
export function createBaseTerrainMaterials(atlas: AtlasBundle): BaseTerrainMaterialBundle {
  const opaqueMaterial = new THREE.MeshLambertNodeMaterial({
    vertexColors: false,
  });
  const aTileRect = attribute('aTileRect', 'vec4');
  const tileUv = clamp(fract(uv()), vec2(0.012), vec2(0.988));
  const atlasTileUv = aTileRect.xy.add(tileUv.mul(aTileRect.zw));
  opaqueMaterial.colorNode = texture(atlas.colorTexture, atlasTileUv).rgb.mul(vertexColor().rgb);

  const cutoutMaterial = new THREE.MeshLambertMaterial({
    map: atlas.colorTexture,
    vertexColors: true,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
  });

  const waterMaterial = new THREE.MeshLambertMaterial({
    map: atlas.colorTexture,
    vertexColors: true,
    transparent: true,
    opacity: 0.74,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  return {
    opaqueMaterial,
    cutoutMaterial,
    waterMaterial,
  };
}
