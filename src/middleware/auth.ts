import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

const MAX_BEARER_TOKEN_LEN = 8192;

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  const token = authHeader.slice(7).trim();
  if (!token || token.length > MAX_BEARER_TOKEN_LEN || /\s/.test(token)) {
    return res.status(401).json({ error: 'Unauthorized: Invalid token format' });
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    if (!decodedToken || typeof decodedToken.uid !== 'string' || !decodedToken.uid) {
      return res.status(401).json({ error: 'Unauthorized: Invalid token claims' });
    }
    req.user = decodedToken;
    next();
  } catch (error: unknown) {
    const code =
      error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
        ? (error as { code: string }).code
        : 'auth/invalid-token';
    console.warn('Firebase ID token verification rejected:', code);
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};
