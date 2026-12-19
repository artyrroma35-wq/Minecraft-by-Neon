/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { TitleScreen } from './components/TitleScreen';

const AdvancementsModal = lazy(() =>
  import('./components/AdvancementsModal').then((m) => ({ default: m.AdvancementsModal })),
);
const AnvilModal = lazy(() => import('./components/AnvilModal').then((m) => ({ default: m.AnvilModal })));
const BeaconModal = lazy(() => import('./components/BeaconModal').then((m) => ({ default: m.BeaconModal })));
const BrewingModal = lazy(() => import('./components/BrewingModal').then((m) => ({ default: m.BrewingModal })));
const ChatConsole = lazy(() => import('./components/ChatConsole').then((m) => ({ default: m.ChatConsole })));
const ChestModal = lazy(() => import('./components/ChestModal').then((m) => ({ default: m.ChestModal })));
const CommandPaletteModal = lazy(() =>
  import('./components/CommandPaletteModal').then((m) => ({ default: m.CommandPaletteModal })),
);
const ControlsModal = lazy(() =>
  import('./components/ControlsModal').then((m) => ({ default: m.ControlsModal })),
);
const DebugOverlay = lazy(() =>
  import('./components/DebugOverlay').then((m) => ({ default: m.DebugOverlay })),
);
const EnchantModal = lazy(() => import('./components/EnchantModal').then((m) => ({ default: m.EnchantModal })));
const FurnaceModal = lazy(() => import('./components/FurnaceModal').then((m) => ({ default: m.FurnaceModal })));
const GameOverModal = lazy(() => import('./components/GameOverModal').then((m) => ({ default: m.GameOverModal })));
const GeoExplorerModal = lazy(() =>
  import('./components/GeoExplorerModal').then((m) => ({ default: m.GeoExplorerModal })),
);
const GmailModal = lazy(() => import('./components/GmailModal').then((m) => ({ default: m.GmailModal })));
const GoogleDriveModal = lazy(() =>
  import('./components/GoogleDriveModal').then((m) => ({ default: m.GoogleDriveModal })),
);
const GoogleMapsModal = lazy(() =>
  import('./components/GoogleMapsModal').then((m) => ({ default: m.GoogleMapsModal })),
);
const GoogleSheetsModal = lazy(() =>
  import('./components/GoogleSheetsModal').then((m) => ({ default: m.GoogleSheetsModal })),
);
const GoogleWorkspaceModal = lazy(() =>
  import('./components/GoogleWorkspaceModal').then((m) => ({ default: m.GoogleWorkspaceModal })),
);
const InventoryModal = lazy(() =>
  import('./components/InventoryModal').then((m) => ({ default: m.InventoryModal })),
);
const MobileControls = lazy(() =>
  import('./components/MobileControls').then((m) => ({ default: m.MobileControls })),
);
const MultiplayerModal = lazy(() =>
  import('./components/MultiplayerModal').then((m) => ({ default: m.MultiplayerModal })),
);
const NeoJournalModal = lazy(() =>
  import('./components/NeoJournalModal').then((m) => ({ default: m.NeoJournalModal })),
);
const PauseModal = lazy(() => import('./components/PauseModal').then((m) => ({ default: m.PauseModal })));
const PhotoModeOverlay = lazy(() =>
  import('./components/PhotoModeOverlay').then((m) => ({ default: m.PhotoModeOverlay })),
);
const QuestJournalModal = lazy(() =>
  import('./components/QuestJournalModal').then((m) => ({ default: m.QuestJournalModal })),
);
const RustCanaryModal = lazy(() =>
  import('./components/RustCanaryModal').then((m) => ({ default: m.RustCanaryModal })),
);
const GeminiDecisionsModal = lazy(() =>
  import('./components/GeminiDecisionsModal').then((m) => ({ default: m.GeminiDecisionsModal })),
);
const SmithingModal = lazy(() =>
  import('./components/SmithingModal').then((m) => ({ default: m.SmithingModal })),
);
const TradeModal = lazy(() => import('./components/TradeModal').then((m) => ({ default: m.TradeModal })));
const WorldMapModal = lazy(() =>
  import('./components/WorldMapModal').then((m) => ({ default: m.WorldMapModal })),
);
const WorldsModal = lazy(() =>
  import('./components/WorldsModal').then((m) => ({ default: m.WorldsModal })),
);
import { DEFAULT_PLAYER_SETTINGS, type PlayerSettings } from './game/playerSettings';
import {
  GameMode,
  hasSavedWorld,
  HudSnapshot,
  MinecraftEngine,
  type SavedWorldData,
} from './engine/MinecraftEngine';
import { WeatherType } from './engine/sky';
import { TOTAL_ADVANCEMENTS } from './game/advancements';
import type { GeoWorldProfile } from './game/geoWorld';
import {
  ArmorLoadout,
  createEmptyArmorLoadout,
  MAX_ARMOR_DEFENSE,
  MAX_ARMOR_TOUGHNESS,
} from './game/armor';
import { AudioChannel, DEFAULT_AUDIO_SETTINGS } from './game/audioMixer';
import { BeaconEffectId } from './game/beacon';
import { BlockId } from './game/blocks';
import { createStarterInventory, InventorySlot, SmeltRecipe } from './game/crafting';
import { GraphicsQuality } from './game/dimensions';
import { type ColorGradeId, parseColorGradeToken } from './game/neoRemaster';
import type { ShaderMode } from './game/shaderPack';
import { EnchantOption } from './game/enchanting';
import { createRaidState } from './game/expansions';
import { formatScreenshotFilename } from './game/debugHud';
import {
  BLOCK_INSPECTOR_PREF_STORAGE_KEY,
  parseBlockInspectorPref,
  serializeBlockInspectorPref,
} from './game/blockInspector';
import type { DifficultyId } from './game/difficulty';
import {
  COORDS_PREF_STORAGE_KEY,
  parseCoordsVisiblePref,
  serializeCoordsVisiblePref,
} from './game/hudPrefs';
import type { User } from 'firebase/auth';
import { sanitizeCloudRoomCode } from './services/cloudSanitizers';
import type { GoogleServiceId } from './services/googleServiceScopes';
import { DimensionId } from './game/world';
import type { CommandPaletteAction } from './game/commandPalette';
import { parseWorldPresetToken, type WorldPresetId } from './game/worldPresets';
import { createDefaultGameRules, type GameRuleId } from './game/gamerules';
import { TradeOffer } from './game/trading';
import type { TrackedWaypointTarget } from './game/waypointNav';
import { createDefaultPersistedStats } from './game/worldStats';
import {
  persistCloudWaypoint,
  persistCloudWorldSnapshot,
  syncCloudProfile,
} from './services/cloudSavesApi';
import {
  evaluateGeminiDecision,
  type DecisionHistoryEntry,
  type DecisionMode,
  type DirectorActionRecommendation,
  type RustWorldTelemetry,
} from './services/geminiDecisions';
import { createDynamicContract, createInitialQuestState } from './game/quests';
import { useModalHotkeys } from './hooks/useModalHotkeys';
import type { BrewingAction } from './components/BrewingModal';

function detectMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const narrow = window.innerWidth <= 900;
  return coarse || narrow;
}

const INITIAL_HUD: HudSnapshot = {
  appState: 'title',
  mode: 'survival',
  difficulty: 'normal',
  worldPreset: 'default',
  dimension: 'overworld',
  graphicsQuality: 'high',
  shaderPackEnabled: true,
  shaderMode: 'neo',
  colorGrade: 'neo',
  handheldLightLabel: '',
  comboStreak: 0,
  comboBestStreak: 0,
  comboLastCrit: false,
  structuresBuilt: 0,
  biomesVisitedCount: 1,
  biomeBannerRu: null,
  seed: 'MINECRAFT-42',
  hp: 20,
  maxHp: 20,
  hunger: 20,
  maxHunger: 20,
  oxygen: 10,
  maxOxygen: 10,
  armor: createEmptyArmorLoadout(),
  armorDefense: 0,
  maxArmorDefense: MAX_ARMOR_DEFENSE,
  armorToughness: 0,
  maxArmorToughness: MAX_ARMOR_TOUGHNESS,
  xpLevel: 0,
  xpProgress: 0,
  selectedSlot: 0,
  inventory: createStarterInventory(false),
  offhandSlot: null,
  x: 0,
  y: 26,
  z: 0,
  facing: 'N',
  headingDeg: 0,
  biome: 'Plains',
  timeLabel: 'Day',
  timeOfDay: 0.22,
  weather: 'clear',
  cameraView: 'first',
  dayCount: 1,
  flying: false,
  gliding: false,
  underwater: false,
  inLava: false,
  blockingWithShield: false,
  ridingBoat: false,
  ridingHorse: false,
  ridingMinecart: false,
  horseJumpCharge: 0,
  spyglassZooming: false,
  quickZooming: false,
  nowPlayingDisc: null,
  activeBeacon: null,
  beaconEffect: null,
  bowCharge: 0,
  attackCharge: 1,
  portalOverlay: 0,
  activeBoss: null,
  targetMob: null,
  hitMarker: 0,
  hitMarkerCrit: false,
  statusEffects: [],
  activeChestSlots: null,
  activeEnchantBookshelves: 0,
  damageFlash: 0,
  pointerLocked: false,
  targetBlockId: null,
  targetBlockName: null,
  targetBlockPos: null,
  targetInteractionHint: null,
  arrowCount: 0,
  miningProgress: 0,
  blocksMined: 0,
  blocksPlaced: 0,
  mobsDefeated: 0,
  gameRules: createDefaultGameRules(),
  stats: createDefaultPersistedStats(),
  lastDeathPos: null,
  undoDepth: 0,
  usingCraftingTable: false,
  hasCustomSpawn: false,
  muted: false,
  audioSettings: { ...DEFAULT_AUDIO_SETTINGS },
  sound2Enabled: true,
  acousticZoneLabel: 'Открытый воздух',
  audioQualityLabel: '24-bit / 192 кГц · 7.1 HRTF',
  playerSettings: { ...DEFAULT_PLAYER_SETTINGS },
  renderDistance: 3,
  toastMessage: null,
  advancementBanner: null,
  advancementsUnlocked: 0,
  advancementsTotal: TOTAL_ADVANCEMENTS,
  unlockedAdvancementIds: [],
  pickupFeed: [],
  hotbarPulseTokens: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  backpackPulseToken: 0,
  raid: createRaidState(),
  totemFlash: 0,
  darknessPulse: 0,
  conduitActive: false,
  heroOfVillage: false,
  chatOpen: false,
  chatMessages: [],
  waypoints: [],
  fps: 0,
  frameTimeMs: 0,
  renderBackend: 'WebGL2',
  renderBackendLabel: 'WebGL2 (Fallback)',
  isSoftwareRenderer: false,
  ultraAssets: {
    texturesPbrEnabled: true,
    texturesPbrReady: false,
    texturesPbrResolution: '8192×8192 (8K)',
    texturesPbrTier: '8K',
    ktx2BasisReady: false,
    ktx2Formats: [],
    modelsEnabled: true,
    modelsLoaded: 0,
    modelsTotal: 26,
    modelsTriangles: 0,
    flacEnabled: true,
    flacLoaded: 0,
    flacTotal: 44,
  },
  preloadProgress: {
    ready: false,
    percent: 4,
    stage: 'Инициализация движка',
    detail: 'Запуск графического конвейера...',
  },
  activeBrewingStand: null,
  questState: createInitialQuestState(),
  nearestDungeon: null,
  discoveredDungeonsCount: 0,
  geoLocation: null,
  multiplayer: {
    connected: false,
    roomId: 'SURVIVAL-1',
    roomSeed: 'MINECRAFT-42',
    playerName: 'Стив',
    errorMessage: null,
    players: [],
  },
};

