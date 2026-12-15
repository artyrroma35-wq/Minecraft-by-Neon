# Архитектура Minecraft by Neon

Документ описывает устройство рендера, многопоточного мешера, игровой симуляции и фуллстек-сервисов проекта. Строгие инварианты и интерфейсы межмодульного взаимодействия зафиксированы в **[docs/CONTRACTS.md](CONTRACTS.md)**.

---

## 1. Общая схема системы

```mermaid
flowchart TB
  subgraph Browser["Браузер (React 19 + Three.js WebGPU / WebGL2 TSL)"]
    UI["src/App.tsx + ленивые модалки<br/>(HUD, Инвентарь, Карта, Чат, Google UI)"]
    Engine["src/engine/MinecraftEngine.ts<br/>Координатор сцены, физики и кадра"]
    Subsystems["src/engine/systems/* (19 подсистем)<br/>inputBinding · blockInteraction · terrainMaterials · ultraModels · dropSystem<br/>mapSampler · tntSystem · projectileSystem · vehicleSystem · horseSystem<br/>beaconSystem · campfireJukeboxSystem · endDimensionSystem · worldSimulationSystem<br/>explosionLightSystem · chatCommandSystem · geoMarkers · savePersistence · worldStorage"]
    DH["src/engine/distantHorizons.ts<br/>Многоуровневые LOD-кольца до 32 чанков"]
    Post["src/engine/postProcessing.ts<br/>Bloom, солнечная корона, подводная оптика, 8-bit дизеринг"]
    Workers["Пул Web Workers (ChunkWorkerManager)<br/>chunkWorker.ts → chunkMesherCore.ts + mesher/* + RGB lighting.ts<br/>(0 КБ Three.js внутри воркера, приоритет по дистанции)"]
  end

  subgraph Backend["Сервер (server.ts — Express + ws)"]
    API["REST API (/api/health, /api/rooms, /api/cloud/*)"]
    WS["WebSocket Мультиплеер (/ws)<br/>позы, блоки, чат, 30s heartbeat & graceful shutdown"]
    Sec["Security Middleware<br/>Rate Limits · Headers · Compression · Firebase Auth"]
  end

  subgraph Cloud["Облачные сервисы (опционально)"]
    PG["PostgreSQL 16 + Drizzle ORM<br/>Облачные миры, метки и статистика"]
    FB["Firebase Auth + Firestore<br/>(ленивая загрузка по запросу)"]
    GM["Google Maps / Drive / Sheets / Workspace"]
  end

  UI <--> Engine
  Engine --> Subsystems
  Engine --> DH
  Engine --> Post
  Engine <-->|"Transferable ArrayBuffers (zero-copy)"| Workers
  Engine <-->|"WebSocket JSON + Ping/Pong"| WS
  UI <-->|"Lazy import()"| FB
  UI <-->|"OAuth / Maps SDK (lazy)"| GM
  UI --> Sec --> API --> PG
```

---

## 2. Пайплайн многопоточного мешинга чанков (Web Workers)

Чтобы избежать микрофризов при быстром полёте и прогрузке до 32 чанков, тяжёлый расчёт освещения и жадного объединения граней вынесен в пул воркеров без импорта `three`:

```mermaid
sequenceDiagram
  participant Main as Главный поток (MinecraftEngine)
  participant Mgr as ChunkWorkerManager
  participant Worker as Web Worker (chunkWorker.ts)

  Main->>Mgr: enqueue(cx, cz, ChunkMeshSnapshot) + prioritizeNear(pcx, pcz)
  Note over Main,Mgr: Редактирование блоков игроком строится синхронно (0 кадров задержки),<br/>потоковый ландшафт сортируется по дистанции и уходит в пул воркеров
  Mgr->>Worker: postMessage(snapshot, [Transferable ArrayBuffers])
  Worker->>Worker: computeChunkBlockLightFromNeighbors (3D BFS)
  Worker->>Worker: buildChunkMeshBuffersFromSnapshot (Greedy Meshing + aTileRect)
  Worker-->>Mgr: postMessage(SerializableChunkMeshes, [positions, normals, uvs, indices])
  Mgr->>Main: Проверка generation-токена (защита от устаревших миров/измерений)
  Main->>Main: hydrateChunkMeshes (~0.05 мс) → attach to THREE.Scene
```

