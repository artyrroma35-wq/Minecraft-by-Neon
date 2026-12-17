#![forbid(unsafe_code)]

use std::hint::black_box;
use std::time::Instant;

use mc_audio_core::acoustics::{IrPreset, generate_true_stereo_ir};
use mc_math::chunk_streaming::for_each_concentric_circular_chunk;
use mc_math::distant_horizons::{
    LodBiome, LodBuildOptions, LodRingSpec, LodTerrainSampler, build_lod_ring_buffers,
};
use mc_math::noise::SeededNoise;
use mc_math::raycast::{VoxelHit, raycast_voxel_bounded_into};
use mc_math::waypoint_nav::DimensionId;
use mc_telemetry::perf_optimizer::SpatialHashGrid2D;

struct BenchSampler {
    noise: SeededNoise,
}

impl LodTerrainSampler for BenchSampler {
    fn dimension(&self) -> DimensionId {
        DimensionId::Overworld
    }

    fn biome_at(&self, x: i32, z: i32) -> LodBiome {
        let t = self.noise.noise_2d(f64::from(x) * 0.002, f64::from(z) * 0.002);
        if t < -0.25 {
            LodBiome::SnowyPeaks
        } else if t < 0.0 {
            LodBiome::Taiga
        } else if t < 0.25 {
            LodBiome::Plains
        } else {
            LodBiome::Desert
        }
    }

    fn surface_height_at(&self, x: i32, z: i32, _known_biome: Option<LodBiome>) -> i32 {
        let h = self
            .noise
            .fbm_2d(f64::from(x) * 0.008, f64::from(z) * 0.008, 4, 2.0, 0.5);
        (24.0 + h * 18.0).round() as i32
    }
}

fn bench<F: FnMut() -> f64>(label: &str, warmup: usize, iters: usize, mut f: F) {
    let mut sink = 0.0f64;
    for _ in 0..warmup {
        sink += black_box(f());
    }
    let start = Instant::now();
    for _ in 0..iters {
        sink += black_box(f());
    }
    let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;
    let avg_ms = elapsed_ms / (iters as f64);
    println!(
        "{label:<44} | avg: {avg_ms:8.3} ms | total({iters}): {elapsed_ms:8.2} ms | sink={sink:.2}"
    );
}

