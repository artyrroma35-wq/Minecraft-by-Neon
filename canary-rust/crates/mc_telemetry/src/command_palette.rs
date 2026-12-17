//! Port of `src/game/commandPalette.ts`.
//!
//! 34-action Command Palette catalog across 6 categories (`all`, `build`, `kits`,
//! `world`, `effects`, `studio`) with multi-token Russian/English fuzzy filtering.

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum PaletteCategoryId {
    All,
    Build,
    Kits,
    World,
    Effects,
    Studio,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PaletteUiAction {
    PhotoMode,
    WorldMap,
    Advancements,
    Controls,
    Screenshot,
    Worlds,
    NeoJournal,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PalettePayload {
    Command(&'static str),
    Ui(PaletteUiAction),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CommandPaletteAction {
    pub id: &'static str,
    pub category: PaletteCategoryId,
    pub title_ru: &'static str,
    pub subtitle_ru: &'static str,
    pub keywords: &'static str,
    pub badge: &'static str,
    pub accent_color: &'static str,
    pub payload: PalettePayload,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PaletteCategoryTab {
    pub id: PaletteCategoryId,
    pub label_ru: &'static str,
}

pub const PALETTE_CATEGORIES: [PaletteCategoryTab; 6] = [
    PaletteCategoryTab { id: PaletteCategoryId::All, label_ru: "Все" },
    PaletteCategoryTab { id: PaletteCategoryId::Build, label_ru: "Постройки" },
    PaletteCategoryTab { id: PaletteCategoryId::Kits, label_ru: "Наборы" },
    PaletteCategoryTab { id: PaletteCategoryId::World, label_ru: "Мир" },
    PaletteCategoryTab { id: PaletteCategoryId::Effects, label_ru: "Эффекты" },
    PaletteCategoryTab { id: PaletteCategoryId::Studio, label_ru: "Студия" },
];

pub const COMMAND_PALETTE_ACTIONS: &[CommandPaletteAction] = &[
    CommandPaletteAction { id: "build-pagoda", category: PaletteCategoryId::Build, title_ru: "Построить Пагоду (3 яруса)", subtitle_ru: "Трёхъярусная восточная пагода с резными карнизами и фонарями", keywords: "build pagoda temple пагода храм восток постройка", badge: "/build pagoda", accent_color: "#b84a4a", payload: PalettePayload::Command("/build pagoda") },
    CommandPaletteAction { id: "build-observatory", category: PaletteCategoryId::Build, title_ru: "Построить Обсерваторию", subtitle_ru: "Стеклянный купол с золотым телескопом и библиотекой зачарования", keywords: "build observatory dome telescope обсерватория купол телескоп", badge: "/build observatory", accent_color: "#5c8cb0", payload: PalettePayload::Command("/build observatory") },
    CommandPaletteAction { id: "build-castle", category: PaletteCategoryId::Build, title_ru: "Построить Замок-крепость", subtitle_ru: "Каменная крепость с 4 башнями и бойницами перед игроком", keywords: "build castle замок крепость форт постройка", badge: "/build castle", accent_color: "#94a3b8", payload: PalettePayload::Command("/build castle") },
    CommandPaletteAction { id: "build-mansion", category: PaletteCategoryId::Build, title_ru: "Построить Особняк (2 этажа)", subtitle_ru: "Просторный берёзово-дубовый дом с панорамными окнами", keywords: "build mansion особняк дом вилла", badge: "/build mansion", accent_color: "#fbbf24", payload: PalettePayload::Command("/build mansion") },
    CommandPaletteAction { id: "build-lighthouse", category: PaletteCategoryId::Build, title_ru: "Построить Морской маяк", subtitle_ru: "Полосатая башня со светокамнем и стеклянным куполом", keywords: "build lighthouse маяк башня свет", badge: "/build lighthouse", accent_color: "#f87171", payload: PalettePayload::Command("/build lighthouse") },
    CommandPaletteAction { id: "build-house", category: PaletteCategoryId::Build, title_ru: "Построить Дом исследователя", subtitle_ru: "Уютный дом 5×5 с верстаком, печью и фонарём", keywords: "build house дом хижина", badge: "/build house", accent_color: "#d97706", payload: PalettePayload::Command("/build house") },
    CommandPaletteAction { id: "build-tower", category: PaletteCategoryId::Build, title_ru: "Построить Сторожевую башню", subtitle_ru: "Каменная башня 3×8 с лестницей и факелами", keywords: "build tower башня", badge: "/build tower", accent_color: "#64748b", payload: PalettePayload::Command("/build tower") },
    CommandPaletteAction { id: "build-bridge", category: PaletteCategoryId::Build, title_ru: "Построить Дубовый мост", subtitle_ru: "Освещённый мост длиной 9 блоков через пропасть или реку", keywords: "build bridge мост", badge: "/build bridge", accent_color: "#b45309", payload: PalettePayload::Command("/build bridge") },
    CommandPaletteAction { id: "build-portal", category: PaletteCategoryId::Build, title_ru: "Построить Портал в Незер", subtitle_ru: "Готовый активный обсидиановый портал 4×5", keywords: "build portal портал незер", badge: "/build portal", accent_color: "#a855f7", payload: PalettePayload::Command("/build portal") },
    CommandPaletteAction { id: "build-farm", category: PaletteCategoryId::Build, title_ru: "Построить Ферму пшеницы", subtitle_ru: "Орошаемая грядка 5×5 с забором и факелами", keywords: "build farm ферма пшеница еда", badge: "/build farm", accent_color: "#84cc16", payload: PalettePayload::Command("/build farm") },
    CommandPaletteAction { id: "terraform-dome", category: PaletteCategoryId::Build, title_ru: "Стеклянный купол (радиус 5)", subtitle_ru: "Полая сфера из стекла вокруг текущей позиции", keywords: "sphere dome glass сфера купол стекло worldedit", badge: "/sphere glass 5 hollow", accent_color: "#38bdf8", payload: PalettePayload::Command("/sphere glass 5 hollow") },
    CommandPaletteAction { id: "terraform-pyramid", category: PaletteCategoryId::Build, title_ru: "Построить Пирамиду (радиус 5)", subtitle_ru: "Ступенчатая песчаниковая пирамида с полой сокровищницей", keywords: "pyramid sand пирамида пустыня worldedit", badge: "/pyramid sand 5 hollow", accent_color: "#eab308", payload: PalettePayload::Command("/pyramid sand 5 hollow") },
    CommandPaletteAction { id: "terraform-platform", category: PaletteCategoryId::Build, title_ru: "Каменная площадка 9×9", subtitle_ru: "Выровнять прочную площадку из камня под ногами", keywords: "fill stone platform площадка камень worldedit", badge: "/fill stone 4", accent_color: "#a1a1aa", payload: PalettePayload::Command("/fill stone 4") },
    CommandPaletteAction { id: "terraform-undo", category: PaletteCategoryId::Build, title_ru: "Отменить последнюю постройку", subtitle_ru: "Мгновенно откатить последний /build, /fill или /sphere (Ctrl+Z)", keywords: "undo отмена откат ctrl+z", badge: "/undo", accent_color: "#fb7185", payload: PalettePayload::Command("/undo") },
    CommandPaletteAction { id: "kit-miner", category: PaletteCategoryId::Kits, title_ru: "Выдать набор Шахтёра", subtitle_ru: "Алмазная кирка, 32 факела, лестницы, еда и ведро воды", keywords: "kit miner шахтер кирка факелы", badge: "/kit miner", accent_color: "#38bdf8", payload: PalettePayload::Command("/kit miner") },
    CommandPaletteAction { id: "kit-builder", category: PaletteCategoryId::Kits, title_ru: "Выдать набор Строителя", subtitle_ru: "Доски, кирпичи, стекло, брёвна, фонари и ступени", keywords: "kit builder строитель блоки доски", badge: "/kit builder", accent_color: "#fbbf24", payload: PalettePayload::Command("/kit builder") },
    CommandPaletteAction { id: "kit-knight", category: PaletteCategoryId::Kits, title_ru: "Выдать набор Рыцаря (Незерит)", subtitle_ru: "Незеритовый меч, лук, стрелы, щит, тотем и золотые яблоки", keywords: "kit knight рыцарь незерит меч бой", badge: "/kit knight", accent_color: "#f87171", payload: PalettePayload::Command("/kit knight") },
    CommandPaletteAction { id: "kit-redstone", category: PaletteCategoryId::Kits, title_ru: "Выдать набор Инженера (Редстоун)", subtitle_ru: "Редстоун, рычаги, поршни, лампы, энергорельсы и вагонетка", keywords: "kit redstone инженер редстоун механизмы", badge: "/kit redstone", accent_color: "#ef4444", payload: PalettePayload::Command("/kit redstone") },
    CommandPaletteAction { id: "world-creative", category: PaletteCategoryId::World, title_ru: "Включить Творческий режим", subtitle_ru: "Полёт (2×Space), неуязвимость и бесконечные блоки", keywords: "gamemode creative творческий полет", badge: "/gamemode creative", accent_color: "#22c55e", payload: PalettePayload::Command("/gamemode creative") },
    CommandPaletteAction { id: "world-survival", category: PaletteCategoryId::World, title_ru: "Включить режим Выживания", subtitle_ru: "Добыча, здоровье, голод, опыт и крафт", keywords: "gamemode survival выживание", badge: "/gamemode survival", accent_color: "#f59e0b", payload: PalettePayload::Command("/gamemode survival") },
    CommandPaletteAction { id: "world-day", category: PaletteCategoryId::World, title_ru: "Установить солнечный день", subtitle_ru: "Перевести солнце в зенит и разогнать ночь", keywords: "time day день солнце утро", badge: "/day", accent_color: "#fde047", payload: PalettePayload::Command("/day") },
    CommandPaletteAction { id: "world-sunset", category: PaletteCategoryId::World, title_ru: "Установить золотой закат", subtitle_ru: "Кинематографичный закатный свет и длинные тени", keywords: "time sunset закат вечер", badge: "/time sunset", accent_color: "#fb923c", payload: PalettePayload::Command("/time sunset") },
    CommandPaletteAction { id: "world-keepinv", category: PaletteCategoryId::World, title_ru: "Включить keepInventory", subtitle_ru: "Сохранять инвентарь и уровни опыта после смерти", keywords: "gamerule keepinventory инвентарь смерть правило", badge: "/gamerule keepInventory true", accent_color: "#34d399", payload: PalettePayload::Command("/gamerule keepInventory true") },
    CommandPaletteAction { id: "world-nether", category: PaletteCategoryId::World, title_ru: "Перейти в Незер", subtitle_ru: "Мгновенное путешествие в адское измерение и крепости", keywords: "dim nether незер ад измерение", badge: "/dim nether", accent_color: "#f97316", payload: PalettePayload::Command("/dim nether") },
    CommandPaletteAction { id: "world-end", category: PaletteCategoryId::World, title_ru: "Перейти в Край (Эндер-дракон)", subtitle_ru: "Арена обсидиановых башен и битва с боссом", keywords: "dim end край энд дракон", badge: "/dim end", accent_color: "#c084fc", payload: PalettePayload::Command("/dim end") },
    CommandPaletteAction { id: "world-info", category: PaletteCategoryId::World, title_ru: "Сводка текущего мира", subtitle_ru: "Сид, тип генерации, сложность, правила и статистика", keywords: "worldinfo инфо мир сид статистика", badge: "/worldinfo", accent_color: "#60a5fa", payload: PalettePayload::Command("/worldinfo") },
    CommandPaletteAction { id: "eff-nightvision", category: PaletteCategoryId::Effects, title_ru: "Эффект: Ночное зрение (180с)", subtitle_ru: "Идеальная видимость в пещерах и ночью", keywords: "effect nightvision ночное зрение свет пещера", badge: "/effect nightvision 180", accent_color: "#818cf8", payload: PalettePayload::Command("/effect nightvision 180") },
    CommandPaletteAction { id: "eff-jump", category: PaletteCategoryId::Effects, title_ru: "Эффект: Прыгучесть (120с)", subtitle_ru: "Увеличенная высота прыжка для паркура и гор", keywords: "effect jump прыгучесть прыжок", badge: "/effect jump 120", accent_color: "#86efac", payload: PalettePayload::Command("/effect jump 120") },
    CommandPaletteAction { id: "eff-speed", category: PaletteCategoryId::Effects, title_ru: "Эффект: Скорость (120с)", subtitle_ru: "Ускоренное перемещение по миру", keywords: "effect speed скорость бег", badge: "/effect speed 120", accent_color: "#38bdf8", payload: PalettePayload::Command("/effect speed 120") },
    CommandPaletteAction { id: "eff-heal", category: PaletteCategoryId::Effects, title_ru: "Полное исцеление + сытость", subtitle_ru: "Восстановить 100% здоровья, голода и кислорода", keywords: "heal здоровье хил еда", badge: "/heal", accent_color: "#4ade80", payload: PalettePayload::Command("/heal") },
    CommandPaletteAction { id: "eff-xp", category: PaletteCategoryId::Effects, title_ru: "Начислить +10 уровней опыта", subtitle_ru: "Для зачарования на столе и переименования на наковальне", keywords: "xp опыт уровни чары", badge: "/xp 10", accent_color: "#a3e635", payload: PalettePayload::Command("/xp 10") },
    CommandPaletteAction { id: "studio-neo-journal", category: PaletteCategoryId::Studio, title_ru: "Дневник испытаний (J)", subtitle_ru: "8 испытаний мира, боевая серия и ранг игрока", keywords: "journal quests rank дневник журнал испытания ранг j", badge: "J", accent_color: "#5a9649", payload: PalettePayload::Ui(PaletteUiAction::NeoJournal) },
    CommandPaletteAction { id: "studio-shader-neo", category: PaletteCategoryId::Studio, title_ru: "Включить Кино-шейдеры", subtitle_ru: "Северное сияние, метеоры, объёмные лучи и чёткое освещение", keywords: "shader neo vibrant shaders шейдеры кино графика", badge: "/shader neo", accent_color: "#5c8cb0", payload: PalettePayload::Command("/shader neo") },
    CommandPaletteAction { id: "studio-grade-golden", category: PaletteCategoryId::Studio, title_ru: "LUT-фильтр: Золотой час", subtitle_ru: "Тёплая янтарная цветокоррекция для архитектурных кадров", keywords: "grade golden lut sunset фильтр золотой закат", badge: "/grade golden", accent_color: "#f59e0b", payload: PalettePayload::Command("/grade golden") },
    CommandPaletteAction { id: "studio-grade-nordic", category: PaletteCategoryId::Studio, title_ru: "LUT-фильтр: Нордический холод", subtitle_ru: "Ледяная бирюза в тенях и альпийская чистота света", keywords: "grade nordic lut ice фильтр нордик холод", badge: "/grade nordic", accent_color: "#67e8f9", payload: PalettePayload::Command("/grade nordic") },
    CommandPaletteAction { id: "studio-grade-retro", category: PaletteCategoryId::Studio, title_ru: "LUT-фильтр: Ностальгия Alpha", subtitle_ru: "Сочная классическая зелень первых версий Minecraft", keywords: "grade retro alpha lut classic фильтр альфа классика", badge: "/grade retro", accent_color: "#4ade80", payload: PalettePayload::Command("/grade retro") },
    CommandPaletteAction { id: "studio-photomode", category: PaletteCategoryId::Studio, title_ru: "Открыть Фоторежим (F4)", subtitle_ru: "Скрыть HUD, крутить солнце, LUT-фильтры, шейдеры и FOV", keywords: "photo mode фоторежим скриншот камера f4", badge: "F4", accent_color: "#38bdf8", payload: PalettePayload::Ui(PaletteUiAction::PhotoMode) },
    CommandPaletteAction { id: "studio-screenshot", category: PaletteCategoryId::Studio, title_ru: "Сделать PNG скриншот (F2)", subtitle_ru: "Мгновенно сохранить текущий кадр на устройство", keywords: "screenshot скриншот фото f2 png", badge: "F2", accent_color: "#facc15", payload: PalettePayload::Ui(PaletteUiAction::Screenshot) },
    CommandPaletteAction { id: "studio-map", category: PaletteCategoryId::Studio, title_ru: "Открыть Карту мира (M)", subtitle_ru: "Метки кликом, биомы и компасная навигация", keywords: "map карта метки навигация m", badge: "M", accent_color: "#4ade80", payload: PalettePayload::Ui(PaletteUiAction::WorldMap) },
    CommandPaletteAction { id: "studio-advancements", category: PaletteCategoryId::Studio, title_ru: "Достижения и Статистика (L)", subtitle_ru: "29 целей и 5-уровневый Ранг исследователя", keywords: "advancements достижения статистика ранг l", badge: "L", accent_color: "#c084fc", payload: PalettePayload::Ui(PaletteUiAction::Advancements) },
];

/// Filters Command Palette actions by category and multi-token Russian/English query.
#[must_use]
pub fn filter_palette_actions(
    query: &str,
    category: PaletteCategoryId,
) -> Vec<&'static CommandPaletteAction> {
    let norm = query.trim().to_lowercase();
    let tokens: Vec<&str> = norm.split_whitespace().collect();

    COMMAND_PALETTE_ACTIONS
        .iter()
        .filter(|action| {
            if category != PaletteCategoryId::All && action.category != category {
                return false;
            }
            if tokens.is_empty() {
                return true;
            }
            let hay = format!(
                "{} {} {} {}",
                action.title_ru, action.subtitle_ru, action.keywords, action.badge
            )
            .to_lowercase();
            tokens.iter().all(|tok| hay.contains(tok))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_by_category_and_bilingual_tokens() {
        let kits = filter_palette_actions("", PaletteCategoryId::Kits);
        assert_eq!(kits.len(), 4);
        let dome = filter_palette_actions("купол стекло", PaletteCategoryId::All);
        assert_eq!(dome[0].id, "terraform-dome");
    }
}
