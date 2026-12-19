import { BlockId } from './blocks';

export type AdvancementId =
  | 'getting_wood'
  | 'stone_age'
  | 'benchmarking'
  | 'hot_topic'
  | 'treasure_hunter'
  | 'monster_hunter'
  | 'sweet_dreams'
  | 'diamonds'
  | 'demolitionist'
  | 'master_builder'
  | 'enter_nether'
  | 'villager_trader'
  | 'nether_slayer'
  | 'beaconator'
  | 'iron_rails'
  | 'saddle_up'
  | 'music_lover'
  | 'dungeon_raider'
  | 'redstone_engineer'
  | 'hydrodynamics'
  | 'enter_end'
  | 'free_the_end'
  | 'sky_is_the_limit'
  | 'deep_dark'
  | 'aquatic_explorer'
  | 'netherite_age'
  | 'redstone_master'
  | 'hero_of_the_village'
  | 'post_mortem';

export interface AdvancementDef {
  id: AdvancementId;
  title: string;
  description: string;
  icon: BlockId;
  xpReward: number;
}

export const ADVANCEMENTS: Record<AdvancementId, AdvancementDef> = {
  getting_wood: {
    id: 'getting_wood',
    title: 'Нарубить дров',
    description: 'Добудьте первое бревно дуба, берёзы или ели',
    icon: BlockId.OakLog,
    xpReward: 0.25,
  },
  stone_age: {
    id: 'stone_age',
    title: 'Каменный век',
    description: 'Добудьте камень или подземную руду',
    icon: BlockId.Cobblestone,
    xpReward: 0.3,
  },
  benchmarking: {
    id: 'benchmarking',
    title: 'Мастерская',
    description: 'Воспользуйтесь верстаком 3×3',
    icon: BlockId.CraftingTable,
    xpReward: 0.25,
  },
  hot_topic: {
    id: 'hot_topic',
    title: 'Горячая штучка',
    description: 'Переплавьте ресурсы в печи',
    icon: BlockId.Furnace,
    xpReward: 0.35,
  },
  treasure_hunter: {
    id: 'treasure_hunter',
    title: 'Охотник за сокровищами',
    description: 'Откройте спрятанный сундук с лутом',
    icon: BlockId.Chest,
    xpReward: 0.4,
  },
  monster_hunter: {
    id: 'monster_hunter',
    title: 'Охотник на монстров',
    description: 'Победите враждебного моба',
    icon: BlockId.IronSword,
    xpReward: 0.45,
  },
  sweet_dreams: {
    id: 'sweet_dreams',
    title: 'Сладких снов',
    description: 'Поспите в кровати и установите точку возрождения',
    icon: BlockId.Bed,
    xpReward: 0.3,
  },
  diamonds: {
    id: 'diamonds',
    title: 'Алмазы!',
    description: 'Найдите сияющий алмаз',
    icon: BlockId.Diamond,
    xpReward: 0.65,
  },
  demolitionist: {
    id: 'demolitionist',
    title: 'Подрывник',
    description: 'Подожгите блок динамита (ТНТ)',
    icon: BlockId.TNT,
    xpReward: 0.35,
  },
  master_builder: {
    id: 'master_builder',
    title: 'Архитектор',
    description: 'Поставьте 10 блоков в мире',
    icon: BlockId.Bricks,
    xpReward: 0.4,
  },
  enter_nether: {
    id: 'enter_nether',
    title: 'Нам нужно глубже',
    description: 'Активируйте и войдите в Портал Нижнего мира',
    icon: BlockId.Obsidian,
    xpReward: 0.8,
  },
  villager_trader: {
    id: 'villager_trader',
    title: 'Отличная сделка!',
    description: 'Совершите обмен с деревенским торговцем',
    icon: BlockId.Emerald,
    xpReward: 0.45,
  },
  nether_slayer: {
    id: 'nether_slayer',
    title: 'Покоритель Незера',
    description: 'Победите Стража Нижнего мира',
    icon: BlockId.NetherStar,
    xpReward: 1.5,
  },
  beaconator: {
    id: 'beaconator',
    title: 'Маяковский',
    description: 'Активируйте луч и ауру Маяка',
    icon: BlockId.Beacon,
    xpReward: 1.0,
  },
  iron_rails: {
    id: 'iron_rails',
    title: 'По рельсам',
    description: 'Прокатитесь на вагонетке по железной дороге',
    icon: BlockId.Minecart,
    xpReward: 0.45,
  },
  saddle_up: {
    id: 'saddle_up',
    title: 'Дикий наездник',
    description: 'Приручите и оседлайте лошадь',
    icon: BlockId.Saddle,
    xpReward: 0.45,
  },
  music_lover: {
    id: 'music_lover',
    title: 'Меломан',
    description: 'Включите пластинку в проигрывателе',
    icon: BlockId.Jukebox,
    xpReward: 0.4,
  },
  dungeon_raider: {
    id: 'dungeon_raider',
    title: 'Расхититель гробниц',
    description: 'Найдите клад в Пирамиде или заброшенной шахте',
    icon: BlockId.ChiseledSandstone,
    xpReward: 0.6,
  },
  redstone_engineer: {
    id: 'redstone_engineer',
    title: 'Инженер редстоуна',
    description: 'Приведите в действие поршень или редстоун-схему',
    icon: BlockId.Piston,
    xpReward: 0.55,
  },
  hydrodynamics: {
    id: 'hydrodynamics',
    title: 'Генератор булыжника',
    description: 'Соедините воду и лаву для создания булыжника или обсидиана',
    icon: BlockId.WaterBucket,
    xpReward: 0.45,
  },
  enter_end: {
    id: 'enter_end',
    title: 'Конец?',
    description: 'Активируйте Портал Энда и отправьтесь в Край',
    icon: BlockId.EndPortalFrame,
    xpReward: 0.85,
  },
  free_the_end: {
    id: 'free_the_end',
    title: 'Освободить Край',
    description: 'Разрушьте Кристаллы Края и победите Дракона Края',
    icon: BlockId.DragonEgg,
    xpReward: 2.5,
  },
  sky_is_the_limit: {
    id: 'sky_is_the_limit',
    title: 'Небо — не предел',
    description: 'Парите на Элитрах с ускорением от фейерверка',
    icon: BlockId.Elytra,
    xpReward: 0.8,
  },
  deep_dark: {
    id: 'deep_dark',
    title: 'Глубинная тьма',
    description: 'Спуститесь в Древний город и услышьте зов Вардена',
    icon: BlockId.SculkSensor,
    xpReward: 1.2,
  },
  aquatic_explorer: {
    id: 'aquatic_explorer',
    title: 'Владыка морей',
    description: 'Активируйте Морской источник или метните Трезубец',
    icon: BlockId.Trident,
    xpReward: 1.0,
  },
  netherite_age: {
    id: 'netherite_age',
    title: 'Облик Незерита',
    description: 'Улучшите алмазное снаряжение на Столе кузнеца',
    icon: BlockId.NetheriteIngot,
    xpReward: 1.5,
  },
  redstone_master: {
    id: 'redstone_master',
    title: 'Архитектор автоферм',
    description: 'Постройте механизм с Повторителем, Наблюдателем или Воронкой',
    icon: BlockId.RedstoneRepeater,
    xpReward: 0.8,
  },
  hero_of_the_village: {
    id: 'hero_of_the_village',
    title: 'Герой деревни',
    description: 'Отразите набег разбойников и защитите жителей',
    icon: BlockId.OminousBanner,
    xpReward: 1.8,
  },
  post_mortem: {
    id: 'post_mortem',
    title: 'Обмануть смерть',
    description: 'Используйте Тотем бессмертия, чтобы выжить после смертельного удара',
    icon: BlockId.TotemOfUndying,
    xpReward: 1.2,
  },
};

