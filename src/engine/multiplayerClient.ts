import * as THREE from 'three/webgpu';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  sanitizeCloudChatText,
  sanitizeCloudName,
  sanitizeCloudRoomCode,
  sanitizeCloudSeed,
} from '../firebase';
import { BlockId, getItemDef } from '../game/blocks';
import { DimensionId } from '../game/world';
import {
  BlockDelta,
  ChatMessage,
  RemotePlayerState,
} from '../game/multiplayerProtocol';
import {
  BLOCKS_HYDRATION_PAGE_SIZE,
  BLOCKS_LIVE_TAIL_LIMIT,
  FIRESTORE_SAFE_BATCH_LIMIT,
  MESSAGES_PAGE_SIZE,
  POSE_SYNC_INTERVAL_SEC,
  ROOMS_PAGE_SIZE,
  chunkForWriteBatch,
  coalesceBlockDelta,
  isMissingIndexError,
  shouldSyncPoseCheckpoint,
  type PendingBlockDelta,
  type PoseCheckpoint,
} from './firestoreSyncHelpers';

export interface CloudRoomSummary {
  roomId: string;
  seed: string;
  hostName: string;
  hostUid: string;
  isPublic: boolean;
  updatedAtMs: number;
}

export interface CloudRoomPageCursor {
  updatedAt: Timestamp;
  docId: string;
}

export interface CloudRoomPageResult {
  items: CloudRoomSummary[];
  nextCursor: CloudRoomPageCursor | null;
  hasMore: boolean;
}

export interface MultiplayerCallbacks {
  onWelcome: (
    playerId: string,
    roomId: string,
    roomSeed: string,
    players: RemotePlayerState[],
    blockDeltas: BlockDelta[],
    chat: ChatMessage[],
  ) => void;
  onBlockDelta: (delta: BlockDelta) => void;
  onChat: (msg: ChatMessage) => void;
  onPlayersChanged: (players: RemotePlayerState[]) => void;
  onStatusChanged: (connected: boolean, roomId: string, playerName: string, error?: string | null) => void;
}

interface RemoteAvatarEntry {
  state: RemotePlayerState;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  targetPitch: number;
  group: THREE.Group;
  headPivot: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  heldMesh: THREE.Mesh;
  heldMat: THREE.MeshStandardMaterial;
  walkPhase: number;
  swingPhase: number;
  lastUpdatedMs: number;
}

interface TimestampCursor {
  ts: Timestamp;
  docId: string;
}

const AVATAR_PALETTE = [
  '#38bdf8',
  '#4ade80',
  '#facc15',
  '#f472b6',
  '#fb923c',
  '#c084fc',
  '#2dd4bf',
  '#f87171',
];

const STALE_PLAYER_MS = 35_000;
const BLOCK_FLUSH_DEBOUNCE_MS = 350;
const MAX_AUTO_HYDRATION_PAGES = 10;

function pickAvatarColor(uid: string): string {
  let h = 2166136261;
  for (let i = 0; i < uid.length; i++) {
    h ^= uid.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return AVATAR_PALETTE[Math.abs(h) % AVATAR_PALETTE.length];
}

function normalizeYaw(yaw: number): number {
  const n = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  return Number.isFinite(n) ? Number(n.toFixed(3)) : 0;
}

function clampFinite(val: number, min: number, max: number, digits = 2): number {
  if (!Number.isFinite(val)) return 0;
  return Number(Math.max(min, Math.min(max, val)).toFixed(digits));
}

function tsToMs(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function asTimestamp(value: unknown): Timestamp | null {
  return value instanceof Timestamp ? value : null;
}

function createNameTagSprite(name: string, colorHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(12, 16, 24, 0.78)';
  ctx.fillRect(10, 12, 236, 40);
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 12, 236, 40);
  ctx.font = 'bold 24px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(name.slice(0, 16), 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.7, 0.44, 1);
  sprite.position.set(0, 2.32, 0);
  return sprite;
}

function buildRemoteAvatarMesh(
  name: string,
  colorHex: string,
): Omit<
  RemoteAvatarEntry,
  'state' | 'targetX' | 'targetY' | 'targetZ' | 'targetYaw' | 'targetPitch' | 'walkPhase' | 'swingPhase' | 'lastUpdatedMs'
> {
  const group = new THREE.Group();
  const shirtColor = new THREE.Color(colorHex);
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.76 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe3b18a, roughness: 0.75 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x2b1d12, roughness: 0.88 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.25 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.72, 0.26), shirtMat);
  torso.position.set(0, 1.08, 0);
  torso.castShadow = true;
  group.add(torso);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.44, 0);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), skinMat);
  head.position.set(0, 0.23, 0);
  head.castShadow = true;
  headPivot.add(head);

  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.14, 0.49), hairMat);
  hair.position.set(0, 0.44, 0);
  headPivot.add(hair);

  for (const sx of [-0.1, 0.1]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.04), eyeMat);
    eye.position.set(sx, 0.25, 0.23);
    headPivot.add(eye);
  }
  group.add(headPivot);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.13, 0.72, 0);
  const llMesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.72, 0.22), pantsMat);
  llMesh.position.y = -0.36;
  leftLeg.add(llMesh);
  group.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.13, 0.72, 0);
  const rlMesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.72, 0.22), pantsMat);
  rlMesh.position.y = -0.36;
  rightLeg.add(rlMesh);
  group.add(rightLeg);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.36, 1.4, 0);
  const laMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.68, 0.2), shirtMat);
  laMesh.position.y = -0.32;
  leftArm.add(laMesh);
  group.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.36, 1.4, 0);
  const raMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.68, 0.2), shirtMat);
  raMesh.position.y = -0.32;
  rightArm.add(raMesh);

  const heldMat = new THREE.MeshStandardMaterial({ color: 0xb48a5a, roughness: 0.7 });
  const heldMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), heldMat);
  heldMesh.position.set(0, -0.58, 0.2);
  heldMesh.visible = false;
  rightArm.add(heldMesh);
  group.add(rightArm);

  const tag = createNameTagSprite(name, colorHex);
  group.add(tag);

  return { group, headPivot, leftLeg, rightLeg, leftArm, rightArm, heldMesh, heldMat };
}

