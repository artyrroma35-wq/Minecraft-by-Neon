import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  GOOGLE_SERVICE_LABELS,
  GOOGLE_SERVICE_SCOPES,
  GOOGLE_WORKSPACE_SCOPES,
  type GoogleServiceId,
} from './services/googleServiceScopes';

export { GOOGLE_SERVICE_LABELS, GOOGLE_SERVICE_SCOPES, GOOGLE_WORKSPACE_SCOPES, type GoogleServiceId };

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId =
  'firestoreDatabaseId' in firebaseConfig &&
  typeof firebaseConfig.firestoreDatabaseId === 'string' &&
  firebaseConfig.firestoreDatabaseId.length > 0
    ? firebaseConfig.firestoreDatabaseId
    : undefined;
export const db = firestoreDatabaseId ? getFirestore(app, firestoreDatabaseId) : getFirestore(app);
export const auth = getAuth(app);

// Base Firebase Auth provider for Multiplayer (no extra Google Workspace scopes requested)
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Strictly in-memory per-service OAuth access token cache (NEVER persisted to localStorage/sessionStorage)
let serviceTokens: Partial<Record<GoogleServiceId, string>> = {};
let isSigningIn = false;
const tokenListeners = new Set<(tokens: Partial<Record<GoogleServiceId, string>>) => void>();

function emitServiceTokens(): void {
  const snapshot = { ...serviceTokens };
  for (const listener of tokenListeners) {
    listener(snapshot);
  }
}

export function getServiceAccessToken(service: GoogleServiceId): string | null {
  return serviceTokens[service] ?? null;
}

export function clearServiceAccessToken(service: GoogleServiceId): void {
  if (service in serviceTokens) {
    const next = { ...serviceTokens };
    delete next[service];
    serviceTokens = next;
    emitServiceTokens();
  }
}

export function clearAllServiceAccessTokens(): void {
  if (Object.keys(serviceTokens).length > 0) {
    serviceTokens = {};
    emitServiceTokens();
  }
}

export function subscribeServiceTokens(
  listener: (tokens: Partial<Record<GoogleServiceId, string>>) => void,
): () => void {
  tokenListeners.add(listener);
  listener({ ...serviceTokens });
  return () => {
    tokenListeners.delete(listener);
  };
}

// Clear all in-memory access tokens whenever Firebase Auth logs out
if (typeof window !== 'undefined') {
  onAuthStateChanged(auth, (user) => {
    if (!user && !isSigningIn) {
      clearAllServiceAccessTokens();
    }
  });
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function signInWithGoogle(): Promise<User> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } finally {
    isSigningIn = false;
  }
}

/**
 * Independent per-service Google OAuth sign-in.
 * Creates a fresh GoogleAuthProvider requesting ONLY the scopes required for the chosen service,
 * and caches the returned access token strictly in memory for that service alone.
 */
export async function signInToGoogleService(
  service: GoogleServiceId,
): Promise<{ user: User; accessToken: string }> {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_SERVICE_SCOPES[service]) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: 'select_account',
    include_granted_scopes: 'false',
  });

  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        `Не удалось получить токен доступа для ${GOOGLE_SERVICE_LABELS[service]}. Попробуйте войти снова.`,
      );
    }
    serviceTokens = {
      ...serviceTokens,
      [service]: credential.accessToken,
    };
    emitServiceTokens();
    return { user: result.user, accessToken: credential.accessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGoogle(): Promise<void> {
  clearAllServiceAccessTokens();
  await signOut(auth);
}

/**
 * Defensive payload sanitizers synchronized verbatim with firebase-blueprint.json & firestore.rules.
 */
export function sanitizeCloudRoomCode(raw: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned.length >= 2 ? cleaned : 'SURVIVAL-1';
}

export function sanitizeCloudSeed(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_ -]/g, '')
    .slice(0, 48)
    .trim();
  return cleaned.length >= 1 ? cleaned : 'MINECRAFT-42';
}

export function sanitizeCloudName(raw: string): string {
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 24);
  return cleaned.length >= 1 ? cleaned : 'Стив';
}

export function sanitizeCloudChatText(raw: string): string {
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 240);
}

export function formatBlockDocId(dimension: string, x: number, y: number, z: number): string {
  return `${dimension}_${Math.trunc(x)}_${Math.trunc(y)}_${Math.trunc(z)}`;
}

// Validate Firestore connectivity on boot
async function testConnection(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
