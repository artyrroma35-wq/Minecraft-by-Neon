//! Pure Rust WAILA-style crosshair block inspector.
//! Ported 1:1 from `src/game/blockInspector.ts`.

use crate::block_id::{
    BlockId, ToolKind, block_hardness, block_preferred_tool, item_name_ru, item_tool_kind,
};

pub const BLOCK_INSPECTOR_PREF_STORAGE_KEY: &str = "blockcraft_show_block_inspector_v1";

#[derive(Debug, Clone, PartialEq)]
pub struct BlockInspectionInfo {
    pub block_id: BlockId,
    pub name: &'static str,
    pub preferred_tool: ToolKind,
    pub preferred_tool_label: &'static str,
    pub unbreakable: bool,
    pub hardness: f32,
    pub tool_matched: bool,
    pub break_time_sec: Option<f32>,
}

#[inline]
#[must_use]
pub const fn tool_kind_label_ru(tool: ToolKind) -> &'static str {
    match tool {
        ToolKind::None => "Рука",
        ToolKind::Pickaxe => "Кирка",
        ToolKind::Axe => "Топор",
        ToolKind::Shovel => "Лопата",
        ToolKind::Sword => "Меч",
        ToolKind::Hoe => "Мотыга",
    }
}

#[must_use]
pub fn inspect_target_block(block_id: BlockId, held_item: Option<BlockId>) -> BlockInspectionInfo {
    let preferred_tool = block_preferred_tool(block_id);
    let hardness = block_hardness(block_id);
    let unbreakable = hardness < 0.0;
    let held_kind = held_item.map(item_tool_kind).unwrap_or(ToolKind::None);
    let tool_matched = preferred_tool == ToolKind::None || held_kind == preferred_tool;
    let break_time_sec = if unbreakable {
        None
    } else {
        let speed = if tool_matched && held_kind != ToolKind::None {
            4.5
        } else {
            1.0
        };
        Some((hardness / speed).max(0.05))
    };

    BlockInspectionInfo {
        block_id,
        name: item_name_ru(block_id),
        preferred_tool,
        preferred_tool_label: tool_kind_label_ru(preferred_tool),
        unbreakable,
        hardness,
        tool_matched,
        break_time_sec,
    }
}

#[must_use]
pub fn parse_block_inspector_pref(raw: Option<&str>) -> bool {
    match raw.map(str::trim) {
        Some("0" | "false" | "FALSE") => false,
        _ => true,
    }
}

#[must_use]
pub const fn serialize_block_inspector_pref(enabled: bool) -> &'static str {
    if enabled { "1" } else { "0" }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stone_prefers_pickaxe_and_bedrock_is_unbreakable() {
        let info = inspect_target_block(BlockId::STONE, Some(BlockId::IRON_PICKAXE));
        assert_eq!(info.preferred_tool_label, "Кирка");
        assert!(info.tool_matched);
        assert!(!info.unbreakable);

        let br = inspect_target_block(BlockId::BEDROCK, Some(BlockId::DIAMOND_PICKAXE));
        assert!(br.unbreakable);
        assert!(br.break_time_sec.is_none());
    }
}
