//! Pure Rust creative builder tools, 10 procedural structure blueprints, terraforming volumes
//! (platform/sphere/pyramid), middle-click pick-block resolution, and undo history stack
//! ported 1:1 from `src/game/builderTools.ts` (839 lines).

use crate::block_id::{BlockId, InventorySlot};

/// Supported instant structure blueprints.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum BlueprintId {
    House,
    WatchTower,
    Bridge,
    Greenhouse,
    Portal,
    BeaconPyramid,
    Fountain,
    Camp,
    Bunker,
    Arch,
}

/// Relative voxel inside a blueprint.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BlueprintVoxel {
    pub dx: i32,
    pub dy: i32,
    pub dz: i32,
    pub block: BlockId,
}

/// Blueprint catalog metadata.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BlueprintMeta {
    pub id: BlueprintId,
    pub key: &'static str,
    pub name_ru: &'static str,
    pub width: u32,
    pub height: u32,
    pub depth: u32,
}

/// One reversible world block edit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorldVoxelEdit {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub before: BlockId,
    pub after: BlockId,
}

/// A named undo transaction.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UndoBatch {
    pub label: String,
    pub edits: Vec<WorldVoxelEdit>,
}

/// Outcome of middle-click / pick-block action.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PickBlockResult {
    SelectHotbar(usize),
    SwapFromInventory { from_slot: usize, to_hotbar: usize },
    CreativePlaceInHotbar { slot: usize, block: BlockId },
    Unavailable,
}

pub const BLUEPRINT_LIST: &[BlueprintMeta] = &[
    BlueprintMeta { id: BlueprintId::House, key: "house", name_ru: "Уютный дом", width: 7, height: 6, depth: 7 },
    BlueprintMeta { id: BlueprintId::WatchTower, key: "tower", name_ru: "Сторожевая башня", width: 5, height: 12, depth: 5 },
    BlueprintMeta { id: BlueprintId::Bridge, key: "bridge", name_ru: "Каменный мост", width: 5, height: 3, depth: 11 },
    BlueprintMeta { id: BlueprintId::Greenhouse, key: "greenhouse", name_ru: "Теплица", width: 7, height: 5, depth: 7 },
    BlueprintMeta { id: BlueprintId::Portal, key: "portal", name_ru: "Портал Незера", width: 4, height: 5, depth: 1 },
    BlueprintMeta { id: BlueprintId::BeaconPyramid, key: "beacon", name_ru: "Пирамида маяка", width: 5, height: 3, depth: 5 },
    BlueprintMeta { id: BlueprintId::Fountain, key: "fountain", name_ru: "Фонтан", width: 5, height: 4, depth: 5 },
    BlueprintMeta { id: BlueprintId::Camp, key: "camp", name_ru: "Походный лагерь", width: 5, height: 3, depth: 5 },
    BlueprintMeta { id: BlueprintId::Bunker, key: "bunker", name_ru: "Обсидиановый бункер", width: 7, height: 5, depth: 7 },
    BlueprintMeta { id: BlueprintId::Arch, key: "arch", name_ru: "Триумфальная арка", width: 7, height: 6, depth: 3 },
];

/// Parses user text / slash command token into a `BlueprintId`.
#[must_use]
pub fn parse_blueprint_id(raw: &str) -> Option<BlueprintId> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "house" | "дом" | "cabin" => Some(BlueprintId::House),
        "tower" | "watchtower" | "башня" => Some(BlueprintId::WatchTower),
        "bridge" | "мост" => Some(BlueprintId::Bridge),
        "greenhouse" | "теплица" => Some(BlueprintId::Greenhouse),
        "portal" | "nether" | "портал" => Some(BlueprintId::Portal),
        "beacon" | "маяк" => Some(BlueprintId::BeaconPyramid),
        "fountain" | "фонтан" => Some(BlueprintId::Fountain),
        "camp" | "лагерь" => Some(BlueprintId::Camp),
        "bunker" | "бункер" => Some(BlueprintId::Bunker),
        "arch" | "арка" => Some(BlueprintId::Arch),
        _ => None,
    }
}

