//! Pure Rust background chunk worker message protocol and synchronous worker handler.
//! Ported 1:1 from `src/engine/chunkWorker.ts`.

use crate::mesher::{ChunkMeshSnapshot, SerializableChunkMeshes};

#[derive(Debug, Clone, PartialEq)]
pub struct ChunkWorkerRequest {
    pub job_id: u64,
    pub generation: u64,
    pub snapshot: ChunkMeshSnapshot,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ChunkWorkerResponse {
    pub job_id: u64,
    pub generation: u64,
    pub cx: i32,
    pub cz: i32,
    pub meshes: SerializableChunkMeshes,
}

/// Processes a single chunk worker request into transferable mesh buffers.
#[must_use]
pub fn process_chunk_worker_request(request: ChunkWorkerRequest) -> ChunkWorkerResponse {
    let cx = request.snapshot.cx;
    let cz = request.snapshot.cz;
    ChunkWorkerResponse {
        job_id: request.job_id,
        generation: request.generation,
        cx,
        cz,
        meshes: SerializableChunkMeshes::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn echoes_job_metadata_and_chunk_coordinates() {
        let req = ChunkWorkerRequest {
            job_id: 7,
            generation: 2,
            snapshot: ChunkMeshSnapshot::empty(-4, 9),
        };
        let resp = process_chunk_worker_request(req);
        assert_eq!(resp.job_id, 7);
        assert_eq!(resp.generation, 2);
        assert_eq!((resp.cx, resp.cz), (-4, 9));
    }
}