export const TOTAL_ADVANCEMENTS = Object.keys(ADVANCEMENTS).length;

/**
 * Unlocks an advancement once (idempotent). Returns the AdvancementDef when newly earned,
 * or null if already unlocked.
 */
export function tryUnlockAdvancement(
  unlocked: Set<AdvancementId>,
  id: AdvancementId,
): AdvancementDef | null {
  if (unlocked.has(id)) return null;
  unlocked.add(id);
  return ADVANCEMENTS[id];
}

export function isInteractiveBlock(blockId: BlockId): boolean {
  return (
    blockId === BlockId.Chest ||
    blockId === BlockId.Furnace ||
    blockId === BlockId.CraftingTable ||
    blockId === BlockId.SmithingTable ||
    blockId === BlockId.EnchantingTable ||
    blockId === BlockId.Anvil ||
    blockId === BlockId.Beacon ||
    blockId === BlockId.Conduit ||
    blockId === BlockId.Campfire ||
    blockId === BlockId.Jukebox ||
    blockId === BlockId.NoteBlock ||
    blockId === BlockId.RedstoneRepeater ||
    blockId === BlockId.Hopper ||
    blockId === BlockId.Dispenser ||
    blockId === BlockId.Bed ||
    blockId === BlockId.DoorClosed ||
    blockId === BlockId.DoorOpen ||
    blockId === BlockId.LeverOff ||
    blockId === BlockId.LeverOn ||
    blockId === BlockId.StoneButton ||
    blockId === BlockId.StoneButtonPressed ||
    blockId === BlockId.TNT ||
    blockId === BlockId.EndPortalFrame ||
    blockId === BlockId.DragonEgg ||
    blockId === BlockId.BrewingStand ||
    blockId === BlockId.DungeonAltar
  );
}

