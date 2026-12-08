import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { User } from '@trace/shared';
import type { AppConfig } from '../config/env.js';
import type { IRepository } from '../storage/repository.js';
import { sanitizeUser } from '../utils/sanitizer.js';

export const SESSION_COOKIE_NAME = 'trace_session';

export interface AuthenticatedRequest extends Request {
  user?: User | null;
}

export function signSessionToken(user: User, config: AppConfig): string {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
    },
    config.sessionSecret,
    { expiresIn: '24h' },
  );
}

export function createAuthMiddleware(repo: IRepository, config: AppConfig) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const cookieToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const authHeader = req.headers.authorization;
      const bearerToken =
        authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : undefined;
      const token = cookieToken || bearerToken;

      if (!token) {
        req.user = null;
        return next();
      }

      const decoded = jwt.verify(token, config.sessionSecret) as { sub: string };
      const userRec = await repo.getUserById(decoded.sub);
      req.user = userRec ? sanitizeUser(userRec) : null;
      return next();
    } catch {
      req.user = null;
      return next();
    }
  };
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  if (!req.user) {
    return res.status(401).json({
      error: 'Authentication required. Sign in or select a Demo Persona to continue.',
    });
  }
  return next();
}

export function requireModerator(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (req.user.role !== 'moderator' && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Moderator privileges required.' });
  }
  return next();
}