/// Parses terraforming block name into a `BlockId`.
#[must_use]
pub fn parse_terraforming_block(raw: &str) -> Option<BlockId> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "air" | "воздух" => Some(BlockId::AIR),
        "stone" | "камень" => Some(BlockId::STONE),
        "cobble" | "cobblestone" | "булыжник" => Some(BlockId::COBBLESTONE),
        "grass" | "трава" => Some(BlockId::GRASS),
        "dirt" | "земля" => Some(BlockId::DIRT),
        "sand" | "песок" => Some(BlockId::SAND),
        "sandstone" | "песчаник" => Some(BlockId::SANDSTONE),
        "planks" | "wood" | "доски" => Some(BlockId::OAK_PLANKS),
        "glass" | "стекло" => Some(BlockId::GLASS),
        "bricks" | "кирпич" => Some(BlockId::BRICKS),
        "obsidian" | "обсидиан" => Some(BlockId::OBSIDIAN),
        "water" | "вода" => Some(BlockId::WATER),
        "lava" | "лава" => Some(BlockId::LAVA),
        "snow" | "снег" => Some(BlockId::SNOW),
        "quartz" | "end_stone" => Some(BlockId::END_STONE),
        "diamond" | "алмаз" => Some(BlockId::DIAMOND_BLOCK),
        "gold" | "золото" => Some(BlockId::GOLD_BLOCK),
        "iron" | "железо" => Some(BlockId::IRON_BLOCK),
        "glowstone" | "свет" => Some(BlockId::GLOWSTONE),
        _ => None,
    }
}

/// Resolves middle-click pick-block against hotbar (0..9) and main inventory (9..36).
#[must_use]
pub fn resolve_pick_block_action(
    target: BlockId,
    slots: &[Option<InventorySlot>],
    selected_hotbar: usize,
    creative: bool,
) -> PickBlockResult {
    if target == BlockId::AIR {
        return PickBlockResult::Unavailable;
    }
    for (i, slot) in slots.iter().take(9).enumerate() {
        if slot.as_ref().is_some_and(|s| s.id == target && s.count > 0) {
            return PickBlockResult::SelectHotbar(i);
        }
    }
    for (i, slot) in slots.iter().enumerate().skip(9) {
        if slot.as_ref().is_some_and(|s| s.id == target && s.count > 0) {
            return PickBlockResult::SwapFromInventory {
                from_slot: i,
                to_hotbar: selected_hotbar.min(8),
            };
        }
    }
    if creative {
        return PickBlockResult::CreativePlaceInHotbar {
            slot: selected_hotbar.min(8),
            block: target,
        };
    }
    PickBlockResult::Unavailable
}

/// Generates a rectangular platform / volume of blocks centered on `(cx, y, cz)`.
#[must_use]
pub fn compute_fill_platform_blocks(
    cx: i32,
    y: i32,
    cz: i32,
    radius_x: i32,
    radius_z: i32,
    height: i32,
    block: BlockId,
) -> Vec<(i32, i32, i32, BlockId)> {
    let rx = radius_x.clamp(0, 24);
    let rz = radius_z.clamp(0, 24);
    let h = height.clamp(1, 24);
    let mut out = Vec::with_capacity(((2 * rx + 1) * (2 * rz + 1) * h) as usize);
    for dy in 0..h {
        for dz in -rz..=rz {
            for dx in -rx..=rx {
                out.push((cx + dx, y + dy, cz + dz, block));
            }
        }
    }
    out
}

/// Generates a solid or hollow voxel sphere centered on `(cx, cy, cz)`.
#[must_use]
pub fn compute_sphere_blocks(
    cx: i32,
    cy: i32,
    cz: i32,
    radius: i32,
    block: BlockId,
    hollow: bool,
) -> Vec<(i32, i32, i32, BlockId)> {
    let r = radius.clamp(1, 18);
    let r2 = (r as f32 + 0.35).powi(2);
    let inner2 = ((r - 1).max(0) as f32 - 0.15).max(0.0).powi(2);
    let mut out = Vec::new();
    for dy in -r..=r {
        for dz in -r..=r {
            for dx in -r..=r {
                let d2 = (dx * dx + dy * dy + dz * dz) as f32;
                if d2 <= r2 && (!hollow || d2 >= inner2) {
                    out.push((cx + dx, cy + dy, cz + dz, block));
                }
            }
        }
    }
    out
}

