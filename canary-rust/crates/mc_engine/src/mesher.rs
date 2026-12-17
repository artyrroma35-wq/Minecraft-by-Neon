//! Pure Rust transferable chunk geometry buffer hydration & analytical bounding volumes
//! (opaque, cutout, and water passes with O(1) AABB/sphere bounds).
//! Ported 1:1 from `src/engine/mesher.ts`.

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MeshBounds {
    pub min: [f32; 3],
    pub max: [f32; 3],
    pub center: [f32; 3],
    pub radius: f32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SerializableGeometryBuffers {
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub uvs: Vec<f32>,
    pub tile_rects: Option<Vec<f32>>,
    pub colors: Vec<f32>,
    pub sways: Option<Vec<f32>>,
    pub indices: Vec<u32>,
    pub bounds: Option<MeshBounds>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct SerializableChunkMeshes {
    pub opaque: Option<SerializableGeometryBuffers>,
    pub cutout: Option<SerializableGeometryBuffers>,
    pub water: Option<SerializableGeometryBuffers>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ChunkMeshSnapshot {
    pub cx: i32,
    pub cz: i32,
    pub blocks: Vec<u16>,
    pub neighbor_count: u8,
}

impl ChunkMeshSnapshot {
    #[must_use]
    pub fn empty(cx: i32, cz: i32) -> Self {
        Self {
            cx,
            cz,
            blocks: Vec::new(),
            neighbor_count: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct HydratedGeometry {
    pub vertex_count: usize,
    pub index_count: usize,
    pub has_tile_rects: bool,
    pub has_sways: bool,
    pub bounds: Option<MeshBounds>,
    pub buffers: SerializableGeometryBuffers,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ChunkMeshes {
    pub opaque: Option<HydratedGeometry>,
    pub cutout: Option<HydratedGeometry>,
    pub water: Option<HydratedGeometry>,
}

/// Hydrates raw transferable geometry buffers into GPU-uploadable mesh handles with O(1) bounds.
#[must_use]
pub fn hydrate_geometry_buffers(
    buf: Option<SerializableGeometryBuffers>,
) -> Option<HydratedGeometry> {
    let buf = buf?;
    if buf.indices.is_empty() || buf.positions.is_empty() {
        return None;
    }
    let vertex_count = buf.positions.len() / 3;
    let index_count = buf.indices.len();
    let has_tile_rects = buf.tile_rects.is_some();
    let has_sways = buf.sways.is_some();
    let bounds = buf.bounds;
    Some(HydratedGeometry {
        vertex_count,
        index_count,
        has_tile_rects,
        has_sways,
        bounds,
        buffers: buf,
    })
}

#[must_use]
pub fn hydrate_chunk_meshes(buffers: SerializableChunkMeshes) -> ChunkMeshes {
    ChunkMeshes {
        opaque: hydrate_geometry_buffers(buffers.opaque),
        cutout: hydrate_geometry_buffers(buffers.cutout),
        water: hydrate_geometry_buffers(buffers.water),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_empty_buffers_and_preserves_bounds() {
        let empty = SerializableGeometryBuffers {
            positions: Vec::new(),
            normals: Vec::new(),
            uvs: Vec::new(),
            tile_rects: None,
            colors: Vec::new(),
            sways: None,
            indices: Vec::new(),
            bounds: None,
        };
        assert!(hydrate_geometry_buffers(Some(empty)).is_none());

        let valid = SerializableGeometryBuffers {
            positions: vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
            normals: vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0],
            uvs: vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0],
            tile_rects: None,
            colors: vec![1.0; 9],
            sways: None,
            indices: vec![0, 1, 2],
            bounds: Some(MeshBounds {
                min: [0.0, 0.0, 0.0],
                max: [1.0, 1.0, 0.0],
                center: [0.5, 0.5, 0.0],
                radius: 0.7071,
            }),
        };
        let hydrated = hydrate_geometry_buffers(Some(valid)).unwrap();
        assert_eq!(hydrated.vertex_count, 3);
        assert_eq!(hydrated.index_count, 3);
        assert!(hydrated.bounds.is_some());
    }
}