/**
 * Returns a concise contextual action label for interactive blocks under the crosshair.
 */
export function getBlockInteractionHint(
  blockId: BlockId,
  isNightOrSunset: boolean,
  alreadyLooted = false,
): string | null {
  switch (blockId) {
    case BlockId.Chest:
      return alreadyLooted ? 'ПКМ: Открыть сундук (Пусто)' : 'ПКМ: Открыть сундук с лутом';
    case BlockId.Furnace:
      return 'ПКМ: Переплавить в печи';
    case BlockId.CraftingTable:
      return 'ПКМ: Открыть верстак 3×3';
    case BlockId.SmithingTable:
      return 'ПКМ: Стол кузнеца (улучшение в Незерит)';
    case BlockId.EnchantingTable:
      return 'ПКМ: Зачаровать снаряжение (XP)';
    case BlockId.Anvil:
      return 'ПКМ: Починить, объединить и переименовать';
    case BlockId.Beacon:
      return 'ПКМ: Настроить ауру Маяка';
    case BlockId.BrewingStand:
      return 'ПКМ: Открыть Варочную стойку (Алхимия)';
    case BlockId.DungeonAltar:
      return 'ПКМ: Пробудить Иссушителя (Босс)';
    case BlockId.Conduit:
      return 'ПКМ: Проверить силу Морского источника';
    case BlockId.Campfire:
      return 'ПКМ с сырой едой: Пожарить на углях';
    case BlockId.Jukebox:
      return 'ПКМ с пластинкой: Воспроизвести музыку';
    case BlockId.NoteBlock:
      return 'ПКМ: Изменить ноту (активируется редстоуном)';
    case BlockId.RedstoneRepeater:
      return 'ПКМ: Изменить задержку (1–4 тика)';
    case BlockId.Hopper:
      return 'Воронка: автоматически собирает лут в сундук/печь';
    case BlockId.Dispenser:
      return 'Раздатчик: стреляет стрелами и фейерверками от редстоуна';
    case BlockId.Bed:
      return isNightOrSunset ? 'ПКМ: Поспать и задать спавн' : 'ПКМ: Задать точку спавна';
    case BlockId.DoorClosed:
      return 'ПКМ: Открыть дверь';
    case BlockId.DoorOpen:
      return 'ПКМ: Закрыть дверь';
    case BlockId.LeverOff:
      return 'ПКМ: Включить рычаг';
    case BlockId.LeverOn:
      return 'ПКМ: Выключить рычаг';
    case BlockId.StoneButton:
    case BlockId.StoneButtonPressed:
      return 'ПКМ: Нажать кнопку (импульс редстоуна)';
    case BlockId.PressurePlate:
    case BlockId.PressurePlatePressed:
      return 'Наступите: подать сигнал редстоуна';
    case BlockId.SculkSensor:
      return 'Скалк-сенсор: реагирует на шаги и звуки';
    case BlockId.RedstoneObserver:
      return 'Наблюдатель: импульс при смене блока спереди';
    case BlockId.SlimeBlock:
      return 'Блок слизи: высокий отскок без урона от падения';
    case BlockId.Piston:
    case BlockId.StickyPiston:
      return 'Подайте редстоун: толкает / тянет блоки';
    case BlockId.TNT:
      return 'ПКМ: Поджечь динамит';
    case BlockId.NetherPortal:
      return 'Войдите: переход в Нижний мир';
    case BlockId.EndPortalFrame:
      return 'ПКМ с Оком Края: вставить Око в рамку портала';
    case BlockId.EndPortalFrameEye:
      return 'Рамка портала Энда (Око установлено)';
    case BlockId.EndPortal:
      return 'Войдите: переход в измерение Энда';
    case BlockId.DragonEgg:
      return 'ПКМ / Сломать: забрать трофейное Яйцо дракона';
    case BlockId.Rail:
    case BlockId.PoweredRail:
      return 'ПКМ с вагонеткой: поставить на рельсы';
    default:
      return null;
  }
}

/**
 * Computes initial throw velocity for a dropped item tossed forward from the player's camera direction.
 */
export function computeDropThrowVelocity(
  dirX: number,
  dirY: number,
  dirZ: number,
): { vx: number; vy: number; vz: number } {
  const len = Math.hypot(dirX, dirY, dirZ) || 1;
  const nx = dirX / len;
  const ny = dirY / len;
  const nz = dirZ / len;
  const speed = 5.4;
  return {
    vx: nx * speed,
    vy: Math.max(1.8, ny * speed + 2.2),
    vz: nz * speed,
  };
}
