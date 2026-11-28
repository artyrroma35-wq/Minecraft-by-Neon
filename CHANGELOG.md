# Changelog

Все значимые изменения проекта **Minecraft by Neon** документируются в этом файле.

## [1.2.0] — 2026-11-28

### Тестирование, бенчмарки и открытая разработка
- **Интеграционные тесты Express + WebSocket (`server.test.ts`)**: из `server.ts` выделена фабрика `createMinecraftServer()` и добавлены живые сквозные тесты `/api/health`, `/api/rooms`, валидации координат `/api/maps/environment`, заголовков безопасности, отклонения чужих `Origin` (403) и синхронизации комнат, блоков и чата между двумя WebSocket-клиентами.
- **Воспроизводимый бенчмарк движка (`scripts/bench.ts`, `npm run bench`)**: замер пропускной способности генераторов Обычного мира, Незера и Края, Greedy Mesher + 3D BFS-освещения и кэшируемой миникарты; таблица автоматически публикуется в `GITHUB_STEP_SUMMARY` каждого запуска CI.
- **Новая подсистема `ExplosionLightSystem`**: из `MinecraftEngine.ts` вынесены кратеры взрывов, цепная детонация TNT, урон от взрывной волны и динамическое тёплое освещение факелов/светящегося камня с переиспользованием векторов без аллокаций (всего **14 подсистем** в `src/engine/systems/`).
- **Международный уровень GitHub-репозитория**: добавлена полная английская версия **`README.en.md`** с переключателем языка, **`CODE_OF_CONDUCT.md`** (100% стандартов сообщества GitHub 7/7) и **`.github/CODEOWNERS`**.

---

## [1.1.0] — 2026-11-28

### Улучшения архитектуры и движка
- **Дальнейшая декомпозиция `MinecraftEngine.ts` (всего 13 подсистем в `src/engine/systems/`)**: выделены ещё 4 изолированные подсистемы — `HorseRidingSystem` (верховая езда, заряд прыжка и автоподъём), `CampfireJukeboxSystem` (жарка на кострах, дым и проигрыватель пластинок), `EndDimensionSystem` (битва с Эндер-драконом, кристаллы, кислотные облака, фейерверки и портал возврата) и `WorldSimulationSystem` (рост культур, клеточные жидкости и тики редстоуна).
- **Умный планировщик Web Workers (`ChunkWorkerManager`)**: добавлена пересортировка очереди по дистанции до игрока (`prioritizeNear`), исправлена утечка ключей `inFlightKeys` при ошибках воркера (трекинг `slot.activeKey`), добавлены метрики пула (`getStats()`) и поддержка `workerFactory` для детерминированных тестов.

### Сервер, DevOps и CI
- **Надёжность `server.ts`**: добавлен 30-секундный WebSocket `ping`/`pong` heartbeat для очистки зависших соединений, корректный graceful shutdown (`SIGTERM`/`SIGINT`) и расширенная телеметрия `/api/health` (`activePlayers`, `uptimeSec`).
- **Docker Compose и оптимизация контейнера**: добавлен `docker-compose.yml` (приложение + PostgreSQL 16 с healthcheck и volume), `Dockerfile` переведён на прямой запуск `./node_modules/.bin/tsx`.
- **Жёсткие бюджеты в CI**: `ci.yml` теперь автоматически блокирует регрессии размера `chunkWorker-*.js` (`<= 130 КБ`, контроль отсутствия Three.js) и основного бандла `index-*.js` (`<= 680 КБ`).
- **Документация и тесты**: добавлено руководство разработчика `docs/DEVELOPMENT.md`, обновлена `docs/ARCHITECTURE.md` и добавлены unit-тесты для планировщика воркеров и всех 4 новых подсистем движка.

---

## [1.0.0] — 2026-11-28

### Добавлено
- **Многопоточный мешер чанков в Web Workers**: пул воркеров (`ChunkWorkerManager` + `chunkWorker.ts`) без зависимости от Three.js, zero-copy передача `ArrayBuffer` (Transferables) и generation-fencing при смене миров и измерений.
- **Шейдеры+ (Vibrant Visuals)** и **Ультра Лайт**: процедурные LabPBR-карты (`normal`, `roughness`, `metalness`, `emissive`), отражения на воде, подводная каустика, god rays, bloom и 5 профилей графики.
- **Distant Horizons (до 32 чанков)**: многоуровневые LOD-кольца с плавным переходом и адаптивным контроллером производительности (`AdaptivePerformanceController`).
- **Инфраструктура GitHub и DevOps**: CI-пайплайн (`ci.yml`) с проверкой типов, аудитом `firestore.rules`, 100+ unit-тестами, контролем ленивой загрузки бандлов и чистоты `public/`; CodeQL-сканирование (`codeql.yml`); Dependabot; `Dockerfile`; `LICENSE` (MIT); `CONTRIBUTING.md`; `docs/ARCHITECTURE.md` с Mermaid-диаграммами; шаблоны Issue/PR.

### Оптимизация и рефакторинг
- **Ленивая загрузка тяжёлых интеграций**: `vendor-firebase` (~624 КБ), `vendor-maps` (~51 КБ), мультиплеер и модалки Google Workspace/Drive/Sheets/Gmail исключены из начальной загрузки (`dist/index.html`) и подгружаются по требованию.
- **Декомпозиция `MinecraftEngine.ts`**: из монолита (~8 680 строк) выделены 9 изолированных подсистем в `src/engine/systems/` (`terrainMaterials`, `dropSystem`, `mapSampler`, `tntSystem`, `projectileSystem`, `vehicleSystem`, `beaconSystem`, `geoMarkers`, `savePersistence`) и пул воркеров — размер ядра движка сокращён на ~1 800 строк.
- **Чистота репозитория и безопасность**: удалены лишние файлы и дубликаты из `public/` и корня, добавлены модульные тесты для воркера, миникарты, TNT, снарядов и транспорта.
