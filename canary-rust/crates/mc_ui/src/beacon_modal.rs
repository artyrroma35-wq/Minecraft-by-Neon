//! Pure Rust ViewModel port of `src/components/BeaconModal.tsx`.

use mc_gameplay::beacon::{
    get_beacon_radius, is_beacon_effect_unlocked, BeaconEffectId, BEACON_EFFECTS,
};

#[must_use]
pub const fn beacon_effect_desc_ru(effect: BeaconEffectId) -> &'static str {
    match effect {
        BeaconEffectId::Speed => "Постоянная Скорость передвижения рядом с маяком",
        BeaconEffectId::Haste => "Ускоренная добыча всех блоков в радиусе луча",
        BeaconEffectId::JumpBoost => "Увеличенная высота прыжка для лёгкого подъёма",
        BeaconEffectId::Regeneration => "Постоянное восстановление здоровья рядом с маяком",
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BeaconEffectCardView {
    pub id: BeaconEffectId,
    pub label_ru: &'static str,
    pub description_ru: &'static str,
    pub accent: &'static str,
    pub min_tier: u8,
    pub unlocked: bool,
    pub active: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BeaconModalState {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub tier: u8,
    pub sky_clear: bool,
    pub current_effect: Option<BeaconEffectId>,
}

impl BeaconModalState {
    #[must_use]
    pub const fn radius(&self) -> u32 {
        get_beacon_radius(self.tier)
    }

    #[must_use]
    pub const fn beam_ready(&self) -> bool {
        self.tier >= 1 && self.sky_clear
    }

    #[must_use]
    pub fn status_banner_ru(&self) -> String {
        if self.beam_ready() {
            format!(
                "Небесный луч активен! Выберите постоянную ауру в радиусе {} блоков.",
                self.radius()
            )
        } else if !self.sky_clear {
            "Небо перекрыто: уберите непрозрачные блоки прямо над маяком.".to_string()
        } else {
            "Нужно основание: поставьте железные, золотые, алмазные или изумрудные блоки под маяк (от 1 блока для 1 ур., 3×3 для 2 ур., 5×5 для 3 ур.).".to_string()
        }
    }

    #[must_use]
    pub fn effect_cards(&self) -> Vec<BeaconEffectCardView> {
        let ready = self.beam_ready();
        BEACON_EFFECTS
            .iter()
            .map(|eff| BeaconEffectCardView {
                id: eff.id,
                label_ru: eff.label,
                description_ru: beacon_effect_desc_ru(eff.id),
                accent: eff.accent,
                min_tier: eff.min_tier,
                unlocked: ready && is_beacon_effect_unlocked(eff.id, self.tier),
                active: self.current_effect == Some(eff.id),
            })
            .collect()
    }

    pub fn toggle_effect(&mut self, effect: BeaconEffectId) -> bool {
        if !self.beam_ready() || !is_beacon_effect_unlocked(effect, self.tier) {
            return false;
        }
        self.current_effect = if self.current_effect == Some(effect) {
            None
        } else {
            Some(effect)
        };
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn toggles_unlocked_beacon_auras() {
        let mut state = BeaconModalState {
            x: 0,
            y: 64,
            z: 0,
            tier: 2,
            sky_clear: true,
            current_effect: None,
        };
        assert!(state.beam_ready());
        assert!(state.toggle_effect(BeaconEffectId::Speed));
        assert_eq!(state.current_effect, Some(BeaconEffectId::Speed));
        assert!(state.toggle_effect(BeaconEffectId::Speed));
        assert_eq!(state.current_effect, None);
    }
}
