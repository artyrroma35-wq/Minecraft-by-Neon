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
 * Builds WebGPU/WebGL2 TSL LabPBR + Шейдеры+ (Vibrant Visuals) voxel terrain, foliage cutout,
 * animated water/portal, and shared dropped-item materials using the procedural texture atlas.
 */
export function createTerrainMaterials(
  atlas: AtlasBundle,
  uniforms: TerrainShaderUniforms,
): TerrainMaterialBundle {
  // 1. OPAQUE TERRAIN MATERIAL (Greedy-meshed zero-bleed textureGrad + ORM + Normal + Vibrant GI)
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
  const baseTileUv = clamp(fract(localUv), mipHalfInset, vec2(1.0).sub(mipHalfInset));
  const atlasTileUv = aTileRect.xy.add(baseTileUv.mul(aTileRect.zw));

  const voxelViewVec = sub(cameraPosition, positionWorld);
  const camDist = length(voxelViewVec);
  const voxelViewDir = voxelViewVec.div(max(camDist, 0.001));
  const worldUp = normalWorldGeometry.y;

  const colorSample = texture(atlas.colorTexture, atlasTileUv).grad(atlasDdx, atlasDdy);
  const ormSample = texture(atlas.roughnessTexture, atlasTileUv).grad(atlasDdx, atlasDdy);
  const matSample = texture(atlas.metalnessTexture, atlasTileUv).grad(atlasDdx, atlasDdy);
  const emissiveSample = texture(atlas.emissiveTexture, atlasTileUv).grad(atlasDdx, atlasDdy);
  const normalSample = texture(atlas.normalTexture, atlasTileUv).grad(atlasDdx, atlasDdy);

  // Macro anti-tiling + subtle cavity AO
  const macroWave = sin(positionWorld.x.mul(0.21).add(cos(positionWorld.z.mul(0.19)))).mul(
    cos(positionWorld.z.mul(0.24).sub(sin(positionWorld.y.mul(0.17)))),
  );
  const macroShade = macroWave.mul(0.022).add(1.0);
  const cavityShade = mix(0.95, 1.01, ormSample.r);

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

  const wetDarken = mix(1.0, 0.67, wetMask.mul(0.85));
  let albedoRgb = colorSample.rgb.mul(vertexColor().rgb).mul(macroShade).mul(cavityShade).mul(wetDarken);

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

  // Roughness & Metalness with rain puddles
  const baseRough = ormSample.g;
  const wetRough = mix(baseRough, max(float(0.24), baseRough.mul(0.52)), wetMask);
  const finalRough = mix(wetRough, float(0.09), puddleMask);
  const finalMetal = max(matSample.b, puddleMask.mul(0.16));

  // Emissive base + animated lava / flicker / End portal
  let totalEmissive = emissiveSample.rgb.mul(1.15);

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
    finalAlbedoRgb.mul(fresnelGem.mul(0.09).add(facetGlint.mul(0.14).mul(gemDistFade))).mul(finalMetal).mul(gemMask),
  );

  // Vibrant Visuals Sky-Bounce GI
  const aboveWater = select(uniforms.uUnderwater.lessThan(0.5), float(1.0), float(0.0));
  const sunFaceDot = dot(normalWorld, uniforms.uSunDir);
  const shadowZone = clamp(float(1.0).sub(max(sunFaceDot, 0.0)), 0.0, 1.0);
  const skyUpMask = smoothstep(-0.35, 0.85, worldUp);
  const groundBounceMask = smoothstep(0.15, -0.85, worldUp);
  const skyBounceCol = uniforms.uSkyZenithColor.mul(skyUpMask).mul(shadowZone).mul(0.095).mul(uniforms.uSkyBounce);
  const earthBounceCol = mix(uniforms.uSunGlowColor, vec3(0.46, 0.39, 0.28), 0.55)
    .mul(groundBounceMask)
    .mul(max(float(0.18), uniforms.uSunDir.y.add(0.14)))
    .mul(0.065)
    .mul(uniforms.uSkyBounce);
  totalEmissive = totalEmissive.add(
    finalAlbedoRgb.mul(skyBounceCol.add(earthBounceCol)).mul(ormSample.r.mul(0.55).add(0.45)).mul(aboveWater),
  );

  // Bedrock Pixel-Locked Specular Highlights
  const pxGloss = clamp(float(1.0).sub(finalRough), 0.0, 1.0);
  const pxSpecMask = max(finalMetal.mul(0.92), max(puddleMask.mul(0.96), smoothstep(0.32, 0.88, pxGloss).mul(0.48)));
  const pxWorldPos = floor(positionWorld.mul(16.0)).add(0.5).div(16.0);
  const pxViewDir = normalize(sub(cameraPosition, pxWorldPos));
  const pxHalf = normalize(uniforms.uSunDir.add(pxViewDir));
  const pxSpecPow = mix(22.0, 72.0, pxGloss);
  const pxSpec = pow(max(dot(normalWorld, pxHalf), 0.0), pxSpecPow);
  const pxSunElev = smoothstep(-0.02, 0.24, uniforms.uSunDir.y).mul(smoothstep(0.0, 0.08, sunFaceDot));
  const pxDistFade = float(1.0).sub(smoothstep(22.0, 56.0, camDist));
  const pxSpecTint = mix(uniforms.uSunGlowColor, finalAlbedoRgb.mul(1.12), finalMetal.mul(0.6));
  totalEmissive = totalEmissive.add(
    pxSpecTint.mul(pxSpec).mul(pxSpecMask).mul(uniforms.uPixelSpecular).mul(pxSunElev).mul(pxDistFade).mul(0.42),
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
  totalEmissive = totalEmissive.add(causticTint.mul(causticRgb).mul(uniforms.uUnderwater.mul(0.34).add(0.42)));

  // Distance-faded tangent-space normal map
  const distNormalFade = float(1.0).sub(smoothstep(28.0, 62.0, camDist).mul(0.62));
  const puddleFlat = float(1.0).sub(puddleMask.mul(0.72));
  const normalStrength = distNormalFade.mul(puddleFlat).mul(0.18);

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
    .mul(0.046)
    .add(sin(uniforms.uWaterTime.mul(3.1).add(swayPhase.mul(1.7))).mul(0.014));
  const gustZ = cos(uniforms.uWaterTime.mul(1.55).add(swayPhase.mul(0.9))).mul(0.03);
  cutoutMaterial.positionNode = positionLocal.add(vec3(gustX.mul(swayAmt), 0.0, gustZ.mul(swayAmt)));

  const cUv = uv();
  const cColor = texture(atlas.colorTexture, cUv);
  const cOrm = texture(atlas.roughnessTexture, cUv);
  const cMat = texture(atlas.metalnessTexture, cUv);
  const cEmissive = texture(atlas.emissiveTexture, cUv);
  const cNormal = texture(atlas.normalTexture, cUv);

  const cAlbedo = cColor.rgb
    .mul(vertexColor().rgb)
    .mul(mix(0.93, 1.02, cOrm.r))
    .mul(mix(1.0, 0.84, uniforms.uWetness.mul(0.55)));
  const cRough = mix(cOrm.g, max(float(0.24), cOrm.g.mul(0.56)), uniforms.uWetness.mul(0.72));

  const cViewDir = normalize(sub(positionWorld, cameraPosition));
  const sunBacklit = pow(clamp(dot(cViewDir, uniforms.uSunDir), 0.0, 1.0), 2.5);
  const cSunElev = smoothstep(-0.05, 0.32, uniforms.uSunDir.y);
  const vibrantBoost = uniforms.uVibrantStrength.mul(0.58).add(1.0);
  const sssAmt = cMat.r
    .mul(cSunElev)
    .mul(sunBacklit.mul(0.46).add(0.1))
    .mul(vibrantBoost)
    .mul(smoothstep(0.4, 0.6, uniforms.uShaderPack));
  const sssTint = mix(
    vec3(1.12, 1.24, 0.72),
    vec3(1.22, 1.32, 0.66).mul(mix(vec3(1.0), uniforms.uSunGlowColor, 0.45)),
    uniforms.uVibrantStrength,
  );

  cutoutMaterial.colorNode = cAlbedo;
  cutoutMaterial.opacityNode = cColor.a;
  cutoutMaterial.roughnessNode = cRough;
  cutoutMaterial.metalnessNode = cMat.b;
  cutoutMaterial.emissiveNode = cEmissive.rgb.mul(1.05).add(cAlbedo.mul(sssTint).mul(sssAmt));
  cutoutMaterial.normalNode = normalMap(cNormal, vec2(0.14, 0.14));

  // 3. WATER & NETHER PORTAL MATERIAL (Ripples + Fresnel Sky Reflection + Sun Glint + Portal Swirl)
  const waterMaterial = new THREE.MeshStandardNodeMaterial({
    vertexColors: false,
    transparent: true,
    opacity: 0.8,
    roughness: 0.08,
    metalness: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const wRipple = sin(positionLocal.x.mul(1.45).add(uniforms.uWaterTime.mul(2.2)))
    .mul(0.034)
    .add(cos(positionLocal.z.mul(1.65).sub(uniforms.uWaterTime.mul(1.8))).mul(0.028));
  const isTopWater = select(normalLocal.y.greaterThan(0.5), float(1.0), float(0.0));
  waterMaterial.positionNode = positionLocal.add(vec3(0.0, wRipple.mul(isTopWater), 0.0));

  const wTex = texture(atlas.colorTexture, uv());
  const wBaseCol = wTex.rgb.mul(vertexColor().rgb);
  const isPortalSurf = wBaseCol.r.greaterThan(0.32).and(wBaseCol.b.greaterThan(0.42)).and(wBaseCol.g.lessThan(0.42));

  // Animated water wave normal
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
  const wx2 = cos(positionWorld.x.mul(6.2).sub(positionWorld.z.mul(5.4)).add(uniforms.uWaterTime.mul(3.6))).mul(0.045);
  const wz2 = sin(positionWorld.x.mul(5.4).add(positionWorld.z.mul(6.0)).sub(uniforms.uWaterTime.mul(3.2))).mul(-0.045);
  const waveWorldN = normalize(vec3(wx1.add(wx2).mul(isTopWater), 1.0, wz1.add(wz2).mul(isTopWater)));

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
  const spBoost = float(1.0).add(uniforms.uShaderPack.mul(0.38)).add(uniforms.uVibrantStrength.mul(0.16));

  const turquoiseMult = mix(vec3(0.84, 1.04, 1.12), vec3(0.42, 0.96, 1.14), uniforms.uVibrantStrength);
  const waterBody = mix(wBaseCol, wBaseCol.mul(turquoiseMult), mix(0.32, 0.68, uniforms.uVibrantStrength))
    .add(vec3(0.04, 0.12, 0.16).mul(wCaustic).mul(spBoost))
    .add(vec3(0.18, 0.26, 0.32).mul(wSparkle).mul(spBoost));

  const wRefl = reflect(wViewDir.negate(), waveWorldN);
  const reflUp = clamp(wRefl.y, 0.0, 1.0);
  const reflSkyBase = mix(
    uniforms.uSkyHorizonColor,
    uniforms.uSkyZenithColor.rgb.mul(vec3(0.75, 0.92, 1.15)),
    pow(reflUp, 0.55),
  );
  const cloudUv = positionWorld.xz
    .mul(0.036)
    .add(wRefl.xz.div(max(wRefl.y.add(0.28), 0.28)).mul(0.26))
    .add(vec2(uniforms.uWaterTime.mul(0.018), 0.0));
  const cWisp = smoothstep(0.38, 0.84, sin(cloudUv.x.mul(2.1).add(cos(cloudUv.y.mul(1.8)))).mul(0.5).add(0.5));
  const reflSky = min(
    mix(reflSkyBase, mix(uniforms.uSunGlowColor, vec3(0.96), 0.55), cWisp.mul(0.22).mul(smoothstep(0.05, 0.45, reflUp))),
    vec3(0.92),
  );
  const wSchlick = clamp(
    float(0.06).add(pow(float(1.0).sub(wNDotV), 3.4).mul(0.94)).mul(uniforms.uWaterReflection),
    0.0,
    0.72,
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
  const wGlint = pow(max(dot(waveWorldN, wH), 0.0), mix(52.0, 118.0, uniforms.uVibrantStrength));
  const wWaveMask = sin(positionWorld.x.mul(5.6).add(uniforms.uWaterTime.mul(3.1)))
    .mul(cos(positionWorld.z.mul(5.3).sub(uniforms.uWaterTime.mul(2.7))))
    .mul(0.55)
    .add(0.45);
  const waterGlintEmissive = uniforms.uSunGlowColor
    .mul(wGlint)
    .mul(wWaveMask)
    .mul(mix(0.32, 0.56, uniforms.uVibrantStrength))
    .mul(sunVis)
    .mul(smoothstep(0.4, 0.6, uniforms.uShaderPack));

  const pSwirl = sin(positionWorld.y.mul(4.8).sub(uniforms.uWaterTime.mul(3.8)).add(positionWorld.x.mul(3.0)))
    .mul(0.45)
    .add(0.55);
  const portalEmissiveCol = vec3(0.92, 0.22, 1.48).mul(pSwirl).mul(smoothstep(0.4, 0.6, uniforms.uShaderPack));

  waterMaterial.colorNode = select(isPortalSurf, portalColor, waterColor);
  waterMaterial.opacityNode = select(
    isPortalSurf,
    wTex.a.mul(0.82),
    clamp(wTex.a.mul(0.8).add(wFresnel.mul(0.14).mul(uniforms.uVibrantStrength)), 0.66, 0.94),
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
