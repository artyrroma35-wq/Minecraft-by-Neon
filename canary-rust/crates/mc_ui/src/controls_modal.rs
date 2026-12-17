//! Pure Rust ViewModel port of `src/components/ControlsModal.tsx` — static
//! Russian keybinding and command help catalog.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ControlEntry {
    pub key: &'static str,
    pub label: &'static str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ControlGroup {
    pub title: &'static str,
    pub entries: &'static [ControlEntry],
}

pub const CONTROL_GROUPS: [ControlGroup; 4] = [
    ControlGroup {
        title: "Движение и мир",
        entries: &[
            ControlEntry { key: "W A S D", label: "Ходьба и стрейф" },
            ControlEntry { key: "2×W / Ctrl", label: "Бег (спринт)" },
            ControlEntry { key: "Пробел", label: "Прыжок / Всплытие / 2× Полёт (Творч.)" },
            ControlEntry { key: "Shift", label: "Присесть / Не падать с края" },
            ControlEntry { key: "Q", label: "Выбросить предмет в руке" },
            ControlEntry { key: "F", label: "Поменять главную и левую руку" },
        ],
    },
    ControlGroup {
        title: "Добыча, бой и крафт",
        entries: &[
            ControlEntry { key: "ЛКМ", label: "Добывать блок / Атаковать" },
            ControlEntry { key: "ПКМ", label: "Ставить блок / Использовать / Щит / Лук" },
            ControlEntry { key: "СКМ / X", label: "Взять блок под прицелом (Выжив. и Творч.)" },
            ControlEntry { key: "Ctrl+Z", label: "Отменить последнюю постройку /build" },
            ControlEntry { key: "1–9 / Колесо", label: "Выбор слота на панели" },
            ControlEntry { key: "E", label: "Инвентарь, броня и книга рецептов" },
        ],
    },
    ControlGroup {
        title: "Камера и интерфейс",
        entries: &[
            ControlEntry { key: "V / F5", label: "Вид от 1-го / 3-го лица" },
            ControlEntry { key: "J", label: "Дневник испытаний (8 заданий)" },
            ControlEntry { key: "K / Ctrl+K", label: "Быстрые команды (40 действий)" },
            ControlEntry { key: "F4", label: "Режим камеры (солнце, FOV, LUT, шейдеры)" },
            ControlEntry { key: "M / B / Z", label: "Карта мира / Миникарта / Зум" },
            ControlEntry { key: "F1 / F2 / F3", label: "Скрыть HUD / Скриншот / Отладка" },
        ],
    },
    ControlGroup {
        title: "Чат и слэш-команды (30)",
        entries: &[
            ControlEntry { key: "T или /", label: "Открыть чат (Tab — автодополнение)" },
            ControlEntry { key: "/build · /undo", label: "10 чертежей: pagoda, observatory, castle..." },
            ControlEntry { key: "/fill · /sphere", label: "Строительство: площадки, сферы и /pyramid" },
            ControlEntry { key: "/shader · /grade", label: "Шейдеры и цветокоррекция (LUT)" },
            ControlEntry { key: "/kit · /effect", label: "Наборы, эффекты статуса и опыт /xp" },
            ControlEntry { key: "/gamerule · /tp", label: "Правила мира, сложность и телепортация" },
        ],
    },
];

#[must_use]
pub fn total_control_entries() -> usize {
    CONTROL_GROUPS.iter().map(|g| g.entries.len()).sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provides_four_control_groups_with_24_entries() {
        assert_eq!(CONTROL_GROUPS.len(), 4);
        assert_eq!(total_control_entries(), 24);
    }
}
