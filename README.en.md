<div align="center">

# Minecraft by Neon

**Full-featured 3D voxel sandbox in the browser built with Three.js, React 19, TypeScript & Web Workers**

[🇷🇺 Русский](README.md) · **🇬🇧 English**

[![Version](https://img.shields.io/badge/Version-v2.1.0-0ea5e9.svg)](CHANGELOG.md)
[![CI](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/ci.yml)
[![CodeQL](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6.svg)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL2-111827.svg)](https://threejs.org/)
[![React](https://img.shields.io/badge/React-19-0ea5e9.svg)](https://react.dev/)

**[Play Live Demo](https://minecraft-by-neon.ai.studio)** · **[Architecture & Diagrams](docs/ARCHITECTURE.md)** · **[Module Contracts](docs/CONTRACTS.md)** · **[Developer Guide](docs/DEVELOPMENT.md)** · **[Changelog](CHANGELOG.md)** · **[Contributing](CONTRIBUTING.md)**

</div>

---

Three playable dimensions (**Overworld**, **The Nether**, and **The End** with the Ender Dragon boss fight), **5 World Generation Presets** (**Default / Amplified / Superflat / Skyblock / Neo Archipelago**), **Neo 2.0 Shaders** (Northern Lights Aurora, zero-GC night shooting stars, **4 live Color Grading LUTs** `/grade`, and multi-color dynamic handheld lighting in both hands), **Neo Mastery Journal (`J`, 8 live challenges + 5 ranks)**, melee combo streaks & aerial crits, **Command Palette Neo (`K` / `Ctrl+K`, 40 actions)**, **Neo Photo Studio (`F4`)**, WorldEdit-lite (**`/fill`**, **`/sphere`**, **`/pyramid`**, **10 instant 3D blueprints `/build`** including Neo Pagoda & Observatory + **`/undo` / `Ctrl+Z`**), **30 slash commands**, procedural **32×32 Faithful Minecraft** LabPBR texture atlas, up to **32-chunk Distant Horizons LOD**, multi-threaded **Web Worker** Greedy Meshing, offline PWA, WebSocket multiplayer, PostgreSQL, and Google Maps Geo-Worlds.

---

## Screenshots

### Title Screen & Live 3D Panorama
![Minecraft by Neon Title Screen](docs/screenshots/title-screen.png)

### Overworld — Ultra Graphics, Shaders+ (Vibrant Visuals) & 32-Chunk Horizon
![Overworld Vibrant Visuals & Distant Horizons](docs/screenshots/overworld-vibrant.png)

### Interactive World Map, Click-to-Pin & Live Waypoint Navigation
![Interactive World Map](docs/screenshots/world-map.png)

---

## Key Features

### Rendering & Performance
- **Multi-Threaded Chunk Mesher (`Web Workers`)**: Seam-free Greedy Meshing (`aTileRect` + mip-aware inset) and 3D BFS skylight/blocklight propagation run in a dedicated worker pool with **zero Three.js** (**~87 KB** worker bundle, **20.6 KB** gzip), zero-copy `Transferable ArrayBuffers`, player-distance prioritization, worker error recovery, and generation fencing.
- **32×32 Faithful Minecraft Atlas & Shaders+ (Vibrant Visuals)**: Procedural LabPBR maps (`normal`, `roughness`, `metalness`, `emissive`), planar water reflections, underwater caustics, volumetric god rays, bloom, and dynamic biome atmosphere.
- **Distant Horizons (Up to 32 Chunks)**: Multi-ring distant LOD terrain (`distantHorizons.ts`) paired with an `AdaptivePerformanceController` that dynamically balances frame budgets for smooth 60 FPS gameplay.
- **Strict Bundle Discipline & Offline-Ready PWA**: Vite 8 / Rolldown code splitting (`game-textures`, `game-worldgen`, `game-entities`, `game-catalog`) keeps `vendor-firebase`, `vendor-maps`, multiplayer, and all modals strictly lazy-loaded on demand (enforced by automated CI bundle budgets), while `public/sw.js` caches static assets for offline play.

### Gameplay & Full-Stack
- **3 Dimensions**: Overworld with biomes, caves, oceans, and villages; **The Nether** via obsidian portals; **The End** with obsidian pillars, End Crystals, Ender Dragon boss AI, and return portal + Elytra rewards.
- **Deep Sandbox Mechanics**: Crafting table, furnace, anvil, enchanting table, smithing table (Netherite), beacon pyramids & auras, redstone circuits & sculk sensors, rails, minecarts, boats, rideable horses, campfires, jukebox music discs, farming, fishing, villager trading, pillager raids, and mobs.
- **Real-World Geo Terrain**: Generate voxel landscapes and 3D landmarks from real coordinates using Google Maps (`geoWorld.ts`).
- **Multi-World Manager & Custom Seed**: Store unlimited named world slots locally in IndexedDB (with automatic legacy save migration), enter custom seeds directly on the Title Screen, and export/import portable `.mcworld.json` archives.
- **4-Tier Difficulty & `/difficulty`**: Full **Peaceful, Easy, Normal, and Hard** support with hostile mob suppression & rapid regeneration on Peaceful, scaled combat damage & hunger drain, selectable on the Title Screen, in Pause, and via `/difficulty`.
- **World Game Rules (`/gamerule`)**: Toggle `keepInventory` (preserve inventory & XP on survival death), `doDaylightCycle`, `doWeatherCycle`, and `doMobSpawning` from chat or the Pause menu, persisted per world and surfaced in the `F3` debug overlay.
- **Compass Waypoint Navigation & World Statistics**: Click anywhere on the World Map (`M`) to drop a custom `(X, Z)` pin and track any waypoint or landmark live under the HUD compass (directional arrow, distance & elevation delta), plus a **Statistics** tab in `L` with persistent playtime/distance/jumps/deaths and a 5-tier Explorer Rank.
- **5 World Generation Presets (Updated in v2.1 Neo)**: Select directly on the Title Screen — **Default**, **Amplified** (towering cliffs & spires), **Superflat** (infinite flat building/redstone canvas), **Skyblock** (floating starter & satellite islands), and **Neo Archipelago** (emerald & volcanic islands separated by turquoise lagoons).
- **Neo 2.0 Shaders, Northern Lights Aurora, Shooting Stars, 4 Color Grading LUTs & Handheld Light**: 4 shader tiers (`Off / BSL / Vibrant / Neo 2.0`), 4 live LUT color grades (`/grade neo|golden|nordic|retro`), night-sky aurora curtains & pooled shooting stars, plus OptiFine-style multi-color dynamic handheld lighting from 13 luminous items in main hand or offhand (`F`).
- **Neo Mastery Journal (`J`), Melee Combo Streaks & Biome Discovery**: 8 live-tracked world challenges with auto XP rewards & 5 Mastery Ranks, aerial critical hits (`×1.5`) + combo streaks (`2×..99×`) with crisp hitstop, and discovery banners when entering new biomes.
- **Command Palette Neo (`K` / `Ctrl+K`, 40 Actions) & Neo Photo Studio (`F4`)**: Instant Russian/English fuzzy search across 40 actions, plus a HUD-free Photo Studio dock with live Sun Time Scrubber, weather toggles, **FOV 30°–110°** lens slider, live **4 LUT** & **4 Shader Tier** switches, and instant PNG capture.
- **Builder Toolkit & WorldEdit-Lite (`MMB / X`, `/build`, `/fill`, `/sphere`, `/pyramid`, `/kit`, `/undo`, `Ctrl+Z`)**: Smart Survival/Creative Pick Block, **10 player-oriented 3D blueprints** (`house`, `tower`, `bridge`, `portal`, `farm`, `castle`, `lighthouse`, `mansion`, `pagoda`, `observatory`), flat platforms (`/fill`), solid/hollow spheres (`/sphere`), pyramids (`/pyramid`), 4 curated item kits (`/kit`), and a 20-step undo history.
- **Status Effects `/effect`, `/xp`, `/worldinfo`, Death Recovery Pin & Live `F3` Sparkline**: Grant or clear `/effect <speed|regen|fireres|nightvision|jump|clear>` and `/xp <levels>`, respawn with a 1-click crimson death waypoint tracker on Game Over, and inspect a live 40-frame SVG frame-time sparkline in the `F3` overlay.
- **WAILA Block Inspector & Smart Inventory**: Top-center target block inspector (icon, coordinates, optimal tool indicator & break time), one-click backpack stack consolidation & sorting (preserving hotbar `1–9`), `×N` bulk quick-crafting, live item durability/stats/enchantment strip, and Controls Guide (`H`).
- **Camera, Offline-Ready PWA & 3D Spatial Audio**: Persistent **FOV (60°–110°)**, mouse sensitivity (**25%–200%**), invert-Y, auto-jump, production Service Worker (`public/sw.js`), and procedural Web Audio with stereo panning (`StereoPannerNode`).
- **Multiplayer & Cloud Persistence**: Express + WebSocket (`/ws`) cooperative rooms with 30s ping/pong heartbeat & graceful shutdown, PostgreSQL + Drizzle ORM cloud saves, Google Drive/Sheets/Maps/Gmail/Workspace integrations, strict default-deny `firestore.rules`, rate limiting, and hardened security headers.

---

## Controls

| Action | Keys |
| --- | --- |
| Move | `W` `A` `S` `D` |
| Sprint | `2×W` or `Ctrl` |
| Jump / Swim Up / Fly (Creative) | `Space` (`2×Space` toggles flight) |
| Sneak / Descend | `Shift` |
| Mine Block / Attack | `Left Click` |
| Place Block / Interact / Mount | `Right Click` |
| Pick Block from Crosshair (Survival & Creative) | `Middle Click` or `X` |
| Undo Last `/build` Structure | `Ctrl+Z` (`Cmd+Z`) |
| Hotbar Slot | `1`–`9` or Mouse Wheel |
| Swap Offhand | `F` |
| Drop Item | `Q` |
| Inventory & Crafting | `E` |
| World Map, Click-to-Pin & Compass Waypoint Tracking | `M` |
| Advancements Journal (29 Goals) & World Statistics | `L` |
| Controls & Commands Quick Guide | `H` |
| Chat & Commands (`Tab` autocomplete, `↑`/`↓` history) | `T` or `/` |
| Neo Mastery Journal (8 Challenges, 5 Ranks) | `J` |
| Command Palette Neo v2.1 (40 Actions) | `K` or `Ctrl+K` |
| Neo Photo Studio (Sun, Weather, FOV, 4 LUTs, 4 Shaders) | `F4` |
| Cinematic Mode (Hide HUD) | `F1` |
| Instant PNG Screenshot | `F2` |
| Debug Overlay v2.1.0 Neo (FPS, sparkline, chunks, workers, LUT, preset) | `F3` |
| Camera (1st / 3rd Person) | `F5` |
| Zoom | `Z` or `C` |
| Mute Audio | `N` |
| Pause, Difficulty, Game Rules & Graphics Settings | `Esc` |

Full mobile touch controls are also built in.

---

## Slash Commands (`/`)

Press `T` or `/` to open chat with `Tab` autocomplete, live hints, and `↑`/`↓` command history:

| Command | Description |
| --- | --- |
| `/help` | List all available commands |
| `/gamerule <rule> [true\|false]` | Toggle `keepInventory`, `doDaylightCycle`, `doWeatherCycle`, or `doMobSpawning` |
| `/difficulty <peaceful\|easy\|normal\|hard>` | Change world difficulty |
| `/gamemode <survival\|creative>` | Switch game mode |
| `/time <dawn\|day\|sunset\|night>` · `/day` · `/night` | Set time of day |
| `/weather <clear\|rain\|snow>` | Set world weather |
| `/tp <x> <y> <z>` · `/spawn` | Teleport to coordinates or return to spawn |
| `/give <item> [count]` | Give a block or item |
| `/summon <mob>` · `/raid` | Spawn a mob or start a pillager raid |
| `/dim <overworld\|nether\|end>` | Switch dimension |
| `/waypoint <name>` · `/locate` | Save a waypoint or locate nearest structures |
| `/build <house\|tower\|bridge\|portal\|farm\|castle\|lighthouse\|mansion\|pagoda\|observatory>` | Instantly construct one of 10 oriented 3D blueprints in front of the player |
| `/fill <block\|air> [radius]` | Lay a flat platform under your feet or clear a walking corridor (`air`) |
| `/sphere <block> [radius] [hollow]` | Sculpt a solid or hollow voxel sphere/dome (e.g. `/sphere glass 5 hollow`) |
| `/pyramid <block> [radius] [hollow]` | Build a solid or hollow stepped voxel pyramid (e.g. `/pyramid sandstone 7`) |
| `/shader <off\|standard\|vibrant\|neo>` | Switch shader tier (`off`, `standard`, `vibrant`, `neo`) |
| `/grade <neo\|golden\|nordic\|retro>` | Switch live color grading LUT (`Neo Cinema`, `Golden Hour`, `Nordic`, `Alpha`) |
| `/undo` | Revert the last `/build`, `/fill`, `/sphere`, or `/pyramid` batch (also `Ctrl+Z`, 20 steps) |
| `/kit <miner\|builder\|knight\|redstone>` | Equip a curated item kit (Miner, Builder, Knight, or Redstone Engineer) |
| `/worldinfo` | Print a live world summary (seed, world preset, dimension, difficulty, undo depth) |
| `/effect <speed\|regen\|fireres\|nightvision\|jump\|clear> [sec]` | Apply or clear status effects (Night Vision, Jump Boost, Speed, etc.) |
| `/xp <levels>` | Grant experience levels to the player |
| `/heal` · `/seed` · `/clear` | Restore health/hunger, show world seed, or clear chat |

---

## Quick Start & Self-Hosting

### Local Development (Node.js >= 20)
```bash
npm install
npm run dev
```
Open `http://localhost:3000`. No external API keys or database are required for local single-player gameplay.

### Full Stack via Docker Compose (App + PostgreSQL 16)
```bash
docker compose up --build
```

### Verification & Benchmarks
```bash
npm run check:all   # Full quality gate: TypeScript, 190+ tests, Firestore rules, benchmark, build, bundle budgets, PWA/SEO & version/command parity
npm run check       # CI gate: TypeScript, Firestore rules, all unit & HTTP/WS tests, production build
npm test            # Run all 190+ unit & live HTTP/WebSocket integration tests (node:test via tsx)
npm run bench       # Run deterministic Voxel World, Greedy Mesher & Minimap throughput benchmarks
npm run typecheck   # TypeScript type checking (tsc --noEmit)
npm run lint:rules  # Firestore security rules audit (ESLint)
npm run build       # Production Vite 8 / Rolldown bundle build
```

---

## Documentation, Security & License

- **Architecture & Mermaid Diagrams:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Module Contracts & Boundaries:** [docs/CONTRACTS.md](docs/CONTRACTS.md)
- **Developer Guide:** [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- **Changelog:** [CHANGELOG.md](CHANGELOG.md)
- **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md)
- **Code of Conduct:** [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- **Security Policy:** [SECURITY.md](SECURITY.md)
- **License:** [MIT](LICENSE)