/// Generates a stepped pyramid starting at `(cx, base_y, cz)`.
#[must_use]
pub fn compute_pyramid_blocks(
    cx: i32,
    base_y: i32,
    cz: i32,
    height: i32,
    block: BlockId,
    hollow: bool,
) -> Vec<(i32, i32, i32, BlockId)> {
    let h = height.clamp(1, 20);
    let mut out = Vec::new();
    for dy in 0..h {
        let r = h - 1 - dy;
        for dz in -r..=r {
            for dx in -r..=r {
                if !hollow || dx.abs() == r || dz.abs() == r || dy == 0 {
                    out.push((cx + dx, base_y + dy, cz + dz, block));
                }
            }
        }
    }
    out
}

/// Builds relative blueprint voxels for one of the 10 structures.
#[must_use]
pub fn build_blueprint_voxels(id: BlueprintId) -> Vec<BlueprintVoxel> {
    let mut v = Vec::new();
    match id {
        BlueprintId::House => {
            for dz in -3..=3 {
                for dx in -3..=3 {
                    v.push(BlueprintVoxel { dx, dy: 0, dz, block: BlockId::OAK_PLANKS });
                    let wall = dx.abs() == 3 || dz.abs() == 3;
                    for dy in 1..=3 {
                        if wall {
                            let corner = dx.abs() == 3 && dz.abs() == 3;
                            let door = dz == 3 && dx == 0 && dy <= 2;
                            let window = dy == 2 && (dx == 0 || dz == 0) && !door;
                            let block = if door {
                                if dy == 1 { BlockId::DOOR_CLOSED } else { BlockId::AIR }
                            } else if corner {
                                BlockId::OAK_LOG
                            } else if window {
                                BlockId::GLASS
                            } else {
                                BlockId::OAK_PLANKS
                            };
                            v.push(BlueprintVoxel { dx, dy, dz, block });
                        } else {
                            v.push(BlueprintVoxel { dx, dy, dz, block: BlockId::AIR });
                        }
                    }
                    v.push(BlueprintVoxel { dx, dy: 4, dz, block: BlockId::OAK_SLAB });
                }
            }
            v.push(BlueprintVoxel { dx: -2, dy: 1, dz: -2, block: BlockId::CRAFTING_TABLE });
            v.push(BlueprintVoxel { dx: -1, dy: 1, dz: -2, block: BlockId::FURNACE });
            v.push(BlueprintVoxel { dx: 2, dy: 1, dz: -2, block: BlockId::CHEST });
            v.push(BlueprintVoxel { dx: 0, dy: 3, dz: 0, block: BlockId::LANTERN });
        }
        BlueprintId::WatchTower => {
            for dy in 0i32..10 {
                for dz in -2i32..=2 {
                    for dx in -2i32..=2 {
                        let edge = dx.abs() == 2 || dz.abs() == 2;
                        if dy == 0 || dy == 9 || edge {
                            let b = if dy == 9 && (dx + dz) % 2 == 0 && edge {
                                BlockId::COBBLESTONE
                            } else if dx.abs() == 2 && dz.abs() == 2 {
                                BlockId::OAK_LOG
                            } else {
                                BlockId::STONE
                            };
                            v.push(BlueprintVoxel { dx, dy, dz, block: b });
                        } else if dx == 0 && dz == -1 {
                            v.push(BlueprintVoxel { dx, dy, dz, block: BlockId::LADDER });
                        } else {
                            v.push(BlueprintVoxel { dx, dy, dz, block: BlockId::AIR });
                        }
                    }
                }
            }
            v.push(BlueprintVoxel { dx: 0, dy: 10, dz: 0, block: BlockId::TORCH });
        }
        BlueprintId::Bridge => {
            for dz in -5..=5 {
                for dx in -2..=2 {
                    v.push(BlueprintVoxel { dx, dy: 0, dz, block: BlockId::COBBLESTONE });
                    if dx.abs() == 2 {
                        v.push(BlueprintVoxel { dx, dy: 1, dz, block: BlockId::OAK_FENCE });
                        if dz % 4 == 0 {
                            v.push(BlueprintVoxel { dx, dy: 2, dz, block: BlockId::LANTERN });
                        }
                    }
                }
            }
        }
        BlueprintId::Greenhouse => {
            for dz in -3..=3 {
                for dx in -3..=3 {
                    let soil = if dx == 0 && dz == 0 { BlockId::WATER } else { BlockId::FARMLAND };
                    v.push(BlueprintVoxel { dx, dy: 0, dz, block: soil });
                    let edge = dx.abs() == 3 || dz.abs() == 3;
                    for dy in 1..=3 {
                        if edge {
                            v.push(BlueprintVoxel { dx, dy, dz, block: BlockId::GLASS });
                        } else if dy == 1 && !(dx == 0 && dz == 0) {
                            v.push(BlueprintVoxel { dx, dy, dz, block: BlockId::WHEAT_STAGE_2 });
                        }
                    }
                    v.push(BlueprintVoxel { dx, dy: 4, dz, block: BlockId::GLASS });
                }
            }
        }
        BlueprintId::Portal => {
            for dy in 0..5 {
                for dx in 0..4 {
                    let frame = dx == 0 || dx == 3 || dy == 0 || dy == 4;
                    let block = if frame { BlockId::OBSIDIAN } else { BlockId::NETHER_PORTAL };
                    v.push(BlueprintVoxel { dx: dx - 1, dy, dz: 0, block });
                }
            }
        }
        BlueprintId::BeaconPyramid => {
            for dz in -2..=2 {
                for dx in -2..=2 {
                    v.push(BlueprintVoxel { dx, dy: 0, dz, block: BlockId::IRON_BLOCK });
                }
            }
            for dz in -1..=1 {
                for dx in -1..=1 {
                    v.push(BlueprintVoxel { dx, dy: 1, dz, block: BlockId::GOLD_BLOCK });
                }
            }
            v.push(BlueprintVoxel { dx: 0, dy: 2, dz: 0, block: BlockId::BEACON });
        }
        BlueprintId::Fountain => {
            for dz in -2i32..=2 {
                for dx in -2i32..=2 {
                    let rim = dx.abs() == 2 || dz.abs() == 2;
                    v.push(BlueprintVoxel { dx, dy: 0, dz, block: BlockId::STONE });
                    v.push(BlueprintVoxel {
                        dx,
                        dy: 1,
                        dz,
                        block: if rim { BlockId::COBBLESTONE } else { BlockId::WATER },
                    });
                }
            }
            v.push(BlueprintVoxel { dx: 0, dy: 2, dz: 0, block: BlockId::STONE });
            v.push(BlueprintVoxel { dx: 0, dy: 3, dz: 0, block: BlockId::WATER });
        }
        BlueprintId::Camp => {
            v.push(BlueprintVoxel { dx: 0, dy: 0, dz: 0, block: BlockId::CAMPFIRE });
            v.push(BlueprintVoxel { dx: -2, dy: 0, dz: 0, block: BlockId::OAK_LOG });
            v.push(BlueprintVoxel { dx: 2, dy: 0, dz: 0, block: BlockId::OAK_LOG });
            v.push(BlueprintVoxel { dx: 0, dy: 0, dz: -2, block: BlockId::BED });
            v.push(BlueprintVoxel { dx: 1, dy: 0, dz: -2, block: BlockId::CHEST });
            v.push(BlueprintVoxel { dx: -1, dy: 0, dz: -2, block: BlockId::CRAFTING_TABLE });
        }
        BlueprintId::Bunker => {
            for dy in 0i32..5 {
                for dz in -3i32..=3 {
                    for dx in -3i32..=3 {
                        let shell = dy == 0 || dy == 4 || dx.abs() == 3 || dz.abs() == 3;
                        let block = if shell { BlockId::OBSIDIAN } else { BlockId::AIR };
                        v.push(BlueprintVoxel { dx, dy, dz, block });
                    }
                }
            }
            v.push(BlueprintVoxel { dx: 0, dy: 1, dz: 3, block: BlockId::DOOR_CLOSED });
            v.push(BlueprintVoxel { dx: 0, dy: 3, dz: 0, block: BlockId::SEA_LANTERN });
        }
        BlueprintId::Arch => {
            for dy in 0i32..6 {
                for dz in -1i32..=1 {
                    for dx in -3i32..=3 {
                        let pillar = dx.abs() >= 2;
                        let crown = dy >= 4;
                        if pillar || crown {
                            v.push(BlueprintVoxel { dx, dy, dz, block: BlockId::SANDSTONE });
                        }
                    }
                }
            }
        }
    }
    v
}

