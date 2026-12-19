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
| `worldStructures.ts` | Процедурные структуры и подземелья | `placeStructuresInChunk`, `placeUndergroundDungeonsInChunk` |
| `worldGeoStructures.ts` | Дороги, мосты, площадь и 3D-здания гео-миров | `placeGeoWorldFeaturesInChunk`, `GeoStructureContext` |
| `chunkMesherCore.ts` | Padded 18×66×18 halo, 3-проходный Greedy Mesher + RGB Smooth Lighting | `extractChunkMeshSnapshot`, `buildChunkMeshBuffersFromSnapshot` |
| `mesher/mesherConstants.ts` | Константы граней, AO-кривая, UV-таблицы и `FACE_TILE_LUT` | `FACES`, `FACE_TILE_LUT`, `AO_CURVE`, `TILE_U0..VSPAN`, `vertexAOIndex` |
| `mesher/specialBlocks.ts` | Геометрия некубических блоков (ступени, плиты, двери, факелы, редстоун) | `emitSpecialBlockGeometry` |
| `lighting.ts` | 3-канальный цветной RGB 3D BFS-свет с `hasBlockLight` и LUT | `computeChunkBlockLightFromNeighbors`, `ChunkLightGrid`, `getBlockEmissionRGB`, `applyColoredBlockLightTintInto`, `computeSmoothCornerLight`, `shouldFlipQuadDiagonal` |
| `graphicsMath.ts` | Линейные палитры неба/Незера, Beer-Lambert, окно Снелла, Френель | `computeSkyAtmosphere`, `computeNetherAtmosphere`, `computeBeerLambertTransmittance`, `computeSnellsWindowFactor`, `computeWaterSchlickFresnel`, `fastChunkKey` |
| `physics.ts` | AABB-физика игрока, блоки (лёд, сено, паутина, кровать), элитры | `stepPlayerPhysics`, `blockIntersectsPlayer`, `isPlayerTouchingLava`, `PLAYER_EYE_HEIGHT` |
| `mobAi.ts` | Чистое ИИ-руление мобов (обрывы/лава, паника, стрейф, взгляд) | `isStepSafeForMob`, `computePanicFleeYaw`, `computeRangedStrafeVelocityInto`, `accumulateMobSeparation`, `computeEyeContactPitch` |
| `ultraAssets.ts` | Каталоги 8K PBR+POM текстур, KTX2/Basis, 26 `.glb` и 44 FLAC | `ULTRA_TEXTURE_CATALOG`, `ULTRA_GLB_MODEL_CATALOG`, `ULTRA_FLAC_SOUND_CATALOG`, `resolveTargetPbrAtlasSize` |
| `dungeons.ts` | Процедурные подземные склепы, сокровищницы и алтари | `getDungeonCryptForChunk`, `carveUndergroundCryptInChunk`, `findNearestDungeonCrypt`, `generateCryptVaultLoot` |
| `brewing.ts` | Алхимия, 12 рецептов зелий и цикл Варочной стойки | `BREWING_RECIPES`, `findBrewingRecipe`, `tickBrewingStand`, `refuelBrewingStand`, `serializeBrewingStands` |
| `witherBoss.ts` | Двухфазные правила босса Иссушителя (300 HP) и Т-ритуал | `WITHER_MAX_HP`, `getWitherPhase`, `computeWitherIncomingDamage`, `buildWitherSkullVolley`, `detectWitherSummonPattern` |
| `quests.ts` | Кодекс приключений (6 сюжетных + динамические контракты) | `STORY_QUESTS`, `recordQuestEvent`, `claimQuestReward`, `createDynamicContract`, `getActiveQuestSummary` |
| `spatialAudio.ts` | 3D-затухание и стереопанорама для Звука 2.0 | `computeSpatialAudioParams(listener, source, maxDistance)` -> `{ audible, gainScale, pan, distance }` |
| `difficulty.ts` | 4 уровня сложности мира | `DifficultyId`, `getDifficultyConfig`, `parseDifficultyToken`, `nextDifficulty` |
| `gamerules.ts` | Правила мира `/gamerule` | `GameRulesState`, `createDefaultGameRules`, `parseGameRuleName`, `parseGameRuleBoolean`, `listNonDefaultGameRules` |
| `waypointNav.ts` | Компасная навигация по меткам | `computeWaypointNavigation`, `formatWaypointDistance`, `formatElevationDelta`, `TrackedWaypointTarget` |
| `worldStats.ts` | Статистика мира и ранг | `PersistedWorldStats`, `computeExplorerRank`, `formatPlayTime`, `formatDistanceWalked` |
| `blockInspector.ts` | Данные WAILA-инспектора блока | `inspectTargetBlock`, `parseBlockInspectorPref` |
| `inventorySort.ts` | Сортировка рюкзака и массовый крафт | `sortBackpackSlots`, `computeMaxCraftableCount`, `describeInventorySlot` |
| `playerSettings.ts` | Камера и управление | `PlayerControlSettings`, `loadPlayerSettings`, `savePlayerSettings` |
| `worldPresets.ts` | 5 типов генерации мира | `WORLD_PRESETS`, `cycleWorldPreset`, `getSuperflatBlockAtY`, `applyAmplifiedRelief`, `getSkyblockIslandForColumn` |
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

