//! Pure Rust ViewModel port of `src/components/GameOverModal.tsx`.

use mc_telemetry::i18n::t_dimension;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeathPosition {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub dimension: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GameOverModalView {
    pub title: &'static str,
    pub death_coords_text: Option<String>,
    pub inventory_note: &'static str,
    pub blocks_mined: u64,
    pub blocks_placed: u64,
    pub day_label: String,
    pub show_death_pin_button: bool,
}

#[must_use]
pub fn build_game_over_view(
    death_pos: Option<&DeathPosition>,
    keep_inventory: bool,
    blocks_mined: u64,
    blocks_placed: u64,
    day_count: u32,
    supports_death_pin: bool,
) -> GameOverModalView {
    let death_coords_text = death_pos.map(|d| {
        format!(
            "Место гибели: X {} · Y {} · Z {} ({})",
            d.x,
            d.y,
            d.z,
            t_dimension(&d.dimension)
        )
    });
    let inventory_note = if keep_inventory {
        "Правило keepInventory активно — инвентарь и опыт сохранены"
    } else {
        "Предметы рюкзака выпали на месте гибели"
    };
    GameOverModalView {
        title: "Вы погибли!",
        death_coords_text,
        inventory_note,
        blocks_mined,
        blocks_placed,
        day_label: format!("День {day_count}"),
        show_death_pin_button: death_pos.is_some() && supports_death_pin,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_death_summary_and_pin_visibility() {
        let pos = DeathPosition {
            x: 12,
            y: 64,
            z: -33,
            dimension: "nether".to_string(),
        };
        let view = build_game_over_view(Some(&pos), true, 40, 20, 3, true);
        assert!(view.show_death_pin_button);
        assert!(view.death_coords_text.expect("coords").contains("X 12"));
        assert!(view.inventory_note.contains("keepInventory"));
    }
}
