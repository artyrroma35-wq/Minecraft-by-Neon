import * as THREE from 'three';
import {
  getGeoArchetypeHeight,
  getGeoArchetypeLabelRu,
  type GeoWorldPlace,
  type GeoWorldProfile,
} from '../../game/geoWorld';
import { SEA_LEVEL, type VoxelWorld } from '../../game/world';

/**
 * Manages 3D floating place sign sprites and landmark sky-beams generated from Google Maps GeoWorld profiles.
 */
export class GeoPlaceMarkerSystem {
  private readonly scene: THREE.Scene;
  private group: THREE.Group | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  setVisible(visible: boolean): void {
    if (this.group) {
      this.group.visible = visible;
    }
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
  }

  rebuild(profile: GeoWorldProfile, overworld: VoxelWorld, visible: boolean): void {
    this.clear();
    const group = new THREE.Group();
    group.name = 'GeoPlaceMarkers';

    const addLandmarkBeam = (x: number, baseY: number, z: number, colorHex: string, height = 26) => {
      const geo = new THREE.CylinderGeometry(0.14, 0.24, height, 6, 1, true);
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(colorHex),
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      });
      const beam = new THREE.Mesh(geo, mat);
      beam.position.set(x + 0.5, baseY + height * 0.5, z + 0.5);
      beam.renderOrder = 6;
      group.add(beam);
    };

    const majorTypes = new Set<GeoWorldPlace['archetype']>(['landmark', 'skyscraper', 'worship', 'civic']);

    for (const place of profile.places) {
      const surfY = Math.max(SEA_LEVEL + 1, overworld.getSurfaceHeightAt(place.x, place.z));
      const structH = getGeoArchetypeHeight(place.archetype);
      const ratingPart = typeof place.rating === 'number' ? `★ ${place.rating.toFixed(1)} · ` : '';
      const distPart = place.distanceMeters > 0 ? `${place.distanceMeters} м` : 'рядом';
      const subtitle = `${ratingPart}${getGeoArchetypeLabelRu(place.archetype)} · ${distPart}`;

      const sprite = this.createSignSprite(place.name, subtitle, place.color);
      sprite.position.set(place.x + 0.5, surfY + structH + 2.5, place.z + 0.5);
      group.add(sprite);

      if (majorTypes.has(place.archetype)) {
        addLandmarkBeam(place.x, surfY + Math.max(2, structH - 2), place.z, place.color, 26);
      }
    }

    group.visible = visible;
    this.scene.add(group);
    this.group = group;
  }

  private createSignSprite(title: string, subtitle: string, accentHex: string): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = 'rgba(10, 14, 22, 0.86)';
      ctx.fillRect(8, 10, 496, 104);

      ctx.fillStyle = accentHex;
      ctx.fillRect(8, 10, 496, 8);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 12, 492, 100);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 2;
      ctx.strokeRect(16, 22, 480, 84);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 31px "Segoe UI", system-ui, -apple-system, sans-serif';
      const clippedTitle = title.length > 26 ? `${title.slice(0, 25)}…` : title;
      ctx.fillStyle = '#020617';
      ctx.fillText(clippedTitle, 258, 56);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(clippedTitle, 256, 54);

      ctx.font = '600 21px "Segoe UI", system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(subtitle, 256, 91);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      fog: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(8.4, 2.1, 1);
    sprite.renderOrder = 10;
    return sprite;
  }
}
