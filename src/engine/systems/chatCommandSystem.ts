import { BlockId } from '../../game/blocks';
import { type DifficultyId, getDifficultyConfig } from '../../game/difficulty';
import { parseChatCommand, WORLD_LANDMARKS } from '../../game/expansions';
import { GAME_RULES_META, type GameRuleId } from '../../game/gamerules';
import { tItemName, tMob } from '../../game/i18n';
import type { ChatMessage } from '../../game/multiplayerProtocol';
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
  healPlayer(): void;
  summonMobAhead(kind: MobKind): void;
  startPillagerRaid(): void;
  travelToDimension(dim: DimensionId): void;
  addWaypoint(name: string): void;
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
          'Команды: /seed | /heal | /spawn | /day | /night | /clear | /tp x y z | /give предмет кол-во | /time dawn/day/sunset/night | /weather clear/rain/snow | /gamemode survival/creative | /difficulty peaceful/easy/normal/hard | /gamerule правило [true|false] | /summon моб | /raid | /dim overworld/nether/end | /waypoint имя | /locate',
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

      case 'error':
        ctx.pushSystemChat(`Ошибка: ${parsed.message}`);
        return true;
    }
  }
}
