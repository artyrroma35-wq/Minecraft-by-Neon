import * as THREE from 'three';
import type { PbrAtlasBundle } from '../textures/pbrAtlas';

export interface TerrainMaterialSet {
  opaque: THREE.MeshStandardMaterial;
  emissive: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  update: (elapsed: number) => void;
  dispose: () => void;
}

function patchAtlasSampling(mat: THREE.MeshStandardMaterial, isWater: boolean, timeUniform?: { value: number }): void {
  mat.onBeforeCompile = (shader) => {
    if (timeUniform) {
      shader.uniforms.uTime = timeUniform;
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aTileRect;
        varying vec4 vTileRect;
        varying vec3 vWorldPos;
        ${isWater ? 'uniform float uTime;' : ''}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTileRect = aTileRect;
        vec4 wp = modelMatrix * vec4(transformed, 1.0);
        ${
          isWater
            ? `float wave = sin(wp.x * 1.45 + uTime * 2.2) * 0.045 + cos(wp.z * 1.35 + uTime * 1.8) * 0.04;
               transformed.y += wave;
               wp.y += wave;`
            : ''
        }
        vWorldPos = wp.xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vTileRect;
        varying vec3 vWorldPos;
        ${isWater ? 'uniform float uTime;' : ''}
        vec2 atlasUv(vec2 localUv, vec4 rect) {
          vec2 pad = rect.zw * 0.018;
          vec2 tiled = fract(localUv);
          return rect.xy + pad + tiled * (rect.zw - pad * 2.0);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec2 sampleUv = atlasUv(vMapUv, vTileRect);
          vec4 sampledDiffuseColor = texture2D(map, sampleUv);
          ${
            isWater
              ? `float shimmer = 0.08 * sin(vWorldPos.x * 2.5 + uTime * 3.0) * cos(vWorldPos.z * 2.2 - uTime * 2.4);
                 sampledDiffuseColor.rgb += vec3(0.06, 0.14, 0.18) * (0.5 + shimmer);`
              : `if (sampledDiffuseColor.a < 0.25) discard;`
          }
          diffuseColor *= sampledDiffuseColor;
        #endif`,
      )
      .replace(
        '#include <bumpmap_pars_fragment>',
        `#include <bumpmap_pars_fragment>`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#ifdef USE_EMISSIVEMAP
          vec4 emissiveColor = texture2D(emissiveMap, atlasUv(vEmissiveMapUv, vTileRect));
          totalEmissiveRadiance *= emissiveColor.rgb;
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => (isWater ? 'vneon5-water-v1' : 'vneon5-opaque-v1');
}

export function createTerrainMaterials(atlas: PbrAtlasBundle): TerrainMaterialSet {
  const timeUniform = { value: 0 };

  const opaque = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: atlas.albedo,
    bumpMap: atlas.bump,
    bumpScale: 0.035,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: atlas.emissive,
    emissiveIntensity: 0.9,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.04,
    alphaTest: 0.25,
  });
  patchAtlasSampling(opaque, false);

  const emissive = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: atlas.albedo,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: atlas.emissive,
    emissiveIntensity: 1.45,
    vertexColors: true,
    roughness: 0.28,
    metalness: 0.22,
  });
  patchAtlasSampling(emissive, false);

  const water = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: atlas.albedo,
    vertexColors: true,
    roughness: 0.16,
    metalness: 0.25,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  patchAtlasSampling(water, true, timeUniform);

  return {
    opaque,
    emissive,
    water,
    update: (elapsed: number) => {
      timeUniform.value = elapsed;
    },
    dispose: () => {
      opaque.dispose();
      emissive.dispose();
      water.dispose();
    },
  };
}
