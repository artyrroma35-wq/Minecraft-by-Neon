export type PaletteCategoryId = 'all' | 'build' | 'kits' | 'world' | 'effects' | 'studio';

export interface CommandPaletteAction {
  id: string;
  category: Exclude<PaletteCategoryId, 'all'>;
  titleRu: string;
  subtitleRu: string;
  keywords: string;
  badge: string;
  accentColor: string;
  /** Either a slash command dispatched to engine.sendChatMessage, or a UI action token. */
  command?: string;
  uiAction?: 'photo_mode' | 'world_map' | 'advancements' | 'controls' | 'screenshot' | 'worlds';
}

export interface PaletteCategoryTab {
  id: PaletteCategoryId;
  labelRu: string;
}

export const PALETTE_CATEGORIES: readonly PaletteCategoryTab[] = [
  { id: 'all', labelRu: 'Все' },
  { id: 'build', labelRu: 'Постройки' },
  { id: 'kits', labelRu: 'Наборы' },
  { id: 'world', labelRu: 'Мир' },
  { id: 'effects', labelRu: 'Эффекты' },
  { id: 'studio', labelRu: 'Студия' },
];

export const COMMAND_PALETTE_ACTIONS: readonly CommandPaletteAction[] = [
  // Building & Terraforming
  {
    id: 'build-castle',
    category: 'build',
    titleRu: 'Построить Замок-крепость',
    subtitleRu: 'Каменная крепость с 4 башнями и бойницами перед игроком',
    keywords: 'build castle замок крепость форт постройка',
    badge: '/build castle',
    accentColor: '#94a3b8',
    command: '/build castle',
  },
  {
    id: 'build-mansion',
    category: 'build',
    titleRu: 'Построить Особняк (2 этажа)',
    subtitleRu: 'Просторный берёзово-дубовый дом с панорамными окнами',
    keywords: 'build mansion особняк дом вилла',
    badge: '/build mansion',
    accentColor: '#fbbf24',
    command: '/build mansion',
  },
  {
    id: 'build-lighthouse',
    category: 'build',
    titleRu: 'Построить Морской маяк',
    subtitleRu: 'Полосатая башня со светокамнем и стеклянным куполом',
    keywords: 'build lighthouse маяк башня свет',
    badge: '/build lighthouse',
    accentColor: '#f87171',
    command: '/build lighthouse',
  },
  {
    id: 'build-house',
    category: 'build',
    titleRu: 'Построить Дом исследователя',
    subtitleRu: 'Уютный дом 5×5 с верстаком, печью и фонарём',
    keywords: 'build house дом хижина',
    badge: '/build house',
    accentColor: '#d97706',
    command: '/build house',
  },
  {
    id: 'build-tower',
    category: 'build',
    titleRu: 'Построить Сторожевую башню',
    subtitleRu: 'Каменная башня 3×8 с лестницей и факелами',
    keywords: 'build tower башня',
    badge: '/build tower',
    accentColor: '#64748b',
    command: '/build tower',
  },
  {
    id: 'build-bridge',
    category: 'build',
    titleRu: 'Построить Дубовый мост',
    subtitleRu: 'Освещённый мост длиной 9 блоков через пропасть или реку',
    keywords: 'build bridge мост',
    badge: '/build bridge',
    accentColor: '#b45309',
    command: '/build bridge',
  },
  {
    id: 'build-portal',
    category: 'build',
    titleRu: 'Построить Портал в Незер',
    subtitleRu: 'Готовый активный обсидиановый портал 4×5',
    keywords: 'build portal портал незер',
    badge: '/build portal',
    accentColor: '#a855f7',
    command: '/build portal',
  },
  {
    id: 'build-farm',
    category: 'build',
    titleRu: 'Построить Ферму пшеницы',
    subtitleRu: 'Орошаемая грядка 5×5 с забором и факелами',
    keywords: 'build farm ферма пшеница еда',
    badge: '/build farm',
    accentColor: '#84cc16',
    command: '/build farm',
  },
  {
    id: 'terraform-dome',
    category: 'build',
    titleRu: 'Стеклянный купол (радиус 5)',
    subtitleRu: 'Полая сфера из стекла вокруг текущей позиции',
    keywords: 'sphere dome glass сфера купол стекло worldedit',
    badge: '/sphere glass 5 hollow',
    accentColor: '#38bdf8',
    command: '/sphere glass 5 hollow',
  },
  {
    id: 'terraform-platform',
    category: 'build',
    titleRu: 'Каменная площадка 9×9',
    subtitleRu: 'Выровнять прочную площадку из камня под ногами',
    keywords: 'fill stone platform площадка камень worldedit',
    badge: '/fill stone 4',
    accentColor: '#a1a1aa',
    command: '/fill stone 4',
  },
  {
    id: 'terraform-undo',
    category: 'build',
    titleRu: 'Отменить последнюю постройку',
    subtitleRu: 'Мгновенно откатить последний /build, /fill или /sphere (Ctrl+Z)',
    keywords: 'undo отмена откат ctrl+z',
    badge: '/undo',
    accentColor: '#fb7185',
    command: '/undo',
  },

  // Starter Kits
  {
    id: 'kit-miner',
    category: 'kits',
    titleRu: 'Выдать набор Шахтёра',
    subtitleRu: 'Алмазная кирка, 32 факела, лестницы, еда и ведро воды',
    keywords: 'kit miner шахтер кирка факелы',
    badge: '/kit miner',
    accentColor: '#38bdf8',
    command: '/kit miner',
  },
  {
    id: 'kit-builder',
    category: 'kits',
    titleRu: 'Выдать набор Строителя',
    subtitleRu: 'Доски, кирпичи, стекло, брёвна, фонари и ступени',
    keywords: 'kit builder строитель блоки доски',
    badge: '/kit builder',
    accentColor: '#fbbf24',
    command: '/kit builder',
  },
  {
    id: 'kit-knight',
    category: 'kits',
    titleRu: 'Выдать набор Рыцаря (Незерит)',
    subtitleRu: 'Незеритовый меч, лук, стрелы, щит, тотем и золотые яблоки',
    keywords: 'kit knight рыцарь незерит меч бой',
    badge: '/kit knight',
    accentColor: '#f87171',
    command: '/kit knight',
  },
  {
    id: 'kit-redstone',
    category: 'kits',
    titleRu: 'Выдать набор Инженера (Редстоун)',
    subtitleRu: 'Редстоун, рычаги, поршни, лампы, энергорельсы и вагонетка',
    keywords: 'kit redstone инженер редстоун механизмы',
    badge: '/kit redstone',
    accentColor: '#ef4444',
    command: '/kit redstone',
  },

  // World & Dimensions
  {
    id: 'world-creative',
    category: 'world',
    titleRu: 'Включить Творческий режим',
    subtitleRu: 'Полёт (2×Space), неуязвимость и бесконечные блоки',
    keywords: 'gamemode creative творческий полет',
    badge: '/gamemode creative',
    accentColor: '#22c55e',
    command: '/gamemode creative',
  },
  {
    id: 'world-survival',
    category: 'world',
    titleRu: 'Включить режим Выживания',
    subtitleRu: 'Добыча, здоровье, голод, опыт и крафт',
    keywords: 'gamemode survival выживание',
    badge: '/gamemode survival',
    accentColor: '#f59e0b',
    command: '/gamemode survival',
  },
  {
    id: 'world-day',
    category: 'world',
    titleRu: 'Установить солнечный день',
    subtitleRu: 'Перевести солнце в зенит и разогнать ночь',
    keywords: 'time day день солнце утро',
    badge: '/day',
    accentColor: '#fde047',
    command: '/day',
  },
  {
    id: 'world-sunset',
    category: 'world',
    titleRu: 'Установить золотой закат',
    subtitleRu: 'Кинематографичный закатный свет и длинные тени',
    keywords: 'time sunset закат вечер',
    badge: '/time sunset',
    accentColor: '#fb923c',
    command: '/time sunset',
  },
  {
    id: 'world-keepinv',
    category: 'world',
    titleRu: 'Включить keepInventory',
    subtitleRu: 'Сохранять инвентарь и уровни опыта после смерти',
    keywords: 'gamerule keepinventory инвентарь смерть правило',
    badge: '/gamerule keepInventory true',
    accentColor: '#34d399',
    command: '/gamerule keepInventory true',
  },
  {
    id: 'world-nether',
    category: 'world',
    titleRu: 'Перейти в Незер',
    subtitleRu: 'Мгновенное путешествие в адское измерение и крепости',
    keywords: 'dim nether незер ад измерение',
    badge: '/dim nether',
    accentColor: '#f97316',
    command: '/dim nether',
  },
  {
    id: 'world-end',
    category: 'world',
    titleRu: 'Перейти в Край (Эндер-дракон)',
    subtitleRu: 'Арена обсидиановых башен и битва с боссом',
    keywords: 'dim end край энд дракон',
    badge: '/dim end',
    accentColor: '#c084fc',
    command: '/dim end',
  },
  {
    id: 'world-info',
    category: 'world',
    titleRu: 'Сводка текущего мира',
    subtitleRu: 'Сид, тип генерации, сложность, правила и статистика',
    keywords: 'worldinfo инфо мир сид статистика',
    badge: '/worldinfo',
    accentColor: '#60a5fa',
    command: '/worldinfo',
  },

  // Effects & Player Buffs
  {
    id: 'eff-nightvision',
    category: 'effects',
    titleRu: 'Эффект: Ночное зрение (180с)',
    subtitleRu: 'Идеальная видимость в пещерах и ночью',
    keywords: 'effect nightvision ночное зрение свет пещера',
    badge: '/effect nightvision 180',
    accentColor: '#818cf8',
    command: '/effect nightvision 180',
  },
  {
    id: 'eff-jump',
    category: 'effects',
    titleRu: 'Эффект: Прыгучесть (120с)',
    subtitleRu: 'Увеличенная высота прыжка для паркура и гор',
    keywords: 'effect jump прыгучесть прыжок',
    badge: '/effect jump 120',
    accentColor: '#86efac',
    command: '/effect jump 120',
  },
  {
    id: 'eff-speed',
    category: 'effects',
    titleRu: 'Эффект: Скорость (120с)',
    subtitleRu: 'Ускоренное перемещение по миру',
    keywords: 'effect speed скорость бег',
    badge: '/effect speed 120',
    accentColor: '#38bdf8',
    command: '/effect speed 120',
  },
  {
    id: 'eff-heal',
    category: 'effects',
    titleRu: 'Полное исцеление + сытость',
    subtitleRu: 'Восстановить 100% здоровья, голода и кислорода',
    keywords: 'heal здоровье хил еда',
    badge: '/heal',
    accentColor: '#4ade80',
    command: '/heal',
  },
  {
    id: 'eff-xp',
    category: 'effects',
    titleRu: 'Начислить +10 уровней опыта',
    subtitleRu: 'Для зачарования на столе и переименования на наковальне',
    keywords: 'xp опыт уровни чары',
    badge: '/xp 10',
    accentColor: '#a3e635',
    command: '/xp 10',
  },

  // Studio & UI Shortcuts
  {
    id: 'studio-photomode',
    category: 'studio',
    titleRu: 'Открыть Фоторежим (F4)',
    subtitleRu: 'Скрыть HUD, крутить солнце, погоду, FOV и снять кадр',
    keywords: 'photo mode фоторежим скриншот камера f4',
    badge: 'F4',
    accentColor: '#38bdf8',
    uiAction: 'photo_mode',
  },
  {
    id: 'studio-screenshot',
    category: 'studio',
    titleRu: 'Сделать PNG скриншот (F2)',
    subtitleRu: 'Мгновенно сохранить текущий кадр на устройство',
    keywords: 'screenshot скриншот фото f2 png',
    badge: 'F2',
    accentColor: '#facc15',
    uiAction: 'screenshot',
  },
  {
    id: 'studio-map',
    category: 'studio',
    titleRu: 'Открыть Карту мира (M)',
    subtitleRu: 'Метки кликом, биомы и компасная навигация',
    keywords: 'map карта метки навигация m',
    badge: 'M',
    accentColor: '#4ade80',
    uiAction: 'world_map',
  },
  {
    id: 'studio-advancements',
    category: 'studio',
    titleRu: 'Достижения и Статистика (L)',
    subtitleRu: '29 целей и 5-уровневый Ранг исследователя',
    keywords: 'advancements достижения статистика ранг l',
    badge: 'L',
    accentColor: '#c084fc',
    uiAction: 'advancements',
  },
];

/**
 * Filters Command Palette actions by category and multi-token Russian/English search query.
 */
export function filterPaletteActions(
  query: string,
  category: PaletteCategoryId = 'all',
): CommandPaletteAction[] {
  const normalized = query.trim().toLowerCase();
  const tokens = normalized ? normalized.split(/\s+/).filter(Boolean) : [];

  return COMMAND_PALETTE_ACTIONS.filter((action) => {
    if (category !== 'all' && action.category !== category) return false;
    if (tokens.length === 0) return true;
    const haystack = `${action.titleRu} ${action.subtitleRu} ${action.keywords} ${action.badge}`.toLowerCase();
    return tokens.every((tok) => haystack.includes(tok));
  });
}
