//! Port of `src/game/spatialAudio.ts`.
//!
//! Computes smooth quadratic-blended 3D distance attenuation and stereo left/right
//! panning in right-handed Y-up camera space (`forward = (-sin(yaw), 0, -cos(yaw))`,
//! `right = (cos(yaw), 0, -sin(yaw))`).

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpatialListener {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    /// Horizontal look yaw in radians.
    pub yaw: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpatialSource {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpatialAudioParams {
    pub audible: bool,
    /// Smooth distance attenuation in `[0, 1]`.
    pub gain_scale: f64,
    /// Stereo pan in `[-0.85, 0.85]` (`-` left, `+` right).
    pub pan: f64,
    pub distance: f64,
}

/// Computes spatial attenuation and stereo panning for a 3D sound source (`max_distance = 28.0` default).
#[must_use]
#[inline]
pub fn compute_spatial_audio_params(
    listener: SpatialListener,
    source: SpatialSource,
    max_distance: f64,
) -> SpatialAudioParams {
    let dx = source.x - listener.x;
    let dy = source.y - listener.y;
    let dz = source.z - listener.z;
    let dist = (dx * dx + dy * dy + dz * dz).sqrt();
    let safe_max = max_distance.max(1.0);

    if !dist.is_finite() || dist >= safe_max {
        return SpatialAudioParams {
            audible: false,
            gain_scale: 0.0,
            pan: 0.0,
            distance: if dist.is_finite() { dist } else { safe_max },
        };
    }

    let norm = 1.0 - dist / safe_max;
    let gain_scale = (norm * (0.35 + 0.65 * norm)).clamp(0.02, 1.0);

    let horiz_dist = dx.hypot(dz);
    if horiz_dist < 0.05 {
        return SpatialAudioParams {
            audible: true,
            gain_scale,
            pan: 0.0,
            distance: dist,
        };
    }

    let right_x = listener.yaw.cos();
    let right_z = -listener.yaw.sin();
    let dot = (dx / horiz_dist) * right_x + (dz / horiz_dist) * right_z;
    let pan = (dot * 0.85).clamp(-0.85, 0.85);

    SpatialAudioParams {
        audible: true,
        gain_scale,
        pan,
        distance: dist,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pans_right_and_left_correctly_when_facing_north() {
        let listener = SpatialListener {
            x: 0.0,
            y: 10.0,
            z: 0.0,
            yaw: 0.0,
        };
        let right = compute_spatial_audio_params(
            listener,
            SpatialSource { x: 5.0, y: 10.0, z: 0.0 },
            28.0,
        );
        let left = compute_spatial_audio_params(
            listener,
            SpatialSource { x: -5.0, y: 10.0, z: 0.0 },
            28.0,
        );
        assert!(right.audible && left.audible);
        assert!((right.pan - 0.85).abs() < 1e-9);
        assert!((left.pan + 0.85).abs() < 1e-9);
    }

    #[test]
    fn silences_beyond_max_distance() {
        let p = compute_spatial_audio_params(
            SpatialListener { x: 0.0, y: 0.0, z: 0.0, yaw: 0.0 },
            SpatialSource { x: 30.0, y: 0.0, z: 0.0 },
            28.0,
        );
        assert!(!p.audible);
        assert_eq!(p.gain_scale, 0.0);
    }
}
