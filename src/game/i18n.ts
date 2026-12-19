import { BlockId, getItemDef } from './blocks';
import type { BeaconEffectId } from './beacon';
import type { DimensionId } from './dimensions';
import type { EnchantmentId, StatusEffectId } from './enchanting';
import type { BiomeType } from './world';

/**
 * Complete Russian localization layer for Minecraft — 3D Voxel Sandbox.
 * Covers every block, item, biome, dimension, mob, weather, time of day,
 * status effect, enchantment, and UI string.
 */

export const RU_ITEM_NAMES: Partial<Record<BlockId, string>> = {
  [BlockId.Air]: 'Воздух',
  [BlockId.Grass]: 'Дёрн',
  [BlockId.Dirt]: 'Земля',
  [BlockId.Stone]: 'Камень',
  [BlockId.Cobblestone]: 'Булыжник',
  [BlockId.OakLog]: 'Дубовое бревно',
  [BlockId.OakLeaves]: 'Листья дуба',
  [BlockId.OakPlanks]: 'Дубовые доски',
  [BlockId.Sand]: 'Песок',
  [BlockId.Water]: 'Вода',
  [BlockId.Bedrock]: 'Бедрок',
  [BlockId.CoalOre]: 'Угольная руда',
  [BlockId.IronOre]: 'Железная руда',
  [BlockId.GoldOre]: 'Золотая руда',
  [BlockId.DiamondOre]: 'Алмазная руда',
  [BlockId.Glass]: 'Стекло',
  [BlockId.Bricks]: 'Кирпичи',
  [BlockId.CraftingTable]: 'Верстак',
  [BlockId.Furnace]: 'Печь',
  [BlockId.Snow]: 'Снежный блок',
  [BlockId.Ice]: 'Лёд',
  [BlockId.BirchLog]: 'Берёзовое бревно',
  [BlockId.BirchLeaves]: 'Листья берёзы',
  [BlockId.Cactus]: 'Кактус',
  [BlockId.TallGrass]: 'Высокая трава',
  [BlockId.FlowerRed]: 'Мак',
  [BlockId.FlowerYellow]: 'Одуванчик',
  [BlockId.Bookshelf]: 'Книжная полка',
  [BlockId.TNT]: 'Динамит (TNT)',
  [BlockId.Glowstone]: 'Светокамень',
  [BlockId.Obsidian]: 'Обсидиан',
  [BlockId.Sandstone]: 'Песчаник',
  [BlockId.Torch]: 'Факел',
  [BlockId.Gravel]: 'Гравий',
  [BlockId.WoolWhite]: 'Белая шерсть',
  [BlockId.WoolRed]: 'Красная шерсть',
  [BlockId.WoolBlue]: 'Синяя шерсть',
  [BlockId.Bed]: 'Красная кровать',
  [BlockId.Chest]: 'Сундук',
  [BlockId.DoorClosed]: 'Дубовая дверь',
  [BlockId.DoorOpen]: 'Дубовая дверь',
  [BlockId.Farmland]: 'Пашня',
  [BlockId.WheatStage0]: 'Ростки пшеницы',
  [BlockId.WheatStage1]: 'Пшеница',
  [BlockId.WheatStage2]: 'Спелая пшеница',
  [BlockId.Lava]: 'Лава',
  [BlockId.OakSlab]: 'Дубовая плита',
  [BlockId.CobbleSlab]: 'Булыжная плита',
  [BlockId.OakStairs]: 'Дубовые ступеньки',
  [BlockId.CobbleStairs]: 'Булыжные ступеньки',
  [BlockId.OakFence]: 'Дубовый забор',
  [BlockId.Ladder]: 'Лестница',
  [BlockId.RedstoneLampOff]: 'Редстоун-лампа',
  [BlockId.RedstoneLampOn]: 'Редстоун-лампа (вкл.)',
  [BlockId.EnchantingTable]: 'Стол зачарований',
  [BlockId.LeverOff]: 'Рычаг',
  [BlockId.LeverOn]: 'Рычаг (вкл.)',
  [BlockId.Netherrack]: 'Незерак',
  [BlockId.SoulSand]: 'Песок душ',
  [BlockId.NetherBricks]: 'Незерские кирпичи',
  [BlockId.QuartzOre]: 'Кварцевая руда',
  [BlockId.NetherPortal]: 'Портал в Незер',
  [BlockId.EmeraldOre]: 'Изумрудная руда',
  [BlockId.SpruceLog]: 'Еловое бревно',
  [BlockId.SpruceLeaves]: 'Хвоя ели',
  [BlockId.Lantern]: 'Фонарь',
  [BlockId.HayBale]: 'Сноп сена',
  [BlockId.MossyCobble]: 'Замшелый булыжник',
  [BlockId.EmeraldBlock]: 'Изумрудный блок',
  [BlockId.IronBlock]: 'Железный блок',
  [BlockId.GoldBlock]: 'Золотой блок',
  [BlockId.DiamondBlock]: 'Алмазный блок',
  [BlockId.Beacon]: 'Маяк',
  [BlockId.Campfire]: 'Костёр',
  [BlockId.Anvil]: 'Наковальня',
  [BlockId.Rail]: 'Рельсы',
  [BlockId.PoweredRail]: 'Энергорельсы',
  [BlockId.Jukebox]: 'Проигрыватель',
  [BlockId.Cobweb]: 'Паутина',
  [BlockId.MossBlock]: 'Блок мха',
  [BlockId.GlowVines]: 'Светящиеся лианы',
  [BlockId.ChiseledSandstone]: 'Резной песчаник',
  [BlockId.PressurePlate]: 'Нажимная плита',
  [BlockId.RedstoneOre]: 'Редстоуновая руда',
  [BlockId.RedstoneDust]: 'Редстоун-пыль',
  [BlockId.StoneButton]: 'Каменная кнопка',
  [BlockId.StoneButtonPressed]: 'Каменная кнопка',
  [BlockId.PressurePlatePressed]: 'Нажимная плита',
  [BlockId.Piston]: 'Поршень',
  [BlockId.StickyPiston]: 'Липкий поршень',
  [BlockId.PistonHead]: 'Головка поршня',
  [BlockId.RedstoneTorch]: 'Редстоун-факел',
  [BlockId.EndStone]: 'Эндерняк',
  [BlockId.EndPortalFrame]: 'Рамка портала Энда',
  [BlockId.EndPortalFrameEye]: 'Рамка портала (Око)',
  [BlockId.EndPortal]: 'Портал Энда',
  [BlockId.DragonEgg]: 'Яйцо Дракона',
  [BlockId.PurpurBlock]: 'Пурпурный блок',

  // New Blocks (Expansions 1-5)
  [BlockId.Deepslate]: 'Глубинный сланец',
  [BlockId.AmethystBlock]: 'Блок аметиста',
  [BlockId.AmethystCluster]: 'Кристалл аметиста',
  [BlockId.SculkBlock]: 'Скалк',
  [BlockId.SculkSensor]: 'Скалк-сенсор',
  [BlockId.GlowBerries]: 'Светящиеся ягоды',
  [BlockId.Prismarine]: 'Призмарин',
  [BlockId.SeaLantern]: 'Морской фонарь',
  [BlockId.CoralRed]: 'Красный коралл',
  [BlockId.CoralBlue]: 'Синий коралл',
  [BlockId.Kelp]: 'Ламинария',
  [BlockId.Conduit]: 'Морской проводник',
  [BlockId.AncientDebris]: 'Древние обломки',
  [BlockId.Blackstone]: 'Чернит',
  [BlockId.GildedBlackstone]: 'Золочёный чернит',
  [BlockId.SmithingTable]: 'Стол кузнеца',
  [BlockId.NetheriteBlock]: 'Незеритовый блок',
  [BlockId.RedstoneRepeater]: 'Повторитель',
  [BlockId.RedstoneObserver]: 'Наблюдатель',
  [BlockId.Hopper]: 'Воронка',
  [BlockId.Dispenser]: 'Раздатчик',
  [BlockId.NoteBlock]: 'Нотный блок',
  [BlockId.SlimeBlock]: 'Блок слизи',

  // Items
  [BlockId.Stick]: 'Палка',
  [BlockId.Coal]: 'Уголь',
  [BlockId.IronIngot]: 'Железный слиток',
  [BlockId.GoldIngot]: 'Золотой слиток',
  [BlockId.Diamond]: 'Алмаз',
  [BlockId.Apple]: 'Яблоко',
  [BlockId.RawPorkchop]: 'Сырая свинина',
  [BlockId.CookedPorkchop]: 'Жареная свинина',
  [BlockId.Arrow]: 'Стрела',
  [BlockId.WoodPickaxe]: 'Деревянная кирка',
  [BlockId.StonePickaxe]: 'Каменная кирка',
  [BlockId.IronPickaxe]: 'Железная кирка',
  [BlockId.DiamondPickaxe]: 'Алмазная кирка',
  [BlockId.WoodAxe]: 'Деревянный топор',
  [BlockId.StoneAxe]: 'Каменный топор',
  [BlockId.WoodShovel]: 'Деревянная лопата',
  [BlockId.StoneShovel]: 'Каменная лопата',
  [BlockId.WoodSword]: 'Деревянный меч',
  [BlockId.StoneSword]: 'Каменный меч',
  [BlockId.IronSword]: 'Железный меч',
  [BlockId.DiamondSword]: 'Алмазный меч',
  [BlockId.Bow]: 'Лук',
  [BlockId.LeatherHelmet]: 'Кожаный шлем',
  [BlockId.LeatherChestplate]: 'Кожаная кираса',
  [BlockId.LeatherLeggings]: 'Кожаные поножи',
  [BlockId.LeatherBoots]: 'Кожаные ботинки',
  [BlockId.IronHelmet]: 'Железный шлем',
  [BlockId.IronChestplate]: 'Железная кираса',
  [BlockId.IronLeggings]: 'Железные поножи',
  [BlockId.IronBoots]: 'Железные ботинки',
  [BlockId.GoldHelmet]: 'Золотой шлем',
  [BlockId.GoldChestplate]: 'Золотая кираса',
  [BlockId.GoldLeggings]: 'Золотые поножи',
  [BlockId.GoldBoots]: 'Золотые ботинки',
  [BlockId.DiamondHelmet]: 'Алмазный шлем',
  [BlockId.DiamondChestplate]: 'Алмазная кираса',
  [BlockId.DiamondLeggings]: 'Алмазные поножи',
  [BlockId.DiamondBoots]: 'Алмазные ботинки',
  [BlockId.Leather]: 'Кожа',
  [BlockId.RawBeef]: 'Сырая говядина',
  [BlockId.RottenFlesh]: 'Гнилая плоть',
  [BlockId.Bone]: 'Кость',
  [BlockId.Gunpowder]: 'Порох',
  [BlockId.CookedBeef]: 'Стейк',
  [BlockId.WoodHoe]: 'Деревянная мотыга',
  [BlockId.StoneHoe]: 'Каменная мотыга',
  [BlockId.IronHoe]: 'Железная мотыга',
  [BlockId.IronAxe]: 'Железный топор',
  [BlockId.IronShovel]: 'Железная лопата',
  [BlockId.DiamondAxe]: 'Алмазный топор',
  [BlockId.DiamondShovel]: 'Алмазная лопата',
  [BlockId.Shield]: 'Щит',
  [BlockId.FishingRod]: 'Удочка',
  [BlockId.WheatSeeds]: 'Семена пшеницы',
  [BlockId.Wheat]: 'Пшеница',
  [BlockId.Bread]: 'Хлеб',
  [BlockId.RawFish]: 'Сырая рыба',
  [BlockId.CookedFish]: 'Жареная рыба',
  [BlockId.RawChicken]: 'Сырая курятина',
  [BlockId.CookedChicken]: 'Жареная курятина',
  [BlockId.Feather]: 'Перо',
  [BlockId.SpiderString]: 'Нить',
  [BlockId.BucketEmpty]: 'Ведро',
  [BlockId.WaterBucket]: 'Ведро воды',
  [BlockId.LavaBucket]: 'Ведро лавы',
  [BlockId.PotionHealing]: 'Зелье лечения',
  [BlockId.PotionSwiftness]: 'Зелье стремительности',
  [BlockId.PotionRegen]: 'Зелье регенерации',
  [BlockId.PotionFireRes]: 'Зелье огнестойкости',
  [BlockId.Emerald]: 'Изумруд',
  [BlockId.Quartz]: 'Незер-кварц',
  [BlockId.FlintAndSteel]: 'Огниво',
  [BlockId.EnderPearl]: 'Жемчуг Края',
  [BlockId.GoldenApple]: 'Золотое яблоко',
  [BlockId.BlazeRod]: 'Огненный стержень',
  [BlockId.Boat]: 'Дубовая лодка',
  [BlockId.NetherStar]: 'Звезда Незера',
  [BlockId.Minecart]: 'Вагонетка',
  [BlockId.Spyglass]: 'Подзорная труба',
  [BlockId.Saddle]: 'Седло',
  [BlockId.DiscCat]: 'Пластинка «Cat»',
  [BlockId.DiscStal]: 'Пластинка «Stal»',
  [BlockId.DiscPigstep]: 'Пластинка «Pigstep»',
  [BlockId.Slimeball]: 'Сгусток слизи',
  [BlockId.EyeOfEnder]: 'Око Края',
  [BlockId.Elytra]: 'Элитры',
  [BlockId.FireworkRocket]: 'Фейерверк',

  // New Items (Expansions 1-5)
  [BlockId.AmethystShard]: 'Осколок аметиста',
  [BlockId.Trident]: 'Трезубец',
  [BlockId.HeartOfTheSea]: 'Сердце моря',
  [BlockId.NetheriteScrap]: 'Незеритовый лом',
  [BlockId.NetheriteIngot]: 'Незеритовый слиток',
  [BlockId.NetheritePickaxe]: 'Незеритовая кирка',
  [BlockId.NetheriteSword]: 'Незеритовый меч',
  [BlockId.NetheriteAxe]: 'Незеритовый топор',
  [BlockId.NetheriteShovel]: 'Незеритовая лопата',
  [BlockId.NetheriteHelmet]: 'Незеритовый шлем',
  [BlockId.NetheriteChestplate]: 'Незеритовая кираса',
  [BlockId.NetheriteLeggings]: 'Незеритовые поножи',
  [BlockId.NetheriteBoots]: 'Незеритовые ботинки',
  [BlockId.Crossbow]: 'Арбалет',
  [BlockId.TotemOfUndying]: 'Тотем бессмертия',
  [BlockId.OminousBanner]: 'Зловещее знамя',
  [BlockId.SculkEchoShard]: 'Осколок эха',
  [BlockId.BrewingStand]: 'Варочная стойка',
  [BlockId.WitherSkeletonSkull]: 'Череп визер-скелета',
  [BlockId.BlazePowder]: 'Огненный порошок',
  [BlockId.WaterBottle]: 'Пузырёк воды',
  [BlockId.PotionNightVision]: 'Зелье ночного зрения',
  [BlockId.PotionJumpBoost]: 'Зелье прыгучести',
  [BlockId.PotionStrength]: 'Зелье силы',
  [BlockId.SplashPotionHarming]: 'Взрывное зелье урона',
  [BlockId.SplashPotionHealing]: 'Взрывное зелье лечения',
  [BlockId.DungeonAltar]: 'Алтарь склепа',
};