- **Zero-Three.js инвариант**: бандл `dist/assets/chunkWorker-*.js` не имеет права импортировать `three` и должен укладываться в жёсткий CI-бюджет **`<= 180 KB`**.
- **Zero-Copy Transferables**: входящий `ChunkMeshSnapshot` и исходящие `Float32Array`/`Uint32Array` геометрии передаются через список `Transferable` без клонирования памяти.
- **Generation Fencing**: каждый запрос несёт монотонный `generation`-токен. При смене измерения или загрузке нового мира `ChunkWorkerManager.invalidateGeneration()` отбрасывает все устаревшие ответы воркеров.
- **Приоритезация и восстановление**: `prioritizeNear(pcx, pcz)` пересортировывает очередь к ближайшим к игроку чанкам; при ошибке воркера `slot.activeKey` гарантированно освобождается из `inFlightKeys`.

---

## 4. 21 изолированная подсистема движка (`src/engine/systems/*`)

`MinecraftEngine.ts` выступает координатором цикла кадра и сцены, делегируя доменную логику в 21 модуль:

1. `inputBindingSystem.ts` — привязка клавиатуры, мыши, Pointer Lock, сенсорного управления и гарантированная очистка слушателей (`bind` / `unbind`).
2. `blockInteractionSystem.ts` — вся логика ПКМ: взаимодействие с блоками (включая Варочную стойку и Алтарь склепа), питьё/метание зелий, Т-ритуал призыва Иссушителя, двери, сундуки, транспорт и установка блоков.
3. `terrainMaterials.ts` — WebGPU/WebGL2 TSL Графика Vibrant Visuals (V2): 8K PBR+POM, KTX2/Basis, микрофаски, Snow SSS, Beer-Lambert, Френель Шлика, окно Снелла, подводные каустики и авто-откат шейдера на SwiftShader.
4. `ultraModels.ts` — загрузчик и скелетный риггинг 26 артикулированных Blender `.glb` воксельных моделей (151.6K треугольников).
5. `dropSystem.ts` — 3D-дропы, слияние стаков и магнит подбора.
6. `mapSampler.ts` — кэшируемая выборка миникарты и полноэкранной карты мира.
7. `tntSystem.ts` — физика и фитиль активированного ТНТ.
8. `explosionLightSystem.ts` — кратеры взрывов, цепная детонация ТНТ и динамический цветной RGB-свет ближайших источников.
9. `chatCommandSystem.ts` — маршрутизация локального/сетевого чата и всех **38 слэш-команд** (включая `/dungeon`, `/wither`, `/brew`).
10. `projectileSystem.ts` — стрелы, огненные шары, черепа Иссушителя и Жемчуг Края (общий пул геометрии).
11. `vehicleSystem.ts` — лодки на воде и вагонетки на рельсах.
12. `horseSystem.ts` — верховая езда, заряд прыжка и автоподъём.
13. `campfireJukeboxSystem.ts` — жарка еды на кострах, дым и проигрыватель пластинок.
14. `endDimensionSystem.ts` — Эндер-дракон (`EndBossSceneController`), кристаллы Края, фейерверки и портал возврата.
15. `worldSimulationSystem.ts` — рост культур, клеточные жидкости и тики редстоуна.
16. `beaconSystem.ts` — 3D-лучи маяков и расчёт аур.
17. `geoMarkers.ts` — 3D-маяки Google Maps мест в гео-мирах.
18. `savePersistence.ts` — структура `SavedWorldData` (включая `brewingStands`, `dungeons`, `quests`) и быстрое сохранение.
19. `worldStorage.ts` — `MultiWorldStorage` на IndexedDB с прозрачным fallback, миграцией старых сохранений и локальным экспортом/импортом `.mcworld.json`.
20. `witherBossSystem.ts` — 3D-щит 2-й фазы Иссушителя (`createWitherArmorShieldMesh`) и обработка Т-ритуала призыва (`tryConsumeWitherSummonRitual`).
21. `chunkStreamingHelpers.ts` — чистый планировщик бюджета и фрустум-приоритета стриминга чанков для баланса WebGPU и SwiftShader.

