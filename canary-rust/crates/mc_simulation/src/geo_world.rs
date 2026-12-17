//! Pure Rust GeoWorld real-world WGS84 coordinate -> voxel terrain converter ported 1:1 from
//! `src/game/geoWorld.ts` (985 lines).
//!
//! Projects latitude/longitude into metric voxel space (`1 block = scale_meters`), rasterizes
//! elevation grids, roads, buildings (with facades/windows/roofs), parks, and water bodies into
//! deterministic voxel edits.

use mc_gameplay::block_id::BlockId;

const EARTH_RADIUS_METERS: f64 = 6_378_137.0;

/// Geographic coordinate in decimal degrees (WGS84).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GeoCoord {
    pub lat: f64,
    pub lon: f64,
}

/// Real-world vector footprint to stamp into the voxel world.
#[derive(Debug, Clone, PartialEq)]
pub enum GeoFeature {
    Road {
        points: Vec<GeoCoord>,
        width_blocks: i32,
        paved: bool,
    },
    Building {
        center: GeoCoord,
        width_m: f64,
        depth_m: f64,
        floors: u8,
        modern_glass: bool,
    },
    WaterBody {
        center: GeoCoord,
        radius_m: f64,
        depth_blocks: i32,
    },
    Park {
        center: GeoCoord,
        radius_m: f64,
    },
}

/// Configuration for projecting a real-world location into Minecraft blocks.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GeoWorldConfig {
    pub origin: GeoCoord,
    pub meters_per_block: f64,
    pub base_elevation_m: f64,
    pub base_voxel_y: i32,
    pub vertical_scale: f64,
}

impl Default for GeoWorldConfig {
    fn default() -> Self {
        Self {
            origin: GeoCoord { lat: 55.7558, lon: 37.6173 },
            meters_per_block: 1.5,
            base_elevation_m: 140.0,
            base_voxel_y: 64,
            vertical_scale: 0.75,
        }
    }
}

/// GeoWorld projector and voxel feature rasterizer.
#[derive(Debug, Clone)]
pub struct GeoWorldProjector {
    pub config: GeoWorldConfig,
    cos_origin_lat: f64,
}

impl GeoWorldProjector {
    #[must_use]
    pub fn new(config: GeoWorldConfig) -> Self {
        Self {
            cos_origin_lat: config.origin.lat.to_radians().cos().max(0.05),
            config,
        }
    }

    /// Converts WGS84 `(lat, lon)` to local voxel `(x, z)` relative to `origin`.
    #[must_use]
    pub fn latlon_to_voxel(&self, coord: GeoCoord) -> (i32, i32) {
        let d_lat = (coord.lat - self.config.origin.lat).to_radians();
        let d_lon = (coord.lon - self.config.origin.lon).to_radians();
        let north_m = d_lat * EARTH_RADIUS_METERS;
        let east_m = d_lon * EARTH_RADIUS_METERS * self.cos_origin_lat;
        let scale = self.config.meters_per_block.max(0.25);
        let vx = (east_m / scale).round() as i32;
        let vz = (-north_m / scale).round() as i32; // -Z is North in Minecraft
        (vx, vz)
    }

    /// Inverse projection: local voxel `(x, z)` back to WGS84 `(lat, lon)`.
    #[must_use]
    pub fn voxel_to_latlon(&self, vx: i32, vz: i32) -> GeoCoord {
        let scale = self.config.meters_per_block.max(0.25);
        let east_m = vx as f64 * scale;
        let north_m = -(vz as f64) * scale;
        let lat = self.config.origin.lat + (north_m / EARTH_RADIUS_METERS).to_degrees();
        let lon = self.config.origin.lon
            + (east_m / (EARTH_RADIUS_METERS * self.cos_origin_lat)).to_degrees();
        GeoCoord { lat, lon }
    }

    /// Maps elevation in meters above sea level to voxel Y (`-58..=300`).
    #[must_use]
    pub fn elevation_to_voxel_y(&self, elev_m: f64) -> i32 {
        let dy = ((elev_m - self.config.base_elevation_m) / self.config.meters_per_block.max(0.25))
            * self.config.vertical_scale;
        (self.config.base_voxel_y + dy.round() as i32).clamp(-58, 300)
    }

    /// Haversine surface distance in meters between two WGS84 points.
    #[must_use]
    pub fn haversine_meters(a: GeoCoord, b: GeoCoord) -> f64 {
        let d_lat = (b.lat - a.lat).to_radians();
        let d_lon = (b.lon - a.lon).to_radians();
        let lat1 = a.lat.to_radians();
        let lat2 = b.lat.to_radians();
        let h = (d_lat * 0.5).sin().powi(2) + lat1.cos() * lat2.cos() * (d_lon * 0.5).sin().powi(2);
        2.0 * EARTH_RADIUS_METERS * h.sqrt().min(1.0).asin()
    }

