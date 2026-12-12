import * as THREE from 'three/webgpu';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  formatBlockDocId,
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

export interface CloudRoomSummary {
  roomId: string;
  seed: string;
  hostName: string;
  hostUid: string;
  isPublic: boolean;
  updatedAtMs: number;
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
  if (value && typeof value === 'object' && 'toMillis' in value && typeof (value as { toMillis: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  return Date.now();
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
 * Real Global Cross-Device, Cross-Network, Cross-Account Co-op Multiplayer Client
 * powered by Firebase Firestore real-time `onSnapshot` listeners + 3D Avatar Renderer.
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
  private connected = false;
  private connecting = false;

  private unsubPlayers: Unsubscribe | null = null;
  private unsubBlocks: Unsubscribe | null = null;
  private unsubMessages: Unsubscribe | null = null;

  private seenChatIds = new Set<string>();
  private poseSendAccum = 0;
  private heartbeatAccum = 0;
  private staleCheckAccum = 0;
  private lastSentPoseSig = '';
  private poseWriteInFlight = false;
  private lastPosition = { x: 0, y: 26, z: 0, dimension: 'overworld' as DimensionId };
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

  /** Lists active public rooms from Firestore across all devices/networks/accounts */
  static async listPublicRooms(): Promise<CloudRoomSummary[]> {
    if (!auth.currentUser) return [];
    const path = 'rooms';
    try {
      const q = query(
        collection(db, 'rooms'),
        where('isPublic', '==', true),
        limit(25),
      );
      const snap = await getDocs(q);
      const list: CloudRoomSummary[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (typeof d.roomId === 'string') {
          list.push({
            roomId: d.roomId,
            seed: typeof d.seed === 'string' ? d.seed : 'MINECRAFT-42',
            hostName: typeof d.hostName === 'string' ? d.hostName : 'Игрок',
            hostUid: typeof d.hostUid === 'string' ? d.hostUid : '',
            isPublic: Boolean(d.isPublic),
            updatedAtMs: tsToMs(d.updatedAt),
          });
        }
      });
      list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      return list;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }

  async connect(
    roomId: string,
    playerName: string,
    localSeed: string,
    initialPos: { dimension: DimensionId; x: number; y: number; z: number },
    isPublic = true,
  ): Promise<boolean> {
    if (this.connecting) return false;
    const user = auth.currentUser;
    if (!user) {
      this.callbacks.onStatusChanged(false, this.roomId, this.playerName, 'Войдите через Google, чтобы подключиться к облачной комнате');
      return false;
    }

    this.connecting = true;
    await this.disconnect(false);

    const cleanRoom = sanitizeCloudRoomCode(roomId);
    const cleanName = sanitizeCloudName(playerName || user.displayName || 'Стив');
    const cleanSeed = sanitizeCloudSeed(localSeed);
    const uid = user.uid;
    const color = pickAvatarColor(uid);

    this.selfId = uid;
    this.selfColor = color;
    this.roomId = cleanRoom;
    this.playerName = cleanName;
    this.lastPosition = { ...initialPos };
    this.seenChatIds.clear();
    this.lastSentPoseSig = '';

    const roomPath = `rooms/${cleanRoom}`;
    const playerPath = `rooms/${cleanRoom}/players/${uid}`;

    try {
      // 1. Fetch or create authoritative room document (synchronizes seed across all devices!)
      const roomRef = doc(db, 'rooms', cleanRoom);
      const roomSnap = await getDoc(roomRef);
      let syncedSeed = cleanSeed;

      if (roomSnap.exists()) {
        const rd = roomSnap.data();
        if (typeof rd.seed === 'string' && rd.seed.length > 0) {
          syncedSeed = rd.seed;
        }
      } else {
        try {
          await setDoc(roomRef, {
            roomId: cleanRoom,
            seed: cleanSeed,
            hostUid: uid,
            hostName: cleanName,
            isPublic: Boolean(isPublic),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, roomPath);
        }
      }

      this.roomSeed = syncedSeed;

      // 2. Register own live presence & room membership BEFORE attaching subcollection listeners
      const playerRef = doc(db, 'rooms', cleanRoom, 'players', uid);
      try {
        await setDoc(playerRef, {
          uid,
          roomId: cleanRoom,
          name: cleanName,
          color,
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
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, playerPath);
      }

      // Touch room updatedAt as a member
      updateDoc(roomRef, { updatedAt: serverTimestamp() }).catch(() => {
        // non-fatal if concurrent race
      });

      this.connected = true;
      this.connecting = false;

      // Notify engine immediately so seed is synchronized BEFORE block deltas stream in!
      this.callbacks.onWelcome(uid, cleanRoom, syncedSeed, [], [], []);
      this.callbacks.onStatusChanged(true, cleanRoom, cleanName, null);

      // 3. Attach real-time Firestore listeners (index-free single-field queries matching rules!)
      this.attachListeners(cleanRoom);

      // 4. Broadcast join system message to everyone in the room
      this.postCloudMessage(`${cleanName} присоединился к миру (${cleanRoom})`, 'system');

      // 5. Clean up presence on tab close
      if (typeof window !== 'undefined') {
        this.unloadHandler = () => {
          if (this.connected && this.selfId && this.roomId) {
            deleteDoc(doc(db, 'rooms', this.roomId, 'players', this.selfId)).catch(() => {});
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

  private attachListeners(roomId: string): void {
    const playersPath = `rooms/${roomId}/players`;
    const blocksPath = `rooms/${roomId}/blocks`;
    const messagesPath = `rooms/${roomId}/messages`;

    // Live 3D players listener
    const playersQuery = query(
      collection(db, 'rooms', roomId, 'players'),
      where('roomId', '==', roomId),
      limit(32),
    );
    this.unsubPlayers = onSnapshot(
      playersQuery,
      (snap) => {
        const now = Date.now();
        const presentIds = new Set<string>();
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          const pid = docSnap.id;
          if (pid === this.selfId) return;
          const updatedMs = tsToMs(d.updatedAt);
          if (now - updatedMs > STALE_PLAYER_MS) return;

          presentIds.add(pid);
          const state: RemotePlayerState = {
            id: pid,
            name: typeof d.name === 'string' ? d.name : 'Игрок',
            color: typeof d.color === 'string' ? d.color : '#38bdf8',
            dimension: (d.dimension === 'nether' || d.dimension === 'end' ? d.dimension : 'overworld') as DimensionId,
            x: typeof d.x === 'number' ? d.x : 0,
            y: typeof d.y === 'number' ? d.y : 26,
            z: typeof d.z === 'number' ? d.z : 0,
            yaw: typeof d.yaw === 'number' ? d.yaw : 0,
            pitch: typeof d.pitch === 'number' ? d.pitch : 0,
            heldItem: typeof d.heldItem === 'number' && d.heldItem >= 0 ? (d.heldItem as BlockId) : null,
            swinging: Boolean(d.swinging),
            gliding: Boolean(d.gliding),
            sneaking: Boolean(d.sneaking),
            updatedAt: updatedMs,
          };
          this.upsertAvatar(state, updatedMs);
        });

        for (const existingId of Array.from(this.avatars.keys())) {
          if (!presentIds.has(existingId)) {
            this.removeAvatar(existingId);
          }
        }
        this.callbacks.onPlayersChanged(this.getPlayersSnapshot());
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, playersPath);
      },
    );

    // Live + persistent world block changes listener
    const blocksQuery = query(
      collection(db, 'rooms', roomId, 'blocks'),
      where('roomId', '==', roomId),
      limit(2500),
    );
    let initialBlocksDone = false;
    this.unsubBlocks = onSnapshot(
      blocksQuery,
      (snap) => {
        for (const change of snap.docChanges()) {
          if (change.type !== 'added' && change.type !== 'modified') continue;
          const d = change.doc.data();
          // Skip echoes of our own live writes after initial hydration
          if (initialBlocksDone && d.authorUid === this.selfId) continue;
          const dim = (d.dimension === 'nether' || d.dimension === 'end' ? d.dimension : 'overworld') as DimensionId;
          if (typeof d.x === 'number' && typeof d.y === 'number' && typeof d.z === 'number' && typeof d.blockId === 'number') {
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
        initialBlocksDone = true;
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, blocksPath);
      },
    );

    // Live room chat messages listener
    const messagesQuery = query(
      collection(db, 'rooms', roomId, 'messages'),
      where('roomId', '==', roomId),
      limit(80),
    );
    this.unsubMessages = onSnapshot(
      messagesQuery,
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
        incoming.sort((a, b) => a.ts - b.ts);
        const latest = incoming.slice(-40);
        for (const msg of latest) {
          if (this.seenChatIds.has(msg.id)) continue;
          this.seenChatIds.add(msg.id);
          this.callbacks.onChat(msg);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, messagesPath);
      },
    );
  }

  async disconnect(notify = true): Promise<void> {
    if (this.unloadHandler && typeof window !== 'undefined') {
      window.removeEventListener('beforeunload', this.unloadHandler);
      this.unloadHandler = null;
    }

    const oldRoom = this.roomId;
    const oldUid = this.selfId;
    const wasConnected = this.connected;

    this.unsubPlayers?.();
    this.unsubBlocks?.();
    this.unsubMessages?.();
    this.unsubPlayers = null;
    this.unsubBlocks = null;
    this.unsubMessages = null;

    this.connected = false;
    this.connecting = false;
    this.seenChatIds.clear();
    this.clearAvatars();

    if (wasConnected && oldRoom && oldUid && auth.currentUser) {
      deleteDoc(doc(db, 'rooms', oldRoom, 'players', oldUid)).catch(() => {
        // ignore if already deleted or signed out
      });
    }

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
    this.lastPosition = { dimension, x, y, z };

    this.poseSendAccum += dt;
    this.heartbeatAccum += dt;
    if (this.poseSendAccum < 0.14 || this.poseWriteInFlight) return; // ~7Hz smooth real-time cloud sync
    this.poseSendAccum = 0;

    const rx = clampFinite(x, -99999, 99999, 2);
    const ry = clampFinite(y, -60, 500, 2);
    const rz = clampFinite(z, -99999, 99999, 2);
    const rYaw = normalizeYaw(yaw);
    const rPitch = clampFinite(pitch, -3.14, 3.14, 3);
    const itemInt = heldItem !== null && heldItem >= 0 && heldItem <= 255 ? Math.trunc(heldItem) : -1;

    const sig = `${dimension}|${rx}|${ry}|${rz}|${rYaw}|${rPitch}|${itemInt}|${swinging ? 1 : 0}|${gliding ? 1 : 0}|${sneaking ? 1 : 0}`;
    if (sig === this.lastSentPoseSig && this.heartbeatAccum < 10.0) {
      return;
    }

    this.lastSentPoseSig = sig;
    this.heartbeatAccum = 0;
    this.poseWriteInFlight = true;

    const path = `rooms/${this.roomId}/players/${this.selfId}`;
    const ref = doc(db, 'rooms', this.roomId, 'players', this.selfId);
    updateDoc(ref, {
      name: this.playerName,
      color: this.selfColor,
      dimension,
      x: rx,
      y: ry,
      z: rz,
      yaw: rYaw,
      pitch: rPitch,
      heldItem: itemInt,
      swinging,
      gliding,
      sneaking,
      updatedAt: serverTimestamp(),
    })
      .catch((err) => {
        // If presence doc was pruned by host or reconnect, re-create it cleanly
        if (err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === 'not-found') {
          return setDoc(ref, {
            uid: this.selfId,
            roomId: this.roomId,
            name: this.playerName,
            color: this.selfColor,
            dimension,
            x: rx,
            y: ry,
            z: rz,
            yaw: rYaw,
            pitch: rPitch,
            heldItem: itemInt,
            swinging,
            gliding,
            sneaking,
            updatedAt: serverTimestamp(),
          });
        }
        console.warn('Cloud pose sync warning:', path, err);
      })
      .finally(() => {
        this.poseWriteInFlight = false;
      });
  }

  sendBlockDelta(dimension: DimensionId, x: number, y: number, z: number, id: BlockId): void {
    if (!this.connected || !this.selfId || !auth.currentUser) return;
    const bx = Math.trunc(x);
    const by = Math.trunc(y);
    const bz = Math.trunc(z);
    if (by < 1 || by > 63 || id < 0 || id > 255) return;

    const docId = formatBlockDocId(dimension, bx, by, bz);
    const path = `rooms/${this.roomId}/blocks/${docId}`;
    const ref = doc(db, 'rooms', this.roomId, 'blocks', docId);

    setDoc(ref, {
      roomId: this.roomId,
      authorUid: this.selfId,
      dimension,
      x: bx,
      y: by,
      z: bz,
      blockId: Math.trunc(id),
      updatedAt: serverTimestamp(),
    }).catch((err) => {
      handleFirestoreError(err, OperationType.WRITE, path);
    });
  }

  sendChat(text: string): void {
    this.postCloudMessage(text, 'player');
  }

  private postCloudMessage(rawText: string, kind: 'player' | 'system'): void {
    if (!this.connected || !this.selfId || !auth.currentUser) return;
    const cleanText = sanitizeCloudChatText(rawText);
    if (!cleanText) return;

    const msgId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const path = `rooms/${this.roomId}/messages/${msgId}`;
    const ref = doc(db, 'rooms', this.roomId, 'messages', msgId);

    setDoc(ref, {
      roomId: this.roomId,
      senderUid: this.selfId,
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

      // Shortest-arc yaw interpolation
      const targetRotY = entry.targetYaw + Math.PI;
      let dYaw = targetRotY - entry.group.rotation.y;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      entry.group.rotation.y += dYaw * blend;

      // Head pitch interpolation
      entry.headPivot.rotation.x += (-entry.targetPitch - entry.headPivot.rotation.x) * blend;

      // Sneak crouch / Elytra gliding tilt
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

      // Right arm swings on mining/attacking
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
