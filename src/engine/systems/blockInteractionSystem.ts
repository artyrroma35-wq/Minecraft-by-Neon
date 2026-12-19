import * as THREE from 'three/webgpu';
import type { AdvancementId } from '../../game/advancements';
import {
  type ArmorLoadout,
  type ArmorSlot,
  equipArmorPiece,
  getArmorStats,
  isWearingElytra,
} from '../../game/armor';
import {
  BlockId,
  getItemDef,
  isGravityBlock,
  toggleDoorBlock,
} from '../../game/blocks';
import {
  addItemToInventory,
  consumeSlotItem,
  countItemInInventory,
  type InventorySlot,
  removeItemsFromInventory,
} from '../../game/crafting';
import { type DimensionId, igniteNetherPortalAt } from '../../game/dimensions';
import {
  type ActiveStatusEffect,
  type EnchantmentId,
  upsertStatusEffect,
} from '../../game/enchanting';
import {
  applyFireworkBoost,
  computeFireworkBurstColors,
  placeEyeInPortalFrame,
  STRONGHOLD_PORTAL_X,
  STRONGHOLD_PORTAL_Z,
} from '../../game/endDimension';
import {
  computeConduitPower,
  computeTridentThrow,
  rollPiglinBarter,
  shouldTriggerChannelingLightning,
} from '../../game/expansions';
import {
  canTillBlock,
  isHoeItem,
  resolveLiquidReaction,
  rollFishingCatch,
} from '../../game/farming';
import type { FluidSimulation } from '../../game/fluids';
import { tItemName } from '../../game/i18n';
import {
  getCampfireCookResult,
  getMusicDiscInfo,
  isMusicDisc,
} from '../../game/jukebox';
import { getBlockEmission } from '../../game/lighting';
import {
  blockIntersectsPlayer,
  PLAYER_EYE_HEIGHT,
  type PlayerPhysicsState,
} from '../../game/physics';
import { isRailBlock } from '../../game/rails';
import { raycastVoxel, type VoxelHit } from '../../game/raycast';
import {
  facingFromLook,
  isPistonBlock,
  type RedstoneEngine,
  type RedstoneEvalResult,
} from '../../game/redstone';
import type { VoxelWorld } from '../../game/world';
import type { AudioManager } from '../audio';
import type { EndBossRenderer } from '../endBoss';
import type { MobEntity, MobManager } from '../mobs';
import type { MultiplayerClient } from '../multiplayerClient';
import type { VoxelParticleSystem } from '../particles';
import type { PlayerAvatarRig } from '../playerAvatar';
import type { SkySystem } from '../sky';
import type { CampfireJukeboxSystem } from './campfireJukeboxSystem';
import type { HorseRidingSystem } from './horseSystem';
import type { VehicleSystem } from './vehicleSystem';

const _camDir = new THREE.Vector3();

