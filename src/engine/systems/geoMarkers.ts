import * as THREE from 'three/webgpu';
import { clamp, color, float, sin, smoothstep, uniform, uv } from 'three/tsl';
import {
  getGeoArchetypeHeight,
  getGeoArchetypeLabelRu,
  type GeoWorldPlace,
  type GeoWorldProfile,
} from '../../game/geoWorld';
import { SEA_LEVEL, type VoxelWorld } from '../../game/world';

interface GeoPlaceVisual {
  place: GeoWorldPlace;
  sprite: THREE.Sprite;
  baseY: number;
  discovered: boolean;
}

/**
 * WebGPU/TSL-native 3D Geo-World Marker System:
 * - High-contrast floating place billboards with archetype badge, rating, distance & discovery state
 * - Pulsing TSL translucent sky-beams above major landmarks
 * - Golden GPS tracking beacon on the actively tracked real-world destination
 * - Glowing elevated TSL route ribbon tracing Google Maps walking/driving routes in 3D space
 */
export class GeoPlaceMarkerSystem {
  private readonly scene: THREE.Scene;
  private group: THREE.Group | null = null;
  private visuals: GeoPlaceVisual[] = [];
  private trackedBeam: THREE.Mesh | null = null;
  private trackedPlaceId: string | null = null;
  private readonly uTime = uniform(0);

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  setVisible(visible: boolean): void {
    if (this.group) {
      this.group.visible = visible;
    }
  }

  update(dt: number): void {
    if (!this.group || !this.group.visible) return;
    this.uTime.value += dt;
    const t = this.uTime.value;
    for (let i = 0; i < this.visuals.length; i++) {
      const v = this.visuals[i];
      v.sprite.position.y = v.baseY + Math.sin(t * 1.6 + i * 0.9) * 0.24;
    }
    if (this.trackedBeam && this.trackedBeam.visible) {
      this.trackedBeam.rotation.y += dt * 1.1;
    }
  }

  setTrackedPlace(placeId: string | null): void {
    this.trackedPlaceId = placeId;
    if (!this.trackedBeam) return;
    if (!placeId) {
      this.trackedBeam.visible = false;
      return;
    }
    const target = this.visuals.find((v) => v.place.id === placeId);
    if (!target) {
      this.trackedBeam.visible = false;
      return;
    }
    this.trackedBeam.position.set(target.place.x + 0.5, target.baseY + 12, target.place.z + 0.5);
    this.trackedBeam.visible = true;
  }

  markPlaceDiscovered(placeId: string): void {
    const v = this.visuals.find((item) => item.place.id === placeId);
    if (!v || v.discovered) return;
    v.discovered = true;
    const mat = v.sprite.material as THREE.SpriteMaterial;
    const oldMap = mat.map;
    const newTex = this.renderSignTexture(v.place, true);
    mat.map = newTex;
    mat.needsUpdate = true;
    oldMap?.dispose();
  }

