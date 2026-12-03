import * as THREE from 'three';
import type { AtlasBundle } from '../textures';

export interface TerrainShaderUniforms {
  uWaterTime: { value: number };
  uSwayEnabled: { value: number };
  uCausticsIntensity: { value: number };
  uWaterLevel: { value: number };
  uUnderwater: { value: number };
  uShaderPack: { value: number };
  uVibrantStrength: { value: number };
  uSkyBounce: { value: number };
  uAerialScatter: { value: number };
  uPixelSpecular: { value: number };
  uWaterReflection: { value: number };
  uSkyZenithColor: { value: THREE.Color };
  uSkyHorizonColor: { value: THREE.Color };
  uSunGlowColor: { value: THREE.Color };
  uWetness: { value: number };
  uSunDir: { value: THREE.Vector3 };
}

export interface TerrainMaterialBundle {
  opaqueMaterial: THREE.MeshStandardMaterial;
  cutoutMaterial: THREE.MeshStandardMaterial;
  waterMaterial: THREE.MeshStandardMaterial;
  dropShadowGeo: THREE.CircleGeometry;
  dropShadowMat: THREE.MeshBasicMaterial;
  dropBlockOpaqueMat: THREE.MeshStandardMaterial;
  dropBlockCutoutMat: THREE.MeshStandardMaterial;
}

/**
 * Builds the LabPBR + Шейдеры+ (Vibrant Visuals) voxel terrain, foliage cutout, animated water/portal,
 * and shared dropped-item materials using the procedural 512x512 Faithful-32+ texture atlas.
 */
