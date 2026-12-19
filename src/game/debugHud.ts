import { ADVANCEMENTS, type AdvancementDef, type AdvancementId } from './advancements';

export interface ChunkCoords {
  cx: number;
  cz: number;
  localX: number;
  localZ: number;
}

/**
 * Converts world coordinates (x, z) into 16x16 chunk indices and local [0..15] block offsets.
 */
export function computeChunkCoords(x: number, z: number): ChunkCoords {
  const bx = Math.floor(x);
  const bz = Math.floor(z);
  const cx = Math.floor(bx / 16);
  const cz = Math.floor(bz / 16);
  const localX = ((bx % 16) + 16) % 16;
  const localZ = ((bz % 16) + 16) % 16;
  return { cx, cz, localX, localZ };
}

/**
 * Generates a clean timestamped PNG filename for F2 local screenshots.
 */
export function formatScreenshotFilename(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const mi = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `minecraft-neon-${yyyy}${mm}${dd}-${hh}${mi}${ss}.png`;
}

export interface ChatCommandSuggestion {
  command: string;
  usage: string;
  description: string;
}

export const SLASH_COMMAND_CATALOG: readonly ChatCommandSuggestion[] = [
  { command: '/help', usage: '/help', description: 'Список всех команд' },
  { command: '/seed', usage: '/seed', description: 'Показать сид мира' },
  { command: '/heal', usage: '/heal', description: 'Восстановить здоровье и сытость' },
  { command: '/spawn', usage: '/spawn', description: 'Вернуться на точку спавна' },
  { command: '/day', usage: '/day', description: 'Включить день' },
  { command: '/night', usage: '/night', description: 'Включить ночь' },
  { command: '/clear', usage: '/clear', description: 'Очистить ленту чата' },
  { command: '/tp', usage: '/tp <x> <y> <z>', description: 'Телепортация по координатам' },
  { command: '/give', usage: '/give <предмет> [кол-во]', description: 'Выдать предмет или блок' },
  { command: '/time', usage: '/time <dawn|day|sunset|night>', description: 'Сменить время суток' },
  { command: '/weather', usage: '/weather <clear|rain|snow>', description: 'Сменить погоду' },
  { command: '/gamemode', usage: '/gamemode <survival|creative>', description: 'Переключить режим игры' },
  { command: '/difficulty', usage: '/difficulty <peaceful|easy|normal|hard>', description: 'Изменить сложность мира' },
  { command: '/gamerule', usage: '/gamerule <правило> [true|false]', description: 'Настроить правила мира' },
  { command: '/effect', usage: '/effect <speed|regen|fireres|nightvision|jump|clear> [сек]', description: 'Выдать или снять эффект статуса' },
  { command: '/build', usage: '/build <house|tower|bridge|portal|farm|castle|lighthouse|mansion|pagoda|observatory>', description: 'Построить готовую 3D-структуру перед собой' },
  { command: '/fill', usage: '/fill <блок> [радиус]', description: 'Залить площадку или расчистить (air) вокруг игрока' },
  { command: '/sphere', usage: '/sphere <блок> [радиус] [hollow]', description: 'Создать сплошную или полую воксельную сферу/купол' },
  { command: '/pyramid', usage: '/pyramid <блок> [радиус] [hollow]', description: 'Возвести ступенчатую пирамиду перед игроком' },
  { command: '/shader', usage: '/shader <off|standard|vibrant|neo>', description: 'Переключить шейдерный профиль в реальном времени' },
  { command: '/grade', usage: '/grade <neo|golden|nordic|retro>', description: 'Переключить кинематографический LUT-фильтр мира' },
  { command: '/kit', usage: '/kit <miner|builder|knight|redstone>', description: 'Выдать готовый набор предметов' },
  { command: '/worldinfo', usage: '/worldinfo', description: 'Показать сводку мира (сид, тип, сложность, правила)' },
  { command: '/undo', usage: '/undo', description: 'Отменить последнюю постройку / терраформинг' },
  { command: '/xp', usage: '/xp <уровни>', description: 'Добавить уровни опыта (XP)' },
  { command: '/summon', usage: '/summon <моб>', description: 'Призвать моба перед собой' },
  { command: '/raid', usage: '/raid', description: 'Начать рейд разбойников' },
  { command: '/dim', usage: '/dim <overworld|nether|end>', description: 'Перейти в измерение' },
  { command: '/waypoint', usage: '/waypoint <название>', description: 'Сохранить метку на карте' },
  { command: '/locate', usage: '/locate', description: 'Координаты ближайших структур' },
  { command: '/decision', usage: '/decision', description: 'Открыть центр Gemini Decision 2' },
  { command: '/director', usage: '/director', description: 'Запустить ИИ-директор Decision 2 и выполнить событие' },
  { command: '/tactics', usage: '/tactics', description: 'Боевой советник Decision 2 (защита, лечение, голем)' },
  { command: '/architect', usage: '/architect', description: '3D-архитектор Decision 2: подобрать и построить структуру' },
  { command: '/critic', usage: '/critic', description: 'Оценить текущий 3D-кадр через Decision 2 в чат' },
  { command: '/dungeon', usage: '/dungeon [tp]', description: 'Найти ближайший подземный склеп (или перейти к нему)' },
  { command: '/wither', usage: '/wither', description: 'Пробудить двухфазного босса Иссушителя (300 HP)' },
  { command: '/brew', usage: '/brew', description: 'Открыть Варочную стойку для варки зелий' },
];

