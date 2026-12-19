import { BlockId } from '../../game/blocks';
import { type BlueprintId, STRUCTURE_BLUEPRINTS } from '../../game/builderTools';
import { type DifficultyId, getDifficultyConfig } from '../../game/difficulty';
import type { StatusEffectId } from '../../game/enchanting';
import { parseChatCommand, WORLD_LANDMARKS } from '../../game/expansions';
import { GAME_RULES_META, type GameRuleId } from '../../game/gamerules';
import { tEffect, tItemName, tMob } from '../../game/i18n';
import { STARTER_KITS, type StarterKitId } from '../../game/kits';
import type { ChatMessage } from '../../game/multiplayerProtocol';
import { type ColorGradeId, getColorGradeConfig } from '../../game/neoRemaster';
import type { ShaderMode } from '../../game/shaderPack';
import type { DimensionId } from '../../game/world';
import type { WeatherType } from '../sky';
import type { MobKind } from '../mobs';

const SUMMONABLE_MOBS: readonly MobKind[] = [
  'pig',
  'sheep',
  'cow',
  'chicken',
  'wolf',
  'horse',
  'villager',
  'zombie',
  'skeleton',
  'creeper',
  'spider',
  'blaze',
  'wither_boss',
  'enderman',
  'warden',
  'dolphin',
  'guardian',
  'piglin',
  'pillager',
  'evoker',
  'ravager',
];

export interface ChatCommandContext {
  readonly seed: string;
  readonly dimension: DimensionId;
  readonly playerName: string;
  readonly mpConnected: boolean;
  sendMultiplayerChat(text: string): void;
  pushChatMessage(msg: ChatMessage): void;
  pushSystemChat(text: string): void;
  clearChatMessages(): void;
  teleportTo(x: number, y: number, z: number): void;
  teleportToSpawn(): void;
  giveItem(itemId: BlockId, count: number): void;
  setTimeOfDay(preset: 'dawn' | 'day' | 'sunset' | 'night'): void;
  setWeather(weather: WeatherType): void;
  setGameMode(mode: 'survival' | 'creative'): void;
  setDifficulty?(difficulty: DifficultyId): void;
  getGameRule?(rule: GameRuleId): boolean;
  setGameRule?(rule: GameRuleId, value: boolean): void;
  applyStatusEffect?(effect: StatusEffectId | 'clear', durationSec?: number): void;
  buildStructure?(blueprint: BlueprintId): number;
  fillRegion?(blockId: BlockId, radius: number): number;
  buildSphere?(blockId: BlockId, radius: number, hollow: boolean): number;
  buildPyramid?(blockId: BlockId, radius: number, hollow: boolean): number;
  setShaderMode?(mode: ShaderMode): void;
  setColorGrade?(grade: ColorGradeId): void;
  grantStarterKit?(kitId: StarterKitId): number;
  getWorldInfoSummary?(): string;
  undoLastBuild?(): { label: string; restored: number } | null;
  grantXpLevels?(levels: number): void;
  healPlayer(): void;
  summonMobAhead(kind: MobKind): void;
  startPillagerRaid(): void;
  travelToDimension(dim: DimensionId): void;
  addWaypoint(name: string): void;
  locateOrTeleportDungeon?(teleport: boolean): string;
  summonWitherBoss?(): void;
  openBrewingQuick?(): void;
}

/**
 * Isolated subsystem that parses and executes chat messages & slash commands
 * (`/help`, `/seed`, `/heal`, `/spawn`, `/day`, `/night`, `/clear`, `/tp`, `/give`,
 * `/time`, `/weather`, `/gamemode`, `/summon`, `/raid`, `/dim`, `/waypoint`, `/locate`).
 */
