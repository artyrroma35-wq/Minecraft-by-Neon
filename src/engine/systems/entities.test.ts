import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BlockId } from '../../game/blocks';
import { TntSystem } from './tntSystem';
import { ProjectileSystem } from './projectileSystem';
import { VehicleSystem } from './vehicleSystem';
import { createInitialEndDragonState } from '../../game/endDimension';

test('TntSystem ignites, settles on solid ground, detonates when fuse expires, and cleans up scene', () => {
  const scene = new THREE.Scene();
  const tnt = new TntSystem(scene);
  tnt.ignite(4, 10, 4, 0.25);

  assert.equal(tnt.active.length, 1);
  assert.equal(scene.children.length, 1);

  const detonations: Array<{ x: number; y: number; z: number; radius: number }> = [];
  const getBlock = (_x: number, y: number) => (y <= 9 ? BlockId.Stone : BlockId.Air);

  // Tick past fuse expiration
  for (let i = 0; i < 6; i++) {
    tnt.update({
      dt: 0.05,
      getBlock,
      onSpawnParticle: () => {},
      onDetonate: (x, y, z, radius) => detonations.push({ x, y, z, radius }),
    });
  }

  assert.equal(tnt.active.length, 0);
  assert.equal(scene.children.length, 0);
  assert.equal(detonations.length, 1);
  assert.equal(detonations[0].radius, 3.6);
});

test('ProjectileSystem teleports player on Ender Pearl block impact and disposes shared GPU resources cleanly', () => {
  const scene = new THREE.Scene();
  const projectiles = new ProjectileSystem(scene);
  const player = { x: 0, y: 10, z: 0, vx: 1, vy: 2, vz: 3 };
  let pearlDamage = 0;
  let toastText = '';

  projectiles.spawn(0, 12, 0, 20, 0, 0, 'player', 'pearl', 0);
  assert.equal(projectiles.projectiles.length, 1);
  assert.equal(scene.children.length, 1);

  // Solid wall at x >= 2
  projectiles.update({
    dt: 0.15,
    dimension: 'overworld',
    mode: 'survival',
    player,
    statusEffects: [],
    endDragon: createInitialEndDragonState(),
    mobs: [],
    getBlock: (x) => (x >= 2 ? BlockId.Stone : BlockId.Air),
    damageMob: () => false,
    onMobKilled: () => {},
    onEndCrystalDestroyed: () => {},
    onDamagePlayer: (amount) => {
      pearlDamage += amount;
    },
    onPlayHurt: () => {},
    onPlayAdvancement: () => {},
    onPlayMineTick: () => {},
    onSpawnParticles: () => {},
    onToast: (msg) => {
      toastText = msg;
    },
    onHudDirty: () => {},
  });

  assert.equal(projectiles.projectiles.length, 0);
  assert.equal(scene.children.length, 0);
  assert.equal(pearlDamage, 2);
  assert.equal(player.vx, 0);
  assert.match(toastText, /Жемчуг/);

  projectiles.dispose();
  assert.equal(scene.children.length, 0);
});

test('VehicleSystem mounts, steers, dismounts, and clears boats and minecarts cleanly', () => {
  const scene = new THREE.Scene();
  const vehicles = new VehicleSystem(scene);
  const player = { x: 1, y: 20, z: 1, vx: 0, vy: 0, vz: 0, yaw: 0, onGround: false };

  const boat = vehicles.spawnBoat(1.5, 20, 1.5, 0);
  assert.equal(vehicles.boats.length, 1);
  assert.equal(vehicles.tryMountNearby(player), 'boat');
  assert.equal(vehicles.ridingBoatId, boat.id);

  // Row forward on water
  vehicles.updateBoats({
    dt: 0.1,
    forward: 1,
    strafe: 0,
    activePlay: true,
    wantsDismount: false,
    waterTime: 1,
    player,
    getBlock: (_x, y) => (y <= 19 ? BlockId.Water : BlockId.Air),
    onSpawnParticles: () => {},
    onDismounted: () => {},
  });
  assert.ok(boat.z < 1.5, 'Boat should move forward along -Z when yaw=0');
  assert.equal(player.z, boat.z);

  // Dismount boat
  let dismounted = false;
  vehicles.updateBoats({
    dt: 0.05,
    forward: 0,
    strafe: 0,
    activePlay: true,
    wantsDismount: true,
    waterTime: 1,
    player,
    getBlock: () => BlockId.Air,
    onSpawnParticles: () => {},
    onDismounted: () => {
      dismounted = true;
    },
  });
  assert.equal(dismounted, true);
  assert.equal(vehicles.ridingBoatId, null);

  vehicles.spawnMinecart(10, 20, 10, 0);
  assert.equal(vehicles.minecarts.length, 1);
  vehicles.clearAll();
  assert.equal(vehicles.boats.length, 0);
  assert.equal(vehicles.minecarts.length, 0);
  assert.equal(scene.children.length, 0);
});