export default function App() {
  return <MinecraftGameApp />;
}

function MinecraftGameApp() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MinecraftEngine | null>(null);
  const manualTouchPrefRef = useRef<boolean>(false);
  const manualMinimapPrefRef = useRef<boolean>(false);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const hudRef = useRef<HudSnapshot>(INITIAL_HUD);
  hudRef.current = hud;
  const [authUser, setAuthUser] = useState<User | null>(null);
  const authUserRef = useRef<User | null>(null);
  authUserRef.current = authUser;
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [serviceTokens, setServiceTokens] = useState<Partial<Record<GoogleServiceId, string>>>({});
  const [gmailInitialRecipient, setGmailInitialRecipient] = useState<string | undefined>(undefined);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState<boolean>(false);
  const pendingInviteRoomRef = useRef<string | null>(null);
  const [saveExists, setSaveExists] = useState<boolean>(() => hasSavedWorld());
  const [touchControlsEnabled, setTouchControlsEnabled] = useState<boolean>(() =>
    detectMobileDevice(),
  );
  const [minimapVisible, setMinimapVisible] = useState<boolean>(false);
  const [debugOverlayVisible, setDebugOverlayVisible] = useState<boolean>(false);
  const [cinematicHudHidden, setCinematicHudHidden] = useState<boolean>(false);
  const [screenshotFlash, setScreenshotFlash] = useState<boolean>(false);
  const [worldsOpen, setWorldsOpen] = useState<boolean>(false);
  const [rustCanaryOpen, setRustCanaryOpen] = useState<boolean>(false);
  const [geminiDecisionsOpen, setGeminiDecisionsOpen] = useState<boolean>(false);
  const [geminiDecisionsMode, setGeminiDecisionsMode] = useState<DecisionMode>('world_director');
  const [autoDirectorEnabled, setAutoDirectorEnabled] = useState<boolean>(false);
  const [chatShieldEnabled, setChatShieldEnabled] = useState<boolean>(false);
  const [decisionPulseActive, setDecisionPulseActive] = useState<boolean>(false);
  const [decisionHistory, setDecisionHistory] = useState<DecisionHistoryEntry[]>([]);
  const decisionPulseBusyRef = useRef<boolean>(false);
  const runLiveDecisionPulseRef = useRef<
    ((mode: DecisionMode, source: 'auto' | 'hotkey' | 'chat', autoExecute: boolean) => Promise<void>) | null
  >(null);
  const [controlsOpen, setControlsOpen] = useState<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [neoJournalOpen, setNeoJournalOpen] = useState<boolean>(false);
  const [geoExplorerOpen, setGeoExplorerOpen] = useState<boolean>(false);
  const [photoModeOpen, setPhotoModeOpen] = useState<boolean>(false);
  const [photoFov, setPhotoFov] = useState<number>(72);
  const [generatingContract, setGeneratingContract] = useState<boolean>(false);
  const [trackedWaypoint, setTrackedWaypoint] = useState<TrackedWaypointTarget | null>(null);
  const [activeWorldId, setActiveWorldId] = useState<string | null>(null);
  const [activeWorldName, setActiveWorldName] = useState<string | null>(null);
  const [coordsVisible, setCoordsVisible] = useState<boolean>(() => {
    try {
      return parseCoordsVisiblePref(window.localStorage.getItem(COORDS_PREF_STORAGE_KEY), true);
    } catch {
      return true;
    }
  });
  const [blockInspectorVisible, setBlockInspectorVisible] = useState<boolean>(() => {
    try {
      return parseBlockInspectorPref(
        window.localStorage.getItem(BLOCK_INSPECTOR_PREF_STORAGE_KEY),
        false,
      );
    } catch {
      return false;
    }
  });

  const firebaseStartedRef = useRef<boolean>(false);
  const firebaseCleanupRef = useRef<(() => void) | null>(null);

  const ensureFirebaseAuth = useCallback(() => {
    if (firebaseStartedRef.current) return;
    firebaseStartedRef.current = true;
    let cancelled = false;
    void Promise.all([import('firebase/auth'), import('./firebase')])
      .then(([{ onAuthStateChanged }, { auth, subscribeServiceTokens }]) => {
        if (cancelled) return;
        const unsubAuth = onAuthStateChanged(auth, (user) => {
          setAuthUser(user);
          setAuthReady(true);
          if (user) {
            void syncCloudProfile(user);
          }
        });
        const unsubTokens = subscribeServiceTokens((tokens) => {
          setServiceTokens(tokens);
        });
        firebaseCleanupRef.current = () => {
          unsubAuth();
          unsubTokens();
        };
      })
      .catch(() => {
        if (!cancelled) setAuthReady(true);
      });
    firebaseCleanupRef.current = () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onMapsQuotaExceeded = () => {
      setMapsQuotaExceeded(true);
    };
    window.addEventListener('gmp-quota-exceeded', onMapsQuotaExceeded);
    return () => {
      firebaseCleanupRef.current?.();
      window.removeEventListener('gmp-quota-exceeded', onMapsQuotaExceeded);
    };
  }, []);

  // Load Firebase Auth lazily ONLY when entering a cloud/multiplayer/Google integration view or ?room= invite
  useEffect(() => {
    if (
      hud.appState === 'multiplayer' ||
      hud.appState === 'gdrive' ||
      hud.appState === 'gsheets' ||
      hud.appState === 'gmail' ||
      hud.appState === 'workspace' ||
      pendingInviteRoomRef.current !== null
    ) {
      ensureFirebaseAuth();
    }
  }, [hud.appState, ensureFirebaseAuth]);

  const handleToggleCoords = useCallback(() => {
    setCoordsVisible((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(COORDS_PREF_STORAGE_KEY, serializeCoordsVisiblePref(next));
      } catch {
        // Ignore storage quota / privacy restrictions
      }
      return next;
    });
  }, []);

  const handleToggleBlockInspector = useCallback(() => {
    setBlockInspectorVisible((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          BLOCK_INSPECTOR_PREF_STORAGE_KEY,
          serializeBlockInspectorPref(next),
        );
      } catch {
        // Ignore storage quota / privacy restrictions
      }
      return next;
    });
  }, []);

  const handleOpenControls = useCallback(() => {
    setControlsOpen(true);
  }, []);

  const handleCloseControls = useCallback(() => {
    setControlsOpen(false);
  }, []);

  const handleQuickScreenshot = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    setScreenshotFlash(true);
    window.setTimeout(() => setScreenshotFlash(false), 160);
    const blob = await engine.captureScreenshotBlob();
    if (!blob) return;
    const filename = formatScreenshotFilename();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    engine.notifyScreenshotSaved(filename);
  }, []);

  const handleOpenAdvancements = useCallback(() => {
    engineRef.current?.openAdvancements();
  }, []);

  const handleClosePhotoMode = useCallback(() => {
    setPhotoModeOpen(false);
    engineRef.current?.setPhotoFovOverride(null);
  }, []);

  const handleTogglePhotoMode = useCallback(() => {
    setPhotoModeOpen((prev) => {
      const next = !prev;
      if (next) {
        setCommandPaletteOpen(false);
        const startFov = hudRef.current.playerSettings.fov;
        setPhotoFov(startFov);
        engineRef.current?.setPhotoFovOverride(startFov);
        if (document.pointerLockElement) {
          document.exitPointerLock?.();
        }
      } else {
        engineRef.current?.setPhotoFovOverride(null);
      }
      return next;
    });
  }, []);

  const handlePhotoTimeChange = useCallback((t: number) => {
    engineRef.current?.setNormalizedTimeOfDay(t);
  }, []);

  const handlePhotoFovChange = useCallback((fov: number) => {
    setPhotoFov(fov);
    engineRef.current?.setPhotoFovOverride(fov);
  }, []);

  const handlePhotoWeatherChange = useCallback((weather: WeatherType) => {
    engineRef.current?.setWeather(weather, true);
  }, []);

  const handleExecutePaletteAction = useCallback(
    (action: CommandPaletteAction) => {
      setCommandPaletteOpen(false);
      if (action.command) {
        engineRef.current?.sendChatOrCommand(action.command);
        return;
      }
      if (action.uiAction === 'photo_mode') {
        if (!photoModeOpen) handleTogglePhotoMode();
      } else if (action.uiAction === 'neo_journal') {
        setNeoJournalOpen(true);
        if (document.pointerLockElement) document.exitPointerLock?.();
      } else if (action.uiAction === 'screenshot') {
        void handleQuickScreenshot();
      } else if (action.uiAction === 'world_map') {
        engineRef.current?.openWorldMap();
      } else if (action.uiAction === 'advancements') {
        engineRef.current?.openAdvancements();
      } else if (action.uiAction === 'controls') {
        setControlsOpen(true);
      } else if (action.uiAction === 'worlds') {
        setWorldsOpen(true);
      }
    },
    [handleQuickScreenshot, handleTogglePhotoMode, photoModeOpen],
  );

  const handleOpenWorlds = useCallback(() => {
    setWorldsOpen(true);
  }, []);

  const handleCloseWorlds = useCallback(() => {
    setWorldsOpen(false);
  }, []);

  const handleStartNewWorldFromSlots = useCallback(
    (mode: GameMode, seed: string, worldName: string) => {
      setWorldsOpen(false);
      setActiveWorldId(null);
      setActiveWorldName(worldName);
      engineRef.current?.startGame(mode, seed);
    },
    [],
  );

  const handleLoadWorldSlot = useCallback((id: string, name: string, data: SavedWorldData) => {
    setWorldsOpen(false);
    setActiveWorldId(id);
    setActiveWorldName(name);
    const ok = engineRef.current?.importWorldSnapshot(data);
    if (ok) {
      setSaveExists(true);
    }
  }, []);

  useEffect(() => {
    if (!worldsOpen) return;
    const onEscapeWorlds = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setWorldsOpen(false);
      }
    };
    window.addEventListener('keydown', onEscapeWorlds, true);
    return () => window.removeEventListener('keydown', onEscapeWorlds, true);
  }, [worldsOpen]);

  useEffect(() => {
    if (!controlsOpen) return;
    const onEscapeControls = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyH') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setControlsOpen(false);
      }
    };
    window.addEventListener('keydown', onEscapeControls, true);
    return () => window.removeEventListener('keydown', onEscapeControls, true);
  }, [controlsOpen]);

  useEffect(() => {
    const onResize = () => {
      const mobile = detectMobileDevice();
      if (!manualTouchPrefRef.current) {
        setTouchControlsEnabled(mobile);
      }
      if (!manualMinimapPrefRef.current) {
        setMinimapVisible(!mobile);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const isCtrlK = (e.ctrlKey || e.metaKey) && e.code === 'KeyK';
      if (isCtrlK && hudRef.current.appState === 'playing' && !hudRef.current.chatOpen) {
        e.preventDefault();
        setCommandPaletteOpen((v) => {
          const next = !v;
          if (next && document.pointerLockElement) document.exitPointerLock?.();
          return next;
        });
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'KeyK' && hudRef.current.appState === 'playing' && !hudRef.current.chatOpen) {
        e.preventDefault();
        setNeoJournalOpen(false);
        setCommandPaletteOpen((v) => {
          const next = !v;
          if (next && document.pointerLockElement) document.exitPointerLock?.();
          return next;
        });
      } else if (e.code === 'KeyJ' && hudRef.current.appState === 'playing' && !hudRef.current.chatOpen) {
        e.preventDefault();
        setCommandPaletteOpen(false);
        setNeoJournalOpen((v) => {
          const next = !v;
          if (next && document.pointerLockElement) document.exitPointerLock?.();
          return next;
        });
      } else if (e.code === 'F4' && hudRef.current.appState === 'playing' && !hudRef.current.chatOpen) {
        e.preventDefault();
        setNeoJournalOpen(false);
        handleTogglePhotoMode();
      } else if (e.code === 'KeyB') {
        manualMinimapPrefRef.current = true;
        setMinimapVisible((v) => !v);
      } else if (e.code === 'KeyG' && hudRef.current.appState === 'playing' && !hudRef.current.chatOpen) {
        e.preventDefault();
        setGeminiDecisionsMode('world_director');
        setGeminiDecisionsOpen((v) => {
          const next = !v;
          if (next && document.pointerLockElement) document.exitPointerLock?.();
          return next;
        });
      } else if (e.code === 'KeyV' && hudRef.current.appState === 'playing' && !hudRef.current.chatOpen) {
        e.preventDefault();
        const cur = hudRef.current;
        const isNight = cur.timeOfDay > 0.78 || cur.timeOfDay < 0.14;
        const pulseMode: DecisionMode = cur.hp <= 12 || isNight ? 'combat_tactics' : 'world_director';
        void runLiveDecisionPulseRef.current?.(pulseMode, 'hotkey', true);
      } else if (e.code === 'KeyH') {
        if (!hudRef.current.chatOpen && (hudRef.current.appState === 'playing' || hudRef.current.appState === 'paused')) {
          e.preventDefault();
          setControlsOpen((v) => !v);
        }
      } else if (e.code === 'F1') {
        e.preventDefault();
        setCinematicHudHidden((v) => !v);
      } else if (e.code === 'F2') {
        e.preventDefault();
        if (hudRef.current.appState === 'playing') {
          void handleQuickScreenshot();
        }
      } else if (e.code === 'F3') {
        e.preventDefault();
        setDebugOverlayVisible((v) => !v);
      } else if (e.code === 'Escape' && geoExplorerOpen) {
        e.preventDefault();
        setGeoExplorerOpen(false);
      } else if (e.code === 'Escape' && neoJournalOpen) {
        e.preventDefault();
        setNeoJournalOpen(false);
      } else if (e.code === 'Escape' && photoModeOpen) {
        e.preventDefault();
        handleClosePhotoMode();
      } else if (e.code === 'Escape' && cinematicHudHidden) {
        setCinematicHudHidden(false);
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handleQuickScreenshot, handleTogglePhotoMode, handleClosePhotoMode, cinematicHudHidden, photoModeOpen, neoJournalOpen, geoExplorerOpen]);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new MinecraftEngine(mount, (snapshot) => {
      setHud(snapshot);
    });
    engine.setTouchMode(detectMobileDevice());
    engineRef.current = engine;

    const params = new URLSearchParams(window.location.search);
    const qualityParam = params.get('quality');
    if (
      qualityParam === 'ultra_lite' ||
      qualityParam === 'low' ||
      qualityParam === 'medium' ||
      qualityParam === 'high' ||
      qualityParam === 'ultra'
    ) {
      engine.setGraphicsQuality(qualityParam);
    }
    const rdParam = params.get('renderDistance');
    if (rdParam !== null) {
      const parsedRd = Number(rdParam);
      if (Number.isFinite(parsedRd)) {
        engine.setRenderDistance(parsedRd);
      }
    }
    const shadersParam = params.get('shaders');
    if (shadersParam === '0' || shadersParam === 'false' || shadersParam === 'off') {
      engine.setShaderMode('off', false);
    } else if (shadersParam === 'bsl' || shadersParam === 'standard') {
      engine.setShaderMode('standard', false);
    } else if (shadersParam === 'vibrant' || shadersParam === 'plus') {
      engine.setShaderMode('vibrant', false);
    } else if (shadersParam === 'neo') {
      engine.setShaderMode('neo', false);
    } else if (shadersParam === '1' || shadersParam === 'true' || shadersParam === 'v2') {
      engine.setShaderMode('v2', false);
    }
    const gradeParam = parseColorGradeToken(params.get('grade') ?? undefined);
    if (gradeParam) {
      engine.setColorGrade(gradeParam, false);
    }
    const weatherParam = params.get('weather');
    if (weatherParam === 'rain' || weatherParam === 'snow') {
      engine.setWeather(weatherParam, true);
    }
    const timeParam = params.get('time');
    if (timeParam === 'dawn' || timeParam === 'day' || timeParam === 'sunset' || timeParam === 'night') {
      engine.setTimeOfDay(timeParam);
    }
    const inviteRoomParam = params.get('room');
    if (params.get('canary') === '1') {
      setRustCanaryOpen(true);
    }
    if (inviteRoomParam && inviteRoomParam.trim().length > 0) {
      const cleanCode = sanitizeCloudRoomCode(inviteRoomParam);
      pendingInviteRoomRef.current = cleanCode;
      engine.startGame('survival');
      engine.openMultiplayer(cleanCode);
    } else if (params.get('geodemo') === '1') {
      const modeParam = params.get('mode') === 'survival' ? 'survival' : 'creative';
      engine.startSyntheticGeoDemo(modeParam);
    } else if (params.get('autostart') === '1') {
      const modeParam = params.get('mode') === 'creative' ? 'creative' : 'survival';
      const presetParam = parseWorldPresetToken(params.get('preset') ?? undefined) ?? undefined;
      engine.startGame(modeParam, undefined, undefined, presetParam);
      const dimParam = params.get('dimension');
      if (dimParam === 'nether' || dimParam === 'end') {
        engine.travelToDimension(dimParam);
      }
      if (params.get('look') === 'sun') {
        engine.faceSun();
      }
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Auto-join invited ?room=CODE room as soon as Firebase auth is ready & user is signed in
  useEffect(() => {
    const inviteCode = pendingInviteRoomRef.current;
    if (!inviteCode || !authReady || !authUser || !engineRef.current) return;
    pendingInviteRoomRef.current = null;
    const displayName = authUser.displayName?.split(' ')[0]?.slice(0, 18) || 'Стив';
    void engineRef.current.connectMultiplayer(inviteCode, displayName, true);
  }, [authReady, authUser]);

  useEffect(() => {
    engineRef.current?.setTouchMode(touchControlsEnabled);
  }, [touchControlsEnabled]);

  const handleToggleTouchControls = useCallback(() => {
    manualTouchPrefRef.current = true;
    setTouchControlsEnabled((v) => !v);
  }, []);

  const handleToggleMinimap = useCallback(() => {
    manualMinimapPrefRef.current = true;
    setMinimapVisible((v) => !v);
  }, []);

  const getMinimapData = useCallback(() => {
    return engineRef.current?.getMinimapData() ?? null;
  }, []);

  const handleStart = useCallback(
    (mode: GameMode, seed: string, difficulty: DifficultyId, worldPreset: WorldPresetId) => {
      engineRef.current?.startGame(mode, seed, difficulty, worldPreset);
    },
    [],
  );

  const handleContinue = useCallback(() => {
    engineRef.current?.loadSavedWorld();
  }, []);

  const handleSelectSlot = useCallback((idx: number) => {
    engineRef.current?.selectHotbarSlot(idx);
  }, []);

  const handleOpenInventory = useCallback(() => {
    engineRef.current?.openInventory(false);
  }, []);

  const handleOpenWorldMap = useCallback(() => {
    engineRef.current?.openWorldMap();
  }, []);

  const handleOpenMultiplayer = useCallback(() => {
    engineRef.current?.openMultiplayer();
  }, []);

  const handleOpenMultiplayerFromTitle = useCallback(() => {
    engineRef.current?.startGame(hudRef.current.mode, hudRef.current.seed);
    engineRef.current?.openMultiplayer();
  }, []);

  const handleOpenGoogleDrive = useCallback(() => {
    engineRef.current?.openGoogleDrive();
  }, []);

  const handleOpenGoogleSheets = useCallback(() => {
    engineRef.current?.openGoogleSheets();
  }, []);

  const handleOpenGmail = useCallback(() => {
    setGmailInitialRecipient(undefined);
    engineRef.current?.openGmail();
  }, []);

  const handleOpenGoogleMaps = useCallback(() => {
    engineRef.current?.openGoogleMaps();
  }, []);

  const handleBuildGeoWorld = useCallback((profile: GeoWorldProfile, modeOverride?: GameMode) => {
    const mode = modeOverride ?? hudRef.current.mode;
    setGeoExplorerOpen(false);
    engineRef.current?.resetWorldFromGeoProfile(profile, mode);
  }, []);

  const handleStartGeoDemo = useCallback(() => {
    setGeoExplorerOpen(false);
    engineRef.current?.startSyntheticGeoDemo('creative');
  }, []);

  const handleOpenGeoExplorer = useCallback(() => {
    if (hudRef.current.appState === 'paused') {
      engineRef.current?.resumeGame();
    }
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    setGeoExplorerOpen(true);
  }, []);

  const handleCloseGeoExplorer = useCallback(() => {
    setGeoExplorerOpen(false);
  }, []);

  const handleTrackGeoPlace = useCallback((placeId: string | null) => {
    engineRef.current?.setTrackedGeoPlace(placeId);
  }, []);

  const handleTeleportGeoPlace = useCallback((placeId: string) => {
    engineRef.current?.teleportToGeoPlace(placeId);
    setGeoExplorerOpen(false);
  }, []);

  const handleToggleGeoAerialTour = useCallback(() => {
    engineRef.current?.toggleGeoAerialTour();
  }, []);

  const handleToggleUltraAsset = useCallback(
    (key: 'enable4kTextures' | 'enableUltraModels' | 'enableFlacAudio', value: boolean) => {
      engineRef.current?.setUltraAssetPref(key, value);
    },
    [],
  );

  const handleOpenChatFromPause = useCallback(() => {
    engineRef.current?.resumeGame();
    engineRef.current?.setChatOpen(true);
  }, []);

  const handleOpenWorkspace = useCallback(() => {
    engineRef.current?.openGoogleWorkspace();
  }, []);

  const handleOpenGmailWithRecipient = useCallback((email: string) => {
    setGmailInitialRecipient(email);
    engineRef.current?.openGmail();
  }, []);

  const handleImportWaypoints = useCallback((waypoints: Parameters<MinecraftEngine['importWaypoints']>[0]): number => {
    return engineRef.current?.importWaypoints(waypoints) ?? 0;
  }, []);

  const handleExportWorld = useCallback((): SavedWorldData | null => {
    return engineRef.current?.exportWorldSnapshot() ?? null;
  }, []);

  const handleImportWorld = useCallback((data: SavedWorldData, label: string): boolean => {
    return engineRef.current?.importWorldSnapshot(data, label) ?? false;
  }, []);

  const handleCaptureScreenshot = useCallback(async (): Promise<Blob | null> => {
    return (await engineRef.current?.captureScreenshotBlob()) ?? null;
  }, []);

  const handleOpenChat = useCallback(() => {
    engineRef.current?.setChatOpen(true);
  }, []);

  const handleCloseChat = useCallback(() => {
    engineRef.current?.setChatOpen(false);
  }, []);

  const handleSendChat = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const lower = trimmed.toLowerCase();

      if (lower === '/decision' || lower === '/d2') {
        if (document.pointerLockElement) document.exitPointerLock?.();
        setGeminiDecisionsMode('world_director');
        setGeminiDecisionsOpen(true);
        return;
      }
      if (lower === '/director') {
        void runLiveDecisionPulseRef.current?.('world_director', 'chat', true);
        return;
      }
      if (lower === '/tactics') {
        void runLiveDecisionPulseRef.current?.('combat_tactics', 'chat', true);
        return;
      }
      if (lower === '/architect') {
        void runLiveDecisionPulseRef.current?.('world_architect', 'chat', true);
        return;
      }
      if (lower === '/critic') {
        void runLiveDecisionPulseRef.current?.('scene_critic', 'chat', false);
        return;
      }

      if (chatShieldEnabled && !trimmed.startsWith('/')) {
        const engine = engineRef.current;
        engine?.notifyDecision('Щит Decision 2 проверяет сообщение…');
        void evaluateGeminiDecision({
          mode: 'chat_moderation',
          textInput: trimmed,
        })
          .then((res) => {
            const safeAns = res.answers.find((a) => a.key === 'is_safe');
            const intentAns = res.answers.find((a) => a.key === 'intent');
            const urgencyAns = res.answers.find((a) => a.key === 'urgency');
            const isSafe = safeAns?.type === 'noul' ? safeAns.verdict : true;
            const safePct = safeAns?.type === 'noul' ? Math.round(safeAns.noul * 100) : 100;

            setDecisionHistory((prev) =>
              [
                {
                  id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  timestamp: Date.now(),
                  mode: 'chat_moderation' as DecisionMode,
                  source: 'chat' as const,
                  elapsedMs: res.elapsedMs,
                  headline: isSafe ? `Чат одобрен (${safePct}%)` : `Чат заблокирован (${safePct}%)`,
                  confidence: safeAns?.confidence ?? 1,
                  response: res,
                },
                ...prev,
              ].slice(0, 12),
            );

            if (!isSafe) {
              engine?.notifyDecision(
                `Щит Decision 2 заблокировал сообщение (${safePct}%)`,
                `[Щит Decision 2] Сообщение отклонено (P(safe) = ${safePct}%).`,
              );
              return;
            }
            const tagMap: Record<string, string> = {
              building_showcase: '[ПОСТРОЙКА]',
              trade_offer: '[ТОРГ]',
              team_quest: '[КОМАНДА]',
              help_request: '[ПОМОЩЬ]',
            };
            const intentTag =
              intentAns?.type === 'choice' && tagMap[intentAns.choice] ? `${tagMap[intentAns.choice]} ` : '';
            const urgentTag =
              urgencyAns?.type === 'score' && urgencyAns.score >= 1.5 ? '[СРОЧНО] ' : '';
            engine?.sendChatOrCommand(`${urgentTag}${intentTag}${trimmed}`);
          })
          .catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : 'Ошибка Щита Decision 2';
            engine?.notifyDecision(`Щит Decision 2: ${msg}`, `[Щит Decision 2] ${msg}`);
          });
        return;
      }

      engineRef.current?.sendChatOrCommand(trimmed);
    },
    [chatShieldEnabled],
  );

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleChangeAudioVolume = useCallback((channel: AudioChannel, value: number) => {
    engineRef.current?.setAudioVolume(channel, value);
  }, []);

  const handleToggleSound2 = useCallback((enabled: boolean) => {
    engineRef.current?.setSound2Enabled(enabled);
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.pauseGame();
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.resumeGame();
  }, []);

  const backupCurrentWorldToCloud = useCallback(() => {
    const user = authUserRef.current;
    const snapshot = engineRef.current?.exportWorldSnapshot();
    if (!user || !snapshot) return;
    const current = hudRef.current;
    void persistCloudWorldSnapshot(user, {
      name: `Мир ${current.seed}`,
      seed: current.seed,
      mode: current.mode,
      dimension: current.dimension,
      dayCount: current.dayCount,
      blocksMined: current.blocksMined,
      blocksPlaced: current.blocksPlaced,
      mobsDefeated: current.mobsDefeated,
      xpLevel: current.xpLevel,
      advancementsUnlocked: current.advancementsUnlocked,
      snapshot,
    });
  }, []);

  const handleSave = useCallback(() => {
    const ok = engineRef.current?.saveWorld();
    if (ok) {
      setSaveExists(true);
      backupCurrentWorldToCloud();
    }
  }, [backupCurrentWorldToCloud]);

  const handleChangeMode = useCallback((mode: GameMode) => {
    engineRef.current?.setGameMode(mode);
  }, []);

  const handleChangeDifficulty = useCallback((difficulty: DifficultyId) => {
    engineRef.current?.setDifficulty(difficulty);
  }, []);

  const handleSetGameRule = useCallback((rule: GameRuleId, value: boolean) => {
    engineRef.current?.setGameRule(rule, value);
  }, []);

  const handleSetTime = useCallback((preset: 'dawn' | 'day' | 'sunset' | 'night') => {
    engineRef.current?.setTimeOfDay(preset);
  }, []);

  const handleSetWeather = useCallback((weather: WeatherType) => {
    engineRef.current?.setWeather(weather);
  }, []);

  const handleToggleCameraView = useCallback(() => {
    engineRef.current?.toggleCameraView();
  }, []);

  const handleSmelt = useCallback((recipe: SmeltRecipe) => {
    engineRef.current?.smeltRecipe(recipe);
  }, []);

  const handleChangeRenderDistance = useCallback((chunks: number) => {
    engineRef.current?.setRenderDistance(chunks);
  }, []);

  const handleChangeGraphicsQuality = useCallback((quality: GraphicsQuality) => {
    engineRef.current?.setGraphicsQuality(quality);
  }, []);

  const handleChangeShaderMode = useCallback((mode: ShaderMode) => {
    engineRef.current?.setShaderMode(mode);
  }, []);

  const handleChangeColorGrade = useCallback((grade: ColorGradeId) => {
    engineRef.current?.setColorGrade(grade);
  }, []);

  const handleUpdatePlayerSettings = useCallback((patch: Partial<PlayerSettings>) => {
    engineRef.current?.setPlayerSettings(patch);
  }, []);

  const handleVillagerTrade = useCallback((offer: TradeOffer) => {
    engineRef.current?.executeVillagerTrade(offer);
  }, []);

  const handleReturnToTitle = useCallback(() => {
    const ok = engineRef.current?.saveWorld();
    if (ok) {
      setSaveExists(true);
      backupCurrentWorldToCloud();
    }
    engineRef.current?.returnToTitle();
  }, [backupCurrentWorldToCloud]);

  const handleUpdateInventory = useCallback((next: InventorySlot[]) => {
    engineRef.current?.setInventory(next);
  }, []);

  const handleUpdateOffhand = useCallback((next: InventorySlot) => {
    engineRef.current?.setOffhandSlot(next);
  }, []);

  const handleSwapOffhand = useCallback(() => {
    engineRef.current?.swapOffhand();
  }, []);

  const handleVirtualMove = useCallback((fwd: number, strafe: number) => {
    engineRef.current?.setVirtualMove(fwd, strafe);
  }, []);

  const handleVirtualJump = useCallback((held: boolean) => {
    engineRef.current?.setVirtualJump(held);
  }, []);

  const handleVirtualSprint = useCallback((active: boolean) => {
    engineRef.current?.setVirtualSprint(active);
  }, []);

  const handleVirtualSneak = useCallback((active: boolean) => {
    engineRef.current?.setVirtualSneak(active);
  }, []);

  const handleVirtualMine = useCallback((held: boolean) => {
    engineRef.current?.setVirtualMining(held);
  }, []);

  const handleVirtualUse = useCallback(() => {
    engineRef.current?.triggerVirtualUse();
  }, []);

  const handleUpdateArmor = useCallback((next: ArmorLoadout) => {
    engineRef.current?.setArmor(next);
  }, []);

  const handleUpdateChest = useCallback((nextChest: InventorySlot[], nextInventory: InventorySlot[]) => {
    engineRef.current?.updateActiveChest(nextChest, nextInventory);
  }, []);

  const handleEnchantSlot = useCallback((slotIndex: number, option: EnchantOption) => {
    engineRef.current?.enchantInventorySlot(slotIndex, option);
  }, []);

  const handleAnvilForge = useCallback(
    (primaryIdx: number, secondaryIdx: number | null, customName: string) => {
      engineRef.current?.applyAnvilForge(primaryIdx, secondaryIdx, customName);
    },
    [],
  );

  const handleBeaconEffect = useCallback((effect: BeaconEffectId | null) => {
    engineRef.current?.setBeaconEffect(effect);
  }, []);

  const handleSmithingUpgrade = useCallback((slotIdx: number) => {
    engineRef.current?.applySmithingUpgrade(slotIdx);
  }, []);

  const handleOpenQuestJournal = useCallback(() => {
    engineRef.current?.openQuestJournal();
  }, []);

  useModalHotkeys({
    hudRef,
    onToggleQuestJournal: handleOpenQuestJournal,
  });

  const handleBrewingAction = useCallback((action: BrewingAction) => {
    engineRef.current?.interactBrewingStand(action);
  }, []);

  const handleSelectTrackedQuest = useCallback((questId: string) => {
    engineRef.current?.selectTrackedQuest(questId);
  }, []);

  const handleClaimQuestReward = useCallback((questId: string) => {
    engineRef.current?.claimQuestRewardById(questId);
  }, []);

  const handleTrackNearestDungeon = useCallback(() => {
    const nearest = hudRef.current.nearestDungeon;
    if (!nearest) return;
    setTrackedWaypoint({
      id: `crypt-${nearest.id}`,
      name: nearest.nameRu,
      x: nearest.x,
      y: nearest.y,
      z: nearest.z,
      dimension: 'overworld',
      color: '#c084fc',
    });
  }, []);

  const handleTeleportNearestDungeon = useCallback(() => {
    engineRef.current?.locateOrTeleportDungeon(true);
  }, []);

  const handleGenerateDynamicContract = useCallback(() => {
    if (generatingContract) return;
    setGeneratingContract(true);
    const seedIndex =
      hudRef.current.questState.dynamicQuests.length +
      hudRef.current.discoveredDungeonsCount +
      hudRef.current.dayCount;
    const telemetry: RustWorldTelemetry = {
      seed: hudRef.current.seed,
      creative: hudRef.current.mode === 'creative',
      pos: { x: hudRef.current.x, y: hudRef.current.y, z: hudRef.current.z },
      health: hudRef.current.hp,
      hunger: hudRef.current.hunger,
      blocksMined: hudRef.current.blocksMined,
      blocksPlaced: hudRef.current.blocksPlaced,
      renderedChunks: hudRef.current.renderDistance * hudRef.current.renderDistance * 4,
      mobCount: hudRef.current.mobsDefeated + 12,
      timeOfDay: hudRef.current.timeOfDay,
      selectedBlock: hudRef.current.targetBlockName ?? 'Блок',
      biome: hudRef.current.biome,
      dimension: hudRef.current.dimension,
      weather: hudRef.current.weather,
      mobsDefeated: hudRef.current.mobsDefeated,
      xpLevel: hudRef.current.xpLevel,
      armorDefense: hudRef.current.armorDefense,
      dayCount: hudRef.current.dayCount,
      shaderMode: hudRef.current.shaderMode,
      colorGrade: hudRef.current.colorGrade,
      difficulty: hudRef.current.difficulty,
    };
    void evaluateGeminiDecision({
      mode: 'world_director',
      telemetry,
    })
      .then((res) => {
        const rawSummary = res.directorAction?.summary ?? res.directorAction?.label ?? '';
        const summaryHint = rawSummary.trim().length > 0
          ? `Decision 2: ${rawSummary.trim()}`
          : undefined;
        const contract = createDynamicContract(seedIndex, summaryHint);
        engineRef.current?.addDynamicQuestContract(contract);
      })
      .catch(() => {
        const contract = createDynamicContract(seedIndex);
        engineRef.current?.addDynamicQuestContract(contract);
      })
      .finally(() => {
        setGeneratingContract(false);
      });
  }, [generatingContract]);

  const handleSampleWorldMap = useCallback((radius: number) => {
    return (
      engineRef.current?.getWorldMapSample(radius) ?? {
        size: 1,
        centerX: 0,
        centerZ: 0,
        colors: ['#1e293b'],
      }
    );
  }, []);

  const handleAddWaypoint = useCallback((name: string, color?: string) => {
    engineRef.current?.addWaypoint(name, color);
    const user = authUserRef.current;
    if (user) {
      const current = hudRef.current;
      void persistCloudWaypoint(user, {
        seed: current.seed,
        dimension: current.dimension,
        name,
        x: current.x,
        y: current.y,
        z: current.z,
        color,
      });
    }
  }, []);

  const handleAddWaypointAt = useCallback(
    (name: string, x: number, z: number, color?: string) => {
      engineRef.current?.addWaypointAt(name, x, z, color);
      const user = authUserRef.current;
      if (user) {
        const current = hudRef.current;
        void persistCloudWaypoint(user, {
          seed: current.seed,
          dimension: current.dimension,
          name,
          x,
          y: current.y,
          z,
          color,
        });
      }
    },
    [],
  );

  const handleRemoveWaypoint = useCallback((id: string) => {
    engineRef.current?.removeWaypoint(id);
    setTrackedWaypoint((prev) => (prev?.id === id ? null : prev));
  }, []);

  const handleClearTrackedWaypoint = useCallback(() => {
    setTrackedWaypoint(null);
  }, []);

  const handleTeleport = useCallback((x: number, y: number, z: number) => {
    engineRef.current?.teleportTo(x, y, z);
  }, []);

  const handleConnectMultiplayer = useCallback(async (roomId: string, playerName: string, isPublic = true) => {
    await engineRef.current?.connectMultiplayer(roomId, playerName, isPublic);
  }, []);

  const handleDisconnectMultiplayer = useCallback(() => {
    engineRef.current?.disconnectMultiplayer();
  }, []);

  const handleTeleportToPlayer = useCallback((x: number, y: number, z: number, dimension: DimensionId) => {
    engineRef.current?.teleportToPlayer(x, y, z, dimension);
  }, []);

  const handleGiveCreativeItem = useCallback((id: BlockId) => {
    engineRef.current?.giveCreativeItem(id);
  }, []);

  const handleRespawn = useCallback(() => {
    engineRef.current?.respawnPlayer();
  }, []);

  const handleRespawnWithDeathPin = useCallback(() => {
    const death = hudRef.current.lastDeathPos;
    if (death) {
      const pinName = `Смерть (${death.x}, ${death.z})`;
      engineRef.current?.addWaypointAt(pinName, death.x, death.z, '#ef4444');
      setTrackedWaypoint({
        id: `death-${death.x}-${death.z}`,
        name: pinName,
        x: death.x,
        y: death.y,
        z: death.z,
        dimension: death.dimension,
        color: '#ef4444',
      });
    }
    engineRef.current?.respawnPlayer();
  }, []);

  const handleOpenGeminiDecisions = useCallback((mode: DecisionMode = 'world_director') => {
    if (document.pointerLockElement) document.exitPointerLock?.();
    setGeminiDecisionsMode(mode);
    setGeminiDecisionsOpen(true);
  }, []);

  const buildLiveDecisionTelemetry = useCallback((): RustWorldTelemetry => {
    const cur = hudRef.current;
    return {
      seed: cur.seed,
      creative: cur.mode === 'creative',
      pos: { x: cur.x, y: cur.y, z: cur.z },
      health: cur.hp,
      hunger: cur.hunger,
      blocksMined: cur.blocksMined,
      blocksPlaced: cur.blocksPlaced,
      renderedChunks: cur.renderDistance * cur.renderDistance * 4,
      mobCount: cur.mobsDefeated + 12,
      timeOfDay: cur.timeOfDay,
      selectedBlock: cur.targetBlockName ?? 'Блок',
      biome: cur.biome,
      dimension: cur.dimension,
      weather: cur.weather,
      mobsDefeated: cur.mobsDefeated,
      xpLevel: cur.xpLevel,
      armorDefense: cur.armorDefense,
      dayCount: cur.dayCount,
      shaderMode: cur.shaderMode,
      colorGrade: cur.colorGrade,
      difficulty: cur.difficulty,
    };
  }, []);

  const handleRecordDecision = useCallback(
    (entry: Omit<DecisionHistoryEntry, 'id' | 'timestamp'>) => {
      setDecisionHistory((prev) =>
        [
          {
            ...entry,
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp: Date.now(),
          },
          ...prev,
        ].slice(0, 12),
      );
    },
    [],
  );

  const handleCaptureDecisionSnapshot = useCallback(async (): Promise<string | null> => {
    const engine = engineRef.current;
    if (!engine) return null;
    try {
      const blob = await engine.captureScreenshotBlob();
      if (!blob) return null;
      const bitmap = await createImageBitmap(blob);
      const targetW = 640;
      const targetH = Math.max(180, Math.round((bitmap.height / Math.max(1, bitmap.width)) * targetW));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        bitmap.close();
        return null;
      }
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);
      bitmap.close();
      return canvas.toDataURL('image/jpeg', 0.78);
    } catch {
      return null;
    }
  }, []);

  const handleApplyDirectorAction = useCallback((action: DirectorActionRecommendation): string => {
    const engine = engineRef.current;
    if (!engine) return 'Движок ещё инициализируется.';
    return engine.applyDecisionAction(action);
  }, []);

  const runLiveDecisionPulse = useCallback(
    async (mode: DecisionMode, source: 'auto' | 'hotkey' | 'chat', autoExecute: boolean) => {
      const engine = engineRef.current;
      if (!engine || hudRef.current.appState !== 'playing') return;
      if (decisionPulseBusyRef.current) return;

      decisionPulseBusyRef.current = true;
      setDecisionPulseActive(true);
      if (source !== 'auto') {
        engine.notifyDecision(`Decision 2: анализ (${mode})…`);
      }

      try {
        const snapshot = await handleCaptureDecisionSnapshot();
        const data = await evaluateGeminiDecision({
          mode,
          telemetry: buildLiveDecisionTelemetry(),
          screenshotDataUrl: snapshot,
          imageResolution: mode === 'world_architect' || mode === 'scene_critic' ? 'medium' : 'low',
        });

        const minConf = source === 'auto' ? 0.58 : 0.45;
        let appliedMessage: string | undefined;

        if (autoExecute && data.directorAction && data.directorAction.confidence >= minConf) {
          appliedMessage = engine.applyDecisionAction(data.directorAction);
        } else if (mode === 'scene_critic') {
          const scoreAns = data.answers.find((a) => a.key === 'scene_quality');
          const buildAns = data.answers.find((a) => a.key === 'recommended_build');
          const scoreText =
            scoreAns?.type === 'score'
              ? `${scoreAns.topLevelLabel} (${scoreAns.score.toFixed(1)}/${scoreAns.maxScore})`
              : 'Готово';
          const buildText = buildAns?.type === 'choice' ? ` · Совет: ${buildAns.choiceLabel}` : '';
          appliedMessage = `Оценка кадра: ${scoreText}${buildText} (${data.elapsedMs} мс, 0 ток.)`;
          engine.notifyDecision(appliedMessage, `[Decision 2 Критик] ${appliedMessage}`);
        } else if (data.directorAction) {
          const pct = Math.round(data.directorAction.confidence * 100);
          appliedMessage = `Decision 2 (${pct}%): ${data.directorAction.label} (ниже порога авто-исполнения)`;
          engine.notifyDecision(appliedMessage, `[Decision 2] ${appliedMessage}`);
        }

        const firstChoice = data.answers.find((a) => a.type === 'choice');
        const headline =
          data.directorAction?.label ??
          (firstChoice && firstChoice.type === 'choice' ? firstChoice.choiceLabel : mode);
        const topConf = data.directorAction?.confidence ?? data.answers[0]?.confidence ?? 0;

        handleRecordDecision({
          mode,
          source,
          elapsedMs: data.elapsedMs,
          headline,
          confidence: topConf,
          appliedMessage,
          response: data,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Сбой Gemini Decisions API';
        if (source === 'auto') {
          setAutoDirectorEnabled(false);
          engine.notifyDecision(
            'Авто-Директор приостановлен (ошибка API)',
            `[Авто-Директор Decision 2] Остановлен: ${msg}`,
          );
        } else {
          engine.notifyDecision(`Decision 2: ${msg}`, `[Decision 2] ${msg}`);
        }
      } finally {
        decisionPulseBusyRef.current = false;
        setDecisionPulseActive(false);
      }
    },
    [buildLiveDecisionTelemetry, handleCaptureDecisionSnapshot, handleRecordDecision],
  );

  runLiveDecisionPulseRef.current = runLiveDecisionPulse;

  useEffect(() => {
    if (!autoDirectorEnabled) return;
    const timer = window.setInterval(() => {
      const cur = hudRef.current;
      if (cur.appState !== 'playing' || cur.chatOpen || geminiDecisionsOpen) return;
      const isNight = cur.timeOfDay > 0.78 || cur.timeOfDay < 0.14;
      const mode: DecisionMode = cur.hp <= 13 || isNight ? 'combat_tactics' : 'world_director';
      void runLiveDecisionPulse(mode, 'auto', true);
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [autoDirectorEnabled, geminiDecisionsOpen, runLiveDecisionPulse]);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#7db5ff] touch-game-surface">
      {mapsQuotaExceeded && (
        <div
          className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm"
          role="alert"
          data-testid="gmp-quota-banner"
        >
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Isolated WebGL canvas container (never re-mounted on HUD updates) */}
      <div
        ref={canvasMountRef}
        data-testid="voxel-canvas"
        className="fixed inset-0 w-full h-full touch-game-surface"
      />

      {/* Brutal Forged Bedrock Startup Preload Screen: zero AI slop, hard chiseled voxel iron */}
      {!hud.preloadProgress.ready && (
        <div
          data-testid="preload-screen"
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center px-5 select-none mc-brutal-bg text-[#f2f2f0]"
        >
          <div className="relative w-full max-w-[560px] mc-brutal-slab p-7 sm:p-8">
            {/* 4 Riveted Iron Corner Bolts */}
            <div className="pointer-events-none absolute top-2.5 left-2.5 w-2.5 h-2.5 bg-[#46464d] border border-[#050506]" />
            <div className="pointer-events-none absolute top-2.5 right-2.5 w-2.5 h-2.5 bg-[#46464d] border border-[#050506]" />
            <div className="pointer-events-none absolute bottom-2.5 left-2.5 w-2.5 h-2.5 bg-[#46464d] border border-[#050506]" />
            <div className="pointer-events-none absolute bottom-2.5 right-2.5 w-2.5 h-2.5 bg-[#46464d] border border-[#050506]" />

            <div className="flex items-end justify-between gap-4 pb-4">
              <h1
                className="font-pixel text-3xl sm:text-4xl font-black tracking-[0.08em] text-[#f4f4ef] uppercase leading-none"
                style={{ textShadow: '4px 4px 0 #050506, -1px -1px 0 #48484f' }}
              >
                MINECRAFT
              </h1>
              <div
                data-testid="preload-percent"
                className="font-mono text-2xl sm:text-3xl font-black tabular-nums text-[#f0f0eb] leading-none tracking-tight"
                style={{ textShadow: '3px 3px 0 #050506' }}
              >
                {hud.preloadProgress.percent}%
              </div>
            </div>

            {/* Heavy Forged Crimson Divider */}
            <div className="h-1.5 w-full bg-[#a82424] border-y border-[#050506] mb-6" />

            {/* Blunt Raw Stage Readout */}
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <span className="font-mono text-xs sm:text-sm font-bold uppercase tracking-wide text-[#f0f0eb] truncate">
                {hud.preloadProgress.stage}
              </span>
              <span className="font-mono text-xs text-[#9c9ca6] truncate max-w-[46%] text-right shrink-0">
                {hud.preloadProgress.detail}
              </span>
            </div>

            {/* 20-Block Hard-Edged Segmented Voxel Forge Bar */}
            <div
              data-testid="preload-progress-bar"
              className="grid grid-cols-20 gap-1 bg-[#080809] border-4 border-[#040405] p-1.5 shadow-[inset_2px_2px_0_#000000,inset_-2px_-2px_0_#2b2b30]"
            >
              {Array.from({ length: 20 }).map((_, idx) => {
                const filledCount = Math.max(1, Math.round((hud.preloadProgress.percent / 100) * 20));
                const filled = idx < filledCount;
                const complete = hud.preloadProgress.percent >= 100;
                return (
                  <div
                    key={idx}
                    className={`h-5 ${
                      filled
                        ? complete
                          ? 'bg-[#4f8f34] border-t-2 border-l border-[#86c963] border-b-2 border-r border-[#234516]'
                          : 'bg-[#b92929] border-t-2 border-l border-[#ef5350] border-b-2 border-r border-[#5c1111]'
                        : 'bg-[#17171a] border border-[#232328]'
                    }`}
                  />
                );
              })}
            </div>

            <div className="mt-4 flex items-center justify-between font-mono text-[11px] text-[#7a7a85] uppercase tracking-wider">
              <span>RUST WASM · 512 ЧАНКОВ</span>
              <span>
                {hud.ultraAssets.texturesPbrTier} PBR · {hud.ultraAssets.modelsLoaded}/{hud.ultraAssets.modelsTotal} GLB
              </span>
            </div>
          </div>
        </div>
      )}

      {hud.preloadProgress.ready && hud.appState === 'title' && (
        <TitleScreen
          initialMode={hud.mode}
          initialSeed={hud.seed}
          initialDifficulty={hud.difficulty}
          initialWorldPreset={hud.worldPreset}
          hasSave={saveExists}
          onStart={handleStart}
          onContinue={handleContinue}
          onStartGeoDemo={handleStartGeoDemo}
          onOpenWorlds={handleOpenWorlds}
          onOpenMultiplayer={handleOpenMultiplayerFromTitle}
          onOpenRustCanary={() => setRustCanaryOpen(true)}
          onOpenGeminiDecisions={() => handleOpenGeminiDecisions('world_director')}
          onOpenGoogleDrive={handleOpenGoogleDrive}
          onOpenIntegrations={handleOpenWorkspace}
        />
      )}

      {/* F2 Instant Screenshot Shutter Flash */}
      {screenshotFlash && (
        <div
          className="fixed inset-0 z-50 pointer-events-none bg-white/70 transition-opacity duration-150"
          aria-hidden="true"
        />
      )}

      {hud.preloadProgress.ready &&
        !cinematicHudHidden &&
        !photoModeOpen &&
        (hud.appState === 'playing' ||
          hud.appState === 'inventory' ||
          hud.appState === 'furnace' ||
          hud.appState === 'chest' ||
          hud.appState === 'enchant' ||
          hud.appState === 'trade' ||
          hud.appState === 'anvil' ||
          hud.appState === 'beacon' ||
          hud.appState === 'smithing' ||
          hud.appState === 'brewing' ||
          hud.appState === 'quests' ||
          hud.appState === 'advancements' ||
          hud.appState === 'multiplayer' ||
          hud.appState === 'gdrive' ||
          hud.appState === 'gsheets' ||
          hud.appState === 'gmail' ||
          hud.appState === 'gmaps' ||
          hud.appState === 'workspace') && (
          <GameHud
            hud={hud}
            touchControlsEnabled={touchControlsEnabled}
            minimapVisible={minimapVisible}
            coordsVisible={coordsVisible}
            blockInspectorVisible={blockInspectorVisible}
            trackedWaypoint={trackedWaypoint}
            onClearTrackedWaypoint={handleClearTrackedWaypoint}
            getMinimapData={getMinimapData}
            onToggleTouchControls={handleToggleTouchControls}
            onToggleCameraView={handleToggleCameraView}
            onSelectSlot={handleSelectSlot}
            onSwapOffhand={handleSwapOffhand}
            onOpenInventory={handleOpenInventory}
            onOpenWorldMap={handleOpenWorldMap}
            onOpenMultiplayer={handleOpenMultiplayer}
            onOpenGoogleDrive={handleOpenGoogleDrive}
            onOpenIntegrations={handleOpenWorkspace}
            onOpenGoogleMaps={handleOpenGoogleMaps}
            onOpenGeoExplorer={handleOpenGeoExplorer}
            onStartGeoDemo={handleStartGeoDemo}
            onOpenChat={handleOpenChat}
            onOpenQuestJournal={handleOpenQuestJournal}
            onTrackNearestDungeon={handleTrackNearestDungeon}
            onToggleMute={handleToggleMute}
            onPause={handlePause}
          />
        )}

      <Suspense fallback={null}>
        {debugOverlayVisible && !photoModeOpen && hud.appState === 'playing' && (
          <DebugOverlay
            hud={hud}
            hasTrackedWaypoint={Boolean(trackedWaypoint)}
            hasStatusEffects={
              hud.statusEffects.length > 0 ||
              hud.activeBeacon !== null ||
              hud.conduitActive ||
              hud.heroOfVillage
            }
          />
        )}

        {photoModeOpen && hud.appState === 'playing' && (
          <PhotoModeOverlay
            timeOfDay={hud.timeOfDay}
            weather={hud.weather}
            fov={photoFov}
            cameraView={hud.cameraView}
            shaderMode={hud.shaderMode}
            colorGrade={hud.colorGrade}
            onChangeTime={handlePhotoTimeChange}
            onChangeWeather={handlePhotoWeatherChange}
            onChangeFov={handlePhotoFovChange}
            onChangeShaderMode={handleChangeShaderMode}
            onChangeColorGrade={handleChangeColorGrade}
            onToggleCameraView={handleToggleCameraView}
            onCapturePhoto={handleQuickScreenshot}
            onClose={handleClosePhotoMode}
          />
        )}

        {commandPaletteOpen && hud.appState === 'playing' && (
          <CommandPaletteModal
            undoDepth={hud.undoDepth}
            onExecute={handleExecutePaletteAction}
            onClose={() => setCommandPaletteOpen(false)}
          />
        )}

        {neoJournalOpen && hud.appState === 'playing' && (
          <NeoJournalModal
            hud={hud}
            onClose={() => setNeoJournalOpen(false)}
            onOpenPalette={() => setCommandPaletteOpen(true)}
          />
        )}

        {!cinematicHudHidden && !photoModeOpen && hud.appState === 'playing' && (
          <ChatConsole
            open={hud.chatOpen}
            messages={hud.chatMessages}
            chatShieldEnabled={chatShieldEnabled}
            onToggleChatShield={() => setChatShieldEnabled((v) => !v)}
            onSubmit={handleSendChat}
            onClose={handleCloseChat}
          />
        )}

        {!cinematicHudHidden &&
          !photoModeOpen &&
          hud.appState === 'playing' &&
          (autoDirectorEnabled || decisionPulseActive) && (
            <div
              data-testid="decision-live-hud"
              className="fixed top-3 right-3 z-30 pointer-events-none bg-[#121214]/92 border-2 border-[#a82424] px-2.5 py-1 font-pixel text-[10px] text-[#f5f5f2] shadow-[3px_3px_0_#050506]"
            >
              {decisionPulseActive
                ? 'DECISION 2 · ОПРОС…'
                : 'DECISION 2 · АВТО [V]'}
            </div>
          )}

      {hud.appState === 'playing' && touchControlsEnabled && (
        <MobileControls
          flying={hud.flying}
          creative={hud.mode === 'creative'}
          onMoveChange={handleVirtualMove}
          onJumpChange={handleVirtualJump}
          onSprintToggle={handleVirtualSprint}
          onSneakChange={handleVirtualSneak}
          onMineChange={handleVirtualMine}
          onPlaceUse={handleVirtualUse}
        />
      )}

      {hud.appState === 'inventory' && (
        <InventoryModal
          mode={hud.mode}
          inventory={hud.inventory}
          offhandSlot={hud.offhandSlot}
          armor={hud.armor}
          usingCraftingTable={hud.usingCraftingTable}
          onUpdateInventory={handleUpdateInventory}
          onUpdateOffhand={handleUpdateOffhand}
          onUpdateArmor={handleUpdateArmor}
          onGiveCreativeItem={handleGiveCreativeItem}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'furnace' && (
        <FurnaceModal
          inventory={hud.inventory}
          onSmelt={handleSmelt}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'chest' && hud.activeChestSlots && (
        <ChestModal
          chestSlots={hud.activeChestSlots}
          inventory={hud.inventory}
          onUpdate={handleUpdateChest}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'enchant' && (
        <EnchantModal
          inventory={hud.inventory}
          xpLevel={hud.xpLevel}
          creative={hud.mode === 'creative'}
          nearbyBookshelves={hud.activeEnchantBookshelves}
          onEnchantSlot={handleEnchantSlot}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'trade' && (
        <TradeModal
          inventory={hud.inventory}
          creative={hud.mode === 'creative'}
          heroOfVillage={hud.heroOfVillage}
          onTrade={handleVillagerTrade}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'anvil' && (
        <AnvilModal
          inventory={hud.inventory}
          xpLevel={hud.xpLevel}
          creative={hud.mode === 'creative'}
          onForge={handleAnvilForge}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'beacon' && hud.activeBeacon && (
        <BeaconModal
          x={hud.activeBeacon.x}
          y={hud.activeBeacon.y}
          z={hud.activeBeacon.z}
          tier={hud.activeBeacon.tier}
          skyClear={hud.activeBeacon.skyClear}
          currentEffect={hud.activeBeacon.effect}
          onSelectEffect={handleBeaconEffect}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'smithing' && (
        <SmithingModal
          inventory={hud.inventory}
          mode={hud.mode}
          onUpgrade={handleSmithingUpgrade}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'brewing' && hud.activeBrewingStand && (
        <BrewingModal
          stand={hud.activeBrewingStand}
          inventory={hud.inventory}
          creative={hud.mode === 'creative'}
          onAction={handleBrewingAction}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'quests' && (
        <QuestJournalModal
          questState={hud.questState}
          nearestDungeon={hud.nearestDungeon}
          discoveredDungeonsCount={hud.discoveredDungeonsCount}
          generatingContract={generatingContract}
          onSelectTrackedQuest={handleSelectTrackedQuest}
          onClaimReward={handleClaimQuestReward}
          onGenerateContract={handleGenerateDynamicContract}
          onTrackNearestDungeon={handleTrackNearestDungeon}
          onTeleportNearestDungeon={handleTeleportNearestDungeon}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'worldmap' && (
        <WorldMapModal
          dimension={hud.dimension}
          playerX={Math.round(hud.x)}
          playerY={Math.round(hud.y)}
          playerZ={Math.round(hud.z)}
          headingDeg={hud.headingDeg}
          waypoints={hud.waypoints}
          trackedWaypointId={trackedWaypoint?.id ?? null}
          remotePlayers={hud.multiplayer.players}
          sampleMap={handleSampleWorldMap}
          onAddWaypoint={handleAddWaypoint}
          onAddWaypointAt={handleAddWaypointAt}
          onRemoveWaypoint={handleRemoveWaypoint}
          onTrackWaypoint={setTrackedWaypoint}
          onTeleport={handleTeleport}
          geoPlaceName={hud.geoLocation?.placeName ?? null}
          onOpenGoogleMaps={handleOpenGoogleMaps}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'advancements' && (
        <AdvancementsModal
          unlockedIds={hud.unlockedAdvancementIds}
          blocksMined={hud.blocksMined}
          blocksPlaced={hud.blocksPlaced}
          mobsDefeated={hud.mobsDefeated}
          dayCount={hud.dayCount}
          seed={hud.seed}
          stats={hud.stats}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'multiplayer' && (
        <MultiplayerModal
          authUser={authUser}
          authReady={authReady}
          connected={hud.multiplayer.connected}
          roomId={hud.multiplayer.roomId}
          roomSeed={hud.multiplayer.roomSeed}
          playerName={hud.multiplayer.playerName}
          errorMessage={hud.multiplayer.errorMessage}
          players={hud.multiplayer.players}
          onConnect={handleConnectMultiplayer}
          onDisconnect={handleDisconnectMultiplayer}
          onTeleportToPlayer={handleTeleportToPlayer}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'gdrive' && (
        <GoogleDriveModal
          authUser={authUser}
          accessToken={serviceTokens.drive ?? null}
          currentSeed={hud.seed}
          currentDay={hud.dayCount}
          isPlayingWorld={true}
          onExportWorld={handleExportWorld}
          onImportWorld={handleImportWorld}
          onCaptureScreenshot={handleCaptureScreenshot}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'gsheets' && (
        <GoogleSheetsModal
          authUser={authUser}
          accessToken={serviceTokens.sheets ?? null}
          worldStats={{
            seed: hud.seed,
            mode: hud.mode,
            dimension: hud.dimension,
            dayCount: hud.dayCount,
            biome: hud.biome,
            x: hud.x,
            y: hud.y,
            z: hud.z,
            blocksMined: hud.blocksMined,
            blocksPlaced: hud.blocksPlaced,
            mobsDefeated: hud.mobsDefeated,
            xpLevel: hud.xpLevel,
            advancementsUnlocked: hud.advancementsUnlocked,
            advancementsTotal: hud.advancementsTotal,
          }}
          inventory={hud.inventory}
          offhandSlot={hud.offhandSlot}
          waypoints={hud.waypoints}
          onImportWaypoints={handleImportWaypoints}
          onBackToIntegrations={handleOpenWorkspace}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'gmail' && (
        <GmailModal
          authUser={authUser}
          accessToken={serviceTokens.gmail ?? null}
          initialRecipient={gmailInitialRecipient}
          worldContext={{
            seed: hud.seed,
            mode: hud.mode,
            dimension: hud.dimension,
            dayCount: hud.dayCount,
            biome: hud.biome,
            x: hud.x,
            y: hud.y,
            z: hud.z,
            blocksMined: hud.blocksMined,
            blocksPlaced: hud.blocksPlaced,
            mobsDefeated: hud.mobsDefeated,
            xpLevel: hud.xpLevel,
            advancementsUnlocked: hud.advancementsUnlocked,
            advancementsTotal: hud.advancementsTotal,
            roomId: hud.multiplayer.roomId,
            connectedMultiplayer: hud.multiplayer.connected,
            inviteUrl:
              typeof window !== 'undefined'
                ? `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(hud.multiplayer.roomId || 'SURVIVAL-1')}`
                : '',
            waypoints: hud.waypoints,
          }}
          onBackToIntegrations={handleOpenWorkspace}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'gmaps' && (
        <GoogleMapsModal
          currentSeed={hud.seed}
          currentMode={hud.mode}
          isPlayingWorld={true}
          onBuildGeoWorld={handleBuildGeoWorld}
          onStartGeoDemo={handleStartGeoDemo}
          onAddWaypointFromMap={handleAddWaypoint}
          onBackToIntegrations={handleOpenWorkspace}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'workspace' && (
        <GoogleWorkspaceModal
          authUser={authUser}
          serviceTokens={serviceTokens}
          worldContext={{
            seed: hud.seed,
            mode: hud.mode,
            dimension: hud.dimension,
            dayCount: hud.dayCount,
            biome: hud.biome,
            x: hud.x,
            y: hud.y,
            z: hud.z,
            blocksMined: hud.blocksMined,
            blocksPlaced: hud.blocksPlaced,
            mobsDefeated: hud.mobsDefeated,
            xpLevel: hud.xpLevel,
            advancementsUnlocked: hud.advancementsUnlocked,
            advancementsTotal: hud.advancementsTotal,
            roomId: hud.multiplayer.roomId,
            inviteUrl:
              typeof window !== 'undefined'
                ? `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(hud.multiplayer.roomId || 'SURVIVAL-1')}`
                : '',
            waypoints: hud.waypoints,
          }}
          onOpenSheets={handleOpenGoogleSheets}
          onOpenGmail={handleOpenGmail}
          onOpenMaps={handleOpenGoogleMaps}
          onOpenGmailWithRecipient={handleOpenGmailWithRecipient}
          onClose={handleResume}
        />
      )}

      {hud.appState === 'paused' && (
        <PauseModal
          hud={hud}
          touchControlsEnabled={touchControlsEnabled}
          minimapVisible={minimapVisible}
          coordsVisible={coordsVisible}
          blockInspectorVisible={blockInspectorVisible}
          onToggleTouchControls={handleToggleTouchControls}
          onToggleCameraView={handleToggleCameraView}
          onToggleMinimap={handleToggleMinimap}
          onToggleCoords={handleToggleCoords}
          onToggleBlockInspector={handleToggleBlockInspector}
          onOpenControls={handleOpenControls}
          onOpenWorldMap={handleOpenWorldMap}
          onOpenAdvancements={handleOpenAdvancements}
          onOpenWorlds={handleOpenWorlds}
          onOpenMultiplayer={handleOpenMultiplayer}
          onOpenRustCanary={() => setRustCanaryOpen(true)}
          onOpenGeminiDecisions={() => handleOpenGeminiDecisions('world_director')}
          autoDirectorEnabled={autoDirectorEnabled}
          onOpenGoogleDrive={handleOpenGoogleDrive}
          onOpenIntegrations={handleOpenWorkspace}
          onOpenGoogleMaps={handleOpenGoogleMaps}
          onOpenChat={handleOpenChatFromPause}
          onOpenGeoExplorer={handleOpenGeoExplorer}
          onStartGeoDemo={handleStartGeoDemo}
          onSetWeather={handleSetWeather}
          onToggleMute={handleToggleMute}
          onChangeAudioVolume={handleChangeAudioVolume}
          onToggleSound2={handleToggleSound2}
          onResume={handleResume}
          onSave={handleSave}
          onChangeMode={handleChangeMode}
          onChangeDifficulty={handleChangeDifficulty}
          onSetGameRule={handleSetGameRule}
          onSetTime={handleSetTime}
          onChangeGraphicsQuality={handleChangeGraphicsQuality}
          onChangeShaderMode={handleChangeShaderMode}
          onChangeRenderDistance={handleChangeRenderDistance}
          onToggleUltraAsset={handleToggleUltraAsset}
          onUpdatePlayerSettings={handleUpdatePlayerSettings}
          onReturnToTitle={handleReturnToTitle}
        />
      )}

        {geoExplorerOpen && hud.geoLocation && hud.appState === 'playing' && (
          <GeoExplorerModal
            geo={hud.geoLocation}
            onTrackPlace={handleTrackGeoPlace}
            onTeleportPlace={handleTeleportGeoPlace}
            onToggleAerialTour={handleToggleGeoAerialTour}
            onOpenMaps={() => {
              setGeoExplorerOpen(false);
              handleOpenGoogleMaps();
            }}
            onClose={handleCloseGeoExplorer}
          />
        )}

        {hud.appState === 'gameover' && (
          <GameOverModal
            hud={hud}
            onRespawn={handleRespawn}
            onRespawnWithDeathPin={handleRespawnWithDeathPin}
            onReturnToTitle={handleReturnToTitle}
          />
        )}

        {worldsOpen && (
          <WorldsModal
            isPlayingWorld={hud.appState !== 'title'}
            currentSeed={hud.seed}
            currentMode={hud.mode}
            activeWorldId={activeWorldId}
            activeWorldName={activeWorldName}
            onExportCurrentWorld={handleExportWorld}
            onStartNewWorld={handleStartNewWorldFromSlots}
            onLoadWorldSlot={handleLoadWorldSlot}
            onWorldSaved={(meta) => {
              setActiveWorldId(meta.id);
              setActiveWorldName(meta.name);
              setSaveExists(true);
            }}
            onClose={handleCloseWorlds}
          />
        )}

        {controlsOpen && <ControlsModal onClose={handleCloseControls} />}

        {rustCanaryOpen && hud.preloadProgress.ready && (
          <RustCanaryModal
            initialSeed={hud.seed}
            isPlaying={hud.appState !== 'title'}
            onLaunchWithSeed={(seed) => handleStart(hud.mode, seed, hud.difficulty, hud.worldPreset)}
            onClose={() => setRustCanaryOpen(false)}
          />
        )}

        {geminiDecisionsOpen && (
          <GeminiDecisionsModal
            initialMode={geminiDecisionsMode}
            isPlaying={hud.appState !== 'title'}
            telemetry={buildLiveDecisionTelemetry()}
            autoDirectorEnabled={autoDirectorEnabled}
            chatShieldEnabled={chatShieldEnabled}
            history={decisionHistory}
            onToggleAutoDirector={() => setAutoDirectorEnabled((v) => !v)}
            onToggleChatShield={() => setChatShieldEnabled((v) => !v)}
            onRecordDecision={handleRecordDecision}
            onCaptureSnapshot={handleCaptureDecisionSnapshot}
            onApplyDirectorAction={handleApplyDirectorAction}
            onLaunchSeed={(seedText, creative) =>
              handleStart(creative ? 'creative' : 'survival', seedText, hud.difficulty, hud.worldPreset)
            }
            onSendSafeChat={(msg) => engineRef.current?.sendChatOrCommand(msg)}
            onClose={() => setGeminiDecisionsOpen(false)}
          />
        )}
      </Suspense>
    </main>
  );
}
