import { GameMode, HudSnapshot } from '../engine/MinecraftEngine';
import { WeatherType } from '../engine/sky';
import { AudioChannel } from '../game/audioMixer';
import {
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  type DifficultyId,
  getDifficultyConfig,
} from '../game/difficulty';
import { GraphicsQuality } from '../game/dimensions';
import { GAME_RULE_ORDER, GAME_RULES_META, type GameRuleId } from '../game/gamerules';
import { tTime } from '../game/i18n';
import type { PlayerSettings } from '../game/playerSettings';
import type { ShaderMode } from '../game/shaderPack';

interface PauseModalProps {
  hud: HudSnapshot;
  touchControlsEnabled: boolean;
  minimapVisible: boolean;
  coordsVisible: boolean;
  blockInspectorVisible: boolean;
  onToggleTouchControls: () => void;
  onToggleCameraView: () => void;
  onToggleMinimap: () => void;
  onToggleCoords: () => void;
  onToggleBlockInspector: () => void;
  onOpenControls: () => void;
  onOpenWorldMap: () => void;
  onOpenAdvancements: () => void;
  onOpenWorlds: () => void;
  onOpenMultiplayer: () => void;
  onOpenGoogleDrive: () => void;
  onOpenIntegrations: () => void;
  onSetWeather: (weather: WeatherType) => void;
  onToggleMute: () => void;
  onChangeAudioVolume: (channel: AudioChannel, value: number) => void;
  onResume: () => void;
  onSave: () => void;
  onChangeMode: (mode: GameMode) => void;
  onChangeDifficulty: (difficulty: DifficultyId) => void;
  onSetGameRule: (rule: GameRuleId, value: boolean) => void;
  onSetTime: (preset: 'dawn' | 'day' | 'sunset' | 'night') => void;
  onChangeGraphicsQuality: (quality: GraphicsQuality) => void;
  onChangeShaderMode: (mode: ShaderMode) => void;
  onChangeRenderDistance: (chunks: number) => void;
  onUpdatePlayerSettings: (patch: Partial<PlayerSettings>) => void;
  onReturnToTitle: () => void;
}

