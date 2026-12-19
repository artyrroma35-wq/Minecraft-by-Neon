<div align="center">

# Minecraft by Neon

**Полноценная 3D-песочница Minecraft в браузере на Three.js WebGPU/WebGL2 TSL, React 19, TypeScript и Web Workers**

**🇷🇺 Русский** · [🇬🇧 English](README.en.md)

[![Version](https://img.shields.io/badge/Version-v4.1.0%20R%20Beta%20Stable-22c55e.svg)](CHANGELOG.md)
[![CI](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/ci.yml)
[![CodeQL](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6.svg)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-WebGPU%20%2F%20WebGL2-111827.svg)](https://threejs.org/)
[![React](https://img.shields.io/badge/React-19-0ea5e9.svg)](https://react.dev/)
![Rust](https://img.shields.io/badge/Rust%20WASM-R%20Beta%20Stable-dea584.svg)

**[Играть онлайн (Демо)](https://minecraft-by-neon.ai.studio)** · **[Архитектура и диаграммы](docs/ARCHITECTURE.md)** · **[Контракты модулей](docs/CONTRACTS.md)** · **[Разработчикам](docs/DEVELOPMENT.md)** · **[История изменений](CHANGELOG.md)** · **[Контрибьюторам](CONTRIBUTING.md)**

</div>

---

Серьёзный воксельный клон Minecraft Java Edition прямо в браузере: **Графика Vibrant Visuals (V2)** на **Three.js WebGPU / WebGL2 TSL** с **физической атмосферой неба, оптикой воды (Beer-Lambert, Френель, окно Снелла, каустики)**, **3-канальным цветным RGB-светом блоков**, **8K PBR + POM (`8192×8192`)** текстурами, **26 артикулированными Blender `.glb` воксельными моделями**, **Звуковым движком 2.0** (44 lossless FLAC-трека, 3D HRTF-акустика, пещерная реверберация и подводный фильтр), честным **4-соседним сглаженным освещением (Smooth Lighting)**, **аутентичной физикой блоков**, **умным ИИ мобов**, **подземными склепами, алхимией (12 зелий), двухфазным Иссушителем (300 HP) и Кодексом приключений**, тремя измерениями (**Обычный мир**, **Незер** с Долиной душ, **Край** с Эндер-драконом), **5 типами генерации мира**, дальней прорисовкой до **512 чанков Ultra-Horizon**, многопоточным Greedy Mesher в **Web Workers** + **Rust WASM**, **38 слэш-командами**, офлайн PWA, WebSocket-мультиплеером, PostgreSQL и Google Maps.

> [!NOTE]
> **⚔️ Крупный апдейт `v4.1.0` — Подземелья, Алхимия, Иссушитель и Чистое Ядро!** Добавлены процедурные подземные склепы с сокровищницами и алтарями (`/dungeon`), полноценная **Варочная стойка** с 12 рецептами зелий (`/brew`), двухфазный босс **Иссушитель (300 HP)** (`/wither`), **Кодекс приключений (`Q`)** с контрактами Decision 2, а также рефакторинг архитектуры поверх стабильного ядра **Rust + WebAssembly (`mc_canary.wasm` ABI `10500`)** и **8K PBR + POM (`8192×8192`)**. Подробности в [CHANGELOG.md](CHANGELOG.md).

---

## Скриншоты

### Главное меню и живая 3D-панорама (v4.1.0 R Beta Stable)
![Главное меню Minecraft by Neon](docs/screenshots/title-screen.png)

### Обычный мир — Vibrant Visuals, 8K PBR, оптика воды и Blender `.glb` мобы
![Обычный мир с Vibrant Visuals и сглаженным освещением](docs/screenshots/overworld-vibrant.png)

### Золотой закат — Рэлеевское и Ми-рассеяние, 3D-облака и отражения Френеля
![Закат Vibrant Visuals с отражениями на воде](docs/screenshots/overworld-sunset.png)

### Интерактивная карта мира, установка меток кликом и навигация
![Интерактивная карта мира и метки структур](docs/screenshots/world-map.png)

---

## Ключевые возможности

### Рендер Vibrant Visuals (V2), цветной RGB-свет и звук 2.0
- **WebGPU / WebGL2 TSL Графика Vibrant Visuals (`terrainMaterials.ts`, `sky.ts`, `graphicsMath.ts`)**: линейная RGB-калибровка неба (день, закат, звёздная ночь с 8-битным анти-бандинг дизерингом, дождь, снегопад, сухой пустынный дождь, Долина душ), направленно освещённые 3D-облака, квадратное солнце с короной и пиксельная луна с кратерами; **8K PBR + POM (`8192×8192`)**, микрофаски, Snow SSS, поглощение воды по закону **Бера — Ламберта**, **Френель Шлика (`F0 = 0.02`)**, **окно Снелла (`48.6°`)**, подводные каустики и двойные солнечные/лунные блики.
- **3-канальный цветной RGB-свет блоков + 4-соседнее Smooth Lighting (`lighting.ts`, `chunkMesherCore.ts`, `Web Workers`)**: полноценный 3D RGB BFS-свет (янтарный у факелов/лавы, голубой у морских фонарей/маяков/скалка, фиолетовый у порталов/аметиста, алый у редстоуна) с гладкой 4-угловой RGB-интерполяцией и устранением диагональных артефактов (`shouldFlipQuadDiagonal`), расчёт в пуле воркеров без Three.js (**~90 КБ** воркер, **~22 КБ** gzip) с zero-copy `Transferable ArrayBuffer`.
- **26 артикулированных Blender `.glb` воксельных моделей (151 552 треугольника, `ultraModels.ts`, `mobs.ts`)**: ультра-детализированные кубические модели мобов и окружения с независимой скелетной анимацией конечностей и головы.
- **Звуковой движок 2.0 v1 Beta (24-bit / 192 кГц · 7.1 Surround + 32f 655 кГц Rust DSP)**: 44 lossless `.flac` дорожки, 192 кГц истинно-стерео реверберация пещер/комнат, 7.1 Discrete / 7.1 HRTF + LFE саббас (58 Гц), трассировка преград и подводный low-pass фильтр.
- **Дальняя прорисовка до 512 чанков Ultra-Horizon (8.2 км, `distantHorizons.ts`)**: `2..32` 100% чистых полных воксельных чанков + концентрические LOD-кольца до **512 чанков (~824 629 чанков)** за `≤ 12` draw calls с согласованной Ми-дымкой и адаптивным контроллером бюджета кадра (`AdaptivePerformanceController`).
- **Оптимизированная загрузка и PWA**: Vite 8 / Rolldown code splitting (`game-textures`, `game-worldgen`, `game-entities`, `game-catalog`); `vendor-firebase`, `vendor-maps`, мультиплеер и все модалки подгружаются лениво, а продакшен-сборка кэшируется офлайн-готовым Service Worker (`public/sw.js` `v4.1.0`).

| Профиль графики | Назначение | Дальность LOD | Тени / Пост-обработка / Графика V2 |
| --- | --- | --- | --- |
| **Ультра Лайт** | Максимальный FPS на слабых ПК и смартфонах | Базовая | Облегчённый рендер без тяжёлых проходов |
| **Низкий / Средний** | Сбалансированная игра на ноутбуках | Расширенная | Smooth Lighting и адаптивный бюджет кадра |
| **Высокий** | Детализированный мир с PBR-материалами | Высокая | Тени, LabPBR, динамическая погода и отражения |
| **Ультра + V2** | Максимальное качество (8K PBR + POM) | **До 32 чанков** | 8K POM, оптика воды, каустика, god rays, bloom |

### Геймплей, физика, ИИ и фуллстек
- **Аутентичная физика блоков (`physics.ts`)**: низкое трение и инерция на льду, замедление на песке душ, спасение от падения в паутине, смягчение падения на стоге сена (`-80%`) и кровати (`-50%` + отскок), спринт-прыжок с горизонтальным импульсом, направленное быстрое плавание и плавный подъём на полублоки.
- **Живой ИИ мобов (`mobAi.ts`, `mobs.ts`)**: обход обрывов и лавы, паническое бегство мирных мобов при получении урона, разделение стад, тактический стрейф дальнобойных врагов со сменой стороны и вертикальный зрительный контакт (мобы поднимают голову, глядя игроку в глаза).
- **Плавная камера и отклик (`gameplayPolish.ts`)**: сглаженное приседание, мягкий подъём камеры по ступенькам/полублокам, направленный наклон при получении урона, инерция инструмента при повороте и приземление с пружинной амортизацией.
- **3 измерения и 5 типов генерации мира**: **Обычный мир**, **Незер**, **Край** с Эндер-драконом; пресеты **Обычный**, **Усиленный рельеф**, **Суперплоский**, **Скайблок** и **Нео-Архипелаг**.
- **Глубокие механики выживания**: верстак, печь, наковальня, стол зачарований, кузнечный стол (незерит), маяки с пирамидами, редстоун и скалк-сенсоры, рельсы, вагонетки, лодки, лошади, костры, проигрыватель пластинок, фермерство, рыбалка, торговля с жителями и рейды.
- **4 уровня сложности (`/difficulty`) и правила мира (`/gamerule`)**: `keepInventory`, `doDaylightCycle`, `doWeatherCycle`, `doMobSpawning`.
- **Менеджер миров («Мои миры») и произвольный сид**: неограниченные слоты в IndexedDB с экспортом/импортом `.mcworld.json`, гео-миры по реальным координатам через Google Maps (`geoWorld.ts`).
- **Инструментарий строителя и WorldEdit (`СКМ / X`, `/build`, `/fill`, `/sphere`, `/pyramid`, `/undo`, `Ctrl+Z`)**: умный Pick Block, **10 3D-построек**, 4 стартовых набора (`/kit`), эффекты (`/effect`), опыт (`/xp`), Командная палитра (`K` / `Ctrl+K`, 40 действий), Фоторежим (`F4`), Дневник мастерства (`J`), карта мира (`M`) с компасным трекером меток и WAILA-инспектор блоков.
- **Мультиплеер и облако**: WebSocket-комнаты (`/ws`, `/api/rooms`), PostgreSQL + Drizzle ORM, интеграции Google Workspace, строгие правила `firestore.rules` (default-deny), rate limiting и заголовки безопасности.

---

## Управление

| Действие | Клавиши |
| --- | --- |
| Передвижение | `W` `A` `S` `D` |
| Бег (спринт) / Быстрое плавание | `2×W` или `Ctrl` |
| Прыжок / Всплытие / Полёт (Творчество) | `Space` (`2×Space` — полёт) |
| Приседание / Спуск | `Shift` |
| Ломать блок / Атаковать | `ЛКМ` |
| Ставить блок / Взаимодействовать / Сесть в транспорт | `ПКМ` |
| Выбрать блок из прицела (Pick Block) | `СКМ` или `X` |
| Отменить последнюю постройку (`/build`) | `Ctrl+Z` (`Cmd+Z`) |
| Выбор слота хотбара | `1`–`9` или колесо мыши |
| Поменять руки (левая/правая) | `F` |
| Кодекс приключений и контрактов | `Q` |
| Выбросить активный предмет | `Shift+Q` |
| Инвентарь и крафт | `E` |
| Карта мира, метки кликом и компасная навигация | `M` |
| Журнал достижений (29 целей) и статистика мира | `L` |
| Справочник управления и команд | `H` |
| Чат и команды (`Tab` — автодополнение, `↑`/`↓` — история) | `T` или `/` |
| Дневник испытаний и рангов | `J` |
| Командная палитра (быстрый поиск 40 действий) | `K` или `Ctrl+K` |
| Фоторежим (солнце, погода, FOV, LUT, шейдеры) | `F4` |
| Кинематографический режим (скрыть HUD) | `F1` |
| Быстрый скриншот (PNG) | `F2` |
| Экран отладки v4.1.0 R Beta (FPS, график, чанки, Rust WASM, WebGPU/WebGL2) | `F3` |
| Камера (1-е / 3-е лицо) | `F5` |
| Приближение (Зум) | `Z` или `C` |
| Переключить звук | `N` |
| Пауза, сложность, правила мира и настройки графики | `Esc` |

Также поддерживается сенсорное управление для мобильных устройств.

---

## Команды чата (`/`)

Откройте чат клавишей `T` или `/` — поддерживаются автодополнение по `Tab`, живые подсказки и история команд по `↑`/`↓`:

| Команда | Назначение |
| --- | --- |
| `/help` | Список всех доступных команд |
| `/gamerule <правило> [true\|false]` | Правила мира: `keepInventory`, `doDaylightCycle`, `doWeatherCycle`, `doMobSpawning` |
| `/difficulty <peaceful\|easy\|normal\|hard>` | Изменить сложность мира (поддерживаются русские названия) |
| `/gamemode <survival\|creative>` | Переключить режим игры (`Выживание` / `Творческий`) |
| `/time <dawn\|day\|sunset\|night>` · `/day` · `/night` | Управление временем суток |
| `/weather <clear\|rain\|snow>` | Управление погодой |
| `/tp <x> <y> <z>` · `/spawn` | Телепортация по координатам или возврат на спавн |
| `/give <предмет> [кол-во]` | Выдать блок или предмет |
| `/summon <моб>` · `/raid` | Призвать моба или запустить рейд разбойников |
| `/dim <overworld\|nether\|end>` | Перейти в другое измерение |
| `/waypoint <название>` · `/locate` | Сохранить метку или найти координаты ближайших структур |
| `/decision` · `/director` · `/tactics` · `/architect` · `/critic` | Центр Gemini Decision 2, живой ИИ-директор, боевой советник, 3D-архитектор и оценка кадра |
| `/build <house\|tower\|bridge\|portal\|farm\|castle\|lighthouse\|mansion\|pagoda\|observatory>` | Мгновенно построить одну из 10 3D-структур перед игроком |
| `/fill <блок\|air> [радиус]` | Залить ровную площадку под ногами или расчистить пространство (`air`) |
| `/sphere <блок> [радиус] [hollow]` | Создать сплошную сферу или полый купол (например `/sphere glass 5 hollow`) |
| `/pyramid <блок> [радиус] [hollow]` | Построить сплошную или полую пирамиду (например `/pyramid sandstone 7`) |
| `/shader <off\|standard\|vibrant\|neo>` | Переключить уровень шейдеров (`Выкл`, `Стандарт`, `Улучшенные`, `V2`) |
| `/grade <neo\|golden\|nordic\|retro>` | Переключить профиль цветокоррекции |
| `/undo` | Отменить последнюю постройку или терраформинг (также `Ctrl+Z`, история до 20 шагов) |
| `/kit <miner\|builder\|knight\|redstone>` | Выдать готовый набор предметов (Шахтёр, Строитель, Рыцарь, Инженер) |
| `/worldinfo` | Вывести сводку мира (сид, тип генерации, измерение, сложность, глубина `/undo`) |
| `/effect <speed\|regen\|fireres\|nightvision\|jump\|clear> [сек]` | Выдать или снять статусный эффект (Ночное зрение, Прыгучесть, Скорость и др.) |
| `/xp <уровни>` | Начислить уровни опыта игроку |
| `/dungeon [tp]` | Найти ближайший подземный склеп или телепортироваться ко входу |
| `/wither` | Призвать двухфазного босса Иссушителя (300 HP) перед игроком |
| `/brew` | Открыть интерфейс Варочной стойки и книгу 12 рецептов алхимии |
| `/heal` · `/seed` · `/clear` | Восстановить здоровье/сытость, показать сид мира или очистить чат |

---

## Архитектура

Подробные Mermaid-диаграммы и описание пайплайна воркеров вынесены в **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

```text
├── .github/workflows/               # CI (npm run check:all), CodeQL v4 и авто-релизы v3
├── docker-compose.yml               # Стек разработки и продакшена с PostgreSQL 16
├── public/                          # 8K PBR текстуры, 26 .glb моделей, 44 .flac трека, Rust WASM, PWA (sw.js v4.1.0)
├── server.ts                        # Express + WebSocket сервер (heartbeat, graceful shutdown, облачные сейвы)
├── firestore.rules                  # Строгие правила безопасности Firestore (owner-only default-deny)
├── src/
│   ├── App.tsx                      # React UI, ленивая загрузка модалок, F1–F5, Q, H, K, J, M, L
│   ├── components/                  # Классический Minecraft HUD, DebugOverlay v4.1.0 (F3), BrewingModal, QuestJournalModal
│   ├── game/                        # Чистая игровая логика (0 зависимостей от Three.js и DOM)
│   │   ├── chunkMesherCore.ts       # Padded 18×66×18 halo, Greedy Meshing + 4-соседнее RGB Smooth Lighting
│   │   ├── mesher/                  # mesherConstants.ts (FACE_TILE_LUT, AO) и specialBlocks.ts (некубические блоки)
│   │   ├── lighting.ts              # 3-канальный цветной RGB 3D BFS-свет с fast-path hasBlockLight и LUT
│   │   ├── graphicsMath.ts          # Линейные палитры неба/Незера, Beer-Lambert, окно Снелла, Френель
│   │   ├── physics.ts               # AABB-физика: лёд, песок душ, паутина, сено, кровать, спринт-прыжок, плавание
│   │   ├── mobAi.ts                 # Обход обрывов/лавы, паника мирных мобов, стрейф, разделение стад, взгляд
│   │   ├── gameplayPolish.ts        # Плавное приседание, подъём по ступенькам, наклон при уроне, инерция руки
│   │   ├── ultraAssets.ts           # Каталоги 8K PBR+POM текстур, KTX2/Basis, 26 Blender .glb и 44 FLAC
│   │   ├── dungeons.ts / brewing.ts / witherBoss.ts / quests.ts # Подземные склепы, алхимия, Иссушитель, квесты
│   │   ├── spatialAudio.ts          # 3D-затухание и стереопанорамирование для Звука 2.0
│   │   └── world.ts / worldStructures.ts / worldGeoStructures.ts / blocks.ts # Мир, структуры, гео-здания, блоки
│   ├── engine/                      # 3D-движок на Three.js WebGPU / WebGL2 TSL
│   │   ├── MinecraftEngine.ts       # Координатор сцены, физики и zero-GC цикла кадра
│   │   ├── chunkWorker.ts           # Выделенный Web Worker (~95 КБ, без Three.js)
│   │   ├── ChunkWorkerManager.ts    # Пул воркеров, приоритет по дистанции, Transferables, generation-fencing
│   │   ├── distantHorizons.ts       # Дальние LOD-кольца до 32 чанков с плавным горизонтом
│   │   ├── sky.ts / postProcessing.ts # Рэлеевско-Ми небо, 3D-облака, солнце/луна, анти-бандинг дизеринг
│   │   ├── mobs.ts / audio.ts       # Живой ИИ + Blender .glb риги / Звуковой движок 2.0 (FLAC + 3D)
│   │   └── systems/                 # 19 подсистем (inputBinding, blockInteraction, terrainMaterials V2, ultraModels...)
│   ├── services/                    # Облачные сохранения, санитайзеры, Google-интеграции
│   └── db/                          # Схема PostgreSQL + Drizzle ORM
├── scripts/                         # bench.ts (бенчмарк движка) и check-project.ts (6-этапный quality gate)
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

### Основные команды
```bash
npm run check:all   # Полный quality gate: типы, 212 тестов, правила Firestore, бенчмарк, сборка, бюджеты, PWA и сверка версий
npm run check       # Проверка: TypeScript, правила Firestore, все unit/HTTP/WS тесты и сборка
npm test            # Запуск всех 212 модульных и интеграционных тестов (node:test через tsx)
npm run bench       # Бенчмарк генерации миров, Greedy Mesher + 3D BFS-освещения и миникарты
npm run typecheck   # Проверка типов TypeScript (tsc --noEmit)
npm run lint:rules  # Аудит правил безопасности firestore.rules (ESLint)
npm run build       # Продакшен-сборка клиентского бандла (Vite 8 / Rolldown)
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
