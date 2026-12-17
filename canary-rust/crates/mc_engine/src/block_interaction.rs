//! Pure Rust block interaction, mining, placement, and functional-block dispatch system
//! ported 1:1 from `src/engine/systems/blockInteractionSystem.ts` (1,085 lines).

use mc_gameplay::block_id::{BlockId, EnchantmentId, InventorySlot, ToolKind};
use mc_gameplay::blocks_registry::{
    get_block_meta, get_mining_duration, is_block_id_placeable, toggle_door_block,
};

/// Modal screen requested when right-clicking a functional block.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum FunctionalModal {
    CraftingTable,
    Furnace,
    Chest(i32, i32, i32),
    EnchantingTable,
    Anvil,
    SmithingTable,
    Beacon(i32, i32, i32),
}

/// Action/effect emitted by a block right-click or mine completion.
#[derive(Debug, Clone, PartialEq)]
pub enum InteractionOutcome {
    None,
    OpenModal(FunctionalModal),
    SetBlock { x: i32, y: i32, z: i32, block: BlockId },
    SpawnDrop { x: i32, y: i32, z: i32, item: BlockId, count: u32 },
    SetSpawnPoint { x: i32, y: i32, z: i32 },
    ToggleRedstone { x: i32, y: i32, z: i32, powered: bool },
    IgniteNetherPortal { x: i32, y: i32, z: i32 },
    ActivateEndPortal { x: i32, y: i32, z: i32 },
    PlayJukebox { x: i32, y: i32, z: i32, disc: BlockId },
    ConsumeHeldItem(u32),
    ReplaceHeldItem(BlockId),
    Toast(String),
}

/// Active block-breaking state for smooth left-click mining progression.
#[derive(Debug, Clone, Default)]
pub struct MiningProgressState {
    pub target: Option<(i32, i32, i32)>,
    pub elapsed: f32,
    pub duration: f32,
    pub crack_stage: u8, // 0..=9
}

impl MiningProgressState {
    pub fn reset(&mut self) {
        self.target = None;
        self.elapsed = 0.0;
        self.duration = 0.0;
        self.crack_stage = 0;
    }

    /// Advances mining for `dt` seconds. Returns `true` on the frame the block finishes breaking.
    pub fn tick_mine(
        &mut self,
        pos: (i32, i32, i32),
        block: BlockId,
        held: Option<&InventorySlot>,
        creative: bool,
        dt: f32,
    ) -> bool {
        if block == BlockId::AIR {
            self.reset();
            return false;
        }
        let held_id = held.map_or(BlockId::AIR, |s| s.id);
        let enchant = held.and_then(|s| s.meta.as_ref()?.enchant);
        let dur = get_mining_duration(block, held_id, enchant, creative);
        if dur.is_infinite() {
            self.reset();
            return false;
        }
        if self.target != Some(pos) {
            self.target = Some(pos);
            self.elapsed = 0.0;
            self.duration = dur;
        } else {
            self.duration = dur;
        }
        self.elapsed += dt.max(0.0);
        let frac = (self.elapsed / self.duration.max(0.01)).clamp(0.0, 1.0);
        self.crack_stage = (frac * 9.0).floor() as u8;
        if self.elapsed >= self.duration {
            self.reset();
            return true;
        }
        false
    }
}

/// Computes block break drops including Fortune enchantment bonus.
#[must_use]
pub fn compute_block_break_drops(
    block: BlockId,
    held: Option<&InventorySlot>,
    rng_seed: u32,
) -> Option<(BlockId, u32)> {
    let meta = get_block_meta(block);
    if meta.drop_id == BlockId::AIR || meta.drop_count == 0 {
        return None;
    }
    let mut count = meta.drop_count as u32;
    let fortune_lvl = held
        .and_then(|s| s.meta.as_ref()?.enchant)
        .and_then(|(e, lvl)| (e == EnchantmentId::Fortune).then_some(lvl))
        .unwrap_or(0);
    if fortune_lvl > 0
        && matches!(
            block,
            BlockId::COAL_ORE
                | BlockId::DIAMOND_ORE
                | BlockId::EMERALD_ORE
                | BlockId::REDSTONE_ORE
                | BlockId::QUARTZ_ORE
                | BlockId::AMETHYST_CLUSTER
        )
    {
        let bonus = rng_seed % (fortune_lvl as u32 + 1);
        count += bonus;
    }
    Some((meta.drop_id, count))
}

