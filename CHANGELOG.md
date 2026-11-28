# Changelog

Все значимые изменения проекта **Minecraft by Neon** документируются в этом файле.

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