export function PauseModal({
  hud,
  touchControlsEnabled,
  minimapVisible,
  coordsVisible,
  blockInspectorVisible,
  onToggleTouchControls,
  onToggleCameraView,
  onToggleMinimap,
  onToggleCoords,
  onToggleBlockInspector,
  onOpenControls,
  onOpenWorldMap,
  onOpenAdvancements,
  onOpenWorlds,
  onOpenMultiplayer,
  onOpenGoogleDrive,
  onOpenIntegrations,
  onSetWeather,
  onToggleMute,
  onChangeAudioVolume,
  onResume,
  onSave,
  onChangeMode,
  onChangeDifficulty,
  onSetGameRule,
  onSetTime,
  onChangeGraphicsQuality,
  onChangeShaderMode,
  onChangeRenderDistance,
  onUpdatePlayerSettings,
  onReturnToTitle,
}: PauseModalProps) {
  const activeDiff = getDifficultyConfig(hud.difficulty);
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Пауза"
    >
      <div className="mc-panel w-full max-w-[440px] p-3.5 sm:p-4 flex flex-col gap-2 max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-pixel text-base sm:text-lg text-[#242424]">Пауза</h2>
          <span className="font-mono-num text-xs font-semibold text-[#4a4a4a] truncate">
            Сид: {hud.seed}
          </span>
        </div>

        {/* Compact session metrics */}
        <div className="grid grid-cols-4 gap-1.5 p-2 bg-[#b2b2b2] border-2 border-[#757575] text-center">
          <div>
            <div className="font-pixel text-sm text-[#1e1e1e] font-mono-num">{hud.blocksMined}</div>
            <div className="text-[10px] font-medium text-[#4a4a4a]">Добыто</div>
          </div>
          <div>
            <div className="font-pixel text-sm text-[#1e1e1e] font-mono-num">{hud.blocksPlaced}</div>
            <div className="text-[10px] font-medium text-[#4a4a4a]">Построено</div>
          </div>
          <div>
            <div className="font-pixel text-sm text-[#1e1e1e] font-mono-num">День {hud.dayCount}</div>
            <div className="text-[10px] font-medium text-[#4a4a4a]">{tTime(hud.timeLabel)}</div>
          </div>
          <button
            type="button"
            onClick={onOpenAdvancements}
            data-testid="pause-advancements-btn"
            className="hover:bg-black/10 transition-colors cursor-pointer rounded-xs"
            title="Открыть журнал достижений (L)"
          >
            <div className="font-pixel text-sm text-[#1e1e1e] font-mono-num">
              {hud.advancementsUnlocked}/{hud.advancementsTotal}
            </div>
            <div className="text-[10px] font-medium text-[#2d6a32] underline">Цели [L]</div>
          </button>
        </div>

        <button
          type="button"
          onClick={onResume}
          className="mc-btn-primary w-full py-2 font-pixel text-sm cursor-pointer whitespace-nowrap"
        >
          Вернуться в игру
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onOpenWorldMap}
            className="mc-btn py-1.5 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
          >
            Карта мира [M]
          </button>

          <button
            type="button"
            onClick={onOpenMultiplayer}
            className={`${hud.multiplayer.connected ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap`}
          >
            {hud.multiplayer.connected ? `Кооп (${hud.multiplayer.players.length + 1})` : 'Сетевая игра'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onSave}
            className="mc-btn py-1.5 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
          >
            Быстрое сохр.
          </button>

          <button
            type="button"
            data-testid="pause-worlds-btn"
            onClick={onOpenWorlds}
            className="mc-btn py-1.5 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
          >
            Мои миры
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="pause-gdrive-btn"
            onClick={onOpenGoogleDrive}
            className="mc-btn py-1.5 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
          >
            Google Диск
          </button>

          <button
            type="button"
            data-testid="pause-integrations-btn"
            onClick={onOpenIntegrations}
            className="mc-btn py-1.5 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
          >
            Интеграции
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onChangeMode(hud.mode === 'survival' ? 'creative' : 'survival')}
            className="mc-btn py-1.5 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
          >
            Режим: {hud.mode === 'survival' ? 'Выживание' : 'Творческий'}
          </button>

          <button
            type="button"
            data-testid="pause-controls-guide-btn"
            onClick={onOpenControls}
            className="mc-btn py-1.5 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
          >
            Управление [H]
          </button>
        </div>

        {/* 4-tier Difficulty Selector */}
        <div className="flex flex-col gap-1 pt-1 border-t border-[#8a8a8a]/50" data-testid="pause-difficulty-selector">
          <div className="flex items-center justify-between gap-2">
            <span className="font-pixel text-[11px] text-[#3b3b3b]">Сложность</span>
            <span className="text-[10px] font-semibold text-[#2d2d2d]">{activeDiff.labelRu}</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {DIFFICULTY_ORDER.map((id) => {
              const cfg = DIFFICULTIES[id];
              const active = hud.difficulty === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`difficulty-btn-${id}`}
                  aria-pressed={active}
                  onClick={() => onChangeDifficulty(id)}
                  title={cfg.descriptionRu}
                  className={`${active ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-1 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
                >
                  {cfg.shortRu}
                </button>
              );
            })}
          </div>
          <p className="text-[10px] text-[#454545] leading-snug">{activeDiff.descriptionRu}</p>
        </div>

        {/* World Gamerules (/gamerule) */}
        <div className="flex flex-col gap-1 pt-1 border-t border-[#8a8a8a]/50" data-testid="pause-gamerules-panel">
          <div className="flex items-center justify-between gap-2">
            <span className="font-pixel text-[11px] text-[#3b3b3b]">Правила мира</span>
            <span className="text-[10px] font-mono text-[#525252]">/gamerule</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {GAME_RULE_ORDER.map((ruleId) => {
              const meta = GAME_RULES_META[ruleId];
              const active = hud.gameRules[ruleId];
              return (
                <button
                  key={ruleId}
                  type="button"
                  data-testid={`gamerule-btn-${ruleId}`}
                  aria-pressed={active}
                  onClick={() => onSetGameRule(ruleId, !active)}
                  title={meta.descriptionRu}
                  className={`${active ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
                >
                  {meta.shortRu}: {active ? 'ВКЛ' : 'ВЫКЛ'}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onToggleCoords}
            aria-pressed={coordsVisible}
            data-testid="toggle-coords-btn"
            className={`${coordsVisible ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap`}
          >
            Коорд.: {coordsVisible ? 'ВКЛ' : 'ВЫКЛ'}
          </button>

          <button
            type="button"
            onClick={onToggleBlockInspector}
            aria-pressed={blockInspectorVisible}
            data-testid="toggle-block-inspector-btn"
            className={`${blockInspectorVisible ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap`}
          >
            Инспектор: {blockInspectorVisible ? 'ВКЛ' : 'ВЫКЛ'}
          </button>

          <button
            type="button"
            onClick={onToggleMinimap}
            aria-pressed={minimapVisible}
            className="mc-btn py-1.5 px-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap"
          >
            Миникарта: {minimapVisible ? 'ВКЛ' : 'ВЫКЛ'}
          </button>

          <button
            type="button"
            onClick={onToggleCameraView}
            className="mc-btn py-1.5 px-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap"
          >
            Вид: {hud.cameraView === 'third' ? '3-е лицо' : '1-е лицо'}
          </button>

          <button
            type="button"
            onClick={onToggleTouchControls}
            aria-pressed={touchControlsEnabled}
            className="mc-btn py-1.5 px-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap col-span-2"
          >
            Сенсорное управление: {touchControlsEnabled ? 'ВКЛ' : 'ВЫКЛ'}
          </button>
        </div>

        {/* Time of Day & Weather quick controls */}
        <div className="flex flex-col gap-1.5">
          <span className="font-pixel text-[11px] text-[#3b3b3b]">Время суток и погода</span>
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => onSetTime('dawn')}
              className="mc-btn py-2 font-pixel text-[10px] cursor-pointer"
            >
              Рассвет
            </button>
            <button
              type="button"
              onClick={() => onSetTime('day')}
              className="mc-btn py-2 font-pixel text-[10px] cursor-pointer"
            >
              День
            </button>
            <button
              type="button"
              onClick={() => onSetTime('sunset')}
              className="mc-btn py-2 font-pixel text-[10px] cursor-pointer"
            >
              Закат
            </button>
            <button
              type="button"
              onClick={() => onSetTime('night')}
              className="mc-btn py-2 font-pixel text-[10px] cursor-pointer"
            >
              Ночь
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onSetWeather('clear')}
              className={`${hud.weather === 'clear' ? 'mc-btn-primary' : 'mc-btn'} py-2 font-pixel text-xs cursor-pointer`}
            >
              Ясно
            </button>
            <button
              type="button"
              onClick={() => onSetWeather('rain')}
              className={`${hud.weather === 'rain' ? 'mc-btn-primary' : 'mc-btn'} py-2 font-pixel text-xs cursor-pointer`}
            >
              Дождь
            </button>
            <button
              type="button"
              onClick={() => onSetWeather('snow')}
              className={`${hud.weather === 'snow' ? 'mc-btn-primary' : 'mc-btn'} py-2 font-pixel text-xs cursor-pointer`}
            >
              Снег
            </button>
          </div>
        </div>

        {/* Audio Mixer */}
        <div className="flex flex-col gap-1.5 pt-1 border-t border-[#8a8a8a]/50">
          <div className="flex items-center justify-between">
            <span className="font-pixel text-[11px] text-[#3b3b3b]">Аудио-микшер</span>
            <button
              type="button"
              onClick={onToggleMute}
              className={`${hud.muted ? 'mc-btn' : 'mc-btn-primary'} py-1 px-2.5 font-pixel text-[10px] cursor-pointer`}
            >
              {hud.muted ? 'Звук: ВЫКЛ' : 'Звук: ВКЛ'}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            {(
              [
                ['master', 'Общая'],
                ['sfx', 'Эффекты'],
                ['ambient', 'Окружение'],
                ['music', 'Музыка'],
              ] as const
            ).map(([channel, label]) => {
              const pct = Math.round(hud.audioSettings[channel] * 100);
              return (
                <div key={channel} className="flex flex-col gap-0.5">
                  <label
                    htmlFor={`audio-${channel}`}
                    className="flex items-center justify-between text-[10px] font-pixel text-[#3b3b3b]"
                  >
                    <span>{label}</span>
                    <span className="font-mono-num">{pct}%</span>
                  </label>
                  <input
                    id={`audio-${channel}`}
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={pct}
                    onChange={(e) => onChangeAudioVolume(channel, Number(e.target.value) / 100)}
                    className="w-full accent-[#4c8c38] cursor-pointer"
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Graphics Quality Preset & Shaders (ВЫКЛ / BSL / Vibrant / Neo 2.0) */}
        <div className="flex flex-col gap-1.5 pt-1 border-t border-[#8a8a8a]/50">
          <div className="flex items-center justify-between gap-2">
            <span className="font-pixel text-[11px] text-[#3b3b3b]">Графика и шейдеры</span>
            <span className="text-[10px] font-medium text-[#4a4a4a]">
              {hud.shaderMode === 'neo'
                ? 'Neo 2.0 Cinema'
                : hud.shaderMode === 'vibrant'
                  ? 'Vibrant Visuals'
                  : hud.shaderMode === 'standard'
                    ? 'BSL Classic'
                    : 'Без шейдеров'}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5" data-testid="shader-mode-selector">
            {(
              [
                ['off', 'ВЫКЛ'],
                ['standard', 'BSL'],
                ['vibrant', 'Vibrant'],
                ['neo', 'Neo 2.0'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => onChangeShaderMode(m)}
                aria-pressed={hud.shaderMode === m}
                data-testid={`shader-mode-${m}`}
                className={`${hud.shaderMode === m ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-1.5" data-testid="graphics-quality-presets">
            <button
              type="button"
              onClick={() => onChangeGraphicsQuality('ultra_lite')}
              aria-pressed={hud.graphicsQuality === 'ultra_lite'}
              data-testid="graphics-preset-ultra_lite"
              className={`${hud.graphicsQuality === 'ultra_lite' ? 'mc-btn-primary' : 'mc-btn'} w-full py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
            >
              Ультра лайт (макс. FPS)
            </button>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  ['low', 'Низк.'],
                  ['medium', 'Средн.'],
                  ['high', 'Высок.'],
                  ['ultra', 'Ультра'],
                ] as const
              ).map(([q, label]) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onChangeGraphicsQuality(q)}
                  aria-pressed={hud.graphicsQuality === q}
                  data-testid={`graphics-preset-${q}`}
                  className={`${hud.graphicsQuality === q ? 'mc-btn-primary' : 'mc-btn'} py-1.5 font-pixel text-[10px] cursor-pointer`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Render Distance (2..32 chunks with Distant Horizons LOD) */}
        <div className="flex flex-col gap-1.5 pt-1">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="render-dist" className="font-pixel text-[11px] text-[#3b3b3b]">
              Дальность: {hud.renderDistance} чанк.
            </label>
            <input
              id="render-dist"
              type="range"
              min={2}
              max={32}
              step={1}
              value={hud.renderDistance}
              onChange={(e) => onChangeRenderDistance(Number(e.target.value))}
              className="w-36 accent-[#4c8c38] cursor-pointer"
            />
          </div>
          <div className="grid grid-cols-4 gap-1.5" data-testid="render-distance-presets">
            {([4, 12, 20, 32] as const).map((chunks) => (
              <button
                key={chunks}
                type="button"
                onClick={() => onChangeRenderDistance(chunks)}
                aria-pressed={hud.renderDistance === chunks}
                data-testid={`render-dist-${chunks}`}
                className={`${hud.renderDistance === chunks ? 'mc-btn-primary' : 'mc-btn'} py-1 font-pixel text-[10px] cursor-pointer`}
              >
                {chunks} ч.
              </button>
            ))}
          </div>
        </div>

        {/* Camera & Controls (FOV, Mouse Sensitivity, Invert Y, Auto-Jump) */}
        <div
          className="flex flex-col gap-1.5 pt-1.5 border-t border-[#8a8a8a]/50"
          data-testid="pause-controls-settings"
        >
          <span className="font-pixel text-[11px] text-[#3b3b3b]">Камера и управление</span>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            <div className="flex flex-col gap-0.5">
              <label
                htmlFor="setting-fov"
                className="flex items-center justify-between text-[10px] font-pixel text-[#3b3b3b]"
              >
                <span>Поле зрения</span>
                <span className="font-mono-num" data-testid="setting-fov-value">
                  {hud.playerSettings.fov}°
                </span>
              </label>
              <input
                id="setting-fov"
                data-testid="setting-fov-slider"
                type="range"
                min={60}
                max={110}
                step={2}
                value={hud.playerSettings.fov}
                onChange={(e) => onUpdatePlayerSettings({ fov: Number(e.target.value) })}
                className="w-full accent-[#4c8c38] cursor-pointer"
              />
            </div>

            <div className="flex flex-col gap-0.5">
              <label
                htmlFor="setting-sens"
                className="flex items-center justify-between text-[10px] font-pixel text-[#3b3b3b]"
              >
                <span>Чувств. мыши</span>
                <span className="font-mono-num" data-testid="setting-sens-value">
                  {Math.round(hud.playerSettings.mouseSensitivity * 100)}%
                </span>
              </label>
              <input
                id="setting-sens"
                data-testid="setting-sens-slider"
                type="range"
                min={25}
                max={200}
                step={5}
                value={Math.round(hud.playerSettings.mouseSensitivity * 100)}
                onChange={(e) =>
                  onUpdatePlayerSettings({ mouseSensitivity: Number(e.target.value) / 100 })
                }
                className="w-full accent-[#4c8c38] cursor-pointer"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="toggle-autojump-btn"
              aria-pressed={hud.playerSettings.autoJump}
              onClick={() => onUpdatePlayerSettings({ autoJump: !hud.playerSettings.autoJump })}
              className={`${hud.playerSettings.autoJump ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
            >
              Автопрыжок: {hud.playerSettings.autoJump ? 'ВКЛ' : 'ВЫКЛ'}
            </button>
            <button
              type="button"
              data-testid="toggle-inverty-btn"
              aria-pressed={hud.playerSettings.invertY}
              onClick={() => onUpdatePlayerSettings({ invertY: !hud.playerSettings.invertY })}
              className={`${hud.playerSettings.invertY ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
            >
              Инверсия Y: {hud.playerSettings.invertY ? 'ВКЛ' : 'ВЫКЛ'}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={onReturnToTitle}
          className="mc-btn w-full py-2.5 font-pixel text-xs cursor-pointer mt-1 whitespace-nowrap"
        >
          Сохранить и выйти в меню
        </button>
      </div>
    </div>
  );
}
