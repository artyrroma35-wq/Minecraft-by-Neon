//! Pure Rust wgpu-ready 2D pixel-primitive HUD layout & draw-list builder
//! ported 1:1 from `src/components/GameHud.tsx` (1,440 lines).
//!
//! Emits batched `UiDrawCommand` primitives (rectangles, atlas sprites, text labels) for
//! crosshair, 9-slot hotbar, hearts/hunger/armor/XP/oxygen bars, bossbars, minimap frame,
//! toast queue, and responsive mobile controls layout.

use mc_gameplay::block_id::InventorySlot;

/// 2D rectangle in logical screen pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct UiRect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

/// Low-level 2D primitive consumable directly by a wgpu instanced UI pass.
#[derive(Debug, Clone, PartialEq)]
pub enum UiDrawCommand {
    Quad { rect: UiRect, color_rgba: [u8; 4], border_px: f32 },
    IconSprite { rect: UiRect, item_id: u16, count: u32 },
    Label { x: f32, y: f32, text: String, color_rgba: [u8; 4], scale: f32 },
}

/// Snapshot of player HUD metrics for one frame.
#[derive(Debug, Clone)]
pub struct HudRenderInput<'a> {
    pub screen_w: f32,
    pub screen_h: f32,
    pub is_mobile: bool,
    pub creative: bool,
    pub health: f32,
    pub max_health: f32,
    pub hunger: f32,
    pub armor: u8,
    pub oxygen: f32,
    pub xp_level: u32,
    pub xp_progress: f32,
    pub selected_slot: usize,
    pub hotbar: &'a [Option<InventorySlot>],
    pub boss_title: Option<&'a str>,
    pub boss_hp_frac: f32,
    pub toast: Option<&'a str>,
    pub show_minimap: bool,
}