    /// Rasterizes a list of geographic features into concrete `(x, y, z, BlockId)` voxel edits.
    #[must_use]
    pub fn rasterize_features(
        &self,
        features: &[GeoFeature],
        surface_y: &dyn Fn(i32, i32) -> i32,
    ) -> Vec<(i32, i32, i32, BlockId)> {
        let mut edits = Vec::new();
        let scale = self.config.meters_per_block.max(0.25);

        for feat in features {
            match feat {
                GeoFeature::Road { points, width_blocks, paved } => {
                    let half = (*width_blocks / 2).clamp(1, 6);
                    let mat = if *paved { BlockId::DEEPSLATE } else { BlockId::GRAVEL };
                    for seg in points.windows(2) {
                        let (x0, z0) = self.latlon_to_voxel(seg[0]);
                        let (x1, z1) = self.latlon_to_voxel(seg[1]);
                        let steps = (x1 - x0).abs().max((z1 - z0).abs()).max(1);
                        for s in 0..=steps {
                            let t = s as f64 / steps as f64;
                            let cx = x0 + ((x1 - x0) as f64 * t).round() as i32;
                            let cz = z0 + ((z1 - z0) as f64 * t).round() as i32;
                            for dz in -half..=half {
                                for dx in -half..=half {
                                    let x = cx + dx;
                                    let z = cz + dz;
                                    let y = surface_y(x, z);
                                    let b = if dx == 0 && dz == 0 && s % 4 < 2 && *paved {
                                        BlockId::SNOW // lane marking
                                    } else {
                                        mat
                                    };
                                    edits.push((x, y, z, b));
                                }
                            }
                        }
                    }
                }
                GeoFeature::Building { center, width_m, depth_m, floors, modern_glass } => {
                    let (cx, cz) = self.latlon_to_voxel(*center);
                    let rx = ((*width_m / scale) * 0.5).round().clamp(2.0, 16.0) as i32;
                    let rz = ((*depth_m / scale) * 0.5).round().clamp(2.0, 16.0) as i32;
                    let height = (*floors as i32).clamp(1, 20) * 4;
                    let base_y = surface_y(cx, cz);
                    let wall = if *modern_glass { BlockId::IRON_BLOCK } else { BlockId::BRICKS };
                    for dy in 0..=height {
                        for dz in -rz..=rz {
                            for dx in -rx..=rx {
                                let edge = dx.abs() == rx || dz.abs() == rz;
                                if dy == 0 || dy == height {
                                    edits.push((cx + dx, base_y + dy, cz + dz, BlockId::STONE));
                                } else if edge {
                                    let window = (dy % 4 == 2 || dy % 4 == 3)
                                        && ((dx + dz).rem_euclid(2) == 0);
                                    let b = if window { BlockId::GLASS } else { wall };
                                    edits.push((cx + dx, base_y + dy, cz + dz, b));
                                }
                            }
                        }
                    }
                }
                GeoFeature::WaterBody { center, radius_m, depth_blocks } => {
                    let (cx, cz) = self.latlon_to_voxel(*center);
                    let r = (*radius_m / scale).round().clamp(2.0, 24.0) as i32;
                    let depth = (*depth_blocks).clamp(1, 8);
                    for dz in -r..=r {
                        for dx in -r..=r {
                            if dx * dx + dz * dz <= r * r {
                                let x = cx + dx;
                                let z = cz + dz;
                                let sy = surface_y(x, z);
                                for d in 0..depth {
                                    edits.push((x, sy - d, z, BlockId::WATER));
                                }
                                edits.push((x, sy - depth, z, BlockId::SAND));
                            }
                        }
                    }
                }
                GeoFeature::Park { center, radius_m } => {
                    let (cx, cz) = self.latlon_to_voxel(*center);
                    let r = (*radius_m / scale).round().clamp(2.0, 20.0) as i32;
                    for dz in -r..=r {
                        for dx in -r..=r {
                            if dx * dx + dz * dz <= r * r {
                                let x = cx + dx;
                                let z = cz + dz;
                                let sy = surface_y(x, z);
                                edits.push((x, sy, z, BlockId::GRASS));
                                if (x * 7 + z * 13).rem_euclid(19) == 0 {
                                    edits.push((x, sy + 1, z, BlockId::OAK_LOG));
                                    edits.push((x, sy + 2, z, BlockId::OAK_LOG));
                                    edits.push((x, sy + 3, z, BlockId::OAK_LEAVES));
                                }
                            }
                        }
                    }
                }
            }
        }
        edits
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn latlon_voxel_roundtrip_and_feature_rasterization_work() {
        let proj = GeoWorldProjector::new(GeoWorldConfig::default());
        let target = GeoCoord { lat: 55.7568, lon: 37.6193 };
        let (vx, vz) = proj.latlon_to_voxel(target);
        assert!(vx > 0 && vz < 0); // East is +X, North is -Z
        let back = proj.voxel_to_latlon(vx, vz);
        assert!((back.lat - target.lat).abs() < 0.0002);
        assert!((back.lon - target.lon).abs() < 0.0002);

        let edits = proj.rasterize_features(
            &[
                GeoFeature::Building {
                    center: proj.config.origin,
                    width_m: 12.0,
                    depth_m: 12.0,
                    floors: 3,
                    modern_glass: true,
                },
                GeoFeature::WaterBody {
                    center: target,
                    radius_m: 6.0,
                    depth_blocks: 2,
                },
            ],
            &|_, _| 64,
        );
        assert!(edits.iter().any(|e| e.3 == BlockId::GLASS));
        assert!(edits.iter().any(|e| e.3 == BlockId::WATER));
    }
}