/**
 * Owner-scoped Cloud World Sync Client powered by Firebase Firestore.
 * Uses user-isolated paths (/users/{uid}/rooms/{roomId}/...), deterministic cursor
 * pagination, dimension-scoped lazy block hydration, and WriteBatch coalescing.
 */
export class MultiplayerClient {
  private readonly scene: THREE.Scene;
  private readonly callbacks: MultiplayerCallbacks;
  private readonly avatars = new Map<string, RemoteAvatarEntry>();

  private selfId = '';
  private selfColor = '#38bdf8';
  private roomId = 'SURVIVAL-1';
  private roomSeed = 'MINECRAFT-42';
  private playerName = 'Стив';
  private activeDimension: DimensionId = 'overworld';
  private connected = false;
  private connecting = false;
  private sessionSeq = 0;

  private unsubPlayer: Unsubscribe | null = null;
  private unsubBlocks: Unsubscribe | null = null;
  private unsubMessages: Unsubscribe | null = null;

  private seenChatIds = new Set<string>();
  private hydratedDimensions = new Set<DimensionId>();
  private blockHydrationCursors = new Map<DimensionId, TimestampCursor | null>();
  private oldestMessageCursor: TimestampCursor | null = null;
  private hasMoreMessages = false;

  // Batched block delta queue (coalesced by canonical docId)
  private readonly pendingBlockDeltas = new Map<string, PendingBlockDelta>();
  private blockFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private blockFlushPromise: Promise<void> | null = null;

  private poseSendAccum = 0;
  private heartbeatAccum = 0;
  private staleCheckAccum = 0;
  private lastSentPose: PoseCheckpoint | null = null;
  private poseWriteInFlight = false;
  private unloadHandler: (() => void) | null = null;

  constructor(scene: THREE.Scene, callbacks: MultiplayerCallbacks) {
    this.scene = scene;
    this.callbacks = callbacks;
  }

  isConnected(): boolean {
    return this.connected;
  }

  getRoomId(): string {
    return this.roomId;
  }

  getRoomSeed(): string {
    return this.roomSeed;
  }

  getPlayerName(): string {
    return this.playerName;
  }

  getPlayersSnapshot(): RemotePlayerState[] {
    const now = Date.now();
    const active: RemotePlayerState[] = [];
    for (const entry of this.avatars.values()) {
      if (now - entry.lastUpdatedMs <= STALE_PLAYER_MS) {
        active.push({ ...entry.state });
      }
    }
    return active;
  }