fn main() {
    let noise = SeededNoise::from_seed_str("canary-bench-2026");

    bench("1. FBM 2D (4 octaves x 1,000,000 samples)", 1, 5, || {
        let mut acc = 0.0f64;
        for i in 0..1_000_000i32 {
            let x = f64::from(i & 1023) * 0.013;
            let y = f64::from(i >> 10) * 0.013;
            acc += noise.fbm_2d(x, y, 4, 2.0, 0.5);
        }
        acc
    });

    bench("2. Noise 3D (1,000,000 cave samples)", 1, 5, || {
        let mut acc = 0.0f64;
        for i in 0..1_000_000i32 {
            let x = f64::from(i & 127) * 0.04;
            let y = f64::from((i >> 7) & 63) * 0.04;
            let z = f64::from(i >> 13) * 0.04;
            acc += noise.noise_3d(x, y, z);
        }
        acc
    });

    bench("3. 3D DDA Raycast (200,000 rays x 64m)", 1, 5, || {
        let mut hits = 0usize;
        let mut out = VoxelHit::default();
        for i in 0..200_000i32 {
            let angle = black_box(f64::from(i) * 0.001_37);
            let dir = black_box([angle.cos(), -0.18, angle.sin()]);
            let origin = black_box([0.5, 32.5, 0.5]);
            if raycast_voxel_bounded_into(
                &mut out,
                origin,
                dir,
                64.0,
                |x, y, z| {
                    if y <= 18 || ((x ^ z) & 31) == 0 && y < 28 {
                        1
                    } else {
                        0
                    }
                },
                false,
                0,
                64,
            ) {
                hits += usize::from(out.block_id);
            }
        }
        hits as f64
    });

    bench("4. Concentric 512-chunk disk (~823k chunks)", 2, 10, || {
        let mut count = 0u64;
        for_each_concentric_circular_chunk(512.0, |dx, dz, _ring| {
            count = count.wrapping_add(((dx ^ dz) as u64) & 1);
            true
        });
        count as f64
    });

    bench("5. True-Stereo IR 192 kHz (Canary Cave 2.35s)", 1, 5, || {
        let ir = generate_true_stereo_ir(192_000, IrPreset::Cave);
        f64::from(ir.left[ir.length / 2]) + (ir.length as f64) * 1e-6
    });

    bench("6. True-Stereo IR 655.35 kHz (v1.1 Ultra)", 1, 3, || {
        let ir = generate_true_stereo_ir(655_350, IrPreset::Cave);
        f64::from(ir.left[ir.length / 2]) + (ir.length as f64) * 1e-6
    });

    let sampler = BenchSampler {
        noise: SeededNoise::from_seed_str("lod-bench-2026"),
    };
    let spec = LodRingSpec {
        ring_index: 2,
        inner_chunks: 16,
        outer_chunks: 32,
        cell_blocks: 8,
    };
    bench("7. Distant Horizons LOD Ring (16..32 chunks)", 1, 5, || {
        let ring = build_lod_ring_buffers(
            &sampler,
            0,
            0,
            spec,
            LodBuildOptions {
                circular_inner_mask: true,
            },
        );
        (ring.cell_count + ring.opaque.map_or(0, |b| b.vertex_count)) as f64
    });

    bench("8. SpatialHashGrid2D (50k insert + 50k query)", 1, 5, || {
        let mut grid: SpatialHashGrid2D<u32> = SpatialHashGrid2D::new(8.0);
        for i in 0..50_000u32 {
            let x = f64::from(i % 256) * 1.5;
            let z = f64::from(i / 256) * 1.5;
            grid.insert(x, z, i);
        }
        let mut total = 0usize;
        let mut buf = Vec::with_capacity(64);
        for i in 0..50_000u32 {
            let x = f64::from((i * 7) % 256) * 1.5;
            let z = f64::from((i * 13) % 195) * 1.5;
            grid.query_into(x, z, 6.0, &mut buf);
            total += buf.len();
        }
        total as f64
    });

    let mut engine = mc_engine::minecraft_engine::MinecraftEngine::new("canary-engine-bench", false);
    engine.start_game(
        Some(mc_engine::chat_command_system::GameMode::Survival),
        None,
    );
    engine.set_render_distance(16);
    engine.set_virtual_move(1.0, 0.25);
    engine.set_virtual_sprint(true);
    for _ in 0..60 {
        engine.step(1.0 / 60.0);
    }

    bench("9. MinecraftEngine::step (1,000 x 60Hz ticks)", 1, 5, || {
        let mut checksum = 0.0f64;
        for i in 0..1_000u32 {
            engine.player.yaw += black_box(0.015);
            if i % 40 == 0 {
                engine.jump_just_pressed = true;
            }
            engine.step(black_box(1.0 / 60.0));
            checksum += engine.player.x * 1e-4 + f64::from(engine.blocks_mined);
        }
        checksum + (engine.rendered_chunks.len() as f64) * 1e-3
    });

    // 10. u64 Binary Greedy Meshing (64 x 16x16x16 terrain sections)
    let world_gen = mc_simulation::world_gen::VoxelWorldGenerator::new(
        1337,
        mc_simulation::world_gen::WorldDimension::Overworld,
    );
    let sample_chunk = world_gen.generate_chunk(0, 0);
    let padded_sections: Vec<_> = sample_chunk
        .sections
        .iter()
        .filter(|s| !s.is_all_air())
        .map(mc_engine::chunk_mesher_core::PaddedSectionVolume::from_section)
        .collect();
    bench("10. Binary Greedy Mesh (64 terrain sections)", 1, 5, || {
        let mut tris = 0usize;
        for rep in 0..64usize {
            let vol = &padded_sections[rep % padded_sections.len()];
            let mesh = mc_engine::chunk_mesher_core::binary_greedy_mesh_section(vol, rep as u32);
            tris += mesh.indices.len() / 3;
        }
        tris as f64
    });

    // 11. Extended-height Paletted WorldGen (16 full -64..319 chunks)
    bench("11. WorldGen -64..319 (16 paletted chunks)", 1, 3, || {
        let mut bytes = 0usize;
        for cz in 0..4 {
            for cx in 0..4 {
                let c = world_gen.generate_chunk(cx, cz);
                bytes += c.memory_bytes();
            }
        }
        bytes as f64
    });

    // 12. SoA MobWorld (256 mobs x 200 ticks)
    let mut mobs = mc_engine::mobs_engine::MobWorldSoA::new();
    for i in 0..256 {
        let kind = match i % 5 {
            0 => mc_engine::mobs_engine::MobKind::Zombie,
            1 => mc_engine::mobs_engine::MobKind::Skeleton,
            2 => mc_engine::mobs_engine::MobKind::Cow,
            3 => mc_engine::mobs_engine::MobKind::Wolf,
            _ => mc_engine::mobs_engine::MobKind::Enderman,
        };
        mobs.spawn(kind, (i % 16) as f32 * 2.0, 66.0, (i / 16) as f32 * 2.0);
    }
    bench("12. MobWorldSoA (256 mobs x 200 ticks)", 1, 5, || {
        let mut events = 0usize;
        for _ in 0..200 {
            events += mobs.step(1.0 / 60.0, [16.0, 64.0, 16.0], &|_, _| 64.0).len();
        }
        events as f64 + mobs.pos_x.first().copied().unwrap_or(0.0) as f64 * 1e-3
    });

    // 13. RustAudioEngine 32-bit float 655.35 kHz 7.1 Surround (4,096 frames x 8 ch, 16 voices)
    let mut audio = mc_audio_core::audio_engine::RustAudioEngine::new(
        mc_audio_core::audio_engine::AudioQualityProfile::Ultra655k32Bit71,
    );
    bench("13. DSP Audio 655.35kHz 7.1 (16v x 4096f)", 1, 5, || {
        for i in 0..16 {
            audio.trigger_sfx(
                mc_audio_core::audio_engine::SfxKind::Explosion,
                0.8,
                (i as f32 / 8.0) - 1.0,
            );
        }
        let buf = audio.render_block(4096);
        buf.iter().step_by(64).map(|&v| f64::from(v)).sum()
    });
}