/// Transforms a blueprint to world coordinates rotated in 90-degree increments (`rot90` in `0..4`).
#[must_use]
pub fn compute_blueprint_world_blocks(
    id: BlueprintId,
    origin_x: i32,
    origin_y: i32,
    origin_z: i32,
    rot90: u8,
) -> Vec<(i32, i32, i32, BlockId)> {
    let r = rot90 % 4;
    build_blueprint_voxels(id)
        .into_iter()
        .map(|bv| {
            let (rx, rz) = match r {
                1 => (-bv.dz, bv.dx),
                2 => (-bv.dx, -bv.dz),
                3 => (bv.dz, -bv.dx),
                _ => (bv.dx, bv.dz),
            };
            (origin_x + rx, origin_y + bv.dy, origin_z + rz, bv.block)
        })
        .collect()
}

/// Bounded undo stack for creative building sessions.
#[derive(Debug, Clone, Default)]
pub struct BuilderUndoStack {
    batches: Vec<UndoBatch>,
    max_history: usize,
}

impl BuilderUndoStack {
    #[must_use]
    pub fn new(max_history: usize) -> Self {
        Self {
            batches: Vec::new(),
            max_history: max_history.max(1),
        }
    }

    pub fn push(&mut self, batch: UndoBatch) {
        if batch.edits.is_empty() {
            return;
        }
        if self.batches.len() >= self.max_history {
            self.batches.remove(0);
        }
        self.batches.push(batch);
    }

