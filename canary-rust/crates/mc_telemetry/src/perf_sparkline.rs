//! Port of `src/game/perfSparkline.ts`.
//!
//! Rolling frame-time sample buffer, FPS health color classification, and
//! 1%-low / average FPS sparkline bar aggregation.

pub const DEFAULT_SPARKLINE_CAPACITY: usize = 40;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FrameSparklineBar {
    pub height_pct: u32,
    pub color: &'static str,
    pub fps: u32,
    pub frame_ms: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct FrameSparklineSummary {
    pub avg_fps: u32,
    pub low_1pct_fps: u32,
    pub max_frame_ms: f64,
    pub bars: Vec<FrameSparklineBar>,
}

/// Pushes a clamped frame-time sample (`[1.0, 250.0]`, fallback `16.7`) into a bounded ring history.
#[must_use]
pub fn push_frame_time_sample(history: &[f64], frame_ms: f64, capacity: usize) -> Vec<f64> {
    let cap = capacity.max(1);
    let clamped = if frame_ms.is_finite() {
        frame_ms.clamp(1.0, 250.0)
    } else {
        16.7
    };
    let start = if history.len() >= cap {
        history.len() - cap + 1
    } else {
        0
    };
    let mut next = Vec::with_capacity((history.len() - start) + 1);
    next.extend_from_slice(&history[start..]);
    next.push(clamped);
    next
}

#[must_use]
#[inline(always)]
pub const fn classify_frame_fps_color(fps: u32) -> &'static str {
    if fps >= 50 {
        "#4ade80"
    } else if fps >= 28 {
        "#facc15"
    } else {
        "#f87171"
    }
}

#[inline(always)]
fn round_1_decimal(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

/// Summarizes rolling frame-time samples into average FPS, 1%-low FPS, and sparkline bars.
#[must_use]
pub fn build_frame_sparkline_summary(samples: &[f64]) -> FrameSparklineSummary {
    if samples.is_empty() {
        return FrameSparklineSummary {
            avg_fps: 0,
            low_1pct_fps: 0,
            max_frame_ms: 0.0,
            bars: Vec::new(),
        };
    }

    let mut sum_ms = 0.0;
    let mut max_ms = 0.0f64;
    for &ms in samples {
        sum_ms += ms;
        if ms > max_ms {
            max_ms = ms;
        }
    }
    let avg_ms = sum_ms / (samples.len() as f64);

    let mut sorted_desc = samples.to_vec();
    sorted_desc.sort_by(|a, b| b.total_cmp(a));
    let low_idx = ((sorted_desc.len() as f64) * 0.05)
        .floor()
        .clamp(0.0, (sorted_desc.len() - 1) as f64) as usize;
    let low_ms = if sorted_desc[low_idx] > 0.0 {
        sorted_desc[low_idx]
    } else {
        avg_ms
    };

    let mut bars = Vec::with_capacity(samples.len());
    for &ms in samples {
        let fps = (1000.0 / ms.max(1.0)).round() as u32;
        let height_pct = ((ms / 50.0) * 100.0).round().clamp(12.0, 100.0) as u32;
        bars.push(FrameSparklineBar {
            height_pct,
            color: classify_frame_fps_color(fps),
            fps,
            frame_ms: round_1_decimal(ms),
        });
    }

    FrameSparklineSummary {
        avg_fps: (1000.0 / avg_ms.max(1.0)).round() as u32,
        low_1pct_fps: (1000.0 / low_ms.max(1.0)).round() as u32,
        max_frame_ms: round_1_decimal(max_ms),
        bars,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pushes_and_summarizes_samples() {
        let mut h = Vec::new();
        for _ in 0..50 {
            h = push_frame_time_sample(&h, 16.66, DEFAULT_SPARKLINE_CAPACITY);
        }
        assert_eq!(h.len(), DEFAULT_SPARKLINE_CAPACITY);
        h = push_frame_time_sample(&h, 40.0, DEFAULT_SPARKLINE_CAPACITY);
        let s = build_frame_sparkline_summary(&h);
        assert!(s.avg_fps >= 55);
        assert_eq!(s.max_frame_ms, 40.0);
        assert_eq!(s.bars.last().unwrap().color, "#f87171");
    }
}
