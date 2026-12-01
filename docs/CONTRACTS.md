# Minecraft by Neon — Module Contracts & Architecture Boundaries

Этот документ фиксирует контракты между слоями проекта, инварианты данных и границы зависимостей. Все новые подсистемы, PR и рефакторинги должны соблюдать описанные здесь контракты.

---

## 1. Общие конвенции данных

- **Координатная система**: правосторонняя Three.js Y-up (`+X` восток, `-Z` север, `+Y` вверх).
- **Чанки**: размер `CHUNK_SIZE = 16`, высота `WORLD_HEIGHT = 64` (индекс `x + z * 16 + y * 256`).
- **Ключи чанков**: 32-битный упакованный ключ `fastChunkKey(cx, cz)` в рендере и строковый ключ `${cx},${cz}` в протоколах.
- **Слоты инвентаря (`InventorySlot`)**: `{ id: BlockId; count: number; durability?: number; customName?: string; enchants?: Partial<Record<EnchantmentId, number>> } | null`.
- **Измерения (`DimensionId`)**: `'overworld' | 'nether' | 'end'`.

---

## 2. Слой чистой игровой логики (`src/game/*`)

**Инвариант**: **0 зависимостей от `three`, `react`, `window` или `document`**. Каждый модуль обязан исполняться напрямую в Node.js (`tsx --test`).

| Модуль | Назначение | Ключевые экспорты / контракты |
| --- | --- | --- |
| `blocks.ts` | Каталог блоков и предметов | `BlockId`, `ITEMS`, `getItemDef`, `getMiningDuration`, `computeAttackDamage` |
| `world.ts` | Воксельный мир и генератор биомов | `VoxelWorld`, `CHUNK_SIZE`, `SEA_LEVEL`, `worldToChunk`, `WorldModification` |
| `chunkMesherCore.ts` | Greedy Meshing + `aTileRect` | `extractChunkMeshSnapshot`, `buildChunkMeshBuffersFromSnapshot` |
| `lighting.ts` | 3D BFS-освещение (небо + блоки) | `computeChunkBlockLightFromNeighbors`, `getBlockEmission` |
| `physics.ts` | AABB-физика игрока, полёт, элитры | `stepPlayerPhysics`, `blockIntersectsPlayer`, `PLAYER_EYE_HEIGHT` |
| `spatialAudio.ts` | 3D-затухание и стереопанорама | `computeSpatialAudioParams(listener, source, maxDistance)` -> `{ audible, gainScale, pan, distance }` |
| `difficulty.ts` | 4 уровня сложности мира | `DifficultyId`, `getDifficultyConfig`, `parseDifficultyToken`, `nextDifficulty` |
| `gamerules.ts` | Правила мира `/gamerule` | `GameRulesState`, `createDefaultGameRules`, `parseGameRuleName`, `parseGameRuleBoolean`, `listNonDefaultGameRules` |
| `waypointNav.ts` | Компасная навигация по меткам | `computeWaypointNavigation`, `formatWaypointDistance`, `formatElevationDelta`, `TrackedWaypointTarget` |
| `worldStats.ts` | Статистика мира и ранг | `PersistedWorldStats`, `computeExplorerRank`, `formatPlayTime`, `formatDistanceWalked` |
| `blockInspector.ts` | Данные WAILA-инспектора блока | `inspectTargetBlock`, `parseBlockInspectorPref` |
| `inventorySort.ts` | Сортировка рюкзака и массовый крафт | `sortBackpackSlots`, `computeMaxCraftableCount`, `describeInventorySlot` |
| `playerSettings.ts` | Камера и управление | `PlayerControlSettings`, `loadPlayerSettings`, `savePlayerSettings` |
| `worldPresets.ts` | 4 типа генерации мира | `WORLD_PRESETS`, `cycleWorldPreset`, `getSuperflatBlockAtY`, `applyAmplifiedRelief`, `getSkyblockIslandForColumn` |
| `commandPalette.ts` | Командная палитра v2.0 | `COMMAND_PALETTE_ACTIONS`, `PALETTE_CATEGORIES`, `filterPaletteActions` |
| `kits.ts` | Стартовые наборы `/kit` | `STARTER_KITS`, `STARTER_KIT_LIST`, `parseStarterKitId` |
| `photoMode.ts` | Фоторежим `F4` | `clampPhotoFov`, `normalizePhotoTime`, `formatPhotoClock` |
| `builderTools.ts` | Инструментарий строителя и WorldEdit | `resolvePickBlockAction`, `parseBlueprintId`, `computeBlueprintWorldBlocks`, `computeFillPlatformBlocks`, `computeSphereBlocks`, `BuildUndoHistory` |
| `statusEffects.ts` | Эффекты `/effect` и HUD-акценты | `parseStatusEffectToken`, `getStatusEffectAccent`, `clampEffectDuration`, `formatEffectDuration` |
| `perfSparkline.ts` | Буфер фреймтайма и метрики F3 | `appendFrameSample`, `computeFramePerfStats`, `buildSparklineBars`, `classifyFrameMs` |
| `debugHud.ts` | Чистая математика F3/F2/чата/достижений | `computeChunkCoords`, `formatScreenshotFilename`, `getChatAutocompleteSuggestions`, `navigateCommandHistory`, `listAdvancementsForCategory` |
| `multiplayerProtocol.ts` | Протокол комнат и санитизация | `RoomRegistry`, `sanitizeRoomId`, `sanitizePlayerName`, `isValidWorldDimension` |