Ключевые гарантии:
- **Zero-Copy передача**: `Float32Array` и `Uint32Array` передаются через `Transferable` без копирования памяти.
- **Zero Three.js в воркере**: размер `chunkWorker.js` составляет ~90 КБ (защищено жёстким бюджетом `<= 130 КБ` в CI).
- **Приоритезация и восстановление**: при пересечении границ чанков очередь пересортировывается от ближайших к игроку (`prioritizeNear`), а при ошибке воркера `activeKey` слота гарантированно освобождается без утечки ключей.
- **Generation Fencing**: при смене измерения (`overworld` / `nether` / `end`) или сида мира инкрементируется счётчик поколения, отбрасывающий устаревшие ответы воркеров.
- **Адаптивный бюджет кадра**: `AdaptivePerformanceController` динамически балансирует число обрабатываемых чанков и разрешение рендера под целевые 60 FPS.

---

## 3. Разделение слоёв кода

| Слой | Каталог | Зависимость от Three.js / DOM | Назначение |
| --- | --- | --- | --- |
| **Чистая игровая логика** | `src/game/` | Нет | Генерация мира + 5 пресетов (`world.ts`, `worldPresets.ts`, `worldStructures.ts`, `worldGeoStructures.ts`), биомы, физика блоков (`physics.ts`), ИИ-руление мобов (`mobAi.ts`), плавность камеры (`gameplayPolish.ts`), 3-канальный цветной RGB-свет (`lighting.ts` с `hasBlockLight` и LUT), padded halo Greedy Mesher (`chunkMesherCore.ts` + `mesher/mesherConstants.ts` + `mesher/specialBlocks.ts`), линейные палитры неба/Незера и оптика воды (`graphicsMath.ts`), каталоги 4K/GLB/FLAC (`ultraAssets.ts`), крафт, редстоун, рельсы, 4 уровня сложности, `/gamerule`, Командная палитра (40 действий), 3D-звук (`spatialAudio.ts`), протокол мультиплеера. Покрыта **212 модульными и интеграционными тестами (`node:test`)**. |
| **Подсистемы 3D-движка** | `src/engine/systems/` | Three.js / WebGPU TSL | 19 изолированных подсистем: привязка ввода/сенсора (`inputBindingSystem.ts`), ПКМ-взаимодействие и установка блоков (`blockInteractionSystem.ts`), Графика Vibrant Visuals (V2) 4K PBR+POM + оптика воды (`terrainMaterials.ts`), 26 Blender `.glb` ригов (`ultraModels.ts`), дропы (`dropSystem.ts`), TNT (`tntSystem.ts`), взрывы и цветной динамический свет блоков (`explosionLightSystem.ts`), чат и 30 слэш-команд (`chatCommandSystem.ts`), снаряды, лодки/вагонетки, лошади, костры/проигрыватель, битва в Краю, симуляция культур/жидкостей/редстоуна, маяки, гео-маркеры, миникарта, быстрые сохранения и менеджер миров IndexedDB + `.mcworld.json`. |
| **Рендер и воркеры** | `src/engine/` | Three.js WebGPU / WebGL2 | Координатор `MinecraftEngine.ts`, пул воркеров (`ChunkWorkerManager.ts`, `chunkWorker.ts` ~95 КБ), `distantHorizons.ts`, `postProcessing.ts`, `textures.ts`, `sky.ts` (Рэлеевско-Ми купол, 3D-облака, солнце/луна, Долина душ, Dry Rain), `atmosphereParticles.ts`, `mobs.ts`, Звуковой движок 2.0 (`audio.ts` — 44 FLAC + 3D-акустика). |
| **Интерфейс и PWA** | `src/components/`, `public/` | React 19 | Классический аутентичный Minecraft HUD + WAILA и трекер меток, `DebugOverlay` v3.2.0 (`F3` с графиком фреймтайма), `CommandPaletteModal` (`K`), `PhotoModeOverlay` (`F4`), `GameOverModal`, `AdvancementsModal` (`L`), `WorldsModal`, `ControlsModal` (`H`), `PauseModal` и 16+ ленивых модалок через `React.lazy()`, плюс офлайн PWA (`public/sw.js` v3.2.0). |
| **Сервер, тесты и CI** | `server.ts`, `server.test.ts`, `scripts/*`, `src/db/`, `src/middleware/` | Node.js | Фабрика `createMinecraftServer()`, живые E2E HTTP+WS тесты, CLI-бенчмарк (`scripts/bench.ts`), единый 6-этапный quality gate (`scripts/check-project.ts` со сверкой v3.2.0 и 30 слэш-команд), GitHub Actions (CI, CodeQL v4, Release v3), Drizzle ORM + PostgreSQL 16. |