  clear(): void {
    if (!this.group) return;
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Sprite) {
        const mat = obj.material as THREE.SpriteMaterial;
        mat.map?.dispose();
        mat.dispose();
      } else if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mat = obj.material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => m.dispose());
        } else {
          mat.dispose();
        }
      }
    });
    this.scene.remove(this.group);
    this.group = null;
    this.visuals = [];
    this.trackedBeam = null;
  }

  rebuild(
    profile: GeoWorldProfile,
    overworld: VoxelWorld,
    visible: boolean,
    discoveredIds: Set<string> = new Set(),
    trackedPlaceId: string | null = null,
  ): void {
    this.clear();
    this.trackedPlaceId = trackedPlaceId;
    const group = new THREE.Group();
    group.name = 'GeoPlaceMarkers';

    const createBeamMaterial = (hexColor: string, baseOpacity: number) => {
      const mat = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      });
      const vUv = uv();
      const pulse = sin(vUv.y.mul(14.0).sub(this.uTime.mul(2.8))).mul(0.24).add(0.76);
      const fadeV = smoothstep(0.0, 0.14, vUv.y).mul(smoothstep(1.0, 0.08, vUv.y));
      mat.colorNode = color(new THREE.Color(hexColor)).mul(float(1.15).add(pulse.mul(0.35)));
      mat.opacityNode = clamp(fadeV.mul(pulse).mul(baseOpacity), 0.0, 0.72);
      return mat;
    };

    const majorTypes = new Set<GeoWorldPlace['archetype']>(['landmark', 'skyscraper', 'worship', 'civic', 'arena']);

    for (const place of profile.places) {
      const surfY = Math.max(SEA_LEVEL + 1, overworld.getSurfaceHeightAt(place.x, place.z));
      const structH = getGeoArchetypeHeight(place.archetype);
      const discovered = discoveredIds.has(place.id);
      const baseY = surfY + structH + 3.0;

      const sprite = this.createSignSprite(place, discovered);
      sprite.position.set(place.x + 0.5, baseY, place.z + 0.5);
      group.add(sprite);
      this.visuals.push({ place, sprite, baseY, discovered });

      if (majorTypes.has(place.archetype)) {
        const beamH = place.archetype === 'landmark' ? 32 : 24;
        const geo = new THREE.CylinderGeometry(0.14, 0.28, beamH, 8, 1, true);
        const mat = createBeamMaterial(place.color, 0.24);
        const beam = new THREE.Mesh(geo, mat);
        beam.position.set(place.x + 0.5, surfY + Math.max(2, structH - 1) + beamH * 0.5, place.z + 0.5);
        beam.renderOrder = 6;
        group.add(beam);
      }
    }

    // Golden GPS Tracking Beam (repositioned dynamically when user tracks any real-world place)
    const gpsGeo = new THREE.CylinderGeometry(0.34, 0.52, 40, 8, 1, true);
    const gpsMat = createBeamMaterial('#facc15', 0.42);
    const gpsBeam = new THREE.Mesh(gpsGeo, gpsMat);
    gpsBeam.visible = false;
    gpsBeam.renderOrder = 7;
    group.add(gpsBeam);
    this.trackedBeam = gpsBeam;

    // Glowing floating TSL Route Ribbon when a Google Maps route is present
    if (profile.routePoints.length >= 2) {
      const curvePts: THREE.Vector3[] = [];
      for (const pt of profile.routePoints) {
        const surfY = Math.max(SEA_LEVEL + 1, overworld.getSurfaceHeightAt(pt.x, pt.z));
        curvePts.push(new THREE.Vector3(pt.x + 0.5, surfY + 1.35, pt.z + 0.5));
      }
      if (curvePts.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(curvePts);
        const segs = Math.min(96, Math.max(12, curvePts.length * 6));
        const tubeGeo = new THREE.TubeGeometry(curve, segs, 0.14, 5, false);
        const ribbonMat = new THREE.MeshBasicNodeMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        });
        const rUv = uv();
        const flow = sin(rUv.x.mul(26.0).sub(this.uTime.mul(4.2))).mul(0.35).add(0.65);
        ribbonMat.colorNode = color(new THREE.Color('#38bdf8')).mul(float(0.95).add(flow.mul(0.5)));
        ribbonMat.opacityNode = clamp(flow.mul(0.45), 0.12, 0.58);
        const ribbon = new THREE.Mesh(tubeGeo, ribbonMat);
        ribbon.renderOrder = 5;
        group.add(ribbon);
      }
    }

    group.visible = visible;
    this.scene.add(group);
    this.group = group;
    if (this.trackedPlaceId) {
      this.setTrackedPlace(this.trackedPlaceId);
    }
  }

  private renderSignTexture(place: GeoWorldPlace, discovered: boolean): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 136;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = discovered ? 'rgba(6, 28, 22, 0.90)' : 'rgba(10, 14, 22, 0.88)';
      ctx.fillRect(8, 10, 496, 112);

      const accentHex = discovered ? '#4ade80' : place.color;
      ctx.fillStyle = accentHex;
      ctx.fillRect(8, 10, 496, 9);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 12, 492, 108);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 2;
      ctx.strokeRect(16, 23, 480, 90);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 30px "Segoe UI", system-ui, -apple-system, sans-serif';
      const prefix = discovered ? '✓ ' : '';
      const rawTitle = `${prefix}${place.name}`;
      const clippedTitle = rawTitle.length > 26 ? `${rawTitle.slice(0, 25)}…` : rawTitle;
      ctx.fillStyle = '#020617';
      ctx.fillText(clippedTitle, 258, 58);
      ctx.fillStyle = discovered ? '#bbf7d0' : '#ffffff';
      ctx.fillText(clippedTitle, 256, 56);

      const ratingPart = typeof place.rating === 'number' ? `★ ${place.rating.toFixed(1)} · ` : '';
      const distPart = place.distanceMeters > 0 ? `${place.distanceMeters} м` : 'рядом';
      const subtitle = `${ratingPart}${getGeoArchetypeLabelRu(place.archetype)} · ${distPart}`;
      ctx.font = '600 21px "Segoe UI", system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(subtitle, 256, 95);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    return texture;
  }

  private createSignSprite(place: GeoWorldPlace, discovered: boolean): THREE.Sprite {
    const texture = this.renderSignTexture(place, discovered);
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      fog: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(8.6, 2.25, 1);
    sprite.renderOrder = 10;
    return sprite;
  }
}
