//! Port of `src/game/chunkStreaming.ts`.
//!
//! 100% pure honest circular chunk streaming, concentric shell iteration,
//! fog horizon alignment, cache sizing, and worker thread dispatch budgets.
//! Preserves exact TS Stable `2..=32` behavior while exposing R Canary `512`-chunk
//! horizon scaling helpers.

pub const CHUNK_SIZE: i32 = 16;
pub const MIN_RENDER_DISTANCE: i32 = 2;
pub const MAX_RENDER_DISTANCE: i32 = 32;

/// R Canary target ultra-horizon radius (512 chunks = 8,192 blocks).
pub const CANARY_MAX_RENDER_DISTANCE: i32 = 512;

/// Maximum pure honest voxel chunk radius supported by TS Stable parity.
pub const HONEST_MAX_NEAR_RADIUS: i32 = MAX_RENDER_DISTANCE;

/// Circular disk padding so cardinal chunks at exact distance `radius` stay cleanly included.
pub const CIRCULAR_CHUNK_EPSILON: f64 = 0.35;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HonestNearRadiusOptions {
    pub render_distance: f64,
    pub is_software_gl: bool,
    pub avg_frame_ms: Option<f64>,
    pub prev_near_radius: Option<i32>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HonestFogRange {
    pub near: f64,
    pub far: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WorkerStreamingCaps {
    pub max_drain_per_frame: usize,
    pub max_dispatch_per_frame: usize,
    pub max_sync_main_thread_per_frame: usize,
    pub sync_budget_ms: f64,
}

/// Resolves active full-detail voxel chunk radius strictly 1:1 with user selection (`2..=32`).
#[must_use]
#[inline(always)]
pub fn resolve_honest_near_radius(opts: HonestNearRadiusOptions) -> i32 {
    (opts.render_distance.floor() as i32).clamp(MIN_RENDER_DISTANCE, MAX_RENDER_DISTANCE)
}

/// R Canary variant supporting up to `512`-chunk horizon.
#[must_use]
#[inline(always)]
pub fn resolve_canary_radius(render_distance: f64) -> i32 {
    (render_distance.floor() as i32).clamp(MIN_RENDER_DISTANCE, CANARY_MAX_RENDER_DISTANCE)
}

/// Circular Euclidean chunk membership test.
#[must_use]
#[inline(always)]
pub fn is_chunk_in_circular_radius(dx: i32, dz: i32, radius: f64) -> bool {
    let r = radius.max(0.0) + CIRCULAR_CHUNK_EPSILON;
    let fx = f64::from(dx);
    let fz = f64::from(dz);
    fx * fx + fz * fz <= r * r
}

/// Counts how many integer chunk coordinates fall inside the circular loading disk of `radius`.
#[must_use]
pub fn count_circular_chunks_in_radius(radius: f64) -> usize {
    let r_int = radius.max(0.0).ceil() as i32;
    let mut count = 0usize;
    for dz in -r_int..=r_int {
        for dx in -r_int..=r_int {
            if is_chunk_in_circular_radius(dx, dz, radius) {
                count += 1;
            }
        }
    }
    count
}

/// Iterates integer chunk offsets `(dx, dz)` inside the circular radius in concentric shells `r = 0..=radius`.
/// `visitor(dx, dz, ring)` returns `true` to continue scanning or `false` to stop after the current shell.
#[inline]
pub fn for_each_concentric_circular_chunk<F>(radius: f64, mut visitor: F)
where
    F: FnMut(i32, i32, i32) -> bool,
{
    let max_r = radius.max(0.0).floor() as i32;
    let max_r_f = f64::from(max_r);
    if !visitor(0, 0, 0) {
        return;
    }

    for r in 1..=max_r {
        let mut keep_going_after_ring = true;
        for dx in -r..=r {
            if is_chunk_in_circular_radius(dx, -r, max_r_f) && !visitor(dx, -r, r) {
                keep_going_after_ring = false;
            }
            if is_chunk_in_circular_radius(dx, r, max_r_f) && !visitor(dx, r, r) {
                keep_going_after_ring = false;
            }
        }
        for dz in (-r + 1)..=(r - 1) {
            if is_chunk_in_circular_radius(-r, dz, max_r_f) && !visitor(-r, dz, r) {
                keep_going_after_ring = false;
            }
            if is_chunk_in_circular_radius(r, dz, max_r_f) && !visitor(r, dz, r) {
                keep_going_after_ring = false;
            }
        }
        if !keep_going_after_ring {
            return;
        }
    }
}

/// Computes the world chunk cache ceiling required so chunk pruning never evicts active chunks
/// or their 1-chunk neighbor halo.
#[must_use]
pub fn compute_chunk_cache_limit(near_radius: f64) -> usize {
    let r = (near_radius.ceil() as i32).clamp(MIN_RENDER_DISTANCE, MAX_RENDER_DISTANCE);
    (count_circular_chunks_in_radius(f64::from(r + 2)) + 64).clamp(160, 4500)
}

/// Computes smooth atmospheric fog range aligned strictly to the loaded pure chunk perimeter.
#[must_use]
pub fn compute_honest_fog_range(
    render_distance: f64,
    near_radius: f64,
    has_lod_rings: bool,
) -> HonestFogRange {
    let clamped_dist = (render_distance.floor() as i32).clamp(MIN_RENDER_DISTANCE, MAX_RENDER_DISTANCE);
    let clamped_near = (near_radius.floor() as i32).clamp(MIN_RENDER_DISTANCE, clamped_dist);

    if !has_lod_rings {
        let far = ((f64::from(clamped_near) - 0.15) * f64::from(CHUNK_SIZE)).max(30.0);
        let near = (far * 0.65).max(14.0);
        return HonestFogRange { near, far };
    }

    let far = (f64::from(clamped_dist * CHUNK_SIZE) + 14.0).max(72.0);
    let honest_edge = ((f64::from(clamped_near) - 1.25) * f64::from(CHUNK_SIZE)).max(48.0);
    let near = (far * 0.68).min(honest_edge.max(far * 0.44));
    HonestFogRange { near, far }
}

/// Computes per-frame worker upload/dispatch budgets that keep 60–90+ FPS locked.
#[must_use]
pub fn compute_worker_streaming_caps(
    is_software_gl: bool,
    avg_frame_ms: f64,
    pool_size: usize,
) -> WorkerStreamingCaps {
    if is_software_gl {
        return WorkerStreamingCaps {
            max_drain_per_frame: 6,
            max_dispatch_per_frame: 4,
            max_sync_main_thread_per_frame: 1,
            sync_budget_ms: 3.5,
        };
    }

    let workers = pool_size.max(1);
    if avg_frame_ms > 26.0 {
        return WorkerStreamingCaps {
            max_drain_per_frame: 8,
            max_dispatch_per_frame: (workers * 2).max(6),
            max_sync_main_thread_per_frame: 0,
            sync_budget_ms: 2.8,
        };
    }

    WorkerStreamingCaps {
        max_drain_per_frame: 12,
        max_dispatch_per_frame: (workers * 3).clamp(8, 16),
        max_sync_main_thread_per_frame: 0,
        sync_budget_ms: 4.5,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn honest_near_radius_is_strictly_one_to_one() {
        for r in [2, 8, 16, 32] {
            let resolved = resolve_honest_near_radius(HonestNearRadiusOptions {
                render_distance: f64::from(r),
                is_software_gl: false,
                avg_frame_ms: Some(16.6),
                prev_near_radius: None,
            });
            assert_eq!(resolved, r);
        }
        assert_eq!(resolve_canary_radius(512.0), 512);
    }

    #[test]
    fn concentric_iterator_matches_exact_circular_count() {
        for r in [0, 2, 6, 12] {
            let mut visited = 0usize;
            let mut prev_ring = 0i32;
            for_each_concentric_circular_chunk(f64::from(r), |dx, dz, ring| {
                assert!(ring >= prev_ring);
                assert!(is_chunk_in_circular_radius(dx, dz, f64::from(r)));
                prev_ring = ring;
                visited += 1;
                true
            });
            assert_eq!(visited, count_circular_chunks_in_radius(f64::from(r)));
        }
    }

    #[test]
    fn fog_and_cache_limits_scale_monotonically() {
        let f2 = compute_honest_fog_range(2.0, 2.0, false);
        let f32 = compute_honest_fog_range(32.0, 32.0, false);
        assert!(f2.near < f2.far);
        assert!(f32.near < f32.far);
        assert!(f32.far > f2.far);
        assert!(compute_chunk_cache_limit(32.0) > compute_chunk_cache_limit(8.0));
    }
}
