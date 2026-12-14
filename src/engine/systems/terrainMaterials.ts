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
  vec4,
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

/**
 * Builds WebGPU/WebGL2 TSL Graphics V2 (LabPBR + 4K POM + Aerial Scattering + 4-Octave Water)
 * voxel terrain, foliage cutout, animated water/portal, and shared dropped-item materials.
 */
export function createTerrainMaterials(
  atlas: AtlasBundle,
  uniforms: TerrainShaderUniforms,
): TerrainMaterialBundle {
  // 1. OPAQUE TERRAIN MATERIAL (Greedy-meshed zero-bleed textureGrad + 4K POM + ORM + Normal + V2 GI)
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

  // Graphics V2 4K Parallax Occlusion Mapping (2-step tangent-projected height displacement, zero tile bleed)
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

  // Macro anti-tiling + subtle cavity AO + Graphics V2 POM crevice self-shadowing
  const macroWave = sin(positionWorld.x.mul(0.21).add(cos(positionWorld.z.mul(0.19)))).mul(
    cos(positionWorld.z.mul(0.24).sub(sin(positionWorld.y.mul(0.17)))),
  );
  const macroShade = macroWave.mul(0.022).add(1.0);
  const cavityShade = mix(0.95, 1.01, ormSample.r);
  const pomCreviceAo = mix(
    float(1.0),
    clamp(heightFinal.mul(0.32).add(0.76), 0.72, 1.06),
    uniforms.uV2Strength.mul(pomDistFade),
  );

  // Dynamic rain wetness & puddles
  const porosity = ormSample.b;
  const upExposure = smoothstep(0.25, 0.85, worldUp);
  const wetMask = uniforms.uWetness.mul(porosity).mul(upExposure.mul(0.58).add(0.42));
  const pNoise = sin(positionWorld.x.mul(0.55).add(cos(positionWorld.z.mul(0.48)))).mul(0.5).add(0.5);
  const pNoise2 = cos(positionWorld.x.mul(1.12).sub(positionWorld.z.mul(0.96))).mul(0.5).add(0.5);
  const puddleMask = smoothstep(0.46, 0.72, pNoise.mul(0.65).add(pNoise2.mul(0.35)))
    .mul(upExposure)
    .mul(uniforms.uWetness)
    .mul(smoothstep(0.15, 0.5, porosity));

  // Subtle close-range voxel block seam micro-bevel (fades out beyond 18m for zero distant aliasing)
  const edgeDistU = min(baseTileUv0.x, float(1.0).sub(baseTileUv0.x));
  const edgeDistV = min(baseTileUv0.y, float(1.0).sub(baseTileUv0.y));
  const edgeDist = min(edgeDistU, edgeDistV);
  const seamFade = float(1.0).sub(smoothstep(7.0, 18.0, camDist));
  const blockSeamShade = mix(float(1.0), mix(float(0.955), float(1.01), smoothstep(0.0, 0.045, edgeDist)), seamFade.mul(uniforms.uV2Strength));

  const wetDarken = mix(1.0, 0.67, wetMask.mul(0.85));
  let albedoRgb = colorSample.rgb
    .mul(vertexColor().rgb)
    .mul(macroShade)
    .mul(cavityShade)
    .mul(pomCreviceAo)
    .mul(blockSeamShade)
    .mul(wetDarken);

  // Subtle natural grounding pass: prevents bright lime-green grass/foliage from looking cartoonish
  const albedoLuma = dot(albedoRgb, vec3(0.2126, 0.7152, 0.0722));
  const excessGreen = max(float(0.0), albedoRgb.g.sub(max(albedoRgb.r, albedoRgb.b)));
  const grassTame = clamp(excessGreen.mul(1.8), 0.0, 0.34);
  albedoRgb = mix(albedoRgb, vec3(albedoLuma.mul(0.92), albedoLuma.mul(0.97), albedoLuma.mul(0.84)), grassTame).mul(0.93);

  // Underwater turquoise depth tint on submerged terrain
  const wDepth = max(float(0.0), uniforms.uWaterLevel.sub(positionWorld.y));
  const submergedMask = select(positionWorld.y.lessThan(uniforms.uWaterLevel), float(1.0), float(0.0));
  const depthFade = exp(wDepth.mul(-0.13)).mul(smoothstep(0.0, 0.12, wDepth)).mul(submergedMask);
  albedoRgb = mix(
    albedoRgb,
    albedoRgb.mul(vec3(0.76, 0.98, 1.08)),
    uniforms.uUnderwater.mul(depthFade).mul(0.45),
  );

  // End Portal void albedo override (matSample.g >= 0.88)
  const animFlag = matSample.g;
  const isLava = animFlag.greaterThan(0.2).and(animFlag.lessThan(0.48));
  const isFlicker = animFlag.greaterThanEqual(0.55).and(animFlag.lessThan(0.84));
  const isEndPortal = animFlag.greaterThanEqual(0.88);
  const finalAlbedoRgb = select(isEndPortal, vec3(0.015, 0.025, 0.045), albedoRgb);

  // Roughness & Metalness with rain puddles & V2 micro-gloss contrast
  const baseRough = ormSample.g;
  const wetRough = mix(baseRough, max(float(0.22), baseRough.mul(0.50)), wetMask);
  const finalRough = mix(wetRough, float(0.08), puddleMask);
  const finalMetal = max(matSample.b, puddleMask.mul(0.18));

  // Emissive base + animated lava / flicker / End portal
  let totalEmissive = emissiveSample.rgb.mul(uniforms.uV2Strength.mul(0.28).add(1.15));

  // Lava pulse
  const lp = positionWorld.xz.mul(1.15).add(vec2(uniforms.uWaterTime.mul(0.32), uniforms.uWaterTime.mul(-0.24)));
  const magma1 = sin(lp.x.mul(2.4).add(cos(lp.y.mul(2.1).add(uniforms.uWaterTime.mul(0.9)))));
  const magma2 = cos(lp.x.mul(1.8).sub(lp.y.mul(2.7)).sub(uniforms.uWaterTime.mul(1.15)));
  const lavaPulse = sin(magma1.add(magma2)).mul(0.5).add(0.5).mul(0.42).add(0.78);
  const lavaEmissive = totalEmissive
    .mul(lavaPulse)
    .add(vec3(0.45, 0.14, 0.01).mul(max(float(0.0), magma1.mul(magma2))));

  // Torch/Lantern subtle flicker
  const blkSeed = floor(positionWorld);
  const bPhase = fract(sin(dot(blkSeed, vec3(19.19, 47.31, 83.17))).mul(43758.5453)).mul(6.2831);
  const flicker = float(0.88)
    .add(sin(uniforms.uWaterTime.mul(5.2).add(bPhase)).mul(0.16))
    .add(sin(uniforms.uWaterTime.mul(11.7).add(bPhase.mul(2.1))).mul(0.08));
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

  // Gem/Mineral Fresnel glint
  const nDotV = max(dot(normalWorld, voxelViewDir), 0.0);
  const fresnelGem = pow(float(1.0).sub(nDotV), 3.6);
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
    finalAlbedoRgb.mul(fresnelGem.mul(0.11).add(facetGlint.mul(0.16).mul(gemDistFade))).mul(finalMetal).mul(gemMask),
  );

  // Graphics V2 Sky-Bounce GI + Warm Sunlit Bounce
  const aboveWater = select(uniforms.uUnderwater.lessThan(0.5), float(1.0), float(0.0));
  const sunFaceDot = dot(normalWorld, uniforms.uSunDir);
  const shadowZone = clamp(float(1.0).sub(max(sunFaceDot, 0.0)), 0.0, 1.0);
  const skyUpMask = smoothstep(-0.35, 0.85, worldUp);
  const groundBounceMask = smoothstep(0.15, -0.85, worldUp);
  const skyBounceCol = uniforms.uSkyZenithColor.mul(skyUpMask).mul(shadowZone).mul(0.105).mul(uniforms.uSkyBounce);
  const earthBounceCol = mix(uniforms.uSunGlowColor, vec3(0.46, 0.39, 0.28), 0.52)
    .mul(groundBounceMask)
    .mul(max(float(0.18), uniforms.uSunDir.y.add(0.14)))
    .mul(0.075)
    .mul(uniforms.uSkyBounce);
  totalEmissive = totalEmissive.add(
    finalAlbedoRgb.mul(skyBounceCol.add(earthBounceCol)).mul(ormSample.r.mul(0.55).add(0.45)).mul(aboveWater),
  );

  // Graphics V2 Atmospheric Rayleigh + Mie Forward Scattering (Aerial Perspective on distant ridges)
  const viewRayDir = voxelViewDir.negate();
  const sunAlign = max(dot(viewRayDir, uniforms.uSunDir), 0.0);
  const mieLobe = pow(sunAlign, 5.5).mul(0.62);
  const aerialDist = smoothstep(26.0, 118.0, camDist).mul(uniforms.uAerialScatter).mul(aboveWater);
  const scatterColor = mix(uniforms.uSkyHorizonColor, uniforms.uSunGlowColor, clamp(mieLobe, 0.0, 0.85));
  totalEmissive = totalEmissive.add(scatterColor.mul(aerialDist).mul(uniforms.uV2Strength.mul(0.16).add(0.08)));

  // Pixel-Locked & Micro-Facet Specular Highlights
  const pxGloss = clamp(float(1.0).sub(finalRough), 0.0, 1.0);
  const pxSpecMask = max(finalMetal.mul(0.94), max(puddleMask.mul(0.98), smoothstep(0.30, 0.86, pxGloss).mul(0.52)));
  const pxWorldPos = floor(positionWorld.mul(16.0)).add(0.5).div(16.0);
  const pxViewDir = normalize(sub(cameraPosition, pxWorldPos));
  const pxHalf = normalize(uniforms.uSunDir.add(pxViewDir));
  const pxSpecPow = mix(22.0, 78.0, pxGloss);
  const pxSpec = pow(max(dot(normalWorld, pxHalf), 0.0), pxSpecPow);
  const pxSunElev = smoothstep(-0.02, 0.24, uniforms.uSunDir.y).mul(smoothstep(0.0, 0.08, sunFaceDot));
  const pxDistFade = float(1.0).sub(smoothstep(22.0, 56.0, camDist));
  const pxSpecTint = mix(uniforms.uSunGlowColor, finalAlbedoRgb.mul(1.12), finalMetal.mul(0.6));
  totalEmissive = totalEmissive.add(
    pxSpecTint.mul(pxSpec).mul(pxSpecMask).mul(uniforms.uPixelSpecular).mul(pxSunElev).mul(pxDistFade).mul(0.45),
  );

  // Shimmering Underwater RGB Caustics
  const caustUpMask = smoothstep(-0.15, 0.55, worldUp);
  const cp = positionWorld.xz.mul(0.72).add(vec2(wDepth.mul(0.11), wDepth.mul(-0.09)));
  const ct = uniforms.uWaterTime.mul(1.45);
  const cw1 = sin(cp.x.mul(2.15).add(ct).add(cos(cp.y.mul(1.95).sub(ct.mul(0.82)))));
  const cw2 = cos(cp.x.mul(1.75).sub(ct.mul(0.92)).add(sin(cp.y.mul(2.35).add(ct.mul(1.12)))));
  const cw3 = sin(cp.x.sub(cp.y).mul(1.55).add(ct.mul(0.76)));
  const netR = pow(clamp(float(1.0).sub(abs(cw1.add(cw2.mul(0.96))).mul(0.54)), 0.0, 1.0), 3.0);
  const netG = pow(clamp(float(1.0).sub(abs(cw1.add(cw2)).mul(0.54)), 0.0, 1.0), 3.0);
  const netB = pow(clamp(float(1.0).sub(abs(cw1.mul(0.96).add(cw2)).mul(0.54)), 0.0, 1.0), 3.0);
  const net2 = pow(clamp(float(1.0).sub(abs(cw2.sub(cw3)).mul(0.58)), 0.0, 1.0), 4.0).mul(0.65);
  const causticRgb = vec3(netR, netG, netB)
    .add(vec3(net2))
    .mul(caustUpMask)
    .mul(depthFade)
    .mul(uniforms.uCausticsIntensity);
  const causticTint = mix(vec3(0.32, 0.78, 0.96), vec3(0.5, 0.96, 1.1), uniforms.uUnderwater);
  totalEmissive = totalEmissive.add(causticTint.mul(causticRgb).mul(uniforms.uUnderwater.mul(0.34).add(0.46)));

  // Distance-faded tangent-space normal map (crisper micro-relief in Graphics V2!)
  const distNormalFade = float(1.0).sub(smoothstep(28.0, 62.0, camDist).mul(0.62));
  const puddleFlat = float(1.0).sub(puddleMask.mul(0.72));
  const baseNormalAmt = mix(float(0.20), float(0.44), uniforms.uV2Strength);
  const normalStrength = distNormalFade.mul(puddleFlat).mul(baseNormalAmt);

  opaqueMaterial.colorNode = finalAlbedoRgb;
  opaqueMaterial.roughnessNode = finalRough;
  opaqueMaterial.metalnessNode = finalMetal;
  opaqueMaterial.emissiveNode = totalEmissive;
  opaqueMaterial.normalNode = normalMap(normalSample, vec2(normalStrength, normalStrength));

  // 2. CUTOUT FOLIAGE MATERIAL (Wind Sway + Cavity AO + Wetness + Backlit Subsurface)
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
  const cAlbedo = mix(cAlbedoRaw, vec3(cLuma.mul(0.9), cLuma.mul(0.96), cLuma.mul(0.82)), clamp(cExcessGreen.mul(1.5), 0.0, 0.28)).mul(0.92);
  const cRough = mix(cOrm.g, max(float(0.24), cOrm.g.mul(0.56)), uniforms.uWetness.mul(0.72));

  const cViewDir = normalize(sub(positionWorld, cameraPosition));
  const sunBacklit = pow(clamp(dot(cViewDir, uniforms.uSunDir), 0.0, 1.0), 2.3);
  const cSunElev = smoothstep(-0.05, 0.32, uniforms.uSunDir.y);
  const vibrantBoost = uniforms.uVibrantStrength.mul(0.58).add(uniforms.uV2Strength.mul(0.28)).add(1.0);
  const sssAmt = cMat.r
    .mul(cSunElev)
    .mul(sunBacklit.mul(0.52).add(0.12))
    .mul(vibrantBoost)
    .mul(smoothstep(0.4, 0.6, uniforms.uShaderPack));
  const sssTint = mix(
    vec3(1.12, 1.24, 0.72),
    vec3(1.25, 1.35, 0.64).mul(mix(vec3(1.0), uniforms.uSunGlowColor, 0.48)),
    uniforms.uVibrantStrength,
  );

  cutoutMaterial.colorNode = cAlbedo;
  cutoutMaterial.opacityNode = cColor.a;
  cutoutMaterial.roughnessNode = cRough;
  cutoutMaterial.metalnessNode = cMat.b;
  cutoutMaterial.emissiveNode = cEmissive.rgb.mul(1.08).add(cAlbedo.mul(sssTint).mul(sssAmt));
  cutoutMaterial.normalNode = normalMap(cNormal, vec2(0.18, 0.18));

  // 3. GRAPHICS V2 WATER & NETHER PORTAL MATERIAL (4-Octave Gerstner Waves + Fresnel Sky/Cloud Reflection + RGB Sun Glints)
  const waterMaterial = new THREE.MeshStandardNodeMaterial({
    vertexColors: false,
    transparent: true,
    opacity: 0.82,
    roughness: 0.06,
    metalness: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const wRipple = sin(positionLocal.x.mul(1.45).add(uniforms.uWaterTime.mul(2.2)))
    .mul(0.036)
    .add(cos(positionLocal.z.mul(1.65).sub(uniforms.uWaterTime.mul(1.8))).mul(0.030))
    .add(sin(positionLocal.x.add(positionLocal.z).mul(2.6).add(uniforms.uWaterTime.mul(2.9))).mul(0.014).mul(uniforms.uV2Strength));
  const isTopWater = select(normalLocal.y.greaterThan(0.5), float(1.0), float(0.0));
  waterMaterial.positionNode = positionLocal.add(vec3(0.0, wRipple.mul(isTopWater), 0.0));

  const wTex = texture(atlas.colorTexture, uv());
  const wBaseCol = wTex.rgb.mul(vertexColor().rgb);
  const isPortalSurf = wBaseCol.r.greaterThan(0.32).and(wBaseCol.b.greaterThan(0.42)).and(wBaseCol.g.lessThan(0.42));

  // 4-octave animated Gerstner-inspired wave normals
  const wx1 = cos(
    positionWorld.x
      .mul(2.8)
      .add(uniforms.uWaterTime.mul(2.4))
      .add(sin(positionWorld.z.mul(1.9).sub(uniforms.uWaterTime.mul(1.5)))),
  ).mul(0.11);
  const wz1 = sin(
    positionWorld.z
      .mul(3.1)
      .sub(uniforms.uWaterTime.mul(2.1))
      .add(cos(positionWorld.x.mul(2.2).add(uniforms.uWaterTime.mul(1.7)))),
  ).mul(0.11);
  const wx2 = cos(positionWorld.x.mul(6.2).sub(positionWorld.z.mul(5.4)).add(uniforms.uWaterTime.mul(3.6))).mul(0.048);
  const wz2 = sin(positionWorld.x.mul(5.4).add(positionWorld.z.mul(6.0)).sub(uniforms.uWaterTime.mul(3.2))).mul(-0.048);
  const wx3 = sin(positionWorld.x.mul(12.4).add(positionWorld.z.mul(9.2)).sub(uniforms.uWaterTime.mul(4.8))).mul(0.024).mul(uniforms.uV2Strength);
  const wz3 = cos(positionWorld.x.mul(10.8).sub(positionWorld.z.mul(11.6)).add(uniforms.uWaterTime.mul(4.4))).mul(0.024).mul(uniforms.uV2Strength);
  const waveWorldN = normalize(vec3(wx1.add(wx2).add(wx3).mul(isTopWater), 1.0, wz1.add(wz2).add(wz3).mul(isTopWater)));

  const wc1 = sin(positionWorld.x.mul(2.6).add(uniforms.uWaterTime.mul(2.15))).mul(
    cos(positionWorld.z.mul(2.4).sub(uniforms.uWaterTime.mul(1.75))),
  );
  const wc2 = sin(
    positionWorld.x.mul(4.4).sub(uniforms.uWaterTime.mul(1.65)).add(positionWorld.z.mul(3.6)),
  ).mul(0.55);
  const wCaustic = max(float(0.0), wc1.add(wc2.mul(0.52)));
  const wSparkle = pow(
    max(
      float(0.0),
      sin(positionWorld.x.mul(7.1).add(uniforms.uWaterTime.mul(3.4))).mul(
        cos(positionWorld.z.mul(6.8).sub(uniforms.uWaterTime.mul(2.9))),
      ),
    ),
    5.0,
  );
  const wViewDir = normalize(sub(cameraPosition, positionWorld));
  const wNDotV = max(abs(dot(waveWorldN, wViewDir)), 0.0);
  const wFresnel = pow(float(1.0).sub(wNDotV), 3.0);
  const spBoost = float(1.0).add(uniforms.uShaderPack.mul(0.38)).add(uniforms.uVibrantStrength.mul(0.18)).add(uniforms.uV2Strength.mul(0.16));

  // Subtle shoreline micro-foam on wave crests & realistic natural river/ocean blue-teal water
  const crestFoam = smoothstep(0.78, 0.96, wCaustic).mul(uniforms.uV2Strength).mul(0.12);
  const naturalWaterMult = mix(vec3(0.76, 0.94, 1.08), vec3(0.54, 0.82, 1.08), uniforms.uVibrantStrength);
  const waterBody = mix(wBaseCol, wBaseCol.mul(naturalWaterMult), mix(0.28, 0.56, uniforms.uVibrantStrength))
    .add(vec3(0.03, 0.09, 0.15).mul(wCaustic).mul(spBoost))
    .add(vec3(0.15, 0.22, 0.28).mul(wSparkle).mul(spBoost))
    .add(vec3(0.86, 0.94, 1.0).mul(crestFoam));

  const wRefl = reflect(wViewDir.negate(), waveWorldN);
  const reflUp = clamp(wRefl.y, 0.0, 1.0);
  const reflSkyBase = mix(
    uniforms.uSkyHorizonColor,
    uniforms.uSkyZenithColor.rgb.mul(vec3(0.74, 0.92, 1.18)),
    pow(reflUp, 0.52),
  );
  const cloudUv = positionWorld.xz
    .mul(0.036)
    .add(wRefl.xz.div(max(wRefl.y.add(0.28), 0.28)).mul(0.26))
    .add(vec2(uniforms.uWaterTime.mul(0.018), 0.0));
  const cWisp = smoothstep(0.38, 0.84, sin(cloudUv.x.mul(2.1).add(cos(cloudUv.y.mul(1.8)))).mul(0.5).add(0.5));
  const reflSky = min(
    mix(reflSkyBase, mix(uniforms.uSunGlowColor, vec3(0.96), 0.55), cWisp.mul(0.26).mul(smoothstep(0.05, 0.45, reflUp))),
    vec3(0.95),
  );
  const wSchlick = clamp(
    float(0.07).add(pow(float(1.0).sub(wNDotV), 3.2).mul(0.93)).mul(uniforms.uWaterReflection),
    0.0,
    0.78,
  ).mul(isTopWater);
  const waterColor = mix(waterBody, reflSky, wSchlick);

  // Portal swirl
  const swirl = sin(
    positionWorld.y
      .mul(5.2)
      .sub(uniforms.uWaterTime.mul(4.2))
      .add(sin(positionWorld.x.mul(4.1).add(positionWorld.z.mul(4.1)).add(uniforms.uWaterTime.mul(2.3)))),
  )
    .mul(0.5)
    .add(0.5);
  const portalColor = wBaseCol.add(vec3(0.28, 0.05, 0.42).mul(swirl));

  // Sun specular glint on water + portal emissive
  const sunVis = smoothstep(-0.02, 0.18, uniforms.uSunDir.y);
  const wH = normalize(uniforms.uSunDir.add(wViewDir));
  const wGlint = pow(max(dot(waveWorldN, wH), 0.0), mix(52.0, 136.0, uniforms.uVibrantStrength));
  const wWaveMask = sin(positionWorld.x.mul(5.6).add(uniforms.uWaterTime.mul(3.1)))
    .mul(cos(positionWorld.z.mul(5.3).sub(uniforms.uWaterTime.mul(2.7))))
    .mul(0.55)
    .add(0.45);
  const waterGlintEmissive = uniforms.uSunGlowColor
    .mul(wGlint)
    .mul(wWaveMask)
    .mul(mix(0.32, 0.72, uniforms.uVibrantStrength))
    .mul(sunVis)
    .mul(smoothstep(0.4, 0.6, uniforms.uShaderPack));

  const pSwirl = sin(positionWorld.y.mul(4.8).sub(uniforms.uWaterTime.mul(3.8)).add(positionWorld.x.mul(3.0)))
    .mul(0.45)
    .add(0.55);
  const portalEmissiveCol = vec3(0.92, 0.22, 1.48).mul(pSwirl).mul(smoothstep(0.4, 0.6, uniforms.uShaderPack));

  // Beer-Lambert optical thickness: clear sunlit riverbed when looking down, rich deep blue at grazing angles
  const waterOpticalDepth = clamp(float(1.0).sub(wNDotV), 0.0, 1.0);
  const shallowTint = vec3(0.56, 0.86, 0.96);
  const deepTint = vec3(0.16, 0.36, 0.58);
  const beerLambertCol = mix(shallowTint, deepTint, smoothstep(0.08, 0.82, waterOpticalDepth));
  const waterDepthBlended = mix(waterColor, waterColor.mul(beerLambertCol.mul(1.25)), float(0.26).mul(isTopWater));
  const beerLambertOpacity = clamp(
    wTex.a.mul(mix(0.64, 0.90, smoothstep(0.05, 0.78, waterOpticalDepth))).add(wFresnel.mul(0.18)),
    0.58,
    0.94,
  );

  waterMaterial.colorNode = select(isPortalSurf, portalColor, waterDepthBlended);
  waterMaterial.opacityNode = select(
    isPortalSurf,
    wTex.a.mul(0.82),
    beerLambertOpacity,
  );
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
