# Minecraft by Neon — 3D Воксельная Песочница в Браузере

[![CI](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/ci.yml/badge.svg)](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5%2F7-3178c6.svg)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL2-111827.svg)](https://threejs.org/)
[![React](https://img.shields.io/badge/React-19-0ea5e9.svg)](https://react.dev/)

Полноценная 3D-песочница в стиле Minecraft на **Three.js + React + TypeScript + Express/WebSocket**: три измерения, процедурный Faithful-32+ LabPBR-атлас, шейдеры уровня **Vibrant Visuals (Шейдеры+)**, дальняя прорисовка до **32 чанков (Distant Horizons)**, многопоточный мешер в **Web Workers**, кооперативный мультиплеер и облачные сохранения.

> **Живое демо:** [https://minecraft-by-neon.ai.studio](https://minecraft-by-neon.ai.studio)

---

## Скриншоты

### Главное меню и живая 3D-панорама
![Главное меню Minecraft by Neon](docs/screenshots/title-screen.png)

### Обычный мир — графика «Ультра», Шейдеры+ (Vibrant Visuals) и 32 чанка
![Обычный мир с Шейдерами+ и дальней прорисовкой](docs/screenshots/overworld-vibrant.png)

---

## Ключевые возможности

### Рендер и производительность
- **Многопоточный мешер чанков (`Web Workers`)**: жадное объединение граней (Greedy Meshing) и 3D BFS-освещение выполняются вне главного потока с zero-copy передачей `ArrayBuffer` (Transferables) и generation-fencing при смене миров и измерений.
- **Шейдеры+ (Vibrant Visuals)**: процедурные LabPBR-карты (`normal`, `roughness`, `metalness`, `emissive`), отражения на воде, подводная каустика, объёмные солнечные лучи (god rays), bloom и динамическая атмосфера.
- **Дальняя прорисовка до 32 чанков**: многоуровневые LOD-кольца в духе Distant Horizons (`distantHorizons.ts`) и адаптивный контроллер бюджета кадра (`AdaptivePerformanceController`) с профилями графики от **Ультра Лайт** до **Ультра**.
- **Оптимизированный бандл**: разделение чанков (Vite 8 / Rolldown), ленивая загрузка Firebase Auth, мультиплеера и Google-интеграций только по запросу.

### Геймплей и мир
- **3 измерения**: Обычный мир с биомами, пещерами и океанами, **Незер** (портал из обсидиана) и **Край** с Эндер-драконом.
- **Глубокие механики**: крафт, печи, наковальня, стол зачарований, кузнечный стол (незерит), маяки с пирамидами и аурами, редстоун, рельсы и вагонетки, фермерство, рыбалка, торговля с жителями, динамическая погода и мобы.
- **Гео-мир по реальным координатам**: генерация воксельного рельефа и ориентиров по координатам через Google Maps (`geoWorld.ts`).
- **Мультиплеер и облако**: комнаты кооператива по WebSocket (`/ws`, `/api/rooms`), облачные сохранения на PostgreSQL + Drizzle ORM, резервное копирование миров и скриншотов.

---

## Управление

| Действие | Клавиши |
| --- | --- |
| Передвижение | `W` `A` `S` `D` |
| Бег (спринт) | `2×W` или `Ctrl` |
| Прыжок / Всплытие / Полёт (Творчество) | `Space` (`2×Space` — полёт) |
| Приседание / Спуск | `Shift` |
| Ломать блок / Атаковать | `ЛКМ` |
| Ставить блок / Взаимодействовать | `ПКМ` |
| Выбор слота хотбара | `1`–`9` или колесо мыши |
| Поменять руки (левая/правая) | `F` |
| Выбросить предмет | `Q` |
| Инвентарь и крафт | `E` |
| Карта мира | `M` |
| Чат и команды (`/help`, `/time`, `/gamemode`, `/tp`) | `T` или `/` |
| Камера (1-е / 3-е лицо) | `F5` |
| Приближение (Зум) | `Z` или `C` |
| Переключить звук | `N` |
| Пауза и настройки графики | `Esc` |

Также поддерживается сенсорное управление для мобильных устройств.

---

## Архитектура проекта

```text
├── server.ts                        # Express + WebSocket сервер, API комнат и облачных сейвов
├── firestore.rules                  # Строгие правила безопасности Firestore (default-deny)
├── src/
│   ├── App.tsx                      # React UI, ленивая загрузка модалок и Firebase Auth
│   ├── components/                  # HUD, инвентарь, карта, чаты, мультиплеер, модалки
│   ├── game/                        # Чистая игровая логика (без зависимости от Three.js)
│   │   ├── chunkMesherCore.ts       # Greedy Meshing + буферы геометрии для Web Worker
│   │   ├── lighting.ts              # 3D BFS-освещение (небесное + блочное)
│   │   ├── world.ts / blocks.ts     # Генератор мира, биомы, структуры, каталог блоков
│   │   └── ...                      # Крафт, редстоун, рельсы, маяки, зачарования, гео-мир
│   ├── engine/                      # 3D-движок на Three.js
│   │   ├── MinecraftEngine.ts       # Координатор сцены, ввода, физики и цикла кадра
│   │   ├── chunkWorker.ts           # Выделенный ES-модуль Web Worker (без Three.js)
│   │   ├── ChunkWorkerManager.ts    # Пул воркеров, Transferables и generation-fencing
│   │   ├── mesher.ts                # Гидрация буферов из воркера в THREE.BufferGeometry
│   │   ├── distantHorizons.ts       # Дальние LOD-кольца до 32 чанков
│   │   ├── postProcessing.ts        # God rays, bloom, подводные эффекты
│   │   └── systems/                 # Выделенные подсистемы движка
│   │       ├── terrainMaterials.ts  # LabPBR + Шейдеры+ материалы рельефа и воды
│   │       ├── dropSystem.ts        # 3D-дропы, слияние стаков, физика и магнит подбора
│   │       ├── mapSampler.ts        # Кэшируемый сэмплер миникарты и карты мира
│   │       ├── beaconSystem.ts      # 3D-лучи маяков и расчёт аур
│   │       ├── geoMarkers.ts        # 3D-указатели и маяки Google Maps мест
│   │       └── savePersistence.ts   # Сериализация и локальное хранение миров
│   ├── services/                    # Облачные сохранения, санитайзеры, Google-интеграции
│   └── db/                          # Схема PostgreSQL + Drizzle ORM
└── docs/screenshots/                # Скриншоты игры для документации
```

---

## Локальный запуск и разработка

### Требования
- Node.js 20+
- npm

### Установка и запуск
```bash
npm install
npm run dev
```
После запуска приложение доступно на `http://localhost:3000`.

### Скрипты
```bash
npm run check       # Полная проверка: типы, правила Firestore, все тесты и сборка
npm test            # Запуск всех модульных тестов (node:test через tsx)
npm run lint        # Проверка типов TypeScript (tsc --noEmit)
npm run lint:rules  # Аудит правил безопасности firestore.rules (ESLint)
npm run build       # Продакшен-сборка клиентского бандла (Vite)
npm start           # Запуск продакшен-сервера (Express + WebSocket)
```

### Переменные окружения
Список поддерживаемых переменных окружения (Cloud SQL, Google Maps API, OAuth) находится в `.env.example`. Для базового одиночного режима и локальной разработки внешние ключи не обязательны.

---

## Участие в разработке, безопасность и лицензия

- **Вклад в проект:** см. [CONTRIBUTING.md](CONTRIBUTING.md)
- **Безопасность:** политика и чек-лист продакшен-защиты описаны в [SECURITY.md](SECURITY.md)
- **Лицензия:** распространяется под лицензией [MIT](LICENSE)
