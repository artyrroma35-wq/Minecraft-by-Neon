import * as THREE from 'three/webgpu';
import { BlockId, isBlockSolid } from '../../game/blocks';
import { stepMinecartOnRails } from '../../game/rails';

export interface BoatEntity {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  mesh: THREE.Group;
}

export interface MinecartEntity {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  clickAccum: number;
  mesh: THREE.Group;
}

export interface VehiclePlayerRef {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  onGround: boolean;
}

function disposeGroupMeshes(group: THREE.Group): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
}

/**
 * Manages rideable Boats (buoyancy, rowing, bobbing, water wakes) and Minecarts
 * (rail following, powered-rail sparks, breaking/dropping, and mounting/dismounting).
 */
export class VehicleSystem {
  readonly boats: BoatEntity[] = [];
  readonly minecarts: MinecartEntity[] = [];
  ridingBoatId: number | null = null;
  ridingMinecartId: number | null = null;

  private readonly scene: THREE.Scene;
  private nextBoatId = 1;
  private nextMinecartId = 1;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  spawnBoat(x: number, y: number, z: number, yaw: number): BoatEntity {
    const group = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x9c7240, roughness: 0.78 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x6f4e29, roughness: 0.85 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.16, 1.56), hullMat);
    base.position.y = 0.08;
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 1.56), hullMat);
    leftWall.position.set(-0.52, 0.28, 0);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 1.56), hullMat);
    rightWall.position.set(0.52, 0.28, 0);
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.36, 0.14), trimMat);
    frontWall.position.set(0, 0.28, -0.71);
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.36, 0.14), trimMat);
    backWall.position.set(0, 0.28, 0.71);
    const oarL = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.08, 0.14), trimMat);
    oarL.position.set(-0.78, 0.38, 0.1);
    const oarR = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.08, 0.14), trimMat);
    oarR.position.set(0.78, 0.38, 0.1);
    group.add(base, leftWall, rightWall, frontWall, backWall, oarL, oarR);
    group.position.set(x, y, z);
    group.rotation.y = yaw;
    this.scene.add(group);
    const boat: BoatEntity = { id: this.nextBoatId++, x, y, z, yaw, vx: 0, vz: 0, mesh: group };
    this.boats.push(boat);
    return boat;
  }

  dismountBoat(player: VehiclePlayerRef): void {
    const boat = this.boats.find((b) => b.id === this.ridingBoatId);
    this.ridingBoatId = null;
    if (boat) {
      player.y = boat.y + 0.9;
      player.vy = 3.2;
    }
  }

  clearBoats(): void {
    this.ridingBoatId = null;
    for (const b of this.boats) {
      this.scene.remove(b.mesh);
      disposeGroupMeshes(b.mesh);
    }
    this.boats.length = 0;
  }

  updateBoats(opts: {
    dt: number;
    forward: number;
    strafe: number;
    activePlay: boolean;
    wantsDismount: boolean;
    waterTime: number;
    player: VehiclePlayerRef;
    getBlock: (x: number, y: number, z: number) => BlockId;
    onSpawnParticles: (x: number, y: number, z: number, hexColor: string, count: number) => void;
    onDismounted: () => void;
  }): void {
    const { dt, forward, strafe, activePlay, wantsDismount, waterTime, player, getBlock, onSpawnParticles, onDismounted } = opts;
    for (const b of this.boats) {
      const inWater = getBlock(Math.floor(b.x), Math.floor(b.y - 0.1), Math.floor(b.z)) === BlockId.Water;
      const isRidden = this.ridingBoatId === b.id;
      if (isRidden && activePlay) {
        if (wantsDismount) {
          this.dismountBoat(player);
          onDismounted();
          continue;
        }
        b.yaw -= strafe * 2.15 * dt;
        const speed = inWater ? 9.8 : 2.6;
        const fwdX = -Math.sin(b.yaw);
        const fwdZ = -Math.cos(b.yaw);
        b.vx = THREE.MathUtils.damp(b.vx, fwdX * forward * speed, 5.5, dt);
        b.vz = THREE.MathUtils.damp(b.vz, fwdZ * forward * speed, 5.5, dt);
        if (inWater && Math.abs(forward) > 0.2 && Math.random() < dt * 10) {
          onSpawnParticles(b.x - fwdX * 0.7, b.y + 0.15, b.z - fwdZ * 0.7, '#bae6fd', 2);
        }
      } else {
        b.vx *= Math.exp(-4 * dt);
        b.vz *= Math.exp(-4 * dt);
      }

      const nx = b.x + b.vx * dt;
      const nz = b.z + b.vz * dt;
      if (!isBlockSolid(getBlock(Math.floor(nx), Math.floor(b.y + 0.35), Math.floor(b.z)))) {
        b.x = nx;
      } else {
        b.vx = 0;
      }
      if (!isBlockSolid(getBlock(Math.floor(b.x), Math.floor(b.y + 0.35), Math.floor(nz)))) {
        b.z = nz;
      } else {
        b.vz = 0;
      }

      const bx = Math.floor(b.x);
      const bz = Math.floor(b.z);
      const curBlock = getBlock(bx, Math.floor(b.y), bz);
      const belowBlock = getBlock(bx, Math.floor(b.y - 0.2), bz);
      if (curBlock === BlockId.Water) {
        b.y = THREE.MathUtils.damp(b.y, Math.floor(b.y) + 0.82, 8, dt);
      } else if (belowBlock === BlockId.Water) {
        b.y = THREE.MathUtils.damp(b.y, Math.floor(b.y - 0.2) + 0.82, 8, dt);
      } else if (!isBlockSolid(belowBlock)) {
        b.y = Math.max(2, b.y - 8 * dt);
      }

      const bob = inWater ? Math.sin(waterTime * 3.1 + b.id) * 0.045 : 0;
      b.mesh.position.set(b.x, b.y + bob, b.z);
      b.mesh.rotation.y = b.yaw;

      if (isRidden) {
        player.x = b.x;
        player.y = b.y + 0.35 + bob;
        player.z = b.z;
        player.vx = b.vx;
        player.vy = 0;
        player.vz = b.vz;
        player.onGround = true;
      }
    }
  }

  spawnMinecart(x: number, y: number, z: number, yaw: number): MinecartEntity {
    const group = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x5c6470, roughness: 0.42, metalness: 0.72 });
    const innerMat = new THREE.MeshStandardMaterial({ color: 0x2f343c, roughness: 0.65, metalness: 0.55 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x24282e, roughness: 0.4, metalness: 0.8 });

    const floor = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.1, 1.06), innerMat);
    floor.position.y = 0.14;
    const leftW = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.52, 1.08), steelMat);
    leftW.position.set(-0.4, 0.42, 0);
    const rightW = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.52, 1.08), steelMat);
    rightW.position.set(0.4, 0.42, 0);
    const frontW = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.52, 0.1), steelMat);
    frontW.position.set(0, 0.42, -0.5);
    const backW = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.52, 0.1), steelMat);
    backW.position.set(0, 0.42, 0.5);
    group.add(floor, leftW, rightW, frontW, backW);

    const wheelCoords: [number, number][] = [
      [-0.36, -0.32],
      [0.36, -0.32],
      [-0.36, 0.32],
      [0.36, 0.32],
    ];
    for (const [wx, wz] of wheelCoords) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, 0.18), wheelMat);
      w.position.set(wx, 0.09, wz);
      group.add(w);
    }

    group.position.set(x, y, z);
    group.rotation.y = yaw;
    this.scene.add(group);
    const cart: MinecartEntity = {
      id: this.nextMinecartId++,
      x,
      y,
      z,
      vx: 0,
      vz: 0,
      yaw,
      clickAccum: 0,
      mesh: group,
    };
    this.minecarts.push(cart);
    return cart;
  }

  tryBreakMinecart(opts: {
    player: VehiclePlayerRef;
    eyeY: number;
    camDir: { x: number; y: number; z: number };
    onBreakEffects: (x: number, y: number, z: number) => void;
    onDismounted: () => void;
  }): boolean {
    if (this.minecarts.length === 0) return false;
    const { player, eyeY, camDir, onBreakEffects, onDismounted } = opts;
    for (let i = this.minecarts.length - 1; i >= 0; i--) {
      const cart = this.minecarts[i];
      const dx = cart.x - player.x;
      const dy = cart.y + 0.35 - eyeY;
      const dz = cart.z - player.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 4.2 || dist < 0.2) continue;
      const dot = (dx * camDir.x + dy * camDir.y + dz * camDir.z) / dist;
      if (dot > 0.92) {
        if (this.ridingMinecartId === cart.id) {
          this.dismountMinecart(player);
          onDismounted();
        }
        this.scene.remove(cart.mesh);
        disposeGroupMeshes(cart.mesh);
        this.minecarts.splice(i, 1);
        onBreakEffects(cart.x, cart.y + 0.4, cart.z);
        return true;
      }
    }
    return false;
  }

  dismountMinecart(player: VehiclePlayerRef): void {
    const cart = this.minecarts.find((c) => c.id === this.ridingMinecartId);
    this.ridingMinecartId = null;
    if (cart) {
      player.y = cart.y + 0.9;
      player.vy = 2.8;
    }
  }

  clearMinecarts(): void {
    this.ridingMinecartId = null;
    for (const c of this.minecarts) {
      this.scene.remove(c.mesh);
      disposeGroupMeshes(c.mesh);
    }
    this.minecarts.length = 0;
  }

  updateMinecarts(opts: {
    dt: number;
    forward: number;
    activePlay: boolean;
    wantsDismount: boolean;
    player: VehiclePlayerRef;
    getBlock: (x: number, y: number, z: number) => BlockId;
    onPlayClick: () => void;
    onSpawnParticles: (x: number, y: number, z: number, hexColor: string, count: number) => void;
    onDismounted: () => void;
  }): void {
    const { dt, forward, activePlay, wantsDismount, player, getBlock, onPlayClick, onSpawnParticles, onDismounted } = opts;
    for (const cart of this.minecarts) {
      const isRidden = this.ridingMinecartId === cart.id;
      if (isRidden && activePlay && wantsDismount) {
        this.dismountMinecart(player);
        onDismounted();
        continue;
      }

      const res = stepMinecartOnRails(
        cart,
        getBlock,
        isRidden && activePlay ? forward : 0,
        player.yaw,
        dt,
      );

      if (res.onRail && res.speed > 1.0) {
        cart.clickAccum += res.speed * dt;
        if (cart.clickAccum >= 2.2) {
          cart.clickAccum = 0;
          if (isRidden) onPlayClick();
        }
        if (res.onPoweredRail && Math.random() < dt * 14) {
          onSpawnParticles(cart.x, cart.y + 0.12, cart.z, '#ef4444', 1);
        }
      }

      cart.mesh.position.set(cart.x, cart.y, cart.z);
      cart.mesh.rotation.y = cart.yaw;

      if (isRidden) {
        player.x = cart.x;
        player.y = cart.y + 0.28;
        player.z = cart.z;
        player.vx = cart.vx;
        player.vy = 0;
        player.vz = cart.vz;
        player.onGround = true;
      }
    }
  }

  tryMountNearby(player: VehiclePlayerRef): 'minecart' | 'boat' | null {
    for (const cart of this.minecarts) {
      const dist = Math.hypot(cart.x - player.x, cart.y - player.y, cart.z - player.z);
      if (dist < 2.8) {
        this.ridingMinecartId = cart.id;
        player.x = cart.x;
        player.y = cart.y + 0.25;
        player.z = cart.z;
        return 'minecart';
      }
    }
    for (const boat of this.boats) {
      const dist = Math.hypot(boat.x - player.x, boat.y - player.y, boat.z - player.z);
      if (dist < 2.8) {
        this.ridingBoatId = boat.id;
        player.x = boat.x;
        player.y = boat.y + 0.35;
        player.z = boat.z;
        return 'boat';
      }
    }
    return null;
  }

  clearAll(): void {
    this.clearBoats();
    this.clearMinecarts();
  }
}
