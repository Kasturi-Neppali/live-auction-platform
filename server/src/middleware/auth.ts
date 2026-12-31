import type { NextFunction, Request, Response } from 'express';
import type { Role } from '../models/User.js';
import { verifyAccessToken, type AccessClaims } from '../services/auth.service.js';
import { forbidden, unauthorized } from '../utils/errors.js';

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AccessClaims;
  }
}

function bearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = bearer(req);
  if (!token) return next(unauthorized());
  req.auth = verifyAccessToken(token);
  next();
}

/** Attaches the user if a valid token is present; anonymous otherwise. Expired tokens still 401 so the client refreshes. */
export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = bearer(req);
  if (token) req.auth = verifyAccessToken(token);
  next();
}

export function requireRole(role: Role) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(unauthorized());
    if (req.auth.role !== role) return next(forbidden());
    next();
  };
}

export function userId(req: Request): string {
  if (!req.auth) throw unauthorized();
  return req.auth.sub;
}