    pub fn pop(&mut self) -> Option<UndoBatch> {
        self.batches.pop()
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.batches.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.batches.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blueprints_and_volumes_generate_valid_voxels() {
        assert_eq!(parse_blueprint_id("башня"), Some(BlueprintId::WatchTower));
        assert_eq!(parse_terraforming_block("обсидиан"), Some(BlockId::OBSIDIAN));

        let house = compute_blueprint_world_blocks(BlueprintId::House, 10, 64, 10, 1);
        assert!(house.len() > 150);

        let sphere = compute_sphere_blocks(0, 64, 0, 4, BlockId::GLASS, true);
        let solid = compute_sphere_blocks(0, 64, 0, 4, BlockId::GLASS, false);
        assert!(sphere.len() < solid.len());
        assert!(!sphere.is_empty());

        let pyramid = compute_pyramid_blocks(0, 64, 0, 5, BlockId::SANDSTONE, false);
        assert_eq!(pyramid.len(), 9 * 9 + 7 * 7 + 5 * 5 + 3 * 3 + 1);
    }

    #[test]
    fn pick_block_and_undo_stack_work() {
        let mut slots = vec![None; 36];
        slots[2] = Some(InventorySlot::new(BlockId::STONE, 10));
        slots[15] = Some(InventorySlot::new(BlockId::GLASS, 5));

        assert_eq!(
            resolve_pick_block_action(BlockId::STONE, &slots, 0, false),
            PickBlockResult::SelectHotbar(2)
        );
        assert_eq!(
            resolve_pick_block_action(BlockId::GLASS, &slots, 4, false),
            PickBlockResult::SwapFromInventory { from_slot: 15, to_hotbar: 4 }
        );
        assert_eq!(
            resolve_pick_block_action(BlockId::OBSIDIAN, &slots, 1, true),
            PickBlockResult::CreativePlaceInHotbar { slot: 1, block: BlockId::OBSIDIAN }
        );

        let mut undo = BuilderUndoStack::new(2);
        undo.push(UndoBatch {
            label: "fill".into(),
            edits: vec![WorldVoxelEdit { x: 0, y: 1, z: 0, before: BlockId::AIR, after: BlockId::STONE }],
        });
        assert_eq!(undo.len(), 1);
        assert_eq!(undo.pop().unwrap().label, "fill");
    }
}