export function createTerrainMaterials(
  atlas: AtlasBundle,
  uniforms: TerrainShaderUniforms,
): TerrainMaterialBundle {
  const opaqueMaterial = new THREE.MeshStandardMaterial({
    map: atlas.colorTexture,
    normalMap: atlas.normalTexture,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughnessMap: atlas.roughnessTexture,
    metalnessMap: atlas.metalnessTexture,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: atlas.emissiveTexture,
    emissiveIntensity: 1.15,
    vertexColors: true,
    roughness: 1.0,
    metalness: 1.0,
  });

  // Ultra-Texture Greedy PBR + Шейдеры+ (Vibrant Visuals) Shader:
  // WebGL2 zero-bleed textureGrad, 2-step close parallax, world-space anti-tiling, sub-texel micro-detail,
  // packed ORM, dynamic rain puddles + ripples, sky-bounce GI, pixel-locked Bedrock specular & aerial Mie scatter
  opaqueMaterial.customProgramCacheKey = () => 'voxel-opaque-vibrant-v5';
  opaqueMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = uniforms.uWaterTime;
    shader.uniforms.uCausticsIntensity = uniforms.uCausticsIntensity;
    shader.uniforms.uWaterLevel = uniforms.uWaterLevel;
    shader.uniforms.uUnderwater = uniforms.uUnderwater;
    shader.uniforms.uShaderPack = uniforms.uShaderPack;
    shader.uniforms.uVibrantStrength = uniforms.uVibrantStrength;
    shader.uniforms.uSkyBounce = uniforms.uSkyBounce;
    shader.uniforms.uAerialScatter = uniforms.uAerialScatter;
    shader.uniforms.uPixelSpecular = uniforms.uPixelSpecular;
    shader.uniforms.uSkyZenithColor = uniforms.uSkyZenithColor;
    shader.uniforms.uSkyHorizonColor = uniforms.uSkyHorizonColor;
    shader.uniforms.uSunGlowColor = uniforms.uSunGlowColor;
    shader.uniforms.uWetness = uniforms.uWetness;
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aTileRect;
        varying vec4 vTileRect;
        varying vec2 vTileLocalUv;
        varying vec3 vVoxelWorldPos;
        varying vec3 vVoxelWorldNormal;
        varying float vVoxelWorldUp;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vTileRect = aTileRect;
        vTileLocalUv = uv;
        vVoxelWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
        vVoxelWorldNormal = normalize(mat3(modelMatrix) * normal);
        vVoxelWorldUp = vVoxelWorldNormal.y;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWaterTime;
        uniform float uCausticsIntensity;
        uniform float uWaterLevel;
        uniform float uUnderwater;
        uniform float uShaderPack;
        uniform float uVibrantStrength;
        uniform float uSkyBounce;
        uniform float uAerialScatter;
        uniform float uPixelSpecular;
        uniform vec3 uSkyZenithColor;
        uniform vec3 uSkyHorizonColor;
        uniform vec3 uSunGlowColor;
        uniform float uWetness;
        uniform vec3 uSunDir;
        varying vec4 vTileRect;
        varying vec2 vTileLocalUv;
        varying vec3 vVoxelWorldPos;
        varying vec3 vVoxelWorldNormal;
        varying float vVoxelWorldUp;
        #if __VERSION__ >= 300
          #define SAMPLE_ATLAS(tex, uvCoord) textureGrad(tex, uvCoord, atlasDdx, atlasDdy)
        #else
          #define SAMPLE_ATLAS(tex, uvCoord) texture2D(tex, uvCoord)
        #endif`,
      )
      .replace(
        '#include <map_fragment>',
        `// Continuous unwrapped atlas gradients + mip-aware half-texel inset eliminate ALL seams across greedy-meshed fract() edges!
        vec2 rawAtlasGradUv = vTileLocalUv * vTileRect.zw;
        vec2 atlasDdx = dFdx(rawAtlasGradUv);
        vec2 atlasDdy = dFdy(rawAtlasGradUv);
        vec2 tileGradFootprint = max(abs(atlasDdx), abs(atlasDdy)) / max(vTileRect.zw, vec2(0.0001));
        vec2 mipHalfInset = clamp(max(vec2(0.016), tileGradFootprint * 0.58), vec2(0.016), vec2(0.48));
        vec2 baseTileUv = clamp(fract(vTileLocalUv), mipHalfInset, vec2(1.0) - mipHalfInset);
        vec2 atlasTileUv = vTileRect.xy + baseTileUv * vTileRect.zw;
        vec3 voxelViewVec = cameraPosition - vVoxelWorldPos;
        float camDist = length(voxelViewVec);
        vec3 voxelViewDir = voxelViewVec / max(camDist, 0.001);

        // Pre-sample packed ORM (R=Cavity AO, G=Roughness, B=Porosity) & Material (R=Subsurface, G=AnimMode, B=Metalness)
        #ifdef USE_ROUGHNESSMAP
          vec4 ormSample = SAMPLE_ATLAS( roughnessMap, atlasTileUv );
        #else
          vec4 ormSample = vec4(1.0, 0.85, 0.65, 1.0);
        #endif

        // Subtle 2-step close-range parallax relief strictly clamped within mip-safe tile boundary (zero bleed)
        if (camDist < 12.0 && uShaderPack > 0.5) {
          float pFade = (1.0 - smoothstep(6.5, 12.0, camDist)) * 0.010;
          float h0 = ormSample.r - 0.82;
          vec2 pDir = vec2(voxelViewDir.x - voxelViewDir.z * 0.45, voxelViewDir.y - voxelViewDir.z * 0.35);
          vec2 pUv1 = clamp(baseTileUv + pDir * (h0 * pFade), mipHalfInset, vec2(1.0) - mipHalfInset);
          vec2 aUv1 = vTileRect.xy + pUv1 * vTileRect.zw;
          #ifdef USE_ROUGHNESSMAP
            float h1 = SAMPLE_ATLAS( roughnessMap, aUv1 ).r - 0.82;
            vec2 pUv2 = clamp(baseTileUv + pDir * ((h0 + h1) * 0.5 * pFade), mipHalfInset, vec2(1.0) - mipHalfInset);
            atlasTileUv = vTileRect.xy + pUv2 * vTileRect.zw;
            ormSample = SAMPLE_ATLAS( roughnessMap, atlasTileUv );
          #else
            atlasTileUv = aUv1;
          #endif
        }

        #ifdef USE_METALNESSMAP
          vec4 matSample = SAMPLE_ATLAS( metalnessMap, atlasTileUv );
        #else
          vec4 matSample = vec4(0.0, 0.0, 0.0, 1.0);
        #endif

        #ifdef USE_MAP
          vec4 sampledDiffuseColor = SAMPLE_ATLAS( map, atlasTileUv );
          diffuseColor *= sampledDiffuseColor;
        #endif

        // World-space macro anti-tiling variation breaks up grid repetition subtly across large terrains
        float macroWave = sin(vVoxelWorldPos.x * 0.21 + cos(vVoxelWorldPos.z * 0.19)) * cos(vVoxelWorldPos.z * 0.24 - sin(vVoxelWorldPos.y * 0.17));
        float macroShade = 1.0 + macroWave * 0.022;
        diffuseColor.rgb *= macroShade;

        // Subtle close-range micro-grain keeps 16x16 Minecraft pixels crisp without noise clutter
        if (camDist < 8.5) {
          float microFade = (1.0 - smoothstep(4.5, 8.5, camDist)) * 0.012;
          float microGrain = fract(sin(dot(floor(vVoxelWorldPos * 32.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453) - 0.5;
          diffuseColor.rgb *= (1.0 + microGrain * microFade);
        }

        // Subtle Micro-Cavity Ambient Occlusion (prevents harsh black cartoon outlines on seams)
        diffuseColor.rgb *= mix(0.95, 1.01, ormSample.r);

        // Dynamic Rain Wetness & Glossy Puddle Pools on upward-facing porous surfaces
        float wetMask = 0.0;
        float puddleMask = 0.0;
        if (uWetness > 0.01) {
          float porosity = ormSample.b;
          float upExposure = smoothstep(0.25, 0.85, vVoxelWorldUp);
          wetMask = uWetness * porosity * (0.42 + upExposure * 0.58);
          diffuseColor.rgb *= mix(1.0, 0.67, wetMask * 0.85);
          float pNoise = sin(vVoxelWorldPos.x * 0.55 + cos(vVoxelWorldPos.z * 0.48)) * 0.5 + 0.5;
          float pNoise2 = cos(vVoxelWorldPos.x * 1.12 - vVoxelWorldPos.z * 0.96) * 0.5 + 0.5;
          puddleMask = smoothstep(0.46, 0.72, pNoise * 0.65 + pNoise2 * 0.35) * upExposure * uWetness * smoothstep(0.15, 0.5, porosity);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          roughnessFactor *= ormSample.g;
        #endif
        if (wetMask > 0.005) {
          roughnessFactor = mix(roughnessFactor, max(0.24, roughnessFactor * 0.52), wetMask);
        }
        if (puddleMask > 0.01) {
          roughnessFactor = mix(roughnessFactor, 0.09, puddleMask);
        }`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `float metalnessFactor = metalness;
        #ifdef USE_METALNESSMAP
          metalnessFactor *= matSample.b;
        #endif
        if (puddleMask > 0.01) {
          metalnessFactor = max(metalnessFactor, puddleMask * 0.16);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#ifdef USE_EMISSIVEMAP
          vec4 emissiveColor = SAMPLE_ATLAS( emissiveMap, atlasTileUv );
          totalEmissiveRadiance *= emissiveColor.rgb;
        #endif

        // Packed Material Shader Animation Modes (metalnessMap.g: 0.33=Lava, 0.67=Emissive Flicker, 1.0=End Portal)
        float animFlag = matSample.g;
        if (animFlag > 0.2 && animFlag < 0.48) {
          vec2 lp = vVoxelWorldPos.xz * 1.15 + vec2(uWaterTime * 0.32, -uWaterTime * 0.24);
          float magma1 = sin(lp.x * 2.4 + cos(lp.y * 2.1 + uWaterTime * 0.9));
          float magma2 = cos(lp.x * 1.8 - lp.y * 2.7 - uWaterTime * 1.15);
          float lavaPulse = 0.78 + 0.42 * (0.5 + 0.5 * sin(magma1 + magma2));
          totalEmissiveRadiance = totalEmissiveRadiance * lavaPulse + vec3(0.45, 0.14, 0.01) * max(0.0, magma1 * magma2);
        } else if (animFlag >= 0.55 && animFlag < 0.84) {
          vec3 blkSeed = floor(vVoxelWorldPos);
          float bPhase = fract(sin(dot(blkSeed, vec3(19.19, 47.31, 83.17))) * 43758.5453) * 6.2831;
          float flicker = 0.88 + 0.16 * sin(uWaterTime * 5.2 + bPhase) + 0.08 * sin(uWaterTime * 11.7 + bPhase * 2.1);
          totalEmissiveRadiance *= flicker;
        } else if (animFlag >= 0.88) {
          vec2 ep1 = vVoxelWorldPos.xz * 1.4 + voxelViewDir.xz * 0.65 + vec2(uWaterTime * 0.08, -uWaterTime * 0.06);
          vec2 ep2 = vVoxelWorldPos.xz * 2.7 + voxelViewDir.xz * 1.25 - vec2(uWaterTime * 0.12, uWaterTime * 0.09);
          float star1 = pow(fract(sin(dot(floor(ep1 * 7.0), vec2(127.1, 311.7))) * 43758.5453), 18.0);
          float star2 = pow(fract(sin(dot(floor(ep2 * 9.0), vec2(269.5, 183.3))) * 43758.5453), 20.0);
          float nebula = 0.5 + 0.5 * sin(ep1.x * 2.3 + cos(ep1.y * 2.1 + uWaterTime * 0.5));
          vec3 voidCol = vec3(0.03, 0.08, 0.14) * nebula + vec3(0.32, 0.88, 0.96) * star1 * 2.2 + vec3(0.84, 0.45, 1.0) * star2 * 2.0;
          diffuseColor.rgb = vec3(0.015, 0.025, 0.045);
          totalEmissiveRadiance = voidCol * (1.1 + uShaderPack * 0.55);
        }

        // Crystalline Fresnel Mineral & Gem Specular Glint
        if (metalnessFactor > 0.42 && uShaderPack > 0.5) {
          float nDotV = max(dot(vVoxelWorldNormal, voxelViewDir), 0.0);
          float fresnelGem = pow(1.0 - nDotV, 3.6);
          float gemDistFade = 1.0 - smoothstep(14.0, 36.0, camDist);
          float facetGlint = pow(max(0.0, sin(vVoxelWorldPos.x * 6.3 + vVoxelWorldPos.y * 5.7 + vVoxelWorldPos.z * 7.1 + dot(voxelViewDir, uSunDir) * 6.0)), 14.0);
          totalEmissiveRadiance += diffuseColor.rgb * (fresnelGem * 0.09 + facetGlint * 0.14 * gemDistFade) * metalnessFactor;
        }

        // Animated Raindrop Puddle Ripples
        if (puddleMask > 0.12 && camDist < 22.0) {
          vec2 rCell = floor(vVoxelWorldPos.xz * 2.4);
          vec2 rLoc = fract(vVoxelWorldPos.xz * 2.4) - 0.5;
          float rSeed = fract(sin(dot(rCell, vec2(41.1, 289.7))) * 43758.5453);
          float rPhase = fract(uWaterTime * 1.35 + rSeed);
          float rDist = length(rLoc);
          float rRing = smoothstep(0.055, 0.0, abs(rDist - rPhase * 0.44)) * (1.0 - rPhase);
          totalEmissiveRadiance += vec3(0.14, 0.19, 0.25) * rRing * puddleMask * (1.0 - smoothstep(14.0, 22.0, camDist));
        }

        // Vibrant Visuals Sky-Bounce GI
        float sunFaceDot = dot(vVoxelWorldNormal, uSunDir);
        if (uSkyBounce > 0.01 && uUnderwater < 0.5) {
          float shadowZone = clamp(1.0 - max(sunFaceDot, 0.0), 0.0, 1.0);
          float skyUpMask = smoothstep(-0.35, 0.85, vVoxelWorldUp);
          float groundBounceMask = smoothstep(0.15, -0.85, vVoxelWorldUp);
          vec3 skyBounceCol = uSkyZenithColor * skyUpMask * shadowZone * 0.095 * uSkyBounce;
          vec3 earthBounceCol = mix(uSunGlowColor, vec3(0.46, 0.39, 0.28), 0.55) * groundBounceMask * max(0.18, uSunDir.y + 0.14) * 0.065 * uSkyBounce;
          totalEmissiveRadiance += diffuseColor.rgb * (skyBounceCol + earthBounceCol) * (0.45 + 0.55 * ormSample.r);
        }

        // Bedrock Vibrant Visuals Pixel-Locked Specular Highlights
        if (uPixelSpecular > 0.01 && sunFaceDot > 0.0 && uSunDir.y > -0.02) {
          float pxGloss = clamp(1.0 - roughnessFactor, 0.0, 1.0);
          float pxSpecMask = max(metalnessFactor * 0.92, max(puddleMask * 0.96, smoothstep(0.32, 0.88, pxGloss) * 0.48));
          if (pxSpecMask > 0.02) {
            vec3 pxWorldPos = (floor(vVoxelWorldPos * 16.0) + 0.5) / 16.0;
            vec3 pxViewDir = normalize(cameraPosition - pxWorldPos);
            vec3 pxHalf = normalize(uSunDir + pxViewDir);
            float pxSpecPow = mix(22.0, 72.0, pxGloss);
            float pxSpec = pow(max(dot(vVoxelWorldNormal, pxHalf), 0.0), pxSpecPow);
            float pxSunElev = smoothstep(-0.02, 0.24, uSunDir.y);
            float pxDistFade = 1.0 - smoothstep(22.0, 56.0, camDist);
            vec3 pxSpecTint = mix(uSunGlowColor, diffuseColor.rgb * 1.12, metalnessFactor * 0.6);
            totalEmissiveRadiance += pxSpecTint * pxSpec * pxSpecMask * uPixelSpecular * pxSunElev * pxDistFade * 0.42;
          }
        }

        // Animated shimmering underwater sunlight caustics with subtle RGB prism dispersion
        if (uCausticsIntensity > 0.01 && vVoxelWorldPos.y < uWaterLevel) {
          float wDepth = max(0.0, uWaterLevel - vVoxelWorldPos.y);
          float upMask = smoothstep(-0.15, 0.55, vVoxelWorldUp);
          float depthFade = exp(-wDepth * 0.13) * smoothstep(0.0, 0.12, wDepth);
          vec2 cp = vVoxelWorldPos.xz * 0.72 + vec2(wDepth * 0.11, -wDepth * 0.09);
          float ct = uWaterTime * 1.45;
          float w1 = sin(cp.x * 2.15 + ct + cos(cp.y * 1.95 - ct * 0.82));
          float w2 = cos(cp.x * 1.75 - ct * 0.92 + sin(cp.y * 2.35 + ct * 1.12));
          float w3 = sin((cp.x - cp.y) * 1.55 + ct * 0.76);
          float netR = pow(clamp(1.0 - abs(w1 + w2 * 0.96) * 0.54, 0.0, 1.0), 3.0);
          float netG = pow(clamp(1.0 - abs(w1 + w2) * 0.54, 0.0, 1.0), 3.0);
          float netB = pow(clamp(1.0 - abs(w1 * 0.96 + w2) * 0.54, 0.0, 1.0), 3.0);
          float net2 = pow(clamp(1.0 - abs(w2 - w3) * 0.58, 0.0, 1.0), 4.0) * 0.65;
          vec3 causticRgb = (vec3(netR, netG, netB) + vec3(net2)) * upMask * depthFade * uCausticsIntensity;
          vec3 causticTint = mix(vec3(0.32, 0.78, 0.96), vec3(0.50, 0.96, 1.10), uUnderwater);
          totalEmissiveRadiance += causticTint * causticRgb * (0.42 + uUnderwater * 0.34);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.76, 0.98, 1.08), uUnderwater * depthFade * 0.45);
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `float distNormalFade = 1.0 - smoothstep(28.0, 62.0, camDist) * 0.62;
        float puddleFlat = 1.0 - puddleMask * 0.72;
        #ifdef USE_NORMALMAP_OBJECTSPACE
          normal = SAMPLE_ATLAS( normalMap, atlasTileUv ).xyz * 2.0 - 1.0;
          #ifdef FLIP_SIDED
            normal = - normal;
          #endif
          #ifdef DOUBLE_SIDED
            normal = normal * faceDirection;
          #endif
          normal = normalize( normalMatrix * normal );
        #elif defined( USE_NORMALMAP_TANGENTSPACE )
          vec3 mapN = SAMPLE_ATLAS( normalMap, atlasTileUv ).xyz * 2.0 - 1.0;
          #if defined( USE_PACKED_NORMALMAP )
            mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
          #endif
          mapN.xy *= normalScale * distNormalFade * puddleFlat;
          normal = normalize( tbn * mapN );
        #elif defined( USE_BUMPMAP )
          normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
        #endif`,
      )
      .replace(
        '#include <fog_fragment>',
        `if (uAerialScatter > 0.01 && uUnderwater < 0.5) {
          float aerialDist = smoothstep(24.0, 86.0, camDist);
          float sunFwd = pow(max(dot(-voxelViewDir, uSunDir), 0.0), 4.5) * smoothstep(-0.06, 0.35, uSunDir.y);
          float valleyMist = exp(-max(0.0, vVoxelWorldPos.y - (uWaterLevel - 1.5)) * 0.11) * smoothstep(22.0, 64.0, camDist);
          vec3 skyTint = mix(uSkyHorizonColor, uSkyZenithColor, 0.22);
          vec3 aerialCol = mix(skyTint, uSunGlowColor, clamp(sunFwd * 0.62, 0.0, 0.72));
          float aerialAmt = clamp((aerialDist * 0.18 + valleyMist * 0.07 + sunFwd * aerialDist * 0.15) * uAerialScatter, 0.0, 0.24);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, aerialCol, aerialAmt);
        }
        #include <fog_fragment>`,
      );
  };

  const cutoutMaterial = new THREE.MeshStandardMaterial({
    map: atlas.colorTexture,
    normalMap: atlas.normalTexture,
    normalScale: new THREE.Vector2(0.14, 0.14),
    roughnessMap: atlas.roughnessTexture,
    metalnessMap: atlas.metalnessTexture,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: atlas.emissiveTexture,
    emissiveIntensity: 1.05,
    vertexColors: true,
    alphaTest: 0.45,
    roughness: 1.0,
    metalness: 1.0,
    side: THREE.DoubleSide,
  });

  cutoutMaterial.customProgramCacheKey = () => 'voxel-cutout-vibrant-v5';
  cutoutMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = uniforms.uWaterTime;
    shader.uniforms.uSwayEnabled = uniforms.uSwayEnabled;
    shader.uniforms.uShaderPack = uniforms.uShaderPack;
    shader.uniforms.uVibrantStrength = uniforms.uVibrantStrength;
    shader.uniforms.uAerialScatter = uniforms.uAerialScatter;
    shader.uniforms.uUnderwater = uniforms.uUnderwater;
    shader.uniforms.uSkyHorizonColor = uniforms.uSkyHorizonColor;
    shader.uniforms.uSunGlowColor = uniforms.uSunGlowColor;
    shader.uniforms.uWetness = uniforms.uWetness;
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aSway;
        uniform float uWaterTime;
        uniform float uSwayEnabled;
        varying vec3 vCutoutWorldPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float swayAmt = aSway * uSwayEnabled;
        if (swayAmt > 0.01) {
          float swayPhase = position.x * 0.72 + position.z * 0.64 + position.y * 0.35;
          float gustX = sin(uWaterTime * 1.9 + swayPhase) * 0.046 + sin(uWaterTime * 3.1 + swayPhase * 1.7) * 0.014;
          float gustZ = cos(uWaterTime * 1.55 + swayPhase * 0.9) * 0.03;
          transformed.x += gustX * swayAmt;
          transformed.z += gustZ * swayAmt;
        }
        vCutoutWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uShaderPack;
        uniform float uVibrantStrength;
        uniform float uAerialScatter;
        uniform float uUnderwater;
        uniform vec3 uSkyHorizonColor;
        uniform vec3 uSunGlowColor;
        uniform float uWetness;
        uniform vec3 uSunDir;
        varying vec3 vCutoutWorldPos;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
        float cutoutCavityAo = 1.0;
        #ifdef USE_ROUGHNESSMAP
          vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
          cutoutCavityAo = texelRoughness.r;
          roughnessFactor *= texelRoughness.g;
        #endif
        diffuseColor.rgb *= mix(0.93, 1.02, cutoutCavityAo);
        if (uWetness > 0.01) {
          roughnessFactor = mix(roughnessFactor, max(0.24, roughnessFactor * 0.56), uWetness * 0.72);
          diffuseColor.rgb *= mix(1.0, 0.84, uWetness * 0.55);
        }`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `float metalnessFactor = metalness;
        float cutoutSubsurface = 0.0;
        #ifdef USE_METALNESSMAP
          vec4 texelMetalness = texture2D( metalnessMap, vMetalnessMapUv );
          cutoutSubsurface = texelMetalness.r;
          metalnessFactor *= texelMetalness.b;
        #endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (cutoutSubsurface > 0.05 && uShaderPack > 0.5 && uSunDir.y > -0.05) {
          vec3 cViewDir = normalize(vCutoutWorldPos - cameraPosition);
          float sunBacklit = pow(clamp(dot(cViewDir, uSunDir), 0.0, 1.0), 2.5);
          float sunElev = smoothstep(-0.05, 0.32, uSunDir.y);
          float vibrantBoost = 1.0 + uVibrantStrength * 0.58;
          float sssAmt = cutoutSubsurface * sunElev * (0.10 + sunBacklit * 0.46) * vibrantBoost;
          vec3 sssTint = mix(vec3(1.12, 1.24, 0.72), vec3(1.22, 1.32, 0.66) * mix(vec3(1.0), uSunGlowColor, 0.45), uVibrantStrength);
          totalEmissiveRadiance += diffuseColor.rgb * sssTint * sssAmt;
        }`,
      )
      .replace(
        '#include <fog_fragment>',
        `if (uAerialScatter > 0.01 && uUnderwater < 0.5) {
          vec3 cToFrag = vCutoutWorldPos - cameraPosition;
          float cDist = length(cToFrag);
          float cAerial = smoothstep(24.0, 86.0, cDist);
          float cSunFwd = pow(max(dot(cToFrag / max(cDist, 0.001), uSunDir), 0.0), 4.5) * smoothstep(-0.06, 0.35, uSunDir.y);
          vec3 cAerialCol = mix(uSkyHorizonColor, uSunGlowColor, clamp(cSunFwd * 0.62, 0.0, 0.72));
          float cAmt = clamp((cAerial * 0.17 + cSunFwd * cAerial * 0.14) * uAerialScatter, 0.0, 0.22);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, cAerialCol, cAmt);
        }
        #include <fog_fragment>`,
      );
  };

  const waterMaterial = new THREE.MeshStandardMaterial({
    map: atlas.colorTexture,
    vertexColors: true,
    transparent: true,
    opacity: 0.8,
    roughness: 0.08,
    metalness: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  waterMaterial.customProgramCacheKey = () => 'voxel-water-vibrant-v5';
  waterMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = uniforms.uWaterTime;
    shader.uniforms.uShaderPack = uniforms.uShaderPack;
    shader.uniforms.uVibrantStrength = uniforms.uVibrantStrength;
    shader.uniforms.uWaterReflection = uniforms.uWaterReflection;
    shader.uniforms.uSkyZenithColor = uniforms.uSkyZenithColor;
    shader.uniforms.uSkyHorizonColor = uniforms.uSkyHorizonColor;
    shader.uniforms.uSunGlowColor = uniforms.uSunGlowColor;
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWaterTime;
        varying vec3 vWaterWorldPos;
        varying float vWaterUp;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float wRipple = sin(position.x * 1.45 + uWaterTime * 2.2) * 0.034 + cos(position.z * 1.65 - uWaterTime * 1.8) * 0.028;
        if (normal.y > 0.5) {
          transformed.y += wRipple;
        }
        vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWaterUp = normal.y;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWaterTime;
        uniform float uShaderPack;
        uniform float uVibrantStrength;
        uniform float uWaterReflection;
        uniform vec3 uSkyZenithColor;
        uniform vec3 uSkyHorizonColor;
        uniform vec3 uSunGlowColor;
        uniform vec3 uSunDir;
        varying vec3 vWaterWorldPos;
        varying float vWaterUp;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        bool isPortalSurf = (diffuseColor.r > 0.32 && diffuseColor.b > 0.42 && diffuseColor.g < 0.42);
        vec3 waveWorldN = vec3(0.0, 1.0, 0.0);
        if (isPortalSurf) {
          float swirl = sin(vWaterWorldPos.y * 5.2 - uWaterTime * 4.2 + sin(vWaterWorldPos.x * 4.1 + vWaterWorldPos.z * 4.1 + uWaterTime * 2.3));
          float glow = 0.5 + 0.5 * swirl;
          diffuseColor.rgb += vec3(0.28, 0.05, 0.42) * glow;
        } else {
          if (vWaterUp > 0.5) {
            float wx1 = cos(vWaterWorldPos.x * 2.8 + uWaterTime * 2.4 + sin(vWaterWorldPos.z * 1.9 - uWaterTime * 1.5)) * 0.11;
            float wz1 = sin(vWaterWorldPos.z * 3.1 - uWaterTime * 2.1 + cos(vWaterWorldPos.x * 2.2 + uWaterTime * 1.7)) * 0.11;
            float wx2 = cos(vWaterWorldPos.x * 6.2 - vWaterWorldPos.z * 5.4 + uWaterTime * 3.6) * 0.045;
            float wz2 = -sin(vWaterWorldPos.x * 5.4 + vWaterWorldPos.z * 6.0 - uWaterTime * 3.2) * 0.045;
            waveWorldN = normalize(vec3(wx1 + wx2, 1.0, wz1 + wz2));
          }
          float c1 = sin(vWaterWorldPos.x * 2.6 + uWaterTime * 2.15) * cos(vWaterWorldPos.z * 2.4 - uWaterTime * 1.75);
          float c2 = sin(vWaterWorldPos.x * 4.4 - uWaterTime * 1.65 + vWaterWorldPos.z * 3.6) * 0.55;
          float caustic = max(0.0, c1 + c2 * 0.52);
          float sparkle = pow(max(0.0, sin(vWaterWorldPos.x * 7.1 + uWaterTime * 3.4) * cos(vWaterWorldPos.z * 6.8 - uWaterTime * 2.9)), 5.0);
          vec3 wViewDir = normalize(cameraPosition - vWaterWorldPos);
          float nDotV = max(abs(dot(waveWorldN, wViewDir)), 0.0);
          float fresnel = pow(1.0 - nDotV, 3.0);
          float spBoost = 1.0 + uShaderPack * 0.38 + uVibrantStrength * 0.16;

          vec3 turquoiseMult = mix(vec3(0.84, 1.04, 1.12), vec3(0.42, 0.96, 1.14), uVibrantStrength);
          vec3 waterBody = mix(diffuseColor.rgb, diffuseColor.rgb * turquoiseMult, mix(0.32, 0.68, uVibrantStrength));
          waterBody += vec3(0.04, 0.12, 0.16) * caustic * spBoost + vec3(0.18, 0.26, 0.32) * sparkle * spBoost;

          if (uWaterReflection > 0.02 && vWaterUp > 0.5) {
            vec3 wRefl = reflect(-wViewDir, waveWorldN);
            float reflUp = clamp(wRefl.y, 0.0, 1.0);
            vec3 reflSky = mix(uSkyHorizonColor, uSkyZenithColor * vec3(0.75, 0.92, 1.15), pow(reflUp, 0.55));
            vec2 cloudUv = vWaterWorldPos.xz * 0.036 + wRefl.xz / max(wRefl.y + 0.28, 0.28) * 0.26 + vec2(uWaterTime * 0.018, 0.0);
            float cWisp = smoothstep(0.38, 0.84, sin(cloudUv.x * 2.1 + cos(cloudUv.y * 1.8)) * 0.5 + 0.5);
            reflSky = mix(reflSky, mix(uSunGlowColor, vec3(0.96), 0.55), cWisp * 0.22 * smoothstep(0.05, 0.45, reflUp));
            reflSky = min(reflSky, vec3(0.92));
            float schlick = clamp((0.06 + 0.94 * pow(1.0 - nDotV, 3.4)) * uWaterReflection, 0.0, 0.72);
            diffuseColor.rgb = mix(waterBody, reflSky, schlick);
          } else {
            diffuseColor.rgb = waterBody + vec3(0.12, 0.22, 0.34) * fresnel;
          }
          diffuseColor.a = clamp(diffuseColor.a + fresnel * 0.14 * uVibrantStrength, 0.66, 0.94);
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if (!isPortalSurf && vWaterUp > 0.5) {
          normal = normalize(mix(normal, normalize((viewMatrix * vec4(waveWorldN, 0.0)).xyz), 0.80));
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (isPortalSurf && uShaderPack > 0.5) {
          float pSwirl = 0.55 + 0.45 * sin(vWaterWorldPos.y * 4.8 - uWaterTime * 3.8 + vWaterWorldPos.x * 3.0);
          totalEmissiveRadiance += vec3(0.92, 0.22, 1.48) * pSwirl;
        } else if (!isPortalSurf && uShaderPack > 0.5) {
          vec3 wV = normalize(cameraPosition - vWaterWorldPos);
          float sunVis = smoothstep(-0.02, 0.18, uSunDir.y);
          if (sunVis > 0.01) {
            vec3 wH = normalize(uSunDir + wV);
            float wGlint = pow(max(dot(waveWorldN, wH), 0.0), mix(52.0, 118.0, uVibrantStrength));
            float wWaveMask = 0.45 + 0.55 * sin(vWaterWorldPos.x * 5.6 + uWaterTime * 3.1) * cos(vWaterWorldPos.z * 5.3 - uWaterTime * 2.7);
            totalEmissiveRadiance += uSunGlowColor * wGlint * wWaveMask * mix(0.32, 0.56, uVibrantStrength) * sunVis;
          }
        }`,
      );
  };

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