/// Resolves right-click interaction on block `(x, y, z)` with adjacent placement cell `(px, py, pz)`.
#[allow(clippy::too_many_arguments)]
#[must_use]
pub fn resolve_block_right_click(
    x: i32,
    y: i32,
    z: i32,
    target_block: BlockId,
    place_pos: (i32, i32, i32),
    held_item: BlockId,
    sneaking: bool,
    player_aabb_overlaps_place: bool,
) -> Vec<InteractionOutcome> {
    let mut out = Vec::new();

    // 1. Functional block interaction (skipped if sneaking with a placeable block)
    if !sneaking {
        match target_block {
            BlockId::CRAFTING_TABLE => {
                out.push(InteractionOutcome::OpenModal(FunctionalModal::CraftingTable));
                return out;
            }
            BlockId::FURNACE => {
                out.push(InteractionOutcome::OpenModal(FunctionalModal::Furnace));
                return out;
            }
            BlockId::CHEST => {
                out.push(InteractionOutcome::OpenModal(FunctionalModal::Chest(x, y, z)));
                return out;
            }
            BlockId::ENCHANTING_TABLE => {
                out.push(InteractionOutcome::OpenModal(FunctionalModal::EnchantingTable));
                return out;
            }
            BlockId::ANVIL => {
                out.push(InteractionOutcome::OpenModal(FunctionalModal::Anvil));
                return out;
            }
            BlockId::SMITHING_TABLE => {
                out.push(InteractionOutcome::OpenModal(FunctionalModal::SmithingTable));
                return out;
            }
            BlockId::BEACON => {
                out.push(InteractionOutcome::OpenModal(FunctionalModal::Beacon(x, y, z)));
                return out;
            }
            BlockId::BED => {
                out.push(InteractionOutcome::SetSpawnPoint { x, y: y + 1, z });
                out.push(InteractionOutcome::Toast("Точка возрождения установлена".into()));
                return out;
            }
            BlockId::DOOR_CLOSED | BlockId::DOOR_OPEN => {
                if let Some(next) = toggle_door_block(target_block) {
                    out.push(InteractionOutcome::SetBlock { x, y, z, block: next });
                }
                return out;
            }
            BlockId::LEVER_OFF => {
                out.push(InteractionOutcome::SetBlock { x, y, z, block: BlockId::LEVER_ON });
                out.push(InteractionOutcome::ToggleRedstone { x, y, z, powered: true });
                return out;
            }
            BlockId::LEVER_ON => {
                out.push(InteractionOutcome::SetBlock { x, y, z, block: BlockId::LEVER_OFF });
                out.push(InteractionOutcome::ToggleRedstone { x, y, z, powered: false });
                return out;
            }
            BlockId::STONE_BUTTON => {
                out.push(InteractionOutcome::SetBlock {
                    x,
                    y,
                    z,
                    block: BlockId::STONE_BUTTON_PRESSED,
                });
                out.push(InteractionOutcome::ToggleRedstone { x, y, z, powered: true });
                return out;
            }
            BlockId::JUKEBOX
                if matches!(held_item, BlockId::DISC_CAT | BlockId::DISC_STAL | BlockId::DISC_PIGSTEP) =>
            {
                out.push(InteractionOutcome::PlayJukebox { x, y, z, disc: held_item });
                return out;
            }
            BlockId::END_PORTAL_FRAME if held_item == BlockId::EYE_OF_ENDER => {
                out.push(InteractionOutcome::SetBlock {
                    x,
                    y,
                    z,
                    block: BlockId::END_PORTAL_FRAME_EYE,
                });
                out.push(InteractionOutcome::ConsumeHeldItem(1));
                out.push(InteractionOutcome::ActivateEndPortal { x, y, z });
                return out;
            }
            _ => {}
        }
    }

    // 2. Special item uses (Flint & Steel, Hoe, Buckets, Seeds)
    match held_item {
        BlockId::FLINT_AND_STEEL if target_block == BlockId::OBSIDIAN => {
            out.push(InteractionOutcome::IgniteNetherPortal {
                x: place_pos.0,
                y: place_pos.1,
                z: place_pos.2,
            });
            return out;
        }
        BlockId::WOOD_HOE | BlockId::STONE_HOE | BlockId::IRON_HOE
            if matches!(target_block, BlockId::GRASS | BlockId::DIRT) =>
        {
            out.push(InteractionOutcome::SetBlock {
                x,
                y,
                z,
                block: BlockId::FARMLAND,
            });
            return out;
        }
        BlockId::WHEAT_SEEDS if target_block == BlockId::FARMLAND => {
            out.push(InteractionOutcome::SetBlock {
                x,
                y: y + 1,
                z,
                block: BlockId::WHEAT_STAGE_0,
            });
            out.push(InteractionOutcome::ConsumeHeldItem(1));
            return out;
        }
        BlockId::WATER_BUCKET => {
            out.push(InteractionOutcome::SetBlock {
                x: place_pos.0,
                y: place_pos.1,
                z: place_pos.2,
                block: BlockId::WATER,
            });
            out.push(InteractionOutcome::ReplaceHeldItem(BlockId::BUCKET_EMPTY));
            return out;
        }
        BlockId::LAVA_BUCKET => {
            out.push(InteractionOutcome::SetBlock {
                x: place_pos.0,
                y: place_pos.1,
                z: place_pos.2,
                block: BlockId::LAVA,
            });
            out.push(InteractionOutcome::ReplaceHeldItem(BlockId::BUCKET_EMPTY));
            return out;
        }
        BlockId::BUCKET_EMPTY if matches!(target_block, BlockId::WATER | BlockId::LAVA) => {
            let filled = if target_block == BlockId::WATER {
                BlockId::WATER_BUCKET
            } else {
                BlockId::LAVA_BUCKET
            };
            out.push(InteractionOutcome::SetBlock { x, y, z, block: BlockId::AIR });
            out.push(InteractionOutcome::ReplaceHeldItem(filled));
            return out;
        }
        _ => {}
    }

    // 3. Standard block placement
    if is_block_id_placeable(held_item) && !player_aabb_overlaps_place {
        let meta = get_block_meta(held_item);
        if meta.tool_kind == ToolKind::None {
            out.push(InteractionOutcome::SetBlock {
                x: place_pos.0,
                y: place_pos.1,
                z: place_pos.2,
                block: held_item,
            });
            out.push(InteractionOutcome::ConsumeHeldItem(1));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use mc_gameplay::block_id::ItemMeta;

    #[test]
    fn mining_progress_fortune_drops_and_interactions_work() {
        let pick = InventorySlot::with_meta(
            BlockId::DIAMOND_PICKAXE,
            1,
            ItemMeta {
                enchant: Some((EnchantmentId::Fortune, 3)),
                ..ItemMeta::default()
            },
        );
        let mut prog = MiningProgressState::default();
        let mut broke = false;
        for _ in 0..30 {
            if prog.tick_mine((1, 10, 1), BlockId::DIAMOND_ORE, Some(&pick), false, 0.05) {
                broke = true;
                break;
            }
        }
        assert!(broke);
        let (drop, count) = compute_block_break_drops(BlockId::DIAMOND_ORE, Some(&pick), 3).unwrap();
        assert_eq!(drop, BlockId::DIAMOND);
        assert_eq!(count, 4);

        let evs = resolve_block_right_click(
            0, 64, 0,
            BlockId::OBSIDIAN,
            (0, 65, 0),
            BlockId::FLINT_AND_STEEL,
            false,
            false,
        );
        assert!(matches!(evs.as_slice(), [InteractionOutcome::IgniteNetherPortal { y: 65, .. }]));

        let modal = resolve_block_right_click(
            2, 64, 2,
            BlockId::SMITHING_TABLE,
            (2, 65, 2),
            BlockId::STONE,
            false,
            false,
        );
        assert_eq!(modal, vec![InteractionOutcome::OpenModal(FunctionalModal::SmithingTable)]);
    }
}