  /**
   * Lists the signed-in user's own cloud rooms using deterministic cursor pagination
   * (ordered by updatedAt desc, documentId asc) with a pageSize + 1 lookahead.
   */
  static async listUserRoomsPage(
    cursor: CloudRoomPageCursor | null = null,
    pageSize = ROOMS_PAGE_SIZE,
  ): Promise<CloudRoomPageResult> {
    const user = auth.currentUser;
    if (!user) return { items: [], nextCursor: null, hasMore: false };

    const uid = user.uid;
    const safePageSize = Math.max(1, Math.min(25, Math.trunc(pageSize)));
    const path = `users/${uid}/rooms`;
    const roomsCol = collection(db, 'users', uid, 'rooms');

    const mapDoc = (docSnap: { id: string; data: () => Record<string, unknown> }): CloudRoomSummary | null => {
      const d = docSnap.data();
      if (typeof d.roomId !== 'string') return null;
      return {
        roomId: d.roomId,
        seed: typeof d.seed === 'string' ? d.seed : 'MINECRAFT-42',
        hostName: typeof d.hostName === 'string' ? d.hostName : 'Игрок',
        hostUid: typeof d.hostUid === 'string' ? d.hostUid : uid,
        isPublic: Boolean(d.isPublic),
        updatedAtMs: tsToMs(d.updatedAt),
      };
    };

    try {
      const constraints: QueryConstraint[] = [
        where('hostUid', '==', uid),
        orderBy('updatedAt', 'desc'),
        orderBy(documentId(), 'asc'),
        limit(safePageSize + 1),
      ];
      if (cursor) {
        constraints.push(startAfter(cursor.updatedAt, cursor.docId));
      }

      const snap = await getDocs(query(roomsCol, ...constraints));
      const hasMore = snap.docs.length > safePageSize;
      const pageDocs = hasMore ? snap.docs.slice(0, safePageSize) : snap.docs;

      const items: CloudRoomSummary[] = [];
      for (const docSnap of pageDocs) {
        const mapped = mapDoc(docSnap);
        if (mapped) items.push(mapped);
      }

      const lastDoc = pageDocs[pageDocs.length - 1];
      const lastTs = lastDoc ? asTimestamp(lastDoc.data().updatedAt) : null;
      const nextCursor = hasMore && lastDoc && lastTs ? { updatedAt: lastTs, docId: lastDoc.id } : null;

      return { items, nextCursor, hasMore };
    } catch (error) {
      // Graceful fallback only while composite index in firestore.indexes.json is still building
      if (isMissingIndexError(error) && !cursor) {
        console.warn('Firestore composite index for rooms is still building; falling back to bounded unsorted read.', error);
        try {
          const fallbackSnap = await getDocs(
            query(roomsCol, where('hostUid', '==', uid), limit(safePageSize)),
          );
          const items: CloudRoomSummary[] = [];
          fallbackSnap.forEach((docSnap) => {
            const mapped = mapDoc(docSnap);
            if (mapped) items.push(mapped);
          });
          items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
          return { items, nextCursor: null, hasMore: false };
        } catch (fallbackErr) {
          handleFirestoreError(fallbackErr, OperationType.LIST, path);
        }
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }

  /** Convenience wrapper returning the first bounded page of the user's cloud rooms */
  static async listPublicRooms(): Promise<CloudRoomSummary[]> {
    const page = await MultiplayerClient.listUserRoomsPage(null, ROOMS_PAGE_SIZE);
    return page.items;
  }

  /**
   * Deletes a user-owned cloud room and its subcollections using paginated WriteBatch commits
   * so no orphaned player, block, or message documents remain.
   */
  static async deleteUserRoom(roomId: string): Promise<void> {
    const user = auth.currentUser;
    if (!user) return;
    const uid = user.uid;
    const cleanRoom = sanitizeCloudRoomCode(roomId);
    const roomPath = `users/${uid}/rooms/${cleanRoom}`;

    const purgeSubcollection = async (
      subName: 'players' | 'blocks' | 'messages',
      ownerField: 'uid' | 'authorUid' | 'senderUid',
    ): Promise<void> => {
      const subPath = `${roomPath}/${subName}`;
      const colRef = collection(db, 'users', uid, 'rooms', cleanRoom, subName);
      let keepGoing = true;
      while (keepGoing) {
        try {
          const snap = await getDocs(
            query(colRef, where(ownerField, '==', uid), limit(FIRESTORE_SAFE_BATCH_LIMIT)),
          );
          if (snap.empty) {
            keepGoing = false;
            break;
          }
          const batch = writeBatch(db);
          snap.forEach((docSnap) => batch.delete(docSnap.ref));
          await batch.commit();
          keepGoing = snap.docs.length === FIRESTORE_SAFE_BATCH_LIMIT;
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, subPath);
        }
      }
    };

    await purgeSubcollection('players', 'uid');
    await purgeSubcollection('blocks', 'authorUid');
    await purgeSubcollection('messages', 'senderUid');

    try {
      await deleteDoc(doc(db, 'users', uid, 'rooms', cleanRoom));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, roomPath);
    }
  }

