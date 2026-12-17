//! Pure Rust 29-advancement progression registry, interactive block hints, and item throw velocity.
//! Ported 1:1 from `src/game/advancements.ts`.

use std::collections::HashSet;

use mc_gameplay::block_id::BlockId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AdvancementId {
    GettingWood,
    StoneAge,
    Benchmarking,
    HotTopic,
    TreasureHunter,
    MonsterHunter,
    SweetDreams,
    Diamonds,
    Demolitionist,
    MasterBuilder,
    EnterNether,
    VillagerTrader,
    NetherSlayer,
    Beaconator,
    IronRails,
    SaddleUp,
    MusicLover,
    DungeonRaider,
    RedstoneEngineer,
    Hydrodynamics,
    EnterEnd,
    FreeTheEnd,
    SkyIsTheLimit,
    DeepDark,
    AquaticExplorer,
    NetheriteAge,
    RedstoneMaster,
    HeroOfTheVillage,
    PostMortem,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AdvancementDef {
    pub id: AdvancementId,
    pub title: &'static str,
    pub description: &'static str,
    pub icon: BlockId,
    pub xp_reward: f32,
}

pub const TOTAL_ADVANCEMENTS: usize = 29;

#[must_use]
pub const fn get_advancement_def(id: AdvancementId) -> AdvancementDef {
    use AdvancementId::*;
    match id {
        GettingWood => AdvancementDef { id, title: "Нарубить дров", description: "Добудьте первое бревно дуба, берёзы или ели", icon: BlockId::OAK_LOG, xp_reward: 0.25 },
        StoneAge => AdvancementDef { id, title: "Каменный век", description: "Добудьте камень или подземную руду", icon: BlockId::COBBLESTONE, xp_reward: 0.3 },
        Benchmarking => AdvancementDef { id, title: "Мастерская", description: "Воспользуйтесь верстаком 3×3", icon: BlockId::CRAFTING_TABLE, xp_reward: 0.25 },
        HotTopic => AdvancementDef { id, title: "Горячая штучка", description: "Переплавьте ресурсы в печи", icon: BlockId::FURNACE, xp_reward: 0.35 },
        TreasureHunter => AdvancementDef { id, title: "Охотник за сокровищами", description: "Откройте спрятанный сундук с лутом", icon: BlockId::CHEST, xp_reward: 0.4 },
        MonsterHunter => AdvancementDef { id, title: "Охотник на монстров", description: "Победите враждебного моба", icon: BlockId::IRON_SWORD, xp_reward: 0.45 },
        SweetDreams => AdvancementDef { id, title: "Сладких снов", description: "Поспите в кровати и установите точку возрождения", icon: BlockId::BED, xp_reward: 0.3 },
        Diamonds => AdvancementDef { id, title: "Алмазы!", description: "Найдите сияющий алмаз", icon: BlockId::DIAMOND, xp_reward: 0.65 },
        Demolitionist => AdvancementDef { id, title: "Подрывник", description: "Подожгите блок динамита (ТНТ)", icon: BlockId::TNT, xp_reward: 0.35 },
        MasterBuilder => AdvancementDef { id, title: "Архитектор", description: "Поставьте 10 блоков в мире", icon: BlockId::BRICKS, xp_reward: 0.4 },
        EnterNether => AdvancementDef { id, title: "Нам нужно глубже", description: "Активируйте и войдите в Портал Нижнего мира", icon: BlockId::OBSIDIAN, xp_reward: 0.8 },
        VillagerTrader => AdvancementDef { id, title: "Отличная сделка!", description: "Совершите обмен с деревенским торговцем", icon: BlockId::EMERALD, xp_reward: 0.45 },
        NetherSlayer => AdvancementDef { id, title: "Покоритель Незера", description: "Победите Стража Нижнего мира", icon: BlockId::NETHER_STAR, xp_reward: 1.5 },
        Beaconator => AdvancementDef { id, title: "Маяковский", description: "Активируйте луч и ауру Маяка", icon: BlockId::BEACON, xp_reward: 1.0 },
        IronRails => AdvancementDef { id, title: "По рельсам", description: "Прокатитесь на вагонетке по железной дороге", icon: BlockId::MINECART, xp_reward: 0.45 },
        SaddleUp => AdvancementDef { id, title: "Дикий наездник", description: "Приручите и оседлайте лошадь", icon: BlockId::SADDLE, xp_reward: 0.45 },
        MusicLover => AdvancementDef { id, title: "Меломан", description: "Включите пластинку в проигрывателе", icon: BlockId::JUKEBOX, xp_reward: 0.4 },
        DungeonRaider => AdvancementDef { id, title: "Расхититель гробниц", description: "Найдите клад в Пирамиде или заброшенной шахте", icon: BlockId::CHISELED_SANDSTONE, xp_reward: 0.6 },
        RedstoneEngineer => AdvancementDef { id, title: "Инженер редстоуна", description: "Приведите в действие поршень или редстоун-схему", icon: BlockId::PISTON, xp_reward: 0.55 },
        Hydrodynamics => AdvancementDef { id, title: "Генератор булыжника", description: "Соедините воду и лаву для создания булыжника или обсидиана", icon: BlockId::WATER_BUCKET, xp_reward: 0.45 },
        EnterEnd => AdvancementDef { id, title: "Конец?", description: "Активируйте Портал Энда и отправьтесь в Край", icon: BlockId::END_PORTAL_FRAME, xp_reward: 0.85 },
        FreeTheEnd => AdvancementDef { id, title: "Освободить Край", description: "Разрушьте Кристаллы Края и победите Дракона Края", icon: BlockId::DRAGON_EGG, xp_reward: 2.5 },
        SkyIsTheLimit => AdvancementDef { id, title: "Небо — не предел", description: "Парите на Элитрах с ускорением от фейерверка", icon: BlockId::ELYTRA, xp_reward: 0.8 },
        DeepDark => AdvancementDef { id, title: "Глубинная тьма", description: "Спуститесь в Древний город и услышьте зов Вардена", icon: BlockId::SCULK_SENSOR, xp_reward: 1.2 },
        AquaticExplorer => AdvancementDef { id, title: "Владыка морей", description: "Активируйте Морской источник или метните Трезубец", icon: BlockId::TRIDENT, xp_reward: 1.0 },
        NetheriteAge => AdvancementDef { id, title: "Облик Незерита", description: "Улучшите алмазное снаряжение на Столе кузнеца", icon: BlockId::NETHERITE_INGOT, xp_reward: 1.5 },
        RedstoneMaster => AdvancementDef { id, title: "Архитектор автоферм", description: "Постройте механизм с Повторителем, Наблюдателем или Воронкой", icon: BlockId::REDSTONE_REPEATER, xp_reward: 0.8 },
        HeroOfTheVillage => AdvancementDef { id, title: "Герой деревни", description: "Отразите набег разбойников и защитите жителей", icon: BlockId::OMINOUS_BANNER, xp_reward: 1.8 },
        PostMortem => AdvancementDef { id, title: "Обмануть смерть", description: "Используйте Тотем бессмертия, чтобы выжить после смертельного удара", icon: BlockId::TOTEM_OF_UNDYING, xp_reward: 1.2 },
    }
}

pub fn try_unlock_advancement(
    unlocked: &mut HashSet<AdvancementId>,
    id: AdvancementId,
) -> Option<AdvancementDef> {
    if unlocked.insert(id) {
        Some(get_advancement_def(id))
    } else {
        None
    }
}

#[inline]
#[must_use]
pub const fn is_interactive_block(id: BlockId) -> bool {
    matches!(
        id,
        BlockId::CHEST
            | BlockId::FURNACE
            | BlockId::CRAFTING_TABLE
            | BlockId::SMITHING_TABLE
            | BlockId::ENCHANTING_TABLE
            | BlockId::ANVIL
            | BlockId::BEACON
            | BlockId::CONDUIT
            | BlockId::CAMPFIRE
            | BlockId::JUKEBOX
            | BlockId::NOTE_BLOCK
            | BlockId::REDSTONE_REPEATER
            | BlockId::HOPPER
            | BlockId::DISPENSER
            | BlockId::BED
            | BlockId::DOOR_CLOSED
            | BlockId::DOOR_OPEN
            | BlockId::LEVER_OFF
            | BlockId::LEVER_ON
            | BlockId::STONE_BUTTON
            | BlockId::STONE_BUTTON_PRESSED
            | BlockId::TNT
            | BlockId::END_PORTAL_FRAME
            | BlockId::DRAGON_EGG
    )
}

#[must_use]
pub const fn get_block_interaction_hint(
    id: BlockId,
    is_night_or_sunset: bool,
    already_looted: bool,
) -> Option<&'static str> {
    match id {
        BlockId::CHEST => Some(if already_looted { "ПКМ: Открыть сундук (Пусто)" } else { "ПКМ: Открыть сундук с лутом" }),
        BlockId::FURNACE => Some("ПКМ: Переплавить в печи"),
        BlockId::CRAFTING_TABLE => Some("ПКМ: Открыть верстак 3×3"),
        BlockId::SMITHING_TABLE => Some("ПКМ: Стол кузнеца (улучшение в Незерит)"),
        BlockId::ENCHANTING_TABLE => Some("ПКМ: Зачаровать снаряжение (XP)"),
        BlockId::ANVIL => Some("ПКМ: Починить, объединить и переименовать"),
        BlockId::BEACON => Some("ПКМ: Настроить ауру Маяка"),
        BlockId::CONDUIT => Some("ПКМ: Проверить силу Морского источника"),
        BlockId::CAMPFIRE => Some("ПКМ с сырой едой: Пожарить на углях"),
        BlockId::JUKEBOX => Some("ПКМ с пластинкой: Воспроизвести музыку"),
        BlockId::BED => Some(if is_night_or_sunset { "ПКМ: Поспать и задать спавн" } else { "ПКМ: Задать точку спавна" }),
        BlockId::DOOR_CLOSED => Some("ПКМ: Открыть дверь"),
        BlockId::DOOR_OPEN => Some("ПКМ: Закрыть дверь"),
        BlockId::TNT => Some("ПКМ: Поджечь динамит"),
        BlockId::NETHER_PORTAL => Some("Войдите: переход в Нижний мир"),
        BlockId::END_PORTAL => Some("Войдите: переход в измерение Энда"),
        BlockId::DRAGON_EGG => Some("ПКМ / Сломать: забрать трофейное Яйцо дракона"),
        _ => None,
    }
}

#[inline]
#[must_use]
pub fn compute_drop_throw_velocity(dir_x: f64, dir_y: f64, dir_z: f64) -> [f64; 3] {
    let len = (dir_x * dir_x + dir_y * dir_y + dir_z * dir_z).sqrt().max(1e-9);
    let speed = 5.4;
    [
        (dir_x / len) * speed,
        ((dir_y / len) * speed + 2.2).max(1.8),
        (dir_z / len) * speed,
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unlock_is_idempotent() {
        let mut set = HashSet::new();
        assert!(try_unlock_advancement(&mut set, AdvancementId::FreeTheEnd).is_some());
        assert!(try_unlock_advancement(&mut set, AdvancementId::FreeTheEnd).is_none());
    }
}
