//! Pure Rust starter kit definitions and Russian/English alias parser.
//! Ported 1:1 from `src/game/kits.ts`.

use crate::block_id::BlockId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum StarterKitId {
    Miner,
    Builder,
    Knight,
    Redstone,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StarterKitItem {
    pub id: BlockId,
    pub count: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StarterKitDef {
    pub id: StarterKitId,
    pub label_ru: &'static str,
    pub description_ru: &'static str,
    pub items: &'static [StarterKitItem],
}

const MINER_ITEMS: &[StarterKitItem] = &[
    StarterKitItem { id: BlockId::IRON_PICKAXE, count: 1 },
    StarterKitItem { id: BlockId::IRON_SHOVEL, count: 1 },
    StarterKitItem { id: BlockId::TORCH, count: 32 },
    StarterKitItem { id: BlockId::LADDER, count: 16 },
    StarterKitItem { id: BlockId::BREAD, count: 8 },
    StarterKitItem { id: BlockId::WATER_BUCKET, count: 1 },
];

const BUILDER_ITEMS: &[StarterKitItem] = &[
    StarterKitItem { id: BlockId::OAK_PLANKS, count: 64 },
    StarterKitItem { id: BlockId::COBBLESTONE, count: 64 },
    StarterKitItem { id: BlockId::GLASS, count: 32 },
    StarterKitItem { id: BlockId::BRICKS, count: 32 },
    StarterKitItem { id: BlockId::LANTERN, count: 16 },
    StarterKitItem { id: BlockId::OAK_STAIRS, count: 32 },
];

const KNIGHT_ITEMS: &[StarterKitItem] = &[
    StarterKitItem { id: BlockId::IRON_SWORD, count: 1 },
    StarterKitItem { id: BlockId::SHIELD, count: 1 },
    StarterKitItem { id: BlockId::BOW, count: 1 },
    StarterKitItem { id: BlockId::ARROW, count: 32 },
    StarterKitItem { id: BlockId::IRON_CHESTPLATE, count: 1 },
    StarterKitItem { id: BlockId::GOLDEN_APPLE, count: 2 },
];

const REDSTONE_ITEMS: &[StarterKitItem] = &[
    StarterKitItem { id: BlockId::REDSTONE_DUST, count: 64 },
    StarterKitItem { id: BlockId::REDSTONE_TORCH, count: 16 },
    StarterKitItem { id: BlockId::REDSTONE_REPEATER, count: 12 },
    StarterKitItem { id: BlockId::PISTON, count: 8 },
    StarterKitItem { id: BlockId::STICKY_PISTON, count: 8 },
    StarterKitItem { id: BlockId::LEVER_OFF, count: 8 },
    StarterKitItem { id: BlockId::REDSTONE_LAMP_OFF, count: 8 },
];

pub const STARTER_KITS: &[StarterKitDef] = &[
    StarterKitDef {
        id: StarterKitId::Miner,
        label_ru: "Шахтёр",
        description_ru: "Кирка, факелы, лестницы и ведро воды для спуска в пещеры",
        items: MINER_ITEMS,
    },
    StarterKitDef {
        id: StarterKitId::Builder,
        label_ru: "Строитель",
        description_ru: "Доски, булыжник, стекло, кирпичи и фонари",
        items: BUILDER_ITEMS,
    },
    StarterKitDef {
        id: StarterKitId::Knight,
        label_ru: "Рыцарь",
        description_ru: "Меч, щит, лук, броня и золотые яблоки",
        items: KNIGHT_ITEMS,
    },
    StarterKitDef {
        id: StarterKitId::Redstone,
        label_ru: "Редстоун",
        description_ru: "Пыль, повторители, поршни, рычаги и лампы",
        items: REDSTONE_ITEMS,
    },
];

#[must_use]
pub fn get_starter_kit(id: StarterKitId) -> &'static StarterKitDef {
    match id {
        StarterKitId::Miner => &STARTER_KITS[0],
        StarterKitId::Builder => &STARTER_KITS[1],
        StarterKitId::Knight => &STARTER_KITS[2],
        StarterKitId::Redstone => &STARTER_KITS[3],
    }
}

#[must_use]
pub fn parse_starter_kit_id(raw: &str) -> Option<StarterKitId> {
    match raw.trim().to_lowercase().as_str() {
        "miner" | "шахтер" | "шахтёр" | "mine" => Some(StarterKitId::Miner),
        "builder" | "строитель" | "build" => Some(StarterKitId::Builder),
        "knight" | "рыцарь" | "warrior" | "воин" => Some(StarterKitId::Knight),
        "redstone" | "редстоун" | "mech" | "механизмы" => Some(StarterKitId::Redstone),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ru_and_en_kit_aliases() {
        assert_eq!(parse_starter_kit_id("шахтёр"), Some(StarterKitId::Miner));
        assert_eq!(parse_starter_kit_id("REDSTONE"), Some(StarterKitId::Redstone));
        assert_eq!(parse_starter_kit_id("unknown"), None);
    }
}