/**
 * Returns matching slash command suggestions for Tab-autocomplete and live hint chips.
 */
export function getChatAutocompleteSuggestions(input: string, limit = 5): ChatCommandSuggestion[] {
  const trimmed = input.trimStart();
  if (!trimmed.startsWith('/')) return [];
  const token = trimmed.split(/\s+/)[0].toLowerCase();
  if (token === '/') {
    return SLASH_COMMAND_CATALOG.slice(0, limit);
  }
  const exactPrefix = SLASH_COMMAND_CATALOG.filter((item) => item.command.startsWith(token));
  if (exactPrefix.length > 0) return exactPrefix.slice(0, limit);
  const substring = SLASH_COMMAND_CATALOG.filter(
    (item) => item.command.includes(token.slice(1)) || item.description.toLowerCase().includes(token.slice(1)),
  );
  return substring.slice(0, limit);
}

/**
 * Navigates command history with Up/Down arrow keys cleanly without mutating the array.
 * cursor = -1 means "editing new draft"; 0 = most recent history item; length - 1 = oldest.
 */
export function navigateCommandHistory(
  history: readonly string[],
  cursor: number,
  direction: 'up' | 'down',
  draft: string,
): { cursor: number; value: string } {
  if (history.length === 0) {
    return { cursor: -1, value: draft };
  }
  if (direction === 'up') {
    const nextCursor = Math.min(history.length - 1, cursor + 1);
    return { cursor: nextCursor, value: history[history.length - 1 - nextCursor] };
  }
  if (cursor <= 0) {
    return { cursor: -1, value: draft };
  }
  const nextCursor = cursor - 1;
  return { cursor: nextCursor, value: history[history.length - 1 - nextCursor] };
}

export type AdvancementCategoryId = 'all' | 'basics' | 'adventure' | 'dimensions' | 'engineering';

export interface AdvancementCategoryMeta {
  id: AdvancementCategoryId;
  label: string;
}

export const ADVANCEMENT_CATEGORIES: readonly AdvancementCategoryMeta[] = [
  { id: 'all', label: 'Все' },
  { id: 'basics', label: 'Основы' },
  { id: 'adventure', label: 'Приключения' },
  { id: 'dimensions', label: 'Незер и Край' },
  { id: 'engineering', label: 'Механизмы' },
];

const CATEGORY_MAP: Record<AdvancementId, Exclude<AdvancementCategoryId, 'all'>> = {
  getting_wood: 'basics',
  stone_age: 'basics',
  benchmarking: 'basics',
  hot_topic: 'basics',
  sweet_dreams: 'basics',
  diamonds: 'basics',
  master_builder: 'basics',
  netherite_age: 'basics',
  treasure_hunter: 'adventure',
  monster_hunter: 'adventure',
  villager_trader: 'adventure',
  saddle_up: 'adventure',
  music_lover: 'adventure',
  dungeon_raider: 'adventure',
  deep_dark: 'adventure',
  aquatic_explorer: 'adventure',
  hero_of_the_village: 'adventure',
  post_mortem: 'adventure',
  enter_nether: 'dimensions',
  nether_slayer: 'dimensions',
  beaconator: 'dimensions',
  enter_end: 'dimensions',
  free_the_end: 'dimensions',
  sky_is_the_limit: 'dimensions',
  demolitionist: 'engineering',
  iron_rails: 'engineering',
  redstone_engineer: 'engineering',
  hydrodynamics: 'engineering',
  redstone_master: 'engineering',
};

export function getAdvancementCategory(id: AdvancementId): Exclude<AdvancementCategoryId, 'all'> {
  return CATEGORY_MAP[id] ?? 'adventure';
}

export function listAdvancementsForCategory(category: AdvancementCategoryId): AdvancementDef[] {
  const all = Object.values(ADVANCEMENTS);
  if (category === 'all') return all;
  return all.filter((def) => getAdvancementCategory(def.id) === category);
}
