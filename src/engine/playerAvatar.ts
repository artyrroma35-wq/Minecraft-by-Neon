import * as THREE from 'three/webgpu';
import type { ArmorLoadout } from '../game/armor';
import { BlockId } from '../game/blocks';
import { createPixelSkinNormalTexture, createPixelSkinTexture, PixelSkinStyle } from './textures';

export interface PlayerAvatarRig {
  group: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  updateArmor: (loadout: ArmorLoadout) => void;
  updateOffhand: (itemId: BlockId | null) => void;
  setGliding: (gliding: boolean) => void;
  dispose: () => void;
}

function makePart(
  w: number,
  h: number,
  d: number,
  color: number,
  roughness = 0.82,
  skinStyle?: PixelSkinStyle,
  seed = 1,
): THREE.Mesh {
  const mat = skinStyle
    ? new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: createPixelSkinTexture(color, skinStyle, seed),
        normalMap: createPixelSkinNormalTexture(skinStyle, seed),
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness,
        metalness: 0.04,
      })
    : new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.04 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function getArmorMaterialStyle(id: BlockId | null): { color: number; metalness: number; roughness: number } | null {
  if (!id) return null;
  if (
    id === BlockId.LeatherHelmet ||
    id === BlockId.LeatherChestplate ||
    id === BlockId.LeatherLeggings ||
    id === BlockId.LeatherBoots
  ) {
    return { color: 0x8f5632, metalness: 0.06, roughness: 0.86 };
  }
  if (
    id === BlockId.IronHelmet ||
    id === BlockId.IronChestplate ||
    id === BlockId.IronLeggings ||
    id === BlockId.IronBoots
  ) {
    return { color: 0xd0d8e2, metalness: 0.72, roughness: 0.34 };
  }
  if (
    id === BlockId.GoldHelmet ||
    id === BlockId.GoldChestplate ||
    id === BlockId.GoldLeggings ||
    id === BlockId.GoldBoots
  ) {
    return { color: 0xf4c430, metalness: 0.82, roughness: 0.26 };
  }
  if (
    id === BlockId.DiamondHelmet ||
    id === BlockId.DiamondChestplate ||
    id === BlockId.DiamondLeggings ||
    id === BlockId.DiamondBoots
  ) {
    return { color: 0x38e8f2, metalness: 0.58, roughness: 0.22 };
  }
  return null;
}

/**
 * Articulated blocky Minecraft-style player avatar pivoted at feet (y = 0)
 * facing local -Z so rotation.y matches player.yaw directly.
 * Features real-time 3D equipped Armor layers and Offhand Shield/Torch display!
 */
