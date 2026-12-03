export interface SlashCommandEntry {
  command: string;
  usage: string;
  descRu: string;
}

export const SLASH_COMMANDS: readonly SlashCommandEntry[] = [
  { command: '/help', usage: '/help', descRu: 'Список всех 20 слэш-команд vNeon 5.0' },
  { command: '/gamemode', usage: '/gamemode <survival|creative>', descRu: 'Переключить режим игры' },
  { command: '/time', usage: '/time <dawn|day|sunset|night>', descRu: 'Установить время суток' },
  { command: '/weather', usage: '/weather <clear|rain|snow|storm>', descRu: 'Изменить погоду мира' },
  { command: '/class', usage: '/class <vanguard|architect|striker|explorer>', descRu: 'Сменить RPG-класс героя' },
  { command: '/event', usage: '/event <meteor_shower|blood_moon|aether_aurora|golden_harvest|clear>', descRu: 'Запустить или завершить событие мира' },
  { command: '/overdrive', usage: '/overdrive', descRu: 'Мгновенно активировать Перегрузку vNeon [R]' },
  { command: '/build', usage: '/build <spire|citadel|temple|observatory|tower|bridge|house|arena>', descRu: 'Построить 3D-структуру перед игроком' },
  { command: '/fill', usage: '/fill <блок|air> [радиус]', descRu: 'Залить площадку под ногами (поддерживает /undo)' },
  { command: '/sphere', usage: '/sphere <блок> [радиус] [hollow]', descRu: 'Создать сферу или полый купол' },
  { command: '/ring', usage: '/ring <блок> [радиус] [высота]', descRu: 'Построить кольцевую стену или арену' },
  { command: '/undo', usage: '/undo', descRu: 'Отменить последнюю постройку (до 20 шагов)' },
  { command: '/give', usage: '/give <предмет> [кол-во]', descRu: 'Выдать блок, оружие или инструмент' },
  { command: '/summon', usage: '/summon <slime|archer|golem|boss|sheep>', descRu: 'Призвать 3D-существо или босса' },
  { command: '/tp', usage: '/tp <x> <y> <z>', descRu: 'Телепортироваться к координатам' },
  { command: '/spawn', usage: '/spawn', descRu: 'Вернуться на стартовую площадь' },
  { command: '/heal', usage: '/heal', descRu: 'Восстановить здоровье, сытость и энергию' },
  { command: '/xp', usage: '/xp <уровни>', descRu: 'Начислить уровни опыта' },
  { command: '/seed', usage: '/seed', descRu: 'Показать сид и архетип мира' },
  { command: '/clear', usage: '/clear', descRu: 'Очистить историю чата' },
];

export function matchSlashCommands(input: string): SlashCommandEntry[] {
  const q = input.trim().toLowerCase();
  if (!q.startsWith('/')) return [];
  const head = q.split(/\s+/)[0];
  return SLASH_COMMANDS.filter((c) => c.command.startsWith(head));
}