export const RU_BIOMES: Record<BiomeType, string> = {
  Plains: 'Равнина',
  'Oak Forest': 'Дубовый лес',
  'Birch Forest': 'Берёзовый лес',
  Taiga: 'Тайга',
  Swamp: 'Болото',
  Desert: 'Пустыня',
  'Snowy Peaks': 'Снежные пики',
  'Nether Wastes': 'Пустоши Незера',
  'Soul Valley': 'Долина душ',
  'Nether Fortress': 'Крепость Незера',
  'The End': 'Край (Энд)',
};

export const RU_DIMENSIONS: Record<DimensionId, string> = {
  overworld: 'Обычный мир',
  nether: 'Незер',
  end: 'Энд',
};

export const RU_TIME_LABELS: Record<'Dawn' | 'Day' | 'Sunset' | 'Night', string> = {
  Dawn: 'Рассвет',
  Day: 'День',
  Sunset: 'Закат',
  Night: 'Ночь',
};

export const RU_WEATHER: Record<'clear' | 'rain' | 'snow', string> = {
  clear: 'Ясно',
  rain: 'Дождь',
  snow: 'Снег',
};

export const RU_EFFECTS: Record<StatusEffectId, string> = {
  swiftness: 'Скорость',
  regeneration: 'Регенерация',
  fire_resistance: 'Огнестойкость',
  night_vision: 'Ночное зрение',
  jump_boost: 'Прыгучесть',
  conduit_power: 'Сила источника',
  hero_of_village: 'Герой деревни',
  darkness: 'Тьма Хранителя',
  strength: 'Сила',
  wither: 'Иссушение',
};

