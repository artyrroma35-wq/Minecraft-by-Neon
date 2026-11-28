# Архитектура Minecraft by Neon

Документ описывает устройство рендера, многопоточного мешера, игровой симуляции и фуллстек-сервисов проекта.

---

## 1. Общая схема системы

```mermaid
flowchart TB
  subgraph Browser["Браузер (React 19 + Three.js WebGL2)"]
    UI["src/App.tsx + ленивые модалки<br/>(HUD, Инвентарь, Карта, Чат, Google UI)"]
    Engine["src/engine/MinecraftEngine.ts<br/>Координатор сцены, ввода, физики и кадра"]
    Subsystems["src/engine/systems/*<br/>terrainMaterials · dropSystem · mapSampler<br/>tntSystem · projectileSystem · vehicleSystem<br/>beaconSystem · geoMarkers · savePersistence"]
    DH["src/engine/distantHorizons.ts<br/>Многоуровневые LOD-кольца до 32 чанков"]
    Post["src/engine/postProcessing.ts<br/>God Rays, Bloom, подводные эффекты"]
    Workers["Пул Web Workers (ChunkWorkerManager)<br/>chunkWorker.ts → chunkMesherCore.ts + lighting.ts<br/>(0 КБ Three.js внутри воркера)"]
  end

  subgraph Backend["Сервер (server.ts — Express + ws)"]
    API["REST API (/api/health, /api/rooms, /api/cloud/*)"]
    WS["WebSocket Мультиплеер (/ws)<br/>синхронизация поз, блоков и чата"]
    Sec["Security Middleware<br/>Rate Limits · Headers · Compression · Firebase Auth"]
  end

  subgraph Cloud["Облачные сервисы (опционально)"]
    PG["PostgreSQL + Drizzle ORM<br/>Облачные миры, метки и статистика"]
    FB["Firebase Auth + Firestore<br/>(ленивая загрузка по запросу)"]
    GM["Google Maps / Drive / Sheets / Workspace"]
  end

  UI <--> Engine
  Engine --> Subsystems
  Engine --> DH
  Engine --> Post
  Engine <-->|"Transferable ArrayBuffers (zero-copy)"| Workers
  Engine <-->|"WebSocket JSON"| WS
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

  Main->>Mgr: enqueue(cx, cz, ChunkMeshSnapshot)
  Note over Main,Mgr: Редактирование блоков игроком строится синхронно (0 кадров задержки),<br/>потоковый ландшафт уходит в пул воркеров
  Mgr->>Worker: postMessage(snapshot, [Transferable ArrayBuffers])
  Worker->>Worker: computeChunkBlockLightFromNeighbors (3D BFS)
  Worker->>Worker: buildChunkMeshBuffersFromSnapshot (Greedy Meshing + aTileRect)
  Worker-->>Mgr: postMessage(SerializableChunkMeshes, [positions, normals, uvs, indices])
  Mgr->>Main: Проверка generation-токена (защита от устаревших миров/измерений)
  Main->>Main: hydrateChunkMeshes (~0.05 мс) → attach to THREE.Scene
```

Ключевые гарантии:
- **Zero-Copy передача**: `Float32Array` и `Uint32Array` передаются через `Transferable` без копирования памяти.
- **Zero Three.js в воркере**: размер `chunkWorker.js` составляет ~89 КБ (вместо ~670 КБ с `three`).
- **Generation Fencing**: при смене измерения (`overworld` / `nether` / `end`) или сида мира инкрементируется счётчик поколения, отбрасывающий устаревшие ответы воркеров.
- **Адаптивный бюджет кадра**: `AdaptivePerformanceController` динамически балансирует число обрабатываемых чанков и разрешение рендера под целевые 60 FPS.

---

## 3. Разделение слоёв кода

| Слой | Каталог | Зависимость от Three.js / DOM | Назначение |
| --- | --- | --- | --- |
| **Чистая игровая логика** | `src/game/` | Нет | Генерация мира, биомы, структуры, физика, крафт, редстоун, рельсы, освещение, ядро Greedy Mesher (`chunkMesherCore.ts`), протокол мультиплеера. Покрыта модульными тестами (`node:test`). |
| **Подсистемы 3D-движка** | `src/engine/systems/` | Three.js (кроме `mapSampler.ts` и `savePersistence.ts`) | Изолированные подсистемы: LabPBR-материалы (`terrainMaterials.ts`), дропы (`dropSystem.ts`), TNT (`tntSystem.ts`), снаряды (`projectileSystem.ts`), лодки/вагонетки (`vehicleSystem.ts`), маяки (`beaconSystem.ts`), гео-маркеры (`geoMarkers.ts`), миникарта (`mapSampler.ts`), сохранения (`savePersistence.ts`). |
| **Рендер и воркеры** | `src/engine/` | Three.js / WebGL2 | Координатор `MinecraftEngine.ts`, пул воркеров (`ChunkWorkerManager.ts`, `chunkWorker.ts`), `distantHorizons.ts`, `postProcessing.ts`, `textures.ts`, `sky.ts`, `mobs.ts`, `audio.ts`. |
| **Интерфейс** | `src/components/` | React 19 | Лёгкий HUD + 15+ модалок, подключаемых через `React.lazy()`. |
| **Сервер и БД** | `server.ts`, `src/db/`, `src/middleware/` | Node.js | Express API, WebSocket комнаты, сжатие, лимиты, заголовки безопасности, Drizzle ORM + PostgreSQL. |