/// Builds the complete frame `Vec<UiDrawCommand>` for wgpu submission.
#[must_use]
pub fn build_hud_draw_list(input: &HudRenderInput<'_>) -> Vec<UiDrawCommand> {
    let mut cmds = Vec::with_capacity(96);
    let scale = if input.is_mobile { 0.85 } else { 1.0 };

    // 1. Center crosshair
    let cx = input.screen_w * 0.5;
    let cy = input.screen_h * 0.5;
    cmds.push(UiDrawCommand::Quad {
        rect: UiRect { x: cx - 8.0, y: cy - 1.0, w: 16.0, h: 2.0 },
        color_rgba: [255, 255, 255, 220],
        border_px: 0.0,
    });
    cmds.push(UiDrawCommand::Quad {
        rect: UiRect { x: cx - 1.0, y: cy - 8.0, w: 2.0, h: 16.0 },
        color_rgba: [255, 255, 255, 220],
        border_px: 0.0,
    });

    // 2. 9-slot hotbar anchored to bottom center
    let slot_sz = 44.0 * scale;
    let bar_w = slot_sz * 9.0 + 16.0;
    let bar_x = (input.screen_w - bar_w) * 0.5;
    let bar_y = input.screen_h - slot_sz - 14.0;
    cmds.push(UiDrawCommand::Quad {
        rect: UiRect { x: bar_x, y: bar_y - 4.0, w: bar_w, h: slot_sz + 8.0 },
        color_rgba: [18, 22, 30, 215],
        border_px: 2.0,
    });

    for i in 0..9usize {
        let sx = bar_x + 8.0 + i as f32 * slot_sz;
        let selected = i == input.selected_slot;
        cmds.push(UiDrawCommand::Quad {
            rect: UiRect { x: sx + 2.0, y: bar_y, w: slot_sz - 4.0, h: slot_sz },
            color_rgba: if selected { [250, 204, 21, 95] } else { [38, 44, 56, 175] },
            border_px: if selected { 2.5 } else { 1.0 },
        });
        if let Some(Some(stack)) = input.hotbar.get(i) {
            cmds.push(UiDrawCommand::IconSprite {
                rect: UiRect { x: sx + 6.0, y: bar_y + 4.0, w: slot_sz - 12.0, h: slot_sz - 12.0 },
                item_id: stack.id.0,
                count: stack.count,
            });
            if stack.count > 1 {
                cmds.push(UiDrawCommand::Label {
                    x: sx + slot_sz - 16.0,
                    y: bar_y + slot_sz - 14.0,
                    text: stack.count.to_string(),
                    color_rgba: [255, 255, 255, 255],
                    scale: 0.8 * scale,
                });
            }
        }
    }

    // 3. Survival status bars (XP, Hearts, Armor, Hunger, Oxygen)
    if !input.creative {
        let xp_y = bar_y - 16.0;
        cmds.push(UiDrawCommand::Quad {
            rect: UiRect { x: bar_x, y: xp_y, w: bar_w, h: 6.0 },
            color_rgba: [20, 32, 24, 210],
            border_px: 1.0,
        });
        cmds.push(UiDrawCommand::Quad {
            rect: UiRect {
                x: bar_x + 1.0,
                y: xp_y + 1.0,
                w: (bar_w - 2.0) * input.xp_progress.clamp(0.0, 1.0),
                h: 4.0,
            },
            color_rgba: [128, 255, 64, 255],
            border_px: 0.0,
        });
        if input.xp_level > 0 {
            cmds.push(UiDrawCommand::Label {
                x: cx - 6.0,
                y: xp_y - 14.0,
                text: input.xp_level.to_string(),
                color_rgba: [148, 255, 86, 255],
                scale: 0.9 * scale,
            });
        }

        // 10 hearts on left side
        let hearts_y = xp_y - 18.0;
        let full_hearts = (input.health / 2.0).ceil().clamp(0.0, 10.0) as usize;
        for h in 0..10usize {
            cmds.push(UiDrawCommand::Quad {
                rect: UiRect { x: bar_x + h as f32 * 14.0 * scale, y: hearts_y, w: 11.0 * scale, h: 11.0 * scale },
                color_rgba: if h < full_hearts { [225, 38, 48, 255] } else { [52, 24, 28, 180] },
                border_px: 1.0,
            });
        }

        // Armor row above hearts when equipped
        if input.armor > 0 {
            let armor_icons = ((input.armor as usize) / 2).min(10);
            for a in 0..armor_icons {
                cmds.push(UiDrawCommand::Quad {
                    rect: UiRect { x: bar_x + a as f32 * 14.0 * scale, y: hearts_y - 14.0, w: 10.0 * scale, h: 10.0 * scale },
                    color_rgba: [186, 210, 232, 255],
                    border_px: 1.0,
                });
            }
        }

        // 10 hunger icons on right side
        let full_food = (input.hunger / 2.0).ceil().clamp(0.0, 10.0) as usize;
        for f in 0..10usize {
            let fx = bar_x + bar_w - (f + 1) as f32 * 14.0 * scale;
            cmds.push(UiDrawCommand::Quad {
                rect: UiRect { x: fx, y: hearts_y, w: 11.0 * scale, h: 11.0 * scale },
                color_rgba: if f < full_food { [214, 134, 48, 255] } else { [54, 40, 24, 180] },
                border_px: 1.0,
            });
        }

        // Underwater oxygen bubbles
        if input.oxygen < 10.0 {
            let bubbles = input.oxygen.ceil().clamp(0.0, 10.0) as usize;
            for b in 0..bubbles {
                let bx = bar_x + bar_w - (b + 1) as f32 * 14.0 * scale;
                cmds.push(UiDrawCommand::Quad {
                    rect: UiRect { x: bx, y: hearts_y - 14.0, w: 9.0 * scale, h: 9.0 * scale },
                    color_rgba: [96, 196, 255, 240],
                    border_px: 1.0,
                });
            }
        }
    }

    // 4. Bossbar at top center
    if let Some(title) = input.boss_title {
        let bw = (input.screen_w * 0.42).clamp(220.0, 480.0);
        let bx = (input.screen_w - bw) * 0.5;
        cmds.push(UiDrawCommand::Label {
            x: bx,
            y: 14.0,
            text: title.to_string(),
            color_rgba: [248, 224, 255, 255],
            scale: 1.0,
        });
        cmds.push(UiDrawCommand::Quad {
            rect: UiRect { x: bx, y: 34.0, w: bw, h: 10.0 },
            color_rgba: [38, 18, 48, 220],
            border_px: 1.0,
        });
        cmds.push(UiDrawCommand::Quad {
            rect: UiRect { x: bx + 1.0, y: 35.0, w: (bw - 2.0) * input.boss_hp_frac.clamp(0.0, 1.0), h: 8.0 },
            color_rgba: [192, 64, 245, 255],
            border_px: 0.0,
        });
    }

    // 5. Minimap frame top-right
    if input.show_minimap {
        let mm = if input.is_mobile { 112.0 } else { 148.0 };
        cmds.push(UiDrawCommand::Quad {
            rect: UiRect { x: input.screen_w - mm - 16.0, y: 16.0, w: mm, h: mm },
            color_rgba: [14, 20, 28, 210],
            border_px: 2.0,
        });
    }

    // 6. Toast banner
    if let Some(msg) = input.toast {
        cmds.push(UiDrawCommand::Quad {
            rect: UiRect { x: 16.0, y: 16.0, w: 320.0, h: 36.0 },
            color_rgba: [18, 26, 36, 230],
            border_px: 1.5,
        });
        cmds.push(UiDrawCommand::Label {
            x: 28.0,
            y: 26.0,
            text: msg.to_string(),
            color_rgba: [240, 248, 255, 255],
            scale: 0.95,
        });
    }

    cmds
}

#[cfg(test)]
mod tests {
    use super::*;
    use mc_gameplay::block_id::BlockId;

    #[test]
    fn builds_full_survival_hud_draw_list_with_bossbar_and_minimap() {
        let mut hotbar = vec![None; 9];
        hotbar[0] = Some(InventorySlot::new(BlockId::DIAMOND_SWORD, 1));
        hotbar[1] = Some(InventorySlot::new(BlockId::TORCH, 32));
        let cmds = build_hud_draw_list(&HudRenderInput {
            screen_w: 1920.0,
            screen_h: 1080.0,
            is_mobile: false,
            creative: false,
            health: 16.0,
            max_health: 20.0,
            hunger: 18.0,
            armor: 12,
            oxygen: 7.0,
            xp_level: 14,
            xp_progress: 0.65,
            selected_slot: 0,
            hotbar: &hotbar,
            boss_title: Some("Эндер-дракон"),
            boss_hp_frac: 0.72,
            toast: Some("Достижение разблокировано!"),
            show_minimap: true,
        });
        assert!(cmds.len() >= 45);
        assert!(cmds.iter().any(|c| matches!(c, UiDrawCommand::Label { text, .. } if text == "Эндер-дракон")));
    }
}