---

## 3. Контракт пула Web Workers (`src/engine/chunkWorker.ts` ↔ `ChunkWorkerManager.ts`)

- **Zero-Three.js инвариант**: бандл `dist/assets/chunkWorker-*.js` не имеет права импортировать `three` и должен укладываться в жёсткий CI-бюджет **`<= 130 KB`**.
- **Zero-Copy Transferables**: входящий `ChunkMeshSnapshot` и исходящие `Float32Array`/`Uint32Array` геометрии передаются через список `Transferable` без клонирования памяти.
- **Generation Fencing**: каждый запрос несёт монотонный `generation`-токен. При смене измерения или загрузке нового мира `ChunkWorkerManager.invalidateGeneration()` отбрасывает все устаревшие ответы воркеров.
- **Приоритезация и восстановление**: `prioritizeNear(pcx, pcz)` пересортировывает очередь к ближайшим к игроку чанкам; при ошибке воркера `slot.activeKey` гарантированно освобождается из `inFlightKeys`.

---

## 4. 16 изолированных подсистем движка (`src/engine/systems/*`)

`MinecraftEngine.ts` выступает тонким координатором цикла кадра и ввода, делегируя доменную логику в 16 модулей:

1. `terrainMaterials.ts` — процедурные LabPBR-материалы, вода и `onBeforeCompile` шейдерные вставки.
2. `dropSystem.ts` — 3D-дропы, слияние стаков и магнит подбора.
3. `mapSampler.ts` — кэшируемая выборка миникарты и полноэкранной карты мира.
4. `tntSystem.ts` — физика и фитиль активированного ТНТ.
5. `explosionLightSystem.ts` — кратеры взрывов, цепная детонация ТНТ и динамический свет факелов.
6. `chatCommandSystem.ts` — маршрутизация локального/сетевого чата и всех слэш-команд (`/seed`, `/heal`, `/spawn`, `/clear`, `/tp`, `/give`, ...).
7. `projectileSystem.ts` — стрелы, огненные шары и Жемчуг Края (общий пул геометрии).
8. `vehicleSystem.ts` — лодки на воде и вагонетки на рельсах.
9. `horseSystem.ts` — верховая езда, заряд прыжка и автоподъём.
10. `campfireJukeboxSystem.ts` — жарка еды на кострах, дым и проигрыватель пластинок.
11. `endDimensionSystem.ts` — Эндер-дракон (`EndBossSceneController`), кристаллы Края, фейерверки и портал возврата.
12. `worldSimulationSystem.ts` — рост культур, клеточные жидкости и тики редстоуна.
13. `beaconSystem.ts` — 3D-лучи маяков и расчёт аур.
14. `geoMarkers.ts` — 3D-маяки Google Maps мест в гео-мирах.
15. `savePersistence.ts` — структура `SavedWorldData` и быстрое сохранение.
16. `worldStorage.ts` — `MultiWorldStorage` на IndexedDB с прозрачным fallback, миграцией старых сохранений и локальным экспортом/импортом `.mcworld.json`.

---

## 5. Контракт UI и ленивой загрузки (`src/App.tsx` + `src/components/*`)

- **WebGL изоляция**: `<div ref={canvasMountRef} />` монтируется ровно один раз; HUD и модалки никогда не размонтируют WebGL-контекст и не используют CSS `backdrop-blur` поверх живого 3D-канваса.
- **Ленивые бандлы**: `vendor-firebase`, `vendor-maps`, мультиплеер, `DebugOverlay` (`F3`), `AdvancementsModal` (`L`), `WorldsModal`, `ControlsModal` (`H`) и все Google-модалки загружаются строго через `React.lazy` / динамический `import()`.
- **CI-бюджеты (`scripts/check-project.ts` / `.github/workflows/ci.yml`)**:
  - `dist/assets/chunkWorker-*.js <= 130 KB`
  - `dist/assets/index-*.js <= 680 KB`
  - отсутствие `vendor-firebase` и `vendor-maps` в `dist/index.html`
  - наличие и валидность `public/manifest.webmanifest`, `public/sw.js` и `public/robots.txt`
  - синхронность версии (`package.json`, `CHANGELOG.md`, `public/sw.js`, `DebugOverlay.tsx`, `README.md`, `README.en.md`), покрытие всех 27 слэш-команд из `SLASH_COMMAND_CATALOG` в обоих README и целостность всех локальных ссылок
  - отсутствие случайных скриншотов и изображений в `public/`

---

## 6. Контракт сервера (`server.ts` ↔ `server.test.ts`)

- `createMinecraftServer({ mountFrontend?: boolean })` возвращает `{ app, server, wss, close }` — позволяет запускать живые E2E HTTP/WS тесты на эфемерном порту `0` без конфликта с портом 3000.
- REST эндпоинты: `GET /api/health` (`{ ok, rooms, activePlayers, uptimeSec }`), `GET /api/rooms`, `GET /api/maps/environment`, `/api/cloud/*`.
- WebSocket `/ws`: проверка `Origin` (403 для чужих доменов), 30-секундный `ping`/`pong` heartbeat, graceful shutdown по `SIGTERM`/`SIGINT`.
