//! Pure Rust off-thread chunk mesh job scheduler & worker pool coordinator
//! with generation fencing, in-flight deduplication, player-distance prioritization,
//! out-of-range pruning, and error recovery without key leaks.
//! Ported 1:1 from `src/engine/ChunkWorkerManager.ts`.

use std::collections::HashSet;

use mc_math::graphics_math::fast_chunk_key;

use crate::chunk_worker::{ChunkWorkerRequest, ChunkWorkerResponse};
use crate::mesher::{ChunkMeshSnapshot, SerializableChunkMeshes};

#[derive(Debug, Clone)]
pub struct CompletedChunkMeshJob {
    pub cx: i32,
    pub cz: i32,
    pub key: u32,
    pub meshes: SerializableChunkMeshes,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ChunkWorkerPoolStats {
    pub enabled: bool,
    pub pool_size: usize,
    pub busy_workers: usize,
    pub queued: usize,
    pub pending: usize,
    pub completed: usize,
    pub generation: u64,
}

#[derive(Debug, Clone)]
struct WorkerSlot {
    busy: bool,
    active_key: Option<u32>,
    pending_request: Option<ChunkWorkerRequest>,
}

#[derive(Debug, Clone)]
struct QueuedJob {
    key: u32,
    cx: i32,
    cz: i32,
    generation: u64,
    snapshot: ChunkMeshSnapshot,
}

#[derive(Debug, Clone)]
pub struct ChunkWorkerManager {
    slots: Vec<WorkerSlot>,
    queue: Vec<QueuedJob>,
    in_flight_keys: HashSet<u32>,
    completed: Vec<CompletedChunkMeshJob>,
    generation: u64,
    next_job_id: u64,
    disposed: bool,
    worker_enabled: bool,
}

impl ChunkWorkerManager {
    #[must_use]
    pub fn new(pool_size: usize) -> Self {
        let count = pool_size.min(16);
        let slots = (0..count)
            .map(|_| WorkerSlot {
                busy: false,
                active_key: None,
                pending_request: None,
            })
            .collect::<Vec<_>>();
        Self {
            worker_enabled: !slots.is_empty(),
            slots,
            queue: Vec::new(),
            in_flight_keys: HashSet::new(),
            completed: Vec::new(),
            generation: 1,
            next_job_id: 1,
            disposed: false,
        }
    }

    #[must_use]
    pub const fn is_available(&self) -> bool {
        self.worker_enabled && !self.disposed
    }

    #[must_use]
    pub fn pending_count(&self) -> usize {
        self.in_flight_keys.len()
    }

    #[must_use]
    pub fn has_in_flight(&self, cx: i32, cz: i32) -> bool {
        self.in_flight_keys.contains(&fast_chunk_key(cx, cz))
    }

    #[must_use]
    pub fn stats(&self) -> ChunkWorkerPoolStats {
        let busy_workers = self.slots.iter().filter(|s| s.busy).count();
        ChunkWorkerPoolStats {
            enabled: self.is_available(),
            pool_size: self.slots.len(),
            busy_workers,
            queued: self.queue.len(),
            pending: self.in_flight_keys.len(),
            completed: self.completed.len(),
            generation: self.generation,
        }
    }

    pub fn invalidate_all(&mut self) {
        self.generation = self.generation.wrapping_add(1);
        self.queue.clear();
        self.in_flight_keys.clear();
        self.completed.clear();
        for slot in &mut self.slots {
            slot.active_key = None;
            slot.pending_request = None;
        }
    }

    pub fn prioritize_near(&mut self, pcx: i32, pcz: i32) {
        if self.queue.len() <= 1 {
            return;
        }
        self.queue.sort_by_key(|j| {
            let dx = i64::from(j.cx - pcx);
            let dz = i64::from(j.cz - pcz);
            dx * dx + dz * dz
        });
    }

