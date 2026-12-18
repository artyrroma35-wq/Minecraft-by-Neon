import { useState } from 'react';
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
import { RENDER_DISTANCE_STOPS } from '../game/distantHorizons';
import { GAME_RULE_ORDER, GAME_RULES_META, type GameRuleId } from '../game/gamerules';
import { tTime } from '../game/i18n';
import type { PlayerSettings } from '../game/playerSettings';
import type { ShaderMode } from '../game/shaderPack';

type PauseTabId = 'main' | 'world' | 'graphics' | 'controls' | 'services';

const PAUSE_TABS: Array<{ id: PauseTabId; label: string }> = [
  { id: 'main', label: 'Главная' },
  { id: 'world', label: 'Мир' },
  { id: 'graphics', label: 'Графика' },
  { id: 'controls', label: 'Управление' },
  { id: 'services', label: 'Сервисы' },
];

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
  onOpenRustCanary?: () => void;
  onOpenGeminiDecisions?: () => void;
  autoDirectorEnabled?: boolean;
  onOpenGoogleDrive: () => void;
  onOpenIntegrations: () => void;
  onOpenGoogleMaps?: () => void;
  onOpenChat?: () => void;
  onOpenGeoExplorer?: () => void;
  onStartGeoDemo?: () => void;
  onSetWeather: (weather: WeatherType) => void;
  onToggleMute: () => void;
  onChangeAudioVolume: (channel: AudioChannel, value: number) => void;
  onToggleSound2?: (enabled: boolean) => void;
  onResume: () => void;
  onSave: () => void;
  onChangeMode: (mode: GameMode) => void;
  onChangeDifficulty: (difficulty: DifficultyId) => void;
  onSetGameRule: (rule: GameRuleId, value: boolean) => void;
  onSetTime: (preset: 'dawn' | 'day' | 'sunset' | 'night') => void;
  onChangeGraphicsQuality: (quality: GraphicsQuality) => void;
  onChangeShaderMode: (mode: ShaderMode) => void;
  onChangeRenderDistance: (chunks: number) => void;
  onToggleUltraAsset?: (key: 'enable4kTextures' | 'enableUltraModels' | 'enableFlacAudio', value: boolean) => void;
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
  onOpenRustCanary,
  onOpenGeminiDecisions,
  autoDirectorEnabled = false,
  onOpenGoogleDrive,
  onOpenIntegrations,
  onOpenGoogleMaps,
  onOpenChat,
  onOpenGeoExplorer,
  onStartGeoDemo,
  onSetWeather,
  onToggleMute,
  onChangeAudioVolume,
  onToggleSound2,
  onResume,
  onSave,
  onChangeMode,
  onChangeDifficulty,
  onSetGameRule,
  onSetTime,
  onChangeGraphicsQuality,
  onChangeShaderMode,
  onChangeRenderDistance,
  onToggleUltraAsset,
  onUpdatePlayerSettings,
  onReturnToTitle,
}: PauseModalProps) {
  const [activeTab, setActiveTab] = useState<PauseTabId>('main');
  const activeDiff = getDifficultyConfig(hud.difficulty);

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-2.5 sm:p-4"
      style={{ backgroundColor: 'rgba(12, 12, 12, 0.76)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Пауза"
      data-testid="pause-modal"
    >
      <div className="mc-panel w-full max-w-[480px] p-3 sm:p-4 flex flex-col gap-2.5 max-h-[92vh]">
        {/* Header with truthful FPS + WebGPU/WebGL2 indicator */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-pixel text-base sm:text-lg text-[#242424] shrink-0">Пауза</h2>
            <span
              data-testid="pause-perf-badge"
              className="inline-flex items-center px-2 py-0.5 text-[10px] font-mono-num text-[#e6e6e6] bg-[#242424] border border-[#0e0e0e] whitespace-nowrap"
              title={hud.renderBackendLabel}
            >
              {hud.fps > 0 ? `${hud.fps} FPS` : '… FPS'} · {hud.renderBackend}
            </span>
          </div>
          <span className="font-mono-num text-[11px] font-semibold text-[#4a4a4a] truncate max-w-[130px]">
            {hud.seed}
          </span>
        </div>

        {/* 5-Tab Bar */}
        <div
          role="tablist"
          aria-label="Разделы меню паузы"
          className="grid grid-cols-5 gap-1"
          data-testid="pause-tabs"
        >
          {PAUSE_TABS.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`pause-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`${
                  selected ? 'mc-btn-primary' : 'mc-btn'
                } py-1.5 px-1 font-pixel text-[9px] sm:text-[10px] cursor-pointer truncate`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab Body (cleanly scrollable when needed) */}
        <div className="flex flex-col gap-2.5 overflow-y-auto pr-0.5 max-h-[62vh]">
          {activeTab === 'main' && (
            <>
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
                data-testid="pause-resume-btn"
                className="mc-btn-primary w-full py-2.5 font-pixel text-sm cursor-pointer whitespace-nowrap"
              >
                Вернуться в игру
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onOpenWorldMap}
                  className="mc-btn py-2 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
                >
                  Карта мира [M]
                </button>

                <button
                  type="button"
                  onClick={() => onChangeMode(hud.mode === 'survival' ? 'creative' : 'survival')}
                  className="mc-btn py-2 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
                >
                  {hud.mode === 'survival' ? 'Выживание' : 'Творческий'}
                </button>

                <button
                  type="button"
                  onClick={onSave}
                  className="mc-btn py-2 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
                >
                  Быстрое сохр.
                </button>

                <button
                  type="button"
                  data-testid="pause-worlds-btn"
                  onClick={onOpenWorlds}
                  className="mc-btn py-2 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
                >
                  Мои миры
                </button>

                {onOpenChat && (
                  <button
                    type="button"
                    data-testid="pause-chat-btn"
                    onClick={onOpenChat}
                    className="mc-btn py-2 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
                  >
                    Чат / Команды
                  </button>
                )}

                {onOpenRustCanary && (
                  <button
                    type="button"
                    data-testid="pause-rust-canary-btn"
                    onClick={onOpenRustCanary}
                    className="mc-btn py-2 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
                  >
                    Ultra Canary v1.1
                  </button>
                )}

                {onOpenGeminiDecisions && (
                  <button
                    type="button"
                    data-testid="pause-decisions-btn"
                    onClick={onOpenGeminiDecisions}
                    className={`${autoDirectorEnabled ? 'mc-brutal-btn-crimson' : 'mc-btn'} py-2 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap`}
                  >
                    {autoDirectorEnabled ? 'Decision 2 · АВТО' : 'Decision 2…'}
                  </button>
                )}

                {hud.geoLocation && onOpenGeoExplorer ? (
                  <button
                    type="button"
                    data-testid="pause-geo-explorer-btn"
                    onClick={onOpenGeoExplorer}
                    className="mc-btn-primary py-2 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
                  >
                    3D-Навигатор
                  </button>
                ) : onStartGeoDemo ? (
                  <button
                    type="button"
                    data-testid="pause-geo-demo-btn"
                    onClick={onStartGeoDemo}
                    className="mc-btn py-2 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
                  >
                    3D-город (Париж)
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                onClick={onReturnToTitle}
                className="mc-btn w-full py-2 font-pixel text-xs cursor-pointer mt-0.5 whitespace-nowrap"
              >
                Сохранить и выйти в меню
              </button>
            </>
          )}

          {activeTab === 'world' && (
            <>
              {/* 4-tier Difficulty Selector */}
              <div className="flex flex-col gap-1.5" data-testid="pause-difficulty-selector">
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
              <div className="flex flex-col gap-1.5 pt-1.5 border-t border-[#8a8a8a]/50" data-testid="pause-gamerules-panel">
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

              {/* Time of Day & Weather quick controls */}
              <div className="flex flex-col gap-1.5 pt-1.5 border-t border-[#8a8a8a]/50">
                <span className="font-pixel text-[11px] text-[#3b3b3b]">Время суток и погода</span>
                <div className="grid grid-cols-4 gap-1.5">
                  <button type="button" onClick={() => onSetTime('dawn')} className="mc-btn py-2 font-pixel text-[10px] cursor-pointer">
                    Рассвет
                  </button>
                  <button type="button" onClick={() => onSetTime('day')} className="mc-btn py-2 font-pixel text-[10px] cursor-pointer">
                    День
                  </button>
                  <button type="button" onClick={() => onSetTime('sunset')} className="mc-btn py-2 font-pixel text-[10px] cursor-pointer">
                    Закат
                  </button>
                  <button type="button" onClick={() => onSetTime('night')} className="mc-btn py-2 font-pixel text-[10px] cursor-pointer">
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
            </>
          )}

          {activeTab === 'graphics' && (
            <>
              {/* Live Renderer Diagnostics Card */}
              <div
                className="flex items-center justify-between gap-2 px-2.5 py-2 bg-[#242424] border-2 border-[#0e0e0e] text-white"
                data-testid="pause-gpu-info"
              >
                <div className="flex flex-col min-w-0">
                  <span className="font-pixel text-[10px] text-[#a8a8a8]">Рендер</span>
                  <span className="font-mono text-xs font-semibold truncate">
                    {hud.renderBackendLabel}
                  </span>
                </div>
                <div className="text-right font-mono-num shrink-0">
                  <div className="text-xs font-bold text-[#f0f0f0]">{hud.fps} FPS</div>
                  <div className="text-[10px] text-[#a8a8a8]">{hud.frameTimeMs.toFixed(1)} ms</div>
                </div>
              </div>

              {/* Resource Pack (PBR + KTX2/Basis + 150K 3D GLB Models + Lossless FLAC Audio) */}
              <div className="flex flex-col gap-1.5" data-testid="pause-ultra-assets">
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-pixel text-[11px] text-[#3b3b3b] whitespace-nowrap">
                      Ресурсы ({hud.ultraAssets.texturesPbrTier} PBR · 3D · FLAC)
                    </span>
                    <span className="text-[10px] font-mono text-[#4a4a4a] whitespace-nowrap">
                      {hud.ultraAssets.texturesPbrResolution}
                      {hud.ultraAssets.ktx2BasisReady ? ' · KTX2' : ''}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-[#4a4a4a]">
                    {hud.ultraAssets.modelsLoaded}/{hud.ultraAssets.modelsTotal} 3D
                    {hud.ultraAssets.modelsTriangles > 0
                      ? ` (${(hud.ultraAssets.modelsTriangles / 1000).toFixed(1)}K tris)`
                      : ''} · {hud.ultraAssets.flacLoaded}/{hud.ultraAssets.flacTotal} FLAC
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    data-testid="toggle-ultra-4k"
                    aria-pressed={hud.ultraAssets.texturesPbrEnabled}
                    onClick={() => onToggleUltraAsset?.('enable4kTextures', !hud.ultraAssets.texturesPbrEnabled)}
                    className={`${hud.ultraAssets.texturesPbrEnabled ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
                  >
                    {hud.ultraAssets.texturesPbrTier} PBR: {hud.ultraAssets.texturesPbrEnabled ? 'ВКЛ' : 'ВЫКЛ'}
                  </button>
                  <button
                    type="button"
                    data-testid="toggle-ultra-models"
                    aria-pressed={hud.ultraAssets.modelsEnabled}
                    onClick={() => onToggleUltraAsset?.('enableUltraModels', !hud.ultraAssets.modelsEnabled)}
                    className={`${hud.ultraAssets.modelsEnabled ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
                  >
                    3D GLB: {hud.ultraAssets.modelsEnabled ? 'ВКЛ' : 'ВЫКЛ'}
                  </button>
                  <button
                    type="button"
                    data-testid="toggle-ultra-flac"
                    aria-pressed={hud.ultraAssets.flacEnabled}
                    onClick={() => onToggleUltraAsset?.('enableFlacAudio', !hud.ultraAssets.flacEnabled)}
                    className={`${hud.ultraAssets.flacEnabled ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
                  >
                    FLAC: {hud.ultraAssets.flacEnabled ? 'ВКЛ' : 'ВЫКЛ'}
                  </button>
                </div>
              </div>

              {/* Shaders */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-pixel text-[11px] text-[#3b3b3b]">Шейдеры</span>
                  <span className="text-[10px] font-medium text-[#4a4a4a]">
                    {hud.shaderMode === 'v2'
                      ? `Реализм (${hud.ultraAssets.texturesPbrTier} POM)`
                      : hud.shaderMode === 'neo'
                        ? 'Кинематограф'
                        : hud.shaderMode === 'vibrant'
                          ? 'Улучшенные'
                          : hud.shaderMode === 'standard'
                            ? 'Классика (BSL)'
                            : 'Выключены'}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1" data-testid="shader-mode-selector">
                  {(
                    [
                      ['off', 'ВЫКЛ'],
                      ['standard', 'BSL'],
                      ['vibrant', 'Улучш.'],
                      ['neo', 'Кино'],
                      ['v2', 'Реализм'],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onChangeShaderMode(m)}
                      aria-pressed={hud.shaderMode === m}
                      data-testid={`shader-mode-${m}`}
                      className={`${hud.shaderMode === m ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-1 font-pixel text-[9px] sm:text-[10px] cursor-pointer whitespace-nowrap`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Quality Presets */}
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

              {/* Render Distance (2..512 100% Pure Rust Voxel Chunks, 0 LOD) */}
              <div className="flex flex-col gap-1.5 pt-1 border-t border-[#8a8a8a]/50">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-col min-w-0">
                    <label htmlFor="render-dist" className="font-pixel text-[11px] text-[#3b3b3b]">
                      Дальность: {hud.renderDistance} чанк.
                    </label>
                    <span className="text-[10px] font-mono text-[#4a4a4a]" data-testid="render-dist-mode">
                      {hud.renderDistance >= 64
                        ? `${((hud.renderDistance * 16) / 1000).toFixed(1)} км · 100% чистые Rust (0 LOD)`
                        : `${hud.renderDistance * 16} м · 100% чистые Rust (0 LOD)`}
                    </span>
                  </div>
                  <input
                    id="render-dist"
                    data-testid="render-dist-slider"
                    type="range"
                    min={0}
                    max={RENDER_DISTANCE_STOPS.length - 1}
                    step={1}
                    value={Math.max(
                      0,
                      RENDER_DISTANCE_STOPS.findIndex((s) => s >= hud.renderDistance),
                    )}
                    onChange={(e) => {
                      const stop = RENDER_DISTANCE_STOPS[Number(e.target.value)] ?? 512;
                      onChangeRenderDistance(stop);
                    }}
                    className="w-36 accent-[#4c8c38] cursor-pointer"
                  />
                </div>
                <div className="grid grid-cols-6 gap-1" data-testid="render-distance-presets">
                  {([4, 12, 32, 128, 256, 512] as const).map((chunks) => (
                    <button
                      key={chunks}
                      type="button"
                      onClick={() => onChangeRenderDistance(chunks)}
                      aria-pressed={hud.renderDistance === chunks}
                      data-testid={`render-dist-${chunks}`}
                      className={`${hud.renderDistance === chunks ? 'mc-btn-primary' : 'mc-btn'} py-1 px-0.5 font-pixel text-[9px] sm:text-[10px] cursor-pointer whitespace-nowrap`}
                    >
                      {chunks} ч.
                    </button>
                  ))}
                </div>
              </div>

              {/* HUD Visibility Toggles */}
              <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[#8a8a8a]/50">
                <button
                  type="button"
                  onClick={onToggleCoords}
                  aria-pressed={coordsVisible}
                  data-testid="toggle-coords-btn"
                  className={`${coordsVisible ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
                >
                  Коорд.: {coordsVisible ? 'ВКЛ' : 'ВЫКЛ'}
                </button>

                <button
                  type="button"
                  onClick={onToggleBlockInspector}
                  aria-pressed={blockInspectorVisible}
                  data-testid="toggle-block-inspector-btn"
                  className={`${blockInspectorVisible ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
                >
                  Инспектор: {blockInspectorVisible ? 'ВКЛ' : 'ВЫКЛ'}
                </button>

                <button
                  type="button"
                  onClick={onToggleMinimap}
                  aria-pressed={minimapVisible}
                  className="mc-btn py-1.5 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                >
                  Миникарта: {minimapVisible ? 'ВКЛ' : 'ВЫКЛ'}
                </button>

                <button
                  type="button"
                  onClick={onToggleCameraView}
                  className="mc-btn py-1.5 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                >
                  Вид: {hud.cameraView === 'third' ? '3-е лицо' : '1-е лицо'}
                </button>
              </div>
            </>
          )}

          {activeTab === 'controls' && (
            <>
              {/* Camera & Controls */}
              <div className="flex flex-col gap-1.5" data-testid="pause-controls-settings">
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

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={onToggleTouchControls}
                    aria-pressed={touchControlsEnabled}
                    className={`${touchControlsEnabled ? 'mc-btn-primary' : 'mc-btn'} py-1.5 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
                  >
                    Сенсор: {touchControlsEnabled ? 'ВКЛ' : 'ВЫКЛ'}
                  </button>
                  <button
                    type="button"
                    data-testid="pause-controls-guide-btn"
                    onClick={onOpenControls}
                    className="mc-btn py-1.5 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                  >
                    Клавиши [H]
                  </button>
                </div>
              </div>

              {/* Audio Mixer */}
              <div className="flex flex-col gap-1.5 pt-1.5 border-t border-[#8a8a8a]/50">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-col min-w-0">
                    <span className="font-pixel text-[11px] text-[#3b3b3b]">Аудио-микшер</span>
                    <span
                      className="text-[10px] text-[#4a4a4a] truncate"
                      data-testid="acoustic-zone-label"
                    >
                      Акустика: {hud.acousticZoneLabel}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      data-testid="toggle-sound2-btn"
                      aria-pressed={hud.sound2Enabled}
                      onClick={() => onToggleSound2?.(!hud.sound2Enabled)}
                      className={`${hud.sound2Enabled ? 'mc-btn-primary' : 'mc-btn'} py-1 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
                      title="Звук 2.0 v1 Beta: 24-bit/192 кГц, 7.1 Discrete/HRTF + LFE саббас, 192 кГц реверберация пещер, 32f 655 кГц Rust DSP"
                    >
                      Звук 2.0: {hud.sound2Enabled ? 'ВКЛ' : 'ВЫКЛ'}
                    </button>
                    <button
                      type="button"
                      onClick={onToggleMute}
                      className={`${hud.muted ? 'mc-btn' : 'mc-btn-primary'} py-1 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
                    >
                      {hud.muted ? 'ВЫКЛ' : 'ВКЛ'}
                    </button>
                  </div>
                </div>
                <span
                  className="text-[10px] font-mono text-[#2e5a23] leading-tight"
                  data-testid="audio-quality-label"
                >
                  v1 Beta: {hud.audioQualityLabel}
                </span>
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
            </>
          )}

          {activeTab === 'services' && (
            <div className="flex flex-col gap-2">
              <p className="text-[11px] text-[#3f3f3f] leading-snug">
                Облачные сохранения, кооператив и построение 3D-миров по реальным точкам планеты.
              </p>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onOpenMultiplayer}
                  className={`${hud.multiplayer.connected ? 'mc-btn-primary' : 'mc-btn'} py-2 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap`}
                >
                  {hud.multiplayer.connected ? `Кооп (${hud.multiplayer.players.length + 1})` : 'Сетевая игра'}
                </button>

                <button
                  type="button"
                  data-testid="pause-gdrive-btn"
                  onClick={onOpenGoogleDrive}
                  className="mc-btn py-2 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
                >
                  Google Диск
                </button>

                <button
                  type="button"
                  data-testid="pause-integrations-btn"
                  onClick={onOpenIntegrations}
                  className="mc-btn py-2 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
                >
                  Интеграции
                </button>

                {onOpenGoogleMaps && (
                  <button
                    type="button"
                    data-testid="pause-gmaps-btn"
                    onClick={onOpenGoogleMaps}
                    className="mc-btn py-2 px-2.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
                  >
                    Google Карты 3D
                  </button>
                )}
              </div>

              {onStartGeoDemo && (
                <button
                  type="button"
                  onClick={onStartGeoDemo}
                  className="mc-btn-primary w-full py-2 font-pixel text-xs cursor-pointer whitespace-nowrap"
                >
                  Запустить демо 3D-город (Париж)
                </button>
              )}

              {hud.geoLocation && onOpenGeoExplorer && (
                <button
                  type="button"
                  onClick={onOpenGeoExplorer}
                  className="mc-btn w-full py-2 font-pixel text-xs cursor-pointer whitespace-nowrap"
                >
                  Навигатор места: {hud.geoLocation.placeName}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
