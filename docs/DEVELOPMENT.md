# Руководство разработчика (Development Guide)

Пошаговая инструкция по локальной разработке, тестированию, профилированию и развёртыванию **Minecraft by Neon**.

---

## 1. Быстрый старт (локальная разработка)

Требуется **Node.js >= 22.6** (Node 22 LTS).

```bash
npm install
npm run dev
```

Сервер Express + Vite + WebSocket (`/ws`) запустится на `http://localhost:3000`.
Для одиночной игры внешние API-ключи и базы данных не требуются.

---

## 2. Полный стек через Docker Compose (App + PostgreSQL 16)

Для локального тестирования облачных сохранений, путевых точек и продакшен-сборки одной командой:

```bash
docker compose up --build
```

Контейнер `postgres` автоматически пройдёт `pg_isready` healthcheck, а приложение поднимется на `http://localhost:3000`.
Проверка состояния сервера:

```bash
curl http://localhost:3000/api/health
# {"ok":true,"rooms":0,"activePlayers":0,"uptimeSec":12}
```

---

## 3. Тестирование и контроль качества

Проект использует встроенный раннер `node:test` через `tsx`:

```bash
# Полный 6-этапный quality gate (как в GitHub Actions CI)
npm run check:all

# Базовая сборка + проверки без бенчмарка
npm run check

# Отдельные проверки
npm run typecheck    # Проверка типов TypeScript (tsc --noEmit)
npm run lint:rules   # Аудит правил безопасности firestore.rules
npm test             # Все модульные и E2E HTTP/WS тесты (254 теста)
npm run bench        # Бенчмарк генерации миров, мешера и миникарты
npm run build        # Продакшен-сборка Vite 8 / Rolldown
```

Запуск одного конкретного тест-файла:

```bash
npx tsx --test src/game/dungeons.test.ts
npx tsx --test src/game/brewing.test.ts
npx tsx --test src/game/witherBoss.test.ts
npx tsx --test src/game/quests.test.ts
npx tsx --test src/engine/systems/chunkStreamingHelpers.test.ts
npx tsx --test src/game/mesherOptimization.test.ts
```

---

## 4. Как расширять движок правильно

### Чистая игровая логика (`src/game/`)
- Модули в `src/game/` **не должны импортировать `three` или DOM API**.
- Это позволяет переиспользовать их напрямую в Web Workers (`chunkWorker.ts`), на Express-сервере (`server.ts`) и тестировать за миллисекунды в `node:test`.

### Подсистемы 3D-движка (`src/engine/systems/`)
- Новые механики (сущности, эффекты, физика, рендер-проходы) выносите в отдельный класс в `src/engine/systems/<name>System.ts`, передавая зависимости через компактный интерфейс контекста (`UpdateContext`).
- Не раздувайте `MinecraftEngine.ts` — он выступает тонким координатором сцены, ввода и цикла кадра.
- Для каждой новой подсистемы добавляйте unit-тест в `src/engine/systems/*.test.ts`.

### Бюджеты бандла и Web Workers (контролируются CI)
- `chunkWorker-*.js` **должен оставаться <= 180 КБ** (без импорта `three`).
- `index-*.js` **должен оставаться <= 680 КБ** (новые модалки подключаются через `React.lazy`).
- `vendor-firebase` и `vendor-maps` загружаются **только лениво** по действию пользователя и не должны попадать в `<link rel="modulepreload">` внутри `dist/index.html`.
- `public/` не должен содержать временных скриншотов, `.env` или ключей.

---

## 5. Профилирование рендера и Web Workers

В режиме работы игры доступна диагностическая точка в DevTools-консоли браузера:

```js
window.__BLOCKCRAFT_PERF__.getStats()
```

Возвращает:
- `fps`, `avgFrameMs`, `drawCalls`, `triangles`
- `nearChunks`, `lodRings`, `lodDrawCalls`, `lodTriangles`
- `workerPoolSize`, `workerPending`, `workerQueued`
- `renderDistance`, `graphicsQuality`, `shaderMode`, `pixelRatio`