  async connect(
    roomId: string,
    playerName: string,
    localSeed: string,
    initialPos: { dimension: DimensionId; x: number; y: number; z: number },
    isPublic = false,
  ): Promise<boolean> {
    if (this.connecting) return false;
    const user = auth.currentUser;
    if (!user) {
      this.callbacks.onStatusChanged(false, this.roomId, this.playerName, 'Войдите через Google, чтобы подключиться к облачному миру');
      return false;
    }

    this.connecting = true;
    await this.disconnect(false);
    const mySeq = ++this.sessionSeq;

    const cleanRoom = sanitizeCloudRoomCode(roomId);
    const cleanName = sanitizeCloudName(playerName || user.displayName || 'Стив');
    const cleanSeed = sanitizeCloudSeed(localSeed);
    const uid = user.uid;
    const color = pickAvatarColor(uid);

    this.selfId = uid;
    this.selfColor = color;
    this.roomId = cleanRoom;
    this.playerName = cleanName;
    this.activeDimension = initialPos.dimension;
    this.seenChatIds.clear();
    this.hydratedDimensions.clear();
    this.blockHydrationCursors.clear();
    this.oldestMessageCursor = null;
    this.hasMoreMessages = false;
    this.lastSentPose = null;
    this.poseSendAccum = 0;
    this.heartbeatAccum = 0;

    const roomPath = `users/${uid}/rooms/${cleanRoom}`;
    const roomRef = doc(db, 'users', uid, 'rooms', cleanRoom);
    const playerRef = doc(db, 'users', uid, 'rooms', cleanRoom, 'players', uid);
    const joinMsgId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const joinMsgRef = doc(db, 'users', uid, 'rooms', cleanRoom, 'messages', joinMsgId);

    try {
      // 1. Single owner-scoped read to check if the user's room already exists
      let roomExists = false;
      let syncedSeed = cleanSeed;
      try {
        const roomSnap = await getDoc(roomRef);
        if (roomSnap.exists()) {
          roomExists = true;
          const rd = roomSnap.data();
          if (typeof rd.seed === 'string' && rd.seed.length > 0) {
            syncedSeed = rd.seed;
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, roomPath);
      }

      if (mySeq !== this.sessionSeq) return false;
      this.roomSeed = syncedSeed;

      // 2. Atomic WriteBatch: room create/touch + player presence + join system message (1 round-trip!)
      const batch = writeBatch(db);
      if (roomExists) {
        batch.update(roomRef, {
          isPublic: Boolean(isPublic),
          hostName: cleanName,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(roomRef, {
          roomId: cleanRoom,
          seed: cleanSeed,
          hostUid: uid,
          hostName: cleanName,
          isPublic: Boolean(isPublic),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const initialPose: PoseCheckpoint = {
        dimension: initialPos.dimension,
        x: clampFinite(initialPos.x, -99999, 99999),
        y: clampFinite(initialPos.y, -60, 500),
        z: clampFinite(initialPos.z, -99999, 99999),
        yaw: 0,
        pitch: 0,
        heldItem: -1,
        swinging: false,
        gliding: false,
        sneaking: false,
      };

      batch.set(playerRef, {
        uid,
        roomId: cleanRoom,
        name: cleanName,
        color,
        ...initialPose,
        updatedAt: serverTimestamp(),
      });

      const joinText = sanitizeCloudChatText(`${cleanName} открыл облачный мир (${cleanRoom})`);
      if (joinText) {
        batch.set(joinMsgRef, {
          roomId: cleanRoom,
          senderUid: uid,
          senderName: 'Сервер',
          color: '#38bdf8',
          text: joinText,
          kind: 'system',
          createdAt: serverTimestamp(),
        });
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, roomPath);
      }

      if (mySeq !== this.sessionSeq) return false;

      this.lastSentPose = initialPose;
      this.connected = true;
      this.connecting = false;

      // Notify engine immediately so seed is synchronized BEFORE block deltas stream in
      this.callbacks.onWelcome(uid, cleanRoom, syncedSeed, [], [], []);
      this.callbacks.onStatusChanged(true, cleanRoom, cleanName, null);

      // 3. Attach bounded owner-scoped listeners + paginate ONLY the active dimension's blocks
      this.attachPresenceAndMessagesListeners(uid, cleanRoom);
      this.attachActiveDimensionBlocks(uid, cleanRoom, initialPos.dimension, mySeq);

      // 4. Clean up presence on tab close
      if (typeof window !== 'undefined') {
        this.unloadHandler = () => {
          if (this.connected && this.selfId && this.roomId) {
            deleteDoc(doc(db, 'users', this.selfId, 'rooms', this.roomId, 'players', this.selfId)).catch(() => {});
          }
        };
        window.addEventListener('beforeunload', this.unloadHandler);
      }

      return true;
    } catch (error) {
      this.connecting = false;
      this.connected = false;
      const msg = error instanceof Error ? error.message : String(error);
      this.callbacks.onStatusChanged(false, this.roomId, this.playerName, msg);
      return false;
    }
  }

  /**
   * Switches block synchronization to a new dimension so Nether/End blocks are
   * lazily paginated only when the player actually visits those dimensions.
   */
  setActiveDimension(dimension: DimensionId): void {
    if (this.activeDimension === dimension) return;
    this.activeDimension = dimension;
    if (!this.connected || !this.selfId || !this.roomId) return;

    void this.flushPendingBlockDeltas();
    this.attachActiveDimensionBlocks(this.selfId, this.roomId, dimension, this.sessionSeq);
  }

  private attachPresenceAndMessagesListeners(uid: string, roomId: string): void {
    const playerPath = `users/${uid}/rooms/${roomId}/players/${uid}`;
    const messagesPath = `users/${uid}/rooms/${roomId}/messages`;

    // 1. Single-document listener on the owner's own presence doc (1 read max instead of 32-doc collection scan)
    this.unsubPlayer = onSnapshot(
      doc(db, 'users', uid, 'rooms', roomId, 'players', uid),
      () => {
        // Owner-only namespace: no remote third-party avatars to render
        this.callbacks.onPlayersChanged([]);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, playerPath);
      },
    );

    // 2. Bounded newest-first chat listener (25 docs instead of 80 unsorted docs)
    const messagesCol = collection(db, 'users', uid, 'rooms', roomId, 'messages');
    const attachMessages = (useIndexedOrder: boolean) => {
      const q = useIndexedOrder
        ? query(
            messagesCol,
            where('senderUid', '==', uid),
            orderBy('createdAt', 'desc'),
            orderBy(documentId(), 'asc'),
            limit(MESSAGES_PAGE_SIZE),
          )
        : query(
            messagesCol,
            where('senderUid', '==', uid),
            limit(MESSAGES_PAGE_SIZE),
          );

      this.unsubMessages = onSnapshot(
        q,
        (snap) => {
          const incoming: ChatMessage[] = [];
          snap.forEach((docSnap) => {
            const d = docSnap.data();
            incoming.push({
              id: docSnap.id,
              sender: typeof d.senderName === 'string' ? d.senderName : 'Игрок',
              color: typeof d.color === 'string' ? d.color : '#38bdf8',
              text: typeof d.text === 'string' ? d.text : '',
              kind: d.kind === 'system' ? 'system' : 'player',
              ts: tsToMs(d.createdAt),
            });
          });

          if (useIndexedOrder) {
            const oldestDoc = snap.docs[snap.docs.length - 1];
            const oldestTs = oldestDoc ? asTimestamp(oldestDoc.data().createdAt) : null;
            this.oldestMessageCursor = oldestDoc && oldestTs ? { ts: oldestTs, docId: oldestDoc.id } : null;
            this.hasMoreMessages = snap.docs.length === MESSAGES_PAGE_SIZE;
          }

          // Emit in chronological order
          incoming.sort((a, b) => a.ts - b.ts);
          for (const msg of incoming) {
            if (this.seenChatIds.has(msg.id)) continue;
            this.seenChatIds.add(msg.id);
            this.callbacks.onChat(msg);
          }
        },
        (error) => {
          if (useIndexedOrder && isMissingIndexError(error)) {
            console.warn('Firestore composite index for messages is still building; falling back to bounded listener.', error);
            this.unsubMessages?.();
            attachMessages(false);
            return;
          }
          handleFirestoreError(error, OperationType.LIST, messagesPath);
        },
      );
    };

    attachMessages(true);
  }

  /**
   * Loads the next older page of chat messages using deterministic cursor pagination.
   */
  async loadOlderMessages(): Promise<ChatMessage[]> {
    if (!this.connected || !this.selfId || !this.roomId || !this.oldestMessageCursor || !this.hasMoreMessages) {
      return [];
    }
    const uid = this.selfId;
    const path = `users/${uid}/rooms/${this.roomId}/messages`;
    try {
      const snap = await getDocs(
        query(
          collection(db, 'users', uid, 'rooms', this.roomId, 'messages'),
          where('senderUid', '==', uid),
          orderBy('createdAt', 'desc'),
          orderBy(documentId(), 'asc'),
          startAfter(this.oldestMessageCursor.ts, this.oldestMessageCursor.docId),
          limit(MESSAGES_PAGE_SIZE),
        ),
      );
      const older: ChatMessage[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (this.seenChatIds.has(docSnap.id)) return;
        this.seenChatIds.add(docSnap.id);
        older.push({
          id: docSnap.id,
          sender: typeof d.senderName === 'string' ? d.senderName : 'Игрок',
          color: typeof d.color === 'string' ? d.color : '#38bdf8',
          text: typeof d.text === 'string' ? d.text : '',
          kind: d.kind === 'system' ? 'system' : 'player',
          ts: tsToMs(d.createdAt),
        });
      });

      const lastDoc = snap.docs[snap.docs.length - 1];
      const lastTs = lastDoc ? asTimestamp(lastDoc.data().createdAt) : null;
      this.oldestMessageCursor = lastDoc && lastTs ? { ts: lastTs, docId: lastDoc.id } : null;
      this.hasMoreMessages = snap.docs.length === MESSAGES_PAGE_SIZE;

      older.sort((a, b) => a.ts - b.ts);
      return older;
    } catch (err) {
      if (isMissingIndexError(err)) {
        this.hasMoreMessages = false;
        return [];
      }
      handleFirestoreError(err, OperationType.LIST, path);
    }
  }

  /**
   * Replaces the old 2,500-doc all-dimension listener with:
   * 1) Cursor-paginated getDocs hydration for ONLY the active dimension (200 docs/page), and
   * 2) A bounded 50-doc real-time tail listener for recent cross-device edits in that dimension.
   */
  private attachActiveDimensionBlocks(
    uid: string,
    roomId: string,
    dimension: DimensionId,
    expectedSeq: number,
  ): void {
    this.unsubBlocks?.();
    this.unsubBlocks = null;

    const blocksPath = `users/${uid}/rooms/${roomId}/blocks`;
    const blocksCol = collection(db, 'users', uid, 'rooms', roomId, 'blocks');

    // 1. Lazy paginated history hydration for this dimension (once per dimension per session)
    if (!this.hydratedDimensions.has(dimension)) {
      this.hydratedDimensions.add(dimension);
      void this.hydrateDimensionPages(uid, roomId, dimension, expectedSeq);
    }

    // 2. Small bounded live tail listener (50 newest edits in this dimension)
    const attachTail = (useIndexedOrder: boolean) => {
      const tailQuery = useIndexedOrder
        ? query(
            blocksCol,
            where('authorUid', '==', uid),
            where('dimension', '==', dimension),
            orderBy('updatedAt', 'desc'),
            orderBy(documentId(), 'asc'),
            limit(BLOCKS_LIVE_TAIL_LIMIT),
          )
        : query(
            blocksCol,
            where('authorUid', '==', uid),
            where('dimension', '==', dimension),
            limit(BLOCKS_LIVE_TAIL_LIMIT),
          );

      let initialTailDone = false;
      this.unsubBlocks = onSnapshot(
        tailQuery,
        (snap) => {
          if (expectedSeq !== this.sessionSeq) return;
          for (const change of snap.docChanges()) {
            if (change.type !== 'added' && change.type !== 'modified') continue;
            // Skip echoes of local writes that just arrived from the same tab
            if (initialTailDone && change.doc.metadata.hasPendingWrites) continue;
            this.emitBlockDeltaFromDoc(change.doc.data());
          }
          initialTailDone = true;
        },
        (error) => {
          if (useIndexedOrder && isMissingIndexError(error)) {
            console.warn('Firestore composite index for blocks tail is still building; falling back to bounded listener.', error);
            this.unsubBlocks?.();
            attachTail(false);
            return;
          }
          handleFirestoreError(error, OperationType.LIST, blocksPath);
        },
      );
    };

    attachTail(true);
  }

  private async hydrateDimensionPages(
    uid: string,
    roomId: string,
    dimension: DimensionId,
    expectedSeq: number,
  ): Promise<void> {
    const blocksPath = `users/${uid}/rooms/${roomId}/blocks`;
    const blocksCol = collection(db, 'users', uid, 'rooms', roomId, 'blocks');
    let cursor: TimestampCursor | null = this.blockHydrationCursors.get(dimension) ?? null;

    for (let page = 0; page < MAX_AUTO_HYDRATION_PAGES; page++) {
      if (expectedSeq !== this.sessionSeq || !this.connected) return;
      try {
        const constraints: QueryConstraint[] = [
          where('authorUid', '==', uid),
          where('dimension', '==', dimension),
          orderBy('updatedAt', 'asc'),
          orderBy(documentId(), 'asc'),
          limit(BLOCKS_HYDRATION_PAGE_SIZE),
        ];
        if (cursor) {
          constraints.push(startAfter(cursor.ts, cursor.docId));
        }

        const snap = await getDocs(query(blocksCol, ...constraints));
        if (expectedSeq !== this.sessionSeq || !this.connected) return;

        snap.forEach((docSnap) => {
          this.emitBlockDeltaFromDoc(docSnap.data());
        });

        const lastDoc = snap.docs[snap.docs.length - 1];
        const lastTs = lastDoc ? asTimestamp(lastDoc.data().updatedAt) : null;
        cursor = lastDoc && lastTs ? { ts: lastTs, docId: lastDoc.id } : null;
        this.blockHydrationCursors.set(dimension, cursor);

        if (snap.docs.length < BLOCKS_HYDRATION_PAGE_SIZE || !cursor) {
          break;
        }
      } catch (error) {
        if (isMissingIndexError(error)) {
          console.warn('Firestore composite index for block history hydration is still building; falling back to single bounded page.', error);
          try {
            const fallbackSnap = await getDocs(
              query(
                blocksCol,
                where('authorUid', '==', uid),
                where('dimension', '==', dimension),
                limit(BLOCKS_HYDRATION_PAGE_SIZE),
              ),
            );
            if (expectedSeq !== this.sessionSeq || !this.connected) return;
            fallbackSnap.forEach((docSnap) => this.emitBlockDeltaFromDoc(docSnap.data()));
          } catch (fallbackErr) {
            handleFirestoreError(fallbackErr, OperationType.LIST, blocksPath);
          }
          return;
        }
        handleFirestoreError(error, OperationType.LIST, blocksPath);
      }
    }
  }

  private emitBlockDeltaFromDoc(d: Record<string, unknown>): void {
    const dim = (d.dimension === 'nether' || d.dimension === 'end' ? d.dimension : 'overworld') as DimensionId;
    if (
      typeof d.x === 'number' &&
      typeof d.y === 'number' &&
      typeof d.z === 'number' &&
      typeof d.blockId === 'number'
    ) {
      this.callbacks.onBlockDelta({
        dimension: dim,
        x: Math.trunc(d.x),
        y: Math.trunc(d.y),
        z: Math.trunc(d.z),
        id: d.blockId as BlockId,
        by: typeof d.authorUid === 'string' ? d.authorUid : '',
        ts: tsToMs(d.updatedAt),
      });
    }
  }

  async disconnect(notify = true): Promise<void> {
    if (this.unloadHandler && typeof window !== 'undefined') {
      window.removeEventListener('beforeunload', this.unloadHandler);
      this.unloadHandler = null;
    }

    if (this.blockFlushTimer) {
      clearTimeout(this.blockFlushTimer);
      this.blockFlushTimer = null;
    }

    const oldRoom = this.roomId;
    const oldUid = this.selfId;
    const wasConnected = this.connected;

    // Flush queued block edits & delete presence cleanly in a batch before tearing down
    if (wasConnected && oldRoom && oldUid && auth.currentUser) {
      await this.flushPendingBlockDeltas(true);
    } else {
      this.pendingBlockDeltas.clear();
    }

    this.sessionSeq++;
    this.unsubPlayer?.();
    this.unsubBlocks?.();
    this.unsubMessages?.();
    this.unsubPlayer = null;
    this.unsubBlocks = null;
    this.unsubMessages = null;

    this.connected = false;
    this.connecting = false;
    this.seenChatIds.clear();
    this.hydratedDimensions.clear();
    this.blockHydrationCursors.clear();
    this.oldestMessageCursor = null;
    this.hasMoreMessages = false;
    this.clearAvatars();

    if (notify) {
      this.callbacks.onStatusChanged(false, this.roomId, this.playerName, null);
      this.callbacks.onPlayersChanged([]);
    }
  }

  sendPose(
    dt: number,
    dimension: DimensionId,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    heldItem: BlockId | null,
    sneaking: boolean,
    swinging = false,
    gliding = false,
  ): void {
    if (!this.connected || !this.selfId || !auth.currentUser) return;

    if (dimension !== this.activeDimension) {
      this.setActiveDimension(dimension);
    }

    this.poseSendAccum += dt;
    this.heartbeatAccum += dt;
    if (this.poseSendAccum < POSE_SYNC_INTERVAL_SEC || this.poseWriteInFlight) return;
    this.poseSendAccum = 0;

    const nextPose: PoseCheckpoint = {
      dimension,
      x: clampFinite(x, -99999, 99999, 2),
      y: clampFinite(y, -60, 500, 2),
      z: clampFinite(z, -99999, 99999, 2),
      yaw: normalizeYaw(yaw),
      pitch: clampFinite(pitch, -3.14, 3.14, 3),
      heldItem: heldItem !== null && heldItem >= 0 && heldItem <= 255 ? Math.trunc(heldItem) : -1,
      swinging,
      gliding,
      sneaking,
    };

    if (!shouldSyncPoseCheckpoint(this.lastSentPose, nextPose, this.heartbeatAccum)) {
      return;
    }

    this.lastSentPose = nextPose;
    this.heartbeatAccum = 0;
    this.poseWriteInFlight = true;

    const uid = this.selfId;
    const roomId = this.roomId;
    const path = `users/${uid}/rooms/${roomId}/players/${uid}`;
    const ref = doc(db, 'users', uid, 'rooms', roomId, 'players', uid);

    updateDoc(ref, {
      name: this.playerName,
      color: this.selfColor,
      ...nextPose,
      updatedAt: serverTimestamp(),
    })
      .catch((err) => {
        if (err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === 'not-found') {
          return setDoc(ref, {
            uid,
            roomId,
            name: this.playerName,
            color: this.selfColor,
            ...nextPose,
            updatedAt: serverTimestamp(),
          });
        }
        console.warn('Cloud pose checkpoint warning:', path, err);
      })
      .finally(() => {
        this.poseWriteInFlight = false;
      });
  }

  /**
   * Queues a block delta into the coalescing write buffer and flushes via WriteBatch.
   * Multiple edits to the same voxel or large blueprint/undo bursts collapse into atomic batches.
   */
  sendBlockDelta(dimension: DimensionId, x: number, y: number, z: number, id: BlockId): void {
    if (!this.connected || !this.selfId || !auth.currentUser) return;
    const queued = coalesceBlockDelta(this.pendingBlockDeltas, dimension, x, y, z, id);
    if (!queued) return;

    if (this.pendingBlockDeltas.size >= FIRESTORE_SAFE_BATCH_LIMIT) {
      if (this.blockFlushTimer) {
        clearTimeout(this.blockFlushTimer);
        this.blockFlushTimer = null;
      }
      void this.flushPendingBlockDeltas();
      return;
    }

    if (!this.blockFlushTimer) {
      this.blockFlushTimer = setTimeout(() => {
        this.blockFlushTimer = null;
        void this.flushPendingBlockDeltas();
      }, BLOCK_FLUSH_DEBOUNCE_MS);
    }
  }

  /**
   * Immediately commits all queued block edits in atomic WriteBatch chunks (<= 450 ops each).
   * Optionally includes deleting the user's presence document in the final batch on disconnect.
   */
  async flushPendingBlockDeltas(deletePresenceOnFinalBatch = false): Promise<void> {
    if (this.blockFlushTimer) {
      clearTimeout(this.blockFlushTimer);
      this.blockFlushTimer = null;
    }

    if (this.blockFlushPromise) {
      await this.blockFlushPromise;
    }

    const uid = this.selfId;
    const roomId = this.roomId;
    if (!uid || !roomId || !auth.currentUser) {
      this.pendingBlockDeltas.clear();
      return;
    }

    const deltas = Array.from(this.pendingBlockDeltas.values());
    this.pendingBlockDeltas.clear();

    if (deltas.length === 0 && !deletePresenceOnFinalBatch) return;

    const run = async () => {
      const blocksPath = `users/${uid}/rooms/${roomId}/blocks`;
      const presenceRef = doc(db, 'users', uid, 'rooms', roomId, 'players', uid);

      if (deltas.length === 0 && deletePresenceOnFinalBatch) {
        await deleteDoc(presenceRef).catch(() => {
          // ignore if already deleted or signed out
        });
        return;
      }

      const chunks = chunkForWriteBatch(deltas, FIRESTORE_SAFE_BATCH_LIMIT);
      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const isLast = i === chunks.length - 1;
        const batch = writeBatch(db);
        for (const delta of chunk) {
          const ref = doc(db, 'users', uid, 'rooms', roomId, 'blocks', delta.docId);
          batch.set(ref, {
            roomId,
            authorUid: uid,
            dimension: delta.dimension,
            x: delta.x,
            y: delta.y,
            z: delta.z,
            blockId: delta.blockId,
            updatedAt: serverTimestamp(),
          });
        }
        if (isLast && deletePresenceOnFinalBatch) {
          batch.delete(presenceRef);
        }
        try {
          await batch.commit();
        } catch (err) {
          if (deletePresenceOnFinalBatch) {
            deleteDoc(presenceRef).catch(() => {});
          }
          handleFirestoreError(err, OperationType.WRITE, blocksPath);
        }
      }
    };

    const promise = run();
    this.blockFlushPromise = promise;
    try {
      await promise;
    } finally {
      if (this.blockFlushPromise === promise) {
        this.blockFlushPromise = null;
      }
    }
  }

  sendChat(text: string): void {
    this.postCloudMessage(text, 'player');
  }

  private postCloudMessage(rawText: string, kind: 'player' | 'system'): void {
    if (!this.connected || !this.selfId || !auth.currentUser) return;
    const cleanText = sanitizeCloudChatText(rawText);
    if (!cleanText) return;

    const uid = this.selfId;
    const msgId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const path = `users/${uid}/rooms/${this.roomId}/messages/${msgId}`;
    const ref = doc(db, 'users', uid, 'rooms', this.roomId, 'messages', msgId);

    setDoc(ref, {
      roomId: this.roomId,
      senderUid: uid,
      senderName: kind === 'system' ? 'Сервер' : this.playerName,
      color: kind === 'system' ? '#38bdf8' : this.selfColor,
      text: cleanText,
      kind,
      createdAt: serverTimestamp(),
    }).catch((err) => {
      handleFirestoreError(err, OperationType.CREATE, path);
    });
  }

  private upsertAvatar(state: RemotePlayerState, updatedMs: number): void {
    const existing = this.avatars.get(state.id);
    if (existing) {
      existing.state = state;
      existing.targetX = state.x;
      existing.targetY = state.y;
      existing.targetZ = state.z;
      existing.targetYaw = state.yaw;
      existing.targetPitch = state.pitch;
      existing.lastUpdatedMs = updatedMs;
      if (state.swinging) {
        existing.swingPhase = 1.0;
      }
      this.syncAvatarHeldItem(existing, state.heldItem);
      return;
    }

    const built = buildRemoteAvatarMesh(state.name, state.color);
    built.group.position.set(state.x, state.y, state.z);
    this.scene.add(built.group);
    const entry: RemoteAvatarEntry = {
      state,
      targetX: state.x,
      targetY: state.y,
      targetZ: state.z,
      targetYaw: state.yaw,
      targetPitch: state.pitch,
      walkPhase: 0,
      swingPhase: state.swinging ? 1.0 : 0,
      lastUpdatedMs: updatedMs,
      ...built,
    };
    this.syncAvatarHeldItem(entry, state.heldItem);
    this.avatars.set(state.id, entry);
  }

  private syncAvatarHeldItem(entry: RemoteAvatarEntry, heldItem: BlockId | null): void {
    if (heldItem === null || heldItem === BlockId.Air) {
      entry.heldMesh.visible = false;
      return;
    }
    entry.heldMesh.visible = true;
    const def = getItemDef(heldItem);
    entry.heldMat.color.set(def.particleColor || '#cbd5e1');
  }

  private removeAvatar(playerId: string): void {
    const entry = this.avatars.get(playerId);
    if (!entry) return;
    this.scene.remove(entry.group);
    this.avatars.delete(playerId);
  }

  private clearAvatars(): void {
    for (const entry of this.avatars.values()) {
      this.scene.remove(entry.group);
    }
    this.avatars.clear();
  }

  /** Smoothly interpolates remote 3D player avatars every animation frame & prunes stale sessions */
  updateAvatars(dt: number, localDimension: DimensionId): void {
    this.staleCheckAccum += dt;
    if (this.staleCheckAccum >= 5.0) {
      this.staleCheckAccum = 0;
      const now = Date.now();
      let pruned = false;
      for (const [id, entry] of this.avatars.entries()) {
        if (now - entry.lastUpdatedMs > STALE_PLAYER_MS) {
          this.removeAvatar(id);
          pruned = true;
        }
      }
      if (pruned) {
        this.callbacks.onPlayersChanged(this.getPlayersSnapshot());
      }
    }

    const blend = 1 - Math.exp(-12 * dt);
    for (const entry of this.avatars.values()) {
      entry.group.visible = entry.state.dimension === localDimension;
      if (!entry.group.visible) continue;

      const dx = entry.targetX - entry.group.position.x;
      const dy = entry.targetY - entry.group.position.y;
      const dz = entry.targetZ - entry.group.position.z;
      entry.group.position.x += dx * blend;
      entry.group.position.y += dy * blend;
      entry.group.position.z += dz * blend;

      const targetRotY = entry.targetYaw + Math.PI;
      let dYaw = targetRotY - entry.group.rotation.y;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      entry.group.rotation.y += dYaw * blend;

      entry.headPivot.rotation.x += (-entry.targetPitch - entry.headPivot.rotation.x) * blend;

      const targetBodyTilt = entry.state.gliding ? 1.25 : entry.state.sneaking ? 0.24 : 0;
      entry.group.rotation.x += (targetBodyTilt - entry.group.rotation.x) * blend;

      const speed = Math.hypot(dx, dz) / Math.max(0.016, dt);
      if (speed > 0.2) {
        entry.walkPhase += Math.min(12, speed) * dt * 2.2;
      }
      const swing = speed > 0.2 ? Math.sin(entry.walkPhase) * 0.65 : 0;
      entry.leftLeg.rotation.x = swing;
      entry.rightLeg.rotation.x = -swing;
      entry.leftArm.rotation.x = -swing * 0.85;

      if (entry.swingPhase > 0) {
        entry.swingPhase = Math.max(0, entry.swingPhase - dt * 4.5);
        entry.rightArm.rotation.x = -Math.sin(entry.swingPhase * Math.PI) * 1.45;
      } else {
        entry.rightArm.rotation.x = swing * 0.85;
      }
    }
  }

  dispose(): void {
    void this.disconnect(false);
  }
}