export function createPlayerAvatarRig(): PlayerAvatarRig {
  const group = new THREE.Group();
  const meshes: THREE.Mesh[] = [];
  const add = (m: THREE.Mesh, parent: THREE.Object3D) => {
    parent.add(m);
    meshes.push(m);
    return m;
  };

  // Torso (woven cyan tunic)
  const torso = add(makePart(0.5, 0.72, 0.26, 0x2b9db3, 0.85, 'cloth', 51), group);
  torso.position.set(0, 1.06, 0);

  // Head pivot
  const head = new THREE.Group();
  head.position.set(0, 1.42, 0);
  group.add(head);

  const skull = add(makePart(0.48, 0.48, 0.48, 0xd8a882, 0.78, 'mottled', 52), head);
  skull.position.set(0, 0.24, 0);

  // Textured hair cap + bangs
  const hairTop = add(makePart(0.5, 0.14, 0.5, 0x3f2918, 0.9, 'hair', 53), head);
  hairTop.position.set(0, 0.44, 0);
  const hairBack = add(makePart(0.5, 0.3, 0.12, 0x3f2918, 0.9, 'hair', 54), head);
  hairBack.position.set(0, 0.26, 0.2);

  // Eyes facing -Z
  const eyeWhiteL = add(makePart(0.11, 0.06, 0.03, 0xffffff, 0.3), head);
  eyeWhiteL.position.set(-0.11, 0.25, -0.24);
  const eyePupilL = add(makePart(0.055, 0.06, 0.035, 0x3b4da3, 0.2), head);
  eyePupilL.position.set(-0.085, 0.25, -0.244);

  const eyeWhiteR = add(makePart(0.11, 0.06, 0.03, 0xffffff, 0.3), head);
  eyeWhiteR.position.set(0.11, 0.25, -0.24);
  const eyePupilR = add(makePart(0.055, 0.06, 0.035, 0x3b4da3, 0.2), head);
  eyePupilR.position.set(0.085, 0.25, -0.244);

  const smile = add(makePart(0.16, 0.05, 0.03, 0x8a5b42, 0.8), head);
  smile.position.set(0, 0.12, -0.24);

  // Arms
  const makeArm = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 1.38, 0);
    const sleeve = add(makePart(0.22, 0.26, 0.22, 0x2b9db3, 0.85, 'cloth', 55), pivot);
    sleeve.position.set(0, -0.13, 0);
    const forearm = add(makePart(0.2, 0.46, 0.2, 0xd8a882, 0.78, 'mottled', 56), pivot);
    forearm.position.set(0, -0.46, 0);
    group.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(-0.36);
  const rightArm = makeArm(0.36);

  // Legs
  const makeLeg = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.7, 0);
    const pants = add(makePart(0.23, 0.56, 0.23, 0x384b8c, 0.88, 'cloth', 57), pivot);
    pants.position.set(0, -0.28, 0);
    const shoe = add(makePart(0.24, 0.14, 0.25, 0x454545, 0.9, 'leather', 58), pivot);
    shoe.position.set(0, -0.63, 0);
    group.add(pivot);
    return pivot;
  };
  const leftLeg = makeLeg(-0.13);
  const rightLeg = makeLeg(0.13);

  // --- 3D Equipped Armor Overlay Meshes ---
  const makeArmorPart = (w: number, h: number, d: number, parent: THREE.Object3D): THREE.Mesh => {
    const m = add(makePart(w, h, d, 0xd0d8e2, 0.32), parent);
    m.visible = false;
    return m;
  };

  // Helmet (crown + brow nasal guard + side cheek guards)
  const helmetParts: THREE.Mesh[] = [
    makeArmorPart(0.55, 0.2, 0.55, head),
    makeArmorPart(0.55, 0.34, 0.14, head),
    makeArmorPart(0.08, 0.3, 0.54, head),
    makeArmorPart(0.08, 0.3, 0.54, head),
    makeArmorPart(0.1, 0.14, 0.08, head),
  ];
  helmetParts[0].position.set(0, 0.44, 0);
  helmetParts[1].position.set(0, 0.26, 0.22);
  helmetParts[2].position.set(-0.24, 0.25, 0);
  helmetParts[3].position.set(0.24, 0.25, 0);
  helmetParts[4].position.set(0, 0.32, -0.26);

  // Chestplate (cuirass + twin articulated shoulder pauldrons)
  const chestParts: THREE.Mesh[] = [
    makeArmorPart(0.56, 0.74, 0.33, group),
    makeArmorPart(0.28, 0.3, 0.28, leftArm),
    makeArmorPart(0.28, 0.3, 0.28, rightArm),
  ];
  chestParts[0].position.set(0, 1.07, 0);
  chestParts[1].position.set(0, -0.14, 0);
  chestParts[2].position.set(0, -0.14, 0);

  // Leggings (waist belt + thigh greaves)
  const leggingsParts: THREE.Mesh[] = [
    makeArmorPart(0.54, 0.14, 0.3, group),
    makeArmorPart(0.27, 0.42, 0.27, leftLeg),
    makeArmorPart(0.27, 0.42, 0.27, rightLeg),
  ];
  leggingsParts[0].position.set(0, 0.72, 0);
  leggingsParts[1].position.set(0, -0.21, 0);
  leggingsParts[2].position.set(0, -0.21, 0);

  // Boots (armored sabatons)
  const bootsParts: THREE.Mesh[] = [
    makeArmorPart(0.28, 0.24, 0.3, leftLeg),
    makeArmorPart(0.28, 0.24, 0.3, rightLeg),
  ];
  bootsParts[0].position.set(0, -0.58, -0.01);
  bootsParts[1].position.set(0, -0.58, -0.01);

  // --- Offhand 3D Visuals on Left Arm (Shield & Glowing Torch/Lantern) ---
  const offhandShield = new THREE.Group();
  offhandShield.position.set(-0.14, -0.44, -0.14);
  const shieldWood = add(makePart(0.08, 0.56, 0.34, 0x8b5a2b, 0.82), offhandShield);
  const shieldRim = add(makePart(0.1, 0.6, 0.08, 0x94a3b8, 0.35), offhandShield);
  shieldRim.position.set(0, 0, -0.14);
  const shieldBoss = add(makePart(0.11, 0.14, 0.14, 0xcbd5e1, 0.3), offhandShield);
  shieldBoss.position.set(-0.01, 0.04, 0);
  void shieldWood;
  offhandShield.visible = false;
  leftArm.add(offhandShield);

  const offhandTorch = new THREE.Group();
  offhandTorch.position.set(0, -0.58, -0.16);
  offhandTorch.rotation.x = -0.35;
  add(makePart(0.08, 0.34, 0.08, 0x7c5329, 0.85), offhandTorch);
  const flameMat = new THREE.MeshStandardMaterial({
    color: 0xffd152,
    emissive: 0xff8c1a,
    emissiveIntensity: 1.25,
    roughness: 0.2,
  });
  const flameMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.1), flameMat);
  flameMesh.position.set(0, 0.2, 0);
  offhandTorch.add(flameMesh);
  meshes.push(flameMesh);
  offhandTorch.visible = false;
  leftArm.add(offhandTorch);

  // --- Articulated 3D Elytra Glider Wings on Player Back ---
  const elytraGroup = new THREE.Group();
  elytraGroup.position.set(0, 1.38, 0.15);
  const elytraLeftWing = new THREE.Group();
  elytraLeftWing.position.set(-0.08, 0, 0);
  const wingMeshL = add(makePart(0.36, 0.88, 0.06, 0x94a3b8, 0.42), elytraLeftWing);
  wingMeshL.position.set(-0.18, -0.44, 0.03);
  const wingTrimL = add(makePart(0.08, 0.84, 0.075, 0x475569, 0.35), elytraLeftWing);
  wingTrimL.position.set(-0.34, -0.42, 0.03);
  elytraGroup.add(elytraLeftWing);

  const elytraRightWing = new THREE.Group();
  elytraRightWing.position.set(0.08, 0, 0);
  const wingMeshR = add(makePart(0.36, 0.88, 0.06, 0x94a3b8, 0.42), elytraRightWing);
  wingMeshR.position.set(0.18, -0.44, 0.03);
  const wingTrimR = add(makePart(0.08, 0.84, 0.075, 0x475569, 0.35), elytraRightWing);
  wingTrimR.position.set(0.34, -0.42, 0.03);
  elytraGroup.add(elytraRightWing);
  elytraGroup.visible = false;
  group.add(elytraGroup);

  const applyPiece = (parts: THREE.Mesh[], itemId: BlockId | null) => {
    const style = getArmorMaterialStyle(itemId);
    for (const m of parts) {
      if (!style) {
        m.visible = false;
      } else {
        m.visible = true;
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.color.setHex(style.color);
        mat.metalness = style.metalness;
        mat.roughness = style.roughness;
      }
    }
  };

  group.visible = false;

  return {
    group,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    updateArmor: (loadout: ArmorLoadout) => {
      applyPiece(helmetParts, loadout.helmet);
      applyPiece(chestParts, loadout.chestplate === BlockId.Elytra ? null : loadout.chestplate);
      elytraGroup.visible = loadout.chestplate === BlockId.Elytra;
      applyPiece(leggingsParts, loadout.leggings);
      applyPiece(bootsParts, loadout.boots);
    },
    setGliding: (gliding: boolean) => {
      if (!elytraGroup.visible) return;
      // Spread wings dramatically outward when gliding; fold sleekly along back when walking
      elytraLeftWing.rotation.z = gliding ? -1.05 : -0.14;
      elytraLeftWing.rotation.x = gliding ? 0.35 : 0.12;
      elytraRightWing.rotation.z = gliding ? 1.05 : 0.14;
      elytraRightWing.rotation.x = gliding ? 0.35 : 0.12;
    },
    updateOffhand: (itemId: BlockId | null) => {
      offhandShield.visible = itemId === BlockId.Shield;
      offhandTorch.visible =
        itemId === BlockId.Torch ||
        itemId === BlockId.Lantern ||
        itemId === BlockId.Glowstone ||
        itemId === BlockId.Campfire;
    },
    dispose: () => {
      for (const m of meshes) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    },
  };
}