---

## 5. Контракт UI и ленивой загрузки (`src/App.tsx` + `src/components/*` + `src/hooks/*`)

- **WebGPU/WebGL изоляция**: `<div ref={canvasMountRef} />` монтируется ровно один раз; HUD и модалки никогда не размонтируют графический контекст и не используют CSS `backdrop-blur` поверх живого 3D-канваса.
- **Ленивые бандлы**: `vendor-firebase`, `vendor-maps`, мультиплеер, `BrewingModal`, `QuestJournalModal`, `DebugOverlay` (`F3`), `AdvancementsModal` (`L`), `WorldsModal`, `ControlsModal` (`H`), `GeminiDecisionsModal`, `RustCanaryModal` и все Google-модалки загружаются строго через `React.lazy` / динамический `import()`.
- **CI-бюджеты (`scripts/check-project.ts` / `.github/workflows/ci.yml`)**:
  - `dist/assets/chunkWorker-*.js <= 180 KB`
  - `dist/assets/index-*.js <= 680 KB`
  - отсутствие `vendor-firebase` и `vendor-maps` в `dist/index.html`
  - наличие и валидность `public/manifest.webmanifest`, `public/sw.js` и `public/robots.txt`
  - синхронность версии (`package.json`, `CHANGELOG.md`, `public/sw.js`, `DebugOverlay.tsx`, `README.md`, `README.en.md`), покрытие всех **38 слэш-команд** из `SLASH_COMMAND_CATALOG` в обоих README и целостность всех локальных ссылок
  - отсутствие случайных скриншотов и изображений в `public/`

---

## 6. Контракт сервера (`server.ts` ↔ `server.test.ts`)

- `createMinecraftServer({ mountFrontend?: boolean })` возвращает `{ app, server, wss, close }` — позволяет запускать живые E2E HTTP/WS тесты на эфемерном порту `0` без конфликта с портом 3000.
- REST эндпоинты: `GET /api/health` (`{ ok, rooms, activePlayers, uptimeSec }`), `GET /api/rooms`, `GET /api/maps/environment`, `/api/cloud/*`.
- WebSocket `/ws`: проверка `Origin` (403 для чужих доменов), 30-секундный `ping`/`pong` heartbeat, graceful shutdown по `SIGTERM`/`SIGINT`.
