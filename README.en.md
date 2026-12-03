# Minecraft by Neon — vNeon 5.0 Remake (v5.0.0)

A complete **ground-up remake** of the browser 3D Voxel Sandbox & Action-RPG built from scratch with **Three.js, React 19, TypeScript, Web Workers, custom GLSL shaders, and WebSocket co-op rooms**.

> Russian README: [README.md](./README.md) · Release history: [CHANGELOG.md](./CHANGELOG.md)

## Highlights of vNeon 5.0

- **Brand-New 3D PBR Voxel Engine**: Procedural 32×32 PBR texture atlas (Albedo, Bump, Emissive), **4-corner Smooth Ambient Occlusion**, **3D BFS sky + block lighting**, custom animated water shader, `RoomEnvironment` PMREM reflections, ACES Filmic tone mapping, and zero-copy Web Worker chunk meshing.
- **5 World Archetypes & Iconic Spawn Vista**: *Aether Archipelago*, *Crystal Canyons*, *Alpine Peaks*, *Sky Citadels*, and *Architect Flat* — anchored by the Observatory Plaza `(0, 0)` and a soaring 24-block glowing **Aether Crystal Spire** `(0, -24)` with a vertical energy beacon.
- **4 RPG Hero Classes (`J` / `/class`)**: *Vanguard*, *Architect*, *Storm Striker*, and *Explorer* with real reach, speed, combat, mining, and energy modifiers.
- **4-Skill Action-RPG Combat**: **Dash `[V]`**, **Phase Blink `[C]`**, **Seismic Shockwave `[X]`**, and **vNeon Overdrive `[R]`** with pooled `InstancedMesh` VFX, GLSL shockwave/halo shaders, air crits, combo streaks, and hitstop feedback.
- **Living World Events & Composite 3D Mobs**: 4 world events (*Meteor Shower*, *Blood Moon*, *Aether Aurora*, *Golden Harvest*), multi-part articulated mobs (`slime`, `archer`, `golem`, `sheep`), and the orbiting **Aether Warden** boss (`/summon boss`).
- **Crafting, Architect Blueprints & Interactive Map**: 36-slot inventory with 1-click backpack sort and **27 crafting recipes**, **8 monumental 3D blueprints** (`/build`) + WorldEdit (`/fill`, `/sphere`, `/ring`, 20-step `/undo`), live Canvas minimap + clickable fast-travel **World Map (`M`)**, and WebSocket multiplayer rooms (`/ws`).

## Slash Commands (20)

- `/help` — list all 20 slash commands
- `/gamemode <survival|creative>` — switch game mode
- `/time <dawn|day|sunset|night>` — set time of day
- `/weather <clear|rain|snow|storm>` — set world weather
- `/class <vanguard|architect|striker|explorer>` — switch RPG hero class
- `/event <meteor_shower|blood_moon|aether_aurora|golden_harvest|clear>` — trigger or clear a living world event
- `/overdrive` — activate vNeon Overdrive immediately
- `/build <spire|citadel|temple|observatory|tower|bridge|house|arena>` — build a 3D blueprint in front of the player
- `/fill <block|air> [radius]` — fill a platform beneath the player
- `/sphere <block> [radius] [hollow]` — generate a solid or hollow sphere
- `/ring <block> [radius] [height]` — build a cylindrical ring wall
- `/undo` — revert the previous build edit (up to 20 steps)
- `/give <item> [count]` — grant a block, weapon, or tool
- `/summon <slime|archer|golem|boss|sheep>` — summon a 3D creature or boss
- `/tp <x> <y> <z>` — teleport to coordinates
- `/spawn` — return to the starting Observatory Plaza
- `/heal` — restore health, hunger, and energy
- `/xp <levels>` — grant XP levels
- `/seed` — display the current world seed and archetype
- `/clear` — clear chat history

## Local Development & Quality Gate

```bash
npm install
npm run dev        # Starts Express + Vite + WebSocket server on http://localhost:3000
npm run check:all  # Runs all 6 CI stages (tsc, tests, rules lint, bench, build, budgets & parity)
```
