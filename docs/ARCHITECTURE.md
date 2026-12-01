# Архитектура Minecraft by Neon

Документ описывает устройство рендера, многопоточного мешера, игровой симуляции и фуллстек-сервисов проекта. Строгие инварианты и интерфейсы межмодульного взаимодействия зафиксированы в **[docs/CONTRACTS.md](CONTRACTS.md)**.

---

## 1. Общая схема системы

```mermaid
flowchart TB
  subgraph Browser["Браузер (React 19 + Three.js WebGL2)"]
    UI["src/App.tsx + ленивые модалки<br/>(HUD, Инвентарь, Карта, Чат, Google UI)"]
    Engine["src/engine/MinecraftEngine.ts<br/>Координатор сцены, ввода, физики и кадра"]
    Subsystems["src/engine/systems/* (16 подсистем)<br/>terrainMaterials · dropSystem · mapSampler · tntSystem<br/>projectileSystem · vehicleSystem · horseSystem · beaconSystem<br/>campfireJukeboxSystem · endDimensionSystem · worldSimulationSystem<br/>explosionLightSystem · chatCommandSystem · geoMarkers · savePersistence · worldStorage"]
    DH["src/engine/distantHorizons.ts<br/>Многоуровневые LOD-кольца до 32 чанков"]
    Post["src/engine/postProcessing.ts<br/>God Rays, Bloom, подводные эффекты"]
    Workers["Пул Web Workers (ChunkWorkerManager)<br/>chunkWorker.ts → chunkMesherCore.ts + lighting.ts<br/>(0 КБ Three.js внутри воркера, приоритет по дистанции)"]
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
- **Zero Three.js в воркере**: размер `chunkWorker.js` составляет ~87 КБ (защищено жёстким бюджетом `<= 130 КБ` в CI).
- **Приоритезация и восстановление**: при пересечении границ чанков очередь пересортировывается от ближайших к игроку (`prioritizeNear`), а при ошибке воркера `activeKey` слота гарантированно освобождается без утечки ключей.
- **Generation Fencing**: при смене измерения (`overworld` / `nether` / `end`) или сида мира инкрементируется счётчик поколения, отбрасывающий устаревшие ответы воркеров.
- **Адаптивный бюджет кадра**: `AdaptivePerformanceController` динамически балансирует число обрабатываемых чанков и разрешение рендера под целевые 60 FPS.

---

## 3. Разделение слоёв кода

| Слой | Каталог | Зависимость от Three.js / DOM | Назначение |
| --- | --- | --- | --- |
| **Чистая игровая логика** | `src/game/` | Нет | Генерация мира + 4 типа миров (`worldPresets.ts`), биомы, структуры, физика, крафт, редстоун, рельсы, освещение, 4 уровня сложности (`difficulty.ts`), правила мира (`gamerules.ts`), Командная палитра (`commandPalette.ts`), наборы (`kits.ts`), Фоторежим (`photoMode.ts`), инструментарий строителя + WorldEdit (`builderTools.ts`), статусные эффекты (`statusEffects.ts`), буфер фреймтайма F3 (`perfSparkline.ts`), компасная навигация (`waypointNav.ts`), статистика и ранг (`worldStats.ts`), WAILA-инспектор (`blockInspector.ts`), сортировка инвентаря (`inventorySort.ts`), настройки камеры (`playerSettings.ts`), 3D-звук (`spatialAudio.ts`), ядро Greedy Mesher (`chunkMesherCore.ts`), протокол мультиплеера. Покрыта 175+ модульными тестами (`node:test`). |
| **Подсистемы 3D-движка** | `src/engine/systems/` | Three.js (кроме чистых подсистем) | 16 изолированных подсистем: LabPBR-материалы (`terrainMaterials.ts`), дропы (`dropSystem.ts`), TNT (`tntSystem.ts`), взрывы и динамический свет (`explosionLightSystem.ts`), чат и 27 слэш-команд (`chatCommandSystem.ts`), снаряды (`projectileSystem.ts`), лодки/вагонетки (`vehicleSystem.ts`), верховая езда (`horseSystem.ts`), костры и проигрыватель (`campfireJukeboxSystem.ts`), битва в Краю (`endDimensionSystem.ts`), симуляция культур/жидкостей/редстоуна (`worldSimulationSystem.ts`), маяки (`beaconSystem.ts`), гео-маркеры (`geoMarkers.ts`), миникарта (`mapSampler.ts`), быстрые сохранения (`savePersistence.ts`), менеджер миров IndexedDB + `.mcworld.json` (`worldStorage.ts`). |
| **Рендер и воркеры** | `src/engine/` | Three.js / WebGL2 | Координатор `MinecraftEngine.ts`, пул воркеров (`ChunkWorkerManager.ts`, `chunkWorker.ts`), `distantHorizons.ts`, `postProcessing.ts`, 32×32 Faithful `textures.ts`, `sky.ts`, `mobs.ts`, `audio.ts`. |
| **Интерфейс и PWA** | `src/components/`, `public/` | React 19 | Лёгкий HUD с WAILA и трекером меток + `CommandPaletteModal` (`K` / `Ctrl+K`), `PhotoModeOverlay` (`F4`), `DebugOverlay` (`F3` с SVG-графиком фреймтайма), `GameOverModal` (координаты и метка смерти), `AdvancementsModal` (`L` + вкладка «Статистика»), `WorldsModal` («Мои миры»), `ControlsModal` (`H`), `PauseModal` (сложность + `/gamerule`) и 17+ модалок через `React.lazy()`, плюс офлайн-готовый `public/sw.js` и `public/manifest.webmanifest`. |
| **Сервер, тесты и CI** | `server.ts`, `server.test.ts`, `scripts/*`, `src/db/`, `src/middleware/` | Node.js | Фабрика `createMinecraftServer()`, живые E2E HTTP+WS тесты, CLI-бенчмарк (`scripts/bench.ts`), единый 6-этапный quality gate (`scripts/check-project.ts` со сверкой версий и каталога 27 команд), Drizzle ORM + PostgreSQL 16. |
