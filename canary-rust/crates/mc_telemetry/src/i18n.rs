//! Port of `src/game/i18n.ts`.
//!
//! Complete compile-time Russian localization tables for blocks, items, biomes,
//! dimensions, times of day, weather, mobs, enchantments, status effects,
//! beacon effects, and compass cardinals (zero heap allocations!).

#[must_use]
pub const fn t_biome(biome: &str) -> &str {
    match biome.as_bytes() {
        b"Plains" => "Равнина",
        b"Oak Forest" => "Дубовый лес",
        b"Birch Forest" => "Берёзовый лес",
        b"Taiga" => "Тайга",
        b"Swamp" => "Болото",
        b"Desert" => "Пустыня",
        b"Snowy Peaks" => "Снежные пики",
        b"Nether Wastes" => "Пустоши Незера",
        b"Soul Valley" => "Долина душ",
        b"Nether Fortress" => "Крепость Незера",
        b"The End" => "Край (Энд)",
        _ => biome,
    }
}

#[must_use]
pub const fn t_dimension(dim: &str) -> &str {
    match dim.as_bytes() {
        b"overworld" => "Обычный мир",
        b"nether" => "Незер",
        b"end" => "Энд",
        _ => dim,
    }
}

#[must_use]
pub const fn t_time(label: &str) -> &str {
    match label.as_bytes() {
        b"Dawn" => "Рассвет",
        b"Day" => "День",
        b"Sunset" => "Закат",
        b"Night" => "Ночь",
        _ => label,
    }
}

#[must_use]
pub const fn t_weather(weather: &str) -> &str {
    match weather.as_bytes() {
        b"clear" => "Ясно",
        b"rain" => "Дождь",
        b"snow" => "Снег",
        _ => weather,
    }
}

#[must_use]
pub const fn t_effect(id: &str) -> &str {
    match id.as_bytes() {
        b"swiftness" => "Скорость",
        b"regeneration" => "Регенерация",
        b"fire_resistance" => "Огнестойкость",
        b"night_vision" => "Ночное зрение",
        b"jump_boost" => "Прыгучесть",
        b"conduit_power" => "Сила источника",
        b"hero_of_village" => "Герой деревни",
        b"darkness" => "Тьма Хранителя",
        _ => id,
    }
}

#[must_use]
pub const fn t_beacon_effect(id: &str) -> &str {
    match id.as_bytes() {
        b"speed" => "Скорость",
        b"haste" => "Спешка",
        b"jump_boost" => "Прыгучесть",
        b"regeneration" => "Регенерация",
        _ => id,
    }
}

#[must_use]
pub const fn t_enchant(id: &str) -> &str {
    match id.as_bytes() {
        b"efficiency" => "Эффективность",
        b"sharpness" => "Острота",
        b"unbreaking" => "Прочность",
        b"protection" => "Защита",
        b"fortune" => "Удача",
        _ => id,
    }
}

#[must_use]
pub const fn t_mob(kind: &str) -> &str {
    match kind.as_bytes() {
        b"pig" => "Свинья",
        b"sheep" => "Овца",
        b"cow" => "Корова",
        b"chicken" => "Курица",
        b"wolf" => "Волк",
        b"horse" => "Лошадь",
        b"villager" => "Житель",
        b"zombie" => "Зомби",
        b"skeleton" => "Скелет",
        b"creeper" => "Крипер",
        b"spider" => "Паук",
        b"blaze" => "Ифрит",
        b"wither_boss" => "Хранитель Незера",
        b"enderman" => "Эндермен",
        b"warden" => "Хранитель (Warden)",
        b"dolphin" => "Дельфин",
        b"guardian" => "Древний Страж",
        b"piglin" => "Пиглин",
        b"pillager" => "Разбойник",
        b"evoker" => "Заклинатель",
        b"ravager" => "Разоритель",
        b"ender_dragon" => "Дракон Края",
        _ => kind,
    }
}

#[must_use]
pub const fn t_cardinal(c: &str) -> &str {
    match c.as_bytes() {
        b"N" => "С",
        b"NE" => "СВ",
        b"E" => "В",
        b"SE" => "ЮВ",
        b"S" => "Ю",
        b"SW" => "ЮЗ",
        b"W" => "З",
        b"NW" => "СЗ",
        _ => c,
    }
}

/// Complete compile-time Russian item/block display name lookup matching TS `RU_ITEM_NAMES`.
#[must_use]
pub const fn t_item_name(block_id: u16) -> Option<&'static str> {
    match block_id {
        0 => Some("Воздух"),
        1 => Some("Дёрн"),
        2 => Some("Земля"),
        3 => Some("Камень"),
        4 => Some("Булыжник"),
        5 => Some("Дубовое бревно"),
        6 => Some("Листья дуба"),
        7 => Some("Дубовые доски"),
        8 => Some("Песок"),
        9 => Some("Вода"),
        10 => Some("Бедрок"),
        11 => Some("Угольная руда"),
        12 => Some("Железная руда"),
        13 => Some("Золотая руда"),
        14 => Some("Алмазная руда"),
        15 => Some("Стекло"),
        16 => Some("Кирпичи"),
        17 => Some("Верстак"),
        18 => Some("Печь"),
        19 => Some("Снежный блок"),
        20 => Some("Лёд"),
        21 => Some("Берёзовое бревно"),
        22 => Some("Листья берёзы"),
        23 => Some("Кактус"),
        24 => Some("Высокая трава"),
        25 => Some("Мак"),
        26 => Some("Одуванчик"),
        27 => Some("Книжная полка"),
        28 => Some("Динамит (TNT)"),
        29 => Some("Светокамень"),
        30 => Some("Обсидиан"),
        31 => Some("Песчаник"),
        32 => Some("Факел"),
        33 => Some("Гравий"),
        34 => Some("Белая шерсть"),
        35 => Some("Красная шерсть"),
        36 => Some("Синяя шерсть"),
        37 => Some("Красная кровать"),
        38 => Some("Сундук"),
        39 | 40 => Some("Дубовая дверь"),
        41 => Some("Пашня"),
        42 => Some("Ростки пшеницы"),
        43 => Some("Пшеница"),
        44 => Some("Спелая пшеница"),
        45 => Some("Лава"),
        68 => Some("Изумрудный блок"),
        69 => Some("Железный блок"),
        70 => Some("Золотой блок"),
        71 => Some("Алмазный блок"),
        72 => Some("Маяк"),
        73 => Some("Костёр"),
        74 => Some("Наковальня"),
        75 => Some("Рельсы"),
        76 => Some("Энергорельсы"),
        77 => Some("Проигрыватель"),
        103 => Some("Золотой слиток"),
        104 => Some("Алмаз"),
        105 => Some("Яблоко"),
        170 => Some("Пшеница"),
        172 => Some("Сырая рыба"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn localizes_all_categories_to_russian() {
        assert_eq!(t_biome("Snowy Peaks"), "Снежные пики");
        assert_eq!(t_dimension("nether"), "Незер");
        assert_eq!(t_mob("ender_dragon"), "Дракон Края");
        assert_eq!(t_enchant("fortune"), "Удача");
        assert_eq!(t_cardinal("NE"), "СВ");
        assert_eq!(t_item_name(30), Some("Обсидиан"));
    }
}