export const RU_BEACON_EFFECTS: Record<BeaconEffectId, string> = {
  speed: 'Скорость',
  haste: 'Спешка',
  jump_boost: 'Прыгучесть',
  regeneration: 'Регенерация',
};

export const RU_ENCHANTS: Record<EnchantmentId, string> = {
  efficiency: 'Эффективность',
  sharpness: 'Острота',
  unbreaking: 'Прочность',
  protection: 'Защита',
  fortune: 'Удача',
};

export const RU_MOB_NAMES: Record<string, string> = {
  pig: 'Свинья',
  sheep: 'Овца',
  cow: 'Корова',
  chicken: 'Курица',
  wolf: 'Волк',
  horse: 'Лошадь',
  villager: 'Житель',
  zombie: 'Зомби',
  skeleton: 'Скелет',
  creeper: 'Крипер',
  spider: 'Паук',
  blaze: 'Ифрит',
  wither_boss: 'Иссушитель (Wither)',
  enderman: 'Эндермен',
  warden: 'Хранитель (Warden)',
  dolphin: 'Дельфин',
  guardian: 'Древний Страж',
  piglin: 'Пиглин',
  pillager: 'Разбойник',
  evoker: 'Заклинатель',
  ravager: 'Разоритель',
  ender_dragon: 'Дракон Края',
};

