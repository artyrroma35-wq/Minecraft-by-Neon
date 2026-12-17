//! Pure Rust ViewModel port of `src/components/MobileControls.tsx` — touch D-pad
//! axis reducer, mutually exclusive sprint/sneak toggles, and hold-action states.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TouchDirKey {
    Up,
    Down,
    Left,
    Right,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct TouchMoveAxes {
    pub forward: i8,
    pub strafe: i8,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MobileControlsState {
    pub up: bool,
    pub down: bool,
    pub left: bool,
    pub right: bool,
    pub sprint_locked: bool,
    pub sneak_active: bool,
    pub mining_active: bool,
    pub jump_active: bool,
}

impl MobileControlsState {
    #[must_use]
    pub const fn move_axes(&self) -> TouchMoveAxes {
        let forward = (self.up as i8) - (self.down as i8);
        let strafe = (self.right as i8) - (self.left as i8);
        TouchMoveAxes { forward, strafe }
    }

    pub fn set_dir(&mut self, dir: TouchDirKey, pressed: bool) -> TouchMoveAxes {
        match dir {
            TouchDirKey::Up => self.up = pressed,
            TouchDirKey::Down => self.down = pressed,
            TouchDirKey::Left => self.left = pressed,
            TouchDirKey::Right => self.right = pressed,
        }
        self.move_axes()
    }

    /// Toggles sprint lock; automatically clears sneak when sprint is enabled.
    pub fn toggle_sprint(&mut self) -> bool {
        self.sprint_locked = !self.sprint_locked;
        if self.sprint_locked {
            self.sneak_active = false;
        }
        self.sprint_locked
    }

    /// Toggles sneak; automatically clears sprint lock when sneak is enabled.
    pub fn toggle_sneak(&mut self) -> bool {
        self.sneak_active = !self.sneak_active;
        if self.sneak_active {
            self.sprint_locked = false;
        }
        self.sneak_active
    }

    #[must_use]
    pub const fn jump_button_label(flying: bool) -> &'static str {
        if flying { "ВВЕРХ" } else { "ПРЫЖОК" }
    }

    #[must_use]
    pub const fn sprint_button_label(&self) -> &'static str {
        if self.sprint_locked { "БЕГ ВКЛ" } else { "БЕГ" }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_sprint_sneak_exclusivity_and_dpad_axes() {
        let mut ctrl = MobileControlsState::default();
        assert_eq!(ctrl.set_dir(TouchDirKey::Up, true).forward, 1);
        assert_eq!(ctrl.set_dir(TouchDirKey::Left, true).strafe, -1);
        assert!(ctrl.toggle_sprint());
        assert!(ctrl.toggle_sneak());
        assert!(!ctrl.sprint_locked);
        assert!(ctrl.sneak_active);
    }
}