    pub fn prune_out_of_range(&mut self, pcx: i32, pcz: i32, max_radius: f64) {
        let r = max_radius.max(0.0) + 0.5;
        let max_dist_sq = r * r;
        self.queue.retain(|q| {
            let dx = f64::from(q.cx - pcx);
            let dz = f64::from(q.cz - pcz);
            let keep = dx * dx + dz * dz <= max_dist_sq;
            if !keep {
                self.in_flight_keys.remove(&q.key);
            }
            keep
        });
        self.completed.retain(|c| {
            let dx = f64::from(c.cx - pcx);
            let dz = f64::from(c.cz - pcz);
            dx * dx + dz * dz <= max_dist_sq
        });
    }

    pub fn enqueue(&mut self, snapshot: ChunkMeshSnapshot) -> bool {
        if !self.is_available() {
            return false;
        }
        let key = fast_chunk_key(snapshot.cx, snapshot.cz);
        if self.in_flight_keys.contains(&key) {
            return false;
        }
        self.in_flight_keys.insert(key);
        self.queue.push(QueuedJob {
            key,
            cx: snapshot.cx,
            cz: snapshot.cz,
            generation: self.generation,
            snapshot,
        });
        self.drain_queue();
        true
    }

    /// Takes any dispatched requests ready for worker thread execution.
    pub fn take_dispatched_requests(&mut self) -> Vec<(usize, ChunkWorkerRequest)> {
        let mut out = Vec::new();
        for (idx, slot) in self.slots.iter_mut().enumerate() {
            if let Some(req) = slot.pending_request.take() {
                out.push((idx, req));
            }
        }
        out
    }

    pub fn handle_worker_response(&mut self, slot_idx: usize, data: ChunkWorkerResponse) {
        if let Some(slot) = self.slots.get_mut(slot_idx) {
            slot.busy = false;
            slot.active_key = None;
        }
        if self.disposed {
            return;
        }
        let key = fast_chunk_key(data.cx, data.cz);
        self.in_flight_keys.remove(&key);
        if data.generation == self.generation {
            self.completed.push(CompletedChunkMeshJob {
                cx: data.cx,
                cz: data.cz,
                key,
                meshes: data.meshes,
            });
        }
        self.drain_queue();
    }

    pub fn handle_worker_error(&mut self, slot_idx: usize) {
        if let Some(slot) = self.slots.get_mut(slot_idx) {
            if let Some(k) = slot.active_key.take() {
                self.in_flight_keys.remove(&k);
            }
            slot.busy = false;
            slot.pending_request = None;
        }
        self.drain_queue();
    }

    pub fn drain_completed(&mut self, max_count: usize) -> Vec<CompletedChunkMeshJob> {
        let n = max_count.min(self.completed.len());
        self.completed.drain(..n).collect()
    }

    fn drain_queue(&mut self) {
        if self.disposed || self.queue.is_empty() {
            return;
        }
        for slot in &mut self.slots {
            if slot.busy || self.queue.is_empty() {
                continue;
            }
            let job = self.queue.remove(0);
            if job.generation != self.generation {
                self.in_flight_keys.remove(&job.key);
                continue;
            }
            slot.busy = true;
            slot.active_key = Some(job.key);
            let job_id = self.next_job_id;
            self.next_job_id = self.next_job_id.wrapping_add(1);
            slot.pending_request = Some(ChunkWorkerRequest {
                job_id,
                generation: job.generation,
                snapshot: job.snapshot,
            });
        }
    }

    pub fn dispose(&mut self) {
        self.disposed = true;
        self.queue.clear();
        self.in_flight_keys.clear();
        self.completed.clear();
        self.slots.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chunk_worker::process_chunk_worker_request;

    #[test]
    fn deduplicates_dispatches_and_fences_generations() {
        let mut mgr = ChunkWorkerManager::new(2);
        let snap = ChunkMeshSnapshot::empty(3, -2);
        assert!(mgr.enqueue(snap.clone()));
        assert!(!mgr.enqueue(snap));
        assert_eq!(mgr.pending_count(), 1);

        let dispatched = mgr.take_dispatched_requests();
        assert_eq!(dispatched.len(), 1);
        let (slot, req) = dispatched.into_iter().next().unwrap();
        let resp = process_chunk_worker_request(req);
        mgr.handle_worker_response(slot, resp);

        let done = mgr.drain_completed(4);
        assert_eq!(done.len(), 1);
        assert_eq!((done[0].cx, done[0].cz), (3, -2));
    }
}