const CARDINAL_LIQUID_DIRS: readonly [number, number, number][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

export interface BlockInteractionHost {
  readonly camera: THREE.PerspectiveCamera;
  readonly world: VoxelWorld;
  readonly dimension: DimensionId;
  readonly mode: 'survival' | 'creative';
  readonly player: PlayerPhysicsState;
  readonly inventory: (InventorySlot | null)[];
  readonly selectedSlot: number;
  readonly currentTarget: VoxelHit | null;
  readonly maxHp: number;
  readonly maxHunger: number;
  readonly sound: AudioManager;
  readonly sky: SkySystem;
  readonly mobs: MobManager;
  readonly redstone: RedstoneEngine;
  readonly fluids: FluidSimulation;
  readonly endBoss: EndBossRenderer;
  readonly avatar: PlayerAvatarRig;
  readonly particleSystem: VoxelParticleSystem;
  readonly vehicleSystem: VehicleSystem;
  readonly horseSystem: HorseRidingSystem;
  readonly campfireJukebox: CampfireJukeboxSystem;
  readonly multiplayer: MultiplayerClient | null;
  readonly remoteBlockApplying: boolean;
  readonly boundGetBlock: (x: number, y: number, z: number) => BlockId;

  readonly ridingHorseId: number | null;
  readonly ridingMinecartId: number | null;
  readonly ridingBoatId: number | null;

  getHp(): number;
  setHp(hp: number): void;
  getHunger(): number;
  setHunger(hunger: number): void;
  getArmor(): ArmorLoadout;
  setArmor(loadout: ArmorLoadout): void;
  readonly armorEnchants: Partial<Record<ArmorSlot, Partial<Record<EnchantmentId, number>>>>;
  getStatusEffects(): ActiveStatusEffect[];
  setStatusEffects(effects: ActiveStatusEffect[]): void;
  setSwingTimer(t: number): void;
  setCustomSpawn(pos: { x: number; y: number; z: number }): void;
  setConduitActive(active: boolean): void;
  incrementBlocksPlaced(): number;

  dismountHorse(): void;
  dismountMinecart(): void;
  dismountBoat(): void;
  openTrade(): void;
  openChest(x: number, y: number, z: number): void;
  openEnchantingTable(x: number, y: number, z: number): void;
  openInventory(craftingTable: boolean): void;
  openFurnace(): void;
  openAnvil(): void;
  openBeacon(x: number, y: number, z: number): void;
  openSmithing(): void;
  openBrewingStand(x: number, y: number, z: number): void;
  awakenCryptAltar(x: number, y: number, z: number): void;
  throwSplashPotion(kind: 'harming' | 'healing'): void;
  onPotionConsumed(): void;
  checkWitherSummonAt(x: number, y: number, z: number): void;

  updateHeldViewmodel(): void;
  wearSelectedSlotDurability(amount: number): void;
  spawnParticles(x: number, y: number, z: number, color: string, count: number): void;
  spawnDrop(id: BlockId, count: number, x: number, y: number, z: number): void;
  spawnMinecart(x: number, y: number, z: number, yaw: number): void;
  spawnBoat(x: number, y: number, z: number, yaw: number): void;
  spawnArrow(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    owner: 'player' | 'mob',
    kind: 'arrow' | 'pearl',
    damage: number,
  ): void;
  shootArrow(charge?: number): void;
  throwEnderPearl(): void;
  igniteTnt(x: number, y: number, z: number): void;
  startPillagerRaid(): void;
  handleMobKilled(mob: MobEntity): void;
  markLightAreaDirty(x: number, z: number): void;
  applyRedstoneResult(res: RedstoneEvalResult): void;
  stopActiveJukebox(dropDisc: boolean): void;
  syncBeaconAt(x: number, y: number, z: number): void;
  refreshBeaconsNear(x: number, y: number, z: number): void;
  triggerAcousticVibration(
    x: number,
    y: number,
    z: number,
    kind: 'step' | 'sprint' | 'place' | 'mine' | 'projectile' | 'explosion',
  ): void;
  settleGravityAt(x: number, y: number, z: number): void;
  addXp(amount: number): void;
  unlockAdvancement(id: AdvancementId): void;
  showToast(msg: string): void;
  emitHud(force: boolean): void;
}

/**
 * Executes all right-click / use-item / functional-block / block-placement interactions
 * cleanly outside MinecraftEngine's main orchestrator.
 */
export function executeRightClickAction(h: BlockInteractionHost): void {
  const heldStack = h.inventory[h.selectedSlot];
  const heldId = heldStack?.id ?? null;

  // 0. Dismount active vehicle or mount nearby Boat / Minecart
  if (h.ridingHorseId !== null) {
    h.dismountHorse();
    return;
  }
  if (h.ridingMinecartId !== null) {
    h.dismountMinecart();
    return;
  }
  if (h.ridingBoatId !== null) {
    h.dismountBoat();
    return;
  }
  const mountedVehicle = h.vehicleSystem.tryMountNearby(h.player);
  if (mountedVehicle === 'minecart') {
    h.sound.playMinecartClick();
    h.showToast('Вы сели в вагонетку · W/S — ехать, C или Shift — выйти');
    h.emitHud(true);
    return;
  }
  if (mountedVehicle === 'boat') {
    h.showToast('Вы сели в лодку · WASD — грести, Shift/Пробел — выйти');
    h.emitHud(true);
    return;
  }

  // 1. Interact with mobs: Mount Horse, Trade with Villager, Piglin Barter, Tame/Heal Wolf, or Breed
  {
    h.camera.getWorldDirection(_camDir);
    const eyeY = h.player.y + (h.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
    const hitMob = h.mobs.hitTestRay(
      h.player.x,
      eyeY,
      h.player.z,
      _camDir.x,
      _camDir.y,
      _camDir.z,
      4.4,
    );
    if (hitMob) {
      if (hitMob.kind === 'horse') {
        if (!hitMob.tamed) {
          hitMob.tamed = true;
          if (heldId === BlockId.Saddle && h.mode === 'survival') {
            consumeSlotItem(h.inventory, h.selectedSlot, 1);
            h.updateHeldViewmodel();
          }
        }
        if (hitMob.saddleMesh) hitMob.saddleMesh.visible = true;
        h.horseSystem.mount(hitMob, h.player);
        h.sound.playHorseNeigh();
        h.spawnParticles(hitMob.x, hitMob.y + 1.3, hitMob.z, '#facc15', 10);
        h.unlockAdvancement('saddle_up');
        h.showToast('Вы оседлали лошадь! WASD — скакать · Зажмите Пробел — прыжок · C — слезть');
        h.emitHud(true);
        return;
      }
      if (hitMob.kind === 'villager') {
        h.openTrade();
        return;
      }
      if (hitMob.kind === 'piglin' && heldId === BlockId.GoldIngot) {
        if (h.mode === 'survival') {
          consumeSlotItem(h.inventory, h.selectedSlot, 1);
          h.updateHeldViewmodel();
        }
        const reward = rollPiglinBarter();
        h.spawnDrop(reward.id, reward.count, hitMob.x, hitMob.y + 1.1, hitMob.z);
        h.sound.playPickup();
        h.setSwingTimer(0.22);
        h.spawnParticles(hitMob.x, hitMob.y + 1.2, hitMob.z, '#facc15', 14);
        h.showToast(`Пиглин обменял золото на ${reward.count}× ${tItemName(reward.id)}!`);
        h.emitHud(true);
        return;
      }
      if (heldId !== null) {
        const mobAction = h.mobs.tryInteractWithMob(hitMob, heldId);
        if (mobAction) {
          if (mobAction.consumed && h.mode === 'survival') {
            consumeSlotItem(h.inventory, h.selectedSlot, 1);
            h.updateHeldViewmodel();
          }
          h.setSwingTimer(0.22);
          h.sound.playPickup();
          h.spawnParticles(hitMob.x, hitMob.y + 1.0, hitMob.z, '#ff66a3', 12);
          if (mobAction.outcome === 'tamed') {
            h.addXp(0.45);
            h.showToast('Волк приручён! Верный спутник будет следовать за вами и защищать.');
          } else if (mobAction.outcome === 'healed') {
            h.showToast('Приручённый волк исцелён!');
          } else {
            h.addXp(0.25);
            h.showToast('Родился детёныш!');
          }
          h.emitHud(true);
          return;
        }
      }
    }
  }

  // 1a. Place Minecart directly onto Rail or Powered Rail
  if (heldId === BlockId.Minecart && h.currentTarget && isRailBlock(h.currentTarget.blockId)) {
    const rx = h.currentTarget.x + 0.5;
    const ry = h.currentTarget.y + 0.08;
    const rz = h.currentTarget.z + 0.5;
    h.spawnMinecart(rx, ry, rz, h.player.yaw);
    if (h.mode === 'survival') {
      consumeSlotItem(h.inventory, h.selectedSlot, 1);
      h.updateHeldViewmodel();
    }
    h.sound.playMinecartClick();
    h.setSwingTimer(0.22);
    h.unlockAdvancement('iron_rails');
    h.showToast('Вагонетка установлена на рельсы! ПКМ по вагонетке — сесть.');
    h.emitHud(true);
    return;
  }

  // 1b. Flint & Steel: Ignite TNT or Nether Portal on Obsidian
  if (heldId === BlockId.FlintAndSteel && h.currentTarget) {
    const tx = h.currentTarget.x;
    const ty = h.currentTarget.y;
    const tz = h.currentTarget.z;
    if (h.currentTarget.blockId === BlockId.TNT) {
      h.igniteTnt(tx, ty, tz);
      h.wearSelectedSlotDurability(1);
      return;
    }
    if (h.currentTarget.blockId === BlockId.Obsidian) {
      const res = igniteNetherPortalAt(h.world, tx, ty, tz);
      if (res.ignited) {
        h.markLightAreaDirty(tx, tz);
        h.wearSelectedSlotDurability(1);
        h.sound.playAdvancement();
        h.spawnParticles(res.center.x, res.center.y, res.center.z, '#c084fc', 24);
        h.setSwingTimer(0.24);
        h.showToast(
          res.frameBuilt
            ? 'Портал в Незер построен и зажжён! Войдите внутрь для перехода!'
            : 'Портал в Незер активирован! Войдите внутрь!',
        );
        h.emitHud(true);
        return;
      }
    }
    h.sound.playBlockPlace('stone');
    h.spawnParticles(tx + 0.5, ty + 1.0, tz + 0.5, '#fb923c', 6);
    h.showToast('Используйте огниво на обсидиане для портала в Незер или на динамите!');
    h.emitHud(true);
    return;
  }

  // 1c. Ender Pearl
  if (heldId === BlockId.EnderPearl) {
    h.throwEnderPearl();
    return;
  }

  // 1c-aqua. Trident throw (Loyalty return + Channeling lightning strike in rain)
  if (heldId === BlockId.Trident) {
    h.camera.getWorldDirection(_camDir);
    const eyeY = h.player.y + (h.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
    const throwSpec = computeTridentThrow(_camDir.x, _camDir.y, _camDir.z, h.player.headInWater);
    h.spawnArrow(
      h.player.x + _camDir.x * 0.7,
      eyeY,
      h.player.z + _camDir.z * 0.7,
      throwSpec.vx,
      throwSpec.vy,
      throwSpec.vz,
      'player',
      'arrow',
      throwSpec.damage,
    );
    h.sound.playTridentThrow();
    h.setSwingTimer(0.24);
    h.wearSelectedSlotDurability(1);
    if (shouldTriggerChannelingLightning(h.sky.weather, h.dimension)) {
      const hitMob = h.mobs.hitTestRay(h.player.x, eyeY, h.player.z, _camDir.x, _camDir.y, _camDir.z, 26);
      if (hitMob) {
        h.sound.playLightningThunder();
        h.spawnParticles(hitMob.x, hitMob.y + 1.4, hitMob.z, '#7dd3fc', 26);
        const killed = h.mobs.damageMob(hitMob, 10, h.player.x, h.player.z);
        if (killed) h.handleMobKilled(hitMob);
        h.showToast('⚡ Громовержец! Молния поразила цель!');
      }
    }
    h.unlockAdvancement('aquatic_explorer');
    h.emitHud(true);
    return;
  }

  // 1c-xbow. Crossbow rapid high-velocity bolt
  if (heldId === BlockId.Crossbow) {
    const hasArrow = h.mode === 'creative' || countItemInInventory(h.inventory, BlockId.Arrow) > 0;
    if (!hasArrow) {
      h.showToast('Нужны стрелы для арбалета!');
      h.emitHud(true);
      return;
    }
    if (h.mode === 'survival') {
      removeItemsFromInventory(h.inventory, BlockId.Arrow, 1);
    }
    h.camera.getWorldDirection(_camDir);
    const eyeY = h.player.y + (h.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
    h.spawnArrow(
      h.player.x + _camDir.x * 0.7,
      eyeY,
      h.player.z + _camDir.z * 0.7,
      _camDir.x * 34,
      _camDir.y * 34 + 0.6,
      _camDir.z * 34,
      'player',
      'arrow',
      9,
    );
    h.sound.playBowShoot();
    h.setSwingTimer(0.18);
    h.wearSelectedSlotDurability(1);
    h.emitHud(true);
    return;
  }

  // 1c-raid. Ominous Banner starts Pillager Raid
  if (heldId === BlockId.OminousBanner) {
    if (h.mode === 'survival') {
      consumeSlotItem(h.inventory, h.selectedSlot, 1);
      h.updateHeldViewmodel();
    }
    h.startPillagerRaid();
    return;
  }

  // 1c2. Eye of Ender: Slot into End Portal Frame or throw to guide toward Stronghold
  if (heldId === BlockId.EyeOfEnder) {
    if (h.currentTarget && h.currentTarget.blockId === BlockId.EndPortalFrame) {
      const res = placeEyeInPortalFrame(
        h.world,
        h.currentTarget.x,
        h.currentTarget.y,
        h.currentTarget.z,
      );
      if (res.slotted) {
        h.markLightAreaDirty(h.currentTarget.x, h.currentTarget.z);
        if (h.mode === 'survival') {
          consumeSlotItem(h.inventory, h.selectedSlot, 1);
          h.updateHeldViewmodel();
        }
        h.setSwingTimer(0.24);
        if (res.portalActivated) {
          h.sound.playEndPortalActivate();
          h.spawnParticles(
            h.currentTarget.x + 0.5,
            h.currentTarget.y + 1.0,
            h.currentTarget.z + 0.5,
            '#34d399',
            28,
          );
          h.showToast('Портал в Край активирован! Прыгайте внутрь, чтобы отправиться в Край!');
        } else {
          h.sound.playAdvancement();
          h.spawnParticles(
            h.currentTarget.x + 0.5,
            h.currentTarget.y + 1.0,
            h.currentTarget.z + 0.5,
            '#34d399',
            12,
          );
          h.showToast('Око Края вставлено в рамку портала!');
        }
        h.emitHud(true);
        return;
      }
    }
    const eyeY = h.player.y + (h.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
    const destX = h.dimension === 'overworld' ? STRONGHOLD_PORTAL_X : 0;
    const destZ = h.dimension === 'overworld' ? STRONGHOLD_PORTAL_Z : 0;
    h.endBoss.spawnThrownEye(h.player.x, eyeY + 0.3, h.player.z, destX, destZ);
    if (h.mode === 'survival') {
      consumeSlotItem(h.inventory, h.selectedSlot, 1);
      h.updateHeldViewmodel();
    }
    h.setSwingTimer(0.22);
    h.sound.playSwing();
    h.showToast(
      h.dimension === 'overworld'
        ? `Око Края указывает путь к Крепости (${STRONGHOLD_PORTAL_X}, ${STRONGHOLD_PORTAL_Z})!`
        : 'Око Края летит к центральному фонтану Дракона!',
    );
    h.emitHud(true);
    return;
  }

  // 1c3. Firework Rocket: Elytra boost OR celebratory sky starburst
  if (heldId === BlockId.FireworkRocket) {
    h.camera.getWorldDirection(_camDir);
    const colors = computeFireworkBurstColors(Math.floor(performance.now()));
    const canElytraBoost = !h.player.onGround && (h.player.gliding || isWearingElytra(h.getArmor()));
    if (canElytraBoost) {
      h.player.gliding = true;
      h.player.flying = false;
      const boosted = applyFireworkBoost(h.player, h.player.yaw, h.player.pitch);
      h.player.vx = boosted.vx;
      h.player.vy = boosted.vy;
      h.player.vz = boosted.vz;
      h.endBoss.spawnFireworkRocket(
        h.player.x - _camDir.x * 0.8,
        h.player.y + 0.9,
        h.player.z - _camDir.z * 0.8,
        _camDir.x * 8,
        _camDir.y * 8 + 2,
        _camDir.z * 8,
        0.55,
        colors,
      );
      h.unlockAdvancement('sky_is_the_limit');
      h.sound.playFireworkLaunch();
      h.spawnParticles(h.player.x, h.player.y + 0.8, h.player.z, colors[0], 14);
      h.showToast('Ускорение фейерверком! Полёт на элитрах!');
    } else {
      const lx = h.currentTarget ? h.currentTarget.x + 0.5 : h.player.x + _camDir.x * 1.4;
      const ly = h.currentTarget ? h.currentTarget.y + 1.05 : h.player.y + 1.2;
      const lz = h.currentTarget ? h.currentTarget.z + 0.5 : h.player.z + _camDir.z * 1.4;
      h.endBoss.spawnFireworkRocket(
        lx,
        ly,
        lz,
        (Math.random() - 0.5) * 1.8,
        15.5,
        (Math.random() - 0.5) * 1.8,
        0.95,
        colors,
      );
      h.sound.playFireworkLaunch();
      h.spawnParticles(lx, ly, lz, '#fef08a', 8);
    }
    if (h.mode === 'survival') {
      consumeSlotItem(h.inventory, h.selectedSlot, 1);
      h.updateHeldViewmodel();
    }
    h.setSwingTimer(0.2);
    h.emitHud(true);
    return;
  }

  // 1d. Oak Boat: Place on water or ground
  if (heldId === BlockId.Boat) {
    h.camera.getWorldDirection(_camDir);
    const eyeY = h.player.y + (h.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
    const hit = raycastVoxel(
      h.player.x,
      eyeY,
      h.player.z,
      _camDir.x,
      _camDir.y,
      _camDir.z,
      6.0,
      h.boundGetBlock,
      true,
    );
    if (hit) {
      const bx = hit.x + 0.5;
      const by = hit.y + (hit.blockId === BlockId.Water ? 0.85 : 1.02);
      const bz = hit.z + 0.5;
      h.spawnBoat(bx, by, bz, h.player.yaw);
      if (h.mode === 'survival') {
        consumeSlotItem(h.inventory, h.selectedSlot, 1);
        h.updateHeldViewmodel();
      }
      h.sound.playWaterSplash(false);
      h.setSwingTimer(0.22);
      h.showToast('Дубовая лодка спущена! ПКМ — сесть.');
      h.emitHud(true);
      return;
    }
  }

  // 1e. Golden Apple: Always edible with Regeneration + Fire Resistance
  if (heldId === BlockId.GoldenApple) {
    h.setHunger(h.maxHunger);
    h.setHp(Math.min(h.maxHp, h.getHp() + 8));
    let effects = upsertStatusEffect(h.getStatusEffects(), 'regeneration', 25);
    effects = upsertStatusEffect(effects, 'fire_resistance', 60);
    h.setStatusEffects(effects);
    if (h.mode === 'survival') {
      consumeSlotItem(h.inventory, h.selectedSlot, 1);
      h.updateHeldViewmodel();
    }
    h.sound.playEat();
    h.setSwingTimer(0.24);
    h.spawnParticles(h.player.x, h.player.y + 1.3, h.player.z, '#facc15', 14);
    h.showToast('Съедено Золотое яблоко! (+8 HP, Регенерация и Огнестойкость)');
    h.emitHud(true);
    return;
  }

  // 2. Interact with functional blocks
  if (h.currentTarget && !h.player.sneaking) {
    const targetId = h.currentTarget.blockId;
    const tx = h.currentTarget.x;
    const ty = h.currentTarget.y;
    const tz = h.currentTarget.z;

    const toggledDoor = toggleDoorBlock(targetId);
    if (toggledDoor !== null) {
      h.world.setBlock(tx, ty, tz, toggledDoor);
      h.sound.playDoorToggle(toggledDoor === BlockId.DoorOpen);
      h.setSwingTimer(0.2);
      h.emitHud(true);
      return;
    }

    if (targetId === BlockId.LeverOff || targetId === BlockId.LeverOn) {
      const nextLever = targetId === BlockId.LeverOff ? BlockId.LeverOn : BlockId.LeverOff;
      const powered = nextLever === BlockId.LeverOn;
      h.world.setBlock(tx, ty, tz, nextLever);
      const rsRes = h.redstone.evaluateRegion(h.world, [{ x: tx, y: ty, z: tz }]);
      h.applyRedstoneResult(rsRes);
      h.sound.playRedstoneClick(powered);
      h.spawnParticles(tx + 0.5, ty + 0.5, tz + 0.5, powered ? '#ef4444' : '#94a3b8', 8);
      h.setSwingTimer(0.2);
      h.showToast(
        rsRes.pistonEvents.length > 0
          ? `Рычаг ${powered ? 'ВКЛ' : 'ВЫКЛ'} · Поршень ${powered ? 'выдвинут' : 'задвинут'}`
          : `Рычаг ${powered ? 'ВКЛ' : 'ВЫКЛ'}`,
      );
      h.emitHud(true);
      return;
    }

    if (targetId === BlockId.StoneButton || targetId === BlockId.StoneButtonPressed) {
      const rsRes = h.redstone.pressButton(h.world, tx, ty, tz, 1.2);
      h.applyRedstoneResult(rsRes);
      h.sound.playRedstoneClick(true);
      h.spawnParticles(tx + 0.5, ty + 0.2, tz + 0.5, '#ef4444', 6);
      h.setSwingTimer(0.18);
      h.emitHud(true);
      return;
    }

    if (targetId === BlockId.Chest) {
      h.openChest(tx, ty, tz);
      return;
    }

    if (targetId === BlockId.EnchantingTable) {
      h.openEnchantingTable(tx, ty, tz);
      return;
    }

    if (targetId === BlockId.CraftingTable) {
      h.unlockAdvancement('benchmarking');
      h.openInventory(true);
      return;
    }
    if (targetId === BlockId.Furnace) {
      h.openFurnace();
      return;
    }
    if (targetId === BlockId.Bed) {
      h.setCustomSpawn({ x: tx + 0.5, y: ty + 1.05, z: tz + 0.5 });
      if (h.sky.isNight() || h.sky.getTimeLabel() === 'Sunset') {
        h.sky.timeOfDay = 0.08;
        h.sky.dayCount++;
        h.sky.setWeather('clear');
        h.setHp(Math.min(h.maxHp, h.getHp() + 6));
        for (let i = h.mobs.mobs.length - 1; i >= 0; i--) {
          if (h.mobs.mobs[i].hostile) {
            h.mobs.damageMob(h.mobs.mobs[i], 999, h.player.x, h.player.z);
          }
        }
        h.sound.playPickup();
        h.unlockAdvancement('sweet_dreams');
        h.showToast('Вы проспали до утра · Точка возрождения установлена!');
      } else {
        h.sound.playPickup();
        h.showToast('Точка возрождения установлена! Спать можно на закате или ночью.');
      }
      h.emitHud(true);
      return;
    }
    if (targetId === BlockId.Anvil) {
      h.openAnvil();
      return;
    }
    if (targetId === BlockId.Beacon) {
      h.openBeacon(tx, ty, tz);
      return;
    }
    if (targetId === BlockId.Campfire) {
      const cookedId = getCampfireCookResult(heldId);
      if (cookedId !== null) {
        if (h.mode === 'survival') {
          consumeSlotItem(h.inventory, h.selectedSlot, 1);
          h.updateHeldViewmodel();
        }
        h.campfireJukebox.enqueueCook(tx, ty, tz, cookedId, 3.0);
        h.sound.playCampfireSizzle();
        h.setSwingTimer(0.2);
        h.spawnParticles(tx + 0.5, ty + 0.55, tz + 0.5, '#fb923c', 10);
        h.showToast(`Жарка на костре: ${tItemName(cookedId)} (3с)...`);
      } else {
        h.showToast('Возьмите сырое мясо или рыбу, чтобы пожарить на костре!');
      }
      h.emitHud(true);
      return;
    }
    if (targetId === BlockId.Jukebox) {
      if (h.campfireJukebox.isJukeboxAt(tx, ty, tz)) {
        const info = getMusicDiscInfo(h.campfireJukebox.activeJukebox!.discId);
        h.stopActiveJukebox(true);
        h.sound.playPickup();
        h.showToast(`Извлечена пластинка: ${info ? info.title : 'Пластинка'}`);
        h.emitHud(true);
        return;
      }
      if (isMusicDisc(heldId)) {
        if (h.campfireJukebox.activeJukebox) {
          h.stopActiveJukebox(true);
        }
        if (h.mode === 'survival') {
          consumeSlotItem(h.inventory, h.selectedSlot, 1);
          h.updateHeldViewmodel();
        }
        h.campfireJukebox.startJukebox(tx, ty, tz, heldId);
        h.sound.startJukeboxTrack(heldId);
        const info = getMusicDiscInfo(heldId);
        h.setSwingTimer(0.22);
        h.unlockAdvancement('music_lover');
        h.spawnParticles(tx + 0.5, ty + 1.15, tz + 0.5, info?.accent ?? '#4ade80', 12);
        h.showToast(`Сейчас играет: ♪ ${info?.title ?? 'Пластинка'}`);
        h.emitHud(true);
        return;
      }
      h.showToast('Возьмите пластинку (Cat, Stal или Pigstep), чтобы включить проигрыватель!');
      h.emitHud(true);
      return;
    }
    if (targetId === BlockId.SmithingTable) {
      h.openSmithing();
      return;
    }
    if (targetId === BlockId.BrewingStand) {
      h.openBrewingStand(tx, ty, tz);
      return;
    }
    if (targetId === BlockId.DungeonAltar) {
      h.awakenCryptAltar(tx, ty, tz);
      return;
    }
    if (targetId === BlockId.RedstoneRepeater) {
      const nextDelay = h.redstone.cycleRepeaterDelay(tx, ty, tz);
      const rsRes = h.redstone.evaluateRegion(h.world, [{ x: tx, y: ty, z: tz }]);
      h.applyRedstoneResult(rsRes);
      h.sound.playRedstoneClick(true);
      h.showToast(`Повторитель: задержка ${nextDelay} тик.`);
      h.emitHud(true);
      return;
    }
    if (targetId === BlockId.NoteBlock) {
      const pitch = h.redstone.cycleNoteBlockPitch(tx, ty, tz);
      h.sound.playNoteBlock(pitch, 'harp');
      h.spawnParticles(tx + 0.5, ty + 1.1, tz + 0.5, '#f472b6', 8);
      h.showToast(`Нотный блок: тон ${pitch}`);
      h.emitHud(true);
      return;
    }
    if (targetId === BlockId.Conduit) {
      const power = computeConduitPower(h.boundGetBlock, tx, ty, tz);
      if (power.active) {
        h.setConduitActive(true);
        h.setStatusEffects(upsertStatusEffect(h.getStatusEffects(), 'conduit_power', 45));
        h.sound.playBeaconActivate();
        h.unlockAdvancement('aquatic_explorer');
        h.showToast(`Морской проводник активен! (Рамка: ${power.frameBlocks} блоков, радиус ${power.range}м)`);
      } else {
        h.showToast(`Окружите проводник водой и призмарином (${power.frameBlocks}/8)`);
      }
      h.emitHud(true);
      return;
    }
    if (targetId === BlockId.TNT) {
      h.igniteTnt(tx, ty, tz);
      return;
    }
  }

  // 3. Drink or Throw Potions (all 9 v4.1 elixirs & splash potions)
  if (heldId !== null) {
    const heldDef = getItemDef(heldId);
    if (heldDef.potionEffect) {
      if (heldDef.potionEffect === 'splash_harming') {
        h.throwSplashPotion('harming');
      } else if (heldDef.potionEffect === 'splash_healing') {
        h.throwSplashPotion('healing');
      } else if (heldDef.potionEffect === 'healing') {
        h.setHp(Math.min(h.maxHp, h.getHp() + 8));
        h.showToast('Выпито Зелье исцеления (+8 HP)');
      } else if (heldDef.potionEffect === 'swiftness') {
        h.setStatusEffects(upsertStatusEffect(h.getStatusEffects(), 'swiftness', 60));
        h.showToast('Эффект Скорости на 60с!');
      } else if (heldDef.potionEffect === 'regeneration') {
        h.setStatusEffects(upsertStatusEffect(h.getStatusEffects(), 'regeneration', 35));
        h.showToast('Эффект Регенерации на 35с!');
      } else if (heldDef.potionEffect === 'fire_resistance') {
        h.setStatusEffects(upsertStatusEffect(h.getStatusEffects(), 'fire_resistance', 90));
        h.showToast('Эффект Огнестойкости на 90с!');
      } else if (heldDef.potionEffect === 'night_vision') {
        h.setStatusEffects(upsertStatusEffect(h.getStatusEffects(), 'night_vision', 120));
        h.showToast('Эффект Ночного зрения на 120с!');
      } else if (heldDef.potionEffect === 'jump_boost') {
        h.setStatusEffects(upsertStatusEffect(h.getStatusEffects(), 'jump_boost', 60));
        h.showToast('Эффект Прыгучести на 60с!');
      } else if (heldDef.potionEffect === 'strength') {
        h.setStatusEffects(upsertStatusEffect(h.getStatusEffects(), 'strength', 60));
        h.showToast('Эффект Силы (+60% урона) на 60с!');
      }
      if (h.mode === 'survival') {
        consumeSlotItem(h.inventory, h.selectedSlot, 1);
        h.updateHeldViewmodel();
      }
      h.onPotionConsumed();
      h.sound.playEat();
      h.setSwingTimer(0.24);
      h.spawnParticles(h.player.x, h.player.y + 1.3, h.player.z, heldDef.particleColor, 10);
      h.emitHud(true);
      return;
    }
  }

  // 4. Cast Fishing Rod into Water
  if (heldId === BlockId.FishingRod) {
    h.camera.getWorldDirection(_camDir);
    const eyeY = h.player.y + (h.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
    const liquidHit = raycastVoxel(
      h.player.x,
      eyeY,
      h.player.z,
      _camDir.x,
      _camDir.y,
      _camDir.z,
      6.5,
      h.boundGetBlock,
      true,
    );
    if (liquidHit && liquidHit.blockId === BlockId.Water) {
      const caught = rollFishingCatch();
      const added = addItemToInventory(h.inventory, caught.id, caught.count);
      if (added < caught.count) {
        h.spawnDrop(caught.id, caught.count - added, h.player.x, h.player.y + 1.1, h.player.z);
      }
      h.wearSelectedSlotDurability(1);
      h.addXp(0.3);
      h.sound.playWaterSplash(true);
      h.spawnParticles(liquidHit.x + 0.5, liquidHit.y + 0.95, liquidHit.z + 0.5, '#60a5fa', 12);
      h.setSwingTimer(0.24);
      h.showToast(`Улов: ${tItemName(caught.id)}!`);
      h.emitHud(true);
    } else {
      h.showToast('Наведитесь на воду, чтобы забросить удочку');
      h.emitHud(true);
    }
    return;
  }

  // 5. Buckets: Scoop Water/Lava or Place Liquid with Obsidian/Cobblestone chemistry
  if (heldId === BlockId.BucketEmpty) {
    h.camera.getWorldDirection(_camDir);
    const eyeY = h.player.y + (h.player.sneaking ? PLAYER_EYE_HEIGHT - 0.22 : PLAYER_EYE_HEIGHT);
    const liquidHit = raycastVoxel(
      h.player.x,
      eyeY,
      h.player.z,
      _camDir.x,
      _camDir.y,
      _camDir.z,
      5.5,
      h.boundGetBlock,
      true,
    );
    if (liquidHit && (liquidHit.blockId === BlockId.Water || liquidHit.blockId === BlockId.Lava)) {
      const scooped = liquidHit.blockId;
      h.world.setBlock(liquidHit.x, liquidHit.y, liquidHit.z, BlockId.Air);
      h.fluids.onBlockChanged(h.world, liquidHit.x, liquidHit.y, liquidHit.z);
      if (scooped === BlockId.Lava) {
        h.markLightAreaDirty(liquidHit.x, liquidHit.z);
      }
      const filledBucket = scooped === BlockId.Lava ? BlockId.LavaBucket : BlockId.WaterBucket;
      if (h.mode === 'survival') {
        if (heldStack && heldStack.count > 1) {
          consumeSlotItem(h.inventory, h.selectedSlot, 1);
          addItemToInventory(h.inventory, filledBucket, 1);
        } else {
          h.inventory[h.selectedSlot] = { id: filledBucket, count: 1 };
        }
        h.updateHeldViewmodel();
      }
      h.sound.playWaterSplash(true);
      h.setSwingTimer(0.22);
      h.showToast(scooped === BlockId.Lava ? 'Набрано ведро лавы!' : 'Набрано ведро воды!');
      h.emitHud(true);
    }
    return;
  }

  if ((heldId === BlockId.WaterBucket || heldId === BlockId.LavaBucket) && h.currentTarget) {
    const px = h.currentTarget.x + h.currentTarget.nx;
    const py = h.currentTarget.y + h.currentTarget.ny;
    const pz = h.currentTarget.z + h.currentTarget.nz;
    if (py >= 1 && py < 63) {
      const liquidId = heldId === BlockId.LavaBucket ? BlockId.Lava : BlockId.Water;
      let reacted: BlockId | null = null;
      for (let i = 0; i < CARDINAL_LIQUID_DIRS.length; i++) {
        const [dx, dy, dz] = CARDINAL_LIQUID_DIRS[i];
        const nid = h.world.getBlock(px + dx, py + dy, pz + dz);
        const rxn = resolveLiquidReaction(liquidId, nid);
        if (rxn !== null) {
          h.world.setBlock(px + dx, py + dy, pz + dz, rxn);
          h.fluids.onBlockChanged(h.world, px + dx, py + dy, pz + dz);
          h.markLightAreaDirty(px + dx, pz + dz);
          reacted = rxn;
        }
      }
      if (reacted !== null) {
        h.spawnParticles(px + 0.5, py + 0.6, pz + 0.5, '#cbd5e1', 16);
        h.sound.playSteamHiss();
        h.unlockAdvancement('hydrodynamics');
        h.showToast(`Реакция жидкостей: получен ${tItemName(reacted)}!`);
      } else {
        h.fluids.placeSource(h.world, px, py, pz, liquidId);
        if (liquidId === BlockId.Lava) {
          h.markLightAreaDirty(px, pz);
        }
        h.sound.playWaterSplash(false);
      }
      if (h.mode === 'survival') {
        h.inventory[h.selectedSlot] = { id: BlockId.BucketEmpty, count: 1 };
        h.updateHeldViewmodel();
      }
      h.setSwingTimer(0.22);
      h.emitHud(true);
    }
    return;
  }

  // 6. Till Grass/Dirt into Farmland with a Hoe
  if (heldId !== null && isHoeItem(heldId) && h.currentTarget) {
    const tx = h.currentTarget.x;
    const ty = h.currentTarget.y;
    const tz = h.currentTarget.z;
    const above = h.world.getBlock(tx, ty + 1, tz);
    if (canTillBlock(h.currentTarget.blockId, above)) {
      h.world.setBlock(tx, ty, tz, BlockId.Farmland);
      h.wearSelectedSlotDurability(1);
      h.sound.playBlockPlace('grass');
      h.spawnParticles(tx + 0.5, ty + 1.0, tz + 0.5, '#6b4528', 8);
      h.setSwingTimer(0.22);
      h.emitHud(true);
      return;
    }
  }

  // 7. Plant Wheat Seeds on Farmland
  if (heldId === BlockId.WheatSeeds && h.currentTarget) {
    const tx = h.currentTarget.x;
    const ty = h.currentTarget.y;
    const tz = h.currentTarget.z;
    if (h.currentTarget.blockId === BlockId.Farmland && h.world.getBlock(tx, ty + 1, tz) === BlockId.Air) {
      h.world.setBlock(tx, ty + 1, tz, BlockId.WheatStage0);
      if (h.mode === 'survival') {
        consumeSlotItem(h.inventory, h.selectedSlot, 1);
        h.updateHeldViewmodel();
      }
      h.sound.playBlockPlace('grass');
      h.spawnParticles(tx + 0.5, ty + 1.15, tz + 0.5, '#86efac', 6);
      h.setSwingTimer(0.2);
      h.emitHud(true);
      return;
    }
  }

  // Shoot Hunter Bow
  if (heldId === BlockId.Bow) {
    h.shootArrow();
    return;
  }

  // Quick-equip held armor piece (preserving enchantments)
  if (heldId !== null) {
    const armorStats = getArmorStats(heldId);
    if (armorStats) {
      const equipped = equipArmorPiece(h.getArmor(), heldId);
      if (equipped) {
        const prevEnchants = h.armorEnchants[equipped.slot];
        h.setArmor(equipped.nextLoadout);
        h.avatar.updateArmor(equipped.nextLoadout);
        h.armorEnchants[equipped.slot] = heldStack?.enchants ? { ...heldStack.enchants } : undefined;
        if (h.mode === 'survival') {
          h.inventory[h.selectedSlot] = equipped.previousId
            ? {
                id: equipped.previousId,
                count: 1,
                enchants: prevEnchants ? { ...prevEnchants } : undefined,
              }
            : null;
          h.updateHeldViewmodel();
        }
        h.setSwingTimer(0.2);
        h.sound.playPickup();
        const toughSuffix = armorStats.toughness > 0 ? `, +${armorStats.toughness} прочн.` : '';
        h.showToast(`Надето: ${tItemName(heldId)} (+${armorStats.defense} защ.${toughSuffix})`);
        h.emitHud(true);
        return;
      }
    }
  }

  // Eat food in Survival mode if hungry
  if (heldId !== null && h.mode === 'survival') {
    const def = getItemDef(heldId);
    if (def.foodRestore && h.getHunger() < h.maxHunger) {
      h.setHunger(Math.min(h.maxHunger, h.getHunger() + def.foodRestore));
      h.setHp(Math.min(h.maxHp, h.getHp() + (def.foodRestore >= 6 ? 4 : 2)));
      consumeSlotItem(h.inventory, h.selectedSlot, 1);
      h.sound.playEat();
      h.setSwingTimer(0.24);
      h.updateHeldViewmodel();
      h.emitHud(true);
      return;
    }
  }

  // Place block on adjacent face
  if (!h.currentTarget || heldId === null) return;
  const def = getItemDef(heldId);
  if (!def.isBlock) return;

  const px = h.currentTarget.x + h.currentTarget.nx;
  const py = h.currentTarget.y + h.currentTarget.ny;
  const pz = h.currentTarget.z + h.currentTarget.nz;

  if (py < 1 || py >= 63) return;
  if (def.solid && blockIntersectsPlayer(px, py, pz, h.player.x, h.player.y, h.player.z)) {
    return;
  }

  if (h.world.setBlock(px, py, pz, heldId)) {
    if (!h.remoteBlockApplying) {
      h.multiplayer?.sendBlockDelta(h.dimension, px, py, pz, heldId);
    }
    if (isPistonBlock(heldId)) {
      h.camera.getWorldDirection(_camDir);
      h.redstone.registerPiston(px, py, pz, facingFromLook(_camDir.x, _camDir.y, _camDir.z));
    } else if (heldId === BlockId.RedstoneRepeater) {
      h.camera.getWorldDirection(_camDir);
      h.redstone.registerRepeater(px, py, pz, facingFromLook(_camDir.x, 0, _camDir.z));
    } else if (heldId === BlockId.RedstoneObserver) {
      h.camera.getWorldDirection(_camDir);
      h.redstone.registerObserver(px, py, pz, facingFromLook(_camDir.x, _camDir.y, _camDir.z));
      h.unlockAdvancement('redstone_master');
    } else if (heldId === BlockId.Hopper || heldId === BlockId.Dispenser || heldId === BlockId.NoteBlock) {
      h.unlockAdvancement('redstone_master');
    }
    if (getBlockEmission(heldId) > 0) {
      h.markLightAreaDirty(px, pz);
    }
    if (heldId === BlockId.Beacon) {
      h.syncBeaconAt(px, py, pz);
    } else {
      h.refreshBeaconsNear(px, py, pz);
    }
    if (heldId === BlockId.WitherSkeletonSkull) {
      h.checkWitherSummonAt(px, py, pz);
    }
    h.fluids.onBlockChanged(h.world, px, py, pz);
    const rsPlaced = h.redstone.evaluateRegion(h.world, [{ x: px, y: py, z: pz }]);
    h.applyRedstoneResult(rsPlaced);
    const obsPlaced = h.redstone.notifyBlockChanged(h.world, px, py, pz);
    h.applyRedstoneResult(obsPlaced);
    h.triggerAcousticVibration(px + 0.5, py + 0.5, pz + 0.5, 'place');
    if (h.incrementBlocksPlaced() >= 10) {
      h.unlockAdvancement('master_builder');
    }
    h.setSwingTimer(0.2);
    const placeListener = {
      x: h.player.x,
      y: h.player.y + PLAYER_EYE_HEIGHT,
      z: h.player.z,
      yaw: h.player.yaw,
    };
    h.sound.playSpatial(
      placeListener,
      { x: px + 0.5, y: py + 0.5, z: pz + 0.5 },
      16,
      () => {
        if (heldId === BlockId.AmethystBlock || heldId === BlockId.AmethystCluster) {
          h.sound.playAmethystChime();
        } else {
          h.sound.playBlockPlace(def.sound);
        }
      },
      h.boundGetBlock,
    );
    h.particleSystem.emitBlockPlace(px, py, pz, heldId);
    if (isGravityBlock(heldId)) {
      h.settleGravityAt(px, py, pz);
    }
    if (h.mode === 'survival') {
      consumeSlotItem(h.inventory, h.selectedSlot, 1);
      h.updateHeldViewmodel();
    }
    h.emitHud(true);
  }
}