export class ChatCommandSystem {
  execute(raw: string, ctx: ChatCommandContext): boolean {
    const parsed = parseChatCommand(raw);
    if (!parsed) {
      const trimmed = raw.trim();
      if (!trimmed) return false;
      if (ctx.mpConnected) {
        ctx.sendMultiplayerChat(trimmed);
      } else {
        ctx.pushChatMessage({
          id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sender: ctx.playerName,
          color: '#facc15',
          text: trimmed,
          kind: 'player',
          ts: Date.now(),
        });
      }
      return true;
    }

    switch (parsed.type) {
      case 'help':
        ctx.pushSystemChat(
          'Команды: /build (10 чертежей) | /fill | /sphere | /pyramid | /shader | /grade | /undo | /kit | /worldinfo | /effect | /xp | /gamerule | /difficulty | /gamemode | /tp | /give | /time | /weather | /dim | /waypoint | /locate | /heal | /seed | /spawn | /clear',
        );
        return true;

      case 'seed':
        ctx.pushSystemChat(`Сид мира: ${ctx.seed}`);
        return true;

      case 'heal':
        ctx.healPlayer();
        ctx.pushSystemChat('Здоровье, сытость и кислород полностью восстановлены.');
        return true;

      case 'spawn':
        ctx.teleportToSpawn();
        ctx.pushSystemChat('Телепортация на точку спавна.');
        return true;

      case 'clear':
        ctx.clearChatMessages();
        ctx.pushSystemChat('Чат очищен.');
        return true;

      case 'tp':
        ctx.teleportTo(parsed.x, parsed.y, parsed.z);
        ctx.pushSystemChat(`Телепортация в ${parsed.x}, ${parsed.y}, ${parsed.z}`);
        return true;

      case 'give':
        ctx.giveItem(parsed.itemId, parsed.count);
        ctx.pushSystemChat(`Выдано: ${parsed.count}× ${tItemName(parsed.itemId)}`);
        return true;

      case 'time': {
        ctx.setTimeOfDay(parsed.preset);
        const ruTime =
          parsed.preset === 'dawn'
            ? 'Рассвет'
            : parsed.preset === 'day'
              ? 'День'
              : parsed.preset === 'sunset'
                ? 'Закат'
                : 'Ночь';
        ctx.pushSystemChat(`Время изменено: ${ruTime}`);
        return true;
      }

      case 'weather': {
        ctx.setWeather(parsed.weather);
        const ruWeather = parsed.weather === 'rain' ? 'Дождь' : parsed.weather === 'snow' ? 'Снег' : 'Ясно';
        ctx.pushSystemChat(`Погода изменена: ${ruWeather}`);
        return true;
      }

      case 'gamemode':
        ctx.setGameMode(parsed.mode);
        ctx.pushSystemChat(`Режим игры: ${parsed.mode === 'creative' ? 'Творческий' : 'Выживание'}`);
        return true;

      case 'difficulty': {
        ctx.setDifficulty?.(parsed.difficulty);
        const cfg = getDifficultyConfig(parsed.difficulty);
        ctx.pushSystemChat(`Сложность мира: ${cfg.labelRu}`);
        return true;
      }

      case 'gamerule': {
        const meta = GAME_RULES_META[parsed.rule];
        if (parsed.value === undefined) {
          const current = ctx.getGameRule ? ctx.getGameRule(parsed.rule) : meta.defaultValue;
          ctx.pushSystemChat(`Правило ${parsed.rule} (${meta.labelRu}): ${current ? 'ВКЛ' : 'ВЫКЛ'}`);
        } else {
          ctx.setGameRule?.(parsed.rule, parsed.value);
          ctx.pushSystemChat(`Правило ${parsed.rule} (${meta.labelRu}): ${parsed.value ? 'ВКЛ' : 'ВЫКЛ'}`);
        }
        return true;
      }

      case 'effect': {
        ctx.applyStatusEffect?.(parsed.effect, parsed.durationSec);
        if (parsed.effect === 'clear') {
          ctx.pushSystemChat('Все активные эффекты статуса сняты.');
        } else {
          ctx.pushSystemChat(`Эффект «${tEffect(parsed.effect)}» выдан на ${parsed.durationSec ?? 60}с.`);
        }
        return true;
      }

      case 'build': {
        const placed = ctx.buildStructure?.(parsed.blueprint) ?? 0;
        const meta = STRUCTURE_BLUEPRINTS[parsed.blueprint];
        ctx.pushSystemChat(`Построено: ${meta.labelRu} (${placed} блоков). Для отмены используйте /undo или Ctrl+Z.`);
        return true;
      }

      case 'fill': {
        const changed = ctx.fillRegion?.(parsed.blockId, parsed.radius) ?? 0;
        const label = parsed.blockId === BlockId.Air ? 'Расчистка' : `Площадка (${tItemName(parsed.blockId)})`;
        ctx.pushSystemChat(`${label} R=${parsed.radius}: изменено ${changed} блоков. Отмена: /undo или Ctrl+Z.`);
        return true;
      }

      case 'sphere': {
        const changed = ctx.buildSphere?.(parsed.blockId, parsed.radius, parsed.hollow) ?? 0;
        const kind = parsed.hollow ? 'Полая сфера' : 'Сфера';
        ctx.pushSystemChat(
          `${kind} из «${tItemName(parsed.blockId)}» R=${parsed.radius}: изменено ${changed} блоков. Отмена: /undo или Ctrl+Z.`,
        );
        return true;
      }

      case 'pyramid': {
        const changed = ctx.buildPyramid?.(parsed.blockId, parsed.radius, parsed.hollow) ?? 0;
        const kind = parsed.hollow ? 'Полая пирамида' : 'Пирамида';
        ctx.pushSystemChat(
          `${kind} из «${tItemName(parsed.blockId)}» R=${parsed.radius}: изменено ${changed} блоков. Отмена: /undo или Ctrl+Z.`,
        );
        return true;
      }

      case 'shader': {
        ctx.setShaderMode?.(parsed.mode);
        const label =
          parsed.mode === 'neo'
            ? 'Шейдеры Neo 2.0'
            : parsed.mode === 'vibrant'
              ? 'Шейдеры+ (Vibrant)'
              : parsed.mode === 'standard'
                ? 'BSL (Стандарт)'
                : 'Выключены';
        ctx.pushSystemChat(`Шейдерный движок: ${label}`);
        return true;
      }

      case 'grade': {
        ctx.setColorGrade?.(parsed.grade);
        const cfg = getColorGradeConfig(parsed.grade);
        ctx.pushSystemChat(`Кинематографический LUT-фильтр: ${cfg.labelRu}`);
        return true;
      }

      case 'kit': {
        const kit = STARTER_KITS[parsed.kitId];
        const count = ctx.grantStarterKit?.(parsed.kitId) ?? kit.items.length;
        ctx.pushSystemChat(`Выдан ${kit.labelRu} (${count} позиций добавлено в инвентарь).`);
        return true;
      }

      case 'worldinfo': {
        const summary = ctx.getWorldInfoSummary?.() ?? `Сид: ${ctx.seed} · Измерение: ${ctx.dimension}`;
        ctx.pushSystemChat(summary);
        return true;
      }

      case 'undo': {
        const undone = ctx.undoLastBuild?.() ?? null;
        if (!undone) {
          ctx.pushSystemChat('Нет построек для отмены.');
        } else {
          ctx.pushSystemChat(`Отменено: «${undone.label}» (восстановлено ${undone.restored} блоков).`);
        }
        return true;
      }

      case 'xp': {
        ctx.grantXpLevels?.(parsed.levels);
        ctx.pushSystemChat(`Добавлено опыта: +${parsed.levels} ур.`);
        return true;
      }

      case 'summon': {
        const targetKind = SUMMONABLE_MOBS.find((k) => k === parsed.mob || k.includes(parsed.mob));
        if (!targetKind) {
          ctx.pushSystemChat(`Неизвестный моб: ${parsed.mob}`);
        } else {
          ctx.summonMobAhead(targetKind);
          ctx.pushSystemChat(`Призван моб: ${tMob(targetKind)}`);
        }
        return true;
      }

      case 'raid':
        ctx.startPillagerRaid();
        return true;

      case 'dim': {
        ctx.travelToDimension(parsed.dimension);
        const ruDim = parsed.dimension === 'nether' ? 'Незер' : parsed.dimension === 'end' ? 'Энд' : 'Обычный мир';
        ctx.pushSystemChat(`Переход в измерение: ${ruDim}`);
        return true;
      }

      case 'waypoint':
        ctx.addWaypoint(parsed.name);
        ctx.pushSystemChat(`Сохранена метка «${parsed.name}»`);
        return true;

      case 'locate': {
        const list = WORLD_LANDMARKS.filter((l) => l.dimension === ctx.dimension)
          .map((l) => `${l.name}: (${l.x}, ${l.y}, ${l.z})`)
          .join(' · ');
        ctx.pushSystemChat(list ? `Структуры: ${list}` : 'В этом измерении структуры не обнаружены.');
        return true;
      }

      case 'dungeon': {
        const msg =
          ctx.locateOrTeleportDungeon?.(parsed.teleport) ??
          'Ближайший подземный склеп расположен в Обычном мире (введите /dungeon tp для перехода).';
        ctx.pushSystemChat(msg);
        return true;
      }

      case 'wither':
        ctx.summonWitherBoss?.();
        ctx.pushSystemChat('Пробуждён двухфазный босс Иссушитель (300 HP)! Готовьте зелья Силы и Исцеления.');
        return true;

      case 'brew':
        ctx.openBrewingQuick?.();
        ctx.pushSystemChat('Открыта Варочная стойка алхимии.');
        return true;

      case 'error':
        ctx.pushSystemChat(`Ошибка: ${parsed.message}`);
        return true;
    }
  }
}
