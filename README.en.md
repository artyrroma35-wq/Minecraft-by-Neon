<div align="center">

# Minecraft by Neon

**Full-featured 3D Minecraft voxel sandbox in the browser built with Three.js WebGPU/WebGL2 TSL, React 19, TypeScript & Web Workers**

[🇷🇺 Русский](README.md) · **🇬🇧 English**

[![Version](https://img.shields.io/badge/Version-v3.2.0-0ea5e9.svg)](CHANGELOG.md)
[![CI](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/ci.yml)
[![CodeQL](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/artyrroma35-wq/Minecraft-by-Neon/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6.svg)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-WebGPU%20%2F%20WebGL2-111827.svg)](https://threejs.org/)
[![React](https://img.shields.io/badge/React-19-0ea5e9.svg)](https://react.dev/)
![Rust](https://img.shields.io/badge/Rust-is%20coming-dea584.svg)

**[Play Live Demo](https://minecraft-by-neon.ai.studio)** · **[Architecture & Diagrams](docs/ARCHITECTURE.md)** · **[Module Contracts](docs/CONTRACTS.md)** · **[Developer Guide](docs/DEVELOPMENT.md)** · **[Changelog](CHANGELOG.md)** · **[Contributing](CONTRIBUTING.md)**

</div>

---

An authentic, serious Minecraft Java Edition clone in the browser featuring **Vibrant Visuals (V2)** on **Three.js WebGPU / WebGL2 TSL** with **linear-calibrated Rayleigh/Mie sky, Beer-Lambert + Fresnel + Snell's Window water optics, 3-channel RGB colored block lighting**, **4K PBR + POM** textures, **26 articulated cubic Blender `.glb` models**, **Sound Engine 2.0** (44 lossless FLAC tracks, 3D HRTF spatial audio, cave reverb & underwater filtering), true **4-neighbor Smooth Lighting** with anisotropy-free AO diagonal flipping, **authentic block physics**, **upgraded Mob AI**, three playable dimensions (**Overworld**, **The Nether** with Soul Sand Valley, **The End** with the Ender Dragon), **5 World Generation Presets**, up to **32-chunk Distant Horizons LOD**, multi-threaded **Web Worker** Greedy Meshing, **30 slash commands**, offline PWA, WebSocket multiplayer, PostgreSQL, and Google Maps Geo-Worlds.

> [!NOTE]
> **🦀 Rust is coming.** A next-generation **Rust + WebAssembly (`simd128`)** voxel acceleration core is in the works for dramatically faster 3D RGB lighting, Greedy Meshing, and world generation. The TypeScript edition remains the default.
>
> **🙏 Thank you for your patience — open update v3.2.0 is live!** While the Rust engine is being built, we shipped **v3.2.0** as a thank-you and apology for the wait: ultra-optimized TypeScript hot paths (**1.60× faster chunk meshing** — `225.6 → 141.2 ms` cold start and **`5.81 ms/chunk` / `172 chunks/s`** steady-state worker throughput, **+11.8%** faster Overworld generation), heavy monoliths (`chunkMesherCore`, `world`, `MinecraftEngine`) cleanly split into focused systems, and full workspace hygiene. See [CHANGELOG.md](CHANGELOG.md).

---

## Screenshots

### Title Screen & Live 3D Panorama (v3.2.0)
![Minecraft by Neon Title Screen](docs/screenshots/title-screen.png)

### Overworld — Vibrant Visuals, 4K PBR, Water Optics & Blender `.glb` Mobs
![Overworld Vibrant Visuals & Smooth Lighting](docs/screenshots/overworld-vibrant.png)

### Golden Sunset — Rayleigh/Mie Scattering, 3D Clouds & Fresnel Water Reflections
![Vibrant Visuals Sunset & Water Reflections](docs/screenshots/overworld-sunset.png)

### Interactive World Map, Click-to-Pin & Live Waypoint Navigation
![Interactive World Map](docs/screenshots/world-map.png)

---

## Key Features

### Vibrant Visuals Rendering (V2), RGB Colored Lighting & Sound Engine 2.0
- **WebGPU / WebGL2 TSL Vibrant Visuals (`terrainMaterials.ts`, `sky.ts`, `graphicsMath.ts`)**: Linear-RGB calibrated Rayleigh + Henyey-Greenstein Mie sky dome with 8-bit anti-banding dithering (day, golden sunset, starry midnight, storm rain, snowfall, arid Dry Rain, and Soul Sand Valley cyan fog), directional-lit 3D blocky clouds, square Sun + corona, cratered pixel Moon; **4K PBR + POM**, Snow SSS, Beer-Lambert depth absorption, exact Schlick Fresnel (`F0 = 0.02`), underwater **Snell's Window (`48.6°`)**, sun-projected underwater caustics, and dual Sun/Moon water glints.
- **3-Channel RGB Colored Block Lighting + 4-Neighbor Smooth Lighting (`lighting.ts`, `chunkMesherCore.ts`, `Web Workers`)**: Zero-GC 3D RGB BFS propagation (amber torches/lava, oceanic cyan sea lanterns/beacons/sculk, violet portals/amethyst, crimson redstone) with smooth 4-corner RGB interpolation and anisotropy-free diagonal flipping (`shouldFlipQuadDiagonal`), running in a zero-Three.js worker pool (**~90 KB** worker bundle, **~22 KB** gzip) with zero-copy `Transferable ArrayBuffers`.
- **26 Articulated Blender `.glb` Voxel Models (`ultraModels.ts`, `mobs.ts`)**: Cubic Minecraft-authentic `.glb` models with independent skeletal limb and head animation.
- **Sound Engine 2.0 (Lossless FLAC + 3D Acoustics)**: 44 lossless `.flac` tracks, authentic UI/advancement audio, 3D spatial attenuation, stereo/HRTF panning, cave reverb, and underwater low-pass filtering.
- **Distant Horizons (Up to 32 Chunks)**: Multi-ring distant LOD terrain (`distantHorizons.ts`) with sky-matched Mie atmospheric blending and an `AdaptivePerformanceController` targeting smooth 60 FPS.
- **Strict Bundle Discipline & Offline-Ready PWA**: Vite 8 / Rolldown code splitting keeps `vendor-firebase`, `vendor-maps`, multiplayer, and all modals strictly lazy-loaded on demand, while `public/sw.js` (`v3.2.0`) caches static assets for offline play.

### Gameplay, Physics, Mob AI & Full-Stack
- **Authentic Minecraft Block Physics (`physics.ts`)**: Low-friction Ice gliding, Soul Sand slowdown, Cobweb snare & MLG fall negation, Hay Bale (`-80%`) and Bed (`-50%` + bounce) fall cushioning, sprint-jump forward impulse, pitch-directed underwater sprint-swimming, and smooth exact slab/stair step-up.
- **Living Mob AI (`mobAi.ts`, `mobs.ts`)**: Cliff-drop and lava hazard avoidance, passive mob hurt panic-fleeing, herd/pack soft separation, directional ranged strafing reversals, and vertical eye-contact head tracking.
- **Camera & Viewmodel Polish (`gameplayPolish.ts`)**: Exponential crouch & slab step-up eye glide, directional Minecraft Java damage tilt, weighted viewmodel turn inertia sway, and critically damped landing springs.
- **3 Dimensions & 5 World Presets**: Overworld, The Nether, and The End (Ender Dragon boss fight); **Default**, **Amplified**, **Superflat**, **Skyblock**, and **Neo Archipelago**.
- **Deep Survival Mechanics**: Crafting, smelting, anvil, enchanting, smithing (Netherite), beacon pyramids, redstone & sculk sensors, rails, minecarts, boats, rideable horses, campfires, jukebox discs, farming, fishing, villager trading, pillager raids, 4-tier `/difficulty`, and `/gamerule`.
- **Builder Toolkit & WorldEdit-Lite (`MMB / X`, `/build`, `/fill`, `/sphere`, `/pyramid`, `/kit`, `/undo`, `Ctrl+Z`)**: Smart Pick Block, **10 oriented 3D blueprints**, 20-step undo history, Command Palette (`K` / `Ctrl+K`, 40 actions), Photo Mode (`F4`), Mastery Journal (`J`), World Map (`M`) with live compass waypoint tracking, and WAILA block inspector.
- **Multiplayer & Cloud Persistence**: Express + WebSocket (`/ws`) rooms with 30s ping/pong heartbeat & graceful shutdown, PostgreSQL + Drizzle ORM cloud saves, Google Workspace integrations, strict default-deny `firestore.rules`, rate limiting, and hardened security headers.

---

## Controls

| Action | Keys |
| --- | --- |
| Move | `W` `A` `S` `D` |
| Sprint / Fast Swim | `2×W` or `Ctrl` |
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
| Mastery Journal (8 Challenges, 5 Ranks) | `J` |
| Command Palette (40 Actions) | `K` or `Ctrl+K` |
| Photo Mode (Sun, Weather, FOV, LUTs, Shaders) | `F4` |
| Cinematic Mode (Hide HUD) | `F1` |
| Instant PNG Screenshot | `F2` |
| Debug Overlay v3.2.0 (FPS, sparkline, chunks, workers, WebGPU/WebGL2) | `F3` |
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
| `/grade <neo\|golden\|nordic\|retro>` | Switch live color grading LUT |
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
npm run check:all   # Full quality gate: TypeScript, 212 tests, Firestore rules, benchmark, build, bundle budgets, PWA/SEO & version/command parity
npm run check       # CI gate: TypeScript, Firestore rules, all unit & HTTP/WS tests, production build
npm test            # Run all 212 unit & live HTTP/WebSocket integration tests (node:test via tsx)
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
