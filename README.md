<div align="center">

# Minecraft by Neon

**Полноценная 3D-песочница Minecraft в браузере на Three.js, React 19, TypeScript и Web Workers**

**🇷🇺 Русский** · [🇬🇧 English](README.en.md)

[![CI](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/ci.yml)
[![CodeQL](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6.svg)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL2-111827.svg)](https://threejs.org/)
[![React](https://img.shields.io/badge/React-19-0ea5e9.svg)](https://react.dev/)

**[Играть онлайн (Демо)](https://minecraft-by-neon.ai.studio)** · **[Архитектура и диаграммы](docs/ARCHITECTURE.md)** · **[Контракты модулей](docs/CONTRACTS.md)** · **[Разработчикам](docs/DEVELOPMENT.md)** · **[История изменений](CHANGELOG.md)** · **[Контрибьюторам](CONTRIBUTING.md)**

</div>

---

Три измерения (**Обычный мир**, **Незер**, **Край** с Эндер-драконом), процедурный атлас с детализированными **32×32 Faithful Minecraft** LabPBR-текстурами, шейдеры уровня **Vibrant Visuals (Шейдеры+)**, дальняя прорисовка до **32 чанков (Distant Horizons)**, многопоточный Greedy Mesher в **Web Workers**, 4 уровня сложности (**Мирная / Лёгкая / Нормальная / Сложная**), WAILA-инспектор блоков, умная сортировка инвентаря и массовый крафт, локальный менеджер миров («Мои миры»), настройки камеры/управления, кооперативный WebSocket-мультиплеер, облачные сохранения на PostgreSQL и генерация рельефа по реальным координатам Google Maps.

---

## Скриншоты

### Главное меню и живая 3D-панорама
![Главное меню Minecraft by Neon](docs/screenshots/title-screen.png)

### Обычный мир — графика «Ультра», Шейдеры+ (Vibrant Visuals) и 32 чанка
![Обычный мир с Шейдерами+ и дальней прорисовкой](docs/screenshots/overworld-vibrant.png)

### Интерактивная карта мира, структуры и путевые точки
![Интерактивная карта мира и метки структур](docs/screenshots/world-map.png)

---

## Ключевые возможности

### Рендер и производительность
- **Многопоточный мешер чанков (`Web Workers`)**: Greedy Meshing с защитой от швов атласа (`aTileRect` + mip-aware inset) и 3D BFS-освещение выполняются в пуле воркеров без загрузки Three.js (~89 КБ воркер), с zero-copy передачей `ArrayBuffer` (Transferables) и generation-fencing.
- **Шейдеры+ (Vibrant Visuals)**: процедурные LabPBR-карты (`normal`, `roughness`, `metalness`, `emissive`), отражения на воде, подводная каустика, god rays, bloom и динамическая атмосфера.
- **Дальняя прорисовка до 32 чанков**: многоуровневые LOD-кольца в духе Distant Horizons (`distantHorizons.ts`) и адаптивный контроллер бюджета кадра (`AdaptivePerformanceController`).
- **Оптимизированная загрузка**: Vite 8 / Rolldown code splitting; `vendor-firebase`, `vendor-maps`, мультиплеер и все модалки подгружаются лениво по действию пользователя (контролируется CI-проверкой).

| Профиль графики | Назначение | Дальность LOD | Тени / Пост-обработка / Шейдеры+ |
| --- | --- | --- | --- |
| **Ультра Лайт** | Максимальный FPS на слабых ПК и смартфонах | Базовая | Отключены тяжёлые проходы, облегчённый рендер |
| **Низкий / Средний** | Сбалансированная игра на ноутбуках | Расширенная | Мягкое освещение и адаптивный бюджет кадра |
| **Высокий** | Детализированный мир с PBR-атласом | Высокая | Тени, LabPBR-материалы, динамическая погода |
| **Ультра + Шейдеры+** | Графика уровня Vibrant Visuals | **До 32 чанков** | LabPBR, отражения воды, каустика, god rays, bloom |

### Геймплей и фуллстек
- **3 измерения**: Обычный мир с биомами, пещерами, океанами и деревнями; **Незер** через портал из обсидиана; **Край** с обсидиановыми башнями, кристаллами и Эндер-драконом.
- **Глубокие механики**: верстак, печь, наковальня, стол зачарований, кузнечный стол (незерит), маяки с пирамидами и аурами, редстоун и скалк-сенсоры, рельсы, вагонетки, лодки, лошади, фермерство, рыбалка, торговля с жителями, рейды и мобы.
- **Гео-мир по реальным координатам**: генерация воксельного рельефа и 3D-ориентиров по координатам через Google Maps (`geoWorld.ts`).
- **Менеджер миров («Мои миры»)**: хранение множества именованных миров в локальном IndexedDB (с авто-миграцией старых сохранений) + экспорт и импорт офлайн-архивов `.mcworld.json`.
- **4 уровня сложности + `/difficulty`**: полноценные режимы **Мирная**, **Лёгкая**, **Нормальная** и **Сложная** с подавлением враждебных мобов и ускоренной регенерацией на «Мирной», масштабированием урона и голода, выбором на главном экране, в паузе и через чат.
- **Правила мира (`/gamerule`)**: настройка `keepInventory`, `doDaylightCycle`, `doWeatherCycle` и `doMobSpawning` в чате или меню паузы с сохранением в мире и отображением изменённых правил на экране отладки `F3`.
- **Навигация по меткам и статистика мира**: клик по карте мира (`M`) для установки метки в произвольной точке `(X, Z)` и включение компасного трекера на HUD (стрелка направления + дистанция), а также вкладка **«Статистика»** в окне `L` с 5-уровневым рангом исследователя.
- **WAILA-инспектор блоков и умный инвентарь**: верхняя подсказка блока в прицеле (иконка, координаты, оптимальный инструмент и время добычи), сортировка рюкзака в один клик (без затрагивания хотбара), массовый крафт `×N`, живой инспектор характеристик/прочности/чар и справочник управления (`H`).
- **Камера, PWA и пространственный 3D-звук**: настраиваемый **FOV (60°–110°)**, чувствительность мыши, инверсия Y, автопрыжок, офлайн-готовый Service Worker (`public/sw.js`) и процедурный Web Audio синтезатор со стерео-панорамированием (`StereoPannerNode`).
- **Мультиплеер и облако**: кооперативные комнаты по WebSocket (`/ws`, `/api/rooms`), облачные сохранения на PostgreSQL + Drizzle ORM, строгие правила `firestore.rules` (default-deny), rate limiting и заголовки безопасности.

---

## Управление

| Действие | Клавиши |
| --- | --- |
| Передвижение | `W` `A` `S` `D` |
| Бег (спринт) | `2×W` или `Ctrl` |
| Прыжок / Всплытие / Полёт (Творчество) | `Space` (`2×Space` — полёт) |
| Приседание / Спуск | `Shift` |
| Ломать блок / Атаковать | `ЛКМ` |
| Ставить блок / Взаимодействовать / Сесть в транспорт | `ПКМ` |
| Выбор слота хотбара | `1`–`9` или колесо мыши |
| Поменять руки (левая/правая) | `F` |
| Выбросить предмет | `Q` |
| Инвентарь и крафт | `E` |
| Карта мира и метки | `M` |
| Журнал достижений (29 целей) | `L` |
| Справочник управления и команд | `H` |
| Чат и команды (`Tab` — автодополнение, `↑`/`↓` — история) | `T` или `/` |
| Кинематографический режим (скрыть HUD) | `F1` |
| Быстрый скриншот (PNG) | `F2` |
| Экран отладки (FPS, чанки, воркеры, блок в прицеле) | `F3` |
| Камера (1-е / 3-е лицо) | `F5` |
| Приближение (Зум) | `Z` или `C` |
| Переключить звук | `N` |
| Пауза и настройки графики | `Esc` |

Также поддерживается сенсорное управление для мобильных устройств.

---

## Архитектура

Подробные Mermaid-диаграммы и описание пайплайна воркеров вынесены в **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

```text
├── .github/workflows/               # CI (типы, правила Firestore, тесты, бандл-бюджеты), CodeQL и авто-релизы
├── Dockerfile & docker-compose.yml  # Продакшен-образ (Node 22, non-root) + стек с PostgreSQL 16
├── server.ts                        # Express + WebSocket сервер (heartbeat, graceful shutdown, облачные сейвы)
├── firestore.rules                  # Строгие правила безопасности Firestore (default-deny)
├── src/
│   ├── App.tsx                      # React UI, ленивая загрузка модалок, F1/F2/F3 и Firebase Auth
│   ├── components/                  # HUD, DebugOverlay (F3), AdvancementsModal (L), инвентарь, карта, чат
│   ├── game/                        # Чистая игровая логика (0 зависимостей от Three.js)
│   │   ├── chunkMesherCore.ts       # Greedy Meshing + буферы геометрии для Web Worker
│   │   ├── lighting.ts              # 3D BFS-освещение (небесное + блочное)
│   │   ├── debugHud.ts              # Координаты чанков F3, автодополнение чата, категории достижений
│   │   ├── spatialAudio.ts          # Чистый расчёт 3D-затухания и стерео-панорамирования звука
│   │   └── world.ts / blocks.ts     # Генератор мира, биомы, структуры, каталог блоков
│   ├── engine/                      # 3D-движок на Three.js
│   │   ├── MinecraftEngine.ts       # Координатор сцены, ввода, физики и цикла кадра
│   │   ├── chunkWorker.ts           # Выделенный Web Worker (~89 КБ, без Three.js)
│   │   ├── ChunkWorkerManager.ts    # Пул воркеров, приоритет по дистанции, Transferables и generation-fencing
│   │   ├── distantHorizons.ts       # Дальние LOD-кольца до 32 чанков
│   │   ├── postProcessing.ts        # God rays, bloom, подводные эффекты
│   │   └── systems/                 # 16 изолированных подсистем движка
│   │       ├── terrainMaterials.ts  # LabPBR + Шейдеры+ материалы рельефа и воды
│   │       ├── dropSystem.ts        # 3D-дропы, слияние стаков, физика и магнит подбора
│   │       ├── mapSampler.ts        # Кэшируемый сэмплер миникарты и карты мира
│   │       ├── tntSystem.ts         # Физика, анимация фитиля и подрыв динамита
│   │       ├── explosionLightSystem.ts # Кратеры взрывов, цепной TNT и динамический свет факелов
│   │       ├── chatCommandSystem.ts # Маршрутизация чата и всех слэш-команд (/seed, /heal, /tp, /give...)
│   │       ├── projectileSystem.ts  # Стрелы, огненные шары и Жемчуг Края (пул GPU)
│   │       ├── vehicleSystem.ts     # Лодки на воде и вагонетки на рельсах
│   │       ├── horseSystem.ts       # Верховая езда, заряд прыжка и автоподъём на 1 блок
│   │       ├── campfireJukeboxSystem.ts # Жарка еды на кострах, дым и проигрыватель пластинок
│   │       ├── endDimensionSystem.ts # Эндер-дракон, кристаллы, кислотные облака, фейерверки и портал возврата
│   │       ├── worldSimulationSystem.ts # Рост культур, клеточные жидкости и тики редстоуна
│   │       ├── beaconSystem.ts      # 3D-лучи маяков и расчёт аур
│   │       ├── geoMarkers.ts        # 3D-указатели и маяки Google Maps мест
│   │       ├── savePersistence.ts   # Сериализация и быстрые локальные сохранения
│   │       └── worldStorage.ts      # IndexedDB менеджер слотов миров + .mcworld.json экспорт/импорт
│   ├── services/                    # Облачные сохранения, санитайзеры, Google-интеграции
│   └── db/                          # Схема PostgreSQL + Drizzle ORM
├── scripts/                         # bench.ts (бенчмарк движка) и check-project.ts (единый quality gate)
└── docs/                            # Архитектура, контракты модулей, руководство разработчика и скриншоты
```

---

## Локальный запуск и самохостинг

### Через Node.js (разработка)
```bash
npm install
npm run dev
```
Откройте `http://localhost:3000`.

### Через Docker Compose (полный стек с PostgreSQL 16)
```bash
docker compose up --build
```

### Через Docker (standalone)
```bash
docker build -t minecraft-by-neon .
docker run -p 3000:3000 minecraft-by-neon
```

### Основные команды
```bash
npm run check:all   # Полный quality gate: типы, правила, тесты, бенчмарк, сборка и контроль бандл-бюджетов
npm run check       # Проверка: TypeScript, правила Firestore, все unit/HTTP/WS тесты и сборка
npm test            # Запуск всех модульных и интеграционных тестов (node:test через tsx)
npm run bench       # Бенчмарк генерации миров, Greedy Mesher + 3D BFS-освещения и миникарты
npm run typecheck   # Проверка типов TypeScript (tsc --noEmit)
npm run lint:rules  # Аудит правил безопасности firestore.rules (ESLint)
npm run build       # Продакшен-сборка клиентского бандла (Vite)
npm start           # Запуск продакшен-сервера (Express + WebSocket)
```

Список опциональных переменных окружения (PostgreSQL, Google Maps API, OAuth) находится в `.env.example`. Для локальной одиночной игры внешние ключи не требуются.

---

## Участие в разработке, безопасность и лицензия

- **Архитектура:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Контракты модулей:** [docs/CONTRACTS.md](docs/CONTRACTS.md)
- **Руководство разработчика:** [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- **История версий:** [CHANGELOG.md](CHANGELOG.md)
- **Вклад в проект:** [CONTRIBUTING.md](CONTRIBUTING.md)
- **Кодекс поведения:** [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- **Политика безопасности:** [SECURITY.md](SECURITY.md)
- **Лицензия:** [MIT](LICENSE)