export const RU_CARDINAL: Record<string, string> = {
  N: 'С',
  NE: 'СВ',
  E: 'В',
  SE: 'ЮВ',
  S: 'Ю',
  SW: 'ЮЗ',
  W: 'З',
  NW: 'СЗ',
};

export function tItemName(id: BlockId): string {
  return RU_ITEM_NAMES[id] ?? getItemDef(id).name;
}

export function tBiome(biome: BiomeType): string {
  return RU_BIOMES[biome] ?? biome;
}

export function tDimension(dim: DimensionId): string {
  return RU_DIMENSIONS[dim] ?? dim;
}

export function tTime(label: 'Dawn' | 'Day' | 'Sunset' | 'Night'): string {
  return RU_TIME_LABELS[label] ?? label;
}

export function tWeather(weather: 'clear' | 'rain' | 'snow'): string {
  return RU_WEATHER[weather] ?? weather;
}

export function tMob(kind: string): string {
  return RU_MOB_NAMES[kind] ?? kind;
}

export function tEnchant(id: EnchantmentId): string {
  return RU_ENCHANTS[id] ?? id;
}

export function tEffect(id: StatusEffectId): string {
  return RU_EFFECTS[id] ?? id;
}

export function tBeaconEffect(id: BeaconEffectId): string {
  return RU_BEACON_EFFECTS[id] ?? id;
}
