//! Pure Rust articulated third-person Player Avatar rig with equipped 3D armor tiers,
//! offhand Shield/Torch display, and Elytra wing folding/gliding pose.
//! Ported 1:1 from `src/engine/playerAvatar.ts`.

use mc_gameplay::armor::ArmorLoadout;
use mc_gameplay::block_id::BlockId;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ArmorMaterialStyle {
    pub color: u32,
    pub metalness: f32,
    pub roughness: f32,
}

#[must_use]
pub const fn armor_material_style(id: Option<BlockId>) -> Option<ArmorMaterialStyle> {
    let Some(id) = id else { return None };
    match id {
        BlockId::LEATHER_HELMET
        | BlockId::LEATHER_CHESTPLATE
        | BlockId::LEATHER_LEGGINGS
        | BlockId::LEATHER_BOOTS => Some(ArmorMaterialStyle {
            color: 0x8f5632,
            metalness: 0.06,
            roughness: 0.86,
        }),
        BlockId::IRON_HELMET
        | BlockId::IRON_CHESTPLATE
        | BlockId::IRON_LEGGINGS
        | BlockId::IRON_BOOTS => Some(ArmorMaterialStyle {
            color: 0xd0d8e2,
            metalness: 0.72,
            roughness: 0.34,
        }),
        BlockId::GOLD_HELMET
        | BlockId::GOLD_CHESTPLATE
        | BlockId::GOLD_LEGGINGS
        | BlockId::GOLD_BOOTS => Some(ArmorMaterialStyle {
            color: 0xf4c430,
            metalness: 0.82,
            roughness: 0.26,
        }),
        BlockId::DIAMOND_HELMET
        | BlockId::DIAMOND_CHESTPLATE
        | BlockId::DIAMOND_LEGGINGS
        | BlockId::DIAMOND_BOOTS => Some(ArmorMaterialStyle {
            color: 0x38e8f2,
            metalness: 0.58,
            roughness: 0.22,
        }),
        BlockId::NETHERITE_HELMET
        | BlockId::NETHERITE_CHESTPLATE
        | BlockId::NETHERITE_LEGGINGS
        | BlockId::NETHERITE_BOOTS => Some(ArmorMaterialStyle {
            color: 0x443a3b,
            metalness: 0.78,
            roughness: 0.30,
        }),
        _ => None,
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PlayerAvatarRig {
    pub visible: bool,
    pub position: [f32; 3],
    pub yaw: f32,
    pub head_pitch: f32,
    pub left_arm_rot_x: f32,
    pub right_arm_rot_x: f32,
    pub left_leg_rot_x: f32,
    pub right_leg_rot_x: f32,
    pub helmet_style: Option<ArmorMaterialStyle>,
    pub chestplate_style: Option<ArmorMaterialStyle>,
    pub leggings_style: Option<ArmorMaterialStyle>,
    pub boots_style: Option<ArmorMaterialStyle>,
    pub elytra_visible: bool,
    pub elytra_left_rot_z: f32,
    pub elytra_left_rot_x: f32,
    pub elytra_right_rot_z: f32,
    pub elytra_right_rot_x: f32,
    pub offhand_shield_visible: bool,
    pub offhand_torch_visible: bool,
}

impl Default for PlayerAvatarRig {
    fn default() -> Self {
        Self::new()
    }
}

impl PlayerAvatarRig {
    #[must_use]
    pub const fn new() -> Self {
        Self {
            visible: false,
            position: [0.0; 3],
            yaw: 0.0,
            head_pitch: 0.0,
            left_arm_rot_x: 0.0,
            right_arm_rot_x: 0.0,
            left_leg_rot_x: 0.0,
            right_leg_rot_x: 0.0,
            helmet_style: None,
            chestplate_style: None,
            leggings_style: None,
            boots_style: None,
            elytra_visible: false,
            elytra_left_rot_z: -0.14,
            elytra_left_rot_x: 0.12,
            elytra_right_rot_z: 0.14,
            elytra_right_rot_x: 0.12,
            offhand_shield_visible: false,
            offhand_torch_visible: false,
        }
    }

    pub fn update_armor(&mut self, loadout: &ArmorLoadout) {
        self.helmet_style = armor_material_style(loadout.helmet);
        let is_elytra = loadout.chestplate == Some(BlockId::ELYTRA);
        self.chestplate_style = if is_elytra {
            None
        } else {
            armor_material_style(loadout.chestplate)
        };
        self.elytra_visible = is_elytra;
        self.leggings_style = armor_material_style(loadout.leggings);
        self.boots_style = armor_material_style(loadout.boots);
    }

    pub fn set_gliding(&mut self, gliding: bool) {
        if !self.elytra_visible {
            return;
        }
        self.elytra_left_rot_z = if gliding { -1.05 } else { -0.14 };
        self.elytra_left_rot_x = if gliding { 0.35 } else { 0.12 };
        self.elytra_right_rot_z = if gliding { 1.05 } else { 0.14 };
        self.elytra_right_rot_x = if gliding { 0.35 } else { 0.12 };
    }

    pub fn update_offhand(&mut self, item_id: Option<BlockId>) {
        self.offhand_shield_visible = item_id == Some(BlockId::SHIELD);
        self.offhand_torch_visible = matches!(
            item_id,
            Some(BlockId::TORCH | BlockId::LANTERN | BlockId::GLOWSTONE | BlockId::CAMPFIRE)
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn toggles_armor_elytra_and_offhand_visuals() {
        let mut rig = PlayerAvatarRig::new();
        rig.update_armor(&ArmorLoadout {
            helmet: Some(BlockId::DIAMOND_HELMET),
            chestplate: Some(BlockId::ELYTRA),
            leggings: None,
            boots: Some(BlockId::IRON_BOOTS),
        });
        assert!(rig.helmet_style.is_some());
        assert!(rig.chestplate_style.is_none());
        assert!(rig.elytra_visible);
        rig.set_gliding(true);
        assert!((rig.elytra_right_rot_z - 1.05).abs() < 1e-6);

        rig.update_offhand(Some(BlockId::SHIELD));
        assert!(rig.offhand_shield_visible);
        assert!(!rig.offhand_torch_visible);
    }
}
